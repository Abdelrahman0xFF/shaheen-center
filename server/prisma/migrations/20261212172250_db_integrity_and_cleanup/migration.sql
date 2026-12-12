-- DropIndex
DROP INDEX "Student_nationalIdHash_key";

-- AlterTable
ALTER TABLE "Payment" DROP COLUMN "deletedAt";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "refreshTokenHash";

-- CreateIndex
CREATE UNIQUE INDEX "Course_instructorId_subject_academicYear_key" ON "Course"("instructorId", "subject", "academicYear");

-- CreateIndex
CREATE UNIQUE INDEX "Group_courseId_name_key" ON "Group"("courseId", "name");

-- CreateIndex
CREATE INDEX "Student_nationalIdHash_idx" ON "Student"("nationalIdHash");

-- Clean any dangling replacement references before adding self-referencing FK
UPDATE "RefreshToken"
SET "replacedByTokenId" = NULL
WHERE "replacedByTokenId" IS NOT NULL
  AND "replacedByTokenId" NOT IN (SELECT "id" FROM "RefreshToken");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_replacedByTokenId_fkey" FOREIGN KEY ("replacedByTokenId") REFERENCES "RefreshToken"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Partial unique indexes & CHECK constraints (Phase 1 DB integrity)
CREATE UNIQUE INDEX "Enrollment_active_student_group_key"
  ON "Enrollment" ("studentId", "groupId")
  WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX "Student_active_nationalIdHash_key"
  ON "Student" ("nationalIdHash")
  WHERE "deletedAt" IS NULL AND "nationalIdHash" IS NOT NULL;

CREATE UNIQUE INDEX "Student_active_phone_key"
  ON "Student" ("phone")
  WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX "AcademicTerm_single_active_key"
  ON "AcademicTerm" ("isActive")
  WHERE "isActive" = true;

CREATE UNIQUE INDEX "Branch_name_lower_key"
  ON "Branch" (LOWER(TRIM("name")));

CREATE UNIQUE INDEX "User_username_lower_key"
  ON "User" (LOWER("username"))
  WHERE "username" IS NOT NULL;

ALTER TABLE "AcademicTerm"
  ADD CONSTRAINT "AcademicTerm_date_range_check" CHECK ("startDate" < "endDate");

ALTER TABLE "Room"
  ADD CONSTRAINT "Room_capacity_positive_check" CHECK ("capacity" > 0);

ALTER TABLE "Group"
  ADD CONSTRAINT "Group_capacity_positive_check" CHECK ("capacity" > 0);

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amount_positive_check" CHECK ("amount" > 0);
