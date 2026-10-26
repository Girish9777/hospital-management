const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createApp } = require("../server/app");

const { app, db } = createApp({
  dbPath: ":memory:",
  jwtSecret: "test-secret",
  rateLimit: false
});

let server;
let port;
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

before(async function startServer() {
  server = app.listen(0);
  await once(server, "listening");
  port = server.address().port;
});

after(function stopServer() {
  server.close();
  db.close();
});

async function request(path, options) {
  const config = options || {};
  const headers = Object.assign({ "Content-Type": "application/json" }, config.headers || {});
  const response = await fetch("http://127.0.0.1:" + port + path, {
    method: config.method || "GET",
    headers,
    body: config.body ? JSON.stringify(config.body) : undefined
  });
  const payload = await response.json();
  return { status: response.status, payload };
}

async function login(username, role) {
  const result = await request("/api/auth/login", {
    method: "POST",
    body: { username, password: "clinic123", role }
  });
  assert.equal(result.status, 200);
  return result.payload.token;
}

function auth(token) {
  return { Authorization: "Bearer " + token };
}

test("health endpoint is public", async function healthTest() {
  const result = await request("/api/health");
  assert.equal(result.status, 200);
  assert.equal(result.payload.status, "ok");
});

test("rejects missing token", async function noToken() {
  const result = await request("/api/patients");
  assert.equal(result.status, 401);
});

test("rejects invalid credentials", async function badLogin() {
  const result = await request("/api/auth/login", {
    method: "POST",
    body: { username: "owner", password: "wrong", role: "owner" }
  });
  assert.equal(result.status, 401);
});

test("rejects role mismatch", async function roleMismatch() {
  const result = await request("/api/auth/login", {
    method: "POST",
    body: { username: "owner", password: "clinic123", role: "doctor" }
  });
  assert.equal(result.status, 403);
});

test("serves the OpenAPI contract and rejects malformed appointment input", async function contractAndValidation() {
  const spec = await request("/api/openapi.json");
  assert.equal(spec.status, 200);
  assert.equal(spec.payload.openapi, "3.0.3");

  const ownerToken = await login("owner", "owner");
  const doctors = await request("/api/doctors", { headers: auth(ownerToken) });
  const invalid = await request("/api/appointments", {
    method: "POST",
    headers: auth(ownerToken),
    body: {
      patientId: 1,
      doctorId: doctors.payload.doctors[0].id,
      date: "2026-02-31",
      time: "25:80",
      reason: "Checkup"
    }
  });
  assert.equal(invalid.status, 400);

  const invalidFilter = await request("/api/appointments?status=anything", {
    headers: auth(ownerToken)
  });
  assert.equal(invalidFilter.status, 400);
});

test("returns a client error for malformed JSON", async function malformedJson() {
  const response = await fetch("http://127.0.0.1:" + port + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid"
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /valid JSON/);
});

test("patient, appointment, consultation, inventory, and billing workflow", async function workflow() {
  const ownerToken = await login("owner", "owner");
  const chemistToken = await login("chemist", "chemist");
  const doctorToken = await login("doctor", "doctor");

  const blocked = await request("/api/patients", {
    method: "POST",
    headers: auth(chemistToken),
    body: {
      name: "Blocked",
      age: 20,
      gender: "Male",
      phone: "9999999999",
      bloodGroup: "O+"
    }
  });
  assert.equal(blocked.status, 403);

  const created = await request("/api/patients", {
    method: "POST",
    headers: auth(ownerToken),
    body: {
      name: "Asha Rao",
      age: 34,
      gender: "Female",
      phone: "9876543210",
      bloodGroup: "B+",
      allergies: "None",
      medicalHistory: "Asthma"
    }
  });
  assert.equal(created.status, 201);
  const patientId = created.payload.patient.id;

  const duplicate = await request("/api/patients", {
    method: "POST",
    headers: auth(ownerToken),
    body: {
      name: "Copy",
      age: 21,
      gender: "Male",
      phone: "9876543210",
      bloodGroup: "O+"
    }
  });
  assert.equal(duplicate.status, 409);

  const doctors = await request("/api/doctors", { headers: auth(ownerToken) });
  const doctor = doctors.payload.doctors.find(function findDoctor(item) {
    return item.name === "Dr. Ananya Sharma";
  });
  assert.ok(doctor);

  const booked = await request("/api/appointments", {
    method: "POST",
    headers: auth(ownerToken),
    body: {
      patientId,
      doctorId: doctor.id,
      date: tomorrow,
      time: "10:00",
      reason: "Skin rash"
    }
  });
  assert.equal(booked.status, 201);

  const conflict = await request("/api/appointments", {
    method: "POST",
    headers: auth(ownerToken),
    body: {
      patientId,
      doctorId: doctor.id,
      date: tomorrow,
      time: "10:00",
      reason: "Follow up"
    }
  });
  assert.equal(conflict.status, 409);

  const consult = await request("/api/consultations", {
    method: "POST",
    headers: auth(doctorToken),
    body: {
      appointmentId: booked.payload.appointment.id,
      diagnosis: "Contact dermatitis",
      prescription: "Moisturizer twice daily",
      followUpDate: tomorrow
    }
  });
  assert.equal(consult.status, 201);

  const medicine = await request("/api/medicines", {
    method: "POST",
    headers: auth(chemistToken),
    body: {
      name: "Cetirizine",
      batch: "B1",
      expiry: "2099-01-01",
      stock: 20,
      price: 12.5
    }
  });
  assert.equal(medicine.status, 201);

  const bill = await request("/api/bills", {
    method: "POST",
    headers: auth(chemistToken),
    body: { medicineId: medicine.payload.medicine.id, quantity: 2 }
  });
  assert.equal(bill.status, 201);
  assert.equal(bill.payload.bill.total, 25);

  const tooMany = await request("/api/bills", {
    method: "POST",
    headers: auth(chemistToken),
    body: { medicineId: medicine.payload.medicine.id, quantity: 19 }
  });
  assert.equal(tooMany.status, 400);

  const stats = await request("/api/dashboard/stats", { headers: auth(ownerToken) });
  assert.equal(stats.status, 200);
  assert.equal(stats.payload.patients, 1);
  assert.ok(stats.payload.revenue >= 25);

  const ai = await request("/api/ai/symptom-summary", {
    method: "POST",
    headers: auth(doctorToken),
    body: { symptoms: "Itchy red rash on both arms for three days" }
  });
  assert.equal(ai.status, 503);
});
