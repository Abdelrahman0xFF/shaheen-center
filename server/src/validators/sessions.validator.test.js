import { describe, expect, it } from 'vitest';
import {
    cancelSessionSchema,
    listSessionsQuerySchema,
    rescheduleSessionSchema,
    sessionIdParamSchema,
} from './sessions.validator.js';

const validSlot = {
    date: '2026-11-30',
    startTime: '18:00',
    endTime: '20:00',
};

describe('sessions.validator', () => {
    describe('rescheduleSessionSchema', () => {
        it('accepts a valid slot', () => {
            const parsed = rescheduleSessionSchema.parse(validSlot);

            expect(parsed).toMatchObject(validSlot);
            expect(parsed.roomId).toBeUndefined();
        });

        it('rejects a zero-length slot (start === end)', () => {
            const res = rescheduleSessionSchema.safeParse({
                ...validSlot,
                startTime: '18:00',
                endTime: '18:00',
            });

            expect(res.success).toBe(false);
            expect(res.error.issues.map((issue) => issue.path.join('.'))).toContain('endTime');
        });

        it('rejects an inverted slot (start > end)', () => {
            expect(
                rescheduleSessionSchema.safeParse({
                    ...validSlot,
                    startTime: '20:00',
                    endTime: '18:00',
                }).success,
            ).toBe(false);
        });

        it('rejects impossible calendar dates and non-ISO formats', () => {
            for (const date of ['2026-02-30', '2026-13-01', '2026-04-31', '30-11-2026']) {
                expect(rescheduleSessionSchema.safeParse({ ...validSlot, date }).success).toBe(
                    false,
                );
            }
        });

        it('accepts a valid leap day and rejects the same day in a non-leap year', () => {
            expect(
                rescheduleSessionSchema.safeParse({ ...validSlot, date: '2028-02-29' }).success,
            ).toBe(true);
            expect(
                rescheduleSessionSchema.safeParse({ ...validSlot, date: '2027-02-29' }).success,
            ).toBe(false);
        });

        it('rejects malformed times (single-digit hour, 24:00, out-of-range minutes)', () => {
            for (const startTime of ['9:00', '24:00', '18:60', '18-00']) {
                expect(rescheduleSessionSchema.safeParse({ ...validSlot, startTime }).success).toBe(
                    false,
                );
            }
            expect(
                rescheduleSessionSchema.safeParse({
                    ...validSlot,
                    startTime: '23:59',
                    endTime: '23:59',
                }).success,
            ).toBe(false);
        });

        it('maps an empty roomId to undefined and keeps a real roomId', () => {
            expect(
                rescheduleSessionSchema.parse({ ...validSlot, roomId: '' }).roomId,
            ).toBeUndefined();
            expect(rescheduleSessionSchema.parse({ ...validSlot, roomId: 'room-2' }).roomId).toBe(
                'room-2',
            );
        });

        it('bounds the optional reason at 300 characters', () => {
            expect(
                rescheduleSessionSchema.safeParse({ ...validSlot, reason: 'ا'.repeat(300) })
                    .success,
            ).toBe(true);
            expect(
                rescheduleSessionSchema.safeParse({ ...validSlot, reason: 'ا'.repeat(301) })
                    .success,
            ).toBe(false);
        });

        it('requires date, startTime and endTime', () => {
            expect(rescheduleSessionSchema.safeParse({}).success).toBe(false);
            expect(
                rescheduleSessionSchema.safeParse({ date: validSlot.date, startTime: '18:00' })
                    .success,
            ).toBe(false);
        });
    });

    describe('cancelSessionSchema', () => {
        it('rejects a blank or one-character reason', () => {
            expect(cancelSessionSchema.safeParse({ reason: ' ' }).success).toBe(false);
            expect(cancelSessionSchema.safeParse({ reason: 'ا' }).success).toBe(false);
        });

        it('accepts a two-character reason and bounds it at 300 characters', () => {
            expect(cancelSessionSchema.safeParse({ reason: 'اب' }).success).toBe(true);
            expect(cancelSessionSchema.safeParse({ reason: 'ا'.repeat(300) }).success).toBe(true);
            expect(cancelSessionSchema.safeParse({ reason: 'ا'.repeat(301) }).success).toBe(false);
        });

        it('rejects a missing reason', () => {
            expect(cancelSessionSchema.safeParse({}).success).toBe(false);
        });
    });

    describe('listSessionsQuerySchema', () => {
        it('applies pagination defaults', () => {
            expect(listSessionsQuerySchema.parse({})).toMatchObject({ page: 1, limit: 20 });
        });

        it('enforces pagination boundaries (page >= 1, 1 <= limit <= 100)', () => {
            expect(listSessionsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
            expect(listSessionsQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
            expect(listSessionsQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
            expect(listSessionsQuerySchema.parse({ limit: '100' }).limit).toBe(100);
        });

        it('maps the today query enum and rejects unknown values', () => {
            expect(listSessionsQuerySchema.parse({ today: 'true' }).today).toBe(true);
            expect(listSessionsQuerySchema.parse({ today: '1' }).today).toBe(true);
            expect(listSessionsQuerySchema.parse({ today: 'false' }).today).toBe(false);
            expect(listSessionsQuerySchema.parse({ today: '0' }).today).toBe(false);
            expect(listSessionsQuerySchema.safeParse({ today: 'yes' }).success).toBe(false);
        });

        it('restricts status to the SessionStatus enum', () => {
            for (const status of ['SCHEDULED', 'CANCELLED', 'RESCHEDULED', 'CLOSED']) {
                expect(listSessionsQuerySchema.safeParse({ status }).success).toBe(true);
            }
            expect(listSessionsQuerySchema.safeParse({ status: 'DONE' }).success).toBe(false);
        });

        it('rejects impossible calendar dates and accepts a leap day', () => {
            expect(listSessionsQuerySchema.safeParse({ date: '2026-02-30' }).success).toBe(false);
            expect(listSessionsQuerySchema.safeParse({ date: '2028-02-29' }).success).toBe(true);
        });

        it('rejects an inverted from/to range but accepts an equal range', () => {
            const inverted = listSessionsQuerySchema.safeParse({
                from: '2026-12-10',
                to: '2026-12-01',
            });
            expect(inverted.success).toBe(false);
            expect(inverted.error.issues.map((issue) => issue.path.join('.'))).toContain('to');

            expect(
                listSessionsQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-01' }).success,
            ).toBe(true);
        });

        it('bounds the identifier filters at 128 characters', () => {
            for (const field of ['branchId', 'groupId', 'roomId', 'instructorId']) {
                expect(
                    listSessionsQuerySchema.safeParse({ [field]: 'a'.repeat(128) }).success,
                ).toBe(true);
                expect(
                    listSessionsQuerySchema.safeParse({ [field]: 'a'.repeat(129) }).success,
                ).toBe(false);
            }
        });
    });

    describe('sessionIdParamSchema', () => {
        it('rejects an empty or oversized id', () => {
            expect(sessionIdParamSchema.safeParse({ id: '' }).success).toBe(false);
            expect(sessionIdParamSchema.safeParse({ id: 'a'.repeat(129) }).success).toBe(false);
        });

        it('accepts a normal id', () => {
            expect(sessionIdParamSchema.parse({ id: 'sess-1' }).id).toBe('sess-1');
        });
    });
});
