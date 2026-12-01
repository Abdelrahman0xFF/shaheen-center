import { useEffect, useState } from 'react';
import api from '../../../api/client';
import { Button, Input, Modal, Select } from '../../../components/ui';
import { useAuth } from '../../../context/AuthContext';

export function EnrollModal({ isOpen, onClose, onSuccess, studentId, transferEnrollment = null }) {
    const { user } = useAuth();
    const isTransfer = Boolean(transferEnrollment);
    const [groups, setGroups] = useState([]);
    const [groupId, setGroupId] = useState('');
    const [capacityOverrideReason, setCapacityOverrideReason] = useState('');
    const [showOverride, setShowOverride] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [apiError, setApiError] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        setApiError('');
        setShowOverride(false);
        setCapacityOverrideReason('');

        api.get('/enrollments/available-groups', { params: { _t: Date.now() } })
            .then((res) => {
                const list = res.data?.data || [];
                const filtered = isTransfer
                    ? list.filter((g) => g.id !== transferEnrollment.groupId)
                    : list;
                setGroups(filtered);
                setGroupId(filtered[0]?.id || '');
            })
            .catch(() => setGroups([]));
    }, [isOpen, isTransfer, transferEnrollment]);

    async function handleSubmit(e) {
        e.preventDefault();
        if (!groupId) return;

        setSubmitting(true);
        setApiError('');
        try {
            if (isTransfer) {
                await api.post(`/enrollments/${transferEnrollment.id}/transfer`, {
                    targetGroupId: groupId,
                    ...(capacityOverrideReason.trim()
                        ? { capacityOverrideReason: capacityOverrideReason.trim() }
                        : {}),
                });
            } else {
                await api.post('/enrollments', {
                    studentId,
                    groupId,
                    ...(capacityOverrideReason.trim()
                        ? { capacityOverrideReason: capacityOverrideReason.trim() }
                        : {}),
                });
            }
            onSuccess?.();
            onClose();
        } catch (err) {
            const code = err.response?.data?.error?.code;
            const msg = err.response?.data?.error?.message || 'حدث خطأ أثناء العملية';
            setApiError(msg);
            if (code === 'CAPACITY_EXCEEDED' && user?.role === 'ADMIN') {
                setShowOverride(true);
            }
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <Modal
            open={isOpen}
            onClose={onClose}
            title={isTransfer ? 'نقل الطالب لمجموعة أخرى' : 'تسكين الطالب في مجموعة'}
            maxWidth="max-w-md"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                {apiError && (
                    <div className="rounded-xl bg-status-due-bg p-3 text-sm text-status-due-text">
                        {apiError}
                    </div>
                )}

                <Select
                    label={isTransfer ? 'المجموعة المستهدفة' : 'المجموعة'}
                    value={groupId}
                    onChange={(e) => setGroupId(e.target.value)}
                    options={groups.map((g) => {
                        const cap = g.room ? Math.min(g.capacity, g.room.capacity) : g.capacity;
                        const count = g._count?.enrollments ?? 0;
                        return {
                            value: g.id,
                            label: `${g.name} — ${g.course?.subject || ''} (${g.room?.branch?.name || ''}) [${count}/${cap}]`,
                        };
                    })}
                    required
                />

                {showOverride && user?.role === 'ADMIN' && (
                    <Input
                        label="سبب تجاوز السعة الاستيعابية (صلاحية مدير النظام)"
                        value={capacityOverrideReason}
                        onChange={(e) => setCapacityOverrideReason(e.target.value)}
                        placeholder="مثال: موافقة استثنائية لظروف الطالب"
                        required
                    />
                )}

                <div className="flex justify-end gap-3 border-t border-surface-border pt-4">
                    <Button type="button" variant="ghost" onClick={onClose}>
                        إلغاء
                    </Button>
                    <Button type="submit" disabled={!groupId || submitting}>
                        {submitting
                            ? 'جاري التنفيذ...'
                            : isTransfer
                              ? 'تأكيد النقل'
                              : 'تأكيد التسكين'}
                    </Button>
                </div>
            </form>
        </Modal>
    );
}
