import React from 'react';
import { Bookmark, Check, MapPin, Minus, Plus, ShoppingBag } from 'lucide-react';
import type { DesignRecommendation, ItemCategory, LandscapeLineItem } from '../types/garden.ts';

interface RightCostPaneProps {
  design: DesignRecommendation | null;
  onUpdateQuantity: (itemId: string, delta: number) => void;
  onSelectDesign: () => void;
  onSaveDesign: () => void;
  isSaved: boolean;
}

const CATEGORY_LABELS: Record<ItemCategory, string> = {
  plant: 'Plants & Foliage',
  pot: 'Pots, Planters & Hanging Vessels',
  landscape: 'Tiles, Mats, Soil & Irrigation',
};

const CATEGORY_ORDER: ItemCategory[] = ['plant', 'pot', 'landscape'];

export const RightCostPane: React.FC<RightCostPaneProps> = ({
  design,
  onUpdateQuantity,
  onSelectDesign,
  onSaveDesign,
  isSaved,
}) => {
  if (!design) {
    return (
      <div className="rounded-2xl border border-[#E1E5DD] bg-white p-6 text-center">
        <ShoppingBag className="w-8 h-8 text-[#7A877E] mx-auto mb-3" />
        <h3 className="font-display text-lg font-semibold text-[#141E18]">
          Itemized Cost &amp; Materials
        </h3>
        <p className="mt-2 text-sm text-[#526056] leading-relaxed">
          Upload or select a space photo and generate tailored recommendations to view plants, pots, tiles, mats, local vendor attribution, and itemized pricing here.
        </p>
      </div>
    );
  }

  const plantsSubtotal = design.items
    .filter((i) => i.category === 'plant')
    .reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const hardscapeSubtotal = design.items
    .filter((i) => i.category !== 'plant')
    .reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const grandTotal = plantsSubtotal + hardscapeSubtotal;

  const grouped = CATEGORY_ORDER.map((cat) => ({
    category: cat,
    label: CATEGORY_LABELS[cat],
    items: design.items.filter((item) => item.category === cat),
  })).filter((g) => g.items.length > 0);

  return (
    <aside
      aria-label="Itemized Bill of Materials and Cost"
      className="flex flex-col rounded-2xl border border-[#E1E5DD] bg-white overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[#E1E5DD] bg-[#F4F6F3]">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-display text-lg font-semibold text-[#141E18] truncate">
            {design.title}
          </h3>
          <span className="font-mono-num text-base font-semibold text-[#1F5E3B] whitespace-nowrap shrink-0">
            ${grandTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
          </span>
        </div>
        <p className="mt-1 text-xs text-[#526056]">
          {design.items.length} line items · Adjust quantities to recalculate total
        </p>
      </div>

      <div className="divide-y divide-[#ECEFE9] max-h-[540px] lg:max-h-[calc(100vh-340px)] overflow-y-auto">
        {grouped.map((group) => (
          <div key={group.category} className="px-5 py-4">
            <h4 className="text-xs font-semibold tracking-wide text-[#526056] mb-3">
              {group.label}
            </h4>
            <div className="space-y-3.5">
              {group.items.map((item: LandscapeLineItem) => {
                const lineCost = item.quantity * item.unitPrice;
                return (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 pb-3 border-b border-[#F2F4F0] last:border-b-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#141E18] leading-snug">
                        {item.name}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#526056]">
                        <span>{item.zoneName}</span>
                        <span aria-hidden="true">·</span>
                        <span>${item.unitPrice.toFixed(0)} / {item.unitLabel}</span>
                      </div>
                      <p className="mt-1 text-xs text-[#1F5E3B] flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{item.vendorName}</span>
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="font-mono-num text-sm font-semibold text-[#141E18]">
                        ${lineCost.toFixed(0)}
                      </span>
                      <div className="inline-flex items-center rounded-lg border border-[#D4DBD1] bg-[#F8F9F7]">
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.id, -1)}
                          aria-label={`Decrease quantity for ${item.name}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#526056] hover:text-[#141E18] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono-num text-xs font-semibold px-2 text-[#141E18]">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.id, 1)}
                          aria-label={`Increase quantity for ${item.name}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#526056] hover:text-[#141E18] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="px-5 py-4 border-t border-[#E1E5DD] bg-[#F4F6F3] space-y-3">
        <div className="space-y-1.5 text-xs text-[#526056]">
          <div className="flex justify-between">
            <span>Plants &amp; Foliage Subtotal</span>
            <span className="font-mono-num font-medium text-[#141E18]">
              ${plantsSubtotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Pots, Tiles, Mats &amp; Soil</span>
            <span className="font-mono-num font-medium text-[#141E18]">
              ${hardscapeSubtotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="pt-2 border-t border-[#DDE2DA] flex justify-between items-baseline text-sm font-semibold text-[#141E18]">
            <span>Estimated Total Cost</span>
            <span className="font-mono-num text-xl text-[#1F5E3B]">
              ${grandTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onSaveDesign}
            className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
              isSaved
                ? 'bg-[#E6EFE9] border-[#1F5E3B]/30 text-[#1F5E3B]'
                : 'bg-white border-[#D4DBD1] text-[#141E18] hover:bg-[#F0F2EE]'
            }`}
          >
            {isSaved ? <Check className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
            <span>{isSaved ? 'Saved' : 'Save Design'}</span>
          </button>

          <button
            type="button"
            onClick={onSelectDesign}
            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1F5E3B] text-white text-sm font-semibold hover:bg-[#184C2F] transition-colors whitespace-nowrap cursor-pointer"
          >
            Select Design &amp; View Shops
          </button>
        </div>
      </div>
    </aside>
  );
};
