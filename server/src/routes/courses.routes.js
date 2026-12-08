import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as coursesController from '../controllers/courses.controller.js';
import {
    courseIdParamSchema,
    createCourseSchema,
    listCoursesQuerySchema,
    updateCourseSchema,
} from '../validators/courses.validator.js';

const router = Router();

// Member 2 (George) — FR-ORG-03
router.use(authenticate, enforceBranchScope);

router.get(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ query: listCoursesQuerySchema }),
    coursesController.listCourses,
);
router.post(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ body: createCourseSchema }),
    coursesController.createCourse,
);
router.patch(
    '/:id',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ params: courseIdParamSchema, body: updateCourseSchema }),
    coursesController.updateCourse,
);

export default router;
