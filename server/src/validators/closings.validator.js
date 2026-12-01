import { z } from 'zod';
import { cairoDateStartUtc } from '../utils/dateTime.js';

const trimmed = z.string().trim();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const dateOnly = trimmed.refine(
    (v) => DATE_RE.test(v) && cairoDateStartUtc(v) !== null,
    'تاريخ غير صالح (YYYY-MM-DD)',
);

export const previewClosingQuerySchema = z.object({
    branchId: trimmed.max(128).optional(),
    date: dateOnly.optional(),
});

export const confirmClosingSchema = z.object({
    branchId: trimmed.max(128).optional(),
    date: dateOnly.optional(),
    notes: trimmed.max(500).optional().nullable(),
});

export const listClosingsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    branchId: trimmed.max(128).optional(),
    secretaryId: trimmed.max(128).optional(),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
});
