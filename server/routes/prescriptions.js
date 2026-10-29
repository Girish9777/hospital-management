const express = require("express");
const { getPrescriptions, createPrescription } = require("../controllers/prescriptionController");
const { protect, authorize } = require("../middleware/routeAuth");

const router = express.Router();

router.get("/", protect, authorize("owner", "doctor"), getPrescriptions);
router.post("/", protect, authorize("owner", "doctor"), createPrescription);

module.exports = router;
