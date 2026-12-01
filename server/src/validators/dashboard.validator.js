import { z } from 'zod';

const trimmed = z.string().trim();

export const dashboardSummaryQuerySchema = z.object({
    branchId: trimmed.max(128).optional(),
});
