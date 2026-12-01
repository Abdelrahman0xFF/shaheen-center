import { z } from 'zod';

const trimmed = z.string().trim();

export const NOTIFICATION_TYPES = [
    'ARRIVAL',
    'ABSENCE',
    'PAYMENT_RECEIPT',
    'SESSION_CHANGE',
    'ANNOUNCEMENT',
];
export const NOTIFICATION_STATUSES = ['QUEUED', 'SENT', 'SENT_MOCK', 'FAILED'];

export const listNotificationsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    studentId: trimmed.max(128).optional(),
    type: z.enum(NOTIFICATION_TYPES).optional(),
    status: z.enum(NOTIFICATION_STATUSES).optional(),
    search: trimmed.max(200).optional().default(''),
});

export const templateIdParamSchema = z.object({ id: trimmed.min(1).max(128) });

export const updateTemplateSchema = z
    .object({
        title: trimmed.min(1, 'عنوان القالب مطلوب').max(150).optional(),
        body: trimmed.min(1, 'نص القالب مطلوب').max(1000).optional(),
        isActive: z.boolean().optional(),
    })
    .refine((v) => Object.keys(v).length > 0, 'لا توجد بيانات للتحديث');
