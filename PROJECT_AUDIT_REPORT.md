# Hospital Management System - stabilization audit

Date: 10 December 2026. Target: `main` in `Girish9777/hospital-management`.

## Scope and baseline

The review covered the tracked React frontend, Express API, MongoDB models and transactions, authentication and authorization, server-side AI adapter, private document storage, tests, development configuration, Docker/Nginx deployment, OpenAPI contract, and CI. Existing Git history and the prior audit were inspected. The earlier report's success claims were treated as hypotheses and tested again.

The baseline installed the existing lockfile and passed lint, production build, all 30 existing Vitest tests, and `npm audit` with zero known vulnerabilities. The original six browser scenarios reproduced one failure: Vite answered `/server/app.js` with its HTML fallback and HTTP 200 while production Express returned 404. This was not backend-source exposure, but it violated the expected private-source response contract. Nine new API regressions failed before the implementation fixes; the other new cases extend previously absent coverage.

All database execution used disposable MongoDB replica sets, test-only staff accounts, fictional patient records, and private temporary upload directories. The configured clinic database and existing patient data were not used or modified. No external AI request was made.

## Actual architecture and feature inventory

| Area | Existing behavior retained | Verification |
|---|---|---|
| React application | Vite, React Router, lazy screens, shared forms/tables, responsive CareFlow identity | Build, React tests, real-browser workflows and screenshots |
| Staff authentication | Owner, doctor, receptionist, chemist; bcrypt; HttpOnly JWT cookies; revocable database sessions; CSRF | API role matrix, login/logout, expiry/revocation, owner provisioning, refresh and restart |
| Staff administration | Owner creates accounts and activates/deactivates staff | API tests, concurrent owner-deactivation regression, browser administration |
| Patient records | Register, view, search, edit, non-destructive owner archive, unique phone | API and browser CRUD, duplicate rejection, role checks, search, persisted restart |
| Doctors | Active staff profiles and specialization; appointment-based record access | Role matrix, assigned-record and slot tests, browser doctor selection |
| Appointments | Create, filter, reschedule, cancel, complete; unique doctor/date/time slot | API concurrency and stale-update regressions, browser workflow |
| Consultations | Prescription, diagnosis, care instructions, follow-up; transactional completion; both API aliases | API rollback/duplicates/pagination, doctor workflow and history |
| Documents | Private PDF/JPEG/PNG upload, size/signature validation, metadata, authorized download | API malformed/oversized/unauthorized/missing-file cases, browser upload/download |
| Inventory | Medicine batches, expiry, price, stock, low-stock threshold | API validation, stale-version and concurrent-sale tests, browser updates |
| Billing | Server-calculated medicine sale, receipt, transactional stock deduction, history | Concurrent sales, rollback, replay-key and currency regressions; browser receipt |
| Dashboard | Database-derived counts, upcoming visits, recent patients, stock and role-limited revenue | API scoped-count and currency checks; role-specific browser dashboards |
| AI assistance | Optional OpenAI text symptom documentation for clinician review | Controlled-provider success, malformed content, outage, timeout, absent configuration, rate limits; React rendering |
| Hosting | Express serves compiled assets; Vite proxies `/api`; Nginx serves Docker frontend | Browser checks for production bundle and Vite; container smoke job provided |

Patient login, password reset, payment settlement/status, image diagnosis, local ML weights, RAG, doctor working-hours calendars, appointment durations, multi-clinic operation, and video consultations were not implemented in the repository and were not invented for this audit. Exact slot uniqueness is verified; interval scheduling is outside the existing data model.

## Findings and implemented corrections

| Priority | Reproduced or inspected cause | Correction and evidence |
|---|---|---|
| P0 | A completed appointment could be edited; a stale reschedule could overwrite concurrent consultation completion | Completed visits reject schedule edits; updates compare original fields and version; appointment saves use optimistic concurrency. API regressions verify 409 and unchanged records. |
| P0 | Passwords above bcrypt's 72-byte input limit were accepted and silently truncated | Registration, login, and bootstrap validate UTF-8 bytes; existing hashes are untouched. ASCII and multibyte regression cases cover the limit. |
| P0 | Concurrent owners could deactivate each other after independent owner-count checks | Actor/target updates and session revocation now share a transaction. Concurrent requests leave one active owner. |
| P1 | Receptionists could bypass the UI and complete visits through a direct PATCH | Completion now requires an owner or the assigned doctor; a direct-request regression verifies 403 and a still-booked visit. |
| P1 | Repeated billing requests could deduct stock twice after a lost response | Optional per-staff replay keys have a unique partial index, payload checks, and transactional replay. The UI retains a pending sale key across an unchanged form retry. Concurrent replay produces one receipt. |
| P1 | An inventory form could overwrite stock changed by a sale | Responses expose a version; the UI sends expectedVersion. Billing increments the version and stale inventory writes return 409. |
| P1 | Consultation history stopped at 100, causing older prescribed visits to be offered again | Both history aliases are paginated; eligible visits are filtered on the server. Stable sorting prevents pagination ties from hiding records. |
| P1 | Document metadata stopped at 50 records | Authorized document lists and the React document panel now paginate. A 51-record regression verifies the last page. |
| P1 | Archived patients could receive new prescriptions; follow-up could predate the visit | Consultation transactions reject archived records and invalid follow-up ordering. The browser date control follows the selected visit. Historical records remain stored. |
| P1 | UTC date slicing disagreed with local clinic days | Scheduling, expiry, and dashboard dates use configurable CLINIC_TIME_ZONE; session responses supply the same timezone to React. Tests cover midnight boundaries in India and another timezone. |
| P1 | AI calls could wait indefinitely; null/object content could crash downstream rendering; network errors returned inconsistent failures | Provider requests have a timeout and JSON output request, bounded typed response validation, fixed review disclaimer, safe 503 failures, and per-account rate limiting. |
| P1 | A multibyte CSRF cookie could pass the character-length check but crash timingSafeEqual | Comparison validates byte lengths first. The malformed token now yields 403. |
| P1 | Missing private file bytes produced an inconsistent response that could include a local filesystem path | Download callback returns a consistent safe JSON 404; stream errors delegate to centralized handling. |
| P1 | Uppercase ObjectIds bypassed the self-deactivation comparison | Normalize the identifier before comparing; the regression retains the owner's active account. |
| P1 | Numeric coercion accepted blank/null/boolean stock or prices and prices with fractional paise | Numeric inputs accept real numbers or nonblank numeric strings, reject coercion edge cases, and enforce currency precision. Billing calculates in paise and rounds revenue output. |
| P1 | Doctor dashboard patient counts included unassigned patients | Counts use the same authorized active-patient filter as the recent-record list. Doctor/chemist metric labels match their available data. |
| P1 | Account creation aliases did not share a limiter, while repeated staff-list reads consumed it | Both write aliases share the authenticated management limiter; reads do not consume that budget. API regression verifies cross-alias limiting. |
| P1 | Authenticated Docker replica set had no internal authentication keyfile; bootstrap required entering a restarting container | A persistent restricted keyfile is created by the MongoDB wrapper, initialization is bounded, and setup uses a one-off bootstrap container. Container runtime verification passed in GitHub CI; evidence is recorded below. |
| P1 | First requests could race database index initialization; invalid token lifetimes failed only at sign-in | Connection waits for model indexes and configuration validation occurs before serving requests. Actual server/bootstrap/restart tests verify the startup path. |
| P2 | Vite returned private-source URLs as HTTP 200 frontend pages | A development/preview guard rejects reserved source paths; filesystem access is constrained. Production and development browser tests check 404s. Nginx has matching rejection rules. |
| P2 | Old resource results could be displayed after a patient/query change | Abort obsolete reads and bind rendered state to its resource path. A delayed-response React regression verifies the newer patient remains visible. |
| P2 | Removing the last row on a page left pagination out of range | Pagination returns to the last available page. React regression verifies the adjustment. |
| P2 | Mobile navigation lacked Escape handling; horizontally scrolling empty tables clipped their status text | Escape closes the menu and returns focus. Empty notices render outside the scroll area; tables are keyboard-focusable regions. Browser navigation and screenshot review cover these states. |
| P2 | Dependency installation attempted an unnecessary large MongoDB download | Project configuration disables install-time database downloads and pins test MongoDB 8.2.6; CI caches that version. An explicit compatible binary can be supplied offline. |

## Executed validation

- `npm ci`: completed against the existing lockfile after disabling the unnecessary database postinstall download. No framework or production dependency was added.
- `npm run lint` and `npm run build`: passed after implementation.
- Baseline Vitest: 30 passed. The coverage run passed 74 tests across five test files before the final permission and accessibility-label regressions were added; GitHub CI subsequently passed all 76 cases. Instrumented backend line coverage: 86.74%; branch coverage: 75.75%. Child-process startup behavior is verified separately and is not counted as in-process coverage.
- Baseline Playwright: 5 passed, 1 failed. Expanded browser run: 12 passed across desktop build, mobile build, tablet build, and desktop Vite; includes complete clinic workflow, administration/permissions, refresh, service failure/retry, private-source rejection, menu keyboard behavior, and no observed uncaught page exceptions or viewport overflow in those flows.
- The actual `server/index.js` and `bootstrap-owner.js` were executed in child processes against a disposable replica set. Startup refused an empty owner table, bootstrap created the owner, duplicate bootstrap refused changes, and records and sessions survived an API restart.
- `npm audit`: zero known dependency vulnerabilities at execution time.
- Compose and workflow YAML parse successfully; `bash -n scripts/mongo-entrypoint.sh` passes. Local Docker is unavailable. The GitHub CI container job successfully built both images and verified the authenticated replica set, bootstrap, frontend/API proxy, private-source rejection, and owner authentication in disposable containers.
- Screenshots were inspected for mobile patient records and the tablet dashboard; generated screenshots/traces, coverage, uploads, and local configuration remain ignored.

## API compatibility and operational boundaries

Existing endpoints and role boundaries remain. Additive changes include clinicTimeZone on session responses, pagination for consultations/documents, unprescribed appointment selection, medicine version/expectedVersion, and the optional Idempotency-Key billing header. See `docs/openapi.json` and `README.md` for their contracts. Completed-visit edits, archived-patient prescriptions, imprecise prices, invalid numeric coercion, and overlong passwords now return errors deliberately.

Passwords previously stored using more than 72 UTF-8 bytes require administrator-assisted replacement; no automatic hash migration or patient-data rewrite is performed. Bill replay protection survives retries only when the client reuses the same key; the UI's pending key is in memory and a browser refresh starts a new form. Older inventory clients may omit expectedVersion and retain the original absolute-stock update semantics.

Live paid-provider inference, clinical quality, external-provider availability, independent security/privacy certification, production HTTPS browser behavior, load testing, and multi-instance storage are not established by controlled local tests. AI text is always marked for clinician review. No real patient data was sent to a provider. Staff listing is still unpaginated, and uploads require operational backups, access controls, and scanning before real clinical deployment.

## Final verification record

Local verification: the full 75-test Vitest suite passed, followed by one additional passing direct-API receptionist-permission regression (76 test cases in the final source); lint and production build passed; dependency audit and Gitleaks working-source scan each reported zero findings. The final Playwright run passed all 12 scenarios on desktop, tablet, mobile, and Vite after the empty-state and accessibility-label corrections. The mobile empty state was visually rechecked. MongoDB postinstall was separately executed and confirmed that project configuration skips its download.

GitHub application CI verified all 76 tests and all 12 browser scenarios on Node 22/Chromium: https://github.com/Girish9777/hospital-management/actions/runs/48576232104 .

Both application and container jobs passed in https://github.com/Girish9777/hospital-management/actions/runs/48576232104 : both Docker images built, authenticated MongoDB replica-set initialization and owner bootstrap succeeded, the production stack started, frontend/API proxy and source rejection passed, and owner authentication succeeded. The initial run had correctly rejected an overlong generated CI fixture password; the generator now emits 64-character disposable credentials. No existing database or password was changed to accommodate the test.

Docker execution was verified on the disposable Linux CI runner, not on this Windows host. Live AI inference and production HTTPS browser authentication remain unverified as described above.
