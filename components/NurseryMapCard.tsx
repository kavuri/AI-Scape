'use client';

import { useEffect, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  ExternalLink,
  MapPin,
  Phone,
  Search,
  Star,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  SurfaceCard,
  SurfaceCardBody,
  SurfaceCardFooter,
  SurfaceCardHeader,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  clearLastMapAuthError,
  getLastMapAuthError,
  type GmpMapAuthErrorDetail,
} from '@/components/GmpQuotaGuard';
import type { NurseryMapArtifact, NurseryPlace } from '@/lib/types';

interface NurseryMapCardProps {
  artifact: NurseryMapArtifact;
}

function BoundsFitter({
  pointsKey,
  points,
}: {
  pointsKey: string;
  points: Array<{ lat: number; lng: number }>;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(14);
      return;
    }
    let north = points[0].lat;
    let south = points[0].lat;
    let east = points[0].lng;
    let west = points[0].lng;
    for (const pt of points) {
      if (pt.lat > north) north = pt.lat;
      if (pt.lat < south) south = pt.lat;
      if (pt.lng > east) east = pt.lng;
      if (pt.lng < west) west = pt.lng;
    }
    map.fitBounds({ north, south, east, west }, 48);
    // pointsKey deterministically serializes points to prevent infinite re-runs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, pointsKey]);

  return null;
}

function NurseryMarkerItem({
  nursery,
  index,
  selected,
  onSelect,
  onClose,
}: {
  nursery: NurseryPlace;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={nursery.location}
        title={nursery.name}
        onClick={onSelect}
        zIndex={selected ? 50 : 10 + index}
      >
        <Pin
          background={selected ? '#C25E3A' : '#1B3B2B'}
          borderColor={selected ? '#8F3E22' : '#10261B'}
          glyphColor="#FFFFFF"
          glyphText={String(index + 1)}
          scale={selected ? 1.2 : 1}
        />
      </AdvancedMarker>

      {selected && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={260}
          onCloseClick={onClose}
        >
          <div className="p-1 space-y-1.5 text-[#181C18]">
            <p className="text-sm font-semibold leading-snug">{nursery.name}</p>
            {typeof nursery.rating === 'number' && (
              <p className="text-xs font-medium text-[#355342] flex items-center gap-1">
                <Star className="h-3 w-3 fill-[#C25E3A] text-[#C25E3A]" />
                {nursery.rating.toFixed(1)}
                {nursery.userRatingCount ? (
                  <span className="text-[#6B746C] font-normal">
                    ({nursery.userRatingCount} reviews)
                  </span>
                ) : null}
              </p>
            )}
            <p className="text-xs text-[#525B53] leading-snug">
              {nursery.shortAddress || nursery.formattedAddress}
            </p>
            <p className="text-xs text-[#1B3B2B] bg-[#F3F0E8] rounded-md px-2 py-1.5 leading-snug">
              {nursery.aiTip}
            </p>
            {nursery.googleMapsUri && (
              <a
                href={nursery.googleMapsUri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#C25E3A] hover:underline pt-0.5"
              >
                Open in Google Maps <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function NurseryMapCard({ artifact }: NurseryMapCardProps) {
  const [nurseries, setNurseries] = useState<NurseryPlace[]>(
    artifact.nurseries
  );
  const [center, setCenter] = useState(artifact.center);
  const [queryText, setQueryText] = useState(artifact.locationQuery);
  const [selectedId, setSelectedId] = useState<string | null>(
    artifact.nurseries[0]?.id ?? null
  );
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [mapAuthError, setMapAuthError] =
    useState<GmpMapAuthErrorDetail | null>(() => getLastMapAuthError());

  useEffect(() => {
    const handleAuthError = (event: Event) => {
      const detail = (event as CustomEvent<GmpMapAuthErrorDetail>).detail;
      setMapAuthError(detail || { reason: 'auth' });
    };
    window.addEventListener('gmp-map-auth-error', handleAuthError);
    return () => {
      window.removeEventListener('gmp-map-auth-error', handleAuthError);
    };
  }, []);

  const mapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';
  const points = nurseries.map((n) => n.location);
  const pointsKey = points
    .map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`)
    .join('|');

  const handleRefineSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = queryText.trim();
    if (!trimmed || searching) return;

    setSearching(true);
    setSearchError(null);

    try {
      const res = await fetch('/api/places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locationQuery: trimmed }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        nurseries?: NurseryPlace[];
        center?: { lat: number; lng: number } | null;
        quotaExceeded?: boolean;
        error?: string;
      };

      if (res.status === 429 || payload.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setSearchError(
          payload.error || 'Google Maps Platform Places API quota reached.'
        );
        return;
      }

      if (!res.ok) {
        setSearchError(
          payload.error || 'Unable to search nearby nurseries right now.'
        );
        return;
      }

      const nextList = Array.isArray(payload.nurseries)
        ? payload.nurseries
        : [];
      setNurseries(nextList);
      if (payload.center) {
        setCenter(payload.center);
      }
      setSelectedId(nextList[0]?.id ?? null);
      if (nextList.length === 0) {
        setSearchError(
          `No plant nurseries found for "${trimmed}". Try a nearby landmark or broader neighborhood.`
        );
      }
    } catch {
      setSearchError('Network error while contacting nursery search.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <SurfaceCard className="overflow-hidden">
      <SurfaceCardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B746C]">
            Verified Local Nurseries · Google Places
          </p>
          <h3 className="font-display text-lg font-medium text-[#181C18] mt-0.5">
            {artifact.title}
          </h3>
        </div>

        <form
          onSubmit={handleRefineSearch}
          className="flex items-center gap-2 w-full sm:w-auto"
        >
          <Input
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search another neighborhood..."
            className="sm:w-56 h-8 text-xs"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={searching}
          >
            {searching ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
          </Button>
        </form>
      </SurfaceCardHeader>

      <SurfaceCardBody className="p-0">
        {searchError && (
          <div className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{searchError}</span>
          </div>
        )}

        {/* Interactive Google Map with explicit container height (CF2), mapId (CF9), and mandatory attribution ID */}
        <div className="p-5 pb-3">
          {mapsApiKey && !mapAuthError ? (
            <div className="h-[320px] w-full overflow-hidden rounded-xl border border-[#E4DFD4] bg-[#EFECE4]">
              <APIProvider apiKey={mapsApiKey} libraries={['marker']}>
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={center}
                  defaultZoom={13}
                  gestureHandling="greedy"
                  streetViewControl={false}
                  mapTypeControl={false}
                  internalUsageAttributionIds={[
                    'gmp_mcp_codeassist_v1_aistudio',
                  ]}
                  className="h-full w-full"
                >
                  <BoundsFitter pointsKey={pointsKey} points={points} />
                  {nurseries.map((nursery, index) => (
                    <NurseryMarkerItem
                      key={nursery.id}
                      nursery={nursery}
                      index={index}
                      selected={selectedId === nursery.id}
                      onSelect={() => setSelectedId(nursery.id)}
                      onClose={() => setSelectedId(null)}
                    />
                  ))}
                </GoogleMap>
              </APIProvider>
            </div>
          ) : mapAuthError ? (
            <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-4 py-3 text-xs text-[#4E574F] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#181C18]">
                  Inline map preview blocked by API key restriction
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearLastMapAuthError();
                    setMapAuthError(null);
                  }}
                  className="text-xs font-semibold text-[#1B3B2B] hover:underline cursor-pointer shrink-0"
                >
                  Retry map
                </button>
              </div>
              {mapAuthError.reason === 'referer' && (
                <p className="text-[11px] leading-relaxed text-[#6B746C]">
                  Allow{' '}
                  <span className="font-mono text-[#2A302A]">
                    {typeof window !== 'undefined'
                      ? `${window.location.origin}/*`
                      : 'your app URL'}
                  </span>{' '}
                  under HTTP referrers in Google Cloud Credentials to view the
                  inline map. Use the store links below to open in Google Maps.
                </p>
              )}
            </div>
          ) : (
            <div className="flex h-[220px] w-full items-center justify-center rounded-xl border border-dashed border-[#D6D0C4] bg-[#FAF8F4] px-6 text-center text-xs text-[#5B635C]">
              Google Maps display requires NEXT_PUBLIC_GOOGLE_MAPS_API_KEY in
              environment configuration.
            </div>
          )}
        </div>

        {/* Store Directory Paired with Curated AI Buying Tips */}
        <div className="px-5 pb-5 grid gap-2.5 sm:grid-cols-2">
          {nurseries.map((nursery, idx) => {
            const isSelected = selectedId === nursery.id;
            return (
              <button
                key={nursery.id}
                type="button"
                onClick={() => setSelectedId(nursery.id)}
                className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-[#1B3B2B] bg-[#F3F7F4]'
                    : 'border-[#E8E3D9] bg-white hover:bg-[#FAF8F4]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`font-mono-tabular mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                        isSelected
                          ? 'bg-[#C25E3A] text-white'
                          : 'bg-[#1B3B2B] text-white'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#181C18] truncate">
                        {nursery.name}
                      </p>
                      <p className="text-[11px] text-[#6B746C] line-clamp-1">
                        {nursery.shortAddress || nursery.formattedAddress}
                      </p>
                    </div>
                  </div>

                  {typeof nursery.rating === 'number' && (
                    <span className="font-mono-tabular inline-flex items-center gap-1 text-xs font-semibold text-[#181C18] shrink-0">
                      <Star className="h-3 w-3 fill-[#C25E3A] text-[#C25E3A]" />
                      {nursery.rating.toFixed(1)}
                    </span>
                  )}
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-[#3F4840]">
                  <span className="font-semibold text-[#1B3B2B]">
                    {nursery.bestFor}:
                  </span>{' '}
                  {nursery.aiTip}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5B635C]">
                  {typeof nursery.openNow === 'boolean' && (
                    <span
                      className={
                        nursery.openNow
                          ? 'font-medium text-[#216342]'
                          : 'text-[#8C4532]'
                      }
                    >
                      {nursery.openNow ? 'Open now' : 'Closed now'}
                    </span>
                  )}
                  {nursery.phoneNumber && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      {nursery.phoneNumber}
                    </span>
                  )}
                  {nursery.googleMapsUri && (
                    <a
                      href={nursery.googleMapsUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 font-medium text-[#C25E3A] hover:underline ml-auto"
                    >
                      Directions <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </SurfaceCardBody>

      <SurfaceCardFooter>
        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#6B746C]">
          <MapPin className="h-3.5 w-3.5 text-[#1B3B2B]" />
          Click any pin or nursery card to focus location details
        </span>
        <span className="text-[11px] text-[#6B746C]">
          {nurseries.length} verified places
        </span>
      </SurfaceCardFooter>
    </SurfaceCard>
  );
}
