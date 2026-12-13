'use client';

import { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CloudMoon,
  CloudSun,
  ExternalLink,
  Loader2,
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

export interface SampleSpaceOption {
  id: string;
  label: string;
  subtitle: string;
  imagePath: string;
  defaultPrompt: string;
}

interface SdkPlaceInstance {
  displayName?: string | null;
  formattedAddress?: string | null;
  location?: {
    lat: () => number;
    lng: () => number;
  } | null;
  googleMapsURI?: string | null;
  fetchFields: (request: { fields: string[] }) => Promise<unknown>;
}

interface SdkPlacePrediction {
  placeId: string;
  text?: { text: string } | null;
  mainText?: { text: string } | null;
  secondaryText?: { text: string } | null;
  toPlace: () => SdkPlaceInstance;
}

interface SdkAutocompleteSuggestion {
  placePrediction?: SdkPlacePrediction | null;
}

interface SdkPlacesLibrary {
  AutocompleteSessionToken?: new () => unknown;
  AutocompleteSuggestion?: {
    fetchAutocompleteSuggestions: (request: {
      input: string;
      sessionToken?: unknown;
    }) => Promise<{ suggestions?: SdkAutocompleteSuggestion[] }>;
  };
  Place?: {
    searchByText: (request: {
      textQuery: string;
      fields: string[];
      maxResultCount?: number;
      internalUsageAttributionIds?: string[];
    }) => Promise<{ places?: SdkPlaceInstance[] }>;
  };
}

interface LocationSuggestion {
  placeId: string;
  fullText: string;
  mainText: string;
  secondaryText: string;
  rawSuggestion?: SdkAutocompleteSuggestion;
}

interface SelectedPlaceState {
  name: string;
  formattedAddress: string;
  location: { lat: number; lng: number };
  googleMapsUri?: string;
}

interface StudioWorkspacePanelProps {
  activeImageDataUrl: string | null;
  hasConversation: boolean;
  samples: SampleSpaceOption[];
  selectedSampleId: string | null;
  activeCity: string;
  activeCoordinates?: { lat: number; lng: number } | null;
  activeLightCondition: string;
  locatingGps: boolean;
  inspectedBeforeAfter: BeforeAfterArtifact | null;
  latestDesignPlan: DesignPlanArtifact | null;
  savedDesigns: SavedDesignSnapshot[];
  workOrders: DispatchedWorkOrder[];
  activeTab: StudioPanelTab;
  onTabChange: (tab: StudioPanelTab) => void;
  onSelectSample: (sample: SampleSpaceOption) => void;
  onCityChange: (city: string, coords?: { lat: number; lng: number } | null) => void;
  onLightChange: (light: string) => void;
  onDetectGps: () => void;
  onClearImage: () => void;
  onSaveCurrentDesign: () => void;
  onLoadSavedDesign: (snapshot: SavedDesignSnapshot) => void;
  onDeleteSavedDesign: (id: string) => void;
  onInspectWorkOrder: (order: DispatchedWorkOrder) => void;
  onQuickPrompt: (prompt: string) => void;
  isSending?: boolean;
}

const LIGHT_OPTIONS = [
  { value: 'low-light', label: 'Low Light', Icon: CloudMoon },
  { value: 'medium indirect light', label: 'Medium', Icon: CloudSun },
  { value: 'outdoor full sun', label: 'Outdoor Sun', Icon: Sun },
];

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

function isPermissionError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('permission_denied') ||
    msg.includes('access_denied') ||
    msg.includes('permission denied') ||
    msg.includes('request_denied') ||
    msg.includes('apinotactivated') ||
    msg.includes('apitargetblocked') ||
    msg.includes('403')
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
  withMapsSdk,
  onCityChange,
  onDetectGps,
}: {
  activeCity: string;
  activeCoordinates?: { lat: number; lng: number } | null;
  locatingGps: boolean;
  mapsApiKey: string;
  withMapsSdk: boolean;
  onCityChange: (city: string, coords?: { lat: number; lng: number } | null) => void;
  onDetectGps: () => void;
}) {
  const placesLib = useMapsLibrary('places') as SdkPlacesLibrary | null;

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

  const [retryCount, setRetryCount] = useState(0);

  const jsSessionTokenRef = useRef<unknown>(null);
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
      setSelectedPlace({
        name: activeCity,
        formattedAddress: activeCity,
        location: activeCoordinates,
      });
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

  const fetchHttpAutocomplete = async (trimmed: string) => {
    const res = await fetch('/api/location-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

  // Debounced Places API (New) Autocomplete predictions (>= 300ms, deduplicated, no auto-retry on errors)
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

    const requestKey = `${trimmedQuery}::${withMapsSdk && Boolean(placesLib) ? 'sdk' : 'http'}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) {
      return;
    }

    let cancelled = false;
    let completed = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;
      setIsPredicting(true);
      setLocationError(null);

      try {
        let list: LocationSuggestion[] = [];

        if (withMapsSdk && placesLib?.AutocompleteSuggestion) {
          if (!jsSessionTokenRef.current && placesLib.AutocompleteSessionToken) {
            jsSessionTokenRef.current =
              new placesLib.AutocompleteSessionToken();
          }
          try {
            const sdkRes =
              await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
                input: trimmedQuery,
                sessionToken: jsSessionTokenRef.current ?? undefined,
              });
            if (cancelled) return;

            list = (sdkRes.suggestions || [])
              .filter((s: SdkAutocompleteSuggestion) =>
                Boolean(s.placePrediction?.placeId)
              )
              .map((s: SdkAutocompleteSuggestion) => {
                const pred = s.placePrediction!;
                const mainText =
                  pred.mainText?.text || pred.text?.text || '';
                const secondaryText = pred.secondaryText?.text || '';
                return {
                  placeId: pred.placeId,
                  fullText:
                    pred.text?.text ||
                    [mainText, secondaryText].filter(Boolean).join(', '),
                  mainText,
                  secondaryText,
                  rawSuggestion: s,
                };
              });
          } catch (sdkErr) {
            if (cancelled) return;
            console.error('Google Places Autocomplete SDK error:', sdkErr);
            if (isQuotaError(sdkErr)) {
              completed = true;
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
              setLocationError('Google Maps Places quota reached.');
              setSuggestions([]);
              return;
            }
            if (isPermissionError(sdkErr)) {
              throw sdkErr;
            }
            // Fallback once to server proxy if client SDK call failed for non-permission reasons
            list = await fetchHttpAutocomplete(trimmedQuery);
          }
        } else {
          list = await fetchHttpAutocomplete(trimmedQuery);
        }

        if (cancelled) return;
        completed = true;
        setSuggestions(list);
        setShowDropdown(list.length > 0);
      } catch (err) {
        if (cancelled) return;
        completed = true;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (isPermissionError(err)) {
          setLocationError(
            'Places API (New) access was denied for this API key. Enable "Places API (New)" (separate from legacy "Places API") and add it under API restrictions on your Google Cloud Maps API key.'
          );
        } else {
          const message =
            err instanceof Error
              ? err.message
              : 'Could not fetch place suggestions.';
          setLocationError(message);
        }
        setSuggestions([]);
      } finally {
        if (!cancelled) {
          setIsPredicting(false);
        }
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (!completed && lastFetchedKeyRef.current === requestKey) {
        lastFetchedKeyRef.current = null;
      }
    };
  }, [trimmedQuery, withMapsSdk, placesLib, retryCount]);

  const handleSelectPrediction = async (item: LocationSuggestion) => {
    skipNextAutocompleteRef.current = true;
    setShowDropdown(false);
    setSuggestions([]);
    setIsSearchingPlace(true);
    setLocationError(null);

    try {
      if (item.rawSuggestion?.placePrediction) {
        const place = item.rawSuggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: [
            'displayName',
            'formattedAddress',
            'location',
            'googleMapsURI',
          ],
        });
        jsSessionTokenRef.current = null;

        const lat = place.location?.lat();
        const lng = place.location?.lng();
        if (typeof lat !== 'number' || typeof lng !== 'number') {
          setLocationError('Selected place did not include map coordinates.');
          return;
        }

        const displayLabel =
          place.formattedAddress || place.displayName || item.fullText;
        lastLocalInputRef.current = displayLabel;
        lastFetchedKeyRef.current = null;
        setCityQuery(displayLabel);
        setSelectedPlace({
          name: place.displayName || item.mainText,
          formattedAddress: place.formattedAddress || item.fullText,
          location: { lat, lng },
          googleMapsUri: place.googleMapsURI || undefined,
        });
        setShowMapPreview(true);
        onCityChange(displayLabel, { lat, lng });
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
          location: { lat: number; lng: number };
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
      onCityChange(displayLabel, payload.place.location);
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

    const runHttpSearch = async () => {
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
          location: { lat: number; lng: number };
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
        setLocationError(
          `No place matched "${trimmed}". Try a neighborhood or city name.`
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
      onCityChange(displayLabel, first.location);
    };

    try {
      if (withMapsSdk && placesLib?.Place?.searchByText) {
        try {
          const { places } = await placesLib.Place.searchByText({
            textQuery: trimmed,
            fields: [
              'displayName',
              'formattedAddress',
              'location',
              'googleMapsURI',
            ],
            maxResultCount: 5,
            internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
          });
          jsSessionTokenRef.current = null;

          const first = places?.[0];
          const lat = first?.location?.lat();
          const lng = first?.location?.lng();
          if (first && typeof lat === 'number' && typeof lng === 'number') {
            const displayLabel =
              first.formattedAddress || first.displayName || trimmed;
            lastLocalInputRef.current = displayLabel;
            lastFetchedKeyRef.current = null;
            setCityQuery(displayLabel);
            setSelectedPlace({
              name: first.displayName || trimmed,
              formattedAddress: first.formattedAddress || displayLabel,
              location: { lat, lng },
              googleMapsUri: first.googleMapsURI || undefined,
            });
            setShowMapPreview(true);
            onCityChange(displayLabel, { lat, lng });
            return;
          }
          setLocationError(
            `No place matched "${trimmed}". Try a neighborhood or city name.`
          );
          return;
        } catch (sdkErr) {
          if (isQuotaError(sdkErr)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            setLocationError('Google Maps Places quota reached.');
            return;
          }
          if (isPermissionError(sdkErr)) {
            throw sdkErr;
          }
          await runHttpSearch();
          return;
        }
      }

      await runHttpSearch();
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      if (isPermissionError(err)) {
        setLocationError(
          'Places API (New) access was denied for this API key. Check that "Places API (New)" and "Maps JavaScript API" are allowed in your Google Cloud API key restrictions.'
        );
      } else {
        setLocationError(
          err instanceof Error
            ? err.message
            : 'Network error while searching Google Maps.'
        );
      }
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
              className={`text-xs h-9 ${isSearchingPlace || isPredicting ? 'pr-8' : ''}`}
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
            onClick={onDetectGps}
            disabled={locatingGps}
            title="Use current GPS location"
            aria-label="Use current GPS location"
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
      {showMapPreview && selectedPlace && mapsApiKey && (
        <div className="space-y-1.5 pt-1">
          <div className="h-[150px] w-full overflow-hidden rounded-xl border border-[#E4DFD4] bg-[#EFECE4]">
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
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#5B635C]">
            <span className="truncate">
              {selectedPlace.formattedAddress || selectedPlace.name}
            </span>
            {selectedPlace.googleMapsUri && (
              <a
                href={selectedPlace.googleMapsUri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 shrink-0 font-medium text-[#1B3B2B] hover:underline"
              >
                Maps <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function StudioWorkspacePanel({
  activeImageDataUrl,
  hasConversation,
  samples,
  selectedSampleId,
  activeCity,
  activeCoordinates = null,
  activeLightCondition,
  locatingGps,
  inspectedBeforeAfter,
  latestDesignPlan,
  savedDesigns,
  workOrders,
  activeTab,
  onTabChange,
  onSelectSample,
  onCityChange,
  onLightChange,
  onDetectGps,
  onClearImage,
  onSaveCurrentDesign,
  onLoadSavedDesign,
  onDeleteSavedDesign,
  onInspectWorkOrder,
  onQuickPrompt,
  isSending = false,
}: StudioWorkspacePanelProps) {
  const mapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';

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
            {/* 2 Sample Places with Sample Prompts */}
            <section className="space-y-2.5">
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                  Sample Places &amp; Prompts
                </h2>
                <p className="text-[11px] text-[#6B746C] mt-0.5">
                  Select a sample to load its photo &amp; pre-fill the prompt box
                </p>
              </div>
              <div className="grid gap-2.5">
                {samples.map((sample) => {
                  const isSelected =
                    selectedSampleId === sample.id && Boolean(activeImageDataUrl);
                  return (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => onSelectSample(sample)}
                      className={`group flex flex-col gap-2 overflow-hidden rounded-xl border bg-white p-2.5 text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#1B3B2B] ring-1 ring-[#1B3B2B]/25'
                          : 'border-[#E4DFD4] hover:border-[#1B3B2B]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-lg bg-[#EAE5DC]">
                          <img
                            src={sample.imagePath}
                            alt={sample.label}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <p className="text-xs font-semibold text-[#181C18] truncate">
                              {sample.label}
                            </p>
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[#1B3B2B]" />
                            )}
                          </div>
                          <p className="text-[11px] text-[#6B746C] mt-0.5 line-clamp-1">
                            {sample.subtitle}
                          </p>
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] px-2.5 py-2">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[#6B746C]">
                          Sample Prompt
                        </p>
                        <p className="text-[11px] leading-relaxed text-[#2E362F] mt-0.5">
                          “{sample.defaultPrompt}”
                        </p>
                      </div>
                    </button>
                  );
                })}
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
                  <div className="space-y-2 bg-white px-3 py-2.5 border-t border-[#EFECE4]">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={isSending}
                      className="w-full text-xs whitespace-nowrap"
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

            {/* Site Parameters: Google Maps City/Neighborhood Search + Light Condition Icons */}
            <section className="space-y-4 rounded-2xl border border-[#E4DFD4] bg-white p-4">
              {mapsApiKey ? (
                <APIProvider apiKey={mapsApiKey} libraries={['places', 'marker']}>
                  <CityNeighborhoodSearch
                    activeCity={activeCity}
                    activeCoordinates={activeCoordinates}
                    locatingGps={locatingGps}
                    mapsApiKey={mapsApiKey}
                    withMapsSdk={true}
                    onCityChange={onCityChange}
                    onDetectGps={onDetectGps}
                  />
                </APIProvider>
              ) : (
                <CityNeighborhoodSearch
                  activeCity={activeCity}
                  activeCoordinates={activeCoordinates}
                  locatingGps={locatingGps}
                  mapsApiKey=""
                  withMapsSdk={false}
                  onCityChange={onCityChange}
                  onDetectGps={onDetectGps}
                />
              )}

              <div className="space-y-1.5">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]">
                  <Sun className="h-3.5 w-3.5 text-[#C25E3A]" />
                  Light Condition
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {LIGHT_OPTIONS.map((opt) => {
                    const active = activeLightCondition === opt.value;
                    const Icon = opt.Icon;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onLightChange(opt.value)}
                        className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                            : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#434B44] hover:border-[#C7C0B2]'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 ${
                            active ? 'text-[#FAF8F4]' : 'text-[#C25E3A]'
                          }`}
                        />
                        <span className="whitespace-nowrap">{opt.label}</span>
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
