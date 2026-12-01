import { useEffect, useState } from 'react';
import api from '../../../api/client';
import { Button, Input, Modal, Select } from '../../../components/ui';

const ACADEMIC_YEARS = [
    { value: '1_PREP', label: 'الأول الإعدادي' },
    { value: '2_PREP', label: 'الثاني الإعدادي' },
    { value: '3_PREP', label: 'الثالث الإعدادي' },
    { value: '1_SEC', label: 'الأول الثانوي' },
    { value: '2_SEC', label: 'الثاني الثانوي' },
    { value: '3_SEC', label: 'الثالث الثانوي' },
];

function isValidEgyptianMobile(value) {
    const cleaned = String(value || '')
        .trim()
        .replace(/[\s\-()]/g, '');
    return /^(?:\+?20|0020)?0?1[0125]\d{8}$/.test(cleaned);
}

export function StudentFormModal({
    isOpen,
    onClose,
    onSuccess,
    branches = [],
    initialStudent = null,
}) {
    const isEdit = Boolean(initialStudent);
    const [form, setForm] = useState({
        branchId: '',
        name: '',
        phone: '',
        parentPhone: '',
        parentName: '',
        academicYear: '3_SEC',
        nationalId: '',
    });
    const [errors, setErrors] = useState({});
    const [submitting, setSubmitting] = useState(false);
    const [apiError, setApiError] = useState('');

    useEffect(() => {
        if (isOpen) {
            setForm({
                branchId: initialStudent?.branchId || branches[0]?.id || '',
                name: initialStudent?.name || '',
                phone: initialStudent?.phone || '',
                parentPhone: initialStudent?.parentPhone || '',
                parentName: initialStudent?.parent?.name || '',
                academicYear: initialStudent?.academicYear || '3_SEC',
                nationalId: initialStudent?.nationalId || '',
            });
            setErrors({});
            setApiError('');
        }
    }, [isOpen, initialStudent, branches]);

    function validateForm() {
        const nextErrors = {};
        if (!isEdit && !form.branchId) {
            nextErrors.branchId = 'الفرع مطلوب';
        }
        if (!form.name.trim() || form.name.trim().length < 2) {
            nextErrors.name = 'اسم الطالب مطلوب (حرفين على الأقل)';
        }
        if (!isValidEgyptianMobile(form.phone)) {
            nextErrors.phone = 'رقم موبايل مصري غير صحيح (مثال: 01012345678)';
        }
        if (!isValidEgyptianMobile(form.parentPhone)) {
            nextErrors.parentPhone = 'رقم موبايل ولي الأمر غير صحيح';
        }
        if (form.nationalId.trim() && !/^\d{14}$/.test(form.nationalId.trim())) {
            nextErrors.nationalId = 'الرقم القومي يجب أن يتكون من 14 رقماً';
        }
        setErrors(nextErrors);
        return Object.keys(nextErrors).length === 0;
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (!validateForm()) return;

        setSubmitting(true);
        setApiError('');
        try {
            const payload = {
                name: form.name.trim(),
                phone: form.phone.trim(),
                parentPhone: form.parentPhone.trim(),
                parentName: form.parentName.trim() || undefined,
                academicYear: form.academicYear,
                ...(form.nationalId.trim() ? { nationalId: form.nationalId.trim() } : {}),
            };

            if (isEdit) {
                await api.patch(`/students/${initialStudent.id}`, payload);
            } else {
                await api.post('/students', { ...payload, branchId: form.branchId });
            }
            onSuccess?.();
            onClose();
        } catch (err) {
            setApiError(err.response?.data?.error?.message || 'حدث خطأ أثناء الحفظ');
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <Modal
            open={isOpen}
            onClose={onClose}
            title={isEdit ? 'تعديل بيانات الطالب' : 'تسجيل طالب جديد'}
            maxWidth="max-w-2xl"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                {apiError && (
                    <div className="rounded-xl bg-status-due-bg p-3 text-sm text-status-due-text">
                        {apiError}
                    </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {!isEdit && (
                        <Select
                            label="الفرع"
                            value={form.branchId}
                            onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                            error={errors.branchId}
                            options={branches.map((b) => ({ value: b.id, label: b.name }))}
                            required
                        />
                    )}
                    <Select
                        label="السنة الدراسية"
                        value={form.academicYear}
                        onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
                        options={ACADEMIC_YEARS}
                        required
                    />
                    <Input
                        label="اسم الطالب"
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        error={errors.name}
                        placeholder="الاسم رباعي"
                        required
                    />
                    <Input
                        label="موبايل الطالب"
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        error={errors.phone}
                        placeholder="01012345678"
                        dir="ltr"
                        required
                    />
                    <Input
                        label="موبايل ولي الأمر"
                        value={form.parentPhone}
                        onChange={(e) => setForm({ ...form, parentPhone: e.target.value })}
                        error={errors.parentPhone}
                        placeholder="01012345678"
                        dir="ltr"
                        required
                    />
                    <Input
                        label="اسم ولي الأمر (اختياري)"
                        value={form.parentName}
                        onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                        placeholder="اسم ولي الأمر"
                    />
                    <div className="sm:col-span-2">
                        <Input
                            label="الرقم القومي (14 رقم - اختياري)"
                            value={form.nationalId}
                            onChange={(e) => setForm({ ...form, nationalId: e.target.value })}
                            error={errors.nationalId}
                            placeholder="يُشفر تلقائياً ولا يظهر لغير مدير النظام"
                            dir="ltr"
                            maxLength={14}
                        />
                    </div>
                </div>

                <div className="flex justify-end gap-3 border-t border-surface-border pt-4">
                    <Button type="button" variant="ghost" onClick={onClose}>
                        إلغاء
                    </Button>
                    <Button type="submit" disabled={submitting}>
                        {submitting ? 'جاري الحفظ...' : isEdit ? 'حفظ التعديلات' : 'تسجيل الطالب'}
                    </Button>
                </div>
            </form>
        </Modal>
    );
}
