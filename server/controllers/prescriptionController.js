const mongoose = require("mongoose");
const { Appointment, Prescription } = require("../models");
const { prescriptionSchema } = require("../validators");
const { isObjectId } = require("./patientController");

async function getPrescriptions(req, res, next) {
  try {
    const filter = {};
    if (req.user.role === "doctor") {
      filter.doctor = req.user._id;
    }

    const prescriptions = await Prescription.find(filter)
      .populate("patient", "name")
      .populate("doctor", "displayName")
      .sort({ createdAt: -1 })
      .limit(100);
    const items = prescriptions.map(function mapPrescription(item) {
      return {
        id: String(item._id),
        appointmentId: String(item.appointment),
        patientId: String(item.patient._id),
        patientName: item.patient.name,
        doctorName: item.doctor.displayName,
        diagnosis: item.diagnosis,
        prescription: item.prescription,
        followUpDate: item.followUpDate,
        createdAt: item.createdAt
      };
    });

    return res.json({ prescriptions: items, consultations: items });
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
