import { describe, expect, it } from 'vitest';
import {
    createGroupSchema,
    generateSessionsSchema,
    updateGroupSchema,
} from './groups.validator.js';
import { cancelSessionSchema, rescheduleSessionSchema } from './sessions.validator.js';

describe('groups & sessions validators', () => {
    it('normalizes and deduplicates daysOfWeek on createGroupSchema', () => {
        const parsed = createGroupSchema.parse({
            courseId: 'c1',
            roomId: 'r1',
            name: 'مجموعة أ',
            daysOfWeek: [3, 0, 3],
            startTime: '16:00',
            endTime: '18:00',
            capacity: '25',
        });

        expect(parsed.daysOfWeek).toEqual([0, 3]);
        expect(parsed.capacity).toBe(25);
    });

    it('rejects groups where startTime >= endTime', () => {
        const res = createGroupSchema.safeParse({
            courseId: 'c1',
            roomId: 'r1',
            name: 'مجموعة أ',
            daysOfWeek: [0],
            startTime: '18:00',
            endTime: '16:00',
            capacity: 25,
        });

        expect(res.success).toBe(false);
    });

    it('rejects empty updateGroupSchema payload and partial range in generateSessionsSchema', () => {
        expect(updateGroupSchema.safeParse({}).success).toBe(false);
        expect(generateSessionsSchema.safeParse({ fromDate: '2026-11-01' }).success).toBe(false);
        expect(
            generateSessionsSchema.safeParse({
                fromDate: '2026-11-10',
                toDate: '2026-11-01',
            }).success,
        ).toBe(false);
    });

    it('validates cancelSessionSchema and rescheduleSessionSchema', () => {
        expect(cancelSessionSchema.safeParse({ reason: ' ' }).success).toBe(false);
        expect(cancelSessionSchema.safeParse({ reason: 'ظروف طارئة' }).success).toBe(true);
        expect(
            rescheduleSessionSchema.safeParse({
                date: '2026-11-30',
                startTime: '18:00',
                endTime: '18:00',
            }).success,
        ).toBe(false);
    });
});
