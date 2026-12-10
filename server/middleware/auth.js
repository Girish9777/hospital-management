const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

function cookieNames(isProduction) {
  return {
    session: isProduction ? "__Host-careflow_session" : "careflow_session",
    csrf: isProduction ? "__Host-careflow_csrf" : "careflow_csrf"
  };
}

function cookieOptions(isProduction, sameSite) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: sameSite || "strict",
    path: "/"
  };
}

function createAuth({ models, jwtSecret, isProduction, sameSite, accessTokenTtl }) {
  const names = cookieNames(isProduction);
  if (!["strict", "lax", "none"].includes(sameSite) || (sameSite === "none" && !isProduction)) {
    throw new Error("COOKIE_SAME_SITE must be strict or lax, or none when HTTPS production cookies are enabled.");
  }
  const options = cookieOptions(isProduction, sameSite);
  const sessionTtlMs = accessTokenTtlMs(accessTokenTtl);

  function issueCsrfToken(_req, res) {
    const token = crypto.randomBytes(32).toString("base64url");
    res.cookie(names.csrf, token, {
      ...options,
      httpOnly: false,
      maxAge: 15 * 60 * 1000
    });
    res.json({ csrfToken: token });
  }

  function requireCsrf(req, res, next) {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      return next();
    }

    const cookieToken = req.cookies && req.cookies[names.csrf];
    const headerToken = req.get("x-csrf-token");
    if (
      typeof cookieToken !== "string" ||
      typeof headerToken !== "string" ||
      Buffer.byteLength(cookieToken) !== Buffer.byteLength(headerToken) ||
      !crypto.timingSafeEqual(Buffer.from(cookieToken), Buffer.from(headerToken))
    ) {
      return res.status(403).json({ error: "A valid CSRF token is required." });
    }
    return next();
  }

  async function authenticate(req, res, next) {
    const token = req.cookies && req.cookies[names.session];
    if (!token) {
      return res.status(401).json({ error: "Authentication required." });
    }

    let payload;
    try {
      payload = jwt.verify(token, jwtSecret, {
        algorithms: ["HS256"],
        issuer: "careflow",
        audience: "careflow-web"
      });
    } catch (_error) {
      return res.status(401).json({ error: "Invalid or expired session." });
    }

    const session = await models.AuthSession.findOne({
      jti: payload.jti,
      user: payload.sub,
      expiresAt: { $gt: new Date() }
    });
    const user = session ? await models.User.findById(payload.sub) : null;
    if (!user || !user.isActive) {
      return res.status(401).json({ error: "Invalid or expired session." });
    }

    req.user = user;
    req.authSessionId = payload.jti;
    return next();
  }

  async function startSession(user, res) {
    const jti = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + sessionTtlMs);
    const token = jwt.sign(
      { sub: String(user._id), jti },
      jwtSecret,
      {
        algorithm: "HS256",
        expiresIn: accessTokenTtl,
        issuer: "careflow",
        audience: "careflow-web"
      }
    );
    await models.AuthSession.create({ jti, user: user._id, expiresAt });
    res.cookie(names.session, token, { ...options, maxAge: Math.max(0, expiresAt.getTime() - Date.now()) });
  }

  function clearSessionCookie(res) {
    res.clearCookie(names.session, options);
  }

  return {
    authenticate,
    clearSessionCookie,
    issueCsrfToken,
    names,
    requireCsrf,
    startSession
  };
}

function accessTokenTtlMs(value) {
  const match = /^(\d+)(m|h|d)$/.exec(value);
  if (!match) {
    throw new Error("ACCESS_TOKEN_TTL must be a number followed by m, h, or d.");
  }
  const multiplier = { m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2]];
  const duration = Number(match[1]) * multiplier;
  if (!Number.isSafeInteger(duration) || duration <= 0 || duration > 30 * 86_400_000) {
    throw new Error("ACCESS_TOKEN_TTL must be positive and no longer than 30 days.");
  }
  return duration;
}

module.exports = { createAuth, cookieNames, cookieOptions };
