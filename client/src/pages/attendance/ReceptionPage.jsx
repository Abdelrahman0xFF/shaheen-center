import {
    AlertCircle,
    AlertTriangle,
    CalendarDays,
    CheckCircle2,
    ClipboardCheck,
    RefreshCw,
    ScanLine,
    Search,
    UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listReceptionSessions, scanAttendance } from '../../api/attendance';
import { Badge, Button, Card, EmptyState, Input, PageHeader } from '../../components/ui';
import { useSafeSubmit } from '../../hooks/useSafeSubmit';
import { formatDateCairo, formatTimeCairo } from '../../utils/formatters';
import { safeSubmissionMessage } from '../../utils/submission';
import { formatAcademicYear } from './attendanceLabels';
import { ManualAttendanceModal } from './components/ManualAttendanceModal';

const QR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;
const LOCKED_SESSION_STATUSES = new Set(['CANCELLED', 'CLOSED']);

const SESSION_STATUS_META = {
    SCHEDULED: { label: 'مجدولة', variant: 'info' },
    RESCHEDULED: { label: 'معاد جدولتها', variant: 'late' },
    CANCELLED: { label: 'ملغاة', variant: 'due' },
    CLOSED: { label: 'مغلقة', variant: 'neutral' },
};

const ATTENDANCE_STATUS_META = {
    PRESENT: { label: 'حاضر', variant: 'paid' },
    LATE: { label: 'متأخر', variant: 'late' },
    ABSENT: { label: 'غائب', variant: 'due' },
    EXCUSED: { label: 'بعذر', variant: 'info' },
};

const SUBSCRIPTION_STATUS_META = {
    PAID: { label: 'مدفوع', variant: 'paid' },
    DUE: { label: 'مستحق', variant: 'due' },
    EXPIRED: { label: 'منتهي', variant: 'due' },
};

const SCAN_ERROR_TITLES = {
    DUPLICATE_SCAN: 'تم تسجيل الحضور مسبقاً',
    INVALID_QR: 'كارت الطالب غير صالح',
    INVALID_TOKEN: 'رمز QR غير صالح',
    SESSION_CLOSED: 'الحصة مغلقة',
    SESSION_CANCELLED: 'الحصة ملغاة',
    SESSION_LOCKED: 'الحصة غير متاحة للتسجيل',
    SCAN_TOO_EARLY: 'لم يبدأ وقت تسجيل الحضور بعد',
    STUDENT_NOT_ENROLLED: 'الطالب غير مسجل في هذه المجموعة',
    NO_SESSION: 'اختر حصة أولاً',
};

function SessionStatusBadge({ status }) {
    const meta = SESSION_STATUS_META[status] || { label: status || '—', variant: 'neutral' };
    return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

function AttendanceStatusBadge({ status }) {
    const meta = ATTENDANCE_STATUS_META[status] || { label: status || '—', variant: 'neutral' };
    return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

function SubscriptionStatusBadge({ status }) {
    const meta = SUBSCRIPTION_STATUS_META[status];
    if (!meta) return null;
    return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

function sessionMeta(session) {
    return [session?.course?.subject, session?.room?.name, session?.branch?.name]
        .filter(Boolean)
        .join(' • ');
}

function timeLabel(value) {
    const label = formatTimeCairo(value);
    return label === '—' ? null : label;
}

function StudentAvatar({ student }) {
    const initial = student?.name?.trim()?.charAt(0) || 'ط';

    if (student?.photoUrl) {
        return (
            <img
                src={student.photoUrl}
                alt=""
                className="h-14 w-14 shrink-0 rounded-full border border-surface-border object-cover"
            />
        );
    }

    return (
        <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand-50 text-lg font-bold text-brand-700"
        >
            {initial}
        </div>
    );
}

export function ReceptionPage() {
    const navigate = useNavigate();
    const [sessions, setSessions] = useState([]);
    const [sessionsLoading, setSessionsLoading] = useState(true);
    const [sessionsError, setSessionsError] = useState('');
    const [search, setSearch] = useState('');
    const [appliedSearch, setAppliedSearch] = useState('');
    const [selectedSessionId, setSelectedSessionId] = useState('');
    const [scanToken, setScanToken] = useState('');
    const [scanResult, setScanResult] = useState(null);
    const [scanError, setScanError] = useState(null);
    const [manualOpen, setManualOpen] = useState(false);
    const [manualNotice, setManualNotice] = useState('');
    const scanFieldRef = useRef(null);
    const { submitting: scanning, submit: submitScan } = useSafeSubmit();

    const loadSessions = useCallback(async (searchTerm = '') => {
        setSessionsLoading(true);
        setSessionsError('');

        try {
            const params = { limit: 100 };
            if (searchTerm.trim()) {
                params.search = searchTerm.trim();
            }

            const response = await listReceptionSessions(params);
            const items = response?.data || [];
            setSessions(items);
            setSelectedSessionId((current) => {
                if (current && items.some((session) => session.id === current)) {
                    return current;
                }
                return items[0]?.id || '';
            });
        } catch (error) {
            setSessionsError(safeSubmissionMessage(error, 'تعذر تحميل حصص اليوم'));
        } finally {
            setSessionsLoading(false);
        }
    }, []);

    useEffect(() => {
        loadSessions();
    }, [loadSessions]);

    const selectedSession = useMemo(
        () => sessions.find((session) => session.id === selectedSessionId) || null,
        [sessions, selectedSessionId],
    );
    const sessionLocked = selectedSession
        ? LOCKED_SESSION_STATUSES.has(selectedSession.status)
        : false;

    const focusScanInput = useCallback(() => {
        scanFieldRef.current?.querySelector('input')?.focus();
    }, []);

    useEffect(() => {
        if (selectedSessionId && !sessionLocked) {
            focusScanInput();
        }
    }, [selectedSessionId, sessionLocked, focusScanInput]);

    useEffect(() => {
        setScanToken('');
        setScanResult(null);
        setScanError(null);
        setManualNotice('');
    }, [selectedSessionId]);

    function handleSessionSearch(event) {
        event.preventDefault();
        const term = search.trim();
        setAppliedSearch(term);
        loadSessions(term);
    }

    function handleResetSearch() {
        setSearch('');
        setAppliedSearch('');
        loadSessions('');
    }

    async function handleScanSubmit(event) {
        event.preventDefault();
        setScanError(null);
        setScanResult(null);
        setManualNotice('');

        if (!selectedSession) {
            setScanError({ code: 'NO_SESSION', message: 'اختر حصة أولاً قبل مسح الكارت' });
            return;
        }
        if (sessionLocked) {
            setScanError({
                code: 'SESSION_LOCKED',
                message: 'لا يمكن تسجيل الحضور في حصة ملغاة أو مغلقة',
            });
            return;
        }

        const token = scanToken.trim();
        if (!QR_TOKEN_PATTERN.test(token)) {
            setScanError({
                code: 'INVALID_TOKEN',
                message: 'رمز QR يجب أن يكون 32 حرفاً من الحروف الإنجليزية أو الأرقام',
            });
            setScanToken('');
            focusScanInput();
            return;
        }

        let payload = null;
        const result = await submitScan(async () => {
            const response = await scanAttendance({
                sessionId: selectedSession.id,
                qrToken: token,
            });
            payload = response?.data || null;
        });

        setScanToken('');
        focusScanInput();

        if (!result.submitted) return;

        if (result.error) {
            const backendError = result.error?.response?.data?.error;
            setScanError({
                code: backendError?.code || 'SCAN_FAILED',
                message: safeSubmissionMessage(result.error, 'تعذر تسجيل الحضور'),
                details: backendError?.details || null,
            });
            return;
        }

        setScanResult(payload);
        loadSessions(appliedSearch);
    }

    function handleManualSuccess(payload) {
        const studentName = payload?.student?.name || 'الطالب';
        setManualNotice(`تم تسجيل حضور ${studentName} يدوياً.`);
        setScanResult(null);
        setScanError(null);
        loadSessions(appliedSearch);
    }

    const isScanWindowClosed = scanError?.code === 'SCAN_WINDOW_CLOSED';
    const scanErrorTitle = SCAN_ERROR_TITLES[scanError?.code] || 'تعذر تسجيل الحضور';
    const previousStatusTime = timeLabel(scanError?.details?.attendance?.scannedAt);
    const scanOpensAt = timeLabel(scanError?.details?.opensAt);
    const scanEndedAt = timeLabel(scanError?.details?.endedAt);

    return (
        <div className="space-y-6">
            <PageHeader
                title="شاشة الاستقبال"
                subtitle="اختر حصة اليوم ثم امسح كارت الطالب أو استخدم التحضير اليدوي."
            />

            <div className="grid gap-5 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
                <Card className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-bold text-ink-900">حصص اليوم</h2>
                            <p className="mt-0.5 text-sm text-ink-600">
                                حصص اليوم حسب توقيت القاهرة
                            </p>
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => loadSessions(appliedSearch)}
                            disabled={sessionsLoading}
                            aria-label="تحديث حصص اليوم"
                            title="تحديث حصص اليوم"
                        >
                            <RefreshCw
                                className={`h-4 w-4 ${sessionsLoading ? 'animate-spin' : ''}`}
                                aria-hidden="true"
                            />
                        </Button>
                    </div>

                    <form onSubmit={handleSessionSearch} className="space-y-2">
                        <Input
                            label="بحث في حصص اليوم"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="اسم المجموعة أو المادة أو المدرس"
                            autoComplete="off"
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button type="submit" variant="secondary" disabled={sessionsLoading}>
                                <Search className="h-4 w-4" aria-hidden="true" />
                                بحث
                            </Button>
                            {(search || appliedSearch) && (
                                <Button type="button" variant="ghost" onClick={handleResetSearch}>
                                    مسح البحث
                                </Button>
                            )}
                        </div>
                    </form>

                    {sessionsLoading ? (
                        <div
                            role="status"
                            className="rounded-lg bg-surface-muted px-4 py-6 text-center text-sm text-ink-600"
                        >
                            جارٍ تحميل حصص اليوم...
                        </div>
                    ) : sessionsError ? (
                        <div className="space-y-3 rounded-lg bg-status-due-bg px-4 py-4">
                            <p role="alert" className="text-sm font-medium text-status-due-text">
                                {sessionsError}
                            </p>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => loadSessions(appliedSearch)}
                            >
                                إعادة المحاولة
                            </Button>
                        </div>
                    ) : sessions.length === 0 ? (
                        <EmptyState
                            icon={CalendarDays}
                            title="لا توجد حصص اليوم"
                            description={
                                appliedSearch
                                    ? 'لا توجد حصص مطابقة لبحثك. جرّب كلمة بحث أخرى.'
                                    : 'لم يتم العثور على حصص مجدولة لهذا اليوم.'
                            }
                        />
                    ) : (
                        <ul className="space-y-2" aria-label="حصص اليوم">
                            {sessions.map((session) => {
                                const isSelected = session.id === selectedSessionId;
                                return (
                                    <li key={session.id}>
                                        <button
                                            type="button"
                                            onClick={() => setSelectedSessionId(session.id)}
                                            aria-pressed={isSelected}
                                            className={`w-full rounded-lg border px-3.5 py-3 text-start transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                                                isSelected
                                                    ? 'border-brand-500 bg-brand-50'
                                                    : 'border-surface-border bg-surface-card hover:bg-surface-muted'
                                            }`}
                                        >
                                            <span className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-sm font-bold text-ink-900">
                                                    {formatTimeCairo(session.startsAt)} —{' '}
                                                    {formatTimeCairo(session.endsAt)}
                                                </span>
                                                <SessionStatusBadge status={session.status} />
                                            </span>
                                            <span className="mt-1 block text-sm font-semibold text-ink-900">
                                                {session.group?.name || 'مجموعة غير محددة'}
                                            </span>
                                            <span className="mt-0.5 block text-xs text-ink-600">
                                                {sessionMeta(session) || '—'}
                                            </span>
                                            <span className="mt-2 block text-xs text-ink-600">
                                                الحضور المسجل: {session.attendanceCount ?? 0}
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </Card>

                <div className="space-y-5">
                    {manualNotice && (
                        <Card className="bg-status-paid-bg">
                            <div
                                role="status"
                                aria-live="polite"
                                className="flex items-start gap-2 text-sm font-medium text-status-paid-text"
                            >
                                <CheckCircle2
                                    className="mt-0.5 h-4 w-4 shrink-0"
                                    aria-hidden="true"
                                />
                                <span>{manualNotice}</span>
                            </div>
                        </Card>
                    )}

                    {!selectedSession ? (
                        <Card>
                            <EmptyState
                                icon={ScanLine}
                                title="اختر حصة للبدء"
                                description="اختر حصة من قائمة حصص اليوم ثم امسح كارت الطالب."
                            />
                        </Card>
                    ) : (
                        <>
                            <Card>
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-ink-600">
                                            الحصة المختارة
                                        </p>
                                        <h2 className="mt-1 text-lg font-bold text-ink-900">
                                            {selectedSession.group?.name || 'مجموعة غير محددة'}
                                        </h2>
                                        <p className="mt-1 text-sm text-ink-600">
                                            {sessionMeta(selectedSession) || '—'}
                                        </p>
                                        <p className="mt-1 text-sm text-ink-700">
                                            {formatDateCairo(selectedSession.startsAt)} •{' '}
                                            {formatTimeCairo(selectedSession.startsAt)} —{' '}
                                            {formatTimeCairo(selectedSession.endsAt)}
                                        </p>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                                        <SessionStatusBadge status={selectedSession.status} />
                                        <Button
                                            variant="accent"
                                            onClick={() => {
                                                setManualNotice('');
                                                setManualOpen(true);
                                            }}
                                            disabled={sessionLocked || scanning}
                                        >
                                            <UserCheck className="h-4 w-4" aria-hidden="true" />
                                            تحضير يدوي
                                        </Button>
                                    </div>
                                </div>

                                {sessionLocked && (
                                    <p className="mt-3 rounded-lg bg-surface-muted px-3 py-2 text-sm text-ink-700">
                                        هذه الحصة ملغاة أو مغلقة، ولا يمكن تسجيل حضور جديد فيها.
                                    </p>
                                )}
                            </Card>

                            <Card className="space-y-4">
                                <div>
                                    <h2 className="flex items-center gap-2 text-lg font-bold text-ink-900">
                                        <ScanLine
                                            className="h-5 w-5 text-brand-600"
                                            aria-hidden="true"
                                        />
                                        مسح كارت الـ QR
                                    </h2>
                                    <p className="mt-1 text-sm text-ink-600">
                                        وجّه قارئ الـ USB إلى الكارت. يعمل القارئ كلوحة مفاتيح ويرسل
                                        الرمز ثم Enter.
                                    </p>
                                </div>

                                <form onSubmit={handleScanSubmit} className="space-y-3">
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                                        <div ref={scanFieldRef} className="min-w-0 flex-1">
                                            <Input
                                                label="امسح كارت الطالب أو الصق رمز QR"
                                                value={scanToken}
                                                onChange={(event) =>
                                                    setScanToken(event.target.value)
                                                }
                                                placeholder="مثال: AbCdEfGhIjKlMnOpQrStUvWxYz012345"
                                                dir="ltr"
                                                autoComplete="off"
                                                autoCorrect="off"
                                                spellCheck={false}
                                                autoFocus
                                                disabled={
                                                    !selectedSession || sessionLocked || scanning
                                                }
                                                className="font-mono tracking-wide"
                                                hint="رمز QR مكوّن من 32 حرفاً"
                                            />
                                        </div>
                                        <Button
                                            type="submit"
                                            disabled={!selectedSession || sessionLocked || scanning}
                                        >
                                            <ScanLine className="h-4 w-4" aria-hidden="true" />
                                            {scanning ? 'جارٍ تسجيل الحضور...' : 'تسجيل الحضور'}
                                        </Button>
                                    </div>
                                </form>

                                {scanError && isScanWindowClosed ? (
                                    <div className="rounded-lg border border-status-late bg-status-late-bg px-4 py-4">
                                        <div role="alert" className="flex items-start gap-3">
                                            <AlertTriangle
                                                className="mt-0.5 h-5 w-5 shrink-0 text-status-late-text"
                                                aria-hidden="true"
                                            />
                                            <div className="min-w-0 space-y-2 text-sm text-status-late-text">
                                                <p className="text-base font-bold">
                                                    انتهى وقت تسجيل الحضور.
                                                </p>
                                                <p>
                                                    انتهت نافذة تسجيل الحضور لهذه الحصة، لكن الحصة
                                                    قد تكون ما زالت مفتوحة ولم تُغلق بعد. يجب فتح كشف
                                                    الحضور وإغلاق الحصة لتسجيل الغياب.
                                                </p>
                                                <Button
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={() => navigate('/attendance')}
                                                >
                                                    <ClipboardCheck
                                                        className="h-4 w-4"
                                                        aria-hidden="true"
                                                    />
                                                    فتح كشف الحضور
                                                </Button>
                                            </div>
                                        </div>
                                    </div>
                                ) : scanError ? (
                                    <div className="rounded-lg bg-status-due-bg px-4 py-4">
                                        <div role="alert" className="flex items-start gap-3">
                                            <AlertCircle
                                                className="mt-0.5 h-5 w-5 shrink-0 text-status-due-text"
                                                aria-hidden="true"
                                            />
                                            <div className="min-w-0 space-y-1 text-sm text-status-due-text">
                                                <p className="font-bold">{scanErrorTitle}</p>
                                                <p>{scanError.message}</p>
                                                {scanError.details?.student?.name && (
                                                    <p>
                                                        الطالب:{' '}
                                                        <strong>
                                                            {scanError.details.student.name}
                                                        </strong>
                                                    </p>
                                                )}
                                                {scanError.details?.attendance?.status && (
                                                    <p className="flex flex-wrap items-center gap-2">
                                                        <span>الحالة السابقة:</span>
                                                        <AttendanceStatusBadge
                                                            status={
                                                                scanError.details.attendance.status
                                                            }
                                                        />
                                                        {previousStatusTime && (
                                                            <span>الساعة {previousStatusTime}</span>
                                                        )}
                                                    </p>
                                                )}
                                                {scanOpensAt && (
                                                    <p>يفتح باب الحضور الساعة {scanOpensAt}</p>
                                                )}
                                                {scanEndedAt && (
                                                    <p>انتهت نافذة الحضور الساعة {scanEndedAt}</p>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ) : null}

                                {scanResult && (
                                    <div className="rounded-lg bg-status-paid-bg px-4 py-4">
                                        <div
                                            role="status"
                                            aria-live="polite"
                                            aria-atomic="true"
                                            className="flex items-start gap-3"
                                        >
                                            <StudentAvatar student={scanResult.student} />
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <h3 className="text-base font-bold text-ink-900">
                                                        {scanResult.student?.name || 'طالب'}
                                                    </h3>
                                                    <AttendanceStatusBadge
                                                        status={scanResult.attendance?.status}
                                                    />
                                                </div>
                                                <p className="mt-0.5 text-sm text-ink-700">
                                                    {formatAcademicYear(
                                                        scanResult.student?.academicYear,
                                                    )}
                                                </p>
                                                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                                                    <div>
                                                        <dt className="text-xs text-ink-600">
                                                            وقت التسجيل
                                                        </dt>
                                                        <dd className="font-semibold text-ink-900">
                                                            {formatTimeCairo(
                                                                scanResult.attendance?.scannedAt,
                                                            )}
                                                        </dd>
                                                    </div>
                                                    <div>
                                                        <dt className="text-xs text-ink-600">
                                                            المجموعة
                                                        </dt>
                                                        <dd className="font-semibold text-ink-900">
                                                            {scanResult.session?.group?.name || '—'}
                                                        </dd>
                                                    </div>
                                                    <div>
                                                        <dt className="text-xs text-ink-600">
                                                            المادة
                                                        </dt>
                                                        <dd className="font-semibold text-ink-900">
                                                            {scanResult.session?.course?.subject ||
                                                                '—'}
                                                        </dd>
                                                    </div>
                                                    <div>
                                                        <dt className="text-xs text-ink-600">
                                                            القاعة
                                                        </dt>
                                                        <dd className="font-semibold text-ink-900">
                                                            {scanResult.session?.room?.name || '—'}
                                                        </dd>
                                                    </div>
                                                </dl>
                                                {scanResult.subscriptionStatus?.status && (
                                                    <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-700">
                                                        <span>حالة الاشتراك:</span>
                                                        <SubscriptionStatusBadge
                                                            status={
                                                                scanResult.subscriptionStatus.status
                                                            }
                                                        />
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </Card>
                        </>
                    )}
                </div>
            </div>

            <ManualAttendanceModal
                open={manualOpen}
                onClose={() => setManualOpen(false)}
                session={selectedSession}
                onSuccess={handleManualSuccess}
            />
        </div>
    );
}
