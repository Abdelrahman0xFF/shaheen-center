import { z } from 'zod';
import { cairoDateStartUtc } from '../utils/dateTime.js';

const trimmed = z.string().trim();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const dateOnly = trimmed.refine(
    (v) => DATE_RE.test(v) && cairoDateStartUtc(v) !== null,
    'تاريخ غير صالح (YYYY-MM-DD)',
);

const optionalDateTime = trimmed
    .refine((v) => !Number.isNaN(Date.parse(v)), 'تاريخ غير صالح')
    .optional()
    .nullable();

export const PAYMENT_METHODS = ['CASH', 'VODAFONE_CASH', 'INSTAPAY', 'CARD', 'PAYMOB', 'OTHER'];
export const MANUAL_PAYMENT_METHODS = ['CASH', 'VODAFONE_CASH', 'INSTAPAY', 'CARD', 'OTHER'];
export const PAYMENT_STATUSES = ['PENDING', 'COMPLETED', 'FAILED', 'VOIDED'];
export const PAYMOB_CHANNELS = ['BOTH', 'CARD', 'WALLET'];

export const paymentIdParamSchema = z.object({ id: trimmed.min(1).max(128) });
export const studentIdParamSchema = z.object({ studentId: trimmed.min(1).max(128) });

export const subscriptionQuerySchema = z.object({
    courseId: trimmed.min(1, 'معرف الكورس مطلوب').max(128),
});

export const listPaymentsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: trimmed.max(200).optional().default(''),
    branchId: trimmed.max(128).optional(),
    studentId: trimmed.max(128).optional(),
    courseId: trimmed.max(128).optional(),
    method: z.enum(PAYMENT_METHODS).optional(),
    status: z.enum(PAYMENT_STATUSES).optional(),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
});

export const createPaymentSchema = z
    .object({
        studentId: trimmed.min(1, 'اختر الطالب').max(128),
        courseId: trimmed.min(1, 'اختر الكورس').max(128),
        amount: z.coerce
            .number()
            .positive('المبلغ يجب أن يكون أكبر من صفر')
            .max(1000000, 'المبلغ أكبر من المسموح'),
        method: z.enum(MANUAL_PAYMENT_METHODS).default('CASH'),
        periodStart: optionalDateTime,
        periodEnd: optionalDateTime,
        sessionsCount: z.coerce.number().int().min(1).max(365).optional().nullable(),
        notes: trimmed.max(500).optional().nullable(),
    })
    .refine(
        (v) =>
            !v.periodStart ||
            !v.periodEnd ||
            new Date(v.periodStart).getTime() <= new Date(v.periodEnd).getTime(),
        'تاريخ نهاية الاشتراك يجب أن يكون بعد أو يساوي البداية',
    );

export const voidPaymentSchema = z.object({
    reason: trimmed.min(2, 'سبب الإلغاء مطلوب').max(300),
});

export const paymobCheckoutSchema = z
    .object({
        studentId: trimmed.min(1, 'اختر الطالب').max(128),
        courseId: trimmed.min(1, 'اختر الكورس').max(128),
        amount: z.coerce
            .number()
            .positive('المبلغ يجب أن يكون أكبر من صفر')
            .max(1000000, 'المبلغ أكبر من المسموح')
            .optional(),
        paymentChannel: z.enum(PAYMOB_CHANNELS).default('BOTH'),
        periodStart: optionalDateTime,
        periodEnd: optionalDateTime,
        sessionsCount: z.coerce.number().int().min(1).max(365).optional().nullable(),
        notes: trimmed.max(500).optional().nullable(),
    })
    .refine(
        (v) =>
            !v.periodStart ||
            !v.periodEnd ||
            new Date(v.periodStart).getTime() <= new Date(v.periodEnd).getTime(),
        'تاريخ نهاية الاشتراك يجب أن يكون بعد أو يساوي البداية',
    );
