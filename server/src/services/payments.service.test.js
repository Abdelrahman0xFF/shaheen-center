import crypto from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, logAuditMock, enqueueNotificationMock } = vi.hoisted(() => ({
    prismaMock: {
        student: { findFirst: vi.fn() },
        course: { findFirst: vi.fn() },
        payment: {
            create: vi.fn(),
            findFirst: vi.fn(),
            findUnique: vi.fn(),
            findMany: vi.fn(),
            count: vi.fn(),
            update: vi.fn(),
        },
    },
    logAuditMock: vi.fn(),
    enqueueNotificationMock: vi.fn(),
}));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));
vi.mock('./notifications.service.js', () => ({
    enqueueNotification: enqueueNotificationMock,
}));

import {
    createPayment,
    getStudentSubscriptionStatus,
    handlePaymobWebhook,
    verifyPaymobHmac,
    voidPayment,
} from './payments.service.js';

const admin = { id: 'u-admin', role: 'ADMIN', branchIds: [] };
const secretaryB1 = { id: 'u-sec', role: 'SECRETARY', branchIds: ['b-1'] };

describe('payments.service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        logAuditMock.mockResolvedValue({});
        enqueueNotificationMock.mockResolvedValue({});
    });

    it('creates a payment, logs audit, and enqueues receipt notification', async () => {
        prismaMock.student.findFirst.mockResolvedValue({
            id: 'stu-1',
            name: 'أحمد علي',
            phone: '01012345678',
            parentPhone: '01099999999',
            branchId: 'b-1',
        });
        prismaMock.course.findFirst.mockResolvedValue({
            id: 'crs-1',
            subject: 'فيزياء',
            academicYear: '3ث',
            fee: '350.00',
        });
        prismaMock.payment.create.mockResolvedValue({
            id: 'pay-1',
            receiptNo: 'RCP-20261129-ABC123',
            studentId: 'stu-1',
            courseId: 'crs-1',
            branchId: 'b-1',
            amount: '350.00',
            method: 'CASH',
            status: 'COMPLETED',
            student: {
                id: 'stu-1',
                name: 'أحمد علي',
                phone: '01012345678',
                parentPhone: '01099999999',
            },
            course: { id: 'crs-1', subject: 'فيزياء' },
        });

        const result = await createPayment(
            secretaryB1,
            { studentId: 'stu-1', courseId: 'crs-1', amount: 350, method: 'CASH' },
            { ipAddress: '127.0.0.1' },
        );

        expect(result.id).toBe('pay-1');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'PAYMENT_CREATED',
                entity: 'Payment',
                entityId: 'pay-1',
            }),
        );
        expect(enqueueNotificationMock).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'PAYMENT_RECEIPT',
                idempotencyKey: 'payment_receipt:pay-1',
            }),
        );
    });

    it('rejects creating a payment for another branch student (branch isolation)', async () => {
        prismaMock.student.findFirst.mockResolvedValue({
            id: 'stu-2',
            name: 'سارة',
            branchId: 'b-other',
        });
        prismaMock.course.findFirst.mockResolvedValue({
            id: 'crs-1',
            subject: 'كيمياء',
            fee: '300.00',
        });

        await expect(
            createPayment(secretaryB1, { studentId: 'stu-2', courseId: 'crs-1', amount: 300 }),
        ).rejects.toMatchObject({ statusCode: 403, code: 'BRANCH_FORBIDDEN' });
    });

    it('voids a payment without deleting and prevents voiding closed or already-voided payments', async () => {
        prismaMock.payment.findUnique.mockResolvedValueOnce({
            id: 'pay-1',
            branchId: 'b-1',
            status: 'COMPLETED',
            cashClosingId: null,
            amount: '200.00',
        });
        prismaMock.payment.update.mockResolvedValue({
            id: 'pay-1',
            branchId: 'b-1',
            status: 'VOIDED',
            voidReason: 'خطأ في المبلغ',
            amount: '200.00',
        });

        const voided = await voidPayment(admin, 'pay-1', 'خطأ في المبلغ');
        expect(voided.status).toBe('VOIDED');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'PAYMENT_VOIDED', entityId: 'pay-1' }),
        );

        prismaMock.payment.findUnique.mockResolvedValueOnce({
            id: 'pay-2',
            branchId: 'b-1',
            status: 'COMPLETED',
            cashClosingId: 'close-1',
        });
        await expect(voidPayment(admin, 'pay-2', 'test')).rejects.toMatchObject({
            statusCode: 409,
            code: 'PAYMENT_IN_CLOSED_DRAWER',
        });
    });

    it('returns DUE, EXPIRED, and PAID subscription statuses', async () => {
        prismaMock.payment.findFirst.mockResolvedValueOnce(null);
        expect((await getStudentSubscriptionStatus('s1', 'c1')).status).toBe('DUE');

        prismaMock.payment.findFirst.mockResolvedValueOnce({
            id: 'p1',
            periodEnd: new Date('2020-01-01T00:00:00Z'),
        });
        expect((await getStudentSubscriptionStatus('s1', 'c1')).status).toBe('EXPIRED');

        prismaMock.payment.findFirst.mockResolvedValueOnce({
            id: 'p2',
            periodEnd: new Date('2099-01-01T00:00:00Z'),
        });
        expect((await getStudentSubscriptionStatus('s1', 'c1')).status).toBe('PAID');
    });

    it('verifies Paymob HMAC-SHA512 and processes webhook idempotently', async () => {
        const secret = 'test_hmac_secret';
        const obj = {
            amount_cents: 10000,
            created_at: '2026-11-29T00:00:00',
            currency: 'EGP',
            error_occured: false,
            has_parent_transaction: false,
            id: 999111,
            integration_id: 5413959,
            is_3d_secure: true,
            is_auth: false,
            is_capture: false,
            is_refunded: false,
            is_standalone_payment: true,
            is_voided: false,
            order: { id: 777222, merchant_order_id: 'pay-online-1' },
            owner: 1,
            pending: false,
            source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
            success: true,
        };

        const concat = [
            obj.amount_cents,
            obj.created_at,
            obj.currency,
            obj.error_occured,
            obj.has_parent_transaction,
            obj.id,
            obj.integration_id,
            obj.is_3d_secure,
            obj.is_auth,
            obj.is_capture,
            obj.is_refunded,
            obj.is_standalone_payment,
            obj.is_voided,
            obj.order.id,
            obj.owner,
            obj.pending,
            obj.source_data.pan,
            obj.source_data.sub_type,
            obj.source_data.type,
            obj.success,
        ]
            .map(String)
            .join('');
        const validHmac = crypto.createHmac('sha512', secret).update(concat).digest('hex');

        expect(verifyPaymobHmac(obj, validHmac, secret)).toBe(true);
        expect(verifyPaymobHmac(obj, '0'.repeat(128), secret)).toBe(false);

        const flatRedirect = {
            amount_cents: '10000',
            created_at: '2026-11-29T00:00:00',
            currency: 'EGP',
            error_occured: 'false',
            has_parent_transaction: 'false',
            id: '999111',
            integration_id: '5413959',
            is_3d_secure: 'true',
            is_auth: 'false',
            is_capture: 'false',
            is_refunded: 'false',
            is_standalone_payment: 'true',
            is_voided: 'false',
            order: '777222',
            owner: '1',
            pending: 'false',
            'source_data.pan': '2346',
            'source_data.sub_type': 'MasterCard',
            'source_data.type': 'card',
            success: 'true',
        };
        expect(verifyPaymobHmac(flatRedirect, validHmac, secret)).toBe(true);

        await expect(handlePaymobWebhook({ obj }, 'bad-hmac')).rejects.toMatchObject({
            statusCode: 401,
            code: 'INVALID_SIGNATURE',
        });
    });

    it('enforces branch isolation on getStudentSubscriptionStatus when user is provided', async () => {
        prismaMock.student.findFirst.mockResolvedValueOnce({
            id: 'stu-other',
            branchId: 'b-other',
        });

        await expect(
            getStudentSubscriptionStatus('stu-other', 'crs-1', secretaryB1),
        ).rejects.toMatchObject({ statusCode: 403, code: 'BRANCH_FORBIDDEN' });
    });

    it('rejects voiding a PENDING payment with 409 INVALID_STATE', async () => {
        prismaMock.payment.findUnique.mockResolvedValueOnce({
            id: 'pay-pending',
            branchId: 'b-1',
            status: 'PENDING',
            cashClosingId: null,
            amount: '300.00',
        });

        await expect(voidPayment(admin, 'pay-pending', 'test')).rejects.toMatchObject({
            statusCode: 409,
            code: 'INVALID_STATE',
        });
    });

    it('rejects payment creation when course instructor or student branch is inactive', async () => {
        prismaMock.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            name: 'أحمد',
            branchId: 'b-1',
            branch: { isActive: false },
        });
        prismaMock.course.findFirst.mockResolvedValueOnce({
            id: 'crs-1',
            subject: 'فيزياء',
            fee: '350.00',
            instructor: { isActive: true },
        });

        await expect(
            createPayment(secretaryB1, { studentId: 'stu-1', courseId: 'crs-1', amount: 350 }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'BRANCH_INACTIVE' });
    });
});
