'use client';

import {
  Bookmark,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ImagePlus,
  LocateFixed,
  MapPin,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import type {
  BeforeAfterArtifact,
  DesignPlanArtifact,
  DispatchedWorkOrder,
  SavedDesignSnapshot,
} from '@/lib/types';

export type StudioPanelTab = 'studio' | 'orders' | 'saved';

interface StudioWorkspacePanelProps {
  activeImageDataUrl: string | null;
  activeCity: string;
  activeLightCondition: string;
  locatingGps: boolean;
  inspectedBeforeAfter: BeforeAfterArtifact | null;
  latestDesignPlan: DesignPlanArtifact | null;
  savedDesigns: SavedDesignSnapshot[];
  workOrders: DispatchedWorkOrder[];
  activeTab: StudioPanelTab;
  onTabChange: (tab: StudioPanelTab) => void;
  onCityChange: (city: string) => void;
  onLightChange: (light: string) => void;
  onDetectGps: () => void;
  onRequestUpload: () => void;
  onClearImage: () => void;
  onSaveCurrentDesign: () => void;
  onLoadSavedDesign: (snapshot: SavedDesignSnapshot) => void;
  onDeleteSavedDesign: (id: string) => void;
  onInspectWorkOrder: (order: DispatchedWorkOrder) => void;
  onQuickPrompt: (prompt: string) => void;
  isSending?: boolean;
}

const LIGHT_OPTIONS = [
  { value: 'low-light', label: 'Low Light' },
  { value: 'medium indirect light', label: 'Medium' },
  { value: 'outdoor full sun', label: 'Outdoor Sun' },
];

export function StudioWorkspacePanel({
  activeImageDataUrl,
  activeCity,
  activeLightCondition,
  locatingGps,
  inspectedBeforeAfter,
  latestDesignPlan,
  savedDesigns,
  workOrders,
  activeTab,
  onTabChange,
  onCityChange,
  onLightChange,
  onDetectGps,
  onRequestUpload,
  onClearImage,
  onSaveCurrentDesign,
  onLoadSavedDesign,
  onDeleteSavedDesign,
  onInspectWorkOrder,
  onQuickPrompt,
  isSending = false,
}: StudioWorkspacePanelProps) {
  return (
    <aside className="flex h-full flex-col border-l border-[#E4DFD4] bg-[#FAF8F4]">
      {/* Panel Mode Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E8E3D9] px-4 py-3.5">
        <div className="flex items-center gap-0.5 rounded-lg bg-[#EFECE4] p-1">
          <button
            type="button"
            onClick={() => onTabChange('studio')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'studio'
                ? 'bg-white text-[#1B3B2B] shadow-xs'
                : 'text-[#5A635B] hover:text-[#181C18]'
            }`}
          >
            Site
          </button>
          <button
            type="button"
            onClick={() => onTabChange('orders')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'orders'
                ? 'bg-white text-[#1B3B2B] shadow-xs'
                : 'text-[#5A635B] hover:text-[#181C18]'
            }`}
          >
            Orders ({workOrders.length})
          </button>
          <button
            type="button"
            onClick={() => onTabChange('saved')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'saved'
                ? 'bg-white text-[#1B3B2B] shadow-xs'
                : 'text-[#5A635B] hover:text-[#181C18]'
            }`}
          >
            Saved ({savedDesigns.length})
          </button>
        </div>

        {(inspectedBeforeAfter || latestDesignPlan) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onSaveCurrentDesign}
          >
            <Bookmark className="h-3.5 w-3.5" />
            Save
          </Button>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {activeTab === 'studio' ? (
          <>
            {/* Active Site Photo */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                  Active Space Photo
                </h2>
                {activeImageDataUrl && (
                  <button
                    type="button"
                    onClick={onClearImage}
                    className="inline-flex items-center gap-1 text-[11px] text-[#7A827A] hover:text-[#B9382C] cursor-pointer"
                  >
                    <X className="h-3 w-3" /> Clear
                  </button>
                )}
              </div>

              {activeImageDataUrl ? (
                <div className="group relative overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
                  <img
                    src={activeImageDataUrl}
                    alt="Active balcony reference"
                    className="aspect-[16/10] w-full object-cover"
                  />
                  <div className="space-y-2 bg-white px-3 py-2.5 border-t border-[#EFECE4]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#434B44]">
                        Ready for pictorial scaping
                      </span>
                      <button
                        type="button"
                        onClick={onRequestUpload}
                        className="text-xs font-medium text-[#1B3B2B] hover:underline cursor-pointer"
                      >
                        Replace
                      </button>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={isSending}
                      className="w-full text-xs"
                      onClick={() =>
                        onQuickPrompt(
                          `Show me 3 distinct pictorial landscaping options for my uploaded photo in ${activeCity} (${activeLightCondition}) with plants, pots, decor items, and full scaping costs.`
                        )
                      }
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Generate 3 Pictorial Options
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onRequestUpload}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#CFC9BC] bg-white px-4 py-7 text-center transition-colors hover:border-[#1B3B2B] hover:bg-[#F5F8F6] cursor-pointer"
                >
                  <ImagePlus className="h-5 w-5 text-[#1B3B2B]" />
                  <div>
                    <p className="text-xs font-semibold text-[#181C18]">
                      Upload balcony or room photo
                    </p>
                    <p className="text-[11px] text-[#6B746C] mt-0.5">
                      Get 3 pictorial options with plants, pots & costs
                    </p>
                  </div>
                </button>
              )}
            </section>

            {/* Site Parameters: City + Light Condition */}
            <section className="space-y-4 rounded-2xl border border-[#E4DFD4] bg-white p-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="ai-scape-city"
                  className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#C25E3A]" />
                  City or Neighborhood
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="ai-scape-city"
                    value={activeCity}
                    onChange={(e) => onCityChange(e.target.value)}
                    placeholder="e.g. Lalbagh, Bengaluru"
                    className="text-xs h-9"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    onClick={onDetectGps}
                    disabled={locatingGps}
                    title="Use current GPS location"
                  >
                    <LocateFixed
                      className={`h-4 w-4 ${locatingGps ? 'animate-pulse text-[#C25E3A]' : ''}`}
                    />
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]">
                  <Sun className="h-3.5 w-3.5 text-[#C25E3A]" />
                  Light Condition
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {LIGHT_OPTIONS.map((opt) => {
                    const active = activeLightCondition === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onLightChange(opt.value)}
                        className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                            : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#434B44] hover:border-[#C7C0B2]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Pinned Before/After Preview */}
            {inspectedBeforeAfter && (
              <section className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                  Pinned Visual Preview
                </h2>
                <BeforeAfterSlider artifact={inspectedBeforeAfter} compact />
              </section>
            )}

            {/* Active Cost Estimate Summary */}
            {latestDesignPlan && (
              <section className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#6B746C]">
                      Active Estimate
                    </p>
                    <p className="font-display text-base font-medium text-[#181C18]">
                      {latestDesignPlan.title}
                    </p>
                  </div>
                  <p className="font-mono-tabular text-lg font-semibold text-[#1B3B2B]">
                    {latestDesignPlan.currencySymbol}
                    {latestDesignPlan.estimatedTotal.toLocaleString()}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-[#FAF8F4] p-2 border border-[#EFECE4]">
                    <p className="font-mono-tabular text-sm font-semibold text-[#181C18]">
                      {latestDesignPlan.plants.hanging.length}
                    </p>
                    <p className="text-[11px] text-[#6B746C]">Hanging</p>
                  </div>
                  <div className="rounded-lg bg-[#FAF8F4] p-2 border border-[#EFECE4]">
                    <p className="font-mono-tabular text-sm font-semibold text-[#181C18]">
                      {latestDesignPlan.plants.railing.length}
                    </p>
                    <p className="text-[11px] text-[#6B746C]">Railing</p>
                  </div>
                  <div className="rounded-lg bg-[#FAF8F4] p-2 border border-[#EFECE4]">
                    <p className="font-mono-tabular text-sm font-semibold text-[#181C18]">
                      {latestDesignPlan.plants.floor.length}
                    </p>
                    <p className="text-[11px] text-[#6B746C]">Floor</p>
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() =>
                    onQuickPrompt(
                      `Show me nearby plant nurseries in ${latestDesignPlan.city} where I can buy these plants and pots`
                    )
                  }
                >
                  <MapPin className="h-3.5 w-3.5" />
                  Locate Local Nurseries
                </Button>
              </section>
            )}
          </>
        ) : activeTab === 'orders' ? (
          /* Dispatched Gardener Work Orders */
          <div className="space-y-3">
            {workOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#D6D0C4] bg-white p-6 text-center space-y-1.5">
                <ClipboardCheck className="h-5 w-5 text-[#6B746C] mx-auto" />
                <p className="text-sm font-medium text-[#181C18]">
                  No gardener orders yet
                </p>
                <p className="text-xs text-[#6B746C]">
                  Select any pictorial option, customize plants and pots, and
                  pay a booking token to dispatch a gardening team.
                </p>
              </div>
            ) : (
              workOrders.map((order) => (
                <div
                  key={order.orderId}
                  className="rounded-2xl border border-[#E4DFD4] bg-white overflow-hidden"
                >
                  {(order.afterImageUrl || order.beforeImageUrl) && (
                    <img
                      src={order.afterImageUrl || order.beforeImageUrl}
                      alt={order.optionTitle}
                      className="aspect-[16/9] w-full object-cover border-b border-[#EFECE4]"
                    />
                  )}
                  <div className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B5E3A]">
                          <CheckCircle2 className="h-3 w-3" />
                          {order.orderId}
                        </span>
                        <p className="text-sm font-semibold text-[#181C18] mt-0.5">
                          {order.optionTitle}
                        </p>
                        <p className="text-[11px] text-[#6B746C]">
                          {order.gardenerPartner}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono-tabular text-xs font-semibold text-[#1B3B2B]">
                          {order.currencySymbol}
                          {order.totalAmount.toLocaleString()}
                        </p>
                        <p className="font-mono-tabular text-[10px] text-[#C25E3A]">
                          Token: {order.currencySymbol}
                          {order.tokenPaid.toLocaleString()}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-[#525B53]">
                      <Calendar className="h-3 w-3 text-[#C25E3A]" />
                      <span>
                        {order.preferredDate} · {order.preferredSlot}
                      </span>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="subtle"
                      className="w-full text-xs"
                      onClick={() => onInspectWorkOrder(order)}
                    >
                      View Work Order Receipt
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          /* Saved Designs Shelf */
          <div className="space-y-3">
            {savedDesigns.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#D6D0C4] bg-white p-6 text-center space-y-1.5">
                <Bookmark className="h-5 w-5 text-[#6B746C] mx-auto" />
                <p className="text-sm font-medium text-[#181C18]">
                  No saved designs yet
                </p>
                <p className="text-xs text-[#6B746C]">
                  Save any generated balcony render or localized budget plan to
                  compare options later.
                </p>
              </div>
            ) : (
              savedDesigns.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-[#E4DFD4] bg-white overflow-hidden"
                >
                  {item.beforeAfter?.afterImageUrl && (
                    <img
                      src={item.beforeAfter.afterImageUrl}
                      alt={item.title}
                      className="aspect-[16/9] w-full object-cover border-b border-[#EFECE4]"
                    />
                  )}
                  <div className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#181C18]">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-[#6B746C]">
                          {item.city || 'Custom Site'} ·{' '}
                          {new Date(item.savedAt).toLocaleDateString()}
                        </p>
                      </div>
                      {item.designPlan && (
                        <span className="font-mono-tabular text-xs font-semibold text-[#1B3B2B]">
                          {item.designPlan.currencySymbol}
                          {item.designPlan.estimatedTotal.toLocaleString()}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="subtle"
                        className="flex-1"
                        onClick={() => onLoadSavedDesign(item)}
                      >
                        Restore to Canvas
                      </Button>
                      <Button
                        type="button"
                        size="iconSm"
                        variant="ghost"
                        onClick={() => onDeleteSavedDesign(item.id)}
                        aria-label="Delete saved design"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#8C4532]" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
