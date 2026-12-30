'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Play,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  MIN_COMPLETION_PHOTOS,
  type GardenerCompletionProof,
} from '@/lib/types';
import type { GardenerCopy } from './gardenerI18n';
import { ProgressRing } from './GardenerVisuals';

interface GardenerMediaCaptureProps {
  orderId: string;
  proofs: GardenerCompletionProof[];
  locked: boolean;
  copy: GardenerCopy;
  onProofUploaded: (proof: GardenerCompletionProof) => void;
  onProofRemoved: (proofId: string) => void;
  onProceedToOtp?: () => void;
  onError: (msg: string) => void;
}

export function GardenerMediaCapture({
  orderId,
  proofs,
  locked,
  copy,
  onProofUploaded,
  onProofRemoved,
  onProceedToOtp,
  onError,
}: GardenerMediaCaptureProps) {
  const photoCount = proofs.filter((p) => p.mediaType === 'image').length;
  const videoCount = proofs.filter((p) => p.mediaType === 'video').length;
  const photosReady = photoCount >= MIN_COMPLETION_PHOTOS;
  const photosRemaining = Math.max(0, MIN_COMPLETION_PHOTOS - photoCount);
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<'photo' | 'video' | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const stopCameraStream = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
    setRecordSeconds(0);
    setCameraMode(null);
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  async function uploadDataUrl(dataUrl: string, fileName: string) {
    setUploading(true);
    try {
      const res = await fetch(`/api/gardener/orders/${encodeURIComponent(orderId)}/proof`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify({
          dataUrl,
          fileName,
          caption: caption.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        proof?: GardenerCompletionProof;
        error?: string;
      };
      if (!res.ok || !data.proof) {
        onError(data.error || copy.errUploadFail);
        return;
      }
      setCaption('');
      onProofUploaded(data.proof);
    } catch {
      onError(copy.errUploadFail);
    } finally {
      setUploading(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5.5 * 1024 * 1024) {
      onError(copy.errFileSize);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void uploadDataUrl(reader.result, file.name);
      }
    };
    reader.onerror = () => onError(copy.errUploadFail);
    reader.readAsDataURL(file);
  }

  async function startCamera(mode: 'photo' | 'video') {
    stopCameraStream();
    if (!navigator.mediaDevices?.getUserMedia) {
      onError(copy.errNoCamera);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: mode === 'video',
      });
      streamRef.current = stream;
      setCameraMode(mode);
      requestAnimationFrame(() => {
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream;
          void videoPreviewRef.current.play().catch(() => {});
        }
      });
    } catch {
      onError(copy.errCameraPerm);
    }
  }

  function capturePhotoFrame() {
    const video = videoPreviewRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    const maxW = 1280;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    stopCameraStream();
    void uploadDataUrl(dataUrl, `site-completed-${Date.now()}.jpg`);
  }

  function startVideoRecording() {
    if (!streamRef.current) return;
    const mimeCandidates = ['video/webm', 'video/mp4'];
    const supportedMime = mimeCandidates.find(
      (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
    );
    try {
      chunksRef.current = [];
      const recorder = supportedMime
        ? new MediaRecorder(streamRef.current, { mimeType: supportedMime })
        : new MediaRecorder(streamRef.current);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = supportedMime || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        if (blob.size > 5.5 * 1024 * 1024) {
          onError(copy.errFileSize);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            const ext = mime.includes('mp4') ? 'mp4' : 'webm';
            void uploadDataUrl(reader.result, `site-walkthrough-${Date.now()}.${ext}`);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          if (s >= 29) {
            stopVideoRecording();
            return 30;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      onError(copy.errNoCamera);
    }
  }

  function stopVideoRecording() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
    setCameraMode(null);
  }

  async function handleDelete(proofId: string) {
    setRemovingId(proofId);
    try {
      const res = await fetch(
        `/api/gardener/orders/${encodeURIComponent(orderId)}/proof?proofId=${encodeURIComponent(proofId)}`,
        {
          method: 'DELETE',
          headers: { 'X-Requested-With': 'ai-scape-client' },
          credentials: 'include',
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onError(data.error || copy.errUploadFail);
        return;
      }
      onProofRemoved(proofId);
    } catch {
      onError(copy.errUploadFail);
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {!locked && (
        <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-4">
          {/* Header with visual ring counter tracking minimum 3 required photos */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <ProgressRing
                value={Math.min(photoCount, MIN_COMPLETION_PHOTOS)}
                max={MIN_COMPLETION_PHOTOS}
                size={50}
                stroke={5}
                color={photosReady ? '#1B5E3A' : '#C25E3A'}
                label={`${Math.min(photoCount, MIN_COMPLETION_PHOTOS)}/${MIN_COMPLETION_PHOTOS}`}
              />
              <div>
                <h4 className="text-base font-semibold text-[#1D241E]">
                  {copy.tabProof}
                </h4>
                <div className="font-mono-tabular text-xs text-[#5C584F]">
                  {photoCount} / {MIN_COMPLETION_PHOTOS} required photos
                  {videoCount > 0 ? ` · ${videoCount} video${videoCount === 1 ? '' : 's'}` : ''}
                  {' '}· video optional
                </div>
              </div>
            </div>
            {uploading ? (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B3B2B]">
                <Loader2 className="h-4 w-4 animate-spin" />
                {copy.uploading}
              </div>
            ) : photosReady ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B5E3A]">
                <CheckCircle2 className="h-4 w-4" />
                Ready for OTP
              </span>
            ) : (
              <span className="text-xs font-semibold text-[#9A4B35]">
                {photosRemaining} more photo{photosRemaining === 1 ? '' : 's'} required
              </span>
            )}
          </div>

          {photosReady && onProceedToOtp && (
            <button
              type="button"
              onClick={onProceedToOtp}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B5E3A] px-4 text-sm font-semibold text-white hover:bg-[#154A2E] transition-colors cursor-pointer"
            >
              <span>Proceed to Customer OTP</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}

          {/* 3 Big Visual Action Tiles */}
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={uploading}
              onClick={() => void startCamera('photo')}
              className="flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-[#1B3B2B] p-3 text-white transition-transform active:scale-[0.98] hover:bg-[#152F22] cursor-pointer disabled:opacity-60"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
                <Camera className="h-6 w-6" />
              </span>
              <span className="text-xs font-semibold whitespace-nowrap">{copy.takePhoto}</span>
              <span className="text-[10px] text-white/75">Min {MIN_COMPLETION_PHOTOS} req.</span>
            </button>

            <button
              type="button"
              disabled={uploading}
              onClick={() => void startCamera('video')}
              className="flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-[#C25E3A] p-3 text-white transition-transform active:scale-[0.98] hover:bg-[#A94E2E] cursor-pointer disabled:opacity-60"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
                <Video className="h-6 w-6" />
              </span>
              <span className="text-xs font-semibold whitespace-nowrap">{copy.recordVideo}</span>
              <span className="text-[10px] text-white/80">Optional</span>
            </button>

            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[104px] flex-col items-center justify-center gap-2 rounded-2xl border border-[#DCD6C8] bg-[#FAF8F4] p-3 text-[#1D241E] transition-transform active:scale-[0.98] hover:bg-[#EFECE5] cursor-pointer disabled:opacity-60"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E7F0E9] text-[#1B3B2B]">
                <ImagePlus className="h-6 w-6" />
              </span>
              <span className="text-xs font-semibold whitespace-nowrap">{copy.uploadGallery}</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              onChange={(e) => void handleFileSelect(e)}
              className="hidden"
            />
          </div>

          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={copy.captionPlaceholder}
            className="min-h-[44px] w-full rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 text-sm text-[#1D241E] placeholder:text-[#8C8678]"
          />

          {/* Live Camera Viewfinder */}
          {cameraMode && (
            <div className="space-y-3 rounded-2xl bg-[#141A15] p-3 text-white">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-2">
                  {cameraMode === 'photo' ? (
                    <Camera className="h-4 w-4 text-[#A9D5B8]" />
                  ) : (
                    <Video className="h-4 w-4 text-[#F3A589]" />
                  )}
                  {cameraMode === 'photo'
                    ? copy.cameraPhoto
                    : isRecording
                      ? `${copy.recording} · ${recordSeconds}s / 30s`
                      : copy.cameraVideo}
                </span>
                <button
                  type="button"
                  onClick={stopCameraStream}
                  aria-label="Close camera"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <video
                ref={videoPreviewRef}
                muted
                playsInline
                className="aspect-video w-full rounded-xl bg-black object-cover"
              />
              <div className="flex justify-center pt-1">
                {cameraMode === 'photo' ? (
                  <button
                    type="button"
                    onClick={capturePhotoFrame}
                    className="inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-[#C25E3A] px-6 text-sm font-semibold text-white hover:bg-[#AA502F] cursor-pointer"
                  >
                    <Camera className="h-5 w-5" />
                    {copy.captureUpload}
                  </button>
                ) : isRecording ? (
                  <button
                    type="button"
                    onClick={stopVideoRecording}
                    className="inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-[#C25E3A] px-6 text-sm font-semibold text-white hover:bg-[#AA502F] cursor-pointer"
                  >
                    <Square className="h-4 w-4 fill-current" />
                    {copy.stopUpload}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startVideoRecording}
                    className="inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-[#C25E3A] px-6 text-sm font-semibold text-white hover:bg-[#AA502F] cursor-pointer"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    {copy.startRec}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Visual Media Grid */}
      {proofs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[#D6CFC0] bg-[#FAF8F4] px-6 py-12 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EFECE4] text-[#7A7467]">
            <Camera className="h-7 w-7" />
          </span>
          <p className="text-sm font-medium text-[#5C584F]">{copy.emptyProof}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {proofs.map((proof) => (
            <div
              key={proof.id}
              className="group overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white"
            >
              <div className="relative aspect-[4/3] bg-[#1D241E]">
                {proof.mediaType === 'video' ? (
                  <video
                    src={proof.dataUrl}
                    controls
                    playsInline
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src={proof.dataUrl}
                    alt={proof.caption || proof.fileName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                )}
                {!locked && (
                  <button
                    type="button"
                    disabled={removingId === proof.id}
                    onClick={() => void handleDelete(proof.id)}
                    aria-label={`${copy.deleteLabel} ${proof.fileName}`}
                    className="absolute right-2 top-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-black/65 text-white backdrop-blur-sm hover:bg-[#9E381B] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#1D241E] truncate">
                  {proof.mediaType === 'video' ? (
                    <Video className="h-3.5 w-3.5 shrink-0 text-[#C25E3A]" />
                  ) : (
                    <Camera className="h-3.5 w-3.5 shrink-0 text-[#1B3B2B]" />
                  )}
                  <span className="truncate">
                    {proof.caption || (proof.mediaType === 'video' ? copy.videoLabel : copy.photoLabel)}
                  </span>
                </span>
                <span className="font-mono-tabular text-[11px] text-[#7A7467] shrink-0">
                  {new Date(proof.capturedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
