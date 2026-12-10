const mongoose = require("mongoose");
const { Appointment, Patient, Prescription } = require("../models");
const { prescriptionSchema, prescriptionListQuerySchema } = require("../validators");
const { isObjectId } = require("./patientController");

async function getPrescriptions(req, res, next) {
  try {
    const query = prescriptionListQuerySchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: "Invalid consultation query parameters." });
    const filter = {};
    if (query.data.patientId) filter.patient = query.data.patientId;
    if (req.user.role === "doctor") {
      filter.doctor = req.user._id;
    }

    const prescriptions = await Prescription.find(filter)
      .populate("patient", "name")
      .populate("doctor", "displayName")
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.data.page - 1) * query.data.limit)
      .limit(query.data.limit);
    const total = await Prescription.countDocuments(filter);
    const items = prescriptions.map(function mapPrescription(item) {
      return {
        id: String(item._id),
        appointmentId: String(item.appointment),
        patientId: item.patient ? String(item.patient._id) : null,
        patientName: item.patient?.name || "Unavailable patient",
        doctorName: item.doctor?.displayName || "Unavailable doctor",
        diagnosis: item.diagnosis,
        prescription: item.prescription,
        followUpDate: item.followUpDate,
        createdAt: item.createdAt
      };
    });

    return res.json({ prescriptions: items, consultations: items,
      pagination: { page: query.data.page, limit: query.data.limit, total, pages: Math.ceil(total / query.data.limit) } });
  } catch (error) {
    return next(error);
  }
}

async function createPrescription(req, res, next) {
  let session;
  try {
    const result = prescriptionSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Enter valid prescription details." });
    }
    if (!isObjectId(result.data.appointmentId)) {
      return res.status(400).json({ error: "Invalid appointment ID." });
    }

    session = await mongoose.startSession();
    let prescription;

    await session.withTransaction(async function savePrescriptionAndCompleteAppointment() {
      const appointment = await Appointment.findById(result.data.appointmentId).session(session);
      if (!appointment || appointment.status === "cancelled") {
        const error = new Error("Appointment not found or cancelled.");
        error.status = 404;
        throw error;
      }

      if (req.user.role === "doctor" && String(appointment.doctor) !== String(req.user._id)) {
        const error = new Error("Appointment not found.");
        error.status = 404;
        throw error;
      }

      const patient = await Patient.exists({ _id: appointment.patient, archivedAt: null }).session(session);
      if (!patient) { const error = new Error("Patient not found or archived."); error.status = 404; throw error; }
      if (result.data.followUpDate < appointment.date) {
        const error = new Error("The follow-up date cannot be before the appointment date."); error.status = 400; throw error;
      }

      const savedPrescriptions = await Prescription.create(
        [{
          appointment: appointment._id,
          patient: appointment.patient,
          doctor: appointment.doctor,
          diagnosis: result.data.diagnosis,
          prescription: result.data.prescription,
          followUpDate: result.data.followUpDate
        }],
        { session: session }
      );
      prescription = savedPrescriptions[0];
      appointment.status = "completed";
      await appointment.save({ session: session });
    });

    const response = {
      id: String(prescription._id),
      appointmentId: String(prescription.appointment),
      patientId: String(prescription.patient),
      diagnosis: prescription.diagnosis,
      prescription: prescription.prescription,
      followUpDate: prescription.followUpDate
    };
    return res.status(201).json({ prescription: response, consultation: response });
  } catch (error) {
    return next(error);
  } finally {
    if (session) {
      await session.endSession();
    }
  }
}

module.exports = { getPrescriptions, createPrescription };
