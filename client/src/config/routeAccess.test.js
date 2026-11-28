import { describe, expect, it } from 'vitest';
import { canAccessPath, roleLanding, rolesForPath } from './routeAccess';

describe('routeAccess', () => {
    it('matches parameterized paths like /students/:id', () => {
        expect(rolesForPath('/students/abc-123')).toEqual([
            'ADMIN',
            'BRANCH_MANAGER',
            'SECRETARY',
            'INSTRUCTOR',
        ]);
        expect(canAccessPath('INSTRUCTOR', '/students/abc-123')).toBe(true);
        expect(canAccessPath('STUDENT', '/students/abc-123')).toBe(false);
    });

    it('denies unknown or root paths so post-login falls back to roleLanding', () => {
        expect(rolesForPath('/')).toBeNull();
        expect(canAccessPath('SECRETARY', '/')).toBe(false);
        expect(canAccessPath('STUDENT', '/unknown')).toBe(false);
    });

    it('returns the expected landing route per role', () => {
        expect(roleLanding('ADMIN')).toBe('/dashboard');
        expect(roleLanding('SECRETARY')).toBe('/reception');
        expect(roleLanding('INSTRUCTOR')).toBe('/sessions');
        expect(roleLanding('STUDENT')).toBe('/my');
    });
});
