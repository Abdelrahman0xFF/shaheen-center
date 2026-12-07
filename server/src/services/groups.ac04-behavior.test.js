/**
 * AC-04 behaviour tests.
 *
 * Scenario 2 (FIXED): `detectScheduleConflict` is scoped to `academicTermId`.
 * Two groups in the same room/time but different terms no longer conflict, while
 * groups in the same term (including the shared "no term" bucket) still do.
 *
 * Scenario 1 (FIXED): `detectScheduleConflict` now also reads `Session` rows, so
 * a slot occupied by an individually rescheduled session blocks a new group.
 * `detectSessionSlotConflict` keeps seeing overlapping sessions and now scopes
 * its group-template check by academic term as well.
 *
 * These tests assert the *correct* behaviour, so they are green. If either fix is
 * reverted they go red.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as groupsService from './groups.service.js';

const prismaMock = vi.hoisted(() => ({
    room: { findUnique: vi.fn() },
    course: { findUnique: vi.fn() },
    academicTerm: { findUnique: vi.fn() },
    group: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
    },
    holiday: { findMany: vi.fn() },
    session: { findMany: vi.fn(), createMany: vi.fn() },
}));

const logAuditMock = vi.hoisted(() => vi.fn(async (data) => data));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

const adminUser = { id: 'admin-1', role: 'ADMIN' };

function makeRoom() {
    return {
        id: 'room-1',
        name: 'قاعة 1',
        capacity: 30,
        branchId: 'branch-1',
        isActive: true,
        branch: { id: 'branch-1', name: 'الفرع الرئيسي', isActive: true },
    };
}

function makeCourse(instructorId = 'ins-1') {
    return {
        id: 'crs-1',
        subject: 'الرياضيات',
        academicYear: '3 ثانوي',
        fee: { toString: () => '400.00' },
        instructorId,
        isActive: true,
        instructor: {
            id: instructorId,
            userId: 'u-ins-1',
            subject: 'الرياضيات',
            isActive: true,
            user: {
                id: 'u-ins-1',
                name: 'أ. محمود',
                phone: '01012345678',
                isActive: true,
            },
        },
    };
}

function makeGroup(overrides = {}) {
    return {
        id: 'grp-1',
        courseId: 'crs-1',
        roomId: 'room-1',
        academicTermId: null,
        name: 'مجموعة أ',
        daysOfWeek: [1],
        startTime: '16:00',
        endTime: '18:00',
        capacity: 30,
        isActive: true,
        course: makeCourse(),
        room: makeRoom(),
        academicTerm: null,
        _count: { enrollments: 0, sessions: 0 },
        ...overrides,
    };
}

/**
 * A concrete session row. Defaults to Monday 2026-12-07 18:00–20:00 Cairo
 * (16:00–18:00Z, Cairo is UTC+2 in December).
 */
function makeSessionRow(overrides = {}) {
    return {
        id: 'sess-moved',
        groupId: 'grp-a',
        roomId: 'room-1',
        date: new Date('2026-12-07T00:00:00.000Z'),
        startsAt: new Date('2026-12-07T16:00:00.000Z'),
        endsAt: new Date('2026-12-07T18:00:00.000Z'),
        status: 'RESCHEDULED',
        room: { id: 'room-1', name: 'قاعة 1', branch: { name: 'الفرع الرئيسي' } },
        group: {
            id: 'grp-a',
            name: 'مجموعة أ',
            academicTermId: null,
            course: { instructorId: 'ins-other' },
        },
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.room.findUnique.mockResolvedValue(makeRoom());
    prismaMock.course.findUnique.mockResolvedValue(makeCourse());
    prismaMock.academicTerm.findUnique.mockResolvedValue(null);
    prismaMock.group.findMany.mockResolvedValue([]);
    prismaMock.group.findUnique.mockResolvedValue(makeGroup());
    prismaMock.group.create.mockResolvedValue(makeGroup());
    prismaMock.session.findMany.mockResolvedValue([]);
});

/**
 * Minimal in-memory evaluator for the subset of Prisma `where` clauses that
 * `detectScheduleConflict` can build. This makes the assertions depend on the
 * query the service actually sends instead of on a mock that ignores `where`.
 */
function matchesGroupWhere(group, where = {}) {
    if (where.id?.not && group.id === where.id.not) return false;
    if (where.isActive !== undefined && group.isActive !== where.isActive) return false;
    if (where.academicTermId !== undefined && group.academicTermId !== where.academicTermId) {
        return false;
    }
    if (where.daysOfWeek?.hasSome) {
        const days = where.daysOfWeek.hasSome;
        if (!group.daysOfWeek.some((day) => days.includes(day))) return false;
    }
    if (Array.isArray(where.OR)) {
        const matched = where.OR.some((clause) => {
            if (clause.roomId !== undefined) return group.roomId === clause.roomId;
            if (clause.course?.instructorId !== undefined) {
                return group.course?.instructorId === clause.course.instructorId;
            }
            return true;
        });
        if (!matched) return false;
    }
    return true;
}

function matchesSessionWhere(session, where = {}) {
    if (where.status?.in && !where.status.in.includes(session.status)) return false;
    if (where.groupId?.not && session.groupId === where.groupId.not) return false;
    if (Array.isArray(where.OR)) {
        const matched = where.OR.some((clause) => {
            if (clause.roomId !== undefined) return session.roomId === clause.roomId;
            if (clause.group?.course?.instructorId !== undefined) {
                return session.group?.course?.instructorId === clause.group.course.instructorId;
            }
            return true;
        });
        if (!matched) return false;
    }
    return true;
}

function mockGroupTable(rows) {
    prismaMock.group.findMany.mockImplementation(({ where }) =>
        Promise.resolve(rows.filter((row) => matchesGroupWhere(row, where))),
    );
}

function mockSessionTable(rows) {
    prismaMock.session.findMany.mockImplementation(({ where }) =>
        Promise.resolve(rows.filter((row) => matchesSessionWhere(row, where))),
    );
}

function createGroupRequest(overrides = {}) {
    return {
        courseId: 'crs-1',
        roomId: 'room-1',
        name: 'مجموعة جديدة',
        daysOfWeek: [1],
        startTime: '20:00',
        endTime: '22:00',
        capacity: 20,
        ...overrides,
    };
}

describe('AC-04 scenario 2 — academic-term scoping (fixed)', () => {
    it('allows groups in the same room/time but different academic terms', async () => {
        const existingTermGroup = makeGroup({
            id: 'grp-term-2025',
            academicTermId: 'term-2025',
            roomId: 'room-1',
            daysOfWeek: [1],
            startTime: '16:00',
            endTime: '18:00',
            course: makeCourse('ins-other'),
        });
        mockGroupTable([existingTermGroup]);
        prismaMock.academicTerm.findUnique.mockResolvedValue({
            id: 'term-2026',
            name: 'العام 2026',
        });

        // The two groups never coexist, so creation must succeed.
        await expect(
            groupsService.createGroup(
                adminUser,
                createGroupRequest({
                    academicTermId: 'term-2026',
                    startTime: '16:00',
                    endTime: '18:00',
                }),
            ),
        ).resolves.toMatchObject({ id: 'grp-1' });
    });

    it('still rejects groups in the same room/time and the same academic term', async () => {
        const existingTermGroup = makeGroup({
            id: 'grp-term-2026-a',
            academicTermId: 'term-2026',
            roomId: 'room-1',
            daysOfWeek: [1],
            startTime: '16:00',
            endTime: '18:00',
            course: makeCourse('ins-other'),
        });
        mockGroupTable([existingTermGroup]);
        prismaMock.academicTerm.findUnique.mockResolvedValue({
            id: 'term-2026',
            name: 'العام 2026',
        });

        await expect(
            groupsService.createGroup(
                adminUser,
                createGroupRequest({
                    academicTermId: 'term-2026',
                    startTime: '16:00',
                    endTime: '18:00',
                }),
            ),
        ).rejects.toMatchObject({ statusCode: 409, code: 'SCHEDULE_CONFLICT' });
    });

    it('still rejects groups without an academic term that share the room and time', async () => {
        const existingUnscopedGroup = makeGroup({
            id: 'grp-no-term',
            academicTermId: null,
            roomId: 'room-1',
            daysOfWeek: [1],
            startTime: '16:00',
            endTime: '18:00',
            course: makeCourse('ins-other'),
        });
        mockGroupTable([existingUnscopedGroup]);

        await expect(
            groupsService.createGroup(
                adminUser,
                createGroupRequest({ startTime: '16:00', endTime: '18:00' }),
            ),
        ).rejects.toMatchObject({ statusCode: 409, code: 'SCHEDULE_CONFLICT' });
    });
});

describe('AC-04 scenario 1 — sessions block group creation (fixed)', () => {
    it('blocks creating a group in a slot occupied by a rescheduled session', async () => {
        // No group *template* occupies Monday 20:00-22:00 ...
        mockGroupTable([]);
        // ... but group A's session was individually moved into that exact slot
        // in the same room (2026-12-07 20:00-22:00 Africa/Cairo = 18:00-20:00Z).
        mockSessionTable([
            makeSessionRow({
                startsAt: new Date('2026-12-07T18:00:00.000Z'),
                endsAt: new Date('2026-12-07T20:00:00.000Z'),
            }),
        ]);

        await expect(
            groupsService.createGroup(adminUser, createGroupRequest()),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            message: expect.stringContaining('حصة لمجموعة "مجموعة أ"'),
            details: expect.objectContaining({
                conflicts: expect.arrayContaining([
                    expect.objectContaining({
                        source: 'SESSION',
                        sessionId: 'sess-moved',
                        groupName: 'مجموعة أ',
                    }),
                ]),
            }),
        });
    });

    it('blocks a group when the session belongs to the same instructor in another room', async () => {
        mockGroupTable([]);
        mockSessionTable([
            makeSessionRow({
                roomId: 'room-2',
                room: { id: 'room-2', name: 'قاعة 2', branch: { name: 'الفرع الرئيسي' } },
                group: {
                    id: 'grp-a',
                    name: 'مجموعة أ',
                    academicTermId: null,
                    course: { instructorId: 'ins-1' },
                },
            }),
        ]);

        await expect(
            groupsService.createGroup(
                adminUser,
                createGroupRequest({ startTime: '18:00', endTime: '20:00' }),
            ),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            message: expect.stringContaining('تعارض في جدول المدرس'),
            details: expect.objectContaining({
                conflicts: expect.arrayContaining([
                    expect.objectContaining({ source: 'SESSION', type: 'INSTRUCTOR' }),
                ]),
            }),
        });
    });

    it('reports both a template and a session when both occupy the slot', async () => {
        mockGroupTable([
            makeGroup({
                id: 'grp-template',
                name: 'مجموعة القالب',
                roomId: 'room-1',
                daysOfWeek: [1],
                startTime: '20:00',
                endTime: '22:00',
                course: makeCourse('ins-other'),
            }),
        ]);
        mockSessionTable([
            makeSessionRow({
                startsAt: new Date('2026-12-07T18:00:00.000Z'),
                endsAt: new Date('2026-12-07T20:00:00.000Z'),
            }),
        ]);

        await expect(
            groupsService.createGroup(adminUser, createGroupRequest()),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            details: expect.objectContaining({
                conflicts: expect.arrayContaining([
                    expect.objectContaining({ groupId: 'grp-template' }),
                    expect.objectContaining({ source: 'SESSION', sessionId: 'sess-moved' }),
                ]),
            }),
        });
    });

    it('allows back-to-back slots (session ends 20:00, group starts 20:00)', async () => {
        mockGroupTable([]);
        // Default session row is 18:00-20:00 Cairo; the new group starts at 20:00.
        mockSessionTable([makeSessionRow()]);

        await expect(
            groupsService.createGroup(adminUser, createGroupRequest()),
        ).resolves.toMatchObject({ id: 'grp-1' });
    });

    it('blocks sessions from a different academic term (a real session always blocks)', async () => {
        mockGroupTable([]);
        mockSessionTable([
            makeSessionRow({
                startsAt: new Date('2026-12-07T18:00:00.000Z'),
                endsAt: new Date('2026-12-07T20:00:00.000Z'),
                group: {
                    id: 'grp-2025',
                    name: 'مجموعة 2025',
                    academicTermId: 'term-2025',
                    course: { instructorId: 'ins-other' },
                },
            }),
        ]);
        prismaMock.academicTerm.findUnique.mockResolvedValue({
            id: 'term-2026',
            name: 'العام 2026',
        });

        // The session occupies the room on 2026-12-07 even though its group
        // belongs to an older term, so the new group must be rejected.
        await expect(
            groupsService.createGroup(
                adminUser,
                createGroupRequest({ academicTermId: 'term-2026' }),
            ),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            details: expect.objectContaining({
                conflicts: expect.arrayContaining([
                    expect.objectContaining({ source: 'SESSION', sessionId: 'sess-moved' }),
                ]),
            }),
        });
    });

    it('blocks sessions from the same academic term', async () => {
        mockGroupTable([]);
        mockSessionTable([
            makeSessionRow({
                startsAt: new Date('2026-12-07T18:00:00.000Z'),
                endsAt: new Date('2026-12-07T20:00:00.000Z'),
                group: {
                    id: 'grp-2026',
                    name: 'مجموعة 2026',
                    academicTermId: 'term-2026',
                    course: { instructorId: 'ins-other' },
                },
            }),
        ]);
        prismaMock.academicTerm.findUnique.mockResolvedValue({
            id: 'term-2026',
            name: 'العام 2026',
        });

        await expect(
            groupsService.createGroup(
                adminUser,
                createGroupRequest({ academicTermId: 'term-2026' }),
            ),
        ).rejects.toMatchObject({ statusCode: 409, code: 'SCHEDULE_CONFLICT' });
    });

    it('queries only SCHEDULED/RESCHEDULED sessions from today onwards', async () => {
        mockGroupTable([]);
        mockSessionTable([]);

        await groupsService.createGroup(adminUser, createGroupRequest());

        const sessionWhere = prismaMock.session.findMany.mock.calls[0][0].where;
        expect(sessionWhere.status).toEqual({ in: ['SCHEDULED', 'RESCHEDULED'] });
        expect(sessionWhere.date.gte).toBeInstanceOf(Date);
        expect(sessionWhere.OR).toEqual([
            { roomId: 'room-1' },
            { group: { course: { instructorId: 'ins-1' } } },
        ]);
    });
});
