import { z } from 'zod';

const trimmed = z.string().trim();
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SESSION_STATUSES = ['SCHEDULED', 'CANCELLED', 'RESCHEDULED', 'CLOSED'];

function timeToMinutes(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
}

function isValidCalendarDate(value) {
    if (!DATE_ONLY_RE.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const probe = new Date(Date.UTC(y, m - 1, d));
    return (
        probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d
    );
}

const dateSchema = trimmed.refine(isValidCalendarDate, 'صيغة التاريخ يجب أن تكون YYYY-MM-DD');
const timeSchema = trimmed.regex(TIME_RE, 'صيغة الوقت يجب أن تكون HH:MM (24 ساعة)');

export const sessionIdParamSchema = z.object({
    id: trimmed.min(1, 'معرف الحصة مطلوب').max(128),
});

export const listSessionsQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        date: dateSchema.optional(),
        from: dateSchema.optional(),
        to: dateSchema.optional(),
        today: z
            .enum(['true', 'false', '1', '0'])
            .transform((v) => v === 'true' || v === '1')
            .optional(),
        branchId: trimmed.max(128).optional(),
        groupId: trimmed.max(128).optional(),
        roomId: trimmed.max(128).optional(),
        instructorId: trimmed.max(128).optional(),
        status: z.enum(SESSION_STATUSES).optional(),
    })
    .superRefine((data, ctx) => {
        if (data.from && data.to && data.from > data.to) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['to'],
                message: 'تاريخ البداية يجب أن يسبق أو يساوي تاريخ النهاية',
            });
        }
    });

export const cancelSessionSchema = z.object({
    reason: trimmed.min(2, 'سبب الإلغاء مطلوب').max(300),
});

export const rescheduleSessionSchema = z
    .object({
        date: dateSchema,
        startTime: timeSchema,
        endTime: timeSchema,
        roomId: trimmed
            .max(128)
            .optional()
            .transform((v) => (v === '' ? undefined : v)),
        reason: trimmed.max(300).optional(),
    })
    .refine((data) => timeToMinutes(data.startTime) < timeToMinutes(data.endTime), {
        message: 'وقت البداية يجب أن يسبق وقت النهاية',
        path: ['endTime'],
    });
