const express = require("express");
const {
  getCurrentUser,
  listUsers,
  login,
  logout,
  registerUser,
  updateUserStatus
} = require("../controllers/authController");
const { protect, authorize } = require("../middleware/routeAuth");

function createAuthRouter({ auth, loginLimiter }) {
  const router = express.Router();

  router.get("/csrf", auth.issueCsrfToken);
  router.post("/login", loginLimiter, login);
  router.post("/logout", protect, logout);
  router.get("/me", protect, getCurrentUser);
  router.post("/register", protect, authorize("owner"), registerUser);

  return router;
}

function createUsersRouter({ registrationLimiter }) {
  const router = express.Router();

  router.get("/", registrationLimiter, protect, authorize("owner"), listUsers);
  router.post("/register", registrationLimiter, protect, authorize("owner"), registerUser);
  router.patch(
    "/:id/status",
    registrationLimiter,
    protect,
    authorize("owner"),
    updateUserStatus
  );

  return router;
}

module.exports = { createAuthRouter, createUsersRouter };
