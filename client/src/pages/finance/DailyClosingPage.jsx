import { useCallback, useEffect, useState } from 'react';
import { Calculator, Lock, Printer } from 'lucide-react';
import { listBranches } from '../../api/admin';
import { confirmDailyClosing, listClosings, previewDailyClosing } from '../../api/finance';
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
import { CAIRO_TIMEZONE, formatDateCairo, formatEgp } from '../../utils/formatters';
import { printDailyClosingReport } from '../../utils/printTemplates';
import { failedSubmissionMessage } from '../../utils/submission';

const METHOD_LABELS = {
    CASH: 'نقدي',
    VODAFONE_CASH: 'فودافون كاش',
    INSTAPAY: 'إنستاباي',
    CARD: 'بطاقة بنكية',
    OTHER: 'أخرى',
};

function todayCairo() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TIMEZONE }).format(new Date());
}

export function DailyClosingPage() {
    const { user } = useAuth();
    const [branches, setBranches] = useState([]);
    const [branchId, setBranchId] = useState(user?.branchIds?.[0] || '');
    const [date, setDate] = useState(todayCairo);

    const [preview, setPreview] = useState(null);
    const [closings, setClosings] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    const [confirmOpen, setConfirmOpen] = useState(false);
    const [notes, setNotes] = useState('');
    const { submitting: closingSaving, submit: submitClosing } = useSafeSubmit();

    useEffect(() => {
        listBranches({ limit: 100 })
            .then((res) => {
                const list = res.data || [];
                setBranches(list);
                if (list.length > 0) {
                    setBranchId((prev) => prev || list[0].id);
                }
            })
            .catch(() => setBranches([]));
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const historyRes = await listClosings({ limit: 20 });
            setClosings(historyRes.data || []);

            if (branchId) {
                const prevRes = await previewDailyClosing({ branchId, date });
                setPreview(prevRes.data);
            } else {
                setPreview(null);
            }
        } catch (err) {
            setError(err?.response?.data?.error?.message || 'تعذر تحميل بيانات تقفيل اليومية');
        } finally {
            setLoading(false);
        }
    }, [branchId, date]);

    useEffect(() => {
        load();
    }, [load]);

    async function handleConfirmClosing(e) {
        e.preventDefault();
        if (closingSaving || !branchId) return;
        setError('');
        setNotice('');

        const res = await submitClosing(() =>
            confirmDailyClosing({ branchId, date, notes: notes.trim() || null }),
        );
        if (!res.submitted) return;
        setConfirmOpen(false);

        if (res.error) {
            setError(failedSubmissionMessage(res.error, 'تعذر قفل اليومية'));
            return;
        }

        setNotes('');
        setNotice('تم تأكيد وقفل اليومية بنجاح');
        await load();
    }

    return (
        <div className="space-y-4">
            <PageHeader
                title="تقفيل اليومية"
                subtitle="مراجعة متحصلات اليوم حسب وسيلة الدفع وإقفال الدرج اليومي (تستثنى المدفوعات الإلكترونية)"
            />

            <Card padding="p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <Select
                        label="الفرع"
                        value={branchId}
                        onChange={(e) => setBranchId(e.target.value)}
                        placeholder="اختر الفرع"
                        options={branches.map((b) => ({ value: b.id, label: b.name }))}
                    />
                    <Input
                        label="التاريخ"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                    />
                    <div className="flex items-end">
                        <Button
                            className="w-full"
                            disabled={!preview || preview.alreadyLocked || loading}
                            onClick={() => setConfirmOpen(true)}
                        >
                            <Lock className="h-4 w-4" />
                            {preview?.alreadyLocked
                                ? 'اليومية مقفولة بالفعل'
                                : 'تأكيد وقفل اليومية'}
                        </Button>
                    </div>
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

            {preview && (
                <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <Card>
                            <p className="text-xs font-semibold text-ink-600">إجمالي النقدي</p>
                            <p className="mt-1 text-2xl font-extrabold text-ink-900 tabular-nums">
                                {formatEgp(preview.totalCash)}
                            </p>
                        </Card>
                        <Card>
                            <p className="text-xs font-semibold text-ink-600">التحويلات والكروت</p>
                            <p className="mt-1 text-2xl font-extrabold text-ink-900 tabular-nums">
                                {formatEgp(preview.totalDigital)}
                            </p>
                        </Card>
                        <Card>
                            <p className="text-xs font-semibold text-ink-600">الإجمالي الكلي</p>
                            <p className="mt-1 text-2xl font-extrabold text-brand-700 tabular-nums">
                                {formatEgp(preview.totalAmount)}
                            </p>
                        </Card>
                        <Card>
                            <p className="text-xs font-semibold text-ink-600">عدد الإيصالات</p>
                            <p className="mt-1 text-2xl font-extrabold text-ink-900 tabular-nums">
                                {preview.paymentsCount}
                            </p>
                        </Card>
                    </div>

                    <Card padding="p-0">
                        <Table>
                            <thead>
                                <tr>
                                    <th>وسيلة الدفع</th>
                                    <th>عدد الإيصالات</th>
                                    <th>الإجمالي</th>
                                </tr>
                            </thead>
                            <tbody>
                                {Object.entries(METHOD_LABELS).map(([method, label]) => {
                                    const row = preview.breakdown?.[method] || {
                                        count: 0,
                                        amount: '0.00',
                                    };
                                    return (
                                        <tr key={method}>
                                            <td className="font-semibold">{label}</td>
                                            <td className="tabular-nums">{row.count}</td>
                                            <td className="font-bold tabular-nums">
                                                {formatEgp(row.amount)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </Table>
                    </Card>
                </>
            )}

            <div className="space-y-2 pt-2">
                <h2 className="text-base font-bold text-ink-900">سجل اليوميات السابقة</h2>
                {closings.length === 0 ? (
                    <EmptyState icon={Calculator} title="لا توجد يوميات مقفولة بعد" />
                ) : (
                    <Card padding="p-0">
                        <Table>
                            <thead>
                                <tr>
                                    <th>التاريخ</th>
                                    <th>الفرع</th>
                                    <th>المسؤول</th>
                                    <th>النقدي</th>
                                    <th>الرقمي</th>
                                    <th>الإجمالي</th>
                                    <th>الحالة</th>
                                    <th>إجراءات</th>
                                </tr>
                            </thead>
                            <tbody>
                                {closings.map((c) => (
                                    <tr key={c.id}>
                                        <td className="whitespace-nowrap">
                                            {formatDateCairo(c.closingDate)}
                                        </td>
                                        <td>{c.branch?.name || '—'}</td>
                                        <td>{c.secretary?.name || '—'}</td>
                                        <td className="tabular-nums">{formatEgp(c.totalCash)}</td>
                                        <td className="tabular-nums">
                                            {formatEgp(c.totalDigital)}
                                        </td>
                                        <td className="font-bold tabular-nums">
                                            {formatEgp(c.totalAmount)}
                                        </td>
                                        <td>
                                            <Badge variant="paid">مقفولة</Badge>
                                        </td>
                                        <td>
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => printDailyClosingReport(c)}
                                            >
                                                <Printer className="h-3.5 w-3.5" /> طباعة
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </Table>
                    </Card>
                )}
            </div>

            <Modal
                open={confirmOpen}
                onClose={() => setConfirmOpen(false)}
                title="تأكيد وقفل اليومية"
            >
                <form onSubmit={handleConfirmClosing} className="space-y-4">
                    <p className="text-sm text-ink-700">
                        سيتم قفل يومية تاريخ <strong>{formatDateCairo(`${date}T12:00:00Z`)}</strong>{' '}
                        بإجمالي <strong>{formatEgp(preview?.totalAmount)}</strong>. لا يمكن تعديل أو
                        إعادة قفل اليومية بعد التأكيد.
                    </p>
                    <Input
                        label="ملاحظات (اختياري)"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                    />
                    <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={closingSaving}>
                            {closingSaving ? 'جاري القفل...' : 'تأكيد القفل'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
