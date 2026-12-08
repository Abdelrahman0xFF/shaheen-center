import { z } from 'zod';
import { normalizeEgyptianPhone } from '../utils/phone.js';
import { MAX_PASSWORD_BYTES, passwordByteLength } from '../utils/password.js';

const trimmed = z.string().trim();
const EMAIL_MAX_LENGTH = 254;
const PAY_TYPES = ['PERCENTAGE', 'PER_SESSION', 'MONTHLY_SALARY'];

const phoneSchema = trimmed
    .refine((v) => normalizeEgyptianPhone(v) !== null, 'رقم موبايل مصري غير صالح')
    .transform((v) => normalizeEgyptianPhone(v));

const usernameSchema = trimmed
    .max(EMAIL_MAX_LENGTH, 'البريد الإلكتروني طويل جداً')
    .email('البريد الإلكتروني غير صالح')
    .transform((v) => v.toLowerCase());

const passwordSchema = z
    .string()
    .min(12, 'كلمة المرور يجب أن تكون 12 حرفاً على الأقل')
    .refine(
        (v) => passwordByteLength(v) <= MAX_PASSWORD_BYTES,
        `كلمة المرور يجب ألا تتجاوز ${MAX_PASSWORD_BYTES} بايت`,
    );

const payValueSchema = z.coerce
    .number({ invalid_type_error: 'قيمة الأجر غير صالحة' })
    .finite('قيمة الأجر غير صالحة')
    .min(0, 'قيمة الأجر لا يمكن أن تكون سالبة')
    .max(9999999.99, 'قيمة الأجر تتجاوز الحد المسموح');

const optionalBooleanQuery = z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional();

export const instructorIdParamSchema = z.object({
    id: trimmed.min(1, 'معرف المدرس مطلوب').max(128),
});

export const listInstructorsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: trimmed.max(200).optional().default(''),
    subject: trimmed.max(120).optional(),
    isActive: optionalBooleanQuery,
});

export const createInstructorSchema = z
    .object({
        userId: trimmed.min(1).max(128).optional(),
        name: trimmed.min(2, 'اسم المدرس مطلوب').max(120).optional(),
        phone: phoneSchema.optional(),
        username: z
            .union([usernameSchema, z.literal(''), z.null()])
            .transform((v) => (v === '' ? null : v))
            .optional(),
        password: passwordSchema.optional(),
        subject: trimmed.min(2, 'المادة مطلوبة').max(120),
        payType: z.enum(PAY_TYPES).default('PERCENTAGE'),
        payValue: payValueSchema.default(0),
        bio: trimmed.max(500).optional().nullable(),
        isActive: z.boolean().optional().default(true),
    })
    .superRefine((data, ctx) => {
        if (!data.userId) {
            if (!data.name) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['name'],
                    message: 'اسم المدرس مطلوب عند إنشاء حساب جديد',
                });
            }
            if (!data.phone) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['phone'],
                    message: 'رقم الموبايل مطلوب عند إنشاء حساب جديد',
                });
            }
            if (!data.password) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['password'],
                    message: 'كلمة المرور مطلوبة عند إنشاء حساب جديد',
                });
            }
        }

        if (data.payType === 'PERCENTAGE' && data.payValue > 100) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['payValue'],
                message: 'النسبة المئوية يجب ألا تتجاوز 100%',
            });
        }
    });

export const updateInstructorSchema = z
    .object({
        name: trimmed.min(2, 'اسم المدرس مطلوب').max(120).optional(),
        phone: phoneSchema.optional(),
        username: z
            .union([usernameSchema, z.literal(''), z.null()])
            .transform((v) => (v === '' ? null : v))
            .optional(),
        subject: trimmed.min(2, 'المادة مطلوبة').max(120).optional(),
        payType: z.enum(PAY_TYPES).optional(),
        payValue: payValueSchema.optional(),
        bio: trimmed.max(500).optional().nullable(),
        isActive: z.boolean().optional(),
    })
    .refine((v) => Object.keys(v).length > 0, 'لا توجد بيانات للتحديث')
    .superRefine((data, ctx) => {
        if (data.payType === 'PERCENTAGE' && data.payValue !== undefined && data.payValue > 100) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['payValue'],
                message: 'النسبة المئوية يجب ألا تتجاوز 100%',
            });
        }
    });

export const INSTRUCTOR_PAY_TYPES = PAY_TYPES;
