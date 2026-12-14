import {
    AlertCircle,
    AlertTriangle,
    CalendarDays,
    CheckCircle2,
    Clock,
    FileText,
    Lock,
    Printer,
    UserCheck,
    Users,
    XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { listSessions } from '../../api/academic';
import { closeSessionAttendance, getSessionAttendanceSheet } from '../../api/attendance';
import {
    Badge,
    Button,
    Card,
    EmptyState,
    Input,
    Modal,
    PageHeader,
    Select,
    Table,
} from '../../components/ui';
import { useOptionalAuth } from '../../context/AuthContext';
import { useSafeSubmit } from '../../hooks/useSafeSubmit';
import { formatDateCairo, formatTimeCairo } from '../../utils/formatters';
import { printAttendanceSheet } from '../../utils/printTemplates';
import { safeSubmissionMessage } from '../../utils/submission';
import { formatAcademicYear } from './attendanceLabels';
import { ManualAttendanceModal } from './components/ManualAttendanceModal';

const SESSION_STATUS_META = {
    SCHEDULED: { label: 'مجدولة', variant: 'info' },
    RESCHEDULED: { label: 'معاد جدولتها', variant: 'late' },
    CANCELLED: { label: 'ملغاة', variant: 'due' },
    CLOSED: { label: 'مغلقة', variant: 'paid' },
};

const ATTENDANCE_STATUS_META = {
    PRESENT: { label: 'حاضر', variant: 'paid' },
    LATE: { label: 'متأخر', variant: 'late' },
    ABSENT: { label: 'غائب', variant: 'due' },
    EXCUSED: { label: 'بعذر', variant: 'info' },
};

const NON_MANUAL_STATUSES = new Set(['CANCELLED', 'CLOSED']);

const SUMMARY_ITEMS = [
    { key: 'total', label: 'إجمالي السجلات', icon: Users, tone: 'text-brand-600' },
    { key: 'present', label: 'حاضر', icon: CheckCircle2, tone: 'text-status-paid-text' },
    { key: 'late', label: 'متأخر', icon: Clock, tone: 'text-status-late-text' },
    { key: 'absent', label: 'غائب', icon: XCircle, tone: 'text-status-due-text' },
    { key: 'excused', label: 'بعذر', icon: FileText, tone: 'text-status-info-text' },
];

function SessionStatusBadge({ status }) {
    const meta = SESSION_STATUS_META[status] || { label: status || '?', variant: 'neutral' };
    return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

function AttendanceStatusBadge({ status }) {
    const meta = ATTENDANCE_STATUS_META[status] || {
        label: status || '?',
        variant: 'neutral',
    };
    return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

function sessionMeta(session) {
    return [
        session?.course?.subject,
        session?.course?.instructorName,
        session?.room?.name,
        session?.branch?.name,
    ]
        .filter(Boolean)
        .join(' • ');
}

function todayCairoYmd() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
}

function addDaysYmd(ymd, deltaDays) {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return [
        dt.getUTCFullYear(),
        String(dt.getUTCMonth() + 1).padStart(2, '0'),
        String(dt.getUTCDate()).padStart(2, '0'),
    ].join('-');
}

function sessionOptionLabel(session, includeDate = false) {
    const start = session?.localStartTime || formatTimeCairo(session?.startsAt);
    const end = session?.localEndTime || formatTimeCairo(session?.endsAt);
    const datePrefix =
        includeDate && session?.startsAt ? `${formatDateCairo(session.startsAt)} • ` : '';
    return [datePrefix + (start && end ? `${start} - ${end}` : start), session?.group?.name]
        .filter(Boolean)
        .join(' — ');
}

function closeBlockedMessage(session) {
    if (!session) return '';
    if (session.status === 'CLOSED') {
        if (session.absenceProcessedAt) {
            return `تم إغلاق الحصة وتسجيل الغياب في ${formatTimeCairo(session.absenceProcessedAt)}.`;
        }
        return 'الحصة مغلقة، لكن لم يتم تسجيل الغياب بعد. استخدم «إغلاق الحصة وتسجيل الغياب» لإكمال المعالجة.';
    }
    if (session.status === 'CANCELLED') {
        return 'لا يمكن إغلاق حصة ملغاة.';
    }
    return '';
}

function attendanceMethod(row) {
    if (row?.isManual) return 'يدوي';
    if (row?.status === 'ABSENT' && !row?.scannedAt) return 'تلقائي عند الإغلاق';
    return 'مسح QR';
}

export function AttendanceSheetsPage() {
    const auth = useOptionalAuth();
    const canManageAttendance =
        !auth?.user || ['ADMIN', 'BRANCH_MANAGER', 'SECRETARY'].includes(auth.user.role);

    const [dateMode, setDateMode] = useState('today'); // 'today' | 'yesterday' | 'last7' | 'custom'
    const [selectedDate, setSelectedDate] = useState(() => todayCairoYmd());
    const [sessions, setSessions] = useState([]);
    const [sessionsLoading, setSessionsLoading] = useState(true);
    const [sessionsError, setSessionsError] = useState('');
    const [selectedSessionId, setSelectedSessionId] = useState('');
    const [sheet, setSheet] = useState(null);
    const [sheetLoading, setSheetLoading] = useState(false);
    const [sheetError, setSheetError] = useState('');
    const [notice, setNotice] = useState('');
    const [manualOpen, setManualOpen] = useState(false);
    const [closeOpen, setCloseOpen] = useState(false);
    const [closeError, setCloseError] = useState('');
    const sheetRequestRef = useRef(0);
    const { submitting: closing, submit: submitClose } = useSafeSubmit();

    const loadSessions = useCallback(async () => {
        setSessionsLoading(true);
        setSessionsError('');

        try {
            let params;
            if (dateMode === 'today') {
                params = { today: 'true', limit: 100 };
            } else if (dateMode === 'yesterday') {
                const y = addDaysYmd(todayCairoYmd(), -1);
                params = { from: y, to: y, limit: 100 };
            } else if (dateMode === 'last7') {
                const today = todayCairoYmd();
                params = { from: addDaysYmd(today, -6), to: today, limit: 100 };
            } else {
                const d = selectedDate || todayCairoYmd();
                params = { from: d, to: d, limit: 100 };
            }
            const response = await listSessions(params);
            const items = response?.data || [];
            setSessions(items);
            setSelectedSessionId((current) => {
                if (current && items.some((session) => session.id === current)) {
                    return current;
                }
                return items[0]?.id || '';
            });
        } catch (error) {
            setSessions([]);
            setSelectedSessionId('');
            setSheet(null);
            setSessionsError(safeSubmissionMessage(error, 'تعذر جلب الحصص'));
        } finally {
            setSessionsLoading(false);
        }
    }, [dateMode, selectedDate]);

    const loadSheet = useCallback(async (sessionId) => {
        if (!sessionId) {
            setSheet(null);
            setSheetError('');
            setSheetLoading(false);
            return;
        }

        const requestId = ++sheetRequestRef.current;
        setSheetLoading(true);
        setSheetError('');

        try {
            const response = await getSessionAttendanceSheet(sessionId);
            if (requestId !== sheetRequestRef.current) return;
            setSheet(response?.data || null);
        } catch (error) {
            if (requestId !== sheetRequestRef.current) return;
            setSheet(null);
            setSheetError(safeSubmissionMessage(error, 'تعذر جلب كشف الحضور'));
        } finally {
            if (requestId === sheetRequestRef.current) {
                setSheetLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        loadSessions();
    }, [loadSessions]);

    useEffect(() => {
        setNotice('');
        setManualOpen(false);
        setCloseOpen(false);
        setCloseError('');
        loadSheet(selectedSessionId);
    }, [selectedSessionId, loadSheet]);

    const session = sheet?.session || null;
    const manualBlocked = !session || NON_MANUAL_STATUSES.has(session.status);
    const closeBlocked =
        !session ||
        session.status === 'CANCELLED' ||
        (session.status === 'CLOSED' && Boolean(session.absenceProcessedAt));
    const blockedMessage = closeBlocked || manualBlocked ? closeBlockedMessage(session) : '';

    async function handleCloseSubmit(event) {
        event.preventDefault();
        setCloseError('');

        if (!session?.id) {
            setCloseError('تعذر تحديد الحصة المطلوب إغلاقها.');
            return;
        }

        let payload = null;
        const result = await submitClose(async () => {
            const response = await closeSessionAttendance(session.id);
            payload = response?.data || null;
        });

        if (!result.submitted) return;

        if (result.error) {
            setCloseError(safeSubmissionMessage(result.error, 'تعذر إغلاق الحصة'));
            return;
        }

        setCloseOpen(false);
        if (payload?.summary?.alreadyClosed) {
            setNotice('الحصة مغلقة بالفعل وتم تحديث كشف الحضور.');
        } else {
            const createdAbsent = payload?.summary?.createdAbsent ?? 0;
            setNotice(`تم إغلاق الحصة وتسجيل ${createdAbsent} طالب كغائب.`);
        }

        await loadSheet(session.id);
    }

    async function handleManualSuccess(payload) {
        const studentName = payload?.student?.name || 'الطالب';
        setNotice(`تم تسجيل حضور ${studentName} يدوياً.`);

        if (selectedSessionId) {
            await loadSheet(selectedSessionId);
        }
    }

    const columns = [
        {
            key: 'student',
            header: 'الطالب',
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    {row.student?.photoUrl && (
                        <img
                            src={row.student.photoUrl}
                            alt=""
                            className="h-8 w-8 rounded-full object-cover"
                        />
                    )}
                    <div className="min-w-0">
                        <div className="font-bold text-ink-900">{row.student?.name || '—'}</div>
                        <div className="text-xs text-ink-600">
                            {formatAcademicYear(row.student?.academicYear)}
                        </div>
                    </div>
                </div>
            ),
        },
        {
            key: 'status',
            header: 'الحالة',
            render: (row) => <AttendanceStatusBadge status={row.status} />,
        },
        {
            key: 'scannedAt',
            header: 'وقت التسجيل',
            render: (row) =>
                row.scannedAt ? (
                    <span dir="ltr" className="inline-block tabular-nums">
                        {formatTimeCairo(row.scannedAt)}
                    </span>
                ) : (
                    <span className="text-ink-600">—</span>
                ),
        },
        {
            key: 'method',
            header: 'طريقة التسجيل',
            render: (row) => (
                <div className="space-y-1">
                    <Badge variant={row.isManual ? 'info' : 'neutral'}>
                        {attendanceMethod(row)}
                    </Badge>
                    {row.isManual && row.manualReason && (
                        <p className="max-w-[280px] text-xs text-ink-600">{row.manualReason}</p>
                    )}
                </div>
            ),
        },
    ];

    return (
        <div className="space-y-6">
            <PageHeader
                title="كشوف الحضور والغياب"
                subtitle="اختر حصة اليوم لعرض كشف الحضور وتسجيل الحضور يدوياً أو إغلاق الحصة لتسجيل الغياب."
            />

            {notice && (
                <Card className="bg-status-paid-bg">
                    <div
                        role="status"
                        aria-live="polite"
                        className="flex items-start gap-2 text-sm font-medium text-status-paid-text"
                    >
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                        <span>{notice}</span>
                    </div>
                </Card>
            )}

            <Card className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h2 className="text-lg font-bold text-ink-900">اختيار الحصة</h2>
                        <p className="mt-0.5 text-sm text-ink-600">
                            تصفح حصص اليوم أو الأيام السابقة لعرض سجلات الحضور والغياب.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {[
                            { key: 'today', label: 'اليوم' },
                            { key: 'yesterday', label: 'أمس' },
                            { key: 'last7', label: 'آخر 7 أيام' },
                            { key: 'custom', label: 'تاريخ محدد' },
                        ].map((opt) => (
                            <Button
                                key={opt.key}
                                size="sm"
                                variant={dateMode === opt.key ? 'primary' : 'secondary'}
                                onClick={() => setDateMode(opt.key)}
                            >
                                {opt.label}
                            </Button>
                        ))}
                    </div>
                </div>

                {dateMode === 'custom' && (
                    <div className="max-w-xs">
                        <Input
                            label="اختر التاريخ"
                            type="date"
                            dir="ltr"
                            value={selectedDate}
                            onChange={(e) => setSelectedDate(e.target.value)}
                        />
                    </div>
                )}

                {sessionsLoading ? (
                    <div
                        role="status"
                        className="rounded-lg bg-surface-muted px-4 py-6 text-center text-sm text-ink-600"
                    >
                        جارٍ تحميل الحصص...
                    </div>
                ) : sessionsError ? (
                    <div className="space-y-3 rounded-lg bg-status-due-bg px-4 py-4">
                        <p role="alert" className="text-sm font-medium text-status-due-text">
                            {sessionsError}
                        </p>
                        <Button variant="secondary" size="sm" onClick={loadSessions}>
                            إعادة المحاولة
                        </Button>
                    </div>
                ) : sessions.length === 0 ? (
                    <EmptyState
                        icon={CalendarDays}
                        title={
                            dateMode === 'today' ? 'لا توجد حصص اليوم' : 'لا توجد حصص في هذه الفترة'
                        }
                        description="لم يتم العثور على حصص مطابقة للتاريخ المحدد."
                    />
                ) : (
                    <Select
                        label="اختر الحصة"
                        name="attendance-session"
                        value={selectedSessionId}
                        onChange={(event) => setSelectedSessionId(event.target.value)}
                        options={sessions.map((item) => ({
                            value: item.id,
                            label: sessionOptionLabel(item, dateMode !== 'today'),
                        }))}
                    />
                )}
            </Card>

            {selectedSessionId && (
                <div className="space-y-5">
                    {sheetLoading ? (
                        <Card>
                            <div
                                role="status"
                                className="rounded-lg bg-surface-muted px-4 py-8 text-center text-sm text-ink-600"
                            >
                                جارٍ تحميل كشف الحضور...
                            </div>
                        </Card>
                    ) : sheetError ? (
                        <Card className="space-y-3">
                            <div className="flex items-start gap-2 rounded-lg bg-status-due-bg px-4 py-3">
                                <AlertCircle
                                    className="mt-0.5 h-5 w-5 shrink-0 text-status-due-text"
                                    aria-hidden="true"
                                />
                                <p
                                    role="alert"
                                    className="text-sm font-medium text-status-due-text"
                                >
                                    {sheetError}
                                </p>
                            </div>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => loadSheet(selectedSessionId)}
                            >
                                إعادة المحاولة
                            </Button>
                        </Card>
                    ) : sheet && session ? (
                        <>
                            <Card>
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-ink-600">
                                            بيانات الحصة
                                        </p>
                                        <h2 className="mt-1 text-lg font-bold text-ink-900">
                                            {session.group?.name || 'حصة'}
                                        </h2>
                                        <p className="mt-1 text-sm text-ink-600">
                                            {sessionMeta(session) || '—'}
                                        </p>
                                        <p className="mt-1 text-sm text-ink-700">
                                            {formatDateCairo(session.startsAt)} •{' '}
                                            <span dir="ltr" className="inline-block tabular-nums">
                                                {formatTimeCairo(session.startsAt)} -{' '}
                                                {formatTimeCairo(session.endsAt)}
                                            </span>
                                        </p>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                                        <SessionStatusBadge status={session.status} />
                                        <Button
                                            variant="secondary"
                                            onClick={() => printAttendanceSheet(sheet)}
                                        >
                                            <Printer className="h-4 w-4" aria-hidden="true" />
                                            طباعة الكشف
                                        </Button>
                                        {canManageAttendance && (
                                            <>
                                                <Button
                                                    variant="secondary"
                                                    onClick={() => setManualOpen(true)}
                                                    disabled={manualBlocked || closing}
                                                >
                                                    <UserCheck
                                                        className="h-4 w-4"
                                                        aria-hidden="true"
                                                    />
                                                    تحضير يدوي
                                                </Button>
                                                <Button
                                                    variant="danger"
                                                    onClick={() => {
                                                        setCloseError('');
                                                        setCloseOpen(true);
                                                    }}
                                                    disabled={closeBlocked || closing}
                                                >
                                                    <Lock className="h-4 w-4" aria-hidden="true" />
                                                    إغلاق الحصة وتسجيل الغياب
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {blockedMessage && (
                                    <p className="mt-3 rounded-lg bg-surface-muted px-3 py-2 text-sm text-ink-700">
                                        {blockedMessage}
                                    </p>
                                )}
                            </Card>

                            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                                {SUMMARY_ITEMS.map(({ key, label, icon: Icon, tone }) => (
                                    <Card key={key} className="space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-sm font-semibold text-ink-600">
                                                {label}
                                            </span>
                                            <Icon
                                                className={`h-5 w-5 ${tone}`}
                                                aria-hidden="true"
                                            />
                                        </div>
                                        <p className="text-2xl font-extrabold tabular-nums text-ink-900">
                                            {sheet.summary?.[key] ?? 0}
                                        </p>
                                    </Card>
                                ))}
                            </div>

                            <Card className="space-y-3">
                                <div>
                                    <h2 className="text-lg font-bold text-ink-900">سجلات الحضور</h2>
                                    <p className="mt-0.5 text-sm text-ink-600">
                                        يعرض الكشف سجلات الحضور المسجلة فقط. لتسجيل طالب نسي كارت
                                        الحضور استخدم زر «تحضير يدوي» مع إدخال السبب.
                                    </p>
                                </div>
                                <Table
                                    columns={columns}
                                    rows={sheet.attendances || []}
                                    emptyMessage="لا توجد سجلات حضور لهذه الحصة بعد"
                                />
                            </Card>
                        </>
                    ) : null}
                </div>
            )}

            <Modal
                open={closeOpen}
                onClose={closing ? () => {} : () => setCloseOpen(false)}
                title="إغلاق الحصة وتسجيل الغياب"
                subtitle={
                    session
                        ? `${session.group?.name || ''} — ${formatDateCairo(session.startsAt)}`
                        : ''
                }
            >
                <form onSubmit={handleCloseSubmit} className="space-y-4">
                    <div className="flex items-start gap-3 rounded-lg bg-status-late-bg px-4 py-3 text-sm text-status-late-text">
                        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                        <p>
                            سيتم تسجيل الطلاب المسجلين في المجموعة والذين لم يُسجل حضورهم كغائبين.
                            راجع الكشف قبل تأكيد الإغلاق.
                        </p>
                    </div>

                    {closeError && (
                        <p role="alert" className="text-sm font-medium text-status-due-text">
                            {closeError}
                        </p>
                    )}

                    <div className="flex justify-end gap-3 border-t border-surface-border pt-4">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setCloseOpen(false)}
                            disabled={closing}
                        >
                            إلغاء
                        </Button>
                        <Button type="submit" variant="danger" disabled={closing}>
                            {closing ? 'جارٍ إغلاق الحصة...' : 'تأكيد الإغلاق'}
                        </Button>
                    </div>
                </form>
            </Modal>

            <ManualAttendanceModal
                open={manualOpen}
                onClose={() => setManualOpen(false)}
                session={session}
                onSuccess={handleManualSuccess}
            />
        </div>
    );
}
