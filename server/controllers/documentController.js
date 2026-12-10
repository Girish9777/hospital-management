const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { Appointment, Patient, UploadedDocument } = require("../models");
const {
  documentListQuerySchema,
  documentMetadataSchema
} = require("../validators");
const { isObjectId } = require("./patientController");

const permittedFileTypes = {
  "application/pdf": {
    extension: ".pdf",
    signature: Buffer.from("%PDF-")
  },
  "image/jpeg": {
    extension: ".jpg",
    signature: Buffer.from([0xff, 0xd8, 0xff])
  },
  "image/png": {
    extension: ".png",
    signature: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  }
};

function documentResponse(document) {
  return {
    id: String(document._id),
    patientId: String(document.patient),
    appointmentId: document.appointment ? String(document.appointment) : null,
    originalName: document.originalName,
    mimeType: document.mimeType,
    size: document.size,
    createdAt: document.createdAt
  };
}

async function doctorCanAccessPatient(doctorId, patientId) {
  const appointment = await Appointment.exists({
    patient: patientId,
    doctor: doctorId
  });
  return Boolean(appointment);
}

async function uploadPatientDocument(req, res, next) {
  let savedFilePath = "";
  try {
    const metadata = documentMetadataSchema.safeParse(req.body);
    if (!metadata.success || !req.file) {
      return res.status(400).json({
        error: "Select a patient and attach a supported document."
      });
    }

    const fileType = permittedFileTypes[req.file.mimetype];
    if (!fileType?.signature || !req.file.buffer.subarray(0, fileType.signature.length).equals(fileType.signature)) {
      return res.status(400).json({
        error: "The uploaded file content does not match its file type."
      });
    }

    const patient = await Patient.findOne({
      _id: metadata.data.patientId,
      archivedAt: null
    });
    if (!patient) {
      return res.status(404).json({ error: "Patient not found." });
    }

    let appointment = null;
    if (metadata.data.appointmentId) {
      appointment = await Appointment.findOne({
        _id: metadata.data.appointmentId,
        patient: patient._id
      });
      if (!appointment) {
        return res.status(404).json({ error: "Appointment not found." });
      }
    }

    if (req.user.role === "doctor") {
      const canAccessPatient = await doctorCanAccessPatient(req.user._id, patient._id);
      if (!canAccessPatient) {
        return res.status(404).json({ error: "Patient not found." });
      }
      if (appointment && String(appointment.doctor) !== String(req.user._id)) {
        return res.status(404).json({ error: "Appointment not found." });
      }
    }

    const uploadDirectory = req.app.locals.uploadDirectory;
    await fs.mkdir(uploadDirectory, { recursive: true });

    const fileName = crypto.randomUUID() + fileType.extension;
    savedFilePath = path.join(uploadDirectory, fileName);
    await fs.writeFile(savedFilePath, req.file.buffer, {
      flag: "wx",
      mode: 0o600
    });

    const document = await UploadedDocument.create({
      patient: patient._id,
      appointment: appointment ? appointment._id : null,
      uploadedBy: req.user._id,
      originalName: path.basename(req.file.originalname).slice(0, 255),
      mimeType: req.file.mimetype,
      size: req.file.size,
      storagePath: savedFilePath
    });

    return res.status(201).json({ document: documentResponse(document) });
  } catch (error) {
    if (savedFilePath) {
      try {
        await fs.unlink(savedFilePath);
      } catch (cleanupError) {
        if (cleanupError.code !== "ENOENT") {
          return next(cleanupError);
        }
      }
    }
    return next(error);
  }
}

async function getPatientDocuments(req, res, next) {
  try {
    const query = documentListQuerySchema.safeParse(req.query);
    if (!query.success) {
      return res.status(400).json({ error: "A valid patientId is required." });
    }

    const patient = await Patient.findOne({
      _id: query.data.patientId,
      archivedAt: null
    });
    if (!patient) {
      return res.status(404).json({ error: "Patient not found." });
    }

    if (req.user.role === "doctor") {
      const canAccessPatient = await doctorCanAccessPatient(req.user._id, patient._id);
      if (!canAccessPatient) {
        return res.status(404).json({ error: "Patient not found." });
      }
    }

    const documents = await UploadedDocument.find({ patient: patient._id })
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.data.page - 1) * query.data.limit)
      .limit(query.data.limit);
    const total = await UploadedDocument.countDocuments({ patient: patient._id });
    return res.json({ documents: documents.map(documentResponse), pagination: {
      page: query.data.page, limit: query.data.limit, total, pages: Math.ceil(total / query.data.limit)
    } });
  } catch (error) {
    return next(error);
  }
}

async function downloadPatientDocument(req, res, next) {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid document ID." });
    }

    const document = await UploadedDocument.findById(req.params.id).select("+storagePath");
    if (!document) {
      return res.status(404).json({ error: "Document not found." });
    }

    if (req.user.role === "doctor") {
      const canAccessPatient = await doctorCanAccessPatient(req.user._id, document.patient);
      if (!canAccessPatient) {
        return res.status(404).json({ error: "Document not found." });
      }
    }

    res.set("Content-Type", document.mimeType);
    res.set("X-Content-Type-Options", "nosniff");
    return res.download(document.storagePath, document.originalName, (error) => {
      if (!error) return;
      if (!res.headersSent && (error.code === "ENOENT" || error.status === 404)) {
        return res.status(404).type("json").json({ error: "Document file not found." });
      }
      return next(error);
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  uploadPatientDocument,
  getPatientDocuments,
  downloadPatientDocument,
  documentResponse,
  permittedFileTypes
};
