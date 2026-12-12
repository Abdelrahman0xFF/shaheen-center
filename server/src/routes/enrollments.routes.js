import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as enrollmentsController from '../controllers/enrollments.controller.js';

const router = Router();

const idParamSchema = z.object({
    id: z.string().min(1),
});

const enrollSchema = z.object({
    studentId: z.string().min(1, 'الطالب مطلوب'),
    groupId: z.string().min(1, 'المجموعة مطلوبة'),
    capacityOverrideReason: z.string().trim().optional(),
});

const statusSchema = z.object({
    status: z.enum(['ACTIVE', 'PAUSED', 'ENDED']),
});

const transferSchema = z.object({
    targetGroupId: z.string().min(1, 'المجموعة المستهدفة مطلوبة'),
    capacityOverrideReason: z.string().trim().optional(),
});

// Member 3 (Marco) — FR-ENR-01..03, FR-ORG-06
router.use(authenticate, enforceBranchScope);

router.get(
    '/available-groups',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    enrollmentsController.getAvailableGroups,
);
router.get(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    enrollmentsController.listEnrollments,
);
router.post(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ body: enrollSchema }),
    enrollmentsController.enrollStudent,
);
router.patch(
    '/:id/status',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: idParamSchema, body: statusSchema }),
    enrollmentsController.updateEnrollmentStatus,
);
router.post(
    '/:id/transfer',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: idParamSchema, body: transferSchema }),
    enrollmentsController.transferStudent,
);

export default router;
