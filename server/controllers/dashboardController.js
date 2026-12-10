const {
  Appointment,
  Bill,
  MedicineInventory,
  Patient,
  User
} = require("../models");
const { todayDate } = require("./appointmentController");

async function getDashboardStats(req, res, next) {
  try {
    const appointmentFilter = {};
    if (req.user.role === "doctor") {
      appointmentFilter.doctor = req.user._id;
    }

    const appointmentCount = await Appointment.countDocuments(appointmentFilter);
    const todayBookingCount = await Appointment.countDocuments({
      ...appointmentFilter,
      date: todayDate(),
      status: "booked"
    });
    const doctorCount = await User.countDocuments({ role: "doctor", isActive: true });
    const medicineCount = await MedicineInventory.countDocuments();
    const lowStockCount = await MedicineInventory.countDocuments({
      $expr: { $lt: ["$stock", "$lowStockThreshold"] }
    });
    const expiredCount = await MedicineInventory.countDocuments({
      expiry: { $lt: todayDate() }
    });

    let revenue = 0;
    if (req.user.role === "owner" || req.user.role === "chemist") {
      const revenueResult = await Bill.aggregate([
        { $group: { _id: null, total: { $sum: "$total" } } }
      ]);
      if (revenueResult.length > 0) {
        revenue = Number(revenueResult[0].total.toFixed(2));
      }
    }

    let recentPatientFilter = { archivedAt: null };
    if (req.user.role === "doctor") {
      const patientIds = await Appointment.distinct("patient", {
        doctor: req.user._id
      });
      recentPatientFilter._id = { $in: patientIds };
    } else if (req.user.role === "chemist") {
      recentPatientFilter._id = { $in: [] };
    }
    const patientCount = await Patient.countDocuments(recentPatientFilter);

    let upcomingFilter = {
      status: "booked",
      date: { $gte: todayDate() }
    };
    if (req.user.role === "doctor") {
      upcomingFilter.doctor = req.user._id;
    } else if (req.user.role === "chemist") {
      upcomingFilter._id = { $in: [] };
    }

    const recentPatientRecords = await Patient.find(recentPatientFilter)
      .sort({ createdAt: -1 })
      .limit(5);
    const upcomingRecords = await Appointment.find(upcomingFilter)
      .populate("patient", "name")
      .populate("doctor", "displayName")
      .sort({ date: 1, time: 1 })
      .limit(8);

    const recentPatients = [];
    if (req.user.role !== "chemist") {
      for (const patient of recentPatientRecords) {
        recentPatients.push({
          id: String(patient._id),
          name: patient.name,
          age: patient.age,
          phone: patient.phone
        });
      }
    }

    const upcoming = [];
    for (const appointment of upcomingRecords) {
      upcoming.push({
        id: String(appointment._id),
        date: appointment.date,
        time: appointment.time,
        status: appointment.status,
        patient_name: appointment.patient?.name || "Unavailable patient",
        doctor_name: appointment.doctor?.displayName || "Unavailable doctor"
      });
    }

    return res.json({
      patients: patientCount,
      appointments: appointmentCount,
      todayAppointments: todayBookingCount,
      doctors: doctorCount,
      medicines: medicineCount,
      lowStock: lowStockCount,
      expired: expiredCount,
      revenue: revenue,
      recentPatients: recentPatients,
      upcoming: upcoming
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { getDashboardStats };
