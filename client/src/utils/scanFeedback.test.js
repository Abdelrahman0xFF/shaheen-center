import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    __resetScanAudioContextForTests,
    emitScanFeedback,
    getScanSoundEnabled,
    isScanSoundSupported,
    playScanFeedbackSound,
    SCAN_SOUND_STORAGE_KEY,
    setScanSoundEnabled,
    vibrateScanFeedback,
} from './scanFeedback';

function createFakeAudioContext() {
    const oscillators = [];
    const gains = [];

    const context = {
        state: 'running',
        currentTime: 1,
        destination: {},
        resume: vi.fn(() => Promise.resolve()),
        createOscillator: vi.fn(() => {
            const oscillator = {
                type: 'sine',
                frequency: { setValueAtTime: vi.fn() },
                connect: vi.fn(),
                start: vi.fn(),
                stop: vi.fn(),
            };
            oscillators.push(oscillator);
            return oscillator;
        }),
        createGain: vi.fn(() => {
            const gain = {
                gain: {
                    setValueAtTime: vi.fn(),
                    exponentialRampToValueAtTime: vi.fn(),
                },
                connect: vi.fn(),
            };
            gains.push(gain);
            return gain;
        }),
    };

    const Constructor = vi.fn(function FakeAudioContext() {
        return context;
    });

    return { Constructor, context, oscillators, gains };
}

function setVibrate(value) {
    Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        value,
    });
}

beforeEach(() => {
    __resetScanAudioContextForTests();
    window.localStorage.clear();
});

afterEach(() => {
    __resetScanAudioContextForTests();
    vi.unstubAllGlobals();
    delete navigator.vibrate;
    window.localStorage.clear();
});

describe('scan sound preference', () => {
    it('defaults to enabled when no preference is stored', () => {
        expect(getScanSoundEnabled()).toBe(true);
    });

    it('persists the muted preference and reads it back', () => {
        setScanSoundEnabled(false);

        expect(window.localStorage.getItem(SCAN_SOUND_STORAGE_KEY)).toBe('off');
        expect(getScanSoundEnabled()).toBe(false);

        setScanSoundEnabled(true);

        expect(window.localStorage.getItem(SCAN_SOUND_STORAGE_KEY)).toBe('on');
        expect(getScanSoundEnabled()).toBe(true);
    });

    it('falls back to enabled when localStorage read throws', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('storage blocked');
        });

        expect(getScanSoundEnabled()).toBe(true);
    });

    it('does not throw when localStorage write throws', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('storage blocked');
        });

        expect(() => setScanSoundEnabled(false)).not.toThrow();
    });
});

describe('scan sound playback', () => {
    it('reports support when an AudioContext constructor exists', () => {
        vi.stubGlobal('AudioContext', createFakeAudioContext().Constructor);

        expect(isScanSoundSupported()).toBe(true);
    });

    it('reports no support when AudioContext is unavailable', () => {
        vi.stubGlobal('AudioContext', undefined);

        expect(isScanSoundSupported()).toBe(false);
        expect(playScanFeedbackSound('success')).toBe(false);
    });

    it('plays a two-tone success sound', () => {
        const fake = createFakeAudioContext();
        vi.stubGlobal('AudioContext', fake.Constructor);

        expect(playScanFeedbackSound('success')).toBe(true);
        expect(fake.context.createOscillator).toHaveBeenCalledTimes(2);
        expect(fake.context.createGain).toHaveBeenCalledTimes(2);
        fake.oscillators.forEach((oscillator) => {
            expect(oscillator.start).toHaveBeenCalled();
            expect(oscillator.stop).toHaveBeenCalled();
        });
    });

    it('plays a two-tone error sound', () => {
        const fake = createFakeAudioContext();
        vi.stubGlobal('AudioContext', fake.Constructor);

        expect(playScanFeedbackSound('error')).toBe(true);
        expect(fake.context.createOscillator).toHaveBeenCalledTimes(2);
    });

    it('does nothing when sound is disabled', () => {
        const fake = createFakeAudioContext();
        vi.stubGlobal('AudioContext', fake.Constructor);

        expect(playScanFeedbackSound('success', { enabled: false })).toBe(false);
        expect(fake.Constructor).not.toHaveBeenCalled();
    });

    it('fails gracefully when the AudioContext constructor throws', () => {
        vi.stubGlobal(
            'AudioContext',
            vi.fn(() => {
                throw new Error('audio blocked');
            }),
        );

        expect(playScanFeedbackSound('success')).toBe(false);
    });

    it('fails gracefully when scheduling a tone throws', () => {
        const fake = createFakeAudioContext();
        fake.context.createOscillator.mockImplementation(() => {
            throw new Error('scheduling blocked');
        });
        vi.stubGlobal('AudioContext', fake.Constructor);

        expect(playScanFeedbackSound('success')).toBe(false);
    });

    it('handles a rejected resume call without throwing', () => {
        const fake = createFakeAudioContext();
        fake.context.state = 'suspended';
        fake.context.resume.mockReturnValue(Promise.reject(new Error('autoplay blocked')));
        vi.stubGlobal('AudioContext', fake.Constructor);

        expect(playScanFeedbackSound('success')).toBe(true);
    });
});

describe('scan vibration', () => {
    it('calls navigator.vibrate with a short duration', () => {
        const vibrate = vi.fn(() => true);
        setVibrate(vibrate);

        expect(vibrateScanFeedback()).toBe(true);
        expect(vibrate).toHaveBeenCalledWith(100);
    });

    it('returns false when vibration is unsupported', () => {
        delete navigator.vibrate;

        expect(vibrateScanFeedback()).toBe(false);
    });

    it('returns false when navigator.vibrate throws', () => {
        setVibrate(() => {
            throw new Error('vibration blocked');
        });

        expect(vibrateScanFeedback()).toBe(false);
    });
});

describe('combined scan feedback', () => {
    it('emits sound and vibration for a successful scan', () => {
        const fake = createFakeAudioContext();
        const vibrate = vi.fn(() => true);
        vi.stubGlobal('AudioContext', fake.Constructor);
        setVibrate(vibrate);

        expect(emitScanFeedback('success', { soundEnabled: true })).toEqual({
            soundPlayed: true,
            vibrated: true,
        });
        expect(vibrate).toHaveBeenCalledWith(100);
    });

    it('uses the error tone for duplicate scans', () => {
        const fake = createFakeAudioContext();
        vi.stubGlobal('AudioContext', fake.Constructor);

        expect(emitScanFeedback('duplicate', { soundEnabled: true }).soundPlayed).toBe(true);
        expect(fake.context.createOscillator).toHaveBeenCalledTimes(2);
    });

    it('keeps vibration working when sound is muted', () => {
        const fake = createFakeAudioContext();
        const vibrate = vi.fn(() => true);
        vi.stubGlobal('AudioContext', fake.Constructor);
        setVibrate(vibrate);

        expect(emitScanFeedback('error', { soundEnabled: false })).toEqual({
            soundPlayed: false,
            vibrated: true,
        });
        expect(fake.Constructor).not.toHaveBeenCalled();
        expect(vibrate).toHaveBeenCalledWith(100);
    });
});
