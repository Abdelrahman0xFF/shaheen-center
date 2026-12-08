import { describe, expect, it } from 'vitest';
import {
    courseIdParamSchema,
    createCourseSchema,
    listCoursesQuerySchema,
    updateCourseSchema,
} from './courses.validator.js';

const baseCourse = {
    instructorId: 'ins-1',
    subject: 'الفيزياء',
    academicYear: '3 ثانوي',
    fee: 350,
};

describe('courses.validator', () => {
    describe('createCourseSchema', () => {
        it('accepts a valid payload with isActive defaulted to true', () => {
            const parsed = createCourseSchema.parse(baseCourse);

            expect(parsed).toMatchObject({ ...baseCourse, isActive: true });
        });

        it('requires instructorId, subject, academicYear and fee', () => {
            const res = createCourseSchema.safeParse({});

            expect(res.success).toBe(false);
            expect(res.error.issues.map((issue) => issue.path.join('.'))).toEqual(
                expect.arrayContaining(['instructorId', 'subject', 'academicYear', 'fee']),
            );
        });

        it('applies fee boundaries (0..9999999.99) and rejects non-numeric input', () => {
            expect(createCourseSchema.safeParse({ ...baseCourse, fee: -0.01 }).success).toBe(false);
            expect(createCourseSchema.safeParse({ ...baseCourse, fee: 0 }).success).toBe(true);
            expect(createCourseSchema.safeParse({ ...baseCourse, fee: 9999999.99 }).success).toBe(
                true,
            );
            expect(createCourseSchema.safeParse({ ...baseCourse, fee: 10000000 }).success).toBe(
                false,
            );
            expect(createCourseSchema.safeParse({ ...baseCourse, fee: 'abc' }).success).toBe(false);
        });

        it('coerces numeric strings for fee', () => {
            expect(createCourseSchema.parse({ ...baseCourse, fee: '350.5' }).fee).toBe(350.5);
        });

        it('applies subject length boundaries (2..120)', () => {
            expect(createCourseSchema.safeParse({ ...baseCourse, subject: 'ا' }).success).toBe(
                false,
            );
            expect(createCourseSchema.safeParse({ ...baseCourse, subject: 'اب' }).success).toBe(
                true,
            );
            expect(
                createCourseSchema.safeParse({ ...baseCourse, subject: 'ا'.repeat(120) }).success,
            ).toBe(true);
            expect(
                createCourseSchema.safeParse({ ...baseCourse, subject: 'ا'.repeat(121) }).success,
            ).toBe(false);
        });

        it('applies academicYear length boundaries (2..120)', () => {
            expect(createCourseSchema.safeParse({ ...baseCourse, academicYear: 'ا' }).success).toBe(
                false,
            );
            expect(
                createCourseSchema.safeParse({ ...baseCourse, academicYear: 'اب' }).success,
            ).toBe(true);
            expect(
                createCourseSchema.safeParse({ ...baseCourse, academicYear: 'ا'.repeat(120) })
                    .success,
            ).toBe(true);
            expect(
                createCourseSchema.safeParse({ ...baseCourse, academicYear: 'ا'.repeat(121) })
                    .success,
            ).toBe(false);
        });

        it('bounds instructorId (1..128)', () => {
            expect(createCourseSchema.safeParse({ ...baseCourse, instructorId: '' }).success).toBe(
                false,
            );
            expect(
                createCourseSchema.safeParse({ ...baseCourse, instructorId: 'a'.repeat(129) })
                    .success,
            ).toBe(false);
        });

        it('rejects string isActive values because the body schema does not coerce', () => {
            expect(createCourseSchema.safeParse({ ...baseCourse, isActive: 'true' }).success).toBe(
                false,
            );
            expect(createCourseSchema.safeParse({ ...baseCourse, isActive: false }).success).toBe(
                true,
            );
        });
    });

    describe('updateCourseSchema', () => {
        it('rejects an empty payload', () => {
            expect(updateCourseSchema.safeParse({}).success).toBe(false);
        });

        it('accepts single-field payloads', () => {
            expect(updateCourseSchema.safeParse({ fee: 0 }).success).toBe(true);
            expect(updateCourseSchema.safeParse({ isActive: false }).success).toBe(true);
            expect(updateCourseSchema.safeParse({ subject: 'الرياضيات' }).success).toBe(true);
        });

        it('rejects an out-of-range fee on update', () => {
            expect(updateCourseSchema.safeParse({ fee: -1 }).success).toBe(false);
            expect(updateCourseSchema.safeParse({ fee: 10000000 }).success).toBe(false);
        });
    });

    describe('listCoursesQuerySchema', () => {
        it('applies pagination defaults', () => {
            expect(listCoursesQuerySchema.parse({})).toMatchObject({
                page: 1,
                limit: 20,
                search: '',
            });
        });

        it('enforces pagination boundaries (page >= 1, 1 <= limit <= 100)', () => {
            expect(listCoursesQuerySchema.safeParse({ page: '0' }).success).toBe(false);
            expect(listCoursesQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
            expect(listCoursesQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
            expect(listCoursesQuerySchema.parse({ limit: '100' }).limit).toBe(100);
        });

        it('maps the isActive query enum and rejects unknown values', () => {
            expect(listCoursesQuerySchema.parse({ isActive: 'true' }).isActive).toBe(true);
            expect(listCoursesQuerySchema.parse({ isActive: '1' }).isActive).toBe(true);
            expect(listCoursesQuerySchema.parse({ isActive: 'false' }).isActive).toBe(false);
            expect(listCoursesQuerySchema.parse({ isActive: '0' }).isActive).toBe(false);
            expect(listCoursesQuerySchema.safeParse({ isActive: 'yes' }).success).toBe(false);
        });

        it('bounds the filter and search fields', () => {
            expect(
                listCoursesQuerySchema.safeParse({ academicYear: 'ا'.repeat(120) }).success,
            ).toBe(true);
            expect(
                listCoursesQuerySchema.safeParse({ academicYear: 'ا'.repeat(121) }).success,
            ).toBe(false);
            expect(
                listCoursesQuerySchema.safeParse({ instructorId: 'a'.repeat(128) }).success,
            ).toBe(true);
            expect(
                listCoursesQuerySchema.safeParse({ instructorId: 'a'.repeat(129) }).success,
            ).toBe(false);
            expect(listCoursesQuerySchema.safeParse({ search: 'ا'.repeat(200) }).success).toBe(
                true,
            );
            expect(listCoursesQuerySchema.safeParse({ search: 'ا'.repeat(201) }).success).toBe(
                false,
            );
        });
    });

    describe('courseIdParamSchema', () => {
        it('rejects an empty or oversized id', () => {
            expect(courseIdParamSchema.safeParse({ id: '' }).success).toBe(false);
            expect(courseIdParamSchema.safeParse({ id: 'a'.repeat(129) }).success).toBe(false);
        });

        it('accepts a normal id', () => {
            expect(courseIdParamSchema.parse({ id: 'crs-1' }).id).toBe('crs-1');
        });
    });
});
