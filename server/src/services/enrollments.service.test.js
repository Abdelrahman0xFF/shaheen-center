import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma.js', () => {
    const mockTx = {
        group: { findUnique: vi.fn() },
        enrollment: { update: vi.fn(), create: vi.fn() },
    };
    return {
        prisma: {
            student: { findFirst: vi.fn() },
            group: { findUnique: vi.fn() },
            enrollment: {
                findFirst: vi.fn(),
                findUnique: vi.fn(),
                findMany: vi.fn(),
                count: vi.fn(),
                create: vi.fn(),
                update: vi.fn(),
            },
            $transaction: vi.fn((cb) => cb(mockTx)),
            __mockTx: mockTx,
        },
    };
});

vi.mock('../utils/auditLogger.js', () => ({
    logAudit: vi.fn(),
}));

import { prisma } from '../config/prisma.js';
import { logAudit } from '../utils/auditLogger.js';
import {
    enrollStudent,
    listEnrollments,
    transferStudent,
    updateEnrollmentStatus,
} from './enrollments.service.js';

describe('enrollments.service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('enrollStudent: blocks non-ADMIN when group/room capacity is full', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            name: 'أحمد',
        });
        prisma.enrollment.findFirst.mockResolvedValueOnce(null);
        prisma.group.findUnique.mockResolvedValueOnce({
            id: 'grp-1',
            capacity: 30,
            room: { id: 'rm-1', name: 'قاعة 1', capacity: 20, branchId: 'br-1' },
            _count: { enrollments: 20 },
        });

        await expect(
            enrollStudent(
                { studentId: 'stu-1', groupId: 'grp-1' },
                { id: 'u-sec', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 409, code: 'CAPACITY_EXCEEDED' });
        expect(prisma.group.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({
                include: expect.objectContaining({
                    _count: {
                        select: {
                            enrollments: {
                                where: { status: 'ACTIVE', student: { deletedAt: null } },
                            },
                        },
                    },
                }),
            }),
        );
    });

    it('enrollStudent: allows ADMIN capacity override with reason and logs audit', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            name: 'أحمد',
        });
        prisma.enrollment.findFirst.mockResolvedValueOnce(null);
        prisma.group.findUnique.mockResolvedValueOnce({
            id: 'grp-1',
            capacity: 20,
            room: { id: 'rm-1', name: 'قاعة 1', capacity: 20, branchId: 'br-1' },
            _count: { enrollments: 20 },
        });
        prisma.enrollment.create.mockResolvedValueOnce({
            id: 'enr-1',
            studentId: 'stu-1',
            groupId: 'grp-1',
        });

        const res = await enrollStudent(
            {
                studentId: 'stu-1',
                groupId: 'grp-1',
                capacityOverrideReason: 'ظرف استثنائي',
            },
            { id: 'u-admin', role: 'ADMIN' },
            null,
        );

        expect(res.id).toBe('enr-1');
        expect(logAudit).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'ENROLLMENT_CAPACITY_OVERRIDE',
                entityId: 'enr-1',
            }),
        );
    });

    it('transferStudent (FR-ENR-02): ends old enrollment and creates new one in transaction', async () => {
        prisma.enrollment.findUnique.mockResolvedValueOnce({
            id: 'enr-old',
            studentId: 'stu-1',
            groupId: 'grp-1',
            status: 'ACTIVE',
            group: { room: { branchId: 'br-1' } },
        });

        prisma.__mockTx.group.findUnique.mockResolvedValueOnce({
            id: 'grp-2',
            capacity: 30,
            room: { id: 'rm-2', name: 'قاعة 2', capacity: 30, branchId: 'br-1' },
            _count: { enrollments: 5 },
        });
        prisma.__mockTx.enrollment.update.mockResolvedValueOnce({
            id: 'enr-old',
            status: 'ENDED',
        });
        prisma.__mockTx.enrollment.create.mockResolvedValueOnce({
            id: 'enr-new',
            studentId: 'stu-1',
            groupId: 'grp-2',
            status: 'ACTIVE',
        });

        const res = await transferStudent(
            'enr-old',
            { targetGroupId: 'grp-2' },
            { id: 'u-sec', role: 'SECRETARY' },
            ['br-1'],
        );

        expect(res.id).toBe('enr-new');
        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(prisma.__mockTx.enrollment.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 'enr-old' },
                data: expect.objectContaining({ status: 'ENDED' }),
            }),
        );
        expect(logAudit).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'STUDENT_TRANSFER',
                entityId: 'enr-new',
            }),
        );
    });

    it('enrollStudent: rejects duplicate active enrollment (409) and unauthorized branch (403)', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-2',
            name: 'أحمد',
        });
        await expect(
            enrollStudent(
                { studentId: 'stu-1', groupId: 'grp-1' },
                { id: 'u-sec', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            name: 'أحمد',
        });
        prisma.enrollment.findFirst.mockResolvedValueOnce({ id: 'enr-existing' });
        await expect(
            enrollStudent(
                { studentId: 'stu-1', groupId: 'grp-1' },
                { id: 'u-sec', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT_ERROR' });
    });

    it('listEnrollments & updateEnrollmentStatus: lists with branchScope and logs status change', async () => {
        prisma.enrollment.count.mockResolvedValueOnce(1);
        prisma.enrollment.findMany.mockResolvedValueOnce([{ id: 'enr-1', status: 'ACTIVE' }]);

        const list = await listEnrollments({ page: 1, limit: 20 }, ['br-1']);
        expect(list.items).toHaveLength(1);
        expect(prisma.enrollment.count).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    group: { room: { branchId: { in: ['br-1'] } } },
                }),
            }),
        );

        prisma.enrollment.findUnique.mockResolvedValueOnce({
            id: 'enr-1',
            status: 'ACTIVE',
            group: { room: { branchId: 'br-1' } },
        });
        prisma.enrollment.update.mockResolvedValueOnce({ id: 'enr-1', status: 'ENDED' });

        const updated = await updateEnrollmentStatus(
            'enr-1',
            { status: 'ENDED' },
            { id: 'u-sec', role: 'SECRETARY' },
            ['br-1'],
        );
        expect(updated.status).toBe('ENDED');
        expect(logAudit).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'ENROLLMENT_STATUS_CHANGE', entityId: 'enr-1' }),
        );
    });

    it('transferStudent: rejects non-ACTIVE enrollment and same-group transfer', async () => {
        prisma.enrollment.findUnique.mockResolvedValueOnce({
            id: 'enr-ended',
            studentId: 'stu-1',
            groupId: 'grp-1',
            status: 'ENDED',
            group: { room: { branchId: 'br-1' } },
        });
        await expect(
            transferStudent(
                'enr-ended',
                { targetGroupId: 'grp-2' },
                { id: 'u-sec', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_STATE' });

        prisma.enrollment.findUnique.mockResolvedValueOnce({
            id: 'enr-1',
            studentId: 'stu-1',
            groupId: 'grp-1',
            status: 'ACTIVE',
            group: { room: { branchId: 'br-1' } },
        });
        await expect(
            transferStudent(
                'enr-1',
                { targetGroupId: 'grp-1' },
                { id: 'u-sec', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    });

    it('enrollStudent: rejects overlapping group schedule with 409 STUDENT_SCHEDULE_CONFLICT', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            deletedAt: null,
        });
        prisma.enrollment.findFirst.mockResolvedValueOnce(null);
        prisma.group.findUnique.mockResolvedValueOnce({
            id: 'grp-new',
            name: 'مجموعة الفيزياء',
            capacity: 30,
            isActive: true,
            daysOfWeek: [0, 2],
            startTime: '16:00',
            endTime: '18:00',
            academicTermId: 'term-1',
            room: {
                id: 'room-1',
                capacity: 35,
                branchId: 'br-1',
                isActive: true,
                branch: { isActive: true },
            },
            course: { id: 'c-2', isActive: true, instructor: { isActive: true } },
            _count: { enrollments: 5 },
        });
        prisma.enrollment.findMany.mockResolvedValueOnce([
            {
                id: 'enr-existing',
                group: {
                    id: 'grp-math',
                    name: 'مجموعة الرياضيات',
                    daysOfWeek: [0, 3],
                    startTime: '17:00',
                    endTime: '19:00',
                    academicTermId: 'term-1',
                },
            },
        ]);

        await expect(
            enrollStudent(
                { studentId: 'stu-1', groupId: 'grp-new' },
                { id: 'u-sec', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 409, code: 'STUDENT_SCHEDULE_CONFLICT' });
        expect(prisma.enrollment.create).not.toHaveBeenCalled();
    });
});
