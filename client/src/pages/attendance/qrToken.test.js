import { describe, expect, it } from 'vitest';
import { QR_TOKEN_PATTERN, isValidQrToken, normalizeQrToken } from './qrToken';

describe('qrToken', () => {
    it('exposes the 32-character Base64URL pattern', () => {
        expect(QR_TOKEN_PATTERN.test('A'.repeat(32))).toBe(true);
        expect(QR_TOKEN_PATTERN.test('A'.repeat(31))).toBe(false);
    });

    it('accepts 32 Base64URL characters', () => {
        expect(isValidQrToken('AbCdEfGhIjKlMnOpQrStUvWxYz012345')).toBe(true);
        expect(isValidQrToken('AbCdEfGhIjKlMnOpQrStUvWxYz0123-_')).toBe(true);
    });

    it('trims surrounding whitespace before validating', () => {
        expect(normalizeQrToken('  AbCdEfGhIjKlMnOpQrStUvWxYz012345  ')).toBe(
            'AbCdEfGhIjKlMnOpQrStUvWxYz012345',
        );
        expect(isValidQrToken('  AbCdEfGhIjKlMnOpQrStUvWxYz012345  ')).toBe(true);
    });

    it.each([
        ['empty', ''],
        ['null', null],
        ['undefined', undefined],
        ['too short', 'A'.repeat(31)],
        ['too long', 'A'.repeat(33)],
        ['invalid characters', `${'A'.repeat(31)}+`],
        ['internal whitespace', `${'A'.repeat(15)} ${'A'.repeat(16)}`],
    ])('rejects %s tokens', (_label, value) => {
        expect(isValidQrToken(value)).toBe(false);
    });
});
