import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { SessionsPage } from './SessionsPage';
import { cancelSession, listGroups, listSessions, rescheduleSession } from '../../api/academic';
import { listBranches, listRooms } from '../../api/admin';

vi.mock('../../api/academic', () => ({
    listSessions: vi.fn(),
    listGroups: vi.fn(),
    cancelSession: vi.fn(),
    rescheduleSession: vi.fn(),
}));

vi.mock('../../api/admin', () => ({
    listBranches: vi.fn(),
    listRooms: vi.fn(),
}));

const authMock = vi.hoisted(() => ({ role: 'ADMIN' }));
vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: { role: authMock.role } }),
}));

const sampleSession = {
    id: 'sess-1',
    groupId: 'grp-1',
    roomId: 'room-1',
    startsAt: '2026-11-29T14:00:00.000Z',
    endsAt: '2026-11-29T16:00:00.000Z',
    localDate: '2026-11-29',
    localStartTime: '16:00',
    localEndTime: '18:00',
    status: 'SCHEDULED',
    cancelReason: null,
    room: { id: 'room-1', name: 'قاعة 1', branchId: 'b1', branch: { id: 'b1', name: 'الرئيسي' } },
    group: {
        id: 'grp-1',
        name: 'مجموعة أ',
        capacity: 30,
        course: {
            subject: 'الرياضيات',
            academicYear: '3 ثانوي',
            instructor: { user: { name: 'أ. محمود' } },
        },
    },
    _count: { attendances: 12 },
};

beforeEach(() => {
    vi.clearAllMocks();
    authMock.role = 'ADMIN';
    listBranches.mockResolvedValue({ data: [{ id: 'b1', name: 'الرئيسي' }] });
    listRooms.mockResolvedValue({ data: [{ id: 'room-1', name: 'قاعة 1', capacity: 30 }] });
    listGroups.mockResolvedValue({ data: [{ id: 'grp-1', name: 'مجموعة أ' }] });
    listSessions.mockResolvedValue({ data: [sampleSession] });
    cancelSession.mockResolvedValue({
        data: { ...sampleSession, status: 'CANCELLED', notifiedCount: 5 },
    });
    rescheduleSession.mockResolvedValue({
        data: { ...sampleSession, status: 'RESCHEDULED', notifiedCount: 5 },
    });
});

describe('SessionsPage', () => {
    it('renders sessions and allows ADMIN to cancel a session with reason', async () => {
        render(<SessionsPage />);

        const table = await screen.findByRole('table');
        expect(within(table).getByText('مجموعة أ')).toBeInTheDocument();
        expect(within(table).getByText('مجدولة')).toBeInTheDocument();

        fireEvent.click(within(table).getByRole('button', { name: /إلغاء/ }));
        const dialog = screen.getByRole('dialog');

        fireEvent.change(within(dialog).getByLabelText(/سبب الإلغاء/), {
            target: { value: 'ظروف طارئة' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الإلغاء' }));

        await waitFor(() =>
            expect(cancelSession).toHaveBeenCalledWith('sess-1', { reason: 'ظروف طارئة' }),
        );
        expect(await screen.findByRole('status')).toHaveTextContent('5 إشعار');
    });

    it('hides cancel and reschedule actions for INSTRUCTOR role', async () => {
        authMock.role = 'INSTRUCTOR';
        render(<SessionsPage />);

        const table = await screen.findByRole('table');
        expect(within(table).getByText('مجموعة أ')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /تعديل الموعد/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /إلغاء/ })).not.toBeInTheDocument();
    });

    it('shows cancel and reschedule actions for SECRETARY role', async () => {
        authMock.role = 'SECRETARY';
        render(<SessionsPage />);

        const table = await screen.findByRole('table');
        expect(within(table).getByText('مجموعة أ')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /تعديل الموعد/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /إلغاء/ })).toBeInTheDocument();
    });

    it('displays reschedule conflict error inside modal when backend rejects', async () => {
        rescheduleSession.mockRejectedValue({
            response: {
                data: {
                    error: {
                        message: 'تعارض في القاعة: توجد حصة أخرى في نفس التوقيت',
                    },
                },
            },
        });

        render(<SessionsPage />);
        const table = await screen.findByRole('table');
        expect(within(table).getByText('مجموعة أ')).toBeInTheDocument();

        fireEvent.click(within(table).getByRole('button', { name: /تعديل الموعد/ }));
        const dialog = screen.getByRole('dialog');

        fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ الموعد الجديد' }));

        expect(await within(dialog).findByRole('alert')).toHaveTextContent('تعارض في القاعة');
    });
});
