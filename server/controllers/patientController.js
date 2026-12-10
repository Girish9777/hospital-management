const { Appointment, Patient } = require("../models");
const { patientSchema, paginationSchema } = require("../validators");

function isObjectId(value) {
  return /^[a-f\d]{24}$/i.test(value);
}

function escapeSearch(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function patientResponse(patient) {
  return {
    id: String(patient._id),
    name: patient.name,
    age: patient.age,
    gender: patient.gender,
    phone: patient.phone,
    blood_group: patient.blood_group,
    allergies: patient.allergies,
    medical_history: patient.medical_history,
    created_at: patient.createdAt
  };
}

async function getPatients(req, res, next) {
  try {
    const result = paginationSchema.safeParse(req.query);
    if (!result.success) {
      return res.status(400).json({ error: "Invalid search or pagination parameters." });
    }

    const filter = { archivedAt: null };
    if (result.data.q) {
      const search = new RegExp(escapeSearch(result.data.q), "i");
      filter.$or = [{ name: search }, { phone: search }];
    }
    if (req.user.role === "doctor") {
      const permittedPatients = await Appointment.distinct("patient", {
        doctor: req.user._id
      });
      filter._id = { $in: permittedPatients };
    }

    const page = result.data.page;
    const limit = result.data.limit;
    const patients = await Patient.find(filter)
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit);
    const total = await Patient.countDocuments(filter);

    return res.json({
      patients: patients.map(patientResponse),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    return next(error);
  }
}

async function createPatient(req, res, next) {
  try {
    const result = patientSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Enter valid patient details." });
    }

    const details = result.data;
    const patient = await Patient.create({
      name: details.name,
      age: details.age,
      gender: details.gender,
      phone: details.phone,
      blood_group: details.bloodGroup,
      allergies: details.allergies || "None",
      medical_history: details.medicalHistory || "None"
    });

    return res.status(201).json({ patient: patientResponse(patient) });
  } catch (error) {
    return next(error);
  }
}

async function getPatientById(req, res, next) {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid patient ID." });
    }

    const patient = await Patient.findOne({ _id: req.params.id, archivedAt: null });
    if (!patient) {
      return res.status(404).json({ error: "Patient not found." });
    }

    if (req.user.role === "doctor") {
      const appointment = await Appointment.exists({
        patient: patient._id,
        doctor: req.user._id
      });
      if (!appointment) {
        return res.status(404).json({ error: "Patient not found." });
      }
    }

    return res.json({ patient: patientResponse(patient) });
  } catch (error) {
    return next(error);
  }
}

async function updatePatient(req, res, next) {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid patient ID." });
    }

    const result = patientSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Enter valid patient details." });
    }

    const details = result.data;
    const patient = await Patient.findOneAndUpdate(
      { _id: req.params.id, archivedAt: null },
      {
        $set: {
          name: details.name,
          age: details.age,
          gender: details.gender,
          phone: details.phone,
          blood_group: details.bloodGroup,
          allergies: details.allergies || "None",
          medical_history: details.medicalHistory || "None"
        }
      },
      { returnDocument: "after", runValidators: true }
    );

    if (!patient) {
      return res.status(404).json({ error: "Patient not found." });
    }
    return res.json({ patient: patientResponse(patient) });
  } catch (error) {
    return next(error);
  }
}

async function archivePatient(req, res, next) {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid patient ID." });
    }

    const patient = await Patient.findOneAndUpdate(
      { _id: req.params.id, archivedAt: null },
      { $set: { archivedAt: new Date() } },
      { returnDocument: "after" }
    );
    if (!patient) {
      return res.status(404).json({ error: "Patient not found." });
    }
    return res.json({ message: "Patient archived." });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getPatients,
  createPatient,
  getPatientById,
  updatePatient,
  archivePatient,
  isObjectId,
  patientResponse
};
