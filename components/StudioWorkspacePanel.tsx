'use client';

import { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileEdit,
  Loader2,
  LocateFixed,
  MapPin,
  Ruler,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import {
  clearLastMapAuthError,
  getLastMapAuthError,
  type GmpMapAuthErrorDetail,
} from '@/components/GmpQuotaGuard';
import {
  DEFAULT_ENVIRONMENT_CONDITIONS,
  EnvironmentalControlsGrid,
  WeatherAutoHintStrip,
  type AutoFilledEnvField,
} from '@/components/EnvironmentPlantMatcher';
import {
  FEET_PER_METER,
  buildSpaceDimensions,
  computeSpacePlantingGuidance,
  formatArea,
  formatLength,
  roundDim,
} from '@/lib/spaceSizing';
import type {
  BeforeAfterArtifact,
  DesignPlanArtifact,
  DispatchedWorkOrder,
  EnvironmentConditions,
  PersistedGeneratedView,
  PersistedGenerationRecord,
  PersistedSelectedDesign,
  PersistedUploadedPhoto,
  SavedDesignSnapshot,
  SpaceDimensions,
  WeatherEnvironmentSnapshot,
} from '@/lib/types';

export type StudioPanelTab = 'studio' | 'orders' | 'saved';

export interface SampleSpaceOption {
  id: string;
  label: string;
  subtitle: string;
  imagePath: string;
  defaultPrompt: string;
}

interface LocationSuggestion {
  placeId: string;
  fullText: string;
  mainText: string;
  secondaryText: string;
  location?: { lat: number; lng: number };
  googleMapsUri?: string;
}

interface SelectedPlaceState {
  name: string;
  formattedAddress: string;
  location?: { lat: number; lng: number };
  googleMapsUri?: string;
}

interface StudioWorkspacePanelProps {
  activeImageDataUrl: string | null;
  hasConversation: boolean;
  samples?: SampleSpaceOption[];
  selectedSampleId?: string | null;
  activeCity: string;
  activeCoordinates?: { lat: number; lng: number } | null;
  activeLightCondition: string;
  environmentConditions?: EnvironmentConditions;
  spaceDimensions?: SpaceDimensions | null;
  additionalImageUrls?: string[];
  locatingGps: boolean;
  inspectedBeforeAfter: BeforeAfterArtifact | null;
  latestDesignPlan: DesignPlanArtifact | null;
  savedDesigns: SavedDesignSnapshot[];
  workOrders: DispatchedWorkOrder[];
  generationHistory?: PersistedGenerationRecord[];
  uploadedPhotos?: PersistedUploadedPhoto[];
  selectedDesigns?: PersistedSelectedDesign[];
  generatedViews?: PersistedGeneratedView[];
  activeDraftId?: string | null;
  activeTab?: StudioPanelTab;
  panelMode?: 'site' | 'orders' | 'saved';
  envSavedToProfile?: boolean;
  weatherSnapshot?: WeatherEnvironmentSnapshot | null;
  weatherLoading?: boolean;
  weatherError?: string | null;
  autoFilledEnvFields?: AutoFilledEnvField[];
  onAutoDetectWeather?: () => void;
  onTabChange?: (tab: StudioPanelTab) => void;
  onOpenSaved?: () => void;
  onSelectSample?: (sample: SampleSpaceOption) => void;
  onCityChange: (city: string, coords?: { lat: number; lng: number } | null) => void;
  onLocationSelected?: (city: string, coords?: { lat: number; lng: number } | null) => void;
  onLightChange: (light: string) => void;
  onEnvironmentChange?: (next: EnvironmentConditions) => void;
  onSpaceDimensionsChange?: (next: SpaceDimensions | null) => void;
  onDetectGps: () => void;
  onClearImage: () => void;
  isCurrentDesignSaved?: boolean;
  onSaveCurrentDesign: () => void;
  onLoadSavedDesign: (snapshot: SavedDesignSnapshot) => void;
  onDeleteSavedDesign: (id: string) => void;
  onRestoreGeneration?: (record: PersistedGenerationRecord) => void;
  onDeleteDraft?: (generationId: string) => void;
  onReuseUploadedPhoto?: (photo: PersistedUploadedPhoto) => void;
  onDeleteUploadedPhoto?: (id: string) => void;
  onRestoreSelectedDesign?: (design: PersistedSelectedDesign) => void;
  onBookSelectedDesign?: (design: PersistedSelectedDesign) => void;
  onDeleteSelectedDesign?: (id: string) => void;
  onInspectWorkOrder: (order: DispatchedWorkOrder) => void;
  onLeaveFeedback?: (order: DispatchedWorkOrder) => void;
  onQuickPrompt: (prompt: string) => void;
  onClose?: () => void;
  isSending?: boolean;
}

function createSessionToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isQuotaError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('over_query_limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('429')
  );
}

function MapCenterSync({
  center,
}: {
  center: { lat: number; lng: number };
}) {
  const map = useMap();
  const centerKey = `${center.lat.toFixed(5)},${center.lng.toFixed(5)}`;

  useEffect(() => {
    if (!map) return;
    map.panTo(center);
    map.setZoom(13);
    // centerKey deterministically updates camera only when coordinates change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, centerKey]);

  return null;
}

function CityNeighborhoodSearch({
  activeCity,
  activeCoordinates = null,
  locatingGps,
  mapsApiKey,
  onCityChange,
  onLocationSelected,
  onDetectGps,
}: {
  activeCity: string;
  activeCoordinates?: { lat: number; lng: number } | null;
  locatingGps: boolean;
  mapsApiKey: string;
  onCityChange: (city: string, coords?: { lat: number; lng: number } | null) => void;
  onLocationSelected?: (city: string, coords?: { lat: number; lng: number } | null) => void;
  onDetectGps: () => void;
}) {
  const [cityQuery, setCityQuery] = useState(activeCity);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [isPredicting, setIsPredicting] = useState(false);
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<SelectedPlaceState | null>(
    null
  );
  const [showMapPreview, setShowMapPreview] = useState(false);
  const [mapAuthError, setMapAuthError] =
    useState<GmpMapAuthErrorDetail | null>(() => getLastMapAuthError());

  const [retryCount, setRetryCount] = useState(0);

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

  const httpSessionTokenRef = useRef<string>(createSessionToken());
  const skipNextAutocompleteRef = useRef(true);
  const lastLocalInputRef = useRef(activeCity);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeCity !== lastLocalInputRef.current) {
      skipNextAutocompleteRef.current = true;
      lastLocalInputRef.current = activeCity;
      setCityQuery(activeCity);
    }
  }, [activeCity]);

  useEffect(() => {
    if (activeCoordinates) {
      setSelectedPlace((prev) => ({
        name: activeCity,
        formattedAddress: activeCity,
        location: activeCoordinates,
        googleMapsUri: prev?.googleMapsUri,
      }));
      setShowMapPreview(true);
    }
  }, [activeCoordinates, activeCity]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const fetchHttpAutocomplete = async (trimmed: string, signal: AbortSignal) => {
    const res = await fetch('/api/location-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        mode: 'autocomplete',
        query: trimmed,
        sessionToken: httpSessionTokenRef.current,
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as {
      suggestions?: LocationSuggestion[];
      quotaExceeded?: boolean;
      error?: string;
    };

    if (res.status === 429 || payload.quotaExceeded) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      throw new Error(payload.error || 'Google Maps Places quota reached.');
    }

    if (!res.ok) {
      throw new Error(
        payload.error ||
          `Could not fetch place suggestions (status ${res.status}).`
      );
    }

    return Array.isArray(payload.suggestions) ? payload.suggestions : [];
  };

  const trimmedQuery = cityQuery.trim();

  // Debounced server-side Google Maps location autocomplete (>= 400ms, deduplicated, abortable)
  useEffect(() => {
    if (skipNextAutocompleteRef.current) {
      skipNextAutocompleteRef.current = false;
      return;
    }

    if (trimmedQuery.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setShowDropdown(false);
      setIsPredicting(false);
      return;
    }

    const requestKey = `${trimmedQuery}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) {
      return;
    }

    let cancelled = false;
    let completed = false;
    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;
      setIsPredicting(true);
      setLocationError(null);

      try {
        const list = await fetchHttpAutocomplete(
          trimmedQuery,
          controller.signal
        );
        if (cancelled) return;
        completed = true;
        setSuggestions(list);
        setShowDropdown(list.length > 0);
      } catch (err) {
        if (
          cancelled ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        completed = true;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Could not fetch place suggestions.';
        setLocationError(message);
        setSuggestions([]);
      } finally {
        if (!cancelled) {
          setIsPredicting(false);
        }
      }
    }, 400);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
      if (!completed && lastFetchedKeyRef.current === requestKey) {
        lastFetchedKeyRef.current = null;
      }
    };
  }, [trimmedQuery, retryCount]);

  const handleSelectPrediction = async (item: LocationSuggestion) => {
    skipNextAutocompleteRef.current = true;
    setShowDropdown(false);
    setSuggestions([]);
    setIsSearchingPlace(true);
    setLocationError(null);

    try {
      if (item.location || item.googleMapsUri) {
        const displayLabel = item.fullText || item.mainText;
        lastLocalInputRef.current = displayLabel;
        lastFetchedKeyRef.current = null;
        setCityQuery(displayLabel);
        setSelectedPlace({
          name: item.mainText || displayLabel,
          formattedAddress: item.fullText || displayLabel,
          location: item.location,
          googleMapsUri: item.googleMapsUri,
        });
        setShowMapPreview(true);
        onCityChange(displayLabel, item.location ?? null);
        onLocationSelected?.(displayLabel, item.location ?? null);
        return;
      }

      const res = await fetch('/api/location-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'details',
          placeId: item.placeId,
          sessionToken: httpSessionTokenRef.current,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        place?: {
          name: string;
          formattedAddress: string;
          shortAddress?: string;
          location?: { lat: number; lng: number };
          googleMapsUri?: string;
        };
        quotaExceeded?: boolean;
        error?: string;
      };

      httpSessionTokenRef.current = createSessionToken();

      if (res.status === 429 || payload.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setLocationError(payload.error || 'Google Maps Places quota reached.');
        return;
      }

      if (!res.ok || !payload.place) {
        setLocationError(payload.error || 'Could not load selected place.');
        return;
      }

      const displayLabel =
        payload.place.shortAddress ||
        payload.place.formattedAddress ||
        item.fullText;
      lastLocalInputRef.current = displayLabel;
      lastFetchedKeyRef.current = null;
      setCityQuery(displayLabel);
      setSelectedPlace({
        name: payload.place.name,
        formattedAddress: payload.place.formattedAddress,
        location: payload.place.location,
        googleMapsUri: payload.place.googleMapsUri,
      });
      setShowMapPreview(true);
      onCityChange(displayLabel, payload.place.location ?? null);
      onLocationSelected?.(displayLabel, payload.place.location ?? null);
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setLocationError(
        err instanceof Error ? err.message : 'Could not load selected place.'
      );
    } finally {
      setIsSearchingPlace(false);
    }
  };

  const handleExplicitPlaceSearch = async () => {
    const trimmed = cityQuery.trim();
    if (!trimmed || isSearchingPlace) return;

    skipNextAutocompleteRef.current = true;
    setShowDropdown(false);
    setSuggestions([]);
    setIsSearchingPlace(true);
    setLocationError(null);

    try {
      const res = await fetch('/api/location-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'search',
          query: trimmed,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        places?: Array<{
          name: string;
          formattedAddress: string;
          shortAddress?: string;
          location?: { lat: number; lng: number };
          googleMapsUri?: string;
        }>;
        quotaExceeded?: boolean;
        error?: string;
      };

      httpSessionTokenRef.current = createSessionToken();

      if (res.status === 429 || payload.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        throw new Error(payload.error || 'Google Maps Places quota reached.');
      }

      if (!res.ok) {
        throw new Error(payload.error || 'Place search failed.');
      }

      const first = payload.places?.[0];
      if (!first) {
        // Still fall back to Open-Meteo geocoding so weather auto-fills for typed addresses
        onCityChange(trimmed, null);
        onLocationSelected?.(trimmed, null);
        setLocationError(
          `No Google Maps pin matched "${trimmed}". Trying weather lookup by name…`
        );
        return;
      }

      const displayLabel =
        first.shortAddress || first.formattedAddress || first.name;
      lastLocalInputRef.current = displayLabel;
      lastFetchedKeyRef.current = null;
      setCityQuery(displayLabel);
      setSelectedPlace({
        name: first.name,
        formattedAddress: first.formattedAddress,
        location: first.location,
        googleMapsUri: first.googleMapsUri,
      });
      setShowMapPreview(true);
      onCityChange(displayLabel, first.location ?? null);
      onLocationSelected?.(displayLabel, first.location ?? null);
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      // Fall back to Open-Meteo geocoding so conditions still auto-set if Maps Search errors
      onCityChange(trimmed, null);
      onLocationSelected?.(trimmed, null);
      setLocationError(
        err instanceof Error
          ? err.message
          : 'Network error while searching Google Maps.'
      );
    } finally {
      setIsSearchingPlace(false);
    }
  };

  return (
    <div className="space-y-2" ref={searchContainerRef}>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor="ai-scape-city"
          className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]"
        >
          <MapPin className="h-3.5 w-3.5 text-[#C25E3A]" />
          City or Neighborhood
        </label>
        <span className="text-[10px] text-[#6B746C]">Google Maps Search</span>
      </div>

      <div className="relative">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Input
              id="ai-scape-city"
              value={cityQuery}
              onFocus={() => {
                if (suggestions.length > 0) setShowDropdown(true);
              }}
              onChange={(e) => {
                const val = e.target.value;
                skipNextAutocompleteRef.current = false;
                lastLocalInputRef.current = val;
                setCityQuery(val);
                onCityChange(val, null);
                if (!val.trim()) {
                  lastFetchedKeyRef.current = null;
                  setSuggestions([]);
                  setShowDropdown(false);
                  setLocationError(null);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (suggestions.length > 0) {
                    void handleSelectPrediction(suggestions[0]);
                  } else {
                    void handleExplicitPlaceSearch();
                  }
                }
              }}
              placeholder="Type city or neighborhood..."
              className={`text-base sm:text-xs h-11 sm:h-9 ${isSearchingPlace || isPredicting ? 'pr-8' : ''}`}
              autoComplete="off"
            />
            {(isSearchingPlace || isPredicting) && (
              <Loader2 className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#1B3B2B]" />
            )}
          </div>
          <Button
            type="button"
            size="icon"
            variant="outline"
            onClick={() => {
              if (suggestions.length > 0) {
                void handleSelectPrediction(suggestions[0]);
              } else {
                void handleExplicitPlaceSearch();
              }
            }}
            disabled={isSearchingPlace || cityQuery.trim().length < 2}
            title="Search & set location"
            aria-label="Search and set location"
            className="h-11 w-11 sm:h-9 sm:w-9 shrink-0"
          >
            <Search className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="outline"
            onClick={onDetectGps}
            disabled={locatingGps}
            title="Use current GPS location"
            aria-label="Use current GPS location"
            className="h-11 w-11 sm:h-9 sm:w-9 shrink-0"
          >
            <LocateFixed
              className={`h-4 w-4 ${locatingGps ? 'animate-pulse text-[#C25E3A]' : ''}`}
            />
          </Button>
        </div>

        {/* Google Places Autocomplete (New) Suggestions Dropdown */}
        {showDropdown && suggestions.length > 0 && (
          <ul
            role="listbox"
            aria-label="Google Maps place suggestions"
            className="absolute left-0 right-0 top-10 z-30 max-h-56 overflow-y-auto rounded-xl border border-[#DFD9CC] bg-white py-1 shadow-lg"
          >
            {suggestions.map((item) => (
              <li key={item.placeId}>
                <button
                  type="button"
                  onClick={() => void handleSelectPrediction(item)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-[#F3F6F4] cursor-pointer"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C25E3A]" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-[#181C18] truncate">
                      {item.mainText}
                    </p>
                    {item.secondaryText && (
                      <p className="text-[11px] text-[#6B746C] truncate">
                        {item.secondaryText}
                      </p>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {locationError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900"
        >
          <div className="flex items-start gap-1.5 min-w-0">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>{locationError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              lastFetchedKeyRef.current = null;
              setLocationError(null);
              setRetryCount((c) => c + 1);
            }}
            className="shrink-0 font-semibold underline text-amber-950 hover:text-amber-700 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Compact Google Map Pin Preview for Selected City / Neighborhood */}
      {showMapPreview &&
        selectedPlace &&
        (selectedPlace.location || selectedPlace.googleMapsUri) && (
          <div className="space-y-1.5 pt-1">
            {selectedPlace.location && mapsApiKey && !mapAuthError ? (
              <div className="h-[150px] w-full overflow-hidden rounded-xl border border-[#E4DFD4] bg-[#EFECE4]">
                <APIProvider apiKey={mapsApiKey} libraries={['marker']}>
                  <GoogleMap
                    mapId="DEMO_MAP_ID"
                    defaultCenter={selectedPlace.location}
                    defaultZoom={12}
                    gestureHandling="greedy"
                    streetViewControl={false}
                    mapTypeControl={false}
                    fullscreenControl={false}
                    internalUsageAttributionIds={[
                      'gmp_mcp_codeassist_v1_aistudio',
                    ]}
                    className="h-full w-full"
                  >
                    <MapCenterSync center={selectedPlace.location} />
                    <AdvancedMarker
                      position={selectedPlace.location}
                      title={selectedPlace.name}
                    >
                      <Pin
                        background="#C25E3A"
                        borderColor="#8F3E22"
                        glyphColor="#FFFFFF"
                      />
                    </AdvancedMarker>
                  </GoogleMap>
                </APIProvider>
              </div>
            ) : selectedPlace.location && mapAuthError ? (
              <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3 py-2.5 text-[11px] text-[#4E574F] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#181C18]">
                    Location pinned ({selectedPlace.location.lat.toFixed(4)},{' '}
                    {selectedPlace.location.lng.toFixed(4)})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearLastMapAuthError();
                      setMapAuthError(null);
                    }}
                    className="text-[11px] font-semibold text-[#1B3B2B] hover:underline cursor-pointer"
                  >
                    Retry map
                  </button>
                </div>
                {mapAuthError.reason === 'referer' && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] leading-relaxed text-[#6B746C]">
                      Inline map is blocked by your Maps API key&apos;s HTTP
                      referrer restriction. Add this URL under{' '}
                      <span className="font-medium text-[#2A302A]">
                        Website restrictions
                      </span>{' '}
                      in Google Cloud Credentials:
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#DFD9CC] bg-white px-2 py-1.5">
                      <code className="text-[10px] font-mono text-[#181C18] truncate">
                        {typeof window !== 'undefined'
                          ? `${window.location.origin}/*`
                          : 'https://your-app-url/*'}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof window !== 'undefined' && navigator.clipboard) {
                            void navigator.clipboard
                              .writeText(`${window.location.origin}/*`)
                              .catch(() => {});
                          }
                        }}
                        className="shrink-0 text-[10px] font-semibold text-[#1B3B2B] hover:underline cursor-pointer"
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#5B635C]">
              <span className="truncate">
                {selectedPlace.formattedAddress || selectedPlace.name}
              </span>
              <a
                href={
                  selectedPlace.googleMapsUri ||
                  (selectedPlace.location
                    ? `https://www.google.com/maps/search/?api=1&query=${selectedPlace.location.lat},${selectedPlace.location.lng}`
                    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedPlace.formattedAddress || selectedPlace.name)}`)
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 shrink-0 font-medium text-[#1B3B2B] hover:underline"
              >
                Maps <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        )}
    </div>
  );
}

export function StudioWorkspacePanel({
  activeImageDataUrl,
  hasConversation,
  activeCity,
  activeCoordinates = null,
  activeLightCondition,
  environmentConditions,
  spaceDimensions = null,
  additionalImageUrls = [],
  locatingGps,
  inspectedBeforeAfter,
  latestDesignPlan,
  savedDesigns,
  workOrders,
  generationHistory = [],
  uploadedPhotos = [],
  selectedDesigns = [],
  generatedViews = [],
  activeDraftId = null,
  activeTab = 'studio',
  panelMode,
  envSavedToProfile = false,
  weatherSnapshot = null,
  weatherLoading = false,
  weatherError = null,
  autoFilledEnvFields = [],
  onAutoDetectWeather,
  onTabChange,
  onOpenSaved,
  onCityChange,
  onLocationSelected,
  onLightChange,
  onEnvironmentChange,
  onSpaceDimensionsChange,
  onDetectGps,
  onClearImage,
  isCurrentDesignSaved = false,
  onSaveCurrentDesign,
  onLoadSavedDesign,
  onDeleteSavedDesign,
  onRestoreGeneration,
  onDeleteDraft,
  onReuseUploadedPhoto,
  onDeleteUploadedPhoto,
  onRestoreSelectedDesign,
  onBookSelectedDesign,
  onDeleteSelectedDesign,
  onInspectWorkOrder,
  onLeaveFeedback,
  onQuickPrompt,
  onClose,
  isSending = false,
}: StudioWorkspacePanelProps) {
  const mapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';
  const effectiveEnv: EnvironmentConditions = environmentConditions || {
    ...DEFAULT_ENVIRONMENT_CONDITIONS,
    lightCondition: activeLightCondition || 'medium indirect light',
  };
  const resolvedMode: 'site' | 'orders' | 'saved' =
    panelMode ?? (activeTab === 'orders' ? 'orders' : activeTab === 'saved' ? 'saved' : 'site');

  const [dimUnit, setDimUnit] = useState<'ft' | 'm'>(
    spaceDimensions?.displayUnit || 'ft'
  );
  const [lengthText, setLengthText] = useState<string>(() => {
    if (!spaceDimensions) return '';
    return spaceDimensions.displayUnit === 'm'
      ? String(roundDim(spaceDimensions.lengthFt / FEET_PER_METER, 2))
      : String(roundDim(spaceDimensions.lengthFt, 1));
  });
  const [widthText, setWidthText] = useState<string>(() => {
    if (!spaceDimensions) return '';
    return spaceDimensions.displayUnit === 'm'
      ? String(roundDim(spaceDimensions.widthFt / FEET_PER_METER, 2))
      : String(roundDim(spaceDimensions.widthFt, 1));
  });
  const [heightText, setHeightText] = useState<string>(() => {
    if (!spaceDimensions || spaceDimensions.heightFt === null) return '';
    return spaceDimensions.displayUnit === 'm'
      ? String(roundDim(spaceDimensions.heightFt / FEET_PER_METER, 2))
      : String(roundDim(spaceDimensions.heightFt, 1));
  });
  const [dimError, setDimError] = useState<string | null>(null);

  useEffect(() => {
    if (!spaceDimensions) {
      setLengthText('');
      setWidthText('');
      setHeightText('');
      setDimError(null);
      return;
    }
    const u = spaceDimensions.displayUnit;
    setDimUnit(u);
    setLengthText(
      u === 'm'
        ? String(roundDim(spaceDimensions.lengthFt / FEET_PER_METER, 2))
        : String(roundDim(spaceDimensions.lengthFt, 1))
    );
    setWidthText(
      u === 'm'
        ? String(roundDim(spaceDimensions.widthFt / FEET_PER_METER, 2))
        : String(roundDim(spaceDimensions.widthFt, 1))
    );
    setHeightText(
      spaceDimensions.heightFt === null
        ? ''
        : u === 'm'
          ? String(roundDim(spaceDimensions.heightFt / FEET_PER_METER, 2))
          : String(roundDim(spaceDimensions.heightFt, 1))
    );
  }, [spaceDimensions]);

  const commitManualDimensions = (
    nextL: string,
    nextW: string,
    nextH: string,
    unit: 'ft' | 'm'
  ) => {
    if (!onSpaceDimensionsChange) return;
    if (!nextL.trim() && !nextW.trim() && !nextH.trim()) {
      setDimError(null);
      onSpaceDimensionsChange(null);
      return;
    }
    if (!nextL.trim() || !nextW.trim()) {
      setDimError(null);
      return;
    }
    const lNum = Number(nextL);
    const wNum = Number(nextW);
    const hNum = nextH.trim() ? Number(nextH) : null;
    if (
      !Number.isFinite(lNum) ||
      !Number.isFinite(wNum) ||
      (hNum !== null && !Number.isFinite(hNum))
    ) {
      setDimError('Enter valid numeric values.');
      return;
    }
    const lFt = unit === 'm' ? lNum * FEET_PER_METER : lNum;
    const wFt = unit === 'm' ? wNum * FEET_PER_METER : wNum;
    const hFt = hNum === null ? null : unit === 'm' ? hNum * FEET_PER_METER : hNum;
    const built = buildSpaceDimensions({
      lengthFt: lFt,
      widthFt: wFt,
      heightFt: hFt,
      displayUnit: unit,
      method: 'manual',
    });
    if (!built) {
      setDimError(
        unit === 'm'
          ? 'Enter 0.2–60 m for Length & Width (height up to 18 m).'
          : 'Enter 0.5–200 ft for Length & Width (height up to 60 ft).'
      );
      return;
    }
    setDimError(null);
    onSpaceDimensionsChange(built);
  };

  const handleToggleDimUnit = (nextUnit: 'ft' | 'm') => {
    if (nextUnit === dimUnit) return;
    const convert = (val: string) => {
      if (!val.trim()) return '';
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) return val;
      return nextUnit === 'm'
        ? String(roundDim(n / FEET_PER_METER, 2))
        : String(roundDim(n * FEET_PER_METER, 1));
    };
    const nextL = convert(lengthText);
    const nextW = convert(widthText);
    const nextH = convert(heightText);
    setDimUnit(nextUnit);
    setLengthText(nextL);
    setWidthText(nextW);
    setHeightText(nextH);
    commitManualDimensions(nextL, nextW, nextH, nextUnit);
  };

  return (
    <aside className="flex h-full flex-col border-l border-[#E4DFD4] bg-[#FAF8F4]">
      {/* Clean Mode Header (No Site / Orders / Saved Tabs) */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E8E3D9] px-4 py-3 sm:px-5 sm:py-3.5">
        <h2 className="font-display text-base font-medium text-[#181C18] truncate">
          {resolvedMode === 'orders'
            ? `Your Orders (${workOrders.length})`
            : resolvedMode === 'saved'
              ? `Drafts (${generationHistory.length})`
              : 'Site & Conditions'}
        </h2>

        <div className="flex items-center gap-1.5 shrink-0">
          {resolvedMode === 'site' && (inspectedBeforeAfter || latestDesignPlan) && (
            <Button
              type="button"
              size="sm"
              variant={isCurrentDesignSaved ? 'subtle' : 'outline'}
              onClick={() => {
                if (isCurrentDesignSaved) {
                  if (onOpenSaved) {
                    onOpenSaved();
                  } else {
                    onTabChange?.('saved');
                  }
                } else {
                  onSaveCurrentDesign();
                }
              }}
              className="whitespace-nowrap"
            >
              {isCurrentDesignSaved ? (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5 text-[#1B3B2B]" />
                  Saved
                </>
              ) : (
                <>
                  <Bookmark className="h-3.5 w-3.5" />
                  Save
                </>
              )}
            </Button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${resolvedMode === 'orders' ? 'orders' : resolvedMode === 'saved' ? 'saved designs' : 'site settings'} drawer`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4DFD4] bg-white text-[#434B44] hover:bg-[#EFECE4] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-5">
        {resolvedMode === 'site' ? (
          <>
            {/* Top Unified Card: City or Neighborhood + Space Environmental Conditions */}
            <section className="space-y-4 rounded-2xl border border-[#E4DFD4] bg-white p-4">
              <CityNeighborhoodSearch
                activeCity={activeCity}
                activeCoordinates={activeCoordinates}
                locatingGps={locatingGps}
                mapsApiKey={mapsApiKey}
                onCityChange={onCityChange}
                onLocationSelected={onLocationSelected}
                onDetectGps={onDetectGps}
              />

              <div className="space-y-3 border-t border-[#EFECE4] pt-4">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="font-display text-base font-medium text-[#181C18]">
                      Space Environmental Conditions
                    </h2>
                    {envSavedToProfile && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#1B5E3A] whitespace-nowrap shrink-0">
                        <Check className="h-3 w-3" />
                        Saved to profile
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#6B746C] mt-0.5">
                    Pick an address to auto-fill local sun, humidity &amp; water — tap any icon to adjust.
                  </p>
                </div>

                <WeatherAutoHintStrip
                  weather={weatherSnapshot}
                  loading={weatherLoading}
                  error={weatherError}
                  autoFilledCount={autoFilledEnvFields.length}
                  onAutoDetect={onAutoDetectWeather}
                />

                <EnvironmentalControlsGrid
                  conditions={effectiveEnv}
                  compact
                  autoFilledFields={autoFilledEnvFields}
                  onChange={(next) => {
                    if (next.lightCondition !== effectiveEnv.lightCondition) {
                      onLightChange(next.lightCondition);
                    }
                    onEnvironmentChange?.(next);
                  }}
                />
              </div>

              {/* Space Dimensions (Manual Entry — camera measure temporarily hidden) */}
              <div className="space-y-2.5 border-t border-[#EFECE4] pt-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-1.5 font-display text-sm font-medium text-[#181C18]">
                      <Ruler className="h-3.5 w-3.5 text-[#1B3B2B] shrink-0" />
                      Space Dimensions
                    </h3>
                    <p className="text-[11px] leading-relaxed text-[#6B746C] mt-0.5">
                      Enter length &amp; width so pot and plant counts fit your space.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className="inline-flex rounded-md border border-[#DCD6C9] bg-[#F4F1EA] p-0.5 text-[10px] font-medium"
                      role="group"
                      aria-label="Dimension unit"
                    >
                      {(['ft', 'm'] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => handleToggleDimUnit(u)}
                          className={`min-h-[24px] rounded px-2 cursor-pointer transition-colors ${
                            dimUnit === u
                              ? 'bg-[#1B3B2B] text-[#FAF8F4]'
                              : 'text-[#434B44] hover:text-[#181C18]'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                    {spaceDimensions && onSpaceDimensionsChange && (
                      <button
                        type="button"
                        onClick={() => {
                          setLengthText('');
                          setWidthText('');
                          setHeightText('');
                          setDimError(null);
                          onSpaceDimensionsChange(null);
                        }}
                        className="text-[11px] text-[#7A827A] hover:text-[#B9382C] cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor="space-length-input"
                      className="mb-1 block text-[11px] font-medium text-[#434B44]"
                    >
                      Length ({dimUnit})
                    </label>
                    <Input
                      id="space-length-input"
                      type="number"
                      step="0.1"
                      min="0.5"
                      inputMode="decimal"
                      placeholder={dimUnit === 'm' ? '3.0' : '10'}
                      value={lengthText}
                      onChange={(e) => {
                        setLengthText(e.target.value);
                        setDimError(null);
                      }}
                      onBlur={(e) =>
                        commitManualDimensions(
                          e.target.value,
                          widthText,
                          heightText,
                          dimUnit
                        )
                      }
                      className="h-9 bg-white px-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="space-width-input"
                      className="mb-1 block text-[11px] font-medium text-[#434B44]"
                    >
                      Width ({dimUnit})
                    </label>
                    <Input
                      id="space-width-input"
                      type="number"
                      step="0.1"
                      min="0.5"
                      inputMode="decimal"
                      placeholder={dimUnit === 'm' ? '1.4' : '4.5'}
                      value={widthText}
                      onChange={(e) => {
                        setWidthText(e.target.value);
                        setDimError(null);
                      }}
                      onBlur={(e) =>
                        commitManualDimensions(
                          lengthText,
                          e.target.value,
                          heightText,
                          dimUnit
                        )
                      }
                      className="h-9 bg-white px-2.5 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="space-height-input"
                      className="mb-1 block text-[11px] font-medium text-[#434B44]"
                    >
                      Height ({dimUnit})
                    </label>
                    <Input
                      id="space-height-input"
                      type="number"
                      step="0.1"
                      min="0.5"
                      inputMode="decimal"
                      placeholder="opt."
                      value={heightText}
                      onChange={(e) => {
                        setHeightText(e.target.value);
                        setDimError(null);
                      }}
                      onBlur={(e) =>
                        commitManualDimensions(
                          lengthText,
                          widthText,
                          e.target.value,
                          dimUnit
                        )
                      }
                      className="h-9 bg-white px-2.5 text-sm tabular-nums"
                    />
                  </div>
                </div>

                {dimError && (
                  <p className="text-[11px] font-medium text-[#B9382C]">{dimError}</p>
                )}

                {spaceDimensions && (() => {
                  const u = spaceDimensions.displayUnit;
                  const g = computeSpacePlantingGuidance(spaceDimensions);
                  return (
                    <div className="space-y-1 rounded-xl border border-[#DCE6DF] bg-[#F3F7F4] px-3 py-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2 font-semibold text-[#1B3B2B] tabular-nums">
                        <span>Area: {formatArea(spaceDimensions.areaSqFt, u)}</span>
                        <span className="font-normal text-[#4F6357]">
                          {formatLength(spaceDimensions.lengthFt, u)} ×{' '}
                          {formatLength(spaceDimensions.widthFt, u)}
                          {spaceDimensions.heightFt !== null
                            ? ` × ${formatLength(spaceDimensions.heightFt, u)}`
                            : ''}
                        </span>
                      </div>
                      <p className="leading-snug text-[#2D4538]">
                        Fits ~<strong className="text-[#1B3B2B]">{g.totalPlantsMin}–{g.totalPlantsMax} plants</strong>{' '}
                        ({g.floorPotsMin}–{g.floorPotsMax} floor pots, {g.railingPlantersMin}–{g.railingPlantersMax} railing
                        {g.hangingBasketsMax > 0 ? `, ${g.hangingBasketsMin}–${g.hangingBasketsMax} hanging` : ''}).
                      </p>
                    </div>
                  );
                })()}
              </div>
            </section>

            {/* Active Space Photo (Compact Sidebar Reference Once Conversation Starts) */}
            {hasConversation && activeImageDataUrl && (
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                    Active Space Photo
                  </h2>
                  <button
                    type="button"
                    onClick={onClearImage}
                    className="inline-flex items-center gap-1 text-[11px] text-[#7A827A] hover:text-[#B9382C] cursor-pointer"
                  >
                    <X className="h-3 w-3" /> Clear
                  </button>
                </div>

                <div className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
                  <img
                    src={activeImageDataUrl}
                    alt="Active space reference"
                    referrerPolicy="no-referrer"
                    className="aspect-[16/10] w-full object-cover"
                  />
                  {additionalImageUrls.length > 0 && (
                    <div className="flex items-center gap-1.5 border-t border-[#EFECE4] bg-[#FAF8F4] px-2.5 py-2 overflow-x-auto">
                      {additionalImageUrls.map((url, idx) => (
                        <img
                          key={`side-ang-${idx}`}
                          src={url}
                          alt={`Angle ${idx + 2}`}
                          referrerPolicy="no-referrer"
                          className="h-10 w-14 shrink-0 rounded-md object-cover border border-[#DCD6C9]"
                        />
                      ))}
                      <span className="text-[10px] font-medium text-[#5B635C] whitespace-nowrap pl-1">
                        {additionalImageUrls.length + 1} angles
                      </span>
                    </div>
                  )}
                  <div className="space-y-2 bg-white px-3 py-2.5 border-t border-[#EFECE4]">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={isSending}
                      className="w-full min-h-[40px] text-xs whitespace-nowrap"
                      onClick={() =>
                        onQuickPrompt(
                          `Show me 9 distinct pictorial landscaping layout options at once for my uploaded photo in ${activeCity} (${activeLightCondition}) with plants, pots, decor materials, and itemized scaping costs.`
                        )
                      }
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Generate 9 Layout Options
                    </Button>
                  </div>
                </div>
              </section>
            )}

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
              </section>
            )}
          </>
        ) : resolvedMode === 'orders' ? (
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

                    {order.leadDays && order.setupTimeLabel && (
                      <p className="text-[11px] text-[#525B53]">
                        Arrives in <strong>{order.leadDays} days</strong> · Takes{' '}
                        <strong>{order.setupTimeLabel}</strong>
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="subtle"
                        className="flex-1 text-xs"
                        onClick={() => onInspectWorkOrder(order)}
                      >
                        View Receipt
                      </Button>
                      {onLeaveFeedback && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="text-xs whitespace-nowrap shrink-0"
                          onClick={() => onLeaveFeedback(order)}
                        >
                          {order.feedbackSubmitted ? 'Feedback Sent' : 'Leave Feedback'}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          /* Design Drafts, Saved Designs, Selected Views & Uploaded Photos */
          <div className="space-y-4">
            {/* Design Drafts (auto-saved generated landscape sessions) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                  Design Drafts ({generationHistory.length})
                </h3>
                {generationHistory.length > 0 && (
                  <span className="text-[11px] text-[#6B746C]">
                    Auto-saved
                  </span>
                )}
              </div>
              {generationHistory.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#D6D0C4] bg-white p-5 text-center space-y-1.5">
                  <FileEdit className="h-5 w-5 text-[#6B746C] mx-auto" />
                  <p className="text-sm font-medium text-[#181C18]">
                    No design drafts yet
                  </p>
                  <p className="text-xs text-[#6B746C]">
                    Every generated landscape design is automatically saved here
                    so you can return and keep refining anytime.
                  </p>
                </div>
              ) : (
                generationHistory.map((gen) => {
                  const matchingViewsCount = generatedViews.filter(
                    (v) => v.generationId === gen.id
                  ).length;
                  const isBooked = gen.draftStatus === 'booked';
                  const isActive = activeDraftId === gen.id;
                  const updatedMs = gen.updatedAtMs || gen.createdAtMs;
                  const previewSrc = gen.afterImagePreview || gen.beforeImagePreview;
                  return (
                    <div
                      key={gen.id}
                      className={`relative rounded-2xl border bg-white overflow-hidden transition-colors ${
                        isActive
                          ? 'border-[#1B3B2B] ring-1 ring-[#1B3B2B]/15'
                          : 'border-[#E4DFD4]'
                      }`}
                    >
                      {previewSrc && (
                        <div className="relative">
                          <img
                            src={previewSrc}
                            alt={gen.title}
                            className="aspect-[16/9] w-full object-cover border-b border-[#EFECE4]"
                          />
                          {onDeleteDraft && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteDraft(gen.id);
                              }}
                              aria-label={`Remove draft ${gen.title}`}
                              title="Delete draft and all its contents"
                              className="absolute right-2 top-2 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#181C18]/75 text-white shadow-sm backdrop-blur-[2px] transition-colors hover:bg-[#8C4532] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                      {!previewSrc && onDeleteDraft && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteDraft(gen.id);
                          }}
                          aria-label={`Remove draft ${gen.title}`}
                          title="Delete draft and all its contents"
                          className="absolute right-2.5 top-2.5 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#F3EFE6] text-[#5B635C] transition-colors hover:bg-[#8C4532] hover:text-white cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <div className="p-3.5 space-y-2">
                        <div className={`flex items-start justify-between gap-2 ${!previewSrc && onDeleteDraft ? 'pr-8' : ''}`}>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#181C18] line-clamp-1">
                              {gen.title}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#6B746C]">
                              <span className="truncate">
                                {gen.city || 'Custom Site'}
                              </span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {new Date(updatedMs).toLocaleDateString()}
                              </span>
                              {matchingViewsCount > 0 ? (
                                <>
                                  <span>·</span>
                                  <span>
                                    {matchingViewsCount}{' '}
                                    {matchingViewsCount === 1 ? 'view' : 'views'}
                                  </span>
                                </>
                              ) : gen.optionCount > 0 ? (
                                <>
                                  <span>·</span>
                                  <span>{gen.optionCount} options</span>
                                </>
                              ) : null}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              isBooked
                                ? 'bg-[#EBF2ED] text-[#1B3B2B]'
                                : isActive
                                  ? 'bg-[#1B3B2B] text-white'
                                  : 'bg-[#F3EFE6] text-[#6E5C3E]'
                            }`}
                          >
                            {isBooked ? 'Booked' : isActive ? 'Active' : 'Draft'}
                          </span>
                        </div>
                        {gen.prompt && (
                          <p className="text-[11px] text-[#4E574F] line-clamp-2">
                            “{gen.prompt}”
                          </p>
                        )}
                        {onRestoreGeneration && (
                          <div className="pt-0.5">
                            <Button
                              type="button"
                              size="sm"
                              variant={isActive ? 'subtle' : 'primary'}
                              className="w-full text-xs"
                              onClick={() => onRestoreGeneration(gen)}
                            >
                              {isBooked
                                ? 'Open Design'
                                : matchingViewsCount > 0
                                  ? 'Continue Draft'
                                  : 'Resume Prompt'}
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Saved Designs */}
            <div className="pt-3 space-y-2.5 border-t border-[#E8E3D9]">
              <h3 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                Saved Designs ({savedDesigns.length})
              </h3>
              {savedDesigns.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#D6D0C4] bg-white p-5 text-center space-y-1.5">
                  <Bookmark className="h-5 w-5 text-[#6B746C] mx-auto" />
                  <p className="text-sm font-medium text-[#181C18]">
                    No saved designs yet
                  </p>
                  <p className="text-xs text-[#6B746C]">
                    Save any generated balcony render or localized budget plan
                    to compare options later.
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
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#181C18] truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-[#6B746C]">
                            {item.city || 'Custom Site'} ·{' '}
                            {new Date(item.savedAt).toLocaleDateString()}
                          </p>
                        </div>
                        {(item.designPlan || item.selectedOption) && (
                          <span className="font-mono-tabular text-xs font-semibold text-[#1B3B2B] shrink-0">
                            {item.designPlan?.currencySymbol ||
                              item.selectedOption?.currencySymbol ||
                              '₹'}
                            {(
                              item.designPlan?.estimatedTotal ??
                              item.selectedOption?.estimatedTotal ??
                              0
                            ).toLocaleString()}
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

            {/* User-Selected Designs & Views */}
            {selectedDesigns.length > 0 && (
              <div className="pt-3 space-y-2.5 border-t border-[#E8E3D9]">
                <h3 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                  Selected Designs ({selectedDesigns.length})
                </h3>
                {selectedDesigns.map((sel) => (
                  <div
                    key={sel.id}
                    className="rounded-2xl border border-[#E4DFD4] bg-white overflow-hidden"
                  >
                    {(sel.afterImagePreview || sel.beforeImagePreview) && (
                      <img
                        src={sel.afterImagePreview || sel.beforeImagePreview}
                        alt={sel.title}
                        className="aspect-[16/9] w-full object-cover border-b border-[#EFECE4]"
                      />
                    )}
                    <div className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#181C18] truncate">
                            {sel.title}
                          </p>
                          <p className="text-[11px] text-[#6B746C]">
                            Layout 0{sel.optionNumber} ·{' '}
                            {sel.viewMode === 'compare'
                              ? 'Before / After View'
                              : 'Full Design View'}
                            {sel.excludedItems.length > 0
                              ? ` · ${sel.excludedItems.length} removed`
                              : ''}
                          </p>
                        </div>
                        {sel.estimatedTotal > 0 && (
                          <span className="font-mono-tabular text-xs font-semibold text-[#1B3B2B] shrink-0">
                            {sel.currencySymbol}
                            {sel.estimatedTotal.toLocaleString()}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        {onRestoreSelectedDesign && (
                          <Button
                            type="button"
                            size="sm"
                            variant="subtle"
                            className="flex-1 text-xs"
                            onClick={() => onRestoreSelectedDesign(sel)}
                          >
                            Open Design
                          </Button>
                        )}
                        {onBookSelectedDesign && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-xs"
                            onClick={() => onBookSelectedDesign(sel)}
                          >
                            Book
                          </Button>
                        )}
                        {onDeleteSelectedDesign && (
                          <Button
                            type="button"
                            size="iconSm"
                            variant="ghost"
                            onClick={() => onDeleteSelectedDesign(sel.id)}
                            aria-label="Remove selected design"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[#8C4532]" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Uploaded Space Photos */}
            {uploadedPhotos.length > 0 && (
              <div className="pt-3 space-y-2.5 border-t border-[#E8E3D9]">
                <h3 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                  Uploaded Photos ({uploadedPhotos.length})
                </h3>
                <div className="grid grid-cols-2 gap-2.5">
                  {uploadedPhotos.map((photo) => (
                    <div
                      key={photo.id}
                      className="rounded-xl border border-[#E4DFD4] bg-white overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => onReuseUploadedPhoto?.(photo)}
                        className="block w-full text-left cursor-pointer group"
                      >
                        <div className="aspect-[4/3] w-full overflow-hidden bg-[#EAE5DC]">
                          <img
                            src={photo.imagePreview}
                            alt={photo.fileName}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        </div>
                        <div className="px-2.5 py-2">
                          <p className="text-[11px] font-medium text-[#181C18] truncate">
                            {photo.fileName}
                          </p>
                          <p className="text-[10px] text-[#6B746C] truncate">
                            {photo.city || 'Custom Site'}
                          </p>
                        </div>
                      </button>
                      {onDeleteUploadedPhoto && (
                        <div className="flex items-center justify-between border-t border-[#F0ECE4] px-2.5 py-1.5">
                          <button
                            type="button"
                            onClick={() => onReuseUploadedPhoto?.(photo)}
                            className="text-[10px] font-semibold text-[#1B3B2B] hover:underline cursor-pointer"
                          >
                            Use Photo
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteUploadedPhoto(photo.id)}
                            aria-label="Delete uploaded photo"
                            className="text-[#8C4532] hover:opacity-75 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>
        )}
      </div>
    </aside>
  );
}
