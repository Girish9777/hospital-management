/** @vitest-environment jsdom */

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const {
  fireEvent,
  getByLabelText,
  waitFor
} = require("@testing-library/dom");
const projectRoot = path.resolve(__dirname, "..");

function readPage(fileName) {
  return fs.readFileSync(path.join(projectRoot, fileName), "utf8");
}

function createBrowser(pageFile, extraGlobals, pageUrl) {
  const page = readPage(pageFile);
  const dom = new JSDOM(page, { url: pageUrl || "http://localhost/" + pageFile });
  const windowStub = {
    location: {
      protocol: dom.window.location.protocol,
      origin: dom.window.location.origin,
      pathname: dom.window.location.pathname,
      href: dom.window.location.href
    },
    confirm: vi.fn(function confirmAction() { return true; }),
    scrollTo: vi.fn()
  };
  const context = {
    document: dom.window.document,
    window: windowStub,
    sessionStorage: dom.window.sessionStorage,
    URL: URL,
    URLSearchParams: URLSearchParams,
    FormData: dom.window.FormData,
    console: console,
    ...extraGlobals
  };

  vm.createContext(context);
  return { dom: dom, context: context };
}

function runScript(context, fileName) {
  const source = readPage(path.join("js", fileName));
  vm.runInContext(source, context, { filename: fileName });
}

function frontendHelpers(user, api) {
  return {
    requireAuth: vi.fn(function requireAuth() { return user; }),
    renderShell: vi.fn(),
    api: api,
    apiUpload: vi.fn(),
    escapeHtml: function escapeHtml(value) { return String(value); },
    emptyRow: function emptyRow(_columns, text) { return "<tr><td>" + text + "</td></tr>"; },
    statusBadge: function statusBadge(status) { return status; },
    setMessage: function setMessage(element, message, isError) {
      element.textContent = message;
      element.classList.toggle("error", Boolean(isError));
      element.classList.toggle("success", Boolean(message) && !isError);
    }
  };
}

describe("login and protected browser navigation", function () {
  it("explains that the app must be served over HTTP instead of opened as a local file", async function () {
    const browser = createBrowser("index.html", {});
    browser.context.window.location.protocol = "file:";
    runScript(browser.context, "api.js");

    await expect(browser.context.api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@careflow.local", password: "example-password" }
    })).rejects.toThrow("CareFlow was opened as a local file");
  });

  it("reports the exact same-origin API URL when the CSRF endpoint is unavailable", async function () {
    const browser = createBrowser("index.html", {
      fetch: vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: vi.fn().mockResolvedValue({})
      })
    });
    runScript(browser.context, "api.js");

    await expect(browser.context.api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@careflow.local", password: "example-password" }
    })).rejects.toThrow("secure session (HTTP 404) from http://localhost/api/auth/csrf");
    expect(browser.context.fetch).toHaveBeenCalledWith(
      new URL("http://localhost/api/auth/csrf"),
      expect.objectContaining({ credentials: "include" })
    );
  });

  it("reports network failure while fetching a CSRF token", async function () {
    const browser = createBrowser("index.html", {
      fetch: vi.fn().mockRejectedValue(new Error("network unavailable"))
    });
    runScript(browser.context, "api.js");

    await expect(browser.context.api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@careflow.local", password: "example-password" }
    })).rejects.toThrow("Cannot reach the CareFlow API at http://localhost/api/auth/csrf");
  });

  it("performs login through the CSRF handshake with same-origin credentials", async function () {
    const user = {
      id: "abc123",
      email: "doctor@example.test",
      role: "doctor",
      displayName: "Test Doctor"
    };
    const fetch = vi.fn(async function respond(url) {
      if (url.pathname === "/api/auth/csrf") {
        return { ok: true, status: 200, json: async function csrf() {
          return { csrfToken: "test-csrf-token" };
        } };
      }
      return { ok: true, status: 200, json: async function login() {
        return { user: user };
      } };
    });
    const browser = createBrowser("index.html", { fetch: fetch });
    runScript(browser.context, "api.js");
    runScript(browser.context, "login.js");

    getByLabelText(browser.dom.window.document, "Email").value = user.email;
    getByLabelText(browser.dom.window.document, "Role").value = user.role;
    getByLabelText(browser.dom.window.document, "Password").value = "long-password";
    fireEvent.submit(browser.dom.window.document.getElementById("loginForm"));

    await waitFor(function loginCompletes() {
      expect(browser.context.window.location.href).toBe("dashboard.html");
    });
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      new URL("http://localhost/api/auth/csrf"),
      expect.objectContaining({ method: "GET", credentials: "include" })
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      new URL("http://localhost/api/auth/login"),
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: expect.objectContaining({ "X-CSRF-Token": "test-csrf-token" })
      })
    );
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      email: user.email,
      password: "long-password",
      expectedRole: user.role
    });
  });

  it("restores the server session after refresh and revokes it on logout", async function () {
    const user = {
      id: "abc123",
      email: "owner@example.test",
      role: "owner",
      displayName: "Test Owner"
    };
    const fetch = vi.fn(async function respond(url) {
      if (url.pathname === "/api/auth/csrf") {
        return { ok: true, status: 200, json: async function csrf() {
          return { csrfToken: "test-csrf-token" };
        } };
      }
      if (url.pathname === "/api/auth/me") {
        return { ok: true, status: 200, json: async function currentUser() {
          return { user: user };
        } };
      }
      return { ok: true, status: 200, json: async function logout() {
        return { message: "Signed out." };
      } };
    });
    const browser = createBrowser("index.html", { fetch: fetch });
    browser.dom.window.sessionStorage.setItem("careflowUser", JSON.stringify(user));
    runScript(browser.context, "api.js");
    runScript(browser.context, "login.js");

    await waitFor(function sessionRestored() {
      expect(browser.context.window.location.href).toBe("dashboard.html");
      expect(fetch).toHaveBeenCalledWith(
        new URL("http://localhost/api/auth/me"),
        expect.objectContaining({ method: "GET", credentials: "include" })
      );
    });
    browser.context.window.location.href = "http://localhost/dashboard.html";
    const apiSpy = vi.spyOn(browser.context, "api");
    await browser.context.logout();

    expect(apiSpy).toHaveBeenCalledWith("/api/auth/logout", { method: "POST" });
    expect(fetch.mock.calls.map(function requestPath(call) { return call[0].pathname; }))
      .toEqual(["/api/auth/me", "/api/auth/csrf", "/api/auth/logout"]);
    expect(browser.dom.window.sessionStorage.getItem("careflowUser")).toBeNull();
    expect(browser.context.window.location.href).toBe("index.html");
    expect(fetch).toHaveBeenCalledWith(
      new URL("http://localhost/api/auth/logout"),
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: expect.objectContaining({ "X-CSRF-Token": "test-csrf-token" })
      })
    );
  });

  it("validates the login form before calling the API", async function () {
    const api = vi.fn();
    const browser = createBrowser("index.html", {
      getCurrentUser: function noUser() { return null; },
      saveSession: vi.fn(),
      clearSession: vi.fn(),
      api: api
    });
    runScript(browser.context, "login.js");

    fireEvent.submit(browser.dom.window.document.getElementById("loginForm"));
    expect(api).not.toHaveBeenCalled();
    expect(browser.dom.window.document.getElementById("loginMessage").textContent)
      .toBe("Please complete all fields.");
    expect(browser.dom.window.document.querySelectorAll("#role option")).toHaveLength(5);
  });

  it("submits email and password and stores only the returned public user", async function () {
    const api = vi.fn().mockResolvedValue({
      user: { id: "abc123", email: "doctor@example.test", role: "doctor", displayName: "Test Doctor" }
    });
    const saveSession = vi.fn();
    const browser = createBrowser("index.html", {
      getCurrentUser: function noUser() { return null; },
      saveSession: saveSession,
      clearSession: vi.fn(),
      api: api
    });
    runScript(browser.context, "login.js");

    getByLabelText(browser.dom.window.document, "Email").value = "doctor@example.test";
    getByLabelText(browser.dom.window.document, "Role").value = "doctor";
    getByLabelText(browser.dom.window.document, "Password").value = "long-password";
    fireEvent.submit(browser.dom.window.document.getElementById("loginForm"));

    await waitFor(function loginCompletes() {
      expect(saveSession).toHaveBeenCalledWith({
        id: "abc123",
        email: "doctor@example.test",
        role: "doctor",
        displayName: "Test Doctor"
      });
    });
    expect(api).toHaveBeenCalledWith("/api/auth/login", {
      method: "POST",
      body: { email: "doctor@example.test", password: "long-password", expectedRole: "doctor" }
    });
    expect(browser.context.window.location.href).toBe("dashboard.html");
  });

  it("redirects missing sessions and hides links that do not match the user's role", function () {
    const browser = createBrowser("dashboard.html", {
      sessionStorage: {
        getItem: function noSession() { return null; },
        setItem: vi.fn(),
        removeItem: vi.fn()
      },
      getCurrentUser: function noUser() { return null; }
    });
    runScript(browser.context, "api.js");
    browser.context.requireAuth(["owner"]);
    expect(browser.context.window.location.href).toBe("index.html");

    const ownerBrowser = createBrowser("dashboard.html", {
      getCurrentUser: function currentOwner() {
        return { displayName: "Clinic Owner", role: "owner" };
      },
      logout: vi.fn()
    });
    runScript(ownerBrowser.context, "shell.js");
    ownerBrowser.context.renderShell("dashboard");
    expect(ownerBrowser.dom.window.document.querySelector('a[href="staff.html"]')).not.toBeNull();

    const doctorBrowser = createBrowser("dashboard.html", {
      getCurrentUser: function currentDoctor() {
        return { displayName: "Doctor", role: "doctor" };
      },
      logout: vi.fn()
    });
    runScript(doctorBrowser.context, "shell.js");
    doctorBrowser.context.renderShell("dashboard");
    expect(doctorBrowser.dom.window.document.querySelector('a[href="staff.html"]')).toBeNull();
    expect(doctorBrowser.dom.window.document.querySelector('a[href="patients.html"]')).not.toBeNull();
  });
});

describe("patient and appointment forms", function () {
  it("submits patient form data and reports API failures", async function () {
    const api = vi.fn()
      .mockResolvedValueOnce({ patients: [], pagination: { pages: 1 } })
      .mockRejectedValueOnce(new Error("Phone already registered."));
    const helpers = frontendHelpers({ id: "receptionist", role: "receptionist" }, api);
    const browser = createBrowser("patients.html", helpers);
    runScript(browser.context, "patients.js");

    await waitFor(function initialPatientListLoads() {
      expect(api).toHaveBeenCalledWith("/api/patients?q=&page=1&limit=25");
    });
    const document = browser.dom.window.document;
    document.getElementById("patientName").value = "Fictional Patient";
    document.getElementById("patientAge").value = "35";
    document.getElementById("patientGender").value = "Female";
    document.getElementById("patientPhone").value = "9876543210";
    document.getElementById("patientBloodGroup").value = "B+";
    document.getElementById("patientAllergies").value = "None";
    document.getElementById("patientHistory").value = "Test history";
    fireEvent.submit(document.getElementById("patientForm"));

    await waitFor(function showServerError() {
      expect(document.getElementById("patientMessage").textContent)
        .toBe("Phone already registered.");
    });
    const createCall = api.mock.calls.find(function findCreate(call) {
      return call[0] === "/api/patients" && call[1] && call[1].method === "POST";
    });
    expect(JSON.parse(JSON.stringify(createCall[1].body))).toEqual({
      name: "Fictional Patient",
      age: 35,
      gender: "Female",
      phone: "9876543210",
      bloodGroup: "B+",
      allergies: "None",
      medicalHistory: "Test history"
    });
  });

  it("uploads a patient document as multipart form data and refreshes the document list", async function () {
    const patientId = "64a100000000000000000001";
    let uploadCompleted = false;
    const api = vi.fn(function respondToApi(url) {
      if (url.startsWith("/api/patients?")) {
        return Promise.resolve({ patients: [], pagination: { pages: 1 } });
      }
      if (url.startsWith("/api/documents?")) {
        const documents = uploadCompleted
          ? [{
            id: "64a100000000000000000002",
            originalName: "fictional-report.pdf",
            mimeType: "application/pdf",
            createdAt: "2099-12-01T10:00:00.000Z"
          }]
          : [];
        return Promise.resolve({ documents: documents });
      }
      return Promise.resolve({});
    });

    const apiUpload = vi.fn(async function uploadFile(_url, _formData, reportProgress) {
      uploadCompleted = true;
      reportProgress(100);
      return { document: { id: "64a100000000000000000002" } };
    });
    const helpers = frontendHelpers({ id: "receptionist", role: "receptionist" }, api);
    helpers.apiUpload = apiUpload;
    const browser = createBrowser("patients.html", helpers);
    const document = browser.dom.window.document;
    document.defaultView.HTMLElement.prototype.scrollIntoView = vi.fn();
    runScript(browser.context, "patients.js");

    await waitFor(function patientPageLoaded() {
      expect(api).toHaveBeenCalledWith("/api/patients?q=&page=1&limit=25");
    });
    await browser.context.openPatientDocuments(patientId, "Fictional Patient");

    const pdfFile = new browser.dom.window.File(
      [new Uint8Array([37, 80, 68, 70, 45])],
      "fictional-report.pdf",
      { type: "application/pdf" }
    );
    Object.defineProperty(document.getElementById("patientDocument"), "files", {
      configurable: true,
      value: [pdfFile]
    });
    fireEvent.submit(document.getElementById("documentForm"));

    await waitFor(function uploadCompletes() {
      expect(document.getElementById("documentMessage").textContent).toBe("Document uploaded.");
      expect(document.getElementById("documentsTableBody").textContent)
        .toContain("fictional-report.pdf");
    });
    expect(apiUpload).toHaveBeenCalledTimes(1);
    const formData = apiUpload.mock.calls[0][1];
    expect(formData.get("patientId")).toBe(patientId);
    expect(formData.get("file").name).toBe("fictional-report.pdf");
    expect(document.getElementById("documentUploadProgress").value).toBe(100);
  });

  it("archives patients from the owner interface without hard-deleting records", async function () {
    const patientId = "64a100000000000000000001";
    const api = vi.fn(function respondToApi(url, options) {
      if (url.startsWith("/api/patients?")) {
        return Promise.resolve({
          patients: [{
            id: patientId,
            name: "Fictional Patient",
            age: 34,
            gender: "Female",
            phone: "9876543210",
            blood_group: "B+",
            allergies: "None",
            medical_history: "Fictional test history"
          }],
          pagination: { pages: 1 }
        });
      }
      if (url === "/api/patients/" + patientId && options.method === "DELETE") {
        return Promise.resolve({});
      }
      return Promise.resolve({});
    });
    const helpers = frontendHelpers({ id: "owner", role: "owner" }, api);
    const browser = createBrowser("patients.html", helpers);
    runScript(browser.context, "patients.js");

    const document = browser.dom.window.document;
    await waitFor(function patientListLoads() {
      expect(document.querySelector('[data-archive="' + patientId + '"]')).not.toBeNull();
    });
    fireEvent.click(document.querySelector('[data-archive="' + patientId + '"]'));

    await waitFor(function archiveCompletes() {
      expect(api).toHaveBeenCalledWith("/api/patients/" + patientId, { method: "DELETE" });
      expect(document.getElementById("patientMessage").textContent).toBe("Patient archived.");
    });
  });

  it("books appointments using MongoDB ObjectIds as strings", async function () {
    const patientId = "64a100000000000000000001";
    const doctorId = "64a100000000000000000002";
    const api = vi.fn(function respondToApi(url) {
      if (url === "/api/patients?limit=100") {
        return Promise.resolve({ patients: [{ id: patientId, name: "Test Patient", phone: "1234567890" }] });
      }
      if (url === "/api/doctors") {
        return Promise.resolve({ doctors: [{ id: doctorId, name: "Test Doctor", specialization: "General" }] });
      }
      if (url.startsWith("/api/appointments?")) {
        return Promise.resolve({ appointments: [], pagination: { pages: 1 } });
      }
      return Promise.resolve({});
    });
    const helpers = frontendHelpers({ id: "receptionist", role: "receptionist" }, api);
    const browser = createBrowser("appointments.html", helpers);
    runScript(browser.context, "appointments.js");

    const document = browser.dom.window.document;
    await waitFor(function optionsLoad() {
      expect(document.querySelectorAll("#appointmentPatient option")).toHaveLength(2);
      expect(document.querySelectorAll("#appointmentDoctor option")).toHaveLength(2);
    });
    document.getElementById("appointmentPatient").value = patientId;
    document.getElementById("appointmentDoctor").value = doctorId;
    document.getElementById("appointmentDate").value = "2099-12-01";
    document.getElementById("appointmentTime").value = "10:00";
    document.getElementById("appointmentReason").value = "Fictional test visit";
    fireEvent.submit(document.getElementById("appointmentForm"));

    await waitFor(function appointmentSaved() {
      const createCall = api.mock.calls.find(function findCreate(call) {
        return call[0] === "/api/appointments" && call[1] && call[1].method === "POST";
      });
      expect(createCall).toBeDefined();
      expect(createCall[1].body.patientId).toBe(patientId);
      expect(createCall[1].body.doctorId).toBe(doctorId);
    });
  });
});

describe("clinical, pharmacy, and dashboard screens", function () {
  it("submits a prescription with a string appointment identifier", async function () {
    const appointmentId = "64a100000000000000000010";
    const patientId = "64a100000000000000000011";
    const api = vi.fn(function respondToApi(url) {
      if (url === "/api/appointments?status=booked") {
        return Promise.resolve({
          appointments: [{
            id: appointmentId,
            patientId: patientId,
            patientName: "Test Patient",
            doctorName: "Test Doctor",
            date: "2099-12-01"
          }]
        });
      }
      if (url === "/api/patients") {
        return Promise.resolve({
          patients: [{
            id: patientId,
            name: "Test Patient",
            age: 40,
            gender: "Female",
            blood_group: "O+",
            allergies: "None",
            medical_history: "Test only"
          }]
        });
      }
      if (url === "/api/consultations") return Promise.resolve({ consultations: [] });
      if (url === "/api/medicines") return Promise.resolve({ medicines: [] });
      if (url === "/api/bills") return Promise.resolve({ bills: [] });
      return Promise.resolve({});
    });
    const helpers = frontendHelpers({ id: "doctor", role: "doctor" }, api);
    const browser = createBrowser("clinic.html", helpers);
    runScript(browser.context, "clinic.js");

    const document = browser.dom.window.document;
    await waitFor(function appointmentsLoad() {
      expect(document.querySelectorAll("#consultationAppointment option")).toHaveLength(2);
    });
    document.getElementById("consultationAppointment").value = appointmentId;
    fireEvent.change(document.getElementById("consultationAppointment"));
    document.getElementById("consultationDiagnosis").value = "Fictional diagnosis";
    document.getElementById("consultationPrescription").value = "Fictional instructions";
    document.getElementById("consultationFollowUp").value = "2099-12-08";
    fireEvent.submit(document.getElementById("consultationForm"));

    await waitFor(function prescriptionSent() {
      const call = api.mock.calls.find(function findConsultation(requestCall) {
        return requestCall[0] === "/api/consultations" &&
          requestCall[1] && requestCall[1].method === "POST";
      });
      expect(call).toBeDefined();
      expect(call[1].body.appointmentId).toBe(appointmentId);
    });
  });

  it("submits inventory changes and does not show success when the API fails", async function () {
    const medicineId = "64a100000000000000000020";
    const api = vi.fn(function respondToApi(url, options) {
      if (url === "/api/appointments?status=booked") return Promise.resolve({ appointments: [] });
      if (url === "/api/medicines") {
        if (options && options.method === "POST") {
          return Promise.reject(new Error("Inventory service unavailable."));
        }
        return Promise.resolve({
          medicines: [{
            id: medicineId,
            name: "Fictional medicine",
            batch: "B1",
            expiry: "2099-12-31",
            stock: 4,
            price: 2,
            lowStockThreshold: 5,
            status: "Low stock"
          }]
        });
      }
      if (url === "/api/bills") return Promise.resolve({ bills: [] });
      return Promise.resolve({});
    });
    const helpers = frontendHelpers({ id: "chemist", role: "chemist" }, api);
    const browser = createBrowser("clinic.html", helpers);
    runScript(browser.context, "clinic.js");
    const document = browser.dom.window.document;

    await waitFor(function inventoryLoads() {
      expect(document.querySelectorAll("#inventoryUpdateMedicine option")).toHaveLength(2);
    });
    document.getElementById("medicineName").value = "Other medicine";
    document.getElementById("medicineBatch").value = "B2";
    document.getElementById("medicineExpiry").value = "2099-12-31";
    document.getElementById("medicineStock").value = "2";
    document.getElementById("medicinePrice").value = "3";
    fireEvent.submit(document.getElementById("medicineForm"));

    await waitFor(function showInventoryError() {
      expect(document.getElementById("medicineMessage").textContent)
        .toBe("Inventory service unavailable.");
    });
    expect(document.getElementById("inventoryUpdateMedicine").value).toBe("");
  });

  it("renders database-driven empty states and shows dashboard API errors", async function () {
    const api = vi.fn().mockRejectedValue(new Error("Dashboard API unavailable."));
    const helpers = frontendHelpers({ id: "owner", role: "owner" }, api);
    const browser = createBrowser("dashboard.html", helpers);
    runScript(browser.context, "dashboard.js");

    await waitFor(function dashboardShowsError() {
      expect(browser.dom.window.document.getElementById("dashboardMessage").textContent)
        .toBe("Dashboard API unavailable.");
    });
    expect(browser.dom.window.document.getElementById("totalPatients").textContent).toBe("—");
  });
});
