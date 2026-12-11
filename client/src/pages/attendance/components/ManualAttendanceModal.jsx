import { useEffect, useState } from 'react';
import { Search, UserCheck } from 'lucide-react';
import { markManualAttendance, searchStudentsForAttendance } from '../../../api/attendance';
import { Button, Input, Modal } from '../../../components/ui';
import { useSafeSubmit } from '../../../hooks/useSafeSubmit';
import { safeSubmissionMessage } from '../../../utils/submission';
import { formatAcademicYear } from '../attendanceLabels';

/**
 * Manual attendance fallback for students who forgot their QR card.
 * The reason is mandatory and mirrors the backend contract (1–500 chars).
 */
export function ManualAttendanceModal({ open, onClose, session, onSuccess }) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState('');
    const [selectedStudent, setSelectedStudent] = useState(null);
    const [reason, setReason] = useState('');
    const [formError, setFormError] = useState('');
    const { submitting, submit } = useSafeSubmit();

    useEffect(() => {
        if (!open) return;

        setQuery('');
        setResults([]);
        setSearching(false);
        setSearchError('');
        setSelectedStudent(null);
        setReason('');
        setFormError('');
    }, [open]);

    async function handleSearch(event) {
        event.preventDefault();
        const term = query.trim();

        if (term.length < 2) {
            setSearchError('اكتب حرفين على الأقل للبحث');
            setResults([]);
            return;
        }

        setSearching(true);
        setSearchError('');

        try {
            const response = await searchStudentsForAttendance({ search: term, limit: 8 });
            const students = response?.data || [];
            setResults(students);
            if (students.length === 0) {
                setSearchError('لا يوجد طالب مطابق');
            }
        } catch (error) {
            setResults([]);
            setSearchError(safeSubmissionMessage(error, 'تعذر البحث عن الطلاب'));
        } finally {
            setSearching(false);
        }
    }

    async function handleSubmit(event) {
        event.preventDefault();
        setFormError('');

        if (!session?.id) {
            setFormError('اختر حصة أولاً');
            return;
        }
        if (!selectedStudent) {
            setFormError('اختر الطالب أولاً');
            return;
        }

        const trimmedReason = reason.trim();
        if (!trimmedReason) {
            setFormError('سبب التحضير اليدوي مطلوب');
            return;
        }
        if (trimmedReason.length > 500) {
            setFormError('السبب يجب ألا يتجاوز 500 حرف');
            return;
        }

        let payload = null;
        const result = await submit(async () => {
            const response = await markManualAttendance({
                sessionId: session.id,
                studentId: selectedStudent.id,
                reason: trimmedReason,
            });
            payload = response?.data || null;
        });

        if (!result.submitted) return;
        if (result.error) {
            setFormError(safeSubmissionMessage(result.error, 'تعذر تسجيل الحضور اليدوي'));
            return;
        }

        onSuccess?.(payload);
        onClose?.();
    }

    const closeModal = submitting ? () => {} : onClose;

    return (
        <Modal
            open={open}
            onClose={closeModal}
            title="تحضير يدوي"
            subtitle={
                session
                    ? `${session.group?.name || ''} — ${session.course?.subject || ''}`
                    : 'اختر حصة أولاً'
            }
            maxWidth="max-w-xl"
        >
            <div className="space-y-5">
                <form onSubmit={handleSearch} className="space-y-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="min-w-0 flex-1">
                            <Input
                                label="بحث بالاسم أو رقم الهاتف"
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder="اكتب اسم الطالب أو رقم هاتفه"
                                disabled={searching || submitting}
                                autoComplete="off"
                            />
                        </div>
                        <Button
                            type="submit"
                            variant="secondary"
                            disabled={searching || submitting}
                        >
                            <Search className="h-4 w-4" aria-hidden="true" />
                            {searching ? 'جارٍ البحث...' : 'بحث'}
                        </Button>
                    </div>
                </form>

                {searchError && (
                    <p role="alert" className="text-sm font-medium text-status-due">
                        {searchError}
                    </p>
                )}

                {results.length > 0 && (
                    <div
                        role="listbox"
                        aria-label="نتائج البحث عن الطلاب"
                        className="max-h-60 space-y-2 overflow-y-auto"
                    >
                        {results.map((student) => {
                            const isSelected = selectedStudent?.id === student.id;
                            return (
                                <button
                                    key={student.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onClick={() => setSelectedStudent(student)}
                                    disabled={submitting}
                                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-start transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                                        isSelected
                                            ? 'border-brand-500 bg-brand-50'
                                            : 'border-surface-border bg-surface-card hover:bg-surface-muted'
                                    }`}
                                >
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm font-semibold text-ink-900">
                                            {student.name}
                                        </span>
                                        <span className="block text-xs text-ink-600">
                                            {[
                                                formatAcademicYear(student.academicYear),
                                                student.branch?.name,
                                            ]
                                                .filter(Boolean)
                                                .join(' — ')}
                                        </span>
                                    </span>
                                    {isSelected && (
                                        <UserCheck
                                            className="h-4 w-4 shrink-0 text-brand-600"
                                            aria-hidden="true"
                                        />
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    {selectedStudent && (
                        <div className="rounded-lg bg-brand-50 px-3.5 py-2.5 text-sm text-brand-800">
                            الطالب المختار: <strong>{selectedStudent.name}</strong>
                        </div>
                    )}

                    <div className="space-y-1.5">
                        <label
                            htmlFor="manual-attendance-reason"
                            className="block text-sm font-semibold text-ink-700"
                        >
                            سبب التحضير اليدوي{' '}
                            <span className="text-status-due" aria-hidden="true">
                                *
                            </span>
                        </label>
                        <textarea
                            id="manual-attendance-reason"
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                            placeholder="مثال: الطالب نسي كارت الحضور"
                            rows={3}
                            maxLength={500}
                            aria-required="true"
                            disabled={submitting}
                            className="w-full rounded-lg border border-surface-border bg-surface-card px-3.5 py-2 text-sm text-ink-900 placeholder:text-ink-400 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                        />
                        <p className="text-xs text-ink-600">{reason.trim().length} / 500</p>
                    </div>

                    {formError && (
                        <p role="alert" className="text-sm font-medium text-status-due">
                            {formError}
                        </p>
                    )}

                    <div className="flex justify-end gap-3 border-t border-surface-border pt-4">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={onClose}
                            disabled={submitting}
                        >
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={submitting}>
                            {submitting ? 'جارٍ تسجيل الحضور...' : 'تسجيل الحضور اليدوي'}
                        </Button>
                    </div>
                </form>
            </div>
        </Modal>
    );
}
