import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickPaymentModal } from './QuickPaymentModal';

const mocks = vi.hoisted(() => ({
    createPayment: vi.fn(),
    listStudentsLookup: vi.fn(),
    listCoursesLookup: vi.fn(),
}));

vi.mock('../api/finance', () => ({
    createPayment: mocks.createPayment,
    listStudentsLookup: mocks.listStudentsLookup,
    listCoursesLookup: mocks.listCoursesLookup,
}));

describe('QuickPaymentModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.listStudentsLookup.mockResolvedValue({ data: [] });
        mocks.listCoursesLookup.mockResolvedValue({ data: [] });
    });

    it('submits manual payment and renders receipt preview', async () => {
        mocks.createPayment.mockResolvedValue({
            data: {
                id: 'p1',
                receiptNo: 'RCP-20261129-XYZ',
                amount: '300.00',
                paidAt: '2026-11-29T12:00:00Z',
                student: { name: 'طالب' },
                course: { subject: 'رياضيات' },
            },
        });

        const onSuccess = vi.fn();
        render(
            <QuickPaymentModal
                open={true}
                onClose={() => {}}
                studentId="stu-1"
                courseId="crs-1"
                defaultAmount="300"
                onSuccess={onSuccess}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'حفظ وإصدار الإيصال' }));

        await waitFor(() => {
            expect(screen.getByText('RCP-20261129-XYZ')).toBeInTheDocument();
        });
        expect(onSuccess).toHaveBeenCalled();
    });

    it('searches and selects a student and course before submitting', async () => {
        mocks.listStudentsLookup.mockResolvedValue({
            data: [{ id: 'stu-9', name: 'سارة علي', phone: '01012345678' }],
        });
        mocks.listCoursesLookup.mockResolvedValue({
            data: [{ id: 'crs-9', subject: 'فيزياء', fee: '350.00' }],
        });
        mocks.createPayment.mockResolvedValue({
            data: {
                id: 'p2',
                receiptNo: 'RCP-20261201-999',
                amount: '350.00',
                paidAt: '2026-12-01T12:00:00Z',
                student: { name: 'سارة علي' },
                course: { subject: 'فيزياء' },
            },
        });

        render(<QuickPaymentModal open={true} onClose={() => {}} />);

        fireEvent.change(screen.getByLabelText('بحث عن الطالب'), { target: { value: 'سارة' } });
        fireEvent.change(screen.getByLabelText('بحث عن الكورس'), { target: { value: 'فيزياء' } });

        await waitFor(() => {
            expect(screen.getByText('سارة علي')).toBeInTheDocument();
            expect(screen.getByText('فيزياء')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByText('سارة علي'));
        fireEvent.click(screen.getByText('فيزياء'));
        fireEvent.click(screen.getByRole('button', { name: 'حفظ وإصدار الإيصال' }));

        await waitFor(() => {
            expect(mocks.createPayment).toHaveBeenCalledWith(
                expect.objectContaining({
                    studentId: 'stu-9',
                    courseId: 'crs-9',
                    amount: 350,
                }),
            );
        });
    });
});
