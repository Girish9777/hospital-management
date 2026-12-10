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

describe("stabilization regressions", () => {
  it("prevents receptionists from completing visits through a direct API request", async () => {
    const receptionist = await signIn("receptionist@careflow.test", demoPassword);
    const patient = (await createPatient(receptionist, patientDetails)).body.patient;
    const visit = (await createAppointment(receptionist, patient.id, userIds.doctorOne)).body.appointment;
    await send(receptionist, "patch", `/api/appointments/${visit.id}`, { status: "completed" }).expect(403);
    expect((await models.Appointment.findById(visit.id)).status).toBe("booked");
  });

  it("reports revenue in whole paise rather than leaking floating point addition errors", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const medicine = await models.MedicineInventory.create({ name: "Fictional cream", batch: "B1", expiry: "2099-12-31", stock: 5, price: 0.1 });
    await send(owner, "post", "/api/bills", { medicineId: String(medicine._id), quantity: 1 }).expect(201);
    await send(owner, "post", "/api/bills", { medicineId: String(medicine._id), quantity: 2 }).expect(201);
    const stats = await send(owner, "get", "/api/dashboard/stats").expect(200);
    expect(stats.body.revenue).toBe(0.3);
  });

  it("rate limits AI calls and account creation consistently across aliases", async () => {
    const guarded = createApp({ jwtSecret, isProduction: false, uploadDirectory, loginLimit: 100, registrationLimit: 1, aiLimit: 1 });
    const agent = request.agent(guarded);
    const csrf = (await agent.get("/api/auth/csrf")).body.csrfToken;
    await agent.post("/api/auth/login").set("X-CSRF-Token", csrf).send({ email: "owner@careflow.test", password: demoPassword }).expect(200);
    await agent.get("/api/users").expect(200);
    await agent.get("/api/users").expect(200);
    await agent.post("/api/users/register").set("X-CSRF-Token", csrf).send({}).expect(400);
    await agent.post("/api/auth/register").set("X-CSRF-Token", csrf).send({}).expect(429);
    vi.stubEnv("OPENAI_API_KEY", "");
    try {
      const summary = { symptoms: "Fictional skin symptoms for testing." };
      await agent.post("/api/ai/symptom-summary").set("X-CSRF-Token", csrf).send(summary).expect(503);
      await agent.post("/api/ai/symptom-summary").set("X-CSRF-Token", csrf).send(summary).expect(429);
    } finally { vi.unstubAllEnvs(); }
  });

  it.each([
    ["owner", "owner", ["/users", "/patients", "/appointments", "/consultations", "/prescriptions", "/medicines", "/bills"]],
    ["doctor.one", "doctor", ["/patients", "/appointments", "/consultations", "/prescriptions", "/medicines"]],
    ["receptionist", "receptionist", ["/patients", "/appointments"]],
    ["chemist", "chemist", ["/medicines", "/bills"]]
  ])("enforces read permissions for %s", async (account, role, allowed) => {
    const session = await signIn(`${account}@careflow.test`, demoPassword, role);
    for (const endpoint of ["/users", "/patients", "/appointments", "/consultations", "/prescriptions", "/medicines", "/bills"]) {
      await send(session, "get", `/api${endpoint}`).expect(allowed.includes(endpoint) ? 200 : 403);
      await request(app).get(`/api${endpoint}`).expect(401);
    }
  });

  it("prevents concurrent owners from deactivating each other and leaving no active owner", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const second = await models.User.create({ email: "second.owner@careflow.test", displayName: "Fictional second owner", role: "owner", passwordHash: await bcrypt.hash(demoPassword, 4) });
    const other = await signIn(second.email, demoPassword);
    const responses = await Promise.all([
      send(owner, "patch", `/api/users/${second._id}/status`, { isActive: false }),
      send(other, "patch", `/api/users/${userIds.owner}/status`, { isActive: false })
    ]);
    expect(responses.filter(r => r.status === 200)).toHaveLength(1);
    expect(await models.User.countDocuments({ role: "owner", isActive: true })).toBe(1);
  });

  it("deduplicates concurrent sales with one billing key and rejects stale inventory updates", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const medicine = await models.MedicineInventory.create({ name: "Fictional cream", batch: "B1", expiry: "2099-12-31", stock: 5, price: 2.5 });
    const payload = { medicineId: String(medicine._id), quantity: 2 };
    const responses = await Promise.all([1, 2].map(() => send(owner, "post", "/api/bills", payload).set("Idempotency-Key", "fictional-concurrent-bill")));
    expect(responses.map(r => r.status)).toEqual([201, 201]);
    expect(responses[0].body.bill.id).toBe(responses[1].body.bill.id);
    expect(await models.Bill.countDocuments()).toBe(1);
    await send(owner, "put", `/api/medicines/${medicine._id}`, { stock: 5, expectedVersion: 0 }).expect(409);
    expect((await models.MedicineInventory.findById(medicine._id)).stock).toBe(3);
  });

  it("filters prescribed appointments on the server and rolls back an incomplete prescription transaction", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    const visit = (await createAppointment(owner, patient.id, userIds.doctorOne)).body.appointment;
    const payload = { appointmentId: visit.id, diagnosis: "Fictional diagnosis", prescription: "Fictional instructions", followUpDate: "2099-12-31" };
    const save = vi.spyOn(models.Appointment.prototype, "save").mockRejectedValueOnce(new Error("Fictional commit failure"));
    try { await send(owner, "post", "/api/consultations", payload).expect(500); }
    finally { save.mockRestore(); }
    expect(await models.Prescription.countDocuments()).toBe(0);
    expect((await models.Appointment.findById(visit.id)).status).toBe("booked");
    await send(owner, "post", "/api/consultations", payload).expect(201);
    await send(owner, "post", "/api/consultations", payload).expect(409);
    const eligible = await send(owner, "get", "/api/appointments?unprescribed=true").expect(200);
    expect(eligible.body.appointments).toHaveLength(0);
    expect(await models.Prescription.countDocuments()).toBe(1);
  });

  it("paginates private documents and rejects malformed JSON and pagination", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    await models.UploadedDocument.insertMany(Array.from({ length: 51 }, (_, i) => ({ patient: patient.id, uploadedBy: userIds.owner,
      originalName: `fictional-${i}.pdf`, mimeType: "application/pdf", size: 5, storagePath: path.join(uploadDirectory, `fictional-${i}.pdf`) })));
    const page = await send(owner, "get", `/api/documents?patientId=${patient.id}&limit=50&page=2`).expect(200);
    expect(page.body.documents).toHaveLength(1);
    expect(page.body.pagination.total).toBe(51);
    for (const endpoint of ["/patients", "/appointments", "/consultations", "/medicines", "/bills"]) {
      await send(owner, "get", `/api${endpoint}?page=0`).expect(400);
    }
    const malformed = await owner.agent.post("/api/patients").set("X-CSRF-Token", owner.csrfToken).set("Content-Type", "application/json").send('{"broken":').expect(400);
    expect(malformed.body.error).toBe("Request body must contain valid JSON.");
  });

  it("keeps completed visits immutable and rejects rebooking with an inactive doctor", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    const visit = (await createAppointment(owner, patient.id, userIds.doctorOne)).body.appointment;
    await send(owner, "patch", `/api/appointments/${visit.id}`, { status: "completed" }).expect(200);
    await send(owner, "patch", `/api/appointments/${visit.id}`, { time: "15:00" }).expect(409);
    const cancelled = (await createAppointment(owner, patient.id, userIds.doctorTwo)).body.appointment;
    await send(owner, "patch", `/api/appointments/${cancelled.id}`, { status: "cancelled" }).expect(200);
    await models.User.updateOne({ _id: userIds.doctorTwo }, { isActive: false });
    await send(owner, "patch", `/api/appointments/${cancelled.id}`, { status: "booked" }).expect(400);
  });

  it("rejects a stale reschedule after another request completes the visit", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    const visit = (await createAppointment(owner, patient.id, userIds.doctorOne)).body.appointment;
    const stale = await models.Appointment.findById(visit.id);
    const lookup = vi.spyOn(models.Appointment, "findOne").mockImplementationOnce(async () => {
      await models.Appointment.updateOne({ _id: visit.id }, { $set: { status: "completed" }, $inc: { __v: 1 } });
      return stale;
    });
    try {
      await send(owner, "patch", `/api/appointments/${visit.id}`, { time: "16:00" }).expect(409);
    } finally { lookup.mockRestore(); }
    const saved = await models.Appointment.findById(visit.id);
    expect(saved.status).toBe("completed");
    expect(saved.time).toBe(visit.time);
  });

  it("allows only one concurrent booking for a doctor's exact slot and releases cancelled slots", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    const payload = { patientId: patient.id, doctorId: userIds.doctorOne, date: "2099-12-01", time: "09:00", reason: "Fictional concurrency test" };
    const results = await Promise.all([send(owner, "post", "/api/appointments", payload), send(owner, "post", "/api/appointments", payload)]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    await send(owner, "patch", `/api/appointments/${results.find(r => r.status === 201).body.appointment.id}`, { status: "cancelled" }).expect(200);
    await send(owner, "post", "/api/appointments", payload).expect(201);
  });

  it("does not create new prescriptions for archived patients or invalid follow-up dates", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    const visit = (await createAppointment(owner, patient.id, userIds.doctorOne)).body.appointment;
    const payload = { appointmentId: visit.id, diagnosis: "Fictional diagnosis", prescription: "Fictional instructions", followUpDate: "2000-01-01" };
    await send(owner, "post", "/api/consultations", payload).expect(400);
    await send(owner, "delete", `/api/patients/${patient.id}`).expect(200);
    await send(owner, "post", "/api/consultations", { ...payload, followUpDate: "2099-12-31" }).expect(404);
    expect(await models.Prescription.countDocuments()).toBe(0);
  });

  it("paginates consultation history beyond 100 records and filters it by patient", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    await models.Prescription.insertMany(Array.from({ length: 101 }, (_, i) => ({
      appointment: new (require("mongoose").Types.ObjectId)(), patient: patient.id, doctor: userIds.doctorOne,
      diagnosis: `Fictional diagnosis ${i}`, prescription: "Fictional instructions", followUpDate: "2099-12-31"
    })));
    const first = await send(owner, "get", "/api/consultations?limit=100&page=1").expect(200);
    const last = await send(owner, "get", "/api/consultations?limit=100&page=2").expect(200);
    expect(first.body.pagination.total).toBe(101);
    expect(last.body.consultations).toHaveLength(1);
    expect(new Set([...first.body.consultations, ...last.body.consultations].map(r => r.id)).size).toBe(101);
    await send(owner, "get", "/api/consultations?patientId=invalid").expect(400);
  });

  it("scopes doctor dashboard counts to assigned active patients", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const doctor = await signIn("doctor.one@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    await createPatient(owner, { ...patientDetails, phone: "9876543222" });
    await createAppointment(owner, patient.id, userIds.doctorOne);
    const dashboard = await send(doctor, "get", "/api/dashboard/stats").expect(200);
    expect(dashboard.body.patients).toBe(1);
    expect(dashboard.body.revenue).toBe(0);
  });

  it("replays bill submissions once and rejects a changed payload with the same idempotency key", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const medicine = await models.MedicineInventory.create({ name: "Fictional cream", batch: "B1", expiry: "2099-12-31", stock: 1, price: 12.5 });
    const payload = { medicineId: String(medicine._id), quantity: 1 };
    const first = await send(owner, "post", "/api/bills", payload).set("Idempotency-Key", "fictional-bill-replay-1").expect(201);
    const replay = await send(owner, "post", "/api/bills", payload).set("Idempotency-Key", "fictional-bill-replay-1").expect(201);
    expect(replay.body.bill.id).toBe(first.body.bill.id);
    expect(await models.Bill.countDocuments()).toBe(1);
    expect((await models.MedicineInventory.findById(medicine._id)).stock).toBe(0);
    await send(owner, "post", "/api/bills", { ...payload, quantity: 2 }).set("Idempotency-Key", "fictional-bill-replay-1").expect(409);
  });

  it("prevents negative stock under concurrent sales and rolls back failed billing", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const medicine = await models.MedicineInventory.create({ name: "Fictional cream", batch: "B1", expiry: "2099-12-31", stock: 5, price: 0.1 });
    const payload = { medicineId: String(medicine._id), quantity: 3 };
    const results = await Promise.all([send(owner, "post", "/api/bills", payload), send(owner, "post", "/api/bills", payload)]);
    expect(results.filter(r => r.status === 201)).toHaveLength(1);
    expect(results.find(r => r.status === 201).body.bill.total).toBe(0.3);
    expect((await models.MedicineInventory.findById(medicine._id)).stock).toBe(2);
    const create = vi.spyOn(models.Bill, "create").mockRejectedValueOnce(new Error("Fictional database failure"));
    try { await send(owner, "post", "/api/bills", { ...payload, quantity: 1 }).expect(500); }
    finally { create.mockRestore(); }
    expect((await models.MedicineInventory.findById(medicine._id)).stock).toBe(2);
    expect(await models.Bill.countDocuments()).toBe(1);
  });

  it("handles multibyte CSRF input as an authorization error rather than a server crash", async () => {
    await request(app).post("/api/auth/login").set("Cookie", "careflow_csrf=%C3%A9").set("X-CSRF-Token", "a").send({}).expect(403);
  });

  it("returns a safe 404 when private document bytes are missing", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    const patient = (await createPatient(owner, patientDetails)).body.patient;
    const document = await models.UploadedDocument.create({ patient: patient.id, uploadedBy: userIds.owner,
      originalName: "fictional.pdf", mimeType: "application/pdf", size: 5, storagePath: path.join(uploadDirectory, "missing-private.pdf") });
    const result = await send(owner, "get", `/api/documents/${document._id}/download`).expect(404);
    expect(result.body.error).toBe("Document file not found.");
    expect(result.text).not.toContain(uploadDirectory);
  });

  it("normalizes uppercase IDs before checking self-deactivation", async () => {
    const owner = await signIn("owner@careflow.test", demoPassword);
    await models.User.create({ email: "second.owner@careflow.test", displayName: "Fictional second owner", role: "owner", passwordHash: await bcrypt.hash(demoPassword, 4) });
    await send(owner, "patch", `/api/users/${userIds.owner.toUpperCase()}/status`, { isActive: false }).expect(400);
    expect((await models.User.findById(userIds.owner)).isActive).toBe(true);
  });
});
