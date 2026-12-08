import { useCallback, useEffect, useState } from 'react';
import {
    AlertTriangle,
    BookOpen,
    CalendarPlus,
    GraduationCap,
    Pencil,
    Plus,
    Users,
} from 'lucide-react';
import {
    createCourse,
    createGroup,
    createInstructor,
    generateGroupSessions,
    listCourses,
    listGroups,
    listInstructors,
    updateCourse,
    updateGroup,
    updateInstructor,
} from '../../api/academic';
import { listBranches, listRooms, listTerms } from '../../api/admin';
import {
    Badge,
    Button,
    Card,
    EmptyState,
    Input,
    Modal,
    PageHeader,
    Select,
    Table,
} from '../../components/ui';
import { useSafeSubmit } from '../../hooks/useSafeSubmit';
import { formatEgp, isValidEgyptianPhone } from '../../utils/formatters';
import { failedSubmissionMessage, safeSubmissionMessage } from '../../utils/submission';

const WEEK_DAYS = [
    { value: 0, label: 'الأحد' },
    { value: 1, label: 'الاثنين' },
    { value: 2, label: 'الثلاثاء' },
    { value: 3, label: 'الأربعاء' },
    { value: 4, label: 'الخميس' },
    { value: 5, label: 'الجمعة' },
    { value: 6, label: 'السبت' },
];

const DAY_LABEL_MAP = Object.fromEntries(WEEK_DAYS.map((d) => [d.value, d.label]));

const PAY_TYPE_LABELS = {
    PERCENTAGE: 'نسبة مئوية',
    PER_SESSION: 'بالحصة',
    MONTHLY_SALARY: 'راتب شهري',
};

const EMPTY_INSTRUCTOR = {
    name: '',
    phone: '',
    username: '',
    password: '',
    subject: '',
    payType: 'PERCENTAGE',
    payValue: '50',
    bio: '',
    isActive: true,
};

const EMPTY_COURSE = {
    instructorId: '',
    subject: '',
    academicYear: '',
    fee: '',
    isActive: true,
};

const EMPTY_GROUP = {
    branchId: '',
    roomId: '',
    courseId: '',
    academicTermId: '',
    name: '',
    daysOfWeek: [0, 3],
    startTime: '16:00',
    endTime: '18:00',
    capacity: '30',
    isActive: true,
};

function formatPayValue(instructor) {
    if (instructor.payType === 'PERCENTAGE') {
        return `${Number(instructor.payValue ?? 0)}%`;
    }
    return formatEgp(instructor.payValue);
}

function ConflictAlert({ message, conflicts = [] }) {
    if (!message) return null;
    return (
        <div
            role="alert"
            className="rounded-lg border border-status-due/30 bg-status-due-bg px-3.5 py-2.5 text-xs text-status-due-text"
        >
            <div className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{message}</span>
            </div>
            {conflicts.length > 0 && (
                <ul className="mt-1.5 list-disc space-y-0.5 ps-6">
                    {conflicts.map((c, idx) => (
                        <li key={`${c.groupId || idx}-${idx}`}>
                            {c.groupName} ({c.sharedDayLabels?.join('، ')} •{' '}
                            <span dir="ltr" className="inline-block tabular-nums">
                                {c.startTime} - {c.endTime}
                            </span>
                            {c.roomName ? ` • ${c.roomName}` : ''})
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function PaginationBar({ meta, page, onPageChange }) {
    if (!meta || (meta.totalPages ?? 1) <= 1) return null;
    return (
        <div className="mt-4 flex items-center justify-between text-sm text-ink-600">
            <span>
                صفحة {meta.page} من {meta.totalPages} (إجمالي {meta.total})
            </span>
            <div className="flex gap-2">
                <Button
                    size="sm"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => onPageChange(Math.max(1, page - 1))}
                >
                    السابق
                </Button>
                <Button
                    size="sm"
                    variant="secondary"
                    disabled={page >= meta.totalPages}
                    onClick={() => onPageChange(page + 1)}
                >
                    التالي
                </Button>
            </div>
        </div>
    );
}

export function GroupsPage() {
    const [tab, setTab] = useState('groups');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');

    // Shared reference lists
    const [branches, setBranches] = useState([]);
    const [terms, setTerms] = useState([]);
    const [instructorOptions, setInstructorOptions] = useState([]);
    const [courseOptions, setCourseOptions] = useState([]);

    // Groups state
    const [groups, setGroups] = useState([]);
    const [groupsPage, setGroupsPage] = useState(1);
    const [groupsMeta, setGroupsMeta] = useState(null);
    const [groupsLoading, setGroupsLoading] = useState(true);
    const [groupsSearch, setGroupsSearch] = useState('');
    const [groupBranchFilter, setGroupBranchFilter] = useState('');
    const [groupActiveFilter, setGroupActiveFilter] = useState('');
    const [groupModal, setGroupModal] = useState(null);
    const [groupForm, setGroupForm] = useState({ ...EMPTY_GROUP });
    const [groupFormError, setGroupFormError] = useState('');
    const [groupConflicts, setGroupConflicts] = useState([]);
    const [branchRooms, setBranchRooms] = useState([]);
    const [roomsLoading, setRoomsLoading] = useState(false);
    const { submitting: groupSaving, submit: submitGroup } = useSafeSubmit();

    // Generate sessions modal state
    const [genGroup, setGenGroup] = useState(null);
    const [genMode, setGenMode] = useState('range');
    const [genForm, setGenForm] = useState({ fromDate: '', toDate: '', academicTermId: '' });
    const [genError, setGenError] = useState('');
    const { submitting: generating, submit: submitGenerate } = useSafeSubmit();

    // Courses state
    const [courses, setCourses] = useState([]);
    const [coursesPage, setCoursesPage] = useState(1);
    const [coursesMeta, setCoursesMeta] = useState(null);
    const [coursesLoading, setCoursesLoading] = useState(false);
    const [coursesSearch, setCoursesSearch] = useState('');
    const [courseModal, setCourseModal] = useState(null);
    const [courseForm, setCourseForm] = useState({ ...EMPTY_COURSE });
    const [courseFormError, setCourseFormError] = useState('');
    const { submitting: courseSaving, submit: submitCourse } = useSafeSubmit();

    // Instructors state
    const [instructors, setInstructors] = useState([]);
    const [instructorsPage, setInstructorsPage] = useState(1);
    const [instructorsMeta, setInstructorsMeta] = useState(null);
    const [instructorsLoading, setInstructorsLoading] = useState(false);
    const [instructorsSearch, setInstructorsSearch] = useState('');
    const [instructorModal, setInstructorModal] = useState(null);
    const [instructorForm, setInstructorForm] = useState({ ...EMPTY_INSTRUCTOR });
    const [instructorFormError, setInstructorFormError] = useState('');
    const { submitting: instructorSaving, submit: submitInstructor } = useSafeSubmit();

    const loadReferenceLists = useCallback(async () => {
        try {
            const [brRes, tmRes, insRes, crsRes] = await Promise.all([
                listBranches({ limit: 100, isActive: 'true' }),
                listTerms({ limit: 100 }),
                listInstructors({ limit: 100, isActive: 'true' }),
                listCourses({ limit: 100, isActive: 'true' }),
            ]);
            setBranches(brRes.data || []);
            setTerms(tmRes.data || []);
            setInstructorOptions(insRes.data || []);
            setCourseOptions(crsRes.data || []);
        } catch {
            // Individual tabs handle explicit errors on primary load.
        }
    }, []);

    const loadGroups = useCallback(async () => {
        setGroupsLoading(true);
        setError('');
        try {
            const res = await listGroups({
                page: groupsPage,
                limit: 20,
                search: groupsSearch,
                ...(groupBranchFilter ? { branchId: groupBranchFilter } : {}),
                ...(groupActiveFilter ? { isActive: groupActiveFilter } : {}),
            });
            setGroups(res.data || []);
            setGroupsMeta(res.meta || null);
        } catch (err) {
            setError(safeSubmissionMessage(err, 'تعذر جلب المجموعات'));
        } finally {
            setGroupsLoading(false);
        }
    }, [groupsPage, groupsSearch, groupBranchFilter, groupActiveFilter]);

    const loadCourses = useCallback(async () => {
        setCoursesLoading(true);
        setError('');
        try {
            const res = await listCourses({ page: coursesPage, limit: 20, search: coursesSearch });
            setCourses(res.data || []);
            setCoursesMeta(res.meta || null);
        } catch (err) {
            setError(safeSubmissionMessage(err, 'تعذر جلب المواد الدراسية'));
        } finally {
            setCoursesLoading(false);
        }
    }, [coursesPage, coursesSearch]);

    const loadInstructors = useCallback(async () => {
        setInstructorsLoading(true);
        setError('');
        try {
            const res = await listInstructors({
                page: instructorsPage,
                limit: 20,
                search: instructorsSearch,
            });
            setInstructors(res.data || []);
            setInstructorsMeta(res.meta || null);
        } catch (err) {
            setError(safeSubmissionMessage(err, 'تعذر جلب المدرسين'));
        } finally {
            setInstructorsLoading(false);
        }
    }, [instructorsPage, instructorsSearch]);

    useEffect(() => {
        loadReferenceLists();
    }, [loadReferenceLists]);

    useEffect(() => {
        if (tab === 'groups') loadGroups();
        else if (tab === 'courses') loadCourses();
        else if (tab === 'instructors') loadInstructors();
    }, [tab, loadGroups, loadCourses, loadInstructors]);

    async function fetchRoomsForBranch(branchId) {
        if (!branchId) {
            setBranchRooms([]);
            return;
        }
        setRoomsLoading(true);
        try {
            const res = await listRooms(branchId, { limit: 100, isActive: 'true' });
            setBranchRooms(res.data || []);
        } catch {
            setBranchRooms([]);
        } finally {
            setRoomsLoading(false);
        }
    }

    async function openCreateGroup() {
        setGroupFormError('');
        setGroupConflicts([]);
        let activeBranches = branches;
        let activeCourses = courseOptions;
        if (activeBranches.length === 0 || activeCourses.length === 0) {
            try {
                const [brRes, crsRes] = await Promise.all([
                    listBranches({ limit: 100, isActive: 'true' }),
                    listCourses({ limit: 100, isActive: 'true' }),
                ]);
                activeBranches = brRes.data || [];
                activeCourses = crsRes.data || [];
                setBranches(activeBranches);
                setCourseOptions(activeCourses);
            } catch {
                // Handled below if options remain empty
            }
        }
        const defaultBranchId = activeBranches[0]?.id || '';
        const defaultCourseId = activeCourses[0]?.id || '';
        setGroupForm({
            ...EMPTY_GROUP,
            branchId: defaultBranchId,
            courseId: defaultCourseId,
        });
        setGroupModal({});
        if (defaultBranchId) {
            await fetchRoomsForBranch(defaultBranchId);
        } else {
            setBranchRooms([]);
        }
    }

    async function openEditGroup(group) {
        const branchId = group.room?.branchId || group.room?.branch?.id || '';
        setGroupForm({
            branchId,
            roomId: group.roomId,
            courseId: group.courseId,
            academicTermId: group.academicTermId || '',
            name: group.name,
            daysOfWeek: [...(group.daysOfWeek || [])],
            startTime: group.startTime,
            endTime: group.endTime,
            capacity: String(group.capacity),
            isActive: group.isActive,
        });
        setGroupFormError('');
        setGroupConflicts([]);
        setGroupModal(group);
        await fetchRoomsForBranch(branchId);
    }

    async function handleGroupBranchChange(branchId) {
        setGroupForm((f) => ({ ...f, branchId, roomId: '' }));
        await fetchRoomsForBranch(branchId);
    }

    function toggleGroupDay(dayValue) {
        setGroupForm((f) => {
            const exists = f.daysOfWeek.includes(dayValue);
            const next = exists
                ? f.daysOfWeek.filter((d) => d !== dayValue)
                : [...f.daysOfWeek, dayValue].sort((a, b) => a - b);
            return { ...f, daysOfWeek: next };
        });
    }

    async function handleSaveGroup(e) {
        e.preventDefault();
        if (groupSaving) return;
        setGroupFormError('');
        setGroupConflicts([]);
        setNotice('');

        if (!groupForm.name.trim()) {
            setGroupFormError('اسم المجموعة مطلوب');
            return;
        }
        if (!groupForm.courseId) {
            setGroupFormError('يرجى اختيار المادة الدراسية');
            return;
        }
        if (!groupForm.roomId) {
            setGroupFormError('يرجى اختيار القاعة');
            return;
        }
        if (groupForm.daysOfWeek.length === 0) {
            setGroupFormError('اختر يوماً واحداً على الأقل');
            return;
        }
        if (groupForm.startTime >= groupForm.endTime) {
            setGroupFormError('وقت البداية يجب أن يسبق وقت النهاية');
            return;
        }
        const capacity = Number(groupForm.capacity);
        if (!Number.isInteger(capacity) || capacity < 1) {
            setGroupFormError('السعة يجب أن تكون رقماً صحيحاً موجباً');
            return;
        }

        const wasEditing = Boolean(groupModal?.id);
        const body = {
            courseId: groupForm.courseId,
            roomId: groupForm.roomId,
            academicTermId: groupForm.academicTermId || null,
            name: groupForm.name.trim(),
            daysOfWeek: groupForm.daysOfWeek,
            startTime: groupForm.startTime,
            endTime: groupForm.endTime,
            capacity,
            isActive: groupForm.isActive,
        };

        const result = await submitGroup(async () => {
            if (wasEditing) await updateGroup(groupModal.id, body);
            else await createGroup(body);
        });

        if (!result.submitted) return;
        if (result.error) {
            const errData = result.error?.response?.data?.error;
            setGroupFormError(safeSubmissionMessage(result.error, 'تعذر حفظ المجموعة'));
            setGroupConflicts(errData?.details?.conflicts || []);
            return;
        }

        setGroupModal(null);
        setNotice(wasEditing ? 'تم تحديث المجموعة بنجاح' : 'تم إنشاء المجموعة بنجاح');
        await loadGroups();
    }

    function openGenerateModal(group) {
        setGenGroup(group);
        const hasTerm = Boolean(group.academicTermId || terms.length > 0);
        setGenMode(group.academicTermId ? 'term' : 'range');
        setGenForm({
            fromDate: '',
            toDate: '',
            academicTermId: group.academicTermId || (hasTerm ? terms[0]?.id || '' : ''),
        });
        setGenError('');
    }

    async function handleGenerateSessions(e) {
        e.preventDefault();
        if (generating || !genGroup) return;
        setGenError('');
        setNotice('');

        let payload;
        if (genMode === 'term') {
            if (!genForm.academicTermId) {
                setGenError('يرجى اختيار الفصل الدراسي');
                return;
            }
            payload = { academicTermId: genForm.academicTermId };
        } else {
            if (!genForm.fromDate || !genForm.toDate) {
                setGenError('يرجى تحديد تاريخ البداية وتاريخ النهاية');
                return;
            }
            if (genForm.fromDate > genForm.toDate) {
                setGenError('تاريخ البداية يجب أن يسبق تاريخ النهاية');
                return;
            }
            payload = { fromDate: genForm.fromDate, toDate: genForm.toDate };
        }

        let response;
        const result = await submitGenerate(async () => {
            response = await generateGroupSessions(genGroup.id, payload);
        });

        if (!result.submitted) return;
        if (result.error) {
            setGenError(safeSubmissionMessage(result.error, 'تعذر توليد الحصص'));
            return;
        }

        const summary = response?.data;
        setGenGroup(null);
        const holidayNote =
            summary?.skippedHolidaysCount > 0
                ? ` (تم استبعاد ${summary.skippedHolidaysCount} يوم إجازة رسمية)`
                : '';
        setNotice(
            `تم توليد ${summary?.createdCount ?? 0} حصة لمجموعة "${genGroup.name}"${holidayNote}`,
        );
        await loadGroups();
    }

    // Courses handlers
    function openCreateCourse() {
        setCourseForm({
            ...EMPTY_COURSE,
            instructorId: instructorOptions[0]?.id || '',
        });
        setCourseFormError('');
        setCourseModal({});
    }

    function openEditCourse(course) {
        setCourseForm({
            instructorId: course.instructorId,
            subject: course.subject,
            academicYear: course.academicYear,
            fee: String(course.fee ?? ''),
            isActive: course.isActive,
        });
        setCourseFormError('');
        setCourseModal(course);
    }

    async function handleSaveCourse(e) {
        e.preventDefault();
        if (courseSaving) return;
        setCourseFormError('');
        setNotice('');

        if (!courseForm.instructorId) {
            setCourseFormError('يرجى اختيار المدرس');
            return;
        }
        if (!courseForm.subject.trim()) {
            setCourseFormError('اسم المادة مطلوب');
            return;
        }
        if (!courseForm.academicYear.trim()) {
            setCourseFormError('السنة الدراسية مطلوبة');
            return;
        }
        const fee = Number(courseForm.fee);
        if (courseForm.fee === '' || Number.isNaN(fee) || fee < 0) {
            setCourseFormError('قيمة الاشتراك غير صالحة');
            return;
        }

        const wasEditing = Boolean(courseModal?.id);
        const body = {
            instructorId: courseForm.instructorId,
            subject: courseForm.subject.trim(),
            academicYear: courseForm.academicYear.trim(),
            fee,
            isActive: courseForm.isActive,
        };

        const result = await submitCourse(async () => {
            if (wasEditing) await updateCourse(courseModal.id, body);
            else await createCourse(body);
        });

        if (!result.submitted) return;
        if (result.error) {
            setCourseFormError(safeSubmissionMessage(result.error, 'تعذر حفظ المادة'));
            return;
        }

        setCourseModal(null);
        setNotice(wasEditing ? 'تم تحديث المادة الدراسية' : 'تم إضافة المادة الدراسية');
        await Promise.all([loadCourses(), loadReferenceLists()]);
    }

    // Instructors handlers
    function openCreateInstructor() {
        setInstructorForm({ ...EMPTY_INSTRUCTOR });
        setInstructorFormError('');
        setInstructorModal({});
    }

    function openEditInstructor(instructor) {
        setInstructorForm({
            name: instructor.user?.name || '',
            phone: instructor.user?.phone || '',
            username: instructor.user?.username || '',
            password: '',
            subject: instructor.subject || '',
            payType: instructor.payType || 'PERCENTAGE',
            payValue: String(instructor.payValue ?? '0'),
            bio: instructor.bio || '',
            isActive: instructor.isActive,
        });
        setInstructorFormError('');
        setInstructorModal(instructor);
    }

    async function handleSaveInstructor(e) {
        e.preventDefault();
        if (instructorSaving) return;
        setInstructorFormError('');
        setNotice('');

        const wasEditing = Boolean(instructorModal?.id);

        if (!instructorForm.name.trim()) {
            setInstructorFormError('اسم المدرس مطلوب');
            return;
        }
        if (!isValidEgyptianPhone(instructorForm.phone)) {
            setInstructorFormError('أدخل رقم موبايل مصري صحيح (01xxxxxxxxx)');
            return;
        }
        if (!wasEditing && instructorForm.password.length < 12) {
            setInstructorFormError('كلمة المرور يجب أن تكون 12 حرفاً على الأقل');
            return;
        }
        if (!instructorForm.subject.trim()) {
            setInstructorFormError('التخصص / المادة مطلوب');
            return;
        }
        const payValue = Number(instructorForm.payValue);
        if (Number.isNaN(payValue) || payValue < 0) {
            setInstructorFormError('قيمة الأجر غير صالحة');
            return;
        }
        if (instructorForm.payType === 'PERCENTAGE' && payValue > 100) {
            setInstructorFormError('النسبة المئوية يجب ألا تتجاوز 100%');
            return;
        }

        const body = {
            name: instructorForm.name.trim(),
            phone: instructorForm.phone.trim(),
            username: instructorForm.username.trim() || null,
            subject: instructorForm.subject.trim(),
            payType: instructorForm.payType,
            payValue,
            bio: instructorForm.bio.trim() || null,
            isActive: instructorForm.isActive,
            ...(!wasEditing ? { password: instructorForm.password } : {}),
        };

        const result = await submitInstructor(async () => {
            if (wasEditing) await updateInstructor(instructorModal.id, body);
            else await createInstructor(body);
        });

        if (!result.submitted) return;
        if (result.error) {
            setInstructorFormError(failedSubmissionMessage(result.error, 'تعذر حفظ بيانات المدرس'));
            return;
        }

        setInstructorModal(null);
        setNotice(wasEditing ? 'تم تحديث بيانات المدرس' : 'تم إضافة المدرس بنجاح');
        await Promise.all([loadInstructors(), loadReferenceLists()]);
    }

    const groupColumns = [
        {
            key: 'name',
            header: 'المجموعة والمادة',
            render: (g) => (
                <div>
                    <div className="font-bold text-ink-900">{g.name}</div>
                    <div className="text-xs text-ink-600">
                        {g.course?.subject} — {g.course?.academicYear}
                    </div>
                </div>
            ),
        },
        {
            key: 'instructor',
            header: 'المدرس',
            render: (g) => g.course?.instructor?.user?.name || '—',
        },
        {
            key: 'room',
            header: 'الفرع والقاعة',
            render: (g) => (
                <div>
                    <div className="font-medium text-ink-900">{g.room?.name || '—'}</div>
                    <div className="text-xs text-ink-600">{g.room?.branch?.name || ''}</div>
                </div>
            ),
        },
        {
            key: 'schedule',
            header: 'المواعيد',
            render: (g) => (
                <div className="space-y-1">
                    <div className="flex flex-wrap gap-1">
                        {(g.daysOfWeek || []).map((d) => (
                            <span
                                key={d}
                                className="rounded bg-brand-50 px-1.5 py-0.5 text-xs font-semibold text-brand-700"
                            >
                                {DAY_LABEL_MAP[d] ?? d}
                            </span>
                        ))}
                    </div>
                    <div dir="ltr" className="inline-block text-xs text-ink-600 tabular-nums">
                        {g.startTime} - {g.endTime}
                    </div>
                </div>
            ),
        },
        {
            key: 'capacity',
            header: 'السعة',
            render: (g) => (
                <span dir="ltr" className="inline-block tabular-nums">
                    {g._count?.enrollments ?? 0} / {g.capacity}
                </span>
            ),
        },
        {
            key: 'status',
            header: 'الحالة',
            render: (g) => (
                <Badge variant={g.isActive ? 'paid' : 'neutral'}>
                    {g.isActive ? 'نشطة' : 'معطلة'}
                </Badge>
            ),
        },
        {
            key: 'actions',
            header: 'إجراءات',
            render: (g) => (
                <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => openEditGroup(g)}>
                        <Pencil className="h-3.5 w-3.5" />
                        <span>تعديل</span>
                    </Button>
                    {g.isActive && (
                        <Button size="sm" variant="ghost" onClick={() => openGenerateModal(g)}>
                            <CalendarPlus className="h-3.5 w-3.5" />
                            <span>توليد الحصص</span>
                        </Button>
                    )}
                </div>
            ),
        },
    ];

    const courseColumns = [
        {
            key: 'subject',
            header: 'المادة',
            render: (c) => <span className="font-bold">{c.subject}</span>,
        },
        { key: 'academicYear', header: 'السنة الدراسية' },
        {
            key: 'instructor',
            header: 'المدرس',
            render: (c) => c.instructor?.user?.name || '—',
        },
        {
            key: 'fee',
            header: 'قيمة الاشتراك',
            render: (c) => <span className="tabular-nums font-semibold">{formatEgp(c.fee)}</span>,
        },
        {
            key: 'groups',
            header: 'المجموعات',
            render: (c) => <span className="tabular-nums">{c._count?.groups ?? 0}</span>,
        },
        {
            key: 'status',
            header: 'الحالة',
            render: (c) => (
                <Badge variant={c.isActive ? 'paid' : 'neutral'}>
                    {c.isActive ? 'نشطة' : 'معطلة'}
                </Badge>
            ),
        },
        {
            key: 'actions',
            header: 'إجراءات',
            render: (c) => (
                <Button size="sm" variant="secondary" onClick={() => openEditCourse(c)}>
                    <Pencil className="h-3.5 w-3.5" />
                    <span>تعديل</span>
                </Button>
            ),
        },
    ];

    const instructorColumns = [
        {
            key: 'name',
            header: 'المدرس',
            render: (ins) => (
                <div>
                    <div className="font-bold text-ink-900">{ins.user?.name || '—'}</div>
                    <div dir="ltr" className="inline-block text-xs text-ink-600 tabular-nums">
                        {ins.user?.phone || ''}
                    </div>
                </div>
            ),
        },
        { key: 'subject', header: 'التخصص' },
        {
            key: 'pay',
            header: 'نظام المحاسبة',
            render: (ins) => (
                <div className="text-xs">
                    <div className="font-semibold text-ink-900">
                        {PAY_TYPE_LABELS[ins.payType] || ins.payType}
                    </div>
                    <div className="text-ink-600 tabular-nums">{formatPayValue(ins)}</div>
                </div>
            ),
        },
        {
            key: 'courses',
            header: 'المواد',
            render: (ins) => <span className="tabular-nums">{ins._count?.courses ?? 0}</span>,
        },
        {
            key: 'status',
            header: 'الحالة',
            render: (ins) => (
                <Badge variant={ins.isActive ? 'paid' : 'neutral'}>
                    {ins.isActive ? 'نشط' : 'معطل'}
                </Badge>
            ),
        },
        {
            key: 'actions',
            header: 'إجراءات',
            render: (ins) => (
                <Button size="sm" variant="secondary" onClick={() => openEditInstructor(ins)}>
                    <Pencil className="h-3.5 w-3.5" />
                    <span>تعديل</span>
                </Button>
            ),
        },
    ];

    return (
        <div>
            <PageHeader
                title="المدرسون، المواد، والمجموعات"
                subtitle="إدارة المدرسين والمواد وجدولة المجموعات مع كشف تعارض القاعات والمدرسين تلقائياً"
                actions={
                    <>
                        {tab === 'groups' && (
                            <Button onClick={openCreateGroup}>
                                <Plus className="h-4 w-4" />
                                <span>إضافة مجموعة</span>
                            </Button>
                        )}
                        {tab === 'courses' && (
                            <Button onClick={openCreateCourse}>
                                <Plus className="h-4 w-4" />
                                <span>إضافة مادة</span>
                            </Button>
                        )}
                        {tab === 'instructors' && (
                            <Button onClick={openCreateInstructor}>
                                <Plus className="h-4 w-4" />
                                <span>إضافة مدرس</span>
                            </Button>
                        )}
                    </>
                }
            />

            {/* Tabs */}
            <div
                role="tablist"
                aria-label="أقسام الإدارة الأكاديمية"
                className="mb-4 flex flex-wrap gap-2 border-b border-surface-border pb-3"
            >
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'groups'}
                    onClick={() => setTab('groups')}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                        tab === 'groups'
                            ? 'bg-brand-600 text-white'
                            : 'bg-surface-card text-ink-700 border border-surface-border hover:bg-surface-muted'
                    }`}
                >
                    <Users className="h-4 w-4" />
                    <span>المجموعات</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'courses'}
                    onClick={() => setTab('courses')}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                        tab === 'courses'
                            ? 'bg-brand-600 text-white'
                            : 'bg-surface-card text-ink-700 border border-surface-border hover:bg-surface-muted'
                    }`}
                >
                    <BookOpen className="h-4 w-4" />
                    <span>المواد الدراسية</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'instructors'}
                    onClick={() => setTab('instructors')}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                        tab === 'instructors'
                            ? 'bg-brand-600 text-white'
                            : 'bg-surface-card text-ink-700 border border-surface-border hover:bg-surface-muted'
                    }`}
                >
                    <GraduationCap className="h-4 w-4" />
                    <span>المدرسون</span>
                </button>
            </div>

            {notice && (
                <div
                    role="status"
                    className="mb-4 rounded-lg border border-status-paid/30 bg-status-paid-bg px-4 py-3 text-sm font-semibold text-status-paid-text"
                >
                    {notice}
                </div>
            )}
            {error && (
                <div
                    role="alert"
                    className="mb-4 rounded-lg border border-status-due/30 bg-status-due-bg px-4 py-3 text-sm font-semibold text-status-due-text"
                >
                    {error}
                </div>
            )}

            {/* TAB 1: GROUPS */}
            {tab === 'groups' && (
                <>
                    <Card className="mb-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <Input
                                label="بحث"
                                placeholder="ابحث باسم المجموعة، المادة، المدرس..."
                                value={groupsSearch}
                                onChange={(e) => {
                                    setGroupsSearch(e.target.value);
                                    setGroupsPage(1);
                                }}
                            />
                            <Select
                                label="الفرع"
                                placeholder="كل الفروع"
                                value={groupBranchFilter}
                                onChange={(e) => {
                                    setGroupBranchFilter(e.target.value);
                                    setGroupsPage(1);
                                }}
                                options={branches.map((b) => ({ value: b.id, label: b.name }))}
                            />
                            <Select
                                label="الحالة"
                                placeholder="الكل"
                                value={groupActiveFilter}
                                onChange={(e) => {
                                    setGroupActiveFilter(e.target.value);
                                    setGroupsPage(1);
                                }}
                                options={[
                                    { value: 'true', label: 'نشطة' },
                                    { value: 'false', label: 'معطلة' },
                                ]}
                            />
                        </div>
                    </Card>

                    {groupsLoading ? (
                        <Card>
                            <div role="status" className="py-10 text-center text-sm text-ink-600">
                                جاري التحميل...
                            </div>
                        </Card>
                    ) : groups.length === 0 ? (
                        <Card>
                            <EmptyState
                                icon={Users}
                                title="لا توجد مجموعات"
                                description="أضف مجموعة جديدة واختر القاعة والأيام والموعد"
                            />
                        </Card>
                    ) : (
                        <>
                            <Table columns={groupColumns} rows={groups} />
                            <PaginationBar
                                meta={groupsMeta}
                                page={groupsPage}
                                onPageChange={setGroupsPage}
                            />
                        </>
                    )}
                </>
            )}

            {/* TAB 2: COURSES */}
            {tab === 'courses' && (
                <>
                    <Card className="mb-4">
                        <Input
                            label="بحث"
                            placeholder="ابحث باسم المادة، السنة الدراسية، أو المدرس..."
                            value={coursesSearch}
                            onChange={(e) => {
                                setCoursesSearch(e.target.value);
                                setCoursesPage(1);
                            }}
                        />
                    </Card>

                    {coursesLoading ? (
                        <Card>
                            <div role="status" className="py-10 text-center text-sm text-ink-600">
                                جاري التحميل...
                            </div>
                        </Card>
                    ) : courses.length === 0 ? (
                        <Card>
                            <EmptyState
                                icon={BookOpen}
                                title="لا توجد مواد دراسية"
                                description="أضف مادة دراسية واربطها بمدرس وحدد قيمة الاشتراك"
                            />
                        </Card>
                    ) : (
                        <>
                            <Table columns={courseColumns} rows={courses} />
                            <PaginationBar
                                meta={coursesMeta}
                                page={coursesPage}
                                onPageChange={setCoursesPage}
                            />
                        </>
                    )}
                </>
            )}

            {/* TAB 3: INSTRUCTORS */}
            {tab === 'instructors' && (
                <>
                    <Card className="mb-4">
                        <Input
                            label="بحث"
                            placeholder="ابحث باسم المدرس، رقم الموبايل، أو التخصص..."
                            value={instructorsSearch}
                            onChange={(e) => {
                                setInstructorsSearch(e.target.value);
                                setInstructorsPage(1);
                            }}
                        />
                    </Card>

                    {instructorsLoading ? (
                        <Card>
                            <div role="status" className="py-10 text-center text-sm text-ink-600">
                                جاري التحميل...
                            </div>
                        </Card>
                    ) : instructors.length === 0 ? (
                        <Card>
                            <EmptyState
                                icon={GraduationCap}
                                title="لا يوجد مدرسون"
                                description="أضف مدرساً جديداً لربطه بالمواد والمجموعات"
                            />
                        </Card>
                    ) : (
                        <>
                            <Table columns={instructorColumns} rows={instructors} />
                            <PaginationBar
                                meta={instructorsMeta}
                                page={instructorsPage}
                                onPageChange={setInstructorsPage}
                            />
                        </>
                    )}
                </>
            )}

            {/* MODAL: CREATE/EDIT GROUP */}
            <Modal
                open={Boolean(groupModal)}
                onClose={() => setGroupModal(null)}
                title={groupModal?.id ? 'تعديل المجموعة' : 'إضافة مجموعة جديدة'}
                maxWidth="max-w-xl"
            >
                <form onSubmit={handleSaveGroup} className="space-y-4">
                    <ConflictAlert message={groupFormError} conflicts={groupConflicts} />

                    <Input
                        label="اسم المجموعة"
                        required
                        placeholder="مثال: رياضيات 3 ثانوي — مجموعة أ"
                        value={groupForm.name}
                        onChange={(e) => setGroupForm((f) => ({ ...f, name: e.target.value }))}
                    />

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Select
                            label="الفرع"
                            placeholder="اختر الفرع"
                            required
                            value={groupForm.branchId}
                            onChange={(e) => handleGroupBranchChange(e.target.value)}
                            options={branches.map((b) => ({ value: b.id, label: b.name }))}
                        />

                        <Select
                            label="القاعة"
                            placeholder={roomsLoading ? 'جاري تحميل القاعات...' : 'اختر القاعة'}
                            required
                            value={groupForm.roomId}
                            onChange={(e) =>
                                setGroupForm((f) => ({ ...f, roomId: e.target.value }))
                            }
                            disabled={roomsLoading || !groupForm.branchId}
                            options={branchRooms.map((r) => ({
                                value: r.id,
                                label: `${r.name} (سعة ${r.capacity})`,
                            }))}
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Select
                            label="المادة الدراسية والمدرس"
                            placeholder="اختر المادة"
                            required
                            value={groupForm.courseId}
                            onChange={(e) =>
                                setGroupForm((f) => ({ ...f, courseId: e.target.value }))
                            }
                            options={courseOptions.map((c) => ({
                                value: c.id,
                                label: `${c.subject} (${c.academicYear}) — ${c.instructor?.user?.name || ''}`,
                            }))}
                        />

                        <Select
                            label="الفصل الدراسي (اختياري)"
                            placeholder="بدون فصل محدد"
                            value={groupForm.academicTermId}
                            onChange={(e) =>
                                setGroupForm((f) => ({ ...f, academicTermId: e.target.value }))
                            }
                            options={terms.map((t) => ({
                                value: t.id,
                                label: `${t.name} (${t.year})`,
                            }))}
                        />
                    </div>

                    <div>
                        <span className="mb-1.5 block text-xs font-semibold text-ink-700">
                            أيام الحصص الأسبوعية
                        </span>
                        <div className="flex flex-wrap gap-2">
                            {WEEK_DAYS.map((day) => {
                                const selected = groupForm.daysOfWeek.includes(day.value);
                                return (
                                    <button
                                        key={day.value}
                                        type="button"
                                        aria-pressed={selected}
                                        onClick={() => toggleGroupDay(day.value)}
                                        className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                                            selected
                                                ? 'border-brand-600 bg-brand-600 text-white'
                                                : 'border-surface-border bg-surface-bg text-ink-700 hover:bg-surface-muted'
                                        }`}
                                    >
                                        {day.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <Input
                            label="وقت البداية"
                            type="time"
                            dir="ltr"
                            required
                            value={groupForm.startTime}
                            onChange={(e) =>
                                setGroupForm((f) => ({ ...f, startTime: e.target.value }))
                            }
                        />
                        <Input
                            label="وقت النهاية"
                            type="time"
                            dir="ltr"
                            required
                            value={groupForm.endTime}
                            onChange={(e) =>
                                setGroupForm((f) => ({ ...f, endTime: e.target.value }))
                            }
                        />
                        <Input
                            label="السعة القصوى"
                            type="number"
                            min={1}
                            required
                            dir="ltr"
                            value={groupForm.capacity}
                            onChange={(e) =>
                                setGroupForm((f) => ({ ...f, capacity: e.target.value }))
                            }
                        />
                    </div>

                    {(() => {
                        const selectedRoom = branchRooms.find((r) => r.id === groupForm.roomId);
                        if (selectedRoom && Number(groupForm.capacity) > selectedRoom.capacity) {
                            return (
                                <p className="text-xs font-medium text-status-late-text">
                                    تنبيه: السعة الفعلية للتسكين ستُقيّد بسعة القاعة (
                                    {selectedRoom.capacity} طالب) حسب قواعد النظام.
                                </p>
                            );
                        }
                        return null;
                    })()}

                    {groupModal?.id && (
                        <label className="flex items-center gap-2 text-sm font-medium text-ink-800">
                            <input
                                type="checkbox"
                                checked={groupForm.isActive}
                                onChange={(e) =>
                                    setGroupForm((f) => ({ ...f, isActive: e.target.checked }))
                                }
                            />
                            <span>المجموعة نشطة</span>
                        </label>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setGroupModal(null)}
                        >
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={groupSaving}>
                            {groupSaving ? 'جاري الحفظ...' : 'حفظ المجموعة'}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: GENERATE SESSIONS */}
            <Modal
                open={Boolean(genGroup)}
                onClose={() => setGenGroup(null)}
                title="توليد الحصص تلقائياً"
                subtitle={genGroup ? `${genGroup.name} — ${genGroup.room?.name || ''}` : ''}
            >
                <form onSubmit={handleGenerateSessions} className="space-y-4">
                    {genError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-status-due/30 bg-status-due-bg px-3 py-2 text-xs font-semibold text-status-due-text"
                        >
                            {genError}
                        </div>
                    )}

                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => setGenMode('range')}
                            className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                                genMode === 'range'
                                    ? 'border-brand-600 bg-brand-50 text-brand-700'
                                    : 'border-surface-border text-ink-700'
                            }`}
                        >
                            نطاق تاريخ مخصص
                        </button>
                        <button
                            type="button"
                            onClick={() => setGenMode('term')}
                            className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                                genMode === 'term'
                                    ? 'border-brand-600 bg-brand-50 text-brand-700'
                                    : 'border-surface-border text-ink-700'
                            }`}
                        >
                            فصل دراسي كامل
                        </button>
                    </div>

                    {genMode === 'range' ? (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <Input
                                label="من تاريخ"
                                type="date"
                                dir="ltr"
                                required
                                value={genForm.fromDate}
                                onChange={(e) =>
                                    setGenForm((f) => ({ ...f, fromDate: e.target.value }))
                                }
                            />
                            <Input
                                label="إلى تاريخ"
                                type="date"
                                dir="ltr"
                                required
                                value={genForm.toDate}
                                onChange={(e) =>
                                    setGenForm((f) => ({ ...f, toDate: e.target.value }))
                                }
                            />
                        </div>
                    ) : (
                        <Select
                            label="الفصل الدراسي"
                            placeholder="اختر الفصل الدراسي"
                            required
                            value={genForm.academicTermId}
                            onChange={(e) =>
                                setGenForm((f) => ({ ...f, academicTermId: e.target.value }))
                            }
                            options={terms.map((t) => ({
                                value: t.id,
                                label: `${t.name} (${t.year})`,
                            }))}
                        />
                    )}

                    <p className="text-xs text-ink-600">
                        يتم استبعاد أيام الإجازات الرسمية المسجلة في التقويم تلقائياً، وتحويل التوقيت
                        من القاهرة إلى UTC.
                    </p>

                    <div className="flex justify-end gap-2 pt-2">
                        <Button type="button" variant="secondary" onClick={() => setGenGroup(null)}>
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={generating}>
                            {generating ? 'جاري التوليد...' : 'توليد الحصص'}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: CREATE/EDIT COURSE */}
            <Modal
                open={Boolean(courseModal)}
                onClose={() => setCourseModal(null)}
                title={courseModal?.id ? 'تعديل المادة الدراسية' : 'إضافة مادة دراسية'}
            >
                <form onSubmit={handleSaveCourse} className="space-y-4">
                    {courseFormError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-status-due/30 bg-status-due-bg px-3 py-2 text-xs font-semibold text-status-due-text"
                        >
                            {courseFormError}
                        </div>
                    )}

                    <Select
                        label="المدرس"
                        placeholder="اختر المدرس"
                        required
                        value={courseForm.instructorId}
                        onChange={(e) =>
                            setCourseForm((f) => ({ ...f, instructorId: e.target.value }))
                        }
                        options={instructorOptions.map((ins) => ({
                            value: ins.id,
                            label: `${ins.user?.name || ''} — ${ins.subject}`,
                        }))}
                    />

                    <Input
                        label="اسم المادة"
                        required
                        placeholder="مثال: الفيزياء"
                        value={courseForm.subject}
                        onChange={(e) => setCourseForm((f) => ({ ...f, subject: e.target.value }))}
                    />

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Input
                            label="السنة الدراسية"
                            required
                            placeholder="مثال: الثالث الثانوي"
                            value={courseForm.academicYear}
                            onChange={(e) =>
                                setCourseForm((f) => ({ ...f, academicYear: e.target.value }))
                            }
                        />
                        <Input
                            label="قيمة الاشتراك (ج.م)"
                            type="number"
                            step="0.01"
                            min={0}
                            dir="ltr"
                            required
                            value={courseForm.fee}
                            onChange={(e) => setCourseForm((f) => ({ ...f, fee: e.target.value }))}
                        />
                    </div>

                    {courseModal?.id && (
                        <label className="flex items-center gap-2 text-sm font-medium text-ink-800">
                            <input
                                type="checkbox"
                                checked={courseForm.isActive}
                                onChange={(e) =>
                                    setCourseForm((f) => ({ ...f, isActive: e.target.checked }))
                                }
                            />
                            <span>المادة نشطة</span>
                        </label>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setCourseModal(null)}
                        >
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={courseSaving}>
                            {courseSaving ? 'جاري الحفظ...' : 'حفظ المادة'}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: CREATE/EDIT INSTRUCTOR */}
            <Modal
                open={Boolean(instructorModal)}
                onClose={() => setInstructorModal(null)}
                title={instructorModal?.id ? 'تعديل بيانات المدرس' : 'إضافة مدرس جديد'}
                maxWidth="max-w-xl"
            >
                <form onSubmit={handleSaveInstructor} className="space-y-4">
                    {instructorFormError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-status-due/30 bg-status-due-bg px-3 py-2 text-xs font-semibold text-status-due-text"
                        >
                            {instructorFormError}
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Input
                            label="اسم المدرس"
                            required
                            value={instructorForm.name}
                            onChange={(e) =>
                                setInstructorForm((f) => ({ ...f, name: e.target.value }))
                            }
                        />
                        <Input
                            label="رقم الموبايل"
                            required
                            dir="ltr"
                            placeholder="01012345678"
                            value={instructorForm.phone}
                            onChange={(e) =>
                                setInstructorForm((f) => ({ ...f, phone: e.target.value }))
                            }
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Input
                            label="البريد الإلكتروني (اختياري)"
                            type="email"
                            dir="ltr"
                            value={instructorForm.username}
                            onChange={(e) =>
                                setInstructorForm((f) => ({ ...f, username: e.target.value }))
                            }
                        />
                        {!instructorModal?.id ? (
                            <Input
                                label="كلمة المرور (12 حرفاً على الأقل)"
                                type="password"
                                dir="ltr"
                                required
                                value={instructorForm.password}
                                onChange={(e) =>
                                    setInstructorForm((f) => ({ ...f, password: e.target.value }))
                                }
                            />
                        ) : (
                            <Input
                                label="التخصص / المادة"
                                required
                                value={instructorForm.subject}
                                onChange={(e) =>
                                    setInstructorForm((f) => ({ ...f, subject: e.target.value }))
                                }
                            />
                        )}
                    </div>

                    {!instructorModal?.id && (
                        <Input
                            label="التخصص / المادة"
                            required
                            placeholder="مثال: رياضيات"
                            value={instructorForm.subject}
                            onChange={(e) =>
                                setInstructorForm((f) => ({ ...f, subject: e.target.value }))
                            }
                        />
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Select
                            label="نظام المحاسبة"
                            value={instructorForm.payType}
                            onChange={(e) =>
                                setInstructorForm((f) => ({ ...f, payType: e.target.value }))
                            }
                            options={[
                                { value: 'PERCENTAGE', label: 'نسبة مئوية (%)' },
                                { value: 'PER_SESSION', label: 'بالحصة (ج.م)' },
                                { value: 'MONTHLY_SALARY', label: 'راتب شهري (ج.م)' },
                            ]}
                        />

                        <Input
                            label={
                                instructorForm.payType === 'PERCENTAGE'
                                    ? 'النسبة (%)'
                                    : 'القيمة (ج.م)'
                            }
                            type="number"
                            step="0.01"
                            min={0}
                            dir="ltr"
                            required
                            value={instructorForm.payValue}
                            onChange={(e) =>
                                setInstructorForm((f) => ({ ...f, payValue: e.target.value }))
                            }
                        />
                    </div>

                    <Input
                        label="نبذة مختصرة (اختياري)"
                        value={instructorForm.bio}
                        onChange={(e) => setInstructorForm((f) => ({ ...f, bio: e.target.value }))}
                    />

                    {instructorModal?.id && (
                        <label className="flex items-center gap-2 text-sm font-medium text-ink-800">
                            <input
                                type="checkbox"
                                checked={instructorForm.isActive}
                                onChange={(e) =>
                                    setInstructorForm((f) => ({
                                        ...f,
                                        isActive: e.target.checked,
                                    }))
                                }
                            />
                            <span>حساب المدرس نشط</span>
                        </label>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setInstructorModal(null)}
                        >
                            إلغاء
                        </Button>
                        <Button type="submit" disabled={instructorSaving}>
                            {instructorSaving ? 'جاري الحفظ...' : 'حفظ المدرس'}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
