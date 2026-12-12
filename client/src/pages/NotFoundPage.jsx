import { Link } from 'react-router-dom';
import { FileQuestion } from 'lucide-react';
import { Button, Card } from '../components/ui';
import { roleLanding } from '../config/routeAccess';
import { useAuth } from '../context/AuthContext';

/** Arabic 404 page; does not redirect to a page the role can't access. */
export function NotFoundPage() {
    const { user } = useAuth();
    const home = user ? roleLanding(user.role) : '/login';

    return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
            <Card className="w-full max-w-md text-center" padding="p-8">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                    <FileQuestion className="h-7 w-7" aria-hidden="true" />
                </div>
                <h1 className="text-2xl font-bold text-ink-900">الصفحة غير موجودة</h1>
                <p className="mt-2 text-sm text-ink-600">
                    الرابط الذي طلبته غير متاح أو ربما تم نقله.
                </p>
                <div className="mt-6">
                    <Link to={home}>
                        <Button className="w-full">العودة للصفحة الرئيسية</Button>
                    </Link>
                </div>
            </Card>
        </div>
    );
}
