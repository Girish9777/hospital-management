const express = require("express");
const {
  uploadPatientDocument,
  getPatientDocuments,
  downloadPatientDocument
} = require("../controllers/documentController");
const { uploadDocument } = require("../middleware/upload");
const { protect, authorize } = require("../middleware/routeAuth");

const router = express.Router();
const patientRecordRoles = ["owner", "doctor", "receptionist"];

router.post(
  "/",
  protect,
  authorize(...patientRecordRoles),
  uploadDocument.single("file"),
  uploadPatientDocument
);
router.get("/", protect, authorize(...patientRecordRoles), getPatientDocuments);
router.get("/:id/download", protect, authorize(...patientRecordRoles), downloadPatientDocument);

module.exports = router;
