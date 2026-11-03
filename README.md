# CareFlow — Smart Clinic Management System

CareFlow is a staff-facing clinic operations application for patient records, appointments, prescriptions, pharmacy inventory, billing, and private medical documents. It is an educational portfolio project, not a certified medical product; it does not claim HIPAA or other clinical-compliance status.

## What is implemented

- Staff authentication with owner, doctor, receptionist, and chemist roles.
- Login role selection is checked against the stored account role; it never grants permissions.
- HttpOnly session cookies, CSRF protection, password hashing, and server-side session revocation.
- Same-origin Content Security Policy and other Helmet security headers.
- MongoDB persistence with Mongoose models and indexes.
- Validated REST endpoints for users, patients, appointments, prescriptions, inventory, billing, documents, and dashboard statistics.
- Role checks and doctor-to-patient/appointment scoping on the server.
- Private PDF, JPEG, and PNG uploads with file-size/type checks, signature checks, and authenticated downloads.
- A static HTML/CSS/JavaScript frontend served by Express locally or by Nginx in Docker.
- Automated backend unit/API tests and browser-workflow tests.

## Architecture

```text
Browser (HTML, CSS, JavaScript)
       | same-origin JSON, cookies, and multipart uploads
       v
Express REST API
       | Mongoose
       v
MongoDB replica set
```

The server connects to MongoDB before it accepts requests. Route files map URL paths to authentication, role checks, and named controller functions. Controllers validate inputs, apply resource-level authorization, use Mongoose models, and return JSON. Centralized error middleware produces safe client errors.

Medical documents are stored outside the public frontend directory. MongoDB stores their metadata; downloads pass through the authenticated API and patient-access checks. Local disk storage is appropriate for development and a single Docker instance. Multi-instance deployments should use a private shared/object-storage adapter and a malware-scanning process before serving files.

## Requirements and local setup

- Node.js 22 or newer.
- MongoDB running as a replica set (transactions are used for prescription and billing workflows).

```powershell
Copy-Item .env.example .env
npm ci
```

Set `MONGODB_URI` to a local replica set and replace the example `JWT_SECRET` with at least 32 random bytes. Set `UPLOAD_DIR` to a private directory outside the repository. Then create the first owner account and start the application:

```powershell
$env:INITIAL_OWNER_EMAIL = "owner@example.test"
$env:INITIAL_OWNER_PASSWORD = "replace-with-a-long-password"
$env:INITIAL_OWNER_NAME = "Clinic Owner"
npm run bootstrap-owner
npm start
```

Open [http://localhost:3000](http://localhost:3000). Do not use real patient information in development.
Do not open `index.html` directly from File Explorer: the login CSRF handshake and API require the app to be served over HTTP. The default local API and frontend origin is `http://localhost:3000`; Docker serves the frontend and proxies the API through `http://localhost:8080` by default.

For a local replica set, MongoDB must be started with replica-set support (for example `mongod --replSet rs0`) and initialized once with `rs.initiate()`. The default sample URI is `mongodb://127.0.0.1:27017/careflow?replicaSet=rs0`.

### Optional fictional demo accounts

`npm run seed` explicitly provisions fictional demo accounts; the application does not seed users automatically during startup. The shared demo password is `CareFlowDemo123!`. Demo accounts use `@careflow.local` addresses. Never use these accounts in a deployed environment; demo seeding is blocked in production unless explicitly overridden.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | No | Express port; defaults to `3000`. |
| `NODE_ENV` | No | Set to `production` for production cookie settings. |
| `MONGODB_URI` | Yes | MongoDB replica-set connection string. |
| `JWT_SECRET` | Yes | Random signing key containing at least 32 bytes. |
| `ACCESS_TOKEN_TTL` | No | Session lifetime such as `15m`, `1h`, or `1d`. |
| `COOKIE_SAME_SITE` | No | `strict` or `lax`; `none` is permitted only with production HTTPS cookies. |
| `FRONTEND_ORIGIN` | No | One allowed browser origin when frontend and API are hosted separately. Leave empty for same-origin hosting. |
| `UPLOAD_DIR` | No | Private upload directory outside the web root. |
| `INITIAL_OWNER_EMAIL` | Bootstrap only | Email for `npm run bootstrap-owner`. |
| `INITIAL_OWNER_PASSWORD` | Bootstrap only | Initial owner's password. |
| `INITIAL_OWNER_NAME` | Bootstrap only | Initial owner's display name. |
| `OPENAI_API_KEY` | No | Enables the optional symptom-summary provider. |
| `OPENAI_MODEL` | No | Optional provider model; defaults to `gpt-4o-mini`. |

Never commit `.env` or real credentials.

## Docker

Docker Compose starts MongoDB, initializes a single-node replica set, starts the API, and serves the existing frontend through Nginx. MongoDB data and private uploads use persistent named volumes. MongoDB is not published to the host by default.

1. Copy `.env.example` to `.env`.
2. Set `JWT_SECRET`, `MONGO_ROOT_USERNAME`, and `MONGO_ROOT_PASSWORD`. Use URL-safe characters for the Mongo credentials because Compose places them in the MongoDB URI.
3. Start the stack:

```powershell
docker compose up --build -d
```

4. Create an owner account inside the backend container:

```powershell
docker compose exec -e INITIAL_OWNER_EMAIL=owner@example.test -e INITIAL_OWNER_PASSWORD=replace-with-a-long-password -e INITIAL_OWNER_NAME="Clinic Owner" backend npm run bootstrap-owner
```

Open [http://localhost:8080](http://localhost:8080) (or the configured `FRONTEND_PORT`). The frontend and API share an origin through Nginx. Use HTTPS at a trusted reverse proxy before deploying to the internet. To stop the services while retaining data, run `docker compose down`. Removing named volumes permanently deletes the persisted database and uploaded documents.

The local upload volume is shared only by this backend service. A multi-instance deployment needs private shared/object storage and coordinated backups.

## API and authentication

The API is rooted at `/api`; the machine-readable OpenAPI contract is available at `/api/openapi.json`. The browser authenticates with an HttpOnly cookie rather than storing a JWT in browser storage. It first requests `/api/auth/csrf`, then sends the returned token in `X-CSRF-Token` for state-changing requests.

| Area | Main paths | Access |
|---|---|---|
| Authentication | `GET /auth/csrf`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | Login is public; logout and current-user routes require authentication. |
| Staff users | `POST /auth/register`, `/users`, `/users/register`, `/users/:id/status` | Owner only. |
| Patients | `/patients`, `/patients/:id` | Owner/receptionist; doctors can read assigned records. |
| Appointments | `/appointments`, `/appointments/:id` | Owner/receptionist/doctor, with write and record scoping. |
| Doctors | `GET /doctors` | Authenticated staff. |
| Prescriptions | `/prescriptions` and `/consultations` | Owner/doctor; doctor access is record-scoped. |
| Pharmacy and bills | `/medicines`, `/medicines/:id`, `/bills` | Owner/chemist; doctors may read inventory. |
| Dashboard | `GET /dashboard/stats` | Authenticated staff. |
| Medical documents | `POST /documents`, `GET /documents?patientId=...`, `GET /documents/:id/download` | Owner/receptionist and doctors with patient access. |
| Optional AI summary | `POST /ai/symptom-summary` | Owner/doctor; disabled until configured. |

## Tests and checks

```powershell
npm run lint
npm test
npm run test:coverage
```

The API suite creates an isolated in-memory MongoDB replica set and temporary upload directory using fictional data; it does not connect to the configured development or production database. Frontend tests run existing browser scripts in JSDOM. Coverage reports instrumented backend files; frontend interactions are verified by their separate DOM tests. No separate frontend bundler is required.

## Security and known limitations

- Role and record access are checked by the backend; frontend navigation checks are only for usability.
- Password hashes and document bytes are not returned by API responses.
- Uploaded file names are generated by the server; supported types are checked against MIME values and file signatures.
- Cookie authentication uses CSRF protection. Production requires HTTPS to protect secure cookies.
- The symptom-summary provider is optional; do not send names or identifying patient information to it.
- Local filesystem storage is not shared between multiple backend replicas. Configure private shared/object storage before scaling horizontally.
- This project has not undergone a formal security, privacy, accessibility, load, or clinical-safety audit.

## License

Private course/portfolio project unless the repository owner publishes a different license.
