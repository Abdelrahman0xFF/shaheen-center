const ACADEMIC_YEAR_LABELS = {
    '1_PREP': 'الأول الإعدادي',
    '2_PREP': 'الثاني الإعدادي',
    '3_PREP': 'الثالث الإعدادي',
    '1_SEC': 'الأول الثانوي',
    '2_SEC': 'الثاني الثانوي',
    '3_SEC': 'الثالث الثانوي',
};

export function formatAcademicYear(value) {
    if (!value) return '—';
    return ACADEMIC_YEAR_LABELS[value] || value;
}
