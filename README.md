# CareFlow — Smart Clinic Management System

CareFlow is a staff-facing clinic operations app for patient records, appointments, consultations, pharmacy inventory, and billing.

This repository is intended as an engineering portfolio project. It demonstrates a REST API, SQLite persistence, JWT authentication, role-based access control, request validation, and a browser UI. It is **not** a certified medical product and does **not** claim HIPAA or clinical-compliance status.

**Author:** [Girish Bansal](https://github.com/Girish9777) · [LinkedIn](https://www.linkedin.com/in/girish-bansal-dev)

## Features

- Staff login with roles: owner, doctor, receptionist, chemist
- JWT-protected API routes and role checks on the server
- Patient create, search, and update with phone uniqueness
- Appointment booking, cancellation, completion, and doctor time-conflict checks
- Consultations and prescriptions tied to an appointment
- Optional AI symptom summary for clinicians (disabled until an API key is set)
- Medicine batches, low-stock and expiry flags, and billing that deducts stock
- Dashboard counts from the database
- Automated API tests and GitHub Actions CI

## Architecture

```
Browser UI (HTML/CSS/JS)
        |
        |  JSON + Bearer JWT
        v
Express API  (/api/*)
        |
        v
SQLite (node:sqlite)
```

The Node server also serves the static UI. Sensitive paths (`/server`, `/tests`, `.env`, database files) are not exposed.

### Request flow

Staff sign in through the browser, which stores the short-lived JWT in `sessionStorage`. Browser requests send that token as a bearer credential. Express verifies the token and current database user, applies role checks and field validation, then runs parameterized SQLite queries. The browser renders API responses with HTML escaping for text content.

### Project structure

```text
css/                 Shared responsive styles
data/                Local SQLite database (created on first startup)
docs/openapi.json    OpenAPI 3.0 API contract
js/                  Browser API client and page workflows
server/              Express app, database setup, and optional AI adapter
tests/               API workflow tests using an in-memory SQLite database
.github/workflows/   CI checks
```

## Technology stack

- Frontend: HTML, CSS, vanilla JavaScript
- Backend: Node.js 22+, Express
- Database: SQLite via `node:sqlite`
- Auth: bcryptjs password hashes, JWT (8-hour expiry)
- Tests: Node.js test runner
- CI: GitHub Actions

## Setup

Requirements: Node.js 22 or newer.

```bash
git clone <this-repository-url>
cd smart_management_system
copy .env.example .env   # Windows
# cp .env.example .env   # macOS/Linux
npm ci
npm start
```

Open [http://localhost:3000](http://localhost:3000).

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | No | Server port (default `3000`) |
| `JWT_SECRET` | Yes in production | Signing key for access tokens |
| `DATABASE_PATH` | No | SQLite file path (default `data/clinic.sqlite`) |
| `OPENAI_API_KEY` | No | Enables the symptom-summary endpoint |
| `OPENAI_MODEL` | No | OpenAI model name (default `gpt-4o-mini`) |

Never commit a real `.env` file.

### Local demo accounts

Seeded only for local development. Password for all: `clinic123`

| Username | Role |
|---|---|
| `owner` | Owner |
| `receptionist` | Receptionist |
| `doctor` | Doctor (Dr. Ananya Sharma) |
| `chemist` | Chemist |
| `rahul`, `priya`, `vikram` | Additional doctors |

Change these before any shared or production deployment.

## API overview

| Method | Path | Access |
|---|---|---|
| GET | `/api/health` | Public |
| POST | `/api/auth/login` | Public (rate limited) |
| GET | `/api/auth/me` | Authenticated |
| GET | `/api/dashboard/stats` | Authenticated |
| GET/POST/PUT | `/api/patients` | Owner, receptionist (doctors may GET) |
| GET | `/api/doctors` | Authenticated |
| GET/POST/PATCH | `/api/appointments` | Owner, receptionist, doctor (writes vary) |
| GET/POST | `/api/consultations` | Doctor/owner write; chemist may GET |
| POST | `/api/ai/symptom-summary` | Owner, doctor |
| GET/POST/PUT | `/api/medicines` | Owner, chemist (doctors may GET) |
| GET/POST | `/api/bills` | Owner, chemist |

Send `Authorization: Bearer <token>` after login.
The machine-readable OpenAPI 3.0 contract is served at [http://localhost:3000/api/openapi.json](http://localhost:3000/api/openapi.json). It can be imported into Postman or an OpenAPI viewer; this project does not bundle Swagger UI.

## AI summary

`POST /api/ai/symptom-summary` accepts `{ "symptoms", "relevantHistory" }` only, with 2,000-character limits. The optional provider call sends those manually supplied text fields to OpenAI when configured. Do not include names or identifying patient information, and only enable this integration when you have appropriate authorization and safeguards. The model is instructed not to diagnose or prescribe. Its output is labeled as a draft for clinician review. If `OPENAI_API_KEY` is missing, the API returns **503** and the rest of the clinic workflows still work. The live provider integration has not been tested without credentials.

## Testing

```bash
npm run lint
npm test
```

There is no separate frontend production bundler. The UI is static files served by Express.

## Security notes

- Passwords are hashed with bcrypt
- Role checks are enforced on the server, not only in the UI
- Login is rate limited
- Demo credentials are for local use
- This project stores example clinic data on a local SQLite file; treat it as non-production

## Known limitations

- Single-clinic SQLite file, not a hosted multi-tenant service
- No email, SMS, payments, or patient self-service portal
- AI is optional and off by default
- Session token is stored in `sessionStorage` (cleared when the tab session ends)
- No formal accessibility audit or load testing has been performed

## License

Private course/portfolio project unless the repository owner publishes a different license.
