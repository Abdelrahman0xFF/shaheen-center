/**
 * Lightweight, dependency-free scan feedback for the reception screen.
 *
 * Sound uses the Web Audio API so no audio assets or packages are required.
 * Every browser capability is treated as optional: unsupported audio,
 * vibration, or storage must never interrupt attendance scanning.
 */

export const SCAN_SOUND_STORAGE_KEY = 'shaheen.reception.scanSound';

const SUCCESS_TONES = [
    { frequency: 880, start: 0, duration: 0.09, volume: 0.04 },
    { frequency: 1174.66, start: 0.1, duration: 0.11, volume: 0.04 },
];

const ERROR_TONES = [
    { frequency: 330, start: 0, duration: 0.12, volume: 0.045 },
    { frequency: 220, start: 0.14, duration: 0.17, volume: 0.045 },
];

let audioContext = null;

function getAudioContextConstructor() {
    if (typeof window === 'undefined') return null;
    return window.AudioContext || window.webkitAudioContext || null;
}

/**
 * Best-effort AudioContext accessor. Context creation is lazy so pages that
 * never scan do not allocate audio resources.
 */
function getAudioContext() {
    const AudioContextConstructor = getAudioContextConstructor();
    if (!AudioContextConstructor) return null;

    if (!audioContext || audioContext.state === 'closed') {
        try {
            audioContext = new AudioContextConstructor();
        } catch {
            audioContext = null;
        }
    }

    return audioContext;
}

function scheduleTone(context, tone, baseTime) {
    const startAt = baseTime + tone.start;
    const endAt = startAt + tone.duration;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(tone.frequency, startAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(tone.volume, startAt + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(startAt);
    oscillator.stop(endAt + 0.01);
}

export function isScanSoundSupported() {
    return Boolean(getAudioContextConstructor());
}

export function getScanSoundEnabled() {
    if (typeof window === 'undefined') return true;

    try {
        return window.localStorage.getItem(SCAN_SOUND_STORAGE_KEY) !== 'off';
    } catch {
        return true;
    }
}

export function setScanSoundEnabled(enabled) {
    if (typeof window === 'undefined') return;

    try {
        window.localStorage.setItem(SCAN_SOUND_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
        // Private browsing or blocked storage: keep the in-memory preference.
    }
}

/**
 * Plays a short success or error tone. Returns true only when the browser
 * accepted the audio scheduling attempt.
 */
export function playScanFeedbackSound(type = 'success', { enabled = true } = {}) {
    if (!enabled) return false;

    const context = getAudioContext();
    if (!context) return false;

    try {
        if (context.state === 'suspended' && typeof context.resume === 'function') {
            const resumeResult = context.resume();
            if (resumeResult && typeof resumeResult.catch === 'function') {
                resumeResult.catch(() => {});
            }
        }

        const tones = type === 'success' ? SUCCESS_TONES : ERROR_TONES;
        const baseTime = context.currentTime;

        tones.forEach((tone) => scheduleTone(context, tone, baseTime));
        return true;
    } catch {
        return false;
    }
}

export function vibrateScanFeedback(duration = 100) {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
        return false;
    }

    try {
        return navigator.vibrate(duration);
    } catch {
        return false;
    }
}

/**
 * Emits the combined sound + vibration feedback for a scan result.
 * `kind` is intentionally broad; duplicate scans use the error tone because
 * they are not a newly recorded attendance event.
 */
export function emitScanFeedback(
    kind,
    { soundEnabled = getScanSoundEnabled(), vibrate = true } = {},
) {
    const soundType = kind === 'success' ? 'success' : 'error';
    const soundPlayed = playScanFeedbackSound(soundType, { enabled: soundEnabled });
    const vibrated = vibrate ? vibrateScanFeedback(100) : false;

    return { soundPlayed, vibrated };
}

/** Test-only reset so the lazily created context does not leak between cases. */
export function __resetScanAudioContextForTests() {
    audioContext = null;
}
