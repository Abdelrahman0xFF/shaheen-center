import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatTimeCairo } from '../../../utils/formatters';
import { ScanResultOverlay } from './ScanResultOverlay';

const SESSION = {
    id: 'sess-1',
    startsAt: '2026-12-08T16:00:00.000Z',
    endsAt: '2026-12-08T18:00:00.000Z',
    status: 'SCHEDULED',
    group: { id: 'group-1', name: 'مجموعة الصف الثالث' },
    course: { id: 'course-1', subject: 'الرياضيات' },
    room: { id: 'room-1', name: 'قاعة 1' },
};

const STUDENT = {
    id: 'stu-1',
    name: 'أحمد محمود',
    phone: '01012345678',
    parentPhone: '01099999999',
    photoUrl: 'https://example.test/photo.jpg',
    nationalIdEncrypted: 'encrypted-value',
};

const ATTENDANCE = {
    id: 'att-1',
    sessionId: 'sess-1',
    studentId: 'stu-1',
    status: 'PRESENT',
    scannedAt: '2026-12-08T16:05:00.000Z',
    recordedById: 'user-1',
};

function successFeedback(overrides = {}) {
    return {
        key: 1,
        kind: 'success',
        result: {
            student: STUDENT,
            session: SESSION,
            attendance: ATTENDANCE,
            subscriptionStatus: { status: 'PAID' },
        },
        ...overrides,
    };
}

function errorFeedback(code, { message = 'رسالة الخطأ', details = null, key = 2 } = {}) {
    return {
        key,
        kind: 'error',
        error: { code, message, details },
    };
}

afterEach(() => {
    vi.useRealTimers();
});

describe('ScanResultOverlay', () => {
    it('renders a PRESENT result with the required card information only', () => {
        const { container } = render(
            <ScanResultOverlay feedback={successFeedback()} onDismiss={vi.fn()} />,
        );

        expect(screen.getByRole('status')).toHaveTextContent('تم تسجيل الحضور');
        expect(screen.getByText('أحمد محمود')).toBeInTheDocument();
        expect(screen.getByText('الرياضيات')).toBeInTheDocument();
        expect(screen.getByText('مجموعة الصف الثالث')).toBeInTheDocument();
        expect(screen.getByText('قاعة 1')).toBeInTheDocument();
        expect(screen.getByText('حاضر')).toBeInTheDocument();
        expect(screen.getByText('وقت التسجيل')).toBeInTheDocument();
        expect(screen.getByText(formatTimeCairo(ATTENDANCE.scannedAt))).toBeInTheDocument();

        expect(screen.queryByText('01012345678')).not.toBeInTheDocument();
        expect(screen.queryByText('01099999999')).not.toBeInTheDocument();
        expect(screen.queryByText('مدفوع')).not.toBeInTheDocument();
        expect(container.querySelector('img')).not.toBeInTheDocument();
        expect(screen.queryByText(/national/i)).not.toBeInTheDocument();
    });

    it('renders a LATE result with the late title and badge', () => {
        const feedback = successFeedback({
            result: {
                student: STUDENT,
                session: SESSION,
                attendance: { ...ATTENDANCE, status: 'LATE' },
            },
        });

        render(<ScanResultOverlay feedback={feedback} onDismiss={vi.fn()} />);

        expect(screen.getByRole('status')).toHaveTextContent('تم تسجيل الحضور متأخراً');
        expect(screen.getByText('متأخر')).toBeInTheDocument();
    });

    it('renders a duplicate result with the original attendance timestamp', () => {
        const originalTime = '2026-12-08T16:02:00.000Z';
        const feedback = {
            key: 3,
            kind: 'duplicate',
            error: {
                code: 'DUPLICATE_SCAN',
                message: 'تم تسجيل حضور هذا الطالب مسبقاً في هذه الحصة',
                details: {
                    student: STUDENT,
                    session: SESSION,
                    attendance: { ...ATTENDANCE, scannedAt: originalTime },
                },
            },
        };

        render(<ScanResultOverlay feedback={feedback} onDismiss={vi.fn()} />);

        expect(screen.getByRole('status')).toHaveTextContent('تم تسجيل الحضور مسبقاً');
        expect(screen.getByText('أحمد محمود')).toBeInTheDocument();
        expect(screen.getByText('وقت الحضور الأصلي')).toBeInTheDocument();
        expect(screen.getByText(formatTimeCairo(originalTime))).toBeInTheDocument();
        expect(screen.getByText('الحالة السابقة:')).toBeInTheDocument();
    });

    it.each([
        ['INVALID_QR', 'كارت الطالب غير صالح'],
        ['STUDENT_NOT_ENROLLED', 'الطالب غير مسجل في هذه المجموعة'],
        ['BRANCH_FORBIDDEN', 'لا يمكنك الوصول لبيانات هذا الفرع'],
        ['SESSION_CLOSED', 'الحصة مغلقة'],
        ['SESSION_CANCELLED', 'الحصة ملغاة'],
        ['SCAN_TOO_EARLY', 'لم يبدأ وقت تسجيل الحضور بعد'],
    ])('maps %s to its own error title', (code, title) => {
        render(<ScanResultOverlay feedback={errorFeedback(code)} onDismiss={vi.fn()} />);

        expect(screen.getByRole('alert')).toHaveTextContent(title);
        expect(screen.getByText('رسالة الخطأ')).toBeInTheDocument();
    });

    it('does not collapse unrelated errors into the not-enrolled message', () => {
        render(
            <ScanResultOverlay
                feedback={errorFeedback('INVALID_QR', { message: 'كارت غير صالح' })}
                onDismiss={vi.fn()}
            />,
        );

        expect(screen.getByText('كارت الطالب غير صالح')).toBeInTheDocument();
        expect(screen.queryByText('الطالب غير مسجل في هذه المجموعة')).not.toBeInTheDocument();
    });

    it('shows the scan opening time when supplied by the backend', () => {
        const opensAt = '2026-12-08T15:00:00.000Z';
        render(
            <ScanResultOverlay
                feedback={errorFeedback('SCAN_TOO_EARLY', {
                    message: 'لم يبدأ وقت تسجيل الحضور لهذه الحصة بعد',
                    details: { opensAt },
                })}
                onDismiss={vi.fn()}
            />,
        );

        expect(
            screen.getByText(`يفتح باب الحضور الساعة ${formatTimeCairo(opensAt)}`),
        ).toBeInTheDocument();
    });

    it('auto-dismisses a non-persistent result after three seconds', () => {
        vi.useFakeTimers();
        const onDismiss = vi.fn();

        render(<ScanResultOverlay feedback={successFeedback()} onDismiss={onDismiss} />);

        act(() => {
            vi.advanceTimersByTime(2999);
        });
        expect(onDismiss).not.toHaveBeenCalled();

        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('resets the dismissal timer when a new result replaces the previous one', () => {
        vi.useFakeTimers();
        const onDismiss = vi.fn();

        const { rerender } = render(
            <ScanResultOverlay feedback={successFeedback({ key: 1 })} onDismiss={onDismiss} />,
        );

        act(() => {
            vi.advanceTimersByTime(2000);
        });

        rerender(
            <ScanResultOverlay feedback={successFeedback({ key: 2 })} onDismiss={onDismiss} />,
        );

        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(onDismiss).not.toHaveBeenCalled();

        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('keeps SCAN_WINDOW_CLOSED visible until dismissed and preserves the attendance action', () => {
        vi.useFakeTimers();
        const onDismiss = vi.fn();
        const onOpenAttendanceSheet = vi.fn();

        render(
            <ScanResultOverlay
                feedback={errorFeedback('SCAN_WINDOW_CLOSED', {
                    message: 'انتهى وقت تسجيل الحضور لهذه الحصة',
                })}
                onDismiss={onDismiss}
                onOpenAttendanceSheet={onOpenAttendanceSheet}
            />,
        );

        act(() => {
            vi.advanceTimersByTime(10000);
        });

        expect(screen.getByText('انتهى وقت تسجيل الحضور.')).toBeInTheDocument();
        expect(onDismiss).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'فتح كشف الحضور' }));
        expect(onOpenAttendanceSheet).toHaveBeenCalledTimes(1);
    });

    it('dismisses via the accessible close button', () => {
        const onDismiss = vi.fn();
        render(<ScanResultOverlay feedback={successFeedback()} onDismiss={onDismiss} />);

        fireEvent.click(screen.getByRole('button', { name: 'إغلاق نتيجة المسح' }));

        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('exposes error results as assertive alerts and successful results as polite status', () => {
        const { rerender } = render(
            <ScanResultOverlay feedback={successFeedback()} onDismiss={vi.fn()} />,
        );
        expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');

        rerender(
            <ScanResultOverlay
                feedback={errorFeedback('INVALID_QR', { key: 9 })}
                onDismiss={vi.fn()}
            />,
        );
        expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive');
    });
});
