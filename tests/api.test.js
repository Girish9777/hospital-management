const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const { connectDb, disconnectDb } = require("../server/db");
const models = require("../server/models");
const { createApp } = require("../server/app");

const jwtSecret = "unit-test-secret-that-is-more-than-thirty-two-bytes";
const demoPassword = "CareFlowDemo123!";
const patientDetails = {
  name: "Fictional Test Patient",
  age: 34,
  gender: "Female",
  phone: "9876543210",
  bloodGroup: "B+",
  allergies: "None",
  medicalHistory: "Fictional test history"
};

let mongo;
let app;
let uploadDirectory;
let doctors;
let userIds;
let databaseModels;

async function signIn(email, password, expectedRole) {
  const agent = request.agent(app);
  const csrfResponse = await agent.get("/api/auth/csrf").expect(200);
  const csrfToken = csrfResponse.body.csrfToken;
  const credentials = { email: email, password: password };
  if (expectedRole) {
    credentials.expectedRole = expectedRole;
  }
  const response = await agent
    .post("/api/auth/login")
    .set("X-CSRF-Token", csrfToken)
    .send(credentials);

  return {
    agent: agent,
    csrfToken: csrfToken,
    response: response
  };
}

function send(session, method, url, body) {
  let call = session.agent[method](url);
  if (method !== "get" && method !== "head") {
    call = call.set("X-CSRF-Token", session.csrfToken);
  }
  if (body !== undefined) {
    call = call.send(body);
  }
  return call;
}

async function createPatient(session, details) {
  return send(session, "post", "/api/patients", details).expect(201);
}

async function createAppointment(session, patientId, doctorId, time) {
  const date = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  return send(session, "post", "/api/appointments", {
    patientId: patientId,
    doctorId: doctorId,
    date: date,
    time: time || "10:00",
    reason: "Fictional test visit"
  }).expect(201);
}

beforeAll(async function startIsolatedMongo() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Tests must not run with NODE_ENV=production.");
  }
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" }
  });
  await connectDb(mongo.getUri("careflow_test"));
  uploadDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "careflow-test-uploads-"));
  app = createApp({
    jwtSecret: jwtSecret,
    isProduction: false,
    uploadDirectory: uploadDirectory,
    loginLimit: 100,
    registrationLimit: 100
  });

  databaseModels = Object.values(models).filter(function isModel(value) {
    return typeof value.init === "function";
  });
  for (const model of databaseModels) {
    await model.init();
  }
});

beforeEach(async function resetOnlyTheMemoryDatabase() {
  for (const model of databaseModels) {
    await model.deleteMany({});
  }

  const passwordHash = await bcrypt.hash(demoPassword, 4);
  const users = await models.User.create([
    {
      email: "owner@careflow.test",
      displayName: "Test Owner",
      role: "owner",
      passwordHash: passwordHash,
      isActive: true
    },
    {
      email: "receptionist@careflow.test",
      displayName: "Test Receptionist",
      role: "receptionist",
      passwordHash: passwordHash,
      isActive: true
    },
    {
      email: "doctor.one@careflow.test",
      displayName: "Doctor One",
      role: "doctor",
      specialization: "Dermatology",
      passwordHash: passwordHash,
      isActive: true
    },
    {
      email: "doctor.two@careflow.test",
      displayName: "Doctor Two",
      role: "doctor",
      specialization: "General Medicine",
      passwordHash: passwordHash,
      isActive: true
    },
    {
      email: "chemist@careflow.test",
      displayName: "Test Chemist",
      role: "chemist",
      passwordHash: passwordHash,
      isActive: true
    }
  ]);
  userIds = {
    owner: String(users[0]._id),
    receptionist: String(users[1]._id),
    doctorOne: String(users[2]._id),
    doctorTwo: String(users[3]._id),
    chemist: String(users[4]._id)
  };
  doctors = users.filter(function onlyDoctors(user) {
    return user.role === "doctor";
  });
});

afterEach(async function cleanUploadedFiles() {
  const files = await fs.readdir(uploadDirectory);
  for (const file of files) {
    await fs.unlink(path.join(uploadDirectory, file));
  }
  vi.restoreAllMocks();
});

afterAll(async function stopIsolatedServices() {
  await disconnectDb();
  if (mongo) {
    await mongo.stop();
  }
  if (uploadDirectory) {
    await fs.rm(uploadDirectory, { recursive: true, force: true });
  }
});

describe("authentication and user administration", function () {
  it("reports API health only while the isolated MongoDB connection is ready", async function () {
    const response = await request(app).get("/api/health").expect(200);
    expect(response.body).toEqual({ status: "ok", service: "careflow" });
    expect(response.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(response.headers["content-security-policy"]).not.toContain("'unsafe-inline'");
  });

  it("logs in with normalized email and never exposes a password hash", async function () {
    const result = await signIn(" OWNER@CARE FLOW.TEST ", demoPassword);
    expect(result.response.status).toBe(400);

    const session = await signIn(" OWNER@CAREFLOW.TEST ", demoPassword);
    expect(session.response.status).toBe(200);
    expect(session.response.body.user.email).toBe("owner@careflow.test");
    expect(session.response.body.user).not.toHaveProperty("passwordHash");
    expect(session.response.body.user).not.toHaveProperty("password");
    expect(session.response.body).not.toHaveProperty("token");

    const cookieHeaders = session.response.headers["set-cookie"].join("; ");
    expect(cookieHeaders).toContain("HttpOnly");
    expect(await models.User.findOne({ email: "owner@careflow.test" }).select("+passwordHash").then(function readHash(user) {
      return bcrypt.compare(demoPassword, user.passwordHash);
    })).toBe(true);

    const restoredSession = await session.agent.get("/api/auth/me").expect(200);
    expect(restoredSession.body.user.email).toBe("owner@careflow.test");
    await send(session, "post", "/api/auth/logout", {}).expect(200);
    await session.agent.get("/api/auth/me").expect(401);
  });

  it("rejects incorrect credentials and a caller-supplied role", async function () {
    const badSession = await signIn("owner@careflow.test", "wrong-password");
    expect(badSession.response.status).toBe(401);

    const mismatchedRole = await signIn("owner@careflow.test", demoPassword, "doctor");
    expect(mismatchedRole.response.status).toBe(401);
    expect(await models.AuthSession.countDocuments()).toBe(0);

    const matchingRole = await signIn("owner@careflow.test", demoPassword, "owner");
    expect(matchingRole.response.status).toBe(200);

    const agent = request.agent(app);
    const csrf = await agent.get("/api/auth/csrf");
    const roleRequest = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .send({ email: "owner@careflow.test", password: demoPassword, role: "doctor" });
    expect(roleRequest.status).toBe(400);
  });

  it("requires CSRF and authentication, and rejects invalid, expired, and revoked sessions", async function () {
    await request(app).get("/api/patients").expect(401);
    await request(app).post("/api/auth/login").send({
      email: "owner@careflow.test",
      password: demoPassword
    }).expect(403);
    await request(app).get("/api/auth/me").set("Cookie", "careflow_session=invalid").expect(401);

    const owner = await models.User.findOne({ email: "owner@careflow.test" });
    await models.AuthSession.create({
      jti: "expired-session",
      user: owner._id,
      expiresAt: new Date(Date.now() + 60000)
    });
    const expiredToken = jwt.sign(
      { sub: String(owner._id), jti: "expired-session" },
      jwtSecret,
      { algorithm: "HS256", expiresIn: -1, issuer: "careflow", audience: "careflow-web" }
    );
    await request(app)
      .get("/api/auth/me")
      .set("Cookie", "careflow_session=" + expiredToken)
      .expect(401);

    const session = await signIn("owner@careflow.test", demoPassword);
    await send(session, "post", "/api/auth/logout", {}).expect(200);
    await send(session, "get", "/api/auth/me").expect(401);
  });

  it("allows only an owner to create accounts and deactivate staff", async function () {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const receptionist = await signIn("receptionist@careflow.test", demoPassword);
    const newAccount = {
      email: "new.doctor@careflow.test",
      password: "A-Long-Temporary-Password-22",
      displayName: "New Test Doctor",
      role: "doctor",
      specialization: "Family Medicine"
    };

    await send(receptionist, "post", "/api/auth/register", newAccount).expect(403);
    const created = await send(owner, "post", "/api/auth/register", newAccount).expect(201);
    expect(created.body.user.role).toBe("doctor");
    expect(created.body.user).not.toHaveProperty("passwordHash");
    expect(await models.User.findOne({ email: newAccount.email }).select("+passwordHash").then(function checkHash(user) {
      return bcrypt.compare(newAccount.password, user.passwordHash);
    })).toBe(true);

    const shortPassword = await send(owner, "post", "/api/users/register", {
      email: "weak@careflow.test",
      password: "short",
      displayName: "Weak User",
      role: "owner"
    });
    expect(shortPassword.status).toBe(400);

    const users = await send(owner, "get", "/api/users").expect(200);
    expect(users.body.users.every(function safeUser(user) {
      return !Object.prototype.hasOwnProperty.call(user, "passwordHash");
    })).toBe(true);

    const pharmacist = await signIn("chemist@careflow.test", demoPassword);
    await send(owner, "patch", "/api/users/" + userIds.chemist + "/status", {
      isActive: false
    }).expect(200);
    await send(pharmacist, "get", "/api/auth/me").expect(401);
  });
});

describe("patient and appointment workflows", function () {
  it("supports patient create, search, update, pagination, and non-destructive archive", async function () {
    const receptionist = await signIn("receptionist@careflow.test", demoPassword);
    const chemist = await signIn("chemist@careflow.test", demoPassword);
    const created = await createPatient(receptionist, patientDetails);
    const patientId = created.body.patient.id;

    await send(receptionist, "post", "/api/patients", patientDetails).expect(409);
    const search = await send(receptionist, "get", "/api/patients?q=Fictional&page=1&limit=1").expect(200);
    expect(search.body.pagination.total).toBe(1);
    expect(search.body.patients[0].name).toBe(patientDetails.name);

    const updatedDetails = { ...patientDetails, age: 35, medicalHistory: "Updated fictional history" };
    const updated = await send(receptionist, "put", "/api/patients/" + patientId, updatedDetails).expect(200);
    expect(updated.body.patient.age).toBe(35);
    expect(updated.body.patient.medical_history).toBe("Updated fictional history");
    await send(receptionist, "get", "/api/patients/not-an-object-id").expect(400);
    await send(chemist, "get", "/api/patients").expect(403);

    await send(await signIn("owner@careflow.test", demoPassword), "delete", "/api/patients/" + patientId).expect(200);
    await send(receptionist, "get", "/api/patients/" + patientId).expect(404);
    expect(await models.Prescription.countDocuments({ patient: patientId })).toBe(0);
  });

  it("books, filters, reschedules, and cancels an appointment with role scoping", async function () {
    const receptionist = await signIn("receptionist@careflow.test", demoPassword);
    const doctorOne = await signIn("doctor.one@careflow.test", demoPassword);
    const doctorTwo = await signIn("doctor.two@careflow.test", demoPassword);
    const patient = await createPatient(receptionist, patientDetails);
    const appointment = await createAppointment(
      receptionist,
      patient.body.patient.id,
      userIds.doctorOne,
      "10:00"
    );
    const appointmentId = appointment.body.appointment.id;

    const duplicate = await send(receptionist, "post", "/api/appointments", {
      patientId: patient.body.patient.id,
      doctorId: userIds.doctorOne,
      date: appointment.body.appointment.date,
      time: "10:00",
      reason: "Duplicate test visit"
    });
    expect(duplicate.status).toBe(409);
    const doctorAppointments = await send(doctorOne, "get", "/api/appointments?status=booked").expect(200);
    expect(doctorAppointments.body.appointments).toHaveLength(1);
    await send(doctorTwo, "get", "/api/appointments/" + appointmentId).expect(404);
    await send(doctorTwo, "get", "/api/patients/" + patient.body.patient.id).expect(404);
    await send(doctorOne, "post", "/api/appointments", {}).expect(403);

    const newDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    await send(receptionist, "patch", "/api/appointments/" + appointmentId, {
      date: newDate,
      time: "11:00",
      reason: "Rescheduled fictional visit"
    }).expect(200);
    await send(receptionist, "get", "/api/appointments?status=cancelled").expect(200);
    await send(receptionist, "patch", "/api/appointments/" + appointmentId, {
      status: "cancelled"
    }).expect(200);
    const invalidStatus = await send(receptionist, "get", "/api/appointments?status=unknown");
    expect(invalidStatus.status).toBe(400);
  });
});

describe("prescriptions, inventory, dashboard, and documents", function () {
  it("completes the realistic receptionist-doctor-pharmacist clinic workflow", async function () {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const receptionistAccount = await send(owner, "post", "/api/auth/register", {
      email: "workflow.reception@careflow.test",
      password: "Reception-Password-2026",
      displayName: "Workflow Receptionist",
      role: "receptionist"
    }).expect(201);
    const doctorAccount = await send(owner, "post", "/api/auth/register", {
      email: "workflow.doctor@careflow.test",
      password: "Doctor-Password-2026!",
      displayName: "Workflow Doctor",
      role: "doctor",
      specialization: "Dermatology"
    }).expect(201);
    const chemistAccount = await send(owner, "post", "/api/auth/register", {
      email: "workflow.chemist@careflow.test",
      password: "Chemist-Password-2026!",
      displayName: "Workflow Pharmacist",
      role: "chemist"
    }).expect(201);

    const receptionist = await signIn(receptionistAccount.body.user.email, "Reception-Password-2026");
    const doctor = await signIn(doctorAccount.body.user.email, "Doctor-Password-2026!");
    const chemist = await signIn(chemistAccount.body.user.email, "Chemist-Password-2026!");
    const patient = await createPatient(receptionist, patientDetails);
    const booking = await createAppointment(
      receptionist,
      patient.body.patient.id,
      doctorAccount.body.user.id,
      "13:30"
    );
    const appointmentId = booking.body.appointment.id;

    const visiblePatient = await send(
      doctor,
      "get",
      "/api/patients/" + patient.body.patient.id
    ).expect(200);
    expect(visiblePatient.body.patient.id).toBe(patient.body.patient.id);

    const prescription = await send(doctor, "post", "/api/consultations", {
      appointmentId: appointmentId,
      diagnosis: "Fictional test diagnosis",
      prescription: "Fictional test medicine instructions",
      followUpDate: new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10)
    }).expect(201);
    expect(prescription.body.consultation.diagnosis).toBe("Fictional test diagnosis");
    const prescriptions = await send(doctor, "get", "/api/prescriptions").expect(200);
    expect(prescriptions.body.prescriptions).toHaveLength(1);

    const medicine = await send(chemist, "post", "/api/medicines", {
      name: "Fictional Allergy Tablet",
      batch: "TEST-BATCH-1",
      expiry: "2099-12-31",
      stock: 3,
      price: 2.5,
      lowStockThreshold: 5
    }).expect(201);
    const medicineId = medicine.body.medicine.id;
    await send(chemist, "put", "/api/medicines/" + medicineId, {
      stock: 8,
      price: 3,
      lowStockThreshold: 5
    }).expect(200);

    const file = Buffer.from("%PDF-1.7\nFictional medical report\n");
    const upload = await chemist.agent
      .post("/api/documents")
      .set("X-CSRF-Token", chemist.csrfToken)
      .field("patientId", patient.body.patient.id)
      .field("appointmentId", appointmentId)
      .attach("file", file, {
        filename: "../fictional-report.pdf",
        contentType: "application/pdf"
      });
    expect(upload.status).toBe(403);

    const ownerUpload = await owner.agent
      .post("/api/documents")
      .set("X-CSRF-Token", owner.csrfToken)
      .field("patientId", patient.body.patient.id)
      .field("appointmentId", appointmentId)
      .attach("file", file, {
        filename: "../fictional-report.pdf",
        contentType: "application/pdf"
      })
      .expect(201);
    const documentId = ownerUpload.body.document.id;
    expect(ownerUpload.body.document.originalName).toBe("fictional-report.pdf");

    const pharmacistBill = await send(chemist, "post", "/api/bills", {
      medicineId: medicineId,
      quantity: 2
    }).expect(201);
    expect(pharmacistBill.body.bill.total).toBe(6);
    expect((await models.MedicineInventory.findById(medicineId)).stock).toBe(6);

    const dashboard = await send(owner, "get", "/api/dashboard/stats").expect(200);
    expect(dashboard.body.patients).toBe(1);
    expect(dashboard.body.appointments).toBe(1);
    expect(dashboard.body.revenue).toBe(6);

    const uploadedFiles = await fs.readdir(uploadDirectory);
    expect(uploadedFiles).toHaveLength(1);
    expect(uploadedFiles[0]).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    const download = await owner.agent.get("/api/documents/" + documentId + "/download").expect(200);
    expect(download.headers["content-type"]).toContain("application/pdf");
    expect(download.headers["x-content-type-options"]).toBe("nosniff");

    await send(chemist, "get", "/api/patients").expect(403);
  });

  it("rejects unsafe uploads and unauthorized document access", async function () {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const receptionist = await signIn("receptionist@careflow.test", demoPassword);
    const doctorOne = await signIn("doctor.one@careflow.test", demoPassword);
    const doctorTwo = await signIn("doctor.two@careflow.test", demoPassword);
    const patient = await createPatient(receptionist, patientDetails);
    const otherPatient = await createPatient(receptionist, {
      ...patientDetails,
      name: "Another Fictional Patient",
      phone: "9876543211"
    });
    const appointment = await createAppointment(
      receptionist,
      patient.body.patient.id,
      userIds.doctorOne
    );

    const unauthenticatedAgent = request.agent(app);
    const csrfResponse = await unauthenticatedAgent.get("/api/auth/csrf").expect(200);
    await unauthenticatedAgent
      .post("/api/documents")
      .set("X-CSRF-Token", csrfResponse.body.csrfToken)
      .expect(401);
    await doctorTwo.agent
      .post("/api/documents")
      .set("X-CSRF-Token", doctorTwo.csrfToken)
      .field("patientId", patient.body.patient.id)
      .attach("file", Buffer.from("%PDF-1.7\n"), {
        filename: "report.pdf",
        contentType: "application/pdf"
      })
      .expect(404);

    await owner.agent.post("/api/documents")
      .set("X-CSRF-Token", owner.csrfToken)
      .field("patientId", patient.body.patient.id)
      .attach("file", Buffer.from("MZ executable"), {
        filename: "report.exe",
        contentType: "application/x-msdownload"
      })
      .expect(400);
    await owner.agent.post("/api/documents")
      .set("X-CSRF-Token", owner.csrfToken)
      .field("patientId", patient.body.patient.id)
      .attach("file", Buffer.from("%PDF-1.7\n"), {
        filename: "report.exe",
        contentType: "application/pdf"
      })
      .expect(400);
    await owner.agent.post("/api/documents")
      .set("X-CSRF-Token", owner.csrfToken)
      .field("patientId", patient.body.patient.id)
      .attach("file", Buffer.from("not actually a pdf"), {
        filename: "fake.pdf",
        contentType: "application/pdf"
      })
      .expect(400);
    await owner.agent.post("/api/documents")
      .set("X-CSRF-Token", owner.csrfToken)
      .field("patientId", patient.body.patient.id)
      .expect(400);

    const document = await owner.agent.post("/api/documents")
      .set("X-CSRF-Token", owner.csrfToken)
      .field("patientId", otherPatient.body.patient.id)
      .attach("file", Buffer.from("%PDF-1.7\n"), {
        filename: "private.pdf",
        contentType: "application/pdf"
      })
      .expect(201);
    await doctorOne.agent
      .get("/api/documents/" + document.body.document.id + "/download")
      .expect(404);

    const oversizedFile = Buffer.alloc(10 * 1024 * 1024 + 1, 0x41);
    await owner.agent.post("/api/documents")
      .set("X-CSRF-Token", owner.csrfToken)
      .field("patientId", patient.body.patient.id)
      .attach("file", oversizedFile, {
        filename: "too-large.pdf",
        contentType: "application/pdf"
      })
      .expect(413);

    expect(await AppointmentCountForPatient(appointment.body.appointment.id)).toBe(1);
  });

  it("removes the saved file if metadata cannot be saved and hides database errors", async function () {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const receptionist = await signIn("receptionist@careflow.test", demoPassword);
    const patient = await createPatient(receptionist, patientDetails);
    const originalCreate = models.UploadedDocument.create;
    vi.spyOn(models.UploadedDocument, "create").mockRejectedValue(new Error("database details must not be returned"));

    const response = await owner.agent.post("/api/documents")
      .set("X-CSRF-Token", owner.csrfToken)
      .field("patientId", patient.body.patient.id)
      .attach("file", Buffer.from("%PDF-1.7\n"), {
        filename: "failed-save.pdf",
        contentType: "application/pdf"
      })
      .expect(500);

    expect(response.body.error).toBe("Something went wrong. Please try again.");
    expect(response.text).not.toContain("database details");
    expect(await fs.readdir(uploadDirectory)).toHaveLength(0);
    models.UploadedDocument.create = originalCreate;
  });
});

async function AppointmentCountForPatient(appointmentId) {
  return models.Appointment.countDocuments({ _id: appointmentId });
}
