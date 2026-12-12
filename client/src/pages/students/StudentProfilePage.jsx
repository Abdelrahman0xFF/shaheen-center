import {
    AlertCircle,
    ArrowLeftRight,
    BookOpen,
    CheckCircle2,
    Clock,
    CreditCard,
    Edit,
    FileText,
    MessageSquare,
    Plus,
    QrCode,
    RefreshCw,
    User,
    XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../../api/client';
import { getStudentAttendanceSummary } from '../../api/attendance';
import { Badge, Button, Card, EmptyState, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { safeSubmissionMessage } from '../../utils/submission';
import { EnrollModal } from './components/EnrollModal';
import { QrCardPrint } from './components/QrCardPrint';
import { StudentFormModal } from './components/StudentFormModal';

const TABS = [
    { id: 'info', label: 'البيانات', icon: User },
    { id: 'enrollments', label: 'الكورسات والتسكين', icon: BookOpen },
    { id: 'attendance', label: 'الحضور', icon: CheckCircle2 },
    { id: 'payments', label: 'المدفوعات', icon: CreditCard },
    { id: 'messages', label: 'الرسائل', icon: MessageSquare },
];

const INSTRUCTOR_RESTRICTED_TAB_IDS = new Set(['payments', 'messages']);

const ACADEMIC_YEAR_LABELS = {
    '1_PREP': 'الأول الإعدادي',
    '2_PREP': 'الثاني الإعدادي',
    '3_PREP': 'الثالث الإعدادي',
    '1_SEC': 'الأول الثانوي',
    '2_SEC': 'الثاني الثانوي',
    '3_SEC': 'الثالث الثانوي',
};

const ENROLLMENT_STATUS_BADGE = {
    ACTIVE: { variant: 'paid', label: 'نشط' },
    PAUSED: { variant: 'late', label: 'موقوف مؤقتاً' },
    ENDED: { variant: 'neutral', label: 'منتهي' },
};

const ATTENDANCE_COUNT_ITEMS = [
    {
        key: 'present',
        label: 'حاضر',
        icon: CheckCircle2,
        tone: 'text-status-paid-text',
    },
    {
        key: 'late',
        label: 'متأخر',
        icon: Clock,
        tone: 'text-status-late-text',
    },
    {
        key: 'absent',
        label: 'غائب',
        icon: XCircle,
        tone: 'text-status-due-text',
    },
    {
        key: 'excused',
        label: 'بعذر',
        icon: FileText,
        tone: 'text-status-info-text',
    },
];

const MONTH_LABELS = [
    'يناير',
    'فبراير',
    'مارس',
    'أبريل',
    'مايو',
    'يونيو',
    'يوليو',
    'أغسطس',
    'سبتمبر',
    'أكتوبر',
    'نوفمبر',
    'ديسمبر',
];

function formatAttendancePercentage(value) {
    if (value === null || value === undefined) return 'غير متاح';
    return `${value}%`;
}

function formatAttendanceMonth(value) {
    const [year, month] = String(value || '').split('-');
    const monthLabel = MONTH_LABELS[Number(month) - 1];
    return monthLabel && year ? `${monthLabel} ${year}` : value || '—';
}

function AttendanceCounts({ counts }) {
    return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {ATTENDANCE_COUNT_ITEMS.map(({ key, label, icon: Icon, tone }) => {
                const value = counts?.[key] ?? 0;
                return (
                    <div
                        key={key}
                        role="group"
                        aria-label={`${label}: ${value}`}
                        className="rounded-xl border border-surface-border bg-surface-card p-3"
                    >
                        <div className={`flex items-center gap-2 text-sm font-semibold ${tone}`}>
                            <Icon className="h-4 w-4" aria-hidden="true" />
                            <span>{label}</span>
                        </div>
                        <p className="mt-1 text-xl font-extrabold tabular-nums text-ink-900">
                            {value}
                        </p>
                    </div>
                );
            })}
        </div>
    );
}

function AttendanceMonthList({ months }) {
    if (!months?.length) {
        return <p className="text-sm text-ink-600">لا توجد بيانات شهرية.</p>;
    }

    return (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {months.map((month) => (
                <div key={month.month} className="rounded-xl border border-surface-border p-3">
                    <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-ink-900">
                            {formatAttendanceMonth(month.month)}
                        </p>
                        <p className="text-lg font-extrabold tabular-nums text-brand-700">
                            {formatAttendancePercentage(month.attendancePercentage)}
                        </p>
                    </div>
                    <p className="mt-1 text-xs text-ink-600">
                        إجمالي {month.total ?? 0} • محتسبة {month.considered ?? 0} • حاضر{' '}
                        {month.present ?? 0} • متأخر {month.late ?? 0} • غائب {month.absent ?? 0} •
                        بعذر {month.excused ?? 0}
                    </p>
                </div>
            ))}
        </div>
    );
}

function CourseAttendanceCard({ courseSummary }) {
    const overall = courseSummary?.overall || {};
    const subject = courseSummary?.course?.subject || 'كورس';
    const academicYear = courseSummary?.course?.academicYear;

    return (
        <div
            role="group"
            aria-label={`ملخص كورس ${subject}`}
            className="space-y-3 rounded-xl border border-surface-border p-4"
        >
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h4 className="font-bold text-ink-900">{subject}</h4>
                    <p className="text-xs text-ink-600">
                        {ACADEMIC_YEAR_LABELS[academicYear] || academicYear || '—'}
                    </p>
                </div>
                <div className="text-end">
                    <p className="text-xs font-semibold text-ink-600">نسبة الحضور</p>
                    <p className="text-2xl font-extrabold tabular-nums text-brand-700">
                        {formatAttendancePercentage(overall.attendancePercentage)}
                    </p>
                </div>
            </div>

            <p className="text-sm text-ink-600">
                إجمالي {overall.total ?? 0} • محتسبة {overall.considered ?? 0} • حاضر{' '}
                {overall.present ?? 0} • متأخر {overall.late ?? 0} • غائب {overall.absent ?? 0} •
                بعذر {overall.excused ?? 0}
            </p>

            <div>
                <h5 className="mb-2 text-sm font-bold text-ink-900">حسب الشهر</h5>
                <AttendanceMonthList months={courseSummary?.byMonth} />
            </div>
        </div>
    );
}

function AttendanceSummarySection({ summary, loading, error, onRetry }) {
    if (loading) {
        return (
            <Card>
                <div
                    role="status"
                    className="rounded-lg bg-surface-muted px-4 py-8 text-center text-sm text-ink-600"
                >
                    جارٍ تحميل ملخص الحضور...
                </div>
            </Card>
        );
    }

    if (error) {
        return (
            <Card className="space-y-3">
                <div className="flex items-start gap-2 rounded-lg bg-status-due-bg px-4 py-3">
                    <AlertCircle
                        className="mt-0.5 h-5 w-5 shrink-0 text-status-due-text"
                        aria-hidden="true"
                    />
                    <p role="alert" className="text-sm font-medium text-status-due-text">
                        {error}
                    </p>
                </div>
                <Button variant="secondary" size="sm" onClick={onRetry}>
                    إعادة المحاولة
                </Button>
            </Card>
        );
    }

    if (!summary) return null;

    const overall = summary.overall || {};
    const hasData = (overall.total ?? 0) > 0 || (summary.byCourse?.length ?? 0) > 0;

    if (!hasData) {
        return (
            <Card>
                <EmptyState
                    icon={CheckCircle2}
                    title="لا توجد بيانات حضور محسوبة"
                    description="لا توجد جلسات مغلقة ومعالجة لاحتساب نسبة الحضور بعد."
                />
            </Card>
        );
    }

    const percentageLabel = formatAttendancePercentage(overall.attendancePercentage);
    const percentageUnavailable = percentageLabel === 'غير متاح';

    return (
        <Card className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h3 className="text-base font-bold text-ink-900">ملخص الحضور</h3>
                    <p className="mt-0.5 text-sm text-ink-600">
                        يُحسب من الجلسات المغلقة والمعالجة فقط.
                    </p>
                </div>
                <div className="rounded-2xl bg-brand-50 px-5 py-4 text-center ring-1 ring-brand-100">
                    <p className="text-xs font-semibold text-brand-700">نسبة الحضور الإجمالية</p>
                    <p
                        className={`mt-1 font-extrabold tabular-nums ${
                            percentageUnavailable
                                ? 'text-2xl text-ink-700'
                                : 'text-4xl text-brand-800'
                        }`}
                    >
                        {percentageLabel}
                    </p>
                    <p className="mt-1 text-xs text-brand-700">
                        {overall.considered
                            ? `${overall.considered} جلسة محتسبة`
                            : 'لا توجد جلسات محتسبة'}
                    </p>
                </div>
            </div>

            <AttendanceCounts counts={overall} />

            <p className="text-sm text-ink-600">
                إجمالي السجلات: {overall.total ?? 0} • الجلسات المحتسبة: {overall.considered ?? 0}
            </p>

            <div>
                <h4 className="mb-2 text-sm font-bold text-ink-900">النسب الشهرية الإجمالية</h4>
                <AttendanceMonthList months={summary.byMonth} />
            </div>

            <div className="space-y-3 border-t border-surface-border pt-4">
                <h4 className="text-sm font-bold text-ink-900">حسب الكورس</h4>
                {summary.byCourse?.length ? (
                    summary.byCourse.map((courseSummary) => (
                        <CourseAttendanceCard
                            key={courseSummary.course?.id || courseSummary.course?.subject}
                            courseSummary={courseSummary}
                        />
                    ))
                ) : (
                    <p className="text-sm text-ink-600">لا توجد بيانات حضور لكورسات.</p>
                )}
            </div>
        </Card>
    );
}

export function StudentProfilePage() {
    const { id } = useParams();
    const { user } = useAuth();
    const isInstructor = user?.role === 'INSTRUCTOR';
    const [student, setStudent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [profileError, setProfileError] = useState('');
    const [actionError, setActionError] = useState('');
    const [activeTab, setActiveTab] = useState('info');

    const [isEditOpen, setIsEditOpen] = useState(false);
    const [isQrOpen, setIsQrOpen] = useState(false);
    const [isEnrollOpen, setIsEnrollOpen] = useState(false);
    const [transferEnrollment, setTransferEnrollment] = useState(null);
    const [regenerating, setRegenerating] = useState(false);

    const summaryRequestRef = useRef(0);
    const [attendanceSummary, setAttendanceSummary] = useState(null);
    const [summaryLoading, setSummaryLoading] = useState(false);
    const [summaryError, setSummaryError] = useState('');
    const [summaryReloadToken, setSummaryReloadToken] = useState(0);

    const fetchProfile = useCallback(async () => {
        setLoading(true);
        setProfileError('');
        try {
            const res = await api.get(`/students/${id}`);
            setStudent(res.data?.data || null);
        } catch (err) {
            setStudent(null);
            setProfileError(err?.response?.data?.error?.message || 'تعذر تحميل ملف الطالب');
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        fetchProfile();
    }, [fetchProfile]);

    useEffect(() => {
        if (!id) {
            setAttendanceSummary(null);
            setSummaryError('');
            setSummaryLoading(false);
            return undefined;
        }

        const requestId = ++summaryRequestRef.current;
        setAttendanceSummary(null);
        setSummaryError('');
        setSummaryLoading(true);

        (async () => {
            try {
                const response = await getStudentAttendanceSummary(id);
                if (requestId !== summaryRequestRef.current) return;
                setAttendanceSummary(response?.data || null);
            } catch (error) {
                if (requestId !== summaryRequestRef.current) return;
                setAttendanceSummary(null);
                setSummaryError(safeSubmissionMessage(error, 'تعذر جلب ملخص الحضور'));
            } finally {
                if (requestId === summaryRequestRef.current) {
                    setSummaryLoading(false);
                }
            }
        })();

        return () => {
            if (summaryRequestRef.current === requestId) {
                summaryRequestRef.current += 1;
            }
        };
    }, [id, summaryReloadToken]);

    useEffect(() => {
        if (isInstructor && INSTRUCTOR_RESTRICTED_TAB_IDS.has(activeTab)) {
            setActiveTab('info');
        }
    }, [activeTab, isInstructor]);

    async function handleRegenerateQr() {
        setRegenerating(true);
        setActionError('');
        try {
            await api.post(`/students/${id}/regenerate-qr`);
            await fetchProfile();
        } catch (err) {
            setActionError(err?.response?.data?.error?.message || 'تعذر إعادة توليد كارت الحضور');
        } finally {
            setRegenerating(false);
        }
    }

    function handleRetryAttendanceSummary() {
        setSummaryReloadToken((current) => current + 1);
    }

    if (loading) {
        return (
            <Card>
                <div className="py-12 text-center text-ink-600">جاري تحميل ملف الطالب...</div>
            </Card>
        );
    }

    if (!student) {
        return (
            <EmptyState
                icon={User}
                title={profileError ? 'تعذر تحميل ملف الطالب' : 'الطالب غير موجود'}
                description={profileError || 'لم يتم العثور على بيانات هذا الطالب أو تم حذفه.'}
            />
        );
    }

    const canManage = ['ADMIN', 'BRANCH_MANAGER', 'SECRETARY'].includes(user?.role);
    const visibleTabs = isInstructor
        ? TABS.filter((tab) => !INSTRUCTOR_RESTRICTED_TAB_IDS.has(tab.id))
        : TABS;

    return (
        <div className="space-y-6">
            <PageHeader
                title={student.name}
                subtitle={`${student.branch?.name || ''} • ${ACADEMIC_YEAR_LABELS[student.academicYear] || student.academicYear}`}
                actions={
                    canManage && (
                        <div className="flex flex-wrap gap-2">
                            <Button variant="secondary" onClick={() => setIsEditOpen(true)}>
                                <Edit className="me-2 h-4 w-4" />
                                تعديل
                            </Button>
                            <Button variant="secondary" onClick={() => setIsQrOpen(true)}>
                                <QrCode className="me-2 h-4 w-4" />
                                طباعة الكارت
                            </Button>
                            <Button
                                variant="ghost"
                                onClick={handleRegenerateQr}
                                disabled={regenerating}
                            >
                                <RefreshCw className="me-2 h-4 w-4" />
                                {regenerating ? 'جاري التجديد...' : 'تجديد الـ QR'}
                            </Button>
                        </div>
                    )
                }
            />

            {actionError && (
                <div
                    role="alert"
                    className="rounded-xl border border-status-due/30 bg-status-due-bg px-4 py-3 text-sm font-medium text-status-due"
                >
                    {actionError}
                </div>
            )}

            <div className="flex flex-wrap gap-2 border-b border-surface-border pb-2">
                {visibleTabs.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id)}
                            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
                                isActive
                                    ? 'bg-brand-600 text-white shadow-xs'
                                    : 'text-ink-700 hover:bg-surface-muted'
                            }`}
                        >
                            <Icon className="h-4 w-4" />
                            {tab.label}
                        </button>
                    );
                })}
            </div>

            {activeTab === 'info' && (
                <Card>
                    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                        <div>
                            <div className="text-xs text-ink-600">اسم الطالب</div>
                            <div className="mt-1 font-semibold text-ink-900">{student.name}</div>
                        </div>
                        <div>
                            <div className="text-xs text-ink-600">موبايل الطالب</div>
                            <div className="mt-1 font-semibold text-ink-900" dir="ltr">
                                {student.phone}
                            </div>
                        </div>
                        {!isInstructor && (
                            <div>
                                <div className="text-xs text-ink-600">ولي الأمر</div>
                                <div className="mt-1 font-semibold text-ink-900">
                                    {student.parent?.name || 'غير مسجل'} (
                                    <span dir="ltr">{student.parentPhone}</span>)
                                </div>
                            </div>
                        )}
                        <div>
                            <div className="text-xs text-ink-600">الفرع والسنة الدراسية</div>
                            <div className="mt-1 font-semibold text-ink-900">
                                {student.branch?.name} —{' '}
                                {ACADEMIC_YEAR_LABELS[student.academicYear] || student.academicYear}
                            </div>
                        </div>
                        {user?.role === 'ADMIN' && (
                            <div>
                                <div className="text-xs text-ink-600">
                                    الرقم القومي (مدير النظام فقط)
                                </div>
                                <div className="mt-1 font-semibold text-ink-900" dir="ltr">
                                    {student.nationalId || 'غير مسجل'}
                                </div>
                            </div>
                        )}
                    </div>
                </Card>
            )}

            {activeTab === 'enrollments' && (
                <Card>
                    <div className="mb-4 flex items-center justify-between">
                        <h3 className="text-base font-bold text-ink-900">المجموعات والاشتراكات</h3>
                        {canManage && (
                            <Button
                                size="sm"
                                onClick={() => {
                                    setTransferEnrollment(null);
                                    setIsEnrollOpen(true);
                                }}
                            >
                                <Plus className="me-1 h-4 w-4" />
                                تسكين في مجموعة
                            </Button>
                        )}
                    </div>

                    {student.enrollments?.length ? (
                        <div className="space-y-3">
                            {student.enrollments.map((enr) => {
                                const badge =
                                    ENROLLMENT_STATUS_BADGE[enr.status] ||
                                    ENROLLMENT_STATUS_BADGE.ENDED;
                                return (
                                    <div
                                        key={enr.id}
                                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-border p-4"
                                    >
                                        <div>
                                            <div className="font-semibold text-ink-900">
                                                {enr.group?.name} — {enr.group?.course?.subject}
                                            </div>
                                            <div className="text-xs text-ink-600">
                                                المدرس:{' '}
                                                {enr.group?.course?.instructor?.user?.name || '—'} •
                                                القاعة: {enr.group?.room?.name || '—'}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Badge variant={badge.variant}>{badge.label}</Badge>
                                            {canManage && enr.status === 'ACTIVE' && (
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    onClick={() => {
                                                        setTransferEnrollment(enr);
                                                        setIsEnrollOpen(true);
                                                    }}
                                                >
                                                    <ArrowLeftRight className="me-1 h-3.5 w-3.5" />
                                                    نقل
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <EmptyState
                            icon={BookOpen}
                            title="لا توجد اشتراكات"
                            description="لم يتم تسكين الطالب في أي مجموعة بعد."
                        />
                    )}
                </Card>
            )}

            {activeTab === 'attendance' && (
                <div className="space-y-4">
                    <div role="region" aria-label="ملخص حضور الطالب">
                        <AttendanceSummarySection
                            summary={attendanceSummary}
                            loading={summaryLoading}
                            error={summaryError}
                            onRetry={handleRetryAttendanceSummary}
                        />
                    </div>

                    <Card>
                        {student.attendances?.length ? (
                            <div className="space-y-2">
                                {student.attendances.map((att) => (
                                    <div
                                        key={att.id}
                                        className="flex items-center justify-between rounded-xl border border-surface-border p-3"
                                    >
                                        <div>
                                            <div className="font-medium text-ink-900">
                                                {att.session?.group?.name || 'حصة'}
                                            </div>
                                            <div className="text-xs text-ink-600">
                                                {new Date(
                                                    att.scannedAt || att.createdAt,
                                                ).toLocaleString('ar-EG', {
                                                    timeZone: 'Africa/Cairo',
                                                })}
                                            </div>
                                        </div>
                                        {(() => {
                                            const attMap = {
                                                PRESENT: { variant: 'paid', label: 'حاضر' },
                                                LATE: { variant: 'late', label: 'متأخر' },
                                                ABSENT: { variant: 'due', label: 'غائب' },
                                                EXCUSED: { variant: 'info', label: 'بعذر' },
                                            };
                                            const badge = attMap[att.status] || {
                                                variant: 'neutral',
                                                label: att.status,
                                            };
                                            return (
                                                <Badge variant={badge.variant}>{badge.label}</Badge>
                                            );
                                        })()}
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <EmptyState
                                icon={CheckCircle2}
                                title="لا يوجد سجل حضور"
                                description="لم يتم تسجيل حضور لهذا الطالب بعد."
                            />
                        )}
                    </Card>
                </div>
            )}

            {!isInstructor && activeTab === 'payments' && (
                <Card>
                    {student.payments?.length ? (
                        <div className="space-y-2">
                            {student.payments.map((pay) => (
                                <div
                                    key={pay.id}
                                    className="flex items-center justify-between rounded-xl border border-surface-border p-3"
                                >
                                    <div>
                                        <div className="font-semibold text-ink-900">
                                            {pay.amount} ج.م
                                        </div>
                                        <div className="text-xs text-ink-600">
                                            {new Date(pay.paidAt).toLocaleDateString('ar-EG', {
                                                timeZone: 'Africa/Cairo',
                                            })}
                                        </div>
                                    </div>
                                    <Badge variant={pay.status === 'VOIDED' ? 'due' : 'paid'}>
                                        {pay.status === 'VOIDED' ? 'ملغي' : 'مدفوع'}
                                    </Badge>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <EmptyState
                            icon={CreditCard}
                            title="لا توجد مدفوعات"
                            description="لم يتم تسجيل مدفوعات لهذا الطالب بعد."
                        />
                    )}
                </Card>
            )}

            {!isInstructor && activeTab === 'messages' && (
                <Card>
                    {student.notifications?.length ? (
                        <div className="space-y-2">
                            {student.notifications.map((ntf) => (
                                <div
                                    key={ntf.id}
                                    className="rounded-xl border border-surface-border p-3"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="font-medium text-ink-900">
                                            {{
                                                ARRIVAL: 'إشعار حضور',
                                                ABSENCE: 'تنبيه غياب',
                                                PAYMENT_RECEIPT: 'إيصال سداد',
                                                PAYMENT_REMINDER: 'تذكير سداد',
                                                ANNOUNCEMENT: 'إعلان',
                                                MANUAL: 'رسالة يدوية',
                                            }[ntf.type] || ntf.type}
                                        </span>
                                        <Badge
                                            variant={
                                                ntf.status === 'SENT'
                                                    ? 'paid'
                                                    : ntf.status === 'FAILED'
                                                      ? 'due'
                                                      : ntf.status === 'QUEUED'
                                                        ? 'late'
                                                        : 'neutral'
                                            }
                                        >
                                            {{
                                                SENT: 'تم الإرسال',
                                                FAILED: 'فشل الإرسال',
                                                QUEUED: 'قيد الانتظار',
                                                OPTED_OUT: 'موقوف',
                                            }[ntf.status] || ntf.status}
                                        </Badge>
                                    </div>
                                    <p className="mt-1 text-sm text-ink-600">
                                        {ntf.messageBody || ntf.body}
                                    </p>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <EmptyState
                            icon={MessageSquare}
                            title="لا توجد رسائل"
                            description="لم يتم إرسال رسائل لهذا الطالب أو ولي أمره بعد."
                        />
                    )}
                </Card>
            )}

            <StudentFormModal
                isOpen={isEditOpen}
                onClose={() => setIsEditOpen(false)}
                onSuccess={fetchProfile}
                initialStudent={student}
            />

            <QrCardPrint isOpen={isQrOpen} onClose={() => setIsQrOpen(false)} student={student} />

            <EnrollModal
                isOpen={isEnrollOpen}
                onClose={() => {
                    setIsEnrollOpen(false);
                    setTransferEnrollment(null);
                }}
                onSuccess={fetchProfile}
                studentId={student.id}
                transferEnrollment={transferEnrollment}
            />
        </div>
    );
}
