import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { scanRateLimiter } from '../middlewares/rateLimiter.js';
import { validate } from '../middlewares/validate.js';
import * as attendanceController from '../controllers/attendance.controller.js';
import {
    manualAttendanceSchema,
    receptionSessionsQuerySchema,
    scanAttendanceSchema,
    sessionIdParamSchema,
    studentIdParamSchema,
} from '../validators/attendance.validator.js';

const router = Router();

// Member 4 (Mazen) — FR-ATT-01..08, FR-REC-01..05, AC-01, AC-02
router.use(authenticate, enforceBranchScope);

router.post(
    '/scan',
    scanRateLimiter,
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ body: scanAttendanceSchema }),
    attendanceController.scanQr,
);
router.get(
    '/reception/sessions',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ query: receptionSessionsQuerySchema }),
    attendanceController.getReceptionSessions,
);
router.post(
    '/manual',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ body: manualAttendanceSchema }),
    attendanceController.markManualAttendance,
);
router.post(
    '/sessions/:sessionId/close',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ params: sessionIdParamSchema }),
    attendanceController.closeSessionAttendance,
);
router.get(
    '/sessions/:sessionId',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ params: sessionIdParamSchema }),
    attendanceController.getSessionAttendanceSheet,
);
router.get(
    '/students/:studentId/summary',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ params: studentIdParamSchema }),
    attendanceController.getStudentAttendanceSummary,
);

export default router;
