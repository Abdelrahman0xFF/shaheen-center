import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';

function assertBranchAccess(branchId, branchScope) {
    if (branchScope !== null && !branchScope.includes(branchId)) {
        throw new ApiError(403, 'لا تملك صلاحية الوصول إلى هذا الفرع', 'FORBIDDEN');
    }
}

function timeToMinutes(hhmm) {
    if (typeof hhmm !== 'string' || !hhmm.includes(':')) return null;
    const [h, m] = hhmm.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
}

function groupsOverlapInSchedule(a, b) {
    if (!Array.isArray(a?.daysOfWeek) || !Array.isArray(b?.daysOfWeek)) return false;
    if (a.academicTermId && b.academicTermId && a.academicTermId !== b.academicTermId) {
        return false;
    }
    const daysA = new Set(a.daysOfWeek);
    const hasCommonDay = b.daysOfWeek.some((d) => daysA.has(d));
    if (!hasCommonDay) return false;

    const aStart = timeToMinutes(a.startTime);
    const aEnd = timeToMinutes(a.endTime);
    const bStart = timeToMinutes(b.startTime);
    const bEnd = timeToMinutes(b.endTime);
    if (aStart === null || aEnd === null || bStart === null || bEnd === null) return false;

    return aStart < bEnd && aEnd > bStart;
}

async function assertNoStudentScheduleConflict(
    tx,
    studentId,
    targetGroup,
    { excludeEnrollmentId = null } = {},
) {
    if (!targetGroup || !Array.isArray(targetGroup.daysOfWeek) || !targetGroup.startTime) {
        return;
    }
    const db = typeof tx.enrollment?.findMany === 'function' ? tx : prisma;
    if (typeof db.enrollment?.findMany !== 'function') return;

    const activeEnrollments = await db.enrollment.findMany({
        where: {
            studentId,
            status: 'ACTIVE',
            groupId: { not: targetGroup.id },
            ...(excludeEnrollmentId ? { id: { not: excludeEnrollmentId } } : {}),
            group: { isActive: true },
        },
        select: {
            id: true,
            group: {
                select: {
                    id: true,
                    name: true,
                    daysOfWeek: true,
                    startTime: true,
                    endTime: true,
                    academicTermId: true,
                },
            },
        },
    });

    if (!Array.isArray(activeEnrollments)) return;

    const conflict = activeEnrollments.find((enr) =>
        groupsOverlapInSchedule(enr.group, targetGroup),
    );
    if (conflict) {
        throw new ApiError(
            409,
            `لا يمكن التسكين لتعارض مواعيد المجموعة مع مجموعة أخرى مسجل بها الطالب (${conflict.group.name})`,
            'STUDENT_SCHEDULE_CONFLICT',
            {
                conflictingGroupId: conflict.group.id,
                conflictingGroupName: conflict.group.name,
            },
        );
    }
}

async function checkGroupCapacityAndOverride(tx, groupId, user, capacityOverrideReason) {
    const group = await tx.group.findUnique({
        where: { id: groupId },
        include: {
            room: {
                select: {
                    id: true,
                    name: true,
                    capacity: true,
                    branchId: true,
                    isActive: true,
                    branch: { select: { id: true, isActive: true } },
                },
            },
            course: {
                select: {
                    id: true,
                    isActive: true,
                    instructor: { select: { id: true, isActive: true } },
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

    if (!group) {
        throw new ApiError(404, 'المجموعة غير موجودة', 'NOT_FOUND');
    }

    if (
        group.isActive === false ||
        group.room?.isActive === false ||
        group.room?.branch?.isActive === false ||
        group.course?.isActive === false ||
        group.course?.instructor?.isActive === false
    ) {
        throw new ApiError(
            400,
            'لا يمكن التسكين في مجموعة أو مادة أو قاعة أو فرع غير نشط',
            'GROUP_INACTIVE',
        );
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
            course: { isActive: true, instructor: { isActive: true } },
            room: {
                isActive: true,
                branch: {
                    isActive: true,
                    ...(branchScope !== null ? { id: { in: branchScope } } : {}),
                },
            },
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
        student: { deletedAt: null },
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

    const runEnroll = async (tx) => {
        const db = typeof tx.enrollment?.findFirst === 'function' ? tx : prisma;
        const existingActive = await db.enrollment.findFirst({
            where: { studentId, groupId, status: 'ACTIVE' },
            select: { id: true },
        });

        if (existingActive) {
            throw new ApiError(409, 'الطالب مسكن بالفعل في هذه المجموعة', 'CONFLICT_ERROR');
        }

        const { group, overriddenById, overrideReason, activeCount, effectiveCapacity } =
            await checkGroupCapacityAndOverride(db, groupId, user, capacityOverrideReason);

        assertBranchAccess(group.room.branchId, branchScope);

        await assertNoStudentScheduleConflict(db, studentId, group);

        const enrollment = await db.enrollment.create({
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

        return { enrollment, overriddenById, overrideReason, activeCount, effectiveCapacity };
    };

    const { enrollment, overriddenById, overrideReason, activeCount, effectiveCapacity } =
        typeof prisma.$transaction === 'function'
            ? await prisma.$transaction(runEnroll)
            : await runEnroll(prisma);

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
        include: {
            student: { select: { id: true, deletedAt: true } },
            group: { select: { room: { select: { branchId: true } } } },
        },
    });

    if (!existing) {
        throw new ApiError(404, 'الاشتراك غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(existing.group.room.branchId, branchScope);

    if (status === 'ACTIVE' && existing.status !== 'ACTIVE') {
        if (existing.student?.deletedAt) {
            throw new ApiError(400, 'لا يمكن تفعيل اشتراك لطالب محذوف', 'STUDENT_DELETED');
        }
        const dupActive = await prisma.enrollment.findFirst({
            where: {
                studentId: existing.studentId,
                groupId: existing.groupId,
                status: 'ACTIVE',
                id: { not: id },
            },
            select: { id: true },
        });
        if (dupActive) {
            throw new ApiError(409, 'الطالب مسكن بالفعل في هذه المجموعة', 'CONFLICT_ERROR');
        }
        const { group } = await checkGroupCapacityAndOverride(prisma, existing.groupId, user, null);
        await assertNoStudentScheduleConflict(prisma, existing.studentId, group, {
            excludeEnrollmentId: id,
        });
    }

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
        include: {
            student: { select: { id: true, deletedAt: true } },
            group: { select: { room: { select: { branchId: true } } } },
        },
    });

    if (!existing) {
        throw new ApiError(404, 'الاشتراك غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(existing.group.room.branchId, branchScope);

    if (existing.student?.deletedAt) {
        throw new ApiError(400, 'لا يمكن نقل طالب محذوف', 'STUDENT_DELETED');
    }

    if (existing.status !== 'ACTIVE') {
        throw new ApiError(400, 'لا يمكن نقل اشتراك غير نشط', 'INVALID_STATE');
    }

    if (existing.groupId === targetGroupId) {
        throw new ApiError(400, 'الطالب مسكن بالفعل في نفس المجموعة', 'VALIDATION_ERROR');
    }

    const result = await prisma.$transaction(async (tx) => {
        const findDb = typeof tx.enrollment?.findFirst === 'function' ? tx : prisma;
        const dupTarget = await findDb.enrollment.findFirst({
            where: { studentId: existing.studentId, groupId: targetGroupId, status: 'ACTIVE' },
            select: { id: true },
        });
        if (dupTarget) {
            throw new ApiError(409, 'الطالب مسكن بالفعل في المجموعة المستهدفة', 'CONFLICT_ERROR');
        }

        const { group, overriddenById, overrideReason, activeCount, effectiveCapacity } =
            await checkGroupCapacityAndOverride(tx, targetGroupId, user, capacityOverrideReason);

        assertBranchAccess(group.room.branchId, branchScope);

        await assertNoStudentScheduleConflict(tx, existing.studentId, group, {
            excludeEnrollmentId: id,
        });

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

        return {
            endedEnrollment,
            newEnrollment,
            overriddenById,
            overrideReason,
            activeCount,
            effectiveCapacity,
        };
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

    if (result.overriddenById) {
        await logAudit({
            userId: user.id,
            action: 'ENROLLMENT_CAPACITY_OVERRIDE',
            entity: 'Enrollment',
            entityId: result.newEnrollment.id,
            before: {
                activeCount: result.activeCount,
                effectiveCapacity: result.effectiveCapacity,
            },
            after: {
                groupId: targetGroupId,
                studentId: existing.studentId,
                capacityOverrideReason: result.overrideReason,
            },
        });
    }

    return result.newEnrollment;
}
