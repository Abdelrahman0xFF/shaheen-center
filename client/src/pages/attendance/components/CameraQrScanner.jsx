import { AlertTriangle, Camera, CameraOff, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Button } from '../../../components/ui';
import { isValidQrToken, normalizeQrToken } from '../qrToken';

const DECODE_INTERVAL_MS = 160;
const TOKEN_ABSENCE_RESET_MS = 1000;
const MAX_DECODE_WIDTH = 640;

const INVALID_TOKEN_MESSAGE = 'تم قراءة رمز غير صالح. تأكد من كارت الطالب.';

function cameraErrorFromException(error) {
    switch (error?.name) {
        case 'NotAllowedError':
        case 'PermissionDeniedError':
            return {
                code: 'CAMERA_PERMISSION_DENIED',
                title: 'تم رفض إذن الكاميرا',
                message: 'فعّل إذن الكاميرا من إعدادات المتصفح ثم حاول مرة أخرى.',
            };
        case 'NotFoundError':
        case 'DevicesNotFoundError':
            return {
                code: 'CAMERA_NOT_FOUND',
                title: 'لا توجد كاميرا متاحة',
                message: 'لم يتم العثور على كاميرا على هذا الجهاز. يمكنك استخدام قارئ USB.',
            };
        case 'NotReadableError':
        case 'TrackStartError':
            return {
                code: 'CAMERA_NOT_READABLE',
                title: 'تعذر تشغيل الكاميرا',
                message:
                    'قد تكون الكاميرا مستخدمة بواسطة تطبيق آخر. أغلق التطبيق الآخر وحاول مرة أخرى.',
            };
        case 'OverconstrainedError':
        case 'ConstraintNotSatisfiedError':
            return {
                code: 'CAMERA_CONSTRAINTS_UNSUPPORTED',
                title: 'إعدادات الكاميرا غير مدعومة',
                message: 'هذا الجهاز لا يدعم إعدادات الكاميرا المطلوبة. يمكنك استخدام قارئ USB.',
            };
        case 'SecurityError':
            return {
                code: 'CAMERA_INSECURE_CONTEXT',
                title: 'لا يمكن الوصول إلى الكاميرا',
                message: 'افتح الصفحة عبر HTTPS أو localhost للسماح باستخدام الكاميرا.',
            };
        default:
            return {
                code: 'CAMERA_START_FAILED',
                title: 'تعذر تشغيل الكاميرا',
                message: 'تحقق من إذن الكاميرا وحاول مرة أخرى. يمكنك استخدام قارئ USB.',
            };
    }
}

function stopTracks(stream) {
    stream?.getTracks?.().forEach((track) => {
        track.onended = null;
        track.stop();
    });
}

function requestCameraStream() {
    const mediaDevices = navigator?.mediaDevices;

    if (!mediaDevices?.getUserMedia) {
        return Promise.reject(
            Object.assign(new Error('Camera API unavailable'), { name: 'NotSupportedError' }),
        );
    }

    const constraints = {
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
    };

    return mediaDevices.getUserMedia(constraints).catch((error) => {
        if (
            error?.name !== 'OverconstrainedError' &&
            error?.name !== 'ConstraintNotSatisfiedError'
        ) {
            throw error;
        }

        return mediaDevices.getUserMedia({ video: true, audio: false });
    });
}

export function CameraQrScanner({ onToken, onClose }) {
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const streamRef = useRef(null);
    const frameRef = useRef(null);
    const disposedRef = useRef(false);
    const onTokenRef = useRef(onToken);
    const lastTokenRef = useRef(null);
    const tokenMissingSinceRef = useRef(0);
    const lastDecodeAtRef = useRef(0);
    const [status, setStatus] = useState('starting');
    const [error, setError] = useState(null);
    const [invalidNotice, setInvalidNotice] = useState('');

    useEffect(() => {
        onTokenRef.current = onToken;
    }, [onToken]);

    const stopCamera = useCallback(() => {
        if (frameRef.current !== null) {
            cancelAnimationFrame(frameRef.current);
            frameRef.current = null;
        }

        const stream = streamRef.current;
        streamRef.current = null;
        stopTracks(stream);

        const video = videoRef.current;
        if (video) {
            video.pause();
            video.srcObject = null;
        }
    }, []);

    const handleDecodedToken = useCallback((rawValue) => {
        const token = normalizeQrToken(rawValue);
        if (!token || token === lastTokenRef.current) return;

        lastTokenRef.current = token;
        tokenMissingSinceRef.current = 0;

        if (isValidQrToken(token)) {
            setInvalidNotice('');
            onTokenRef.current?.(token);
            return;
        }

        setInvalidNotice(INVALID_TOKEN_MESSAGE);
    }, []);

    const handleNoToken = useCallback((now) => {
        if (!lastTokenRef.current) return;

        if (!tokenMissingSinceRef.current) {
            tokenMissingSinceRef.current = now;
            return;
        }

        if (now - tokenMissingSinceRef.current >= TOKEN_ABSENCE_RESET_MS) {
            lastTokenRef.current = null;
            tokenMissingSinceRef.current = 0;
            setInvalidNotice('');
        }
    }, []);

    const startDetectionLoop = useCallback(() => {
        const scanFrame = () => {
            if (disposedRef.current) return;

            const now = Date.now();
            const video = videoRef.current;
            const canvas = canvasRef.current;

            if (
                video &&
                canvas &&
                video.readyState >= 2 &&
                video.videoWidth > 0 &&
                video.videoHeight > 0 &&
                now - lastDecodeAtRef.current >= DECODE_INTERVAL_MS
            ) {
                lastDecodeAtRef.current = now;

                try {
                    const width = Math.min(video.videoWidth, MAX_DECODE_WIDTH);
                    const height = Math.max(
                        1,
                        Math.round((video.videoHeight / video.videoWidth) * width),
                    );

                    if (canvas.width !== width) canvas.width = width;
                    if (canvas.height !== height) canvas.height = height;

                    const context = canvas.getContext('2d', { willReadFrequently: true });
                    if (!context) {
                        throw new Error('Canvas 2D context unavailable');
                    }

                    context.drawImage(video, 0, 0, width, height);
                    const imageData = context.getImageData(0, 0, width, height);
                    const result = jsQR(imageData.data, width, height, {
                        inversionAttempts: 'dontInvert',
                    });

                    if (result?.data) {
                        handleDecodedToken(result.data);
                    } else {
                        handleNoToken(now);
                    }
                } catch {
                    stopCamera();
                    setStatus('error');
                    setError({
                        code: 'CAMERA_DECODE_FAILED',
                        title: 'تعذر قراءة رمز QR',
                        message:
                            'تم تشغيل الكاميرا لكن تعذر تحليل الصورة. أغلق الكاميرا وحاول مرة أخرى أو استخدم قارئ USB.',
                    });
                    return;
                }
            }

            frameRef.current = requestAnimationFrame(scanFrame);
        };

        frameRef.current = requestAnimationFrame(scanFrame);
    }, [handleDecodedToken, handleNoToken, stopCamera]);

    const handleTrackEnded = useCallback(() => {
        if (disposedRef.current) return;

        stopCamera();
        setStatus('error');
        setError({
            code: 'CAMERA_STOPPED',
            title: 'توقفت الكاميرا',
            message: 'انقطع تشغيل الكاميرا. أغلق الكاميرا وحاول مرة أخرى أو استخدم قارئ USB.',
        });
    }, [stopCamera]);

    useEffect(() => {
        let cancelled = false;

        disposedRef.current = false;
        setStatus('starting');
        setError(null);
        setInvalidNotice('');
        lastTokenRef.current = null;
        tokenMissingSinceRef.current = 0;
        lastDecodeAtRef.current = 0;

        async function startCamera() {
            let stream = null;

            try {
                stream = await requestCameraStream();

                if (cancelled) {
                    stopTracks(stream);
                    return;
                }

                if (!videoRef.current) {
                    stopTracks(stream);
                    return;
                }

                streamRef.current = stream;
                stream.getTracks().forEach((track) => {
                    track.onended = handleTrackEnded;
                });
                videoRef.current.srcObject = stream;
                await videoRef.current.play();

                if (cancelled) {
                    stopCamera();
                    return;
                }

                setStatus('active');
                startDetectionLoop();
            } catch (startError) {
                if (cancelled) {
                    stopTracks(stream);
                    return;
                }

                stopCamera();
                setStatus('error');
                setError(
                    startError?.name === 'NotSupportedError'
                        ? {
                              code: 'CAMERA_UNSUPPORTED',
                              title: 'المتصفح لا يدعم الكاميرا',
                              message:
                                  'استخدم متصفحاً حديثاً أو قارئ USB. قد تحتاج أيضاً إلى فتح الصفحة عبر HTTPS أو localhost.',
                          }
                        : cameraErrorFromException(startError),
                );
            }
        }

        startCamera();

        return () => {
            cancelled = true;
            disposedRef.current = true;
            stopCamera();
        };
    }, [handleTrackEnded, startDetectionLoop, stopCamera]);

    return (
        <section
            aria-label="مسح QR بالكاميرا"
            className="space-y-3 rounded-xl border border-surface-border bg-surface-muted p-3"
        >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-ink-900">
                        <Camera className="h-4 w-4 text-brand-600" aria-hidden="true" />
                        مسح QR بالكاميرا
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-600">
                        وجّه الكاميرا نحو كارت الطالب. لا يتم إرسال صورة الكاميرا إلى الخادم.
                    </p>
                </div>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onClose}
                    className="shrink-0"
                >
                    <CameraOff className="h-4 w-4" aria-hidden="true" />
                    إيقاف الكاميرا
                </Button>
            </div>

            <div className="relative overflow-hidden rounded-lg bg-black">
                <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    aria-label="معاينة كاميرا مسح QR"
                    className={`aspect-video w-full object-cover ${status === 'error' ? 'hidden' : ''}`}
                />
                {status === 'starting' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-sm font-medium text-white">
                        <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                        <span>جارٍ تشغيل الكاميرا...</span>
                    </div>
                )}
            </div>

            <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

            {status === 'active' && (
                <p role="status" className="text-sm font-medium text-status-paid-text">
                    الكاميرا تعمل. وجّه الكارت داخل إطار الكاميرا.
                </p>
            )}

            {invalidNotice && (
                <p
                    role="alert"
                    className="rounded-lg bg-status-late-bg px-3 py-2 text-sm font-medium text-status-late-text"
                >
                    {invalidNotice}
                </p>
            )}

            {status === 'error' && error && (
                <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg bg-status-due-bg px-3 py-2 text-sm text-status-due-text"
                >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                        <p className="font-bold">{error.title}</p>
                        <p>{error.message}</p>
                    </div>
                </div>
            )}
        </section>
    );
}
