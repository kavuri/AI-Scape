import React, { useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ClipboardList,
  ExternalLink,
  MapPin,
  Store,
  X,
} from 'lucide-react';
import type {
  DesignRecommendation,
  LandscapeLineItem,
  LightCondition,
  RegionalProfile,
  SpaceAnalysis,
} from '../types/garden.ts';

interface SelectedDesignViewProps {
  design: DesignRecommendation;
  space: SpaceAnalysis;
  lightCondition: LightCondition;
  regionProfile: RegionalProfile;
  photoPreview: string;
  isSaved: boolean;
  onSaveDesign: () => void;
  onBackToStudio: () => void;
}

export const SelectedDesignView: React.FC<SelectedDesignViewProps> = ({
  design,
  space,
  lightCondition,
  regionProfile,
  photoPreview,
  isSaved,
  onSaveDesign,
  onBackToStudio,
}) => {
  const [showWorkOrderModal, setShowWorkOrderModal] = useState(false);

  const grandTotal = design.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const plantsTotal = design.items
    .filter((i) => i.category === 'plant')
    .reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const hardscapeTotal = grandTotal - plantsTotal;

  // Group items by local shop / vendor
  const vendorGroupsMap = new Map<
    string,
    {
      vendorName: string;
      vendorAddress: string;
      mapUrl: string;
      services: string[];
      items: LandscapeLineItem[];
      subtotal: number;
    }
  >();

  for (const item of design.items) {
    const key = item.vendorName || 'Local Nursery';
    const matchedVendor = regionProfile.vendors.find(
      (v) => v.id === item.vendorId || v.name.toLowerCase() === key.toLowerCase()
    );
    const existing = vendorGroupsMap.get(key) ?? {
      vendorName: matchedVendor?.name ?? key,
      vendorAddress: matchedVendor?.address ?? item.vendorAddress ?? regionProfile.regionLabel,
      mapUrl:
        matchedVendor?.websiteOrMapUrl ??
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${key} ${regionProfile.regionLabel}`)}`,
      services: matchedVendor?.services ?? ['Local Pickup', 'Plant Advice'],
      items: [],
      subtotal: 0,
    };
    existing.items.push(item);
    existing.subtotal += item.quantity * item.unitPrice;
    vendorGroupsMap.set(key, existing);
  }

  const vendorGroups = Array.from(vendorGroupsMap.values());

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToStudio}
          className="inline-flex items-center gap-2 min-h-[44px] px-3 py-2 -ml-3 rounded-xl text-sm font-medium text-[#526056] hover:text-[#141E18] hover:bg-[#F0F2EE] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Recommendations</span>
        </button>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onSaveDesign}
            className={`min-h-[44px] px-4 py-2 rounded-xl border text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer ${
              isSaved
                ? 'bg-[#E6EFE9] border-[#1F5E3B]/30 text-[#1F5E3B]'
                : 'bg-white border-[#D4DBD1] text-[#141E18] hover:bg-[#F0F2EE]'
            }`}
          >
            {isSaved ? <Check className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
            <span>{isSaved ? 'Saved to My Designs' : 'Save This Design'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowWorkOrderModal(true)}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#141E18] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#233229] transition-colors cursor-pointer"
          >
            <ClipboardList className="w-4 h-4" />
            <span>Generate Work Order</span>
          </button>
        </div>
      </div>

      {/* Selected Design Executive Cost Summary */}
      <section className="rounded-2xl border border-[#E1E5DD] bg-white p-6 lg:p-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-4">
            <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[#F0F2EE] border border-[#E1E5DD]">
              <img
                src={design.editedImageUrl || photoPreview || design.conceptImageUrl}
                alt={design.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#526056]">
              <span>Selected Landscape Plan</span>
              <span aria-hidden="true">·</span>
              <span>{regionProfile.regionLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {space.lengthFt} × {space.widthFt} ft ({space.areaSqFt} sq ft)
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{lightCondition}</span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#141E18]">
              {design.title}
            </h1>
            <p className="text-sm sm:text-base text-[#526056] leading-relaxed max-w-2xl">
              {design.climateAdaptationNote}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="rounded-xl bg-[#F4F6F3] p-4 border border-[#E6EAE3]">
                <p className="text-xs text-[#526056]">Plants &amp; Greenery</p>
                <p className="mt-1 font-mono-num text-xl font-semibold text-[#141E18]">
                  ${plantsTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </p>
              </div>
              <div className="rounded-xl bg-[#F4F6F3] p-4 border border-[#E6EAE3]">
                <p className="text-xs text-[#526056]">Pots, Tiles &amp; Mats</p>
                <p className="mt-1 font-mono-num text-xl font-semibold text-[#141E18]">
                  ${hardscapeTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </p>
              </div>
              <div className="rounded-xl bg-[#1F5E3B] p-4 text-white">
                <p className="text-xs text-white/80">Total Estimated Cost</p>
                <p className="mt-1 font-mono-num text-2xl font-semibold">
                  ${grandTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Local Shops & Purchase Locations */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#141E18]">
            Where to Buy &amp; Maintain in {regionProfile.regionLabel}
          </h2>
          <p className="mt-1 text-sm text-[#526056]">
            Items are sourced from {vendorGroups.length} cached local nurseries and landscape suppliers in your area.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {vendorGroups.map((group) => (
            <div
              key={group.vendorName}
              className="rounded-2xl border border-[#E1E5DD] bg-white overflow-hidden flex flex-col"
            >
              <div className="p-5 border-b border-[#ECEFE9] bg-[#F4F6F3] flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-[#1F5E3B]">
                    <Store className="w-4 h-4 shrink-0" />
                    <h3 className="font-display text-lg font-semibold text-[#141E18]">
                      {group.vendorName}
                    </h3>
                  </div>
                  <p className="mt-1 text-xs text-[#526056] flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#7A877E]" />
                    <span>{group.vendorAddress}</span>
                  </p>
                  <p className="mt-2 text-xs text-[#526056]">
                    Services: {group.services.join(' · ')}
                  </p>
                </div>

                <a
                  href={group.mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg border border-[#D4DBD1] bg-white text-xs font-medium text-[#141E18] hover:border-[#1F5E3B] whitespace-nowrap shrink-0"
                >
                  <span>Directions</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="p-5 flex-1 space-y-3">
                {group.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-4 pb-3 border-b border-[#F2F4F0] last:border-b-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#141E18]">{item.name}</p>
                      <p className="text-xs text-[#526056]">
                        {item.quantity} × {item.unitLabel} · {item.zoneName}
                      </p>
                    </div>
                    <span className="font-mono-num text-sm font-semibold text-[#141E18] shrink-0">
                      ${(item.quantity * item.unitPrice).toFixed(0)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="px-5 py-3.5 bg-[#F8F9F7] border-t border-[#ECEFE9] flex items-center justify-between text-sm font-semibold">
                <span className="text-[#526056]">Shop Subtotal</span>
                <span className="font-mono-num text-[#1F5E3B]">
                  ${group.subtotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </span>
              </div>
            </div>
          ))}
        </div>

        {regionProfile.mapsPlaces && regionProfile.mapsPlaces.length > 0 && (
          <div className="rounded-2xl border border-[#E1E5DD] bg-[#F4F6F3] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#141E18]">
              Google Maps Nursery Locations &amp; Reviews in {regionProfile.regionLabel}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {regionProfile.mapsPlaces.map((place) => (
                <a
                  key={place.uri}
                  href={place.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl border border-[#DDE2DA] bg-white p-3.5 hover:border-[#1F5E3B] transition-colors block"
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#1F5E3B]">
                    <span className="truncate">{place.title}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </div>
                  {place.reviewSnippets && place.reviewSnippets.length > 0 && (
                    <p className="mt-1 text-xs text-[#526056] line-clamp-2">
                      “{place.reviewSnippets[0]}”
                    </p>
                  )}
                </a>
              ))}
            </div>
          </div>
        )}
      </section>

      {showWorkOrderModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 border border-[#E1E5DD] shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#1F5E3B]">Planned Feature Preview</p>
                <h3 className="mt-1 font-display text-xl font-semibold text-[#141E18]">
                  Nursery &amp; Installation Work Order
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowWorkOrderModal(false)}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-[#526056] hover:bg-[#F0F2EE] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="mt-3 text-sm text-[#526056] leading-relaxed">
              In the upcoming release, you will be able to export this saved design directly into a vendor-ready purchase &amp; installation work order for <strong className="text-[#141E18]">{design.title}</strong> (${grandTotal.toFixed(0)} total across {vendorGroups.length} local shops), complete with delivery scheduling and maintenance visits.
            </p>
            <div className="mt-5 flex justify-end gap-3">
              {!isSaved && (
                <button
                  type="button"
                  onClick={() => {
                    onSaveDesign();
                    setShowWorkOrderModal(false);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1F5E3B] text-white text-sm font-semibold hover:bg-[#184C2F] cursor-pointer"
                >
                  Save Design for Later
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowWorkOrderModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4DBD1] text-sm font-medium text-[#141E18] hover:bg-[#F0F2EE] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
