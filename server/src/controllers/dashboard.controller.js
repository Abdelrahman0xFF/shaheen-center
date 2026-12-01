import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import * as dashboardService from '../services/dashboard.service.js';

// Member 5 (3ATEF) — FR-ADM-10 lite
export const getDashboardSummary = asyncHandler(async (req, res) => {
    const summary = await dashboardService.getDashboardSummary(req.user, req.query);
    return sendSuccess(res, { data: summary, message: 'تم جلب ملخص لوحة التحكم' });
});
