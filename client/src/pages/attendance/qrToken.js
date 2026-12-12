export const QR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export function normalizeQrToken(value) {
    return typeof value === 'string' ? value.trim() : '';
}

export function isValidQrToken(value) {
    return QR_TOKEN_PATTERN.test(normalizeQrToken(value));
}
