import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { canAccessBranch, getBranchScope } from '../utils/branchAccess.js';
import { hashPassword } from '../utils/password.js';
import { normalizeEgyptianPhone } from '../utils/phone.js';
import { normalizeEmail } from '../utils/email.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';

const SAFE_USER_SELECT = {
    id: true,
    name: true,
    phone: true,
    username: true,
    role: true,
    isActive: true,
    branches: { select: { branchId: true } },
};

const INSTRUCTOR_INCLUDE = {
    user: { select: SAFE_USER_SELECT },
    courses: {
        select: {
            groups: {
                select: {
                    room: { select: { branchId: true } },
                },
            },
        },
    },
    _count: { select: { courses: true } },
};

const NOT_FOUND = () => new ApiError(404, 'المدرس غير موجود', 'RECORD_NOT_FOUND');

/**
 * Strictly parses a boolean-ish filter value (`Boolean('false') === true`).
 */
function parseBooleanFlag(value) {
    if (typeof value === 'boolean') return value;
    return value === 1 || value === '1' || value === 'true';
}

function sanitizeInstructor(instructor, viewer = null) {
    if (!instructor) return null;
    const isAdminOrManager = !viewer || viewer.role === 'ADMIN' || viewer.role === 'BRANCH_MANAGER';
    const isSelf = Boolean(viewer && viewer.id === instructor.userId);
    const canSeePay = isAdminOrManager || (viewer.role === 'INSTRUCTOR' && isSelf);
    const canSeeContact = isAdminOrManager || viewer?.role === 'SECRETARY' || isSelf;

    const safeUser = instructor.user
        ? {
              id: instructor.user.id,
              name: instructor.user.name,
              role: instructor.user.role,
              isActive: instructor.user.isActive,
              ...(canSeeContact
                  ? {
                        phone: instructor.user.phone,
                        username: instructor.user.username,
                    }
                  : {}),
          }
        : null;

    const base = {
        id: instructor.id,
        userId: instructor.userId,
        subject: instructor.subject,
        bio: instructor.bio ?? null,
        isActive: instructor.isActive,
        createdAt: instructor.createdAt,
        updatedAt: instructor.updatedAt,
        user: safeUser,
        _count: instructor._count,
    };

    if (canSeePay) {
        base.payType = instructor.payType;
        base.payValue = instructor.payValue?.toString?.() ?? String(instructor.payValue ?? '0');
    }

    return base;
}

function getInstructorBranchIds(instructor) {
    const ids = new Set();
    for (const ub of instructor?.user?.branches || []) {
        if (ub.branchId) ids.add(String(ub.branchId));
    }
    for (const c of instructor?.courses || []) {
        for (const g of c?.groups || []) {
            if (g?.room?.branchId) ids.add(String(g.room.branchId));
        }
    }
    return [...ids];
}

function assertManagerBranchAccessToInstructor(actor, instructor) {
    if (!actor || actor.role === 'ADMIN') return;
    const branchIds = getInstructorBranchIds(instructor);
    if (branchIds.length === 0 || !branchIds.some((bid) => canAccessBranch(actor, bid))) {
        throw new ApiError(403, 'لا يمكنك الوصول لبيانات هذا المدرس', 'BRANCH_FORBIDDEN');
    }
}

export async function listInstructors(user, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const search = String(query.search || '').trim();

    const where = {};
    const andFilters = [];
    if (query.isActive !== undefined) where.isActive = parseBooleanFlag(query.isActive);
    if (query.subject) {
        where.subject = { contains: String(query.subject).trim(), mode: 'insensitive' };
    }
    if (search) {
        andFilters.push({
            OR: [
                { subject: { contains: search, mode: 'insensitive' } },
                { user: { name: { contains: search, mode: 'insensitive' } } },
                ...(user?.role !== 'INSTRUCTOR' ? [{ user: { phone: { contains: search } } }] : []),
            ],
        });
    }

    const branchScope = getBranchScope(user);
    if (branchScope !== null && user?.role !== 'INSTRUCTOR') {
        andFilters.push({
            OR: [
                { user: { branches: { some: { branchId: { in: branchScope } } } } },
                {
                    courses: {
                        some: { groups: { some: { room: { branchId: { in: branchScope } } } } },
                    },
                },
            ],
        });
    } else if (user?.role === 'INSTRUCTOR') {
        where.userId = user.id;
    }

    if (andFilters.length > 0) where.AND = andFilters;

    const [total, items] = await Promise.all([
        prisma.instructor.count({ where }),
        prisma.instructor.findMany({
            where,
            include: INSTRUCTOR_INCLUDE,
            orderBy: [{ user: { name: 'asc' } }],
            skip,
            take: limit,
        }),
    ]);

    return {
        items: items.map((item) => sanitizeInstructor(item, user)),
        meta: buildPaginationMeta(page, limit, total),
    };
}

export async function createInstructor(actor, data, { ipAddress = null } = {}) {
    let created;

    if (data.userId) {
        const existingUser = await prisma.user.findUnique({
            where: { id: data.userId },
            select: { ...SAFE_USER_SELECT, instructorProfile: { select: { id: true } } },
        });
        if (!existingUser) {
            throw new ApiError(404, 'حساب المستخدم غير موجود', 'USER_NOT_FOUND');
        }
        if (existingUser.role !== 'INSTRUCTOR') {
            throw new ApiError(
                400,
                'حساب المستخدم يجب أن يكون بدور مدرس (INSTRUCTOR)',
                'INVALID_USER_ROLE',
            );
        }
        if (existingUser.isActive === false) {
            throw new ApiError(400, 'حساب المستخدم غير نشط', 'USER_INACTIVE');
        }
        if (existingUser.instructorProfile) {
            throw new ApiError(409, 'يوجد ملف مدرس مرتبط بهذا الحساب بالفعل', 'DUPLICATE_ENTRY');
        }
        if (actor?.role === 'BRANCH_MANAGER') {
            const actorScope = getBranchScope(actor) || [];
            const userBranchIds = (existingUser.branches || []).map((b) => String(b.branchId));
            if (!userBranchIds.some((bid) => actorScope.includes(bid))) {
                throw new ApiError(403, 'لا يمكنك الوصول لبيانات هذا المدرس', 'BRANCH_FORBIDDEN');
            }
        }

        created = await prisma.instructor.create({
            data: {
                userId: data.userId,
                subject: data.subject.trim(),
                payType: data.payType,
                payValue: new Prisma.Decimal(data.payValue).toFixed(2),
                bio: data.bio?.trim() || null,
                isActive: data.isActive ?? true,
            },
            include: INSTRUCTOR_INCLUDE,
        });
    } else {
        const phone = normalizeEgyptianPhone(data.phone) || String(data.phone).trim();
        const username = data.username ? normalizeEmail(data.username) : null;

        const dupPhone = await prisma.user.findFirst({ where: { phone }, select: { id: true } });
        if (dupPhone) {
            throw new ApiError(409, 'رقم الموبايل مستخدم بالفعل', 'DUPLICATE_ENTRY');
        }
        if (username) {
            const dupUsername = await prisma.user.findFirst({
                where: { username: { equals: username, mode: 'insensitive' } },
                select: { id: true },
            });
            if (dupUsername) {
                throw new ApiError(409, 'البريد الإلكتروني مستخدم بالفعل', 'DUPLICATE_ENTRY');
            }
        }

        const passwordHash = await hashPassword(data.password);

        const actorBranchScope =
            actor?.role === 'BRANCH_MANAGER' ? getBranchScope(actor) || [] : [];

        created = await prisma.$transaction(async (tx) => {
            const user = await tx.user.create({
                data: {
                    name: data.name.trim(),
                    phone,
                    username,
                    passwordHash,
                    role: 'INSTRUCTOR',
                    isActive: data.isActive ?? true,
                    ...(actorBranchScope.length > 0
                        ? {
                              branches: {
                                  create: actorBranchScope.map((branchId) => ({ branchId })),
                              },
                          }
                        : {}),
                },
            });

            return tx.instructor.create({
                data: {
                    userId: user.id,
                    subject: data.subject.trim(),
                    payType: data.payType,
                    payValue: new Prisma.Decimal(data.payValue).toFixed(2),
                    bio: data.bio?.trim() || null,
                    isActive: data.isActive ?? true,
                },
                include: INSTRUCTOR_INCLUDE,
            });
        });
    }

    const safe = sanitizeInstructor(created);
    await logAudit({
        userId: actor.id,
        action: 'INSTRUCTOR_CREATED',
        entity: 'Instructor',
        entityId: created.id,
        after: safe,
        ipAddress,
    });

    return safe;
}

export async function updateInstructor(actor, id, data, { ipAddress = null } = {}) {
    const before = await prisma.instructor.findUnique({
        where: { id },
        include: INSTRUCTOR_INCLUDE,
    });
    if (!before) throw NOT_FOUND();

    assertManagerBranchAccessToInstructor(actor, before);

    if (
        actor?.role === 'BRANCH_MANAGER' &&
        (data.phone !== undefined || data.username !== undefined || data.isActive !== undefined)
    ) {
        const instructorBranches = getInstructorBranchIds(before);
        const worksInOtherBranch = instructorBranches.some((bid) => !canAccessBranch(actor, bid));
        if (worksInOtherBranch) {
            throw new ApiError(
                403,
                'تعديل بيانات الدخول أو تعطيل مدرس مشترك بين عدة فروع مقتصر على مدير النظام',
                'FORBIDDEN',
            );
        }
    }

    const effectivePayType = data.payType ?? before.payType;
    const effectivePayValue =
        data.payValue !== undefined ? Number(data.payValue) : Number(before.payValue);

    if (effectivePayType === 'PERCENTAGE' && effectivePayValue > 100) {
        throw new ApiError(400, 'النسبة المئوية يجب ألا تتجاوز 100%', 'VALIDATION_ERROR');
    }

    const userUpdate = {};
    if (data.name !== undefined) userUpdate.name = data.name.trim();
    if (data.phone !== undefined) {
        const phone = normalizeEgyptianPhone(data.phone) || String(data.phone).trim();
        const dup = await prisma.user.findFirst({
            where: { phone, id: { not: before.userId } },
            select: { id: true },
        });
        if (dup) throw new ApiError(409, 'رقم الموبايل مستخدم بالفعل', 'DUPLICATE_ENTRY');
        userUpdate.phone = phone;
    }
    if (data.username !== undefined) {
        const username = data.username ? normalizeEmail(data.username) : null;
        if (username) {
            const dup = await prisma.user.findFirst({
                where: {
                    username: { equals: username, mode: 'insensitive' },
                    id: { not: before.userId },
                },
                select: { id: true },
            });
            if (dup) throw new ApiError(409, 'البريد الإلكتروني مستخدم بالفعل', 'DUPLICATE_ENTRY');
        }
        userUpdate.username = username;
    }
    if (data.isActive !== undefined) {
        userUpdate.isActive = Boolean(data.isActive);
        if (!data.isActive) userUpdate.tokenVersion = { increment: 1 };
    }

    const instructorUpdate = {};
    if (data.subject !== undefined) instructorUpdate.subject = data.subject.trim();
    if (data.payType !== undefined) instructorUpdate.payType = data.payType;
    if (data.payValue !== undefined)
        instructorUpdate.payValue = new Prisma.Decimal(data.payValue).toFixed(2);
    if (data.bio !== undefined) instructorUpdate.bio = data.bio?.trim() || null;
    if (data.isActive !== undefined) instructorUpdate.isActive = Boolean(data.isActive);

    const updated = await prisma.$transaction(async (tx) => {
        if (Object.keys(userUpdate).length > 0) {
            await tx.user.update({ where: { id: before.userId }, data: userUpdate });
            if (data.isActive === false) {
                await tx.refreshToken.updateMany({
                    where: { userId: before.userId, revokedAt: null },
                    data: { revokedAt: new Date() },
                });
            }
        }

        const updatedInstructor = await tx.instructor.update({
            where: { id },
            data: instructorUpdate,
            include: INSTRUCTOR_INCLUDE,
        });

        // Cascade disable: deactivating an instructor disables active courses, groups, enrollments, and future sessions.
        if (data.isActive === false) {
            const now = new Date();
            if (typeof tx.course?.updateMany === 'function') {
                await tx.course.updateMany({
                    where: { instructorId: id, isActive: true },
                    data: { isActive: false },
                });
            }
            if (typeof tx.group?.updateMany === 'function') {
                await tx.group.updateMany({
                    where: { course: { instructorId: id }, isActive: true },
                    data: { isActive: false },
                });
            }
            if (typeof tx.enrollment?.updateMany === 'function') {
                await tx.enrollment.updateMany({
                    where: { group: { course: { instructorId: id } }, status: 'ACTIVE' },
                    data: { status: 'ENDED', endDate: now },
                });
            }
            if (typeof tx.session?.updateMany === 'function') {
                await tx.session.updateMany({
                    where: {
                        group: { course: { instructorId: id } },
                        status: { in: ['SCHEDULED', 'RESCHEDULED'] },
                        startsAt: { gt: now },
                    },
                    data: { status: 'CANCELLED', cancelReason: 'تم تعطيل المدرس' },
                });
            }
        }

        return updatedInstructor;
    });

    const safeBefore = sanitizeInstructor(before);
    const safeAfter = sanitizeInstructor(updated);

    await logAudit({
        userId: actor.id,
        action: 'INSTRUCTOR_UPDATED',
        entity: 'Instructor',
        entityId: id,
        before: safeBefore,
        after: safeAfter,
        ipAddress,
    });

    return safeAfter;
}
