import { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Pencil } from 'lucide-react';
import { listNotifications, listTemplates, updateTemplate } from '../../api/finance';
import {
    Badge,
    Button,
    Card,
    EmptyState,
    Input,
    LoadingState,
    Modal,
    PageHeader,
    Select,
    Table,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useSafeSubmit } from '../../hooks/useSafeSubmit';
import { formatDateCairo, formatTimeCairo } from '../../utils/formatters';
import { failedSubmissionMessage } from '../../utils/submission';

const TYPE_LABELS = {
    ARRIVAL: 'حضور',
    ABSENCE: 'غياب',
    PAYMENT_RECEIPT: 'إيصال سداد',
    SESSION_CHANGE: 'تعديل حصة',
    ANNOUNCEMENT: 'إعلان',
};

const STATUS_BADGE = {
    SENT: { variant: 'paid', label: 'مرسل' },
    SENT_MOCK: { variant: 'info', label: 'مرسل (تجريبي)' },
    QUEUED: { variant: 'late', label: 'في الانتظار' },
    FAILED: { variant: 'due', label: 'فشل' },
};

export function MessagesPage() {
    const { user } = useAuth();
    const isAdmin = user?.role === 'ADMIN';

    const [tab, setTab] = useState('log');
    const [items, setItems] = useState([]);
    const [meta, setMeta] = useState({ page: 1, totalPages: 1 });
    const [templates, setTemplates] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    const [filters, setFilters] = useState({ search: '', type: '', status: '' });
    const [page, setPage] = useState(1);

    const [editingTpl, setEditingTpl] = useState(null);
    const [tplForm, setTplForm] = useState({ title: '', body: '', isActive: true });
    const [tplError, setTplError] = useState('');
    const { submitting: tplSaving, submit: submitTpl } = useSafeSubmit();

    const loadLog = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const params = { page, limit: 20 };
            if (filters.search.trim()) params.search = filters.search.trim();
            if (filters.type) params.type = filters.type;
            if (filters.status) params.status = filters.status;
            const res = await listNotifications(params);
            setItems(res.data || []);
            setMeta(res.meta || { page: 1, totalPages: 1 });
        } catch (err) {
            setError(err?.response?.data?.error?.message || 'تعذر تحميل سجل الرسائل');
        } finally {
            setLoading(false);
        }
    }, [page, filters]);

    const loadTemplates = useCallback(async () => {
        if (!isAdmin) return;
        setLoading(true);
        setError('');
        try {
            const res = await listTemplates();
            setTemplates(res.data || []);
        } catch (err) {
            setError(err?.response?.data?.error?.message || 'تعذر تحميل قوالب الرسائل');
        } finally {
            setLoading(false);
        }
    }, [isAdmin]);

    useEffect(() => {
        if (tab === 'log') loadLog();
        else loadTemplates();
    }, [tab, loadLog, loadTemplates]);

    async function saveTemplate(e) {
        e.preventDefault();
        if (tplSaving || !editingTpl) return;
        setTplError('');
        setNotice('');

        if (!tplForm.body.trim()) {
            setTplError('نص القالب مطلوب');
            return;
        }

        const res = await submitTpl(() =>
            updateTemplate(editingTpl.id, {
                title: tplForm.title.trim(),
                body: tplForm.body.trim(),
                isActive: tplForm.isActive,
            }),
        );
        if (!res.submitted) return;
        if (res.error) {
            setTplError(failedSubmissionMessage(res.error, 'تعذر حفظ القالب'));
            return;
        }

        setEditingTpl(null);
        setNotice('تم تحديث القالب بنجاح');
        await loadTemplates();
    }

    return (
        <div className="space-y-4">
            <PageHeader
                title="سجل الرسائل والقوالب"
                subtitle="متابعة إشعارات الحضور والغياب وإيصالات السداد وتخصيص القوالب العربية"
            />

            <div className="flex flex-wrap gap-2" role="tablist">
                <Button
                    size="sm"
                    role="tab"
                    aria-selected={tab === 'log'}
                    variant={tab === 'log' ? 'primary' : 'secondary'}
                    onClick={() => setTab('log')}
                >
                    سجل الرسائل
                </Button>
                {isAdmin && (
                    <Button
                        size="sm"
                        role="tab"
                        aria-selected={tab === 'templates'}
                        variant={tab === 'templates' ? 'primary' : 'secondary'}
                        onClick={() => setTab('templates')}
                    >
                        قوالب الرسائل العربية
                    </Button>
                )}
            </div>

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

            {tab === 'log' ? (
                <>
                    <Card padding="p-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <Input
                                label="بحث"
                                value={filters.search}
                                onChange={(e) => {
                                    setFilters({ ...filters, search: e.target.value });
                                    setPage(1);
                                }}
                                placeholder="اسم الطالب أو رقم الهاتف"
                            />
                            <Select
                                label="النوع"
                                value={filters.type}
                                onChange={(e) => {
                                    setFilters({ ...filters, type: e.target.value });
                                    setPage(1);
                                }}
                                options={[
                                    { value: '', label: 'الكل' },
                                    ...Object.entries(TYPE_LABELS).map(([value, label]) => ({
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
                                    { value: 'SENT', label: 'مرسل' },
                                    { value: 'SENT_MOCK', label: 'مرسل (تجريبي)' },
                                    { value: 'QUEUED', label: 'في الانتظار' },
                                    { value: 'FAILED', label: 'فشل' },
                                ]}
                            />
                        </div>
                    </Card>

                    {loading ? (
                        <LoadingState />
                    ) : items.length === 0 ? (
                        <EmptyState icon={MessageSquare} title="لا توجد رسائل" />
                    ) : (
                        <Card padding="p-0">
                            <Table>
                                <thead>
                                    <tr>
                                        <th>الطالب</th>
                                        <th>الهاتف</th>
                                        <th>النوع</th>
                                        <th>الحالة</th>
                                        <th>نص الرسالة</th>
                                        <th>التاريخ</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {items.map((n) => {
                                        const st = STATUS_BADGE[n.status] || STATUS_BADGE.QUEUED;
                                        return (
                                            <tr key={n.id}>
                                                <td className="font-semibold">
                                                    {n.student?.name || '—'}
                                                </td>
                                                <td dir="ltr" className="tabular-nums">
                                                    {n.recipientPhone}
                                                </td>
                                                <td>{TYPE_LABELS[n.type] || n.type}</td>
                                                <td>
                                                    <Badge variant={st.variant}>{st.label}</Badge>
                                                </td>
                                                <td className="max-w-md text-xs text-ink-700">
                                                    {n.messageBody}
                                                </td>
                                                <td className="whitespace-nowrap tabular-nums text-xs text-ink-600">
                                                    {formatDateCairo(n.createdAt)}{' '}
                                                    {formatTimeCairo(n.createdAt)}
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
                </>
            ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {templates.map((tpl) => (
                        <Card key={tpl.id} className="space-y-3">
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    <h3 className="font-bold text-ink-900">{tpl.title}</h3>
                                    <p className="font-mono text-xs text-ink-600" dir="ltr">
                                        {tpl.code}
                                    </p>
                                </div>
                                <Badge variant={tpl.isActive ? 'paid' : 'neutral'}>
                                    {tpl.isActive ? 'مفعل' : 'معطل'}
                                </Badge>
                            </div>
                            <p className="rounded-lg bg-surface-bg p-3 text-sm text-ink-700">
                                {tpl.body}
                            </p>
                            <div className="flex justify-end">
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                        setEditingTpl(tpl);
                                        setTplForm({
                                            title: tpl.title,
                                            body: tpl.body,
                                            isActive: tpl.isActive,
                                        });
                                        setTplError('');
                                    }}
                                >
                                    <Pencil className="h-3.5 w-3.5" /> تعديل القالب
                                </Button>
                            </div>
                        </Card>
                    ))}
                </div>
            )}

            <Modal
                open={editingTpl !== null}
                onClose={() => setEditingTpl(null)}
                title="تعديل قالب الرسالة"
            >
                <form onSubmit={saveTemplate} className="space-y-4">
                    <Input
                        label="عنوان القالب"
                        value={tplForm.title}
                        onChange={(e) => setTplForm({ ...tplForm, title: e.target.value })}
                    />
                    <div className="space-y-1.5">
                        <label
                            htmlFor="tpl-body"
                            className="block text-sm font-semibold text-ink-700"
                        >
                            نص الرسالة
                        </label>
                        <textarea
                            id="tpl-body"
                            rows={4}
                            value={tplForm.body}
                            onChange={(e) => setTplForm({ ...tplForm, body: e.target.value })}
                            className="w-full rounded-lg border border-surface-border bg-surface-card p-3 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                        />
                        <p className="text-xs text-ink-600" dir="ltr">
                            {'{{studentName}}, {{courseName}}, {{amount}}, {{receiptNo}}, {{time}}'}
                        </p>
                    </div>
                    <label className="flex items-center gap-2 text-sm font-medium">
                        <input
                            type="checkbox"
                            checked={tplForm.isActive}
                            onChange={(e) => setTplForm({ ...tplForm, isActive: e.target.checked })}
                            className="accent-brand-600"
                        />
                        تفعيل القالب
                    </label>
                    {tplError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-status-due/25 bg-status-due-bg px-3.5 py-2.5 text-sm font-medium text-status-due-text"
                        >
                            {tplError}
                        </div>
                    )}
                    <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => setEditingTpl(null)}>
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={tplSaving}>
                            {tplSaving ? 'جاري الحفظ...' : 'حفظ'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
