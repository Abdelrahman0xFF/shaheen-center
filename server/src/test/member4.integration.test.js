import crypto from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { prisma } from '../config/prisma.js';
import { closeDb, resetDb } from './integration/db.js';
import { loginToken, makeBranch, makeUser } from './integration/fixtures.js';

// Member 4 (Mazen) — Manual attendance and close-session integration coverage.
// Requires TEST_DATABASE_URL pointing to a disposable database ending in `_test`.
// This file is excluded from `npm run test:unit` and runs with `npm run test:integration`.

async function makeInstructor(branchId, phone, name) {
    const user = await makeUser({
        name,
        phone,
        role: 'INSTRUCTOR',
        branchIds: [branchId],
    });

    const instructor = await prisma.instructor.create({
        data: {
            userId: user.id,
            subject: 'رياضيات',
        },
    });

    return { user, instructor };
}

async function makeStudent({ branchId, name, phone, parentPhone, qrToken }) {
    const parent = await prisma.parent.create({
        data: {
            name: `ولي أمر ${name}`,
            phone: parentPhone,
        },
    });

    return prisma.student.create({
        data: {
            branchId,
            parentId: parent.id,
            name,
            phone,
            parentPhone,
            academicYear: '3 ثانوي',
            qrToken,
        },
    });
}

async function makeAcademicScenario() {
    const now = new Date();
    const startsAt = new Date(now.getTime() - 5 * 60 * 1000);
    const endsAt = new Date(now.getTime() + 55 * 60 * 1000);
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const branchA = await makeBranch('فرع أ');
    const branchB = await makeBranch('فرع ب');

    const secretary = await makeUser({
        name: 'سكرتيرة أ',
        phone: '01000000001',
        role: 'SECRETARY',
        branchIds: [branchA.id],
    });

    const instructorA = await makeInstructor(branchA.id, '01000000002', 'مدرس أ');
    const instructorB = await makeInstructor(branchB.id, '01000000003', 'مدرس ب');

    const roomA = await prisma.room.create({
        data: { branchId: branchA.id, name: 'قاعة أ', capacity: 30 },
    });
    const roomB = await prisma.room.create({
        data: { branchId: branchB.id, name: 'قاعة ب', capacity: 30 },
    });

    const courseA = await prisma.course.create({
        data: {
            instructorId: instructorA.instructor.id,
            subject: 'رياضيات',
            academicYear: '3 ثانوي',
            fee: '500.00',
        },
    });
    const courseB = await prisma.course.create({
        data: {
            instructorId: instructorB.instructor.id,
            subject: 'فيزياء',
            academicYear: '3 ثانوي',
            fee: '500.00',
        },
    });

    const groupA = await prisma.group.create({
        data: {
            courseId: courseA.id,
            roomId: roomA.id,
            name: 'مجموعة أ',
            daysOfWeek: [0, 1, 2, 3, 4],
            startTime: '16:00',
            endTime: '18:00',
            capacity: 30,
        },
    });
    const groupB = await prisma.group.create({
        data: {
            courseId: courseB.id,
            roomId: roomB.id,
            name: 'مجموعة ب',
            daysOfWeek: [0, 1, 2, 3, 4],
            startTime: '16:00',
            endTime: '18:00',
            capacity: 30,
        },
    });

    const sessionA = await prisma.session.create({
        data: {
            groupId: groupA.id,
            roomId: roomA.id,
            date,
            startsAt,
            endsAt,
            status: 'SCHEDULED',
        },
    });
    const sessionB = await prisma.session.create({
        data: {
            groupId: groupB.id,
            roomId: roomB.id,
            date,
            startsAt,
            endsAt,
            status: 'SCHEDULED',
        },
    });

    const studentA = await makeStudent({
        branchId: branchA.id,
        name: 'طالب أ',
        phone: '01100000001',
        parentPhone: '01200000001',
        qrToken: crypto.randomBytes(24).toString('base64url'),
    });
    const studentB = await makeStudent({
        branchId: branchB.id,
        name: 'طالب ب',
        phone: '01100000002',
        parentPhone: '01200000002',
        qrToken: crypto.randomBytes(24).toString('base64url'),
    });

    await prisma.enrollment.create({
        data: {
            studentId: studentA.id,
            groupId: groupA.id,
            status: 'ACTIVE',
            startDate: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        },
    });
    await prisma.enrollment.create({
        data: {
            studentId: studentB.id,
            groupId: groupB.id,
            status: 'ACTIVE',
            startDate: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        },
    });

    return {
        branchA,
        branchB,
        secretary,
        instructorA,
        instructorB,
        sessionA,
        sessionB,
        studentA,
        studentB,
    };
}

function manualRequest(token, body) {
    return request(app)
        .post('/api/attendance/manual')
        .set('Authorization', `Bearer ${token}`)
        .send(body);
}

function closeRequest(token, sessionId) {
    return request(app)
        .post(`/api/attendance/sessions/${sessionId}/close`)
        .set('Authorization', `Bearer ${token}`);
}

function sheetRequest(token, sessionId) {
    return request(app)
        .get(`/api/attendance/sessions/${sessionId}`)
        .set('Authorization', `Bearer ${token}`);
}

function summaryRequest(token, studentId) {
    return request(app)
        .get(`/api/attendance/students/${studentId}/summary`)
        .set('Authorization', `Bearer ${token}`);
}

async function makeSummarySession({
    groupId,
    roomId,
    startsAt,
    status = 'CLOSED',
    absenceProcessedAt = status === 'CLOSED' ? new Date() : null,
}) {
    return prisma.session.create({
        data: {
            groupId,
            roomId,
            date: new Date(
                Date.UTC(startsAt.getUTCFullYear(), startsAt.getUTCMonth(), startsAt.getUTCDate()),
            ),
            startsAt,
            endsAt: new Date(startsAt.getTime() + 60 * 60 * 1000),
            status,
            absenceProcessedAt,
        },
    });
}

async function addSummaryAttendance({ sessionId, studentId, status, recordedById }) {
    return prisma.attendance.create({
        data: {
            sessionId,
            studentId,
            status,
            scannedAt: status === 'ABSENT' ? null : new Date(),
            recordedById,
        },
    });
}

async function waitForNotification(idempotencyKey) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
        const notification = await prisma.notification.findUnique({
            where: { idempotencyKey },
        });
        if (notification) return notification;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }

    return null;
}

describe('integration: manual attendance', () => {
    beforeAll(async () => {
        await resetDb();
    });

    afterAll(async () => {
        await closeDb();
    });

    beforeEach(async () => {
        await resetDb();
    });

    it('records manual attendance, writes an audit row, and does not notify', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await manualRequest(token, {
            sessionId: scenario.sessionA.id,
            studentId: scenario.studentA.id,
            reason: '  الطالب نسي الكارت  ',
        });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.attendance).toMatchObject({
            sessionId: scenario.sessionA.id,
            studentId: scenario.studentA.id,
            isManual: true,
            manualReason: 'الطالب نسي الكارت',
            recordedById: scenario.secretary.id,
        });

        const attendance = await prisma.attendance.findUnique({
            where: {
                sessionId_studentId: {
                    sessionId: scenario.sessionA.id,
                    studentId: scenario.studentA.id,
                },
            },
        });
        expect(attendance).toMatchObject({
            isManual: true,
            manualReason: 'الطالب نسي الكارت',
            recordedById: scenario.secretary.id,
        });

        const audit = await prisma.auditLog.findFirst({
            where: {
                action: 'ATTENDANCE_MANUAL_RECORDED',
                entity: 'Attendance',
                entityId: attendance.id,
            },
        });
        expect(audit).toBeTruthy();
        expect(audit.userId).toBe(scenario.secretary.id);

        const notificationCount = await prisma.notification.count({
            where: { studentId: scenario.studentA.id },
        });
        expect(notificationCount).toBe(0);
    });

    it('rejects a missing reason without writing attendance or audit rows', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await manualRequest(token, {
            sessionId: scenario.sessionA.id,
            studentId: scenario.studentA.id,
        });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(await prisma.attendance.count()).toBe(0);
        expect(
            await prisma.auditLog.count({
                where: { action: 'ATTENDANCE_MANUAL_RECORDED' },
            }),
        ).toBe(0);
    });

    it('returns DUPLICATE_ATTENDANCE and writes only one row, audit entry, and no notification', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);
        const body = {
            sessionId: scenario.sessionA.id,
            studentId: scenario.studentA.id,
            reason: 'الطالب نسي الكارت',
        };

        const first = await manualRequest(token, body);
        const second = await manualRequest(token, body);

        expect(first.status).toBe(201);
        expect(second.status).toBe(409);
        expect(second.body.error.code).toBe('DUPLICATE_ATTENDANCE');
        expect(await prisma.attendance.count()).toBe(1);
        expect(
            await prisma.auditLog.count({
                where: { action: 'ATTENDANCE_MANUAL_RECORDED' },
            }),
        ).toBe(1);
        expect(
            await prisma.notification.count({
                where: { studentId: scenario.studentA.id },
            }),
        ).toBe(0);
    });

    it('returns 403 for an explicit out-of-scope student (AUTHORIZATION contract)', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await manualRequest(token, {
            sessionId: scenario.sessionB.id,
            studentId: scenario.studentB.id,
            reason: 'الطالب نسي الكارت',
        });

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('BRANCH_FORBIDDEN');
        expect(await prisma.attendance.count()).toBe(0);
        expect(
            await prisma.auditLog.count({
                where: { action: 'ATTENDANCE_MANUAL_RECORDED' },
            }),
        ).toBe(0);
    });

    it('denies an in-scope student on an out-of-scope session at locked-session authorization', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await manualRequest(token, {
            sessionId: scenario.sessionB.id,
            studentId: scenario.studentA.id,
            reason: 'الطالب نسي الكارت',
        });

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('SESSION_NOT_FOUND');
        expect(await prisma.attendance.count()).toBe(0);
        expect(
            await prisma.auditLog.count({
                where: { action: 'ATTENDANCE_MANUAL_RECORDED' },
            }),
        ).toBe(0);
    });

    it('allows an instructor to mark only their own session', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.instructorA.user);

        const ownSession = await manualRequest(token, {
            sessionId: scenario.sessionA.id,
            studentId: scenario.studentA.id,
            reason: 'الطالب نسي الكارت',
        });
        expect(ownSession.status).toBe(201);

        const otherSession = await manualRequest(token, {
            sessionId: scenario.sessionB.id,
            studentId: scenario.studentA.id,
            reason: 'الطالب نسي الكارت',
        });
        expect(otherSession.status).toBe(404);
        expect(otherSession.body.error.code).toBe('SESSION_NOT_FOUND');
        expect(await prisma.attendance.count()).toBe(1);
    });

    it('denies the STUDENT role at the route', async () => {
        const scenario = await makeAcademicScenario();
        const studentUser = await makeUser({
            name: 'حساب طالب',
            phone: '01000000009',
            role: 'STUDENT',
            branchIds: [scenario.branchA.id],
        });
        const token = await loginToken(app, request, studentUser);

        const res = await manualRequest(token, {
            sessionId: scenario.sessionA.id,
            studentId: scenario.studentA.id,
            reason: 'الطالب نسي الكارت',
        });

        expect(res.status).toBe(403);
        expect(await prisma.attendance.count()).toBe(0);
    });

    it('rejects a cancelled session', async () => {
        const scenario = await makeAcademicScenario();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: { status: 'CANCELLED' },
        });
        const token = await loginToken(app, request, scenario.secretary);

        const res = await manualRequest(token, {
            sessionId: scenario.sessionA.id,
            studentId: scenario.studentA.id,
            reason: 'الطالب نسي الكارت',
        });

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('SESSION_CANCELLED');
        expect(await prisma.attendance.count()).toBe(0);
    });
});

describe('integration: close session / mark absent', () => {
    beforeEach(async () => {
        await resetDb();
    });

    afterAll(async () => {
        await closeDb();
    });

    it('closes an ended session, creates ABSENT rows without duplicates, and notifies absentees once', async () => {
        const scenario = await makeAcademicScenario();
        const now = Date.now();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: {
                startsAt: new Date(now - 60 * 60 * 1000),
                endsAt: new Date(now - 60 * 1000),
            },
        });

        const extraStudent = await makeStudent({
            branchId: scenario.branchA.id,
            name: 'طالب غائب',
            phone: '01100000010',
            parentPhone: '01200000010',
            qrToken: crypto.randomBytes(24).toString('base64url'),
        });
        await prisma.enrollment.create({
            data: {
                studentId: extraStudent.id,
                groupId: scenario.sessionA.groupId,
                status: 'ACTIVE',
                startDate: new Date(now - 24 * 60 * 60 * 1000),
            },
        });
        await prisma.attendance.create({
            data: {
                sessionId: scenario.sessionA.id,
                studentId: scenario.studentA.id,
                status: 'PRESENT',
                scannedAt: new Date(now - 5 * 60 * 1000),
                recordedById: scenario.secretary.id,
            },
        });

        const token = await loginToken(app, request, scenario.secretary);
        const res = await closeRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.session).toMatchObject({
            id: scenario.sessionA.id,
            status: 'CLOSED',
        });
        expect(res.body.data.summary).toMatchObject({
            enrolled: 2,
            present: 1,
            late: 0,
            absent: 1,
            createdAbsent: 1,
            alreadyClosed: false,
        });

        const rows = await prisma.attendance.findMany({
            where: { sessionId: scenario.sessionA.id },
        });
        expect(rows).toHaveLength(2);
        expect(rows.find((row) => row.studentId === extraStudent.id)).toMatchObject({
            status: 'ABSENT',
            scannedAt: null,
            isManual: false,
            recordedById: scenario.secretary.id,
        });

        const closedSession = await prisma.session.findUnique({
            where: { id: scenario.sessionA.id },
        });
        expect(closedSession.status).toBe('CLOSED');
        expect(closedSession.absenceProcessedAt).toBeTruthy();

        const idempotencyKey = `absence:${scenario.sessionA.id}:${extraStudent.id}`;
        const notification = await waitForNotification(idempotencyKey);
        expect(notification).toMatchObject({
            studentId: extraStudent.id,
            recipientPhone: extraStudent.parentPhone,
            type: 'ABSENCE',
            idempotencyKey,
        });

        const repeat = await closeRequest(token, scenario.sessionA.id);
        expect(repeat.status).toBe(200);
        expect(repeat.body.data.summary).toMatchObject({
            createdAbsent: 0,
            alreadyClosed: true,
        });
        expect(await prisma.attendance.count({ where: { sessionId: scenario.sessionA.id } })).toBe(
            2,
        );
        expect(await prisma.notification.count({ where: { idempotencyKey } })).toBe(1);
    });

    it('rejects closing before the session ends', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await closeRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('SESSION_NOT_ENDED');
        expect(await prisma.attendance.count()).toBe(0);
        const session = await prisma.session.findUnique({
            where: { id: scenario.sessionA.id },
        });
        expect(session.status).toBe('SCHEDULED');
        expect(session.absenceProcessedAt).toBeNull();
    });

    it('rejects closing a RESCHEDULED session before its updated endsAt', async () => {
        const scenario = await makeAcademicScenario();
        const now = Date.now();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: {
                status: 'RESCHEDULED',
                startsAt: new Date(now - 60 * 60 * 1000),
                endsAt: new Date(now + 60 * 60 * 1000),
            },
        });
        const token = await loginToken(app, request, scenario.secretary);

        const res = await closeRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('SESSION_NOT_ENDED');
        expect(await prisma.attendance.count()).toBe(0);

        const session = await prisma.session.findUnique({
            where: { id: scenario.sessionA.id },
        });
        expect(session.status).toBe('RESCHEDULED');
        expect(session.absenceProcessedAt).toBeNull();
    });

    it('closes a RESCHEDULED session after its updated endsAt and remains idempotent', async () => {
        const scenario = await makeAcademicScenario();
        const now = Date.now();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: {
                status: 'RESCHEDULED',
                startsAt: new Date(now - 2 * 60 * 60 * 1000),
                endsAt: new Date(now - 60 * 1000),
            },
        });

        const extraStudent = await makeStudent({
            branchId: scenario.branchA.id,
            name: 'طالب غائب',
            phone: '01100000011',
            parentPhone: '01200000011',
            qrToken: crypto.randomBytes(24).toString('base64url'),
        });
        await prisma.enrollment.create({
            data: {
                studentId: extraStudent.id,
                groupId: scenario.sessionA.groupId,
                status: 'ACTIVE',
                startDate: new Date(now - 24 * 60 * 60 * 1000),
            },
        });
        await prisma.attendance.create({
            data: {
                sessionId: scenario.sessionA.id,
                studentId: scenario.studentA.id,
                status: 'PRESENT',
                scannedAt: new Date(now - 5 * 60 * 1000),
                recordedById: scenario.secretary.id,
            },
        });

        const sessionCountBefore = await prisma.session.count();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await closeRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(200);
        expect(res.body.data.session).toMatchObject({
            id: scenario.sessionA.id,
            status: 'CLOSED',
        });
        expect(res.body.data.summary).toMatchObject({
            enrolled: 2,
            present: 1,
            late: 0,
            absent: 1,
            createdAbsent: 1,
            alreadyClosed: false,
        });

        const rows = await prisma.attendance.findMany({
            where: { sessionId: scenario.sessionA.id },
        });
        expect(rows).toHaveLength(2);
        expect(rows.find((row) => row.studentId === scenario.studentA.id)).toMatchObject({
            sessionId: scenario.sessionA.id,
            status: 'PRESENT',
        });
        expect(rows.find((row) => row.studentId === extraStudent.id)).toMatchObject({
            sessionId: scenario.sessionA.id,
            status: 'ABSENT',
            scannedAt: null,
        });

        const closedSession = await prisma.session.findUnique({
            where: { id: scenario.sessionA.id },
        });
        expect(closedSession).toMatchObject({
            id: scenario.sessionA.id,
            status: 'CLOSED',
        });
        expect(closedSession.absenceProcessedAt).toBeTruthy();
        expect(await prisma.session.count()).toBe(sessionCountBefore);

        const idempotencyKey = `absence:${scenario.sessionA.id}:${extraStudent.id}`;
        expect(await waitForNotification(idempotencyKey)).toBeTruthy();

        const repeat = await closeRequest(token, scenario.sessionA.id);
        expect(repeat.status).toBe(200);
        expect(repeat.body.data.summary).toMatchObject({
            createdAbsent: 0,
            alreadyClosed: true,
        });
        expect(await prisma.attendance.count({ where: { sessionId: scenario.sessionA.id } })).toBe(
            2,
        );
        expect(await prisma.session.count()).toBe(sessionCountBefore);
    });

    it('rejects a cancelled session', async () => {
        const scenario = await makeAcademicScenario();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: {
                status: 'CANCELLED',
                endsAt: new Date(Date.now() - 60 * 1000),
            },
        });
        const token = await loginToken(app, request, scenario.secretary);

        const res = await closeRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('SESSION_CANCELLED');
        expect(await prisma.attendance.count()).toBe(0);
    });

    it('returns 404 for an out-of-scope session at locked-session authorization', async () => {
        const scenario = await makeAcademicScenario();
        await prisma.session.update({
            where: { id: scenario.sessionB.id },
            data: { endsAt: new Date(Date.now() - 60 * 1000) },
        });
        const token = await loginToken(app, request, scenario.secretary);

        const res = await closeRequest(token, scenario.sessionB.id);

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('SESSION_NOT_FOUND');
        expect(await prisma.attendance.count()).toBe(0);
    });

    it('allows an instructor to close only their own session', async () => {
        const scenario = await makeAcademicScenario();
        const now = Date.now();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: { endsAt: new Date(now - 60 * 1000) },
        });
        await prisma.session.update({
            where: { id: scenario.sessionB.id },
            data: { endsAt: new Date(now - 60 * 1000) },
        });
        const token = await loginToken(app, request, scenario.instructorA.user);

        const own = await closeRequest(token, scenario.sessionA.id);
        expect(own.status).toBe(200);
        await waitForNotification(`absence:${scenario.sessionA.id}:${scenario.studentA.id}`);

        const other = await closeRequest(token, scenario.sessionB.id);
        expect(other.status).toBe(404);
        expect(other.body.error.code).toBe('SESSION_NOT_FOUND');
        expect(await prisma.attendance.count()).toBe(1);
    });

    it('denies the STUDENT role at the route', async () => {
        const scenario = await makeAcademicScenario();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: { endsAt: new Date(Date.now() - 60 * 1000) },
        });
        const studentUser = await makeUser({
            name: 'حساب طالب',
            phone: '01000000009',
            role: 'STUDENT',
            branchIds: [scenario.branchA.id],
        });
        const token = await loginToken(app, request, studentUser);

        const res = await closeRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(403);
        expect(await prisma.attendance.count()).toBe(0);
    });

    it('serializes concurrent close requests without duplicate absences or notifications', async () => {
        const scenario = await makeAcademicScenario();
        const now = Date.now();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: { endsAt: new Date(now - 60 * 1000) },
        });
        const extraStudent = await makeStudent({
            branchId: scenario.branchA.id,
            name: 'طالب إضافي',
            phone: '01100000011',
            parentPhone: '01200000011',
            qrToken: crypto.randomBytes(24).toString('base64url'),
        });
        await prisma.enrollment.create({
            data: {
                studentId: extraStudent.id,
                groupId: scenario.sessionA.groupId,
                status: 'ACTIVE',
                startDate: new Date(now - 24 * 60 * 60 * 1000),
            },
        });
        const token = await loginToken(app, request, scenario.secretary);

        const results = await Promise.all([
            closeRequest(token, scenario.sessionA.id),
            closeRequest(token, scenario.sessionA.id),
        ]);

        expect(results.map((result) => result.status)).toEqual([200, 200]);
        expect(await prisma.attendance.count({ where: { sessionId: scenario.sessionA.id } })).toBe(
            2,
        );
        expect(results.map((result) => result.body.data.summary.alreadyClosed).sort()).toEqual([
            false,
            true,
        ]);

        const notificationKey = `absence:${scenario.sessionA.id}:${extraStudent.id}`;
        await Promise.all([
            waitForNotification(`absence:${scenario.sessionA.id}:${scenario.studentA.id}`),
            waitForNotification(notificationKey),
        ]);
        expect(
            await prisma.notification.count({ where: { idempotencyKey: notificationKey } }),
        ).toBe(1);
    });
});

describe('integration: attendance sheet', () => {
    beforeEach(async () => {
        await resetDb();
    });

    afterAll(async () => {
        await closeDb();
    });

    it('returns the sheet with all four statuses and safe student details', async () => {
        const scenario = await makeAcademicScenario();
        const extraStudents = [];
        for (let index = 0; index < 3; index += 1) {
            extraStudents.push(
                await makeStudent({
                    branchId: scenario.branchA.id,
                    name: `طالب إضافي ${index + 1}`,
                    phone: `0110000010${index}`,
                    parentPhone: `0120000010${index}`,
                    qrToken: crypto.randomBytes(24).toString('base64url'),
                }),
            );
        }

        const statuses = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
        const students = [scenario.studentA, ...extraStudents];
        for (let index = 0; index < statuses.length; index += 1) {
            await prisma.attendance.create({
                data: {
                    sessionId: scenario.sessionA.id,
                    studentId: students[index].id,
                    status: statuses[index],
                    scannedAt: statuses[index] === 'ABSENT' ? null : new Date(),
                    isManual: statuses[index] === 'LATE',
                    manualReason: statuses[index] === 'LATE' ? 'تأخر عن الحصة' : null,
                    recordedById: scenario.secretary.id,
                },
            });
        }

        const token = await loginToken(app, request, scenario.secretary);
        const res = await sheetRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.session).toMatchObject({
            id: scenario.sessionA.id,
            status: 'SCHEDULED',
            absenceProcessedAt: null,
            group: { id: scenario.sessionA.groupId },
            room: { id: scenario.sessionA.roomId },
            branch: { id: scenario.branchA.id },
        });
        expect(res.body.data.summary).toEqual({
            total: 4,
            present: 1,
            late: 1,
            absent: 1,
            excused: 1,
        });
        expect(res.body.data.attendances).toHaveLength(4);
        expect(res.body.data.attendances.map((row) => row.status).sort()).toEqual(
            [...statuses].sort(),
        );

        for (const row of res.body.data.attendances) {
            expect(row.student).toBeTruthy();
            expect(row.student).not.toHaveProperty('parentPhone');
            expect(row.student).not.toHaveProperty('phone');
            expect(row.student).not.toHaveProperty('nationalId');
            expect(row.student).not.toHaveProperty('nationalIdEncrypted');
            expect(row.student).not.toHaveProperty('nationalIdImageUrl');
            expect(row.student).not.toHaveProperty('qrToken');
        }
    });

    it('returns 404 when the session does not exist', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await sheetRequest(token, 'missing-session');

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('SESSION_NOT_FOUND');
    });

    it('denies the STUDENT role at the route', async () => {
        const scenario = await makeAcademicScenario();
        const studentUser = await makeUser({
            name: 'طالب مستخدم',
            phone: '01000000019',
            role: 'STUDENT',
            branchIds: [scenario.branchA.id],
        });
        const token = await loginToken(app, request, studentUser);

        const res = await sheetRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(403);
    });

    it('returns 404 for an out-of-scope branch session', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await sheetRequest(token, scenario.sessionB.id);

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('SESSION_NOT_FOUND');
    });

    it('allows an instructor to read only their own session', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.instructorA.user);

        const own = await sheetRequest(token, scenario.sessionA.id);
        expect(own.status).toBe(200);

        const other = await sheetRequest(token, scenario.sessionB.id);
        expect(other.status).toBe(404);
        expect(other.body.error.code).toBe('SESSION_NOT_FOUND');
    });

    it('returns an empty sheet when the session has no attendance records', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const res = await sheetRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(200);
        expect(res.body.data.attendances).toEqual([]);
        expect(res.body.data.summary).toEqual({
            total: 0,
            present: 0,
            late: 0,
            absent: 0,
            excused: 0,
        });
    });

    it('reads a RESCHEDULED session without creating replacement rows or attendances', async () => {
        const scenario = await makeAcademicScenario();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: { status: 'RESCHEDULED' },
        });
        await prisma.attendance.create({
            data: {
                sessionId: scenario.sessionA.id,
                studentId: scenario.studentA.id,
                status: 'PRESENT',
                scannedAt: new Date(),
                recordedById: scenario.secretary.id,
            },
        });

        const token = await loginToken(app, request, scenario.secretary);
        const res = await sheetRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(200);
        expect(res.body.data.session).toMatchObject({
            id: scenario.sessionA.id,
            status: 'RESCHEDULED',
        });
        expect(res.body.data.attendances).toHaveLength(1);
        expect(await prisma.session.count()).toBe(2);
        expect(await prisma.attendance.count({ where: { sessionId: scenario.sessionA.id } })).toBe(
            1,
        );
    });

    it('returns ABSENT rows created by the close-session flow', async () => {
        const scenario = await makeAcademicScenario();
        const now = Date.now();
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: {
                startsAt: new Date(now - 60 * 60 * 1000),
                endsAt: new Date(now - 60 * 1000),
            },
        });

        const token = await loginToken(app, request, scenario.secretary);
        const closeRes = await closeRequest(token, scenario.sessionA.id);
        expect(closeRes.status).toBe(200);

        const res = await sheetRequest(token, scenario.sessionA.id);

        expect(res.status).toBe(200);
        expect(res.body.data.session).toMatchObject({
            id: scenario.sessionA.id,
            status: 'CLOSED',
        });
        expect(res.body.data.summary).toMatchObject({
            total: 1,
            absent: 1,
        });
        expect(res.body.data.attendances[0]).toMatchObject({
            status: 'ABSENT',
            student: { id: scenario.studentA.id },
        });
    });
});

describe('integration: student attendance summary', () => {
    beforeEach(async () => {
        await resetDb();
    });

    afterAll(async () => {
        await closeDb();
    });

    it('aggregates same-course groups, uses Cairo months, and excludes ineligible sessions', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);
        const groupA = await prisma.group.findUnique({
            where: { id: scenario.sessionA.groupId },
        });
        const groupA2 = await prisma.group.create({
            data: {
                courseId: groupA.courseId,
                roomId: groupA.roomId,
                name: 'مجموعة أ2',
                daysOfWeek: [0, 1, 2, 3, 4],
                startTime: '16:00',
                endTime: '18:00',
                capacity: 30,
            },
        });

        const firstStartsAt = new Date('2026-09-30T23:30:00.000Z');
        await prisma.session.update({
            where: { id: scenario.sessionA.id },
            data: {
                status: 'CLOSED',
                absenceProcessedAt: new Date(),
                date: new Date('2026-09-30T00:00:00.000Z'),
                startsAt: firstStartsAt,
                endsAt: new Date(firstStartsAt.getTime() + 60 * 60 * 1000),
            },
        });
        await addSummaryAttendance({
            sessionId: scenario.sessionA.id,
            studentId: scenario.studentA.id,
            status: 'PRESENT',
            recordedById: scenario.secretary.id,
        });

        const septemberSession = await makeSummarySession({
            groupId: groupA2.id,
            roomId: groupA.roomId,
            startsAt: new Date('2026-09-15T10:00:00.000Z'),
        });
        await addSummaryAttendance({
            sessionId: septemberSession.id,
            studentId: scenario.studentA.id,
            status: 'LATE',
            recordedById: scenario.secretary.id,
        });

        const absentSession = await makeSummarySession({
            groupId: groupA.id,
            roomId: groupA.roomId,
            startsAt: new Date('2026-10-05T10:00:00.000Z'),
        });
        await addSummaryAttendance({
            sessionId: absentSession.id,
            studentId: scenario.studentA.id,
            status: 'ABSENT',
            recordedById: scenario.secretary.id,
        });

        const excusedSession = await makeSummarySession({
            groupId: groupA.id,
            roomId: groupA.roomId,
            startsAt: new Date('2026-10-06T10:00:00.000Z'),
        });
        await addSummaryAttendance({
            sessionId: excusedSession.id,
            studentId: scenario.studentA.id,
            status: 'EXCUSED',
            recordedById: scenario.secretary.id,
        });

        const cancelledSession = await makeSummarySession({
            groupId: groupA.id,
            roomId: groupA.roomId,
            startsAt: new Date('2026-10-07T10:00:00.000Z'),
            status: 'CANCELLED',
        });
        await addSummaryAttendance({
            sessionId: cancelledSession.id,
            studentId: scenario.studentA.id,
            status: 'PRESENT',
            recordedById: scenario.secretary.id,
        });

        const openSession = await makeSummarySession({
            groupId: groupA.id,
            roomId: groupA.roomId,
            startsAt: new Date('2026-10-08T10:00:00.000Z'),
            status: 'SCHEDULED',
        });
        await addSummaryAttendance({
            sessionId: openSession.id,
            studentId: scenario.studentA.id,
            status: 'PRESENT',
            recordedById: scenario.secretary.id,
        });

        const unprocessedSession = await makeSummarySession({
            groupId: groupA.id,
            roomId: groupA.roomId,
            startsAt: new Date('2026-10-09T10:00:00.000Z'),
            status: 'CLOSED',
            absenceProcessedAt: null,
        });
        await addSummaryAttendance({
            sessionId: unprocessedSession.id,
            studentId: scenario.studentA.id,
            status: 'PRESENT',
            recordedById: scenario.secretary.id,
        });

        const res = await summaryRequest(token, scenario.studentA.id);

        expect(res.status).toBe(200);
        expect(res.body.data.student).toMatchObject({
            id: scenario.studentA.id,
            branch: { id: scenario.branchA.id },
        });
        expect(res.body.data.student).not.toHaveProperty('nationalIdEncrypted');
        expect(res.body.data.overall).toEqual({
            total: 4,
            present: 1,
            late: 1,
            absent: 1,
            excused: 1,
            considered: 3,
            attendancePercentage: 66.67,
        });
        expect(res.body.data.byCourse).toHaveLength(1);
        expect(res.body.data.byCourse[0].course.id).toBe(groupA.courseId);
        expect(res.body.data.byMonth).toEqual([
            {
                month: '2026-09',
                total: 1,
                present: 0,
                late: 1,
                absent: 0,
                excused: 0,
                considered: 1,
                attendancePercentage: 100,
            },
            {
                month: '2026-10',
                total: 3,
                present: 1,
                late: 0,
                absent: 1,
                excused: 1,
                considered: 2,
                attendancePercentage: 50,
            },
        ]);
    });

    it('includes historical attendance after the enrollment has ended', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);
        const session = await makeSummarySession({
            groupId: scenario.sessionA.groupId,
            roomId: scenario.sessionA.roomId,
            startsAt: new Date('2026-10-10T10:00:00.000Z'),
        });
        await addSummaryAttendance({
            sessionId: session.id,
            studentId: scenario.studentA.id,
            status: 'PRESENT',
            recordedById: scenario.secretary.id,
        });
        await prisma.enrollment.updateMany({
            where: { studentId: scenario.studentA.id },
            data: { status: 'ENDED', endDate: new Date() },
        });

        const res = await summaryRequest(token, scenario.studentA.id);

        expect(res.status).toBe(200);
        expect(res.body.data.overall).toMatchObject({
            total: 1,
            present: 1,
            considered: 1,
            attendancePercentage: 100,
        });
    });

    it('limits an instructor to their own courses and rejects students outside active ownership', async () => {
        const scenario = await makeAcademicScenario();
        const groupA = await prisma.group.findUnique({
            where: { id: scenario.sessionA.groupId },
        });
        const ownSession = await makeSummarySession({
            groupId: groupA.id,
            roomId: groupA.roomId,
            startsAt: new Date('2026-10-11T10:00:00.000Z'),
        });
        await addSummaryAttendance({
            sessionId: ownSession.id,
            studentId: scenario.studentA.id,
            status: 'PRESENT',
            recordedById: scenario.secretary.id,
        });
        const otherSession = await makeSummarySession({
            groupId: scenario.sessionB.groupId,
            roomId: scenario.sessionB.roomId,
            startsAt: new Date('2026-10-12T10:00:00.000Z'),
        });
        await addSummaryAttendance({
            sessionId: otherSession.id,
            studentId: scenario.studentA.id,
            status: 'LATE',
            recordedById: scenario.secretary.id,
        });

        const ownToken = await loginToken(app, request, scenario.instructorA.user);
        const ownRes = await summaryRequest(ownToken, scenario.studentA.id);
        expect(ownRes.status).toBe(200);
        expect(ownRes.body.data.overall).toMatchObject({
            total: 1,
            present: 1,
        });
        expect(ownRes.body.data.byCourse).toHaveLength(1);
        expect(ownRes.body.data.byCourse[0].course.id).toBe(groupA.courseId);

        const otherToken = await loginToken(app, request, scenario.instructorB.user);
        const otherRes = await summaryRequest(otherToken, scenario.studentA.id);
        expect(otherRes.status).toBe(403);
        expect(otherRes.body.error.code).toBe('FORBIDDEN');
    });

    it('enforces branch scope, STUDENT denial, missing/deleted students, and invalid ids', async () => {
        const scenario = await makeAcademicScenario();
        const token = await loginToken(app, request, scenario.secretary);

        const outOfBranch = await summaryRequest(token, scenario.studentB.id);
        expect(outOfBranch.status).toBe(403);
        expect(outOfBranch.body.error.code).toBe('BRANCH_FORBIDDEN');

        const missing = await summaryRequest(token, 'missing-student');
        expect(missing.status).toBe(404);
        expect(missing.body.error.code).toBe('STUDENT_NOT_FOUND');

        await prisma.student.update({
            where: { id: scenario.studentA.id },
            data: { deletedAt: new Date() },
        });
        const deleted = await summaryRequest(token, scenario.studentA.id);
        expect(deleted.status).toBe(404);
        expect(deleted.body.error.code).toBe('STUDENT_NOT_FOUND');

        const studentUser = await makeUser({
            name: 'حساب طالب',
            phone: '01000000029',
            role: 'STUDENT',
            branchIds: [scenario.branchA.id],
        });
        const studentToken = await loginToken(app, request, studentUser);
        const denied = await summaryRequest(studentToken, scenario.studentA.id);
        expect(denied.status).toBe(403);

        const noBranchUser = await makeUser({
            name: 'سكرتيرة بدون فرع',
            phone: '01000000030',
            role: 'SECRETARY',
            branchIds: [],
        });
        const noBranchToken = await loginToken(app, request, noBranchUser);
        const noBranch = await summaryRequest(noBranchToken, scenario.studentA.id);
        expect(noBranch.status).toBe(403);
        expect(noBranch.body.error.code).toBe('NO_BRANCH_ASSIGNED');

        const invalid = await request(app)
            .get('/api/attendance/students/%20/summary')
            .set('Authorization', `Bearer ${token}`);
        expect(invalid.status).toBe(400);
    });
});
