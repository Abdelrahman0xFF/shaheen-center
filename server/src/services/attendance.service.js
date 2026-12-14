// Member 4 (Mazen) — Attendance & QR Scan Engine (FR-ATT-01..08, AC-01, AC-02)
import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { applyAccessFilter } from '../utils/branchAccess.js';
import {
    CAIRO_TIMEZONE,
    cairoDateEndUtc,
    cairoDateStartUtc,
    formatCairoDate,
    formatCairoTime,
} from '../utils/dateTime.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';
import { enqueueNotification } from './notifications.service.js';
import { getStudentSubscriptionStatus } from './payments.service.js';
import { getSettings } from './settings.service.js';

const SCAN_WINDOW_BEFORE_MS = 60 * 60 * 1000;
const NOTIFICATION_MAX_ATTEMPTS = 2;
const TRANSIENT_NOTIFICATION_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);
const MANUAL_ATTENDANCE_ROLES = new Set(['ADMIN', 'BRANCH_MANAGER', 'SECRETARY']);
const CLOSE_SESSION_ROLES = new Set(['ADMIN', 'BRANCH_MANAGER', 'SECRETARY']);
const ATTENDANCE_SHEET_ROLES = new Set(['ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR']);
const STUDENT_SUMMARY_ROLES = new Set(['ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR']);

const SESSION_SCAN_SELECT = {
    id: true,
    groupId: true,
    date: true,
    startsAt: true,
    endsAt: true,
    status: true,
    absenceProcessedAt: true,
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
                            userId: true,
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

function cairoYearMonth(date) {
    return cairoYmd(date).slice(0, 7);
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

function studentSummaryCard(student) {
    return {
        id: student.id,
        name: student.name,
        academicYear: student.academicYear,
        branch: {
            id: student.branch.id,
            name: student.branch.name,
        },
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

function attendanceSheetRow(attendance) {
    return {
        id: attendance.id,
        status: attendance.status,
        scannedAt: attendance.scannedAt,
        isManual: attendance.isManual,
        manualReason: attendance.manualReason ?? null,
        recordedById: attendance.recordedById ?? null,
        student: studentCard(attendance.student),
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

function assertLockedSessionAccess(
    session,
    user,
    branchScope,
    { allowInstructorOwnership = false } = {},
) {
    if (allowInstructorOwnership && user?.role === 'INSTRUCTOR') {
        if (session.group.course.instructor?.userId !== user.id) {
            throw new ApiError(404, 'الحصة غير موجودة', 'SESSION_NOT_FOUND');
        }

        return;
    }

    assertSessionBranchAccess(session, branchScope);
}

function assertAttendanceWindow(now, session) {
    const opensAt = new Date(session.startsAt.getTime() - SCAN_WINDOW_BEFORE_MS);

    if (now < opensAt) {
        throw new ApiError(409, 'لم يبدأ وقت تسجيل الحضور لهذه الحصة بعد', 'SCAN_TOO_EARLY', {
            opensAt,
        });
    }

    if (now > session.endsAt) {
        throw new ApiError(409, 'انتهى وقت تسجيل الحضور لهذه الحصة', 'SCAN_WINDOW_CLOSED', {
            endedAt: session.endsAt,
        });
    }
}

function calculateAttendanceStatus(now, session, lateThresholdMinutes) {
    const lateAfter = new Date(session.startsAt.getTime() + lateThresholdMinutes * 60 * 1000);
    return now.getTime() <= lateAfter.getTime() ? 'PRESENT' : 'LATE';
}

async function getLateThresholdMinutes() {
    const settings = await getSettings();
    const configuredThreshold = Number(settings.late_threshold_minutes);
    return Number.isFinite(configuredThreshold) ? configuredThreshold : 10;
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

function activeSessionEnrollmentWhere(session) {
    const sessionDate = cairoYmd(session.startsAt);

    return {
        groupId: session.groupId,
        status: 'ACTIVE',
        startDate: { lte: cairoDateEndUtc(sessionDate) },
        OR: [{ endDate: null }, { endDate: { gte: cairoDateStartUtc(sessionDate) } }],
        student: { deletedAt: null },
    };
}

function summarizeAttendance(attendances) {
    const summary = { present: 0, late: 0, absent: 0, excused: 0 };

    for (const attendance of attendances) {
        if (attendance.status === 'PRESENT') summary.present += 1;
        else if (attendance.status === 'LATE') summary.late += 1;
        else if (attendance.status === 'ABSENT') summary.absent += 1;
        else if (attendance.status === 'EXCUSED') summary.excused += 1;
    }

    return summary;
}

async function recordAttendanceWithSessionLock({
    sessionId,
    student,
    user,
    branchScope,
    now,
    lateThresholdMinutes,
    isManual = false,
    manualReason = null,
    duplicateCode,
    ipAddress = null,
    allowInstructorOwnership = false,
}) {
    let sessionForResponse = null;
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

            assertLockedSessionAccess(lockedSession, user, branchScope, {
                allowInstructorOwnership,
            });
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

            assertAttendanceWindow(now, lockedSession);

            if (typeof tx.attendance?.findFirst === 'function') {
                const overlappingAttendance = await tx.attendance.findFirst({
                    where: {
                        studentId: student.id,
                        sessionId: { not: sessionId },
                        status: { in: ['PRESENT', 'LATE'] },
                        session: {
                            status: { not: 'CANCELLED' },
                            startsAt: { lt: lockedSession.endsAt },
                            endsAt: { gt: lockedSession.startsAt },
                        },
                    },
                    select: {
                        id: true,
                        status: true,
                        scannedAt: true,
                        session: {
                            select: {
                                id: true,
                                startsAt: true,
                                endsAt: true,
                                group: {
                                    select: {
                                        name: true,
                                        course: { select: { subject: true } },
                                    },
                                },
                            },
                        },
                    },
                });

                if (overlappingAttendance) {
                    const conflictGroup = overlappingAttendance.session?.group?.name || 'حصة أخرى';
                    throw new ApiError(
                        409,
                        `الطالب مسجل حضوره بالفعل في حصة أخرى في نفس التوقيت (${conflictGroup})`,
                        'STUDENT_TIME_CONFLICT',
                        {
                            student: studentCard(student),
                            conflictingSession: overlappingAttendance.session,
                            attendance: attendanceCard(overlappingAttendance),
                        },
                    );
                }
            }

            const status = calculateAttendanceStatus(now, lockedSession, lateThresholdMinutes);
            sessionForResponse = lockedSession;

            const created = await tx.attendance.create({
                data: {
                    sessionId,
                    studentId: student.id,
                    status,
                    scannedAt: now,
                    isManual,
                    ...(isManual ? { manualReason } : {}),
                    recordedById: user.id,
                },
                select: ATTENDANCE_SAFE_SELECT,
            });

            if (isManual) {
                await logAudit({
                    userId: user.id,
                    action: 'ATTENDANCE_MANUAL_RECORDED',
                    entity: 'Attendance',
                    entityId: created.id,
                    before: null,
                    after: {
                        sessionId,
                        studentId: student.id,
                        status,
                        isManual: true,
                        manualReason,
                        recordedById: user.id,
                        scannedAt: now.toISOString(),
                    },
                    ipAddress,
                    tx,
                });
            }

            return created;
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

            throw new ApiError(409, 'تم تسجيل حضور هذا الطالب بالفعل لهذه الحصة', duplicateCode, {
                student: studentCard(student),
                session: sessionCard(sessionForResponse),
                attendance: existing ? attendanceCard(existing) : null,
            });
        }

        throw error;
    }

    return { attendance, session: sessionForResponse };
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

async function notifyAbsenceBestEffort({ sessionId, courseName, sessionDate, student }) {
    const date = formatCairoDate(sessionDate);
    const fallbackBody =
        `ولي أمر الطالب ${student.name}، نحيطكم علماً بتغيب نجلكم عن حصة ${courseName} ` +
        `اليوم (${date}).`;

    for (let attempt = 1; attempt <= NOTIFICATION_MAX_ATTEMPTS; attempt += 1) {
        try {
            await enqueueNotification({
                studentId: student.id,
                recipientPhone: student.parentPhone,
                type: 'ABSENCE',
                templateCode: 'ABSENCE_AR',
                variables: {
                    studentName: student.name,
                    courseName,
                    date,
                },
                fallbackBody,
                idempotencyKey: `absence:${sessionId}:${student.id}`,
            });
            return;
        } catch (error) {
            const shouldRetry = isTransientNotificationError(error);
            if (!shouldRetry || attempt === NOTIFICATION_MAX_ATTEMPTS) {
                logBestEffortFailure(
                    'ABSENCE_NOTIFICATION_FAILED',
                    { sessionId, studentId: student.id, attempt },
                    error,
                );
                return;
            }
        }
    }
}

function scheduleAbsenceNotifications({ sessionId, courseName, sessionDate, absentees }) {
    if (absentees.length === 0) return;

    setTimeout(() => {
        (async () => {
            for (const student of absentees) {
                await notifyAbsenceBestEffort({
                    sessionId,
                    courseName,
                    sessionDate,
                    student,
                });
            }
        })().catch((error) => {
            logBestEffortFailure('ABSENCE_NOTIFICATION_DISPATCH_FAILED', { sessionId }, error);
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

    assertAttendanceWindow(now, session);

    const lateThresholdMinutes = await getLateThresholdMinutes();
    const { attendance, session: sessionForResponse } = await recordAttendanceWithSessionLock({
        sessionId,
        student,
        user,
        branchScope,
        now,
        lateThresholdMinutes,
        duplicateCode: 'DUPLICATE_SCAN',
    });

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

/**
 * Manual attendance for students who forgot their QR card (FR-ATT-06).
 * The manual reason is mandatory and the write is audited atomically.
 */
export async function markManualAttendance(
    { sessionId, studentId, reason },
    user,
    branchScope,
    { ipAddress = null } = {},
) {
    if (!user || !MANUAL_ATTENDANCE_ROLES.has(user.role)) {
        throw new ApiError(403, 'ليس لديك صلاحية تنفيذ هذا الإجراء', 'FORBIDDEN');
    }

    const manualReason = typeof reason === 'string' ? reason.trim() : '';
    if (!manualReason) {
        throw new ApiError(400, 'سبب التحضير اليدوي مطلوب', 'VALIDATION_ERROR');
    }

    if (manualReason.length > 500) {
        throw new ApiError(400, 'سبب التحضير اليدوي طويل جداً', 'VALIDATION_ERROR');
    }

    if (!sessionId || !studentId) {
        throw new ApiError(400, 'معرف الحصة والطالب مطلوبان', 'VALIDATION_ERROR');
    }

    if (
        (user.role === 'BRANCH_MANAGER' || user.role === 'SECRETARY') &&
        (!Array.isArray(branchScope) || branchScope.length === 0)
    ) {
        throw new ApiError(403, 'لم يتم تعيين فرع لهذا الحساب', 'NO_BRANCH_ASSIGNED');
    }

    const student = await prisma.student.findFirst({
        where: { id: studentId, deletedAt: null },
        select: {
            id: true,
            name: true,
            photoUrl: true,
            academicYear: true,
            branchId: true,
        },
    });

    if (!student) {
        throw new ApiError(404, 'الطالب غير موجود', 'STUDENT_NOT_FOUND');
    }

    // Explicit foreign target (studentId): existing but out-of-scope => 403 (docs/AUTHORIZATION.md).
    if (user.role === 'BRANCH_MANAGER' || user.role === 'SECRETARY') {
        assertBranchAccess(student.branchId, branchScope);
    } else if (user.role === 'INSTRUCTOR') {
        const ownedStudent = await prisma.student.findFirst({
            where: applyAccessFilter(user, { id: studentId, deletedAt: null }, 'Student'),
            select: { id: true },
        });
        if (!ownedStudent) {
            throw new ApiError(403, 'لا يمكنك الوصول إلى هذا الطالب', 'FORBIDDEN');
        }
    }

    const lateThresholdMinutes = await getLateThresholdMinutes();
    const { attendance, session } = await recordAttendanceWithSessionLock({
        sessionId,
        student,
        user,
        branchScope,
        now: new Date(),
        lateThresholdMinutes,
        isManual: true,
        manualReason,
        duplicateCode: 'DUPLICATE_ATTENDANCE',
        ipAddress,
        allowInstructorOwnership: true,
    });

    return {
        student: studentCard(student),
        session: sessionCard(session),
        attendance: attendanceCard(attendance),
    };
}

/**
 * Close a session and mark every still-absent active enrollee as ABSENT
 * (FR-ATT-07). The session row lock serializes closure with QR/manual writes;
 * `absenceProcessedAt` makes repeated closures idempotent.
 */
export async function closeSessionAttendance(
    sessionId,
    user,
    branchScope,
    { ipAddress = null } = {},
) {
    if (!user || !CLOSE_SESSION_ROLES.has(user.role)) {
        throw new ApiError(403, 'ليس لديك صلاحية تنفيذ هذا الإجراء', 'FORBIDDEN');
    }

    if (!sessionId) {
        throw new ApiError(400, 'معرف الحصة مطلوب', 'VALIDATION_ERROR');
    }

    const now = new Date();
    let createdAbsentees = [];
    let notificationContext = null;

    const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Session" WHERE id = ${sessionId} FOR UPDATE`;

        const lockedSession = await tx.session.findUnique({
            where: { id: sessionId },
            select: SESSION_SCAN_SELECT,
        });

        if (!lockedSession) {
            throw new ApiError(404, 'الحصة غير موجودة', 'SESSION_NOT_FOUND');
        }

        assertLockedSessionAccess(lockedSession, user, branchScope, {
            allowInstructorOwnership: true,
        });

        if (lockedSession.status === 'CANCELLED') {
            throw new ApiError(
                409,
                'هذه الحصة ملغاة ولا يمكن تسجيل الحضور بها',
                'SESSION_CANCELLED',
            );
        }

        if (lockedSession.status !== 'CLOSED' && now < lockedSession.endsAt) {
            throw new ApiError(
                409,
                'لم تنتهِ الحصة بعد ولا يمكن إغلاقها وتسجيل الغياب',
                'SESSION_NOT_ENDED',
                { endsAt: lockedSession.endsAt },
            );
        }

        const enrollments = await tx.enrollment.findMany({
            where: activeSessionEnrollmentWhere(lockedSession),
            select: {
                studentId: true,
                student: {
                    select: {
                        id: true,
                        name: true,
                        photoUrl: true,
                        academicYear: true,
                        parentPhone: true,
                    },
                },
            },
        });

        const enrollmentsByStudent = new Map();
        for (const enrollment of enrollments) {
            if (!enrollmentsByStudent.has(enrollment.studentId)) {
                enrollmentsByStudent.set(enrollment.studentId, enrollment.student);
            }
        }

        let attendances = await tx.attendance.findMany({
            where: { sessionId },
            select: { studentId: true, status: true },
        });
        let sessionForResponse = lockedSession;
        let createdRows = [];
        let alreadyClosed = false;

        if (lockedSession.status === 'CLOSED' && lockedSession.absenceProcessedAt) {
            alreadyClosed = true;
        } else {
            const existingStudentIds = new Set(
                attendances.map((attendance) => attendance.studentId),
            );
            const missingStudents = [...enrollmentsByStudent.entries()]
                .filter(([studentId]) => !existingStudentIds.has(studentId))
                .map(([studentId, student]) => ({ studentId, student }));

            if (missingStudents.length > 0) {
                createdRows = await tx.attendance.createManyAndReturn({
                    data: missingStudents.map(({ studentId }) => ({
                        sessionId,
                        studentId,
                        status: 'ABSENT',
                        scannedAt: null,
                        isManual: false,
                        manualReason: null,
                        recordedById: user.id,
                    })),
                    skipDuplicates: true,
                    select: ATTENDANCE_SAFE_SELECT,
                });
            }

            sessionForResponse = await tx.session.update({
                where: { id: sessionId },
                data: {
                    status: 'CLOSED',
                    absenceProcessedAt: now,
                },
                select: SESSION_SCAN_SELECT,
            });

            attendances = await tx.attendance.findMany({
                where: { sessionId },
                select: { studentId: true, status: true },
            });

            createdAbsentees = createdRows
                .map((row) => enrollmentsByStudent.get(row.studentId))
                .filter(Boolean);

            notificationContext = {
                sessionId,
                courseName: sessionForResponse.group.course.subject,
                sessionDate: sessionForResponse.startsAt,
            };
        }

        const summary = {
            enrolled: enrollmentsByStudent.size,
            ...summarizeAttendance(attendances),
            createdAbsent: createdRows.length,
            alreadyClosed,
        };

        if (!alreadyClosed) {
            await logAudit({
                userId: user.id,
                action: 'ATTENDANCE_SESSION_CLOSED',
                entity: 'Session',
                entityId: sessionId,
                before: {
                    status: lockedSession.status,
                    absenceProcessedAt: lockedSession.absenceProcessedAt?.toISOString() ?? null,
                },
                after: {
                    sessionId,
                    status: sessionForResponse.status,
                    absenceProcessedAt:
                        sessionForResponse.absenceProcessedAt?.toISOString() ?? null,
                    createdAbsent: summary.createdAbsent,
                    summary: {
                        enrolled: summary.enrolled,
                        present: summary.present,
                        late: summary.late,
                        absent: summary.absent,
                        excused: summary.excused,
                    },
                },
                ...(ipAddress ? { ipAddress } : {}),
                tx,
            });
        }

        return {
            session: {
                ...sessionCard(sessionForResponse),
                absenceProcessedAt: sessionForResponse.absenceProcessedAt ?? null,
            },
            summary,
            createdAbsentees: createdRows
                .map((row) => enrollmentsByStudent.get(row.studentId))
                .filter(Boolean)
                .map((student) => studentCard(student)),
        };
    });

    if (notificationContext && createdAbsentees.length > 0) {
        scheduleAbsenceNotifications({
            ...notificationContext,
            absentees: createdAbsentees,
        });
    }

    return result;
}

function summarizeAttendanceSheet(attendances) {
    const summary = {
        total: attendances.length,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
    };

    for (const attendance of attendances) {
        if (attendance.status === 'PRESENT') summary.present += 1;
        else if (attendance.status === 'LATE') summary.late += 1;
        else if (attendance.status === 'ABSENT') summary.absent += 1;
        else if (attendance.status === 'EXCUSED') summary.excused += 1;
    }

    return summary;
}

function createAttendanceCounts() {
    return {
        total: 0,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
    };
}

function accumulateAttendanceCounts(counts, status) {
    counts.total += 1;

    if (status === 'PRESENT') counts.present += 1;
    else if (status === 'LATE') counts.late += 1;
    else if (status === 'ABSENT') counts.absent += 1;
    else if (status === 'EXCUSED') counts.excused += 1;
}

function finalizeAttendanceCounts(counts) {
    const considered = counts.present + counts.late + counts.absent;
    const attended = counts.present + counts.late;
    const attendancePercentage =
        considered === 0
            ? null
            : Math.round(((attended / considered) * 100 + Number.EPSILON) * 100) / 100;

    return {
        ...counts,
        considered,
        attendancePercentage,
    };
}

function serializeAttendanceMonths(months) {
    return [...months.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([month, counts]) => ({
            month,
            ...finalizeAttendanceCounts(counts),
        }));
}

/**
 * Read-only attendance sheet for a single session (FR-ATT-08).
 * Returns existing attendance records only; it does not expand the group roster.
 */
export async function getSessionAttendanceSheet(sessionId, user, branchScope) {
    if (!user || !ATTENDANCE_SHEET_ROLES.has(user.role)) {
        throw new ApiError(403, 'ليس لديك صلاحية تنفيذ هذا الإجراء', 'FORBIDDEN');
    }

    if (!sessionId) {
        throw new ApiError(400, 'معرف الحصة مطلوب', 'VALIDATION_ERROR');
    }

    const session = await prisma.session.findUnique({
        where: { id: sessionId },
        select: SESSION_SCAN_SELECT,
    });

    if (!session) {
        throw new ApiError(404, 'الحصة غير موجودة', 'SESSION_NOT_FOUND');
    }

    assertLockedSessionAccess(session, user, branchScope, {
        allowInstructorOwnership: true,
    });

    const attendances = await prisma.attendance.findMany({
        where: { sessionId },
        select: {
            ...ATTENDANCE_SAFE_SELECT,
            student: {
                select: {
                    id: true,
                    name: true,
                    photoUrl: true,
                    academicYear: true,
                },
            },
        },
        orderBy: [{ student: { name: 'asc' } }, { createdAt: 'asc' }],
    });

    let absenceAlertMinutes = 30;
    if (typeof prisma.setting?.findMany === 'function') {
        try {
            const settings = await getSettings();
            if (Number.isFinite(Number(settings?.absence_alert_minutes))) {
                absenceAlertMinutes = Number(settings.absence_alert_minutes);
            }
        } catch {
            // keep default when settings mock is absent
        }
    }

    const absenceAlertAt = session.startsAt
        ? new Date(new Date(session.startsAt).getTime() + absenceAlertMinutes * 60 * 1000)
        : null;

    return {
        session: {
            ...sessionCard(session),
            absenceProcessedAt: session.absenceProcessedAt ?? null,
            absenceAlertMinutes,
            absenceAlertAt,
        },
        summary: summarizeAttendanceSheet(attendances),
        attendances: attendances.map(attendanceSheetRow),
    };
}

/**
 * Read-only student attendance summary (FR-ATT-08).
 * Only closed sessions with processed absences are counted so every eligible
 * session has a complete PRESENT/LATE/ABSENT/EXCUSED outcome set.
 */
export async function getStudentAttendanceSummary(studentId, user, branchScope) {
    if (!user || !STUDENT_SUMMARY_ROLES.has(user.role)) {
        throw new ApiError(403, 'ليس لديك صلاحية تنفيذ هذا الإجراء', 'FORBIDDEN');
    }

    const normalizedStudentId = typeof studentId === 'string' ? studentId.trim() : '';
    if (!normalizedStudentId) {
        throw new ApiError(400, 'معرف الطالب مطلوب', 'VALIDATION_ERROR');
    }

    if (
        (user.role === 'BRANCH_MANAGER' || user.role === 'SECRETARY') &&
        (!Array.isArray(branchScope) || branchScope.length === 0)
    ) {
        throw new ApiError(403, 'لم يتم تعيين فرع لهذا الحساب', 'NO_BRANCH_ASSIGNED');
    }

    const student = await prisma.student.findFirst({
        where: { id: normalizedStudentId, deletedAt: null },
        select: {
            id: true,
            name: true,
            academicYear: true,
            branchId: true,
            branch: { select: { id: true, name: true } },
        },
    });

    if (!student) {
        throw new ApiError(404, 'الطالب غير موجود', 'STUDENT_NOT_FOUND');
    }

    if (user.role === 'BRANCH_MANAGER' || user.role === 'SECRETARY') {
        assertBranchAccess(student.branchId, branchScope);
    } else if (user.role === 'INSTRUCTOR') {
        const ownedStudent = await prisma.student.findFirst({
            where: applyAccessFilter(user, { id: normalizedStudentId, deletedAt: null }, 'Student'),
            select: { id: true },
        });

        if (!ownedStudent) {
            throw new ApiError(403, 'لا يمكنك الوصول إلى هذا الطالب', 'FORBIDDEN');
        }
    }

    const attendances = await prisma.attendance.findMany({
        where: applyAccessFilter(
            user,
            {
                studentId: normalizedStudentId,
                session: {
                    status: 'CLOSED',
                    absenceProcessedAt: { not: null },
                },
            },
            'Attendance',
        ),
        select: {
            status: true,
            session: {
                select: {
                    startsAt: true,
                    group: {
                        select: {
                            course: {
                                select: {
                                    id: true,
                                    subject: true,
                                    academicYear: true,
                                },
                            },
                        },
                    },
                },
            },
        },
    });

    const overallCounts = createAttendanceCounts();
    const overallMonths = new Map();
    const courses = new Map();

    for (const attendance of attendances) {
        const { status, session } = attendance;
        const course = session.group.course;
        const month = cairoYearMonth(session.startsAt);

        accumulateAttendanceCounts(overallCounts, status);

        if (!overallMonths.has(month)) {
            overallMonths.set(month, createAttendanceCounts());
        }
        accumulateAttendanceCounts(overallMonths.get(month), status);

        if (!courses.has(course.id)) {
            courses.set(course.id, {
                course: {
                    id: course.id,
                    subject: course.subject,
                    academicYear: course.academicYear,
                },
                counts: createAttendanceCounts(),
                months: new Map(),
            });
        }

        const courseBucket = courses.get(course.id);
        accumulateAttendanceCounts(courseBucket.counts, status);

        if (!courseBucket.months.has(month)) {
            courseBucket.months.set(month, createAttendanceCounts());
        }
        accumulateAttendanceCounts(courseBucket.months.get(month), status);
    }

    const byCourse = [...courses.values()]
        .sort(
            (left, right) =>
                left.course.subject.localeCompare(right.course.subject, 'ar') ||
                left.course.id.localeCompare(right.course.id),
        )
        .map((bucket) => ({
            course: bucket.course,
            overall: finalizeAttendanceCounts(bucket.counts),
            byMonth: serializeAttendanceMonths(bucket.months),
        }));

    return {
        student: studentSummaryCard(student),
        overall: finalizeAttendanceCounts(overallCounts),
        byCourse,
        byMonth: serializeAttendanceMonths(overallMonths),
    };
}
