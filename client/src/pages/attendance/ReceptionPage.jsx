import {
    CalendarDays,
    Camera,
    CameraOff,
    CheckCircle2,
    RefreshCw,
    ScanLine,
    Search,
    UserCheck,
    Volume2,
    VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listReceptionSessions, scanAttendance } from '../../api/attendance';
import { Badge, Button, Card, EmptyState, Input, PageHeader } from '../../components/ui';
import { useSafeSubmit } from '../../hooks/useSafeSubmit';
import { formatDateCairo, formatTimeCairo } from '../../utils/formatters';
import {
    emitScanFeedback,
    getScanSoundEnabled,
    isScanSoundSupported,
    setScanSoundEnabled,
} from '../../utils/scanFeedback';
import { safeSubmissionMessage } from '../../utils/submission';
import { CameraQrScanner } from './components/CameraQrScanner';
import { ManualAttendanceModal } from './components/ManualAttendanceModal';
import { ScanResultOverlay } from './components/ScanResultOverlay';
import { isValidQrToken, normalizeQrToken } from './qrToken';

const LOCKED_SESSION_STATUSES = new Set(['CANCELLED', 'CLOSED']);

const SESSION_STATUS_META = {
    SCHEDULED: { label: 'مجدولة', variant: 'info' },
    RESCHEDULED: { label: 'معاد جدولتها', variant: 'late' },
    CANCELLED: { label: 'ملغاة', variant: 'due' },
    CLOSED: { label: 'مغلقة', variant: 'neutral' },
};

function SessionStatusBadge({ status }) {
    const meta = SESSION_STATUS_META[status] || { label: status || '—', variant: 'neutral' };
    return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

function sessionMeta(session) {
    return [session?.course?.subject, session?.room?.name, session?.branch?.name]
        .filter(Boolean)
        .join(' • ');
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
    const [scanFeedbackKey, setScanFeedbackKey] = useState(0);
    const [soundEnabled, setSoundEnabled] = useState(() => getScanSoundEnabled());
    const [soundSupported] = useState(() => isScanSoundSupported());
    const [manualOpen, setManualOpen] = useState(false);
    const [manualNotice, setManualNotice] = useState('');
    const [cameraSessionId, setCameraSessionId] = useState('');
    const scanFieldRef = useRef(null);
    const scanInFlightRef = useRef(false);
    const cameraActiveRef = useRef(false);
    const selectedSessionIdRef = useRef('');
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
    const cameraActive =
        Boolean(selectedSession) && cameraSessionId === selectedSessionId && !sessionLocked;
    cameraActiveRef.current = cameraActive;
    selectedSessionIdRef.current = selectedSessionId;

    const focusScanInput = useCallback(() => {
        scanFieldRef.current?.querySelector('input')?.focus();
    }, []);

    const dismissScanFeedback = useCallback(() => {
        setScanResult(null);
        setScanError(null);
    }, []);

    function showScanError(error, kind = 'error') {
        setScanResult(null);
        setScanError(error);
        setScanFeedbackKey((key) => key + 1);
        emitScanFeedback(kind, { soundEnabled });
    }

    function showScanResult(result) {
        setScanError(null);
        setScanResult(result);
        setScanFeedbackKey((key) => key + 1);
        emitScanFeedback('success', { soundEnabled });
    }

    function handleToggleSound() {
        const nextValue = !soundEnabled;
        setSoundEnabled(nextValue);
        setScanSoundEnabled(nextValue);
    }

    useEffect(() => {
        if (selectedSessionId && !sessionLocked) {
            focusScanInput();
        }
    }, [selectedSessionId, sessionLocked, focusScanInput]);

    useEffect(() => {
        cameraActiveRef.current = false;
        setCameraSessionId('');
        setScanToken('');
        setScanResult(null);
        setScanError(null);
        setManualNotice('');
    }, [selectedSessionId]);

    useEffect(() => {
        if (sessionLocked) {
            cameraActiveRef.current = false;
            setCameraSessionId('');
        }
    }, [sessionLocked]);

    function handleSelectSession(sessionId) {
        if (sessionId === selectedSessionId) return;
        cameraActiveRef.current = false;
        selectedSessionIdRef.current = sessionId;
        setCameraSessionId('');
        setSelectedSessionId(sessionId);
    }

    function handleCloseCamera() {
        cameraActiveRef.current = false;
        setCameraSessionId('');
    }

    function handleToggleCamera() {
        if (cameraActive) {
            handleCloseCamera();
            return;
        }

        cameraActiveRef.current = true;
        setCameraSessionId(selectedSessionId);
    }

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

    async function submitScanToken(rawToken, { focusInput = true } = {}) {
        if (scanInFlightRef.current) return;
        if (selectedSessionIdRef.current !== selectedSessionId) return;
        if (!focusInput && !cameraActiveRef.current) return;

        setScanError(null);
        setScanResult(null);
        setManualNotice('');

        if (!selectedSession) {
            showScanError({ code: 'NO_SESSION', message: 'اختر حصة أولاً قبل مسح الكارت' });
            return;
        }
        if (sessionLocked) {
            showScanError({
                code: 'SESSION_LOCKED',
                message: 'لا يمكن تسجيل الحضور في حصة ملغاة أو مغلقة',
            });
            return;
        }

        const token = normalizeQrToken(rawToken);
        if (!isValidQrToken(token)) {
            showScanError({
                code: 'INVALID_TOKEN',
                message: 'رمز QR يجب أن يكون 32 حرفاً من الحروف الإنجليزية أو الأرقام',
            });
            if (focusInput) {
                setScanToken('');
                focusScanInput();
            }
            return;
        }

        scanInFlightRef.current = true;
        let payload = null;

        try {
            const result = await submitScan(async () => {
                const response = await scanAttendance({
                    sessionId: selectedSession.id,
                    qrToken: token,
                });
                payload = response?.data || null;
            });

            if (!focusInput && selectedSessionIdRef.current !== selectedSessionId) {
                return;
            }

            if (focusInput) {
                setScanToken('');
                focusScanInput();
            }

            if (!result.submitted) return;

            if (result.error) {
                const backendError = result.error?.response?.data?.error;
                showScanError({
                    code: backendError?.code || 'SCAN_FAILED',
                    message: safeSubmissionMessage(result.error, 'تعذر تسجيل الحضور'),
                    details: backendError?.details || null,
                });
                return;
            }

            showScanResult(payload);
            loadSessions(appliedSearch);
        } finally {
            scanInFlightRef.current = false;
        }
    }

    async function handleScanSubmit(event) {
        event.preventDefault();
        await submitScanToken(scanToken, { focusInput: true });
    }

    function handleCameraToken(token) {
        if (!cameraActive) return;
        void submitScanToken(token, { focusInput: false });
    }

    function handleManualSuccess(payload) {
        const studentName = payload?.student?.name || 'الطالب';
        setManualNotice(`تم تسجيل حضور ${studentName} يدوياً.`);
        setScanResult(null);
        setScanError(null);
        loadSessions(appliedSearch);
    }

    const scanFeedback = useMemo(() => {
        if (scanError) {
            return {
                key: scanFeedbackKey,
                kind: scanError.code === 'DUPLICATE_SCAN' ? 'duplicate' : 'error',
                error: scanError,
            };
        }

        if (scanResult) {
            return {
                key: scanFeedbackKey,
                kind: 'success',
                result: scanResult,
            };
        }

        return null;
    }, [scanError, scanFeedbackKey, scanResult]);

    return (
        <div className="space-y-6">
            <PageHeader
                title="شاشة الاستقبال"
                subtitle="اختر حصة اليوم ثم امسح كارت الطالب أو استخدم التحضير اليدوي."
            />

            {scanFeedback && (
                <ScanResultOverlay
                    key={scanFeedback.key}
                    feedback={scanFeedback}
                    onDismiss={dismissScanFeedback}
                    onOpenAttendanceSheet={() => navigate('/attendance')}
                />
            )}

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
                                            onClick={() => handleSelectSession(session.id)}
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
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                    <div>
                                        <h2 className="flex items-center gap-2 text-lg font-bold text-ink-900">
                                            <ScanLine
                                                className="h-5 w-5 text-brand-600"
                                                aria-hidden="true"
                                            />
                                            مسح كارت الـ QR
                                        </h2>
                                        <p className="mt-1 text-sm text-ink-600">
                                            وجّه قارئ الـ USB إلى الكارت. يعمل القارئ كلوحة مفاتيح
                                            ويرسل الرمز ثم Enter. يمكنك أيضاً استخدام كاميرا الجهاز.
                                        </p>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={handleToggleSound}
                                        disabled={!soundSupported}
                                        aria-pressed={soundEnabled}
                                        title={
                                            soundSupported
                                                ? 'تشغيل أو كتم صوت نتيجة المسح'
                                                : 'المتصفح لا يدعم التنبيه الصوتي'
                                        }
                                    >
                                        {soundEnabled ? (
                                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                                        ) : (
                                            <VolumeX className="h-4 w-4" aria-hidden="true" />
                                        )}
                                        {!soundSupported
                                            ? 'الصوت غير مدعوم'
                                            : soundEnabled
                                              ? 'الصوت مفعّل'
                                              : 'الصوت مكتوم'}
                                    </Button>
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

                                <div className="flex flex-col gap-2 rounded-lg border border-surface-border bg-surface-muted px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold text-ink-900">
                                            أو امسح باستخدام كاميرا الجهاز
                                        </p>
                                        <p className="mt-0.5 text-xs text-ink-600">
                                            تُقرأ الصورة على الجهاز فقط، ولا يتم رفعها إلى الخادم.
                                        </p>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        onClick={handleToggleCamera}
                                        disabled={sessionLocked}
                                        aria-pressed={cameraActive}
                                    >
                                        {cameraActive ? (
                                            <CameraOff className="h-4 w-4" aria-hidden="true" />
                                        ) : (
                                            <Camera className="h-4 w-4" aria-hidden="true" />
                                        )}
                                        {cameraActive ? 'إيقاف الكاميرا' : 'تشغيل الكاميرا'}
                                    </Button>
                                </div>

                                {cameraActive && (
                                    <CameraQrScanner
                                        onToken={handleCameraToken}
                                        onClose={handleCloseCamera}
                                    />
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
