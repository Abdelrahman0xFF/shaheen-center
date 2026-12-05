import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cairoDateStartUtc } from '../utils/dateTime.js';

const {
    prismaMock,
    txMock,
    getSettingsMock,
    getStudentSubscriptionStatusMock,
    enqueueNotificationMock,
} = vi.hoisted(() => {
    const transactionClient = {
        $queryRaw: vi.fn(),
        session: { findUnique: vi.fn() },
        enrollment: { findFirst: vi.fn() },
        attendance: { create: vi.fn(), findUnique: vi.fn() },
    };

    return {
        prismaMock: {
            student: { findFirst: vi.fn() },
            session: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
            enrollment: { findFirst: vi.fn() },
            attendance: { findUnique: vi.fn() },
            $transaction: vi.fn(),
        },
        txMock: transactionClient,
        getSettingsMock: vi.fn(),
        getStudentSubscriptionStatusMock: vi.fn(),
        enqueueNotificationMock: vi.fn(),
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

import { getReceptionSessions, scanQr } from './attendance.service.js';

const NOW = new Date('2026-12-05T16:05:00.000Z');
const SESSION_START = new Date('2026-12-05T16:00:00.000Z');
const SESSION_END = new Date('2026-12-05T18:00:00.000Z');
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
        group: {
            id: 'grp-1',
            name: 'مجموعة الأحد',
            courseId: 'course-1',
            course: {
                id: 'course-1',
                subject: 'رياضيات',
                instructor: { user: { name: 'أ. محمد' } },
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

async function expectApiError(promise, statusCode, code) {
    await expect(promise).rejects.toMatchObject({ statusCode, code });
}

async function flushScheduledNotifications() {
    await vi.runAllTimersAsync();
    await Promise.resolve();
    await Promise.resolve();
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
});
