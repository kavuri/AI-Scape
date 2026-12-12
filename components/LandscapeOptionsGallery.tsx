'use client';

import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Eye,
  Flower2,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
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

interface LandscapeOptionsGalleryProps {
  artifact: LandscapeOptionsArtifact;
  onSelectAndFinalize: (option: LandscapeOptionItem, city: string) => void;
  onGenerateMoreOptions: (artifact: LandscapeOptionsArtifact) => void;
  onInspectOptionBeforeAfter?: (beforeAfter: BeforeAfterArtifact) => void;
  onFindNurseries?: (city: string) => void;
  isGeneratingMore?: boolean;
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

export function LandscapeOptionsGallery({
  artifact,
  onSelectAndFinalize,
  onGenerateMoreOptions,
  onInspectOptionBeforeAfter,
  onFindNurseries,
  isGeneratingMore = false,
}: LandscapeOptionsGalleryProps) {
  const [options, setOptions] = useState<LandscapeOptionItem[]>(artifact.options);
  const [focusedId, setFocusedId] = useState<string>(
    artifact.options[0]?.id || ''
  );
  const [detailTab, setDetailTab] = useState<'items' | 'cost' | 'slider'>('items');
  const [showOriginalByOption, setShowOriginalByOption] = useState<
    Record<string, boolean>
  >({});
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const focusedOption =
    options.find((o) => o.id === focusedId) || options[0] || null;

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
      if (!res.ok || !payload.afterImageUrl) {
        setOptions((prev) =>
          prev.map((o) =>
            o.id === option.id
              ? {
                  ...o,
                  imageError:
                    payload.error || 'Could not render this pictorial option.',
                }
              : o
          )
        );
      } else {
        setOptions((prev) =>
          prev.map((o) =>
            o.id === option.id
              ? {
                  ...o,
                  afterImageUrl: payload.afterImageUrl,
                  imageError: undefined,
                }
              : o
          )
        );
      }
    } catch {
      setOptions((prev) =>
        prev.map((o) =>
          o.id === option.id
            ? { ...o, imageError: 'Network error retrying image render.' }
            : o
        )
      );
    } finally {
      setRetryingId(null);
    }
  };

  if (options.length === 0) return null;

  const focusedBeforeAfter: BeforeAfterArtifact | null =
    focusedOption && focusedOption.afterImageUrl
      ? {
          id: `ba-${focusedOption.id}`,
          type: 'before_after',
          title: `Option 0${focusedOption.optionNumber} — ${focusedOption.title}`,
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

  return (
    <section className="rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xs overflow-hidden">
      {/* Gallery Header */}
      <div className="border-b border-[#E6E0D5] bg-white px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C25E3A]">
              3 Pictorial Landscaping Options · {artifact.city}
            </p>
            <h3 className="font-display text-xl font-medium tracking-tight text-[#181C18]">
              {artifact.title}
            </h3>
            <p className="text-xs leading-relaxed text-[#576158] max-w-2xl">
              {artifact.climateNote} Compare the 3 visual concepts rendered onto
              your photo, inspect every plant, pot, and cost below, then select
              your favorite to finalize and book a gardener.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isGeneratingMore}
              onClick={() => onGenerateMoreOptions(artifact)}
            >
              {isGeneratingMore ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              3 More Options
            </Button>
          </div>
        </div>
      </div>

      {/* 3-Up Pictorial Option Cards */}
      <div className="p-4 sm:p-5 space-y-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {options.map((opt) => {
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
                onClick={() => setFocusedId(opt.id)}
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
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                      <span className="absolute left-2.5 top-2.5 rounded-md bg-[#181C18]/80 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#FAF8F4] backdrop-blur-xs">
                        0{opt.optionNumber} · {opt.styleLabel}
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
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-white/92 px-2 py-1 text-[11px] font-medium text-[#181C18] shadow-xs hover:bg-white cursor-pointer"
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
                        0{opt.optionNumber} · {opt.styleLabel}
                      </span>
                    </div>
                  )}
                </div>

                {/* Option Details */}
                <div className="flex flex-1 flex-col justify-between p-3.5 space-y-3">
                  <div className="space-y-1.5">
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

                  {/* Quick Spec Strip */}
                  <div className="space-y-2 border-t border-[#EFECE4] pt-2.5">
                    <div className="flex items-center justify-between text-[11px] text-[#5B635C]">
                      <span className="inline-flex items-center gap-1">
                        <Flower2 className="h-3 w-3 text-[#216342]" />
                        {totalPlants} plants · {totalDecor} pots & decor
                      </span>
                      <span>{opt.maintenanceLevel} care</span>
                    </div>

                    <div className="flex items-baseline justify-between">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.08em] text-[#7A827A]">
                          Est. Scaping Cost
                        </p>
                        <p className="font-mono-tabular text-base font-semibold text-[#1B3B2B]">
                          {opt.currencySymbol}
                          {opt.estimatedTotal.toLocaleString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-[0.08em] text-[#7A827A]">
                          Token to Book
                        </p>
                        <p className="font-mono-tabular text-xs font-semibold text-[#C25E3A]">
                          {opt.currencySymbol}
                          {opt.tokenDepositAmount.toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      className="flex-1 text-xs"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusedId(opt.id);
                        onSelectAndFinalize(opt, artifact.city);
                      }}
                    >
                      Select & Finalize
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Focused Option Spec Sheet */}
        {focusedOption && (
          <div className="rounded-2xl border border-[#DFD9CC] bg-white overflow-hidden">
            {/* Spec Header + Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECE7DD] bg-[#FCFBF8] px-4 py-3.5 sm:px-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                  Option 0{focusedOption.optionNumber} Specification ·{' '}
                  {focusedOption.styleLabel}
                </p>
                <h4 className="font-display text-lg font-medium text-[#181C18]">
                  {focusedOption.title}
                </h4>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-[#EFECE4] p-1">
                <button
                  type="button"
                  onClick={() => setDetailTab('items')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    detailTab === 'items'
                      ? 'bg-white text-[#1B3B2B] shadow-xs'
                      : 'text-[#5A635B] hover:text-[#181C18]'
                  }`}
                >
                  Plants, Pots & Decor
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('cost')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    detailTab === 'cost'
                      ? 'bg-white text-[#1B3B2B] shadow-xs'
                      : 'text-[#5A635B] hover:text-[#181C18]'
                  }`}
                >
                  Scaping Cost ({focusedOption.currencySymbol}
                  {focusedOption.estimatedTotal.toLocaleString()})
                </button>
                {focusedBeforeAfter && (
                  <button
                    type="button"
                    onClick={() => setDetailTab('slider')}
                    className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      detailTab === 'slider'
                        ? 'bg-white text-[#1B3B2B] shadow-xs'
                        : 'text-[#5A635B] hover:text-[#181C18]'
                    }`}
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    Before / After
                  </button>
                )}
              </div>
            </div>

            {/* Spec Body */}
            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525B53]">
                <p className="max-w-2xl leading-relaxed">
                  {focusedOption.summary}
                </p>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#4A534B] shrink-0">
                  <Clock className="h-3.5 w-3.5 text-[#C25E3A]" />
                  {focusedOption.estimatedSetupTime}
                </span>
              </div>

              {detailTab === 'items' && (
                <div className="grid gap-4 md:grid-cols-2">
                  {/* Plants Column */}
                  <div className="rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                        Plants & Placement
                      </h5>
                      <span className="text-[11px] text-[#6B746C]">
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
                          <span className="shrink-0 rounded border border-[#DFD9CC] bg-white px-2 py-0.5 text-[10px] font-medium text-[#4A534B]">
                            {PLACEMENT_LABELS[plant.placement] || plant.placement}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Pots & Decor Column */}
                  <div className="rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                        Pots, Lighting & Decor
                      </h5>
                      <span className="text-[11px] text-[#6B746C]">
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
              )}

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

              {detailTab === 'slider' && focusedBeforeAfter && (
                <BeforeAfterSlider
                  artifact={focusedBeforeAfter}
                  onInspect={onInspectOptionBeforeAfter}
                />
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
                className="px-4"
              >
                Finalize Option 0{focusedOption.optionNumber} & Pay{' '}
                {focusedOption.currencySymbol}
                {focusedOption.tokenDepositAmount.toLocaleString()} Token
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
