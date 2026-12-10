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

function createAuthRouter({ auth, loginLimiter, registrationLimiter }) {
  const router = express.Router();

  router.get("/csrf", auth.issueCsrfToken);
  router.post("/login", loginLimiter, login);
  router.post("/logout", protect, logout);
  router.get("/me", protect, getCurrentUser);
  router.post("/register", protect, authorize("owner"), registrationLimiter, registerUser);

  return router;
}

function createUsersRouter({ registrationLimiter }) {
  const router = express.Router();

  router.get("/", protect, authorize("owner"), listUsers);
  router.post("/register", protect, authorize("owner"), registrationLimiter, registerUser);
  router.patch(
    "/:id/status",
    protect,
    authorize("owner"),
    registrationLimiter,
    updateUserStatus
  );

  return router;
}

module.exports = { createAuthRouter, createUsersRouter };
