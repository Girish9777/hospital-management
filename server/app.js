const path = require("node:path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { initDb, nowIso, todayDate } = require("./db");
const { generateSymptomSummary } = require("./ai");

const ROLES = ["owner", "doctor", "receptionist", "chemist"];
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const GENDERS = ["Male", "Female", "Other"];
const APPOINTMENT_STATUSES = ["booked", "completed", "cancelled"];

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    displayName: row.display_name,
    specialization: row.specialization
  };
}

function sendError(res, status, message) {
  return res.status(status).json({ error: message });
}

function requireFields(body, fields) {
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || String(body[field]).trim() === "") {
      return field;
    }
  }
  return null;
}

function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validText(value, maxLength) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= maxLength;
}

function createApp(options) {
  const dbPath = options.dbPath;
  const jwtSecret = options.jwtSecret;
  const db = initDb(dbPath);

  const app = express();
  app.locals.db = db;

  app.use(
    helmet({
      contentSecurityPolicy: false
    })
  );
  app.use(cors({ origin: options.corsOrigin || false }));
  app.use(express.json({ limit: "100kb" }));

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many login attempts. Try again later." }
  });

  function signToken(user) {
    return jwt.sign(
      { sub: user.id, role: user.role, username: user.username },
      jwtSecret,
      { expiresIn: "8h" }
    );
  }

  function authenticate(req, res, next) {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";

    if (!token) {
      return sendError(res, 401, "Authentication required.");
    }

    try {
      const payload = jwt.verify(token, jwtSecret);
      const user = db.prepare("SELECT * FROM users WHERE id = ?").get(payload.sub);
      if (!user) {
        return sendError(res, 401, "Invalid or expired token.");
      }
      req.user = user;
      next();
    } catch (_error) {
      return sendError(res, 401, "Invalid or expired token.");
    }
  }

  function requireRole(...roles) {
    return function roleGuard(req, res, next) {
      if (!roles.includes(req.user.role)) {
        return sendError(res, 403, "You are not allowed to perform this action.");
      }
      next();
    };
  }

  app.get("/api/health", function health(_req, res) {
    res.json({ status: "ok", service: "careflow", time: nowIso() });
  });

  app.get("/api/openapi.json", function apiSpecification(_req, res) {
    res.sendFile(path.join(__dirname, "..", "docs", "openapi.json"));
  });

  function login(req, res) {
    const missing = requireFields(req.body || {}, ["username", "password", "role"]);
    if (missing) {
      return sendError(res, 400, "Username, password, and role are required.");
    }

    const username = String(req.body.username).trim().toLowerCase();
    const password = String(req.body.password);
    const role = String(req.body.role).trim();

    if (!ROLES.includes(role)) {
      return sendError(res, 400, "Select a valid role.");
    }

    const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return sendError(res, 401, "Incorrect username or password.");
    }

    if (user.role !== role) {
      return sendError(res, 403, "This account does not match the selected role.");
    }

    res.json({
      token: signToken(user),
      user: publicUser(user)
    });
  }

  if (options.rateLimit === false) {
    app.post("/api/auth/login", login);
  } else {
    app.post("/api/auth/login", loginLimiter, login);
  }

  app.get("/api/auth/me", authenticate, function me(req, res) {
    res.json({ user: publicUser(req.user) });
  });

  app.get("/api/dashboard/stats", authenticate, function stats(_req, res) {
    const patients = db.prepare("SELECT COUNT(*) AS n FROM patients").get().n;
    const appointments = db.prepare("SELECT COUNT(*) AS n FROM appointments").get().n;
    const todayAppointments = db
      .prepare("SELECT COUNT(*) AS n FROM appointments WHERE date = ? AND status = 'booked'")
      .get(todayDate()).n;
    const doctors = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'doctor'").get().n;
    const medicines = db.prepare("SELECT COUNT(*) AS n FROM medicines").get().n;
    const lowStock = db.prepare("SELECT COUNT(*) AS n FROM medicines WHERE stock < 10").get().n;
    const expired = db
      .prepare("SELECT COUNT(*) AS n FROM medicines WHERE expiry < ?")
      .get(todayDate()).n;
    const revenue = db.prepare("SELECT COALESCE(SUM(total), 0) AS n FROM bills").get().n;

    const recentPatients = db
      .prepare(
        "SELECT id, name, age, gender, phone, created_at FROM patients ORDER BY id DESC LIMIT 5"
      )
      .all();
    const upcoming = db
      .prepare(
        `SELECT a.id, a.date, a.time, a.status, a.reason,
                p.name AS patient_name, u.display_name AS doctor_name
         FROM appointments a
         JOIN patients p ON p.id = a.patient_id
         JOIN users u ON u.id = a.doctor_id
         WHERE a.status = 'booked'
         ORDER BY a.date ASC, a.time ASC
         LIMIT 8`
      )
      .all();

    res.json({
      patients,
      appointments,
      todayAppointments,
      doctors,
      medicines,
      lowStock,
      expired,
      revenue,
      recentPatients,
      upcoming
    });
  });

  app.get("/api/doctors", authenticate, function doctors(_req, res) {
    const rows = db
      .prepare(
        "SELECT id, display_name, specialization FROM users WHERE role = 'doctor' ORDER BY display_name"
      )
      .all();
    res.json({
      doctors: rows.map(function mapDoctor(row) {
        return {
          id: row.id,
          name: row.display_name,
          specialization: row.specialization
        };
      })
    });
  });

  app.get("/api/patients", authenticate, requireRole("owner", "receptionist", "doctor"), function listPatients(req, res) {
    const query = String(req.query.q || "").trim().toLowerCase();
    let rows;
    if (query) {
      rows = db
        .prepare(
          `SELECT * FROM patients
           WHERE lower(name) LIKE ? OR phone LIKE ?
           ORDER BY name`
        )
        .all("%" + query + "%", "%" + query + "%");
    } else {
      rows = db.prepare("SELECT * FROM patients ORDER BY name").all();
    }
    res.json({ patients: rows });
  });

  app.post("/api/patients", authenticate, requireRole("owner", "receptionist"), function createPatient(req, res) {
    const body = req.body || {};
    const missing = requireFields(body, ["name", "age", "gender", "phone", "bloodGroup"]);
    if (missing) {
      return sendError(res, 400, "Please complete all required patient details.");
    }

    const name = String(body.name).trim();
    const age = Number(body.age);
    const gender = String(body.gender).trim();
    const phone = String(body.phone).trim();
    const bloodGroup = String(body.bloodGroup).trim();
    const allergies = String(body.allergies || "").trim() || "None";
    const medicalHistory = String(body.medicalHistory || "").trim() || "None";

    if (!validText(name, 120) || !Number.isInteger(age) || age < 1 || age > 120) {
      return sendError(res, 400, "Please enter an age between 1 and 120.");
    }
    if (!GENDERS.includes(gender) || !BLOOD_GROUPS.includes(bloodGroup)) {
      return sendError(res, 400, "Select a valid gender and blood group.");
    }
    if (!/^\d{7,15}$/.test(phone)) {
      return sendError(res, 400, "Enter a valid phone number (7 to 15 digits).");
    }

    const existing = db.prepare("SELECT id FROM patients WHERE phone = ?").get(phone);
    if (existing) {
      return sendError(res, 409, "A patient with this phone number already exists.");
    }

    const result = db
      .prepare(
        `INSERT INTO patients (name, age, gender, phone, blood_group, allergies, medical_history, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(name, age, gender, phone, bloodGroup, allergies, medicalHistory, nowIso());

    const patient = db.prepare("SELECT * FROM patients WHERE id = ?").get(result.lastInsertRowid);
    res.status(201).json({ patient });
  });

  app.put("/api/patients/:id", authenticate, requireRole("owner", "receptionist"), function updatePatient(req, res) {
    const id = Number(req.params.id);
    const current = db.prepare("SELECT * FROM patients WHERE id = ?").get(id);
    if (!current) {
      return sendError(res, 404, "Patient not found.");
    }

    const body = req.body || {};
    const missing = requireFields(body, ["name", "age", "gender", "phone", "bloodGroup"]);
    if (missing) {
      return sendError(res, 400, "Please complete all required patient details.");
    }

    const name = String(body.name).trim();
    const age = Number(body.age);
    const gender = String(body.gender).trim();
    const phone = String(body.phone).trim();
    const bloodGroup = String(body.bloodGroup).trim();
    const allergies = String(body.allergies || "").trim() || "None";
    const medicalHistory = String(body.medicalHistory || "").trim() || "None";

    if (!validText(name, 120) || !Number.isInteger(age) || age < 1 || age > 120) {
      return sendError(res, 400, "Please enter an age between 1 and 120.");
    }
    if (!GENDERS.includes(gender) || !BLOOD_GROUPS.includes(bloodGroup)) {
      return sendError(res, 400, "Select a valid gender and blood group.");
    }
    if (!/^\d{7,15}$/.test(phone)) {
      return sendError(res, 400, "Enter a valid phone number (7 to 15 digits).");
    }

    const duplicate = db
      .prepare("SELECT id FROM patients WHERE phone = ? AND id != ?")
      .get(phone, id);
    if (duplicate) {
      return sendError(res, 409, "A patient with this phone number already exists.");
    }

    db.prepare(
      `UPDATE patients
       SET name = ?, age = ?, gender = ?, phone = ?, blood_group = ?, allergies = ?, medical_history = ?
       WHERE id = ?`
    ).run(name, age, gender, phone, bloodGroup, allergies, medicalHistory, id);

    res.json({ patient: db.prepare("SELECT * FROM patients WHERE id = ?").get(id) });
  });

  function appointmentRow(row) {
    return {
      id: row.id,
      patientId: row.patient_id,
      patientName: row.patient_name,
      doctorId: row.doctor_id,
      doctorName: row.doctor_name,
      doctorSpecialization: row.specialization,
      date: row.date,
      time: row.time,
      reason: row.reason,
      status: row.status
    };
  }

  const appointmentSelect = `
    SELECT a.*, p.name AS patient_name, u.display_name AS doctor_name, u.specialization
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN users u ON u.id = a.doctor_id
  `;

  app.get("/api/appointments", authenticate, requireRole("owner", "receptionist", "doctor"), function listAppointments(req, res) {
    let sql = appointmentSelect + " WHERE 1=1";
    const params = [];

    if (req.query.status && !APPOINTMENT_STATUSES.includes(String(req.query.status))) {
      return sendError(res, 400, "Select a valid appointment status.");
    }

    if (req.user.role === "doctor") {
      sql += " AND a.doctor_id = ?";
      params.push(req.user.id);
    }
    if (req.query.status) {
      sql += " AND a.status = ?";
      params.push(String(req.query.status));
    }

    sql += " ORDER BY a.date DESC, a.time DESC";
    const rows = db.prepare(sql).all(...params);
    res.json({ appointments: rows.map(appointmentRow) });
  });

  app.post("/api/appointments", authenticate, requireRole("owner", "receptionist"), function createAppointment(req, res) {
    const body = req.body || {};
    const missing = requireFields(body, ["patientId", "doctorId", "date", "time", "reason"]);
    if (missing) {
      return sendError(res, 400, "Please complete all appointment details.");
    }

    const patientId = Number(body.patientId);
    const doctorId = Number(body.doctorId);
    const date = String(body.date).trim();
    const time = String(body.time).trim();
    const reason = String(body.reason).trim();

    if (!isDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !validText(reason, 500)) {
      return sendError(res, 400, "Enter a valid date, time, and appointment reason (up to 500 characters).");
    }

    const patient = db.prepare("SELECT * FROM patients WHERE id = ?").get(patientId);
    const doctor = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'doctor'").get(doctorId);
    if (!patient || !doctor) {
      return sendError(res, 400, "Please select a valid patient and doctor.");
    }

    if (date < todayDate()) {
      return sendError(res, 400, "Appointments cannot be booked in the past.");
    }

    const conflict = db
      .prepare(
        `SELECT id FROM appointments
         WHERE doctor_id = ? AND date = ? AND time = ? AND status != 'cancelled'`
      )
      .get(doctorId, date, time);
    if (conflict) {
      return sendError(res, 409, "This doctor already has an appointment at that time.");
    }

    const result = db
      .prepare(
        `INSERT INTO appointments (patient_id, doctor_id, date, time, reason, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'booked', ?)`
      )
      .run(patientId, doctorId, date, time, reason, nowIso());

    const row = db.prepare(appointmentSelect + " WHERE a.id = ?").get(result.lastInsertRowid);
    res.status(201).json({ appointment: appointmentRow(row) });
  });

  app.patch("/api/appointments/:id", authenticate, requireRole("owner", "receptionist", "doctor"), function updateAppointment(req, res) {
    const id = Number(req.params.id);
    const current = db.prepare("SELECT * FROM appointments WHERE id = ?").get(id);
    if (!current) {
      return sendError(res, 404, "Appointment not found.");
    }

    if (req.user.role === "doctor" && current.doctor_id !== req.user.id) {
      return sendError(res, 403, "You can only update your own appointments.");
    }

    const body = req.body || {};
    let status = current.status;
    let date = current.date;
    let time = current.time;
    let reason = current.reason;

    if (body.status !== undefined) {
      status = String(body.status);
      if (!APPOINTMENT_STATUSES.includes(status)) {
        return sendError(res, 400, "Select a valid appointment status.");
      }
      if (req.user.role === "doctor" && status === "cancelled") {
        return sendError(res, 403, "Doctors cannot cancel appointments. Ask reception.");
      }
    }

    if (body.date !== undefined) {
      date = String(body.date).trim();
    }
    if (body.time !== undefined) {
      time = String(body.time).trim();
    }
    if (body.reason !== undefined) {
      reason = String(body.reason).trim();
    }

    if (!isDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !validText(reason, 500)) {
      return sendError(res, 400, "Enter a valid date, time, and appointment reason (up to 500 characters).");
    }

    if (status === "booked" && date < todayDate()) {
      return sendError(res, 400, "Appointments cannot be moved to a past date.");
    }

    const conflict = db
      .prepare(
        `SELECT id FROM appointments
         WHERE doctor_id = ? AND date = ? AND time = ? AND status != 'cancelled' AND id != ?`
      )
      .get(current.doctor_id, date, time, id);
    if (conflict) {
      return sendError(res, 409, "This doctor already has an appointment at that time.");
    }

    db.prepare("UPDATE appointments SET date = ?, time = ?, reason = ?, status = ? WHERE id = ?").run(
      date,
      time,
      reason,
      status,
      id
    );

    const row = db.prepare(appointmentSelect + " WHERE a.id = ?").get(id);
    res.json({ appointment: appointmentRow(row) });
  });

  app.get("/api/consultations", authenticate, requireRole("owner", "doctor", "chemist"), function listConsultations(req, res) {
    let sql = `
      SELECT c.*, p.name AS patient_name, u.display_name AS doctor_name
      FROM consultations c
      JOIN patients p ON p.id = c.patient_id
      JOIN users u ON u.id = c.doctor_id
    `;
    const params = [];
    if (req.user.role === "doctor") {
      sql += " WHERE c.doctor_id = ?";
      params.push(req.user.id);
    }
    sql += " ORDER BY c.id DESC";
    const rows = db.prepare(sql).all(...params);
    res.json({
      consultations: rows.map(function mapConsultation(row) {
        return {
          id: row.id,
          appointmentId: row.appointment_id,
          patientId: row.patient_id,
          patientName: row.patient_name,
          doctorName: row.doctor_name,
          diagnosis: row.diagnosis,
          prescription: row.prescription,
          followUpDate: row.follow_up_date,
          createdAt: row.created_at
        };
      })
    });
  });

  app.post("/api/consultations", authenticate, requireRole("owner", "doctor"), function createConsultation(req, res) {
    const body = req.body || {};
    const missing = requireFields(body, ["appointmentId", "diagnosis", "prescription", "followUpDate"]);
    if (missing) {
      return sendError(res, 400, "Please complete all consultation details.");
    }

    const appointmentId = Number(body.appointmentId);
    const diagnosis = String(body.diagnosis).trim();
    const prescription = String(body.prescription).trim();
    const followUpDate = String(body.followUpDate).trim();
    if (!validText(diagnosis, 2000) || !validText(prescription, 4000) || !isDate(followUpDate)) {
      return sendError(res, 400, "Enter a diagnosis and prescription within the supported length, and a valid follow-up date.");
    }
    const appointment = db.prepare("SELECT * FROM appointments WHERE id = ?").get(appointmentId);
    if (!appointment) {
      return sendError(res, 404, "Appointment not found.");
    }
    if (appointment.status === "cancelled") {
      return sendError(res, 400, "Cannot consult a cancelled appointment.");
    }
    if (req.user.role === "doctor" && appointment.doctor_id !== req.user.id) {
      return sendError(res, 403, "You can only consult your own appointments.");
    }

    const existing = db.prepare("SELECT id FROM consultations WHERE appointment_id = ?").get(appointmentId);
    if (existing) {
      return sendError(res, 409, "A consultation already exists for this appointment.");
    }

    const result = db
      .prepare(
        `INSERT INTO consultations
         (appointment_id, patient_id, doctor_id, diagnosis, prescription, follow_up_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        appointmentId,
        appointment.patient_id,
        appointment.doctor_id,
        diagnosis,
        prescription,
        followUpDate,
        nowIso()
      );

    db.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?").run(appointmentId);

    const row = db
      .prepare(
        `SELECT c.*, p.name AS patient_name, u.display_name AS doctor_name
         FROM consultations c
         JOIN patients p ON p.id = c.patient_id
         JOIN users u ON u.id = c.doctor_id
         WHERE c.id = ?`
      )
      .get(result.lastInsertRowid);

    res.status(201).json({
      consultation: {
        id: row.id,
        appointmentId: row.appointment_id,
        patientId: row.patient_id,
        patientName: row.patient_name,
        doctorName: row.doctor_name,
        diagnosis: row.diagnosis,
        prescription: row.prescription,
        followUpDate: row.follow_up_date
      }
    });
  });

  app.post("/api/ai/symptom-summary", authenticate, requireRole("owner", "doctor"), async function aiSummary(req, res) {
    const symptoms = String((req.body && req.body.symptoms) || "").trim();
    const relevantHistory = String((req.body && req.body.relevantHistory) || "").trim();

    if (symptoms.length < 10 || symptoms.length > 2000 || relevantHistory.length > 2000) {
      return sendError(res, 400, "Enter reported symptoms (at least 10 characters). Do not include patient names.");
    }

    try {
      const summary = await generateSymptomSummary({ symptoms, relevantHistory });
      res.json(summary);
    } catch (error) {
      const status = error.status || 503;
      return sendError(res, status, error.message);
    }
  });

  app.get("/api/medicines", authenticate, requireRole("owner", "chemist", "doctor"), function listMedicines(_req, res) {
    const rows = db.prepare("SELECT * FROM medicines ORDER BY name").all();
    const today = todayDate();
    res.json({
      medicines: rows.map(function mapMedicine(row) {
        const expired = row.expiry < today;
        const expiringSoon = !expired && row.expiry <= addDays(today, 30);
        let status = "In stock";
        if (expired) {
          status = "Expired";
        } else if (row.stock < 10) {
          status = "Low stock";
        } else if (expiringSoon) {
          status = "Expiring soon";
        }
        return {
          id: row.id,
          name: row.name,
          batch: row.batch,
          expiry: row.expiry,
          stock: row.stock,
          price: row.price,
          status
        };
      })
    });
  });

  app.post("/api/medicines", authenticate, requireRole("owner", "chemist"), function createMedicine(req, res) {
    const body = req.body || {};
    const missing = requireFields(body, ["name", "batch", "expiry", "stock", "price"]);
    if (missing) {
      return sendError(res, 400, "Please complete all medicine details.");
    }

    const name = String(body.name).trim();
    const batch = String(body.batch).trim();
    const expiry = String(body.expiry).trim();
    const stock = Number(body.stock);
    const price = Number(body.price);

    if (!validText(name, 120) || !validText(batch, 80) || !isDate(expiry) || !Number.isInteger(stock) || stock < 0 || !Number.isFinite(price) || price < 0) {
      return sendError(res, 400, "Stock and price cannot be negative.");
    }

    try {
      const result = db
        .prepare("INSERT INTO medicines (name, batch, expiry, stock, price) VALUES (?, ?, ?, ?, ?)")
        .run(name, batch, expiry, stock, price);
      res.status(201).json({
        medicine: db.prepare("SELECT * FROM medicines WHERE id = ?").get(result.lastInsertRowid)
      });
    } catch (error) {
      if (String(error.message).includes("UNIQUE")) {
        return sendError(res, 409, "This medicine batch already exists.");
      }
      throw error;
    }
  });

  app.put("/api/medicines/:id", authenticate, requireRole("owner", "chemist"), function updateMedicine(req, res) {
    const id = Number(req.params.id);
    const current = db.prepare("SELECT * FROM medicines WHERE id = ?").get(id);
    if (!current) {
      return sendError(res, 404, "Medicine not found.");
    }

    const body = req.body || {};
    const stock = body.stock !== undefined ? Number(body.stock) : current.stock;
    const price = body.price !== undefined ? Number(body.price) : current.price;
    if (!Number.isInteger(stock) || stock < 0 || !Number.isFinite(price) || price < 0) {
      return sendError(res, 400, "Stock and price cannot be negative.");
    }

    db.prepare("UPDATE medicines SET stock = ?, price = ? WHERE id = ?").run(stock, price, id);
    res.json({ medicine: db.prepare("SELECT * FROM medicines WHERE id = ?").get(id) });
  });

  app.get("/api/bills", authenticate, requireRole("owner", "chemist"), function listBills(_req, res) {
    const rows = db.prepare("SELECT * FROM bills ORDER BY id DESC LIMIT 50").all();
    res.json({ bills: rows });
  });

  app.post("/api/bills", authenticate, requireRole("owner", "chemist"), function createBill(req, res) {
    const body = req.body || {};
    const missing = requireFields(body, ["medicineId", "quantity"]);
    if (missing) {
      return sendError(res, 400, "Select a medicine and quantity.");
    }

    const medicineId = Number(body.medicineId);
    const quantity = Number(body.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return sendError(res, 400, "Enter a valid quantity.");
    }

    const medicine = db.prepare("SELECT * FROM medicines WHERE id = ?").get(medicineId);
    if (!medicine) {
      return sendError(res, 404, "Medicine not found.");
    }
    if (medicine.expiry < todayDate()) {
      return sendError(res, 400, "This batch is expired and cannot be billed.");
    }
    if (medicine.stock < quantity) {
      return sendError(res, 400, "Insufficient stock for this quantity.");
    }

    const total = quantity * medicine.price;
    db.exec("BEGIN");
    try {
      db.prepare("UPDATE medicines SET stock = stock - ? WHERE id = ?").run(quantity, medicineId);
      const result = db
        .prepare(
          `INSERT INTO bills (medicine_id, medicine_name, quantity, unit_price, total, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(medicineId, medicine.name, quantity, medicine.price, total, req.user.id, nowIso());
      const bill = db.prepare("SELECT * FROM bills WHERE id = ?").get(result.lastInsertRowid);
      db.exec("COMMIT");
      return res.status(201).json({ bill });
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  });

  app.use("/api", function apiNotFound(_req, res) {
    sendError(res, 404, "API route not found.");
  });

  app.use(function blockSensitive(req, res, next) {
    const requestPath = req.path.toLowerCase();
    if (
      requestPath.startsWith("/server") ||
      requestPath.startsWith("/tests") ||
      requestPath.startsWith("/node_modules") ||
      requestPath.startsWith("/.git") ||
      requestPath.endsWith(".sqlite") ||
      requestPath === "/.env" ||
      requestPath === "/package.json"
    ) {
      return sendError(res, 404, "Not found.");
    }
    next();
  });

  app.use(express.static(path.join(__dirname, "..")));

  app.use(function errorHandler(error, _req, res, _next) {
    if (error && error.type === "entity.parse.failed") {
      return sendError(res, 400, "Request body must contain valid JSON.");
    }
    console.error("CareFlow request failed:", error && error.message ? error.message : "Unknown error");
    sendError(res, 500, "Something went wrong. Please try again.");
  });

  return { app, db };
}

function addDays(isoDate, days) {
  const date = new Date(isoDate + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

module.exports = { createApp };
