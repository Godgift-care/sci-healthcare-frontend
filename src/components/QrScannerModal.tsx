'use client';

import { BrowserQRCodeReader } from '@zxing/browser';
import { useEffect, useRef, useState } from 'react';
import { Button, Modal } from '@/components/ui';
import { parsePresenceQrPayload } from '@/lib/presence-proof';
import { useLocaleContext } from '@/i18n/LocaleContext';

/**
 * The shape of the browser's `BarcodeDetector`, which TypeScript's DOM lib does
 * not declare yet. Declaring it once here is what keeps `(window as any)` out
 * of the scanner.
 */
type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
};

type BarcodeDetectorCtor = new (options: {
  formats: string[];
}) => BarcodeDetectorLike;

type CameraFacingMode = 'environment' | 'user';
type TrackCapabilitiesWithTorch = MediaTrackCapabilities & { torch?: boolean };
type TrackWithTorch = MediaStreamTrack & {
  getCapabilities?: () => TrackCapabilitiesWithTorch;
  applyConstraints: (constraints: {
    advanced: Array<MediaTrackConstraintSet & { torch: boolean }>;
  }) => Promise<void>;
};

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (voucherId: string, presenceSecret?: string) => void;
}

/**
 * Parses raw scanned data into a valid voucher ID.
 * Supports:
 * - Direct voucher ID (e.g. "42", "#42")
 * - URL path (e.g. "https://example.com/vouchers/42", "/vouchers/42?contract=...")
 * - JSON payload (e.g. {"id":"42", ...})
 */
export function extractVoucherId(scanned: string): string | null {
  const trimmed = scanned.trim();
  if (!trimmed) return null;

  // Case 0: a patient pass carrying a presence code (#285).
  const presence = parsePresenceQrPayload(trimmed);
  if (presence) return presence.voucherId;

  // Case 1: JSON payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && (parsed.id || parsed.voucherId)) {
        return String(parsed.id || parsed.voucherId).replace(/^#/, '');
      }
    } catch {
      // not JSON
    }
  }

  // Case 2: URL containing /vouchers/:id
  const urlMatch = trimmed.match(/\/vouchers\/([a-zA-Z0-9_-]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }

  // Case 3: Simple numeric or alphanumeric ID e.g. "123", "#123"
  const cleanId = trimmed.replace(/^#/, '');
  if (/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    return cleanId;
  }

  return null;
}

/** The presence code in a scanned patient pass, if it carried one (#285). */
export function extractPresenceSecret(scanned: string): string | null {
  return parsePresenceQrPayload(scanned)?.secret ?? null;
}

/**
 * Camera QR scanner modal: the native BarcodeDetector where available, with a
 * ZXing fallback (#4).
 * Works offline once loaded.
 */
export function QrScannerModal({ open, onClose, onScan }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  const [hasCamera, setHasCamera] = useState<boolean | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [facingMode, setFacingMode] =
    useState<CameraFacingMode>('environment');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [torchError, setTorchError] = useState<string | null>(null);
  const { t } = useLocaleContext();

  // Forget the previous session's camera and torch state when the modal
  // closes. Adjusted during render (React's pattern for resetting state on a
  // prop change) rather than in the effect, so closing does not cascade an
  // extra render through the stream effect.
  // A new stream (opening, flipping or picking a camera) starts from a clean
  // slate: unknown camera, no switch, no torch until the new track reports.
  const streamKey = open ? `${facingMode}|${selectedCameraId ?? ''}` : null;
  const [lastStreamKey, setLastStreamKey] = useState(streamKey);
  if (streamKey !== lastStreamKey) {
    setLastStreamKey(streamKey);
    if (streamKey !== null) {
      setHasCamera(null);
      setCanSwitchCamera(false);
      setTorchAvailable(false);
    }
  }

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setCanSwitchCamera(false);
      setCameraDevices([]);
      setSelectedCameraId(null);
      setTorchAvailable(false);
      setTorchEnabled(false);
      setTorchError(null);
    }
  }

  // Start camera stream when modal opens
  useEffect(() => {
    if (!open) {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      return;
    }

    let active = true;

    function handleDetected(rawValue: string) {
      const id = extractVoucherId(rawValue);
      if (id) {
        if (animationFrameRef.current !== null) {
          cancelAnimationFrame(animationFrameRef.current);
          animationFrameRef.current = null;
        }
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = null;
        }
        onScan(id, extractPresenceSecret(rawValue) ?? undefined);
      }
    }

    function startScanning() {
      const BarcodeDetectorClass =
        typeof window !== 'undefined'
          ? (window as Window & { BarcodeDetector?: BarcodeDetectorCtor })
              .BarcodeDetector
          : undefined;
      let detector: BarcodeDetectorLike | null = null;

      if (BarcodeDetectorClass) {
        try {
          detector = new BarcodeDetectorClass({ formats: ['qr_code'] });
        } catch {
          detector = null;
        }
      }

      const zxing = new BrowserQRCodeReader();
      const scanFrame = async () => {
        if (!active) return;
        const video = videoRef.current;
        if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) {
          animationFrameRef.current = requestAnimationFrame(scanFrame);
          return;
        }

        // Try native BarcodeDetector first
        if (detector) {
          try {
            const barcodes = await detector.detect(video);
            const firstBarcode = barcodes[0];
            if (firstBarcode?.rawValue) {
              handleDetected(firstBarcode.rawValue);
              return;
            }
          } catch {
            // Fall through to the ZXing fallback
          }
        }

        // Fallback: draw the frame to a canvas and decode it with ZXing, the
        // QR library the app already uses for patient backups.
        const canvas = canvasRef.current;
        if (canvas) {
          const width = video.videoWidth;
          const height = video.videoHeight;
          if (width > 0 && height > 0) {
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, width, height);
              try {
                const text = zxing.decodeFromCanvas(canvas).getText();
                if (text) {
                  handleDetected(text);
                  return;
                }
              } catch {
                // No QR code in this frame; keep scanning.
              }
            }
          }
        }

        animationFrameRef.current = requestAnimationFrame(scanFrame);
      };

      animationFrameRef.current = requestAnimationFrame(scanFrame);
    }

    async function startCamera() {
      setCameraError(null);
      setTorchError(null);
      setTorchEnabled(false);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setHasCamera(false);
        setCameraError('Camera access is not supported by your browser.');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              ...(selectedCameraId
                ? { deviceId: { exact: selectedCameraId } }
                : { facingMode: { ideal: facingMode } }),
              width: { ideal: 640 },
              height: { ideal: 480 },
            },
            audio: false,
          });
        } catch (err) {
          if (
            active &&
            selectedCameraId &&
            err instanceof Error &&
            (err.name === 'OverconstrainedError' ||
              err.name === 'NotFoundError')
          ) {
            setSelectedCameraId(null);
            return;
          }
          throw err;
        }

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        setHasCamera(true);
        const track = stream.getVideoTracks()[0] as TrackWithTorch | undefined;
        try {
          const capabilities = track?.getCapabilities?.() as
            | TrackCapabilitiesWithTorch
            | undefined;
          setTorchAvailable(capabilities?.torch === true);
        } catch {
          setTorchAvailable(false);
        }

        try {
          if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
            const devices = await navigator.mediaDevices.enumerateDevices();
            if (active) {
              const cameras = devices.filter(
                (device) => device.kind === 'videoinput',
              );
              setCameraDevices(cameras);
              setCanSwitchCamera(cameras.length > 1);
            }
          }
        } catch {
          if (active) {
            setCameraDevices([]);
            setCanSwitchCamera(false);
          }
        }

        if (!active) return;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          await videoRef.current.play();
          startScanning();
        }
      } catch (err) {
        if (!active) return;
        setHasCamera(false);
        setCanSwitchCamera(false);
        setCameraDevices([]);
        setTorchAvailable(false);
        const msg =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Camera permission was denied. You can enter the voucher ID manually below.'
              : err.message
            : 'Unable to access camera.';
        setCameraError(msg);
      }
    }

    void startCamera();

    const videoEl = videoRef.current;
    return () => {
      active = false;
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoEl) {
        videoEl.srcObject = null;
      }
    };
  }, [open, onScan, facingMode, selectedCameraId]);

  function switchCamera() {
    const currentId =
      selectedCameraId ??
      streamRef.current?.getVideoTracks()[0]?.getSettings().deviceId;
    const currentIndex = cameraDevices.findIndex(
      (device) => device.deviceId === currentId,
    );
    const next = cameraDevices[(currentIndex + 1) % cameraDevices.length];
    if (next?.deviceId) {
      setSelectedCameraId(next.deviceId);
      return;
    }
    setFacingMode((current) =>
      current === 'environment' ? 'user' : 'environment',
    );
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0] as
      | TrackWithTorch
      | undefined;
    if (!track || !torchAvailable) return;

    const next = !torchEnabled;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchEnabled(next);
      setTorchError(null);
    } catch {
      setTorchError(t('scanner.torchUnavailable'));
    }
  }

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const id = extractVoucherId(manualInput);
    if (id) {
      onScan(id);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t('scanner.title')}>
      <div className="space-y-4">
        <p className="text-xs text-[var(--color-ink-soft)]">
          {t('scanner.instructions')}
        </p>

        {/* Video Scanner Area */}
        <div className="relative mx-auto flex aspect-square w-full max-w-xs items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-[var(--color-line)] bg-black">
          <video
            ref={videoRef}
            className={`h-full w-full object-cover ${hasCamera ? '' : 'hidden'}`}
            muted
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Target Scanning Overlay */}
          {hasCamera && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-44 w-44 rounded-lg border-2 border-[var(--color-brand)] bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.3)]" />
            </div>
          )}

          {hasCamera && (canSwitchCamera || torchAvailable) && (
            <div className="absolute inset-x-2 bottom-2 z-10 flex justify-center gap-2">
              {canSwitchCamera && (
                <Button
                  type="button"
                  variant="ghost"
                  className="bg-white/95 px-3 py-1.5 text-xs text-slate-900"
                  onClick={switchCamera}
                >
                  {t('scanner.switchCamera')}
                </Button>
              )}
              {torchAvailable && (
                <Button
                  type="button"
                  variant="ghost"
                  className="bg-white/95 px-3 py-1.5 text-xs text-slate-900"
                  aria-pressed={torchEnabled}
                  onClick={() => void toggleTorch()}
                >
                  {torchEnabled ? t('scanner.torchOff') : t('scanner.torchOn')}
                </Button>
              )}
            </div>
          )}

          {hasCamera === false && (
            <div className="space-y-2 p-4 text-center text-xs text-white">
              <p>{cameraError || t('scanner.cameraUnavailable')}</p>
            </div>
          )}

          {hasCamera === null && (
            <div className="animate-pulse text-xs text-white/70 motion-reduce:animate-none">
              {t('scanner.requestingCamera')}
            </div>
          )}
        </div>
        {torchError && (
          <p role="alert" className="text-xs text-[var(--color-danger)]">
            {torchError}
          </p>
        )}

        {/* Manual Fallback Input */}
        <form
          onSubmit={handleManualSubmit}
          className="space-y-2 border-t border-[var(--color-line)] pt-2"
        >
          <label
            htmlFor="manual-voucher-id"
            className="block text-xs font-medium text-[var(--color-ink-soft)]"
          >
            {t('scanner.manualPrompt')}
          </label>
          <div className="flex gap-2">
            <input
              id="manual-voucher-id"
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder={t('scanner.manualPlaceholder')}
              className="mono flex-1 rounded-lg border border-[var(--color-line)] px-3 py-1.5 text-sm text-[var(--color-ink)]"
            />
            <Button
              type="submit"
              disabled={!manualInput.trim()}
              className="px-3 text-xs"
            >
              {t('scanner.open')}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
