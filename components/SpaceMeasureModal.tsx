'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Camera,
  Check,
  Crosshair,
  Info,
  Loader2,
  RotateCcw,
  Ruler,
  Scan,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  FEET_PER_METER,
  MAX_DIM_FT,
  MAX_HEIGHT_FT,
  MIN_DIM_FT,
  buildSpaceDimensions,
  computeSpacePlantingGuidance,
  formatArea,
  formatLength,
  roundDim,
} from '@/lib/spaceSizing';
import type {
  SpaceDimensions,
  SpaceMeasureMethod,
  SpaceMeasureUnit,
} from '@/lib/types';

interface NormPoint {
  x: number; // 0..1 relative to natural image width
  y: number; // 0..1 relative to natural image height
}

interface Segment {
  a: NormPoint;
  b: NormPoint;
}

type MeasureTarget = 'length' | 'width' | 'height';
type MeasureTab = 'camera' | 'ar' | 'manual';

interface ReferencePreset {
  id: string;
  label: string;
  lengthFt: number;
  hint: string;
}

const REFERENCE_PRESETS: ReferencePreset[] = [
  { id: 'railing', label: 'Railing height', lengthFt: 3.5, hint: 'Typical balcony rail' },
  { id: 'door', label: 'Door height', lengthFt: 6.5, hint: 'Standard entry door' },
  { id: 'tile', label: 'Floor tile', lengthFt: 2.0, hint: 'Standard 2 ft tile' },
  { id: 'a4', label: 'A4 sheet height', lengthFt: 0.97, hint: '29.7 cm reference' },
];

interface XrPoseLike {
  transform: {
    position: { x: number; y: number; z: number };
  };
}

interface XrHitTestResultLike {
  getPose: (space: unknown) => XrPoseLike | null;
}

interface XrFrameLike {
  getHitTestResults: (source: unknown) => XrHitTestResultLike[];
}

interface XrSessionLike {
  requestReferenceSpace: (type: string) => Promise<unknown>;
  requestHitTestSource?: (opts: { space: unknown }) => Promise<unknown>;
  updateRenderState: (state: { baseLayer: unknown }) => void;
  requestAnimationFrame: (cb: (time: number, frame: XrFrameLike) => void) => number;
  end: () => Promise<void>;
  addEventListener: (event: string, listener: () => void) => void;
}

interface NavigatorWithXr extends Navigator {
  xr?: {
    isSessionSupported: (mode: string) => Promise<boolean>;
    requestSession: (
      mode: string,
      opts?: Record<string, unknown>
    ) => Promise<XrSessionLike>;
  };
}

function segmentDistanceFt(
  seg: Segment,
  refSeg: Segment,
  refLengthFt: number,
  naturalWidth: number,
  naturalHeight: number
): number {
  const refPx = Math.hypot(
    (refSeg.b.x - refSeg.a.x) * naturalWidth,
    (refSeg.b.y - refSeg.a.y) * naturalHeight
  );
  if (refPx < 1) return 0;
  const segPx = Math.hypot(
    (seg.b.x - seg.a.x) * naturalWidth,
    (seg.b.y - seg.a.y) * naturalHeight
  );
  return roundDim((segPx / refPx) * refLengthFt, 2);
}

function toDisplayNumber(ft: number, unit: SpaceMeasureUnit): string {
  if (unit === 'm') {
    return String(roundDim(ft / FEET_PER_METER, 2));
  }
  return String(roundDim(ft, 1));
}

function fromDisplayNumber(raw: string, unit: SpaceMeasureUnit): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return unit === 'm' ? roundDim(n * FEET_PER_METER, 2) : roundDim(n, 2);
}

export function SpaceMeasureModal({
  open,
  initialDimensions,
  activeImageDataUrl,
  onClose,
  onSave,
}: {
  open: boolean;
  initialDimensions: SpaceDimensions | null;
  activeImageDataUrl?: string | null;
  onClose: () => void;
  onSave: (dims: SpaceDimensions) => void;
}) {
  const [unit, setUnit] = useState<SpaceMeasureUnit>(
    initialDimensions?.displayUnit || 'ft'
  );
  const [tab, setTab] = useState<MeasureTab>('camera');
  const [arSupported, setArSupported] = useState(false);

  // Camera snapshot / photo scale-calibration state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageImgRef = useRef<HTMLImageElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: 1280,
    h: 960,
  });

  // Scale calibration state
  const [selectedPresetId, setSelectedPresetId] = useState<string>('railing');
  const [customRefValue, setCustomRefValue] = useState<string>('3.5');
  const [calibPending, setCalibPending] = useState<NormPoint | null>(null);
  const [calibSegment, setCalibSegment] = useState<Segment | null>(null);

  // Point-to-point measurements on captured image
  const [measureTarget, setMeasureTarget] = useState<MeasureTarget>('length');
  const [pendingPoint, setPendingPoint] = useState<NormPoint | null>(null);
  const [segments, setSegments] = useState<Record<MeasureTarget, Segment | null>>({
    length: null,
    width: null,
    height: null,
  });

  // Shared draft values (in ft internally)
  const [lengthInput, setLengthInput] = useState<string>(
    initialDimensions ? toDisplayNumber(initialDimensions.lengthFt, initialDimensions.displayUnit) : ''
  );
  const [widthInput, setWidthInput] = useState<string>(
    initialDimensions ? toDisplayNumber(initialDimensions.widthFt, initialDimensions.displayUnit) : ''
  );
  const [heightInput, setHeightInput] = useState<string>(
    initialDimensions && initialDimensions.heightFt !== null
      ? toDisplayNumber(initialDimensions.heightFt, initialDimensions.displayUnit)
      : ''
  );
  const [measureMethod, setMeasureMethod] = useState<SpaceMeasureMethod>(
    initialDimensions?.method || 'camera_scale'
  );
  const [formError, setFormError] = useState<string | null>(null);

  // WebXR AR Live Point-to-Point state
  const arOverlayRef = useRef<HTMLDivElement | null>(null);
  const arCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const arSessionRef = useRef<XrSessionLike | null>(null);
  const arCurrentHitRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const [arActive, setArActive] = useState(false);
  const [arStatus, setArStatus] = useState<string>('');
  const [arHasHit, setArHasHit] = useState(false);
  const [arPointA, setArPointA] = useState<{ x: number; y: number; z: number } | null>(
    null
  );
  const [arLiveDistFt, setArLiveDistFt] = useState<number | null>(null);
  const [arTarget, setArTarget] = useState<MeasureTarget>('length');

  const stopCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const stopArSession = useCallback(async () => {
    const session = arSessionRef.current;
    arSessionRef.current = null;
    arCurrentHitRef.current = null;
    setArActive(false);
    setArHasHit(false);
    setArPointA(null);
    setArLiveDistFt(null);
    if (session) {
      try {
        await session.end();
      } catch {
        // already ended
      }
    }
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera access is unavailable in this browser. Upload a photo or use Manual entry.'
      );
      return;
    }
    setCameraLoading(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch {
      setCameraError(
        'Could not open camera (permission denied or blocked in preview). You can upload a photo, use your active space photo, or enter dimensions manually.'
      );
    } finally {
      setCameraLoading(false);
    }
  }, [stopCamera]);

  // Reset modal state on open & probe WebXR AR hit-test support
  useEffect(() => {
    if (!open) {
      stopCamera();
      void stopArSession();
      return;
    }

    const initialUnit = initialDimensions?.displayUnit || 'ft';
    setUnit(initialUnit);
    setLengthInput(
      initialDimensions ? toDisplayNumber(initialDimensions.lengthFt, initialUnit) : ''
    );
    setWidthInput(
      initialDimensions ? toDisplayNumber(initialDimensions.widthFt, initialUnit) : ''
    );
    setHeightInput(
      initialDimensions && initialDimensions.heightFt !== null
        ? toDisplayNumber(initialDimensions.heightFt, initialUnit)
        : ''
    );
    setMeasureMethod(initialDimensions?.method || 'camera_scale');
    setFormError(null);
    setCameraError(null);
    setCapturedUrl(null);
    setCalibPending(null);
    setCalibSegment(null);
    setPendingPoint(null);
    setSegments({ length: null, width: null, height: null });
    setMeasureTarget('length');
    setTab('camera');

    const nav = navigator as NavigatorWithXr;
    let active = true;
    if (nav.xr && typeof nav.xr.isSessionSupported === 'function') {
      void nav.xr
        .isSessionSupported('immersive-ar')
        .then((supported) => {
          if (active) setArSupported(Boolean(supported));
        })
        .catch(() => {
          if (active) setArSupported(false);
        });
    } else {
      setArSupported(false);
    }

    void startCamera();

    return () => {
      active = false;
      stopCamera();
      void stopArSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSwitchUnit = (nextUnit: SpaceMeasureUnit) => {
    if (nextUnit === unit) return;
    const convert = (val: string) => {
      const ft = fromDisplayNumber(val, unit);
      if (ft === null) return val;
      return toDisplayNumber(ft, nextUnit);
    };
    setLengthInput(convert(lengthInput));
    setWidthInput(convert(widthInput));
    setHeightInput(convert(heightInput));
    const refFt = fromDisplayNumber(customRefValue, unit);
    if (refFt !== null) {
      setCustomRefValue(toDisplayNumber(refFt, nextUnit));
    }
    setUnit(nextUnit);
  };

  const refLengthFt = useMemo(() => {
    if (selectedPresetId === 'custom') {
      const parsed = fromDisplayNumber(customRefValue, unit);
      return parsed && parsed >= 0.2 ? parsed : 3.5;
    }
    return (
      REFERENCE_PRESETS.find((p) => p.id === selectedPresetId)?.lengthFt ?? 3.5
    );
  }, [selectedPresetId, customRefValue, unit]);

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setNaturalSize({ w: canvas.width, h: canvas.height });
    setCapturedUrl(dataUrl);
    setCalibPending(null);
    setCalibSegment(null);
    setPendingPoint(null);
    setSegments({ length: null, width: null, height: null });
    setMeasureTarget('length');
    stopCamera();
  };

  const handleUploadPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        stopCamera();
        setCameraError(null);
        setCapturedUrl(reader.result);
        setCalibPending(null);
        setCalibSegment(null);
        setPendingPoint(null);
        setSegments({ length: null, width: null, height: null });
        setMeasureTarget('length');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUseActivePhoto = () => {
    if (!activeImageDataUrl) return;
    stopCamera();
    setCameraError(null);
    setCapturedUrl(activeImageDataUrl);
    setCalibPending(null);
    setCalibSegment(null);
    setPendingPoint(null);
    setSegments({ length: null, width: null, height: null });
    setMeasureTarget('length');
  };

  const recomputeMeasurementsFromSegments = useCallback(
    (
      nextSegments: Record<MeasureTarget, Segment | null>,
      nextRefSeg: Segment | null,
      nextRefFt: number
    ) => {
      if (!nextRefSeg) return;
      if (nextSegments.length) {
        const ft = segmentDistanceFt(
          nextSegments.length,
          nextRefSeg,
          nextRefFt,
          naturalSize.w,
          naturalSize.h
        );
        if (ft > 0) setLengthInput(toDisplayNumber(ft, unit));
      }
      if (nextSegments.width) {
        const ft = segmentDistanceFt(
          nextSegments.width,
          nextRefSeg,
          nextRefFt,
          naturalSize.w,
          naturalSize.h
        );
        if (ft > 0) setWidthInput(toDisplayNumber(ft, unit));
      }
      if (nextSegments.height) {
        const ft = segmentDistanceFt(
          nextSegments.height,
          nextRefSeg,
          nextRefFt,
          naturalSize.w,
          naturalSize.h
        );
        if (ft > 0) setHeightInput(toDisplayNumber(ft, unit));
      }
      setMeasureMethod('camera_scale');
    },
    [naturalSize.h, naturalSize.w, unit]
  );

  // Keep computed values in sync if user swaps reference preset after calibrating
  useEffect(() => {
    if (calibSegment) {
      recomputeMeasurementsFromSegments(segments, calibSegment, refLengthFt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refLengthFt]);

  const handleStageClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const img = stageImgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const pt: NormPoint = { x, y };

    // Step 1: Calibrate reference line (2 taps)
    if (!calibSegment) {
      if (!calibPending) {
        setCalibPending(pt);
      } else {
        const pxDist = Math.hypot(
          (pt.x - calibPending.x) * naturalSize.w,
          (pt.y - calibPending.y) * naturalSize.h
        );
        if (pxDist < 12) return;
        const newRef: Segment = { a: calibPending, b: pt };
        setCalibSegment(newRef);
        setCalibPending(null);
      }
      return;
    }

    // Step 2: Fix Point A -> Point B for Length / Width / Height
    if (!pendingPoint) {
      setPendingPoint(pt);
    } else {
      const pxDist = Math.hypot(
        (pt.x - pendingPoint.x) * naturalSize.w,
        (pt.y - pendingPoint.y) * naturalSize.h
      );
      if (pxDist < 8) return;
      const nextSeg: Segment = { a: pendingPoint, b: pt };
      const nextAll = { ...segments, [measureTarget]: nextSeg };
      setSegments(nextAll);
      setPendingPoint(null);
      setFormError(null);
      recomputeMeasurementsFromSegments(nextAll, calibSegment, refLengthFt);

      // Advance smoothly like iPhone Measure
      if (measureTarget === 'length' && !nextAll.width) {
        setMeasureTarget('width');
      } else if (measureTarget === 'width' && !nextAll.height) {
        setMeasureTarget('height');
      }
    }
  };

  const handleUndoPoint = () => {
    if (pendingPoint) {
      setPendingPoint(null);
      return;
    }
    if (segments[measureTarget]) {
      setSegments((prev) => ({ ...prev, [measureTarget]: null }));
      if (measureTarget === 'length') setLengthInput('');
      if (measureTarget === 'width') setWidthInput('');
      if (measureTarget === 'height') setHeightInput('');
      return;
    }
    if (calibPending) {
      setCalibPending(null);
      return;
    }
    if (calibSegment) {
      setCalibSegment(null);
      setSegments({ length: null, width: null, height: null });
    }
  };

  const handleStartArSession = async () => {
    const nav = navigator as NavigatorWithXr;
    if (!nav.xr) {
      setArStatus('Live AR is unavailable on this browser. Use Camera Scale or Manual.');
      return;
    }
    stopCamera();
    setArStatus('Starting AR camera...');
    try {
      const canvas = arCanvasRef.current || document.createElement('canvas');
      const gl = canvas.getContext('webgl', { xrCompatible: true });
      if (!gl) {
        setArStatus('WebGL is required for Live AR. Use Camera Scale instead.');
        return;
      }

      const session = await nav.xr.requestSession('immersive-ar', {
        requiredFeatures: ['hit-test'],
        optionalFeatures: ['dom-overlay'],
        ...(arOverlayRef.current ? { domOverlay: { root: arOverlayRef.current } } : {}),
      });
      arSessionRef.current = session;
      setArActive(true);
      setArStatus('Move your phone slowly to detect a surface, then fix Point A.');

      const XRWebGLLayerCtor = (
        window as unknown as {
          XRWebGLLayer?: new (s: XrSessionLike, ctx: WebGLRenderingContext) => unknown;
        }
      ).XRWebGLLayer;
      if (XRWebGLLayerCtor) {
        session.updateRenderState({
          baseLayer: new XRWebGLLayerCtor(session, gl),
        });
      }

      const viewerSpace = await session.requestReferenceSpace('viewer');
      const refSpace = await session.requestReferenceSpace('local');
      const hitTestSource = session.requestHitTestSource
        ? await session.requestHitTestSource({ space: viewerSpace })
        : null;

      session.addEventListener('end', () => {
        arSessionRef.current = null;
        arCurrentHitRef.current = null;
        setArActive(false);
        setArHasHit(false);
        setArPointA(null);
        setArLiveDistFt(null);
      });

      const onFrame = (_time: number, frame: XrFrameLike) => {
        if (!arSessionRef.current) return;
        if (hitTestSource) {
          const results = frame.getHitTestResults(hitTestSource);
          if (results.length > 0) {
            const pose = results[0].getPose(refSpace);
            if (pose) {
              const p = pose.transform.position;
              const hit = { x: p.x, y: p.y, z: p.z };
              arCurrentHitRef.current = hit;
              setArHasHit(true);
              setArPointA((prevA) => {
                if (prevA) {
                  const meters = Math.hypot(
                    hit.x - prevA.x,
                    hit.y - prevA.y,
                    hit.z - prevA.z
                  );
                  setArLiveDistFt(roundDim(meters * FEET_PER_METER, 2));
                }
                return prevA;
              });
            }
          } else {
            setArHasHit(false);
          }
        }
        arSessionRef.current?.requestAnimationFrame(onFrame);
      };
      session.requestAnimationFrame(onFrame);
    } catch {
      setArStatus(
        'Could not start Live AR session on this device. Switch to Camera Scale to measure from a snapshot.'
      );
      setArActive(false);
    }
  };

  const handleArPlacePoint = () => {
    const hit = arCurrentHitRef.current;
    if (!hit) return;
    if (!arPointA) {
      setArPointA(hit);
      setArLiveDistFt(0);
      setArStatus(`Move camera to the second point for ${arTarget}, then tap Fix Point B.`);
      return;
    }
    const meters = Math.hypot(
      hit.x - arPointA.x,
      hit.y - arPointA.y,
      hit.z - arPointA.z
    );
    const ft = roundDim(meters * FEET_PER_METER, 2);
    if (ft < MIN_DIM_FT) return;

    if (arTarget === 'length') setLengthInput(toDisplayNumber(ft, unit));
    if (arTarget === 'width') setWidthInput(toDisplayNumber(ft, unit));
    if (arTarget === 'height') setHeightInput(toDisplayNumber(ft, unit));

    setMeasureMethod('ar_webxr');
    setArPointA(null);
    setArLiveDistFt(null);
    if (arTarget === 'length') {
      setArTarget('width');
      setArStatus(`Saved length (${formatLength(ft, unit)}). Now aim and fix Point A for width.`);
    } else if (arTarget === 'width') {
      setArTarget('height');
      setArStatus(`Saved width (${formatLength(ft, unit)}). Optionally measure height, or Finish.`);
    } else {
      setArStatus(`Saved height (${formatLength(ft, unit)}). Tap Done to review & save.`);
    }
  };

  // Compute live preview of draft SpaceDimensions
  const draftDimensions = useMemo(() => {
    const lFt = fromDisplayNumber(lengthInput, unit);
    const wFt = fromDisplayNumber(widthInput, unit);
    if (lFt === null || wFt === null) return null;
    const hFt = heightInput.trim() ? fromDisplayNumber(heightInput, unit) : null;
    return buildSpaceDimensions({
      lengthFt: lFt,
      widthFt: wFt,
      heightFt: hFt,
      displayUnit: unit,
      method: measureMethod,
    });
  }, [lengthInput, widthInput, heightInput, unit, measureMethod]);

  const draftGuidance = useMemo(
    () => (draftDimensions ? computeSpacePlantingGuidance(draftDimensions) : null),
    [draftDimensions]
  );

  const handleSave = () => {
    const lFt = fromDisplayNumber(lengthInput, unit);
    const wFt = fromDisplayNumber(widthInput, unit);
    const hFt = heightInput.trim() ? fromDisplayNumber(heightInput, unit) : null;

    if (lFt === null || wFt === null) {
      setFormError('Please measure or enter both Length and Width before saving.');
      return;
    }
    if (lFt < MIN_DIM_FT || lFt > MAX_DIM_FT || wFt < MIN_DIM_FT || wFt > MAX_DIM_FT) {
      setFormError(
        `Length and Width must be between ${formatLength(MIN_DIM_FT, unit)} and ${formatLength(MAX_DIM_FT, unit)}.`
      );
      return;
    }
    if (hFt !== null && (hFt < MIN_DIM_FT || hFt > MAX_HEIGHT_FT)) {
      setFormError(
        `Height must be between ${formatLength(MIN_DIM_FT, unit)} and ${formatLength(MAX_HEIGHT_FT, unit)}.`
      );
      return;
    }

    const built = buildSpaceDimensions({
      lengthFt: lFt,
      widthFt: wFt,
      heightFt: hFt,
      displayUnit: unit,
      method: tab === 'manual' ? 'manual' : measureMethod,
      measuredAt: new Date().toISOString(),
    });
    if (!built) {
      setFormError('Please check your measurements and try again.');
      return;
    }
    onSave(built);
    onClose();
  };

  if (!open) return null;

  const targetMeta: Array<{
    key: MeasureTarget;
    label: string;
    color: string;
    val: string;
  }> = [
    { key: 'length', label: 'Length', color: '#1B3B2B', val: lengthInput },
    { key: 'width', label: 'Width', color: '#C25E3A', val: widthInput },
    { key: 'height', label: 'Height (opt.)', color: '#2F6B55', val: heightInput },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#181C18]/65 p-0 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Measure space dimensions"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-2xl max-h-[94dvh] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-[#E4DFD4] bg-[#FAF8F4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E8E3D9] bg-white px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E7ECE8] text-[#1B3B2B]">
              <Ruler className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base font-medium text-[#181C18] truncate">
                Measure Your Space
              </h2>
              <p className="text-[11px] text-[#6B746C] truncate">
                Fix points to calculate accurate length, width &amp; plant capacity
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="inline-flex rounded-lg border border-[#DCD6C9] bg-[#F4F1EA] p-0.5 text-[11px] font-medium"
              role="group"
              aria-label="Measurement unit"
            >
              {(['ft', 'm'] as SpaceMeasureUnit[]).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => handleSwitchUnit(u)}
                  className={`min-h-[28px] rounded-md px-2.5 cursor-pointer transition-colors ${
                    unit === u
                      ? 'bg-[#1B3B2B] text-[#FAF8F4]'
                      : 'text-[#434B44] hover:text-[#181C18]'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close measurement tool"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4DFD4] bg-white text-[#434B44] hover:bg-[#EFECE4] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex border-b border-[#E8E3D9] bg-white px-4 sm:px-5">
          <button
            type="button"
            onClick={() => {
              setTab('camera');
              void stopArSession();
              if (!capturedUrl) void startCamera();
            }}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium cursor-pointer transition-colors ${
              tab === 'camera'
                ? 'border-[#1B3B2B] text-[#1B3B2B]'
                : 'border-transparent text-[#6B746C] hover:text-[#181C18]'
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            Camera Measure
          </button>
          {arSupported && (
            <button
              type="button"
              onClick={() => {
                setTab('ar');
                stopCamera();
              }}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium cursor-pointer transition-colors ${
                tab === 'ar'
                  ? 'border-[#1B3B2B] text-[#1B3B2B]'
                  : 'border-transparent text-[#6B746C] hover:text-[#181C18]'
              }`}
            >
              <Scan className="h-3.5 w-3.5" />
              Live AR Point-to-Point
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setTab('manual');
              stopCamera();
              void stopArSession();
            }}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium cursor-pointer transition-colors ${
              tab === 'manual'
                ? 'border-[#1B3B2B] text-[#1B3B2B]'
                : 'border-transparent text-[#6B746C] hover:text-[#181C18]'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            Enter Manually
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {tab === 'camera' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleUploadPhoto}
                className="hidden"
              />

              {!capturedUrl ? (
                <div className="space-y-3">
                  <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-[#D8D1C4] bg-[#181C18]">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="h-full w-full object-cover"
                    />
                    {/* Subtle center reticle guide */}
                    {cameraActive && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/75 bg-black/15">
                          <Crosshair className="h-5 w-5 text-white/90" />
                        </div>
                      </div>
                    )}
                    {cameraLoading && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#181C18]/75 text-white">
                        <Loader2 className="h-6 w-6 animate-spin" />
                        <span className="text-xs">Opening rear camera...</span>
                      </div>
                    )}
                    {!cameraActive && !cameraLoading && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center text-[#FAF8F4]">
                        <Camera className="h-8 w-8 text-[#D8D1C4]" />
                        <p className="max-w-sm text-xs leading-relaxed text-[#E8E3D9]">
                          {cameraError ||
                            'Tap Open Camera to capture your balcony or garden, then fix two points to measure dimensions.'}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {cameraActive ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        onClick={handleCaptureFrame}
                        className="flex-1 min-h-[44px]"
                      >
                        <Camera className="h-4 w-4" />
                        Capture Frame to Measure
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        onClick={() => void startCamera()}
                        className="flex-1 min-h-[44px]"
                      >
                        <Camera className="h-4 w-4" />
                        Retry Camera
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[44px]"
                    >
                      <Upload className="h-4 w-4" />
                      Upload Photo
                    </Button>

                    {activeImageDataUrl && (
                      <Button
                        type="button"
                        variant="subtle"
                        size="md"
                        onClick={handleUseActivePhoto}
                        className="min-h-[44px]"
                      >
                        Use Space Photo
                      </Button>
                    )}
                  </div>

                  <div className="flex items-start gap-2 rounded-xl border border-[#DCE6DF] bg-[#F3F7F4] px-3 py-2.5 text-[11px] leading-relaxed text-[#2D4538]">
                    <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#1B3B2B]" />
                    <span>
                      {arSupported
                        ? 'Tip: Switch to Live AR Point-to-Point for real-world 3D walking measurements, or snap a photo here to calibrate against a railing, door, or floor tile.'
                        : 'Snap a straight-on view that shows a known reference (railing height, door, or floor tile), then tap two points to calibrate exact scale and measure Length, Width & Height.'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Guided Step Bar */}
                  <div className="rounded-xl border border-[#E4DFD4] bg-white px-3.5 py-2.5">
                    {!calibSegment ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#181C18]">
                            Step 1 · Tap 2 points on a known reference object
                          </p>
                          <span className="text-[11px] font-medium text-[#C25E3A]">
                            {calibPending ? 'Tap end point' : 'Tap start point'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {REFERENCE_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setSelectedPresetId(preset.id)}
                              className={`min-h-[30px] rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                                selectedPresetId === preset.id
                                  ? 'border-[#1B3B2B] bg-[#1B3B2B] text-[#FAF8F4]'
                                  : 'border-[#DCD6C9] bg-[#FAF8F4] text-[#434B44] hover:border-[#1B3B2B]'
                              }`}
                            >
                              {preset.label} ({formatLength(preset.lengthFt, unit)})
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setSelectedPresetId('custom')}
                            className={`min-h-[30px] rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                              selectedPresetId === 'custom'
                                ? 'border-[#1B3B2B] bg-[#1B3B2B] text-[#FAF8F4]'
                                : 'border-[#DCD6C9] bg-[#FAF8F4] text-[#434B44] hover:border-[#1B3B2B]'
                            }`}
                          >
                            Custom
                          </button>
                          {selectedPresetId === 'custom' && (
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                step="0.1"
                                min="0.1"
                                value={customRefValue}
                                onChange={(e) => setCustomRefValue(e.target.value)}
                                className="h-8 w-20 text-xs"
                                aria-label={`Custom reference length in ${unit}`}
                              />
                              <span className="text-[11px] text-[#5B635C]">{unit}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#181C18]">
                            Step 2 · Tap Point A then Point B for{' '}
                            <span className="text-[#1B3B2B]">
                              {measureTarget === 'height'
                                ? 'Height'
                                : measureTarget === 'width'
                                  ? 'Width'
                                  : 'Length'}
                            </span>
                          </p>
                          <span className="text-[11px] font-medium text-[#C25E3A]">
                            {pendingPoint ? 'Move & tap Point B' : 'Tap Point A'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {targetMeta.map((item) => {
                            const active = measureTarget === item.key;
                            return (
                              <button
                                key={item.key}
                                type="button"
                                onClick={() => {
                                  setMeasureTarget(item.key);
                                  setPendingPoint(null);
                                }}
                                className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left cursor-pointer transition-colors ${
                                  active
                                    ? 'border-[#1B3B2B] bg-[#F2F6F3]'
                                    : 'border-[#E4DFD4] bg-[#FAF8F4] hover:border-[#8FA496]'
                                }`}
                              >
                                <span
                                  className="text-[10px] font-semibold uppercase tracking-[0.06em]"
                                  style={{ color: item.color }}
                                >
                                  {item.label}
                                </span>
                                <span className="text-xs font-semibold text-[#181C18] tabular-nums">
                                  {item.val ? `${item.val} ${unit}` : 'Tap 2 pts'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Interactive Point-to-Point Image Stage */}
                  <div className="flex justify-center rounded-xl border border-[#D8D1C4] bg-[#181C18] p-1">
                    <div
                      onClick={handleStageClick}
                      className="relative inline-block max-w-full cursor-crosshair select-none touch-none overflow-hidden rounded-lg"
                    >
                      <img
                        ref={stageImgRef}
                        src={capturedUrl}
                        alt="Captured space for measurement"
                        onLoad={(e) => {
                          const el = e.currentTarget;
                          if (el.naturalWidth && el.naturalHeight) {
                            setNaturalSize({
                              w: el.naturalWidth,
                              h: el.naturalHeight,
                            });
                          }
                        }}
                        className="block max-h-[42dvh] w-auto max-w-full"
                        draggable={false}
                      />

                      <svg
                        className="pointer-events-none absolute inset-0 h-full w-full"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                      >
                        {/* Reference calibration line */}
                        {calibSegment && (
                          <g>
                            <line
                              x1={calibSegment.a.x * 100}
                              y1={calibSegment.a.y * 100}
                              x2={calibSegment.b.x * 100}
                              y2={calibSegment.b.y * 100}
                              stroke="#F59E0B"
                              strokeWidth="0.9"
                              strokeDasharray="2 1.2"
                            />
                            <circle
                              cx={calibSegment.a.x * 100}
                              cy={calibSegment.a.y * 100}
                              r="1.6"
                              fill="#F59E0B"
                              stroke="#FFFFFF"
                              strokeWidth="0.45"
                            />
                            <circle
                              cx={calibSegment.b.x * 100}
                              cy={calibSegment.b.y * 100}
                              r="1.6"
                              fill="#F59E0B"
                              stroke="#FFFFFF"
                              strokeWidth="0.45"
                            />
                          </g>
                        )}

                        {calibPending && (
                          <circle
                            cx={calibPending.x * 100}
                            cy={calibPending.y * 100}
                            r="1.8"
                            fill="#F59E0B"
                            stroke="#FFFFFF"
                            strokeWidth="0.5"
                          />
                        )}

                        {/* Measured segments */}
                        {targetMeta.map(({ key, color }) => {
                          const seg = segments[key];
                          if (!seg) return null;
                          return (
                            <g key={key}>
                              <line
                                x1={seg.a.x * 100}
                                y1={seg.a.y * 100}
                                x2={seg.b.x * 100}
                                y2={seg.b.y * 100}
                                stroke={color}
                                strokeWidth="1.0"
                              />
                              <circle
                                cx={seg.a.x * 100}
                                cy={seg.a.y * 100}
                                r="1.7"
                                fill={color}
                                stroke="#FFFFFF"
                                strokeWidth="0.5"
                              />
                              <circle
                                cx={seg.b.x * 100}
                                cy={seg.b.y * 100}
                                r="1.7"
                                fill={color}
                                stroke="#FFFFFF"
                                strokeWidth="0.5"
                              />
                            </g>
                          );
                        })}

                        {pendingPoint && (
                          <circle
                            cx={pendingPoint.x * 100}
                            cy={pendingPoint.y * 100}
                            r="1.9"
                            fill="#1B3B2B"
                            stroke="#FFFFFF"
                            strokeWidth="0.55"
                          />
                        )}
                      </svg>

                      {/* Crisp HTML dimension badges positioned at segment midpoints */}
                      {calibSegment && (
                        <span
                          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded bg-[#92400E]/95 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow"
                          style={{
                            left: `${((calibSegment.a.x + calibSegment.b.x) / 2) * 100}%`,
                            top: `${((calibSegment.a.y + calibSegment.b.y) / 2) * 100}%`,
                          }}
                        >
                          Ref {formatLength(refLengthFt, unit)}
                        </span>
                      )}

                      {targetMeta.map(({ key, label, color, val }) => {
                        const seg = segments[key];
                        if (!seg || !val) return null;
                        return (
                          <span
                            key={`lbl-${key}`}
                            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white shadow whitespace-nowrap"
                            style={{
                              backgroundColor: color,
                              left: `${((seg.a.x + seg.b.x) / 2) * 100}%`,
                              top: `${((seg.a.y + seg.b.y) / 2) * 100}%`,
                            }}
                          >
                            {label.replace(' (opt.)', '')}: {val} {unit}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Stage Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleUndoPoint}
                        disabled={
                          !pendingPoint &&
                          !segments[measureTarget] &&
                          !calibPending &&
                          !calibSegment
                        }
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        Undo
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCalibPending(null);
                          setCalibSegment(null);
                          setPendingPoint(null);
                          setSegments({ length: null, width: null, height: null });
                          setMeasureTarget('length');
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Recalibrate
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="subtle"
                      size="sm"
                      onClick={() => {
                        setCapturedUrl(null);
                        setCalibPending(null);
                        setCalibSegment(null);
                        setPendingPoint(null);
                        void startCamera();
                      }}
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Retake Photo
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'ar' && (
            <div className="space-y-3">
              <canvas ref={arCanvasRef} className="hidden" />
              <div
                ref={arOverlayRef}
                className="rounded-xl border border-[#DCE6DF] bg-[#181C18] p-5 text-center text-[#FAF8F4] space-y-3"
              >
                <Scan className="mx-auto h-9 w-9 text-[#A7C4B3]" />
                <p className="text-sm font-medium">
                  {arActive
                    ? arHasHit
                      ? arLiveDistFt !== null
                        ? `${formatLength(arLiveDistFt, unit)} live distance`
                        : 'Surface locked — tap Fix Point A'
                      : 'Aim at floor or wall to lock surface'
                    : 'True 3D Point-to-Point AR Measurement'}
                </p>
                <p className="mx-auto max-w-sm text-xs text-[#D8D1C4]">
                  {arStatus ||
                    'Walk along your balcony or garden edge: fix Point A, move your camera to the other end, and fix Point B.'}
                </p>

                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {!arActive ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="md"
                      onClick={() => void handleStartArSession()}
                      className="min-h-[44px]"
                    >
                      <Scan className="h-4 w-4" />
                      Start Live AR Camera
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        disabled={!arHasHit}
                        onClick={handleArPlacePoint}
                        className="min-h-[44px]"
                      >
                        <Crosshair className="h-4 w-4" />
                        {arPointA ? 'Fix Point B' : `Fix Point A (${arTarget})`}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="md"
                        onClick={() => void stopArSession()}
                        className="min-h-[44px] bg-white text-[#181C18]"
                      >
                        Exit AR
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Always-Editable Numeric Readout Strip (also serves as Manual tab) */}
          <div className="rounded-xl border border-[#E4DFD4] bg-white p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#181C18]">
                {tab === 'manual' ? 'Enter Dimensions' : 'Measured Values (Editable)'}
              </p>
              {draftDimensions && (
                <span className="text-xs font-semibold text-[#1B3B2B] tabular-nums">
                  Area: {formatArea(draftDimensions.areaSqFt, unit)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5B635C]">
                  Length ({unit})
                </label>
                <Input
                  type="number"
                  step="0.1"
                  min="0.5"
                  inputMode="decimal"
                  placeholder={unit === 'm' ? '3.0' : '10'}
                  value={lengthInput}
                  onChange={(e) => {
                    setLengthInput(e.target.value);
                    setFormError(null);
                  }}
                  className="h-10 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5B635C]">
                  Width ({unit})
                </label>
                <Input
                  type="number"
                  step="0.1"
                  min="0.5"
                  inputMode="decimal"
                  placeholder={unit === 'm' ? '1.4' : '4.5'}
                  value={widthInput}
                  onChange={(e) => {
                    setWidthInput(e.target.value);
                    setFormError(null);
                  }}
                  className="h-10 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#5B635C]">
                  Height ({unit})
                </label>
                <Input
                  type="number"
                  step="0.1"
                  min="0.5"
                  inputMode="decimal"
                  placeholder={unit === 'm' ? '2.7' : '9 (opt.)'}
                  value={heightInput}
                  onChange={(e) => {
                    setHeightInput(e.target.value);
                    setFormError(null);
                  }}
                  className="h-10 text-sm tabular-nums"
                />
              </div>
            </div>

            {draftGuidance && (
              <div className="rounded-lg border border-[#DCE6DF] bg-[#F3F7F4] px-3 py-2 text-[11px] leading-relaxed text-[#223C2F]">
                <span className="font-semibold text-[#1B3B2B]">
                  {draftGuidance.sizeLabel}:
                </span>{' '}
                Proposed capacity ~{draftGuidance.floorPotsMin}–{draftGuidance.floorPotsMax}{' '}
                floor pots, {draftGuidance.railingPlantersMin}–
                {draftGuidance.railingPlantersMax} railing planters
                {draftGuidance.hangingBasketsMax > 0
                  ? `, ${draftGuidance.hangingBasketsMin}–${draftGuidance.hangingBasketsMax} hanging baskets`
                  : ', skip hanging baskets (low height)'}{' '}
                ({draftGuidance.totalPlantsMin}–{draftGuidance.totalPlantsMax} plants total, ~
                {draftGuidance.estimatedSoilKg} kg potting mix).
              </div>
            )}

            {formError && (
              <p className="text-xs font-medium text-[#B9382C]">{formError}</p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[#E8E3D9] bg-white px-4 py-3 sm:px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <Button type="button" variant="outline" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={handleSave}
            className="min-h-[42px]"
          >
            <Check className="h-4 w-4" />
            Save Dimensions
          </Button>
        </div>
      </div>
    </div>
  );
}
