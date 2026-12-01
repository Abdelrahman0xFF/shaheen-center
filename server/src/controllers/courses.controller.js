import { asyncHandler } from '../utils/asyncHandler.js';
import { notImplemented } from '../utils/notImplemented.js';
import { sendSuccess } from '../utils/response.js';
import * as coursesService from '../services/courses.service.js';

// Member 2 (George)
export const listCourses = asyncHandler(async (req, res) => {
    const { items, meta } = await coursesService.listCourses(req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب الكورسات' });
});
export const createCourse = notImplemented('Member 2 (George)', 'POST /api/courses');
export const updateCourse = notImplemented('Member 2 (George)', 'PATCH /api/courses/:id');
