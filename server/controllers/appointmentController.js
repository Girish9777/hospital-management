const { Appointment, Patient, User } = require("../models");
const {
  appointmentSchema,
  appointmentUpdateSchema,
  appointmentListQuerySchema
} = require("../validators");
const { canTransitionAppointment } = require("../services/appointments");
const { isObjectId } = require("./patientController");

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

function createSlotKey(doctorId, date, time) {
  return String(doctorId) + ":" + date + ":" + time;
}

function appointmentResponse(appointment) {
  return {
    id: String(appointment._id),
    patientId: String(appointment.patient._id || appointment.patient),
    patientName: appointment.patientName || appointment.patient.name,
    doctorId: String(appointment.doctor._id || appointment.doctor),
    doctorName: appointment.doctorName || appointment.doctor.displayName,
    doctorSpecialization: appointment.doctorSpecialization || appointment.doctor.specialization,
    date: appointment.date,
    time: appointment.time,
    reason: appointment.reason,
    status: appointment.status
  };
}

async function getDoctors(_req, res, next) {
  try {
    const doctors = await User.find({ role: "doctor", isActive: true }).sort({ displayName: 1 });
    const doctorList = doctors.map(function mapDoctor(doctor) {
      return {
        id: String(doctor._id),
        name: doctor.displayName,
        specialization: doctor.specialization
      };
    });
    return res.json({ doctors: doctorList });
  } catch (error) {
    return next(error);
  }
}

async function getAppointments(req, res, next) {
  try {
    const result = appointmentListQuerySchema.safeParse(req.query);
    if (!result.success) {
      return res.status(400).json({ error: "Invalid appointment query parameters." });
    }

    const filter = {};
    if (result.data.status) {
      filter.status = result.data.status;
    }
    if (req.user.role === "doctor") {
      filter.doctor = req.user._id;
    }

    const page = result.data.page;
    const limit = result.data.limit;
    const appointments = await Appointment.find(filter)
      .populate("patient", "name")
      .populate("doctor", "displayName specialization")
      .sort({ date: -1, time: -1 })
      .skip((page - 1) * limit)
      .limit(limit);
    const total = await Appointment.countDocuments(filter);

    return res.json({
      appointments: appointments.map(appointmentResponse),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    return next(error);
  }
}

async function createAppointment(req, res, next) {
  try {
    const result = appointmentSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Enter valid appointment details." });
    }
    const details = result.data;
    if (!isObjectId(details.patientId) || !isObjectId(details.doctorId)) {
      return res.status(400).json({ error: "Select a valid patient and doctor." });
    }
    if (details.date < todayDate()) {
      return res.status(400).json({ error: "Appointments cannot be booked in the past." });
    }

    const patient = await Patient.findOne({ _id: details.patientId, archivedAt: null });
    const doctor = await User.findOne({
      _id: details.doctorId,
      role: "doctor",
      isActive: true
    });
    if (!patient || !doctor) {
      return res.status(400).json({ error: "Please select a valid patient and doctor." });
    }

    const appointment = await Appointment.create({
      patient: patient._id,
      doctor: doctor._id,
      date: details.date,
      time: details.time,
      reason: details.reason,
      status: "booked",
      slotKey: createSlotKey(doctor._id, details.date, details.time)
    });
    appointment.patient = patient;
    appointment.doctor = doctor;

    return res.status(201).json({ appointment: appointmentResponse(appointment) });
  } catch (error) {
    return next(error);
  }
}

async function getAppointmentById(req, res, next) {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid appointment ID." });
    }

    const filter = { _id: req.params.id };
    if (req.user.role === "doctor") {
      filter.doctor = req.user._id;
    }
    const appointment = await Appointment.findOne(filter)
      .populate("patient", "name")
      .populate("doctor", "displayName specialization");
    if (!appointment) {
      return res.status(404).json({ error: "Appointment not found." });
    }

    return res.json({ appointment: appointmentResponse(appointment) });
  } catch (error) {
    return next(error);
  }
}

async function updateAppointment(req, res, next) {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid appointment ID." });
    }

    const result = appointmentUpdateSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Enter valid appointment updates." });
    }

    const filter = { _id: req.params.id };
    if (req.user.role === "doctor") {
      filter.doctor = req.user._id;
    }
    const appointment = await Appointment.findOne(filter);
    if (!appointment) {
      return res.status(404).json({ error: "Appointment not found." });
    }

    const update = result.data;
    const nextStatus = update.status || appointment.status;
    if (!canTransitionAppointment(appointment.status, nextStatus)) {
      return res.status(409).json({ error: "This appointment status cannot be changed." });
    }
    if (req.user.role === "doctor") {
      if (nextStatus !== "completed" || update.date || update.time || update.reason) {
        return res.status(403).json({ error: "Doctors may only complete their own appointments." });
      }
    }

    const nextDate = update.date || appointment.date;
    const nextTime = update.time || appointment.time;
    if (nextStatus === "booked" && nextDate < todayDate()) {
      return res.status(400).json({ error: "Appointments cannot be moved to a past date." });
    }

    appointment.date = nextDate;
    appointment.time = nextTime;
    appointment.reason = update.reason || appointment.reason;
    appointment.status = nextStatus;
    if (nextStatus === "cancelled") {
      appointment.slotKey = undefined;
    } else {
      appointment.slotKey = createSlotKey(appointment.doctor, nextDate, nextTime);
    }
    await appointment.save();

    await appointment.populate("patient", "name");
    await appointment.populate("doctor", "displayName specialization");
    return res.json({ appointment: appointmentResponse(appointment) });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getDoctors,
  getAppointments,
  createAppointment,
  getAppointmentById,
  updateAppointment,
  todayDate
};
