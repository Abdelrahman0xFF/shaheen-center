import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as sessionsController from '../controllers/sessions.controller.js';
import {
    cancelSessionSchema,
    listSessionsQuerySchema,
    rescheduleSessionSchema,
    sessionIdParamSchema,
} from '../validators/sessions.validator.js';

const router = Router();

// Member 2 (George) — FR-ORG-07, FR-ORG-08
router.use(authenticate, enforceBranchScope);

router.get(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ query: listSessionsQuerySchema }),
    sessionsController.listSessions,
);
router.get(
    '/:id',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY', 'INSTRUCTOR'),
    validate({ params: sessionIdParamSchema }),
    sessionsController.getSessionById,
);
router.patch(
    '/:id/cancel',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: sessionIdParamSchema, body: cancelSessionSchema }),
    sessionsController.cancelSession,
);
router.patch(
    '/:id/reschedule',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: sessionIdParamSchema, body: rescheduleSessionSchema }),
    sessionsController.rescheduleSession,
);

export default router;
