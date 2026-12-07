import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as sessionsService from './sessions.service.js';

const prismaMock = vi.hoisted(() => ({
    session: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
    },
    group: { findMany: vi.fn() },
    room: { findUnique: vi.fn() },
    enrollment: { findMany: vi.fn() },
}));

const enqueueNotificationMock = vi.hoisted(() => vi.fn(async (data) => data));
const logAuditMock = vi.hoisted(() => vi.fn(async (data) => data));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('./notifications.service.js', () => ({ enqueueNotification: enqueueNotificationMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

const adminUser = { id: 'admin-1', role: 'ADMIN' };
const managerBranch1 = { id: 'mgr-1', role: 'BRANCH_MANAGER', branchIds: ['branch-1'] };

function makeSession(overrides = {}) {
    return {
        id: 'sess-1',
        groupId: 'grp-1',
        roomId: 'room-1',
        date: new Date('2026-11-29T00:00:00.000Z'),
        startsAt: new Date('2026-11-29T14:00:00.000Z'),
        endsAt: new Date('2026-11-29T16:00:00.000Z'),
        status: 'SCHEDULED',
        cancelReason: null,
        room: {
            id: 'room-1',
            name: 'قاعة 1',
            capacity: 30,
            branchId: 'branch-1',
            branch: { id: 'branch-1', name: 'الفرع الرئيسي' },
        },
        group: {
            id: 'grp-1',
            name: 'مجموعة أ',
            academicTermId: 'term-2026',
            startTime: '16:00',
            endTime: '18:00',
            capacity: 30,
            course: {
                id: 'crs-1',
                subject: 'الرياضيات',
                academicYear: '3 ثانوي',
                instructorId: 'ins-1',
                instructor: {
                    id: 'ins-1',
                    userId: 'u-ins-1',
                    subject: 'الرياضيات',
                    user: { id: 'u-ins-1', name: 'أ. محمود', phone: '01012345678' },
                },
            },
        },
        _count: { attendances: 0 },
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.session.count.mockResolvedValue(1);
    prismaMock.session.findMany.mockResolvedValue([]);
    prismaMock.session.findUnique.mockResolvedValue(makeSession());
    prismaMock.session.update.mockResolvedValue(
        makeSession({ status: 'CANCELLED', cancelReason: 'ظروف طارئة' }),
    );
    prismaMock.group.findMany.mockResolvedValue([]);
    prismaMock.room.findUnique.mockResolvedValue({
        id: 'room-2',
        isActive: true,
        branchId: 'branch-1',
        branch: { id: 'branch-1', isActive: true },
    });
    prismaMock.enrollment.findMany.mockResolvedValue([]);
});

describe('sessions.service', () => {
    it('enforces branch scope on listSessions and getSessionById', async () => {
        prismaMock.session.findMany.mockResolvedValue([makeSession()]);
        await sessionsService.listSessions(managerBranch1, { date: '2026-11-29' });

        expect(prismaMock.session.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    AND: expect.arrayContaining([{ room: { branchId: { in: ['branch-1'] } } }]),
                }),
            }),
        );

        prismaMock.session.findUnique.mockResolvedValue(
            makeSession({
                room: {
                    id: 'room-x',
                    name: 'قاعة',
                    branchId: 'branch-2',
                    branch: { id: 'branch-2' },
                },
            }),
        );

        await expect(
            sessionsService.getSessionById(managerBranch1, 'sess-1'),
        ).rejects.toMatchObject({
            statusCode: 403,
            code: 'BRANCH_FORBIDDEN',
        });
    });

    it('cancels a session, logs audit, and enqueues notifications for non-opted-out parents', async () => {
        prismaMock.enrollment.findMany.mockResolvedValue([
            {
                student: {
                    id: 'stu-1',
                    name: 'عمر',
                    parentPhone: '01111111111',
                    parent: { id: 'par-1', phone: '01111111111', optedOutTypes: [] },
                },
            },
            {
                student: {
                    id: 'stu-2',
                    name: 'سلمى',
                    parentPhone: '01222222222',
                    parent: {
                        id: 'par-2',
                        phone: '01222222222',
                        optedOutTypes: ['SESSION_CHANGE'],
                    },
                },
            },
        ]);

        const result = await sessionsService.cancelSession(adminUser, 'sess-1', {
            reason: 'ظروف طارئة',
        });

        expect(result.status).toBe('CANCELLED');
        expect(result.notifiedCount).toBe(1);
        expect(enqueueNotificationMock).toHaveBeenCalledTimes(1);
        expect(enqueueNotificationMock).toHaveBeenCalledWith(
            expect.objectContaining({
                studentId: 'stu-1',
                type: 'SESSION_CHANGE',
                templateCode: 'SESSION_CHANGE_AR',
                idempotencyKey: 'session:sess-1:cancel:stu-1',
            }),
        );
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'SESSION_CANCELLED', entityId: 'sess-1' }),
        );
    });

    it('rejects rescheduling when another session overlaps on the target slot', async () => {
        prismaMock.session.findMany.mockResolvedValue([
            makeSession({
                id: 'other-sess',
                startsAt: new Date('2026-11-30T14:00:00.000Z'),
                endsAt: new Date('2026-11-30T16:00:00.000Z'),
                group: { id: 'grp-2', name: 'مجموعة ب', course: { instructorId: 'ins-1' } },
            }),
        ]);

        await expect(
            sessionsService.rescheduleSession(adminUser, 'sess-1', {
                date: '2026-11-30',
                startTime: '16:00',
                endTime: '18:00',
            }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'SCHEDULE_CONFLICT' });
    });

    it('reschedules a session, logs audit, and enqueues parent notifications when free', async () => {
        prismaMock.session.update.mockResolvedValue(
            makeSession({
                status: 'RESCHEDULED',
                date: new Date('2026-11-30T00:00:00.000Z'),
                startsAt: new Date('2026-11-30T16:00:00.000Z'),
                endsAt: new Date('2026-11-30T18:00:00.000Z'),
            }),
        );
        prismaMock.enrollment.findMany.mockResolvedValue([
            {
                student: {
                    id: 'stu-1',
                    name: 'عمر',
                    parentPhone: '01111111111',
                    parent: { id: 'par-1', phone: '01111111111', optedOutTypes: [] },
                },
            },
        ]);

        const res = await sessionsService.rescheduleSession(adminUser, 'sess-1', {
            date: '2026-11-30',
            startTime: '18:00',
            endTime: '20:00',
        });

        expect(res.status).toBe('RESCHEDULED');
        expect(res.notifiedCount).toBe(1);
        expect(enqueueNotificationMock).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'SESSION_CHANGE',
                idempotencyKey: 'session:sess-1:reschedule:2026-11-30T16:00:00.000Z:stu-1',
            }),
        );
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'SESSION_RESCHEDULED', entityId: 'sess-1' }),
        );
    });
});

describe('sessions.service conflict query scoping', () => {
    it('does not add a match-all instructor clause when instructorId is missing', async () => {
        const session = makeSession();
        session.group.course.instructorId = undefined;
        prismaMock.session.findUnique.mockResolvedValue(session);

        await sessionsService.rescheduleSession(adminUser, 'sess-1', {
            date: '2026-12-01',
            startTime: '16:00',
            endTime: '18:00',
        });

        const sessionWhere = prismaMock.session.findMany.mock.calls[0][0].where;
        expect(sessionWhere.OR).toEqual([{ roomId: 'room-1' }]);
        expect(sessionWhere.OR.some((clause) => 'group' in clause)).toBe(false);

        const groupWhere = prismaMock.group.findMany.mock.calls[0][0].where;
        expect(groupWhere.OR.some((clause) => 'course' in clause)).toBe(false);
    });

    it('still checks instructor conflicts when instructorId is present', async () => {
        await sessionsService.rescheduleSession(adminUser, 'sess-1', {
            date: '2026-12-01',
            startTime: '16:00',
            endTime: '18:00',
        });

        const sessionWhere = prismaMock.session.findMany.mock.calls[0][0].where;
        expect(sessionWhere.OR).toEqual([
            { roomId: 'room-1' },
            { group: { course: { instructorId: 'ins-1' } } },
        ]);
    });
});

describe('sessions.service slot conflict sources', () => {
    const targetSlot = { date: '2026-11-30', startTime: '16:00', endTime: '18:00' };

    function makeTemplate(overrides = {}) {
        return {
            id: 'grp-2',
            name: 'مجموعة ب',
            roomId: 'room-1',
            academicTermId: 'term-2026',
            daysOfWeek: [1],
            startTime: '16:00',
            endTime: '18:00',
            room: { id: 'room-1', name: 'قاعة 1' },
            course: { instructorId: 'ins-other' },
            sessions: [],
            ...overrides,
        };
    }

    /**
     * Applies the academicTermId predicate the service sends, so the assertions
     * depend on the query itself rather than on a mock that ignores `where`.
     */
    function mockGroupTable(rows) {
        prismaMock.group.findMany.mockImplementation(({ where }) =>
            Promise.resolve(
                rows.filter(
                    (row) =>
                        where.academicTermId === undefined ||
                        (row.academicTermId ?? null) === where.academicTermId,
                ),
            ),
        );
    }

    it('rejects a slot occupied by another session and names it', async () => {
        prismaMock.session.findMany.mockResolvedValue([
            makeSession({
                id: 'other-sess',
                roomId: 'room-2',
                group: {
                    id: 'grp-2',
                    name: 'مجموعة ب',
                    academicTermId: 'term-2025',
                    course: { instructorId: 'ins-1' },
                },
            }),
        ]);

        await expect(
            sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            message: expect.stringContaining('حصة أخرى لمجموعة "مجموعة ب"'),
            details: expect.objectContaining({
                conflictingSessionId: 'other-sess',
                groupName: 'مجموعة ب',
                conflictType: 'INSTRUCTOR',
            }),
        });
    });

    it('classifies a session conflict in the same room and with the same instructor as ROOM_AND_INSTRUCTOR', async () => {
        prismaMock.session.findMany.mockResolvedValue([
            makeSession({
                id: 'other-sess',
                roomId: 'room-1',
                group: {
                    id: 'grp-2',
                    name: 'مجموعة ب',
                    academicTermId: 'term-2025',
                    course: { instructorId: 'ins-1' },
                },
            }),
        ]);

        await expect(
            sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            message: expect.stringContaining('تعارض في القاعة وجدول المدرس'),
            details: expect.objectContaining({
                conflictType: 'ROOM_AND_INSTRUCTOR',
                conflictingSessionId: 'other-sess',
            }),
        });
    });

    it('classifies a template conflict in the same room and with the same instructor as ROOM_AND_INSTRUCTOR', async () => {
        mockGroupTable([makeTemplate({ roomId: 'room-1', course: { instructorId: 'ins-1' } })]);

        await expect(
            sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            message: expect.stringContaining('تعارض في القاعة وجدول المدرس'),
            details: expect.objectContaining({
                conflictType: 'ROOM_AND_INSTRUCTOR',
                conflictingGroupId: 'grp-2',
            }),
        });
    });

    it('rejects a slot occupied by another group template with no session on that date', async () => {
        mockGroupTable([makeTemplate()]);

        await expect(
            sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            message: expect.stringContaining('المجموعة "مجموعة ب" مجدولة في نفس التوقيت'),
            details: expect.objectContaining({ conflictingGroupId: 'grp-2' }),
        });
    });

    it('reports the session first when both a session and a template occupy the slot', async () => {
        mockGroupTable([makeTemplate()]);
        prismaMock.session.findMany.mockResolvedValue([
            makeSession({ id: 'other-sess', roomId: 'room-1' }),
        ]);

        await expect(
            sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            details: expect.objectContaining({ conflictingSessionId: 'other-sess' }),
        });

        expect(prismaMock.group.findMany).toHaveBeenCalled();
    });

    it('allows back-to-back slots (template 18:00-20:00, target 16:00-18:00)', async () => {
        mockGroupTable([makeTemplate({ startTime: '18:00', endTime: '20:00' })]);
        prismaMock.session.update.mockResolvedValue(makeSession({ status: 'RESCHEDULED' }));

        const result = await sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot);

        expect(result.status).toBe('RESCHEDULED');
    });

    it('ignores a template from a different academic term', async () => {
        mockGroupTable([makeTemplate({ academicTermId: 'term-2025' })]);
        prismaMock.session.update.mockResolvedValue(makeSession({ status: 'RESCHEDULED' }));

        const result = await sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot);

        expect(result.status).toBe('RESCHEDULED');
    });

    it('scopes the template query to the session group academic term', async () => {
        await sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot);

        const groupWhere = prismaMock.group.findMany.mock.calls[0][0].where;
        expect(groupWhere.academicTermId).toBe('term-2026');
        expect(groupWhere.daysOfWeek).toEqual({ has: 1 });
    });

    it('queries SCHEDULED and RESCHEDULED sessions for the overlap', async () => {
        await sessionsService.rescheduleSession(adminUser, 'sess-1', targetSlot);

        const sessionWhere = prismaMock.session.findMany.mock.calls[0][0].where;
        expect(sessionWhere.status).toEqual({ in: ['SCHEDULED', 'RESCHEDULED'] });
        expect(sessionWhere.id).toEqual({ not: 'sess-1' });
    });
});
