// Member 4 (Mazen) — Attendance & QR Scan Engine (FR-ATT-01..08, AC-01, AC-02)
import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import {
    CAIRO_TIMEZONE,
    cairoDateEndUtc,
    cairoDateStartUtc,
    formatCairoTime,
} from '../utils/dateTime.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';
import { enqueueNotification } from './notifications.service.js';
import { getStudentSubscriptionStatus } from './payments.service.js';
import { getSettings } from './settings.service.js';

const SCAN_WINDOW_BEFORE_MS = 60 * 60 * 1000;
const NOTIFICATION_MAX_ATTEMPTS = 2;
const TRANSIENT_NOTIFICATION_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

const SESSION_SCAN_SELECT = {
    id: true,
    groupId: true,
    date: true,
    startsAt: true,
    endsAt: true,
    status: true,
    group: {
        select: {
            id: true,
            name: true,
            courseId: true,
            course: {
                select: {
                    id: true,
                    subject: true,
                    instructor: {
                        select: {
                            user: { select: { name: true } },
                        },
                    },
                },
            },
        },
    },
    room: {
        select: {
            id: true,
            name: true,
            branch: { select: { id: true, name: true } },
        },
    },
};

const SESSION_LIST_SELECT = {
    ...SESSION_SCAN_SELECT,
    _count: { select: { attendances: true } },
};

const ATTENDANCE_SAFE_SELECT = {
    id: true,
    sessionId: true,
    studentId: true,
    status: true,
    scannedAt: true,
    isManual: true,
    manualReason: true,
    recordedById: true,
};

function cairoYmd(date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TIMEZONE }).format(new Date(date));
}

function sessionCard(session) {
    return {
        id: session.id,
        date: session.date,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        status: session.status,
        group: {
            id: session.group.id,
            name: session.group.name,
        },
        course: {
            id: session.group.course.id,
            subject: session.group.course.subject,
            instructorName: session.group.course.instructor?.user?.name ?? null,
        },
        room: {
            id: session.room.id,
            name: session.room.name,
        },
        branch: {
            id: session.room.branch.id,
            name: session.room.branch.name,
        },
    };
}

function studentCard(student) {
    return {
        id: student.id,
        name: student.name,
        photoUrl: student.photoUrl,
        academicYear: student.academicYear,
    };
}

function attendanceCard(attendance) {
    return {
        id: attendance.id,
        sessionId: attendance.sessionId,
        studentId: attendance.studentId,
        status: attendance.status,
        scannedAt: attendance.scannedAt,
        isManual: attendance.isManual,
        manualReason: attendance.manualReason ?? null,
        recordedById: attendance.recordedById ?? null,
    };
}

function assertBranchAccess(branchId, branchScope) {
    if (branchScope === null) return;

    if (!Array.isArray(branchScope) || !branchScope.includes(branchId)) {
        throw new ApiError(403, 'لا يمكنك الوصول لبيانات هذا الفرع', 'BRANCH_FORBIDDEN');
    }
}

function branchRoomFilter(branchScope) {
    if (branchScope === null) return {};

    return {
        room: {
            branchId: {
                in: Array.isArray(branchScope) ? branchScope : [],
            },
        },
    };
}

function assertSessionStatus(status) {
    if (status === 'CANCELLED') {
        throw new ApiError(409, 'هذه الحصة ملغاة ولا يمكن تسجيل الحضور بها', 'SESSION_CANCELLED');
    }

    if (status === 'CLOSED') {
        throw new ApiError(409, 'هذه الحصة مغلقة ولا يمكن تسجيل الحضور بها', 'SESSION_CLOSED');
    }
}

function assertSessionBranchAccess(session, branchScope) {
    if (branchScope === null) return;

    if (!Array.isArray(branchScope) || !branchScope.includes(session.room.branch.id)) {
        throw new ApiError(404, 'الحصة غير موجودة', 'SESSION_NOT_FOUND');
    }
}

function enrollmentWhere(studentId, session) {
    const sessionDate = cairoYmd(session.startsAt);

    return {
        studentId,
        groupId: session.groupId,
        status: 'ACTIVE',
        startDate: { lte: cairoDateEndUtc(sessionDate) },
        OR: [{ endDate: null }, { endDate: { gte: cairoDateStartUtc(sessionDate) } }],
    };
}

function isTransientNotificationError(error) {
    return Boolean(error?.code && TRANSIENT_NOTIFICATION_CODES.has(error.code));
}

function logBestEffortFailure(scope, fields, error) {
    console.error(
        JSON.stringify({
            level: 'error',
            scope,
            ...fields,
            errorName: error?.name || 'Error',
            prismaCode: error?.code || null,
        }),
    );
}

async function getSubscriptionStatusBestEffort(studentId, courseId) {
    try {
        return await getStudentSubscriptionStatus(studentId, courseId);
    } catch (error) {
        logBestEffortFailure('SUBSCRIPTION_STATUS_FAILED', { studentId, courseId }, error);
        return null;
    }
}

async function notifyArrivalBestEffort({ session, student, scannedAt }) {
    const courseName = session.group.course.subject;
    const time = formatCairoTime(scannedAt);
    const variables = {
        studentName: student.name,
        courseName,
        time,
    };
    const fallbackBody =
        `ولي أمر الطالب ${student.name}، نحيطكم علماً بحضور نجلكم حصة ${courseName} ` +
        `اليوم الساعة ${time} في سنتر شاهين.`;

    for (let attempt = 1; attempt <= NOTIFICATION_MAX_ATTEMPTS; attempt += 1) {
        try {
            await enqueueNotification({
                studentId: student.id,
                recipientPhone: student.parentPhone,
                type: 'ARRIVAL',
                templateCode: 'ARRIVAL_AR',
                variables,
                fallbackBody,
                idempotencyKey: `arrival:${session.id}:${student.id}`,
            });
            return;
        } catch (error) {
            const shouldRetry = isTransientNotificationError(error);
            if (!shouldRetry || attempt === NOTIFICATION_MAX_ATTEMPTS) {
                logBestEffortFailure(
                    'ARRIVAL_NOTIFICATION_FAILED',
                    { sessionId: session.id, studentId: student.id, attempt },
                    error,
                );
                return;
            }
        }
    }
}

function scheduleArrivalNotification({ session, student, scannedAt }) {
    setTimeout(() => {
        notifyArrivalBestEffort({ session, student, scannedAt }).catch((error) => {
            logBestEffortFailure(
                'ARRIVAL_NOTIFICATION_DISPATCH_FAILED',
                { sessionId: session.id, studentId: student.id },
                error,
            );
        });
    }, 0);
}

/**
 * Reception read model for the M4 screen. This is intentionally narrow and
 * does not replace M2's general sessions API.
 */
export async function getReceptionSessions(query, branchScope) {
    const { page, limit, skip } = parsePagination(query);
    const date = query.date || cairoYmd(new Date());
    const dayStart = cairoDateStartUtc(date);
    const dayEnd = cairoDateEndUtc(date);

    if (!dayStart || !dayEnd) {
        throw new ApiError(400, 'تاريخ غير صالح', 'VALIDATION_ERROR');
    }

    const and = [];
    if (branchScope !== null) {
        and.push(branchRoomFilter(branchScope));
    }

    const search = String(query.search || '').trim();
    if (search) {
        and.push({
            OR: [
                { group: { name: { contains: search, mode: 'insensitive' } } },
                { group: { course: { subject: { contains: search, mode: 'insensitive' } } } },
                { room: { name: { contains: search, mode: 'insensitive' } } },
                {
                    group: {
                        course: {
                            instructor: {
                                user: { name: { contains: search, mode: 'insensitive' } },
                            },
                        },
                    },
                },
            ],
        });
    }

    const where = {
        startsAt: { gte: dayStart, lte: dayEnd },
        ...(and.length > 0 ? { AND: and } : {}),
    };

    const [total, sessions] = await Promise.all([
        prisma.session.count({ where }),
        prisma.session.findMany({
            where,
            orderBy: { startsAt: 'asc' },
            skip,
            take: limit,
            select: SESSION_LIST_SELECT,
        }),
    ]);

    return {
        items: sessions.map((session) => ({
            ...sessionCard(session),
            attendanceCount: session._count?.attendances ?? 0,
        })),
        meta: buildPaginationMeta(page, limit, total),
    };
}

/**
 * QR scan engine. The session row is locked inside an interactive transaction
 * so concurrent scans for the same session serialize; the unique constraint is
 * still the final duplicate protection.
 */
export async function scanQr({ sessionId, qrToken }, user, branchScope) {
    const now = new Date();

    const student = await prisma.student.findFirst({
        where: { qrToken, deletedAt: null },
        select: {
            id: true,
            name: true,
            photoUrl: true,
            academicYear: true,
            parentPhone: true,
            branchId: true,
        },
    });

    if (!student) {
        throw new ApiError(404, 'كارت الطالب غير صالح أو الطالب غير موجود', 'INVALID_QR');
    }

    assertBranchAccess(student.branchId, branchScope);

    const session = await prisma.session.findFirst({
        where: {
            id: sessionId,
            ...branchRoomFilter(branchScope),
        },
        select: SESSION_SCAN_SELECT,
    });

    if (!session) {
        throw new ApiError(404, 'الحصة غير موجودة', 'SESSION_NOT_FOUND');
    }

    assertSessionStatus(session.status);

    const enrollment = await prisma.enrollment.findFirst({
        where: enrollmentWhere(student.id, session),
        select: { id: true },
    });

    if (!enrollment) {
        throw new ApiError(409, 'الطالب غير مسجل في مجموعة هذه الحصة', 'STUDENT_NOT_ENROLLED');
    }

    const scanOpensAt = new Date(session.startsAt.getTime() - SCAN_WINDOW_BEFORE_MS);
    if (now < scanOpensAt) {
        throw new ApiError(409, 'لم يبدأ وقت تسجيل الحضور لهذه الحصة بعد', 'SCAN_TOO_EARLY', {
            opensAt: scanOpensAt,
        });
    }

    if (now > session.endsAt) {
        throw new ApiError(409, 'انتهى وقت تسجيل الحضور لهذه الحصة', 'SCAN_WINDOW_CLOSED', {
            endedAt: session.endsAt,
        });
    }

    const settings = await getSettings();
    const configuredThreshold = Number(settings.late_threshold_minutes);
    const lateThresholdMinutes = Number.isFinite(configuredThreshold) ? configuredThreshold : 10;

    let sessionForResponse = session;
    let attendance;
    try {
        attendance = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Session" WHERE id = ${sessionId} FOR UPDATE`;

            const lockedSession = await tx.session.findUnique({
                where: { id: sessionId },
                select: SESSION_SCAN_SELECT,
            });

            if (!lockedSession) {
                throw new ApiError(404, 'الحصة غير موجودة', 'SESSION_NOT_FOUND');
            }

            assertSessionBranchAccess(lockedSession, branchScope);
            assertSessionStatus(lockedSession.status);

            const lockedEnrollment = await tx.enrollment.findFirst({
                where: enrollmentWhere(student.id, lockedSession),
                select: { id: true },
            });

            if (!lockedEnrollment) {
                throw new ApiError(
                    409,
                    'الطالب غير مسجل في مجموعة هذه الحصة',
                    'STUDENT_NOT_ENROLLED',
                );
            }

            const lockedScanOpensAt = new Date(
                lockedSession.startsAt.getTime() - SCAN_WINDOW_BEFORE_MS,
            );
            if (now < lockedScanOpensAt) {
                throw new ApiError(
                    409,
                    'لم يبدأ وقت تسجيل الحضور لهذه الحصة بعد',
                    'SCAN_TOO_EARLY',
                    { opensAt: lockedScanOpensAt },
                );
            }

            if (now > lockedSession.endsAt) {
                throw new ApiError(409, 'انتهى وقت تسجيل الحضور لهذه الحصة', 'SCAN_WINDOW_CLOSED', {
                    endedAt: lockedSession.endsAt,
                });
            }

            const lockedLateAfter = new Date(
                lockedSession.startsAt.getTime() + lateThresholdMinutes * 60 * 1000,
            );
            const lockedStatus = now.getTime() <= lockedLateAfter.getTime() ? 'PRESENT' : 'LATE';

            sessionForResponse = lockedSession;

            return tx.attendance.create({
                data: {
                    sessionId,
                    studentId: student.id,
                    status: lockedStatus,
                    scannedAt: now,
                    isManual: false,
                    recordedById: user.id,
                },
                select: ATTENDANCE_SAFE_SELECT,
            });
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            const existing = await prisma.attendance.findUnique({
                where: {
                    sessionId_studentId: {
                        sessionId,
                        studentId: student.id,
                    },
                },
                select: ATTENDANCE_SAFE_SELECT,
            });

            throw new ApiError(
                409,
                'تم تسجيل حضور هذا الطالب بالفعل لهذه الحصة',
                'DUPLICATE_SCAN',
                {
                    student: studentCard(student),
                    session: sessionCard(sessionForResponse),
                    attendance: existing ? attendanceCard(existing) : null,
                },
            );
        }

        throw error;
    }

    const subscriptionStatus = await getSubscriptionStatusBestEffort(
        student.id,
        sessionForResponse.group.courseId,
    );

    scheduleArrivalNotification({ session: sessionForResponse, student, scannedAt: now });

    return {
        student: studentCard(student),
        session: sessionCard(sessionForResponse),
        attendance: attendanceCard(attendance),
        subscriptionStatus,
    };
}
