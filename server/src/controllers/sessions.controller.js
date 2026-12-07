import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { getClientIp } from '../utils/requestContext.js';
import * as sessionsService from '../services/sessions.service.js';

// Member 2 (George) — FR-ORG-07, FR-ORG-08
export const listSessions = asyncHandler(async (req, res) => {
    const { items, meta } = await sessionsService.listSessions(req.user, req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب الحصص' });
});

export const getSessionById = asyncHandler(async (req, res) => {
    const session = await sessionsService.getSessionById(req.user, req.params.id);
    return sendSuccess(res, { data: session, message: 'تم جلب بيانات الحصة' });
});

export const cancelSession = asyncHandler(async (req, res) => {
    const session = await sessionsService.cancelSession(req.user, req.params.id, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: session, message: 'تم إلغاء الحصة وإخطار أولياء الأمور' });
});

export const rescheduleSession = asyncHandler(async (req, res) => {
    const session = await sessionsService.rescheduleSession(req.user, req.params.id, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, {
        data: session,
        message: 'تم تعديل موعد الحصة وإخطار أولياء الأمور',
    });
});
