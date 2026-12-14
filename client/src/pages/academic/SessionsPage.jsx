import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, CalendarDays, XCircle } from 'lucide-react';
import { cancelSession, listGroups, listSessions, rescheduleSession } from '../../api/academic';
import { listBranches, listRooms } from '../../api/admin';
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
import { useAuth } from '../../context/AuthContext';
import { useSafeSubmit } from '../../hooks/useSafeSubmit';
import { formatDateCairo } from '../../utils/formatters';
import { safeSubmissionMessage } from '../../utils/submission';

const STATUS_META = {
    SCHEDULED: { label: 'مجدولة', variant: 'info' },
    RESCHEDULED: { label: 'معدّلة', variant: 'late' },
    CANCELLED: { label: 'ملغاة', variant: 'due' },
    CLOSED: { label: 'مغلقة', variant: 'paid' },
};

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

export function SessionsPage() {
    const { user } = useAuth();
    const canManage = ['ADMIN', 'BRANCH_MANAGER', 'SECRETARY'].includes(user?.role);
    const isBranchViewer = user?.role !== 'INSTRUCTOR';

    const [viewMode, setViewMode] = useState('today'); // 'today' | 'week' | 'custom'
    const [fromDate, setFromDate] = useState(() => todayCairoYmd());
    const [toDate, setToDate] = useState(() => addDaysYmd(todayCairoYmd(), 6));
    const [branchFilter, setBranchFilter] = useState('');
    const [groupFilter, setGroupFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState('');

    const [branches, setBranches] = useState([]);
    const [groups, setGroups] = useState([]);
    const [sessions, setSessions] = useState([]);
    const [page, setPage] = useState(1);
    const [meta, setMeta] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    // Cancel modal
    const [cancelTarget, setCancelTarget] = useState(null);
    const [cancelReason, setCancelReason] = useState('');
    const [cancelError, setCancelError] = useState('');
    const { submitting: cancelling, submit: submitCancel } = useSafeSubmit();

    // Reschedule modal
    const [reschedTarget, setReschedTarget] = useState(null);
    const [reschedForm, setReschedForm] = useState({
        date: '',
        startTime: '',
        endTime: '',
        roomId: '',
        reason: '',
    });
    const [reschedRooms, setReschedRooms] = useState([]);
    const [reschedError, setReschedError] = useState('');
    const { submitting: rescheduling, submit: submitReschedule } = useSafeSubmit();

    useEffect(() => {
        async function loadRefs() {
            try {
                const calls = [listGroups({ limit: 100 })];
                if (isBranchViewer) calls.push(listBranches({ limit: 100 }));
                const [grpRes, brRes] = await Promise.all(calls);
                setGroups(grpRes.data || []);
                if (brRes) setBranches(brRes.data || []);
            } catch {
                // Non-fatal reference fetch failure
            }
        }
        loadRefs();
    }, [isBranchViewer]);

    const loadSessions = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const params = { page, limit: 20 };
            if (viewMode === 'today') {
                params.today = 'true';
            } else if (viewMode === 'week') {
                const today = todayCairoYmd();
                params.from = today;
                params.to = addDaysYmd(today, 6);
            } else if (viewMode === 'past30') {
                const today = todayCairoYmd();
                params.from = addDaysYmd(today, -30);
                params.to = addDaysYmd(today, -1);
            } else {
                if (fromDate) params.from = fromDate;
                if (toDate) params.to = toDate;
            }

            if (branchFilter) params.branchId = branchFilter;
            if (groupFilter) params.groupId = groupFilter;
            if (statusFilter) params.status = statusFilter;

            const res = await listSessions(params);
            setSessions(res.data || []);
            setMeta(res.meta || null);
        } catch (err) {
            setError(safeSubmissionMessage(err, 'تعذر جلب جدول الحصص'));
        } finally {
            setLoading(false);
        }
    }, [page, viewMode, fromDate, toDate, branchFilter, groupFilter, statusFilter]);

    useEffect(() => {
        loadSessions();
    }, [loadSessions]);

    function openCancelModal(session) {
        setCancelTarget(session);
        setCancelReason('');
        setCancelError('');
    }

    async function handleCancelSubmit(e) {
        e.preventDefault();
        if (cancelling || !cancelTarget) return;
        setCancelError('');
        setNotice('');

        if (cancelReason.trim().length < 2) {
            setCancelError('يرجى كتابة سبب الإلغاء');
            return;
        }

        let res;
        const result = await submitCancel(async () => {
            res = await cancelSession(cancelTarget.id, { reason: cancelReason.trim() });
        });

        if (!result.submitted) return;
        if (result.error) {
            setCancelError(safeSubmissionMessage(result.error, 'تعذر إلغاء الحصة'));
            return;
        }

        const notified = res?.data?.notifiedCount ?? 0;
        setCancelTarget(null);
        setNotice(`تم إلغاء الحصة وإرسال ${notified} إشعار لأولياء الأمور`);
        await loadSessions();
    }

    async function openRescheduleModal(session) {
        setReschedTarget(session);
        setReschedError('');
        setReschedForm({
            date: session.localDate || todayCairoYmd(),
            startTime: session.localStartTime || '16:00',
            endTime: session.localEndTime || '18:00',
            roomId: session.roomId || '',
            reason: '',
        });

        const branchId = session.room?.branchId || session.room?.branch?.id;
        if (branchId) {
            try {
                const roomsRes = await listRooms(branchId, { limit: 100, isActive: 'true' });
                setReschedRooms(roomsRes.data || []);
            } catch {
                setReschedRooms(session.room ? [session.room] : []);
            }
        }
    }

    async function handleRescheduleSubmit(e) {
        e.preventDefault();
        if (rescheduling || !reschedTarget) return;
        setReschedError('');
        setNotice('');

        if (!reschedForm.date) {
            setReschedError('يرجى تحديد التاريخ الجديد');
            return;
        }
        if (reschedForm.startTime >= reschedForm.endTime) {
            setReschedError('وقت البداية يجب أن يسبق وقت النهاية');
            return;
        }

        let res;
        const result = await submitReschedule(async () => {
            res = await rescheduleSession(reschedTarget.id, {
                date: reschedForm.date,
                startTime: reschedForm.startTime,
                endTime: reschedForm.endTime,
                ...(reschedForm.roomId ? { roomId: reschedForm.roomId } : {}),
                ...(reschedForm.reason.trim() ? { reason: reschedForm.reason.trim() } : {}),
            });
        });

        if (!result.submitted) return;
        if (result.error) {
            setReschedError(safeSubmissionMessage(result.error, 'تعذر تعديل موعد الحصة'));
            return;
        }

        const notified = res?.data?.notifiedCount ?? 0;
        setReschedTarget(null);
        setNotice(`تم تعديل موعد الحصة وإرسال ${notified} إشعار لأولياء الأمور`);
        await loadSessions();
    }

    const columns = [
        {
            key: 'time',
            header: 'التاريخ والوقت',
            render: (s) => (
                <div>
                    <div className="font-bold text-ink-900">{formatDateCairo(s.startsAt)}</div>
                    <div dir="ltr" className="inline-block text-xs text-ink-600 tabular-nums">
                        {s.localStartTime} - {s.localEndTime}
                    </div>
                </div>
            ),
        },
        {
            key: 'group',
            header: 'المجموعة والمادة',
            render: (s) => (
                <div>
                    <div className="font-bold text-ink-900">{s.group?.name || '—'}</div>
                    <div className="text-xs text-ink-600">
                        {s.group?.course?.subject} — {s.group?.course?.academicYear}
                    </div>
                </div>
            ),
        },
        {
            key: 'instructor',
            header: 'المدرس',
            render: (s) => s.group?.course?.instructor?.user?.name || '—',
        },
        {
            key: 'room',
            header: 'الفرع والقاعة',
            render: (s) => (
                <div>
                    <div className="font-medium text-ink-900">{s.room?.name || '—'}</div>
                    <div className="text-xs text-ink-600">{s.room?.branch?.name || ''}</div>
                </div>
            ),
        },
        {
            key: 'attendance',
            header: 'الحضور',
            render: (s) => {
                const groupCap = s.group?.capacity ?? 0;
                const roomCap = s.room?.capacity ?? groupCap;
                const effectiveCap = Math.min(groupCap, roomCap);
                return (
                    <span dir="ltr" className="inline-block tabular-nums">
                        {s._count?.attendances ?? 0} / {effectiveCap}
                    </span>
                );
            },
        },
        {
            key: 'status',
            header: 'الحالة',
            render: (s) => {
                const meta = STATUS_META[s.status] || { label: s.status, variant: 'neutral' };
                return (
                    <div className="space-y-1">
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                        {s.cancelReason && (
                            <div className="max-w-[200px] truncate text-xs text-ink-600">
                                {s.cancelReason}
                            </div>
                        )}
                    </div>
                );
            },
        },
        ...(canManage
            ? [
                  {
                      key: 'actions',
                      header: 'إجراءات',
                      render: (s) => {
                          const locked = s.status === 'CANCELLED' || s.status === 'CLOSED';
                          if (locked) {
                              return <span className="text-xs text-ink-400">—</span>;
                          }
                          return (
                              <div className="flex flex-wrap items-center gap-2">
                                  <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => openRescheduleModal(s)}
                                  >
                                      <CalendarClock className="h-3.5 w-3.5" />
                                      <span>تعديل الموعد</span>
                                  </Button>
                                  <Button
                                      size="sm"
                                      variant="danger"
                                      onClick={() => openCancelModal(s)}
                                  >
                                      <XCircle className="h-3.5 w-3.5" />
                                      <span>إلغاء</span>
                                  </Button>
                              </div>
                          );
                      },
                  },
              ]
            : []),
    ];

    return (
        <div>
            <PageHeader
                title="الحصص والجدول"
                subtitle="متابعة جدول حصص اليوم والأسبوع وإدارة الإلغاء أو تعديل المواعيد مع إخطار أولياء الأمور"
            />

            {notice && (
                <div
                    role="status"
                    className="mb-4 rounded-lg border border-status-paid/30 bg-status-paid-bg px-4 py-3 text-sm font-semibold text-status-paid-text"
                >
                    {notice}
                </div>
            )}
            {error && (
                <div
                    role="alert"
                    className="mb-4 rounded-lg border border-status-due/30 bg-status-due-bg px-4 py-3 text-sm font-semibold text-status-due-text"
                >
                    {error}
                </div>
            )}

            <Card className="mb-4 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant={viewMode === 'today' ? 'primary' : 'secondary'}
                        onClick={() => {
                            setViewMode('today');
                            setPage(1);
                        }}
                    >
                        اليوم
                    </Button>
                    <Button
                        size="sm"
                        variant={viewMode === 'week' ? 'primary' : 'secondary'}
                        onClick={() => {
                            setViewMode('week');
                            setPage(1);
                        }}
                    >
                        هذا الأسبوع
                    </Button>
                    <Button
                        size="sm"
                        variant={viewMode === 'past30' ? 'primary' : 'secondary'}
                        onClick={() => {
                            setViewMode('past30');
                            setPage(1);
                        }}
                    >
                        الحصص السابقة (30 يوم)
                    </Button>
                    <Button
                        size="sm"
                        variant={viewMode === 'custom' ? 'primary' : 'secondary'}
                        onClick={() => {
                            setViewMode('custom');
                            setPage(1);
                        }}
                    >
                        نطاق مخصص
                    </Button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {viewMode === 'custom' && (
                        <>
                            <Input
                                label="من تاريخ"
                                type="date"
                                dir="ltr"
                                value={fromDate}
                                onChange={(e) => {
                                    setFromDate(e.target.value);
                                    setPage(1);
                                }}
                            />
                            <Input
                                label="إلى تاريخ"
                                type="date"
                                dir="ltr"
                                value={toDate}
                                onChange={(e) => {
                                    setToDate(e.target.value);
                                    setPage(1);
                                }}
                            />
                        </>
                    )}

                    {isBranchViewer && (
                        <Select
                            label="الفرع"
                            placeholder="كل الفروع"
                            value={branchFilter}
                            onChange={(e) => {
                                setBranchFilter(e.target.value);
                                setPage(1);
                            }}
                            options={branches.map((b) => ({ value: b.id, label: b.name }))}
                        />
                    )}

                    <Select
                        label="المجموعة"
                        placeholder="كل المجموعات"
                        value={groupFilter}
                        onChange={(e) => {
                            setGroupFilter(e.target.value);
                            setPage(1);
                        }}
                        options={groups.map((g) => ({ value: g.id, label: g.name }))}
                    />

                    <Select
                        label="الحالة"
                        placeholder="كل الحالات"
                        value={statusFilter}
                        onChange={(e) => {
                            setStatusFilter(e.target.value);
                            setPage(1);
                        }}
                        options={[
                            { value: 'SCHEDULED', label: 'مجدولة' },
                            { value: 'RESCHEDULED', label: 'معدّلة' },
                            { value: 'CANCELLED', label: 'ملغاة' },
                            { value: 'CLOSED', label: 'مغلقة' },
                        ]}
                    />
                </div>
            </Card>

            {loading ? (
                <Card>
                    <div role="status" className="py-10 text-center text-sm text-ink-600">
                        جاري التحميل...
                    </div>
                </Card>
            ) : sessions.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={CalendarDays}
                        title="لا توجد حصص في هذه الفترة"
                        description="يمكنك توليد حصص جديدة من شاشة المجموعات أو تعديل نطاق البحث"
                    />
                </Card>
            ) : (
                <>
                    <Table columns={columns} rows={sessions} />
                    {meta && (meta.totalPages ?? 1) > 1 && (
                        <div className="mt-4 flex items-center justify-between text-sm text-ink-600">
                            <span>
                                صفحة {meta.page} من {meta.totalPages} (إجمالي {meta.total})
                            </span>
                            <div className="flex gap-2">
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={page <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                >
                                    السابق
                                </Button>
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={page >= meta.totalPages}
                                    onClick={() => setPage((p) => p + 1)}
                                >
                                    التالي
                                </Button>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* MODAL: CANCEL SESSION */}
            <Modal
                open={Boolean(cancelTarget)}
                onClose={() => setCancelTarget(null)}
                title="إلغاء الحصة"
                subtitle={
                    cancelTarget
                        ? `${cancelTarget.group?.name || ''} — ${formatDateCairo(cancelTarget.startsAt)}`
                        : ''
                }
            >
                <form onSubmit={handleCancelSubmit} className="space-y-4">
                    {cancelError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-status-due/30 bg-status-due-bg px-3 py-2 text-xs font-semibold text-status-due-text"
                        >
                            {cancelError}
                        </div>
                    )}

                    <Input
                        label="سبب الإلغاء"
                        required
                        placeholder="مثال: ظروف طارئة للمدرس"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                    />

                    <p className="text-xs text-ink-600">
                        سيتم تسجيل سبب الإلغاء وإرسال إشعار تلقائي لأولياء أمور الطلاب المسجلين في
                        المجموعة.
                    </p>

                    <div className="flex justify-end gap-2 pt-2">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setCancelTarget(null)}
                        >
                            تراجع
                        </Button>
                        <Button type="submit" variant="danger" disabled={cancelling}>
                            {cancelling ? 'جاري الإلغاء...' : 'تأكيد الإلغاء'}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: RESCHEDULE SESSION */}
            <Modal
                open={Boolean(reschedTarget)}
                onClose={() => setReschedTarget(null)}
                title="تعديل موعد الحصة"
                subtitle={reschedTarget ? reschedTarget.group?.name || '' : ''}
            >
                <form onSubmit={handleRescheduleSubmit} className="space-y-4">
                    {reschedError && (
                        <div
                            role="alert"
                            className="flex items-start gap-2 rounded-lg border border-status-due/30 bg-status-due-bg px-3 py-2 text-xs font-semibold text-status-due-text"
                        >
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{reschedError}</span>
                        </div>
                    )}

                    <Input
                        label="التاريخ الجديد"
                        type="date"
                        dir="ltr"
                        required
                        value={reschedForm.date}
                        onChange={(e) => setReschedForm((f) => ({ ...f, date: e.target.value }))}
                    />

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Input
                            label="وقت البداية"
                            type="time"
                            dir="ltr"
                            required
                            value={reschedForm.startTime}
                            onChange={(e) =>
                                setReschedForm((f) => ({ ...f, startTime: e.target.value }))
                            }
                        />
                        <Input
                            label="وقت النهاية"
                            type="time"
                            dir="ltr"
                            required
                            value={reschedForm.endTime}
                            onChange={(e) =>
                                setReschedForm((f) => ({ ...f, endTime: e.target.value }))
                            }
                        />
                    </div>

                    <Select
                        label="القاعة"
                        value={reschedForm.roomId}
                        onChange={(e) => setReschedForm((f) => ({ ...f, roomId: e.target.value }))}
                        options={reschedRooms.map((r) => ({
                            value: r.id,
                            label: `${r.name} (سعة ${r.capacity})`,
                        }))}
                    />

                    <Input
                        label="ملاحظة / سبب التعديل (اختياري)"
                        value={reschedForm.reason}
                        onChange={(e) => setReschedForm((f) => ({ ...f, reason: e.target.value }))}
                    />

                    <div className="flex justify-end gap-2 pt-2">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setReschedTarget(null)}
                        >
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={rescheduling}>
                            {rescheduling ? 'جاري الحفظ...' : 'حفظ الموعد الجديد'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
