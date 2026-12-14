import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import {
    applyAccessFilter,
    assertBranchAccess,
    assertRecordAccess,
} from '../utils/branchAccess.js';
import {
    cairoDateEndUtc,
    cairoDateStartUtc,
    formatCairoDate,
    formatCairoTime,
} from '../utils/dateTime.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';
import { enqueueNotification } from './notifications.service.js';
import { getSettings } from './settings.service.js';
import {
    DAY_NAMES_AR,
    cairoDateTimeToUtc,
    cairoTodayDateString,
    getCairoDateString,
    getCairoTimeString,
    getDayOfWeekFromDateString,
    timeToMinutes,
    utcCalendarDate,
} from './groups.service.js';

const SESSION_INCLUDE = {
    room: {
        select: {
            id: true,
            name: true,
            capacity: true,
            branchId: true,
            branch: { select: { id: true, name: true } },
        },
    },
    group: {
        select: {
            id: true,
            name: true,
            academicTermId: true,
            startTime: true,
            endTime: true,
            capacity: true,
            course: {
                select: {
                    id: true,
                    subject: true,
                    academicYear: true,
                    instructorId: true,
                    instructor: {
                        select: {
                            id: true,
                            userId: true,
                            subject: true,
                            user: { select: { id: true, name: true } },
                        },
                    },
                },
            },
        },
    },
    _count: {
        select: {
            attendances: true,
        },
    },
};

const NOT_FOUND = () => new ApiError(404, 'الحصة غير موجودة', 'RECORD_NOT_FOUND');

function serializeSession(session) {
    if (!session) return null;
    return {
        ...session,
        localDate: getCairoDateString(session.startsAt),
        localStartTime: getCairoTimeString(session.startsAt),
        localEndTime: getCairoTimeString(session.endsAt),
    };
}

async function notifyGroupParentsSessionChange({ groupId, groupName, details, eventKeyPrefix }) {
    const enrollments = await prisma.enrollment.findMany({
        where: {
            groupId,
            status: 'ACTIVE',
            student: { deletedAt: null },
        },
        include: {
            student: {
                select: {
                    id: true,
                    name: true,
                    parentPhone: true,
                    parent: {
                        select: {
                            id: true,
                            phone: true,
                            optedOutTypes: true,
                        },
                    },
                },
            },
        },
    });

    const fallbackBody = `تنويه هام لأولياء أمور مجموعة ${groupName}: ${details}.`;
    const tasks = [];

    for (const enrollment of enrollments) {
        const student = enrollment.student;
        if (!student) continue;
        if (student.parent?.optedOutTypes?.includes('SESSION_CHANGE')) continue;

        const recipientPhone = student.parentPhone || student.parent?.phone;
        if (!recipientPhone) continue;

        tasks.push(
            enqueueNotification({
                studentId: student.id,
                recipientPhone,
                type: 'SESSION_CHANGE',
                templateCode: 'SESSION_CHANGE_AR',
                variables: { groupName, details },
                fallbackBody,
                idempotencyKey: `${eventKeyPrefix}:${student.id}`,
            }),
        );
    }

    if (tasks.length === 0) return { notifiedCount: 0 };

    const results = await Promise.allSettled(tasks);
    const notifiedCount = results.filter((r) => r.status === 'fulfilled').length;
    return { notifiedCount };
}

async function detectSessionSlotConflict({
    sessionId,
    groupId,
    roomId,
    instructorId,
    academicTermId = null,
    dateStr,
    startTime,
    endTime,
    startsAt,
    endsAt,
}) {
    const startMin = timeToMinutes(startTime);
    const endMin = timeToMinutes(endTime);
    const targetDayOfWeek = getDayOfWeekFromDateString(dateStr);
    const targetDateUtc = utcCalendarDate(dateStr);

    // Build the OR clauses only from dimensions that are actually known.
    // Passing an `undefined` value makes Prisma drop the key, which would turn
    // the clause into `{}` and match every session/group — a false 409.
    const sessionOr = [];
    const groupOr = [];
    if (roomId) {
        sessionOr.push({ roomId });
        groupOr.push({ roomId });
    }
    if (instructorId) {
        sessionOr.push({ group: { course: { instructorId } } });
        groupOr.push({ course: { instructorId } });
    }
    if (sessionOr.length === 0) return;

    const [overlappingSessions, candidateGroups] = await Promise.all([
        prisma.session.findMany({
            where: {
                id: { not: sessionId },
                status: { in: ['SCHEDULED', 'RESCHEDULED'] },
                startsAt: { lt: endsAt },
                endsAt: { gt: startsAt },
                OR: sessionOr,
            },
            include: {
                room: { select: { id: true, name: true } },
                group: {
                    select: {
                        id: true,
                        name: true,
                        course: { select: { instructorId: true } },
                    },
                },
            },
        }),
        prisma.group.findMany({
            where: {
                id: { not: groupId },
                isActive: true,
                academicTermId: academicTermId ?? null,
                daysOfWeek: { has: targetDayOfWeek },
                OR: groupOr,
            },
            include: {
                room: { select: { id: true, name: true } },
                course: { select: { instructorId: true } },
                sessions: {
                    where: { date: targetDateUtc },
                    select: { id: true, status: true },
                },
            },
        }),
    ]);

    if (overlappingSessions.length > 0) {
        const first = overlappingSessions[0];
        const isRoom = first.roomId === roomId;
        const isInstructor = first.group?.course?.instructorId === instructorId;
        let prefix = 'تعارض في القاعة';
        if (isRoom && isInstructor) prefix = 'تعارض في القاعة وجدول المدرس';
        else if (isInstructor) prefix = 'تعارض في جدول المدرس';

        throw new ApiError(
            409,
            `${prefix}: توجد حصة أخرى لمجموعة "${first.group?.name || ''}" من ${getCairoTimeString(first.startsAt)} إلى ${getCairoTimeString(first.endsAt)}`,
            'SCHEDULE_CONFLICT',
            {
                conflictType:
                    isRoom && isInstructor ? 'ROOM_AND_INSTRUCTOR' : isRoom ? 'ROOM' : 'INSTRUCTOR',
                conflictingSessionId: first.id,
                groupName: first.group?.name || '',
            },
        );
    }

    for (const g of candidateGroups) {
        // If this group already generated sessions on this date, overlappingSessions above handled them
        // (and CANCELLED / RESCHEDULED sessions do not occupy the original group template slot).
        if (g.sessions && g.sessions.length > 0) continue;

        const candStart = timeToMinutes(g.startTime);
        const candEnd = timeToMinutes(g.endTime);
        if (!(startMin < candEnd && candStart < endMin)) continue;

        const isRoom = g.roomId === roomId;
        const isInstructor = g.course?.instructorId === instructorId;
        let prefix = 'تعارض في القاعة';
        if (isRoom && isInstructor) prefix = 'تعارض في القاعة وجدول المدرس';
        else if (isInstructor) prefix = 'تعارض في جدول المدرس';

        throw new ApiError(
            409,
            `${prefix}: المجموعة "${g.name}" مجدولة في نفس التوقيت (${g.startTime} - ${g.endTime})`,
            'SCHEDULE_CONFLICT',
            {
                conflictType:
                    isRoom && isInstructor ? 'ROOM_AND_INSTRUCTOR' : isRoom ? 'ROOM' : 'INSTRUCTOR',
                conflictingGroupId: g.id,
                groupName: g.name,
            },
        );
    }
}

export async function listSessions(user, query = {}) {
    const { page, limit, skip } = parsePagination(query);

    let where = {};
    const andFilters = [];

    if (query.status) where.status = query.status;
    if (query.groupId) where.groupId = query.groupId;
    if (query.roomId) where.roomId = query.roomId;
    if (query.branchId) andFilters.push({ room: { branchId: query.branchId } });
    if (query.instructorId) {
        andFilters.push({ group: { course: { instructorId: query.instructorId } } });
    }

    if (query.date) {
        where.startsAt = {
            gte: cairoDateStartUtc(query.date),
            lte: cairoDateEndUtc(query.date),
        };
    } else if (query.today) {
        const todayStr = cairoTodayDateString();
        where.startsAt = {
            gte: cairoDateStartUtc(todayStr),
            lte: cairoDateEndUtc(todayStr),
        };
    } else if (query.from || query.to) {
        where.startsAt = {};
        if (query.from) where.startsAt.gte = cairoDateStartUtc(query.from);
        if (query.to) where.startsAt.lte = cairoDateEndUtc(query.to);
    }

    if (andFilters.length > 0) where.AND = andFilters;

    where = applyAccessFilter(user, where, 'Session');

    const [total, items] = await Promise.all([
        prisma.session.count({ where }),
        prisma.session.findMany({
            where,
            include: SESSION_INCLUDE,
            orderBy: { startsAt: 'asc' },
            skip,
            take: limit,
        }),
    ]);

    return {
        items: items.map(serializeSession),
        meta: buildPaginationMeta(page, limit, total),
    };
}

export async function getSessionById(user, id) {
    const session = await prisma.session.findUnique({
        where: { id },
        include: SESSION_INCLUDE,
    });
    if (!session) throw NOT_FOUND();

    if (user?.role === 'STUDENT') {
        const enrolled = await prisma.enrollment.findFirst({
            where: {
                groupId: session.groupId,
                student: { userId: user.id, deletedAt: null },
            },
            select: { id: true },
        });
        if (!enrolled) {
            throw new ApiError(403, 'لا يمكنك الوصول إلى هذه الحصة', 'FORBIDDEN');
        }
        return serializeSession(session);
    }

    assertRecordAccess(user, session, {
        branchId: session.room?.branchId,
        ownerUserId: session.group?.course?.instructor?.userId,
    });

    return serializeSession(session);
}

export async function cancelSession(user, id, data, { ipAddress = null } = {}) {
    const before = await prisma.session.findUnique({
        where: { id },
        include: SESSION_INCLUDE,
    });
    if (!before) throw NOT_FOUND();

    assertBranchAccess(user, before.room?.branchId);

    if (before.status === 'CLOSED') {
        throw new ApiError(409, 'لا يمكن إلغاء حصة مغلقة', 'SESSION_CLOSED');
    }
    if (before.status === 'CANCELLED') {
        throw new ApiError(409, 'الحصة ملغاة بالفعل', 'SESSION_ALREADY_CANCELLED');
    }

    const reason = data.reason.trim();
    const updated = await prisma.session.update({
        where: { id },
        data: {
            status: 'CANCELLED',
            cancelReason: reason,
        },
        include: SESSION_INCLUDE,
    });

    await logAudit({
        userId: user.id,
        action: 'SESSION_CANCELLED',
        entity: 'Session',
        entityId: id,
        before: { status: before.status, cancelReason: before.cancelReason },
        after: { status: updated.status, cancelReason: updated.cancelReason },
        ipAddress,
    });

    const dateLabel = formatCairoDate(updated.startsAt);
    const timeLabel = formatCairoTime(updated.startsAt);
    const details = `تم إلغاء حصة ${updated.group.course.subject} يوم ${dateLabel} الساعة ${timeLabel}. السبب: ${reason}`;

    const { notifiedCount } = await notifyGroupParentsSessionChange({
        groupId: updated.groupId,
        groupName: updated.group.name,
        details,
        eventKeyPrefix: `session:${updated.id}:cancel`,
    });

    return {
        ...serializeSession(updated),
        notifiedCount,
    };
}

export async function rescheduleSession(user, id, data, { ipAddress = null } = {}) {
    const before = await prisma.session.findUnique({
        where: { id },
        include: SESSION_INCLUDE,
    });
    if (!before) throw NOT_FOUND();

    assertBranchAccess(user, before.room?.branchId);

    if (before.status === 'CLOSED') {
        throw new ApiError(409, 'لا يمكن تعديل موعد حصة مغلقة', 'SESSION_CLOSED');
    }
    if (before.status === 'CANCELLED') {
        throw new ApiError(409, 'لا يمكن تعديل موعد حصة ملغاة', 'SESSION_ALREADY_CANCELLED');
    }

    const targetRoomId = data.roomId || before.roomId;
    if (targetRoomId !== before.roomId) {
        const targetRoom = await prisma.room.findUnique({
            where: { id: targetRoomId },
            include: { branch: { select: { id: true, isActive: true } } },
        });
        if (!targetRoom) throw new ApiError(404, 'القاعة غير موجودة', 'ROOM_NOT_FOUND');
        if (!targetRoom.isActive || !targetRoom.branch?.isActive) {
            throw new ApiError(400, 'القاعة أو الفرع غير نشط', 'ROOM_INACTIVE');
        }
        assertBranchAccess(user, targetRoom.branchId);
    }

    const targetDayOfWeek = getDayOfWeekFromDateString(data.date);
    if (typeof prisma.setting?.findMany === 'function') {
        const settings = await getSettings();
        if (
            Array.isArray(settings?.working_days) &&
            settings.working_days.length > 0 &&
            !settings.working_days.includes(targetDayOfWeek)
        ) {
            throw new ApiError(
                400,
                `لا يمكن نقل الحصة إلى يوم إجازة السنتر (${DAY_NAMES_AR[targetDayOfWeek] ?? targetDayOfWeek})`,
                'NON_WORKING_DAY',
                { dayOfWeek: targetDayOfWeek },
            );
        }
    }

    const newStartsAt = cairoDateTimeToUtc(data.date, data.startTime);
    const newEndsAt = cairoDateTimeToUtc(data.date, data.endTime);
    const newDateUtc = utcCalendarDate(data.date);

    await detectSessionSlotConflict({
        sessionId: before.id,
        groupId: before.groupId,
        roomId: targetRoomId,
        instructorId: before.group.course.instructorId,
        academicTermId: before.group.academicTermId ?? null,
        dateStr: data.date,
        startTime: data.startTime,
        endTime: data.endTime,
        startsAt: newStartsAt,
        endsAt: newEndsAt,
    });

    const updateData = {
        roomId: targetRoomId,
        date: newDateUtc,
        startsAt: newStartsAt,
        endsAt: newEndsAt,
        status: 'RESCHEDULED',
    };
    if (data.reason !== undefined) {
        updateData.cancelReason = data.reason.trim() || null;
    }

    const updated = await prisma.session.update({
        where: { id },
        data: updateData,
        include: SESSION_INCLUDE,
    });

    await logAudit({
        userId: user.id,
        action: 'SESSION_RESCHEDULED',
        entity: 'Session',
        entityId: id,
        before: {
            roomId: before.roomId,
            startsAt: before.startsAt,
            endsAt: before.endsAt,
            status: before.status,
        },
        after: {
            roomId: updated.roomId,
            startsAt: updated.startsAt,
            endsAt: updated.endsAt,
            status: updated.status,
            cancelReason: updated.cancelReason,
        },
        ipAddress,
    });

    const dateLabel = formatCairoDate(updated.startsAt);
    const timeLabel = formatCairoTime(updated.startsAt);
    const details = `تم تعديل موعد حصة ${updated.group.course.subject} إلى يوم ${dateLabel} الساعة ${timeLabel} (${updated.room.name})`;

    const versionSuffix = updated.updatedAt ? `:${updated.updatedAt.toISOString()}` : '';
    const { notifiedCount } = await notifyGroupParentsSessionChange({
        groupId: updated.groupId,
        groupName: updated.group.name,
        details,
        eventKeyPrefix: `session:${updated.id}:reschedule:${updated.startsAt.toISOString()}${versionSuffix}`,
    });

    return {
        ...serializeSession(updated),
        notifiedCount,
    };
}
