import { describe, expect, it } from 'vitest';
import {
    INSTRUCTOR_PAY_TYPES,
    createInstructorSchema,
    instructorIdParamSchema,
    listInstructorsQuerySchema,
    updateInstructorSchema,
} from './instructors.validator.js';

const baseCreate = {
    name: 'أ. محمود',
    phone: '01012345678',
    password: 'StrongPassword123',
    subject: 'الرياضيات',
};

function issuePaths(result) {
    return result.error.issues.map((issue) => issue.path.join('.'));
}

describe('instructors.validator', () => {
    describe('createInstructorSchema', () => {
        it('accepts a new-account payload and applies the documented defaults', () => {
            const parsed = createInstructorSchema.parse(baseCreate);

            expect(parsed.payType).toBe('PERCENTAGE');
            expect(parsed.payValue).toBe(0);
            expect(parsed.isActive).toBe(true);
            expect(parsed.phone).toBe('01012345678');
            expect(parsed.bio).toBeUndefined();
        });

        it('requires name, phone and password when no userId is supplied', () => {
            const res = createInstructorSchema.safeParse({ subject: 'الرياضيات' });

            expect(res.success).toBe(false);
            expect(issuePaths(res)).toEqual(expect.arrayContaining(['name', 'phone', 'password']));
        });

        it('does not require name, phone or password when linking an existing userId', () => {
            const parsed = createInstructorSchema.parse({ userId: 'user-1', subject: 'الفيزياء' });

            expect(parsed.userId).toBe('user-1');
            expect(parsed.name).toBeUndefined();
            expect(parsed.phone).toBeUndefined();
        });

        it('normalises every accepted Egyptian phone form and rejects invalid numbers', () => {
            for (const phone of [
                '01012345678',
                '+201012345678',
                '00201012345678',
                '201012345678',
                '0101 234 5678',
            ]) {
                expect(createInstructorSchema.parse({ ...baseCreate, phone }).phone).toBe(
                    '01012345678',
                );
            }

            for (const phone of ['0101234567', '02012345678', 'not-a-phone']) {
                expect(createInstructorSchema.safeParse({ ...baseCreate, phone }).success).toBe(
                    false,
                );
            }
        });

        it('lower-cases usernames and maps empty/blank values to null', () => {
            expect(
                createInstructorSchema.parse({ ...baseCreate, username: ' Teacher@Example.COM ' })
                    .username,
            ).toBe('teacher@example.com');
            expect(
                createInstructorSchema.parse({ ...baseCreate, username: '' }).username,
            ).toBeNull();
            expect(
                createInstructorSchema.parse({ ...baseCreate, username: null }).username,
            ).toBeNull();
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, username: 'not-an-email' })
                    .success,
            ).toBe(false);
        });

        it('enforces the 12-character minimum and 72-byte bcrypt ceiling on passwords', () => {
            // 11 characters -> below the minimum.
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, password: 'ElevenChars' })
                    .success,
            ).toBe(false);

            // Exactly 12 characters -> accepted.
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, password: 'TwelveChars1' })
                    .success,
            ).toBe(true);

            // 36 Arabic characters = 72 UTF-8 bytes -> exactly at the ceiling.
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, password: 'ا'.repeat(36) })
                    .success,
            ).toBe(true);

            // 37 Arabic characters = 74 UTF-8 bytes -> over the ceiling.
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, password: 'ا'.repeat(37) })
                    .success,
            ).toBe(false);
        });

        it('applies subject length boundaries (2..120)', () => {
            expect(createInstructorSchema.safeParse({ ...baseCreate, subject: 'ا' }).success).toBe(
                false,
            );
            expect(createInstructorSchema.safeParse({ ...baseCreate, subject: 'اب' }).success).toBe(
                true,
            );
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, subject: 'ا'.repeat(120) })
                    .success,
            ).toBe(true);
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, subject: 'ا'.repeat(121) })
                    .success,
            ).toBe(false);
        });

        it('restricts payType to the declared enum', () => {
            expect(INSTRUCTOR_PAY_TYPES).toEqual(['PERCENTAGE', 'PER_SESSION', 'MONTHLY_SALARY']);
            for (const payType of INSTRUCTOR_PAY_TYPES) {
                expect(
                    createInstructorSchema.safeParse({ ...baseCreate, payType, payValue: 0 })
                        .success,
                ).toBe(true);
            }
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, payType: 'HOURLY', payValue: 0 })
                    .success,
            ).toBe(false);
        });

        it('applies payValue boundaries (0..9999999.99) and rejects non-numeric input', () => {
            // PER_SESSION isolates the numeric boundaries from the PERCENTAGE <= 100 rule.
            const perSession = { ...baseCreate, payType: 'PER_SESSION' };

            expect(createInstructorSchema.safeParse({ ...perSession, payValue: -1 }).success).toBe(
                false,
            );
            expect(createInstructorSchema.safeParse({ ...perSession, payValue: 0 }).success).toBe(
                true,
            );
            expect(
                createInstructorSchema.safeParse({ ...perSession, payValue: 9999999.99 }).success,
            ).toBe(true);
            expect(
                createInstructorSchema.safeParse({ ...perSession, payValue: 10000000 }).success,
            ).toBe(false);
            expect(
                createInstructorSchema.safeParse({ ...perSession, payValue: 'abc' }).success,
            ).toBe(false);
        });

        it('rejects PERCENTAGE above 100 but allows the same value for other pay types', () => {
            expect(
                createInstructorSchema.safeParse({
                    ...baseCreate,
                    payType: 'PERCENTAGE',
                    payValue: 100,
                }).success,
            ).toBe(true);
            expect(
                createInstructorSchema.safeParse({
                    ...baseCreate,
                    payType: 'PERCENTAGE',
                    payValue: 100.01,
                }).success,
            ).toBe(false);
            expect(
                createInstructorSchema.safeParse({
                    ...baseCreate,
                    payType: 'PER_SESSION',
                    payValue: 500,
                }).success,
            ).toBe(true);
        });

        it('applies the bio length ceiling (500)', () => {
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, bio: 'ا'.repeat(500) }).success,
            ).toBe(true);
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, bio: 'ا'.repeat(501) }).success,
            ).toBe(false);
        });

        it('rejects string isActive values because the body schema does not coerce', () => {
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, isActive: 'true' }).success,
            ).toBe(false);
            expect(
                createInstructorSchema.safeParse({ ...baseCreate, isActive: false }).success,
            ).toBe(true);
        });
    });

    describe('updateInstructorSchema', () => {
        it('rejects an empty payload', () => {
            expect(updateInstructorSchema.safeParse({}).success).toBe(false);
        });

        it('accepts a single-field payload', () => {
            expect(updateInstructorSchema.safeParse({ isActive: false }).success).toBe(true);
            expect(updateInstructorSchema.safeParse({ subject: 'الفيزياء' }).success).toBe(true);
        });

        it('rejects PERCENTAGE above 100 when both fields are present', () => {
            expect(
                updateInstructorSchema.safeParse({ payType: 'PERCENTAGE', payValue: 101 }).success,
            ).toBe(false);
        });

        it('defers the effective-payType check to the service when payType is omitted', () => {
            // The schema cannot know the stored payType, so a bare payValue is accepted here.
            // instructors.service.updateInstructor re-checks the effective type (see service test).
            expect(updateInstructorSchema.safeParse({ payValue: 101 }).success).toBe(true);
        });
    });

    describe('listInstructorsQuerySchema', () => {
        it('applies pagination defaults', () => {
            expect(listInstructorsQuerySchema.parse({})).toMatchObject({
                page: 1,
                limit: 20,
                search: '',
            });
        });

        it('enforces pagination boundaries (page >= 1, 1 <= limit <= 100)', () => {
            expect(listInstructorsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
            expect(listInstructorsQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
            expect(listInstructorsQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
            expect(listInstructorsQuerySchema.parse({ limit: '100' }).limit).toBe(100);
        });

        it('maps the isActive query enum and rejects unknown values', () => {
            expect(listInstructorsQuerySchema.parse({ isActive: 'true' }).isActive).toBe(true);
            expect(listInstructorsQuerySchema.parse({ isActive: '1' }).isActive).toBe(true);
            expect(listInstructorsQuerySchema.parse({ isActive: 'false' }).isActive).toBe(false);
            expect(listInstructorsQuerySchema.parse({ isActive: '0' }).isActive).toBe(false);
            expect(listInstructorsQuerySchema.safeParse({ isActive: 'yes' }).success).toBe(false);
        });

        it('bounds the subject filter and the search term', () => {
            expect(listInstructorsQuerySchema.safeParse({ subject: 'ا'.repeat(120) }).success).toBe(
                true,
            );
            expect(listInstructorsQuerySchema.safeParse({ subject: 'ا'.repeat(121) }).success).toBe(
                false,
            );
            expect(listInstructorsQuerySchema.safeParse({ search: 'ا'.repeat(200) }).success).toBe(
                true,
            );
            expect(listInstructorsQuerySchema.safeParse({ search: 'ا'.repeat(201) }).success).toBe(
                false,
            );
        });
    });

    describe('instructorIdParamSchema', () => {
        it('rejects an empty or oversized id', () => {
            expect(instructorIdParamSchema.safeParse({ id: '' }).success).toBe(false);
            expect(instructorIdParamSchema.safeParse({ id: 'a'.repeat(129) }).success).toBe(false);
        });

        it('accepts a normal id', () => {
            expect(instructorIdParamSchema.parse({ id: 'ins-1' }).id).toBe('ins-1');
        });
    });
});
