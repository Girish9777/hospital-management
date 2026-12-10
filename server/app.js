const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");
const { z } = require("zod");
const { generateSymptomSummary } = require("./ai");
const { createAuth } = require("./middleware/auth");
const { authorize, protect } = require("./middleware/routeAuth");
const { errorHandler, notFound } = require("./middleware/errors");
const models = require("./models");
const { createAuthRouter, createUsersRouter } = require("./routes/auth");
const patientRoutes = require("./routes/patients");
const appointmentRoutes = require("./routes/appointments");
const doctorRoutes = require("./routes/doctors");
const prescriptionRoutes = require("./routes/prescriptions");
const consultationRoutes = require("./routes/consultations");
const inventoryRoutes = require("./routes/inventory");
const dashboardRoutes = require("./routes/dashboard");
const documentRoutes = require("./routes/documents");
const { clinicTimeZone, todayDate } = require("./services/clock");

function createApp(options) {
  // Validate configuration before accepting requests.
  todayDate();
  const proxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
  if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 5) throw new Error("TRUST_PROXY_HOPS must be an integer from 0 to 5.");
  const aiTimeout = Number(process.env.OPENAI_TIMEOUT_MS || 30000);
  if (!Number.isInteger(aiTimeout) || aiTimeout < 1 || aiTimeout > 120000) throw new Error("OPENAI_TIMEOUT_MS must be between 1 and 120000.");
  const jwtSecret = options.jwtSecret;
  if (typeof jwtSecret !== "string" || Buffer.byteLength(jwtSecret) < 32) {
    throw new Error("JWT_SECRET must be supplied and contain at least 32 bytes.");
  }
  const isProduction = options.isProduction === undefined
    ? process.env.NODE_ENV === "production"
    : Boolean(options.isProduction);
  const staticRoot = path.resolve(__dirname, "..");
  const uploadDirectory = path.resolve(
    options.uploadDirectory || process.env.UPLOAD_DIR || path.join(os.tmpdir(), "careflow-private-uploads")
  );
  const relativeUploadPath = path.relative(staticRoot, uploadDirectory);
  const uploadIsPublic = relativeUploadPath === "" ||
    (!path.isAbsolute(relativeUploadPath) &&
      relativeUploadPath !== ".." &&
      !relativeUploadPath.startsWith(".." + path.sep));
  if (uploadIsPublic) {
    throw new Error("UPLOAD_DIR must be outside the publicly served application directory.");
  }

  const app = express();
  const contentSecurityPolicy = {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", "data:"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      imgSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"]
    }
  };
  const allowedOrigin = options.corsOrigin || process.env.FRONTEND_ORIGIN || false;
  if (allowedOrigin) {
    const parsedOrigin = new URL(allowedOrigin);
    if (parsedOrigin.origin !== allowedOrigin) {
      throw new Error("FRONTEND_ORIGIN must be a single origin without a path.");
    }
  }

  const auth = createAuth({
    models: models,
    jwtSecret,
    isProduction,
    sameSite: options.sameSite || process.env.COOKIE_SAME_SITE || "strict",
    accessTokenTtl: options.accessTokenTtl || process.env.ACCESS_TOKEN_TTL || "15m"
  });
  app.locals.auth = auth;
  app.locals.models = models;
  app.locals.uploadDirectory = uploadDirectory;
  app.locals.clinicTimeZone = clinicTimeZone();
  app.set("trust proxy", proxyHops);

  app.disable("x-powered-by");
  app.use(helmet({ contentSecurityPolicy: contentSecurityPolicy }));
  app.use(cors({ origin: allowedOrigin, credentials: Boolean(allowedOrigin) }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use("/api", function privateResponses(_req, res, next) {
    res.set("Cache-Control", "no-store");
    return next();
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: options.loginLimit || 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many sign-in attempts. Try again later." }
  });
  const registrationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: options.registrationLimit || 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many account-management requests. Try again later." }
  });
  const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: options.aiLimit || 20,
    standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => String(req.user._id),
    message: { error: "Too many AI summary requests. Please try again later." }
  });

  app.use("/api", auth.requireCsrf);

  app.get("/api/health", function health(_req, res) {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ status: "unavailable", service: "careflow" });
    }
    return res.json({ status: "ok", service: "careflow" });
  });
  app.get("/api/openapi.json", function apiSpecification(_req, res) {
    return res.sendFile(path.join(staticRoot, "docs", "openapi.json"));
  });

  app.use("/api/auth", createAuthRouter({ auth, loginLimiter, registrationLimiter }));
  app.use("/api/users", createUsersRouter({ registrationLimiter }));
  app.use("/api/doctors", doctorRoutes);
  app.use("/api/patients", patientRoutes);
  app.use("/api/appointments", appointmentRoutes);
  app.use("/api/prescriptions", prescriptionRoutes);
  app.use("/api/consultations", consultationRoutes);
  app.use("/api", inventoryRoutes);
  app.use("/api/dashboard", dashboardRoutes);
  app.use("/api/documents", documentRoutes);

  const symptomSummarySchema = z.object({
    symptoms: z.string().trim().min(10).max(2000),
    relevantHistory: z.string().trim().max(2000).optional().default("")
  }).strict();
  app.post(
    "/api/ai/symptom-summary",
    protect,
    authorize("owner", "doctor"),
    aiLimiter,
    async function aiSummary(req, res) {
      const parsed = symptomSummarySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Enter reported symptoms. Do not include patient identifiers." });
      }
      const summary = await generateSymptomSummary(parsed.data);
      return res.json(summary);
    }
  );

  app.use("/api", notFound);
  app.use(function blockSensitive(req, res, next) {
    const requestPath = req.path.toLowerCase();
    if (
      requestPath.startsWith("/server") ||
      requestPath.startsWith("/tests") ||
      requestPath.startsWith("/node_modules") ||
      requestPath.startsWith("/.git") ||
      requestPath.startsWith("/data") ||
      requestPath.startsWith("/docs") ||
      requestPath === "/.env" ||
      requestPath === "/package.json" ||
      requestPath === "/package-lock.json"
    ) {
      return res.status(404).send("Not found.");
    }
    return next();
  });
  // Serve only compiled public assets, never the repository or backend source.
  const frontendRoot = path.join(staticRoot, "frontend", "dist");
  app.use(express.static(frontendRoot, { dotfiles: "deny", index: "index.html" }));
  app.get(/.*/, function frontendRoute(req, res, next) {
    if (path.extname(req.path) && path.extname(req.path) !== ".html") return next();
    const entry = path.join(frontendRoot, "index.html");
    if (!fs.existsSync(entry)) {
      return res.status(503).type("text").send("Frontend build is missing. Run npm run build, or use npm run dev for Vite development.");
    }
    res.set("Cache-Control", "no-store");
    return res.sendFile(entry);
  });
  app.use(function staticNotFound(_req, res) { return res.status(404).send("Not found."); });
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
