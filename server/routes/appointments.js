const express = require("express");
const {
  getAppointments,
  createAppointment,
  getAppointmentById,
  updateAppointment
} = require("../controllers/appointmentController");
const { protect, authorize } = require("../middleware/routeAuth");

const router = express.Router();

router.get("/", protect, authorize("owner", "receptionist", "doctor"), getAppointments);
router.post("/", protect, authorize("owner", "receptionist"), createAppointment);
router.get("/:id", protect, authorize("owner", "receptionist", "doctor"), getAppointmentById);
router.patch("/:id", protect, authorize("owner", "receptionist", "doctor"), updateAppointment);

module.exports = router;
