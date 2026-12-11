'use client';

import { useCallback, useRef, useState } from 'react';
import {
  Download,
  MoveHorizontal,
  Maximize2,
  Check,
} from 'lucide-react';
import {
  SurfaceCard,
  SurfaceCardBody,
  SurfaceCardFooter,
  SurfaceCardHeader,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { BeforeAfterArtifact } from '@/lib/types';

interface BeforeAfterSliderProps {
  artifact: BeforeAfterArtifact;
  compact?: boolean;
  onInspect?: (artifact: BeforeAfterArtifact) => void;
}

export function BeforeAfterSlider({
  artifact,
  compact = false,
  onInspect,
}: BeforeAfterSliderProps) {
  const [splitPercent, setSplitPercent] = useState(50);
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = useCallback((clientX: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.max(4, Math.min(96, raw));
    setSplitPercent(clamped);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updatePosition(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updatePosition(e.clientX);
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitPercent((p) => Math.max(4, p - 5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitPercent((p) => Math.min(96, p + 5));
    }
  };

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = artifact.afterImageUrl;
    link.download = `ai-scape-balcony-edit-${Date.now()}.png`;
    link.click();
  };

  return (
    <SurfaceCard className="overflow-hidden">
      <SurfaceCardHeader className="flex-row items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B746C]">
            Before / After Visualization
          </p>
          <h3 className="font-display text-lg font-medium text-[#181C18] mt-0.5">
            {artifact.title}
          </h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onInspect && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onInspect(artifact)}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Inspect</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="subtle"
            onClick={handleDownload}
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Save PNG</span>
          </Button>
        </div>
      </SurfaceCardHeader>

      <SurfaceCardBody className="p-0">
        <div
          ref={frameRef}
          role="slider"
          tabIndex={0}
          aria-label="Compare original balcony photo and AI edited garden"
          aria-valuemin={4}
          aria-valuemax={96}
          aria-valuenow={Math.round(splitPercent)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
          className={`relative w-full select-none overflow-hidden bg-[#191D19] cursor-ew-resize touch-none ${
            compact ? 'aspect-[4/3]' : 'aspect-[16/10]'
          }`}
        >
          {/* After (AI Edited) Full Base Layer */}
          <img
            src={artifact.afterImageUrl}
            alt="AI Scape edited balcony garden"
            draggable={false}
            className="absolute inset-0 h-full w-full object-cover"
          />

          {/* Before (Original Photo) Clipped Overlay */}
          <img
            src={artifact.beforeImageUrl}
            alt="Original uploaded balcony photo"
            draggable={false}
            style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
            className="absolute inset-0 h-full w-full object-cover"
          />

          {/* Vertical Divider Line + Handle */}
          <div
            style={{ left: `${splitPercent}%` }}
            className="pointer-events-none absolute inset-y-0 -translate-x-1/2 flex flex-col items-center justify-center"
          >
            <div className="h-full w-[2px] bg-white/90 shadow-[0_0_8px_rgba(0,0,0,0.45)]" />
            <div className="absolute flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#1B3B2B] text-white shadow-md">
              <MoveHorizontal className="h-4 w-4" />
            </div>
          </div>

          {/* Minimal Corner Labels */}
          <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-[#181C18]/75 px-2.5 py-1 text-[11px] font-medium tracking-wide text-white backdrop-blur-xs">
            Original
          </span>
          <span className="pointer-events-none absolute right-3 top-3 rounded-md bg-[#1B3B2B]/85 px-2.5 py-1 text-[11px] font-medium tracking-wide text-white backdrop-blur-xs">
            AI Scape Edit
          </span>
        </div>
      </SurfaceCardBody>

      <SurfaceCardFooter className="flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-relaxed text-[#4E574F]">
          {artifact.summary}
        </p>
        {artifact.preservedElements.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 shrink-0 text-[11px] text-[#355342]">
            {artifact.preservedElements.map((item) => (
              <span key={item} className="inline-flex items-center gap-1">
                <Check className="h-3 w-3" />
                {item}
              </span>
            ))}
          </div>
        )}
      </SurfaceCardFooter>
    </SurfaceCard>
  );
}
