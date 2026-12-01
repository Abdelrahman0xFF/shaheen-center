import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { createPayment, listCoursesLookup, listStudentsLookup } from '../api/finance';
import { useSafeSubmit } from '../hooks/useSafeSubmit';
import { formatDateCairo, formatEgp } from '../utils/formatters';
import { failedSubmissionMessage } from '../utils/submission';
import { Button, Input, Modal, Select } from './ui';

const MANUAL_METHODS = [
    { value: 'CASH', label: 'نقدي' },
    { value: 'VODAFONE_CASH', label: 'فودافون كاش' },
    { value: 'INSTAPAY', label: 'إنستاباي' },
    { value: 'CARD', label: 'بطاقة بنكية' },
    { value: 'OTHER', label: 'أخرى' },
];

/**
 * Shared component owned by Member 5 (3ATEF), imported by Member 4 (ReceptionPage)
 * and Member 3 (StudentProfilePage) for instant in-center fee collection (FR-REC-03, FR-PAY-01).
 */
export function QuickPaymentModal({
    open,
    onClose,
    studentId = '',
    courseId = '',
    defaultAmount = '',
    onSuccess,
}) {
    const [form, setForm] = useState({
        studentId: studentId || '',
        courseId: courseId || '',
        amount: defaultAmount ? String(defaultAmount) : '',
        method: 'CASH',
        periodStart: '',
        periodEnd: '',
        sessionsCount: '',
        notes: '',
    });
    const [students, setStudents] = useState([]);
    const [courses, setCourses] = useState([]);
    const [formError, setFormError] = useState('');
    const [receipt, setReceipt] = useState(null);
    const { submitting, submit: submitPayment } = useSafeSubmit();

    useEffect(() => {
        if (!open) return;
        setForm({
            studentId: studentId || '',
            courseId: courseId || '',
            amount: defaultAmount ? String(defaultAmount) : '',
            method: 'CASH',
            periodStart: '',
            periodEnd: '',
            sessionsCount: '',
            notes: '',
        });
        setFormError('');
        setReceipt(null);

        if (!studentId) {
            listStudentsLookup({ limit: 50 })
                .then((res) => setStudents(res.data || []))
                .catch(() => setStudents([]));
        }
        if (!courseId) {
            listCoursesLookup({ limit: 50 })
                .then((res) => setCourses(res.data || []))
                .catch(() => setCourses([]));
        }
    }, [open, studentId, courseId, defaultAmount]);

    function handleCourseChange(nextCourseId) {
        const matched = courses.find((c) => c.id === nextCourseId);
        setForm((prev) => ({
            ...prev,
            courseId: nextCourseId,
            amount: prev.amount || (matched?.fee ? String(matched.fee) : ''),
        }));
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (submitting) return;
        setFormError('');

        if (!form.studentId.trim()) {
            setFormError('يرجى تحديد الطالب');
            return;
        }
        if (!form.courseId.trim()) {
            setFormError('يرجى تحديد الكورس');
            return;
        }
        const numericAmount = Number(form.amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            setFormError('أدخل مبلغاً صحيحاً أكبر من صفر');
            return;
        }

        const payload = {
            studentId: form.studentId.trim(),
            courseId: form.courseId.trim(),
            amount: numericAmount,
            method: form.method,
            periodStart: form.periodStart || null,
            periodEnd: form.periodEnd || null,
            sessionsCount: form.sessionsCount ? Number(form.sessionsCount) : null,
            notes: form.notes.trim() || null,
        };

        let response;
        const result = await submitPayment(async () => {
            response = await createPayment(payload);
        });

        if (!result.submitted) return;
        if (result.error) {
            setFormError(failedSubmissionMessage(result.error, 'تعذر تسجيل عملية الدفع'));
            return;
        }

        const data = response?.data;
        setReceipt(data);
        onSuccess?.(data);
    }

    return (
        <Modal
            open={open}
            onClose={onClose}
            title={receipt ? 'تم تسجيل الدفعة بنجاح' : 'تحصيل اشتراك سريع'}
            maxWidth="max-w-xl"
        >
            {receipt ? (
                <div className="space-y-4">
                    <div className="print-thermal-80mm rounded-xl border border-surface-border bg-surface-bg p-4 text-sm space-y-2">
                        <div className="flex items-center justify-between border-b border-surface-border pb-2">
                            <span className="font-bold text-ink-900">إيصال سداد اشتراك</span>
                            <span className="font-mono text-xs font-bold text-brand-700" dir="ltr">
                                {receipt.receiptNo}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-ink-600">الطالب:</span>
                            <span className="font-semibold">{receipt.student?.name || '—'}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-ink-600">الكورس:</span>
                            <span className="font-semibold">{receipt.course?.subject || '—'}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-ink-600">المبلغ:</span>
                            <span className="font-bold text-status-paid-text tabular-nums">
                                {formatEgp(receipt.amount)}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-ink-600">التاريخ:</span>
                            <span>{formatDateCairo(receipt.paidAt)}</span>
                        </div>
                    </div>
                    <div className="no-print flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => window.print()}>
                            <Printer className="h-4 w-4" /> طباعة الإيصال
                        </Button>
                        <Button onClick={onClose}>تم</Button>
                    </div>
                </div>
            ) : (
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {!studentId &&
                            (students.length > 0 ? (
                                <Select
                                    label="الطالب"
                                    value={form.studentId}
                                    onChange={(e) =>
                                        setForm({ ...form, studentId: e.target.value })
                                    }
                                    placeholder="اختر الطالب"
                                    options={students.map((s) => ({ value: s.id, label: s.name }))}
                                />
                            ) : (
                                <Input
                                    label="معرف الطالب"
                                    value={form.studentId}
                                    onChange={(e) =>
                                        setForm({ ...form, studentId: e.target.value })
                                    }
                                    dir="ltr"
                                />
                            ))}

                        {!courseId &&
                            (courses.length > 0 ? (
                                <Select
                                    label="الكورس"
                                    value={form.courseId}
                                    onChange={(e) => handleCourseChange(e.target.value)}
                                    placeholder="اختر الكورس"
                                    options={courses.map((c) => ({
                                        value: c.id,
                                        label: `${c.subject} (${formatEgp(c.fee)})`,
                                    }))}
                                />
                            ) : (
                                <Input
                                    label="معرف الكورس"
                                    value={form.courseId}
                                    onChange={(e) => setForm({ ...form, courseId: e.target.value })}
                                    dir="ltr"
                                />
                            ))}

                        <Input
                            label="المبلغ (ج.م)"
                            type="number"
                            step="0.01"
                            min="1"
                            value={form.amount}
                            onChange={(e) => setForm({ ...form, amount: e.target.value })}
                            required
                        />

                        <Select
                            label="وسيلة الدفع"
                            value={form.method}
                            onChange={(e) => setForm({ ...form, method: e.target.value })}
                            options={MANUAL_METHODS}
                        />

                        <Input
                            label="بداية الاشتراك (اختياري)"
                            type="date"
                            value={form.periodStart}
                            onChange={(e) => setForm({ ...form, periodStart: e.target.value })}
                        />
                        <Input
                            label="نهاية الاشتراك (اختياري)"
                            type="date"
                            value={form.periodEnd}
                            onChange={(e) => setForm({ ...form, periodEnd: e.target.value })}
                        />
                    </div>

                    <Input
                        label="ملاحظات (اختياري)"
                        value={form.notes}
                        onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    />

                    {formError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-status-due/25 bg-status-due-bg px-3.5 py-2.5 text-sm font-medium text-status-due-text"
                        >
                            {formError}
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                        <Button variant="secondary" onClick={onClose}>
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={submitting}>
                            {submitting ? 'جاري التنفيذ...' : 'حفظ وإصدار الإيصال'}
                        </Button>
                    </div>
                </form>
            )}
        </Modal>
    );
}
