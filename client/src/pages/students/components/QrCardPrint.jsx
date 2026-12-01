import { Printer, QrCode, User } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button, Modal } from '../../../components/ui';

export function QrCardPrint({ isOpen, onClose, student }) {
    if (!student) return null;

    function handlePrint() {
        window.print();
    }

    return (
        <Modal open={isOpen} onClose={onClose} title="كارت الطالب (QR)" maxWidth="max-w-md">
            <div className="space-y-4">
                <div className="print-qr-card mx-auto flex max-w-xs flex-col items-center rounded-2xl border-2 border-brand-600/30 bg-surface-card p-6 text-center shadow-sm">
                    <div className="mb-3 flex items-center gap-2 text-brand-600">
                        <QrCode className="h-5 w-5" />
                        <span className="text-base font-bold">سنتر شاهين التعليمي</span>
                    </div>

                    <div className="mb-3 flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border border-surface-border bg-surface-muted">
                        {student.photoUrl ? (
                            <img
                                src={student.photoUrl}
                                alt={student.name}
                                className="h-full w-full object-cover"
                            />
                        ) : (
                            <User className="h-8 w-8 text-ink-500" />
                        )}
                    </div>

                    <h3 className="text-lg font-bold text-ink-900">{student.name}</h3>
                    <p className="text-sm text-ink-600">
                        {student.branch?.name || 'الفرع الرئيسي'} • {student.academicYear}
                    </p>

                    <div className="my-4 rounded-xl border border-surface-border bg-white p-3">
                        <QRCodeSVG value={student.qrToken || student.id} size={140} level="M" />
                    </div>

                    <p className="text-xs text-ink-500">
                        يُستخدم هذا الكارت لتسجيل الحضور بالمسح الضوئي
                    </p>
                </div>

                <div className="flex justify-end gap-3 border-t border-surface-border pt-4 print:hidden">
                    <Button type="button" variant="ghost" onClick={onClose}>
                        إغلاق
                    </Button>
                    <Button type="button" onClick={handlePrint}>
                        <Printer className="me-2 h-4 w-4" />
                        طباعة الكارت
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
