import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api/client';
import { StudentsPage } from './StudentsPage';

const auth = vi.hoisted(() => ({ role: 'SECRETARY' }));

vi.mock('../../api/client', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        patch: vi.fn(),
    },
}));

vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: { id: 'u-1', role: auth.role } }),
}));

const STUDENT = {
    id: 'stu-1',
    name: 'أحمد محمود',
    phone: '01012345678',
    parentPhone: '01099999999',
    academicYear: '3_SEC',
    branch: { id: 'br-1', name: 'فرع الدقي' },
    _count: { enrollments: 2 },
};

function mockListResponse() {
    api.get.mockImplementation((url) => {
        if (url === '/students') {
            return Promise.resolve({
                data: {
                    data: [STUDENT],
                    meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
                },
            });
        }
        return Promise.resolve({ data: { data: [] } });
    });
}

function renderPage() {
    return render(
        <MemoryRouter>
            <StudentsPage />
        </MemoryRouter>,
    );
}

beforeEach(() => {
    auth.role = 'SECRETARY';
    vi.clearAllMocks();
});

describe('StudentsPage', () => {
    it('renders students list in Arabic RTL', async () => {
        mockListResponse();

        renderPage();

        await waitFor(() => {
            expect(screen.getByText('أحمد محمود')).toBeInTheDocument();
        });
        expect(screen.getByText('تسجيل طالب جديد')).toBeInTheDocument();
        expect(screen.getByText('2 مجموعة')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /تسجيل طالب جديد/ }));
        expect(screen.getByLabelText(/موبايل الطالب/)).toBeInTheDocument();
    });

    it('hides parent phone and enrollment count columns for instructors', async () => {
        auth.role = 'INSTRUCTOR';
        mockListResponse();

        renderPage();

        await waitFor(() => {
            expect(screen.getByText('أحمد محمود')).toBeInTheDocument();
        });

        expect(screen.queryByRole('columnheader', { name: 'ولي الأمر' })).not.toBeInTheDocument();
        expect(
            screen.queryByRole('columnheader', { name: 'الاشتراكات النشطة' }),
        ).not.toBeInTheDocument();
        expect(screen.queryByText('01099999999')).not.toBeInTheDocument();
        expect(screen.queryByText('2 مجموعة')).not.toBeInTheDocument();

        expect(screen.getByRole('columnheader', { name: 'الطالب' })).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'الفرع' })).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'السنة الدراسية' })).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'الإجراءات' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /الملف/ })).toBeInTheDocument();
        expect(screen.getByPlaceholderText('بحث بالاسم أو رقم الموبايل...')).toBeInTheDocument();
    });

    it.each(['ADMIN', 'BRANCH_MANAGER', 'SECRETARY'])(
        'keeps parent phone and enrollment count columns for %s',
        async (role) => {
            auth.role = role;
            mockListResponse();

            renderPage();

            await waitFor(() => {
                expect(screen.getByText('أحمد محمود')).toBeInTheDocument();
            });

            expect(screen.getByRole('columnheader', { name: 'ولي الأمر' })).toBeInTheDocument();
            expect(
                screen.getByRole('columnheader', { name: 'الاشتراكات النشطة' }),
            ).toBeInTheDocument();
            expect(screen.getByText('01099999999')).toBeInTheDocument();
            expect(screen.getByText('2 مجموعة')).toBeInTheDocument();
        },
    );
});
