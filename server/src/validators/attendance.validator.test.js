import { describe, expect, it } from 'vitest';
import { receptionSessionsQuerySchema, scanAttendanceSchema } from './attendance.validator.js';

const validToken = 'A'.repeat(32);

describe('attendance.validator', () => {
    describe('scanAttendanceSchema', () => {
        it('accepts a valid session id and 32-character Base64URL token', () => {
            const parsed = scanAttendanceSchema.parse({
                sessionId: 'session-1',
                qrToken: validToken,
            });

            expect(parsed).toEqual({ sessionId: 'session-1', qrToken: validToken });
        });

        it('trims surrounding whitespace from the session id and token', () => {
            const parsed = scanAttendanceSchema.parse({
                sessionId: '  session-1  ',
                qrToken: `  ${validToken}  `,
            });

            expect(parsed).toEqual({ sessionId: 'session-1', qrToken: validToken });
        });

        it('accepts Base64URL hyphen and underscore characters', () => {
            const parsed = scanAttendanceSchema.parse({
                sessionId: 'session-1',
                qrToken: `${'A'.repeat(30)}-_`,
            });

            expect(parsed.qrToken).toHaveLength(32);
        });

        it('rejects a missing session id', () => {
            const result = scanAttendanceSchema.safeParse({ qrToken: validToken });

            expect(result.success).toBe(false);
        });

        it('rejects an empty session id', () => {
            const result = scanAttendanceSchema.safeParse({
                sessionId: '   ',
                qrToken: validToken,
            });

            expect(result.success).toBe(false);
        });

        it.each([31, 33])('rejects a QR token with length %i', (length) => {
            const result = scanAttendanceSchema.safeParse({
                sessionId: 'session-1',
                qrToken: 'A'.repeat(length),
            });

            expect(result.success).toBe(false);
        });

        it.each(['!', '+', '/', '='])('rejects the non-Base64URL character %s', (character) => {
            const result = scanAttendanceSchema.safeParse({
                sessionId: 'session-1',
                qrToken: `${'A'.repeat(31)}${character}`,
            });

            expect(result.success).toBe(false);
        });
    });

    describe('receptionSessionsQuerySchema', () => {
        it('applies default pagination when no query is provided', () => {
            const parsed = receptionSessionsQuerySchema.parse({});

            expect(parsed).toEqual({ page: 1, limit: 20 });
        });

        it('accepts a real calendar date and coerces pagination values', () => {
            const parsed = receptionSessionsQuerySchema.parse({
                date: '2026-12-05',
                page: '2',
                limit: '50',
                search: '  رياضيات  ',
            });

            expect(parsed).toEqual({
                date: '2026-12-05',
                page: 2,
                limit: 50,
                search: 'رياضيات',
            });
        });

        it.each(['2026-02-30', '2026-13-01', 'not-a-date', ''])(
            'rejects the invalid date %s',
            (date) => {
                const result = receptionSessionsQuerySchema.safeParse({ date });

                expect(result.success).toBe(false);
            },
        );

        it.each(['0', '-1', '1.5'])('rejects the invalid page value %s', (page) => {
            const result = receptionSessionsQuerySchema.safeParse({ page });

            expect(result.success).toBe(false);
        });

        it.each(['0', '-1', '101', '1.5'])('rejects the invalid limit value %s', (limit) => {
            const result = receptionSessionsQuerySchema.safeParse({ limit });

            expect(result.success).toBe(false);
        });

        it('rejects a search term longer than 100 characters', () => {
            const result = receptionSessionsQuerySchema.safeParse({ search: 'x'.repeat(101) });

            expect(result.success).toBe(false);
        });
    });
});
