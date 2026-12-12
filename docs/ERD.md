# Shaheen Center — Database ERD

> Source: [server/prisma/schema.prisma](../server/prisma/schema.prisma) · UTC timestamps (`Africa/Cairo` display) · `Decimal(10, 2)` EGP money.

## 1. High-Level Overview (All 18 Tables)

```mermaid
erDiagram
    Branch ||--o{ Room : "has"
    Branch ||--o{ UserBranch : "assigns"
    Branch ||--o{ Student : "registers"
    Branch ||--o{ Payment : "collects"
    Branch ||--o{ CashClosing : "closes"

    User ||--o{ RefreshToken : "sessions"
    User ||--o{ UserBranch : "belongs to"
    User ||--o| Instructor : "profile"
    User |o--o| Student : "profile"
    User |o--o{ AuditLog : "logs"

    AcademicTerm |o--o{ Holiday : "holidays"
    AcademicTerm |o--o{ Group : "schedules"

    Instructor ||--o{ Course : "teaches"
    Course ||--o{ Group : "runs"
    Room ||--o{ Group : "hosts"
    Group ||--o{ Session : "generates"
    Room ||--o{ Session : "hosts"

    Parent ||--o{ Student : "guardian"
    Student ||--o{ Enrollment : "enrolls"
    Group ||--o{ Enrollment : "members"
    Session ||--o{ Attendance : "tracks"
    Student ||--o{ Attendance : "attends"

    Student ||--o{ Payment : "pays"
    Course ||--o{ Payment : "for"
    CashClosing |o--o{ Payment : "locks"
    Student ||--o{ Notification : "notifies"
```

---

## 2. Auth, Organization & Calendar

```mermaid
erDiagram
    User {
        string id PK
        Role role
        string name
        string phone UK
        string username UK
        boolean isActive
        int tokenVersion
    }

    RefreshToken {
        string id PK
        string userId FK
        string tokenHash UK
        string familyId
        string replacedByTokenId FK
        datetime expiresAt
        datetime revokedAt
    }

    Branch {
        string id PK
        string name UK
        string address
        string phone
        boolean isActive
    }

    UserBranch {
        string id PK
        string userId FK
        string branchId FK
    }

    Room {
        string id PK
        string branchId FK
        string name
        int capacity
        boolean isActive
    }

    AcademicTerm {
        string id PK
        string name
        string year
        datetime startDate
        datetime endDate
        boolean isActive
    }

    Holiday {
        string id PK
        string termId FK
        string name
        date date
        boolean isExceptional
    }

    AuditLog {
        string id PK
        string userId FK
        string action
        string entity
        string entityId
        datetime createdAt
    }

    Setting {
        string key PK
        string value
    }

    User ||--o{ RefreshToken : "owns"
    RefreshToken |o--o{ RefreshToken : "replaces"
    User ||--o{ UserBranch : "assigned"
    Branch ||--o{ UserBranch : "staff"
    Branch ||--o{ Room : "contains"
    AcademicTerm |o--o{ Holiday : "includes"
    User |o--o{ AuditLog : "records"
```

---

## 3. Academic Operations

```mermaid
erDiagram
    Instructor {
        string id PK
        string userId FK, UK
        string subject
        PayType payType
        decimal payValue
        boolean isActive
    }

    Course {
        string id PK
        string instructorId FK
        string subject
        string academicYear
        decimal fee
        boolean isActive
    }

    Group {
        string id PK
        string courseId FK
        string roomId FK
        string academicTermId FK
        string name
        int[] daysOfWeek
        string startTime
        string endTime
        int capacity
        boolean isActive
    }

    Session {
        string id PK
        string groupId FK
        string roomId FK
        date date
        datetime startsAt
        datetime endsAt
        SessionStatus status
    }

    Room {
        string id PK
        string branchId FK
        string name
        int capacity
    }

    AcademicTerm {
        string id PK
        string name
        string year
        boolean isActive
    }

    Instructor ||--o{ Course : "teaches"
    Course ||--o{ Group : "runs"
    Room ||--o{ Group : "hosts"
    AcademicTerm |o--o{ Group : "term"
    Group ||--o{ Session : "generates"
    Room ||--o{ Session : "assigned room"
```

---

## 4. Students, Enrollments & Attendance

```mermaid
erDiagram
    Parent {
        string id PK
        string name
        string phone UK
        string[] optedOutTypes
    }

    Student {
        string id PK
        string userId FK, UK
        string branchId FK
        string parentId FK
        string name
        string phone
        string academicYear
        string nationalIdEncrypted
        string nationalIdHash
        string qrToken UK
        datetime deletedAt
    }

    Enrollment {
        string id PK
        string studentId FK
        string groupId FK
        EnrollmentStatus status
        datetime startDate
        datetime endDate
        string overriddenById FK
    }

    Attendance {
        string id PK
        string sessionId FK
        string studentId FK
        AttendanceStatus status
        datetime scannedAt
        boolean isManual
        string recordedById FK
    }

    Group {
        string id PK
        string name
        int capacity
    }

    Session {
        string id PK
        datetime startsAt
        SessionStatus status
    }

    Parent ||--o{ Student : "guardian of"
    Student ||--o{ Enrollment : "enrolls in"
    Group ||--o{ Enrollment : "contains"
    Session ||--o{ Attendance : "tracks"
    Student ||--o{ Attendance : "marks"
```

---

## 5. Finance & Notifications

```mermaid
erDiagram
    Payment {
        string id PK
        string receiptNo UK
        string studentId FK
        string courseId FK
        string branchId FK
        decimal amount
        PaymentMethod method
        PaymentStatus status
        datetime periodStart
        datetime periodEnd
        string cashClosingId FK
        string gatewayOrderId UK
        string gatewayTransactionId UK
        datetime voidedAt
    }

    CashClosing {
        string id PK
        string branchId FK
        string secretaryId FK
        date closingDate
        decimal totalCash
        decimal totalDigital
        decimal totalAmount
        boolean isLocked
    }

    Notification {
        string id PK
        string studentId FK
        string recipientPhone
        NotificationType type
        NotificationStatus status
        string idempotencyKey UK
        datetime sentAt
    }

    MessageTemplate {
        string id PK
        string code UK
        NotificationType type
        string title
        boolean isActive
    }

    Student {
        string id PK
        string name
        string phone
    }

    Course {
        string id PK
        string subject
        decimal fee
    }

    Branch {
        string id PK
        string name
    }

    Student ||--o{ Payment : "pays"
    Course ||--o{ Payment : "for course"
    Branch ||--o{ Payment : "at branch"
    CashClosing |o--o{ Payment : "locks"
    Branch ||--o{ CashClosing : "closes"
    Student ||--o{ Notification : "receives"
```

---

## 6. Constraints, Partial Unique Indexes & Enums

| Table            | Constraint / Index                                                                | Purpose                                                             |
| :--------------- | :-------------------------------------------------------------------------------- | :------------------------------------------------------------------ |
| `Enrollment`     | `UNIQUE (studentId, groupId) WHERE status = 'ACTIVE'`                             | Prevents duplicate active enrollments in a group                    |
| `Student`        | `UNIQUE (nationalIdHash) WHERE deletedAt IS NULL`                                 | Unique active National ID; allows re-registration after soft-delete |
| `Student`        | `UNIQUE (phone) WHERE deletedAt IS NULL`                                          | Prevents duplicate active student phones                            |
| `Attendance`     | `UNIQUE (sessionId, studentId)`                                                   | One-time QR scan per student per session                            |
| `AcademicTerm`   | `UNIQUE (isActive) WHERE isActive = true` + `CHECK (startDate < endDate)`         | At most one active term                                             |
| `Branch`         | `UNIQUE (LOWER(TRIM(name)))`                                                      | Case-insensitive unique branch names                                |
| `Room` / `Group` | `UNIQUE (branchId, name)` / `UNIQUE (courseId, name)` + `CHECK (capacity > 0)`    | Unique names & positive capacity                                    |
| `Course`         | `UNIQUE (instructorId, subject, academicYear)`                                    | Prevents duplicate courses                                          |
| `Payment`        | `UNIQUE (receiptNo, gatewayOrderId, gatewayTransactionId)` + `CHECK (amount > 0)` | Receipt/Paymob idempotency & positive amount                        |
| `CashClosing`    | `UNIQUE (secretaryId, branchId, closingDate)`                                     | One daily closing per secretary per branch                          |
| `Notification`   | `UNIQUE (idempotencyKey)`                                                         | Prevents duplicate notifications                                    |
| `User`           | `UNIQUE (phone)` + `UNIQUE (LOWER(username)) WHERE username IS NOT NULL`          | Unique phones & case-insensitive staff emails                       |

**Enums:**
`Role` (`ADMIN`, `BRANCH_MANAGER`, `SECRETARY`, `INSTRUCTOR`, `STUDENT`) · `PayType` (`PERCENTAGE`, `PER_SESSION`, `MONTHLY_SALARY`) · `EnrollmentStatus` (`ACTIVE`, `PAUSED`, `ENDED`) · `SessionStatus` (`SCHEDULED`, `CANCELLED`, `RESCHEDULED`, `CLOSED`) · `AttendanceStatus` (`PRESENT`, `LATE`, `ABSENT`, `EXCUSED`) · `PaymentMethod` (`CASH`, `VODAFONE_CASH`, `INSTAPAY`, `CARD`, `PAYMOB`, `OTHER`) · `PaymentStatus` (`PENDING`, `COMPLETED`, `FAILED`, `VOIDED`) · `NotificationType` (`ARRIVAL`, `ABSENCE`, `PAYMENT_RECEIPT`, `SESSION_CHANGE`, `ANNOUNCEMENT`) · `NotificationStatus` (`QUEUED`, `SENT`, `SENT_MOCK`, `FAILED`)
