import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    CalendarDays,
    CheckCircle2,
    GraduationCap,
    Plus,
    ScanLine,
    TrendingUp,
    Wallet,
} from 'lucide-react';
import { listBranches } from '../../api/admin';
import { getDashboardSummary } from '../../api/finance';
import { QuickPaymentModal } from '../../components/QuickPaymentModal';
import { Badge, Button, Card, EmptyState, PageHeader, Select, Table } from '../../components/ui';
import { formatEgp, formatTimeCairo } from '../../utils/formatters';

export function DashboardPage() {
    const [branches, setBranches] = useState([]);
    const [branchId, setBranchId] = useState('');
    const [summary, setSummary] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [quickOpen, setQuickOpen] = useState(false);

    useEffect(() => {
        listBranches({ limit: 100 })
            .then((res) => setBranches(res.data || []))
            .catch(() => setBranches([]));
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const params = branchId ? { branchId } : {};
            const res = await getDashboardSummary(params);
            setSummary(res.data);
        } catch (err) {
            setError(err?.response?.data?.error?.message || 'تعذر تحميل ملخص لوحة التحكم');
        } finally {
            setLoading(false);
        }
    }, [branchId]);

    useEffect(() => {
        load();
    }, [load]);

    return (
        <div className="space-y-6">
            <PageHeader
                title="لوحة التحكم الرئيسية"
                subtitle="ملخص الطلاب، حضور اليوم، الإيرادات، وحصص اليوم"
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        {branches.length > 1 && (
                            <div className="w-48">
                                <Select
                                    aria-label="تصفية بالفرع"
                                    value={branchId}
                                    onChange={(e) => setBranchId(e.target.value)}
                                    options={[
                                        { value: '', label: 'كل الفروع' },
                                        ...branches.map((b) => ({ value: b.id, label: b.name })),
                                    ]}
                                />
                            </div>
                        )}
                        <Button onClick={() => setQuickOpen(true)}>
                            <Plus className="h-4 w-4" /> تحصيل سريع
                        </Button>
                    </div>
                }
            />

            {error && (
                <div
                    role="alert"
                    className="rounded-lg border border-status-due/25 bg-status-due-bg px-3.5 py-2.5 text-sm font-medium text-status-due-text"
                >
                    {error}
                </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="flex items-center justify-between">
                    <div>
                        <p className="text-xs font-semibold text-ink-600">الطلاب النشطون</p>
                        <p className="mt-1 text-2xl font-extrabold text-ink-900 tabular-nums">
                            {loading ? '—' : (summary?.activeStudentsCount ?? 0)}
                        </p>
                    </div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                        <GraduationCap className="h-6 w-6" />
                    </div>
                </Card>

                <Card className="flex items-center justify-between">
                    <div>
                        <p className="text-xs font-semibold text-ink-600">حضور اليوم</p>
                        <p className="mt-1 text-2xl font-extrabold text-ink-900 tabular-nums">
                            {loading ? '—' : (summary?.todayAttendanceCount ?? 0)}
                        </p>
                    </div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-status-paid-bg text-status-paid-text">
                        <CheckCircle2 className="h-6 w-6" />
                    </div>
                </Card>

                <Card className="flex items-center justify-between">
                    <div>
                        <p className="text-xs font-semibold text-ink-600">إيراد اليوم</p>
                        <p className="mt-1 text-2xl font-extrabold text-brand-700 tabular-nums">
                            {loading ? '—' : formatEgp(summary?.todayRevenue)}
                        </p>
                    </div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
                        <Wallet className="h-6 w-6" />
                    </div>
                </Card>

                <Card className="flex items-center justify-between">
                    <div>
                        <p className="text-xs font-semibold text-ink-600">إيراد الشهر</p>
                        <p className="mt-1 text-2xl font-extrabold text-ink-900 tabular-nums">
                            {loading ? '—' : formatEgp(summary?.monthRevenue)}
                        </p>
                    </div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-status-info-bg text-status-info-text">
                        <TrendingUp className="h-6 w-6" />
                    </div>
                </Card>
            </div>

            <div className="flex flex-wrap gap-2">
                <Link to="/reception">
                    <Button variant="secondary" size="sm">
                        <ScanLine className="h-4 w-4" /> شاشة الاستقبال
                    </Button>
                </Link>
                <Link to="/payments">
                    <Button variant="secondary" size="sm">
                        <Wallet className="h-4 w-4" /> المدفوعات والإيصالات
                    </Button>
                </Link>
                <Link to="/daily-closing">
                    <Button variant="secondary" size="sm">
                        تقفيل اليومية
                    </Button>
                </Link>
            </div>

            <div className="space-y-3">
                <h2 className="text-base font-bold text-ink-900">حصص اليوم</h2>
                {!loading && (summary?.todaySessions?.length ?? 0) === 0 ? (
                    <EmptyState icon={CalendarDays} title="لا توجد حصص مجدولة اليوم" />
                ) : (
                    <Card padding="p-0">
                        <Table>
                            <thead>
                                <tr>
                                    <th>المجموعة</th>
                                    <th>المادة</th>
                                    <th>المدرس</th>
                                    <th>القاعة</th>
                                    <th>الموعد</th>
                                    <th>الحضور</th>
                                    <th>الحالة</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(summary?.todaySessions || []).map((s) => (
                                    <tr key={s.id}>
                                        <td className="font-semibold">{s.group?.name || '—'}</td>
                                        <td>{s.group?.course?.subject || '—'}</td>
                                        <td>{s.group?.course?.instructor?.user?.name || '—'}</td>
                                        <td>{s.room?.name || '—'}</td>
                                        <td className="whitespace-nowrap tabular-nums">
                                            {formatTimeCairo(s.startsAt)} –{' '}
                                            {formatTimeCairo(s.endsAt)}
                                        </td>
                                        <td className="tabular-nums">
                                            {s._count?.attendances ?? 0}
                                        </td>
                                        <td>
                                            {(() => {
                                                const statusMap = {
                                                    CLOSED: { variant: 'paid', label: 'مغلقة' },
                                                    SCHEDULED: { variant: 'info', label: 'مجدولة' },
                                                    RESCHEDULED: {
                                                        variant: 'late',
                                                        label: 'معاد جدولتها',
                                                    },
                                                    CANCELLED: { variant: 'due', label: 'ملغاة' },
                                                };
                                                const st = statusMap[s.status] || {
                                                    variant: 'neutral',
                                                    label: s.status,
                                                };
                                                return (
                                                    <Badge variant={st.variant}>{st.label}</Badge>
                                                );
                                            })()}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </Table>
                    </Card>
                )}
            </div>

            <QuickPaymentModal
                open={quickOpen}
                onClose={() => setQuickOpen(false)}
                onSuccess={load}
            />
        </div>
    );
}
