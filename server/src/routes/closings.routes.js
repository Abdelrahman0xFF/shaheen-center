import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as closingsController from '../controllers/closings.controller.js';
import {
    confirmClosingSchema,
    listClosingsQuerySchema,
    previewClosingQuerySchema,
} from '../validators/closings.validator.js';

const router = Router();

// Member 5 (3ATEF) — Daily Cash Closing (FR-PAY-07)
router.use(
    authenticate,
    enforceBranchScope,
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
);

router.get(
    '/preview',
    validate({ query: previewClosingQuerySchema }),
    closingsController.previewDailyClosing,
);
router.post('/', validate({ body: confirmClosingSchema }), closingsController.confirmDailyClosing);
router.get('/', validate({ query: listClosingsQuerySchema }), closingsController.listClosings);

export default router;
