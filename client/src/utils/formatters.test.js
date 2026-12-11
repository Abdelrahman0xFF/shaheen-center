import { describe, expect, it } from 'vitest';
import { formatDateCairo, formatTimeCairo } from './formatters';

describe('Cairo formatters', () => {
    it.each([
        ['null', null],
        ['undefined', undefined],
        ['an empty string', ''],
        ['an invalid string', 'not-a-date'],
        ['an empty object', {}],
        ['an invalid Date', new Date('invalid')],
    ])('returns the fallback for %s timestamps', (_label, value) => {
        expect(formatDateCairo(value)).toBe('—');
        expect(formatTimeCairo(value)).toBe('—');
    });

    it('formats valid timestamps without throwing', () => {
        expect(formatDateCairo('2026-12-08T16:05:00.000Z')).not.toBe('—');
        expect(formatTimeCairo('2026-12-08T16:05:00.000Z')).not.toBe('—');
    });
});
