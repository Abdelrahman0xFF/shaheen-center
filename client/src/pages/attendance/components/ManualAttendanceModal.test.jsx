import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markManualAttendance, searchStudentsForAttendance } from '../../../api/attendance';
import { ManualAttendanceModal } from './ManualAttendanceModal';

vi.mock('../../../api/attendance', () => ({
    listReceptionSessions: vi.fn(),
    scanAttendance: vi.fn(),
    markManualAttendance: vi.fn(),
    searchStudentsForAttendance: vi.fn(),
}));

const SESSION = {
    id: 'sess-1',
    status: 'SCHEDULED',
    group: { id: 'group-1', name: 'مجموعة الصف الثالث' },
    course: { id: 'course-1', subject: 'الرياضيات' },
};

const STUDENT = {
    id: 'stu-1',
    name: 'أحمد محمود',
    phone: '01012345678',
    parentPhone: '01099999999',
    academicYear: '3_SEC',
    branch: { id: 'branch-1', name: 'فرع الدقي' },
};

const ATTENDANCE = {
    id: 'att-1',
    sessionId: 'sess-1',
    studentId: 'stu-1',
    status: 'PRESENT',
    scannedAt: '2026-12-08T16:05:00.000Z',
    isManual: true,
    manualReason: 'نسيان الكارت',
};

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

async function searchAndSelectStudent() {
    fireEvent.change(screen.getByLabelText(/بحث بالاسم أو رقم الهاتف/), {
        target: { value: 'أحمد' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'بحث' }));

    const option = await screen.findByRole('option', { name: /أحمد محمود/ });
    fireEvent.click(option);
    return option;
}

describe('ManualAttendanceModal', () => {
    beforeEach(() => {
        searchStudentsForAttendance.mockResolvedValue({ data: [STUDENT] });
        markManualAttendance.mockReset();
    });

    it('searches students and shows only safe student fields', async () => {
        render(
            <ManualAttendanceModal open onClose={vi.fn()} session={SESSION} onSuccess={vi.fn()} />,
        );

        const option = await searchAndSelectStudent();

        expect(searchStudentsForAttendance).toHaveBeenCalledWith({
            search: 'أحمد',
            limit: 8,
        });
        expect(option).toHaveTextContent('الثالث الثانوي');
        expect(option).toHaveTextContent('فرع الدقي');
        expect(screen.queryByText('01012345678')).not.toBeInTheDocument();
        expect(screen.queryByText('01099999999')).not.toBeInTheDocument();
    });

    it('requires at least two characters before searching', async () => {
        render(
            <ManualAttendanceModal open onClose={vi.fn()} session={SESSION} onSuccess={vi.fn()} />,
        );

        fireEvent.change(screen.getByLabelText(/بحث بالاسم أو رقم الهاتف/), {
            target: { value: 'أ' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'بحث' }));

        expect(screen.getByRole('alert')).toHaveTextContent('اكتب حرفين على الأقل للبحث');
        expect(searchStudentsForAttendance).not.toHaveBeenCalled();
    });

    it('reports when no matching student is found', async () => {
        searchStudentsForAttendance.mockResolvedValue({ data: [] });

        render(
            <ManualAttendanceModal open onClose={vi.fn()} session={SESSION} onSuccess={vi.fn()} />,
        );

        fireEvent.change(screen.getByLabelText(/بحث بالاسم أو رقم الهاتف/), {
            target: { value: 'غير موجود' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'بحث' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('لا يوجد طالب مطابق');
    });

    it('requires selecting a student before submitting', async () => {
        render(
            <ManualAttendanceModal open onClose={vi.fn()} session={SESSION} onSuccess={vi.fn()} />,
        );

        fireEvent.change(screen.getByLabelText(/سبب التحضير اليدوي/), {
            target: { value: 'نسيان الكارت' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور اليدوي' }));

        expect(screen.getByRole('alert')).toHaveTextContent('اختر الطالب أولاً');
        expect(markManualAttendance).not.toHaveBeenCalled();
    });

    it('requires a manual-attendance reason before calling the API', async () => {
        render(
            <ManualAttendanceModal open onClose={vi.fn()} session={SESSION} onSuccess={vi.fn()} />,
        );

        await searchAndSelectStudent();
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور اليدوي' }));

        expect(screen.getByRole('alert')).toHaveTextContent('سبب التحضير اليدوي مطلوب');
        expect(markManualAttendance).not.toHaveBeenCalled();
    });

    it('submits the selected student with a trimmed reason', async () => {
        const onSuccess = vi.fn();
        const onClose = vi.fn();
        markManualAttendance.mockResolvedValue({
            data: { student: STUDENT, session: SESSION, attendance: ATTENDANCE },
        });

        render(
            <ManualAttendanceModal
                open
                onClose={onClose}
                session={SESSION}
                onSuccess={onSuccess}
            />,
        );

        await searchAndSelectStudent();
        fireEvent.change(screen.getByLabelText(/سبب التحضير اليدوي/), {
            target: { value: '  نسيان الكارت  ' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور اليدوي' }));

        await waitFor(() => {
            expect(markManualAttendance).toHaveBeenCalledWith({
                sessionId: 'sess-1',
                studentId: 'stu-1',
                reason: 'نسيان الكارت',
            });
        });
        expect(onSuccess).toHaveBeenCalledWith({
            student: STUDENT,
            session: SESSION,
            attendance: ATTENDANCE,
        });
        expect(onClose).toHaveBeenCalled();
    });

    it('prevents concurrent duplicate manual submissions', async () => {
        const pending = deferred();
        const onSuccess = vi.fn();
        markManualAttendance.mockReturnValue(pending.promise);

        render(
            <ManualAttendanceModal
                open
                onClose={vi.fn()}
                session={SESSION}
                onSuccess={onSuccess}
            />,
        );

        await searchAndSelectStudent();
        fireEvent.change(screen.getByLabelText(/سبب التحضير اليدوي/), {
            target: { value: 'نسيان الكارت' },
        });

        const submitButton = screen.getByRole('button', {
            name: 'تسجيل الحضور اليدوي',
        });
        const form = submitButton.closest('form');
        fireEvent.submit(form);
        fireEvent.submit(form);

        expect(markManualAttendance).toHaveBeenCalledTimes(1);

        pending.resolve({
            data: { student: STUDENT, session: SESSION, attendance: ATTENDANCE },
        });

        await waitFor(() => {
            expect(onSuccess).toHaveBeenCalledTimes(1);
        });
    });

    it('keeps the modal open and reports duplicate manual attendance safely', async () => {
        const onSuccess = vi.fn();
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

        render(
            <ManualAttendanceModal
                open
                onClose={vi.fn()}
                session={SESSION}
                onSuccess={onSuccess}
            />,
        );

        await searchAndSelectStudent();
        fireEvent.change(screen.getByLabelText(/سبب التحضير اليدوي/), {
            target: { value: 'نسيان الكارت' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور اليدوي' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'تم تسجيل حضور هذا الطالب مسبقاً في هذه الحصة',
        );
        expect(onSuccess).not.toHaveBeenCalled();
        expect(screen.getByRole('dialog', { name: 'تحضير يدوي' })).toBeInTheDocument();
    });
});
