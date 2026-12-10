# Smart Skin Clinic · React integration audit

Date: 10 December 2026

## Codebase findings

The original frontend consisted of six HTML pages, shared CSS, and eight browser scripts. Those screens used an existing Express API backed by MongoDB/Mongoose. The server separates routes, controllers, middleware, models, and appointment transition services. No local AI/ML model files, image-classification pipeline, patient login, or password-reset flow were implemented.

The existing clinical workflow comprises staff login, role-specific dashboards, patient registration/search/edit/archive, appointment booking/rescheduling/cancellation/completion, consultation/prescription creation, follow-up dates, medicine batch management, transactional billing, and private document uploads/downloads. Both `/consultations` and `/prescriptions` address the same clinical records.

Authentication already uses bcrypt, HttpOnly JWT cookies, database-backed revocable sessions, CSRF tokens, login rate limiting, and server-enforced owner/doctor/receptionist/chemist permissions. Doctors have appointment-based patient/document access. MongoDB transactions require a replica set. Files are stored privately outside the repository, with metadata in MongoDB, type/signature validation, and authenticated downloads.

The optional AI integration is a server-side text symptom-summary provider. It labels output for clinician review and is disabled without `OPENAI_API_KEY`. It does not diagnose uploaded photographs. No replacement model or artificial analysis result has been added.

## Implemented architecture

- Vite builds the React application from `frontend/`. React Router handles protected navigation, legacy bookmarks, and role restrictions; the backend remains authoritative.
- Auth context verifies `/auth/me` and keeps user state only in memory. Native Fetch includes cookies and CSRF headers, handles service/network failures, aborts obsolete resource loads, and refreshes only explicitly rejected CSRF tokens.
- Reusable form, field, table, notice, pagination, panel, and loading components support the clinical screens. Native constraints align with the existing validation schemas. Submitting forms disable repeated writes.
- Dedicated screens cover all original modules. Selectors traverse API pagination; consultation context retrieves the selected patient's record directly. Existing 100-record prescription history limits remain explicit.
- Express now serves only the compiled frontend and supports SPA routes. It no longer publishes the repository root. API responses use `Cache-Control: no-store`.
- Docker's frontend builds the bundle before copying it into Nginx. Nginx supports SPA routes, API proxying, and browser security headers. Development uses Vite's same-origin proxy. HTTPS remains required with production Secure cookies.
- Backend schema/business logic/API contracts are unchanged. A small error-middleware correction preserves intentional, safe AI 503 responses instead of masking them as generic 500 failures.
- Mongoose was updated within version 9, the development MongoDB test harness was updated, and vulnerable transitive dependencies were refreshed. The dependency audit reports zero known vulnerabilities at verification time.
- Obsolete HTML/DOM scripts and their DOM-emulation tests were replaced by React tests. CI now includes frontend lint/build and real-browser integration tests.

## Verification scope

Vitest runs existing authorization, validation, patient, scheduling, prescription, billing, dashboard, document, and error-path checks against an isolated MongoDB replica set. React tests cover server-verified sessions, role restrictions, expired sessions, connection retries, multipart requests, CSRF refresh, failed-form preservation, and successful AI summary rendering. Provider tests use controlled responses to validate the existing adapter without sending patient information externally.

Playwright starts the actual API with a disposable MongoDB replica set and fictional users. It exercises the production bundle on desktop/mobile, and React through the Vite proxy on desktop. The end-to-end workflow verifies patient create/edit/archive, document upload/download, appointment booking/rescheduling, clinician consultation with patient history, disabled AI feedback, medicine creation/update, stock deduction and receipts, staff activation/deactivation, session restoration, legacy routing, and direct-route restrictions. Browser artifacts are ignored by Git.

During browser verification, field labels were corrected for reliable accessible naming, empty notices were suppressed, and sign-in was standardized to the dashboard to prevent a previous role's route being retained after logout.

## Deployment boundaries

Live external AI inference requires a configured key and was not used for automated validation. Docker is not installed in the execution environment, so container builds cannot be verified locally. The application is suitable for a fictional-data portfolio demonstration; clinical/privacy certification, shared storage and malware scanning, backups, monitoring, and deployment-specific HTTPS configuration remain operational work.

See `README.md` for the architecture, environment variables, setup, commands, endpoint mapping, verification instructions, and existing backend limits.
