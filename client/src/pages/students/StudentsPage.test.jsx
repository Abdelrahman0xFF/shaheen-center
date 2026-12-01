import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import api from '../../api/client';
import { StudentsPage } from './StudentsPage';

vi.mock('../../api/client', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        patch: vi.fn(),
    },
}));

vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: { id: 'u-1', role: 'SECRETARY' } }),
}));

describe('StudentsPage', () => {
    it('renders students list in Arabic RTL', async () => {
        api.get.mockImplementation((url) => {
            if (url === '/students') {
                return Promise.resolve({
                    data: {
                        data: [
                            {
                                id: 'stu-1',
                                name: 'أحمد محمود',
                                phone: '01012345678',
                                parentPhone: '01099999999',
                                academicYear: '3_SEC',
                                branch: { id: 'br-1', name: 'فرع الدقي' },
                                _count: { enrollments: 2 },
                            },
                        ],
                        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
                    },
                });
            }
            return Promise.resolve({ data: { data: [] } });
        });

        render(
            <MemoryRouter>
                <StudentsPage />
            </MemoryRouter>,
        );

        await waitFor(() => {
            expect(screen.getByText('أحمد محمود')).toBeInTheDocument();
        });
        expect(screen.getByText('تسجيل طالب جديد')).toBeInTheDocument();
        expect(screen.getByText('2 مجموعة')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /تسجيل طالب جديد/ }));
        expect(screen.getByLabelText(/موبايل الطالب/)).toBeInTheDocument();
    });
});
