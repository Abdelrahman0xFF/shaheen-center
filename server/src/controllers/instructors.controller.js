import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { getClientIp } from '../utils/requestContext.js';
import * as instructorsService from '../services/instructors.service.js';

// Member 2 (George) — FR-ORG-03
export const listInstructors = asyncHandler(async (req, res) => {
    const { items, meta } = await instructorsService.listInstructors(req.user, req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب المدرسين' });
});

export const createInstructor = asyncHandler(async (req, res) => {
    const instructor = await instructorsService.createInstructor(req.user, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, {
        data: instructor,
        message: 'تم إضافة المدرس',
        statusCode: 201,
    });
});

export const updateInstructor = asyncHandler(async (req, res) => {
    const instructor = await instructorsService.updateInstructor(
        req.user,
        req.params.id,
        req.body,
        { ipAddress: getClientIp(req) },
    );
    return sendSuccess(res, { data: instructor, message: 'تم تحديث بيانات المدرس' });
});
