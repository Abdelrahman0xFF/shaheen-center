import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as notificationsController from '../controllers/notifications.controller.js';
import {
    listNotificationsQuerySchema,
    templateIdParamSchema,
    updateTemplateSchema,
} from '../validators/notifications.validator.js';

const router = Router();

// Member 5 (3ATEF) — Lightweight MVP Notification Log & Templates (FR-NTF-03, 11, 13)
router.use(authenticate, enforceBranchScope);

router.get(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ query: listNotificationsQuerySchema }),
    notificationsController.listNotifications,
);
router.get('/templates', authorizeRoles('ADMIN'), notificationsController.listTemplates);
router.patch(
    '/templates/:id',
    authorizeRoles('ADMIN'),
    validate({ params: templateIdParamSchema, body: updateTemplateSchema }),
    notificationsController.updateTemplate,
);

export default router;
