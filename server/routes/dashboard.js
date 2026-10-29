const express = require("express");
const { getDashboardStats } = require("../controllers/dashboardController");
const { protect } = require("../middleware/routeAuth");

const router = express.Router();

router.get("/stats", protect, getDashboardStats);

module.exports = router;
