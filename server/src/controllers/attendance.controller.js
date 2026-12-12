import * as attendanceService from '../services/attendance.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getClientIp } from '../utils/requestContext.js';
import { sendSuccess } from '../utils/response.js';

// Member 4 (Mazen)
export const scanQr = asyncHandler(async (req, res) => {
    const result = await attendanceService.scanQr(req.body, req.user, req.branchScope);

    return sendSuccess(res, {
        statusCode: 201,
        message: 'تم تسجيل الحضور بنجاح',
        data: result,
    });
});

export const getReceptionSessions = asyncHandler(async (req, res) => {
    const { items, meta } = await attendanceService.getReceptionSessions(
        req.query,
        req.branchScope,
    );

    return sendSuccess(res, { data: items, meta });
});

export const markManualAttendance = asyncHandler(async (req, res) => {
    const result = await attendanceService.markManualAttendance(
        req.body,
        req.user,
        req.branchScope,
        { ipAddress: getClientIp(req) },
    );

    return sendSuccess(res, {
        statusCode: 201,
        message: 'تم تسجيل الحضور يدوياً بنجاح',
        data: result,
    });
});

export const closeSessionAttendance = asyncHandler(async (req, res) => {
    const result = await attendanceService.closeSessionAttendance(
        req.params.sessionId,
        req.user,
        req.branchScope,
        { ipAddress: getClientIp(req) },
    );

    return sendSuccess(res, {
        message: 'تم إغلاق الحصة وتسجيل الغياب',
        data: result,
    });
});
export const getSessionAttendanceSheet = asyncHandler(async (req, res) => {
    const result = await attendanceService.getSessionAttendanceSheet(
        req.params.sessionId,
        req.user,
        req.branchScope,
    );

    return sendSuccess(res, {
        message: 'تم جلب كشف حضور الحصة',
        data: result,
    });
});
export const getStudentAttendanceSummary = asyncHandler(async (req, res) => {
    const result = await attendanceService.getStudentAttendanceSummary(
        req.params.studentId,
        req.user,
        req.branchScope,
    );

    return sendSuccess(res, {
        message: 'تم جلب ملخص حضور الطالب',
        data: result,
    });
});
