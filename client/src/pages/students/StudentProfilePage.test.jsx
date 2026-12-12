import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

const STUDENT = {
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
};

const STUDENT_2 = {
    ...STUDENT,
    id: 'stu-2',
    name: 'محمد حسن',
};

const EMPTY_SUMMARY = {
    student: {
        id: 'stu-1',
        name: 'سارة علي',
        academicYear: '3_SEC',
        branch: { id: 'br-1', name: 'فرع الدقي' },
    },
    overall: {
        total: 0,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        considered: 0,
        attendancePercentage: null,
    },
    byCourse: [],
    byMonth: [],
};

const FULL_SUMMARY = {
    student: EMPTY_SUMMARY.student,
    overall: {
        total: 6,
        present: 2,
        late: 1,
        absent: 1,
        excused: 2,
        considered: 4,
        attendancePercentage: 75,
    },
    byCourse: [
        {
            course: { id: 'course-1', subject: 'الرياضيات', academicYear: '3_SEC' },
            overall: {
                total: 4,
                present: 1,
                late: 1,
                absent: 1,
                excused: 1,
                considered: 3,
                attendancePercentage: 66.67,
            },
            byMonth: [
                {
                    month: '2026-09',
                    total: 1,
                    present: 1,
                    late: 0,
                    absent: 0,
                    excused: 0,
                    considered: 1,
                    attendancePercentage: 100,
                },
                {
                    month: '2026-10',
                    total: 3,
                    present: 0,
                    late: 1,
                    absent: 1,
                    excused: 1,
                    considered: 2,
                    attendancePercentage: 50,
                },
            ],
        },
        {
            course: { id: 'course-2', subject: 'العلوم', academicYear: '3_SEC' },
            overall: {
                total: 2,
                present: 1,
                late: 0,
                absent: 0,
                excused: 1,
                considered: 1,
                attendancePercentage: 100,
            },
            byMonth: [
                {
                    month: '2026-11',
                    total: 2,
                    present: 1,
                    late: 0,
                    absent: 0,
                    excused: 1,
                    considered: 1,
                    attendancePercentage: 100,
                },
            ],
        },
    ],
    byMonth: [
        {
            month: '2026-09',
            total: 1,
            present: 1,
            late: 0,
            absent: 0,
            excused: 0,
            considered: 1,
            attendancePercentage: 100,
        },
        {
            month: '2026-10',
            total: 3,
            present: 0,
            late: 1,
            absent: 1,
            excused: 1,
            considered: 2,
            attendancePercentage: 50,
        },
        {
            month: '2026-11',
            total: 2,
            present: 1,
            late: 0,
            absent: 0,
            excused: 1,
            considered: 1,
            attendancePercentage: 100,
        },
    ],
};

const NULL_PERCENTAGE_SUMMARY = {
    student: EMPTY_SUMMARY.student,
    overall: {
        total: 1,
        present: 0,
        late: 0,
        absent: 0,
        excused: 1,
        considered: 0,
        attendancePercentage: null,
    },
    byCourse: [
        {
            course: { id: 'course-3', subject: 'الكيمياء', academicYear: '3_SEC' },
            overall: {
                total: 1,
                present: 0,
                late: 0,
                absent: 0,
                excused: 1,
                considered: 0,
                attendancePercentage: null,
            },
            byMonth: [
                {
                    month: '2026-12',
                    total: 1,
                    present: 0,
                    late: 0,
                    absent: 0,
                    excused: 1,
                    considered: 0,
                    attendancePercentage: null,
                },
            ],
        },
    ],
    byMonth: [
        {
            month: '2026-12',
            total: 1,
            present: 0,
            late: 0,
            absent: 0,
            excused: 1,
            considered: 0,
            attendancePercentage: null,
        },
    ],
};

function summaryUrl(studentId) {
    return `/attendance/students/${studentId}/summary`;
}

function mockProfileAndSummary({ student = STUDENT, summary = EMPTY_SUMMARY } = {}) {
    api.get.mockImplementation((url) => {
        if (url === `/students/${student.id}`) {
            return Promise.resolve({ data: { data: student } });
        }
        if (url === summaryUrl(student.id)) {
            return Promise.resolve({ data: { data: summary } });
        }
        return Promise.resolve({ data: { data: null } });
    });
}

function renderProfile() {
    render(
        <MemoryRouter initialEntries={['/students/stu-1']}>
            <Link to="/students/stu-2">تبديل الطالب</Link>
            <Routes>
                <Route path="/students/:id" element={<StudentProfilePage />} />
            </Routes>
        </MemoryRouter>,
    );
}

async function openAttendanceTab() {
    await screen.findAllByText('سارة علي');
    fireEvent.click(screen.getByRole('button', { name: 'الحضور' }));
    return screen.findByRole('region', { name: 'ملخص حضور الطالب' });
}

describe('StudentProfilePage', () => {
    beforeEach(() => {
        api.get.mockReset();
        api.post.mockReset();
        mockUseAuth.mockReset();
        mockUseAuth.mockReturnValue({ user: { id: 'u-sec', role: 'SECRETARY' } });
        mockProfileAndSummary();
    });

    it('AC-06: hides National ID section for SECRETARY role', async () => {
        renderProfile();

        await screen.findAllByText('سارة علي');
        expect(screen.queryByText(/الرقم القومي/)).not.toBeInTheDocument();
    });

    it('AC-06: shows decrypted National ID for ADMIN role', async () => {
        mockUseAuth.mockReturnValue({ user: { id: 'u-admin', role: 'ADMIN' } });
        mockProfileAndSummary({
            student: {
                ...STUDENT,
                nationalId: '29901011234567',
            },
        });

        renderProfile();

        expect(await screen.findByText('29901011234567')).toBeInTheDocument();
    });

    it.each(['ADMIN', 'BRANCH_MANAGER', 'SECRETARY'])(
        'keeps the full profile experience for %s',
        async (role) => {
            mockUseAuth.mockReturnValue({ user: { id: `u-${role}`, role } });
            renderProfile();

            await screen.findAllByText('سارة علي');

            expect(screen.getByRole('button', { name: 'المدفوعات' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'الرسائل' })).toBeInTheDocument();
            expect(screen.getByText('ولي الأمر')).toBeInTheDocument();
            expect(screen.getByText('01099999999')).toBeInTheDocument();
        },
    );

    it('INSTRUCTOR: hides restricted tabs and parent information', async () => {
        mockUseAuth.mockReturnValue({ user: { id: 'inst-user-1', role: 'INSTRUCTOR' } });
        renderProfile();

        await screen.findAllByText('سارة علي');

        expect(screen.queryByRole('button', { name: 'المدفوعات' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'الرسائل' })).not.toBeInTheDocument();
        expect(screen.queryByText('ولي الأمر')).not.toBeInTheDocument();
        expect(screen.queryByText('01099999999')).not.toBeInTheDocument();

        expect(screen.getByRole('button', { name: 'البيانات' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'الكورسات والتسكين' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'الحضور' })).toBeInTheDocument();
        expect(screen.getByText('موبايل الطالب')).toBeInTheDocument();
        expect(screen.getByText('01012345678')).toBeInTheDocument();
    });

    it('INSTRUCTOR: keeps the overall, per-course, and monthly attendance summary', async () => {
        mockUseAuth.mockReturnValue({ user: { id: 'inst-user-1', role: 'INSTRUCTOR' } });
        mockProfileAndSummary({ summary: FULL_SUMMARY });
        renderProfile();

        const region = await openAttendanceTab();

        expect(within(region).getByText('75%')).toBeInTheDocument();
        expect(within(region).getByText(/إجمالي السجلات: 6/)).toBeInTheDocument();
        expect(within(region).getAllByText('سبتمبر 2026').length).toBeGreaterThan(0);
        expect(
            within(region).getByRole('group', { name: 'ملخص كورس الرياضيات' }),
        ).toBeInTheDocument();
        expect(within(region).getAllByText('نوفمبر 2026').length).toBeGreaterThan(0);
    });

    it('renders overall, per-course, and monthly attendance summary data', async () => {
        mockProfileAndSummary({ summary: FULL_SUMMARY });
        renderProfile();

        const region = await openAttendanceTab();

        expect(within(region).getByText('75%')).toBeInTheDocument();
        expect(within(region).getByRole('group', { name: 'حاضر: 2' })).toBeInTheDocument();
        expect(within(region).getByRole('group', { name: 'متأخر: 1' })).toBeInTheDocument();
        expect(within(region).getByRole('group', { name: 'غائب: 1' })).toBeInTheDocument();
        expect(within(region).getByRole('group', { name: 'بعذر: 2' })).toBeInTheDocument();
        expect(within(region).getByText(/إجمالي السجلات: 6/)).toBeInTheDocument();

        const math = within(region).getByRole('group', { name: 'ملخص كورس الرياضيات' });
        expect(within(math).getByText('66.67%')).toBeInTheDocument();
        expect(
            within(math).getByText(/إجمالي 4 • محتسبة 3 • حاضر 1 • متأخر 1 • غائب 1 • بعذر 1/),
        ).toBeInTheDocument();
        expect(within(math).getByText('سبتمبر 2026')).toBeInTheDocument();

        const science = within(region).getByRole('group', { name: 'ملخص كورس العلوم' });
        expect(within(science).getAllByText('100%').length).toBeGreaterThan(0);
        expect(within(science).getByText('نوفمبر 2026')).toBeInTheDocument();

        expect(within(region).getAllByText('سبتمبر 2026')).toHaveLength(2);
        expect(within(region).getAllByText('نوفمبر 2026')).toHaveLength(2);

        const summaryRequests = () =>
            api.get.mock.calls.filter(([url]) => url === summaryUrl('stu-1'));
        expect(summaryRequests()).toHaveLength(1);

        fireEvent.click(screen.getByRole('button', { name: 'البيانات' }));
        fireEvent.click(screen.getByRole('button', { name: 'الحضور' }));

        expect(summaryRequests()).toHaveLength(1);
    });

    it('shows a clear empty state when no eligible attendance data exists', async () => {
        renderProfile();

        const region = await openAttendanceTab();

        expect(within(region).getByText('لا توجد بيانات حضور محسوبة')).toBeInTheDocument();
        expect(
            within(region).getByText(/لا توجد جلسات مغلقة ومعالجة لاحتساب نسبة الحضور بعد/),
        ).toBeInTheDocument();
    });

    it('shows null percentages and EXCUSED counts clearly', async () => {
        mockProfileAndSummary({ summary: NULL_PERCENTAGE_SUMMARY });
        renderProfile();

        const region = await openAttendanceTab();

        expect(within(region).getAllByText('غير متاح').length).toBeGreaterThan(0);
        expect(within(region).getByText('لا توجد جلسات محتسبة')).toBeInTheDocument();
        expect(within(region).getByRole('group', { name: 'بعذر: 1' })).toBeInTheDocument();

        const chemistry = within(region).getByRole('group', { name: 'ملخص كورس الكيمياء' });
        expect(within(chemistry).getByText('ديسمبر 2026')).toBeInTheDocument();
    });

    it('shows a loading state while the summary request is pending', async () => {
        let resolveSummary;
        const pendingSummary = new Promise((resolve) => {
            resolveSummary = resolve;
        });

        api.get.mockImplementation((url) => {
            if (url === '/students/stu-1') {
                return Promise.resolve({ data: { data: STUDENT } });
            }
            if (url === summaryUrl('stu-1')) {
                return pendingSummary;
            }
            return Promise.resolve({ data: { data: null } });
        });

        renderProfile();

        const region = await openAttendanceTab();
        expect(screen.getByRole('status')).toHaveTextContent('جارٍ تحميل ملخص الحضور...');

        resolveSummary({ data: { data: FULL_SUMMARY } });

        expect(await within(region).findByText('75%')).toBeInTheDocument();
    });

    it('shows a safe summary error and retries successfully', async () => {
        let summaryCalls = 0;

        api.get.mockImplementation((url) => {
            if (url === '/students/stu-1') {
                return Promise.resolve({ data: { data: STUDENT } });
            }
            if (url === summaryUrl('stu-1')) {
                summaryCalls += 1;
                if (summaryCalls === 1) {
                    return Promise.reject({
                        response: {
                            status: 500,
                            data: {
                                error: {
                                    message: 'ملخص الحضور غير متاح حالياً',
                                },
                            },
                        },
                    });
                }
                return Promise.resolve({ data: { data: FULL_SUMMARY } });
            }
            return Promise.resolve({ data: { data: null } });
        });

        renderProfile();

        const region = await openAttendanceTab();
        expect(await within(region).findByRole('alert')).toHaveTextContent(
            'ملخص الحضور غير متاح حالياً',
        );

        fireEvent.click(within(region).getByRole('button', { name: 'إعادة المحاولة' }));

        expect(await within(region).findByText('75%')).toBeInTheDocument();
        expect(summaryCalls).toBe(2);
    });

    it('loads the new summary and ignores stale responses when the student ID changes', async () => {
        let resolveFirstSummary;
        let resolveSecondSummary;
        const firstSummary = new Promise((resolve) => {
            resolveFirstSummary = resolve;
        });
        const secondSummary = new Promise((resolve) => {
            resolveSecondSummary = resolve;
        });

        api.get.mockImplementation((url) => {
            if (url === '/students/stu-1') {
                return Promise.resolve({ data: { data: STUDENT } });
            }
            if (url === '/students/stu-2') {
                return Promise.resolve({ data: { data: STUDENT_2 } });
            }
            if (url === summaryUrl('stu-1')) {
                return firstSummary;
            }
            if (url === summaryUrl('stu-2')) {
                return secondSummary;
            }
            return Promise.resolve({ data: { data: null } });
        });

        renderProfile();

        await openAttendanceTab();
        fireEvent.click(screen.getByRole('link', { name: 'تبديل الطالب' }));

        expect(await screen.findByText('محمد حسن')).toBeInTheDocument();
        expect(api.get).toHaveBeenCalledWith('/attendance/students/stu-2/summary');

        resolveSecondSummary({
            data: {
                data: {
                    ...EMPTY_SUMMARY,
                    overall: {
                        total: 5,
                        present: 4,
                        late: 0,
                        absent: 1,
                        excused: 0,
                        considered: 5,
                        attendancePercentage: 80,
                    },
                },
            },
        });

        expect(await screen.findByText('80%')).toBeInTheDocument();

        resolveFirstSummary({
            data: {
                data: {
                    ...EMPTY_SUMMARY,
                    overall: {
                        total: 5,
                        present: 0,
                        late: 0,
                        absent: 5,
                        excused: 0,
                        considered: 5,
                        attendancePercentage: 0,
                    },
                },
            },
        });

        await waitFor(() => {
            expect(screen.queryByText('0%')).not.toBeInTheDocument();
        });
        expect(screen.getByText('80%')).toBeInTheDocument();
    });
});
