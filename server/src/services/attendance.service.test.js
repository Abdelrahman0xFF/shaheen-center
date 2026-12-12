import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cairoDateStartUtc } from '../utils/dateTime.js';

const {
    prismaMock,
    txMock,
    getSettingsMock,
    getStudentSubscriptionStatusMock,
    enqueueNotificationMock,
    logAuditMock,
} = vi.hoisted(() => {
    const transactionClient = {
        $queryRaw: vi.fn(),
        session: { findUnique: vi.fn(), update: vi.fn() },
        enrollment: { findFirst: vi.fn(), findMany: vi.fn() },
        attendance: {
            create: vi.fn(),
            createManyAndReturn: vi.fn(),
            findMany: vi.fn(),
            findUnique: vi.fn(),
        },
    };

    return {
        prismaMock: {
            student: { findFirst: vi.fn() },
            session: {
                findFirst: vi.fn(),
                findUnique: vi.fn(),
                findMany: vi.fn(),
                count: vi.fn(),
            },
            enrollment: { findFirst: vi.fn() },
            attendance: { findUnique: vi.fn(), findMany: vi.fn() },
            $transaction: vi.fn(),
        },
        txMock: transactionClient,
        getSettingsMock: vi.fn(),
        getStudentSubscriptionStatusMock: vi.fn(),
        enqueueNotificationMock: vi.fn(),
        logAuditMock: vi.fn(),
    };
});

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('./settings.service.js', () => ({ getSettings: getSettingsMock }));
vi.mock('./payments.service.js', () => ({
    getStudentSubscriptionStatus: getStudentSubscriptionStatusMock,
}));
vi.mock('./notifications.service.js', () => ({
    enqueueNotification: enqueueNotificationMock,
}));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

import {
    closeSessionAttendance,
    getReceptionSessions,
    getSessionAttendanceSheet,
    getStudentAttendanceSummary,
    markManualAttendance,
    scanQr,
} from './attendance.service.js';

const NOW = new Date('2026-12-05T16:05:00.000Z');
const SESSION_START = new Date('2026-12-05T16:00:00.000Z');
const SESSION_END = new Date('2026-12-05T18:00:00.000Z');
const AFTER_SESSION = new Date('2026-12-05T18:05:00.000Z');
const QR_TOKEN = 'A'.repeat(32);

const user = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };

function makeStudent(overrides = {}) {
    return {
        id: 'stu-1',
        name: 'أحمد محمود',
        photoUrl: 'https://example.com/student.jpg',
        academicYear: '3 ثانوي',
        parentPhone: '01012345678',
        branchId: 'br-1',
        ...overrides,
    };
}

function makeSession(overrides = {}) {
    return {
        id: 'sess-1',
        groupId: 'grp-1',
        date: new Date('2026-12-05T00:00:00.000Z'),
        startsAt: SESSION_START,
        endsAt: SESSION_END,
        status: 'SCHEDULED',
        absenceProcessedAt: null,
        group: {
            id: 'grp-1',
            name: 'مجموعة الأحد',
            courseId: 'course-1',
            course: {
                id: 'course-1',
                subject: 'رياضيات',
                instructor: { userId: 'inst-user-1', user: { name: 'أ. محمد' } },
            },
        },
        room: {
            id: 'room-1',
            name: 'قاعة 1',
            branch: { id: 'br-1', name: 'الفرع الرئيسي' },
        },
        _count: { attendances: 3 },
        ...overrides,
    };
}

function makeAttendance(overrides = {}) {
    return {
        id: 'att-1',
        sessionId: 'sess-1',
        studentId: 'stu-1',
        status: 'PRESENT',
        scannedAt: NOW,
        isManual: false,
        manualReason: null,
        recordedById: 'u-1',
        ...overrides,
    };
}

function makeAttendanceRow(overrides = {}) {
    const { student: studentOverrides = {}, ...attendanceOverrides } = overrides;

    return {
        ...makeAttendance(attendanceOverrides),
        student: {
            id: attendanceOverrides.studentId ?? 'stu-1',
            name: 'طالب',
            photoUrl: 'https://example.com/student.jpg',
            academicYear: '3 ثانوي',
            parentPhone: '01012345678',
            ...studentOverrides,
        },
    };
}

function makeEnrollmentRow(studentId, overrides = {}) {
    return {
        studentId,
        student: {
            id: studentId,
            name: `طالب ${studentId}`,
            photoUrl: null,
            academicYear: '3 ثانوي',
            parentPhone: '01012345678',
            ...overrides,
        },
    };
}

function makeSummaryStudent(overrides = {}) {
    return {
        ...makeStudent(),
        branch: { id: 'br-1', name: 'الفرع الرئيسي' },
        ...overrides,
    };
}

function makeSummaryAttendance({ status = 'PRESENT', startsAt = SESSION_START, course = {} } = {}) {
    return {
        status,
        session: {
            startsAt,
            group: {
                course: {
                    id: 'course-1',
                    subject: 'رياضيات',
                    academicYear: '3 ثانوي',
                    ...course,
                },
            },
        },
    };
}

async function expectApiError(promise, statusCode, code) {
    await expect(promise).rejects.toMatchObject({ statusCode, code });
}

async function flushScheduledNotifications() {
    await vi.runAllTimersAsync();
    for (let index = 0; index < 10; index += 1) {
        await Promise.resolve();
    }
}

let consoleErrorSpy;

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();

    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    prismaMock.$transaction.mockImplementation(async (callback) => callback(txMock));
    txMock.$queryRaw.mockResolvedValue([{ id: 'sess-1' }]);
    txMock.session.findUnique.mockResolvedValue(makeSession());
    txMock.enrollment.findFirst.mockResolvedValue({ id: 'enr-1' });
    txMock.attendance.create.mockImplementation(async ({ data }) => ({
        ...makeAttendance(),
        ...data,
    }));
    txMock.attendance.createManyAndReturn.mockImplementation(async ({ data }) =>
        data.map((row, index) => ({
            ...makeAttendance(),
            ...row,
            id: `att-abs-${index + 1}`,
        })),
    );
    txMock.attendance.findMany.mockResolvedValue([]);
    txMock.session.update.mockImplementation(async ({ data }) => ({
        ...makeSession(),
        ...data,
    }));
    txMock.enrollment.findMany.mockResolvedValue([]);
    prismaMock.student.findFirst.mockResolvedValue(makeStudent());
    prismaMock.session.findFirst.mockResolvedValue(makeSession());
    prismaMock.enrollment.findFirst.mockResolvedValue({ id: 'enr-1' });
    prismaMock.attendance.findUnique.mockResolvedValue(makeAttendance());
    getSettingsMock.mockResolvedValue({ late_threshold_minutes: 15 });
    getStudentSubscriptionStatusMock.mockResolvedValue({
        status: 'PAID',
        lastPayment: { id: 'pay-1' },
        periodEnd: null,
    });
    enqueueNotificationMock.mockResolvedValue({ id: 'notification-1' });
    logAuditMock.mockResolvedValue({ id: 'audit-1' });
});

afterEach(() => {
    vi.clearAllTimers();
    consoleErrorSpy.mockRestore();
    vi.useRealTimers();
});

describe('attendance.service', () => {
    describe('getReceptionSessions', () => {
        it('returns sessions for the Cairo day with pagination and attendance counts', async () => {
            prismaMock.session.count.mockResolvedValue(1);
            prismaMock.session.findMany.mockResolvedValue([makeSession()]);

            const result = await getReceptionSessions({}, null);

            const countWhere = prismaMock.session.count.mock.calls[0][0].where;
            expect(countWhere.startsAt.gte).toEqual(cairoDateStartUtc('2026-12-05'));
            expect(countWhere.AND).toBeUndefined();
            expect(prismaMock.session.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    skip: 0,
                    take: 20,
                    orderBy: { startsAt: 'asc' },
                }),
            );
            expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
            expect(result.items[0]).toMatchObject({
                id: 'sess-1',
                group: { id: 'grp-1', name: 'مجموعة الأحد' },
                course: { id: 'course-1', subject: 'رياضيات', instructorName: 'أ. محمد' },
                room: { id: 'room-1', name: 'قاعة 1' },
                branch: { id: 'br-1', name: 'الفرع الرئيسي' },
                attendanceCount: 3,
            });
            expect(result.items[0]).not.toHaveProperty('_count');
        });

        it('applies branch scope, search, and pagination filters', async () => {
            prismaMock.session.count.mockResolvedValue(0);
            prismaMock.session.findMany.mockResolvedValue([]);

            await getReceptionSessions(
                {
                    date: '2026-12-05',
                    page: '2',
                    limit: '10',
                    search: 'رياضيات',
                },
                ['br-1'],
            );

            const where = prismaMock.session.count.mock.calls[0][0].where;
            expect(where.AND).toContainEqual({
                room: { branchId: { in: ['br-1'] } },
            });
            expect(where.AND).toContainEqual({
                OR: expect.arrayContaining([
                    { group: { name: { contains: 'رياضيات', mode: 'insensitive' } } },
                    {
                        group: {
                            course: { subject: { contains: 'رياضيات', mode: 'insensitive' } },
                        },
                    },
                    { room: { name: { contains: 'رياضيات', mode: 'insensitive' } } },
                ]),
            });
            expect(prismaMock.session.findMany).toHaveBeenCalledWith(
                expect.objectContaining({ skip: 10, take: 10 }),
            );
        });

        it('fails closed when a non-admin has an empty branch scope', async () => {
            prismaMock.session.count.mockResolvedValue(0);
            prismaMock.session.findMany.mockResolvedValue([]);

            await getReceptionSessions({ date: '2026-12-05' }, []);

            const where = prismaMock.session.count.mock.calls[0][0].where;
            expect(where.AND).toContainEqual({
                room: { branchId: { in: [] } },
            });
        });

        it('rejects an invalid date even when called directly', async () => {
            await expectApiError(
                getReceptionSessions({ date: '2026-02-30' }, null),
                400,
                'VALIDATION_ERROR',
            );
            expect(prismaMock.session.count).not.toHaveBeenCalled();
        });
    });

    describe('scanQr', () => {
        it('records a PRESENT scan, returns the card, and enqueues one arrival notification', async () => {
            const result = await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);

            expect(enqueueNotificationMock).not.toHaveBeenCalled();
            await flushScheduledNotifications();

            expect(prismaMock.student.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { qrToken: QR_TOKEN, deletedAt: null },
                }),
            );
            expect(prismaMock.session.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        id: 'sess-1',
                        room: { branchId: { in: ['br-1'] } },
                    },
                }),
            );
            expect(prismaMock.enrollment.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        studentId: 'stu-1',
                        groupId: 'grp-1',
                        status: 'ACTIVE',
                        startDate: { lte: expect.any(Date) },
                        OR: [{ endDate: null }, { endDate: { gte: expect.any(Date) } }],
                    }),
                }),
            );
            expect(txMock.$queryRaw).toHaveBeenCalledTimes(1);
            const rawSql = txMock.$queryRaw.mock.calls[0][0].join('');
            expect(rawSql).toContain('"Session"');
            expect(rawSql).toContain('FOR UPDATE');
            expect(txMock.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
                txMock.attendance.create.mock.invocationCallOrder[0],
            );
            expect(txMock.attendance.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        sessionId: 'sess-1',
                        studentId: 'stu-1',
                        status: 'PRESENT',
                        scannedAt: NOW,
                        isManual: false,
                        recordedById: 'u-1',
                    }),
                }),
            );
            expect(getStudentSubscriptionStatusMock).toHaveBeenCalledWith('stu-1', 'course-1');
            expect(enqueueNotificationMock).toHaveBeenCalledTimes(1);
            expect(enqueueNotificationMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    studentId: 'stu-1',
                    recipientPhone: '01012345678',
                    type: 'ARRIVAL',
                    templateCode: 'ARRIVAL_AR',
                    idempotencyKey: 'arrival:sess-1:stu-1',
                    variables: expect.objectContaining({
                        studentName: 'أحمد محمود',
                        courseName: 'رياضيات',
                    }),
                }),
            );
            expect(result.attendance).toMatchObject({
                status: 'PRESENT',
                scannedAt: NOW,
                recordedById: 'u-1',
            });
            expect(result.student).not.toHaveProperty('qrToken');
            expect(result.student).not.toHaveProperty('parentPhone');
            expect(result.subscriptionStatus).toMatchObject({ status: 'PAID' });
            expect(JSON.stringify(result)).not.toContain(QR_TOKEN);
            expect(JSON.stringify(result)).not.toContain('01012345678');
        });

        it('treats a scan exactly at the late threshold as PRESENT', async () => {
            vi.setSystemTime(new Date('2026-12-05T16:15:00.000Z'));

            await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);

            expect(txMock.attendance.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ status: 'PRESENT' }),
                }),
            );
        });

        it('marks a scan one millisecond after the threshold as LATE', async () => {
            vi.setSystemTime(new Date('2026-12-05T16:15:00.001Z'));

            const result = await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);

            expect(txMock.attendance.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ status: 'LATE' }),
                }),
            );
            expect(result.attendance.status).toBe('LATE');
        });

        it('handles a zero-minute threshold at the exact boundary', async () => {
            getSettingsMock.mockResolvedValue({ late_threshold_minutes: 0 });
            vi.setSystemTime(SESSION_START);

            await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);

            expect(txMock.attendance.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ status: 'PRESENT' }),
                }),
            );
        });

        it('rejects a scan before the 60-minute window', async () => {
            vi.setSystemTime(new Date('2026-12-05T14:59:59.999Z'));

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                409,
                'SCAN_TOO_EARLY',
            );
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('allows a scan exactly at the 60-minute window boundary', async () => {
            vi.setSystemTime(new Date('2026-12-05T15:00:00.000Z'));

            await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);

            expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        });

        it('rejects a scan after the session ends', async () => {
            vi.setSystemTime(new Date('2026-12-05T18:00:00.001Z'));

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                409,
                'SCAN_WINDOW_CLOSED',
            );
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
        });

        it('rejects an unknown or deleted QR token', async () => {
            prismaMock.student.findFirst.mockResolvedValue(null);

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                404,
                'INVALID_QR',
            );
            expect(prismaMock.session.findFirst).not.toHaveBeenCalled();
        });

        it('rejects a missing or out-of-scope session', async () => {
            prismaMock.session.findFirst.mockResolvedValue(null);

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                404,
                'SESSION_NOT_FOUND',
            );
            expect(prismaMock.enrollment.findFirst).not.toHaveBeenCalled();
        });

        it('does not expose whether the student belongs to another branch', async () => {
            prismaMock.student.findFirst.mockResolvedValue(makeStudent({ branchId: 'br-2' }));

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                403,
                'BRANCH_FORBIDDEN',
            );
            expect(prismaMock.session.findFirst).not.toHaveBeenCalled();
        });

        it('allows an ADMIN to scan without a branch room filter', async () => {
            await scanQr(
                { sessionId: 'sess-1', qrToken: QR_TOKEN },
                { ...user, role: 'ADMIN' },
                null,
            );

            expect(prismaMock.session.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 'sess-1' },
                }),
            );
        });

        it.each(['CANCELLED', 'CLOSED'])('rejects a %s session', async (status) => {
            prismaMock.session.findFirst.mockResolvedValue(makeSession({ status }));

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                409,
                status === 'CANCELLED' ? 'SESSION_CANCELLED' : 'SESSION_CLOSED',
            );
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
        });

        it('allows a RESCHEDULED session', async () => {
            prismaMock.session.findFirst.mockResolvedValue(makeSession({ status: 'RESCHEDULED' }));

            await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);

            expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        });

        it('rejects a student who is not actively enrolled in the session group', async () => {
            prismaMock.enrollment.findFirst.mockResolvedValue(null);

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                409,
                'STUDENT_NOT_ENROLLED',
            );
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
        });

        it.each(['CANCELLED', 'CLOSED'])(
            'rejects when the session becomes %s before the locked attendance insert',
            async (status) => {
                txMock.session.findUnique.mockResolvedValue(makeSession({ status }));

                await expectApiError(
                    scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                    409,
                    status === 'CANCELLED' ? 'SESSION_CANCELLED' : 'SESSION_CLOSED',
                );
                expect(txMock.attendance.create).not.toHaveBeenCalled();
                expect(enqueueNotificationMock).not.toHaveBeenCalled();
            },
        );

        it('uses the locked session, group, room, and course after a concurrent session change', async () => {
            const lockedSession = makeSession({
                groupId: 'grp-2',
                group: {
                    id: 'grp-2',
                    name: 'مجموعة محدثة',
                    courseId: 'course-2',
                    course: {
                        id: 'course-2',
                        subject: 'فيزياء',
                        instructor: { user: { name: 'أ. علي' } },
                    },
                },
                room: {
                    id: 'room-2',
                    name: 'قاعة 2',
                    branch: { id: 'br-1', name: 'الفرع الرئيسي' },
                },
            });
            txMock.session.findUnique.mockResolvedValue(lockedSession);
            txMock.enrollment.findFirst.mockResolvedValue({ id: 'enr-2' });

            const result = await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);
            await flushScheduledNotifications();

            expect(txMock.enrollment.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        studentId: 'stu-1',
                        groupId: 'grp-2',
                    }),
                }),
            );
            expect(result.session).toMatchObject({
                group: { id: 'grp-2', name: 'مجموعة محدثة' },
                course: { id: 'course-2', subject: 'فيزياء', instructorName: 'أ. علي' },
                room: { id: 'room-2', name: 'قاعة 2' },
            });
            expect(getStudentSubscriptionStatusMock).toHaveBeenCalledWith('stu-1', 'course-2');
            expect(enqueueNotificationMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    variables: expect.objectContaining({ courseName: 'فيزياء' }),
                }),
            );
        });

        it('rejects when the locked session moves to another branch', async () => {
            txMock.session.findUnique.mockResolvedValue(
                makeSession({
                    room: {
                        id: 'room-2',
                        name: 'قاعة 2',
                        branch: { id: 'br-2', name: 'فرع آخر' },
                    },
                }),
            );

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                404,
                'SESSION_NOT_FOUND',
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('recalculates the scan window from the locked session time', async () => {
            txMock.session.findUnique.mockResolvedValue(
                makeSession({
                    startsAt: new Date('2026-12-05T20:00:00.000Z'),
                    endsAt: new Date('2026-12-05T22:00:00.000Z'),
                }),
            );

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                409,
                'SCAN_TOO_EARLY',
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('revalidates enrollment against the locked session group', async () => {
            txMock.session.findUnique.mockResolvedValue(
                makeSession({
                    groupId: 'grp-2',
                    group: {
                        id: 'grp-2',
                        name: 'مجموعة محدثة',
                        courseId: 'course-2',
                        course: {
                            id: 'course-2',
                            subject: 'فيزياء',
                            instructor: { user: { name: 'أ. علي' } },
                        },
                    },
                }),
            );
            txMock.enrollment.findFirst.mockResolvedValue(null);

            await expectApiError(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                409,
                'STUDENT_NOT_ENROLLED',
            );
            expect(txMock.enrollment.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ groupId: 'grp-2' }),
                }),
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('handles P2002 by fetching the existing attendance with the base client', async () => {
            txMock.attendance.create.mockRejectedValueOnce({ code: 'P2002' });
            prismaMock.attendance.findUnique.mockResolvedValue(makeAttendance());

            let error;
            try {
                await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);
            } catch (caught) {
                error = caught;
            }

            expect(error).toMatchObject({ statusCode: 409, code: 'DUPLICATE_SCAN' });
            expect(prismaMock.attendance.findUnique).toHaveBeenCalledWith({
                where: {
                    sessionId_studentId: {
                        sessionId: 'sess-1',
                        studentId: 'stu-1',
                    },
                },
                select: expect.any(Object),
            });
            expect(txMock.attendance.findUnique).not.toHaveBeenCalled();
            await flushScheduledNotifications();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
            expect(error.details).toMatchObject({
                student: { id: 'stu-1', name: 'أحمد محمود' },
                session: { id: 'sess-1' },
                attendance: { id: 'att-1' },
            });
            const serializedDetails = JSON.stringify(error.details);
            expect(serializedDetails).not.toContain('qrToken');
            expect(serializedDetails).not.toContain('parentPhone');
            expect(serializedDetails).not.toContain('nationalId');
            expect(serializedDetails).not.toContain(QR_TOKEN);
        });

        it('allows only one of two parallel scans to create attendance', async () => {
            // Unit-level simulation of the PostgreSQL session lock and composite unique
            // constraint. This does not replace a real PostgreSQL integration test.
            const attendanceRows = new Map();
            let transactionQueue = Promise.resolve();

            prismaMock.$transaction.mockImplementation((callback) => {
                const run = transactionQueue.then(() => callback(txMock));
                transactionQueue = run.catch(() => {});
                return run;
            });

            txMock.attendance.create.mockImplementation(async ({ data }) => {
                const key = `${data.sessionId}:${data.studentId}`;
                if (attendanceRows.has(key)) {
                    const error = new Error('Unique constraint failed');
                    error.code = 'P2002';
                    error.meta = { target: ['sessionId', 'studentId'] };
                    throw error;
                }

                const row = {
                    ...makeAttendance(),
                    ...data,
                    id: `att-${attendanceRows.size + 1}`,
                };
                attendanceRows.set(key, row);
                return row;
            });

            prismaMock.attendance.findUnique.mockImplementation(async ({ where }) => {
                const key = `${where.sessionId_studentId.sessionId}:${where.sessionId_studentId.studentId}`;
                return attendanceRows.get(key) ?? null;
            });

            const results = await Promise.allSettled([
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
            ]);
            await flushScheduledNotifications();

            const fulfilled = results.filter((result) => result.status === 'fulfilled');
            const rejected = results.filter((result) => result.status === 'rejected');

            expect(fulfilled).toHaveLength(1);
            expect(rejected).toHaveLength(1);
            expect(rejected[0].reason).toMatchObject({
                statusCode: 409,
                code: 'DUPLICATE_SCAN',
            });
            expect(attendanceRows.size).toBe(1);
            expect(enqueueNotificationMock).toHaveBeenCalledTimes(1);
            expect(txMock.attendance.create).toHaveBeenCalledTimes(2);
        });

        it('retries a transient notification failure once and still succeeds', async () => {
            enqueueNotificationMock
                .mockRejectedValueOnce({ code: 'P1001' })
                .mockResolvedValueOnce({ id: 'notification-2' });

            const result = await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);
            await flushScheduledNotifications();

            expect(enqueueNotificationMock).toHaveBeenCalledTimes(2);
            expect(result.attendance.id).toBe('att-1');
            expect(consoleErrorSpy).not.toHaveBeenCalled();
        });

        it('stops after two total attempts when notification failures are transient', async () => {
            enqueueNotificationMock.mockRejectedValue({ code: 'P1002' });

            const result = await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);
            await flushScheduledNotifications();

            expect(enqueueNotificationMock).toHaveBeenCalledTimes(2);
            expect(result.attendance.status).toBe('PRESENT');
            expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
            expect(consoleErrorSpy.mock.calls[0][0]).toContain('ARRIVAL_NOTIFICATION_FAILED');
        });

        it('does not retry a non-transient notification failure and still succeeds', async () => {
            enqueueNotificationMock.mockRejectedValue({ code: 'P2003' });

            const result = await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);
            await flushScheduledNotifications();

            expect(enqueueNotificationMock).toHaveBeenCalledTimes(1);
            expect(result.attendance.id).toBe('att-1');
            expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
        });

        it('keeps attendance successful when the subscription lookup fails', async () => {
            getStudentSubscriptionStatusMock.mockRejectedValueOnce(
                new Error('payment read failed'),
            );

            const result = await scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']);
            await flushScheduledNotifications();

            expect(result.subscriptionStatus).toBeNull();
            expect(result.attendance.id).toBe('att-1');
            expect(enqueueNotificationMock).toHaveBeenCalledTimes(1);
            expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
            expect(consoleErrorSpy.mock.calls[0][0]).toContain('SUBSCRIPTION_STATUS_FAILED');
        });

        it('propagates non-P2002 transaction failures without notifying', async () => {
            txMock.attendance.create.mockRejectedValueOnce({ code: 'P2003' });

            await expect(
                scanQr({ sessionId: 'sess-1', qrToken: QR_TOKEN }, user, ['br-1']),
            ).rejects.toMatchObject({ code: 'P2003' });
            await flushScheduledNotifications();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });
    });

    describe('markManualAttendance', () => {
        const manualInput = {
            sessionId: 'sess-1',
            studentId: 'stu-1',
            reason: '  الطالب نسي الكارت  ',
        };

        it('records manual attendance, audits inside the transaction, and does not notify', async () => {
            const result = await markManualAttendance(manualInput, user, ['br-1'], {
                ipAddress: '127.0.0.1',
            });

            expect(prismaMock.student.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        id: 'stu-1',
                        deletedAt: null,
                    },
                    select: expect.objectContaining({
                        id: true,
                        branchId: true,
                    }),
                }),
            );
            expect(txMock.attendance.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        sessionId: 'sess-1',
                        studentId: 'stu-1',
                        status: 'PRESENT',
                        scannedAt: NOW,
                        isManual: true,
                        manualReason: 'الطالب نسي الكارت',
                        recordedById: 'u-1',
                    }),
                }),
            );
            expect(logAuditMock).toHaveBeenCalledTimes(1);
            expect(logAuditMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 'u-1',
                    action: 'ATTENDANCE_MANUAL_RECORDED',
                    entity: 'Attendance',
                    entityId: 'att-1',
                    before: null,
                    ipAddress: '127.0.0.1',
                    tx: txMock,
                    after: expect.objectContaining({
                        sessionId: 'sess-1',
                        studentId: 'stu-1',
                        status: 'PRESENT',
                        isManual: true,
                        manualReason: 'الطالب نسي الكارت',
                        recordedById: 'u-1',
                    }),
                }),
            );
            expect(result.attendance).toMatchObject({
                status: 'PRESENT',
                isManual: true,
                manualReason: 'الطالب نسي الكارت',
                recordedById: 'u-1',
            });
            expect(result.student).not.toHaveProperty('parentPhone');
            expect(result.student).not.toHaveProperty('qrToken');
            expect(getStudentSubscriptionStatusMock).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('treats the exact late threshold as PRESENT', async () => {
            vi.setSystemTime(new Date('2026-12-05T16:15:00.000Z'));

            await markManualAttendance(manualInput, user, ['br-1']);

            expect(txMock.attendance.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ status: 'PRESENT' }),
                }),
            );
        });

        it('marks one millisecond after the threshold as LATE', async () => {
            vi.setSystemTime(new Date('2026-12-05T16:15:00.001Z'));

            const result = await markManualAttendance(manualInput, user, ['br-1']);

            expect(result.attendance.status).toBe('LATE');
        });

        it('allows a RESCHEDULED session', async () => {
            txMock.session.findUnique.mockResolvedValue(makeSession({ status: 'RESCHEDULED' }));

            await markManualAttendance(manualInput, user, ['br-1']);

            expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
        });

        it('allows an ADMIN without a branch filter on the student query', async () => {
            await markManualAttendance(
                manualInput,
                { ...user, role: 'ADMIN', branchIds: [] },
                null,
            );

            const where = prismaMock.student.findFirst.mock.calls[0][0].where;
            expect(where.AND).toBeUndefined();
            expect(where.branchId).toBeUndefined();
        });

        it.each([['STUDENT'], ['UNKNOWN_ROLE']])(
            'rejects the unauthorised role %s before any database read',
            async (role) => {
                await expectApiError(
                    markManualAttendance(manualInput, { ...user, role }, ['br-1']),
                    403,
                    'FORBIDDEN',
                );
                expect(prismaMock.student.findFirst).not.toHaveBeenCalled();
                expect(prismaMock.$transaction).not.toHaveBeenCalled();
            },
        );

        it.each([undefined, null, '', '   '])(
            'rejects the empty reason %s even when called directly',
            async (reason) => {
                await expectApiError(
                    markManualAttendance({ ...manualInput, reason }, user, ['br-1']),
                    400,
                    'VALIDATION_ERROR',
                );
                expect(prismaMock.student.findFirst).not.toHaveBeenCalled();
                expect(prismaMock.$transaction).not.toHaveBeenCalled();
            },
        );

        it('rejects a reason longer than 500 characters', async () => {
            await expectApiError(
                markManualAttendance({ ...manualInput, reason: 'س'.repeat(501) }, user, ['br-1']),
                400,
                'VALIDATION_ERROR',
            );
            expect(prismaMock.student.findFirst).not.toHaveBeenCalled();
        });

        it('rejects a missing or deleted student', async () => {
            prismaMock.student.findFirst.mockResolvedValue(null);

            await expectApiError(
                markManualAttendance(manualInput, user, ['br-1']),
                404,
                'STUDENT_NOT_FOUND',
            );
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('rejects an existing out-of-scope student with 403 for a branch-scoped role', async () => {
            prismaMock.student.findFirst.mockResolvedValue(makeStudent({ branchId: 'br-2' }));

            await expectApiError(
                markManualAttendance(manualInput, user, ['br-1']),
                403,
                'BRANCH_FORBIDDEN',
            );
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('fails closed for a branch-scoped role with no assigned branch', async () => {
            await expectApiError(
                markManualAttendance(manualInput, { ...user, branchIds: [] }, []),
                403,
                'NO_BRANCH_ASSIGNED',
            );
            expect(prismaMock.student.findFirst).not.toHaveBeenCalled();
        });

        it('rejects a locked session that moved to another branch', async () => {
            txMock.session.findUnique.mockResolvedValue(
                makeSession({
                    room: {
                        id: 'room-2',
                        name: 'قاعة 2',
                        branch: { id: 'br-2', name: 'فرع آخر' },
                    },
                }),
            );

            await expectApiError(
                markManualAttendance(manualInput, user, ['br-1']),
                404,
                'SESSION_NOT_FOUND',
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('allows an instructor to mark attendance only for their own session', async () => {
            const instructor = { id: 'inst-user-1', role: 'INSTRUCTOR', branchIds: [] };

            await markManualAttendance(manualInput, instructor, []);

            expect(prismaMock.student.findFirst).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({
                    where: { id: 'stu-1', deletedAt: null },
                }),
            );
            expect(prismaMock.student.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        AND: expect.arrayContaining([
                            {
                                enrollments: {
                                    some: {
                                        status: 'ACTIVE',
                                        group: {
                                            course: {
                                                instructor: { userId: 'inst-user-1' },
                                            },
                                        },
                                    },
                                },
                            },
                        ]),
                    }),
                }),
            );
            expect(txMock.attendance.create).toHaveBeenCalledTimes(1);
            expect(logAuditMock).toHaveBeenCalledTimes(1);
        });

        it('rejects an instructor when the student exists but is outside instructor ownership', async () => {
            prismaMock.student.findFirst
                .mockResolvedValueOnce(makeStudent()) // unscoped existence check
                .mockResolvedValueOnce(null); // ownership-scoped check

            await expectApiError(
                markManualAttendance(
                    manualInput,
                    { id: 'inst-user-1', role: 'INSTRUCTOR', branchIds: [] },
                    [],
                ),
                403,
                'FORBIDDEN',
            );
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('rejects an instructor who does not own the locked session', async () => {
            txMock.session.findUnique.mockResolvedValue(
                makeSession({
                    group: {
                        id: 'grp-1',
                        name: 'مجموعة الأحد',
                        courseId: 'course-1',
                        course: {
                            id: 'course-1',
                            subject: 'رياضيات',
                            instructor: {
                                userId: 'other-instructor',
                                user: { name: 'أ. آخر' },
                            },
                        },
                    },
                }),
            );

            await expectApiError(
                markManualAttendance(
                    manualInput,
                    { id: 'inst-user-1', role: 'INSTRUCTOR', branchIds: [] },
                    [],
                ),
                404,
                'SESSION_NOT_FOUND',
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it.each(['CANCELLED', 'CLOSED'])('rejects a locked %s session', async (status) => {
            txMock.session.findUnique.mockResolvedValue(makeSession({ status }));

            await expectApiError(
                markManualAttendance(manualInput, user, ['br-1']),
                409,
                status === 'CANCELLED' ? 'SESSION_CANCELLED' : 'SESSION_CLOSED',
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('rejects a manual mark before the 60-minute window', async () => {
            vi.setSystemTime(new Date('2026-12-05T14:59:59.999Z'));

            await expectApiError(
                markManualAttendance(manualInput, user, ['br-1']),
                409,
                'SCAN_TOO_EARLY',
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
        });

        it('rejects a manual mark after the session ends', async () => {
            vi.setSystemTime(new Date('2026-12-05T18:00:00.001Z'));

            await expectApiError(
                markManualAttendance(manualInput, user, ['br-1']),
                409,
                'SCAN_WINDOW_CLOSED',
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
        });

        it('rejects a student who is not actively enrolled in the locked session group', async () => {
            txMock.enrollment.findFirst.mockResolvedValue(null);

            await expectApiError(
                markManualAttendance(manualInput, user, ['br-1']),
                409,
                'STUDENT_NOT_ENROLLED',
            );
            expect(txMock.attendance.create).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('handles P2002 by fetching the existing attendance with the base client', async () => {
            txMock.attendance.create.mockRejectedValueOnce({ code: 'P2002' });
            prismaMock.attendance.findUnique.mockResolvedValue(makeAttendance());

            let error;
            try {
                await markManualAttendance(manualInput, user, ['br-1']);
            } catch (caught) {
                error = caught;
            }

            expect(error).toMatchObject({ statusCode: 409, code: 'DUPLICATE_ATTENDANCE' });
            expect(prismaMock.attendance.findUnique).toHaveBeenCalledWith({
                where: {
                    sessionId_studentId: {
                        sessionId: 'sess-1',
                        studentId: 'stu-1',
                    },
                },
                select: expect.any(Object),
            });
            expect(txMock.attendance.findUnique).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
            expect(error.details).toMatchObject({
                student: { id: 'stu-1', name: 'أحمد محمود' },
                session: { id: 'sess-1' },
                attendance: { id: 'att-1' },
            });
            const serializedDetails = JSON.stringify(error.details);
            expect(serializedDetails).not.toContain('qrToken');
            expect(serializedDetails).not.toContain('parentPhone');
            expect(serializedDetails).not.toContain('nationalId');
        });

        it('allows only one of two parallel manual requests to create attendance', async () => {
            // Unit-level simulation of the PostgreSQL session lock and composite unique
            // constraint. This does not replace a real PostgreSQL integration test.
            const attendanceRows = new Map();
            let transactionQueue = Promise.resolve();

            prismaMock.$transaction.mockImplementation((callback) => {
                const run = transactionQueue.then(() => callback(txMock));
                transactionQueue = run.catch(() => {});
                return run;
            });

            txMock.attendance.create.mockImplementation(async ({ data }) => {
                const key = `${data.sessionId}:${data.studentId}`;
                if (attendanceRows.has(key)) {
                    const error = new Error('Unique constraint failed');
                    error.code = 'P2002';
                    error.meta = { target: ['sessionId', 'studentId'] };
                    throw error;
                }

                const row = {
                    ...makeAttendance(),
                    ...data,
                    id: `att-${attendanceRows.size + 1}`,
                };
                attendanceRows.set(key, row);
                return row;
            });

            prismaMock.attendance.findUnique.mockImplementation(async ({ where }) => {
                const key = `${where.sessionId_studentId.sessionId}:${where.sessionId_studentId.studentId}`;
                return attendanceRows.get(key) ?? null;
            });

            const results = await Promise.allSettled([
                markManualAttendance(manualInput, user, ['br-1']),
                markManualAttendance(manualInput, user, ['br-1']),
            ]);

            const fulfilled = results.filter((result) => result.status === 'fulfilled');
            const rejected = results.filter((result) => result.status === 'rejected');

            expect(fulfilled).toHaveLength(1);
            expect(rejected).toHaveLength(1);
            expect(rejected[0].reason).toMatchObject({
                statusCode: 409,
                code: 'DUPLICATE_ATTENDANCE',
            });
            expect(attendanceRows.size).toBe(1);
            expect(txMock.attendance.create).toHaveBeenCalledTimes(2);
            expect(logAuditMock).toHaveBeenCalledTimes(1);
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('fails the transaction and does not notify when audit logging fails', async () => {
            logAuditMock.mockRejectedValueOnce(new Error('audit write failed'));

            await expect(markManualAttendance(manualInput, user, ['br-1'])).rejects.toThrow(
                'audit write failed',
            );

            expect(logAuditMock).toHaveBeenCalledTimes(1);
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });
    });

    describe('closeSessionAttendance', () => {
        const closeInput = 'sess-1';

        it('closes the session, creates only missing ABSENT rows, and notifies absentees', async () => {
            vi.setSystemTime(AFTER_SESSION);
            txMock.enrollment.findMany.mockResolvedValue([
                makeEnrollmentRow('stu-1', {
                    name: 'أحمد محمود',
                    parentPhone: '01011111111',
                }),
                makeEnrollmentRow('stu-2', {
                    name: 'سارة علي',
                    parentPhone: '01022222222',
                }),
            ]);
            txMock.attendance.findMany
                .mockResolvedValueOnce([{ studentId: 'stu-1', status: 'PRESENT' }])
                .mockResolvedValueOnce([
                    { studentId: 'stu-1', status: 'PRESENT' },
                    { studentId: 'stu-2', status: 'ABSENT' },
                ]);
            txMock.attendance.createManyAndReturn.mockResolvedValue([
                {
                    ...makeAttendance(),
                    id: 'att-abs-1',
                    sessionId: 'sess-1',
                    studentId: 'stu-2',
                    status: 'ABSENT',
                    scannedAt: null,
                    isManual: false,
                    manualReason: null,
                    recordedById: 'u-1',
                },
            ]);
            txMock.session.update.mockResolvedValue(
                makeSession({ status: 'CLOSED', absenceProcessedAt: AFTER_SESSION }),
            );

            const result = await closeSessionAttendance(closeInput, user, ['br-1']);

            expect(enqueueNotificationMock).not.toHaveBeenCalled();
            await flushScheduledNotifications();

            expect(txMock.$queryRaw).toHaveBeenCalledTimes(1);
            expect(txMock.enrollment.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        groupId: 'grp-1',
                        status: 'ACTIVE',
                        student: { deletedAt: null },
                    }),
                }),
            );
            expect(txMock.attendance.createManyAndReturn).toHaveBeenCalledWith({
                data: [
                    expect.objectContaining({
                        sessionId: 'sess-1',
                        studentId: 'stu-2',
                        status: 'ABSENT',
                        scannedAt: null,
                        isManual: false,
                        manualReason: null,
                        recordedById: 'u-1',
                    }),
                ],
                skipDuplicates: true,
                select: expect.any(Object),
            });
            expect(txMock.session.update).toHaveBeenCalledWith({
                where: { id: 'sess-1' },
                data: {
                    status: 'CLOSED',
                    absenceProcessedAt: AFTER_SESSION,
                },
                select: expect.any(Object),
            });
            expect(result.session).toMatchObject({
                id: 'sess-1',
                status: 'CLOSED',
                absenceProcessedAt: AFTER_SESSION,
            });
            expect(result.summary).toEqual({
                enrolled: 2,
                present: 1,
                late: 0,
                absent: 1,
                excused: 0,
                createdAbsent: 1,
                alreadyClosed: false,
            });
            expect(result.createdAbsentees).toEqual([
                {
                    id: 'stu-2',
                    name: 'سارة علي',
                    photoUrl: null,
                    academicYear: '3 ثانوي',
                },
            ]);
            expect(result.createdAbsentees[0]).not.toHaveProperty('parentPhone');
            expect(logAuditMock).toHaveBeenCalledTimes(1);
            expect(logAuditMock).toHaveBeenCalledWith({
                userId: 'u-1',
                action: 'ATTENDANCE_SESSION_CLOSED',
                entity: 'Session',
                entityId: 'sess-1',
                before: {
                    status: 'SCHEDULED',
                    absenceProcessedAt: null,
                },
                after: {
                    sessionId: 'sess-1',
                    status: 'CLOSED',
                    absenceProcessedAt: AFTER_SESSION.toISOString(),
                    createdAbsent: 1,
                    summary: {
                        enrolled: 2,
                        present: 1,
                        late: 0,
                        absent: 1,
                        excused: 0,
                    },
                },
                tx: txMock,
            });
            expect(enqueueNotificationMock).toHaveBeenCalledTimes(1);
            expect(enqueueNotificationMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    studentId: 'stu-2',
                    recipientPhone: '01022222222',
                    type: 'ABSENCE',
                    templateCode: 'ABSENCE_AR',
                    idempotencyKey: 'absence:sess-1:stu-2',
                    variables: expect.objectContaining({
                        studentName: 'سارة علي',
                        courseName: 'رياضيات',
                        date: expect.any(String),
                    }),
                }),
            );
            expect(getStudentSubscriptionStatusMock).not.toHaveBeenCalled();
        });

        it('rolls back absence creation and session closing when audit logging fails', async () => {
            vi.setSystemTime(AFTER_SESSION);
            let sessionRow = makeSession();
            const attendanceRows = new Map([['stu-1', { studentId: 'stu-1', status: 'PRESENT' }]]);

            txMock.session.findUnique.mockImplementation(async () => sessionRow);
            txMock.enrollment.findMany.mockResolvedValue([
                makeEnrollmentRow('stu-1'),
                makeEnrollmentRow('stu-2'),
            ]);
            txMock.attendance.findMany.mockImplementation(async () => [...attendanceRows.values()]);
            txMock.attendance.createManyAndReturn.mockImplementation(async ({ data }) => {
                const created = [];
                for (const row of data) {
                    if (attendanceRows.has(row.studentId)) continue;
                    const attendance = {
                        ...makeAttendance(),
                        ...row,
                        id: `att-${attendanceRows.size + 1}`,
                    };
                    attendanceRows.set(row.studentId, attendance);
                    created.push(attendance);
                }
                return created;
            });
            txMock.session.update.mockImplementation(async ({ data }) => {
                sessionRow = { ...sessionRow, ...data };
                return sessionRow;
            });
            prismaMock.$transaction.mockImplementation(async (callback) => {
                const originalSession = sessionRow;
                const originalAttendanceRows = new Map(attendanceRows);
                try {
                    return await callback(txMock);
                } catch (error) {
                    sessionRow = originalSession;
                    attendanceRows.clear();
                    for (const [key, value] of originalAttendanceRows) {
                        attendanceRows.set(key, value);
                    }
                    throw error;
                }
            });
            logAuditMock.mockRejectedValueOnce(new Error('audit write failed'));

            await expect(closeSessionAttendance(closeInput, user, ['br-1'])).rejects.toThrow(
                'audit write failed',
            );

            expect(sessionRow.status).toBe('SCHEDULED');
            expect(sessionRow.absenceProcessedAt).toBeNull();
            expect([...attendanceRows.keys()]).toEqual(['stu-1']);
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
            expect(logAuditMock).toHaveBeenCalledTimes(1);
            expect(logAuditMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    action: 'ATTENDANCE_SESSION_CLOSED',
                    entity: 'Session',
                    entityId: 'sess-1',
                    tx: txMock,
                }),
            );
        });

        it('includes EXCUSED rows in the close summary and reconciles with enrolled students', async () => {
            vi.setSystemTime(AFTER_SESSION);
            txMock.enrollment.findMany.mockResolvedValue([
                makeEnrollmentRow('stu-1'),
                makeEnrollmentRow('stu-2'),
            ]);
            txMock.attendance.findMany
                .mockResolvedValueOnce([
                    { studentId: 'stu-1', status: 'PRESENT' },
                    { studentId: 'stu-2', status: 'EXCUSED' },
                ])
                .mockResolvedValueOnce([
                    { studentId: 'stu-1', status: 'PRESENT' },
                    { studentId: 'stu-2', status: 'EXCUSED' },
                ]);

            const result = await closeSessionAttendance(closeInput, user, ['br-1']);
            await flushScheduledNotifications();

            expect(result.summary).toEqual({
                enrolled: 2,
                present: 1,
                late: 0,
                absent: 0,
                excused: 1,
                createdAbsent: 0,
                alreadyClosed: false,
            });
            expect(
                result.summary.present +
                    result.summary.late +
                    result.summary.absent +
                    result.summary.excused,
            ).toBe(result.summary.enrolled);
            expect(txMock.attendance.createManyAndReturn).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('returns idempotently for an already closed and processed session', async () => {
            vi.setSystemTime(AFTER_SESSION);
            txMock.session.findUnique.mockResolvedValue(
                makeSession({ status: 'CLOSED', absenceProcessedAt: AFTER_SESSION }),
            );
            txMock.enrollment.findMany.mockResolvedValue([
                makeEnrollmentRow('stu-1'),
                makeEnrollmentRow('stu-2'),
            ]);
            txMock.attendance.findMany.mockResolvedValue([
                { studentId: 'stu-1', status: 'PRESENT' },
                { studentId: 'stu-2', status: 'ABSENT' },
            ]);

            const result = await closeSessionAttendance(closeInput, user, ['br-1']);
            await flushScheduledNotifications();

            expect(result.summary).toMatchObject({
                enrolled: 2,
                present: 1,
                absent: 1,
                createdAbsent: 0,
                alreadyClosed: true,
            });
            expect(txMock.attendance.createManyAndReturn).not.toHaveBeenCalled();
            expect(txMock.session.update).not.toHaveBeenCalled();
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('recovers a CLOSED session that has no absenceProcessedAt marker', async () => {
            vi.setSystemTime(AFTER_SESSION);
            txMock.session.findUnique.mockResolvedValue(
                makeSession({ status: 'CLOSED', absenceProcessedAt: null }),
            );
            txMock.enrollment.findMany.mockResolvedValue([makeEnrollmentRow('stu-2')]);
            txMock.attendance.findMany
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([{ studentId: 'stu-2', status: 'ABSENT' }]);
            txMock.session.update.mockResolvedValue(
                makeSession({ status: 'CLOSED', absenceProcessedAt: AFTER_SESSION }),
            );

            const result = await closeSessionAttendance(closeInput, user, ['br-1']);
            await flushScheduledNotifications();

            expect(result.summary).toMatchObject({
                createdAbsent: 1,
                alreadyClosed: false,
            });
            expect(txMock.attendance.createManyAndReturn).toHaveBeenCalledTimes(1);
            expect(txMock.session.update).toHaveBeenCalledTimes(1);
            expect(enqueueNotificationMock).toHaveBeenCalledTimes(1);
        });

        it('closes a session with no active enrolments without creating attendance', async () => {
            vi.setSystemTime(AFTER_SESSION);
            txMock.enrollment.findMany.mockResolvedValue([]);
            txMock.attendance.findMany.mockResolvedValue([]);

            const result = await closeSessionAttendance(closeInput, user, ['br-1']);
            await flushScheduledNotifications();

            expect(result.summary).toEqual({
                enrolled: 0,
                present: 0,
                late: 0,
                absent: 0,
                excused: 0,
                createdAbsent: 0,
                alreadyClosed: false,
            });
            expect(txMock.attendance.createManyAndReturn).not.toHaveBeenCalled();
            expect(txMock.session.update).toHaveBeenCalledTimes(1);
            expect(enqueueNotificationMock).not.toHaveBeenCalled();
        });

        it('rejects before endsAt but allows closing exactly at endsAt', async () => {
            vi.setSystemTime(new Date('2026-12-05T17:59:59.999Z'));
            txMock.session.findUnique.mockResolvedValue(makeSession({ endsAt: SESSION_END }));
            txMock.enrollment.findMany.mockResolvedValue([]);
            txMock.attendance.findMany.mockResolvedValue([]);

            await expectApiError(
                closeSessionAttendance(closeInput, user, ['br-1']),
                409,
                'SESSION_NOT_ENDED',
            );
            expect(logAuditMock).not.toHaveBeenCalled();

            vi.setSystemTime(SESSION_END);
            await expect(closeSessionAttendance(closeInput, user, ['br-1'])).resolves.toBeTruthy();
        });

        it('rejects a cancelled session', async () => {
            vi.setSystemTime(AFTER_SESSION);
            txMock.session.findUnique.mockResolvedValue(makeSession({ status: 'CANCELLED' }));

            await expectApiError(
                closeSessionAttendance(closeInput, user, ['br-1']),
                409,
                'SESSION_CANCELLED',
            );
            expect(txMock.enrollment.findMany).not.toHaveBeenCalled();
            expect(txMock.attendance.createManyAndReturn).not.toHaveBeenCalled();
            expect(txMock.session.update).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('rejects closing a RESCHEDULED session before its updated endsAt', async () => {
            const updatedEndsAt = new Date('2026-12-05T20:00:00.000Z');
            vi.setSystemTime(new Date(updatedEndsAt.getTime() - 1));
            txMock.session.findUnique.mockResolvedValue(
                makeSession({
                    status: 'RESCHEDULED',
                    startsAt: new Date('2026-12-05T18:00:00.000Z'),
                    endsAt: updatedEndsAt,
                }),
            );

            await expectApiError(
                closeSessionAttendance(closeInput, user, ['br-1']),
                409,
                'SESSION_NOT_ENDED',
            );
            expect(txMock.enrollment.findMany).not.toHaveBeenCalled();
            expect(txMock.attendance.createManyAndReturn).not.toHaveBeenCalled();
            expect(txMock.session.update).not.toHaveBeenCalled();
        });

        it('closes a RESCHEDULED session after its updated endsAt, preserving records and idempotency', async () => {
            const updatedStartsAt = new Date('2026-12-05T18:00:00.000Z');
            const updatedEndsAt = new Date('2026-12-05T20:00:00.000Z');
            const updatedProcessedAt = new Date('2026-12-05T20:05:00.000Z');
            vi.setSystemTime(updatedProcessedAt);

            const rescheduledSession = makeSession({
                status: 'RESCHEDULED',
                startsAt: updatedStartsAt,
                endsAt: updatedEndsAt,
            });
            const closedSession = makeSession({
                status: 'CLOSED',
                startsAt: updatedStartsAt,
                endsAt: updatedEndsAt,
                absenceProcessedAt: updatedProcessedAt,
            });

            txMock.session.findUnique
                .mockResolvedValueOnce(rescheduledSession)
                .mockResolvedValueOnce(closedSession);
            txMock.enrollment.findMany.mockResolvedValue([
                makeEnrollmentRow('stu-1'),
                makeEnrollmentRow('stu-2'),
            ]);
            txMock.attendance.findMany
                .mockResolvedValueOnce([{ studentId: 'stu-1', status: 'PRESENT' }])
                .mockResolvedValueOnce([
                    { studentId: 'stu-1', status: 'PRESENT' },
                    { studentId: 'stu-2', status: 'ABSENT' },
                ])
                .mockResolvedValue([
                    { studentId: 'stu-1', status: 'PRESENT' },
                    { studentId: 'stu-2', status: 'ABSENT' },
                ]);
            txMock.session.update.mockResolvedValue(closedSession);

            const result = await closeSessionAttendance(closeInput, user, ['br-1']);
            await flushScheduledNotifications();

            expect(txMock.$queryRaw).toHaveBeenCalledTimes(1);
            expect(txMock.attendance.findMany).toHaveBeenNthCalledWith(1, {
                where: { sessionId: 'sess-1' },
                select: { studentId: true, status: true },
            });
            expect(txMock.attendance.createManyAndReturn).toHaveBeenCalledWith({
                data: [
                    expect.objectContaining({
                        sessionId: 'sess-1',
                        studentId: 'stu-2',
                        status: 'ABSENT',
                        scannedAt: null,
                        isManual: false,
                        manualReason: null,
                        recordedById: 'u-1',
                    }),
                ],
                skipDuplicates: true,
                select: expect.any(Object),
            });
            expect(txMock.session.update).toHaveBeenCalledWith({
                where: { id: 'sess-1' },
                data: {
                    status: 'CLOSED',
                    absenceProcessedAt: updatedProcessedAt,
                },
                select: expect.any(Object),
            });
            expect(result.session).toMatchObject({
                id: 'sess-1',
                status: 'CLOSED',
                startsAt: updatedStartsAt,
                endsAt: updatedEndsAt,
                absenceProcessedAt: updatedProcessedAt,
            });
            expect(result.summary).toEqual({
                enrolled: 2,
                present: 1,
                late: 0,
                absent: 1,
                excused: 0,
                createdAbsent: 1,
                alreadyClosed: false,
            });
            expect(result.createdAbsentees).toEqual([
                {
                    id: 'stu-2',
                    name: 'طالب stu-2',
                    photoUrl: null,
                    academicYear: '3 ثانوي',
                },
            ]);

            const repeat = await closeSessionAttendance(closeInput, user, ['br-1']);
            await flushScheduledNotifications();

            expect(repeat.session).toMatchObject({
                id: 'sess-1',
                status: 'CLOSED',
                absenceProcessedAt: updatedProcessedAt,
            });
            expect(repeat.summary).toMatchObject({
                createdAbsent: 0,
                alreadyClosed: true,
            });
            expect(txMock.attendance.createManyAndReturn).toHaveBeenCalledTimes(1);
            expect(txMock.session.update).toHaveBeenCalledTimes(1);
            expect(txMock.$queryRaw).toHaveBeenCalledTimes(2);
            expect(logAuditMock).toHaveBeenCalledTimes(1);
        });

        it('rejects an out-of-scope session at locked-session authorization', async () => {
            vi.setSystemTime(AFTER_SESSION);
            txMock.session.findUnique.mockResolvedValue(
                makeSession({
                    room: {
                        id: 'room-2',
                        name: 'قاعة 2',
                        branch: { id: 'br-2', name: 'فرع آخر' },
                    },
                }),
            );

            await expectApiError(
                closeSessionAttendance(closeInput, user, ['br-1']),
                404,
                'SESSION_NOT_FOUND',
            );
            expect(txMock.enrollment.findMany).not.toHaveBeenCalled();
            expect(txMock.session.update).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('allows an instructor to close only their own session', async () => {
            vi.setSystemTime(AFTER_SESSION);
            const instructor = { id: 'inst-user-1', role: 'INSTRUCTOR', branchIds: [] };

            await expect(closeSessionAttendance(closeInput, instructor, [])).resolves.toBeTruthy();

            txMock.session.findUnique.mockResolvedValue(
                makeSession({
                    group: {
                        id: 'grp-1',
                        name: 'مجموعة الأحد',
                        courseId: 'course-1',
                        course: {
                            id: 'course-1',
                            subject: 'رياضيات',
                            instructor: {
                                userId: 'other-instructor',
                                user: { name: 'أ. آخر' },
                            },
                        },
                    },
                }),
            );

            await expectApiError(
                closeSessionAttendance(closeInput, instructor, []),
                404,
                'SESSION_NOT_FOUND',
            );
        });

        it('rejects an unsupported role before any database access', async () => {
            await expectApiError(
                closeSessionAttendance(closeInput, { id: 'u-1', role: 'STUDENT' }, []),
                403,
                'FORBIDDEN',
            );
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
            expect(logAuditMock).not.toHaveBeenCalled();
        });

        it('serializes concurrent close requests and creates only one set of absences', async () => {
            vi.setSystemTime(AFTER_SESSION);
            let sessionRow = makeSession();
            const attendanceRows = new Map([['stu-1', { studentId: 'stu-1', status: 'PRESENT' }]]);
            let transactionQueue = Promise.resolve();

            prismaMock.$transaction.mockImplementation((callback) => {
                const run = transactionQueue.then(() => callback(txMock));
                transactionQueue = run.catch(() => {});
                return run;
            });
            txMock.session.findUnique.mockImplementation(async () => sessionRow);
            txMock.enrollment.findMany.mockResolvedValue([
                makeEnrollmentRow('stu-1'),
                makeEnrollmentRow('stu-2'),
            ]);
            txMock.attendance.findMany.mockImplementation(async () => [...attendanceRows.values()]);
            txMock.attendance.createManyAndReturn.mockImplementation(async ({ data }) => {
                const created = [];
                for (const row of data) {
                    if (attendanceRows.has(row.studentId)) continue;
                    const attendance = {
                        ...makeAttendance(),
                        ...row,
                        id: `att-${attendanceRows.size + 1}`,
                    };
                    attendanceRows.set(row.studentId, attendance);
                    created.push(attendance);
                }
                return created;
            });
            txMock.session.update.mockImplementation(async ({ data }) => {
                sessionRow = { ...sessionRow, ...data };
                return sessionRow;
            });

            const results = await Promise.allSettled([
                closeSessionAttendance(closeInput, user, ['br-1']),
                closeSessionAttendance(closeInput, user, ['br-1']),
            ]);
            await flushScheduledNotifications();

            expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
            expect(attendanceRows.size).toBe(2);
            expect(txMock.attendance.createManyAndReturn).toHaveBeenCalledTimes(1);
            expect(enqueueNotificationMock).toHaveBeenCalledTimes(1);
            expect(results.map((result) => result.value.summary.alreadyClosed).sort()).toEqual([
                false,
                true,
            ]);
            expect(logAuditMock).toHaveBeenCalledTimes(1);
        });

        it('keeps the closure successful when absence notification dispatch fails', async () => {
            vi.setSystemTime(AFTER_SESSION);
            txMock.enrollment.findMany.mockResolvedValue([makeEnrollmentRow('stu-2')]);
            txMock.attendance.findMany
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([{ studentId: 'stu-2', status: 'ABSENT' }]);
            txMock.session.update.mockResolvedValue(
                makeSession({ status: 'CLOSED', absenceProcessedAt: AFTER_SESSION }),
            );
            enqueueNotificationMock.mockRejectedValue({ code: 'P1001' });

            const result = await closeSessionAttendance(closeInput, user, ['br-1']);
            await flushScheduledNotifications();

            expect(result.summary.createdAbsent).toBe(1);
            expect(enqueueNotificationMock).toHaveBeenCalledTimes(2);
            expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
            expect(consoleErrorSpy.mock.calls[0][0]).toContain('ABSENCE_NOTIFICATION_FAILED');
        });
    });

    describe('getSessionAttendanceSheet', () => {
        it('returns the attendance sheet with safe student fields and summary counts', async () => {
            prismaMock.session.findUnique.mockResolvedValue(makeSession());
            prismaMock.attendance.findMany.mockResolvedValue([
                makeAttendanceRow({
                    id: 'att-1',
                    studentId: 'stu-1',
                    status: 'PRESENT',
                    student: {
                        id: 'stu-1',
                        name: 'طالب أول',
                    },
                }),
                makeAttendanceRow({
                    id: 'att-2',
                    studentId: 'stu-2',
                    status: 'LATE',
                    isManual: true,
                    manualReason: 'تأخر عن الحصة',
                    student: {
                        id: 'stu-2',
                        name: 'طالب ثانٍ',
                    },
                }),
            ]);

            const result = await getSessionAttendanceSheet('sess-1', user, ['br-1']);

            expect(prismaMock.session.findUnique).toHaveBeenCalledWith(
                expect.objectContaining({ where: { id: 'sess-1' } }),
            );
            expect(prismaMock.attendance.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { sessionId: 'sess-1' },
                    select: expect.objectContaining({
                        id: true,
                        status: true,
                        scannedAt: true,
                        isManual: true,
                        manualReason: true,
                        recordedById: true,
                        student: {
                            select: {
                                id: true,
                                name: true,
                                photoUrl: true,
                                academicYear: true,
                            },
                        },
                    }),
                    orderBy: [{ student: { name: 'asc' } }, { createdAt: 'asc' }],
                }),
            );
            expect(result.session).toMatchObject({
                id: 'sess-1',
                status: 'SCHEDULED',
                absenceProcessedAt: null,
                group: { id: 'grp-1' },
                room: { id: 'room-1' },
                branch: { id: 'br-1' },
            });
            expect(result.summary).toEqual({
                total: 2,
                present: 1,
                late: 1,
                absent: 0,
                excused: 0,
            });
            expect(result.attendances).toHaveLength(2);
            expect(result.attendances[1]).toMatchObject({
                id: 'att-2',
                status: 'LATE',
                isManual: true,
                manualReason: 'تأخر عن الحصة',
                student: {
                    id: 'stu-2',
                    name: 'طالب ثانٍ',
                    photoUrl: 'https://example.com/student.jpg',
                    academicYear: '3 ثانوي',
                },
            });
            expect(result.attendances[1].student).not.toHaveProperty('parentPhone');
        });

        it('returns all four attendance statuses without remapping', async () => {
            prismaMock.session.findUnique.mockResolvedValue(makeSession());
            prismaMock.attendance.findMany.mockResolvedValue([
                makeAttendanceRow({ id: 'att-present', studentId: 'stu-1', status: 'PRESENT' }),
                makeAttendanceRow({ id: 'att-late', studentId: 'stu-2', status: 'LATE' }),
                makeAttendanceRow({ id: 'att-absent', studentId: 'stu-3', status: 'ABSENT' }),
                makeAttendanceRow({ id: 'att-excused', studentId: 'stu-4', status: 'EXCUSED' }),
            ]);

            const result = await getSessionAttendanceSheet('sess-1', user, ['br-1']);

            expect(result.summary).toEqual({
                total: 4,
                present: 1,
                late: 1,
                absent: 1,
                excused: 1,
            });
            expect(result.attendances.map((attendance) => attendance.status)).toEqual([
                'PRESENT',
                'LATE',
                'ABSENT',
                'EXCUSED',
            ]);
        });

        it('returns SESSION_NOT_FOUND when the session does not exist', async () => {
            prismaMock.session.findUnique.mockResolvedValue(null);

            await expectApiError(
                getSessionAttendanceSheet('missing-session', user, ['br-1']),
                404,
                'SESSION_NOT_FOUND',
            );
            expect(prismaMock.attendance.findMany).not.toHaveBeenCalled();
        });

        it('rejects an unsupported role before any database access', async () => {
            await expectApiError(
                getSessionAttendanceSheet('sess-1', { id: 'u-1', role: 'STUDENT' }, ['br-1']),
                403,
                'FORBIDDEN',
            );
            expect(prismaMock.session.findUnique).not.toHaveBeenCalled();
            expect(prismaMock.attendance.findMany).not.toHaveBeenCalled();
        });

        it('rejects a missing session id before any database access', async () => {
            await expectApiError(
                getSessionAttendanceSheet('', user, ['br-1']),
                400,
                'VALIDATION_ERROR',
            );
            expect(prismaMock.session.findUnique).not.toHaveBeenCalled();
        });

        it('returns SESSION_NOT_FOUND for an out-of-scope branch', async () => {
            prismaMock.session.findUnique.mockResolvedValue(
                makeSession({
                    room: {
                        id: 'room-2',
                        name: 'قاعة 2',
                        branch: { id: 'br-2', name: 'فرع ب' },
                    },
                }),
            );

            await expectApiError(
                getSessionAttendanceSheet('sess-1', user, ['br-1']),
                404,
                'SESSION_NOT_FOUND',
            );
            expect(prismaMock.attendance.findMany).not.toHaveBeenCalled();
        });

        it('allows an instructor to read only their own session', async () => {
            const instructor = { id: 'inst-user-1', role: 'INSTRUCTOR', branchIds: [] };
            prismaMock.session.findUnique.mockResolvedValue(makeSession());
            prismaMock.attendance.findMany.mockResolvedValue([]);

            await expect(getSessionAttendanceSheet('sess-1', instructor, [])).resolves.toBeTruthy();

            prismaMock.session.findUnique.mockResolvedValue(
                makeSession({
                    group: {
                        id: 'grp-1',
                        name: 'مجموعة أولى',
                        courseId: 'course-1',
                        course: {
                            id: 'course-1',
                            subject: 'رياضيات',
                            instructor: {
                                userId: 'other-instructor',
                                user: { name: 'أ. آخر' },
                            },
                        },
                    },
                }),
            );

            await expectApiError(
                getSessionAttendanceSheet('sess-1', instructor, []),
                404,
                'SESSION_NOT_FOUND',
            );
        });

        it('returns an empty sheet when the session has no attendance records', async () => {
            prismaMock.session.findUnique.mockResolvedValue(makeSession());
            prismaMock.attendance.findMany.mockResolvedValue([]);

            const result = await getSessionAttendanceSheet('sess-1', user, ['br-1']);

            expect(result.attendances).toEqual([]);
            expect(result.summary).toEqual({
                total: 0,
                present: 0,
                late: 0,
                absent: 0,
                excused: 0,
            });
        });

        it('reads an existing RESCHEDULED session without mutating it', async () => {
            prismaMock.session.findUnique.mockResolvedValue(makeSession({ status: 'RESCHEDULED' }));
            prismaMock.attendance.findMany.mockResolvedValue([
                makeAttendanceRow({ id: 'att-1', studentId: 'stu-1', status: 'ABSENT' }),
            ]);

            const result = await getSessionAttendanceSheet('sess-1', user, ['br-1']);

            expect(result.session).toMatchObject({
                id: 'sess-1',
                status: 'RESCHEDULED',
            });
            expect(result.summary.absent).toBe(1);
            expect(result.attendances).toHaveLength(1);
            expect(prismaMock.session.findUnique).toHaveBeenCalledTimes(1);
            expect(prismaMock.$transaction).not.toHaveBeenCalled();
        });
    });

    describe('getStudentAttendanceSummary', () => {
        it('aggregates overall, course, and Cairo month totals for eligible attendance', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };
            prismaMock.student.findFirst.mockResolvedValue(
                makeSummaryStudent({
                    nationalIdEncrypted: 'encrypted',
                    nationalIdHash: 'hash',
                    nationalIdImageUrl: 'image-url',
                    phone: '01012345678',
                    parentPhone: '01098765432',
                }),
            );
            prismaMock.attendance.findMany.mockResolvedValue([
                makeSummaryAttendance({
                    status: 'PRESENT',
                    startsAt: new Date('2026-09-30T20:00:00.000Z'),
                }),
                makeSummaryAttendance({
                    status: 'LATE',
                    startsAt: new Date('2026-09-30T23:30:00.000Z'),
                }),
                makeSummaryAttendance({
                    status: 'ABSENT',
                    startsAt: new Date('2026-10-05T10:00:00.000Z'),
                }),
                makeSummaryAttendance({
                    status: 'EXCUSED',
                    startsAt: new Date('2026-10-06T10:00:00.000Z'),
                }),
            ]);

            const result = await getStudentAttendanceSummary(' stu-1 ', secretary, ['br-1']);

            expect(result.student).toEqual({
                id: 'stu-1',
                name: 'أحمد محمود',
                academicYear: '3 ثانوي',
                branch: { id: 'br-1', name: 'الفرع الرئيسي' },
            });
            expect(result.student).not.toHaveProperty('nationalIdEncrypted');
            expect(result.student).not.toHaveProperty('nationalIdHash');
            expect(result.student).not.toHaveProperty('nationalIdImageUrl');
            expect(result.student).not.toHaveProperty('phone');
            expect(result.overall).toEqual({
                total: 4,
                present: 1,
                late: 1,
                absent: 1,
                excused: 1,
                considered: 3,
                attendancePercentage: 66.67,
            });
            expect(result.byCourse).toHaveLength(1);
            expect(result.byCourse[0]).toEqual({
                course: {
                    id: 'course-1',
                    subject: 'رياضيات',
                    academicYear: '3 ثانوي',
                },
                overall: result.overall,
                byMonth: [
                    {
                        month: '2026-09',
                        total: 1,
                        present: 1,
                        late: 0,
                        absent: 0,
                        excused: 0,
                        considered: 1,
                        attendancePercentage: 100,
                    },
                    {
                        month: '2026-10',
                        total: 3,
                        present: 0,
                        late: 1,
                        absent: 1,
                        excused: 1,
                        considered: 2,
                        attendancePercentage: 50,
                    },
                ],
            });
            expect(result.byMonth).toEqual(result.byCourse[0].byMonth);
            expect(prismaMock.attendance.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        studentId: 'stu-1',
                        session: {
                            status: 'CLOSED',
                            absenceProcessedAt: { not: null },
                        },
                        AND: [
                            {
                                session: {
                                    room: { branchId: { in: ['br-1'] } },
                                },
                            },
                        ],
                    },
                }),
            );
        });

        it('aggregates multiple groups that belong to the same course', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };
            prismaMock.student.findFirst.mockResolvedValue(makeSummaryStudent());
            prismaMock.attendance.findMany.mockResolvedValue([
                makeSummaryAttendance({ status: 'PRESENT' }),
                makeSummaryAttendance({ status: 'PRESENT' }),
            ]);

            const result = await getStudentAttendanceSummary('stu-1', secretary, ['br-1']);

            expect(result.byCourse).toHaveLength(1);
            expect(result.byCourse[0].overall).toMatchObject({
                total: 2,
                present: 2,
                considered: 2,
                attendancePercentage: 100,
            });
        });

        it('uses the updated startsAt for month grouping after a reschedule', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };
            prismaMock.student.findFirst.mockResolvedValue(makeSummaryStudent());
            prismaMock.attendance.findMany.mockResolvedValue([
                makeSummaryAttendance({
                    status: 'PRESENT',
                    startsAt: new Date('2026-12-31T23:30:00.000Z'),
                }),
            ]);

            const result = await getStudentAttendanceSummary('stu-1', secretary, ['br-1']);

            expect(result.byMonth).toEqual([
                {
                    month: '2027-01',
                    total: 1,
                    present: 1,
                    late: 0,
                    absent: 0,
                    excused: 0,
                    considered: 1,
                    attendancePercentage: 100,
                },
            ]);
        });

        it('returns null percentage when only EXCUSED records exist', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };
            prismaMock.student.findFirst.mockResolvedValue(makeSummaryStudent());
            prismaMock.attendance.findMany.mockResolvedValue([
                makeSummaryAttendance({ status: 'EXCUSED' }),
            ]);

            const result = await getStudentAttendanceSummary('stu-1', secretary, ['br-1']);

            expect(result.overall).toEqual({
                total: 1,
                present: 0,
                late: 0,
                absent: 0,
                excused: 1,
                considered: 0,
                attendancePercentage: null,
            });
        });

        it('returns valid empty totals when no eligible attendance exists', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };
            prismaMock.student.findFirst.mockResolvedValue(makeSummaryStudent());
            prismaMock.attendance.findMany.mockResolvedValue([]);

            const result = await getStudentAttendanceSummary('stu-1', secretary, ['br-1']);

            expect(result.overall).toEqual({
                total: 0,
                present: 0,
                late: 0,
                absent: 0,
                excused: 0,
                considered: 0,
                attendancePercentage: null,
            });
            expect(result.byCourse).toEqual([]);
            expect(result.byMonth).toEqual([]);
        });

        it('restricts instructors to their own courses and active student ownership', async () => {
            const instructor = { id: 'inst-user-1', role: 'INSTRUCTOR', branchIds: [] };
            prismaMock.student.findFirst
                .mockResolvedValueOnce(makeSummaryStudent())
                .mockResolvedValueOnce({ id: 'stu-1' });
            prismaMock.attendance.findMany.mockResolvedValue([makeSummaryAttendance()]);

            await getStudentAttendanceSummary('stu-1', instructor, []);

            expect(prismaMock.student.findFirst).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({
                    where: {
                        id: 'stu-1',
                        deletedAt: null,
                        AND: [
                            {
                                enrollments: {
                                    some: {
                                        status: 'ACTIVE',
                                        group: {
                                            course: {
                                                instructor: { userId: 'inst-user-1' },
                                            },
                                        },
                                    },
                                },
                            },
                        ],
                    },
                }),
            );
            expect(prismaMock.attendance.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        AND: [
                            {
                                session: {
                                    group: {
                                        course: {
                                            instructor: { userId: 'inst-user-1' },
                                        },
                                    },
                                },
                            },
                        ],
                    }),
                }),
            );
        });

        it('rejects an instructor when the student is outside the active ownership rule', async () => {
            const instructor = { id: 'inst-user-1', role: 'INSTRUCTOR', branchIds: [] };
            prismaMock.student.findFirst
                .mockResolvedValueOnce(makeSummaryStudent())
                .mockResolvedValueOnce(null);

            await expectApiError(
                getStudentAttendanceSummary('stu-1', instructor, []),
                403,
                'FORBIDDEN',
            );
            expect(prismaMock.attendance.findMany).not.toHaveBeenCalled();
        });

        it('rejects a branch-scoped user without an assigned branch', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: [] };

            await expectApiError(
                getStudentAttendanceSummary('stu-1', secretary, []),
                403,
                'NO_BRANCH_ASSIGNED',
            );
            expect(prismaMock.student.findFirst).not.toHaveBeenCalled();
        });

        it('rejects an existing student outside the branch scope', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };
            prismaMock.student.findFirst.mockResolvedValue(
                makeSummaryStudent({ branchId: 'br-2', branch: { id: 'br-2', name: 'فرع ب' } }),
            );

            await expectApiError(
                getStudentAttendanceSummary('stu-1', secretary, ['br-1']),
                403,
                'BRANCH_FORBIDDEN',
            );
            expect(prismaMock.attendance.findMany).not.toHaveBeenCalled();
        });

        it('rejects missing or deleted students with 404', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };
            prismaMock.student.findFirst.mockResolvedValue(null);

            await expectApiError(
                getStudentAttendanceSummary('stu-1', secretary, ['br-1']),
                404,
                'STUDENT_NOT_FOUND',
            );
        });

        it('rejects an empty student id with 400', async () => {
            const secretary = { id: 'u-1', role: 'SECRETARY', branchIds: ['br-1'] };

            await expectApiError(
                getStudentAttendanceSummary('   ', secretary, ['br-1']),
                400,
                'VALIDATION_ERROR',
            );
            expect(prismaMock.student.findFirst).not.toHaveBeenCalled();
        });

        it('denies the STUDENT role', async () => {
            const studentUser = { id: 'student-user-1', role: 'STUDENT', branchIds: [] };

            await expectApiError(
                getStudentAttendanceSummary('stu-1', studentUser, []),
                403,
                'FORBIDDEN',
            );
            expect(prismaMock.student.findFirst).not.toHaveBeenCalled();
        });
    });
});
