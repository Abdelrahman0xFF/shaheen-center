import * as attendanceService from '../services/attendance.service.js';
import { notImplemented } from '../utils/notImplemented.js';
import { asyncHandler } from '../utils/asyncHandler.js';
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

export const markManualAttendance = notImplemented(
    'Member 4 (Mazen)',
    'POST /api/attendance/manual',
);
export const closeSessionAttendance = notImplemented(
    'Member 4 (Mazen)',
    'POST /api/attendance/sessions/:sessionId/close',
);
export const getSessionAttendanceSheet = notImplemented(
    'Member 4 (Mazen)',
    'GET /api/attendance/sessions/:sessionId',
);
export const getStudentAttendanceSummary = notImplemented(
    'Member 4 (Mazen)',
    'GET /api/attendance/students/:studentId/summary',
);
