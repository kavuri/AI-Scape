'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface CameraCaptureModalProps {
  onCapture: (dataUrl: string) => void;
  onCaptureMultiple?: (dataUrls: string[]) => void;
  existingPhotoCount?: number;
  maxTotalPhotos?: number;
  onClose: () => void;
}

export function CameraCaptureModal({
  onCapture,
  onCaptureMultiple,
  existingPhotoCount = 0,
  maxTotalPhotos = 4,
  onClose,
}: CameraCaptureModalProps) {
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment'
  );
  const [status, setStatus] = useState<'starting' | 'live' | 'preview' | 'error'>(
    'starting'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [sessionCaptures, setSessionCaptures] = useState<string[]>([]);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const remainingSlots = Math.max(
    1,
    maxTotalPhotos - existingPhotoCount - sessionCaptures.length
  );
  const canAddAnother =
    Boolean(onCaptureMultiple) &&
    existingPhotoCount + sessionCaptures.length + (capturedDataUrl ? 1 : 0) <
      maxTotalPhotos;
  const activeAngleNumber = Math.min(
    maxTotalPhotos,
    existingPhotoCount + sessionCaptures.length + 1
  );

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setStatus('starting');
      setErrorMessage(null);
      setCapturedDataUrl(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setStatus('error');
        setErrorMessage(
          'Live camera preview is not supported in this browser. You can still take a photo using your device camera below.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;

        if (navigator.mediaDevices.enumerateDevices) {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videoInputs = devices.filter((d) => d.kind === 'videoinput');
            setHasMultipleCameras(videoInputs.length > 1);
          } catch {
            // ignore device enumeration failure
          }
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        setStatus('live');
      } catch (err) {
        stopStream();
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMessage(
            'Camera permission was denied. Allow camera access in your browser settings, or use the device camera option below.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMessage(
            'No camera was detected on this device. You can still choose or snap a photo using your device picker below.'
          );
        } else {
          setErrorMessage(
            'Unable to open the live camera stream. Retry or use your device camera below.'
          );
        }
        setStatus('error');
      }
    },
    [stopStream]
  );

  useEffect(() => {
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [facingMode, startCamera, stopStream]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopStream();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, stopStream]);

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const maxDim = 1600;
    const scale =
      Math.max(video.videoWidth, video.videoHeight) > maxDim
        ? maxDim / Math.max(video.videoWidth, video.videoHeight)
        : 1;
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setCapturedDataUrl(dataUrl);
    setStatus('preview');
    stopStream();
  };

  const handleNativeCameraFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result) {
        stopStream();
        setCapturedDataUrl(result);
        setStatus('preview');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddAnotherAngle = () => {
    if (!capturedDataUrl) return;
    setSessionCaptures((prev) => [...prev, capturedDataUrl]);
    void startCamera(facingMode);
  };

  const handleConfirmPhotos = () => {
    const all = capturedDataUrl
      ? [...sessionCaptures, capturedDataUrl]
      : sessionCaptures;
    if (all.length === 0) return;
    stopStream();
    if (onCaptureMultiple && all.length > 0) {
      onCaptureMultiple(all);
    } else {
      onCapture(all[0]);
    }
  };

  const handleCancel = () => {
    stopStream();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full screen space camera"
      className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden bg-black text-white"
    >
      {/* Hidden OS camera fallback input */}
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleNativeCameraFile(file);
          e.target.value = '';
        }}
      />

      {/* Edge-to-Edge Full-Screen Camera / Preview Canvas */}
      <div className="absolute inset-0 bg-black">
        {status === 'preview' && capturedDataUrl ? (
          <img
            src={capturedDataUrl}
            alt={`Captured angle ${activeAngleNumber}`}
            referrerPolicy="no-referrer"
            className="h-full w-full object-contain bg-black"
          />
        ) : status === 'error' ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-[#F6C8B6]">
              <AlertCircle className="h-7 w-7" />
            </div>
            <p className="max-w-md text-sm leading-relaxed text-white/90">
              {errorMessage}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-3">
              <Button
                type="button"
                size="md"
                variant="primary"
                onClick={() => nativeCameraInputRef.current?.click()}
                className="min-h-[46px] whitespace-nowrap"
              >
                <Camera className="h-4 w-4" />
                Use Device Camera
              </Button>
              <Button
                type="button"
                size="md"
                variant="subtle"
                onClick={() => void startCamera(facingMode)}
                className="min-h-[46px] whitespace-nowrap"
              >
                <RefreshCw className="h-4 w-4" />
                Retry Live Camera
              </Button>
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />

            {/* Full-frame corner guides so the user frames the entire area */}
            {status === 'live' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-4 top-20 bottom-28 sm:inset-x-8 sm:top-24 sm:bottom-32"
              >
                <div className="absolute left-0 top-0 h-7 w-7 border-l-2 border-t-2 border-white/70 rounded-tl-sm" />
                <div className="absolute right-0 top-0 h-7 w-7 border-r-2 border-t-2 border-white/70 rounded-tr-sm" />
                <div className="absolute bottom-0 left-0 h-7 w-7 border-b-2 border-l-2 border-white/70 rounded-bl-sm" />
                <div className="absolute bottom-0 right-0 h-7 w-7 border-b-2 border-r-2 border-white/70 rounded-br-sm" />
              </div>
            )}

            {status === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/80">
                <Loader2 className="h-7 w-7 animate-spin text-[#C25E3A]" />
                <p className="text-sm text-white/85">Opening full-screen camera...</p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Floating Top Overlay Bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-black/75 via-black/35 to-transparent px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-8">
        <div className="pointer-events-auto min-w-0">
          <p className="text-sm font-semibold tracking-tight text-white">
            {status === 'preview'
              ? `Review Angle ${activeAngleNumber}`
              : `Angle ${activeAngleNumber} of ${maxTotalPhotos}`}
          </p>
          <p className="text-xs text-white/75">
            {status === 'preview'
              ? canAddAnother
                ? 'Add another angle or tap Done to use your photos'
                : 'Tap Use Photos to start designing'
              : remainingSlots > 1
                ? 'Step back to frame the whole space — take multiple angles'
                : 'Frame this final angle of your space'}
          </p>
        </div>

        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          {hasMultipleCameras && status === 'live' && (
            <button
              type="button"
              onClick={() =>
                setFacingMode((prev) =>
                  prev === 'environment' ? 'user' : 'environment'
                )
              }
              aria-label="Flip camera"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/70 cursor-pointer"
            >
              <SwitchCamera className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close camera"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/70 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Floating Bottom Controls */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-4 pt-8 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        {/* Captured Multi-Angle Thumbnail Strip */}
        {sessionCaptures.length > 0 && (
          <div className="mb-3 flex items-center justify-center gap-2 overflow-x-auto">
            {sessionCaptures.map((url, idx) => (
              <div
                key={`cap-${idx}`}
                className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border-2 border-white/80"
              >
                <img
                  src={url}
                  alt={`Captured angle ${existingPhotoCount + idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[9px] font-semibold text-white">
                  #{existingPhotoCount + idx + 1}
                </span>
              </div>
            ))}
          </div>
        )}

        {status === 'preview' ? (
          <div className="mx-auto flex max-w-lg flex-wrap items-center justify-center gap-2.5">
            <Button
              type="button"
              size="md"
              variant="outline"
              onClick={() => void startCamera(facingMode)}
              className="min-h-[46px] border-white/40 bg-black/55 text-white hover:bg-white/15 hover:text-white whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              Retake
            </Button>

            {canAddAnother && (
              <Button
                type="button"
                size="md"
                variant="outline"
                onClick={handleAddAnotherAngle}
                className="min-h-[46px] border-white/70 bg-white/15 text-white hover:bg-white/25 hover:text-white whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Add Another Angle
              </Button>
            )}

            <Button
              type="button"
              size="md"
              variant="primary"
              onClick={handleConfirmPhotos}
              className="min-h-[46px] px-5 bg-[#1B3B2B] hover:bg-[#244E39] text-white whitespace-nowrap"
            >
              <Check className="h-4 w-4" />
              {sessionCaptures.length > 0
                ? `Use ${sessionCaptures.length + 1} Photos`
                : 'Use Photo'}
            </Button>
          </div>
        ) : (
          <div className="mx-auto flex max-w-md items-center justify-between gap-4">
            <div className="w-20">
              {sessionCaptures.length > 0 ? (
                <button
                  type="button"
                  onClick={handleConfirmPhotos}
                  className="rounded-full bg-[#1B3B2B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#244E39] cursor-pointer whitespace-nowrap"
                >
                  Done ({sessionCaptures.length})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="rounded-full px-3 py-2 text-xs font-medium text-white/85 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            {/* Large Tactile Shutter Button */}
            <button
              type="button"
              disabled={status !== 'live'}
              onClick={handleCaptureFrame}
              aria-label="Capture photo"
              className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white bg-white/20 backdrop-blur-xs transition-transform active:scale-95 disabled:opacity-40 cursor-pointer"
            >
              <span className="h-14 w-14 rounded-full bg-white shadow-md" />
            </button>

            <div className="w-20 flex justify-end">
              {status === 'live' && (
                <button
                  type="button"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  aria-label="Open device camera"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white/90 hover:bg-black/70 cursor-pointer"
                  title="Native camera"
                >
                  <Camera className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
