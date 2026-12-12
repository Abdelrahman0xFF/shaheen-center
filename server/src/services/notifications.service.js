import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { getBranchScope } from '../utils/branchAccess.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';

/**
 * Renders {{variable}} placeholders in an Arabic message template (FR-NTF-11).
 */
export function renderTemplate(body, vars = {}) {
    return String(body).replace(/\{\{(\w+)\}\}/g, (_match, key) =>
        vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : '',
    );
}

/**
 * Member 5 (3ATEF) — MVP Notification Persistence Service (FR-NTF-01, FR-NTF-03, FR-NTF-13).
 *
 * Shared cross-member contract consumed by Member 2 (session changes), Member 4 (arrival/absence),
 * and Member 5 (payment receipts).
 */
export async function enqueueNotification({
    studentId,
    recipientPhone,
    type,
    templateCode = null,
    variables = {},
    fallbackBody = '',
    idempotencyKey,
}) {
    if (!idempotencyKey) {
        throw new Error('idempotencyKey is required for enqueueNotification (FR-NTF-13)');
    }

    // Enforce parent opt-out preferences centrally across all notification types.
    if (studentId && type && typeof prisma.student?.findUnique === 'function') {
        const studentRecord = await prisma.student.findUnique({
            where: { id: studentId },
            select: { parent: { select: { optedOutTypes: true } } },
        });
        const optedOut = studentRecord?.parent?.optedOutTypes;
        if (Array.isArray(optedOut) && optedOut.includes(type)) {
            return null;
        }
    }

    let messageBody = fallbackBody;
    if (templateCode) {
        const tpl = await prisma.messageTemplate.findUnique({ where: { code: templateCode } });
        if (tpl && tpl.isActive) {
            messageBody = renderTemplate(tpl.body, variables);
        }
    }

    const isMock = env.notificationMode === 'MOCK';

    try {
        return await prisma.notification.create({
            data: {
                studentId,
                recipientPhone,
                type,
                messageBody,
                idempotencyKey,
                status: isMock ? 'SENT_MOCK' : 'QUEUED',
                attempts: isMock ? 1 : 0,
                sentAt: isMock ? new Date() : null,
            },
        });
    } catch (err) {
        if (err?.code === 'P2002') {
            return prisma.notification.findUnique({ where: { idempotencyKey } });
        }
        throw err;
    }
}

export async function listNotifications(user, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const scope = getBranchScope(user);
    const where = {};

    if (scope !== null) {
        where.student = { branchId: { in: scope } };
    }
    if (query.studentId) where.studentId = query.studentId;
    if (query.type) where.type = query.type;
    if (query.status) where.status = query.status;

    const search = String(query.search || '').trim();
    if (search) {
        where.OR = [
            { recipientPhone: { contains: search } },
            { messageBody: { contains: search, mode: 'insensitive' } },
            { student: { name: { contains: search, mode: 'insensitive' } } },
        ];
    }

    const [total, items] = await Promise.all([
        prisma.notification.count({ where }),
        prisma.notification.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
            include: {
                student: { select: { id: true, name: true, branchId: true } },
            },
        }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
}

export async function listTemplates() {
    return prisma.messageTemplate.findMany({
        orderBy: { code: 'asc' },
    });
}

export async function updateTemplate(actor, id, data, { ipAddress = null } = {}) {
    const before = await prisma.messageTemplate.findUnique({ where: { id } });
    if (!before) {
        throw new ApiError(404, 'القالب غير موجود', 'RECORD_NOT_FOUND');
    }

    const updateData = {};
    if (data.title !== undefined) updateData.title = String(data.title).trim();
    if (data.body !== undefined) updateData.body = String(data.body).trim();
    if (data.isActive !== undefined) updateData.isActive = Boolean(data.isActive);

    const updated = await prisma.messageTemplate.update({
        where: { id },
        data: updateData,
    });

    await logAudit({
        userId: actor.id,
        action: 'MESSAGE_TEMPLATE_UPDATED',
        entity: 'MessageTemplate',
        entityId: id,
        before,
        after: updated,
        ipAddress,
    });

    return updated;
}
