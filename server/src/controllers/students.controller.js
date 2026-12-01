import * as studentsService from '../services/students.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';

export const listStudents = asyncHandler(async (req, res) => {
    const { items, meta } = await studentsService.listStudents(
        req.query,
        req.user,
        req.branchScope,
    );
    return sendSuccess(res, { data: items, meta });
});

export const createStudent = asyncHandler(async (req, res) => {
    const student = await studentsService.createStudent(req.body, req.user, req.branchScope);
    return sendSuccess(res, {
        statusCode: 201,
        message: 'تم تسجيل الطالب بنجاح',
        data: student,
    });
});

export const getStudentProfile = asyncHandler(async (req, res) => {
    const student = await studentsService.getStudentProfile(
        req.params.id,
        req.user,
        req.branchScope,
    );
    return sendSuccess(res, { data: student });
});

export const updateStudent = asyncHandler(async (req, res) => {
    const student = await studentsService.updateStudent(
        req.params.id,
        req.body,
        req.user,
        req.branchScope,
    );
    return sendSuccess(res, {
        message: 'تم تحديث بيانات الطالب بنجاح',
        data: student,
    });
});

export const softDeleteStudent = asyncHandler(async (req, res) => {
    const result = await studentsService.softDeleteStudent(
        req.params.id,
        req.user,
        req.branchScope,
    );
    return sendSuccess(res, {
        message: 'تم حذف الطالب بنجاح',
        data: result,
    });
});

export const regenerateQr = asyncHandler(async (req, res) => {
    const result = await studentsService.regenerateQr(req.params.id, req.user, req.branchScope);
    return sendSuccess(res, {
        message: 'تم تجديد كود الـ QR بنجاح',
        data: result,
    });
});

export const getQrCardData = asyncHandler(async (req, res) => {
    const data = await studentsService.getQrCardData(req.params.id, req.user, req.branchScope);
    return sendSuccess(res, { data });
});
