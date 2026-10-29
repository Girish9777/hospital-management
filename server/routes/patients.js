const express = require("express");
const {
  getPatients,
  createPatient,
  getPatientById,
  updatePatient,
  archivePatient
} = require("../controllers/patientController");
const { protect, authorize } = require("../middleware/routeAuth");

const router = express.Router();

router.get("/", protect, authorize("owner", "receptionist", "doctor"), getPatients);
router.post("/", protect, authorize("owner", "receptionist"), createPatient);
router.get("/:id", protect, authorize("owner", "receptionist", "doctor"), getPatientById);
router.put("/:id", protect, authorize("owner", "receptionist"), updatePatient);
router.delete("/:id", protect, authorize("owner"), archivePatient);

module.exports = router;
