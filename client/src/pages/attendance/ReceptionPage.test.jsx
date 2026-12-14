import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    listReceptionSessions,
    markManualAttendance,
    scanAttendance,
    searchStudentsForAttendance,
} from '../../api/attendance';
import {
    emitScanFeedback,
    getScanSoundEnabled,
    isScanSoundSupported,
    setScanSoundEnabled,
} from '../../utils/scanFeedback';
import { ReceptionPage } from './ReceptionPage';

vi.mock('../../api/attendance', () => ({
    listReceptionSessions: vi.fn(),
    scanAttendance: vi.fn(),
    markManualAttendance: vi.fn(),
    searchStudentsForAttendance: vi.fn(),
}));

vi.mock('../../utils/scanFeedback', () => ({
    emitScanFeedback: vi.fn(),
    getScanSoundEnabled: vi.fn(() => true),
    isScanSoundSupported: vi.fn(() => true),
    setScanSoundEnabled: vi.fn(),
}));

vi.mock('./components/CameraQrScanner', async () => {
    const { createElement } = await import('react');

    return {
        CameraQrScanner: ({ onToken, onClose }) => {
            globalThis.__cameraOnToken = onToken;

            return createElement(
                'div',
                { 'data-testid': 'camera-scanner' },
                createElement('p', null, 'كاميرا تجريبية'),
                createElement(
                    'button',
                    {
                        type: 'button',
                        onClick: () => onToken('A'.repeat(32)),
                    },
                    'محاكاة مسح الكاميرا',
                ),
                createElement(
                    'button',
                    {
                        type: 'button',
                        onClick: () => onToken('B'.repeat(32)),
                    },
                    'محاكاة مسح آخر',
                ),
                createElement(
                    'button',
                    { type: 'button', onClick: onClose },
                    'إغلاق معاينة الكاميرا',
                ),
            );
        },
    };
});

configure({ asyncUtilTimeout: 3000 });

afterEach(() => {
    delete globalThis.__cameraOnToken;
});

const SESSION = {
    id: 'sess-1',
    date: '2026-12-08T00:00:00.000Z',
    startsAt: '2026-12-08T16:00:00.000Z',
    endsAt: '2026-12-08T18:00:00.000Z',
    status: 'SCHEDULED',
    group: { id: 'group-1', name: 'مجموعة الصف الثالث' },
    course: { id: 'course-1', subject: 'الرياضيات', instructorName: 'أ. أحمد' },
    room: { id: 'room-1', name: 'قاعة 1' },
    branch: { id: 'branch-1', name: 'فرع الدقي' },
    attendanceCount: 3,
};

const SESSION_2 = {
    ...SESSION,
    id: 'sess-2',
    startsAt: '2026-12-08T18:00:00.000Z',
    endsAt: '2026-12-08T20:00:00.000Z',
    group: { id: 'group-2', name: 'مجموعة الصف الثاني' },
};

const STUDENT = {
    id: 'stu-1',
    name: 'أحمد محمود',
    phone: '01012345678',
    parentPhone: '01099999999',
    photoUrl: null,
    academicYear: '3_SEC',
};

const ATTENDANCE = {
    id: 'att-1',
    sessionId: 'sess-1',
    studentId: 'stu-1',
    status: 'PRESENT',
    scannedAt: '2026-12-08T16:05:00.000Z',
    isManual: false,
    manualReason: null,
    recordedById: 'user-1',
};

const TOKEN = 'A'.repeat(32);

function sessionsEnvelope(sessions = [SESSION]) {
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

function LocationProbe() {
    const location = useLocation();
    return <span data-testid="current-path">{location.pathname}</span>;
}

function renderPage() {
    return render(
        <MemoryRouter initialEntries={['/reception']}>
            <ReceptionPage />
            <LocationProbe />
        </MemoryRouter>,
    );
}

async function renderLoadedPage() {
    renderPage();
    await screen.findAllByText('مجموعة الصف الثالث');
    await act(async () => {});
}

describe('ReceptionPage', () => {
    beforeEach(() => {
        listReceptionSessions.mockResolvedValue(sessionsEnvelope());
        scanAttendance.mockReset();
        markManualAttendance.mockReset();
        searchStudentsForAttendance.mockReset();
        getScanSoundEnabled.mockReturnValue(true);
        isScanSoundSupported.mockReturnValue(true);
    });

    it("loads today's sessions and auto-selects the first one", async () => {
        renderPage();

        expect(screen.getByRole('status')).toHaveTextContent('جارٍ تحميل حصص اليوم...');

        await screen.findAllByText('مجموعة الصف الثالث');

        expect(listReceptionSessions).toHaveBeenCalledWith({ limit: 100 });
        expect(screen.getByText('الحصة المختارة')).toBeInTheDocument();
        expect(screen.getAllByText('الرياضيات • قاعة 1 • فرع الدقي').length).toBeGreaterThan(0);
        expect(screen.getByText('الحضور المسجل: 3')).toBeInTheDocument();
    });

    it('searches the session list with the backend search parameter', async () => {
        await renderLoadedPage();

        fireEvent.change(screen.getByLabelText('بحث في حصص اليوم'), {
            target: { value: 'رياضيات' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'بحث' }));

        await waitFor(() => {
            expect(listReceptionSessions).toHaveBeenLastCalledWith({
                limit: 100,
                search: 'رياضيات',
            });
        });
    });

    it('shows an empty state when no sessions are returned', async () => {
        listReceptionSessions.mockResolvedValue(sessionsEnvelope([]));

        renderPage();

        expect(await screen.findByText('لا توجد حصص اليوم')).toBeInTheDocument();
        expect(screen.getByText('اختر حصة للبدء')).toBeInTheDocument();
    });

    it('shows a safe error state and allows retrying', async () => {
        listReceptionSessions.mockRejectedValueOnce({
            response: { data: { error: { message: 'تعذر تحميل الحصص' } } },
        });

        renderPage();

        expect(await screen.findByRole('alert')).toHaveTextContent('تعذر تحميل الحصص');
        fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));

        await screen.findAllByText('مجموعة الصف الثالث');
        expect(listReceptionSessions).toHaveBeenCalledTimes(2);
    });

    it('scans a QR token, shows safe student info, and clears the input', async () => {
        scanAttendance.mockResolvedValue({
            data: {
                student: STUDENT,
                session: SESSION,
                attendance: ATTENDANCE,
                subscriptionStatus: { status: 'PAID' },
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);

        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        await waitFor(() => {
            expect(scanAttendance).toHaveBeenCalledWith({
                sessionId: 'sess-1',
                qrToken: TOKEN,
            });
        });

        expect(await screen.findByText('أحمد محمود')).toBeInTheDocument();
        expect(screen.getByText('الرياضيات')).toBeInTheDocument();
        expect(screen.getByText('قاعة 1')).toBeInTheDocument();
        expect(screen.getByText('حاضر')).toBeInTheDocument();
        expect(screen.queryByText('الثالث الثانوي')).not.toBeInTheDocument();
        expect(screen.queryByText('مدفوع')).not.toBeInTheDocument();
        expect(screen.queryByText('01012345678')).not.toBeInTheDocument();
        expect(screen.queryByText('01099999999')).not.toBeInTheDocument();
        expect(emitScanFeedback).toHaveBeenCalledWith('success', { soundEnabled: true });
        expect(input).toHaveValue('');
        await waitFor(() => expect(input).toHaveFocus());
    });

    it('shows duplicate-scan feedback with the existing student and status', async () => {
        scanAttendance.mockRejectedValue({
            response: {
                status: 409,
                data: {
                    error: {
                        code: 'DUPLICATE_SCAN',
                        message: 'تم تسجيل حضور هذا الطالب مسبقاً في هذه الحصة',
                        details: {
                            student: STUDENT,
                            attendance: {
                                ...ATTENDANCE,
                                scannedAt: '2026-12-08T16:02:00.000Z',
                            },
                        },
                    },
                },
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('تم تسجيل الحضور مسبقاً')).toBeInTheDocument();
        expect(screen.getByText('أحمد محمود')).toBeInTheDocument();
        expect(screen.getByText('الحالة السابقة:')).toBeInTheDocument();
        expect(screen.getAllByText('حاضر').length).toBeGreaterThan(0);
        expect(emitScanFeedback).toHaveBeenCalledWith('duplicate', { soundEnabled: true });
        expect(screen.queryByText('انتهى وقت تسجيل الحضور.')).not.toBeInTheDocument();
        expect(input).toHaveValue('');
    });

    it('prevents concurrent duplicate scan submissions', async () => {
        const pending = deferred();
        scanAttendance.mockReturnValue(pending.promise);

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });

        const form = input.closest('form');
        fireEvent.submit(form);
        fireEvent.submit(form);

        expect(scanAttendance).toHaveBeenCalledTimes(1);

        pending.resolve({
            data: {
                student: STUDENT,
                session: SESSION,
                attendance: ATTENDANCE,
                subscriptionStatus: null,
            },
        });

        expect(await screen.findByText('أحمد محمود')).toBeInTheDocument();
    });

    it('validates the QR token before calling the backend', async () => {
        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: 'short-token' } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(screen.getByRole('alert')).toHaveTextContent('32 حرفاً');
        expect(scanAttendance).not.toHaveBeenCalled();
    });

    it('keeps INVALID_QR distinct from the scan-window warning', async () => {
        scanAttendance.mockRejectedValue({
            response: {
                status: 404,
                data: {
                    error: {
                        code: 'INVALID_QR',
                        message: 'كارت غير صالح',
                    },
                },
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('كارت الطالب غير صالح')).toBeInTheDocument();
        expect(screen.getByText('كارت غير صالح')).toBeInTheDocument();
        expect(screen.queryByText('انتهى وقت تسجيل الحضور.')).not.toBeInTheDocument();
        expect(input).not.toBeDisabled();
        await waitFor(() => expect(input).toHaveFocus());
    });

    it('shows the dedicated SCAN_WINDOW_CLOSED warning and navigates to the attendance sheet', async () => {
        scanAttendance.mockRejectedValue({
            response: {
                status: 409,
                data: {
                    error: {
                        code: 'SCAN_WINDOW_CLOSED',
                        message: 'انتهى وقت تسجيل الحضور لهذه الحصة',
                        details: { endedAt: {} },
                    },
                },
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('انتهى وقت تسجيل الحضور.')).toBeInTheDocument();
        expect(screen.getByText(/انتهت نافذة تسجيل الحضور لهذه الحصة/)).toBeInTheDocument();
        expect(
            screen.getByText(/يجب فتح كشف الحضور وإغلاق الحصة لتسجيل الغياب/),
        ).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'فتح كشف الحضور' }));

        expect(screen.getByTestId('current-path')).toHaveTextContent('/attendance');
    });

    it.each([
        ['missing', undefined],
        ['null', null],
        ['an invalid object', {}],
        ['an invalid string', 'not-a-date'],
    ])('does not throw when a scan success timestamp is %s', async (_label, value) => {
        scanAttendance.mockResolvedValue({
            data: {
                student: STUDENT,
                session: SESSION,
                attendance: { ...ATTENDANCE, scannedAt: value },
                subscriptionStatus: null,
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('أحمد محمود', {}, { timeout: 3000 })).toBeInTheDocument();
        expect(screen.getByText('وقت التسجيل')).toBeInTheDocument();
    });

    it('renders a scan error safely when the backend timestamp is invalid', async () => {
        scanAttendance.mockRejectedValue({
            response: {
                status: 409,
                data: {
                    error: {
                        code: 'SCAN_TOO_EARLY',
                        message: 'لم يبدأ وقت تسجيل الحضور لهذه الحصة بعد',
                        details: { opensAt: {} },
                    },
                },
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('لم يبدأ وقت تسجيل الحضور بعد')).toBeInTheDocument();
        expect(screen.queryByText(/يفتح باب الحضور الساعة/)).not.toBeInTheDocument();
    });

    it.each([
        ['SESSION_CLOSED', 'الحصة مغلقة', 'هذه الحصة مغلقة ولا يمكن تسجيل الحضور بها'],
        ['SESSION_CANCELLED', 'الحصة ملغاة', 'هذه الحصة ملغاة ولا يمكن تسجيل الحضور بها'],
    ])('keeps %s distinct from the scan-window warning', async (code, title, message) => {
        scanAttendance.mockRejectedValue({
            response: {
                status: 409,
                data: {
                    error: { code, message },
                },
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText(title)).toBeInTheDocument();
        expect(screen.getByText(message)).toBeInTheDocument();
        expect(screen.queryByText('انتهى وقت تسجيل الحضور.')).not.toBeInTheDocument();
    });

    it('keeps INVALID_QR distinct from STUDENT_NOT_ENROLLED', async () => {
        scanAttendance.mockRejectedValue({
            response: {
                status: 409,
                data: {
                    error: {
                        code: 'STUDENT_NOT_ENROLLED',
                        message: 'الطالب غير مسجل في مجموعة هذه الحصة',
                    },
                },
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('الطالب غير مسجل في هذه المجموعة')).toBeInTheDocument();
        expect(screen.getByText('الطالب غير مسجل في مجموعة هذه الحصة')).toBeInTheDocument();
        expect(screen.queryByText('كارت الطالب غير صالح')).not.toBeInTheDocument();
    });

    it('toggles and persists the scan sound preference', async () => {
        await renderLoadedPage();

        fireEvent.click(screen.getByRole('button', { name: 'الصوت مفعّل' }));

        expect(setScanSoundEnabled).toHaveBeenCalledWith(false);
        expect(screen.getByRole('button', { name: 'الصوت مكتوم' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'الصوت مكتوم' }));

        expect(setScanSoundEnabled).toHaveBeenLastCalledWith(true);
        expect(screen.getByRole('button', { name: 'الصوت مفعّل' })).toBeInTheDocument();
    });

    it('keeps the scanner usable after a failed scan', async () => {
        scanAttendance
            .mockRejectedValueOnce({
                response: {
                    status: 404,
                    data: {
                        error: {
                            code: 'INVALID_QR',
                            message: 'كارت غير صالح',
                        },
                    },
                },
            })
            .mockResolvedValueOnce({
                data: {
                    student: STUDENT,
                    session: SESSION,
                    attendance: ATTENDANCE,
                    subscriptionStatus: null,
                },
            });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('كارت الطالب غير صالح')).toBeInTheDocument();
        expect(input).not.toBeDisabled();
        await waitFor(() => expect(input).toHaveFocus());
        expect(input).toHaveValue('');

        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('أحمد محمود')).toBeInTheDocument();
        expect(input).toHaveValue('');
    });

    it('clears stale scan feedback when the selected session changes', async () => {
        listReceptionSessions.mockResolvedValue(sessionsEnvelope([SESSION, SESSION_2]));
        scanAttendance.mockRejectedValue({
            response: {
                status: 404,
                data: {
                    error: {
                        code: 'INVALID_QR',
                        message: 'كارت غير صالح',
                    },
                },
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        fireEvent.change(input, { target: { value: TOKEN } });
        fireEvent.click(screen.getByRole('button', { name: 'تسجيل الحضور' }));

        expect(await screen.findByText('كارت الطالب غير صالح')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /مجموعة الصف الثاني/ }));

        await waitFor(() => {
            expect(screen.queryByText('كارت الطالب غير صالح')).not.toBeInTheDocument();
        });
    });

    it('submits camera scans without moving focus and keeps the camera open', async () => {
        scanAttendance.mockResolvedValue({
            data: {
                student: STUDENT,
                session: SESSION,
                attendance: ATTENDANCE,
                subscriptionStatus: null,
            },
        });

        await renderLoadedPage();
        const input = screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/);
        input.blur();
        expect(input).not.toHaveFocus();

        fireEvent.click(screen.getByRole('button', { name: 'تشغيل الكاميرا' }));
        expect(await screen.findByTestId('camera-scanner')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'محاكاة مسح الكاميرا' }));

        await waitFor(() => {
            expect(scanAttendance).toHaveBeenCalledWith({
                sessionId: 'sess-1',
                qrToken: TOKEN,
            });
        });

        expect(await screen.findByText('أحمد محمود')).toBeInTheDocument();
        expect(screen.getByTestId('camera-scanner')).toBeInTheDocument();
        expect(input).not.toHaveFocus();
        expect(input).toHaveValue('');
    });

    it('keeps camera mode open after a successful scan', async () => {
        scanAttendance.mockResolvedValue({
            data: {
                student: STUDENT,
                session: SESSION,
                attendance: ATTENDANCE,
                subscriptionStatus: null,
            },
        });

        await renderLoadedPage();
        fireEvent.click(screen.getByRole('button', { name: 'تشغيل الكاميرا' }));
        await screen.findByTestId('camera-scanner');
        fireEvent.click(screen.getByRole('button', { name: 'محاكاة مسح الكاميرا' }));

        expect(await screen.findByText('أحمد محمود')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'إيقاف الكاميرا' })).toBeInTheDocument();
        expect(screen.getByTestId('camera-scanner')).toBeInTheDocument();
    });

    it('ignores different camera tokens while a scan is pending', async () => {
        const pending = deferred();
        scanAttendance.mockReturnValue(pending.promise);

        await renderLoadedPage();
        fireEvent.click(screen.getByRole('button', { name: 'تشغيل الكاميرا' }));
        await screen.findByTestId('camera-scanner');
        fireEvent.click(screen.getByRole('button', { name: 'محاكاة مسح الكاميرا' }));

        expect(scanAttendance).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: 'محاكاة مسح آخر' }));
        expect(scanAttendance).toHaveBeenCalledTimes(1);

        pending.resolve({
            data: {
                student: STUDENT,
                session: SESSION,
                attendance: ATTENDANCE,
                subscriptionStatus: null,
            },
        });

        expect(await screen.findByText('أحمد محمود')).toBeInTheDocument();
    });

    it('closes the camera and ignores stale detections after changing sessions', async () => {
        listReceptionSessions.mockResolvedValue(sessionsEnvelope([SESSION, SESSION_2]));

        await renderLoadedPage();
        fireEvent.click(screen.getByRole('button', { name: 'تشغيل الكاميرا' }));
        await screen.findByTestId('camera-scanner');
        const staleOnToken = globalThis.__cameraOnToken;
        expect(staleOnToken).toEqual(expect.any(Function));

        fireEvent.click(screen.getByRole('button', { name: /مجموعة الصف الثاني/ }));

        await waitFor(() => {
            expect(screen.queryByTestId('camera-scanner')).not.toBeInTheDocument();
        });

        await act(async () => {
            staleOnToken(TOKEN);
        });

        expect(scanAttendance).not.toHaveBeenCalled();
    });

    it('closes camera mode without submitting a stale detection', async () => {
        await renderLoadedPage();
        fireEvent.click(screen.getByRole('button', { name: 'تشغيل الكاميرا' }));
        await screen.findByTestId('camera-scanner');
        const staleOnToken = globalThis.__cameraOnToken;

        fireEvent.click(screen.getByRole('button', { name: 'إغلاق معاينة الكاميرا' }));

        expect(screen.queryByTestId('camera-scanner')).not.toBeInTheDocument();

        await act(async () => {
            staleOnToken(TOKEN);
        });

        expect(scanAttendance).not.toHaveBeenCalled();
    });

    it('submits manual attendance and shows a success notice', async () => {
        searchStudentsForAttendance.mockResolvedValue({ data: [STUDENT] });
        markManualAttendance.mockResolvedValue({
            data: {
                student: STUDENT,
                session: SESSION,
                attendance: { ...ATTENDANCE, isManual: true, manualReason: 'نسيان الكارت' },
            },
        });

        await renderLoadedPage();
        fireEvent.click(screen.getByRole('button', { name: 'تحضير يدوي' }));

        const dialog = screen.getByRole('dialog', { name: 'تحضير يدوي' });
        fireEvent.change(within(dialog).getByLabelText(/بحث بالاسم أو رقم الهاتف/), {
            target: { value: 'أحمد' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'بحث' }));

        const option = await within(dialog).findByRole('option', { name: /أحمد محمود/ });
        fireEvent.click(option);
        fireEvent.change(within(dialog).getByLabelText(/سبب التحضير اليدوي/), {
            target: { value: 'نسيان الكارت' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'تسجيل الحضور اليدوي' }));

        await waitFor(() => {
            expect(markManualAttendance).toHaveBeenCalledWith({
                sessionId: 'sess-1',
                studentId: 'stu-1',
                reason: 'نسيان الكارت',
            });
        });
        expect(await screen.findByText('تم تسجيل حضور أحمد محمود يدوياً.')).toBeInTheDocument();
        expect(screen.queryByRole('dialog', { name: 'تحضير يدوي' })).not.toBeInTheDocument();
    });

    it('disables scanning and manual attendance for closed sessions', async () => {
        listReceptionSessions.mockResolvedValue(
            sessionsEnvelope([{ ...SESSION, status: 'CLOSED' }]),
        );

        await renderLoadedPage();

        expect(screen.getByLabelText(/امسح كارت الطالب أو الصق رمز QR/)).toBeDisabled();
        expect(screen.getByRole('button', { name: 'تشغيل الكاميرا' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'تحضير يدوي' })).toBeDisabled();
        expect(
            screen.getByText('هذه الحصة ملغاة أو مغلقة، ولا يمكن تسجيل حضور جديد فيها.'),
        ).toBeInTheDocument();
    });
});
