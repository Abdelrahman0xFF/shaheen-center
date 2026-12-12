# Shaheen Center — Full-Stack Audit & Fix Plan

This document tracks every verified bug and architectural gap identified across the **Database (Prisma/PostgreSQL)**, **Backend (`server/src`)**, and **Frontend (`client/src`)** layers, organized into phased execution steps.

---

## Phase 1 — Database & Prisma Schema (`server/prisma/`)

### 1.1 Redundant / Denormalized Columns & Sync Drift

- [ ] **[High] Reconcile `Student.parentPhone` vs `Parent.phone` & enforce `Parent.optedOutTypes`** (`server/prisma/schema.prisma:353-369`, `server/src/services/students.service.js:402-414`, `server/src/services/notifications.service.js`)
    - Allow updating `parentName` independently in `updateStudent`.
    - Check `parent.optedOutTypes` centrally inside `enqueueNotification()` (so `ARRIVAL`, `ABSENCE`, and `PAYMENT_RECEIPT` all respect parent opt-out preferences).
- [ ] **[High] Sync `User.isActive` ↔ `Instructor.isActive`** (`server/prisma/schema.prisma:97,268`, `server/src/services/instructors.service.js:98-127`)
    - Verify `existingUser.isActive === true` when creating an instructor for an existing user, and keep both flags synchronized on deactivation/reactivation.
- [ ] **[Medium] Clarify/remove `Payment.deletedAt` vs `PaymentStatus.VOIDED`** (`server/prisma/schema.prisma:456,469-472`)
    - Standardize on `status: 'VOIDED'` + `voidedAt` (or drop unused `Payment.deletedAt` in a forward migration) so there is a single invalidation source of truth.
- [ ] **[Medium] Keep `Session.date` consistent with `Session.startsAt`** (`server/prisma/schema.prisma:326-329`, `server/src/services/attendance.service.js:875`)
    - Always derive `Session.date` from `startsAt` (Cairo calendar date) on create/reschedule, and format `startsAt` (not UTC-midnight `date`) in `attendance.service.js`.
- [ ] **[Low] Clean up legacy/redundant schema fields** (`server/prisma/schema.prisma:104,264,281`)
    - Remove deprecated `User.refreshTokenHash` column in a forward migration; document `Instructor.subject` as a specialty label vs `Course.subject`.

### 1.2 Missing DB Constraints & Partial Unique Indexes (Forward Migration)

- [ ] **[Critical] Partial unique index on active `Enrollment(studentId, groupId)`**
    - Add `CREATE UNIQUE INDEX "Enrollment_active_student_group_key" ON "Enrollment" ("studentId", "groupId") WHERE status = 'ACTIVE';`.
- [ ] **[High] Partial unique indexes for active `Student.nationalIdHash` and `Student.phone`**
    - Replace global `@unique` on `Student.nationalIdHash` with `WHERE "deletedAt" IS NULL` so soft-deleted students can be re-registered without `P2002`.
    - Add partial unique index on `Student(phone) WHERE "deletedAt" IS NULL`.
- [ ] **[Medium] Partial unique index & `CHECK` constraints**
    - `AcademicTerm`: `UNIQUE` partial index `WHERE "isActive" = true` + `CHECK ("startDate" < "endDate")`.
    - `Branch`: unique index on `LOWER(TRIM(name))` (or `name`).
    - `Course`: unique constraint on `(instructorId, subject, academicYear)`.
    - `Group`: unique constraint on `(courseId, name)`.
    - `Room` / `Group`: `CHECK (capacity > 0)`; `Payment`: `CHECK (amount > 0)`.
    - `User.username`: case-insensitive unique index `LOWER(username) WHERE username IS NOT NULL`.
    - `RefreshToken.replacedByTokenId`: self-referencing FK to `RefreshToken(id)`.

---

## Phase 2 — Backend (`server/src/`)

### 2.1 Security, RBAC & Branch Isolation

- [ ] **[Critical] Fix Cross-Branch IDOR on `GET /api/payments/students/:studentId/subscription`** (`server/src/controllers/payments.controller.js:31-37`, `server/src/services/payments.service.js:95-133`)
    - Load student with `deletedAt: null` and call `assertBranchAccess(req.user, student.branchId)` before returning subscription/payment details.
- [ ] **[High] Preserve valid single-branch `?branchId` filter for multi-branch staff** (`server/src/utils/branchAccess.js:69-74,235-237`)
    - When `where[field]` is already a string inside `scope`, intersect it instead of overwriting with `{ in: scope }`.
- [ ] **[High] Fix `GET /api/sessions/:id` for `STUDENT` role** (`server/src/services/sessions.service.js:313-326`)
    - For `STUDENT`, check active/existing enrollment in `session.groupId` instead of comparing against the instructor's `userId`.
- [ ] **[High] Add missing `authorizeRoles` & fix leaks on read endpoints**
    - Restrict `GET /api/instructors` and `GET /api/courses` (`server/src/routes/instructors.routes.js:18-22`, `courses.routes.js:18`) so `STUDENT` does not receive instructors' personal `phone` or `username` (email).
    - Add `authorizeRoles` to `GET /api/enrollments` & `GET /api/enrollments/available-groups` (`server/src/routes/enrollments.routes.js:33-34`), filter `student: { deletedAt: null }` in `listEnrollments`, and use `applyAccessFilter`.

### 2.2 Cascade Disable & Inactive-Parent Validation

- [ ] **[Critical] Block enrolling, transferring, or reactivating under inactive parents or deleted students** (`server/src/services/enrollments.service.js:12-52,128-299`)
    - Verify `group.isActive`, `group.course.isActive`, `group.course.instructor.isActive`, `group.room.isActive`, `group.room.branch.isActive`, and `student.deletedAt === null` in `enrollStudent`, `transferStudent`, and `updateEnrollmentStatus(..., 'ACTIVE')`.
    - Enforce capacity and duplicate-active checks on `transferStudent` and reactivation inside a transaction.
    - Update `getAvailableGroups` (`enrollments.service.js:54-80`) to filter active `Course`, `Room`, and `Branch`.
- [ ] **[Critical] Cascade soft-delete on `Student`** (`server/src/services/students.service.js:447-475`)
    - Inside a transaction, mark active `Enrollment` rows `ENDED` (with `endDate: now`), and if `student.userId` exists, set `User.isActive = false`, bump `tokenVersion`, and revoke refresh tokens.
- [ ] **[High] Enforce deactivation cascades/guards across hierarchy (`Branch → Room → Group → Session`, `Instructor → Course → Group → Session`, `AcademicTerm → Group`)**
    - `updateInstructor` (`instructors.service.js:227-255`) & `updateCourse` (`courses.service.js:123-186`): cascade-disable or block when active child courses/groups/future sessions exist; validate parent `instructor.isActive` on course reactivation.
    - `updateGroup` (`groups.service.js:540-617`): cascade/block active enrollments & future `SCHEDULED`/`RESCHEDULED` sessions on disable; always validate parent `Room`/`Branch`/`Course`/`Instructor`/`AcademicTerm` active status when reactivating (`isActive: true`).
    - `generateSessions` (`groups.service.js:624-640`): verify `group`, `course`, `instructor`, `room`, `branch`, and `term` are all active.
    - `updateBranch` & `updateRoom` (`branches.service.js:100-119,233-244`): include `RESCHEDULED` sessions and active child `Room`s / `Group`s in deactivation guards; validate `branch.isActive` in `createRoom`, `updateRoom` reactivation, and `createStudent`.
    - `payments.service.js:135-152`: verify `student.branch.isActive` and `course.instructor.isActive` in `assertStudentAndCourse`.
    - `settings.service.js:157-193` & `groups.service.js:465-486`: check `term.isActive` when attaching a group and guard `updateTerm` deactivation against active groups.

### 2.3 Race Conditions, Payments, Time & Audit Integrity

- [ ] **[High] Harden Paymob webhook** (`server/src/services/payments.service.js:515-540`)
    - Refuse to overwrite `VOIDED` payments; verify `amount_cents === expectedCents` and `currency === 'EGP'`.
- [ ] **[Medium] Fix concurrency races**
    - Wrap `enrollStudent` capacity + duplicate check + insert in `prisma.$transaction`.
    - Wrap `voidPayment` in `prisma.$transaction` with `where: { id, status: 'COMPLETED', cashClosingId: null }`, and add `status: 'COMPLETED'` to `confirmDailyClosing`'s `payment.updateMany` + verify matched count.
- [ ] **[Medium] Validate `Group.capacity <= Room.capacity`** (`server/src/services/groups.service.js:490-617`).
- [ ] **[Medium] Check conflicts against existing rescheduled sessions in `generateSessions`** (`server/src/services/groups.service.js:624-785`).
- [ ] **[Medium] Fix subscription `periodEnd` Cairo end-of-day** (`server/src/services/payments.service.js:164-165,333-334`) — parse date-only strings with `cairoDateEndUtc`.
- [ ] **[Medium] Replace JS `Number(...)` float math with `Prisma.Decimal`** in `instructors.service.js`, `courses.service.js`, and `payments.service.js`.
- [ ] **[Medium] Complete audit logging** — add `logAudit()` to `createStudent`/`updateStudent`, emit `ENROLLMENT_CAPACITY_OVERRIDE` on transfer override, and pass `ipAddress` in `students`, `enrollments`, and `closeSessionAttendance`.
- [ ] **[Low] Minor backend fixes** — filter `deletedAt: null` on `Branch._count.students`; restrict `voidPayment` to `COMPLETED`; validate `branchId` exists/active in `confirmDailyClosing`; pre-check `(date, name)` in `updateHoliday`.

---

## Phase 3 — Frontend (`client/src/`)

### 3.1 Critical Auth & QR Bugs

- [ ] **[Critical] Fix logout JSON body** (`client/src/api/auth.js:14`)
    - Change `apiClient.post('/auth/logout', null, ...)` to `apiClient.post('/auth/logout', {}, ...)` so Express revokes the refresh cookie and DB session instead of returning `400 INVALID_JSON`.
- [ ] **[Critical] Fix `INSTRUCTOR` view in `StudentsPage` & `QrCardPrint`** (`client/src/pages/students/StudentsPage.jsx:75-79,153-210`, `client/src/pages/students/components/QrCardPrint.jsx:39`)
    - Skip `GET /api/branches` and hide the branch filter + QR Card button for `INSTRUCTOR`.
    - Remove the insecure `student.id` fallback in `QrCardPrint` (`student.qrToken` only).

### 3.2 Routing, Session UX & Print Layouts

- [ ] **[High] Fix root `/` redirect by role** (`client/src/App.jsx:52`)
    - Redirect `/` using `roleLanding(user.role)` instead of hardcoded `/dashboard`.
- [ ] **[High] Fix false "Session Expired" alert on `/login`** (`client/src/context/AuthContext.jsx:30-72`, `client/src/api/client.js:83-85`)
    - Do not set `sessionExpired = true` on initial unauthenticated `restoreSession()` mount.
- [ ] **[High] Fix `DashboardPage` session status enum & Arabic labels** (`client/src/pages/finance/DashboardPage.jsx:187-197`)
    - Map `CLOSED` (not `COMPLETED`), `SCHEDULED`, `RESCHEDULED`, `CANCELLED` to Arabic labels and semantic badge variants.
- [ ] **[High] Fix print views for QR Cards & Payment Receipts** (`QrCardPrint.jsx`, `PaymentsPage.jsx`, `QuickPaymentModal.jsx`, `index.css:131-157`)
    - Hide background app shell/tables during modal printing (`.no-print` / dedicated print container) and make `.print-qr-card` layout fit `85.6mm × 54mm` without clipping.
- [ ] **[High] Fix `PaymobCallbackPage` return link for `SECRETARY`** (`client/src/pages/finance/PaymobCallbackPage.jsx:129-131`) — use `roleLanding(user?.role)`.
- [ ] **[High] Fix `StudentProfilePage` QR error handling & English enums** (`client/src/pages/students/StudentProfilePage.jsx:387-395,620-686`)
    - Add `catch` + user alert to `handleRegenerateQr()`.
    - Map attendance (`PRESENT`, `LATE`, `ABSENT`, `EXCUSED`) and notification types/statuses to Arabic labels with proper semantic variants (`ABSENT` → `'due'`).
- [ ] **[High] Add `/my` nav item for `STUDENT` in `MainLayout`** (`client/src/layouts/MainLayout.jsx:28-107`).

### 3.3 State, Styling Tokens & Polish

- [ ] **[Medium] Fix `BranchesPage` room badge variant & Branch Edit `isActive` toggle** (`client/src/pages/admin/BranchesPage.jsx:387-444`) — change `'success'` → `'paid'` and add an active/inactive toggle.
- [ ] **[Medium] Fix `DailyClosingPage` redundant `/branches` fetch** (`client/src/pages/finance/DailyClosingPage.jsx:49-57`) — remove `branchId` from `listBranches` effect deps.
- [ ] **[Medium] Surface API fetch errors in `StudentsPage` & `StudentProfilePage`** instead of swallowing them silently.
- [ ] **[Medium] Replace invalid/undefined Tailwind classes** — `inset-e-2` → `end-2` (`StaffPage.jsx:530`), and replace undefined `text-ink-500`, `text-ink-800`, `text-text-muted`, `text-text-primary` with defined tokens (`text-ink-600`, `text-ink-700`, `text-ink-900`).
- [ ] **[Medium] Clean remaining raw enum / mixed labels & duplicate icon** — map `academicYear` to Arabic in `QrCardPrint.jsx:35`; remove duplicate `<CheckCircle2>` in `SettingsPage.jsx:395-397`; localize `StaffPage.jsx:444`, `SettingsPage.jsx:336`, `AuditLogsPage.jsx:130`.
- [ ] **[Low] Dead code & minor UX polish** — delete empty `client/src/routes/ProtectedRoute.jsx`; remove `{false && ...}` in `SettingsPage.jsx:619`; add `termId` select to Holiday modal; redirect authenticated users away from `/login`; add `role="tab"`/`aria-selected` in `MessagesPage.jsx`; format Cairo date in `DailyClosingPage` confirm modal; use `'duplicate'` cue in `ReceptionPage.jsx:260-267`.

---

## Phase 4 — Verification Gate (Mandatory After Each Phase)

- [ ] Run `npm run format`
- [ ] Run `npm run verify` (`format:check`, `db:validate`, `check:server`, `build:client`)
- [ ] Run `npm run test:unit` (all server & client Vitest suites + new regression tests for every fix)
- [ ] Apply forward Prisma migration (`npx prisma migrate dev` / `deploy`) and verify `/api/health`, `/api/ready`, and affected UI flows in Arabic RTL.
