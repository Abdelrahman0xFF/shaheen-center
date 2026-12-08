import { z } from 'zod';

const trimmed = z.string().trim();

const feeSchema = z.coerce
    .number({ invalid_type_error: 'قيمة الاشتراك غير صالحة' })
    .finite('قيمة الاشتراك غير صالحة')
    .min(0, 'قيمة الاشتراك لا يمكن أن تكون سالبة')
    .max(9999999.99, 'قيمة الاشتراك تتجاوز الحد المسموح');

const optionalBooleanQuery = z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional();

export const courseIdParamSchema = z.object({
    id: trimmed.min(1, 'معرف المادة مطلوب').max(128),
});

export const listCoursesQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: trimmed.max(200).optional().default(''),
    instructorId: trimmed.max(128).optional(),
    academicYear: trimmed.max(120).optional(),
    isActive: optionalBooleanQuery,
});

export const createCourseSchema = z.object({
    instructorId: trimmed.min(1, 'المدرس مطلوب').max(128),
    subject: trimmed.min(2, 'اسم المادة مطلوب').max(120),
    academicYear: trimmed.min(2, 'السنة الدراسية مطلوبة').max(120),
    fee: feeSchema,
    isActive: z.boolean().optional().default(true),
});

export const updateCourseSchema = z
    .object({
        instructorId: trimmed.min(1, 'المدرس مطلوب').max(128).optional(),
        subject: trimmed.min(2, 'اسم المادة مطلوب').max(120).optional(),
        academicYear: trimmed.min(2, 'السنة الدراسية مطلوبة').max(120).optional(),
        fee: feeSchema.optional(),
        isActive: z.boolean().optional(),
    })
    .refine((v) => Object.keys(v).length > 0, 'لا توجد بيانات للتحديث');
