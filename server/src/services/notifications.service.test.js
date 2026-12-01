import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, logAuditMock } = vi.hoisted(() => ({
    prismaMock: {
        messageTemplate: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
        notification: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    },
    logAuditMock: vi.fn(),
}));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

import { enqueueNotification, renderTemplate, updateTemplate } from './notifications.service.js';

describe('notifications.service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        logAuditMock.mockResolvedValue({});
    });

    it('renders Arabic template variables cleanly', () => {
        expect(
            renderTemplate('مرحباً {{name}} مبلغ {{amount}}', { name: 'سارة', amount: 250 }),
        ).toBe('مرحباً سارة مبلغ 250');
    });

    it('enforces idempotencyKey and handles P2002 duplicates safely', async () => {
        await expect(
            enqueueNotification({
                studentId: 's1',
                recipientPhone: '01012345678',
                type: 'ARRIVAL',
            }),
        ).rejects.toThrow(/idempotencyKey/);

        prismaMock.messageTemplate.findUnique.mockResolvedValue(null);
        prismaMock.notification.create.mockRejectedValueOnce({ code: 'P2002' });
        prismaMock.notification.findUnique.mockResolvedValueOnce({
            id: 'n1',
            idempotencyKey: 'k-1',
        });

        const res = await enqueueNotification({
            studentId: 's1',
            recipientPhone: '01012345678',
            type: 'PAYMENT_RECEIPT',
            fallbackBody: 'تم الاستلام',
            idempotencyKey: 'k-1',
        });
        expect(res.id).toBe('n1');
    });

    it('updates message template and logs audit', async () => {
        prismaMock.messageTemplate.findUnique.mockResolvedValue({ id: 't1', body: 'old' });
        prismaMock.messageTemplate.update.mockResolvedValue({ id: 't1', body: 'new' });

        const updated = await updateTemplate({ id: 'admin-1' }, 't1', { body: 'new' });
        expect(updated.body).toBe('new');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'MESSAGE_TEMPLATE_UPDATED', entityId: 't1' }),
        );
    });
});
