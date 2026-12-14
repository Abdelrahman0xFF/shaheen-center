import { useRef } from 'react';
import { Printer, QrCode, User } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button, Modal } from '../../../components/ui';
import { printStudentQrCard } from '../../../utils/printTemplates';
import { useCenterSettings } from '../../../utils/settingsStore';

const ACADEMIC_YEAR_LABELS = {
    '1_PREP': 'الأول الإعدادي',
    '2_PREP': 'الثاني الإعدادي',
    '3_PREP': 'الثالث الإعدادي',
    '1_SEC': 'الأول الثانوي',
    '2_SEC': 'الثاني الثانوي',
    '3_SEC': 'الثالث الثانوي',
};

export function QrCardPrint({ isOpen, onClose, student }) {
    const qrWrapperRef = useRef(null);
    const { center_name: centerName } = useCenterSettings({ autoLoad: false });

    if (!student) return null;

    const academicYearLabel =
        ACADEMIC_YEAR_LABELS[student.academicYear] || student.academicYear || '';

    function handlePrint() {
        const svgMarkup = qrWrapperRef.current?.querySelector('svg')?.outerHTML || '';
        printStudentQrCard(student, svgMarkup);
    }

    return (
        <Modal open={isOpen} onClose={onClose} title="بطاقة الطالب" maxWidth="max-w-lg">
            <div className="space-y-4">
                <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl border-2 border-brand-600/40 bg-surface-card shadow-sm">
                    <div className="flex items-center justify-between bg-brand-700 px-4 py-2.5 text-white">
                        <div className="flex items-center gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 text-sm font-extrabold">
                                {(centerName || 'ش').trim().slice(0, 1)}
                            </span>
                            <span className="text-sm font-bold">{centerName}</span>
                        </div>
                        <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold">
                            بطاقة طالب
                        </span>
                    </div>

                    <div className="flex items-center justify-between gap-4 p-4">
                        <div className="min-w-0 flex-1 space-y-2 text-start">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-brand-600/40 bg-surface-muted">
                                    {student.photoUrl ? (
                                        <img
                                            src={student.photoUrl}
                                            alt={student.name}
                                            className="h-full w-full object-cover"
                                        />
                                    ) : (
                                        <User className="h-6 w-6 text-ink-600" />
                                    )}
                                </div>
                                <h3 className="truncate text-base font-bold text-ink-900">
                                    {student.name}
                                </h3>
                            </div>

                            <div className="space-y-1 text-xs text-ink-700">
                                <div>
                                    <span className="text-ink-600">الفرع: </span>
                                    <span className="font-semibold">
                                        {student.branch?.name || 'الفرع الرئيسي'}
                                    </span>
                                </div>
                                {academicYearLabel && (
                                    <div>
                                        <span className="text-ink-600">الصف: </span>
                                        <span className="font-semibold">{academicYearLabel}</span>
                                    </div>
                                )}
                                {student.phone && (
                                    <div>
                                        <span className="text-ink-600">الموبايل: </span>
                                        <span className="font-semibold tabular-nums" dir="ltr">
                                            {student.phone}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div
                            ref={qrWrapperRef}
                            className="shrink-0 rounded-xl border border-surface-border bg-white p-2.5"
                        >
                            {student.qrToken ? (
                                <QRCodeSVG value={student.qrToken} size={112} level="M" />
                            ) : (
                                <p className="w-24 px-1 py-4 text-center text-xs text-status-due">
                                    لا يوجد رمز حضور مسجل لهذا الطالب
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-surface-border bg-surface-muted/60 px-4 py-1.5 text-[11px] font-medium text-ink-600">
                        <span className="flex items-center gap-1">
                            <QrCode className="h-3.5 w-3.5 text-brand-700" />
                            تُستخدم البطاقة لتسجيل الحضور بالمسح الضوئي
                        </span>
                        <span>85.6 × 54 مم</span>
                    </div>
                </div>

                <div className="flex justify-end gap-3 border-t border-surface-border pt-4">
                    <Button type="button" variant="ghost" onClick={onClose}>
                        إغلاق
                    </Button>
                    <Button type="button" onClick={handlePrint} disabled={!student.qrToken}>
                        <Printer className="me-2 h-4 w-4" />
                        طباعة البطاقة
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
