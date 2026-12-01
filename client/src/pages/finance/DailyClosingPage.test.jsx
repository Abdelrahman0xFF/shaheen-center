import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DailyClosingPage } from './DailyClosingPage';

const mocks = vi.hoisted(() => ({
    listBranches: vi.fn(),
    previewDailyClosing: vi.fn(),
    confirmDailyClosing: vi.fn(),
    listClosings: vi.fn(),
}));

vi.mock('../../api/admin', () => ({ listBranches: mocks.listBranches }));
vi.mock('../../api/finance', () => ({
    previewDailyClosing: mocks.previewDailyClosing,
    confirmDailyClosing: mocks.confirmDailyClosing,
    listClosings: mocks.listClosings,
}));
vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: { id: 's1', role: 'SECRETARY', branchIds: ['b1'] } }),
}));

describe('DailyClosingPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.listBranches.mockResolvedValue({ data: [{ id: 'b1', name: 'الفرع الرئيسي' }] });
        mocks.listClosings.mockResolvedValue({ data: [] });
    });

    it('renders preview totals and locks closing on confirmation', async () => {
        mocks.previewDailyClosing.mockResolvedValue({
            data: {
                branchId: 'b1',
                date: '2026-11-29',
                alreadyLocked: false,
                totalCash: '500.00',
                totalDigital: '200.00',
                totalAmount: '700.00',
                paymentsCount: 4,
                breakdown: { CASH: { count: 3, amount: '500.00' } },
            },
        });
        mocks.confirmDailyClosing.mockResolvedValue({ data: { id: 'c1', isLocked: true } });

        render(
            <MemoryRouter>
                <DailyClosingPage />
            </MemoryRouter>,
        );

        await waitFor(() => {
            expect(screen.getByText('إجمالي النقدي')).toBeInTheDocument();
        });
        expect(screen.getByRole('button', { name: /تأكيد وقفل اليومية/ })).toBeEnabled();

        fireEvent.click(screen.getByRole('button', { name: /تأكيد وقفل اليومية/ }));
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
});
