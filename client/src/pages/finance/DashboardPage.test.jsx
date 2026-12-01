import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardPage } from './DashboardPage';

const mocks = vi.hoisted(() => ({
    listBranches: vi.fn(),
    getDashboardSummary: vi.fn(),
}));

vi.mock('../../api/admin', () => ({ listBranches: mocks.listBranches }));
vi.mock('../../api/finance', () => ({
    getDashboardSummary: mocks.getDashboardSummary,
    createPayment: vi.fn(),
    createPaymobCheckout: vi.fn(),
    listStudentsLookup: vi.fn().mockResolvedValue({ data: [] }),
    listCoursesLookup: vi.fn().mockResolvedValue({ data: [] }),
}));

describe('DashboardPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.listBranches.mockResolvedValue({ data: [{ id: 'b1', name: 'الفرع الرئيسي' }] });
        mocks.getDashboardSummary.mockResolvedValue({
            data: {
                activeStudentsCount: 120,
                todayAttendanceCount: 45,
                todayRevenue: '1500.00',
                monthRevenue: '24000.00',
                todaySessions: [],
            },
        });
    });

    it('renders KPI cards and empty sessions state', async () => {
        render(
            <MemoryRouter>
                <DashboardPage />
            </MemoryRouter>,
        );

        await waitFor(() => {
            expect(screen.getByText('120')).toBeInTheDocument();
        });
        expect(screen.getByText('45')).toBeInTheDocument();
        expect(screen.getByText('لا توجد حصص مجدولة اليوم')).toBeInTheDocument();
    });
});
