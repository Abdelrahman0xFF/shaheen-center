import { asyncHandler } from '../utils/asyncHandler.js';
import { getClientIp } from '../utils/requestContext.js';
import { sendSuccess } from '../utils/response.js';
import * as paymentsService from '../services/payments.service.js';

// Member 5 (3ATEF) — FR-PAY-01, 02, 03, 06, 08 + Paymob
export const listPayments = asyncHandler(async (req, res) => {
    const { items, meta } = await paymentsService.listPayments(req.user, req.query);
    return sendSuccess(res, { data: items, meta, message: 'تم جلب المدفوعات' });
});

export const createPayment = asyncHandler(async (req, res) => {
    const payment = await paymentsService.createPayment(req.user, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: payment, message: 'تم تسجيل الدفعة بنجاح', statusCode: 201 });
});

export const getReceipt = asyncHandler(async (req, res) => {
    const receipt = await paymentsService.getPaymentReceipt(req.user, req.params.id);
    return sendSuccess(res, { data: receipt, message: 'تم جلب الإيصال' });
});

export const voidPayment = asyncHandler(async (req, res) => {
    const payment = await paymentsService.voidPayment(req.user, req.params.id, req.body.reason, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: payment, message: 'تم إلغاء القيد بنجاح' });
});

export const getStudentSubscription = asyncHandler(async (req, res) => {
    const status = await paymentsService.getStudentSubscriptionStatus(
        req.params.studentId,
        req.query.courseId,
        req.user,
    );
    return sendSuccess(res, { data: status, message: 'تم جلب حالة الاشتراك' });
});

export const createPaymobCheckout = asyncHandler(async (req, res) => {
    const result = await paymentsService.createPaymobCheckout(req.user, req.body, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, {
        data: result,
        message: 'تم إنشاء رابط الدفع الإلكتروني',
        statusCode: 201,
    });
});

export const handlePaymobWebhook = asyncHandler(async (req, res) => {
    const result = await paymentsService.handlePaymobWebhook(req.body, req.query?.hmac, {
        ipAddress: getClientIp(req),
    });
    return sendSuccess(res, { data: result, message: 'تم استلام إشعار Paymob' });
});
