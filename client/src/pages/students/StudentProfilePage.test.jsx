import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import api from '../../api/client';
import { StudentProfilePage } from './StudentProfilePage';

vi.mock('../../api/client', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
    },
}));

const mockUseAuth = vi.fn();
vi.mock('../../context/AuthContext', () => ({
    useAuth: () => mockUseAuth(),
}));

describe('StudentProfilePage', () => {
    it('AC-06: hides National ID section for SECRETARY role', async () => {
        mockUseAuth.mockReturnValue({ user: { id: 'u-sec', role: 'SECRETARY' } });
        api.get.mockResolvedValueOnce({
            data: {
                data: {
                    id: 'stu-1',
                    name: 'سارة علي',
                    phone: '01012345678',
                    parentPhone: '01099999999',
                    academicYear: '3_SEC',
                    branch: { id: 'br-1', name: 'فرع الدقي' },
                    enrollments: [],
                    attendances: [],
                    payments: [],
                    notifications: [],
                },
            },
        });

        render(
            <MemoryRouter initialEntries={['/students/stu-1']}>
                <Routes>
                    <Route path="/students/:id" element={<StudentProfilePage />} />
                </Routes>
            </MemoryRouter>,
        );

        await waitFor(() => {
            expect(screen.getAllByText('سارة علي').length).toBeGreaterThan(0);
        });
        expect(screen.queryByText(/الرقم القومي/)).not.toBeInTheDocument();
    });

    it('AC-06: shows decrypted National ID for ADMIN role', async () => {
        mockUseAuth.mockReturnValue({ user: { id: 'u-admin', role: 'ADMIN' } });
        api.get.mockResolvedValueOnce({
            data: {
                data: {
                    id: 'stu-1',
                    name: 'سارة علي',
                    phone: '01012345678',
                    parentPhone: '01099999999',
                    academicYear: '3_SEC',
                    nationalId: '29901011234567',
                    branch: { id: 'br-1', name: 'فرع الدقي' },
                    enrollments: [],
                    attendances: [],
                    payments: [],
                    notifications: [],
                },
            },
        });

        render(
            <MemoryRouter initialEntries={['/students/stu-1']}>
                <Routes>
                    <Route path="/students/:id" element={<StudentProfilePage />} />
                </Routes>
            </MemoryRouter>,
        );

        await waitFor(() => {
            expect(screen.getByText('29901011234567')).toBeInTheDocument();
        });
    });
});
