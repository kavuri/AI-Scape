'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Layers,
  Loader2,
  Minus,
  Mountain,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  TrendingUp,
} from 'lucide-react';
import type {
  CareMaterialRecommendation,
  CostLineItem,
  LandscapeOptionItem,
} from '@/lib/types';

interface DesignCareMaterialsPanelProps {
  option: LandscapeOptionItem;
  onAddCareMaterial: (optionId: string, material: CareMaterialRecommendation) => void;
  onUpdateCareMaterialQty: (
    optionId: string,
    materialName: string,
    delta: number
  ) => void;
  onAddAllCareMaterials: (
    optionId: string,
    materials: CareMaterialRecommendation[]
  ) => void;
}

function getRoleMeta(role: CareMaterialRecommendation['role']) {
  switch (role) {
    case 'growing_media':
      return { label: 'Growing Media', Icon: Layers, color: 'text-[#8B5A12]' };
    case 'drainage':
      return { label: 'Drainage & Aeration', Icon: Mountain, color: 'text-[#6A5A4D]' };
    case 'nutrition':
      return { label: 'Plant Nutrition', Icon: Sprout, color: 'text-[#1B3B2B]' };
    case 'pest_care':
      return { label: 'Natural Pest Care', Icon: ShieldCheck, color: 'text-[#256D85]' };
    case 'support':
      return { label: 'Plant Support', Icon: TrendingUp, color: 'text-[#C25E3A]' };
  }
}

export function getCareMaterialCostItemName(material: CareMaterialRecommendation): string {
  return `${material.name} (${material.packSize})`;
}

export function DesignCareMaterialsPanel({
  option,
  onAddCareMaterial,
  onUpdateCareMaterialQty,
  onAddAllCareMaterials,
}: DesignCareMaterialsPanelProps) {
  const [materials, setMaterials] = useState<CareMaterialRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const speciesKey = useMemo(
    () =>
      option.plants
        .map((p) => `${p.speciesId || ''}:${p.name}`)
        .join('|'),
    [option.plants]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadCareMaterials() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/plant-species/care-materials', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            speciesIds: option.plants.map((p) => p.speciesId || ''),
            plantNames: option.plants.map((p) => p.name),
            currencyCode: option.currencyCode || 'INR',
          }),
        });
        if (!res.ok) {
          throw new Error('Could not load care materials for this design.');
        }
        const data = (await res.json()) as {
          materials?: CareMaterialRecommendation[];
        };
        if (active) {
          setMaterials(Array.isArray(data.materials) ? data.materials : []);
        }
      } catch (err) {
        if (active && !(err instanceof DOMException && err.name === 'AbortError')) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load recommended care materials.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadCareMaterials();
    return () => {
      active = false;
      controller.abort();
    };
  }, [speciesKey, option.currencyCode, option.plants]);

  const findExistingCostLine = (
    material: CareMaterialRecommendation
  ): CostLineItem | undefined => {
    const exactName = getCareMaterialCostItemName(material).toLowerCase();
    return option.costItems.find(
      (c) => !c.excluded && c.item.toLowerCase() === exactName
    );
  };

  const addedCount = materials.filter((m) => Boolean(findExistingCostLine(m))).length;
  const unaddedMaterials = materials.filter((m) => !findExistingCostLine(m));

  return (
    <section
      aria-label="Recommended plant health and care materials to buy"
      className="border-t border-[#ECE7DD] bg-[#FAF8F4] px-4 py-5 sm:px-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1B3B2B]">
            <ShoppingBag className="h-3.5 w-3.5 text-[#C25E3A]" />
            <span>Plant Health &amp; Care Supplies for This Design</span>
          </div>
          <h5 className="font-display text-lg font-medium text-[#181C18]">
            Recommended Materials to Keep Your Plants Thriving
          </h5>
          <p className="text-xs text-[#5B635C]">
            Matched to the exact soil, drainage, nutrition, and pest-care needs of{' '}
            <span className="font-medium text-[#2A302A]">
              {option.plants.map((p) => p.name).join(', ')}
            </span>
            . Add any pack directly to your order or buy from a vendor.
          </p>
        </div>

        {!loading && materials.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {unaddedMaterials.length > 0 ? (
              <button
                type="button"
                onClick={() => onAddAllCareMaterials(option.id, unaddedMaterials)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#244E39] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Complete Care Kit ({unaddedMaterials.length})
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B3B2B]">
                <Check className="h-3.5 w-3.5" />
                All {addedCount} supplies added to order
              </span>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="text-xs text-[#963B25] bg-[#FCEAE6] rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-xs text-[#6B746C]">
          <Loader2 className="h-4 w-4 animate-spin text-[#1B3B2B]" />
          <span>Matching cocopeat, sand, compost, and fertilizers for your chosen plants…</span>
        </div>
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {materials.map((mat) => {
            const { label: roleLabel, Icon: RoleIcon, color: roleColor } = getRoleMeta(
              mat.role
            );
            const costLine = findExistingCostLine(mat);
            const itemNameKey = getCareMaterialCostItemName(mat);
            const topVendor = mat.sampleVendorListings[0];

            return (
              <article
                key={mat.tag}
                className={`flex flex-col justify-between rounded-xl border bg-white p-4 transition-colors ${
                  costLine ? 'border-[#1B3B2B]' : 'border-[#E4DFD4]'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <RoleIcon className={`h-4 w-4 shrink-0 ${roleColor}`} />
                      <span className="text-[11px] font-semibold text-[#5B635C] truncate">
                        {roleLabel}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-sm font-semibold text-[#1B3B2B] shrink-0">
                      {mat.currencySymbol}
                      {mat.unitPrice.toLocaleString()}
                    </span>
                  </div>

                  <div>
                    <h6 className="text-sm font-semibold text-[#181C18] leading-snug">
                      {mat.name}
                    </h6>
                    <p className="text-[11px] text-[#6B746C] mt-0.5">
                      {mat.packSize}
                      {mat.vendorListingCount > 0
                        ? ` · ${mat.vendorListingCount.toLocaleString('en-IN')} vendor listing${mat.vendorListingCount === 1 ? '' : 's'}`
                        : ''}
                    </p>
                  </div>

                  {mat.matchedPlants.length > 0 && (
                    <p className="text-[11px] text-[#1B3B2B]">
                      <span className="font-semibold">For: </span>
                      <span>{mat.matchedPlants.join(', ')}</span>
                    </p>
                  )}

                  <p className="text-xs leading-relaxed text-[#4A534B]">
                    {mat.whyNeeded}
                  </p>
                  <p className="text-[11px] leading-relaxed text-[#6B746C] border-t border-[#F0ECE4] pt-2">
                    <span className="font-medium text-[#384038]">How to use: </span>
                    {mat.usageTip}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#EFECE4] flex items-center justify-between gap-2">
                  {costLine ? (
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B3B2B]/30 bg-[#F2F7F4] px-1.5 py-1">
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${mat.name}`}
                        onClick={() => onUpdateCareMaterialQty(option.id, itemNameKey, -1)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white text-[#1B3B2B] hover:bg-[#E5F0EA] cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-[2.2rem] text-center font-mono-tabular text-xs font-semibold text-[#1B3B2B]">
                        {costLine.quantity} in bag
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${mat.name}`}
                        onClick={() => onUpdateCareMaterialQty(option.id, itemNameKey, 1)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white text-[#1B3B2B] hover:bg-[#E5F0EA] cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onAddCareMaterial(option.id, mat)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B3B2B] bg-white px-3 py-1.5 text-xs font-medium text-[#1B3B2B] hover:bg-[#1B3B2B] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add to Order
                    </button>
                  )}

                  {topVendor?.sourceUrl && (
                    <a
                      href={topVendor.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5B635C] hover:text-[#1B3B2B] hover:underline whitespace-nowrap shrink-0"
                    >
                      Vendor
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
