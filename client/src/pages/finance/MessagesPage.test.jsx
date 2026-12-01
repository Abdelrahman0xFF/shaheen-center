import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessagesPage } from './MessagesPage';

const mocks = vi.hoisted(() => ({
    listNotifications: vi.fn(),
    listTemplates: vi.fn(),
    updateTemplate: vi.fn(),
}));

vi.mock('../../api/finance', () => ({
    listNotifications: mocks.listNotifications,
    listTemplates: mocks.listTemplates,
    updateTemplate: mocks.updateTemplate,
}));
vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: { id: 'a1', role: 'ADMIN' } }),
}));

describe('MessagesPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.listNotifications.mockResolvedValue({
            data: [
                {
                    id: 'n1',
                    recipientPhone: '01012345678',
                    type: 'PAYMENT_RECEIPT',
                    status: 'SENT_MOCK',
                    messageBody: 'تم استلام مبلغ 350 ج.م',
                    createdAt: '2026-11-29T10:00:00Z',
                    student: { name: 'سارة' },
                },
            ],
            meta: { page: 1, totalPages: 1 },
        });
        mocks.listTemplates.mockResolvedValue({
            data: [
                {
                    id: 't1',
                    code: 'PAYMENT_RECEIPT_AR',
                    title: 'إيصال سداد',
                    body: 'تم استلام {{amount}}',
                    isActive: true,
                },
            ],
        });
    });

    it('renders notification log and switches to Arabic templates tab', async () => {
        render(
            <MemoryRouter>
                <MessagesPage />
            </MemoryRouter>,
        );

        await waitFor(() => {
            expect(screen.getByText('سارة')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByRole('button', { name: 'قوالب الرسائل العربية' }));
        await waitFor(() => {
            expect(screen.getByText('PAYMENT_RECEIPT_AR')).toBeInTheDocument();
        });
    });
});
