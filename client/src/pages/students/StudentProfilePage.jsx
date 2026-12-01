import {
    ArrowLeftRight,
    BookOpen,
    CheckCircle2,
    CreditCard,
    Edit,
    MessageSquare,
    Plus,
    QrCode,
    RefreshCw,
    User,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../../api/client';
import { Badge, Button, Card, EmptyState, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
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

export function StudentProfilePage() {
    const { id } = useParams();
    const { user } = useAuth();
    const [student, setStudent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState('info');

    const [isEditOpen, setIsEditOpen] = useState(false);
    const [isQrOpen, setIsQrOpen] = useState(false);
    const [isEnrollOpen, setIsEnrollOpen] = useState(false);
    const [transferEnrollment, setTransferEnrollment] = useState(null);
    const [regenerating, setRegenerating] = useState(false);

    const fetchProfile = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get(`/students/${id}`);
            setStudent(res.data?.data || null);
        } catch {
            setStudent(null);
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        fetchProfile();
    }, [fetchProfile]);

    async function handleRegenerateQr() {
        setRegenerating(true);
        try {
            await api.post(`/students/${id}/regenerate-qr`);
            await fetchProfile();
        } finally {
            setRegenerating(false);
        }
    }

    if (loading) {
        return (
            <Card>
                <div className="py-12 text-center text-text-muted">جاري تحميل ملف الطالب...</div>
            </Card>
        );
    }

    if (!student) {
        return (
            <EmptyState
                icon={User}
                title="الطالب غير موجود"
                description="لم يتم العثور على بيانات هذا الطالب أو تم حذفه."
            />
        );
    }

    const canManage = ['ADMIN', 'BRANCH_MANAGER', 'SECRETARY'].includes(user?.role);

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

            <div className="flex flex-wrap gap-2 border-b border-surface-border pb-2">
                {TABS.map((tab) => {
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
                            <div className="text-xs text-ink-500">اسم الطالب</div>
                            <div className="mt-1 font-semibold text-ink-900">{student.name}</div>
                        </div>
                        <div>
                            <div className="text-xs text-ink-500">موبايل الطالب</div>
                            <div className="mt-1 font-semibold text-ink-900" dir="ltr">
                                {student.phone}
                            </div>
                        </div>
                        <div>
                            <div className="text-xs text-ink-500">ولي الأمر</div>
                            <div className="mt-1 font-semibold text-ink-900">
                                {student.parent?.name || 'غير مسجل'} (
                                <span dir="ltr">{student.parentPhone}</span>)
                            </div>
                        </div>
                        <div>
                            <div className="text-xs text-ink-500">الفرع والسنة الدراسية</div>
                            <div className="mt-1 font-semibold text-ink-900">
                                {student.branch?.name} —{' '}
                                {ACADEMIC_YEAR_LABELS[student.academicYear] || student.academicYear}
                            </div>
                        </div>
                        {user?.role === 'ADMIN' && (
                            <div>
                                <div className="text-xs text-ink-500">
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
                        <h3 className="text-base font-bold text-text-primary">
                            المجموعات والاشتراكات
                        </h3>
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
                                            <div className="text-xs text-ink-500">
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
                <Card>
                    {student.attendances?.length ? (
                        <div className="space-y-2">
                            {student.attendances.map((att) => (
                                <div
                                    key={att.id}
                                    className="flex items-center justify-between rounded-xl border border-surface-border p-3"
                                >
                                    <div>
                                        <div className="font-medium text-text-primary">
                                            {att.session?.group?.name || 'حصة'}
                                        </div>
                                        <div className="text-xs text-ink-500">
                                            {new Date(
                                                att.scannedAt || att.createdAt,
                                            ).toLocaleString('ar-EG', {
                                                timeZone: 'Africa/Cairo',
                                            })}
                                        </div>
                                    </div>
                                    <Badge variant={att.status === 'PRESENT' ? 'paid' : 'late'}>
                                        {att.status === 'PRESENT' ? 'حاضر' : att.status}
                                    </Badge>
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
            )}

            {activeTab === 'payments' && (
                <Card>
                    {student.payments?.length ? (
                        <div className="space-y-2">
                            {student.payments.map((pay) => (
                                <div
                                    key={pay.id}
                                    className="flex items-center justify-between rounded-xl border border-surface-border p-3"
                                >
                                    <div>
                                        <div className="font-semibold text-text-primary">
                                            {pay.amount} ج.م
                                        </div>
                                        <div className="text-xs text-text-muted">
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

            {activeTab === 'messages' && (
                <Card>
                    {student.notifications?.length ? (
                        <div className="space-y-2">
                            {student.notifications.map((ntf) => (
                                <div
                                    key={ntf.id}
                                    className="rounded-xl border border-surface-border p-3"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="font-medium text-text-primary">
                                            {ntf.type}
                                        </span>
                                        <Badge variant="neutral">{ntf.status}</Badge>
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
