import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { GroupsPage } from './GroupsPage';
import {
    createCourse,
    createGroup,
    createInstructor,
    generateGroupSessions,
    listCourses,
    listGroups,
    listInstructors,
} from '../../api/academic';
import { listBranches, listRooms, listTerms } from '../../api/admin';

vi.mock('../../api/academic', () => ({
    listInstructors: vi.fn(),
    createInstructor: vi.fn(),
    updateInstructor: vi.fn(),
    listCourses: vi.fn(),
    createCourse: vi.fn(),
    updateCourse: vi.fn(),
    listGroups: vi.fn(),
    createGroup: vi.fn(),
    updateGroup: vi.fn(),
    generateGroupSessions: vi.fn(),
}));

vi.mock('../../api/admin', () => ({
    listBranches: vi.fn(),
    listRooms: vi.fn(),
    listTerms: vi.fn(),
}));

const sampleBranch = { id: 'b1', name: 'الفرع الرئيسي' };
const sampleRoom = { id: 'r1', name: 'قاعة 1', capacity: 30, branchId: 'b1', branch: sampleBranch };
const sampleInstructor = {
    id: 'ins1',
    subject: 'الرياضيات',
    payType: 'PERCENTAGE',
    payValue: '50',
    isActive: true,
    user: { id: 'u1', name: 'أ. محمود', phone: '01012345678' },
    _count: { courses: 1 },
};
const sampleCourse = {
    id: 'crs1',
    instructorId: 'ins1',
    subject: 'الرياضيات',
    academicYear: '3 ثانوي',
    fee: '300',
    isActive: true,
    instructor: sampleInstructor,
    _count: { groups: 1 },
};
const sampleGroup = {
    id: 'grp1',
    name: 'مجموعة أ',
    courseId: 'crs1',
    roomId: 'r1',
    academicTermId: null,
    daysOfWeek: [0, 3],
    startTime: '16:00',
    endTime: '18:00',
    capacity: 30,
    isActive: true,
    course: sampleCourse,
    room: sampleRoom,
    _count: { enrollments: 5, sessions: 0 },
};

beforeEach(() => {
    vi.clearAllMocks();
    listBranches.mockResolvedValue({ data: [sampleBranch] });
    listRooms.mockResolvedValue({ data: [sampleRoom] });
    listTerms.mockResolvedValue({ data: [{ id: 't1', name: 'الترم الأول', year: '2026-2027' }] });
    listInstructors.mockResolvedValue({ data: [sampleInstructor] });
    listCourses.mockResolvedValue({ data: [sampleCourse] });
    listGroups.mockResolvedValue({ data: [sampleGroup] });
    createGroup.mockResolvedValue({ data: sampleGroup });
    createCourse.mockResolvedValue({ data: sampleCourse });
    createInstructor.mockResolvedValue({ data: sampleInstructor });
    generateGroupSessions.mockResolvedValue({
        data: { createdCount: 4, skippedHolidaysCount: 1, skippedExistingCount: 0 },
    });
});

describe('GroupsPage', () => {
    it('loads and displays groups with days, time, and status', async () => {
        render(<GroupsPage />);

        const table = await screen.findByRole('table');
        expect(within(table).getByText('مجموعة أ')).toBeInTheDocument();
        expect(within(table).getByText('أ. محمود')).toBeInTheDocument();
        expect(within(table).getByText('قاعة 1')).toBeInTheDocument();
        expect(within(table).getByText('نشطة')).toBeInTheDocument();
    });

    it('switches between Groups, Courses, and Instructors tabs', async () => {
        render(<GroupsPage />);
        await screen.findByText('مجموعة أ');

        fireEvent.click(screen.getByRole('tab', { name: 'المواد الدراسية' }));
        expect(await screen.findByText('3 ثانوي')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('tab', { name: 'المدرسون' }));
        expect(await screen.findByText('نسبة مئوية')).toBeInTheDocument();
    });

    it('shows clear 409 schedule conflict alert inside modal when backend rejects overlap (AC-04)', async () => {
        createGroup.mockRejectedValue({
            response: {
                data: {
                    error: {
                        code: 'SCHEDULE_CONFLICT',
                        message:
                            'تعارض في القاعة: المجموعة "مجموعة ب" مجدولة يوم الأحد من 16:00 إلى 18:00',
                        details: {
                            conflicts: [
                                {
                                    groupId: 'grp2',
                                    groupName: 'مجموعة ب',
                                    roomName: 'قاعة 1',
                                    sharedDayLabels: ['الأحد'],
                                    startTime: '16:00',
                                    endTime: '18:00',
                                },
                            ],
                        },
                    },
                },
            },
        });

        render(<GroupsPage />);
        await screen.findByText('مجموعة أ');

        fireEvent.click(screen.getByRole('button', { name: /إضافة مجموعة/ }));
        const dialog = await screen.findByRole('dialog');

        await within(dialog).findByRole('option', { name: /قاعة 1/ });
        await within(dialog).findByRole('option', { name: /الرياضيات/ });

        fireEvent.change(within(dialog).getByLabelText(/اسم المجموعة/), {
            target: { value: 'مجموعة متعارضة' },
        });
        fireEvent.change(within(dialog).getByLabelText(/القاعة/), {
            target: { value: 'r1' },
        });

        fireEvent.click(within(dialog).getByRole('button', { name: 'حفظ المجموعة' }));

        const alert = await within(dialog).findByRole('alert');
        expect(alert).toHaveTextContent('تعارض في القاعة');
        expect(alert).toHaveTextContent('مجموعة ب');
    });

    it('generates sessions and displays holiday exclusion summary', async () => {
        render(<GroupsPage />);
        await screen.findByText('مجموعة أ');

        fireEvent.click(screen.getByRole('button', { name: /توليد الحصص/ }));
        const dialog = screen.getByRole('dialog');

        fireEvent.change(within(dialog).getByLabelText(/من تاريخ/), {
            target: { value: '2026-11-01' },
        });
        fireEvent.change(within(dialog).getByLabelText(/إلى تاريخ/), {
            target: { value: '2026-11-30' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'توليد الحصص' }));

        await waitFor(() =>
            expect(generateGroupSessions).toHaveBeenCalledWith('grp1', {
                fromDate: '2026-11-01',
                toDate: '2026-11-30',
            }),
        );

        expect(await screen.findByRole('status')).toHaveTextContent(
            'تم توليد 4 حصة لمجموعة "مجموعة أ" (تم استبعاد 1 يوم إجازة رسمية)',
        );
    });
});
