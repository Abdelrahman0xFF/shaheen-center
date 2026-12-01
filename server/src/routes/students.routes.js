import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as studentsController from '../controllers/students.controller.js';

const router = Router();

const idParamSchema = z.object({
    id: z.string().min(1),
});

const createStudentSchema = z.object({
    branchId: z.string().min(1, 'الفرع مطلوب'),
    name: z.string().trim().min(2, 'اسم الطالب مطلوب'),
    phone: z.string().trim().min(10, 'رقم هاتف الطالب مطلوب'),
    parentPhone: z.string().trim().min(10, 'رقم هاتف ولي الأمر مطلوب'),
    parentName: z.string().trim().optional(),
    academicYear: z.string().trim().min(1, 'السنة الدراسية مطلوبة'),
    nationalId: z.string().trim().optional().or(z.literal('')),
    photoUrl: z.string().url().optional().or(z.literal('')),
});

const updateStudentSchema = z.object({
    name: z.string().trim().min(2).optional(),
    phone: z.string().trim().min(10).optional(),
    parentPhone: z.string().trim().min(10).optional(),
    parentName: z.string().trim().optional(),
    academicYear: z.string().trim().min(1).optional(),
    nationalId: z.string().trim().optional().or(z.literal('')),
    photoUrl: z.string().url().optional().or(z.literal('')),
});

// Member 3 (Marco) — FR-STU-01..10, AC-06
router.use(authenticate, enforceBranchScope);

router.get(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    studentsController.listStudents,
);
router.post(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ body: createStudentSchema }),
    studentsController.createStudent,
);
router.get(
    '/:id',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ params: idParamSchema }),
    studentsController.getStudentProfile,
);
router.patch(
    '/:id',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: idParamSchema, body: updateStudentSchema }),
    studentsController.updateStudent,
);
router.delete(
    '/:id',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ params: idParamSchema }),
    studentsController.softDeleteStudent,
);
router.post(
    '/:id/regenerate-qr',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: idParamSchema }),
    studentsController.regenerateQr,
);
router.get(
    '/:id/qr-card',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: idParamSchema }),
    studentsController.getQrCardData,
);

export default router;
