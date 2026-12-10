# Hospital Management | CareFlow Smart Clinic

A full-stack clinic application with a responsive React interface, role-based staff access, MongoDB persistence, and optional AI-assisted symptom documentation. It supports a receptionist → doctor → pharmacy workflow using real backend APIs.

## System architecture and technology stack

```text
React browser UI --> /api --> Express routes and controllers --> MongoDB replica set
                                |                         |
                                |                         +--> Private document storage
                                +--> Optional OpenAI symptom summary API
```

- **Frontend:** React, Vite, React Router, plain CSS, native Fetch. Route-level lazy loading separates screens. No UI framework or global state library.
- **Backend:** Existing Node.js / Express REST API, Zod validation, centralized error responses.
- **Database:** MongoDB / Mongoose. A replica set supports atomic prescription and billing transactions.
- **Authentication:** Existing bcrypt passwords, JWT HttpOnly cookies, server-side session revocation, CSRF protection, rate limits, role and record authorization. React verifies sessions through `/api/auth/me`; credentials, JWTs, and patient records are never persisted in browser storage.
- **AI:** Existing server-only OpenAI integration generates symptom summaries for clinician review. The original repository has **no image diagnosis model or image analysis endpoint**. Photographs are private patient documents; the app does not claim to diagnose them.

```text
frontend/
  index.html              Vite entry
  src/
    auth/                 Session context
    components/           Shell, forms, tables, feedback
    hooks/                Abortable API resource loading
    lib/                  Fetch, CSRF, pagination, private downloads
    pages/                Overview, patients, visits, consultations, AI, pharmacy, staff
    styles.css            Responsive layouts and components
    tokens.css            Shared design tokens
  dist/                   Generated production bundle (ignored)
server/
  routes/                 Existing REST endpoints and access requirements
  controllers/            Business workflows and response contracts
  middleware/             Authentication, CSRF, uploads, errors
  models/                 MongoDB schemas and indexes
  services/               Appointment transition rules
  ai.js                   Optional AI provider adapter
tests/                    Backend, React, and browser integration tests
docs/openapi.json         Existing API contract
```

During development Vite proxies `/api` to Express. For local production Express serves only `frontend/dist` with React Router fallback. In Docker Nginx serves the bundle and proxies `/api`. The original HTML/DOM-script frontend is replaced; old `.html` bookmarks redirect to React routes. Backend business logic, database schemas, and endpoint contracts are preserved.

## Features and permissions

| Feature                                                | Access                                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| Database-driven dashboard                              | All staff; patient lists and revenue remain role-scoped by the backend |
| Patient search, pagination, create/edit                | Owner/receptionist; doctors read assigned records                      |
| Non-destructive patient archive                        | Owner                                                                  |
| Private PDF/JPEG/PNG documents and downloads           | Owner/receptionist; doctors with patient access                        |
| Book, reschedule, cancel appointments                  | Owner/receptionist                                                     |
| Complete assigned visits                               | Doctor/owner                                                           |
| Consultations, prescriptions, history, follow-up       | Doctor/owner                                                           |
| AI symptom summary                                     | Doctor/owner; requires provider configuration                          |
| Read medicine inventory                                | Owner/chemist/doctor                                                   |
| Batch creation, stock/price updates, billing, receipts | Owner/chemist                                                          |
| Staff creation and activation/deactivation             | Owner                                                                  |

Screens include loading/empty states, retryable errors, submitting-form protection, validation, search, pagination, and mobile navigation. Server authorization remains authoritative. Patient and medicine selectors load all API pages. Consultation and prescription API aliases remain supported.

## Installation and setup

Clone the private repository with your authorized GitHub account, then enter its directory:

```sh
git clone https://github.com/Girish9777/hospital-management.git
cd hospital-management
```

Use **Node.js 22.12+ or Node 24 LTS**, npm, and MongoDB configured as a replica set. Automated tests use their own isolated MongoDB instances.

```powershell
Copy-Item .env.example .env
npm.cmd ci
```

`npm.cmd` avoids Windows PowerShell script execution-policy restrictions. On macOS/Linux use `npm`.

Set `MONGODB_URI` and a random `JWT_SECRET` containing at least 32 bytes in `.env`. Keep `UPLOAD_DIR` outside the repository and any public web root. For local MongoDB start `mongod --replSet rs0` and initialize it once with `rs.initiate()`. The sample URI is `mongodb://127.0.0.1:27017/careflow?replicaSet=rs0`.

Create the first owner explicitly:

```powershell
$env:INITIAL_OWNER_EMAIL = "owner@example.test"
$env:INITIAL_OWNER_PASSWORD = "replace-with-a-long-password"
$env:INITIAL_OWNER_NAME = "Clinic Owner"
npm.cmd run bootstrap-owner
```

Use **Staff & access** to create doctors, receptionists, and chemists. Startup intentionally fails when no active owner exists.

### Development

Run in two terminals:

```powershell
# Terminal 1: Express API with server restart on changes
npm.cmd run dev:server

# Terminal 2: Vite / React with hot reload
npm.cmd run dev
```

Open **http://127.0.0.1:5173**. Express runs on port 3000 by default. Use one hostname consistently: cookies distinguish `localhost` and `127.0.0.1`. The development proxy gives the browser one origin, so additional CORS settings are unnecessary.

### Production build / local demonstration

```powershell
npm.cmd run build
npm.cmd start
```

Open **http://localhost:3000**. Express serves the React build and API together. `npm run preview` previews the bundle only; it does not proxy the API. Use Express to verify the complete application.

For internet deployment use `NODE_ENV=production` and HTTPS. Production cookies are Secure and require HTTPS. Never deploy development secrets or demo accounts.

### Optional fictional demo accounts

`npm run seed` explicitly provisions fictional staff accounts with `@careflow.local` addresses and development-only password `CareFlowDemo123!`. Existing accounts are preserved. Seeding is blocked in production unless explicitly overridden. It does not populate real patient data.

## Repository data policy

Keep real patient records, private uploads, database backups, credentials, and local `.env` files outside Git. The included `.env.example` contains placeholders; replace them locally. `data/doctors.json` and automated test fixtures are fictional examples. The `.gitignore` excludes common secret files, database dumps, private clinical data directories, dependencies, caches, and generated output. Review staged changes before each commit: ignore rules do not remove files already present in Git history.

AI summaries send the symptoms and relevant history supplied by the clinician to the configured external provider. Use fictional data for demonstrations and review your clinic's consent and data-handling requirements before enabling that integration for clinical use. No trained ML weights, training dataset, or image-diagnosis model is included.

## Environment variables

| Variable                                                              | Purpose                                                                                                                            |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`                                                         | Required server-only replica-set connection string.                                                                                |
| `JWT_SECRET`                                                          | Required server-only random signing key, at least 32 bytes.                                                                        |
| `PORT`                                                                | Express port, default `3000`.                                                                                                      |
| `NODE_ENV`                                                            | `production` enables Secure cookies.                                                                                               |
| `ACCESS_TOKEN_TTL`                                                    | Existing session lifetime, default `15m`; supports `m`, `h`, `d`.                                                                  |
| `COOKIE_SAME_SITE`                                                    | Default `strict`, or `lax`; `none` requires HTTPS production cookies.                                                              |
| `UPLOAD_DIR`                                                          | Private file directory outside the repository; defaults to an OS temporary directory. Configure persistent storage for deployment. |
| `FRONTEND_ORIGIN`                                                     | Optional single allowed browser origin; leave empty for same-origin/proxy hosting.                                                 |
| `VITE_API_BASE_URL`                                                   | Public build-time API base, default `/api`. Never put credentials in any `VITE_` variable.                                         |
| `API_PROXY_TARGET`                                                    | Vite development proxy target; sample `http://127.0.0.1:3000`. Update when changing the API port.                                  |
| `INITIAL_OWNER_EMAIL`, `INITIAL_OWNER_PASSWORD`, `INITIAL_OWNER_NAME` | Explicit owner-bootstrap configuration only.                                                                                       |
| `OPENAI_API_KEY`                                                      | Optional server-only provider key enabling summaries.                                                                              |
| `OPENAI_MODEL`                                                        | Optional provider model, default `gpt-4o-mini`.                                                                                    |
| `MONGO_ROOT_USERNAME`, `MONGO_ROOT_PASSWORD`                          | Docker MongoDB credentials; use URL-safe values.                                                                                   |
| `FRONTEND_PORT`                                                       | Docker frontend port, default `8080`.                                                                                              |
| `ALLOW_DEMO_SEED` | Optional explicit override for demo seeding in production; leave unset for normal deployment. |
| `MONGOMS_VERSION`                                                     | Optional automated-test MongoDB version; useful for a cached binary.                                                               |
| `PLAYWRIGHT_CHANNEL`                                                  | Optional browser test channel, e.g. `msedge`.                                                                                      |

Vite reads `.env` at the repository root and exposes only `VITE_` variables. Rebuild when changing `VITE_API_BASE_URL`. Separate-origin deployment also needs the API origin allowed in the frontend host's CSP `connect-src`, matching cookie SameSite settings, and `FRONTEND_ORIGIN` on Express. Same-origin hosting is the included default.

## API contract

All original endpoints remain under `/api`. See `docs/openapi.json` or `GET /api/openapi.json`.

| Area             | Paths                                                              |
| ---------------- | ------------------------------------------------------------------ |
| Session / CSRF   | `/auth/csrf`, `/auth/login`, `/auth/logout`, `/auth/me`            |
| Staff            | `/users`, `/users/register`, `/users/:id/status`, `/auth/register` |
| Patients         | `/patients`, `/patients/:id`                                       |
| Scheduling       | `/doctors`, `/appointments`, `/appointments/:id`                   |
| Clinical records | `/consultations`, `/prescriptions`                                 |
| Pharmacy         | `/medicines`, `/medicines/:id`, `/bills`                           |
| Dashboard        | `/dashboard/stats`                                                 |
| Private files    | `/documents`, `/documents/:id/download`                            |
| AI documentation | `/ai/symptom-summary`                                              |

Mutations send `X-CSRF-Token` plus cookies. The shared client initializes CSRF once for concurrent requests and refreshes/retries only an explicit CSRF rejection before mutation execution. Other failed writes are never automatically retried. A 401 clears the in-memory user and returns to sign-in.

## Verification

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test
npm.cmd run test:coverage
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

Initial MongoDB/browser downloads require internet and can take time. To use an existing local cache and installed Edge on Windows:

```powershell
$env:MONGOMS_VERSION = "8.2.6"
$env:PLAYWRIGHT_CHANNEL = "msedge"
npm.cmd run test:e2e
```

Vitest validates API authorization, private documents, transactions, and React session/error/CSRF behavior. Playwright starts the actual API with a disposable replica set and fictional users, then exercises the production build on desktop/mobile and the Vite proxy on desktop. It covers patient create/edit/archive, uploads/downloads, booking/rescheduling, doctor consultation, AI unconfigured feedback, pharmacy updates/billing, staff activation, session restoration, and route restrictions. Tests do not use the configured clinic database or provider key. CI runs lint, build, Vitest, and browser checks.

## Docker

The frontend Dockerfile builds React in Node and copies only its output to Nginx. Compose persists MongoDB and private documents in named volumes. Docker is optional locally.

1. Configure `.env`, including `JWT_SECRET` and MongoDB credentials.
2. Run `docker compose up --build -d`.
3. Bootstrap the owner in the backend container:

```powershell
docker compose exec -e INITIAL_OWNER_EMAIL=owner@example.test -e INITIAL_OWNER_PASSWORD=replace-with-a-long-password -e INITIAL_OWNER_NAME="Clinic Owner" backend npm run bootstrap-owner
```

The backend can restart until bootstrap completes. The default frontend address is `http://localhost:8080`; **configure HTTPS before signing in**, because Compose uses Secure production cookies. `docker compose down` retains data; removing named volumes deletes the database and documents.

## Practical limitations

- Live AI responses require a provider key and network access. Automated tests do not incur inference charges.
- AI assistance summarizes reported symptoms; it does not classify images, diagnose, or recommend treatment.
- Prescription history is capped at the latest 100 records by the existing API. Staff administration uses an unpaginated endpoint.
- Expired sessions require sign-in again. The original backend has no refresh-token or password-reset workflow.
- Local document storage suits one backend instance; multiple instances need shared private/object storage, scanning, backups, and retention policies.
- This portfolio app has not undergone clinical, privacy, regulatory, accessibility, load, or independent security certification. Demonstrate with fictional data.

Private course/portfolio project unless the owner publishes a different license.
