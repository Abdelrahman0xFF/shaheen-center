import { useCallback, useEffect, useState } from 'react';
import { Ban, Plus, Printer, Receipt } from 'lucide-react';
import { getPaymentReceipt, listPayments, voidPayment } from '../../api/finance';
import { QuickPaymentModal } from '../../components/QuickPaymentModal';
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
import { formatDateCairo, formatEgp, formatTimeCairo } from '../../utils/formatters';
import { failedSubmissionMessage } from '../../utils/submission';

const METHOD_LABELS = {
    CASH: 'نقدي',
    VODAFONE_CASH: 'فودافون كاش',
    INSTAPAY: 'إنستاباي',
    CARD: 'بطاقة بنكية',
    PAYMOB: 'الدفع الإلكتروني',
    OTHER: 'أخرى',
};

const STATUS_BADGE = {
    COMPLETED: { variant: 'paid', label: 'مكتمل' },
    PENDING: { variant: 'late', label: 'قيد الانتظار' },
    FAILED: { variant: 'due', label: 'فشل' },
    VOIDED: { variant: 'neutral', label: 'ملغي' },
};

export function PaymentsPage() {
    const { user } = useAuth();
    const canVoid = user?.role === 'ADMIN' || user?.role === 'BRANCH_MANAGER';

    const [items, setItems] = useState([]);
    const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    const [filters, setFilters] = useState({
        search: '',
        method: '',
        status: '',
        from: '',
        to: '',
    });
    const [page, setPage] = useState(1);

    const [quickOpen, setQuickOpen] = useState(false);
    const [receiptData, setReceiptData] = useState(null);
    const [printFormat, setPrintFormat] = useState('thermal');
    const [voidTarget, setVoidTarget] = useState(null);
    const [voidReason, setVoidReason] = useState('');
    const [voidError, setVoidError] = useState('');
    const { submitting: voidSaving, submit: submitVoid } = useSafeSubmit();

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const params = { page, limit: 20 };
            if (filters.search.trim()) params.search = filters.search.trim();
            if (filters.method) params.method = filters.method;
            if (filters.status) params.status = filters.status;
            if (filters.from) params.from = filters.from;
            if (filters.to) params.to = filters.to;
            const res = await listPayments(params);
            setItems(res.data || []);
            setMeta(res.meta || { page: 1, totalPages: 1, total: 0 });
        } catch (err) {
            setError(err?.response?.data?.error?.message || 'تعذر تحميل المدفوعات');
        } finally {
            setLoading(false);
        }
    }, [page, filters]);

    useEffect(() => {
        load();
    }, [load]);

    async function openReceipt(paymentId) {
        setError('');
        try {
            const res = await getPaymentReceipt(paymentId);
            setReceiptData(res.data);
        } catch (err) {
            setError(err?.response?.data?.error?.message || 'تعذر جلب بيانات الإيصال');
        }
    }

    async function handleVoid(e) {
        e.preventDefault();
        if (voidSaving || !voidTarget) return;
        setVoidError('');
        setNotice('');

        if (voidReason.trim().length < 2) {
            setVoidError('أدخل سبب الإلغاء (حرفين على الأقل)');
            return;
        }

        const res = await submitVoid(() => voidPayment(voidTarget.id, voidReason.trim()));
        if (!res.submitted) return;
        if (res.error) {
            setVoidError(failedSubmissionMessage(res.error, 'تعذر إلغاء القيد'));
            return;
        }

        setVoidTarget(null);
        setVoidReason('');
        setNotice('تم إلغاء القيد وتسجيله في سجل المراقبة');
        await load();
    }

    return (
        <div className="space-y-4">
            <PageHeader
                title="المدفوعات والإيصالات"
                subtitle="تحصيل الاشتراكات، طباعة الإيصالات (حراري / A4)، وعكس القيود بدون حذف"
                actions={
                    <Button onClick={() => setQuickOpen(true)}>
                        <Plus className="h-4 w-4" /> تحصيل اشتراك
                    </Button>
                }
            />

            <Card padding="p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <Input
                        label="بحث"
                        value={filters.search}
                        onChange={(e) => {
                            setFilters({ ...filters, search: e.target.value });
                            setPage(1);
                        }}
                        placeholder="رقم الإيصال أو اسم الطالب"
                    />
                    <Select
                        label="وسيلة الدفع"
                        value={filters.method}
                        onChange={(e) => {
                            setFilters({ ...filters, method: e.target.value });
                            setPage(1);
                        }}
                        options={[
                            { value: '', label: 'الكل' },
                            ...Object.entries(METHOD_LABELS).map(([value, label]) => ({
                                value,
                                label,
                            })),
                        ]}
                    />
                    <Select
                        label="الحالة"
                        value={filters.status}
                        onChange={(e) => {
                            setFilters({ ...filters, status: e.target.value });
                            setPage(1);
                        }}
                        options={[
                            { value: '', label: 'الكل' },
                            { value: 'COMPLETED', label: 'مكتمل' },
                            { value: 'PENDING', label: 'قيد الانتظار' },
                            { value: 'FAILED', label: 'فشل' },
                            { value: 'VOIDED', label: 'ملغي' },
                        ]}
                    />
                    <Input
                        label="من تاريخ"
                        type="date"
                        value={filters.from}
                        onChange={(e) => {
                            setFilters({ ...filters, from: e.target.value });
                            setPage(1);
                        }}
                    />
                    <Input
                        label="إلى تاريخ"
                        type="date"
                        value={filters.to}
                        onChange={(e) => {
                            setFilters({ ...filters, to: e.target.value });
                            setPage(1);
                        }}
                    />
                </div>
            </Card>

            {notice && (
                <div
                    role="status"
                    className="rounded-lg border border-status-paid/25 bg-status-paid-bg px-3.5 py-2.5 text-sm font-medium text-status-paid-text"
                >
                    {notice}
                </div>
            )}
            {error && (
                <div
                    role="alert"
                    className="rounded-lg border border-status-due/25 bg-status-due-bg px-3.5 py-2.5 text-sm font-medium text-status-due-text"
                >
                    {error}
                </div>
            )}

            {loading ? (
                <p role="status" className="text-sm text-ink-600">
                    جاري التحميل...
                </p>
            ) : items.length === 0 ? (
                <EmptyState
                    icon={Receipt}
                    title="لا توجد مدفوعات"
                    description="لم يتم تسجيل مدفوعات مطابقة للبحث."
                />
            ) : (
                <Card padding="p-0">
                    <Table>
                        <thead>
                            <tr>
                                <th>رقم الإيصال</th>
                                <th>الطالب</th>
                                <th>الكورس</th>
                                <th>المبلغ</th>
                                <th>الوسيلة</th>
                                <th>الحالة</th>
                                <th>التاريخ (القاهرة)</th>
                                <th>إجراءات</th>
                            </tr>
                        </thead>
                        <tbody>
                            {items.map((p) => {
                                const badge = STATUS_BADGE[p.status] || STATUS_BADGE.COMPLETED;
                                return (
                                    <tr key={p.id}>
                                        <td dir="ltr" className="font-mono text-xs font-semibold">
                                            {p.receiptNo}
                                        </td>
                                        <td className="font-semibold">{p.student?.name || '—'}</td>
                                        <td>{p.course?.subject || '—'}</td>
                                        <td className="font-bold tabular-nums">
                                            {formatEgp(p.amount)}
                                        </td>
                                        <td>
                                            <Badge variant="info" showIcon={false}>
                                                {METHOD_LABELS[p.method] || p.method}
                                            </Badge>
                                        </td>
                                        <td>
                                            <Badge variant={badge.variant}>{badge.label}</Badge>
                                        </td>
                                        <td className="whitespace-nowrap tabular-nums text-ink-700">
                                            {formatDateCairo(p.paidAt)} {formatTimeCairo(p.paidAt)}
                                        </td>
                                        <td>
                                            <div className="flex flex-wrap gap-1.5">
                                                <Button
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={() => openReceipt(p.id)}
                                                >
                                                    <Printer className="h-3.5 w-3.5" /> إيصال
                                                </Button>
                                                {canVoid &&
                                                    p.status === 'COMPLETED' &&
                                                    !p.cashClosingId && (
                                                        <Button
                                                            variant="danger"
                                                            size="sm"
                                                            onClick={() => {
                                                                setVoidTarget(p);
                                                                setVoidReason('');
                                                                setVoidError('');
                                                            }}
                                                        >
                                                            <Ban className="h-3.5 w-3.5" /> إلغاء
                                                        </Button>
                                                    )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </Table>
                </Card>
            )}

            {meta.totalPages > 1 && (
                <div className="flex items-center justify-center gap-2">
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => p - 1)}
                    >
                        السابق
                    </Button>
                    <span className="text-sm text-ink-600">
                        صفحة {meta.page} من {meta.totalPages}
                    </span>
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={page >= meta.totalPages}
                        onClick={() => setPage((p) => p + 1)}
                    >
                        التالي
                    </Button>
                </div>
            )}

            <QuickPaymentModal
                open={quickOpen}
                onClose={() => setQuickOpen(false)}
                onSuccess={() => {
                    setNotice('تم تسجيل العملية بنجاح');
                    load();
                }}
            />

            <Modal
                open={receiptData !== null}
                onClose={() => setReceiptData(null)}
                title="إيصال سداد"
                maxWidth="max-w-lg"
            >
                {receiptData && (
                    <div className="space-y-4">
                        <div className="no-print flex items-center justify-between gap-2">
                            <div className="flex gap-2">
                                <Button
                                    size="sm"
                                    variant={printFormat === 'thermal' ? 'primary' : 'secondary'}
                                    onClick={() => setPrintFormat('thermal')}
                                >
                                    حراري 80mm
                                </Button>
                                <Button
                                    size="sm"
                                    variant={printFormat === 'a4' ? 'primary' : 'secondary'}
                                    onClick={() => setPrintFormat('a4')}
                                >
                                    A4
                                </Button>
                            </div>
                            <Button size="sm" onClick={() => window.print()}>
                                <Printer className="h-4 w-4" /> طباعة
                            </Button>
                        </div>

                        <div
                            className={`rounded-xl border border-surface-border bg-surface-bg p-5 text-sm space-y-2 ${
                                printFormat === 'thermal' ? 'print-thermal-80mm' : ''
                            }`}
                        >
                            <div className="border-b border-surface-border pb-2 text-center">
                                <h3 className="text-base font-extrabold text-ink-900">
                                    سنتر شاهين التعليمي
                                </h3>
                                <p className="font-mono text-xs text-ink-600" dir="ltr">
                                    {receiptData.receiptNo}
                                </p>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-ink-600">الفرع:</span>
                                <span>{receiptData.branch?.name || '—'}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-ink-600">الطالب:</span>
                                <span className="font-semibold">
                                    {receiptData.student?.name || '—'}
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-ink-600">الكورس:</span>
                                <span>{receiptData.course?.subject || '—'}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-ink-600">الوسيلة:</span>
                                <span>
                                    {METHOD_LABELS[receiptData.method] || receiptData.method}
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-ink-600">المبلغ:</span>
                                <span className="font-bold tabular-nums">
                                    {formatEgp(receiptData.amount)}
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-ink-600">التاريخ:</span>
                                <span>
                                    {formatDateCairo(receiptData.paidAt)}{' '}
                                    {formatTimeCairo(receiptData.paidAt)}
                                </span>
                            </div>
                            {receiptData.status === 'VOIDED' && (
                                <div className="rounded-lg bg-status-due-bg p-2 text-xs font-semibold text-status-due-text">
                                    إيصال ملغي — السبب: {receiptData.voidReason}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </Modal>

            <Modal
                open={voidTarget !== null}
                onClose={() => setVoidTarget(null)}
                title="إلغاء قيد إيصال"
            >
                <form onSubmit={handleVoid} className="space-y-4">
                    <p className="text-sm text-ink-700">
                        سيتم عكس الإيصال{' '}
                        <strong className="font-mono" dir="ltr">
                            {voidTarget?.receiptNo}
                        </strong>{' '}
                        بقيمة <strong>{formatEgp(voidTarget?.amount)}</strong> دون حذفه من السجل.
                    </p>
                    <Input
                        label="سبب الإلغاء"
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        placeholder="مثال: إدخال مبلغ خاطئ"
                        required
                    />
                    {voidError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-status-due/25 bg-status-due-bg px-3.5 py-2.5 text-sm font-medium text-status-due-text"
                        >
                            {voidError}
                        </div>
                    )}
                    <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => setVoidTarget(null)}>
                            تراجع
                        </Button>
                        <Button type="submit" variant="danger" disabled={voidSaving}>
                            {voidSaving ? 'جاري الإلغاء...' : 'تأكيد الإلغاء'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
