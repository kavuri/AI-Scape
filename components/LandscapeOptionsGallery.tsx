'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Download,
  Eye,
  Flower2,
  ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Package,
  Receipt,
  RefreshCw,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import type {
  BeforeAfterArtifact,
  CostLineItem,
  LandscapeOptionItem,
  LandscapeOptionsArtifact,
} from '@/lib/types';

const PAGE_SIZE = 3;
const MAX_DESIGNS = 9;

interface LandscapeOptionsGalleryProps {
  artifact: LandscapeOptionsArtifact;
  onSelectAndFinalize: (option: LandscapeOptionItem, city: string) => void;
  onOptionsUpdated?: (artifactId: string, options: LandscapeOptionItem[]) => void;
  onInspectOptionBeforeAfter?: (beforeAfter: BeforeAfterArtifact) => void;
  onFindNurseries?: (city: string) => void;
}

const CATEGORY_LABELS: Record<CostLineItem['category'], string> = {
  plant: 'Plant',
  planter: 'Pot / Planter',
  lighting: 'Lighting',
  soil_care: 'Soil & Care',
  decor: 'Decor',
  labor: 'Gardener Setup',
};

const PLACEMENT_LABELS: Record<string, string> = {
  hanging: 'Hanging',
  railing: 'Railing',
  floor: 'Floor',
  general: 'Site-wide',
};

function parseDataUrl(dataUrl: string): { base64: string; mimeType: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { base64: dataUrl, mimeType: 'image/jpeg' };
  }
  return { mimeType: match[1], base64: match[2] };
}

function formatOptionNum(num: number): string {
  return num < 10 ? `0${num}` : String(num);
}

export function LandscapeOptionsGallery({
  artifact,
  onSelectAndFinalize,
  onOptionsUpdated,
  onInspectOptionBeforeAfter,
  onFindNurseries,
}: LandscapeOptionsGalleryProps) {
  const [options, setOptions] = useState<LandscapeOptionItem[]>(
    artifact.options.slice(0, MAX_DESIGNS)
  );
  const [currentPage, setCurrentPage] = useState(0);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'picture' | 'material' | 'cost'>(
    'picture'
  );
  const [pictureMode, setPictureMode] = useState<'after' | 'slider' | 'before'>(
    'after'
  );
  const [showOriginalByOption, setShowOriginalByOption] = useState<
    Record<string, boolean>
  >({});
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const detailPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOptions(artifact.options.slice(0, MAX_DESIGNS));
    setCurrentPage(0);
    setFocusedId(null);
  }, [artifact.id, artifact.options]);

  const totalGenerated = options.length;
  const pageCount = Math.max(1, Math.ceil(totalGenerated / PAGE_SIZE));
  const safePage = Math.min(currentPage, pageCount - 1);
  const pageStart = safePage * PAGE_SIZE;
  const visibleOptions = options.slice(pageStart, pageStart + PAGE_SIZE);

  const focusedOption = focusedId
    ? options.find((o) => o.id === focusedId) || null
    : null;

  const canGoPrev = safePage > 0;
  const canGoNext = safePage < pageCount - 1;

  const handleSelectDesign = (opt: LandscapeOptionItem, shouldScroll = true) => {
    setFocusedId(opt.id);
    setDetailTab('picture');
    setPictureMode('after');

    if (opt.afterImageUrl && onInspectOptionBeforeAfter) {
      onInspectOptionBeforeAfter({
        id: `ba-${opt.id}`,
        type: 'before_after',
        title: `Layout ${formatOptionNum(opt.optionNumber)} — ${opt.title}`,
        summary: opt.summary,
        beforeImageUrl: opt.beforeImageUrl,
        afterImageUrl: opt.afterImageUrl,
        editInstructions: opt.visualEditPrompt,
        preservedElements: [
          'Original structure & railing',
          'Existing floor plane',
          'Natural exterior view',
        ],
      });
    }

    if (shouldScroll) {
      setTimeout(() => {
        detailPanelRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
    }
  };

  const handleGoToPage = (targetPage: number) => {
    const clamped = Math.max(0, Math.min(pageCount - 1, targetPage));
    if (clamped === safePage) return;
    setCurrentPage(clamped);
    setFocusedId(null);
  };

  const handlePrevPage = () => {
    if (!canGoPrev) return;
    handleGoToPage(safePage - 1);
  };

  const handleNextPage = () => {
    if (!canGoNext) return;
    handleGoToPage(safePage + 1);
  };

  const handleRetryRender = async (option: LandscapeOptionItem) => {
    if (retryingId) return;
    setRetryingId(option.id);
    try {
      const parsed = parseDataUrl(option.beforeImageUrl);
      const res = await fetch('/api/render-option', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: parsed.base64,
          mimeType: parsed.mimeType,
          editInstructions: option.visualEditPrompt,
          styleLabel: option.styleLabel,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        afterImageUrl?: string;
        error?: string;
      };

      const updated = options.map((o) => {
        if (o.id !== option.id) return o;
        if (!res.ok || !payload.afterImageUrl) {
          return {
            ...o,
            imageError:
              payload.error || 'Could not render this pictorial layout.',
          };
        }
        return {
          ...o,
          afterImageUrl: payload.afterImageUrl,
          imageError: undefined,
        };
      });

      setOptions(updated);
      onOptionsUpdated?.(artifact.id, updated);
    } catch {
      const updated = options.map((o) =>
        o.id === option.id
          ? { ...o, imageError: 'Network error retrying image render.' }
          : o
      );
      setOptions(updated);
    } finally {
      setRetryingId(null);
    }
  };

  const handleDownloadEnlarged = (opt: LandscapeOptionItem) => {
    if (!opt.afterImageUrl) return;
    const link = document.createElement('a');
    link.href = opt.afterImageUrl;
    link.download = `ai-scape-layout-${formatOptionNum(opt.optionNumber)}.png`;
    link.click();
  };

  if (options.length === 0) return null;

  const focusedBeforeAfter: BeforeAfterArtifact | null =
    focusedOption && focusedOption.afterImageUrl
      ? {
          id: `ba-${focusedOption.id}`,
          type: 'before_after',
          title: `Layout ${formatOptionNum(focusedOption.optionNumber)} — ${focusedOption.title}`,
          summary: focusedOption.summary,
          beforeImageUrl: focusedOption.beforeImageUrl,
          afterImageUrl: focusedOption.afterImageUrl,
          editInstructions: focusedOption.visualEditPrompt,
          preservedElements: [
            'Original structure & railing',
            'Existing floor plane',
            'Natural exterior view',
          ],
        }
      : null;

  const visibleRangeStart = pageStart + 1;
  const visibleRangeEnd = pageStart + visibleOptions.length;

  return (
    <section className="rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xs overflow-hidden">
      {/* Gallery Header */}
      <div className="border-b border-[#E6E0D5] bg-white px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#C25E3A] font-semibold">
              <span>Layout Options</span>
              <span aria-hidden="true">·</span>
              <span>{artifact.city}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[#5B635C]">
                {totalGenerated} designs ready
              </span>
            </div>
            <h3 className="font-display text-xl font-medium tracking-tight text-[#181C18]">
              {artifact.title}
            </h3>
            <p className="text-xs leading-relaxed text-[#576158] max-w-2xl">
              {artifact.climateNote} Compare the layout designs and estimated
              costs below—click any design to scroll down to its enlarged
              picture, materials, and itemized cost breakdown.
            </p>
          </div>
        </div>
      </div>

      {/* 3-Up Layout Selection Cards (Layout-Driven with Price Shown) */}
      <div className="p-4 sm:p-5 space-y-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {visibleOptions.map((opt) => {
            const isSelected = focusedOption?.id === opt.id;
            const showingOriginal = Boolean(showOriginalByOption[opt.id]);
            const isRetrying = retryingId === opt.id;
            const totalPlants = opt.plants.reduce(
              (sum, p) => sum + (p.quantity || 1),
              0
            );
            const totalDecor = opt.decorItems.reduce(
              (sum, d) => sum + (d.quantity || 1),
              0
            );

            return (
              <article
                key={opt.id}
                onClick={() => handleSelectDesign(opt, true)}
                className={`group flex flex-col rounded-2xl bg-white overflow-hidden transition-all cursor-pointer ${
                  isSelected
                    ? 'border-2 border-[#1B3B2B] shadow-sm'
                    : 'border border-[#E4DFD4] hover:border-[#B9B1A1]'
                }`}
              >
                {/* Pictorial Render Preview */}
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#ECE7DD]">
                  {opt.afterImageUrl ? (
                    <>
                      <img
                        src={
                          showingOriginal
                            ? opt.beforeImageUrl
                            : opt.afterImageUrl
                        }
                        alt={`${opt.title} (${showingOriginal ? 'Original' : 'Landscaped'})`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                      <span className="absolute left-2.5 top-2.5 rounded-md bg-[#181C18]/80 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#FAF8F4] backdrop-blur-xs">
                        Layout {formatOptionNum(opt.optionNumber)} ·{' '}
                        {opt.styleLabel}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowOriginalByOption((prev) => ({
                            ...prev,
                            [opt.id]: !prev[opt.id],
                          }));
                        }}
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-white/92 px-2.5 py-1 text-[11px] font-medium text-[#181C18] shadow-xs hover:bg-white cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Eye className="h-3 w-3 text-[#1B3B2B]" />
                        {showingOriginal ? 'Show After' : 'Show Before'}
                      </button>
                    </>
                  ) : (
                    <div className="relative h-full w-full">
                      <img
                        src={opt.beforeImageUrl}
                        alt={opt.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover opacity-35"
                      />
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#181C18]/45 p-4 text-center text-white">
                        <AlertCircle className="h-5 w-5 text-[#F6C8B6]" />
                        <p className="text-[11px] leading-snug line-clamp-3">
                          {opt.imageError ||
                            'Pictorial render did not complete.'}
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="subtle"
                          disabled={isRetrying}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleRetryRender(opt);
                          }}
                          className="h-7 text-[11px]"
                        >
                          {isRetrying ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          {isRetrying ? 'Rendering...' : 'Retry Render'}
                        </Button>
                      </div>
                      <span className="absolute left-2.5 top-2.5 rounded-md bg-[#181C18]/80 px-2 py-0.5 text-[11px] font-semibold text-[#FAF8F4]">
                        Layout {formatOptionNum(opt.optionNumber)} ·{' '}
                        {opt.styleLabel}
                      </span>
                    </div>
                  )}
                </div>

                {/* Layout Details (Design-Focused, No Price Display) */}
                <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B746C]">
                      <span className="truncate">
                        {opt.layoutFocus || opt.styleLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{opt.maintenanceLevel} care</span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-display text-base font-medium leading-snug text-[#181C18]">
                        {opt.title}
                      </h4>
                      {isSelected && (
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1B3B2B] text-white">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-[#5A635B] line-clamp-2">
                      {opt.tagline}
                    </p>
                  </div>

                  <div className="space-y-2.5 border-t border-[#EFECE4] pt-2.5">
                    <div className="flex items-center justify-between text-[11px] text-[#5B635C]">
                      <span className="inline-flex items-center gap-1">
                        <Flower2 className="h-3 w-3 text-[#216342]" />
                        <span className="font-mono-tabular">{totalPlants}</span>{' '}
                        plants ·{' '}
                        <span className="font-mono-tabular">{totalDecor}</span>{' '}
                        pots & decor
                      </span>
                      <span className="shrink-0">{opt.estimatedSetupTime}</span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2 rounded-lg bg-[#FAF8F4] px-3 py-2 border border-[#EFECE4]">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.07em] text-[#6B746C]">
                          Est. Scaping Cost
                        </p>
                        <p className="font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                          {opt.currencySymbol}
                          {opt.estimatedTotal.toLocaleString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-[0.07em] text-[#6B746C]">
                          Booking Token
                        </p>
                        <p className="font-mono-tabular text-xs font-semibold text-[#C25E3A]">
                          {opt.currencySymbol}
                          {opt.tokenDepositAmount.toLocaleString()}
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected ? 'primary' : 'outline'}
                      className="w-full text-xs whitespace-nowrap"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectDesign(opt, true);
                      }}
                    >
                      {isSelected ? 'Viewing Details Below' : 'View Full Design & Details'}
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Instant Client-Side Next / Previous Pagination Bar Across All 9 Designs */}
        {pageCount > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DFD4] bg-white px-4 py-3">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoPrev}
              onClick={handlePrevPage}
              className="whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Previous
            </Button>

            <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[#525B53]">
              <span className="font-medium text-[#181C18]">
                Showing Layouts {formatOptionNum(visibleRangeStart)}–
                {formatOptionNum(visibleRangeEnd)} of{' '}
                <span className="font-mono-tabular">{totalGenerated}</span>
              </span>
              <div className="flex items-center gap-1" role="group" aria-label="Design sets">
                {Array.from({ length: pageCount }, (_, pageIdx) => {
                  const active = pageIdx === safePage;
                  return (
                    <button
                      key={pageIdx}
                      type="button"
                      onClick={() => handleGoToPage(pageIdx)}
                      className={`rounded-md px-2 py-1 text-xs font-mono-tabular font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#1B3B2B] text-white'
                          : 'bg-[#FAF8F4] text-[#525B53] hover:bg-[#EFECE4] hover:text-[#181C18]'
                      }`}
                    >
                      Set {pageIdx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              variant={canGoNext ? 'primary' : 'subtle'}
              disabled={!canGoNext}
              onClick={handleNextPage}
              className="whitespace-nowrap shrink-0"
            >
              {canGoNext ? (
                <>
                  Next Set
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              ) : (
                `All ${totalGenerated} Viewed`
              )}
            </Button>
          </div>
        )}

        {/* Selected Design Viewer: Enlarged Picture FIRST -> Material -> Itemized Cost */}
        {focusedOption && (
          <div
            ref={detailPanelRef}
            className="rounded-2xl border border-[#DFD9CC] bg-white overflow-hidden"
          >
            {/* Selected Design Header + Ordered Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECE7DD] bg-[#FCFBF8] px-4 py-3.5 sm:px-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                  <span>Layout {formatOptionNum(focusedOption.optionNumber)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{focusedOption.styleLabel}</span>
                  {focusedOption.layoutFocus && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#C25E3A]">
                        {focusedOption.layoutFocus}
                      </span>
                    </>
                  )}
                </div>
                <h4 className="font-display text-lg font-medium text-[#181C18] mt-0.5">
                  {focusedOption.title}
                </h4>
              </div>

              {/* Ordered Tabs: 1. Enlarged Picture, 2. Material, 3. Itemized Cost */}
              <div
                role="tablist"
                aria-label="Selected design inspection tabs"
                className="flex items-center gap-1 rounded-lg bg-[#EFECE4] p-1 overflow-x-auto max-w-full"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === 'picture'}
                  onClick={() => setDetailTab('picture')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    detailTab === 'picture'
                      ? 'bg-white text-[#1B3B2B] shadow-xs'
                      : 'text-[#5A635B] hover:text-[#181C18]'
                  }`}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  Enlarged Picture
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === 'material'}
                  onClick={() => setDetailTab('material')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    detailTab === 'material'
                      ? 'bg-white text-[#1B3B2B] shadow-xs'
                      : 'text-[#5A635B] hover:text-[#181C18]'
                  }`}
                >
                  <Package className="h-3.5 w-3.5" />
                  Material
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === 'cost'}
                  onClick={() => setDetailTab('cost')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    detailTab === 'cost'
                      ? 'bg-white text-[#1B3B2B] shadow-xs'
                      : 'text-[#5A635B] hover:text-[#181C18]'
                  }`}
                >
                  <Receipt className="h-3.5 w-3.5" />
                  Itemized Cost
                </button>
              </div>
            </div>

            {/* Selected Design Tab Content */}
            <div className="p-4 sm:p-5 space-y-4">
              {/* TAB 1: ENLARGED PICTURE (FIRST) */}
              {detailTab === 'picture' && (
                <div className="space-y-4">
                  {/* View Mode Controls inside Enlarged Picture */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 rounded-lg bg-[#FAF8F4] border border-[#E6E0D5] p-1">
                      <button
                        type="button"
                        onClick={() => setPictureMode('after')}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          pictureMode === 'after'
                            ? 'bg-[#1B3B2B] text-white'
                            : 'text-[#5A635B] hover:text-[#181C18]'
                        }`}
                      >
                        Full Design
                      </button>
                      {focusedBeforeAfter && (
                        <button
                          type="button"
                          onClick={() => setPictureMode('slider')}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            pictureMode === 'slider'
                              ? 'bg-[#1B3B2B] text-white'
                              : 'text-[#5A635B] hover:text-[#181C18]'
                          }`}
                        >
                          <SlidersHorizontal className="h-3 w-3" />
                          Compare Before / After
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPictureMode('before')}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          pictureMode === 'before'
                            ? 'bg-[#1B3B2B] text-white'
                            : 'text-[#5A635B] hover:text-[#181C18]'
                        }`}
                      >
                        Original Space
                      </button>
                    </div>

                    {focusedOption.afterImageUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleDownloadEnlarged(focusedOption)}
                        className="whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Save PNG
                      </Button>
                    )}
                  </div>

                  {/* Enlarged Image Showcase */}
                  {pictureMode === 'slider' && focusedBeforeAfter ? (
                    <BeforeAfterSlider
                      artifact={focusedBeforeAfter}
                      onInspect={onInspectOptionBeforeAfter}
                    />
                  ) : (
                    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[#E4DFD4] bg-[#191D19]">
                      {pictureMode === 'before' ? (
                        <>
                          <img
                            src={focusedOption.beforeImageUrl}
                            alt={`Original space before ${focusedOption.title}`}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute left-3 top-3 rounded-md bg-[#181C18]/80 px-2.5 py-1 text-xs font-medium text-white">
                            Original Space Photo
                          </span>
                        </>
                      ) : focusedOption.afterImageUrl ? (
                        <>
                          <img
                            src={focusedOption.afterImageUrl}
                            alt={`Enlarged view of ${focusedOption.title}`}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute left-3 top-3 rounded-md bg-[#1B3B2B]/85 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-xs">
                            Layout {formatOptionNum(focusedOption.optionNumber)}{' '}
                            · {focusedOption.styleLabel}
                          </span>
                        </>
                      ) : (
                        <div className="relative h-full w-full">
                          <img
                            src={focusedOption.beforeImageUrl}
                            alt={focusedOption.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover opacity-35"
                          />
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#181C18]/55 p-6 text-center text-white">
                            <AlertCircle className="h-6 w-6 text-[#F6C8B6]" />
                            <p className="max-w-md text-xs leading-relaxed">
                              {focusedOption.imageError ||
                                'The enlarged render for this layout did not complete.'}
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              variant="subtle"
                              disabled={retryingId === focusedOption.id}
                              onClick={() => void handleRetryRender(focusedOption)}
                            >
                              {retryingId === focusedOption.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                              )}
                              {retryingId === focusedOption.id
                                ? 'Rendering...'
                                : 'Retry Enlarged Render'}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Summary + Quick Navigation to Material / Itemized Cost */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] px-4 py-3 text-xs">
                    <div className="space-y-1 max-w-2xl">
                      <p className="leading-relaxed text-[#384038]">
                        {focusedOption.summary}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5B635C]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-[#C25E3A]" />
                          {focusedOption.estimatedSetupTime}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{focusedOption.maintenanceLevel} maintenance</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDetailTab('material')}
                        className="whitespace-nowrap"
                      >
                        Inspect Material
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: MATERIAL (PLANTS, POTS, LIGHTING & DECOR) */}
              {detailTab === 'material' && (
                <div className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    {/* Plants Column */}
                    <div className="rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                          Plants & Placement
                        </h5>
                        <span className="text-[11px] text-[#6B746C] font-mono-tabular">
                          {focusedOption.plants.length} varieties
                        </span>
                      </div>
                      <ul className="divide-y divide-[#EAE4D8]">
                        {focusedOption.plants.map((plant, idx) => (
                          <li
                            key={`${plant.name}-${idx}`}
                            className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0"
                          >
                            <div>
                              <p className="text-xs font-semibold text-[#181C18]">
                                {plant.name}{' '}
                                <span className="font-mono-tabular font-normal text-[#5A635B]">
                                  ×{plant.quantity}
                                </span>
                              </p>
                              <p className="text-[11px] text-[#636C64]">
                                Paired with {plant.potPairing}
                              </p>
                            </div>
                            <span className="shrink-0 text-[11px] font-medium text-[#4A534B]">
                              {PLACEMENT_LABELS[plant.placement] || plant.placement}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Pots, Lighting & Decor Column */}
                    <div className="rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                          Pots, Lighting & Decor Materials
                        </h5>
                        <span className="text-[11px] text-[#6B746C] font-mono-tabular">
                          {focusedOption.decorItems.length} item groups
                        </span>
                      </div>
                      <ul className="divide-y divide-[#EAE4D8]">
                        {focusedOption.decorItems.map((item, idx) => (
                          <li
                            key={`${item.name}-${idx}`}
                            className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Layers className="h-3.5 w-3.5 shrink-0 text-[#C25E3A]" />
                              <p className="text-xs font-medium text-[#181C18] truncate">
                                {item.name}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] text-[#6B746C]">
                                {CATEGORY_LABELS[item.category]}
                              </span>
                              <span className="font-mono-tabular text-xs font-semibold text-[#1B3B2B]">
                                ×{item.quantity}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                      <div className="flex items-center gap-2 rounded-lg border border-[#E6E0D5] bg-white px-3 py-2 text-[11px] text-[#4E574F]">
                        <Wrench className="h-3.5 w-3.5 shrink-0 text-[#1B3B2B]" />
                        Includes potting mix, delivery, arrangement, and clean-up
                        by a local gardening crew.
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDetailTab('cost')}
                      className="whitespace-nowrap"
                    >
                      Next: View Itemized Cost
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}

              {/* TAB 3: ITEMIZED COST */}
              {detailTab === 'cost' && (
                <div className="overflow-x-auto rounded-xl border border-[#ECE7DD]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#ECE7DD] bg-[#FAF8F4] text-[11px] uppercase tracking-[0.07em] text-[#636C64]">
                      <tr>
                        <th className="px-3.5 py-2.5 font-semibold">Item</th>
                        <th className="px-3 py-2.5 font-semibold">Category</th>
                        <th className="px-3 py-2.5 font-semibold text-right">
                          Qty
                        </th>
                        <th className="px-3 py-2.5 font-semibold text-right">
                          Unit
                        </th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0ECE4] bg-white">
                      {focusedOption.costItems.map((line, idx) => (
                        <tr key={`${line.item}-${idx}`}>
                          <td className="px-3.5 py-2.5">
                            <p className="font-medium text-[#181C18]">
                              {line.item}
                            </p>
                            {line.notes && (
                              <p className="text-[11px] text-[#6B746C]">
                                {line.notes}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-[#5A635B]">
                            {CATEGORY_LABELS[line.category] || line.category}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tabular text-[#2A302A]">
                            {line.quantity}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tabular text-[#5A635B]">
                            {focusedOption.currencySymbol}
                            {line.unitPrice.toLocaleString()}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono-tabular font-semibold text-[#181C18]">
                            {focusedOption.currencySymbol}
                            {line.totalPrice.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-[#DFD9CC] bg-[#FAF8F4]">
                      <tr>
                        <td
                          colSpan={4}
                          className="px-3.5 py-2.5 text-right font-semibold text-[#181C18]"
                        >
                          Estimated Complete Scaping Total ({focusedOption.currencyCode})
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                          {focusedOption.currencySymbol}
                          {focusedOption.estimatedTotal.toLocaleString()}
                        </td>
                      </tr>
                      <tr className="border-t border-[#ECE7DD]">
                        <td
                          colSpan={4}
                          className="px-3.5 py-2 text-right text-[#636C64]"
                        >
                          Refundable Token Deposit to Dispatch Gardener (15%)
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono-tabular font-semibold text-[#C25E3A]">
                          {focusedOption.currencySymbol}
                          {focusedOption.tokenDepositAmount.toLocaleString()}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* Bottom Booking & Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE7DD] bg-[#FAF8F4] px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                {onFindNurseries && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onFindNurseries(artifact.city)}
                    className="whitespace-nowrap"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    View Nurseries in {artifact.city}
                  </Button>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() =>
                  onSelectAndFinalize(focusedOption, artifact.city)
                }
                className="px-4 whitespace-nowrap"
              >
                Finalize Layout {formatOptionNum(focusedOption.optionNumber)} & Book Gardener
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
