const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const bcrypt = require("bcryptjs");

const DEMO_PASSWORD = "clinic123";

function initDb(dbPath) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      display_name TEXT NOT NULL,
      specialization TEXT
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      age INTEGER NOT NULL,
      gender TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      blood_group TEXT NOT NULL,
      allergies TEXT NOT NULL DEFAULT 'None',
      medical_history TEXT NOT NULL DEFAULT 'None',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'booked',
      created_at TEXT NOT NULL,
      FOREIGN KEY (patient_id) REFERENCES patients(id),
      FOREIGN KEY (doctor_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS consultations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER NOT NULL UNIQUE,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      diagnosis TEXT NOT NULL,
      prescription TEXT NOT NULL,
      follow_up_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (appointment_id) REFERENCES appointments(id),
      FOREIGN KEY (patient_id) REFERENCES patients(id),
      FOREIGN KEY (doctor_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      batch TEXT NOT NULL,
      expiry TEXT NOT NULL,
      stock INTEGER NOT NULL,
      price REAL NOT NULL,
      UNIQUE (name, batch)
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER NOT NULL,
      medicine_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      total REAL NOT NULL,
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );
  `);

  seedIfEmpty(db);
  return db;
}

function seedIfEmpty(db) {
  const count = db.prepare("SELECT COUNT(*) AS n FROM users").get();
  if (count.n > 0) {
    return;
  }

  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, role, display_name, specialization)
    VALUES (?, ?, ?, ?, ?)
  `);

  const users = [
    ["owner", passwordHash, "owner", "Clinic Owner", null],
    ["receptionist", passwordHash, "receptionist", "Front Desk", null],
    ["chemist", passwordHash, "chemist", "Pharmacy Staff", null],
    ["doctor", passwordHash, "doctor", "Dr. Ananya Sharma", "Dermatologist"],
    ["rahul", passwordHash, "doctor", "Dr. Rahul Mehta", "General Physician"],
    ["priya", passwordHash, "doctor", "Dr. Priya Nair", "Pediatrician"],
    ["vikram", passwordHash, "doctor", "Dr. Vikram Singh", "ENT Specialist"]
  ];

  for (const user of users) {
    insertUser.run(...user);
  }
}

function nowIso() {
  return new Date().toISOString();
}

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

module.exports = {
  initDb,
  nowIso,
  todayDate,
  DEMO_PASSWORD
};
