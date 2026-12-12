import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { applyAccessFilter } from '../utils/branchAccess.js';
import {
    createBlindIndex,
    decryptSensitive,
    encryptSensitive,
    generateQrToken,
} from '../utils/encryption.js';
import { normalizeEgyptianPhone } from '../utils/phone.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';

function assertBranchAccess(branchId, branchScope) {
    if (branchScope !== null && !branchScope.includes(branchId)) {
        throw new ApiError(403, 'لا تملك صلاحية الوصول إلى هذا الفرع', 'FORBIDDEN');
    }
}

function sanitizeStudentForRole(student, role, { decryptNationalId = false } = {}) {
    if (!student) return null;
    const {
        nationalIdEncrypted,
        nationalIdHash: _hash,
        nationalIdImageUrl,
        ...safeFields
    } = student;

    if (role !== 'ADMIN') {
        return safeFields;
    }

    return {
        ...safeFields,
        nationalIdImageUrl,
        nationalId:
            decryptNationalId && nationalIdEncrypted ? decryptSensitive(nationalIdEncrypted) : null,
    };
}

const INSTRUCTOR_STUDENT_LIST_SELECT = {
    id: true,
    name: true,
    phone: true,
    academicYear: true,
    branch: { select: { name: true } },
};

function sanitizeInstructorStudentListItem(student) {
    if (!student) return null;

    return {
        id: student.id,
        name: student.name,
        phone: student.phone,
        academicYear: student.academicYear,
        branch: student.branch ? { name: student.branch.name } : null,
    };
}

export async function createStudent(data, user, branchScope) {
    assertBranchAccess(data.branchId, branchScope);

    const phone = normalizeEgyptianPhone(data.phone);
    if (!phone) {
        throw new ApiError(400, 'رقم هاتف الطالب غير صحيح', 'VALIDATION_ERROR');
    }

    const parentPhone = normalizeEgyptianPhone(data.parentPhone);
    if (!parentPhone) {
        throw new ApiError(400, 'رقم هاتف ولي الأمر غير صحيح', 'VALIDATION_ERROR');
    }

    if (typeof prisma.branch?.findUnique === 'function') {
        const branch = await prisma.branch.findUnique({
            where: { id: data.branchId },
            select: { id: true, isActive: true },
        });
        if (!branch) {
            throw new ApiError(404, 'الفرع غير موجود', 'BRANCH_NOT_FOUND');
        }
        if (branch.isActive === false) {
            throw new ApiError(409, 'لا يمكن تسجيل طالب في فرع غير نشط', 'BRANCH_INACTIVE');
        }
    }

    let nationalIdEncrypted = null;
    let nationalIdHash = null;
    if (data.nationalId) {
        const trimmedId = String(data.nationalId).trim();
        if (!/^\d{14}$/.test(trimmedId)) {
            throw new ApiError(400, 'الرقم القومي يجب أن يتكون من 14 رقماً', 'VALIDATION_ERROR');
        }
        nationalIdHash = createBlindIndex(trimmedId);
        nationalIdEncrypted = encryptSensitive(trimmedId);
    }

    const duplicateWhere = {
        deletedAt: null,
        OR: [{ phone }, ...(nationalIdHash ? [{ nationalIdHash }] : [])],
    };

    const existing = await prisma.student.findFirst({
        where: duplicateWhere,
        select: { id: true, phone: true, nationalIdHash: true },
    });

    if (existing) {
        const message =
            existing.phone === phone
                ? 'يوجد طالب مسجل بالفعل بنفس رقم الهاتف'
                : 'يوجد طالب مسجل بالفعل بنفس الرقم القومي';
        throw new ApiError(409, message, 'CONFLICT_ERROR');
    }

    const parent = await prisma.parent.upsert({
        where: { phone: parentPhone },
        update: data.parentName ? { name: data.parentName } : {},
        create: {
            phone: parentPhone,
            name: data.parentName || null,
        },
    });

    const student = await prisma.student.create({
        data: {
            branchId: data.branchId,
            parentId: parent.id,
            name: data.name.trim(),
            phone,
            parentPhone,
            academicYear: data.academicYear.trim(),
            photoUrl: data.photoUrl || null,
            nationalIdEncrypted,
            nationalIdHash,
            qrToken: generateQrToken(),
        },
        include: {
            branch: { select: { id: true, name: true } },
            parent: { select: { id: true, name: true, phone: true } },
        },
    });

    await logAudit({
        userId: user.id,
        action: 'STUDENT_CREATED',
        entity: 'Student',
        entityId: student.id,
        after: {
            id: student.id,
            name: student.name,
            branchId: student.branchId,
            academicYear: student.academicYear,
        },
    });

    return sanitizeStudentForRole(student, user.role, { decryptNationalId: false });
}

export async function listStudents(query, user, branchScope) {
    const { page, limit, skip } = parsePagination(query);
    const search = query.search ? String(query.search).trim() : '';
    const isInstructor = user.role === 'INSTRUCTOR';

    if (query.branchId) {
        if (user.role === 'INSTRUCTOR') {
            throw new ApiError(403, 'لا يمكن للمدرس تصفية الطلاب حسب الفرع', 'FORBIDDEN');
        }
        assertBranchAccess(query.branchId, branchScope);
    }

    // Keep the middleware-resolved branch scope authoritative for branch roles,
    // even when this service is called directly in tests or by another service.
    const branchScopeUser =
        user.role === 'BRANCH_MANAGER' || user.role === 'SECRETARY'
            ? { ...user, branchIds: branchScope ?? user.branchIds ?? [] }
            : user;

    const where = applyAccessFilter(
        branchScopeUser,
        {
            deletedAt: null,
            ...(query.branchId ? { branchId: query.branchId } : {}),
            ...(query.academicYear ? { academicYear: query.academicYear } : {}),
        },
        'Student',
    );

    if (search) {
        const normalizedPhone = normalizeEgyptianPhone(search);
        const orConditions = [
            { name: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search } },
            { parentPhone: { contains: search } },
            ...(normalizedPhone
                ? [{ phone: normalizedPhone }, { parentPhone: normalizedPhone }]
                : []),
        ];

        // AC-06: National ID search is strictly restricted to ADMIN
        if (user.role === 'ADMIN' && /^\d{14}$/.test(search)) {
            orConditions.push({ nationalIdHash: createBlindIndex(search) });
        }

        where.OR = orConditions;
    }

    const [total, students] = await Promise.all([
        prisma.student.count({ where }),
        prisma.student.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            ...(isInstructor
                ? { select: INSTRUCTOR_STUDENT_LIST_SELECT }
                : {
                      include: {
                          branch: { select: { id: true, name: true } },
                          _count: {
                              select: { enrollments: { where: { status: 'ACTIVE' } } },
                          },
                      },
                  }),
        }),
    ]);

    const items = isInstructor
        ? students.map(sanitizeInstructorStudentListItem)
        : students.map((s) => sanitizeStudentForRole(s, user.role));

    return {
        items,
        meta: buildPaginationMeta(page, limit, total),
    };
}

function buildInstructorStudentProfileSelect(userId) {
    const ownedCourse = { course: { instructor: { userId } } };

    return {
        id: true,
        name: true,
        phone: true,
        academicYear: true,
        photoUrl: true,
        branch: { select: { id: true, name: true } },
        enrollments: {
            where: { group: ownedCourse },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                status: true,
                startDate: true,
                endDate: true,
                createdAt: true,
                group: {
                    select: {
                        id: true,
                        name: true,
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
                        room: { select: { id: true, name: true } },
                    },
                },
            },
        },
        attendances: {
            where: { session: { group: ownedCourse } },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: {
                id: true,
                status: true,
                scannedAt: true,
                isManual: true,
                manualReason: true,
                createdAt: true,
                session: {
                    select: {
                        id: true,
                        date: true,
                        startsAt: true,
                        group: { select: { id: true, name: true } },
                    },
                },
            },
        },
    };
}

export async function getStudentProfile(id, user, branchScope) {
    if (user.role === 'INSTRUCTOR') {
        const instructorStudent = await prisma.student.findFirst({
            where: applyAccessFilter(user, { id, deletedAt: null }, 'Student'),
            select: buildInstructorStudentProfileSelect(user.id),
        });

        if (!instructorStudent) {
            const exists = await prisma.student.findFirst({
                where: { id, deletedAt: null },
                select: { id: true },
            });

            if (!exists) {
                throw new ApiError(404, 'الطالب غير موجود', 'NOT_FOUND');
            }

            throw new ApiError(403, 'لا تملك صلاحية الوصول إلى هذا الطالب', 'FORBIDDEN');
        }

        return sanitizeStudentForRole(instructorStudent, user.role);
    }

    const student = await prisma.student.findFirst({
        where: { id, deletedAt: null },
        include: {
            branch: { select: { id: true, name: true } },
            parent: { select: { id: true, name: true, phone: true } },
            enrollments: {
                orderBy: { createdAt: 'desc' },
                include: {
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
            },
            attendances: {
                orderBy: { createdAt: 'desc' },
                take: 20,
                include: {
                    session: {
                        select: {
                            id: true,
                            date: true,
                            startsAt: true,
                            group: { select: { id: true, name: true } },
                        },
                    },
                },
            },
            payments: {
                orderBy: { paidAt: 'desc' },
                take: 20,
            },
            notifications: {
                orderBy: { createdAt: 'desc' },
                take: 20,
            },
        },
    });

    if (!student) {
        throw new ApiError(404, 'الطالب غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(student.branchId, branchScope);

    return sanitizeStudentForRole(student, user.role, {
        decryptNationalId: user.role === 'ADMIN',
    });
}

export async function updateStudent(id, data, user, branchScope) {
    const existing = await prisma.student.findFirst({
        where: { id, deletedAt: null },
    });

    if (!existing) {
        throw new ApiError(404, 'الطالب غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(existing.branchId, branchScope);

    const updateData = {};

    if (data.name !== undefined) {
        updateData.name = data.name.trim();
    }
    if (data.academicYear !== undefined) {
        updateData.academicYear = data.academicYear.trim();
    }
    if (data.photoUrl !== undefined) {
        updateData.photoUrl = data.photoUrl || null;
    }

    if (data.phone !== undefined) {
        const phone = normalizeEgyptianPhone(data.phone);
        if (!phone) {
            throw new ApiError(400, 'رقم هاتف الطالب غير صحيح', 'VALIDATION_ERROR');
        }
        if (phone !== existing.phone) {
            const dupPhone = await prisma.student.findFirst({
                where: { deletedAt: null, phone, id: { not: id } },
                select: { id: true },
            });
            if (dupPhone) {
                throw new ApiError(409, 'يوجد طالب مسجل بالفعل بنفس رقم الهاتف', 'CONFLICT_ERROR');
            }
        }
        updateData.phone = phone;
    }

    if (data.parentPhone !== undefined) {
        const parentPhone = normalizeEgyptianPhone(data.parentPhone);
        if (!parentPhone) {
            throw new ApiError(400, 'رقم هاتف ولي الأمر غير صحيح', 'VALIDATION_ERROR');
        }
        const parent = await prisma.parent.upsert({
            where: { phone: parentPhone },
            update: data.parentName ? { name: data.parentName } : {},
            create: { phone: parentPhone, name: data.parentName || null },
        });
        updateData.parentPhone = parentPhone;
        updateData.parentId = parent.id;
    } else if (data.parentName !== undefined && existing.parentId) {
        await prisma.parent.update({
            where: { id: existing.parentId },
            data: { name: data.parentName ? String(data.parentName).trim() : null },
        });
    }

    if (data.nationalId !== undefined && data.nationalId !== '') {
        const trimmedId = String(data.nationalId).trim();
        if (!/^\d{14}$/.test(trimmedId)) {
            throw new ApiError(400, 'الرقم القومي يجب أن يتكون من 14 رقماً', 'VALIDATION_ERROR');
        }
        const nationalIdHash = createBlindIndex(trimmedId);
        const dupId = await prisma.student.findFirst({
            where: { deletedAt: null, nationalIdHash, id: { not: id } },
            select: { id: true },
        });
        if (dupId) {
            throw new ApiError(409, 'يوجد طالب مسجل بالفعل بنفس الرقم القومي', 'CONFLICT_ERROR');
        }
        updateData.nationalIdHash = nationalIdHash;
        updateData.nationalIdEncrypted = encryptSensitive(trimmedId);
    }

    const updated = await prisma.student.update({
        where: { id },
        data: updateData,
        include: {
            branch: { select: { id: true, name: true } },
            parent: { select: { id: true, name: true, phone: true } },
        },
    });

    await logAudit({
        userId: user.id,
        action: 'STUDENT_UPDATED',
        entity: 'Student',
        entityId: id,
        before: {
            name: existing.name,
            phone: existing.phone,
            parentPhone: existing.parentPhone,
            academicYear: existing.academicYear,
        },
        after: {
            name: updated.name,
            phone: updated.phone,
            parentPhone: updated.parentPhone,
            academicYear: updated.academicYear,
        },
    });

    return sanitizeStudentForRole(updated, user.role, {
        decryptNationalId: user.role === 'ADMIN',
    });
}

export async function softDeleteStudent(id, user, branchScope) {
    const existing = await prisma.student.findFirst({
        where: { id, deletedAt: null },
        select: { id: true, userId: true, branchId: true, name: true, deletedAt: true },
    });

    if (!existing) {
        throw new ApiError(404, 'الطالب غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(existing.branchId, branchScope);

    const deletedAt = new Date();
    const runSoftDelete = async (tx) => {
        await tx.student.update({
            where: { id },
            data: { deletedAt },
        });

        if (typeof tx.enrollment?.updateMany === 'function') {
            await tx.enrollment.updateMany({
                where: { studentId: id, status: 'ACTIVE' },
                data: { status: 'ENDED', endDate: deletedAt },
            });
        }

        if (existing.userId) {
            if (typeof tx.user?.update === 'function') {
                await tx.user.update({
                    where: { id: existing.userId },
                    data: { isActive: false, tokenVersion: { increment: 1 } },
                });
            }
            if (typeof tx.refreshToken?.updateMany === 'function') {
                await tx.refreshToken.updateMany({
                    where: { userId: existing.userId, revokedAt: null },
                    data: { revokedAt: deletedAt },
                });
            }
        }
    };

    if (typeof prisma.$transaction === 'function') {
        await prisma.$transaction(runSoftDelete);
    } else {
        await runSoftDelete(prisma);
    }

    await logAudit({
        userId: user.id,
        action: 'STUDENT_SOFT_DELETE',
        entity: 'Student',
        entityId: id,
        before: { deletedAt: null },
        after: { deletedAt: deletedAt.toISOString() },
    });

    return { id, deletedAt };
}

export async function regenerateQr(id, user, branchScope) {
    const existing = await prisma.student.findFirst({
        where: { id, deletedAt: null },
        select: { id: true, branchId: true, qrToken: true },
    });

    if (!existing) {
        throw new ApiError(404, 'الطالب غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(existing.branchId, branchScope);

    const newQrToken = generateQrToken();
    const updated = await prisma.student.update({
        where: { id },
        data: { qrToken: newQrToken },
        select: { id: true, qrToken: true },
    });

    await logAudit({
        userId: user.id,
        action: 'STUDENT_QR_REGENERATE',
        entity: 'Student',
        entityId: id,
        before: { qrToken: existing.qrToken },
        after: { qrToken: newQrToken },
    });

    return updated;
}

export async function getQrCardData(id, _user, branchScope) {
    const student = await prisma.student.findFirst({
        where: { id, deletedAt: null },
        select: {
            id: true,
            branchId: true,
            name: true,
            academicYear: true,
            photoUrl: true,
            qrToken: true,
            branch: { select: { id: true, name: true } },
        },
    });

    if (!student) {
        throw new ApiError(404, 'الطالب غير موجود', 'NOT_FOUND');
    }

    assertBranchAccess(student.branchId, branchScope);

    return student;
}
