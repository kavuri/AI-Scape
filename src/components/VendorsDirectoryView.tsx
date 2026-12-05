import React, { useState } from 'react';
import { Compass, ExternalLink, MapPin, RefreshCw, Search, Store } from 'lucide-react';
import type { MapsPlaceLink, RegionalProfile } from '../types/garden.ts';

interface VendorsDirectoryViewProps {
  activeRegion: RegionalProfile | null;
  isLoading: boolean;
  onLookupRegion: (regionQuery: string, forceRefresh?: boolean) => void;
  onLocateMe: () => void;
}

const POPULAR_REGIONS = [
  'Bengaluru, India',
  'Mumbai, India',
  'Hyderabad, India',
  'Phoenix, AZ',
  'Austin, TX',
  'Seattle, WA',
];

export const VendorsDirectoryView: React.FC<VendorsDirectoryViewProps> = ({
  activeRegion,
  isLoading,
  onLookupRegion,
  onLocateMe,
}) => {
  const [searchInput, setSearchInput] = useState(activeRegion?.regionLabel ?? '');
  const [areaMatches, setAreaMatches] = useState<Array<{ label: string; climateHint: string }>>([]);
  const [searchMapsPlaces, setSearchMapsPlaces] = useState<MapsPlaceLink[]>([]);
  const [isSearchingAreas, setIsSearchingAreas] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) return;

    setIsSearchingAreas(true);
    try {
      const resp = await fetch('/api/locations/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setAreaMatches(data.suggestions ?? []);
        setSearchMapsPlaces(data.mapsPlaces ?? []);
      }
    } catch {
      // fall through to direct lookup
    } finally {
      setIsSearchingAreas(false);
    }

    onLookupRegion(q, false);
  };

  const combinedMapsPlaces =
    (activeRegion?.mapsPlaces && activeRegion.mapsPlaces.length > 0
      ? activeRegion.mapsPlaces
      : searchMapsPlaces) ?? [];

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-[#E1E5DD] bg-white p-6 lg:p-8 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#141E18]">
              Local Nursery &amp; Landscape Vendor Cache
            </h1>
            <p className="mt-1.5 text-sm text-[#526056] max-w-2xl leading-relaxed">
              Auto-locate via GPS or search your neighborhood anywhere in India or worldwide. Verdant Studio grounds nurseries with Google Search and Google Maps so you can buy and maintain local plants nearby.
            </p>
          </div>
          {activeRegion && (
            <button
              type="button"
              disabled={isLoading}
              onClick={() => onLookupRegion(activeRegion.regionLabel, true)}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-[#D4DBD1] bg-[#F8F9F7] text-xs font-semibold text-[#141E18] hover:bg-[#ECEFE9] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Search &amp; Maps</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#7A877E] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search neighborhood, city, or PIN/ZIP (e.g. Indiranagar Bengaluru, Bandra Mumbai)"
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl border border-[#D4DBD1] bg-white text-sm text-[#141E18] placeholder:text-[#7A877E] focus:outline-none focus:ring-2 focus:ring-[#1F5E3B]/30 focus:border-[#1F5E3B]"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading || isSearchingAreas}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1F5E3B] text-white text-sm font-semibold hover:bg-[#184C2F] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {isLoading || isSearchingAreas ? 'Searching Area...' : 'Search & Select Area'}
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={onLocateMe}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D4DBD1] bg-white text-sm font-medium text-[#141E18] hover:bg-[#F0F2EE] inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Compass className="w-4 h-4 text-[#1F5E3B]" />
            <span>Auto-Select GPS</span>
          </button>
        </form>

        {areaMatches.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-xs font-semibold text-[#526056]">Select exact neighborhood / area:</p>
            <div className="flex flex-wrap gap-2">
              {areaMatches.map((area) => (
                <button
                  key={area.label}
                  type="button"
                  onClick={() => {
                    setSearchInput(area.label);
                    onLookupRegion(area.label, false);
                  }}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#D4DBD1] bg-[#F8F9F7] text-left hover:border-[#1F5E3B] transition-colors cursor-pointer"
                >
                  <span className="block text-xs font-semibold text-[#141E18]">{area.label}</span>
                  <span className="block text-[11px] text-[#526056]">{area.climateHint}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#526056]">Quick Regions:</span>
          {POPULAR_REGIONS.map((city) => (
            <button
              key={city}
              type="button"
              onClick={() => {
                setSearchInput(city);
                onLookupRegion(city, false);
              }}
              className={`min-h-[36px] px-3 py-1 rounded-lg border font-medium transition-colors cursor-pointer ${
                activeRegion?.regionLabel.toLowerCase() === city.toLowerCase()
                  ? 'bg-[#1F5E3B] text-white border-[#1F5E3B]'
                  : 'bg-[#F8F9F7] text-[#526056] border-[#E1E5DD] hover:text-[#141E18]'
              }`}
            >
              {city}
            </button>
          ))}
        </div>
      </section>

      {activeRegion && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-[#E1E5DD] bg-[#F4F6F3] p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#1F5E3B] font-semibold">
              <span>{activeRegion.regionLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{activeRegion.hardinessZone}</span>
              <span aria-hidden="true">·</span>
              <span>
                {activeRegion.cacheHit
                  ? 'Served from Local Vendor Cache'
                  : 'Grounded via Google Search & Maps'}
              </span>
            </div>
            <p className="text-sm font-medium text-[#141E18]">{activeRegion.climateSummary}</p>
            <p className="text-sm text-[#526056] leading-relaxed">
              {activeRegion.adaptationGuidance}
            </p>

            {/* Google Maps Grounding Links & Review Snippets */}
            {combinedMapsPlaces.length > 0 && (
              <div className="pt-3 border-t border-[#E1E5DD] space-y-2">
                <p className="text-xs font-semibold text-[#141E18]">
                  Verified Google Maps Garden Centers &amp; Nurseries
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {combinedMapsPlaces.map((place) => (
                    <a
                      key={place.uri}
                      href={place.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-xl border border-[#DDE2DA] bg-white p-3 hover:border-[#1F5E3B] transition-colors block"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#1F5E3B]">
                        <span className="truncate">{place.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </div>
                      {place.reviewSnippets && place.reviewSnippets.length > 0 && (
                        <p className="mt-1 text-[11px] text-[#526056] line-clamp-2">
                          “{place.reviewSnippets[0]}”
                        </p>
                      )}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Google Search Grounding Sources */}
            {activeRegion.groundingLinks.length > 0 && (
              <div className="pt-3 border-t border-[#E1E5DD] flex flex-wrap gap-3 text-xs">
                <span className="text-[#526056]">Google Search Sources:</span>
                {activeRegion.groundingLinks.map((link) => (
                  <a
                    key={link.uri}
                    href={link.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#1F5E3B] hover:underline inline-flex items-center gap-1"
                  >
                    <span>{link.title}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {activeRegion.vendors.map((vendor) => (
              <article
                key={vendor.id}
                className="rounded-2xl border border-[#E1E5DD] bg-white p-6 space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Store className="w-4 h-4 text-[#1F5E3B] shrink-0" />
                        <h3 className="font-display text-lg font-semibold text-[#141E18]">
                          {vendor.name}
                        </h3>
                      </div>
                      <p className="mt-1 text-xs text-[#526056] flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#7A877E] shrink-0" />
                        <span>{vendor.address}</span>
                      </p>
                    </div>
                    <a
                      href={vendor.websiteOrMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#D4DBD1] text-xs font-medium text-[#141E18] hover:border-[#1F5E3B] inline-flex items-center gap-1.5 shrink-0"
                    >
                      <span>Open Map</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  <p className="text-sm text-[#526056]">{vendor.specialty}</p>
                  <p className="text-xs text-[#526056]">
                    Services:{' '}
                    <strong className="font-medium text-[#141E18]">
                      {vendor.services.join(' · ')}
                    </strong>
                  </p>

                  <div className="pt-2 border-t border-[#ECEFE9] space-y-2">
                    <p className="text-xs font-semibold text-[#526056]">Cached Stock &amp; Pricing</p>
                    {vendor.catalogHighlights.map((item) => (
                      <div
                        key={item.name}
                        className="flex items-baseline justify-between gap-3 text-xs py-1"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-[#141E18]">{item.name}</span>
                          <span className="text-[#7A877E]"> · {item.unitLabel}</span>
                        </div>
                        <span className="font-mono-num font-semibold text-[#1F5E3B] shrink-0">
                          ${item.unitPrice}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
