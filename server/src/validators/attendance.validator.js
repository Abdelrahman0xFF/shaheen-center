import { z } from 'zod';
import { cairoDateStartUtc } from '../utils/dateTime.js';

// Member 4 (Mazen) — attendance request validation.

export const scanAttendanceSchema = z.object({
    sessionId: z.string().trim().min(1, 'معرف الحصة مطلوب').max(64, 'معرف الحصة غير صالح'),
    qrToken: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_-]{32}$/, 'كود QR غير صالح'),
});

export const manualAttendanceSchema = z.object({
    sessionId: z.string().trim().min(1, 'معرف الحصة مطلوب').max(64, 'معرف الحصة غير صالح'),
    studentId: z.string().trim().min(1, 'معرف الطالب مطلوب').max(64, 'معرف الطالب غير صالح'),
    reason: z
        .string()
        .trim()
        .min(1, 'سبب التحضير اليدوي مطلوب')
        .max(500, 'سبب التحضير اليدوي طويل جداً'),
});

export const sessionIdParamSchema = z.object({
    sessionId: z.string().trim().min(1, 'معرف الحصة مطلوب').max(64, 'معرف الحصة غير صالح'),
});

export const studentIdParamSchema = z.object({
    studentId: z.string().trim().min(1, 'معرف الطالب مطلوب').max(64, 'معرف الطالب غير صالح'),
});

export const receptionSessionsQuerySchema = z.object({
    date: z
        .string()
        .trim()
        .refine((value) => cairoDateStartUtc(value) !== null, 'تاريخ غير صالح')
        .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(100, 'نص البحث طويل جداً').optional(),
});
