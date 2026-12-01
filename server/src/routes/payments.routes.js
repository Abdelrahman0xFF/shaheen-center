import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorizeRoles.js';
import { enforceBranchScope } from '../middlewares/enforceBranchScope.js';
import { validate } from '../middlewares/validate.js';
import * as paymentsController from '../controllers/payments.controller.js';
import {
    createPaymentSchema,
    listPaymentsQuerySchema,
    paymentIdParamSchema,
    paymobCheckoutSchema,
    studentIdParamSchema,
    subscriptionQuerySchema,
    voidPaymentSchema,
} from '../validators/payments.validator.js';

const router = Router();

// Public Paymob webhook (authenticated via HMAC-SHA512 signature, not JWT)
router.post('/paymob/webhook', paymentsController.handlePaymobWebhook);

// Member 5 (3ATEF) — FR-PAY-01, 02, 03, 06, 08
router.use(authenticate, enforceBranchScope);

router.get(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ query: listPaymentsQuerySchema }),
    paymentsController.listPayments,
);
router.post(
    '/',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ body: createPaymentSchema }),
    paymentsController.createPayment,
);
router.post(
    '/paymob/checkout',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ body: paymobCheckoutSchema }),
    paymentsController.createPaymobCheckout,
);
router.post(
    '/paymob/confirm',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    paymentsController.handlePaymobWebhook,
);
router.get(
    '/:id/receipt',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: paymentIdParamSchema }),
    paymentsController.getReceipt,
);
router.post(
    '/:id/void',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER'),
    validate({ params: paymentIdParamSchema, body: voidPaymentSchema }),
    paymentsController.voidPayment,
);
router.get(
    '/students/:studentId/subscription',
    authorizeRoles('ADMIN', 'BRANCH_MANAGER', 'SECRETARY'),
    validate({ params: studentIdParamSchema, query: subscriptionQuerySchema }),
    paymentsController.getStudentSubscription,
);

export default router;
