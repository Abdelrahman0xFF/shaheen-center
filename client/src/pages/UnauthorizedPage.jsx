import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { roleLanding } from '../config/routeAccess';
import { Card, Button } from '../components/ui';

/** Arabic 403 page (A5). */
export function UnauthorizedPage() {
    const { user } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();

    if (!user) return <Navigate to="/login" replace state={{ from: location }} />;

    return (
        <div
            className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center"
            role="alert"
        >
            <Card className="w-full max-w-md text-center" padding="p-8">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-status-due-bg text-status-due">
                    <ShieldAlert className="h-7 w-7" aria-hidden="true" />
                </div>
                <h1 className="text-xl font-bold text-ink-900">غير مصرح لك بالوصول</h1>
                <p className="mt-2 text-sm text-ink-600">
                    ليس لديك الصلاحية الكافية لفتح هذه الصفحة.
                </p>
                <Button
                    type="button"
                    className="mt-6 w-full"
                    onClick={() => navigate(roleLanding(user.role), { replace: true })}
                >
                    العودة للصفحة الرئيسية
                </Button>
            </Card>
        </div>
    );
}
