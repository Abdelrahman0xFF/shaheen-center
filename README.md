# Shaheen Center Management System (`سنتر شاهين`)

> **Arabic RTL-first, mobile-friendly multi-branch educational center management platform** — covering administration, conflict-free academic scheduling, encrypted student records, sub-second QR reception attendance, in-center fee collection, daily cash drawer closing, and immutable audit logging.

---

## Table of Contents

- [Key Features (Active MVP)](#key-features-active-mvp)
- [Tech Stack](#tech-stack)
- [Architecture & Project Structure](#architecture--project-structure)
- [Security & Data Integrity Invariants](#security--data-integrity-invariants)
- [Roles & Access Control (RBAC)](#roles--access-control-rbac)
- [REST API Overview](#rest-api-overview)
- [Getting Started](#getting-started)
- [Available Scripts](#available-scripts)
- [Testing & Verification Gate](#testing--verification-gate)
- [Documentation & UML / ERD Diagrams](#documentation--uml--erd-diagrams)
- [Team Ownership (Vertical Slices)](#team-ownership-vertical-slices)

---

## Key Features (Active MVP)

### 1. Authentication & Session Security

- Login via normalized Egyptian phone number or case-insensitive email (`username`) with `bcryptjs` verification and timing equalization.
- Brute-force protection: **5 failed attempts** trigger an automatic **15-minute lockout** (`423 ACCOUNT_LOCKED`) with audit logging.
- Short-lived HS256 **JWT access tokens** (stored in memory only) paired with **48-byte opaque HttpOnly refresh cookies** (`SameSite=Lax`, `Path=/api/auth`) with SHA-256 hashing, token rotation, 10-second concurrent race grace, and replay-attack family revocation.
- Immediate access-token invalidation via `User.tokenVersion` on role changes, branch reassignments, deactivations, or password resets.

### 2. Multi-Branch Organization & Governance

- Manage **Branches** and **Rooms** (with positive capacity enforcement) and assign staff to specific branches via `UserBranch`.
- Manage **Academic Terms** (at most one active term), **Holidays** (including exceptional dates), and global **System Settings** (e.g., `late_threshold_minutes`).
- **Immutable Audit Log (`AuditLog`)** capturing `before`/`after` snapshots, actor, action, entity, and IP address — strictly read-only for `ADMIN`.

### 3. Conflict-Free Academic Operations

- Manage **Instructors** (`PERCENTAGE`, `PER_SESSION`, or `MONTHLY_SALARY`), **Courses** (fixed-point `Decimal(10, 2)` EGP fees), and recurring **Groups**.
- Automatic **Room & Instructor Schedule Conflict Detection** (`409 SCHEDULE_CONFLICT`) against both active group templates and future sessions (back-to-back slots allowed).
- Bulk **Session Generation** (up to 366 days) with DST-safe `Africa/Cairo` → UTC conversion that automatically skips configured holidays.
- Single-session **Cancel** and **Reschedule** (with conflict re-check and automatic `SESSION_CHANGE` notification logging).

### 4. Students, Privacy & Enrollments

- Student registration with automatic **Parent/Guardian upsert**, Egyptian phone normalization, and duplicate active-student prevention.
- **National ID Privacy:** 14-digit National IDs are encrypted at rest with **AES-256-GCM** and indexed via keyed **HMAC-SHA256 blind indexes** — strictly accessible/searchable by `ADMIN` only and stripped for all other roles.
- Cryptographically random 24-byte `base64url` **QR tokens**, printable QR ID cards, QR regeneration (audited), and **soft delete only** (`deletedAt`).
- Group **Enrollments & Transfers** enforcing student schedule conflict checks and `min(group.capacity, room.capacity)`, with audited `ADMIN`-only capacity overrides.

### 5. Sub-Second QR Reception & Attendance Engine

- Live **Reception Kiosk** supporting both webcam QR scanning (`jsQR`) and USB HID keyboard-wedge barcode scanners.
- Transactional session locking (`FOR UPDATE`) and `UNIQUE(sessionId, studentId)` guaranteeing **one-time attendance per session** (`PRESENT` or `LATE`) in **< 1 second p95**.
- Instant **Subscription Status Badge** (`PAID` / `DUE` / `EXPIRED`) on scan with one-click `QuickPaymentModal` launch, plus audio/visual feedback.
- Audited **Manual Attendance** (`PRESENT`, `LATE`, `ABSENT`, `EXCUSED`) and atomic **Session Close** that marks un-scanned enrolled students `ABSENT` and asynchronously logs idempotent `ABSENCE` notifications.

### 6. Finance, Daily Cash Closing, KPI Dashboard & Notification Logs

- In-center subscription **Payments** (`CASH`, `VODAFONE_CASH`, `INSTAPAY`, `CARD`, `OTHER`) stored as `Decimal(10, 2)` EGP with unique receipts (`RCP-YYYYMMDD-XXXXXX`) and **80mm Thermal / A4** print templates.
- **Closed-Drawer Void Protection:** Payments are never hard-deleted; `ADMIN` and `BRANCH_MANAGER` may void unlocked `COMPLETED` receipts with a mandatory reason (`409 PAYMENT_IN_CLOSED_DRAWER` once locked).
- **Daily Cash Closing:** Preview and lock per-secretary, per-branch daily cash and digital totals (`CashClosing`), linking settled receipts atomically.
- **Branch-Scoped KPI Dashboard:** Active students, today's attendance, today's revenue, monthly revenue, and today's sessions.
- **Idempotent Notification Logging:** Renders editable Arabic `MessageTemplate` placeholders (`{{variable}}`), respects `Parent.optedOutTypes`, and persists deduplicated `Notification` rows (`SENT_MOCK` / `QUEUED`).

> **MVP Scope Note:** Live external WhatsApp/Zagel HTTP dispatch, Redis/BullMQ queues, cron schedulers, student self-service online checkout, offline IndexedDB sync, and Docker deployment are deferred to Post-MVP (see [docs/SRS.md §11](./docs/SRS.md#11-system-evolution)).

---

## Tech Stack

| Layer                    | Technologies                                                                                                     |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------- |
| **Frontend (`client/`)** | React 19, Vite 6, Tailwind CSS v4, React Router v7, Axios, Lucide React, `jsQR`, `qrcode.react` (Arabic RTL PWA) |
| **Backend (`server/`)**  | Node.js (ESM), Express 4, Zod 4, `jsonwebtoken`, `bcryptjs`, `helmet`, `express-rate-limit`, `cors`, `morgan`    |
| **Database & ORM**       | PostgreSQL 15+, Prisma ORM 6 (migration-first workflow, 21 models, 9 enums, partial unique indexes)              |
| **Testing & Tooling**    | Vitest, React Testing Library, jsdom, Supertest, `@vitest/coverage-v8`, Prettier 3                               |

---

## Architecture & Project Structure

The backend follows a strict layered request pipeline:  
`Route → Middlewares (verifyTrustedOrigin, rateLimiter, authenticate, authorizeRoles, enforceBranchScope, validate) → Thin Controller → Service (Business Logic & Prisma) → PostgreSQL`.

```text
shaheen-center/
├── client/                         # React 19 + Vite + Tailwind v4 SPA (Arabic RTL)
│   └── src/
│       ├── api/                    # Shared Axios client + domain API modules
│       ├── components/             # ProtectedRoute, QuickPaymentModal, ui/* primitives
│       ├── config/                 # Role-based route access definitions
│       ├── context/                # AuthContext (in-memory JWT + silent refresh)
│       ├── layouts/                # MainLayout (RTL sidebar/header shell)
│       ├── pages/                  # admin/, academic/, students/, attendance/, finance/
│       └── utils/                  # Cairo/EGP formatters, thermal/A4 printTemplates, scanFeedback
├── server/                         # Express 4 + Prisma REST API (Node.js ESM)
│   ├── prisma/                     # schema.prisma, migrations/, seed.js
│   ├── scripts/                    # backup-db, restore-db, verify-backup, test-db, seed-demo
│   └── src/
│       ├── config/                 # Strict env validation & Prisma singleton
│       ├── controllers/            # 15 HTTP controllers (no Prisma queries)
│       ├── middlewares/            # Auth, RBAC, branch scope, Zod validate, rate limiters, errors
│       ├── routes/                 # 15 REST route modules mounted under /api
│       ├── services/               # 15 vertical-slice services + colocated *.test.js
│       ├── utils/                  # auditLogger, encryption, branchAccess, dateTime, token, redact
│       └── validators/             # Zod request validation schemas + tests
├── docs/                           # SRS, Architecture/Security specs, ERD, and draw.io diagrams
│   └── diagrams/drawio/            # 6 validated UML 2.5 & Crow's Foot ERD .drawio workbooks
├── tasks/                          # Per-member vertical-slice task checklists
└── AGENTS.md                       # Mandatory architectural rules & verification gate
```

---

## Security & Data Integrity Invariants

1. **UTC Storage / Cairo Display:** All timestamps are persisted in UTC and formatted in `Africa/Cairo`; all money uses `Decimal(10, 2)` EGP.
2. **National ID Privacy:** AES-256-GCM encryption + HMAC-SHA256 blind index; strictly stripped for non-`ADMIN` roles.
3. **Soft Delete & Void Only:** `Student` (`deletedAt`) and `Payment` (`status: 'VOIDED'`) rows are never hard-deleted.
4. **Immutable Audit Trail:** All sensitive mutations write to `AuditLog`; no `UPDATE` or `DELETE` endpoints exist.
5. **Multi-Branch Isolation:** `BRANCH_MANAGER` and `SECRETARY` queries are strictly filtered by `req.branchScope`.
6. **Non-Blocking Notifications:** Arrival and absence notifications are logged asynchronously with deterministic `idempotencyKey` values.
7. **QR Uniqueness & Performance:** Random 24-byte `base64url` tokens + `@@unique([sessionId, studentId])` keeping QR scans **< 1s p95**.

---

## Roles & Access Control (RBAC)

| Role                 | Scope                 | Core Capabilities                                                                                                                                                                                          |
| :------------------- | :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`ADMIN`**          | All branches (`null`) | Full governance: branches, rooms, staff, passwords, terms, holidays, settings, audit logs, National ID search/decryption, capacity overrides, message templates, plus all operational features.            |
| **`BRANCH_MANAGER`** | Assigned branches     | Rooms, instructors, courses, groups, session generation, student soft-delete, payment voiding, daily closing, reception, and branch KPI dashboard.                                                         |
| **`SECRETARY`**      | Assigned branches     | Reception QR scanner, manual attendance, session close/cancel/reschedule, student registration & QR cards, enrollments/transfers, in-center payments, receipts, daily cash closing, and notification logs. |
| **`INSTRUCTOR`**     | Own courses/sessions  | View own courses, sessions, attendance sheets, and minimal enrolled student lists.                                                                                                                         |
| **`STUDENT`**        | Own account (`/my`)   | Authenticated minimal account page (`/my`).                                                                                                                                                                |

---

## REST API Overview

All endpoints are mounted under `/api` (plus `GET /api/health`) and return a uniform JSON envelope (`{ success, message, data, meta }` or `{ success: false, error: { code, message, details } }`):

| Base Path            | Module                                                             | Owner       |
| :------------------- | :----------------------------------------------------------------- | :---------- |
| `/api/auth`          | Login, refresh rotation, logout, logout-all, `/me`                 | M1 — Ezzat  |
| `/api/staff`         | Staff CRUD, activate/deactivate, password reset (`ADMIN`)          | M1 — Ezzat  |
| `/api/branches`      | Branches & branch rooms CRUD                                       | M1 — Ezzat  |
| `/api/settings`      | Global settings, academic terms, holidays, immutable audit logs    | M1 — Ezzat  |
| `/api/instructors`   | Instructor profiles & pay configurations                           | M2 — George |
| `/api/courses`       | Course catalog & EGP fees                                          | M2 — George |
| `/api/groups`        | Groups, conflict detection, holiday-aware session generation       | M2 — George |
| `/api/sessions`      | Session listing, details, cancel, reschedule                       | M2 — George |
| `/api/students`      | Student CRUD, encrypted National ID, soft-delete, QR cards/regen   | M3 — Marco  |
| `/api/enrollments`   | Available groups, enrollment, status updates, transfers, overrides | M3 — Marco  |
| `/api/attendance`    | Reception sessions, QR scan, manual mark, session close, sheets    | M4 — Mazen  |
| `/api/payments`      | In-center payments, receipts, subscription status, voiding         | M5 — Atef   |
| `/api/closings`      | Daily cash closing preview, confirm/lock, history                  | M5 — Atef   |
| `/api/dashboard`     | Branch-scoped KPI summary                                          | M5 — Atef   |
| `/api/notifications` | Notification log & Arabic message templates                        | M5 — Atef   |

---

## Getting Started

### 1. Prerequisites

- **Node.js** `>= 20`
- **PostgreSQL** `>= 15` running locally

### 2. Install Dependencies

```bash
npm run install:all
```

### 3. Configure Environment Variables

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Edit `server/.env` and configure:

- `DATABASE_URL` — PostgreSQL connection string
- `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE` — HS256 access-token signing configuration
- `ENCRYPTION_KEY` — 64-character hex string (32 bytes) for AES-256-GCM National ID encryption
- `BLIND_INDEX_SECRET` — secret key for HMAC-SHA256 National ID blind indexing
- `CLIENT_URL` / `TRUSTED_ORIGINS` — allowed frontend origin(s), e.g., `http://localhost:5173`

### 4. Apply Migrations & Seed Database

```bash
npm run db:migrate
npm run db:seed
```

### 5. Start Development Servers

Open two terminals:

```bash
npm run dev:server   # Express API on http://localhost:5000
npm run dev:client   # Vite React SPA on http://localhost:5173
```

Verify the backend is healthy at `GET http://localhost:5000/api/health`.

---

## Available Scripts

| Command                                                                 | Description                                                                                |
| :---------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `npm run install:all`                                                   | Install dependencies for both `server/` and `client/`                                      |
| `npm run dev:server` / `npm run dev:client`                             | Run Express API (`5000`) or Vite client (`5173`) in watch mode                             |
| `npm run format` / `npm run format:check`                               | Format entire monorepo with Prettier / verify formatting                                   |
| `npm run verify`                                                        | Run full verification gate (`format:check`, `db:validate`, `check:server`, `build:client`) |
| `npm run test:unit`                                                     | Run colocated Vitest unit tests for both `server/` and `client/`                           |
| `npm run test:integration`                                              | Run PostgreSQL/Supertest integration test suite (`server/`)                                |
| `npm run test:coverage`                                                 | Generate V8 test coverage reports for `server/` and `client/`                              |
| `npm run db:validate` / `npm run db:generate`                           | Validate `schema.prisma` / regenerate `@prisma/client`                                     |
| `npm run db:migrate` / `npm run db:seed` / `npm run db:studio`          | Run Prisma dev migrations, seed initial data, or launch Prisma Studio                      |
| `npm run db:backup` / `npm run db:restore` / `npm run db:verify-backup` | Run PostgreSQL backup, restore, and verification scripts                                   |

---

## Testing & Verification Gate

Before opening a pull request or marking a task complete, run:

```bash
npm run format
npm run verify
npm run test:unit
```

See [docs/TESTING.md](./docs/TESTING.md) for unit-testing standards, mocking rules, deterministic timers, and critical-invariant test requirements.

---

## Documentation & UML / ERD Diagrams

| Document                                               | Description                                                                                                  |
| :----------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| [docs/SRS.md](./docs/SRS.md)                           | Complete 14-section Software Requirements Specification (aligned strictly to active MVP)                     |
| [docs/diagrams/README.md](./docs/diagrams/README.md)   | Index of all 6 validated `.drawio` workbooks (Crow's Foot ERD, UML Class, Use Case, and 8 Sequence Diagrams) |
| [docs/ERD.md](./docs/ERD.md)                           | Database Entity-Relationship reference, partial unique indexes, and enums                                    |
| [docs/AUTHENTICATION.md](./docs/AUTHENTICATION.md)     | JWT, HttpOnly refresh cookie rotation, replay detection, and lockout specification                           |
| [docs/AUTHORIZATION.md](./docs/AUTHORIZATION.md)       | RBAC roles, middleware order, branch/ownership scoping, and 403/404 policy                                   |
| [docs/SECURITY.md](./docs/SECURITY.md)                 | Security hardening, redaction, and threat mitigations                                                        |
| [docs/UI_DESIGN_SYSTEM.md](./docs/UI_DESIGN_SYSTEM.md) | Arabic RTL rules, Tailwind v4 design tokens, accessibility, and thermal/A4 print specs                       |
| [docs/DB_MIGRATIONS.md](./docs/DB_MIGRATIONS.md)       | Migration-first Prisma workflow and anti-conflict rules                                                      |
| [docs/TESTING.md](./docs/TESTING.md)                   | Vitest unit and integration testing guidelines                                                               |
| [docs/BACKUP_RESTORE.md](./docs/BACKUP_RESTORE.md)     | PostgreSQL backup, restore, and disaster-recovery runbook                                                    |
| [AGENTS.md](./AGENTS.md)                               | Mandatory engineering rules and vertical-slice boundaries                                                    |
| [tasks/README.md](./tasks/README.md)                   | Team task trackers (`tasks/01-ezzat.md` .. `tasks/05-atef.md`)                                               |

---

## Team Ownership (Vertical Slices)

| Member          | Backend Modules (`server/src/`)                                     | Frontend Pages (`client/src/pages/`)                |
| :-------------- | :------------------------------------------------------------------ | :-------------------------------------------------- |
| **M1 — Ezzat**  | `auth`, `staff`, `branches`, `settings` + `middlewares/` + `utils/` | `LoginPage`, `admin/*`, `MainLayout`, `AuthContext` |
| **M2 — George** | `instructors`, `courses`, `groups`, `sessions`                      | `academic/*`                                        |
| **M3 — Marco**  | `students`, `enrollments`                                           | `students/*`                                        |
| **M4 — Mazen**  | `attendance`                                                        | `attendance/*`                                      |
| **M5 — Atef**   | `payments`, `closings`, `notifications`, `dashboard`                | `finance/*`, shared `QuickPaymentModal`             |
