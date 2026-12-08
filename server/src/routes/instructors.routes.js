import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as instructorsController from '../controllers/instructors.controller.js';
import {
    createInstructorSchema,
    instructorIdParamSchema,
    listInstructorsQuerySchema,
    updateInstructorSchema,
} from '../validators/instructors.validator.js';

const router = Router();

// Member 2 (George) — FR-ORG-03
router.use(authenticate, enforceBranchScope);

router.get(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ query: listInstructorsQuerySchema }),
    instructorsController.listInstructors,
);
router.post(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ body: createInstructorSchema }),
    instructorsController.createInstructor,
);
router.patch(
    '/:id',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ params: instructorIdParamSchema, body: updateInstructorSchema }),
    instructorsController.updateInstructor,
);

export default router;
