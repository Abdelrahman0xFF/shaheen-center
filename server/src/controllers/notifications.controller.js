import { asyncHandler } from '../utils/asyncHandler.js';
import { getClientIp } from '../utils/requestContext.js';
import { sendSuccess } from '../utils/response.js';
import * as notificationsService from '../services/notifications.service.js';

// Member 5 (3ATEF) — FR-NTF-03, 11, 13
export const listNotifications = asyncHandler(async (req, res) => {
    const { items, meta } = await notificationsService.listNotifications(req.user, req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب سجل الرسائل' });
});

export const listTemplates = asyncHandler(async (_req, res) => {
    const templates = await notificationsService.listTemplates();
    return sendSuccess(res, { data: templates, message: 'تم جلب قوالب الرسائل' });
});

export const updateTemplate = asyncHandler(async (req, res) => {
    const template = await notificationsService.updateTemplate(req.user, req.params.id, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: template, message: 'تم تحديث القالب' });
});
