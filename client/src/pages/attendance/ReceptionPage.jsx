import {
    CalendarDays,
    Camera,
    CameraOff,
    ClipboardList,
    RefreshCw,
    ScanLine,
    Search,
    UserCheck,
    Volume2,
    VolumeX,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listReceptionSessions, scanAttendance } from '../../api/attendance';
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    Input,
    LoadingState,
    PageHeader,
} from '../../components/ui';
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
                const feedbackKind =
                    backendError?.code === 'DUPLICATE_SCAN' ||
                    backendError?.code === 'DUPLICATE_ATTENDANCE'
                        ? 'duplicate'
                        : 'error';
                showScanError(
                    {
                        code: backendError?.code || 'SCAN_FAILED',
                        message: safeSubmissionMessage(result.error, 'تعذر تسجيل الحضور'),
                        details: backendError?.details || null,
                    },
                    feedbackKind,
                );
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
        <div className="space-y-5">
            <PageHeader
                title="شاشة الاستقبال"
                subtitle="اختر الحصة وامسح كارت الطالب مباشرة"
                actions={
                    <>
                        <Button
                            type="button"
                            variant="secondary"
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
                                <Volume2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
                            ) : (
                                <VolumeX className="h-4 w-4 text-ink-600" aria-hidden="true" />
                            )}
                            {!soundSupported
                                ? 'الصوت غير مدعوم'
                                : soundEnabled
                                  ? 'الصوت مفعّل'
                                  : 'الصوت مكتوم'}
                        </Button>
                        <Button
                            type="button"
                            variant="secondary"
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
                            تحديث
                        </Button>
                    </>
                }
            />

            {scanFeedback && (
                <ScanResultOverlay
                    key={scanFeedback.key}
                    feedback={scanFeedback}
                    onDismiss={dismissScanFeedback}
                    onOpenAttendanceSheet={() => navigate('/attendance')}
                />
            )}

            <div className="grid gap-5 lg:grid-cols-[330px_minmax(0,1fr)] items-start">
                {/* Today's Sessions Sidebar */}
                <Card padding="p-4" className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <h2 className="text-base font-bold text-ink-900">حصص اليوم</h2>
                        {!sessionsLoading && sessions.length > 0 && (
                            <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-bold text-ink-700 tabular-nums">
                                {sessions.length}
                            </span>
                        )}
                    </div>

                    <form onSubmit={handleSessionSearch} className="flex items-center gap-1.5">
                        <div className="relative min-w-0 flex-1">
                            <input
                                type="text"
                                aria-label="بحث في حصص اليوم"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="ابحث بالمجموعة أو المادة..."
                                autoComplete="off"
                                className="w-full min-h-[40px] rounded-lg border border-surface-border bg-surface-bg px-3 py-1.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                            />
                            {(search || appliedSearch) && (
                                <button
                                    type="button"
                                    onClick={handleResetSearch}
                                    aria-label="مسح البحث"
                                    title="مسح البحث"
                                    className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-600 hover:bg-surface-muted hover:text-ink-900 cursor-pointer"
                                >
                                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                            )}
                        </div>
                        <Button
                            type="submit"
                            variant="secondary"
                            size="sm"
                            disabled={sessionsLoading}
                            className="min-h-[40px] shrink-0"
                        >
                            <Search className="h-4 w-4" aria-hidden="true" />
                            بحث
                        </Button>
                    </form>

                    {sessionsLoading ? (
                        <LoadingState label="جارٍ تحميل حصص اليوم..." compact />
                    ) : sessionsError ? (
                        <div className="space-y-3">
                            <Alert variant="error">{sessionsError}</Alert>
                            <Button
                                variant="secondary"
                                size="sm"
                                className="w-full"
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
                                    ? 'لا توجد حصص مطابقة لبحثك.'
                                    : 'لا توجد حصص مجدولة اليوم.'
                            }
                        />
                    ) : (
                        <ul
                            className="max-h-[65vh] space-y-2 overflow-y-auto pe-0.5"
                            aria-label="حصص اليوم"
                        >
                            {sessions.map((session) => {
                                const isSelected = session.id === selectedSessionId;
                                return (
                                    <li key={session.id}>
                                        <button
                                            type="button"
                                            onClick={() => handleSelectSession(session.id)}
                                            aria-pressed={isSelected}
                                            className={`w-full rounded-xl border p-3 text-start transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                                                isSelected
                                                    ? 'border-brand-600 bg-brand-50/80 ring-1 ring-brand-600/20'
                                                    : 'border-surface-border bg-surface-card hover:border-brand-500/40 hover:bg-surface-bg'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="truncate text-sm font-bold text-ink-900">
                                                    {session.group?.name || 'مجموعة غير محددة'}
                                                </span>
                                                <SessionStatusBadge status={session.status} />
                                            </div>
                                            <div className="mt-1 truncate text-xs text-ink-600">
                                                {sessionMeta(session) || '—'}
                                            </div>
                                            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                                                <span
                                                    className="font-semibold text-ink-700 tabular-nums"
                                                    dir="ltr"
                                                >
                                                    {formatTimeCairo(session.startsAt)} —{' '}
                                                    {formatTimeCairo(session.endsAt)}
                                                </span>
                                                <span className="rounded-md bg-surface-card/90 px-2 py-0.5 font-semibold text-brand-700 tabular-nums">
                                                    الحضور المسجل: {session.attendanceCount ?? 0}
                                                </span>
                                            </div>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </Card>

                {/* Active Session & Scanner Workspace */}
                <div className="space-y-4">
                    {manualNotice && <Alert variant="success">{manualNotice}</Alert>}

                    {!selectedSession ? (
                        <EmptyState
                            icon={ScanLine}
                            title="اختر حصة للبدء"
                            description="اختر حصة من قائمة حصص اليوم ثم امسح كارت الطالب."
                        />
                    ) : (
                        <Card padding="p-0" className="overflow-hidden">
                            {/* Selected Session Header Strip */}
                            <div className="flex flex-col gap-3 border-b border-surface-border bg-surface-bg/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-xs font-semibold text-brand-700">
                                            الحصة المختارة
                                        </span>
                                        <SessionStatusBadge status={selectedSession.status} />
                                    </div>
                                    <h2 className="mt-1 truncate text-xl font-extrabold text-ink-900">
                                        {selectedSession.group?.name || 'مجموعة غير محددة'}
                                    </h2>
                                    <p className="mt-0.5 text-sm text-ink-600">
                                        {sessionMeta(selectedSession) || '—'} •{' '}
                                        <span className="tabular-nums">
                                            {formatDateCairo(selectedSession.startsAt)} (
                                            {formatTimeCairo(selectedSession.startsAt)} —{' '}
                                            {formatTimeCairo(selectedSession.endsAt)})
                                        </span>
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => navigate('/attendance')}
                                    className="shrink-0"
                                >
                                    <ClipboardList className="h-4 w-4" aria-hidden="true" />
                                    كشف الحضور
                                </Button>
                            </div>

                            {/* Focused Scan Area */}
                            <div className="space-y-4 p-5">
                                {sessionLocked && (
                                    <Alert variant="warning">
                                        هذه الحصة ملغاة أو مغلقة، ولا يمكن تسجيل حضور جديد فيها.
                                    </Alert>
                                )}

                                <form onSubmit={handleScanSubmit} className="space-y-2">
                                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                                        <div ref={scanFieldRef} className="min-w-0 flex-1">
                                            <Input
                                                label="امسح كارت الطالب أو الصق رمز QR"
                                                value={scanToken}
                                                onChange={(event) =>
                                                    setScanToken(event.target.value)
                                                }
                                                placeholder="امسح الكارت بقارئ الباركود أو الصق الرمز..."
                                                dir="ltr"
                                                autoComplete="off"
                                                autoCorrect="off"
                                                spellCheck={false}
                                                autoFocus
                                                disabled={
                                                    !selectedSession || sessionLocked || scanning
                                                }
                                                className="min-h-[48px] font-mono text-base tracking-wide"
                                            />
                                        </div>
                                        <Button
                                            type="submit"
                                            size="lg"
                                            disabled={!selectedSession || sessionLocked || scanning}
                                            className="shrink-0"
                                        >
                                            <ScanLine className="h-5 w-5" aria-hidden="true" />
                                            {scanning ? 'جارٍ تسجيل الحضور...' : 'تسجيل الحضور'}
                                        </Button>
                                    </div>
                                </form>

                                {/* Quick Action Bar: Camera + Manual */}
                                <div className="flex flex-wrap items-center gap-2.5 border-t border-surface-border pt-4">
                                    <Button
                                        type="button"
                                        variant={cameraActive ? 'primary' : 'secondary'}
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

                                    <Button
                                        type="button"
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

                                {cameraActive && (
                                    <div className="pt-1">
                                        <CameraQrScanner
                                            onToken={handleCameraToken}
                                            onClose={handleCloseCamera}
                                        />
                                    </div>
                                )}
                            </div>
                        </Card>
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
