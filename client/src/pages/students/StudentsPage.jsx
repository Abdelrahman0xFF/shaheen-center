import { Eye, Plus, QrCode, Search, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/client';
import {
    Alert,
    Badge,
    Button,
    Card,
    EmptyState,
    Input,
    LoadingState,
    PageHeader,
    Select,
    Table,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { QrCardPrint } from './components/QrCardPrint';
import { StudentFormModal } from './components/StudentFormModal';

const ACADEMIC_YEAR_OPTIONS = [
    { value: '', label: 'كل السنوات الدراسية' },
    { value: '1_PREP', label: 'الأول الإعدادي' },
    { value: '2_PREP', label: 'الثاني الإعدادي' },
    { value: '3_PREP', label: 'الثالث الإعدادي' },
    { value: '1_SEC', label: 'الأول الثانوي' },
    { value: '2_SEC', label: 'الثاني الثانوي' },
    { value: '3_SEC', label: 'الثالث الثانوي' },
];

const ACADEMIC_YEAR_LABELS = Object.fromEntries(
    ACADEMIC_YEAR_OPTIONS.filter((o) => o.value).map((o) => [o.value, o.label]),
);

export function StudentsPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [students, setStudents] = useState([]);
    const [branches, setBranches] = useState([]);
    const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
    const [search, setSearch] = useState('');
    const [branchId, setBranchId] = useState('');
    const [academicYear, setAcademicYear] = useState('');
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const [isFormOpen, setIsFormOpen] = useState(false);
    const [qrStudent, setQrStudent] = useState(null);

    const canCreate = ['ADMIN', 'BRANCH_MANAGER', 'SECRETARY'].includes(user?.role);
    const isInstructor = user?.role === 'INSTRUCTOR';

    const fetchStudents = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const res = await api.get('/students', {
                params: {
                    page,
                    limit: 20,
                    ...(search.trim() ? { search: search.trim() } : {}),
                    ...(!isInstructor && branchId ? { branchId } : {}),
                    ...(academicYear ? { academicYear } : {}),
                },
            });
            setStudents(res.data?.data || []);
            if (res.data?.meta) {
                setMeta(res.data.meta);
            }
        } catch (err) {
            setStudents([]);
            setError(err?.response?.data?.error?.message || 'تعذر تحميل قائمة الطلاب');
        } finally {
            setLoading(false);
        }
    }, [page, search, branchId, academicYear, isInstructor]);

    useEffect(() => {
        fetchStudents();
    }, [fetchStudents]);

    useEffect(() => {
        if (isInstructor) {
            setBranches([]);
            return;
        }
        api.get('/branches', { params: { limit: 100 } })
            .then((res) => setBranches(res.data?.data || []))
            .catch(() => setBranches([]));
    }, [isInstructor]);

    const columns = [
        {
            key: 'name',
            header: 'الطالب',
            render: (row) => (
                <div>
                    <div className="font-semibold text-ink-900">{row.name}</div>
                    {!isInstructor && row.phone && (
                        <div>
                            <span className="inline-block text-xs text-ink-600" dir="ltr">
                                {row.phone}
                            </span>
                        </div>
                    )}
                </div>
            ),
        },
        ...(!isInstructor
            ? [
                  {
                      key: 'parentPhone',
                      header: 'ولي الأمر',
                      render: (row) => (
                          <span className="inline-block text-sm text-ink-700" dir="ltr">
                              {row.parentPhone}
                          </span>
                      ),
                  },
              ]
            : []),
        {
            key: 'branch',
            header: 'الفرع',
            render: (row) => row.branch?.name || '—',
        },
        {
            key: 'academicYear',
            header: 'السنة الدراسية',
            render: (row) => (
                <Badge variant="neutral">
                    {ACADEMIC_YEAR_LABELS[row.academicYear] || row.academicYear}
                </Badge>
            ),
        },
        ...(!isInstructor
            ? [
                  {
                      key: 'enrollments',
                      header: 'الاشتراكات النشطة',
                      render: (row) => (
                          <Badge variant={row._count?.enrollments > 0 ? 'paid' : 'late'}>
                              {row._count?.enrollments || 0} مجموعة
                          </Badge>
                      ),
                  },
              ]
            : []),
        {
            key: 'actions',
            header: 'الإجراءات',
            render: (row) => (
                <div className="flex items-center gap-2">
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => navigate(`/students/${row.id}`)}
                        title="فتح ملف الطالب"
                    >
                        <Eye className="me-1 h-4 w-4" />
                        الملف
                    </Button>
                    {!isInstructor && (
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setQrStudent(row)}
                            title="طباعة كارت QR"
                        >
                            <QrCode className="me-1 h-4 w-4" />
                            الكارت
                        </Button>
                    )}
                </div>
            ),
        },
    ];

    return (
        <div className="space-y-6">
            <PageHeader
                title="الطلاب"
                subtitle="إدارة ملفات الطلاب، كروت الـ QR، والتسكين في المجموعات"
                actions={
                    canCreate && (
                        <Button onClick={() => setIsFormOpen(true)}>
                            <Plus className="me-2 h-4 w-4" />
                            تسجيل طالب جديد
                        </Button>
                    )
                }
            />

            <Card>
                {error && (
                    <Alert variant="error" className="mb-4">
                        {error}
                    </Alert>
                )}
                <div
                    className={`mb-4 grid grid-cols-1 gap-3 ${isInstructor ? 'md:grid-cols-3' : 'md:grid-cols-4'}`}
                >
                    <div className="relative md:col-span-2">
                        <Search className="pointer-events-none absolute start-3 top-3.5 h-4 w-4 text-ink-400" />
                        <Input
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(1);
                            }}
                            placeholder={
                                user?.role === 'ADMIN'
                                    ? 'بحث بالاسم، الموبايل، أو الرقم القومي...'
                                    : isInstructor
                                      ? 'بحث باسم الطالب...'
                                      : 'بحث بالاسم أو رقم الموبايل...'
                            }
                            className="ps-9"
                        />
                    </div>
                    {!isInstructor && (
                        <Select
                            value={branchId}
                            onChange={(e) => {
                                setBranchId(e.target.value);
                                setPage(1);
                            }}
                            options={[
                                { value: '', label: 'كل الفروع' },
                                ...branches.map((b) => ({ value: b.id, label: b.name })),
                            ]}
                        />
                    )}
                    <Select
                        value={academicYear}
                        onChange={(e) => {
                            setAcademicYear(e.target.value);
                            setPage(1);
                        }}
                        options={ACADEMIC_YEAR_OPTIONS}
                    />
                </div>

                {loading ? (
                    <LoadingState compact />
                ) : students.length === 0 ? (
                    <EmptyState
                        icon={UserPlus}
                        title="لا يوجد طلاب"
                        description="لم يتم العثور على طلاب مطابقين لمعايير البحث الحالية."
                        action={
                            canCreate && (
                                <Button onClick={() => setIsFormOpen(true)}>تسجيل أول طالب</Button>
                            )
                        }
                    />
                ) : (
                    <>
                        <Table columns={columns} rows={students} />
                        {meta.totalPages > 1 && (
                            <div className="mt-4 flex items-center justify-between text-sm text-ink-600">
                                <span>
                                    صفحة {meta.page} من {meta.totalPages} (إجمالي {meta.total})
                                </span>
                                <div className="flex gap-2">
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        disabled={page <= 1}
                                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    >
                                        السابق
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        disabled={page >= meta.totalPages}
                                        onClick={() => setPage((p) => p + 1)}
                                    >
                                        التالي
                                    </Button>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </Card>

            <StudentFormModal
                isOpen={isFormOpen}
                onClose={() => setIsFormOpen(false)}
                onSuccess={fetchStudents}
                branches={branches}
            />

            <QrCardPrint
                isOpen={Boolean(qrStudent)}
                onClose={() => setQrStudent(null)}
                student={qrStudent}
            />
        </div>
    );
}
