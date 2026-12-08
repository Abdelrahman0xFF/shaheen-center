import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { getClientIp } from '../utils/requestContext.js';
import * as groupsService from '../services/groups.service.js';

// Member 2 (George) — FR-ORG-04, FR-ORG-05 (AC-04), FR-ORG-07
export const listGroups = asyncHandler(async (req, res) => {
    const { items, meta } = await groupsService.listGroups(req.user, req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب المجموعات' });
});

export const createGroup = asyncHandler(async (req, res) => {
    const group = await groupsService.createGroup(req.user, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: group, message: 'تم إنشاء المجموعة', statusCode: 201 });
});

export const updateGroup = asyncHandler(async (req, res) => {
    const group = await groupsService.updateGroup(req.user, req.params.id, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: group, message: 'تم تحديث المجموعة' });
});

export const generateSessions = asyncHandler(async (req, res) => {
    const summary = await groupsService.generateSessions(req.user, req.params.id, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, {
        data: summary,
        message:
            summary.createdCount > 0
                ? `تم توليد ${summary.createdCount} حصة بنجاح`
                : 'لم يتم إضافة حصص جديدة',
        statusCode: 201,
    });
});
