import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as coursesService from './courses.service.js';

const prismaMock = vi.hoisted(() => ({
    instructor: { findUnique: vi.fn() },
    course: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
    },
    group: { findMany: vi.fn() },
}));

const detectScheduleConflictMock = vi.hoisted(() => vi.fn(async () => []));
const logAuditMock = vi.hoisted(() => vi.fn(async (data) => data));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));
vi.mock('./groups.service.js', () => ({ detectScheduleConflict: detectScheduleConflictMock }));

const adminActor = { id: 'admin-1', role: 'ADMIN' };

function makeCourse(overrides = {}) {
    return {
        id: 'crs-1',
        instructorId: 'ins-1',
        subject: 'الفيزياء',
        academicYear: '3 ثانوي',
        fee: { toString: () => '350.00' },
        isActive: true,
        instructor: {
            id: 'ins-1',
            userId: 'u-1',
            subject: 'الفيزياء',
            isActive: true,
            user: { id: 'u-1', name: 'أ. طارق', phone: '01011111111', isActive: true },
        },
        _count: { groups: 1 },
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.instructor.findUnique.mockResolvedValue({
        id: 'ins-1',
        isActive: true,
        user: { isActive: true },
    });
    prismaMock.course.count.mockResolvedValue(1);
    prismaMock.course.findMany.mockResolvedValue([makeCourse()]);
    prismaMock.course.findUnique.mockResolvedValue(makeCourse());
    prismaMock.course.create.mockResolvedValue(makeCourse());
    prismaMock.course.update.mockResolvedValue(makeCourse());
    prismaMock.group.findMany.mockResolvedValue([]);
});

describe('courses.service', () => {
    it('creates a course with formatted Decimal fee and logs audit', async () => {
        const course = await coursesService.createCourse(adminActor, {
            instructorId: 'ins-1',
            subject: 'الفيزياء',
            academicYear: '3 ثانوي',
            fee: 350,
        });

        expect(prismaMock.course.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ fee: '350.00' }),
            }),
        );
        expect(course.fee).toBe('350.00');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'COURSE_CREATED', entity: 'Course' }),
        );
    });

    it('rejects creating a course for an inactive instructor', async () => {
        prismaMock.instructor.findUnique.mockResolvedValue({
            id: 'ins-1',
            isActive: false,
            user: { isActive: true },
        });

        await expect(
            coursesService.createCourse(adminActor, {
                instructorId: 'ins-1',
                subject: 'الفيزياء',
                academicYear: '3 ثانوي',
                fee: 300,
            }),
        ).rejects.toMatchObject({ statusCode: 400, code: 'INSTRUCTOR_INACTIVE' });
    });

    it('checks schedule conflicts for active groups when changing course instructor', async () => {
        prismaMock.group.findMany.mockResolvedValue([
            {
                id: 'grp-1',
                roomId: 'room-1',
                daysOfWeek: [0, 3],
                startTime: '16:00',
                endTime: '18:00',
            },
        ]);

        await coursesService.updateCourse(adminActor, 'crs-1', { instructorId: 'ins-2' });

        expect(detectScheduleConflictMock).toHaveBeenCalledWith(
            expect.objectContaining({
                instructorId: 'ins-2',
                excludeGroupId: 'grp-1',
                checkRoom: false,
            }),
        );
    });

    it('forwards each group academic term into the instructor-conflict check', async () => {
        prismaMock.group.findMany.mockResolvedValue([
            {
                id: 'grp-1',
                roomId: 'room-1',
                academicTermId: 'term-1',
                daysOfWeek: [0],
                startTime: '16:00',
                endTime: '18:00',
            },
        ]);

        await coursesService.updateCourse(adminActor, 'crs-1', { instructorId: 'ins-2' });

        expect(detectScheduleConflictMock).toHaveBeenCalledWith(
            expect.objectContaining({ academicTermId: 'term-1' }),
        );
    });
});

describe('courses.service defensive query filters', () => {
    it('coerces the string "false" to false for isActive', async () => {
        await coursesService.listCourses(adminActor, { isActive: 'false' });

        expect(prismaMock.course.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ isActive: false }),
            }),
        );
    });
});

describe('courses.service security & branch isolation', () => {
    it('omits instructor phone from serialized courses and blocks cross-branch update by BRANCH_MANAGER', async () => {
        const listRes = await coursesService.listCourses(adminActor, {});
        expect(listRes.items[0].instructor.user.phone).toBeUndefined();

        prismaMock.course.findUnique.mockResolvedValue(
            makeCourse({
                instructor: {
                    id: 'ins-1',
                    userId: 'u-1',
                    subject: 'الفيزياء',
                    isActive: true,
                    user: {
                        id: 'u-1',
                        name: 'أ. طارق',
                        isActive: true,
                        branches: [{ branchId: 'branch-2' }],
                    },
                },
                groups: [{ room: { branchId: 'branch-2' } }],
            }),
        );

        await expect(
            coursesService.updateCourse(
                { id: 'mgr-1', role: 'BRANCH_MANAGER', branchIds: ['branch-1'] },
                'crs-1',
                { fee: 450 },
            ),
        ).rejects.toMatchObject({ statusCode: 403, code: 'BRANCH_FORBIDDEN' });
    });
});
