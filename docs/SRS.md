# Software Requirements Specification

## Shaheen Center Management System (`سنتر شاهين`)

**Document Version:** 1.0  
**Date:** December 14, 2026  
**Prepared By:** Shaheen Center Software Engineering Team (Ezzat, George, Marco, Mazen, Atef)

---

## 1. Preface

### 1.1 Document Purpose

The purpose of this Software Requirements Specification document is to provide a complete, unambiguous, and verifiable baseline of the functional requirements, non-functional requirements, interface contracts, system models, and operational constraints for the Shaheen Center Management System. This document serves as the official engineering contract between project stakeholders and the development team, guiding system design, implementation, verification, and acceptance testing.

### 1.2 Target Users

This document is intended for the following audiences:

- **Customers and Center Owners:** Review the specified capabilities, business rules, and constraints to verify that the software meets the operational needs of the educational center.
- **Project Managers:** Use the requirements, Work Breakdown Structure, and schedule to plan iterations, assign team ownership, and track delivery milestones.
- **System Engineers, Architects, and Developers:** Use the architecture, functional specifications, data models, and interface definitions to design, implement, and maintain the backend services and frontend web application.
- **Quality Assurance Engineers and Testers:** Use the numbered requirements and acceptance criteria to write unit tests, integration tests, and end-to-end validation scenarios.

### 1.3 Revision History

| Version | Date              | Author(s)                                | Description of Change                                                                     |
| :------ | :---------------- | :--------------------------------------- | :---------------------------------------------------------------------------------------- |
| 0.1     | November 15, 2026 | Shaheen Center Software Engineering Team | Initial requirements gathering and domain modeling draft.                                 |
| 0.5     | December 10, 2026 | Shaheen Center Software Engineering Team | Full-stack implementation alignment, security hardening, and database integrity rules.    |
| 1.0     | December 14, 2026 | Shaheen Center Software Engineering Team | Final baseline aligned strictly with the implemented Minimum Viable Product and diagrams. |

---

## 2. Introduction

### 2.1 Purpose

The Shaheen Center Management System is a web-based operational platform designed to digitize and streamline the daily administrative, academic, attendance, and financial workflows of multi-branch private educational centers in Egypt. The software replaces manual paper registers and disconnected spreadsheets with a unified, Arabic-first, mobile-friendly application that enforces role-based permissions, branch-level data isolation, rapid student check-in, accurate fee collection, and immutable auditability.

### 2.2 Scope

This Software Requirements Specification defines the implemented **Minimum Viable Product** of the Shaheen Center Management System. The software delivers the following core objectives and business benefits:

- **Multi-Branch Administration and Security:** Centralizes branch, room, staff account, academic term, holiday, and global setting management while isolating branch managers and secretaries to their assigned branches.
- **Conflict-Free Academic Scheduling:** Manages instructors, courses, recurring study groups, and generated teaching sessions while automatically preventing room and instructor schedule overlaps and skipping official holidays.
- **Secure Student Lifecycle Management:** Registers students with guardian records, protects sensitive Egyptian National Identity numbers using authenticated encryption and keyed blind indexing restricted strictly to administrators, enforces soft deletion to preserve historical integrity, and issues cryptographically random printable attendance cards.
- **Fast Reception Attendance Tracking:** Enables sub-second reception check-in via camera or keyboard-wedge Quick Response code scanning, prevents duplicate check-ins per session, displays real-time subscription payment status, supports audited manual attendance, and automates end-of-session absence marking.
- **Transparent Financial Operations:** Records in-center subscription payments in Egyptian Pounds using exact fixed-point decimal arithmetic, generates unique printable receipts in thermal and standard page formats, enforces daily cash drawer closings that lock settled receipts against subsequent voiding, and provides branch-scoped management indicators.
- **Auditable Notification Logging:** Persists templated, idempotent Arabic notification records for arrival, absence, payment receipts, and session schedule changes in the database while respecting guardian opt-out preferences.

Features deferred to future releases (such as live external messaging dispatch, background message queues, online student self-service payment gateways, offline browser synchronization, and containerized deployment) are explicitly documented in Section 11 (System Evolution) and excluded from the active functional baseline.

### 2.3 Overview

The remainder of this document is organized as follows:

- **Section 3 (Glossary)** defines all technical acronyms, abbreviations, and domain terms used throughout the specification.
- **Section 4 (System Users)** identifies all stakeholder classes, their characteristics, and their objectives.
- **Section 5 (User Requirements Definition)** summarizes high-level system functions and mandatory design constraints.
- **Section 6 (System Architecture)** presents the layered client-server architecture and block diagram.
- **Section 7 (System Functional Requirements)** specifies detailed, numbered functional requirements for every module.
- **Section 8 (Interface Requirements)** defines user, hardware, software, and communication interfaces.
- **Section 9 (Non-Functional Requirements)** specifies performance, security, privacy, data integrity, usability, and maintainability targets.
- **Section 10 (System Models and Diagrams)** presents the system context diagram and links to the Unified Modeling Language and Entity-Relationship Diagram workbooks.
- **Section 11 (System Evolution)** outlines architectural assumptions and anticipated future enhancements.
- **Section 12 (Time Plan)** provides the Work Breakdown Structure and project Gantt chart.
- **Section 13 (Appendices)** provides sample request and response formats, printable output formats, acceptance criteria traceability, and team ownership.
- **Section 14 (References)** lists external standards and internal engineering references.

---

## 3. Glossary

| Term / Abbreviation | Definition                                                                                                                                                       |
| :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AC**              | Acceptance Criterion — a verifiable test condition used to confirm a core requirement is satisfied (`AC-01` through `AC-06`).                                    |
| **AES-256-GCM**     | Advanced Encryption Standard with 256-bit key in Galois/Counter Mode; authenticated encryption used for sensitive National IDs.                                  |
| **API**             | Application Programming Interface — the RESTful HTTP JSON interface exposed by the Express backend under `/api/*`.                                               |
| **Blind Index**     | A keyed HMAC-SHA256 digest of a sensitive value (National ID) enabling exact-match Admin search and uniqueness checks without plaintext.                         |
| **Cash Closing**    | An end-of-day financial reconciliation record created by a Secretary that locks all settled non-voided receipts for a branch and date.                           |
| **CRUD**            | Create, Read, Update, and Delete (or Soft-Delete) data lifecycle operations.                                                                                     |
| **EGP**             | Egyptian Pound (`ج.م`), the sole currency used across all course fees, payments, and daily closings.                                                             |
| **ERD**             | Entity-Relationship Diagram — a Crow's Foot data model representing PostgreSQL tables, keys, and cardinalities.                                                  |
| **FR**              | Functional Requirement — a numbered specification of required system behavior.                                                                                   |
| **HMAC-SHA256**     | Hash-based Message Authentication Code using SHA-256, used for blind indexing of National IDs.                                                                   |
| **HTTP / HTTPS**    | Hypertext Transfer Protocol (and its TLS-encrypted form) used for client-server communication.                                                                   |
| **Idempotency Key** | A deterministic unique key (e.g., `arrival:<sessionId>:<studentId>`) preventing duplicate notification creation for the same event.                              |
| **JSON**            | JavaScript Object Notation, the payload format used by all REST API requests and responses.                                                                      |
| **JWT**             | JSON Web Token — short-lived HS256 bearer token carrying `sub`, `role`, `jti`, and `tokenVersion` claims.                                                        |
| **KPI**             | Key Performance Indicator — operational metrics displayed on the management dashboard (active students, attendance, daily/monthly revenue).                      |
| **MVP**             | Minimum Viable Product — the implemented baseline scope documented in this SRS.                                                                                  |
| **NFR**             | Non-Functional Requirement — quality attributes such as latency, security, reliability, and accessibility.                                                       |
| **ORM**             | Object-Relational Mapper — Prisma ORM, used for type-safe PostgreSQL access and schema migrations.                                                               |
| **PWA**             | Progressive Web Application — mobile-first installable web application built with React and Vite.                                                                |
| **QR**              | Quick Response code — a 2D matrix barcode encoding a cryptographically random 24-byte `base64url` student token.                                                 |
| **RBAC**            | Role-Based Access Control — authorization model restricting endpoints and UI routes by `Role` (`ADMIN`, `BRANCH_MANAGER`, `SECRETARY`, `INSTRUCTOR`, `STUDENT`). |
| **RTL**             | Right-to-Left layout direction (`dir="rtl" lang="ar"`) used throughout the Arabic user interface.                                                                |
| **Soft Delete**     | Marking a `Student` record inactive via a `deletedAt` timestamp rather than permanently removing the database row.                                               |
| **SPA**             | Single-Page Application — the React 19 client application.                                                                                                       |
| **SRS**             | Software Requirements Specification.                                                                                                                             |
| **UI**              | User Interface.                                                                                                                                                  |
| **UML**             | Unified Modeling Language (version 2.5).                                                                                                                         |
| **UTC**             | Coordinated Universal Time — the standard timezone used to store all timestamps in PostgreSQL (displayed in `Africa/Cairo`).                                     |
| **Void Payment**    | Marking a `COMPLETED` payment as `VOIDED` with a mandatory `voidReason`, timestamp, and actor ID rather than deleting the row.                                   |
| **WBS**             | Work Breakdown Structure — hierarchical decomposition of project deliverables and tasks.                                                                         |

---

## 4. System Users

### 4.1 System Stakeholders

| User Class            | Role Enum        | Scope & Access Characteristics                                                                                                                                                                                 | Technical Proficiency                                    |
| :-------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| **Administrator**     | `ADMIN`          | Unrestricted cross-branch access (`branchScope = null`). Sole authority over staff, branches, terms, holidays, settings, audit logs, National ID search/decryption, capacity overrides, and message templates. | Moderate to high; comfortable with web dashboards.       |
| **Branch Manager**    | `BRANCH_MANAGER` | Restricted to explicitly assigned branches (`UserBranch`). Manages rooms, instructors, courses, groups, sessions, student soft-deletes, payment voiding, and branch KPI dashboard.                             | Moderate; daily operational supervisor.                  |
| **Secretary**         | `SECRETARY`      | Restricted to assigned branches. Operates the reception QR scanner, student registration, enrollments, in-center fee collection, receipt printing, daily cash closing, and session status updates.             | Basic to moderate; requires fast, error-proof Arabic UI. |
| **Instructor**        | `INSTRUCTOR`     | Restricted by ownership (`ownershipScope = INSTRUCTOR`) to own courses, sessions, attendance sheets, and enrolled students (minimal fields only).                                                              | Basic; primarily uses mobile/tablet browser.             |
| **Student**           | `STUDENT`        | Authenticated minimal account view (`/my`) displaying own name and account notice; all academic/financial records are managed by center staff in MVP.                                                          | Basic; smartphone user.                                  |
| **Parent / Guardian** | _(Data Entity)_  | Stored in `Parent` linked to one or more `Student` rows; target phone for templated arrival, absence, payment receipt, and session change notification logs (with `optedOutTypes` support).                    | Indirect stakeholder in MVP.                             |

### 4.2 Users' Objectives

- **Administrator:** Maintain full governance across all branches, prevent unauthorized access or tampering via immutable audit logs, protect student National ID privacy, and monitor center-wide revenue and attendance.
- **Branch Manager:** Operate assigned branches smoothly without room/instructor double-bookings, oversee daily cash closings and void exceptions, and track branch-level KPIs.
- **Secretary:** Check in arriving students in under one second via QR scan, immediately spot unpaid/expired subscriptions, collect fees with printable receipts, close the daily cash drawer accurately, and handle schedule changes quickly.
- **Instructor:** View upcoming teaching sessions, inspect attendance sheets for own classes, and verify enrolled student lists without exposure to sensitive financial or personal data.
- **Student:** Confirm active account identity via `/my` and carry a printed QR card for fast reception check-in.

---

## 5. User Requirements Definition

### 5.1 System Functions

At a high level, the Shaheen Center Management System performs the following active MVP functions:

1. **Authentication & Session Management:** Phone or email login, brute-force account lockout, short-lived JWT access tokens, rotating HttpOnly refresh token cookies with replay detection, single/all-device logout, and `tokenVersion` immediate revocation.
2. **Organization & Governance:** Branch and room management, staff lifecycle (create, update, activate/deactivate, password reset), academic terms and holidays, global system settings (e.g., late attendance threshold), and read-only immutable audit log inspection.
3. **Academic Operations:** Instructor profile management, course fee catalog, recurring study group creation with automatic room and instructor conflict detection, automated term session generation skipping holidays, and single-session cancellation or rescheduling.
4. **Student & Enrollment Management:** Student registration with automatic guardian upsert, encrypted National ID storage (Admin-only retrieval/search), random QR token generation/regeneration, printable QR cards, soft deletion, group enrollment with student schedule conflict and room/group capacity checks, Admin capacity overrides, and group transfers.
5. **Reception & Attendance Engine:** High-speed QR scan check-in (`PRESENT` / `LATE`), one-scan-per-session enforcement, real-time subscription badge (`PAID` / `DUE` / `EXPIRED`), audited manual attendance, atomic session closing with bulk `ABSENT` marking, and attendance sheet printing.
6. **Finance, Daily Closing & Notification Logs:** In-center payment collection (`CASH`, `VODAFONE_CASH`, `INSTAPAY`, `CARD`, `OTHER`), unique receipt generation and printing (80mm thermal and A4), closed-drawer-protected payment voiding, daily cash drawer preview and lock, branch-scoped KPI dashboard, and idempotent Arabic notification logging with editable message templates.

### 5.2 Constraints

- **Timezone & Currency Standard (`NFR-DAT-02`, `UI-01`):** All timestamps must be stored in UTC in PostgreSQL and formatted in `Africa/Cairo` for display. All monetary amounts must use Prisma `Decimal(10, 2)` (never binary floating-point) in EGP (`ج.م`).
- **Privacy & Security Policy (`FR-STU-05`, `NFR-SEC-03`, `AC-06`):** Raw National IDs must never be stored in plaintext, logged, or returned to any non-`ADMIN` role.
- **Financial & Data Integrity Policy (`FR-STU-08`, `FR-PAY-08`, `NFR-DAT-01`):** Hard deletion of `Student` or `Payment` rows is strictly prohibited; students use `deletedAt` soft-delete and payments use `VOIDED` status (blocked once locked in a `CashClosing`).
- **Branch Isolation Policy (`FR-AUTH-04`):** `BRANCH_MANAGER` and `SECRETARY` users must never read or mutate records outside their assigned `UserBranch` IDs.
- **Accessibility & Language Policy (`NFR-USE-02`):** The entire UI must be Arabic RTL-first (`dir="rtl" lang="ar"`) using logical CSS spacing properties, and status indicators must never rely on color alone (always combining color + icon + clear Arabic text).
- **MVP Infrastructure Constraint:** No Redis, BullMQ, external cron daemons, or external WhatsApp HTTP calls are introduced in the MVP; notification persistence runs non-blockingly against PostgreSQL (`SENT_MOCK` / `QUEUED`).

---

## 6. System Architecture

The system follows a **layered monolithic client-server architecture** organized into **5 vertical slices** across a monorepo (`client/` and `server/`):

- **Presentation Layer (`client/`):** React 19 SPA bundled with Vite and Tailwind CSS v4. Uses `AuthContext` (in-memory JWT access token), shared Axios client with automatic silent refresh, `ProtectedRoute` / `RoleProtectedRoute`, and reusable RTL UI primitives (`client/src/components/ui/*`).
- **API & Middleware Layer (`server/src/routes/`, `middlewares/`):** Express 4 REST API enforcing a strict middleware pipeline on every protected route: `verifyTrustedOrigin` → `rateLimiter` → `authenticate` → `authorizeRoles(...)` → `enforceBranchScope` → `validate(Zod)` → Controller.
- **Business Logic Layer (`server/src/services/`):** Encapsulates all domain rules, transactions, conflict detection, role-based sanitization, and cross-service orchestration (e.g., `AttendanceService` calling `PaymentsService` for subscription status and `NotificationsService` asynchronously). Controllers contain zero Prisma queries.
- **Cross-Cutting Utilities (`server/src/utils/`):** `auditLogger.js`, `encryption.js` (AES-256-GCM + HMAC-SHA256 + QR token generator), `branchAccess.js`, `dateTime.js` (`Africa/Cairo` ↔ UTC), `password.js` (`bcryptjs`), `token.js`, and `response.js`.
- **Data Persistence Layer (`server/prisma/`):** PostgreSQL relational database accessed through Prisma ORM with 21 models, 9 enums, composite/partial unique indexes, and forward-only SQL migrations.

```mermaid
flowchart TB
    subgraph Client["Presentation Layer — React 19 SPA (Arabic RTL PWA)"]
        Pages["Role-Gated Pages\n(Reception, Students, Groups, Sessions,\nPayments, Daily Closing, Dashboard, Admin)"]
        AuthCtx["AuthContext (In-Memory JWT)\n& Axios Client (Silent Refresh)"]
        Print["HTML Print Templates\n(80mm Thermal, A4 Receipt, QR Card, Sheet)"]
        Pages --> AuthCtx
        Pages --> Print
    end

    subgraph API["API & Security Middleware Pipeline — Express 4 (Node.js ESM)"]
        MW["verifyTrustedOrigin -> rateLimiter -> authenticate\n-> authorizeRoles -> enforceBranchScope -> validate (Zod)"]
        Ctrl["15 Thin REST Controllers\n(HTTP Request / Response Envelope Only)"]
        MW --> Ctrl
    end

    subgraph Services["Business Logic Layer — 15 Vertical-Slice Services"]
        S1["Auth, Staff, Branches, Settings"]
        S2["Instructors, Courses, Groups, Sessions"]
        S3["Students, Enrollments"]
        S4["Attendance (QR Scan, Manual, Close)"]
        S5["Payments, Closings, Dashboard, Notifications"]
    end

    subgraph Utils["Cross-Cutting Utilities"]
        U1["AuditLogger (Immutable)"]
        U2["EncryptionUtil (AES-256-GCM / HMAC / QR)"]
        U3["BranchAccess & DateTime (UTC <-> Africa/Cairo)"]
    end

    subgraph Data["Data Persistence Layer"]
        Prisma["Prisma ORM"]
        PG[("PostgreSQL Database\n(21 Tables, 9 Enums, Partial Unique Indexes)")]
        Prisma --> PG
    end

    AuthCtx -- "HTTPS JSON + HttpOnly Refresh Cookie" --> MW
    Ctrl --> Services
    Services --> Utils
    Services --> Prisma
```

---

## 7. System Functional Requirements

### 7.1 Authentication & Session Security (`FR-AUTH`)

| ID             | Requirement                                                                                                                                                                                                                                                    | Roles     |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------- |
| **FR-AUTH-01** | The system shall authenticate users via normalized Egyptian phone number or case-insensitive email (`username`) and bcrypt-verified password, applying timing equalization for unknown accounts.                                                               | Public    |
| **FR-AUTH-02** | The system shall lock an account for 15 minutes (`423 ACCOUNT_LOCKED`) after 5 consecutive failed login attempts, atomically resetting expired locks and recording `ACCOUNT_LOCKED` in `AuditLog`.                                                             | System    |
| **FR-AUTH-03** | The system shall issue a short-lived HS256 JWT access token (returned in JSON, stored in memory only) and a 48-byte opaque refresh token stored as a SHA-256 hash in `RefreshToken` and delivered via an `HttpOnly`, `SameSite=Lax` cookie (`Path=/api/auth`). | All Roles |
| **FR-AUTH-04** | The system shall rotate refresh tokens on `POST /api/auth/refresh`, permitting a 10-second concurrent race grace (`401 REFRESH_RACE`) while revoking the entire token family and auditing `REFRESH_TOKEN_REPLAY_DETECTED` upon replay.                         | All Roles |
| **FR-AUTH-05** | The system shall support single-session logout (`POST /api/auth/logout`), all-device logout (`POST /api/auth/logout-all`), and profile retrieval (`GET /api/auth/me`).                                                                                         | All Roles |
| **FR-AUTH-06** | The system shall increment `User.tokenVersion` and revoke all refresh tokens whenever an Admin changes a staff member's role, branch assignment, active status, or resets their password, immediately invalidating active access tokens.                       | `ADMIN`   |

### 7.2 Organization, Staff, Calendar & Governance (`FR-ORG`, `FR-CAL`, `FR-RPT`)

| ID            | Requirement                                                                                                                                                                                                                                                      | Roles                                                 |
| :------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------- |
| **FR-ORG-01** | Admins shall create and update `Branch` records (with case-insensitive unique names); Managers and Secretaries may read their assigned branches.                                                                                                                 | `ADMIN` (write), `BRANCH_MANAGER`, `SECRETARY` (read) |
| **FR-ORG-02** | Admins and Branch Managers shall create and update `Room` records with positive capacity (`capacity > 0`) scoped to their branches.                                                                                                                              | `ADMIN`, `BRANCH_MANAGER`                             |
| **FR-ORG-03** | Admins shall create, update, activate/deactivate, and reset passwords for staff accounts and assign them to one or more branches via `UserBranch`.                                                                                                               | `ADMIN`                                               |
| **FR-CAL-01** | Admins shall manage `AcademicTerm` records (enforcing `startDate < endDate` and at most one active term) and `Holiday` dates (including `isExceptional` flags).                                                                                                  | `ADMIN` (write), Staff/Instructors (read)             |
| **FR-ADM-01** | Admins shall configure global key-value `Setting` entries (including `late_threshold_minutes` and center metadata); all authenticated users may read settings.                                                                                                   | `ADMIN` (write), All Roles (read)                     |
| **FR-RPT-01** | The system shall automatically record immutable `AuditLog` entries (`before`, `after`, `userId`, `action`, `entity`, `ipAddress`) for all sensitive mutations; only Admins may query `GET /api/settings/audit-logs`, and no update/delete endpoints shall exist. | `ADMIN` (read-only)                                   |

### 7.3 Academic Scheduling (`FR-ACA`)

| ID            | Requirement                                                                                                                                                                                                                                                                           | Roles                                  |
| :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------- |
| **FR-ACA-01** | Admins and Branch Managers shall create and update `Instructor` profiles (linked 1:1 to a `User` with `subject`, `payType`, `payValue`) and `Course` offerings (unique per `instructorId`, `subject`, `academicYear` with `Decimal(10, 2)` fee).                                      | `ADMIN`, `BRANCH_MANAGER`              |
| **FR-ACA-02** | Admins and Branch Managers shall create and update recurring `Group` templates specifying `courseId`, `roomId`, `academicTermId`, `daysOfWeek`, `startTime`, `endTime` (`Africa/Cairo`), and `capacity`.                                                                              | `ADMIN`, `BRANCH_MANAGER`              |
| **FR-ACA-03** | On group creation or schedule update, the system shall detect Room and Instructor time overlaps against both active groups (same term) and future `SCHEDULED`/`RESCHEDULED` sessions, rejecting conflicts with `409 SCHEDULE_CONFLICT` while permitting back-to-back slots (`AC-04`). | System                                 |
| **FR-ACA-04** | Admins and Branch Managers shall bulk-generate `Session` rows for a group over a date range (up to 366 days), converting local `Africa/Cairo` times to UTC (DST-safe) and automatically skipping configured `Holiday` dates.                                                          | `ADMIN`, `BRANCH_MANAGER`              |
| **FR-ACA-05** | Admins, Branch Managers, and Secretaries shall cancel (`CANCELLED`) or reschedule (`RESCHEDULED` with conflict re-check) individual sessions, automatically logging `SESSION_CHANGE` notifications for enrolled students' parents.                                                    | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY` |
| **FR-ACA-06** | Instructors shall view only their own courses and sessions (`ownershipScope = INSTRUCTOR`).                                                                                                                                                                                           | `INSTRUCTOR`                           |

### 7.4 Students & Enrollments (`FR-STU`, `FR-ENR`)

| ID            | Requirement                                                                                                                                                                                                                                                                     | Roles                                  |
| :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------- |
| **FR-STU-01** | Staff shall register students within their branch scope, normalizing Egyptian phone numbers, upserting a `Parent` record by `parentPhone`, preventing duplicate active student phones or National IDs, and generating a cryptographically random 24-byte `base64url` `qrToken`. | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY` |
| **FR-STU-02** | When a 14-digit National ID is provided, the system shall encrypt it with AES-256-GCM (`nationalIdEncrypted`) and store an HMAC-SHA256 blind index (`nationalIdHash`). Non-`ADMIN` roles shall never receive National ID fields or search by National ID (`AC-06`).             | `ADMIN` (National ID access), System   |
| **FR-STU-03** | Staff shall retrieve printable QR card data (`GET /api/students/:id/qr-card`) and regenerate lost/compromised QR tokens (`POST /api/students/:id/regenerate-qr`, audited).                                                                                                      | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY` |
| **FR-STU-04** | Admins and Branch Managers shall soft-delete students (`DELETE /api/students/:id`) by setting `deletedAt` and logging an audit entry; active student queries shall always filter `deletedAt: null`.                                                                             | `ADMIN`, `BRANCH_MANAGER`              |
| **FR-ENR-01** | Staff shall enroll active students into active groups after verifying branch scope, no student schedule overlap with other active enrollments, and `activeCount < min(group.capacity, room.capacity)`.                                                                          | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY` |
| **FR-ENR-02** | Only `ADMIN` users supplying a non-empty `capacityOverrideReason` may override a full group; the override actor and reason shall be stored on `Enrollment` and logged in `AuditLog`.                                                                                            | `ADMIN`                                |
| **FR-ENR-03** | Staff shall update enrollment status (`ACTIVE`, `PAUSED`, `ENDED`) and atomically transfer a student from one group to another (`POST /api/enrollments/:id/transfer`).                                                                                                          | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY` |

### 7.5 Reception & Attendance (`FR-ATT`)

| ID            | Requirement                                                                                                                                                                                                                                                                                                                                                                          | Roles                                                |
| :------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| **FR-ATT-01** | Staff shall view branch-scoped reception sessions for a selected Cairo calendar date (`GET /api/attendance/reception/sessions`).                                                                                                                                                                                                                                                     | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY`               |
| **FR-ATT-02** | On QR scan (`POST /api/attendance/scan`), the system shall lock the session row (`FOR UPDATE`), verify session status (`SCHEDULED`/`RESCHEDULED`), scan window (`startsAt - 60m` to `endsAt`), and active enrollment, compute `PRESENT` or `LATE` using `late_threshold_minutes`, and enforce one-time attendance per session via `UNIQUE(sessionId, studentId)` (`AC-01`, `AC-02`). | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY`               |
| **FR-ATT-03** | The QR scan response shall include the student's real-time course subscription status (`PAID`, `DUE`, or `EXPIRED`) and asynchronously log an idempotent `ARRIVAL` notification without blocking the HTTP response (`AC-03`).                                                                                                                                                        | System                                               |
| **FR-ATT-04** | Staff shall record manual attendance (`PRESENT`, `LATE`, `ABSENT`, `EXCUSED`) with a mandatory `manualReason`, recorded in `AuditLog`.                                                                                                                                                                                                                                               | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY`               |
| **FR-ATT-05** | Staff shall close a session (`POST /api/attendance/sessions/:sessionId/close`), atomically transitioning `Session.status` to `CLOSED`, bulk-inserting `ABSENT` records for enrolled students without attendance, auditing the close, and asynchronously logging idempotent `ABSENCE` notifications (`AC-05`).                                                                        | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY`               |
| **FR-ATT-06** | Staff and owning Instructors shall view and print session attendance sheets (`GET /api/attendance/sessions/:sessionId`) and student attendance summaries (`GET /api/attendance/students/:studentId/summary`).                                                                                                                                                                        | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY`, `INSTRUCTOR` |

### 7.6 Finance, Daily Closing, Dashboard & Notifications (`FR-PAY`, `FR-NTF`)

| ID            | Requirement                                                                                                                                                                                                                                                                                                                                   | Roles                                                            |
| :------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| **FR-PAY-01** | Staff shall record in-center subscription payments (`POST /api/payments`) in `Decimal(10, 2)` EGP using active methods (`CASH`, `VODAFONE_CASH`, `INSTAPAY`, `CARD`, `OTHER`), generating a unique `receiptNo` (`RCP-YYYYMMDD-XXXXXX`), auditing creation, and logging a `PAYMENT_RECEIPT` notification.                                      | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY`                           |
| **FR-PAY-02** | Staff shall view and print formatted receipts (`GET /api/payments/:id/receipt`) in 80mm thermal or A4 layout, and query student subscription status (`GET /api/payments/students/:studentId/subscription`).                                                                                                                                   | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY`                           |
| **FR-PAY-03** | Admins and Branch Managers shall void `COMPLETED` payments (`POST /api/payments/:id/void`) with a mandatory `voidReason`, recording `voidedAt` and `voidedById` in `AuditLog`. Voiding shall be rejected (`409 PAYMENT_IN_CLOSED_DRAWER`) if the payment is already linked to a locked `CashClosing`.                                         | `ADMIN`, `BRANCH_MANAGER`                                        |
| **FR-PAY-04** | Staff shall preview (`GET /api/closings/preview`) and confirm/lock (`POST /api/closings`) one daily `CashClosing` per secretary, branch, and Cairo date, summing `totalCash`, `totalDigital`, and `totalAmount` in `Decimal(10, 2)`, linking all eligible unlocked `COMPLETED` payments, and auditing the lock.                               | `ADMIN`, `BRANCH_MANAGER`, `SECRETARY`                           |
| **FR-PAY-05** | Admins and Branch Managers shall view branch-scoped KPI summaries (`GET /api/dashboard/summary`): active student count, today's attendance count, today's revenue, current month's revenue, and today's sessions.                                                                                                                             | `ADMIN`, `BRANCH_MANAGER`                                        |
| **FR-NTF-01** | The system shall persist `Notification` rows using a unique `idempotencyKey`, rendering active `MessageTemplate` placeholders (`{{variable}}`), honoring `Parent.optedOutTypes`, and setting `SENT_MOCK` (in mock mode) or `QUEUED`. Staff may view branch-scoped logs; Admins may edit templates (`PATCH /api/notifications/templates/:id`). | `ADMIN` (templates + logs), `BRANCH_MANAGER`, `SECRETARY` (logs) |

---

## 8. Interface Requirements

### 8.1 User Interfaces

- **Language & Direction:** Arabic RTL-first (`dir="rtl" lang="ar"`) using logical CSS utilities (`ps-`, `pe-`, `ms-`, `me-`, `text-start`, `text-end`) and design tokens defined in `client/src/index.css`.
- **Responsive Layout:** Mobile-first PWA layout (`MainLayout.jsx`) with role-filtered sidebar/drawer navigation, active user badge, logout controls, and consistent page headers (`PageHeader`).
- **Standard UI Components:** Shared primitives (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`, `Table`, `EmptyState`, `LoadingState`, `Alert`) ensuring uniform form validation feedback, loading states, and double-submit protection (`useSafeSubmit`).
- **Reception Kiosk (`ReceptionPage.jsx`):** Supports both live webcam QR scanning (`CameraQrScanner.jsx`) and USB keyboard-wedge QR scanner input, accompanied by full-screen visual feedback (`ScanResultOverlay.jsx`), audio tones (`scanFeedback.js`), and one-click `QuickPaymentModal` launch when a student's subscription is `DUE` or `EXPIRED`.
- **Error & Status Display Standards (`NFR-USE-02`):** Every status badge (`PAID` / `DUE` / `EXPIRED`, `PRESENT` / `LATE` / `ABSENT` / `EXCUSED`, `COMPLETED` / `VOIDED`) combines color, an explicit Lucide icon, and clear Arabic text.
- **Printable Outputs (`printTemplates.js`):** Dedicated HTML print templates for 80mm thermal payment receipts, A4 payment receipts, printable student QR ID cards (`QrCardPrint.jsx`), and session attendance sheets.

### 8.2 Hardware Interfaces

| Hardware Device                            | Interface / Protocol                        | Usage in System                                                                          |
| :----------------------------------------- | :------------------------------------------ | :--------------------------------------------------------------------------------------- |
| **Desktop / Laptop / Tablet / Smartphone** | Standard Web Browser (Chrome, Edge, Safari) | Runs the React 19 SPA across reception desks, manager offices, and instructor devices.   |
| **USB / Bluetooth QR Scanner**             | HID Keyboard Wedge                          | Sends scanned `qrToken` string + Enter directly into the Reception scanner input field.  |
| **Device Camera / Webcam**                 | Browser `MediaDevices` API                  | Live optical QR code scanning via `CameraQrScanner.jsx` when no USB scanner is attached. |
| **80mm Thermal Receipt Printer**           | Browser Print Dialog (`window.print()`)     | Prints compact in-center payment receipts at the reception desk.                         |
| **A4 Laser / Inkjet Printer**              | Browser Print Dialog (`window.print()`)     | Prints A4 receipts, student QR ID cards, and session attendance sheets.                  |

### 8.3 Software Interfaces

| Component                   | Version / Technology                | Role & Data Exchange                                                                                 |
| :-------------------------- | :---------------------------------- | :--------------------------------------------------------------------------------------------------- |
| **PostgreSQL**              | PostgreSQL 15+                      | Primary relational database storing all 21 tables, partial unique indexes, and JSON audit snapshots. |
| **Prisma ORM**              | `@prisma/client` / Prisma           | Parameterized queries, transactional row locking (`FOR UPDATE`), and forward-only SQL migrations.    |
| **Node.js & Express**       | Node.js ESM / Express 4             | REST API server, middleware pipeline, rate limiting, cookie parsing, and static/JSON responses.      |
| **React & Vite**            | React 19 / Vite 6 / Tailwind CSS v4 | Client SPA rendering, React Router v7 role-guarded routes, and Axios HTTP client.                    |
| **Zod**                     | Zod Validation Library              | Strict schema validation of `req.body`, `req.query`, and `req.params` before controllers run.        |
| **bcryptjs & jsonwebtoken** | Node Crypto Libraries               | Password hashing (with timing equalization) and HS256 JWT access token signing/verification.         |

### 8.4 Communication Interfaces

- **Protocol & Format:** RESTful HTTP/HTTPS (`TLS 1.2+` in production) exchanging UTF-8 `application/json` payloads under `/api/*`.
- **Standard Response Envelope:**
    - Success: `{ "success": true, "message": "...", "data": ..., "meta": { "page": 1, "limit": 20, "total": 100 } }`
    - Error: `{ "success": false, "error": { "code": "...", "message": "...", "details": [...] } }`
- **Authentication Transport:** Short-lived JWT sent via `Authorization: Bearer <token>` header; opaque refresh token transmitted exclusively via `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookie scoped to `Path=/api/auth`.
- **Cross-Origin & Abuse Protection:** Global `verifyTrustedOrigin` middleware (plus strict `Origin` requirement on cookie-authenticated endpoints), endpoint-specific rate limiters (`loginRateLimiter`, `refreshRateLimiter`, `scanRateLimiter`), and `X-Request-Id` correlation headers.

---

## 9. Non-Functional Requirements

| Category            | ID              | Specification                                                                                                                                                                                                           |
| :------------------ | :-------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Performance**     | **NFR-PERF-01** | `POST /api/attendance/scan` shall complete with p95 latency **< 1 second** by keeping database queries indexed and dispatching arrival notification logging asynchronously.                                             |
| **Performance**     | **NFR-PERF-02** | All list endpoints shall enforce server-side pagination (`?page=1&limit=20`, maximum `limit=100`) and indexed filtering.                                                                                                |
| **Security**        | **NFR-SEC-01**  | All passwords shall be hashed with `bcryptjs`; plaintext passwords, JWTs, and refresh tokens shall never appear in logs (`redact.js`) or JSON responses.                                                                |
| **Security**        | **NFR-SEC-02**  | All API endpoints (except `/api/health`, `/api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`) shall require valid JWT authentication, role authorization, and branch/ownership scope enforcement.                |
| **Privacy**         | **NFR-SEC-03**  | Student National IDs shall be encrypted at rest using AES-256-GCM (`ENCRYPTION_KEY`) and indexed via HMAC-SHA256 (`BLIND_INDEX_SECRET`); non-`ADMIN` roles shall never receive or search National IDs (`AC-06`).        |
| **Data Integrity**  | **NFR-DAT-01**  | `Student` and `Payment` records shall never be hard-deleted; `AuditLog` shall be strictly append-only.                                                                                                                  |
| **Data Integrity**  | **NFR-DAT-02**  | All timestamps shall be persisted in UTC and formatted in `Africa/Cairo` on display; all monetary columns shall use `Decimal(10, 2)` in EGP.                                                                            |
| **Data Integrity**  | **NFR-DAT-03**  | Database-level unique constraints and partial unique indexes shall prevent duplicate active students, duplicate active enrollments, duplicate daily closings, duplicate notifications, and double QR scans per session. |
| **Usability**       | **NFR-USE-01**  | The UI shall support mobile-first Arabic RTL operation with clear validation messages and double-submit prevention.                                                                                                     |
| **Accessibility**   | **NFR-USE-02**  | Operational states (Paid/Due, Present/Late/Absent) shall never be conveyed by color alone; color, icon, and Arabic text shall always be paired.                                                                         |
| **Maintainability** | **NFR-MNT-01**  | Codebase shall enforce layered vertical-slice separation, Prettier formatting (`npm run verify`), Prisma schema validation, and colocated Vitest unit/integration tests (`npm run test:unit`).                          |

---

## 10. System Models and Diagrams

### 10.1 System Context Diagram

```mermaid
flowchart LR
    Admin["Administrator\n(Full Governance & Audit)"]
    Manager["Branch Manager\n(Branch Ops, Scheduling, Void, KPIs)"]
    Secretary["Secretary\n(Reception QR, Students, Payments, Closing)"]
    Instructor["Instructor\n(Own Sessions & Attendance Sheets)"]
    Student["Student\n(Account Info /my & QR Card)"]

    System(("Shaheen Center\nManagement System\n(MVP)"))

    Scanner["QR Scanner / Webcam\n(Reception Input)"]
    Printer["Thermal 80mm / A4 Printer\n(Receipts, QR Cards, Sheets)"]
    DB[("PostgreSQL Database\n(21 Tables, Audit & Notification Logs)")]

    Admin <--> |"Branches, Staff, Settings,\nNational ID, Audit Logs"| System
    Manager <--> |"Rooms, Courses, Groups,\nVoids, KPI Dashboard"| System
    Secretary <--> |"QR Scans, Enrollments,\nPayments, Cash Closing"| System
    Instructor <--> |"Own Schedule &\nAttendance Sheets"| System
    Student <--> |"Login & /my Profile"| System

    Scanner --> |"QR Token"| System
    System --> |"Print HTML Templates"| Printer
    System <--> |"Prisma ORM (SQL)"| DB
```

### 10.2 Formal UML & ERD Diagram Workbooks (`docs/diagrams/drawio/`)

All detailed system models are maintained as validated, zero-crossing **`.drawio`** workbooks under [docs/diagrams/drawio/](./diagrams/drawio):

| Diagram Type                    | Workbook File                                                                        | Included Tabs / Coverage                                                                                                                |
| :------------------------------ | :----------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| **Use Case Overview**           | [use_case_overview.drawio](./diagrams/drawio/use_case_overview.drawio)               | System-level UML 2.5 Use Case Diagram with Actor Generalization (`Admin ─▷ Branch Manager ─▷ Secretary`).                               |
| **Use Case Subsystems**         | [use_case_subsystems.drawio](./diagrams/drawio/use_case_subsystems.drawio)           | 3 subsystem tabs: `UC-1 Auth & Academic`, `UC-2 Students & Attendance`, `UC-3 Finance & Notifications`.                                 |
| **Class Diagrams**              | [class_diagrams.drawio](./diagrams/drawio/class_diagrams.drawio)                     | 6 tabs: `0. Overview`, `1. Identity & Org`, `2. Academic`, `3. Students & Attendance`, `4. Finance & Notifications`, `5. Enumerations`. |
| **Entity-Relationship Diagram** | [erd_diagrams.drawio](./diagrams/drawio/erd_diagrams.drawio)                         | 5 Crow's Foot tabs: `0. Full Overview` + 4 detailed schema tabs (`PK` / `FK` / `UK` badges & PostgreSQL types).                         |
| **Sequence Diagrams (1–4)**     | [sequence_diagrams_1_to_4.drawio](./diagrams/drawio/sequence_diagrams_1_to_4.drawio) | `SQ-01 QR Attendance Scan`, `SQ-02 Auth & Refresh`, `SQ-03 In-Center Payment`, `SQ-04 Student Privacy`.                                 |
| **Sequence Diagrams (5–8)**     | [sequence_diagrams_5_to_8.drawio](./diagrams/drawio/sequence_diagrams_5_to_8.drawio) | `SQ-05 Group & Sessions`, `SQ-06 Enrollment Override`, `SQ-07 Session Close`, `SQ-08 Cash Closing & Void`.                              |

---

## 11. System Evolution

### 11.1 Fundamental Assumptions

- The system runs in any modern standards-compliant web browser (Windows, macOS, Linux, Android, iOS) without OS-specific native dependencies, ensuring seamless compatibility with future operating system releases.
- Reception hardware (USB HID barcode/QR scanners, webcams, thermal and A4 printers) interfaces strictly through standard browser APIs (`KeyboardEvent`, `MediaDevices`, `window.print()`), allowing hardware upgrades without application rewrites.
- All database schema evolutions follow forward-only Prisma SQL migrations without destructive rewrites of historical attendance, payment, or audit data.

### 11.2 Anticipated Future Enhancements (Post-MVP Roadmap)

The MVP architecture was intentionally designed with extension points so the following future capabilities can be added without refactoring core domain models:

1. **Live External Messaging Dispatch:** Connect `NotificationsService` (`QUEUED` rows and `ZAGEL_API_URL` / `ZAGEL_API_KEY` configuration hooks) to a live WhatsApp/Zagel provider via a background worker.
2. **Background Queues & Automated Schedulers:** Introduce Redis + BullMQ workers for retryable notification delivery and scheduled cron jobs (e.g., automated end-of-day absence closing and payment due reminders).
3. **Student Self-Service Online Payments:** Expand the `STUDENT` portal (`/my`) to allow students/parents to view schedules, attendance history, and pay subscriptions online via the Paymob gateway scaffolding already present in `Payment` (`gatewayOrderId`, `gatewayTransactionId`).
4. **Offline-First Reception Synchronization:** Add IndexedDB queueing and PWA service-worker background sync so reception QR scans continue seamlessly during temporary internet outages.
5. **Containerized Cloud Deployment & Analytics:** Package the monorepo with Docker for multi-instance horizontal scaling and expand the KPI dashboard with instructor payroll settlements (`PayType`) and multi-branch financial exports.

---

## 12. Time Plan

### 12.1 Work Breakdown Structure (WBS)

| WBS ID  | Work Package / Deliverable                               | Owner (Vertical Slice) | Key Outputs                                                                                    |
| :------ | :------------------------------------------------------- | :--------------------- | :--------------------------------------------------------------------------------------------- |
| **1.0** | **Requirements, Architecture & Shared Foundation**       | Full Team              | SRS baseline, unified Prisma schema, Express app shell, React RTL design system.               |
| **2.0** | **Auth, RBAC, Branches, Rooms, Calendar & Audit**        | M1 — Ezzat             | Login/lockout/refresh rotation, branch scope middleware, staff, terms, settings, audit logs.   |
| **3.0** | **Academic Operations & Conflict Engine**                | M2 — George            | Instructors, courses, groups, schedule conflict detector, holiday-aware session generator.     |
| **4.0** | **Student Lifecycle, National ID Privacy & Enrollments** | M3 — Marco             | Encrypted National ID + blind index, soft-delete, QR cards, enrollments, capacity override.    |
| **5.0** | **Reception Kiosk & Attendance Engine**                  | M4 — Mazen             | Sub-second QR scan, camera/USB scanner UI, manual attendance, session close & absence marking. |
| **6.0** | **Finance, Daily Closing, Dashboard & Notification Log** | M5 — Atef              | In-center payments, thermal/A4 receipts, void guard, daily cash closing, KPIs, templates.      |
| **7.0** | **Full-Stack Security Audit, Testing & UML/SRS Docs**    | Full Team              | Vitest unit/integration suites, DB integrity migration, draw.io UML/ERD, final SRS.            |

### 12.2 Project Gantt Chart (8-Week Delivery Schedule)

| WBS | Task / Phase                                      | W1  | W2  | W3  | W4  | W5  | W6  | W7  | W8  |
| :-- | :------------------------------------------------ | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 1.0 | Requirements, Prisma Schema & Shared UI Shell     | ███ | ███ |     |     |     |     |     |     |
| 2.0 | M1: Auth, RBAC, Branches, Rooms, Settings, Audit  |     | ███ | ███ | ███ |     |     |     |     |
| 3.0 | M2: Instructors, Courses, Groups & Sessions       |     |     | ███ | ███ | ███ |     |     |     |
| 4.0 | M3: Students, National ID Privacy & Enrollments   |     |     | ███ | ███ | ███ |     |     |     |
| 5.0 | M4: Reception QR Scanner & Attendance Engine      |     |     |     | ███ | ███ | ███ |     |     |
| 6.0 | M5: Payments, Daily Closing, KPIs & Messages      |     |     |     | ███ | ███ | ███ |     |     |
| 7.1 | Cross-Slice Integration & Unit/Integration Tests  |     |     |     |     |     | ███ | ███ |     |
| 7.2 | Full-Stack Audit, Print Templates & Final SRS/UML |     |     |     |     |     |     | ███ | ███ |

---

## 13. Appendices

### Appendix A — Sample API Input / Output Formats

**1. Reception QR Scan Request (`POST /api/attendance/scan`)**

```json
{
    "sessionId": "clx8session001",
    "qrToken": "k9P2mX7vQ4nL8rT1wZ5bY3cF6hJ0dS9a"
}
```

**2. Standard Success Envelope (`201 Created`)**

```json
{
    "success": true,
    "message": "تم تسجيل الحضور بنجاح",
    "data": {
        "attendance": {
            "id": "clx8att001",
            "status": "PRESENT",
            "scannedAt": "2026-12-14T14:04:12.000Z",
            "isManual": false
        },
        "student": {
            "id": "clx8stu001",
            "name": "أحمد محمد علي",
            "academicYear": "الثالث الثانوي"
        },
        "subscriptionStatus": {
            "status": "PAID",
            "periodEnd": "2026-12-31T21:59:59.999Z"
        }
    }
}
```

**3. Standard Error Envelope (`409 Conflict`)**

```json
{
    "success": false,
    "error": {
        "code": "ALREADY_SCANNED",
        "message": "تم تسجيل حضور الطالب في هذه الحصة مسبقاً"
    }
}
```

### Appendix B — Sample Printable Output Formats

- **Payment Receipt (`80mm Thermal` & `A4`):** Displays center header, unique `receiptNo` (`RCP-YYYYMMDD-XXXXXX`), Cairo date/time, branch name, student name, course subject, amount in EGP (`ج.م`), payment method, coverage window, and cashier name.
- **Student QR ID Card:** Displays center branding, student name, academic year, branch name, and high-contrast scannable QR matrix encoding the random 24-byte `qrToken`.

### Appendix C — Core Acceptance Criteria Verification Matrix

| AC ID     | Acceptance Criterion                                                                                                                  | Verified By                                                   |
| :-------- | :------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------ |
| **AC-01** | Valid QR scan marks `PRESENT` or `LATE` based on `late_threshold_minutes` and returns subscription status in < 1s.                    | `attendance.service.test.js`, `member4.integration.test.js`   |
| **AC-02** | Second QR scan for the same student and session is rejected (`409 ALREADY_SCANNED`) via `UNIQUE(sessionId, studentId)`.               | `attendance.service.test.js`, `member4.integration.test.js`   |
| **AC-03** | Arrival notification logging executes asynchronously and never blocks or fails the QR scan response.                                  | `attendance.service.test.js`                                  |
| **AC-04** | Creating/updating a group with an overlapping Room or Instructor slot is rejected (`409 SCHEDULE_CONFLICT`); back-to-back slots pass. | `groups.ac04-behavior.test.js`, `groups.service.test.js`      |
| **AC-05** | Closing a session marks all un-scanned active enrolled students `ABSENT` and logs idempotent `ABSENCE` notifications.                 | `attendance.service.test.js`, `notifications.service.test.js` |
| **AC-06** | National IDs are encrypted with AES-256-GCM, searchable via blind index only by `ADMIN`, and stripped for all other roles.            | `students.service.test.js`, `students.routes.test.js`         |

---

## 14. References

1. **IEEE Std 830-1998** — _IEEE Recommended Practice for Software Requirements Specifications_.
2. **OMG Unified Modeling Language (UML) Specification, Version 2.5.1** — Object Management Group.
3. **Course Reference Template** — [SRS Contents.pdf](./SRS%20Contents.pdf).
4. **Repository Architecture & Security Specifications:**
    - [AGENTS.md](../AGENTS.md) — Architectural Invariants & Vertical-Slice Boundaries.
    - [docs/AUTHENTICATION.md](./AUTHENTICATION.md) — JWT, Refresh Rotation & Lockout Specification.
    - [docs/AUTHORIZATION.md](./AUTHORIZATION.md) — RBAC & Branch Isolation Contract.
    - [docs/ERD.md](./ERD.md) & [server/prisma/schema.prisma](../server/prisma/schema.prisma) — Database Schema & Constraints.
    - [docs/UI_DESIGN_SYSTEM.md](./UI_DESIGN_SYSTEM.md) — Arabic RTL Design System & Accessibility Rules.
    - [docs/TESTING.md](./TESTING.md) — Vitest Unit & Integration Testing Standards.
5. **Core Technology Documentation:** PostgreSQL, Prisma ORM, Express.js, React 19, Tailwind CSS v4, Zod, and OWASP Application Security Verification Standard (ASVS).
