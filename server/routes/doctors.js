const express = require("express");
const { getDoctors } = require("../controllers/appointmentController");
const { protect } = require("../middleware/routeAuth");

const router = express.Router();

router.get("/", protect, getDoctors);

module.exports = router;
