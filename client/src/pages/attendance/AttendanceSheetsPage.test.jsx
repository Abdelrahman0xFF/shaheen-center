import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listSessions } from '../../api/academic';
import {
    closeSessionAttendance,
    getSessionAttendanceSheet,
    markManualAttendance,
    searchStudentsForAttendance,
} from '../../api/attendance';
import { formatTimeCairo } from '../../utils/formatters';
import { AttendanceSheetsPage } from './AttendanceSheetsPage';

vi.mock('../../api/academic', () => ({
    listSessions: vi.fn(),
}));

vi.mock('../../api/attendance', () => ({
    getSessionAttendanceSheet: vi.fn(),
    closeSessionAttendance: vi.fn(),
    markManualAttendance: vi.fn(),
    searchStudentsForAttendance: vi.fn(),
}));

const SESSION_1 = {
    id: 'sess-1',
    date: '2026-12-08T00:00:00.000Z',
    startsAt: '2026-12-08T16:00:00.000Z',
    endsAt: '2026-12-08T18:00:00.000Z',
    localDate: '2026-12-08',
    localStartTime: '18:00',
    localEndTime: '20:00',
    status: 'SCHEDULED',
    group: { id: 'group-1', name: 'مجموعة الصف الثالث' },
    course: { id: 'course-1', subject: 'الرياضيات', instructorName: 'أ. أحمد' },
    room: { id: 'room-1', name: 'قاعة 1' },
    branch: { id: 'branch-1', name: 'فرع الدقي' },
};

const SESSION_2 = {
    ...SESSION_1,
    id: 'sess-2',
    localStartTime: '20:00',
    localEndTime: '22:00',
    group: { id: 'group-2', name: 'مجموعة الصف الثاني' },
};

const PRESENT_ATTENDANCE = {
    id: 'att-1',
    status: 'PRESENT',
    scannedAt: '2026-12-08T16:05:00.000Z',
    isManual: false,
    manualReason: null,
    student: {
        id: 'stu-1',
        name: 'أحمد محمود',
        academicYear: '3_SEC',
        photoUrl: null,
        phone: '01012345678',
        nationalId: '12345678901234',
        nationalIdEncrypted: 'encrypted-value',
    },
};

const LATE_ATTENDANCE = {
    id: 'att-2',
    status: 'LATE',
    scannedAt: '2026-12-08T16:20:00.000Z',
    isManual: true,
    manualReason: 'نسي الكارت',
    student: {
        id: 'stu-2',
        name: 'سارة علي',
        academicYear: '2_SEC',
        photoUrl: null,
    },
};

const ABSENT_ATTENDANCE = {
    id: 'att-3',
    status: 'ABSENT',
    scannedAt: null,
    isManual: false,
    manualReason: null,
    student: {
        id: 'stu-3',
        name: 'محمد حسن',
        academicYear: '1_SEC',
        photoUrl: null,
    },
};

const EXCUSED_ATTENDANCE = {
    id: 'att-4',
    status: 'EXCUSED',
    scannedAt: null,
    isManual: false,
    manualReason: null,
    student: {
        id: 'stu-4',
        name: 'نور خالد',
        academicYear: '3_PREP',
        photoUrl: null,
    },
};

const MANUAL_STUDENT = {
    id: 'stu-5',
    name: 'سعيد إبراهيم',
    academicYear: '2_PREP',
    photoUrl: null,
    branch: { id: 'branch-1', name: 'فرع الدقي' },
};

const MANUAL_ATTENDANCE = {
    id: 'att-5',
    status: 'PRESENT',
    scannedAt: '2026-12-08T16:30:00.000Z',
    isManual: true,
    manualReason: 'نسي الكارت',
    student: MANUAL_STUDENT,
};

function makeSheet(overrides = {}) {
    return {
        session: { ...SESSION_1 },
        summary: {
            total: 4,
            present: 1,
            late: 1,
            absent: 1,
            excused: 1,
        },
        attendances: [PRESENT_ATTENDANCE, LATE_ATTENDANCE, ABSENT_ATTENDANCE, EXCUSED_ATTENDANCE],
        ...overrides,
    };
}

function sessionsEnvelope(sessions = [SESSION_1]) {
    return {
        data: sessions,
        meta: { page: 1, limit: 100, total: sessions.length, totalPages: 1 },
    };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

function summaryValue(label) {
    const labelNode = screen
        .getAllByText(label)
        .find((node) => node.className?.includes?.('font-semibold'));
    return labelNode?.parentElement?.nextElementSibling;
}

async function renderLoadedPage() {
    render(<AttendanceSheetsPage />);
    await screen.findByText('بيانات الحصة');
}

describe('AttendanceSheetsPage', () => {
    beforeEach(() => {
        listSessions.mockResolvedValue(sessionsEnvelope());
        getSessionAttendanceSheet.mockResolvedValue({ data: makeSheet() });
        closeSessionAttendance.mockReset();
        markManualAttendance.mockReset();
        searchStudentsForAttendance.mockReset();
    });

    it("loads today's sessions, auto-selects the first, and renders the sheet", async () => {
        render(<AttendanceSheetsPage />);

        expect(screen.getByRole('status')).toHaveTextContent('جارٍ تحميل الحصص...');

        await screen.findByText('بيانات الحصة');

        expect(listSessions).toHaveBeenCalledWith({ today: 'true', limit: 100 });
        expect(getSessionAttendanceSheet).toHaveBeenCalledWith('sess-1');
        expect(screen.getByText('مجموعة الصف الثالث')).toBeInTheDocument();
        expect(screen.getByText('الرياضيات • أ. أحمد • قاعة 1 • فرع الدقي')).toBeInTheDocument();
        expect(summaryValue('إجمالي السجلات')).toHaveTextContent('4');
        expect(summaryValue('حاضر')).toHaveTextContent('1');
        expect(summaryValue('متأخر')).toHaveTextContent('1');
        expect(summaryValue('غائب')).toHaveTextContent('1');
        expect(summaryValue('بعذر')).toHaveTextContent('1');
        expect(screen.getByRole('button', { name: 'تحضير يدوي' })).toBeEnabled();
    });

    it('renders safe attendance rows, Arabic badges, timestamps, and manual details', async () => {
        await renderLoadedPage();

        const table = screen.getByRole('table');

        expect(within(table).getByText('أحمد محمود')).toBeInTheDocument();
        expect(within(table).getByText('الثالث الثانوي')).toBeInTheDocument();
        expect(within(table).getByText('حاضر')).toBeInTheDocument();
        expect(within(table).getByText('متأخر')).toBeInTheDocument();
        expect(within(table).getByText('غائب')).toBeInTheDocument();
        expect(within(table).getByText('بعذر')).toBeInTheDocument();
        expect(
            within(table).getByText(formatTimeCairo('2026-12-08T16:05:00.000Z')),
        ).toBeInTheDocument();
        expect(within(table).getByText('يدوي')).toBeInTheDocument();
        expect(within(table).getByText('نسي الكارت')).toBeInTheDocument();
        expect(within(table).getByText('تلقائي عند الإغلاق')).toBeInTheDocument();

        expect(screen.queryByText('01012345678')).not.toBeInTheDocument();
        expect(screen.queryByText('12345678901234')).not.toBeInTheDocument();
        expect(screen.queryByText('encrypted-value')).not.toBeInTheDocument();
    });

    it('loads the sheet for the newly selected session', async () => {
        listSessions.mockResolvedValue(sessionsEnvelope([SESSION_1, SESSION_2]));
        getSessionAttendanceSheet.mockImplementation((sessionId) =>
            Promise.resolve({
                data:
                    sessionId === 'sess-2'
                        ? makeSheet({
                              session: { ...SESSION_2 },
                          })
                        : makeSheet(),
            }),
        );

        await renderLoadedPage();

        fireEvent.change(screen.getByLabelText('اختر الحصة'), {
            target: { value: 'sess-2' },
        });

        await waitFor(() => {
            expect(getSessionAttendanceSheet).toHaveBeenLastCalledWith('sess-2');
        });
        expect(await screen.findByText('مجموعة الصف الثاني')).toBeInTheDocument();
    });

    it('shows a safe session-list error and allows retrying', async () => {
        listSessions.mockRejectedValueOnce({
            response: { data: { error: { message: 'تعذر تحميل الحصص' } } },
        });

        render(<AttendanceSheetsPage />);

        expect(await screen.findByRole('alert')).toHaveTextContent('تعذر تحميل الحصص');
        fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));

        await screen.findByText('بيانات الحصة');
        expect(listSessions).toHaveBeenCalledTimes(2);
    });

    it('shows a safe sheet error and allows retrying', async () => {
        getSessionAttendanceSheet.mockRejectedValueOnce({
            response: { data: { error: { message: 'تعذر تحميل الكشف' } } },
        });
        getSessionAttendanceSheet.mockResolvedValue({ data: makeSheet() });

        render(<AttendanceSheetsPage />);

        expect(await screen.findByRole('alert')).toHaveTextContent('تعذر تحميل الكشف');
        fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));

        await screen.findByText('بيانات الحصة');
        expect(getSessionAttendanceSheet).toHaveBeenCalledTimes(2);
    });

    it('shows an empty sheet without inventing students from the group roster', async () => {
        getSessionAttendanceSheet.mockResolvedValue({
            data: makeSheet({
                summary: {
                    total: 0,
                    present: 0,
                    late: 0,
                    absent: 0,
                    excused: 0,
                },
                attendances: [],
            }),
        });

        await renderLoadedPage();

        expect(screen.getByText('لا توجد سجلات حضور لهذه الحصة بعد')).toBeInTheDocument();
        expect(summaryValue('إجمالي السجلات')).toHaveTextContent('0');
        expect(screen.queryByRole('row', { name: /أحمد محمود/ })).not.toBeInTheDocument();
    });

    it('registers manual attendance from the sheet and refreshes the summary', async () => {
        const refreshedSheet = makeSheet({
            summary: {
                total: 5,
                present: 2,
                late: 1,
                absent: 1,
                excused: 1,
            },
            attendances: [...makeSheet().attendances, MANUAL_ATTENDANCE],
        });

        getSessionAttendanceSheet
            .mockResolvedValueOnce({ data: makeSheet() })
            .mockResolvedValueOnce({ data: refreshedSheet });
        searchStudentsForAttendance.mockResolvedValue({ data: [MANUAL_STUDENT] });
        markManualAttendance.mockResolvedValue({
            data: {
                student: MANUAL_STUDENT,
                session: SESSION_1,
                attendance: MANUAL_ATTENDANCE,
            },
        });

        await renderLoadedPage();

        fireEvent.click(screen.getByRole('button', { name: 'تحضير يدوي' }));

        const dialog = screen.getByRole('dialog', { name: 'تحضير يدوي' });
        expect(within(dialog).getByText(/مجموعة الصف الثالث/)).toBeInTheDocument();

        fireEvent.change(within(dialog).getByLabelText(/بحث بالاسم أو رقم الهاتف/), {
            target: { value: 'سعيد' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'بحث' }));

        const option = await within(dialog).findByRole('option', { name: /سعيد إبراهيم/ });
        fireEvent.click(option);
        fireEvent.change(within(dialog).getByLabelText(/سبب التحضير اليدوي/), {
            target: { value: '  نسي الكارت  ' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'تسجيل الحضور اليدوي' }));

        await waitFor(() => {
            expect(markManualAttendance).toHaveBeenCalledWith({
                sessionId: 'sess-1',
                studentId: 'stu-5',
                reason: 'نسي الكارت',
            });
        });
        expect(await screen.findByText('تم تسجيل حضور سعيد إبراهيم يدوياً.')).toBeInTheDocument();
        expect(await screen.findByText('سعيد إبراهيم')).toBeInTheDocument();
        expect(getSessionAttendanceSheet).toHaveBeenCalledTimes(2);
        expect(summaryValue('إجمالي السجلات')).toHaveTextContent('5');
        expect(summaryValue('حاضر')).toHaveTextContent('2');
        expect(screen.queryByRole('dialog', { name: 'تحضير يدوي' })).not.toBeInTheDocument();
    });

    it('keeps manual attendance open and reports already-recorded attendance', async () => {
        searchStudentsForAttendance.mockResolvedValue({ data: [MANUAL_STUDENT] });
        markManualAttendance.mockRejectedValue({
            response: {
                status: 409,
                data: {
                    error: {
                        code: 'DUPLICATE_ATTENDANCE',
                        message: 'تم تسجيل حضور هذا الطالب مسبقاً في هذه الحصة',
                    },
                },
            },
        });

        await renderLoadedPage();

        fireEvent.click(screen.getByRole('button', { name: 'تحضير يدوي' }));

        const dialog = screen.getByRole('dialog', { name: 'تحضير يدوي' });
        fireEvent.change(within(dialog).getByLabelText(/بحث بالاسم أو رقم الهاتف/), {
            target: { value: 'سعيد' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'بحث' }));

        fireEvent.click(await within(dialog).findByRole('option', { name: /سعيد إبراهيم/ }));
        fireEvent.change(within(dialog).getByLabelText(/سبب التحضير اليدوي/), {
            target: { value: 'نسي الكارت' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'تسجيل الحضور اليدوي' }));

        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
            'تم تسجيل حضور هذا الطالب مسبقاً في هذه الحصة',
        );
        expect(dialog).toBeInTheDocument();
        expect(getSessionAttendanceSheet).toHaveBeenCalledTimes(1);
    });

    it('requires confirmation before closing a session', async () => {
        await renderLoadedPage();

        fireEvent.click(screen.getByRole('button', { name: 'إغلاق الحصة وتسجيل الغياب' }));

        const dialog = screen.getByRole('dialog', {
            name: 'إغلاق الحصة وتسجيل الغياب',
        });
        expect(dialog).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole('button', { name: 'إلغاء' }));

        expect(closeSessionAttendance).not.toHaveBeenCalled();
        expect(
            screen.queryByRole('dialog', { name: 'إغلاق الحصة وتسجيل الغياب' }),
        ).not.toBeInTheDocument();
    });

    it('closes the session and reloads the sheet so new ABSENT rows appear', async () => {
        const closedSheet = makeSheet({
            session: {
                ...SESSION_1,
                status: 'CLOSED',
                absenceProcessedAt: '2026-12-08T18:05:00.000Z',
            },
            summary: {
                total: 5,
                present: 1,
                late: 1,
                absent: 2,
                excused: 1,
            },
            attendances: [
                ...makeSheet().attendances,
                {
                    id: 'att-5',
                    status: 'ABSENT',
                    scannedAt: null,
                    isManual: false,
                    manualReason: null,
                    student: {
                        id: 'stu-5',
                        name: 'سعيد إبراهيم',
                        academicYear: '2_PREP',
                        photoUrl: null,
                    },
                },
            ],
        });

        getSessionAttendanceSheet
            .mockResolvedValueOnce({ data: makeSheet() })
            .mockResolvedValueOnce({ data: closedSheet });
        closeSessionAttendance.mockResolvedValue({
            data: {
                summary: {
                    createdAbsent: 1,
                    alreadyClosed: false,
                },
            },
        });

        await renderLoadedPage();

        fireEvent.click(screen.getByRole('button', { name: 'إغلاق الحصة وتسجيل الغياب' }));
        fireEvent.click(
            within(screen.getByRole('dialog', { name: 'إغلاق الحصة وتسجيل الغياب' })).getByRole(
                'button',
                { name: 'تأكيد الإغلاق' },
            ),
        );

        await waitFor(() => {
            expect(closeSessionAttendance).toHaveBeenCalledWith('sess-1');
        });
        expect(await screen.findByText('سعيد إبراهيم')).toBeInTheDocument();
        expect(screen.getByText('تم إغلاق الحصة وتسجيل 1 طالب كغائب.')).toBeInTheDocument();
        expect(getSessionAttendanceSheet).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('button', { name: 'إغلاق الحصة وتسجيل الغياب' })).toBeDisabled();
    });

    it('prevents concurrent duplicate close submissions', async () => {
        const pending = deferred();
        closeSessionAttendance.mockReturnValue(pending.promise);

        await renderLoadedPage();

        fireEvent.click(screen.getByRole('button', { name: 'إغلاق الحصة وتسجيل الغياب' }));

        const confirmButton = within(
            screen.getByRole('dialog', { name: 'إغلاق الحصة وتسجيل الغياب' }),
        ).getByRole('button', { name: 'تأكيد الإغلاق' });
        const form = confirmButton.closest('form');

        fireEvent.submit(form);
        fireEvent.submit(form);

        expect(closeSessionAttendance).toHaveBeenCalledTimes(1);

        pending.resolve({
            data: { summary: { createdAbsent: 0, alreadyClosed: false } },
        });

        expect(await screen.findByText('تم إغلاق الحصة وتسجيل 0 طالب كغائب.')).toBeInTheDocument();
    });

    it('shows a safe close error and keeps the confirmation open', async () => {
        closeSessionAttendance.mockRejectedValue({
            response: {
                status: 409,
                data: {
                    error: {
                        code: 'SESSION_NOT_ENDED',
                        message: 'لا يمكن إغلاق الحصة قبل انتهائها',
                    },
                },
            },
        });

        await renderLoadedPage();

        fireEvent.click(screen.getByRole('button', { name: 'إغلاق الحصة وتسجيل الغياب' }));
        const dialog = screen.getByRole('dialog', {
            name: 'إغلاق الحصة وتسجيل الغياب',
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الإغلاق' }));

        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
            'لا يمكن إغلاق الحصة قبل انتهائها',
        );
        expect(dialog).toBeInTheDocument();
        expect(getSessionAttendanceSheet).toHaveBeenCalledTimes(1);
    });

    it('disables closing for a closed session and shows the close time', async () => {
        getSessionAttendanceSheet.mockResolvedValue({
            data: makeSheet({
                session: {
                    ...SESSION_1,
                    status: 'CLOSED',
                    absenceProcessedAt: '2026-12-08T18:05:00.000Z',
                },
            }),
        });

        await renderLoadedPage();

        expect(screen.getByRole('button', { name: 'إغلاق الحصة وتسجيل الغياب' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'تحضير يدوي' })).toBeDisabled();
        expect(screen.getByText(/تم إغلاق الحصة وتسجيل الغياب/)).toBeInTheDocument();
    });

    it('allows recovering a closed session without absenceProcessedAt', async () => {
        getSessionAttendanceSheet.mockResolvedValue({
            data: makeSheet({
                session: {
                    ...SESSION_1,
                    status: 'CLOSED',
                    absenceProcessedAt: null,
                },
            }),
        });
        closeSessionAttendance.mockResolvedValue({
            data: { summary: { createdAbsent: 0, alreadyClosed: false } },
        });

        await renderLoadedPage();

        const closeButton = screen.getByRole('button', {
            name: 'إغلاق الحصة وتسجيل الغياب',
        });
        expect(closeButton).toBeEnabled();
        expect(screen.getByRole('button', { name: 'تحضير يدوي' })).toBeDisabled();
        expect(screen.getByText(/لم يتم تسجيل الغياب بعد/)).toBeInTheDocument();
        expect(screen.queryByText(/تم إغلاق الحصة وتسجيل الغياب/)).not.toBeInTheDocument();

        fireEvent.click(closeButton);
        const dialog = screen.getByRole('dialog', {
            name: 'إغلاق الحصة وتسجيل الغياب',
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الإغلاق' }));

        await waitFor(() => {
            expect(closeSessionAttendance).toHaveBeenCalledWith('sess-1');
        });
    });

    it('disables closing for a cancelled session', async () => {
        getSessionAttendanceSheet.mockResolvedValue({
            data: makeSheet({
                session: { ...SESSION_1, status: 'CANCELLED' },
            }),
        });

        await renderLoadedPage();

        expect(screen.getByRole('button', { name: 'إغلاق الحصة وتسجيل الغياب' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'تحضير يدوي' })).toBeDisabled();
        expect(screen.getByText('لا يمكن إغلاق حصة ملغاة.')).toBeInTheDocument();
    });

    it('keeps the RESCHEDULED badge visible and allows closing the session', async () => {
        getSessionAttendanceSheet.mockResolvedValue({
            data: makeSheet({
                session: { ...SESSION_1, status: 'RESCHEDULED' },
            }),
        });
        closeSessionAttendance.mockResolvedValue({
            data: { summary: { createdAbsent: 0, alreadyClosed: false } },
        });

        await renderLoadedPage();

        expect(screen.getByText('معاد جدولتها')).toBeInTheDocument();
        expect(
            screen.queryByText('لا يمكن إغلاق حصة معاد جدولتها حتى يتم تأكيد موعدها الجديد.'),
        ).not.toBeInTheDocument();

        const closeButton = screen.getByRole('button', {
            name: 'إغلاق الحصة وتسجيل الغياب',
        });
        expect(closeButton).toBeEnabled();
        expect(screen.getByRole('button', { name: 'تحضير يدوي' })).toBeEnabled();

        fireEvent.click(closeButton);
        const dialog = screen.getByRole('dialog', {
            name: 'إغلاق الحصة وتسجيل الغياب',
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الإغلاق' }));

        await waitFor(() => {
            expect(closeSessionAttendance).toHaveBeenCalledWith('sess-1');
        });
    });
});
