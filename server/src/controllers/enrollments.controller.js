import * as enrollmentsService from '../services/enrollments.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';

export const getAvailableGroups = asyncHandler(async (req, res) => {
    const groups = await enrollmentsService.getAvailableGroups(req.branchScope);
    return sendSuccess(res, { data: groups });
});

export const listEnrollments = asyncHandler(async (req, res) => {
    const { items, meta } = await enrollmentsService.listEnrollments(req.query, req.branchScope);
    return sendSuccess(res, { data: items, meta });
});

export const enrollStudent = asyncHandler(async (req, res) => {
    const enrollment = await enrollmentsService.enrollStudent(req.body, req.user, req.branchScope);
    return sendSuccess(res, {
        statusCode: 201,
        message: 'تم تسكين الطالب في المجموعة بنجاح',
        data: enrollment,
    });
});

export const updateEnrollmentStatus = asyncHandler(async (req, res) => {
    const enrollment = await enrollmentsService.updateEnrollmentStatus(
        req.params.id,
        req.body,
        req.user,
        req.branchScope,
    );
    return sendSuccess(res, {
        message: 'تم تحديث حالة الاشتراك بنجاح',
        data: enrollment,
    });
});

export const transferStudent = asyncHandler(async (req, res) => {
    const enrollment = await enrollmentsService.transferStudent(
        req.params.id,
        req.body,
        req.user,
        req.branchScope,
    );
    return sendSuccess(res, {
        message: 'تم نقل الطالب إلى المجموعة الجديدة بنجاح',
        data: enrollment,
    });
});
