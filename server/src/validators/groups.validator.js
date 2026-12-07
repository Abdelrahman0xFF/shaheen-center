import { z } from 'zod';

const trimmed = z.string().trim();
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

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

const optionalBooleanQuery = z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional();

const daysOfWeekSchema = z
    .array(z.coerce.number().int().min(0, 'اليوم غير صالح').max(6, 'اليوم غير صالح'))
    .min(1, 'اختر يوماً واحداً على الأقل')
    .max(7, 'الحد الأقصى 7 أيام')
    .transform((days) => [...new Set(days)].sort((a, b) => a - b));

const timeSchema = trimmed.regex(TIME_RE, 'صيغة الوقت يجب أن تكون HH:MM (24 ساعة)');

const dateSchema = trimmed.refine(isValidCalendarDate, 'صيغة التاريخ يجب أن تكون YYYY-MM-DD');

export const groupIdParamSchema = z.object({
    id: trimmed.min(1, 'معرف المجموعة مطلوب').max(128),
});

export const listGroupsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: trimmed.max(200).optional().default(''),
    branchId: trimmed.max(128).optional(),
    roomId: trimmed.max(128).optional(),
    courseId: trimmed.max(128).optional(),
    instructorId: trimmed.max(128).optional(),
    academicTermId: trimmed.max(128).optional(),
    isActive: optionalBooleanQuery,
});

export const createGroupSchema = z
    .object({
        courseId: trimmed.min(1, 'المادة مطلوبة').max(128),
        roomId: trimmed.min(1, 'القاعة مطلوبة').max(128),
        academicTermId: trimmed
            .max(128)
            .optional()
            .nullable()
            .transform((v) => (v === '' ? null : v)),
        name: trimmed.min(2, 'اسم المجموعة مطلوب').max(120),
        daysOfWeek: daysOfWeekSchema,
        startTime: timeSchema,
        endTime: timeSchema,
        capacity: z.coerce.number().int().min(1, 'السعة يجب أن تكون 1 على الأقل').max(500),
        isActive: z.boolean().optional().default(true),
    })
    .refine((data) => timeToMinutes(data.startTime) < timeToMinutes(data.endTime), {
        message: 'وقت البداية يجب أن يسبق وقت النهاية',
        path: ['endTime'],
    });

export const updateGroupSchema = z
    .object({
        courseId: trimmed.min(1, 'المادة مطلوبة').max(128).optional(),
        roomId: trimmed.min(1, 'القاعة مطلوبة').max(128).optional(),
        academicTermId: trimmed
            .max(128)
            .optional()
            .nullable()
            .transform((v) => (v === '' ? null : v)),
        name: trimmed.min(2, 'اسم المجموعة مطلوب').max(120).optional(),
        daysOfWeek: daysOfWeekSchema.optional(),
        startTime: timeSchema.optional(),
        endTime: timeSchema.optional(),
        capacity: z.coerce.number().int().min(1).max(500).optional(),
        isActive: z.boolean().optional(),
    })
    .refine((v) => Object.keys(v).length > 0, 'لا توجد بيانات للتحديث')
    .superRefine((data, ctx) => {
        if (
            data.startTime &&
            data.endTime &&
            timeToMinutes(data.startTime) >= timeToMinutes(data.endTime)
        ) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['endTime'],
                message: 'وقت البداية يجب أن يسبق وقت النهاية',
            });
        }
    });

export const generateSessionsSchema = z
    .object({
        fromDate: dateSchema.optional(),
        toDate: dateSchema.optional(),
        academicTermId: trimmed
            .max(128)
            .optional()
            .nullable()
            .transform((v) => (v === '' ? null : v)),
    })
    .superRefine((data, ctx) => {
        const hasFrom = Boolean(data.fromDate);
        const hasTo = Boolean(data.toDate);
        if (hasFrom !== hasTo) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: [hasFrom ? 'toDate' : 'fromDate'],
                message: 'يجب تحديد تاريخ البداية والنهاية معاً',
            });
            return;
        }
        if (hasFrom && hasTo && data.fromDate > data.toDate) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['toDate'],
                message: 'تاريخ البداية يجب أن يسبق أو يساوي تاريخ النهاية',
            });
        }
    });
