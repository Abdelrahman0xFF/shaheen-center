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
    session: {
        findMany: vi.fn(),
        createMany: vi.fn(),
    },
}));

const logAuditMock = vi.hoisted(() => vi.fn(async (data) => data));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

const adminUser = { id: 'admin-1', role: 'ADMIN' };
const managerBranch1 = { id: 'mgr-1', role: 'BRANCH_MANAGER', branchIds: ['branch-1'] };

function makeRoom(branchId = 'branch-1') {
    return {
        id: 'room-1',
        name: 'قاعة 1',
        capacity: 30,
        branchId,
        isActive: true,
        branch: { id: branchId, name: 'الفرع الرئيسي', isActive: true },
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
            user: { id: 'u-ins-1', name: 'أ. محمود', phone: '01012345678', isActive: true },
        },
    };
}

function makeGroup(overrides = {}) {
    return {
        id: 'grp-1',
        courseId: 'crs-1',
        roomId: 'room-1',
        academicTermId: null,
        name: 'مجموعة الأحد والأربعاء',
        daysOfWeek: [0, 3],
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

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.room.findUnique.mockResolvedValue(makeRoom());
    prismaMock.course.findUnique.mockResolvedValue(makeCourse());
    prismaMock.academicTerm.findUnique.mockResolvedValue(null);
    prismaMock.group.count.mockResolvedValue(1);
    prismaMock.group.findMany.mockResolvedValue([]);
    prismaMock.group.findUnique.mockResolvedValue(makeGroup());
    prismaMock.group.create.mockResolvedValue(makeGroup());
    prismaMock.group.update.mockResolvedValue(makeGroup());
    prismaMock.holiday.findMany.mockResolvedValue([]);
    prismaMock.session.findMany.mockResolvedValue([]);
    prismaMock.session.createMany.mockResolvedValue({ count: 2 });
});

describe('groups.service.detectScheduleConflict (AC-04)', () => {
    it('rejects overlapping time in the same room with 409 SCHEDULE_CONFLICT', async () => {
        prismaMock.group.findMany.mockResolvedValue([
            makeGroup({
                id: 'existing-grp',
                name: 'مجموعة أخرى',
                roomId: 'room-1',
                daysOfWeek: [0],
                startTime: '17:00',
                endTime: '19:00',
                course: makeCourse('ins-other'),
            }),
        ]);

        await expect(
            groupsService.detectScheduleConflict({
                roomId: 'room-1',
                instructorId: 'ins-1',
                daysOfWeek: [0, 3],
                startTime: '16:00',
                endTime: '18:00',
            }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'SCHEDULE_CONFLICT' });
    });

    it('rejects overlapping time for the same instructor even in a different room', async () => {
        prismaMock.group.findMany.mockResolvedValue([
            makeGroup({
                id: 'existing-grp',
                name: 'مجموعة أخرى لنفس المدرس',
                roomId: 'room-2',
                daysOfWeek: [3],
                startTime: '15:30',
                endTime: '17:00',
                course: makeCourse('ins-1'),
            }),
        ]);

        await expect(
            groupsService.detectScheduleConflict({
                roomId: 'room-1',
                instructorId: 'ins-1',
                daysOfWeek: [0, 3],
                startTime: '16:00',
                endTime: '18:00',
            }),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            message: expect.stringContaining('تعارض في جدول المدرس'),
            // The rooms differ, so only the instructor dimension can match.
            details: expect.objectContaining({
                conflicts: expect.arrayContaining([
                    expect.objectContaining({ type: 'INSTRUCTOR', groupId: 'existing-grp' }),
                ]),
            }),
        });
    });

    it('classifies a same-room, same-instructor overlap as ROOM_AND_INSTRUCTOR', async () => {
        prismaMock.group.findMany.mockResolvedValue([
            makeGroup({
                id: 'existing-grp',
                name: 'مجموعة أخرى',
                roomId: 'room-1',
                daysOfWeek: [3],
                startTime: '15:30',
                endTime: '17:00',
                course: makeCourse('ins-1'),
            }),
        ]);

        await expect(
            groupsService.detectScheduleConflict({
                roomId: 'room-1',
                instructorId: 'ins-1',
                daysOfWeek: [0, 3],
                startTime: '16:00',
                endTime: '18:00',
            }),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: 'SCHEDULE_CONFLICT',
            message: expect.stringContaining('تعارض في القاعة وجدول المدرس'),
            details: expect.objectContaining({
                conflicts: expect.arrayContaining([
                    expect.objectContaining({
                        type: 'ROOM_AND_INSTRUCTOR',
                        groupId: 'existing-grp',
                        roomId: 'room-1',
                        instructorId: 'ins-1',
                    }),
                ]),
            }),
        });
    });

    it('allows back-to-back sessions in the same room (16:00-18:00 and 18:00-20:00)', async () => {
        prismaMock.group.findMany.mockResolvedValue([
            makeGroup({
                id: 'existing-grp',
                roomId: 'room-1',
                daysOfWeek: [0],
                startTime: '18:00',
                endTime: '20:00',
            }),
        ]);

        await expect(
            groupsService.detectScheduleConflict({
                roomId: 'room-1',
                instructorId: 'ins-1',
                daysOfWeek: [0],
                startTime: '16:00',
                endTime: '18:00',
            }),
        ).resolves.toEqual([]);
    });
});

describe('groups.service branch isolation & CRUD', () => {
    it('blocks BRANCH_MANAGER from creating a group in a room from another branch', async () => {
        prismaMock.room.findUnique.mockResolvedValue(makeRoom('branch-2'));

        await expect(
            groupsService.createGroup(managerBranch1, {
                courseId: 'crs-1',
                roomId: 'room-1',
                name: 'مجموعة فرع 2',
                daysOfWeek: [0],
                startTime: '16:00',
                endTime: '18:00',
                capacity: 25,
            }),
        ).rejects.toMatchObject({ statusCode: 403, code: 'BRANCH_FORBIDDEN' });
    });

    it('creates a group and logs audit when no schedule conflicts exist', async () => {
        const created = await groupsService.createGroup(adminUser, {
            courseId: 'crs-1',
            roomId: 'room-1',
            name: 'مجموعة أ',
            daysOfWeek: [0, 3],
            startTime: '16:00',
            endTime: '18:00',
            capacity: 30,
        });

        expect(created.id).toBe('grp-1');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'GROUP_CREATED', entity: 'Group' }),
        );
    });
});

describe('groups.service.generateSessions (FR-ORG-07)', () => {
    it('generates sessions on matching weekdays, converts Africa/Cairo to UTC, and skips Holiday dates', async () => {
        // 2026-11-29 is Sunday (0), 2026-12-02 is Wednesday (3), 2026-12-06 is Sunday (0)
        prismaMock.group.findUnique.mockResolvedValue(
            makeGroup({
                daysOfWeek: [0, 3],
                startTime: '16:00',
                endTime: '18:00',
            }),
        );
        prismaMock.holiday.findMany.mockResolvedValue([
            { date: new Date('2026-12-02T00:00:00.000Z'), name: 'إجازة رسمية' },
        ]);
        prismaMock.session.createMany.mockResolvedValue({ count: 2 });

        const summary = await groupsService.generateSessions(adminUser, 'grp-1', {
            fromDate: '2026-11-29',
            toDate: '2026-12-06',
        });

        expect(summary.createdCount).toBe(2);
        expect(summary.skippedHolidaysCount).toBe(1);
        expect(summary.skippedHolidays).toEqual([{ date: '2026-12-02', name: 'إجازة رسمية' }]);

        const [{ data: insertedRows }] = prismaMock.session.createMany.mock.calls[0];
        expect(insertedRows).toHaveLength(2);
        // Winter in Africa/Cairo is UTC+2 -> 16:00 Cairo = 14:00 UTC
        expect(insertedRows[0].startsAt.toISOString()).toBe('2026-11-29T14:00:00.000Z');
        expect(insertedRows[0].endsAt.toISOString()).toBe('2026-11-29T16:00:00.000Z');
        expect(insertedRows[1].startsAt.toISOString()).toBe('2026-12-06T14:00:00.000Z');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'SESSIONS_GENERATED', entityId: 'grp-1' }),
        );
    });
});

describe('groups.service defensive query filters', () => {
    it('coerces the string "false" to false for isActive (no Boolean() trap)', async () => {
        await groupsService.listGroups(adminUser, { isActive: 'false' });

        expect(prismaMock.group.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ isActive: false }),
            }),
        );
    });

    it('coerces the string "true" to true for isActive', async () => {
        await groupsService.listGroups(adminUser, { isActive: 'true' });

        expect(prismaMock.group.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ isActive: true }),
            }),
        );
    });

    it('scopes updateGroup conflict detection to the group academic term', async () => {
        prismaMock.group.findUnique.mockResolvedValue(makeGroup({ academicTermId: 'term-1' }));
        prismaMock.group.findMany.mockResolvedValue([]);

        await groupsService.updateGroup(adminUser, 'grp-1', { name: 'اسم جديد' });

        expect(prismaMock.group.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ academicTermId: 'term-1' }),
            }),
        );
        expect(prismaMock.group.update).toHaveBeenCalled();
    });

    it('blocks shrinking group capacity below active enrollment count', async () => {
        prismaMock.group.findUnique.mockResolvedValue(
            makeGroup({ _count: { enrollments: 12, sessions: 0 } }),
        );

        await expect(
            groupsService.updateGroup(adminUser, 'grp-1', { capacity: 10 }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'CAPACITY_BELOW_ENROLLED' });
    });
});
