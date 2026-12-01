import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, logAuditMock } = vi.hoisted(() => ({
    prismaMock: {
        cashClosing: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
        payment: { findMany: vi.fn(), updateMany: vi.fn() },
        $transaction: vi.fn(),
    },
    logAuditMock: vi.fn(),
}));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

import { confirmDailyClosing, previewDailyClosing } from './closings.service.js';

const secretary = { id: 'sec-1', role: 'SECRETARY', branchIds: ['b-1'] };

describe('closings.service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        logAuditMock.mockResolvedValue({});
        prismaMock.$transaction.mockImplementation((fn) => fn(prismaMock));
    });

    it('previews unclosed payments excluding PAYMOB and aggregates cash vs digital', async () => {
        prismaMock.cashClosing.findUnique.mockResolvedValue(null);
        prismaMock.payment.findMany.mockResolvedValue([
            { id: 'p1', amount: '150.00', method: 'CASH' },
            { id: 'p2', amount: '200.50', method: 'VODAFONE_CASH' },
            { id: 'p3', amount: '99.50', method: 'INSTAPAY' },
        ]);

        const preview = await previewDailyClosing(secretary, { date: '2026-11-29' });

        expect(preview.totalCash).toBe('150.00');
        expect(preview.totalDigital).toBe('300.00');
        expect(preview.totalAmount).toBe('450.00');
        expect(preview.paymentsCount).toBe(3);
        expect(prismaMock.payment.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ method: { not: 'PAYMOB' } }),
            }),
        );
    });

    it('locks closing, links payments, logs audit, and rejects re-closing', async () => {
        prismaMock.cashClosing.findUnique.mockResolvedValueOnce(null);
        prismaMock.payment.findMany.mockResolvedValueOnce([
            { id: 'p1', amount: '100.00', method: 'CASH' },
        ]);
        prismaMock.cashClosing.create.mockResolvedValueOnce({
            id: 'close-1',
            branchId: 'b-1',
            totalCash: '100.00',
            totalDigital: '0.00',
            totalAmount: '100.00',
            isLocked: true,
        });
        prismaMock.payment.updateMany.mockResolvedValueOnce({ count: 1 });

        const closing = await confirmDailyClosing(secretary, { date: '2026-11-29' });
        expect(closing.isLocked).toBe(true);
        expect(prismaMock.payment.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ data: { cashClosingId: 'close-1' } }),
        );
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'CASH_CLOSING_CONFIRMED', entityId: 'close-1' }),
        );

        prismaMock.cashClosing.findUnique.mockResolvedValueOnce({ id: 'close-1', isLocked: true });
        await expect(confirmDailyClosing(secretary, { date: '2026-11-29' })).rejects.toMatchObject({
            statusCode: 409,
            code: 'ALREADY_CLOSED',
        });
    });
});
