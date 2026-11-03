# CareFlow Smart Clinic Management System — Project Audit

Audit date: 2026-11-03

## 1. Project Architecture

- **Frontend:** Static HTML pages, shared CSS, and vanilla browser JavaScript. There is no frontend framework or frontend build step.
- **Backend:** Node.js 22+ and Express 5 REST API.
- **Database:** MongoDB through Mongoose. Prescription and billing workflows use MongoDB transactions, so the database must support transactions (the documented local setup is a replica set).
- **Authentication:** bcrypt password hashes, JWTs in HttpOnly cookies, server-side session records/revocation, CSRF tokens, login rate limiting, and server-side role checks.
- **Persistence and uploads:** MongoDB stores users, patient records, appointments, prescriptions, inventory, bills, sessions, and document metadata. Document bytes are saved outside the public web root. Docker uses persistent volumes.
- **Other integrations:** An optional OpenAI-backed symptom-summary endpoint is disabled until configured.
- **Deployment:** Express serves the frontend locally; Docker deployment uses Nginx as a same-origin frontend/API proxy.

This is a full-stack application, not a frontend-only demo. It is an educational clinic workflow project and is not certified for clinical or regulatory compliance.

## 2. Bugs Found

| Bug ID | File / function | Root cause | Severity | Impact |
|---|---|---|---|---|
| CF-01 | `index.html`, `js/login.js`, `login()` | The login form had no role control, even though role selection was required. The server correctly derives permissions from the saved account, so simply trusting a browser-selected role would have been unsafe. | High | Users could not select their account role on the login screen, and a wrong-role selection could not be reported consistently. |
| CF-02 | `js/patients.js`, patient table actions | The backend already supported owner-only, non-destructive patient archiving, but the patient screen exposed no archive action. | Medium | Owners could not archive a patient from the application UI. |
| CF-03 | `server/app.js`, Helmet configuration | The app explicitly disabled Content Security Policy. The clinic page also relied on inline style attributes. | Medium | The browser had no CSP defense-in-depth against injected scripts. |
| CF-04 | `js/api.js`, `loadCsrfToken()` | The active login page was opened with `file://`; the relative `/api/auth/csrf` request therefore had no HTTP server origin. At the same time, no backend was listening because `.env` still had a placeholder JWT secret and there was no running local MongoDB replica set. Fetch failures during CSRF initialization were not explained with their URL. | High | Login could not fetch its CSRF cookie/token and displayed an unhelpful initialization/network error. |

No broken script references or additional reproducible workflow failures were found in the inspected local project. Existing API and browser tests cover the principal implemented workflows.

## 3. Bugs Fixed

| Bug ID | Fix | Files changed | Verification |
|---|---|---|---|
| CF-01 | Added a required role dropdown for owner, receptionist, doctor, and chemist. The frontend submits `expectedRole`; the server accepts only a permitted value and checks it against the authenticated account after checking the password. A mismatch returns the same generic sign-in error. The server still uses the stored account role for all authorization; caller-supplied `role` remains rejected. The demo note now says accounts must be seeded. | `index.html`, `js/login.js`, `server/validators.js`, `server/controllers/authController.js`, `docs/openapi.json`, `README.md`, `tests/frontend.test.js`, `tests/backend-unit.test.js`, `tests/api.test.js` | Frontend test checks the role options and login request. API tests check matching/mismatching roles, invalid credentials, and session creation. A browser snapshot confirmed the selector is visible and has all four roles. |
| CF-02 | Added an owner-only **Archive** action with confirmation. It calls the existing DELETE endpoint, which archives rather than hard-deletes the patient, preserving appointment and prescription references. Errors are displayed in the patient message area. | `js/patients.js`, `tests/frontend.test.js` | The new frontend test checks that archive invokes DELETE and reports success. The existing API workflow test verifies non-destructive archiving. |
| CF-03 | Enabled a same-origin CSP with scripts restricted to `'self'`; moved clinic page inline spacing into CSS classes. Added an API-header assertion and documented the policy. | `server/app.js`, `clinic.html`, `css/style.css`, `tests/api.test.js`, `README.md` | The API test asserts `script-src 'self'` and no `'unsafe-inline'`. Full test suite passes. |
| CF-04 | Detects `file://` before attempting a CSRF request, explains that CareFlow must be served over HTTP, and reports the exact same-origin CSRF/API URL for unreachable or non-JSON/error responses. CSRF, credentialed requests, cookies, CORS, and server-side authorization remain enabled. README setup instructions now warn against opening the HTML directly. | `js/api.js`, `README.md`, `tests/frontend.test.js`, `tests/api.test.js` | Frontend tests cover the file-origin error, HTTP 404, network failure, real CSRF/login request sequence, refresh session restoration, and logout. API tests cover successful/incorrect credentials, `/auth/me` restoration, CSRF, and session revocation. |

## 4. Remaining Bugs and Blockers

| Item | Status / why unresolved | Required action | Priority |
|---|---|---|---|
| Demo credentials | `CareFlowDemo123!` and demo email addresses are intentionally shown for local testing. Demo seeding is opt-in and guarded in production, but these credentials must not be used in a deployed environment. | Keep demo seeding disabled in production; remove or replace the demo note and rotate seeded demo passwords before deployment. | Medium |
| Production/privacy readiness | The README correctly describes this as an educational project. Local disk uploads are not shared across multiple backend replicas, and the project has no formal clinical-safety, privacy, accessibility, load, or compliance certification. | Before real clinic use, obtain the required legal/security review, define retention and backup procedures, add private shared/object storage and malware scanning, and validate operational controls. Do not enter real patient information until then. | High |
| Optional AI summary | The OpenAI integration is optional and was not live-tested because it requires a configured provider key. The UI warns not to include patient identifiers. | Configure and test the provider only with approved, non-identifying data and an appropriate privacy review. | Low |

## 5. Test Results

| Module / check | Result | Evidence |
|---|---|---|
| Login form, role selector, and CSRF initialization | **PASS** | Vitest/JSDOM verifies required-field validation, role options, request payload, same-origin credentialed CSRF/login handshake, file-origin rejection, network failure and HTTP 404 messages. Browser snapshot confirmed the dropdown is visible with all four roles. |
| Authentication, page refresh, and logout | **PASS** | API tests use an isolated in-memory MongoDB replica set; they verify normalized email, password hashing, CSRF, session revocation, matching/mismatching role assertions, rejection of caller-supplied `role`, successful `/auth/me` session restoration, and logout invalidation. Frontend tests cover refresh restore and logout request handling. |
| Patient management | **PASS** | API tests cover create, duplicate rejection, search, update, pagination, and non-destructive archive. A frontend test covers the owner archive action. |
| Appointments | **PASS** | API tests cover booking, conflicting-slot rejection, filters, rescheduling, cancellation, and doctor scoping. A frontend test covers patient/doctor selection and booking payload. |
| Consultation / prescription | **PASS** | The integrated receptionist-doctor-pharmacist API workflow saves a consultation and completes its appointment. The frontend test verifies the consultation payload. |
| Inventory | **PASS** | Validation/unit tests cover invalid stock and low-stock/expiry status. The API workflow adds and updates a batch. |
| Billing | **PASS** | The integrated API workflow checks the calculated bill total and corresponding stock deduction; the UI labels that billing deducts stock. |
| Dashboard | **PASS** | API workflow verifies patient, appointment, and revenue statistics; frontend test covers database-driven empty states and API errors. |
| Staff and access controls | **PASS** | API tests cover owner-only user administration, password hashing, activation/deactivation, and revoked sessions. |
| Documents | **PASS** | API tests cover private upload/download, invalid type/signature, unauthorized access, upload cleanup, and response headers. A frontend test covers upload progress and display. |
| Content Security Policy | **PASS** | API test checks the emitted CSP header and confirms inline scripts are not permitted. |
| JavaScript syntax | **PASS** | `npm.cmd run lint` — “Syntax checked 42 JavaScript files.” |
| Full automated suite | **PASS** | `npm.cmd test -- --reporter=dot` — 3 test files passed, 31 tests passed. The one expected error log is emitted by a test that deliberately simulates a database failure. |
| OpenAPI JSON | **PASS** | Parsed `docs/openapi.json` with Node.js after editing. |
| Git whitespace check | **PASS** | `git diff --check` completed without errors. |
| Local server startup | **PASS** | Generated a random JWT secret in the ignored local `.env`, configured a new `careflow_local_demo` database, started a loopback-only MongoDB 8.2.6 `rs0` replica set using the already-cached development binary, and started the supported `npm.cmd start` script. |
| HTTP health, frontend, and CSRF | **PASS** | `http://localhost:3000/api/health` returned `200 {"status":"ok","service":"careflow"}`; `/` served the login form; `/api/auth/csrf` returned 200 and a CSRF token with `SameSite=Strict`. |
| Live browser authentication | **PASS** | Browser login with invalid credentials displayed the generic error; documented local demo account then logged in and navigated to `dashboard.html`; `/api/auth/me` returned 200 with owner role after refresh; logout revoked the session and redirected to `/index.html`. The demo password was not printed in test output. |
| Docker build | **NOT RUN** | Docker is not installed. The local app is running without Docker. |

There is no build script in `package.json`; the frontend is served as static files.

## 6. Security Issues

### Resolved or verified

- Login role selection is only an account-role assertion. It cannot grant permissions; server authorization uses the role stored in MongoDB.
- Invalid passwords and role mismatches return the same generic sign-in error.
- The CSP is now enabled and disallows inline scripts.
- Existing controls were inspected and exercised by tests: bcrypt password hashes, HttpOnly session cookies, CSRF protection, session revocation, login rate limiting, backend route authorization, upload size/type/signature checks, and private upload storage.

### Remaining risks

- Demo credentials are intentionally present in the local UI and seed script. Never enable demo seeding or use those credentials in production.
- The project is not certified for healthcare compliance or clinical safety. Do not use real patient information without appropriate review and operational controls.
- Local filesystem uploads need private shared/object storage, backups, and malware scanning before scaling or production use.
- The optional AI integration was not tested with an external provider and must not receive identifying patient information.

## 7. Placement Interview Explanation

**Problem statement:** CareFlow supports everyday clinic work—staff sign-in, patient records, appointments, consultations, prescriptions, medicine inventory, billing, and medical documents—in one role-aware application.

**Architecture and request flow:** The browser loads static HTML/CSS/JavaScript and calls the same-origin Express REST API using JSON or multipart uploads. Express middleware checks the session and role, validates request data, and calls controllers. Controllers use Mongoose models to read or update MongoDB and return JSON for the UI.

**Authentication flow:** A staff member selects a role and submits an email/password. The selected role is only checked against the account; it is not trusted as authorization. The server verifies the bcrypt hash, creates a server-side session, and sends an HttpOnly cookie. The browser stores only the public user summary for navigation. State-changing requests also send a CSRF token. Every protected operation is authorized on the backend.

**Persistence and design decisions:** MongoDB persists clinic records. Appointment slot keys prevent duplicate doctor bookings. Prescription creation and appointment completion are transactional. Billing uses a transaction to create the bill and deduct stock together, and the UI explicitly tells the user this happens. Patient removal uses archival so existing appointment and prescription references remain valid. Uploaded files live outside the public web root; only their metadata is stored in MongoDB.

**Major modules:** Patient records/search/documents; appointment booking/rescheduling; consultations and prescriptions; inventory and low-stock/expiry status; billing; dashboard statistics; owner-managed staff; role-scoped access; optional symptom summarization.

**Limitations and production improvements:** Local setup requires a MongoDB replica set and secrets. Demo credentials are for local testing only. Local file storage is single-instance, external AI use needs privacy review, and the application is not a certified medical product. A production version needs security/privacy and clinical-safety review, managed secrets, backups, shared private storage with scanning, monitoring, and live deployment/browser testing.

## 8. Final Project Status

**READY FOR DEMO**

The local server and isolated MongoDB replica set are running. HTTP health, CSRF initialization, invalid login handling, successful demo login, dashboard navigation, session restoration after refresh, and logout/revocation were verified in the browser. The full automated suite and lint checks also pass. This is ready for a local fictional-data demo, not production or real patient data.

### Simple Hinglish next steps

Local demo ab `http://localhost:3000` par chal raha hai. Agar server band ho jaye, MongoDB replica set pehle start karke `npm.cmd start` chalao. `index.html` ko direct double-click mat karo; app ko HTTP server se kholo. Demo account production ke liye nahi hai, aur abhi sirf fictional data use karo.

## Git Safety

- Branch: `cursor/clinic-management-pages`
- Remote: `origin` points to `Smart-Hospital-Management-System/Smart_management_system`.
- The branch is diverged from its remote (local is one commit ahead and three behind).
- A merge is already in progress (`MERGE_HEAD` exists), with no unmerged index entries. This audit did not stage, commit, push, abort, or complete that merge.
- The modified files listed below are this audit's working-tree changes; review them before deciding how to conclude the existing merge.

Suggested commit message (do not commit until the existing merge is intentionally handled):

`Fix role-aware login, patient archiving, and CSP`
