import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentsPage } from './PaymentsPage';

const mocks = vi.hoisted(() => ({
    listPayments: vi.fn(),
    getPaymentReceipt: vi.fn(),
    voidPayment: vi.fn(),
    useAuth: vi.fn(),
}));

vi.mock('../../api/finance', () => ({
    listPayments: mocks.listPayments,
    getPaymentReceipt: mocks.getPaymentReceipt,
    voidPayment: mocks.voidPayment,
    createPayment: vi.fn(),
    createPaymobCheckout: vi.fn(),
    listStudentsLookup: vi.fn().mockResolvedValue({ data: [] }),
    listCoursesLookup: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('../../context/AuthContext', () => ({
    useAuth: mocks.useAuth,
}));

describe('PaymentsPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.useAuth.mockReturnValue({ user: { id: 'a1', role: 'ADMIN' } });
    });

    it('renders payments list and opens void modal for ADMIN', async () => {
        mocks.listPayments.mockResolvedValue({
            data: [
                {
                    id: 'pay-1',
                    receiptNo: 'RCP-20261129-001',
                    amount: '350.00',
                    method: 'CASH',
                    status: 'COMPLETED',
                    paidAt: '2026-11-29T10:00:00Z',
                    student: { name: 'أحمد علي' },
                    course: { subject: 'فيزياء' },
                },
            ],
            meta: { page: 1, totalPages: 1, total: 1 },
        });
        mocks.voidPayment.mockResolvedValue({ data: { id: 'pay-1', status: 'VOIDED' } });

        render(
            <MemoryRouter>
                <PaymentsPage />
            </MemoryRouter>,
        );

        await waitFor(() => {
            expect(screen.getByText('RCP-20261129-001')).toBeInTheDocument();
        });
        expect(screen.getByText('أحمد علي')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /إلغاء/ }));
        expect(screen.getByRole('dialog', { name: /إلغاء قيد إيصال/ })).toBeInTheDocument();
    });
});
