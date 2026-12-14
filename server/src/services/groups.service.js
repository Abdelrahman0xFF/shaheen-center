import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { applyAccessFilter, assertBranchAccess } from '../utils/branchAccess.js';
import { CAIRO_TIMEZONE } from '../utils/dateTime.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';
import { getSettings } from './settings.service.js';

export const DAY_NAMES_AR = Object.freeze({
    0: 'الأحد',
    1: 'الاثنين',
    2: 'الثلاثاء',
    3: 'الأربعاء',
    4: 'الخميس',
    5: 'الجمعة',
    6: 'السبت',
});

const CAIRO_PARTS_FORMATTER = new Intl.DateTimeFormat('en-US', {
    timeZone: CAIRO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
});

const MAX_GENERATION_DAYS = 366;

const GROUP_INCLUDE = {
    course: {
        select: {
            id: true,
            subject: true,
            academicYear: true,
            fee: true,
            instructorId: true,
            isActive: true,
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
    room: {
        select: {
            id: true,
            name: true,
            capacity: true,
            branchId: true,
            isActive: true,
            branch: { select: { id: true, name: true, isActive: true } },
        },
    },
    academicTerm: {
        select: { id: true, name: true, year: true, startDate: true, endDate: true },
    },
    _count: {
        select: {
            enrollments: { where: { status: 'ACTIVE', student: { deletedAt: null } } },
            sessions: true,
        },
    },
};

const NOT_FOUND = () => new ApiError(404, 'المجموعة غير موجودة', 'RECORD_NOT_FOUND');

/**
 * Strictly parses a boolean-ish filter value.
 * `Boolean('false') === true`, so raw coercion silently inverts an `isActive`
 * filter whenever a caller reaches the service without the Zod query validator
 * (services are also consumed directly by tests, scripts and other services).
 */
function parseBooleanFlag(value) {
    if (typeof value === 'boolean') return value;
    return value === 1 || value === '1' || value === 'true';
}

export function timeToMinutes(hhmm) {
    const [hours, minutes] = String(hhmm).split(':').map(Number);
    return hours * 60 + minutes;
}

function getCairoParts(date) {
    const parts = CAIRO_PARTS_FORMATTER.formatToParts(new Date(date));
    const map = {};
    for (const part of parts) {
        if (part.type !== 'literal') map[part.type] = part.value;
    }
    return {
        year: Number(map.year),
        month: Number(map.month),
        day: Number(map.day),
        hour: Number(map.hour) % 24,
        minute: Number(map.minute),
        second: Number(map.second),
    };
}

function cairoOffsetMs(utcMs) {
    const p = getCairoParts(utcMs);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Converts a local `Africa/Cairo` calendar date (`YYYY-MM-DD`) and `HH:MM` time
 * into the exact UTC `Date` instant (NFR-DAT-02).
 */
export function cairoDateTimeToUtc(dateStr, timeStr) {
    const [year, month, day] = String(dateStr).split('-').map(Number);
    const [hour, minute] = String(timeStr).split(':').map(Number);

    const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
    let offset = cairoOffsetMs(localAsUtc);
    // Re-evaluate once to handle DST transition hours cleanly.
    offset = cairoOffsetMs(localAsUtc - offset);

    return new Date(localAsUtc - offset);
}

/**
 * Returns `YYYY-MM-DD` in `Africa/Cairo` for a UTC Date.
 */
export function getCairoDateString(date) {
    const p = getCairoParts(date);
    return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * Returns `HH:MM` in `Africa/Cairo` for a UTC Date.
 */
export function getCairoTimeString(date) {
    const p = getCairoParts(date);
    return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export function cairoTodayDateString() {
    return getCairoDateString(new Date());
}

/**
 * Converts `YYYY-MM-DD` to UTC midnight (`@db.Date` representation).
 */
export function utcCalendarDate(dateStr) {
    const [year, month, day] = String(dateStr).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
}

export function getDayOfWeekFromDateString(dateStr) {
    return utcCalendarDate(dateStr).getUTCDay();
}

function formatDateYmdFromUtc(date) {
    const d = new Date(date);
    return [
        d.getUTCFullYear(),
        String(d.getUTCMonth() + 1).padStart(2, '0'),
        String(d.getUTCDate()).padStart(2, '0'),
    ].join('-');
}

function serializeGroup(group) {
    if (!group) return null;
    return {
        ...group,
        course: group.course
            ? {
                  ...group.course,
                  fee: group.course.fee?.toString?.() ?? String(group.course.fee ?? '0'),
              }
            : null,
    };
}

/**
 * Detects schedule conflicts for a group template (FR-ORG-05, AC-04).
 *
 * Two sources are checked:
 *  1. Other active group templates sharing the same room OR instructor on a
 *     common weekday with an overlapping interval. Templates are recurring, so
 *     they are scoped to the same `academicTermId` (including the "no term"
 *     bucket, i.e. `null`): groups in different terms never coexist.
 *  2. Already-generated sessions (SCHEDULED / RESCHEDULED) from today onwards
 *     that fall on one of the requested weekdays and overlap in the same room or
 *     with the same instructor. This closes the gap where a session that was
 *     individually rescheduled into a slot was invisible to group creation.
 *     A real session always blocks, regardless of its group's `academicTermId`:
 *     it occupies the room on a concrete date.
 *
 * Back-to-back intervals (e.g. 16:00–18:00 and 18:00–20:00) do NOT conflict.
 * Throws 409 `SCHEDULE_CONFLICT` with structured details when any conflict exists.
 */
export async function detectScheduleConflict({
    roomId,
    instructorId,
    daysOfWeek,
    startTime,
    endTime,
    academicTermId = null,
    excludeGroupId = null,
    checkRoom = true,
    checkInstructor = true,
}) {
    const startMin = timeToMinutes(startTime);
    const endMin = timeToMinutes(endTime);
    if (startMin >= endMin) {
        throw new ApiError(400, 'وقت البداية يجب أن يسبق وقت النهاية', 'VALIDATION_ERROR');
    }

    const orConditions = [];
    if (checkRoom && roomId) orConditions.push({ roomId });
    if (checkInstructor && instructorId) orConditions.push({ course: { instructorId } });
    if (orConditions.length === 0) return [];

    const sessionOr = [];
    if (checkRoom && roomId) sessionOr.push({ roomId });
    if (checkInstructor && instructorId) sessionOr.push({ group: { course: { instructorId } } });

    const where = {
        isActive: true,
        daysOfWeek: { hasSome: daysOfWeek },
        OR: orConditions,
    };
    if (academicTermId) {
        where.academicTermId = academicTermId;
    }
    if (excludeGroupId) {
        where.id = { not: excludeGroupId };
    }

    // Only future/current sessions can collide with a new recurring template.
    // Weekday and Cairo time-of-day are evaluated in JS below because they are
    // timezone-derived and cannot be expressed as an indexed Prisma predicate.
    const sessionWhere = {
        status: { in: ['SCHEDULED', 'RESCHEDULED'] },
        date: { gte: utcCalendarDate(cairoTodayDateString()) },
        OR: sessionOr,
    };
    if (excludeGroupId) {
        sessionWhere.groupId = { not: excludeGroupId };
    }

    const [candidates, candidateSessions] = await Promise.all([
        prisma.group.findMany({
            where,
            include: {
                room: {
                    select: {
                        id: true,
                        name: true,
                        branch: { select: { id: true, name: true } },
                    },
                },
                course: {
                    select: {
                        id: true,
                        subject: true,
                        instructorId: true,
                        instructor: {
                            select: {
                                id: true,
                                user: { select: { name: true } },
                            },
                        },
                    },
                },
            },
        }),
        sessionOr.length === 0
            ? Promise.resolve([])
            : prisma.session.findMany({
                  where: sessionWhere,
                  include: {
                      room: {
                          select: {
                              id: true,
                              name: true,
                              branch: { select: { name: true } },
                          },
                      },
                      group: {
                          select: {
                              id: true,
                              name: true,
                              academicTermId: true,
                              course: {
                                  select: {
                                      instructorId: true,
                                      instructor: {
                                          select: {
                                              user: { select: { name: true } },
                                          },
                                      },
                                  },
                              },
                          },
                      },
                  },
              }),
    ]);

    const conflicts = [];

    for (const candidate of candidates) {
        const sharedDays = candidate.daysOfWeek.filter((d) => daysOfWeek.includes(d));
        if (sharedDays.length === 0) continue;

        const candStart = timeToMinutes(candidate.startTime);
        const candEnd = timeToMinutes(candidate.endTime);

        if (!(startMin < candEnd && candStart < endMin)) continue;

        const roomConflict = checkRoom && candidate.roomId === roomId;
        const instructorConflict =
            checkInstructor &&
            Boolean(instructorId) &&
            candidate.course?.instructorId === instructorId;

        if (!roomConflict && !instructorConflict) continue;

        let type = 'ROOM';
        if (roomConflict && instructorConflict) type = 'ROOM_AND_INSTRUCTOR';
        else if (instructorConflict) type = 'INSTRUCTOR';

        conflicts.push({
            type,
            groupId: candidate.id,
            groupName: candidate.name,
            roomId: candidate.roomId,
            roomName: candidate.room?.name || '',
            branchName: candidate.room?.branch?.name || '',
            instructorId: candidate.course?.instructorId || '',
            instructorName: candidate.course?.instructor?.user?.name || '',
            sharedDays,
            sharedDayLabels: sharedDays.map((d) => DAY_NAMES_AR[d] || String(d)),
            startTime: candidate.startTime,
            endTime: candidate.endTime,
        });
    }

    for (const session of candidateSessions) {
        // A concrete session occupies the room on a real date, so it always
        // blocks - unlike templates, it is not scoped by academic term.
        const sessionDay = new Date(session.date).getUTCDay();
        if (!daysOfWeek.includes(sessionDay)) continue;

        const sessionStart = getCairoTimeString(session.startsAt);
        const sessionEnd = getCairoTimeString(session.endsAt);
        const sessionStartMin = timeToMinutes(sessionStart);
        const sessionEndMin = timeToMinutes(sessionEnd);
        if (!(startMin < sessionEndMin && sessionStartMin < endMin)) continue;

        const roomConflict = checkRoom && session.roomId === roomId;
        const instructorConflict =
            checkInstructor &&
            Boolean(instructorId) &&
            session.group?.course?.instructorId === instructorId;

        if (!roomConflict && !instructorConflict) continue;

        let type = 'ROOM';
        if (roomConflict && instructorConflict) type = 'ROOM_AND_INSTRUCTOR';
        else if (instructorConflict) type = 'INSTRUCTOR';

        conflicts.push({
            source: 'SESSION',
            type,
            sessionId: session.id,
            sessionDate: formatDateYmdFromUtc(session.date),
            groupId: session.groupId ?? session.group?.id ?? null,
            groupName: session.group?.name || '',
            roomId: session.roomId,
            roomName: session.room?.name || '',
            branchName: session.room?.branch?.name || '',
            instructorId: session.group?.course?.instructorId || '',
            instructorName: session.group?.course?.instructor?.user?.name || '',
            sharedDays: [sessionDay],
            sharedDayLabels: [DAY_NAMES_AR[sessionDay] || String(sessionDay)],
            startTime: sessionStart,
            endTime: sessionEnd,
        });
    }

    if (conflicts.length > 0) {
        const first = conflicts[0];
        const daysLabel = first.sharedDayLabels.join('، ');
        let prefix = 'تعارض في القاعة';
        if (first.type === 'INSTRUCTOR') prefix = 'تعارض في جدول المدرس';
        else if (first.type === 'ROOM_AND_INSTRUCTOR') prefix = 'تعارض في القاعة وجدول المدرس';

        const message =
            first.source === 'SESSION'
                ? `${prefix}: توجد حصة لمجموعة "${first.groupName}" يوم ${daysLabel} من ${first.startTime} إلى ${first.endTime}`
                : `${prefix}: المجموعة "${first.groupName}" مجدولة يوم ${daysLabel} من ${first.startTime} إلى ${first.endTime}`;
        throw new ApiError(409, message, 'SCHEDULE_CONFLICT', { conflicts });
    }

    return [];
}

export async function listGroups(user, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const search = String(query.search || '').trim();

    let where = {};
    const andFilters = [];

    if (query.isActive !== undefined) where.isActive = parseBooleanFlag(query.isActive);
    if (query.roomId) where.roomId = query.roomId;
    if (query.courseId) where.courseId = query.courseId;
    if (query.academicTermId) where.academicTermId = query.academicTermId;
    if (query.branchId) andFilters.push({ room: { branchId: query.branchId } });
    if (query.instructorId) andFilters.push({ course: { instructorId: query.instructorId } });
    if (search) {
        andFilters.push({
            OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { course: { subject: { contains: search, mode: 'insensitive' } } },
                {
                    course: {
                        instructor: { user: { name: { contains: search, mode: 'insensitive' } } },
                    },
                },
                { room: { name: { contains: search, mode: 'insensitive' } } },
            ],
        });
    }

    if (andFilters.length > 0) {
        where.AND = andFilters;
    }

    where = applyAccessFilter(user, where, 'Group');

    const [total, items] = await Promise.all([
        prisma.group.count({ where }),
        prisma.group.findMany({
            where,
            include: GROUP_INCLUDE,
            orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
            skip,
            take: limit,
        }),
    ]);

    return {
        items: items.map(serializeGroup),
        meta: buildPaginationMeta(page, limit, total),
    };
}

async function loadValidatedRoomAndCourse({ roomId, courseId, academicTermId }) {
    const [room, course, term] = await Promise.all([
        prisma.room.findUnique({
            where: { id: roomId },
            include: { branch: { select: { id: true, name: true, isActive: true } } },
        }),
        prisma.course.findUnique({
            where: { id: courseId },
            include: {
                instructor: {
                    select: {
                        id: true,
                        isActive: true,
                        user: { select: { id: true, name: true, isActive: true } },
                    },
                },
            },
        }),
        academicTermId
            ? prisma.academicTerm.findUnique({
                  where: { id: academicTermId },
                  select: { id: true, name: true, isActive: true },
              })
            : Promise.resolve(null),
    ]);

    if (!room) throw new ApiError(404, 'القاعة غير موجودة', 'ROOM_NOT_FOUND');
    if (!room.isActive || !room.branch?.isActive) {
        throw new ApiError(400, 'القاعة أو الفرع غير نشط', 'ROOM_INACTIVE');
    }

    if (!course) throw new ApiError(404, 'المادة الدراسية غير موجودة', 'COURSE_NOT_FOUND');
    if (!course.isActive || !course.instructor?.isActive || !course.instructor?.user?.isActive) {
        throw new ApiError(400, 'المادة أو المدرس غير نشط', 'COURSE_INACTIVE');
    }

    if (academicTermId && !term) {
        throw new ApiError(404, 'الفصل الدراسي غير موجود', 'TERM_NOT_FOUND');
    }
    if (term && term.isActive === false) {
        throw new ApiError(400, 'الفصل الدراسي غير نشط', 'TERM_INACTIVE');
    }

    return { room, course, term };
}

async function getWorkingDaysSet() {
    if (typeof prisma.setting?.findMany !== 'function') return null;
    try {
        const settings = await getSettings();
        if (Array.isArray(settings?.working_days) && settings.working_days.length > 0) {
            return new Set(settings.working_days);
        }
    } catch {
        // Fallback when settings table is mocked/unavailable in unit tests
    }
    return null;
}

async function assertWorkingDays(daysOfWeek) {
    if (!Array.isArray(daysOfWeek) || daysOfWeek.length === 0) return;
    const workingDays = await getWorkingDaysSet();
    if (!workingDays) return;

    const blockedDays = daysOfWeek.filter((d) => !workingDays.has(d));
    if (blockedDays.length > 0) {
        const labels = blockedDays.map((d) => DAY_NAMES_AR[d] ?? String(d)).join('، ');
        throw new ApiError(
            400,
            `لا يمكن جدولة مجموعة في أيام إجازة السنتر (${labels})`,
            'NON_WORKING_DAY',
            { blockedDays },
        );
    }
}

export async function createGroup(user, data, { ipAddress = null } = {}) {
    const { room, course } = await loadValidatedRoomAndCourse({
        roomId: data.roomId,
        courseId: data.courseId,
        academicTermId: data.academicTermId || null,
    });

    assertBranchAccess(user, room.branchId);

    if (typeof room.capacity === 'number' && data.capacity > room.capacity) {
        throw new ApiError(
            400,
            `سعة المجموعة (${data.capacity}) تتجاوز سعة القاعة (${room.capacity})`,
            'CAPACITY_EXCEEDS_ROOM',
        );
    }

    const isActive = data.isActive ?? true;
    if (isActive) {
        await assertWorkingDays(data.daysOfWeek);
        await detectScheduleConflict({
            roomId: room.id,
            instructorId: course.instructorId,
            daysOfWeek: data.daysOfWeek,
            startTime: data.startTime,
            endTime: data.endTime,
            academicTermId: data.academicTermId || null,
        });
    }

    const created = await prisma.group.create({
        data: {
            courseId: course.id,
            roomId: room.id,
            academicTermId: data.academicTermId || null,
            name: data.name.trim(),
            daysOfWeek: data.daysOfWeek,
            startTime: data.startTime,
            endTime: data.endTime,
            capacity: data.capacity,
            isActive,
        },
        include: GROUP_INCLUDE,
    });

    const serialized = serializeGroup(created);

    await logAudit({
        userId: user.id,
        action: 'GROUP_CREATED',
        entity: 'Group',
        entityId: created.id,
        after: serialized,
        ipAddress,
    });

    return serialized;
}

export async function updateGroup(user, id, data, { ipAddress = null } = {}) {
    const before = await prisma.group.findUnique({
        where: { id },
        include: GROUP_INCLUDE,
    });
    if (!before) throw NOT_FOUND();

    assertBranchAccess(user, before.room.branchId);

    const nextRoomId = data.roomId ?? before.roomId;
    const nextCourseId = data.courseId ?? before.courseId;
    const nextTermId =
        data.academicTermId !== undefined ? data.academicTermId : before.academicTermId;
    const nextDays = data.daysOfWeek ?? before.daysOfWeek;
    const nextStart = data.startTime ?? before.startTime;
    const nextEnd = data.endTime ?? before.endTime;
    const nextIsActive = data.isActive !== undefined ? Boolean(data.isActive) : before.isActive;

    if (timeToMinutes(nextStart) >= timeToMinutes(nextEnd)) {
        throw new ApiError(400, 'وقت البداية يجب أن يسبق وقت النهاية', 'VALIDATION_ERROR');
    }

    const activeEnrollments = before._count?.enrollments ?? 0;
    if (data.capacity !== undefined && data.capacity < activeEnrollments) {
        throw new ApiError(
            409,
            `لا يمكن تقليل السعة عن عدد الطلاب المسكنين حالياً (${activeEnrollments})`,
            'CAPACITY_BELOW_ENROLLED',
        );
    }

    let targetInstructorId = before.course.instructorId;
    let targetRoomCapacity = before.room?.capacity;

    if (
        nextRoomId !== before.roomId ||
        nextCourseId !== before.courseId ||
        data.academicTermId ||
        (nextIsActive && !before.isActive)
    ) {
        const { room, course } = await loadValidatedRoomAndCourse({
            roomId: nextRoomId,
            courseId: nextCourseId,
            academicTermId: nextTermId || null,
        });
        assertBranchAccess(user, room.branchId);
        targetInstructorId = course.instructorId;
        targetRoomCapacity = room.capacity;
    }

    const nextCapacity = data.capacity !== undefined ? data.capacity : before.capacity;
    if (typeof targetRoomCapacity === 'number' && nextCapacity > targetRoomCapacity) {
        throw new ApiError(
            400,
            `سعة المجموعة (${nextCapacity}) تتجاوز سعة القاعة (${targetRoomCapacity})`,
            'CAPACITY_EXCEEDS_ROOM',
        );
    }

    if (nextIsActive && (data.daysOfWeek !== undefined || !before.isActive)) {
        await assertWorkingDays(nextDays);
    }

    if (nextIsActive) {
        await detectScheduleConflict({
            roomId: nextRoomId,
            instructorId: targetInstructorId,
            daysOfWeek: nextDays,
            startTime: nextStart,
            endTime: nextEnd,
            academicTermId: nextTermId || null,
            excludeGroupId: id,
        });
    }

    const updateData = {};
    if (data.courseId !== undefined) updateData.courseId = data.courseId;
    if (data.roomId !== undefined) updateData.roomId = data.roomId;
    if (data.academicTermId !== undefined) updateData.academicTermId = data.academicTermId;
    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.daysOfWeek !== undefined) updateData.daysOfWeek = data.daysOfWeek;
    if (data.startTime !== undefined) updateData.startTime = data.startTime;
    if (data.endTime !== undefined) updateData.endTime = data.endTime;
    if (data.capacity !== undefined) updateData.capacity = data.capacity;
    if (data.isActive !== undefined) updateData.isActive = nextIsActive;

    const isDeactivating = data.isActive === false && before.isActive;
    let updated;
    if (isDeactivating && typeof prisma.$transaction === 'function') {
        const now = new Date();
        updated = await prisma.$transaction(async (tx) => {
            const grp = await tx.group.update({
                where: { id },
                data: updateData,
                include: GROUP_INCLUDE,
            });
            if (typeof tx.enrollment?.updateMany === 'function') {
                await tx.enrollment.updateMany({
                    where: { groupId: id, status: 'ACTIVE' },
                    data: { status: 'ENDED', endedAt: now },
                });
            }
            if (typeof tx.session?.updateMany === 'function') {
                await tx.session.updateMany({
                    where: {
                        groupId: id,
                        status: { in: ['SCHEDULED', 'RESCHEDULED'] },
                        startsAt: { gt: now },
                    },
                    data: { status: 'CANCELLED' },
                });
            }
            return grp;
        });
    } else {
        updated = await prisma.group.update({
            where: { id },
            data: updateData,
            include: GROUP_INCLUDE,
        });
    }

    const serializedBefore = serializeGroup(before);
    const serializedAfter = serializeGroup(updated);

    await logAudit({
        userId: user.id,
        action: 'GROUP_UPDATED',
        entity: 'Group',
        entityId: id,
        before: serializedBefore,
        after: serializedAfter,
        ipAddress,
    });

    return serializedAfter;
}

/**
 * Generates Session rows for a Group across a date range or AcademicTerm,
 * automatically excluding Holiday dates and converting Africa/Cairo local
 * schedules into UTC `startsAt`/`endsAt` (FR-ORG-07).
 */
export async function generateSessions(user, groupId, data = {}, { ipAddress = null } = {}) {
    const group = await prisma.group.findUnique({
        where: { id: groupId },
        include: {
            room: {
                select: {
                    id: true,
                    branchId: true,
                    name: true,
                    isActive: true,
                    branch: { select: { isActive: true } },
                },
            },
            course: {
                select: {
                    id: true,
                    subject: true,
                    isActive: true,
                    instructorId: true,
                    instructor: {
                        select: { isActive: true, user: { select: { isActive: true } } },
                    },
                },
            },
            academicTerm: {
                select: { id: true, name: true, startDate: true, endDate: true, isActive: true },
            },
        },
    });
    if (!group) throw NOT_FOUND();

    assertBranchAccess(user, group.room.branchId);

    if (!group.isActive) {
        throw new ApiError(409, 'لا يمكن توليد حصص لمجموعة غير نشطة', 'GROUP_INACTIVE');
    }
    if (group.room.isActive === false || group.room.branch?.isActive === false) {
        throw new ApiError(409, 'القاعة أو الفرع غير نشط', 'ROOM_INACTIVE');
    }
    if (
        group.course?.isActive === false ||
        group.course?.instructor?.isActive === false ||
        group.course?.instructor?.user?.isActive === false
    ) {
        throw new ApiError(409, 'المادة أو المدرس غير نشط', 'COURSE_INACTIVE');
    }
    if (group.academicTerm && group.academicTerm.isActive === false && !data.academicTermId) {
        throw new ApiError(409, 'الفصل الدراسي للمجموعة غير نشط', 'TERM_INACTIVE');
    }

    let fromDateStr = data.fromDate || null;
    let toDateStr = data.toDate || null;

    if (!fromDateStr || !toDateStr) {
        let term = group.academicTerm;
        if (data.academicTermId) {
            term = await prisma.academicTerm.findUnique({
                where: { id: data.academicTermId },
                select: { id: true, name: true, startDate: true, endDate: true },
            });
            if (!term) {
                throw new ApiError(404, 'الفصل الدراسي غير موجود', 'TERM_NOT_FOUND');
            }
        }

        if (!term) {
            throw new ApiError(
                400,
                'يرجى تحديد نطاق التاريخ أو ربط المجموعة بفصل دراسي',
                'VALIDATION_ERROR',
            );
        }

        fromDateStr = getCairoDateString(term.startDate);
        toDateStr = getCairoDateString(term.endDate);
    }

    if (fromDateStr > toDateStr) {
        throw new ApiError(
            400,
            'تاريخ البداية يجب أن يسبق أو يساوي تاريخ النهاية',
            'VALIDATION_ERROR',
        );
    }

    const rangeStartUtc = utcCalendarDate(fromDateStr);
    const rangeEndUtc = utcCalendarDate(toDateStr);
    const totalDays =
        Math.round((rangeEndUtc.getTime() - rangeStartUtc.getTime()) / 86_400_000) + 1;

    if (totalDays > MAX_GENERATION_DAYS) {
        throw new ApiError(
            400,
            `الحد الأقصى لتوليد الحصص في المرة الواحدة هو ${MAX_GENERATION_DAYS} يوماً`,
            'RANGE_TOO_LARGE',
        );
    }

    const sessionConflictOr = [{ groupId: group.id }, { roomId: group.roomId }];
    if (group.course?.instructorId) {
        sessionConflictOr.push({ group: { course: { instructorId: group.course.instructorId } } });
    }

    const [holidays, relatedSessions] = await Promise.all([
        prisma.holiday.findMany({
            where: { date: { gte: rangeStartUtc, lte: rangeEndUtc } },
            select: { date: true, name: true },
        }),
        prisma.session.findMany({
            where: {
                date: { gte: rangeStartUtc, lte: rangeEndUtc },
                OR: sessionConflictOr,
            },
            select: {
                groupId: true,
                roomId: true,
                date: true,
                startsAt: true,
                endsAt: true,
                status: true,
            },
        }),
    ]);

    const holidayMap = new Map();
    for (const h of holidays) {
        const key = formatDateYmdFromUtc(h.date);
        if (!holidayMap.has(key)) holidayMap.set(key, h.name);
    }

    const existingSessions = relatedSessions.filter(
        (s) => s.groupId === undefined || s.groupId === group.id,
    );
    const otherActiveSessions = relatedSessions.filter(
        (s) =>
            s.groupId !== undefined &&
            s.groupId !== group.id &&
            (s.status === 'SCHEDULED' || s.status === 'RESCHEDULED'),
    );

    const existingKeys = new Set(
        existingSessions.map((s) => `${formatDateYmdFromUtc(s.date)}|${s.startsAt.toISOString()}`),
    );

    const workingDays = await getWorkingDaysSet();
    const sessionsToCreate = [];
    const skippedHolidays = [];
    let skippedExistingCount = 0;
    let skippedNonWorkingDaysCount = 0;
    const daySet = new Set(group.daysOfWeek);

    for (
        let cursorMs = rangeStartUtc.getTime();
        cursorMs <= rangeEndUtc.getTime();
        cursorMs += 86_400_000
    ) {
        const cursor = new Date(cursorMs);
        const dayOfWeek = cursor.getUTCDay();
        if (!daySet.has(dayOfWeek)) continue;
        if (workingDays && !workingDays.has(dayOfWeek)) {
            skippedNonWorkingDaysCount += 1;
            continue;
        }

        const dateStr = formatDateYmdFromUtc(cursor);
        if (holidayMap.has(dateStr)) {
            skippedHolidays.push({ date: dateStr, name: holidayMap.get(dateStr) });
            continue;
        }

        const startsAt = cairoDateTimeToUtc(dateStr, group.startTime);
        const endsAt = cairoDateTimeToUtc(dateStr, group.endTime);
        const key = `${dateStr}|${startsAt.toISOString()}`;

        if (existingKeys.has(key)) {
            skippedExistingCount += 1;
            continue;
        }

        const conflictingSession = otherActiveSessions.find(
            (s) => s.startsAt < endsAt && s.endsAt > startsAt,
        );
        if (conflictingSession) {
            throw new ApiError(
                409,
                `تعارض في جدول الحصص بتاريخ ${dateStr} مع حصة أخرى في نفس القاعة أو لنفس المدرس`,
                'SESSION_CONFLICT',
                { date: dateStr, conflictingGroupId: conflictingSession.groupId },
            );
        }

        sessionsToCreate.push({
            groupId: group.id,
            roomId: group.roomId,
            date: utcCalendarDate(dateStr),
            startsAt,
            endsAt,
            status: 'SCHEDULED',
        });
    }

    let createdCount = 0;
    if (sessionsToCreate.length > 0) {
        const result = await prisma.session.createMany({
            data: sessionsToCreate,
            skipDuplicates: true,
        });
        createdCount = result.count;
    }

    await logAudit({
        userId: user.id,
        action: 'SESSIONS_GENERATED',
        entity: 'Group',
        entityId: group.id,
        after: {
            fromDate: fromDateStr,
            toDate: toDateStr,
            createdCount,
            skippedExistingCount,
            skippedHolidaysCount: skippedHolidays.length,
        },
        ipAddress,
    });

    return {
        groupId: group.id,
        fromDate: fromDateStr,
        toDate: toDateStr,
        createdCount,
        skippedExistingCount,
        skippedHolidaysCount: skippedHolidays.length,
        skippedHolidays,
    };
}
