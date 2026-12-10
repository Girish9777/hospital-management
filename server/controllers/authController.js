const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { clinicTimeZone } = require("../services/clock");
const { AuthSession, User } = require("../models");
const { loginSchema, userSchema, userStatusSchema } = require("../validators");

function getPublicUser(user) {
  return {
    id: String(user._id),
    email: user.email,
    role: user.role,
    displayName: user.displayName,
    specialization: user.specialization || null,
    isActive: Boolean(user.isActive)
  };
}

async function login(req, res, next) {
  try {
    const result = loginSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Enter a valid email address and password." });
    }

    const user = await User.findOne({ email: result.data.email }).select("+passwordHash");
    if (!user || !user.isActive) {
      return res.status(401).json({ error: "Incorrect email or password." });
    }

    const passwordMatches = await bcrypt.compare(result.data.password, user.passwordHash);
    if (!passwordMatches || (result.data.expectedRole && user.role !== result.data.expectedRole)) {
      return res.status(401).json({ error: "Incorrect email or password." });
    }

    await req.app.locals.auth.startSession(user, res);
    return res.json({ user: getPublicUser(user), clinicTimeZone: clinicTimeZone() });
  } catch (error) {
    return next(error);
  }
}

async function logout(req, res, next) {
  try {
    await AuthSession.deleteOne({ jti: req.authSessionId, user: req.user._id });
    req.app.locals.auth.clearSessionCookie(res);
    return res.json({ message: "Signed out." });
  } catch (error) {
    return next(error);
  }
}

function getCurrentUser(req, res) {
  return res.json({ user: getPublicUser(req.user), clinicTimeZone: clinicTimeZone() });
}

async function registerUser(req, res, next) {
  try {
    const result = userSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({
        error: "Enter a valid email, name, role, and password with at least 12 characters and at most 72 UTF-8 bytes."
      });
    }

    const details = result.data;
    const passwordHash = await bcrypt.hash(details.password, 12);
    const user = await User.create({
      email: details.email,
      displayName: details.displayName,
      role: details.role,
      specialization: details.role === "doctor" ? details.specialization || null : null,
      passwordHash: passwordHash
    });

    return res.status(201).json({ user: getPublicUser(user) });
  } catch (error) {
    return next(error);
  }
}

async function listUsers(_req, res, next) {
  try {
    const users = await User.find().sort({ displayName: 1 });
    return res.json({ users: users.map(getPublicUser) });
  } catch (error) {
    return next(error);
  }
}

async function updateUserStatus(req, res, next) {
  let session;
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) {
      return res.status(400).json({ error: "Invalid user ID." });
    }

    const result = userStatusSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "isActive must be a boolean." });
    }

    const activeStatus = result.data.isActive;
    if (String(req.user._id) === req.params.id.toLowerCase() && !activeStatus) {
      return res.status(400).json({ error: "You cannot deactivate your own account." });
    }

    session = await mongoose.startSession();
    let user;
    await session.withTransaction(async () => {
      // Serialize against concurrent deactivation of the acting owner as well as the target.
      const actor = await User.updateOne({ _id: req.user._id, role: "owner", isActive: true }, { $inc: { __v: 1 } }, { session });
      if (!actor.matchedCount) { const error = new Error("Your account is no longer active."); error.status = 401; throw error; }
      user = await User.findById(req.params.id).session(session);
      if (!user) { const error = new Error("User not found."); error.status = 404; throw error; }
      if (user.role === "owner" && user.isActive && !activeStatus) {
        const activeOwners = await User.countDocuments({ role: "owner", isActive: true }).session(session);
        if (activeOwners <= 1) { const error = new Error("The last active owner cannot be deactivated."); error.status = 409; throw error; }
      }
      user.isActive = activeStatus;
      await user.save({ session });
      if (!user.isActive) await AuthSession.deleteMany({ user: user._id }).session(session);
    });

    return res.json({ user: getPublicUser(user) });
  } catch (error) {
    return next(error);
  } finally {
    if (session) await session.endSession();
  }
}

module.exports = {
  login,
  logout,
  getCurrentUser,
  registerUser,
  listUsers,
  updateUserStatus,
  getPublicUser
};
