import { asyncHandler } from '../utils/asyncHandler.js';
import { notImplemented } from '../utils/notImplemented.js';
import { sendSuccess } from '../utils/response.js';
import * as studentsService from '../services/students.service.js';

// Member 3 (Marco)
export const listStudents = asyncHandler(async (req, res) => {
    const { items, meta } = await studentsService.listStudents(req.user, req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب الطلاب' });
});
export const createStudent = notImplemented('Member 3 (Marco)', 'POST /api/students');
export const getStudentProfile = notImplemented('Member 3 (Marco)', 'GET /api/students/:id');
export const updateStudent = notImplemented('Member 3 (Marco)', 'PATCH /api/students/:id');
export const softDeleteStudent = notImplemented('Member 3 (Marco)', 'DELETE /api/students/:id');
export const regenerateQr = notImplemented(
    'Member 3 (Marco)',
    'POST /api/students/:id/regenerate-qr',
);
export const getQrCardData = notImplemented('Member 3 (Marco)', 'GET /api/students/:id/qr-card');
