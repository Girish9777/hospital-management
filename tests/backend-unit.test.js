const {
  appointmentSchema,
  appointmentUpdateSchema,
  documentMetadataSchema,
  loginSchema,
  medicineSchema,
  medicineUpdateSchema,
  paginationSchema,
  patientSchema,
  prescriptionSchema,
  userSchema
} = require("../server/validators");
const { canTransitionAppointment } = require("../server/services/appointments");
const { medicineResponse } = require("../server/controllers/inventoryController");
const { errorHandler } = require("../server/middleware/errors");

describe("request validation schemas", function () {
  it.each([null, true, false, "", " "])("rejects non-numeric stock and prices: %j", (value) => {
    expect(medicineUpdateSchema.safeParse({ stock: value }).success).toBe(false);
    expect(medicineUpdateSchema.safeParse({ price: value }).success).toBe(false);
  });

  it("rejects prices that cannot be represented in whole paise", () => {
    expect(medicineUpdateSchema.safeParse({ price: 1.005 }).success).toBe(false);
    expect(medicineUpdateSchema.safeParse({ price: 12.5 }).success).toBe(true);
  });

  it("rejects passwords that bcrypt would silently truncate", () => {
    for (const password of ["x".repeat(73), "\u00e9".repeat(37)]) {
      expect(userSchema.safeParse({ email: "fictional@example.test", displayName: "Fictional user", role: "doctor", password }).success).toBe(false);
      expect(loginSchema.safeParse({ email: "fictional@example.test", password }).success).toBe(false);
    }
  });

  it("normalizes login email and rejects caller-supplied role fields", function () {
    const valid = loginSchema.safeParse({
      email: "  STAFF@EXAMPLE.TEST ",
      password: "example-password",
      expectedRole: "doctor"
    });
    expect(valid.success).toBe(true);
    expect(valid.data.email).toBe("staff@example.test");
    expect(loginSchema.safeParse({
      email: "staff@example.test",
      password: "example-password",
      expectedRole: "administrator"
    }).success).toBe(false);
    expect(loginSchema.safeParse({
      email: "staff@example.test",
      password: "example-password",
      role: "owner"
    }).success).toBe(false);
  });

  it("requires strong permitted-user credentials and valid patient fields", function () {
    expect(userSchema.safeParse({
      email: "new@example.test",
      password: "long-password-123",
      displayName: "Test User",
      role: "doctor"
    }).success).toBe(true);
    expect(userSchema.safeParse({
      email: "new@example.test",
      password: "short",
      displayName: "Test User",
      role: "owner"
    }).success).toBe(false);

    expect(patientSchema.safeParse({
      name: "Fictional Patient",
      age: "34",
      gender: "Other",
      phone: "1234567890",
      bloodGroup: "O+",
      extraField: "not allowed"
    }).success).toBe(false);
  });

  it("validates appointment, prescription, inventory, upload metadata, and pagination", function () {
    const objectId = "64a100000000000000000001";
    expect(appointmentSchema.safeParse({
      patientId: objectId,
      doctorId: objectId,
      date: "2099-12-01",
      time: "09:30",
      reason: "Test visit"
    }).success).toBe(true);
    expect(appointmentSchema.safeParse({
      patientId: objectId,
      doctorId: objectId,
      date: "2099-02-31",
      time: "29:00",
      reason: "Test visit"
    }).success).toBe(false);
    expect(appointmentUpdateSchema.safeParse({ status: "cancelled" }).success).toBe(true);
    expect(appointmentUpdateSchema.safeParse({ status: "unknown" }).success).toBe(false);
    expect(prescriptionSchema.safeParse({
      appointmentId: objectId,
      diagnosis: "Fictional diagnosis",
      prescription: "Fictional instructions",
      followUpDate: "2099-12-08"
    }).success).toBe(true);
    expect(medicineSchema.safeParse({
      name: "Fictional medicine",
      batch: "B1",
      expiry: "2099-12-31",
      stock: 5,
      price: 2.5
    }).success).toBe(true);
    expect(medicineUpdateSchema.safeParse({ stock: -1 }).success).toBe(false);
    expect(documentMetadataSchema.safeParse({ patientId: objectId }).success).toBe(true);
    expect(documentMetadataSchema.safeParse({ patientId: "../patient" }).success).toBe(false);
    expect(paginationSchema.safeParse({ page: "0", limit: "500" }).success).toBe(false);
  });
});

describe("appointment and inventory business rules", function () {
  it("uses the clinic timezone at UTC date boundaries", () => {
    const { clinicDateTime } = require("../server/services/clock");
    vi.stubEnv("CLINIC_TIME_ZONE", "Asia/Kolkata");
    try { expect(clinicDateTime(new Date("2026-12-10T23:30:00Z"))).toEqual({ date: "2026-12-11", time: "05:00" }); }
    finally { vi.unstubAllEnvs(); }
  });

  it.each(["0m", "invalid", "999999999999999d"])("rejects invalid session lifetime on startup: %s", (accessTokenTtl) => {
    const { createAuth } = require("../server/middleware/auth");
    expect(() => createAuth({ models: {}, jwtSecret: "fictional-test-secret", isProduction: false, sameSite: "strict", accessTokenTtl })).toThrow("ACCESS_TOKEN_TTL");
  });
  it("allows only valid appointment status transitions", function () {
    expect(canTransitionAppointment("booked", "completed")).toBe(true);
    expect(canTransitionAppointment("booked", "cancelled")).toBe(true);
    expect(canTransitionAppointment("cancelled", "booked")).toBe(true);
    expect(canTransitionAppointment("completed", "cancelled")).toBe(false);
    expect(canTransitionAppointment("completed", "booked")).toBe(false);
  });

  it("reports inventory status from actual stock and expiry values", function () {
    const baseMedicine = {
      _id: "64a100000000000000000001",
      name: "Fictional medicine",
      batch: "B1",
      price: 1.25,
      lowStockThreshold: 10,
      stock: 12,
      expiry: "2099-12-31"
    };
    expect(medicineResponse(baseMedicine).status).toBe("In stock");
    expect(medicineResponse({ ...baseMedicine, stock: 2 }).status).toBe("Low stock");
    expect(medicineResponse({
      ...baseMedicine,
      expiry: "2000-01-01",
      stock: 20
    }).status).toBe("Expired");
  });
});

describe("centralized error responses", function () {
  it("returns safe validation and database error responses without stack traces", function () {
    const res = {
      headersSent: false,
      statusCode: 0,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      }
    };

    errorHandler({ name: "ValidationError", message: "private details" }, {}, res, function noop() {});
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "The submitted data is invalid." });
    expect(JSON.stringify(res.body)).not.toContain("private details");

    errorHandler({ code: 11000, message: "duplicate key data" }, {}, res, function noop() {});
    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({
      error: "A record with those unique details already exists."
    });
  });
});
