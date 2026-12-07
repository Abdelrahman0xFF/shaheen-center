import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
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
                    phone: true,
                    isActive: true,
                },
            },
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
    return {
        ...course,
        fee: course.fee?.toString?.() ?? String(course.fee ?? '0'),
    };
}

async function assertActiveInstructor(instructorId) {
    const instructor = await prisma.instructor.findUnique({
        where: { id: instructorId },
        select: { id: true, isActive: true, user: { select: { isActive: true } } },
    });
    if (!instructor) {
        throw new ApiError(404, 'المدرس غير موجود', 'INSTRUCTOR_NOT_FOUND');
    }
    if (!instructor.isActive || !instructor.user?.isActive) {
        throw new ApiError(400, 'المدرس المحدد غير نشط', 'INSTRUCTOR_INACTIVE');
    }
    return instructor;
}

export async function listCourses(_user, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const search = String(query.search || '').trim();

    const where = {};
    if (query.instructorId) where.instructorId = query.instructorId;
    if (query.academicYear) {
        where.academicYear = { contains: String(query.academicYear).trim(), mode: 'insensitive' };
    }
    if (query.isActive !== undefined) where.isActive = parseBooleanFlag(query.isActive);
    if (search) {
        where.OR = [
            { id: { contains: search, mode: 'insensitive' } },
            { subject: { contains: search, mode: 'insensitive' } },
            { academicYear: { contains: search, mode: 'insensitive' } },
            { instructor: { user: { name: { contains: search, mode: 'insensitive' } } } },
        ];
    }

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
    await assertActiveInstructor(data.instructorId);

    const created = await prisma.course.create({
        data: {
            instructorId: data.instructorId,
            subject: data.subject.trim(),
            academicYear: data.academicYear.trim(),
            fee: Number(data.fee).toFixed(2),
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

    if (data.instructorId !== undefined && data.instructorId !== before.instructorId) {
        await assertActiveInstructor(data.instructorId);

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

    const updateData = {};
    if (data.instructorId !== undefined) updateData.instructorId = data.instructorId;
    if (data.subject !== undefined) updateData.subject = data.subject.trim();
    if (data.academicYear !== undefined) updateData.academicYear = data.academicYear.trim();
    if (data.fee !== undefined) updateData.fee = Number(data.fee).toFixed(2);
    if (data.isActive !== undefined) updateData.isActive = Boolean(data.isActive);

    const updated = await prisma.course.update({
        where: { id },
        data: updateData,
        include: COURSE_INCLUDE,
    });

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
