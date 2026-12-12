import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { ApiError } from '../middlewares/errorHandler.js';
import { logAudit } from '../utils/auditLogger.js';
import { applyAccessFilter, assertBranchAccess } from '../utils/branchAccess.js';
import { CAIRO_TIMEZONE, cairoDateEndUtc, cairoDateStartUtc } from '../utils/dateTime.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';
import { enqueueNotification } from './notifications.service.js';

const NOT_FOUND = () => new ApiError(404, 'السجل المطلوب غير موجود', 'RECORD_NOT_FOUND');

const PAYMENT_INCLUDE = {
    student: { select: { id: true, name: true, phone: true, parentPhone: true } },
    course: { select: { id: true, subject: true, academicYear: true, fee: true } },
    branch: { select: { id: true, name: true } },
    createdBy: { select: { id: true, name: true, role: true } },
    voidedBy: { select: { id: true, name: true, role: true } },
};

function formatDecimalAmount(value) {
    return new Prisma.Decimal(value ?? 0).toFixed(2);
}

function parsePeriodBoundary(value, isEnd = false) {
    if (!value) return null;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
        return isEnd ? cairoDateEndUtc(value.trim()) : cairoDateStartUtc(value.trim());
    }
    return new Date(value);
}

function cairoYmd(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TIMEZONE })
        .format(date)
        .replace(/-/g, '');
}

export function generateReceiptNo(date = new Date()) {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `RCP-${cairoYmd(date)}-${suffix}`;
}

async function createPaymentWithUniqueReceipt(data) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const receiptNo = generateReceiptNo();
        try {
            return await prisma.payment.create({
                data: { ...data, receiptNo },
                include: PAYMENT_INCLUDE,
            });
        } catch (err) {
            if (err?.code === 'P2002' && attempt < 2) continue;
            throw err;
        }
    }
    throw new ApiError(500, 'تعذر توليد رقم إيصال فريد', 'RECEIPT_GENERATION_FAILED');
}

function sanitizePaymentForAudit(payment) {
    return {
        id: payment.id,
        receiptNo: payment.receiptNo,
        studentId: payment.studentId,
        courseId: payment.courseId,
        branchId: payment.branchId,
        amount: formatDecimalAmount(payment.amount),
        method: payment.method,
        status: payment.status,
        periodStart: payment.periodStart,
        periodEnd: payment.periodEnd,
        sessionsCount: payment.sessionsCount,
        voidedAt: payment.voidedAt,
        voidReason: payment.voidReason,
    };
}

async function sendReceiptNotification(payment) {
    const recipientPhone = payment.student?.parentPhone || payment.student?.phone;
    if (!recipientPhone) return null;

    return enqueueNotification({
        studentId: payment.studentId,
        recipientPhone,
        type: 'PAYMENT_RECEIPT',
        templateCode: 'PAYMENT_RECEIPT_AR',
        variables: {
            amount: formatDecimalAmount(payment.amount),
            studentName: payment.student?.name || '',
            courseName: payment.course?.subject || '',
            receiptNo: payment.receiptNo,
        },
        fallbackBody: `تم استلام مبلغ ${formatDecimalAmount(payment.amount)} ج.م اشتراك الطالب ${payment.student?.name || ''} في ${payment.course?.subject || ''}. رقم الإيصال: ${payment.receiptNo}.`,
        idempotencyKey: `payment_receipt:${payment.id}`,
    });
}

/**
 * Shared cross-member contract consumed by Member 4's Reception QR Scan:
 * Returns { status: 'PAID' | 'DUE' | 'EXPIRED', lastPayment, periodEnd } in < 50ms.
 */
export async function getStudentSubscriptionStatus(studentId, courseId, user = null) {
    if (user) {
        const student = await prisma.student.findFirst({
            where: { id: studentId, deletedAt: null },
            select: { id: true, branchId: true },
        });
        if (!student) throw new ApiError(404, 'الطالب غير موجود', 'STUDENT_NOT_FOUND');
        assertBranchAccess(user, student.branchId);
    }

    const now = new Date();
    const latestPayment = await prisma.payment.findFirst({
        where: {
            studentId,
            courseId,
            status: 'COMPLETED',
        },
        orderBy: { paidAt: 'desc' },
        select: {
            id: true,
            receiptNo: true,
            amount: true,
            paidAt: true,
            periodStart: true,
            periodEnd: true,
            sessionsCount: true,
        },
    });

    if (!latestPayment) {
        return { status: 'DUE', lastPayment: null, periodEnd: null };
    }

    if (latestPayment.periodEnd && new Date(latestPayment.periodEnd) < now) {
        return {
            status: 'EXPIRED',
            lastPayment: latestPayment,
            periodEnd: latestPayment.periodEnd,
        };
    }

    return {
        status: 'PAID',
        lastPayment: latestPayment,
        periodEnd: latestPayment.periodEnd,
    };
}

async function assertStudentAndCourse(user, studentId, courseId) {
    const [student, course] = await Promise.all([
        prisma.student.findFirst({
            where: { id: studentId, deletedAt: null },
            select: {
                id: true,
                name: true,
                phone: true,
                parentPhone: true,
                branchId: true,
                branch: { select: { isActive: true } },
            },
        }),
        prisma.course.findFirst({
            where: { id: courseId, isActive: true },
            select: {
                id: true,
                subject: true,
                academicYear: true,
                fee: true,
                instructor: { select: { isActive: true } },
            },
        }),
    ]);

    if (!student) throw new ApiError(404, 'الطالب غير موجود', 'STUDENT_NOT_FOUND');
    assertBranchAccess(user, student.branchId);
    if (student.branch?.isActive === false) {
        throw new ApiError(409, 'فرع الطالب غير نشط', 'BRANCH_INACTIVE');
    }
    if (!course) throw new ApiError(404, 'الكورس غير موجود أو غير نشط', 'COURSE_NOT_FOUND');
    if (course.instructor?.isActive === false) {
        throw new ApiError(409, 'مدرس الكورس غير نشط', 'COURSE_INACTIVE');
    }

    return { student, course };
}

export async function createPayment(actor, data, { ipAddress = null } = {}) {
    const { student } = await assertStudentAndCourse(actor, data.studentId, data.courseId);

    const payment = await createPaymentWithUniqueReceipt({
        studentId: data.studentId,
        courseId: data.courseId,
        branchId: student.branchId,
        amount: new Prisma.Decimal(data.amount).toFixed(2),
        method: data.method || 'CASH',
        status: 'COMPLETED',
        periodStart: parsePeriodBoundary(data.periodStart, false),
        periodEnd: parsePeriodBoundary(data.periodEnd, true),
        sessionsCount: data.sessionsCount ?? null,
        notes: data.notes ? String(data.notes).trim() : null,
        paidAt: new Date(),
        createdById: actor.id,
    });

    await logAudit({
        userId: actor.id,
        action: 'PAYMENT_CREATED',
        entity: 'Payment',
        entityId: payment.id,
        after: sanitizePaymentForAudit(payment),
        ipAddress,
    });

    await sendReceiptNotification(payment);

    return payment;
}

export async function listPayments(user, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    let where = {};

    if (query.studentId) where.studentId = query.studentId;
    if (query.courseId) where.courseId = query.courseId;
    if (query.method) where.method = query.method;
    if (query.status) where.status = query.status;
    if (query.branchId) where.branchId = query.branchId;

    if (query.from || query.to) {
        where.paidAt = {};
        if (query.from) where.paidAt.gte = cairoDateStartUtc(query.from);
        if (query.to) where.paidAt.lte = cairoDateEndUtc(query.to);
    }

    const search = String(query.search || '').trim();
    if (search) {
        where.OR = [
            { receiptNo: { contains: search, mode: 'insensitive' } },
            { student: { name: { contains: search, mode: 'insensitive' } } },
        ];
    }

    where = applyAccessFilter(user, where, 'Payment');

    const [total, items] = await Promise.all([
        prisma.payment.count({ where }),
        prisma.payment.findMany({
            where,
            include: PAYMENT_INCLUDE,
            orderBy: { paidAt: 'desc' },
            skip,
            take: limit,
        }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
}

export async function getPaymentReceipt(user, id) {
    const payment = await prisma.payment.findUnique({
        where: { id },
        include: PAYMENT_INCLUDE,
    });
    if (!payment) throw NOT_FOUND();
    assertBranchAccess(user, payment.branchId);
    return payment;
}

export async function voidPayment(actor, id, reason, { ipAddress = null } = {}) {
    const before = await prisma.payment.findUnique({
        where: { id },
        include: PAYMENT_INCLUDE,
    });
    if (!before) throw NOT_FOUND();
    assertBranchAccess(actor, before.branchId);

    if (before.status === 'VOIDED') {
        throw new ApiError(409, 'تم إلغاء هذا الإيصال بالفعل', 'ALREADY_VOIDED');
    }
    if (before.status !== 'COMPLETED') {
        throw new ApiError(409, 'لا يمكن إلغاء إلا الإيصالات المكتملة فقط', 'INVALID_STATE');
    }
    if (before.cashClosingId) {
        throw new ApiError(
            409,
            'لا يمكن إلغاء إيصال مدرج في يومية مقفولة',
            'PAYMENT_IN_CLOSED_DRAWER',
        );
    }

    const voidData = {
        status: 'VOIDED',
        voidedAt: new Date(),
        voidReason: String(reason).trim(),
        voidedById: actor.id,
    };

    let updated;
    if (typeof prisma.$transaction === 'function') {
        updated = await prisma.$transaction(async (tx) => {
            if (typeof tx.payment?.updateMany === 'function') {
                const res = await tx.payment.updateMany({
                    where: { id, status: 'COMPLETED', cashClosingId: null },
                    data: voidData,
                });
                if (res.count === 0) {
                    throw new ApiError(
                        409,
                        'لا يمكن إلغاء الإيصال لأنه تم إقفاله أو تعديله بالفعل',
                        'PAYMENT_VOID_CONFLICT',
                    );
                }
                return tx.payment.findUnique({ where: { id }, include: PAYMENT_INCLUDE });
            }
            return tx.payment.update({
                where: { id },
                data: voidData,
                include: PAYMENT_INCLUDE,
            });
        });
    } else {
        updated = await prisma.payment.update({
            where: { id },
            data: voidData,
            include: PAYMENT_INCLUDE,
        });
    }

    await logAudit({
        userId: actor.id,
        action: 'PAYMENT_VOIDED',
        entity: 'Payment',
        entityId: id,
        before: sanitizePaymentForAudit(before),
        after: sanitizePaymentForAudit(updated),
        ipAddress,
    });

    return updated;
}

// ---------------------------------------------------------------------------
// Paymob Online Checkout & HMAC-SHA512 Webhook
// ---------------------------------------------------------------------------

function resolvePaymobIntegrationIds(channel = 'BOTH') {
    const cardId = Number(env.paymobIntegrationId);
    const walletId = Number(env.paymobWalletIntegrationId);
    const validCard = Number.isInteger(cardId) && cardId > 0 ? cardId : null;
    const validWallet = Number.isInteger(walletId) && walletId > 0 ? walletId : null;

    if (channel === 'CARD') return validCard ? [validCard] : [];
    if (channel === 'WALLET') return validWallet ? [validWallet] : [];
    return [validCard, validWallet].filter(Boolean);
}

function splitName(fullName) {
    const parts = String(fullName || 'Student')
        .trim()
        .split(/\s+/);
    const first = parts[0] || 'Student';
    const last = parts.slice(1).join(' ') || 'Shaheen';
    return { first, last };
}

function formatInternationalEgyptPhone(phone) {
    const cleaned = String(phone || '').trim();
    if (cleaned.startsWith('+')) return cleaned;
    if (/^01\d{9}$/.test(cleaned)) return `+2${cleaned}`;
    return '+201000000000';
}

export async function createPaymobCheckout(actor, data, { ipAddress = null } = {}) {
    if (!env.paymobSecretKey || !env.paymobPublicKey) {
        throw new ApiError(503, 'إعدادات الدفع الإلكتروني (Paymob) غير مكتملة', 'PAYMOB_CONFIG');
    }

    const integrationIds = resolvePaymobIntegrationIds(data.paymentChannel);
    if (integrationIds.length === 0) {
        throw new ApiError(503, 'لا توجد قناة دفع مفعلة في Paymob', 'PAYMOB_CONFIG');
    }

    const { student, course } = await assertStudentAndCourse(actor, data.studentId, data.courseId);
    const resolvedDecimal = new Prisma.Decimal(
        data.amount !== undefined ? data.amount : course.fee,
    );
    if (!resolvedDecimal.gt(0)) {
        throw new ApiError(400, 'المبلغ غير صالح', 'VALIDATION_ERROR');
    }

    const payment = await createPaymentWithUniqueReceipt({
        studentId: data.studentId,
        courseId: data.courseId,
        branchId: student.branchId,
        amount: resolvedDecimal.toFixed(2),
        method: 'PAYMOB',
        status: 'PENDING',
        periodStart: parsePeriodBoundary(data.periodStart, false),
        periodEnd: parsePeriodBoundary(data.periodEnd, true),
        sessionsCount: data.sessionsCount ?? null,
        notes: data.notes ? String(data.notes).trim() : null,
        paidAt: new Date(),
        createdById: actor.id,
    });

    const { first, last } = splitName(student.name);
    const amountCents = new Prisma.Decimal(payment.amount).mul(100).toDecimalPlaces(0).toNumber();

    let intentionData;
    try {
        const res = await fetch(`${env.paymobBaseUrl}/v1/intention/`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Token ${env.paymobSecretKey}`,
            },
            body: JSON.stringify({
                amount: amountCents,
                currency: 'EGP',
                payment_methods: integrationIds,
                special_reference: payment.id,
                items: [
                    {
                        name: course.subject,
                        amount: amountCents,
                        quantity: 1,
                    },
                ],
                billing_data: {
                    first_name: first,
                    last_name: last,
                    email: `student.${student.id}@shaheen.local`,
                    phone_number: formatInternationalEgyptPhone(
                        student.parentPhone || student.phone,
                    ),
                },
                extras: { paymentId: payment.id, receiptNo: payment.receiptNo },
                redirection_url: `${env.clientUrl}/payments/paymob/callback`,
            }),
        });

        intentionData = await res.json();
        if (!res.ok || !intentionData?.client_secret) {
            throw new Error(intentionData?.detail || 'Paymob intention request failed');
        }
    } catch (error) {
        await prisma.payment.update({
            where: { id: payment.id },
            data: { status: 'FAILED' },
        });
        throw new ApiError(
            502,
            'تعذر إنشاء رابط الدفع الإلكتروني عبر Paymob',
            'PAYMOB_GATEWAY_ERROR',
            { reason: error?.message || 'Gateway error' },
        );
    }

    const gatewayOrderId = intentionData.intention_order_id
        ? String(intentionData.intention_order_id)
        : null;

    const updatedPayment = gatewayOrderId
        ? await prisma.payment.update({
              where: { id: payment.id },
              data: { gatewayOrderId },
              include: PAYMENT_INCLUDE,
          })
        : payment;

    await logAudit({
        userId: actor.id,
        action: 'PAYMOB_CHECKOUT_CREATED',
        entity: 'Payment',
        entityId: payment.id,
        after: {
            ...sanitizePaymentForAudit(updatedPayment),
            gatewayOrderId,
            integrationIds,
        },
        ipAddress,
    });

    const checkoutUrl = `${env.paymobBaseUrl}/unifiedcheckout/?publicKey=${encodeURIComponent(env.paymobPublicKey)}&clientSecret=${encodeURIComponent(intentionData.client_secret)}`;

    return {
        payment: updatedPayment,
        checkoutUrl,
        clientSecret: intentionData.client_secret,
    };
}

/**
 * Verifies Paymob's HMAC-SHA512 signature over transaction callback fields
 * (supports both nested POST webhook `obj` and flat GET redirect query params).
 */
export function verifyPaymobHmac(obj, receivedHmac, secret = env.paymobHmacSecret) {
    if (!secret || !receivedHmac || !obj || typeof obj !== 'object') return false;

    const orderId = obj.order && typeof obj.order === 'object' ? obj.order.id : obj.order;
    const sourcePan = obj.source_data?.pan ?? obj['source_data.pan'];
    const sourceSubType = obj.source_data?.sub_type ?? obj['source_data.sub_type'];
    const sourceType = obj.source_data?.type ?? obj['source_data.type'];

    const concatenated = [
        obj.amount_cents,
        obj.created_at,
        obj.currency,
        obj.error_occured,
        obj.has_parent_transaction,
        obj.id,
        obj.integration_id,
        obj.is_3d_secure,
        obj.is_auth,
        obj.is_capture,
        obj.is_refunded,
        obj.is_standalone_payment,
        obj.is_voided,
        orderId,
        obj.owner,
        obj.pending,
        sourcePan,
        sourceSubType,
        sourceType,
        obj.success,
    ]
        .map((v) => (v === undefined || v === null ? '' : String(v)))
        .join('');

    const expected = crypto.createHmac('sha512', secret).update(concatenated).digest('hex');
    const received = String(receivedHmac).trim().toLowerCase();

    if (expected.length !== received.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(received, 'utf8'));
}

function asBool(value) {
    return value === true || value === 'true';
}

export async function handlePaymobWebhook(payload, queryHmac = null, { ipAddress = null } = {}) {
    const obj = payload?.obj || payload;
    const hmac = queryHmac || payload?.hmac;

    if (!verifyPaymobHmac(obj, hmac)) {
        throw new ApiError(401, 'توقيع Paymob غير صالح', 'INVALID_SIGNATURE');
    }

    const txId = obj?.id !== undefined && obj?.id !== null ? String(obj.id) : null;
    const rawOrderId = obj?.order && typeof obj.order === 'object' ? obj.order.id : obj?.order;
    const orderId =
        rawOrderId !== undefined && rawOrderId !== null && rawOrderId !== ''
            ? String(rawOrderId)
            : null;
    const specialReference =
        obj?.order?.merchant_order_id ||
        obj?.merchant_order_id ||
        obj?.payment_key_claims?.extra?.paymentId ||
        obj?.extras?.paymentId ||
        null;

    const orFilters = [];
    if (specialReference) orFilters.push({ id: String(specialReference) });
    if (orderId) orFilters.push({ gatewayOrderId: orderId });
    if (txId) orFilters.push({ gatewayTransactionId: txId });

    if (orFilters.length === 0) {
        throw new ApiError(400, 'بيانات المعاملة غير مكتملة', 'VALIDATION_ERROR');
    }

    const payment = await prisma.payment.findFirst({
        where: { OR: orFilters },
        include: PAYMENT_INCLUDE,
    });

    if (!payment) {
        throw new ApiError(404, 'سجل الدفع غير موجود', 'RECORD_NOT_FOUND');
    }

    if (payment.status === 'VOIDED') {
        throw new ApiError(409, 'لا يمكن تعديل إيصال ملغي', 'PAYMENT_VOIDED');
    }

    // Idempotent handling: already completed or already recorded same transaction.
    if (
        payment.status === 'COMPLETED' ||
        (txId && payment.gatewayTransactionId === txId && payment.status !== 'PENDING')
    ) {
        return { processed: true, idempotent: true, payment };
    }

    if (asBool(obj.pending)) {
        return { processed: false, pending: true, payment };
    }

    const expectedAmountCents = new Prisma.Decimal(payment.amount)
        .mul(100)
        .toDecimalPlaces(0)
        .toNumber();
    if (
        (obj.amount_cents !== undefined &&
            obj.amount_cents !== null &&
            Number(obj.amount_cents) !== expectedAmountCents) ||
        (obj.currency && String(obj.currency).toUpperCase() !== 'EGP')
    ) {
        throw new ApiError(400, 'عدم تطابق مبلغ أو عملة المعاملة مع الإيصال', 'AMOUNT_MISMATCH');
    }

    const isSuccess = asBool(obj.success) && !asBool(obj.is_voided) && !asBool(obj.is_refunded);
    const nextStatus = isSuccess ? 'COMPLETED' : 'FAILED';

    const updated = await prisma.payment.update({
        where: { id: payment.id },
        data: {
            status: nextStatus,
            paidAt: isSuccess ? new Date() : payment.paidAt,
            gatewayOrderId: payment.gatewayOrderId || orderId,
            gatewayTransactionId: txId || payment.gatewayTransactionId,
        },
        include: PAYMENT_INCLUDE,
    });

    await logAudit({
        userId: payment.createdById,
        action: isSuccess ? 'PAYMOB_PAYMENT_COMPLETED' : 'PAYMOB_PAYMENT_FAILED',
        entity: 'Payment',
        entityId: payment.id,
        before: sanitizePaymentForAudit(payment),
        after: sanitizePaymentForAudit(updated),
        ipAddress,
    });

    if (isSuccess) {
        await sendReceiptNotification(updated);
    }

    return { processed: true, idempotent: false, payment: updated };
}
