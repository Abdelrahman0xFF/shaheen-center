import {
    AlertCircle,
    AlertTriangle,
    BookOpen,
    CalendarDays,
    CheckCircle2,
    ClipboardCheck,
    Clock,
    MapPin,
    User,
    Users,
    X,
} from 'lucide-react';
import { useEffect } from 'react';
import { Badge, Button } from '../../../components/ui';
import { formatDateCairo, formatTimeCairo } from '../../../utils/formatters';
import './ScanResultOverlay.css';

const AUTO_DISMISS_MS = 3000;

const ATTENDANCE_STATUS_META = {
    PRESENT: { label: 'حاضر', variant: 'paid' },
    LATE: { label: 'متأخر', variant: 'late' },
    ABSENT: { label: 'غائب', variant: 'due' },
    EXCUSED: { label: 'بعذر', variant: 'info' },
};

const TONE_META = {
    success: {
        border: 'border-status-paid/30',
        bar: 'bg-status-paid',
        icon: 'bg-status-paid-bg text-status-paid-text',
        eyebrow: 'text-status-paid-text',
    },
    late: {
        border: 'border-status-late/30',
        bar: 'bg-status-late',
        icon: 'bg-status-late-bg text-status-late-text',
        eyebrow: 'text-status-late-text',
    },
    error: {
        border: 'border-status-due/30',
        bar: 'bg-status-due',
        icon: 'bg-status-due-bg text-status-due-text',
        eyebrow: 'text-status-due-text',
    },
};

const ERROR_META = {
    INVALID_QR: {
        title: 'كارت الطالب غير صالح',
        tone: 'error',
        icon: AlertCircle,
    },
    INVALID_TOKEN: {
        title: 'رمز QR غير صالح',
        tone: 'error',
        icon: AlertCircle,
    },
    STUDENT_NOT_ENROLLED: {
        title: 'الطالب غير مسجل في هذه المجموعة',
        tone: 'error',
        icon: AlertCircle,
    },
    STUDENT_TIME_CONFLICT: {
        title: 'الطالب حاضر في حصة أخرى بنفس التوقيت',
        tone: 'late',
        icon: AlertTriangle,
    },
    STUDENT_INACTIVE: {
        title: 'الطالب غير نشط',
        tone: 'error',
        icon: AlertCircle,
    },
    BRANCH_FORBIDDEN: {
        title: 'لا يمكنك الوصول لبيانات هذا الفرع',
        tone: 'error',
        icon: AlertCircle,
    },
    SESSION_NOT_FOUND: {
        title: 'الحصة غير موجودة',
        tone: 'error',
        icon: AlertCircle,
    },
    SESSION_CLOSED: {
        title: 'الحصة مغلقة',
        tone: 'error',
        icon: AlertCircle,
    },
    SESSION_CANCELLED: {
        title: 'الحصة ملغاة',
        tone: 'error',
        icon: AlertCircle,
    },
    SESSION_LOCKED: {
        title: 'الحصة غير متاحة للتسجيل',
        tone: 'error',
        icon: AlertCircle,
    },
    SCAN_TOO_EARLY: {
        title: 'لم يبدأ وقت تسجيل الحضور بعد',
        tone: 'late',
        icon: AlertTriangle,
    },
    SCAN_WINDOW_CLOSED: {
        title: 'انتهى وقت تسجيل الحضور.',
        tone: 'late',
        icon: AlertTriangle,
        persistent: true,
        showAttendanceAction: true,
    },
    NO_SESSION: {
        title: 'اختر حصة أولاً',
        tone: 'error',
        icon: AlertCircle,
    },
    NO_BRANCH_ASSIGNED: {
        title: 'لم يتم تعيين فرع لهذا الحساب',
        tone: 'error',
        icon: AlertCircle,
    },
    FORBIDDEN: {
        title: 'ليس لديك صلاحية تنفيذ هذا الإجراء',
        tone: 'error',
        icon: AlertCircle,
    },
    VALIDATION_ERROR: {
        title: 'بيانات المسح غير صالحة',
        tone: 'error',
        icon: AlertCircle,
    },
    DEFAULT: {
        title: 'تعذر تسجيل الحضور',
        tone: 'error',
        icon: AlertCircle,
    },
};

function statusMeta(status) {
    return (
        ATTENDANCE_STATUS_META[status] || {
            label: status || '—',
            variant: 'neutral',
        }
    );
}

function timeLabel(value) {
    const label = formatTimeCairo(value);
    return label === '—' ? null : label;
}

function sessionTimeLabel(session) {
    const start = timeLabel(session?.startsAt);
    const end = timeLabel(session?.endsAt);
    const date = session?.startsAt ? formatDateCairo(session.startsAt) : null;

    if (!start && !end && !date) return '—';
    if (start && end) return `${date ? `${date} • ` : ''}${start} — ${end}`;
    return [date, start || end].filter(Boolean).join(' • ') || '—';
}

function buildView(feedback) {
    if (!feedback) return null;

    if (feedback.kind === 'success') {
        const result = feedback.result || {};
        const attendance = result.attendance || {};
        const meta = statusMeta(attendance.status);
        const isLate = attendance.status === 'LATE';

        return {
            kind: 'success',
            tone: isLate ? 'late' : 'success',
            icon: isLate ? Clock : CheckCircle2,
            eyebrow: isLate ? 'حضور متأخر' : 'تم التسجيل',
            title: isLate ? 'تم تسجيل الحضور متأخراً' : 'تم تسجيل الحضور',
            message: isLate
                ? 'تم حفظ حضور الطالب، وتم تسجيله متأخراً لهذه الحصة.'
                : 'تم حفظ حضور الطالب لهذه الحصة بنجاح.',
            student: result.student || null,
            session: result.session || null,
            attendance,
            status: meta,
            scannedAt: attendance.scannedAt,
            duplicate: false,
        };
    }

    const error = feedback.error || {};
    const details = error.details || {};
    const attendance = details.attendance || {};

    if (feedback.kind === 'duplicate' || error.code === 'DUPLICATE_SCAN') {
        return {
            kind: 'duplicate',
            tone: 'late',
            icon: Clock,
            eyebrow: 'مسح مكرر',
            title: 'تم تسجيل الحضور مسبقاً',
            message: error.message || 'هذا الطالب مسجل بالفعل في هذه الحصة.',
            student: details.student || null,
            session: details.session || null,
            attendance,
            status: statusMeta(attendance.status),
            scannedAt: attendance.scannedAt,
            duplicate: true,
        };
    }

    const meta = ERROR_META[error.code] || ERROR_META.DEFAULT;

    return {
        kind: 'error',
        tone: meta.tone,
        icon: meta.icon,
        eyebrow: 'تعذر تسجيل الحضور',
        title: meta.title,
        message: error.message || 'تعذر تسجيل الحضور. حاول مرة أخرى.',
        student: details.student || null,
        attendance,
        status: attendance.status ? statusMeta(attendance.status) : null,
        scannedAt: null,
        opensAt: timeLabel(details.opensAt),
        endedAt: timeLabel(details.endedAt),
        persistent: Boolean(meta.persistent),
        showAttendanceAction: Boolean(meta.showAttendanceAction),
        code: error.code,
    };
}

function DetailItem({ label, value, icon: Icon, className = '' }) {
    return (
        <div className={className}>
            <dt className="flex items-center gap-1 text-xs text-ink-600">
                {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                {label}
            </dt>
            <dd className="mt-0.5 font-semibold text-ink-900">{value || '—'}</dd>
        </div>
    );
}

export function ScanResultOverlay({ feedback, onDismiss, onOpenAttendanceSheet }) {
    const view = buildView(feedback);
    const isError = view?.kind === 'error';
    const persistent = Boolean(view?.persistent);

    useEffect(() => {
        if (!view || persistent || !onDismiss) return undefined;

        const timer = window.setTimeout(() => onDismiss(), AUTO_DISMISS_MS);
        return () => window.clearTimeout(timer);
    }, [feedback?.key, onDismiss, persistent]);

    if (!view) return null;

    const tone = TONE_META[view.tone] || TONE_META.error;
    const Icon = view.icon;
    const showSessionDetails = view.kind === 'success' || view.kind === 'duplicate';
    const session = view.session;
    const showStatusPrevious = view.kind === 'duplicate' && view.status;

    return (
        <div
            className="pointer-events-none fixed inset-x-0 top-20 z-40 flex justify-center px-4"
            data-testid="scan-result-overlay"
        >
            <section
                role={isError ? 'alert' : 'status'}
                aria-live={isError ? 'assertive' : 'polite'}
                aria-atomic="true"
                className={`scan-result-overlay pointer-events-auto w-full max-w-md overflow-hidden rounded-2xl border bg-surface-card shadow-2xl ring-1 ring-ink-900/5 ${tone.border}`}
            >
                <div className={`h-1 w-full ${tone.bar}`} />

                <div className="p-4">
                    <div className="flex items-start gap-3">
                        <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${tone.icon}`}
                        >
                            <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>

                        <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <p
                                        className={`text-xs font-bold uppercase tracking-wide ${tone.eyebrow}`}
                                    >
                                        {view.eyebrow}
                                    </p>
                                    <h2 className="mt-0.5 text-base font-bold text-ink-900">
                                        {view.title}
                                    </h2>
                                </div>

                                <button
                                    type="button"
                                    onClick={onDismiss}
                                    aria-label="إغلاق نتيجة المسح"
                                    className="shrink-0 rounded-full p-1.5 text-ink-600 transition hover:bg-surface-muted hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                                >
                                    <X className="h-4 w-4" aria-hidden="true" />
                                </button>
                            </div>

                            {view.message && (
                                <p className="mt-1.5 text-sm leading-6 text-ink-700">
                                    {view.message}
                                </p>
                            )}

                            {!showSessionDetails && view.student?.name && (
                                <p className="mt-2 text-sm text-ink-700">
                                    الطالب: <strong>{view.student.name}</strong>
                                </p>
                            )}

                            {showSessionDetails && (
                                <>
                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                        <span className="flex min-w-0 items-center gap-1.5 text-base font-bold text-ink-900">
                                            <User
                                                className="h-4 w-4 shrink-0 text-ink-600"
                                                aria-hidden="true"
                                            />
                                            <span className="truncate">
                                                {view.student?.name || 'طالب'}
                                            </span>
                                        </span>
                                        <Badge variant={view.status.variant}>
                                            {view.status.label}
                                        </Badge>
                                    </div>

                                    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                                        <DetailItem
                                            label="المادة"
                                            value={session?.course?.subject}
                                            icon={BookOpen}
                                        />
                                        <DetailItem
                                            label="المجموعة"
                                            value={session?.group?.name}
                                            icon={Users}
                                        />
                                        <DetailItem
                                            label="وقت الحصة"
                                            value={sessionTimeLabel(session)}
                                            icon={CalendarDays}
                                            className="col-span-2"
                                        />
                                        <DetailItem
                                            label="القاعة"
                                            value={session?.room?.name}
                                            icon={MapPin}
                                        />
                                        {view.kind === 'success' ? (
                                            <DetailItem
                                                label="وقت التسجيل"
                                                value={timeLabel(view.scannedAt) || '—'}
                                                icon={Clock}
                                            />
                                        ) : (
                                            <DetailItem
                                                label="وقت الحضور الأصلي"
                                                value={timeLabel(view.scannedAt) || '—'}
                                                icon={Clock}
                                            />
                                        )}
                                    </dl>
                                </>
                            )}

                            {showStatusPrevious && (
                                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-700">
                                    <span>الحالة السابقة:</span>
                                    <Badge variant={view.status.variant}>{view.status.label}</Badge>
                                    {timeLabel(view.scannedAt) && (
                                        <span>الساعة {timeLabel(view.scannedAt)}</span>
                                    )}
                                </p>
                            )}

                            {view.opensAt && (
                                <p className="mt-2 text-sm text-ink-700">
                                    يفتح باب الحضور الساعة {view.opensAt}
                                </p>
                            )}

                            {view.endedAt && (
                                <p className="mt-2 text-sm text-ink-700">
                                    انتهت نافذة الحضور الساعة {view.endedAt}
                                </p>
                            )}

                            {view.code === 'SCAN_WINDOW_CLOSED' && (
                                <div className="mt-2 space-y-2 text-sm text-status-late-text">
                                    <p>
                                        انتهت نافذة تسجيل الحضور لهذه الحصة، لكن الحصة قد تكون ما
                                        زالت مفتوحة ولم تُغلق بعد. يجب فتح كشف الحضور وإغلاق الحصة
                                        لتسجيل الغياب.
                                    </p>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={onOpenAttendanceSheet}
                                    >
                                        <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                                        فتح كشف الحضور
                                    </Button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
}
