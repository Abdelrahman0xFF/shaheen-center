import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { applyBranchFilter, assertBranchAccess } from '../utils/branchAccess.js';
import { CAIRO_TIMEZONE, cairoDateEndUtc, cairoDateStartUtc } from '../utils/dateTime.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';

function todayCairoDateString(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TIMEZONE }).format(now);
}

function resolveBranchId(user, requestedBranchId) {
    if (requestedBranchId) {
        assertBranchAccess(user, requestedBranchId);
        return requestedBranchId;
    }

    const branchIds = user.branchIds || [];
    if (branchIds.length === 1) return branchIds[0];

    throw new ApiError(400, 'يرجى تحديد الفرع', 'BRANCH_REQUIRED');
}

function summarizePayments(payments) {
    const byMethod = {
        CASH: new Prisma.Decimal(0),
        VODAFONE_CASH: new Prisma.Decimal(0),
        INSTAPAY: new Prisma.Decimal(0),
        CARD: new Prisma.Decimal(0),
        OTHER: new Prisma.Decimal(0),
    };
    const countsByMethod = {
        CASH: 0,
        VODAFONE_CASH: 0,
        INSTAPAY: 0,
        CARD: 0,
        OTHER: 0,
    };

    for (const payment of payments) {
        const key = Object.hasOwn(byMethod, payment.method) ? payment.method : 'OTHER';
        byMethod[key] = byMethod[key].plus(new Prisma.Decimal(payment.amount));
        countsByMethod[key] += 1;
    }

    const totalCash = byMethod.CASH;
    const totalDigital = byMethod.VODAFONE_CASH.plus(byMethod.INSTAPAY)
        .plus(byMethod.CARD)
        .plus(byMethod.OTHER);
    const totalAmount = totalCash.plus(totalDigital);

    return {
        totalCash: totalCash.toFixed(2),
        totalDigital: totalDigital.toFixed(2),
        totalAmount: totalAmount.toFixed(2),
        paymentsCount: payments.length,
        breakdown: {
            CASH: { amount: byMethod.CASH.toFixed(2), count: countsByMethod.CASH },
            VODAFONE_CASH: {
                amount: byMethod.VODAFONE_CASH.toFixed(2),
                count: countsByMethod.VODAFONE_CASH,
            },
            INSTAPAY: { amount: byMethod.INSTAPAY.toFixed(2), count: countsByMethod.INSTAPAY },
            CARD: { amount: byMethod.CARD.toFixed(2), count: countsByMethod.CARD },
            OTHER: { amount: byMethod.OTHER.toFixed(2), count: countsByMethod.OTHER },
        },
    };
}

export async function previewDailyClosing(user, query = {}) {
    const branchId = resolveBranchId(user, query.branchId);
    const dateStr = query.date || todayCairoDateString();
    const dayStart = cairoDateStartUtc(dateStr);
    const dayEnd = cairoDateEndUtc(dateStr);
    const closingDate = new Date(`${dateStr}T00:00:00.000Z`);

    const [existingClosing, payments] = await Promise.all([
        prisma.cashClosing.findUnique({
            where: {
                secretaryId_branchId_closingDate: {
                    secretaryId: user.id,
                    branchId,
                    closingDate,
                },
            },
        }),
        prisma.payment.findMany({
            where: {
                branchId,
                createdById: user.id,
                status: 'COMPLETED',
                cashClosingId: null,
                // Online Paymob payments settle via gateway, not the physical cash drawer.
                method: { not: 'PAYMOB' },
                paidAt: { gte: dayStart, lte: dayEnd },
            },
            select: { id: true, amount: true, method: true, receiptNo: true, paidAt: true },
        }),
    ]);

    return {
        branchId,
        date: dateStr,
        alreadyLocked: Boolean(existingClosing?.isLocked),
        existingClosing,
        ...summarizePayments(payments),
    };
}

export async function confirmDailyClosing(actor, data = {}, { ipAddress = null } = {}) {
    const branchId = resolveBranchId(actor, data.branchId);
    if (typeof prisma.branch?.findUnique === 'function') {
        const branch = await prisma.branch.findUnique({
            where: { id: branchId },
            select: { id: true, isActive: true },
        });
        if (!branch) throw new ApiError(404, 'الفرع غير موجود', 'BRANCH_NOT_FOUND');
        if (branch.isActive === false) {
            throw new ApiError(409, 'لا يمكن إقفال يومية لفرع غير نشط', 'BRANCH_INACTIVE');
        }
    }
    const dateStr = data.date || todayCairoDateString();
    const dayStart = cairoDateStartUtc(dateStr);
    const dayEnd = cairoDateEndUtc(dateStr);
    const closingDate = new Date(`${dateStr}T00:00:00.000Z`);

    const closing = await prisma.$transaction(async (tx) => {
        const existing = await tx.cashClosing.findUnique({
            where: {
                secretaryId_branchId_closingDate: {
                    secretaryId: actor.id,
                    branchId,
                    closingDate,
                },
            },
        });

        if (existing?.isLocked) {
            throw new ApiError(409, 'تم إقفال يومية هذا التاريخ بالفعل', 'ALREADY_CLOSED');
        }

        const payments = await tx.payment.findMany({
            where: {
                branchId,
                createdById: actor.id,
                status: 'COMPLETED',
                cashClosingId: null,
                method: { not: 'PAYMOB' },
                paidAt: { gte: dayStart, lte: dayEnd },
            },
            select: { id: true, amount: true, method: true },
        });

        const summary = summarizePayments(payments);
        const now = new Date();

        const closingData = {
            totalCash: summary.totalCash,
            totalDigital: summary.totalDigital,
            totalAmount: summary.totalAmount,
            breakdownJson: summary.breakdown,
            isLocked: true,
            lockedAt: now,
            notes: data.notes ? String(data.notes).trim() : null,
        };

        const closingInclude = {
            branch: { select: { id: true, name: true } },
            secretary: { select: { id: true, name: true, role: true } },
        };

        const created =
            existing && typeof tx.cashClosing?.update === 'function'
                ? await tx.cashClosing.update({
                      where: { id: existing.id },
                      data: closingData,
                      include: closingInclude,
                  })
                : await tx.cashClosing.create({
                      data: {
                          branchId,
                          secretaryId: actor.id,
                          closingDate,
                          ...closingData,
                      },
                      include: closingInclude,
                  });

        if (payments.length > 0) {
            await tx.payment.updateMany({
                where: {
                    id: { in: payments.map((p) => p.id) },
                    status: 'COMPLETED',
                    cashClosingId: null,
                },
                data: { cashClosingId: created.id },
            });
        }

        return created;
    });

    await logAudit({
        userId: actor.id,
        action: 'CASH_CLOSING_CONFIRMED',
        entity: 'CashClosing',
        entityId: closing.id,
        after: {
            id: closing.id,
            branchId: closing.branchId,
            closingDate: dateStr,
            totalCash: closing.totalCash,
            totalDigital: closing.totalDigital,
            totalAmount: closing.totalAmount,
            isLocked: closing.isLocked,
        },
        ipAddress,
    });

    return closing;
}

export async function listClosings(user, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    let where = {};

    if (query.branchId) where.branchId = query.branchId;
    if (query.secretaryId) where.secretaryId = query.secretaryId;
    if (user.role === 'SECRETARY') where.secretaryId = user.id;

    if (query.from || query.to) {
        where.closingDate = {};
        if (query.from) where.closingDate.gte = new Date(`${query.from}T00:00:00.000Z`);
        if (query.to) where.closingDate.lte = new Date(`${query.to}T00:00:00.000Z`);
    }

    where = applyBranchFilter(user, where, 'branchId');

    const [total, items] = await Promise.all([
        prisma.cashClosing.count({ where }),
        prisma.cashClosing.findMany({
            where,
            orderBy: [{ closingDate: 'desc' }, { createdAt: 'desc' }],
            skip,
            take: limit,
            include: {
                branch: { select: { id: true, name: true } },
                secretary: { select: { id: true, name: true, role: true } },
                _count: { select: { payments: true } },
            },
        }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
}
