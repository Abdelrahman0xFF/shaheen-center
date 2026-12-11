import { describe, expect, it } from 'vitest';
import { formatAcademicYear } from './attendanceLabels';

describe('formatAcademicYear', () => {
    it('maps known academic-year codes to Arabic labels', () => {
        expect(formatAcademicYear('3_SEC')).toBe('الثالث الثانوي');
        expect(formatAcademicYear('1_PREP')).toBe('الأول الإعدادي');
    });

    it('falls back to the raw value or a dash', () => {
        expect(formatAcademicYear('CUSTOM_YEAR')).toBe('CUSTOM_YEAR');
        expect(formatAcademicYear('')).toBe('—');
    });
});
