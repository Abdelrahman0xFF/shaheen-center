import { useEffect, useState } from 'react';
import { Printer, Search, X } from 'lucide-react';
import { createPayment, listCoursesLookup, listStudentsLookup } from '../api/finance';
import { useSafeSubmit } from '../hooks/useSafeSubmit';
import { formatDateCairo, formatEgp } from '../utils/formatters';
import { printPaymentReceipt } from '../utils/printTemplates';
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

    const [studentSearch, setStudentSearch] = useState('');
    const [students, setStudents] = useState([]);
    const [selectedStudent, setSelectedStudent] = useState(null);

    const [courseSearch, setCourseSearch] = useState('');
    const [courses, setCourses] = useState([]);
    const [selectedCourse, setSelectedCourse] = useState(null);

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
        setStudentSearch('');
        setSelectedStudent(null);
        setCourseSearch('');
        setSelectedCourse(null);
        setFormError('');
        setReceipt(null);
    }, [open, studentId, courseId, defaultAmount]);

    useEffect(() => {
        if (!open || studentId || selectedStudent) return undefined;
        const q = studentSearch.trim();
        if (!q) {
            setStudents([]);
            return undefined;
        }
        let cancelled = false;
        const timer = setTimeout(() => {
            listStudentsLookup({ search: q, limit: 8 })
                .then((res) => {
                    if (!cancelled) setStudents(res.data || []);
                })
                .catch(() => {
                    if (!cancelled) setStudents([]);
                });
        }, 200);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [open, studentId, selectedStudent, studentSearch]);

    useEffect(() => {
        if (!open || courseId || selectedCourse) return undefined;
        const q = courseSearch.trim();
        if (!q) {
            setCourses([]);
            return undefined;
        }
        let cancelled = false;
        const timer = setTimeout(() => {
            listCoursesLookup({ search: q, limit: 8 })
                .then((res) => {
                    if (!cancelled) setCourses(res.data || []);
                })
                .catch(() => {
                    if (!cancelled) setCourses([]);
                });
        }, 200);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [open, courseId, selectedCourse, courseSearch]);

    function handleSelectStudent(student) {
        setSelectedStudent(student);
        setForm((prev) => ({ ...prev, studentId: student.id }));
    }

    function handleClearStudent() {
        setSelectedStudent(null);
        setStudentSearch('');
        setForm((prev) => ({ ...prev, studentId: '' }));
    }

    function handleSelectCourse(course) {
        setSelectedCourse(course);
        setForm((prev) => ({
            ...prev,
            courseId: course.id,
            amount: prev.amount || (course.fee ? String(course.fee) : ''),
        }));
    }

    function handleClearCourse() {
        setSelectedCourse(null);
        setCourseSearch('');
        setForm((prev) => ({ ...prev, courseId: '' }));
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
                    <div className="print-area print-thermal-80mm rounded-xl border border-surface-border bg-surface-bg p-4 text-sm space-y-2">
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
                    <div className="no-print flex flex-wrap justify-end gap-2">
                        <Button
                            variant="secondary"
                            onClick={() => printPaymentReceipt(receipt, { format: 'thermal' })}
                        >
                            <Printer className="h-4 w-4" /> طباعة حرارية (80mm)
                        </Button>
                        <Button
                            variant="secondary"
                            onClick={() => printPaymentReceipt(receipt, { format: 'a4' })}
                        >
                            <Printer className="h-4 w-4" /> طباعة A4
                        </Button>
                        <Button onClick={onClose}>تم</Button>
                    </div>
                </div>
            ) : (
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                    {!studentId && (
                        <div className="space-y-1.5">
                            <label className="block text-sm font-semibold text-ink-700">
                                الطالب
                            </label>
                            {selectedStudent ? (
                                <div className="flex items-center justify-between rounded-lg border border-brand-500 bg-brand-50 px-3.5 py-2.5 text-sm">
                                    <div>
                                        <span className="font-bold text-brand-800">
                                            {selectedStudent.name}
                                        </span>
                                        <span className="ms-2 text-xs text-ink-600 tabular-nums">
                                            {selectedStudent.phone}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleClearStudent}
                                        aria-label="تغيير الطالب"
                                        className="rounded-md p-1 text-ink-600 hover:bg-surface-card hover:text-ink-900 cursor-pointer"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>
                            ) : (
                                <div className="relative">
                                    <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                                    <input
                                        type="text"
                                        value={studentSearch}
                                        onChange={(e) => setStudentSearch(e.target.value)}
                                        placeholder="ابحث بالاسم أو رقم الموبايل أو الكود..."
                                        aria-label="بحث عن الطالب"
                                        className="w-full min-h-[44px] rounded-lg border border-surface-border bg-surface-card ps-10 pe-3.5 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                                    />
                                    {studentSearch.trim() !== '' && (
                                        <div className="absolute z-20 mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-surface-border bg-surface-card shadow-lg divide-y divide-surface-border">
                                            {students.length === 0 ? (
                                                <p className="px-3 py-2 text-xs text-ink-600">
                                                    لا يوجد طلاب مطابقون للبحث
                                                </p>
                                            ) : (
                                                students.map((s) => (
                                                    <button
                                                        key={s.id}
                                                        type="button"
                                                        onClick={() => handleSelectStudent(s)}
                                                        className="flex w-full items-center justify-between px-3 py-2 text-start text-sm hover:bg-brand-50 transition cursor-pointer"
                                                    >
                                                        <span className="font-semibold text-ink-900">
                                                            {s.name}
                                                        </span>
                                                        <span
                                                            className="text-xs text-ink-600 tabular-nums"
                                                            dir="ltr"
                                                        >
                                                            {s.phone}
                                                        </span>
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {!courseId && (
                        <div className="space-y-1.5">
                            <label className="block text-sm font-semibold text-ink-700">
                                الكورس
                            </label>
                            {selectedCourse ? (
                                <div className="flex items-center justify-between rounded-lg border border-brand-500 bg-brand-50 px-3.5 py-2.5 text-sm">
                                    <div>
                                        <span className="font-bold text-brand-800">
                                            {selectedCourse.subject}
                                        </span>
                                        <span className="ms-2 text-xs font-semibold text-ink-700 tabular-nums">
                                            {formatEgp(selectedCourse.fee)}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleClearCourse}
                                        aria-label="تغيير الكورس"
                                        className="rounded-md p-1 text-ink-600 hover:bg-surface-card hover:text-ink-900 cursor-pointer"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>
                            ) : (
                                <div className="relative">
                                    <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                                    <input
                                        type="text"
                                        value={courseSearch}
                                        onChange={(e) => setCourseSearch(e.target.value)}
                                        placeholder="ابحث باسم الكورس أو الكود..."
                                        aria-label="بحث عن الكورس"
                                        className="w-full min-h-[44px] rounded-lg border border-surface-border bg-surface-card ps-10 pe-3.5 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                                    />
                                    {courseSearch.trim() !== '' && (
                                        <div className="absolute z-20 mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-surface-border bg-surface-card shadow-lg divide-y divide-surface-border">
                                            {courses.length === 0 ? (
                                                <p className="px-3 py-2 text-xs text-ink-600">
                                                    لا توجد كورسات مطابقة للبحث
                                                </p>
                                            ) : (
                                                courses.map((c) => (
                                                    <button
                                                        key={c.id}
                                                        type="button"
                                                        onClick={() => handleSelectCourse(c)}
                                                        className="flex w-full items-center justify-between px-3 py-2 text-start text-sm hover:bg-brand-50 transition cursor-pointer"
                                                    >
                                                        <span className="font-semibold text-ink-900">
                                                            {c.subject}
                                                        </span>
                                                        <span className="text-xs font-bold text-brand-700 tabular-nums">
                                                            {formatEgp(c.fee)}
                                                        </span>
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
