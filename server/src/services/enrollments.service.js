import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';

function assertBranchAccess(branchId, branchScope) {
    if (branchScope !== null && !branchScope.includes(branchId)) {
        throw new ApiError(403, 'لا تملك صلاحية الوصول إلى هذا الفرع', 'FORBIDDEN');
    }
}

async function checkGroupCapacityAndOverride(tx, groupId, user, capacityOverrideReason) {
    const group = await tx.group.findUnique({
        where: { id: groupId },
        include: {
            room: { select: { id: true, name: true, capacity: true, branchId: true } },
            _count: {
                select: {
                    enrollments: {
                        where: { status: 'ACTIVE', student: { deletedAt: null } },
                    },
                },
            },
        },
    });

    if (!group) {
        throw new ApiError(404, 'المجموعة غير موجودة', 'NOT_FOUND');
    }

    const effectiveCapacity = group.room
        ? Math.min(group.capacity, group.room.capacity)
        : group.capacity;
    const activeCount = group._count.enrollments;

    let overriddenById = null;
    let overrideReason = null;

    if (activeCount >= effectiveCapacity) {
        if (user.role !== 'ADMIN' || !capacityOverrideReason?.trim()) {
            throw new ApiError(
                409,
                `المجموعة مكتملة (${activeCount}/${effectiveCapacity}). يتطلب التجاوز صلاحية مدير النظام مع ذكر السبب.`,
                'CAPACITY_EXCEEDED',
            );
        }
        overriddenById = user.id;
        overrideReason = capacityOverrideReason.trim();
    }

    return { group, overriddenById, overrideReason, activeCount, effectiveCapacity };
}

export async function getAvailableGroups(branchScope) {
    return prisma.group.findMany({
        where: {
            isActive: true,
            ...(branchScope !== null ? { room: { branchId: { in: branchScope } } } : {}),
        },
        orderBy: { name: 'asc' },
        include: {
            course: { select: { id: true, subject: true, academicYear: true } },
            room: {
                select: {
                    id: true,
                    name: true,
                    capacity: true,
                    branch: { select: { id: true, name: true } },
                },
            },
            _count: {
                select: {
                    enrollments: {
                        where: { status: 'ACTIVE', student: { deletedAt: null } },
                    },
                },
            },
        },
    });
}

export async function listEnrollments(query, branchScope) {
    const { page, limit, skip } = parsePagination(query);

    const where = {
        ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(query.groupId ? { groupId: query.groupId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(branchScope !== null ? { group: { room: { branchId: { in: branchScope } } } } : {}),
    };

    const [total, items] = await Promise.all([
        prisma.enrollment.count({ where }),
        prisma.enrollment.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: {
                student: { select: { id: true, name: true, phone: true } },
                group: {
                    include: {
                        course: {
                            select: {
                                id: true,
                                subject: true,
                                instructor: {
                                    select: {
                                        id: true,
                                        user: { select: { id: true, name: true } },
                                    },
                                },
                            },
                        },
                        room: { select: { id: true, name: true, capacity: true } },
                    },
                },
            },
        }),
    ]);

    return {
        items,
        meta: buildPaginationMeta(page, limit, total),
    };
}

export async function enrollStudent(
    { studentId, groupId, capacityOverrideReason },
    user,
    branchScope,
) {
    const student = await prisma.student.findFirst({
        where: { id: studentId, deletedAt: null },
        select: { id: true, branchId: true, name: true },
    });

    if (!student) {
        throw new ApiError(404, 'الطالب غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(student.branchId, branchScope);

    const existingActive = await prisma.enrollment.findFirst({
        where: { studentId, groupId, status: 'ACTIVE' },
        select: { id: true },
    });

    if (existingActive) {
        throw new ApiError(409, 'الطالب مسكن بالفعل في هذه المجموعة', 'CONFLICT_ERROR');
    }

    const { group, overriddenById, overrideReason, activeCount, effectiveCapacity } =
        await checkGroupCapacityAndOverride(prisma, groupId, user, capacityOverrideReason);

    assertBranchAccess(group.room.branchId, branchScope);

    const enrollment = await prisma.enrollment.create({
        data: {
            studentId,
            groupId,
            status: 'ACTIVE',
            capacityOverrideReason: overrideReason,
            overriddenById,
        },
        include: {
            group: {
                include: {
                    course: { select: { id: true, subject: true } },
                    room: { select: { id: true, name: true } },
                },
            },
        },
    });

    if (overriddenById) {
        await logAudit({
            userId: user.id,
            action: 'ENROLLMENT_CAPACITY_OVERRIDE',
            entity: 'Enrollment',
            entityId: enrollment.id,
            before: { activeCount, effectiveCapacity },
            after: { groupId, studentId, capacityOverrideReason: overrideReason },
        });
    }

    return enrollment;
}

export async function updateEnrollmentStatus(id, { status }, user, branchScope) {
    const existing = await prisma.enrollment.findUnique({
        where: { id },
        include: { group: { select: { room: { select: { branchId: true } } } } },
    });

    if (!existing) {
        throw new ApiError(404, 'الاشتراك غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(existing.group.room.branchId, branchScope);

    const updated = await prisma.enrollment.update({
        where: { id },
        data: {
            status,
            endDate: status === 'ENDED' ? new Date() : null,
        },
    });

    await logAudit({
        userId: user.id,
        action: 'ENROLLMENT_STATUS_CHANGE',
        entity: 'Enrollment',
        entityId: id,
        before: { status: existing.status },
        after: { status },
    });

    return updated;
}

export async function transferStudent(
    id,
    { targetGroupId, capacityOverrideReason },
    user,
    branchScope,
) {
    const existing = await prisma.enrollment.findUnique({
        where: { id },
        include: { group: { select: { room: { select: { branchId: true } } } } },
    });

    if (!existing) {
        throw new ApiError(404, 'الاشتراك غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(existing.group.room.branchId, branchScope);

    if (existing.status !== 'ACTIVE') {
        throw new ApiError(400, 'لا يمكن نقل اشتراك غير نشط', 'INVALID_STATE');
    }

    if (existing.groupId === targetGroupId) {
        throw new ApiError(400, 'الطالب مسكن بالفعل في نفس المجموعة', 'VALIDATION_ERROR');
    }

    const result = await prisma.$transaction(async (tx) => {
        const { group, overriddenById, overrideReason } = await checkGroupCapacityAndOverride(
            tx,
            targetGroupId,
            user,
            capacityOverrideReason,
        );

        assertBranchAccess(group.room.branchId, branchScope);

        const now = new Date();
        const endedEnrollment = await tx.enrollment.update({
            where: { id },
            data: { status: 'ENDED', endDate: now },
        });

        const newEnrollment = await tx.enrollment.create({
            data: {
                studentId: existing.studentId,
                groupId: targetGroupId,
                status: 'ACTIVE',
                startDate: now,
                capacityOverrideReason: overrideReason,
                overriddenById,
            },
            include: {
                group: {
                    include: {
                        course: { select: { id: true, subject: true } },
                        room: { select: { id: true, name: true } },
                    },
                },
            },
        });

        return { endedEnrollment, newEnrollment, overrideReason };
    });

    await logAudit({
        userId: user.id,
        action: 'STUDENT_TRANSFER',
        entity: 'Enrollment',
        entityId: result.newEnrollment.id,
        before: { enrollmentId: id, groupId: existing.groupId },
        after: {
            enrollmentId: result.newEnrollment.id,
            groupId: targetGroupId,
            capacityOverrideReason: result.overrideReason,
        },
    });

    return result.newEnrollment;
}
