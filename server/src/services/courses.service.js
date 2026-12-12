import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { canAccessBranch, getBranchScope } from '../utils/branchAccess.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';
import { detectScheduleConflict } from './groups.service.js';

const COURSE_INCLUDE = {
    instructor: {
        select: {
            id: true,
            userId: true,
            subject: true,
            isActive: true,
            user: {
                select: {
                    id: true,
                    name: true,
                    isActive: true,
                    branches: { select: { branchId: true } },
                },
            },
        },
    },
    groups: {
        select: {
            room: { select: { branchId: true } },
        },
    },
    _count: { select: { groups: true } },
};

const NOT_FOUND = () => new ApiError(404, 'المادة الدراسية غير موجودة', 'RECORD_NOT_FOUND');

/**
 * Strictly parses a boolean-ish filter value (`Boolean('false') === true`).
 */
function parseBooleanFlag(value) {
    if (typeof value === 'boolean') return value;
    return value === 1 || value === '1' || value === 'true';
}

function serializeCourse(course) {
    if (!course) return null;
    const { groups: _groups, ...rest } = course;
    const safeInstructor = rest.instructor
        ? {
              ...rest.instructor,
              user: rest.instructor.user
                  ? {
                        id: rest.instructor.user.id,
                        name: rest.instructor.user.name,
                        isActive: rest.instructor.user.isActive,
                    }
                  : null,
          }
        : null;
    return {
        ...rest,
        instructor: safeInstructor,
        fee: rest.fee?.toString?.() ?? String(rest.fee ?? '0'),
    };
}

function assertManagerBranchAccessToInstructor(actor, instructor) {
    if (!actor || actor.role === 'ADMIN') return;
    const branchIds = new Set();
    for (const ub of instructor?.user?.branches || []) {
        if (ub.branchId) branchIds.add(String(ub.branchId));
    }
    for (const c of instructor?.courses || []) {
        for (const g of c?.groups || []) {
            if (g?.room?.branchId) branchIds.add(String(g.room.branchId));
        }
    }
    if (branchIds.size === 0 || ![...branchIds].some((bid) => canAccessBranch(actor, bid))) {
        throw new ApiError(403, 'لا يمكنك الوصول لبيانات هذا المدرس', 'BRANCH_FORBIDDEN');
    }
}

function assertManagerBranchAccessToCourse(actor, course) {
    if (!actor || actor.role === 'ADMIN') return;
    const branchIds = new Set();
    for (const ub of course?.instructor?.user?.branches || []) {
        if (ub.branchId) branchIds.add(String(ub.branchId));
    }
    for (const g of course?.groups || []) {
        if (g?.room?.branchId) branchIds.add(String(g.room.branchId));
    }
    if (branchIds.size === 0 || ![...branchIds].some((bid) => canAccessBranch(actor, bid))) {
        throw new ApiError(403, 'لا يمكنك الوصول لبيانات هذه المادة الدراسية', 'BRANCH_FORBIDDEN');
    }
}

async function assertActiveInstructor(instructorId, actor = null) {
    const instructor = await prisma.instructor.findUnique({
        where: { id: instructorId },
        select: {
            id: true,
            isActive: true,
            user: {
                select: {
                    isActive: true,
                    branches: { select: { branchId: true } },
                },
            },
            courses: {
                select: {
                    groups: { select: { room: { select: { branchId: true } } } },
                },
            },
        },
    });
    if (!instructor) {
        throw new ApiError(404, 'المدرس غير موجود', 'INSTRUCTOR_NOT_FOUND');
    }
    if (!instructor.isActive || !instructor.user?.isActive) {
        throw new ApiError(400, 'المدرس المحدد غير نشط', 'INSTRUCTOR_INACTIVE');
    }
    assertManagerBranchAccessToInstructor(actor, instructor);
    return instructor;
}

export async function listCourses(user, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const search = String(query.search || '').trim();

    const where = {};
    const andFilters = [];
    if (query.instructorId) where.instructorId = query.instructorId;
    if (query.academicYear) {
        where.academicYear = { contains: String(query.academicYear).trim(), mode: 'insensitive' };
    }
    if (query.isActive !== undefined) where.isActive = parseBooleanFlag(query.isActive);
    if (search) {
        andFilters.push({
            OR: [
                { id: { contains: search, mode: 'insensitive' } },
                { subject: { contains: search, mode: 'insensitive' } },
                { academicYear: { contains: search, mode: 'insensitive' } },
                { instructor: { user: { name: { contains: search, mode: 'insensitive' } } } },
            ],
        });
    }

    const branchScope = getBranchScope(user);
    if (user?.role === 'INSTRUCTOR') {
        where.instructor = { userId: user.id };
    } else if (branchScope !== null) {
        andFilters.push({
            OR: [
                {
                    instructor: {
                        user: { branches: { some: { branchId: { in: branchScope } } } },
                    },
                },
                {
                    groups: {
                        some: { room: { branchId: { in: branchScope } } },
                    },
                },
            ],
        });
    }

    if (andFilters.length > 0) where.AND = andFilters;

    const [total, items] = await Promise.all([
        prisma.course.count({ where }),
        prisma.course.findMany({
            where,
            include: COURSE_INCLUDE,
            orderBy: [{ subject: 'asc' }, { academicYear: 'asc' }],
            skip,
            take: limit,
        }),
    ]);

    return {
        items: items.map(serializeCourse),
        meta: buildPaginationMeta(page, limit, total),
    };
}

export async function createCourse(actor, data, { ipAddress = null } = {}) {
    await assertActiveInstructor(data.instructorId, actor);

    const created = await prisma.course.create({
        data: {
            instructorId: data.instructorId,
            subject: data.subject.trim(),
            academicYear: data.academicYear.trim(),
            fee: new Prisma.Decimal(data.fee).toFixed(2),
            isActive: data.isActive ?? true,
        },
        include: COURSE_INCLUDE,
    });

    const serialized = serializeCourse(created);

    await logAudit({
        userId: actor.id,
        action: 'COURSE_CREATED',
        entity: 'Course',
        entityId: created.id,
        after: serialized,
        ipAddress,
    });

    return serialized;
}

export async function updateCourse(actor, id, data, { ipAddress = null } = {}) {
    const before = await prisma.course.findUnique({
        where: { id },
        include: COURSE_INCLUDE,
    });
    if (!before) throw NOT_FOUND();

    assertManagerBranchAccessToCourse(actor, before);

    if (data.instructorId !== undefined && data.instructorId !== before.instructorId) {
        await assertActiveInstructor(data.instructorId, actor);

        const activeGroups = await prisma.group.findMany({
            where: { courseId: id, isActive: true },
            select: {
                id: true,
                roomId: true,
                academicTermId: true,
                daysOfWeek: true,
                startTime: true,
                endTime: true,
            },
        });

        for (const group of activeGroups) {
            await detectScheduleConflict({
                roomId: group.roomId,
                instructorId: data.instructorId,
                daysOfWeek: group.daysOfWeek,
                startTime: group.startTime,
                endTime: group.endTime,
                academicTermId: group.academicTermId ?? null,
                excludeGroupId: group.id,
                checkRoom: false,
            });
        }
    }

    if (data.isActive === true && !before.isActive) {
        await assertActiveInstructor(data.instructorId ?? before.instructorId, actor);
    }

    const updateData = {};
    if (data.instructorId !== undefined) updateData.instructorId = data.instructorId;
    if (data.subject !== undefined) updateData.subject = data.subject.trim();
    if (data.academicYear !== undefined) updateData.academicYear = data.academicYear.trim();
    if (data.fee !== undefined) updateData.fee = new Prisma.Decimal(data.fee).toFixed(2);
    if (data.isActive !== undefined) updateData.isActive = Boolean(data.isActive);

    const runUpdate = async (tx) => {
        const result = await tx.course.update({
            where: { id },
            data: updateData,
            include: COURSE_INCLUDE,
        });

        // Cascade disable: deactivating a course disables its active groups, ends enrollments, and cancels future sessions.
        if (data.isActive === false) {
            const now = new Date();
            if (typeof tx.group?.updateMany === 'function') {
                await tx.group.updateMany({
                    where: { courseId: id, isActive: true },
                    data: { isActive: false },
                });
            }
            if (typeof tx.enrollment?.updateMany === 'function') {
                await tx.enrollment.updateMany({
                    where: { group: { courseId: id }, status: 'ACTIVE' },
                    data: { status: 'ENDED', endDate: now },
                });
            }
            if (typeof tx.session?.updateMany === 'function') {
                await tx.session.updateMany({
                    where: {
                        group: { courseId: id },
                        status: { in: ['SCHEDULED', 'RESCHEDULED'] },
                        startsAt: { gt: now },
                    },
                    data: { status: 'CANCELLED', cancelReason: 'تم تعطيل المادة الدراسية' },
                });
            }
        }

        return result;
    };

    const updated =
        typeof prisma.$transaction === 'function'
            ? await prisma.$transaction(runUpdate)
            : await runUpdate(prisma);

    const serializedBefore = serializeCourse(before);
    const serializedAfter = serializeCourse(updated);

    await logAudit({
        userId: actor.id,
        action: 'COURSE_UPDATED',
        entity: 'Course',
        entityId: id,
        before: serializedBefore,
        after: serializedAfter,
        ipAddress,
    });

    return serializedAfter;
}
