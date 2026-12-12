import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { confirmPaymobCallback } from '../../api/finance';
import { Button, Card, PageHeader } from '../../components/ui';
import { roleLanding } from '../../config/routeAccess';
import { useAuth } from '../../context/AuthContext';
import { formatEgp } from '../../utils/formatters';

export function PaymobCallbackPage() {
    const { user } = useAuth();
    const [searchParams] = useSearchParams();
    const success = searchParams.get('success') === 'true';
    const pending = searchParams.get('pending') === 'true';
    const txId = searchParams.get('id');
    const orderId = searchParams.get('order');
    const amountCents = searchParams.get('amount_cents');
    const message = searchParams.get('data.message');
    const hmac = searchParams.get('hmac');

    const [confirming, setConfirming] = useState(Boolean(hmac && txId));
    const [confirmedPayment, setConfirmedPayment] = useState(null);
    const [confirmError, setConfirmError] = useState('');

    useEffect(() => {
        if (!hmac || !txId) return;
        let cancelled = false;
        const params = Object.fromEntries(searchParams.entries());

        confirmPaymobCallback(params)
            .then((res) => {
                if (!cancelled) {
                    setConfirmedPayment(res?.data?.payment || null);
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setConfirmError(
                        err?.response?.data?.error?.message ||
                            'تعذر تأكيد حالة الدفع تلقائياً، تحقق من سجل المدفوعات',
                    );
                }
            })
            .finally(() => {
                if (!cancelled) setConfirming(false);
            });

        return () => {
            cancelled = true;
        };
    }, [hmac, txId, searchParams]);

    const status = pending ? 'pending' : success ? 'success' : 'failed';

    return (
        <div className="space-y-4">
            <PageHeader title="نتيجة الدفع الإلكتروني" subtitle="حالة عملية السداد الإلكتروني" />

            <Card padding="p-6" className="max-w-xl">
                <div className="flex flex-col items-center text-center space-y-4">
                    {status === 'success' ? (
                        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-status-paid-bg text-status-paid-text">
                            <CheckCircle2 className="h-8 w-8" />
                        </div>
                    ) : status === 'pending' ? (
                        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-status-late-bg text-status-late-text">
                            <Clock className="h-8 w-8" />
                        </div>
                    ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-status-due-bg text-status-due-text">
                            <XCircle className="h-8 w-8" />
                        </div>
                    )}

                    <h2 className="text-xl font-bold text-ink-900">
                        {status === 'success'
                            ? 'تمت عملية الدفع بنجاح'
                            : status === 'pending'
                              ? 'عملية الدفع قيد المراجعة'
                              : 'لم تكتمل عملية الدفع'}
                    </h2>

                    {confirming && (
                        <p className="text-xs font-medium text-brand-700">
                            جاري تحديث حالة الإيصال في النظام...
                        </p>
                    )}
                    {confirmError && (
                        <p className="text-xs font-medium text-status-due-text">{confirmError}</p>
                    )}
                    {message && <p className="text-sm text-ink-600">{message}</p>}

                    <div className="w-full rounded-xl bg-surface-bg p-4 text-sm space-y-2 text-start">
                        {confirmedPayment?.receiptNo && (
                            <div className="flex justify-between">
                                <span className="text-ink-600">رقم الإيصال:</span>
                                <span className="font-mono text-xs font-bold" dir="ltr">
                                    {confirmedPayment.receiptNo}
                                </span>
                            </div>
                        )}
                        {amountCents && (
                            <div className="flex justify-between">
                                <span className="text-ink-600">المبلغ:</span>
                                <span className="font-bold tabular-nums">
                                    {formatEgp(Number(amountCents) / 100)}
                                </span>
                            </div>
                        )}
                        {txId && (
                            <div className="flex justify-between">
                                <span className="text-ink-600">رقم المعاملة:</span>
                                <span className="font-mono text-xs" dir="ltr">
                                    {txId}
                                </span>
                            </div>
                        )}
                        {orderId && (
                            <div className="flex justify-between">
                                <span className="text-ink-600">رقم الطلب:</span>
                                <span className="font-mono text-xs" dir="ltr">
                                    {orderId}
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-wrap justify-center gap-2 pt-2">
                        <Link to="/payments">
                            <Button>عرض سجل المدفوعات</Button>
                        </Link>
                        <Link to={roleLanding(user?.role)}>
                            <Button variant="secondary">العودة للرئيسية</Button>
                        </Link>
                    </div>
                </div>
            </Card>
        </div>
    );
}
