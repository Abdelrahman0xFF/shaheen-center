import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as groupsController from '../controllers/groups.controller.js';
import {
    createGroupSchema,
    generateSessionsSchema,
    groupIdParamSchema,
    listGroupsQuerySchema,
    updateGroupSchema,
} from '../validators/groups.validator.js';

const router = Router();

// Member 2 (George) — FR-ORG-04, FR-ORG-05 (Conflict Detection / AC-04), FR-ORG-07
router.use(authenticate, enforceBranchScope);

router.get('/', validate({ query: listGroupsQuerySchema }), groupsController.listGroups);
router.post(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ body: createGroupSchema }),
    groupsController.createGroup,
);
router.patch(
    '/:id',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ params: groupIdParamSchema, body: updateGroupSchema }),
    groupsController.updateGroup,
);
router.post(
    '/:id/generate-sessions',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ params: groupIdParamSchema, body: generateSessionsSchema }),
    groupsController.generateSessions,
);

export default router;
