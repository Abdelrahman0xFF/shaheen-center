import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jsQR from 'jsqr';
import { CameraQrScanner } from './CameraQrScanner';

vi.mock('jsqr', () => ({ default: vi.fn() }));

const TOKEN = 'A'.repeat(32);
const OTHER_TOKEN = 'B'.repeat(32);

let rafCallback = null;
let rafSequence = 0;
let now = 1000;
let getUserMedia;
let cancelAnimationFrameMock;

function createStream() {
    const track = { stop: vi.fn(), onended: null };
    const stream = { getTracks: () => [track] };
    return { stream, track };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

async function renderActiveScanner() {
    const onToken = vi.fn();
    const onClose = vi.fn();
    const view = render(<CameraQrScanner onToken={onToken} onClose={onClose} />);

    await screen.findByText('الكاميرا تعمل. وجّه الكارت داخل إطار الكاميرا.');
    await waitFor(() => expect(rafCallback).toEqual(expect.any(Function)));

    const video = screen.getByLabelText('معاينة كاميرا مسح QR');
    Object.defineProperty(video, 'readyState', { configurable: true, get: () => 4 });
    Object.defineProperty(video, 'videoWidth', { configurable: true, get: () => 640 });
    Object.defineProperty(video, 'videoHeight', { configurable: true, get: () => 480 });

    return { ...view, onToken, onClose };
}

function runFrame({ result = null, advance = 200 } = {}) {
    now += advance;
    jsQR.mockReturnValue(result);
    act(() => {
        rafCallback();
    });
}

beforeEach(() => {
    rafCallback = null;
    rafSequence = 0;
    now = 1000;
    jsQR.mockReset();

    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.stubGlobal(
        'requestAnimationFrame',
        vi.fn((callback) => {
            rafCallback = callback;
            rafSequence += 1;
            return rafSequence;
        }),
    );
    cancelAnimationFrameMock = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrameMock);

    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
        configurable: true,
        get: () => 4,
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'videoWidth', {
        configurable: true,
        get: () => 640,
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'videoHeight', {
        configurable: true,
        get: () => 480,
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage: vi.fn(),
        getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4) })),
    });

    getUserMedia = vi.fn(() => Promise.resolve(createStream().stream));
    Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia },
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('CameraQrScanner', () => {
    it('requests the rear camera only when mounted', async () => {
        const { stream } = createStream();
        getUserMedia.mockResolvedValue(stream);

        await renderActiveScanner();

        expect(getUserMedia).toHaveBeenCalledWith({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
        });
        expect(screen.getByLabelText('معاينة كاميرا مسح QR')).toBeInTheDocument();
    });

    it('falls back to the default camera when facingMode is unsupported', async () => {
        const { stream } = createStream();
        getUserMedia
            .mockRejectedValueOnce(
                Object.assign(new Error('unsupported constraint'), {
                    name: 'OverconstrainedError',
                }),
            )
            .mockResolvedValueOnce(stream);

        await renderActiveScanner();

        expect(getUserMedia).toHaveBeenCalledTimes(2);
        expect(getUserMedia).toHaveBeenLastCalledWith({ video: true, audio: false });
    });

    it('shows a clear Arabic message when camera permission is denied', async () => {
        getUserMedia.mockRejectedValueOnce(
            Object.assign(new Error('permission denied'), { name: 'NotAllowedError' }),
        );

        render(<CameraQrScanner onToken={vi.fn()} onClose={vi.fn()} />);

        expect(await screen.findByText('تم رفض إذن الكاميرا')).toBeInTheDocument();
        expect(screen.getByText(/فعّل إذن الكاميرا من إعدادات المتصفح/)).toBeInTheDocument();
    });

    it('shows a clear Arabic message when the camera API is unavailable', async () => {
        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: undefined,
        });

        render(<CameraQrScanner onToken={vi.fn()} onClose={vi.fn()} />);

        expect(await screen.findByText('المتصفح لا يدعم الكاميرا')).toBeInTheDocument();
        expect(screen.getByText(/استخدم متصفحاً حديثاً أو قارئ USB/)).toBeInTheDocument();
    });

    it('decodes a valid token, trims it, and emits it once while it stays visible', async () => {
        const { onToken } = await renderActiveScanner();

        runFrame({ result: { data: `  ${TOKEN}  ` } });
        runFrame({ result: { data: TOKEN } });

        expect(onToken).toHaveBeenCalledTimes(1);
        expect(onToken).toHaveBeenCalledWith(TOKEN);
    });

    it('can emit the same token again after it has been absent for the grace period', async () => {
        const { onToken } = await renderActiveScanner();

        runFrame({ result: { data: TOKEN } });
        runFrame({ result: null });
        runFrame({ result: null, advance: 1100 });
        runFrame({ result: { data: TOKEN } });

        expect(onToken).toHaveBeenCalledTimes(2);
    });

    it('shows an Arabic warning and does not submit invalid QR payloads', async () => {
        const { onToken } = await renderActiveScanner();

        runFrame({ result: { data: 'short-token' } });

        expect(onToken).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent(
            'تم قراءة رمز غير صالح. تأكد من كارت الطالب.',
        );
    });

    it('accepts a different valid token after the first one disappears', async () => {
        const { onToken } = await renderActiveScanner();

        runFrame({ result: { data: TOKEN } });
        runFrame({ result: null });
        runFrame({ result: null, advance: 1100 });
        runFrame({ result: { data: OTHER_TOKEN } });

        expect(onToken).toHaveBeenNthCalledWith(1, TOKEN);
        expect(onToken).toHaveBeenNthCalledWith(2, OTHER_TOKEN);
    });

    it('stops every stream track and cancels decoding on unmount', async () => {
        const { stream, track } = createStream();
        getUserMedia.mockResolvedValue(stream);
        const onToken = vi.fn();
        const view = render(<CameraQrScanner onToken={onToken} onClose={vi.fn()} />);

        await screen.findByText('الكاميرا تعمل. وجّه الكارت داخل إطار الكاميرا.');
        expect(track.stop).not.toHaveBeenCalled();

        view.unmount();

        expect(track.stop).toHaveBeenCalledTimes(1);
        expect(cancelAnimationFrameMock).toHaveBeenCalled();
    });

    it('stops a stream that resolves after the component unmounts', async () => {
        const pending = deferred();
        const { stream, track } = createStream();
        getUserMedia.mockReturnValue(pending.promise);
        const view = render(<CameraQrScanner onToken={vi.fn()} onClose={vi.fn()} />);

        view.unmount();

        await act(async () => {
            pending.resolve(stream);
        });

        await waitFor(() => expect(track.stop).toHaveBeenCalledTimes(1));
    });

    it('shows an Arabic error and stops the camera when decoding fails', async () => {
        const { stream, track } = createStream();
        getUserMedia.mockResolvedValue(stream);
        await renderActiveScanner();

        vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
        runFrame({ result: null });

        expect(await screen.findByText('تعذر قراءة رمز QR')).toBeInTheDocument();
        expect(track.stop).toHaveBeenCalled();
    });

    it('shows an Arabic error when the camera track ends unexpectedly', async () => {
        const { stream, track } = createStream();
        getUserMedia.mockResolvedValue(stream);
        await renderActiveScanner();

        act(() => {
            track.onended();
        });

        expect(await screen.findByText('توقفت الكاميرا')).toBeInTheDocument();
    });
});
