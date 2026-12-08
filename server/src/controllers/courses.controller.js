import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { getClientIp } from '../utils/requestContext.js';
import * as coursesService from '../services/courses.service.js';

// Member 2 (George) — FR-ORG-03
export const listCourses = asyncHandler(async (req, res) => {
    const { items, meta } = await coursesService.listCourses(req.user, req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب المواد الدراسية' });
});

export const createCourse = asyncHandler(async (req, res) => {
    const course = await coursesService.createCourse(req.user, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, {
        data: course,
        message: 'تم إنشاء المادة الدراسية',
        statusCode: 201,
    });
});

export const updateCourse = asyncHandler(async (req, res) => {
    const course = await coursesService.updateCourse(req.user, req.params.id, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: course, message: 'تم تحديث المادة الدراسية' });
});
