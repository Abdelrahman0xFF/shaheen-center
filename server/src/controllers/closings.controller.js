import { asyncHandler } from '../utils/asyncHandler.js';
import { getClientIp } from '../utils/requestContext.js';
import { sendSuccess } from '../utils/response.js';
import * as closingsService from '../services/closings.service.js';

// Member 5 (3ATEF) — FR-PAY-07
export const previewDailyClosing = asyncHandler(async (req, res) => {
    const preview = await closingsService.previewDailyClosing(req.user, req.query);
    return sendSuccess(res, { data: preview, message: 'تم جلب معاينة اليومية' });
});

export const confirmDailyClosing = asyncHandler(async (req, res) => {
    const closing = await closingsService.confirmDailyClosing(req.user, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: closing, message: 'تم تأكيد وقفل اليومية', statusCode: 201 });
});

export const listClosings = asyncHandler(async (req, res) => {
    const { items, meta } = await closingsService.listClosings(req.user, req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب سجل اليوميات' });
});
