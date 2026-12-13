'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Loader2,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface CameraCaptureModalProps {
  onCapture: (dataUrl: string) => void;
  onClose: () => void;
}

export function CameraCaptureModal({
  onCapture,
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
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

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
              width: { ideal: 1600 },
              height: { ideal: 1200 },
            },
            audio: false,
          });
        } catch {
          // Fallback for desktop webcams that reject facingMode constraints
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

  const handleConfirmPhoto = () => {
    if (!capturedDataUrl) return;
    stopStream();
    onCapture(capturedDataUrl);
  };

  const handleCancel = () => {
    stopStream();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Take a space photo"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181C18]/75 p-4 backdrop-blur-xs"
      onClick={handleCancel}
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

      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E6E0D5] bg-white px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-medium text-[#181C18]">
              {status === 'preview' ? 'Review Captured Photo' : 'Take a Space Photo'}
            </h2>
            <p className="text-xs text-[#5B635C]">
              {status === 'preview'
                ? 'Confirm this shot to start landscaping your space'
                : 'Frame your balcony, courtyard, patio, or indoor corner clearly'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close camera"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#5A635B] hover:bg-[#EFECE4] hover:text-[#181C18] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Camera Viewfinder / Preview Frame */}
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#181C18]">
          {status === 'preview' && capturedDataUrl ? (
            <img
              src={capturedDataUrl}
              alt="Captured space preview"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : status === 'error' ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center text-[#FAF8F4]">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-[#F6C8B6]">
                <AlertCircle className="h-6 w-6" />
              </div>
              <p className="max-w-md text-xs sm:text-sm leading-relaxed text-[#EDE9E0]">
                {errorMessage}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  className="min-h-[42px] whitespace-nowrap"
                >
                  <Camera className="h-4 w-4" />
                  Use Device Camera
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  onClick={() => void startCamera(facingMode)}
                  className="min-h-[42px] whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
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

              {/* Subtle framing corners */}
              {status === 'live' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-4"
                >
                  <div className="absolute left-0 top-0 h-5 w-5 border-l-2 border-t-2 border-white/65 rounded-tl-sm" />
                  <div className="absolute right-0 top-0 h-5 w-5 border-r-2 border-t-2 border-white/65 rounded-tr-sm" />
                  <div className="absolute bottom-0 left-0 h-5 w-5 border-b-2 border-l-2 border-white/65 rounded-bl-sm" />
                  <div className="absolute bottom-0 right-0 h-5 w-5 border-b-2 border-r-2 border-white/65 rounded-br-sm" />
                </div>
              )}

              {status === 'starting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#181C18]/80 text-[#FAF8F4]">
                  <Loader2 className="h-6 w-6 animate-spin text-[#C25E3A]" />
                  <p className="text-xs text-[#E4DFD4]">Opening camera...</p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E0D5] bg-white px-5 py-4">
          {status === 'preview' ? (
            <>
              <Button
                type="button"
                size="md"
                variant="outline"
                onClick={() => void startCamera(facingMode)}
                className="min-h-[44px] whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4" />
                Retake Photo
              </Button>
              <Button
                type="button"
                size="md"
                variant="primary"
                onClick={handleConfirmPhoto}
                className="min-h-[44px] whitespace-nowrap"
              >
                <Check className="h-4 w-4" />
                Use This Photo
              </Button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                {hasMultipleCameras && status === 'live' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setFacingMode((prev) =>
                        prev === 'environment' ? 'user' : 'environment'
                      )
                    }
                    className="min-h-[44px] whitespace-nowrap"
                  >
                    <SwitchCamera className="h-4 w-4" />
                    Flip Camera
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleCancel}
                  className="min-h-[44px] whitespace-nowrap"
                >
                  Cancel
                </Button>
              </div>

              <Button
                type="button"
                size="md"
                variant="primary"
                disabled={status !== 'live'}
                onClick={handleCaptureFrame}
                className="min-h-[44px] px-6 whitespace-nowrap"
              >
                <Camera className="h-4 w-4" />
                Capture Photo
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
