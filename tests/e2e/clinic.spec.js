const { test, expect } = require("@playwright/test");

async function login(page, role) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(`${role}@browser.test`);
  await page.getByLabel("Account role").selectOption(role);
  await page.getByLabel("Password", { exact: true }).fill("BrowserTest123!");
  await page.getByRole("button", { name: "Sign in to your workspace" }).click();
  await expect(
    page.getByRole("heading", { name: `Welcome, Test ${role}` }),
  ).toBeVisible();
}

async function navigate(page, label) {
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("link", { name: label, exact: true }).click();
}

async function logout(page) {
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
}

test("complete patient, document, appointment, consultation, AI, and pharmacy workflow", async ({
  page,
}, testInfo) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const suffix = Date.now().toString();
  const patientName = `Fictional patient ${suffix}`;
  const phone = suffix.slice(-10);
  const nextDate = new Date(Date.now() + 3 * 86400000)
    .toISOString()
    .slice(0, 10);
  await login(page, "receptionist");
  await expect(
    page.getByText("Registered patients", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("dashboard.png"),
    fullPage: true,
  });
  await navigate(page, "Patients");
  await page.getByRole("button", { name: "+ Register patient" }).click();
  await page.getByLabel("Full name").fill(patientName);
  await page.getByLabel("Age", { exact: true }).fill("29");
  await page.getByLabel("Gender").selectOption("Female");
  await page.getByLabel("Phone number").fill(phone);
  await page.getByLabel("Blood group").selectOption("B+");
  await page.getByLabel("Allergies", { exact: true }).fill("None");
  await page.getByLabel("Medical history").fill("Fictional test history");
  await page
    .getByRole("button", { name: "Register patient", exact: true })
    .click();
  const patientRow = page.getByRole("row").filter({ hasText: patientName });
  await expect(patientRow).toBeVisible();
  await patientRow.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Age", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(patientRow).toContainText("30 years");
  await patientRow.getByRole("button", { name: "Documents" }).click();
  await page.getByLabel("Document", { exact: true }).setInputFiles({
    name: "fictional-report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nFictional test document\n%%EOF"),
  });
  await page.getByRole("button", { name: "Upload document" }).click();
  await expect(
    page.getByRole("cell", { name: "fictional-report.pdf" }),
  ).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  expect((await downloadEvent).suggestedFilename()).toBe(
    "fictional-report.pdf",
  );
  await navigate(page, "Appointments");
  await page.getByRole("button", { name: "+ Book appointment" }).click();
  await page
    .getByLabel("Patient", { exact: true })
    .selectOption({ label: `${patientName} · ${phone}` });
  await page
    .getByLabel("Doctor", { exact: true })
    .selectOption({ label: "Test doctor · Dermatology" });
  await page.getByLabel("Date", { exact: true }).fill(nextDate);
  const time = `${10 + (new Date().getSeconds() % 10)}:${suffix
    .slice(-2)
    .padStart(2, "0")
    .replace(/^[6-9]/, "3")}`;
  await page.getByLabel("Time", { exact: true }).fill(time);
  await page.getByLabel("Reason for visit").fill("Fictional itchy skin review");
  await page
    .getByRole("button", { name: "Book appointment", exact: true })
    .click();
  const appointmentRow = page.getByRole("row").filter({ hasText: patientName });
  await expect(appointmentRow).toContainText("booked");
  await appointmentRow.getByRole("button", { name: "Reschedule" }).click();
  await page
    .getByLabel("Reason for visit")
    .fill("Fictional rescheduled skin review");
  await page.getByRole("button", { name: "Save schedule" }).click();
  await expect(appointmentRow).toContainText(
    "Fictional rescheduled skin review",
  );
  await logout(page);
  await login(page, "doctor");
  await navigate(page, "Consultations");
  await page.getByLabel("Appointment", { exact: true }).selectOption({
    label: `${patientName} · Test doctor · ${nextDate} ${time}`,
  });
  await expect(
    page.getByText("Medical history: Fictional test history"),
  ).toBeVisible();
  await page.getByLabel("Follow-up date").fill(nextDate);
  await page
    .getByLabel("Clinical diagnosis")
    .fill("Fictional clinician assessment");
  await page
    .getByLabel("Prescription and care instructions")
    .fill("Fictional care instructions for testing");
  await page
    .getByRole("button", { name: "Save consultation & prescription" })
    .click();
  await expect(
    page.getByRole("row").filter({ hasText: patientName }),
  ).toContainText("Fictional clinician assessment");
  await navigate(page, "AI assistance");
  await page
    .getByLabel("Reported symptoms")
    .fill("Fictional itchy dry skin for two weeks.");
  await page.getByRole("button", { name: "Generate symptom summary" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "AI summary is not configured.",
  );
  await logout(page);
  await login(page, "chemist");
  await navigate(page, "Pharmacy & billing");
  await page.getByRole("button", { name: "+ Add medicine batch" }).click();
  await page.getByLabel("Medicine name").fill(`Test cream ${suffix}`);
  await page.getByLabel("Batch number").fill(`B${suffix}`);
  await page
    .getByLabel("Expiry date")
    .fill(new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10));
  await page.getByLabel("Stock quantity").fill("20");
  await page.getByLabel("Unit price (INR)").fill("12.50");
  await page.getByRole("button", { name: "Add batch", exact: true }).click();
  const medicineRow = page
    .getByRole("table", {
      name: "Medicine, Batch, Expiry, Stock, Unit price, Status, Action",
      exact: true,
    })
    .getByRole("row")
    .filter({ hasText: `Test cream ${suffix}` });
  await expect(medicineRow).toContainText("20");
  await medicineRow
    .getByRole("button", { name: "Update", exact: true })
    .click();
  await page.getByLabel("Stock quantity").fill("25");
  await page.getByRole("button", { name: "Update stock & price" }).click();
  await expect(medicineRow).toContainText("25");
  await page.getByLabel("Medicine batch", { exact: true }).selectOption({
    label: `Test cream ${suffix} / B${suffix} · 25 available · ₹12.50`,
  });
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Save bill & deduct stock" }).click();
  await expect(page.getByText("Total: ₹25.00")).toBeVisible();
  await expect(medicineRow).toContainText("23");
  await logout(page);
  await login(page, "owner");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Welcome, Test owner" }),
  ).toBeVisible();
  await navigate(page, "Patients");
  await page.getByLabel("Search by name or phone").fill(phone);
  await expect(
    page.getByRole("row").filter({ hasText: patientName }),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("row")
    .filter({ hasText: patientName })
    .getByRole("button", { name: "Archive" })
    .click();
  await expect(
    page.getByText(
      "No patients found. Register a patient or adjust your search.",
    ),
  ).toBeVisible();
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("owner administers staff and role restrictions survive direct navigation", async ({
  page,
}) => {
  await login(page, "owner");
  await navigate(page, "Staff & access");
  const suffix = Date.now();
  await page.getByLabel("Display name").fill(`New staff ${suffix}`);
  await page.getByLabel("Email address").fill(`new${suffix}@browser.test`);
  await page.getByLabel("Staff role").selectOption("receptionist");
  await page
    .getByLabel("Temporary password (at least 12 characters)")
    .fill("NewStaffPassword123!");
  await page.getByRole("button", { name: "Create account" }).click();
  const row = page.getByRole("row").filter({ hasText: `New staff ${suffix}` });
  await expect(row).toContainText("Active");
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Deactivate" }).click();
  await expect(row).toContainText("Inactive");
  await row.getByRole("button", { name: "Reactivate" }).click();
  await expect(row).toContainText("Active");
  await logout(page);
  await login(page, "chemist");
  await page.goto("/patients");
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
  await page.goto("/dashboard.html");
  await expect(
    page.getByRole("heading", { name: "Welcome, Test chemist" }),
  ).toBeVisible();
  const result = await page.request.get("/server/app.js");
  expect(result.status()).toBe(404);
  for (const resource of ["/.env", "/docs/start.txt", "/tests/api.test.js", "/package.json"]) {
    expect((await page.request.get(resource)).status()).toBe(404);
  }
  expect(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
  ).toBe(0);
});

test("failed patient loading can retry, routes survive refresh, and mobile navigation closes with Escape", async ({ page }, testInfo) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await login(page, "owner");
  let fail = true;
  await page.route("**/api/patients?*", async route => {
    if (fail) await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Fictional temporary service failure" }) });
    else await route.continue();
  });
  await navigate(page, "Patients");
  await expect(page.getByRole("alert")).toContainText("Fictional temporary service failure");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Patient directory" })).toBeVisible();
  if (testInfo.project.name === "mobile-build") {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(page.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeFocused();
    await expect(page.getByRole("button", { name: "Menu", exact: true })).toHaveAttribute("aria-expanded", "false");
  }
  await page.screenshot({ path: testInfo.outputPath("patients-verified.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
