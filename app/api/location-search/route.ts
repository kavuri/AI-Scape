import { NextResponse } from 'next/server';
import { ThinkingLevel } from '@google/genai';
import { getGeminiClient } from '@/lib/gemini';

export const runtime = 'nodejs';

function getGoogleMapsApiKey(): string | undefined {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY
  );
}

interface GoogleErrorDetail {
  reason?: string;
  metadata?: {
    service?: string;
    consumer?: string;
  };
}

interface GoogleApiError {
  code?: number;
  status?: string;
  message?: string;
  details?: GoogleErrorDetail[];
}

interface AutocompleteApiSuggestion {
  placePrediction?: {
    placeId?: string;
    text?: { text?: string };
    structuredFormat?: {
      mainText?: { text?: string };
      secondaryText?: { text?: string };
    };
    types?: string[];
  };
}

interface AutocompleteApiResponse {
  suggestions?: AutocompleteApiSuggestion[];
  error?: GoogleApiError;
}

interface PlaceDetailsApiResponse {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  googleMapsUri?: string;
  error?: GoogleApiError;
}

interface TextSearchApiResponse {
  places?: PlaceDetailsApiResponse[];
  error?: GoogleApiError;
}

export interface LocationSuggestionItem {
  placeId: string;
  fullText: string;
  mainText: string;
  secondaryText: string;
  location?: { lat: number; lng: number };
  googleMapsUri?: string;
}

export interface SelectedPlaceLocation {
  placeId: string;
  name: string;
  formattedAddress: string;
  shortAddress?: string;
  location?: { lat: number; lng: number };
  googleMapsUri?: string;
}

interface GeocodeApiResult {
  place_id?: string;
  formatted_address?: string;
  address_components?: Array<{ long_name?: string; short_name?: string }>;
  geometry?: {
    location?: { lat?: number; lng?: number };
  };
}

interface GeocodeApiResponse {
  status?: string;
  error_message?: string;
  results?: GeocodeApiResult[];
}

interface MapsGroundingChunk {
  maps?: {
    uri?: string;
    title?: string;
    text?: string;
    placeId?: string;
  };
}

// Short cooldown so repeated keystrokes do not incur redundant 403 round-trips
let placesRestDeniedUntil = 0;
let geocodeRestDeniedUntil = 0;

function parseGroundedMapChunk(
  chunk: MapsGroundingChunk
): SelectedPlaceLocation | null {
  const maps = chunk.maps;
  if (!maps) return null;

  const rawText = maps.text || '';
  const rawTitle = (maps.title || '').replace(/\s*-\s*Google Maps$/i, '').trim();

  const titleMatch = rawText.match(/\*\*Title:\*\*\s*([^\n]+)/i);
  const addressMatch = rawText.match(/\*\*Address:\*\*\s*([^\n]+)/i);
  const locMatch = rawText.match(
    /(?:\*\*Location:\*\*|Location:)\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i
  );

  const name = (titleMatch?.[1] || rawTitle || '').trim();
  const addressLine = (addressMatch?.[1] || '').trim();
  if (!name && !addressLine) return null;

  let formattedAddress = addressLine || name;
  if (
    name &&
    addressLine &&
    !addressLine.toLowerCase().startsWith(name.toLowerCase())
  ) {
    formattedAddress = `${name}, ${addressLine}`;
  }

  let location: { lat: number; lng: number } | undefined;
  if (locMatch) {
    const lat = Number(locMatch[1]);
    const lng = Number(locMatch[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
    ) {
      location = { lat, lng };
    }
  }

  const placeId =
    maps.placeId ||
    maps.uri ||
    `grounded-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return {
    placeId,
    name: name || formattedAddress.split(',')[0] || formattedAddress,
    formattedAddress,
    shortAddress: formattedAddress,
    location,
    googleMapsUri: maps.uri,
  };
}

/**
 * Grounding with Google Maps in Gemini API fallback:
 * Strictly extracts verified place entries from groundingChunks[].maps
 * (never uses responseMimeType/responseSchema or JSON.parse on model text).
 */
async function searchWithGeminiMapsGrounding(
  query: string
): Promise<SelectedPlaceLocation[]> {
  if (!process.env.GEMINI_API_KEY) {
    return [];
  }

  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Find up to 5 real cities, neighborhoods, or places on Google Maps matching the search input: "${query}".`,
    config: {
      tools: [{ googleMaps: {} }],
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const chunks = (response.candidates?.[0]?.groundingMetadata
    ?.groundingChunks || []) as MapsGroundingChunk[];

  const seen = new Set<string>();
  const results: SelectedPlaceLocation[] = [];

  for (const chunk of chunks) {
    const parsed = parseGroundedMapChunk(chunk);
    if (!parsed) continue;
    const dedupKey = `${parsed.placeId}::${parsed.formattedAddress.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    results.push(parsed);
    if (results.length >= 5) break;
  }

  return results;
}

function placesToSuggestions(
  places: SelectedPlaceLocation[]
): LocationSuggestionItem[] {
  return places.map((p) => {
    const parts = p.formattedAddress.split(',').map((s) => s.trim());
    const mainText = p.name || parts[0] || p.formattedAddress;
    const secondaryText = parts
      .slice(parts[0]?.toLowerCase() === mainText.toLowerCase() ? 1 : 0)
      .join(', ');
    return {
      placeId: p.placeId,
      fullText: p.formattedAddress,
      mainText,
      secondaryText,
      location: p.location,
      googleMapsUri: p.googleMapsUri,
    };
  });
}

async function geocodeFallback(
  apiKey: string,
  params: { address?: string; placeId?: string },
  referer?: string
): Promise<{
  ok: boolean;
  denied?: boolean;
  quotaExceeded?: boolean;
  places: SelectedPlaceLocation[];
  errorMessage?: string;
}> {
  if (Date.now() < geocodeRestDeniedUntil) {
    return { ok: false, denied: true, places: [] };
  }

  const qs = new URLSearchParams({ key: apiKey });
  if (params.placeId) {
    qs.set('place_id', params.placeId);
  } else if (params.address) {
    qs.set('address', params.address);
  } else {
    return { ok: false, places: [] };
  }

  const headers: Record<string, string> = {};
  if (referer) {
    headers['Referer'] = referer;
  }

  const res = await fetch(
    `https://maps.googleapis.com/maps/api/geocode/json?${qs.toString()}`,
    {
      method: 'GET',
      headers,
      cache: 'no-store',
    }
  );

  const data = (await res.json().catch(() => ({}))) as GeocodeApiResponse;
  if (data.status === 'OVER_QUERY_LIMIT' || res.status === 429) {
    return {
      ok: false,
      quotaExceeded: true,
      places: [],
      errorMessage: 'Google Maps Platform quota reached.',
    };
  }

  if (data.status === 'REQUEST_DENIED' || res.status === 403) {
    geocodeRestDeniedUntil = Date.now() + 60_000;
    return {
      ok: false,
      denied: true,
      places: [],
      errorMessage: data.error_message || 'Geocoding API denied.',
    };
  }

  if (data.status === 'ZERO_RESULTS') {
    return { ok: true, places: [] };
  }

  if (!res.ok || data.status !== 'OK') {
    return {
      ok: false,
      places: [],
      errorMessage: data.error_message || data.status || `Status ${res.status}`,
    };
  }

  const places: SelectedPlaceLocation[] = (data.results || [])
    .filter(
      (r) =>
        r.place_id &&
        typeof r.geometry?.location?.lat === 'number' &&
        typeof r.geometry?.location?.lng === 'number'
    )
    .slice(0, 5)
    .map((r) => {
      const formatted =
        r.formatted_address || params.address || 'Selected Location';
      const firstComponent =
        r.address_components?.[0]?.long_name ||
        formatted.split(',')[0] ||
        formatted;
      return {
        placeId: r.place_id!,
        name: firstComponent,
        formattedAddress: formatted,
        shortAddress: formatted,
        location: {
          lat: r.geometry!.location!.lat!,
          lng: r.geometry!.location!.lng!,
        },
        googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formatted)}&query_place_id=${encodeURIComponent(r.place_id!)}`,
      };
    });

  return { ok: true, places };
}

function formatGooglePlacesError(
  status: number,
  err?: GoogleApiError
): string {
  const details = Array.isArray(err?.details) ? err.details : [];
  const reasons = details
    .map((d) => d.reason)
    .filter((r): r is string => Boolean(r));

  if (
    reasons.includes('ACCESS_DENIED') ||
    reasons.includes('API_KEY_SERVICE_BLOCKED') ||
    status === 403
  ) {
    return 'Places API (New) is not enabled or allowed on this API key. In Google Cloud Console, enable "Places API (New)" and include it under your Maps API key restrictions.';
  }
  if (reasons.includes('SERVICE_DISABLED')) {
    return 'Places API (New) is not active on this Google Cloud project yet. Enable "Places API (New)" in Google Cloud Console and retry in a minute.';
  }
  if (reasons.includes('API_KEY_HTTP_REFERRER_BLOCKED')) {
    return 'Google Maps API key HTTP referrer check blocked this request. Check allowed referrers on your API key.';
  }

  return (
    err?.message ||
    `Google Places API returned status ${status}${reasons.length ? ` (${reasons.join(', ')})` : ''}.`
  );
}

/**
 * Server-side location search backed by:
 * 1. Google Places API (New) REST (when permitted on the Maps API key)
 * 2. Google Geocoding REST API (when permitted on the Maps API key)
 * 3. Grounding with Google Maps in Gemini API (groundingChunks[].maps)
 */
export async function POST(req: Request) {
  const apiKey = getGoogleMapsApiKey();
  const forwardedReferer =
    req.headers.get('referer') ||
    req.headers.get('origin') ||
    process.env.APP_URL ||
    '';

  const baseHeaders: Record<string, string> = {
    'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
  };
  if (apiKey) {
    baseHeaders['X-Goog-Api-Key'] = apiKey;
  }
  if (forwardedReferer) {
    baseHeaders['Referer'] = forwardedReferer;
  }

  try {
    const body = (await req.json()) as {
      mode?: 'autocomplete' | 'details' | 'search';
      query?: string;
      placeId?: string;
      sessionToken?: string;
    };

    const mode = body.mode || 'search';

    if (mode === 'autocomplete') {
      const input = (body.query || '').trim();
      if (input.length < 2) {
        return NextResponse.json({ suggestions: [] });
      }

      let lastStatus = 403;
      let lastError: GoogleApiError | undefined;

      // 1. Try Places API (New) REST if key is available & not recently denied
      if (apiKey && Date.now() >= placesRestDeniedUntil) {
        const res = await fetch(
          'https://places.googleapis.com/v1/places:autocomplete',
          {
            method: 'POST',
            headers: {
              ...baseHeaders,
              'Content-Type': 'application/json',
              'X-Goog-FieldMask':
                'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat',
            },
            body: JSON.stringify({
              input,
              ...(body.sessionToken ? { sessionToken: body.sessionToken } : {}),
              languageCode: 'en',
            }),
            cache: 'no-store',
          }
        );

        const data = (await res.json().catch(() => ({}))) as AutocompleteApiResponse;

        if (res.status === 429 || data?.error?.status === 'RESOURCE_EXHAUSTED') {
          return NextResponse.json(
            {
              quotaExceeded: true,
              error: 'Google Maps Platform Places API quota reached.',
            },
            { status: 429 }
          );
        }

        if (res.ok) {
          const suggestions: LocationSuggestionItem[] = (data.suggestions || [])
            .map((s) => s.placePrediction)
            .filter(
              (p): p is NonNullable<AutocompleteApiSuggestion['placePrediction']> =>
                Boolean(
                  p?.placeId &&
                    (p?.text?.text || p?.structuredFormat?.mainText?.text)
                )
            )
            .map((p) => ({
              placeId: p.placeId!,
              fullText:
                p.text?.text ||
                [
                  p.structuredFormat?.mainText?.text,
                  p.structuredFormat?.secondaryText?.text,
                ]
                  .filter(Boolean)
                  .join(', '),
              mainText:
                p.structuredFormat?.mainText?.text || p.text?.text || '',
              secondaryText: p.structuredFormat?.secondaryText?.text || '',
            }));

          return NextResponse.json({ suggestions, source: 'places_new' });
        }

        lastStatus = res.status;
        lastError = data?.error;
        if (res.status === 403) {
          placesRestDeniedUntil = Date.now() + 60_000;
        }
      }

      // 2. Try Google Geocoding REST API fallback
      if (apiKey) {
        const geo = await geocodeFallback(
          apiKey,
          { address: input },
          forwardedReferer
        );
        if (geo.quotaExceeded) {
          return NextResponse.json(
            { quotaExceeded: true, error: geo.errorMessage },
            { status: 429 }
          );
        }
        if (geo.ok) {
          return NextResponse.json({
            suggestions: placesToSuggestions(geo.places),
            source: 'geocoding',
          });
        }
      }

      // 3. Fall back to Grounding with Google Maps in Gemini API
      const grounded = await searchWithGeminiMapsGrounding(input);
      if (grounded.length > 0) {
        return NextResponse.json({
          suggestions: placesToSuggestions(grounded),
          source: 'maps_grounding',
        });
      }

      if (apiKey) {
        return NextResponse.json({ suggestions: [], source: 'maps_grounding' });
      }

      return NextResponse.json(
        { error: formatGooglePlacesError(lastStatus, lastError) },
        { status: lastStatus }
      );
    }

    if (mode === 'details') {
      const placeId = (body.placeId || '').trim();
      if (!placeId) {
        return NextResponse.json(
          { error: 'Place ID is required.' },
          { status: 400 }
        );
      }

      let lastStatus = 403;
      let lastError: GoogleApiError | undefined;

      if (apiKey && Date.now() >= placesRestDeniedUntil) {
        const queryParams = body.sessionToken
          ? `?sessionToken=${encodeURIComponent(body.sessionToken)}`
          : '';

        const res = await fetch(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}${queryParams}`,
          {
            method: 'GET',
            headers: {
              ...baseHeaders,
              'X-Goog-FieldMask':
                'id,displayName,formattedAddress,shortFormattedAddress,location,googleMapsUri',
            },
            cache: 'no-store',
          }
        );

        const data = (await res.json().catch(() => ({}))) as PlaceDetailsApiResponse;

        if (res.status === 429 || data?.error?.status === 'RESOURCE_EXHAUSTED') {
          return NextResponse.json(
            {
              quotaExceeded: true,
              error: 'Google Maps Platform Places API quota reached.',
            },
            { status: 429 }
          );
        }

        if (res.ok) {
          if (
            typeof data.location?.latitude !== 'number' ||
            typeof data.location?.longitude !== 'number'
          ) {
            return NextResponse.json(
              { error: 'Selected place did not include map coordinates.' },
              { status: 404 }
            );
          }

          const place: SelectedPlaceLocation = {
            placeId: data.id || placeId,
            name:
              data.displayName?.text ||
              data.shortFormattedAddress ||
              data.formattedAddress ||
              'Selected Location',
            formattedAddress:
              data.formattedAddress || data.shortFormattedAddress || '',
            shortAddress: data.shortFormattedAddress,
            location: {
              lat: data.location.latitude,
              lng: data.location.longitude,
            },
            googleMapsUri: data.googleMapsUri,
          };

          return NextResponse.json({ place, source: 'places_new' });
        }

        lastStatus = res.status;
        lastError = data?.error;
        if (res.status === 403) {
          placesRestDeniedUntil = Date.now() + 60_000;
        }
      }

      if (apiKey) {
        const geo = await geocodeFallback(
          apiKey,
          { placeId },
          forwardedReferer
        );
        if (geo.quotaExceeded) {
          return NextResponse.json(
            { quotaExceeded: true, error: geo.errorMessage },
            { status: 429 }
          );
        }
        if (geo.ok && geo.places[0]) {
          return NextResponse.json({ place: geo.places[0], source: 'geocoding' });
        }
      }

      return NextResponse.json(
        { error: formatGooglePlacesError(lastStatus, lastError) },
        { status: lastStatus }
      );
    }

    // Default: text search for city / neighborhood / place
    const textQuery = (body.query || '').trim();
    if (!textQuery) {
      return NextResponse.json(
        { error: 'Enter a city, neighborhood, or landmark to search.' },
        { status: 400 }
      );
    }

    let lastStatus = 403;
    let lastError: GoogleApiError | undefined;

    if (apiKey && Date.now() >= placesRestDeniedUntil) {
      const res = await fetch(
        'https://places.googleapis.com/v1/places:searchText',
        {
          method: 'POST',
          headers: {
            ...baseHeaders,
            'Content-Type': 'application/json',
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.googleMapsUri',
          },
          body: JSON.stringify({
            textQuery,
            pageSize: 5,
            languageCode: 'en',
          }),
          cache: 'no-store',
        }
      );

      const data = (await res.json().catch(() => ({}))) as TextSearchApiResponse;

      if (res.status === 429 || data?.error?.status === 'RESOURCE_EXHAUSTED') {
        return NextResponse.json(
          {
            quotaExceeded: true,
            error: 'Google Maps Platform Places API quota reached.',
          },
          { status: 429 }
        );
      }

      if (res.ok) {
        const places: SelectedPlaceLocation[] = (data.places || [])
          .filter(
            (p) =>
              p.id &&
              typeof p.location?.latitude === 'number' &&
              typeof p.location?.longitude === 'number'
          )
          .map((p) => ({
            placeId: p.id!,
            name:
              p.displayName?.text ||
              p.shortFormattedAddress ||
              p.formattedAddress ||
              textQuery,
            formattedAddress:
              p.formattedAddress || p.shortFormattedAddress || '',
            shortAddress: p.shortFormattedAddress,
            location: {
              lat: p.location!.latitude!,
              lng: p.location!.longitude!,
            },
            googleMapsUri: p.googleMapsUri,
          }));

        return NextResponse.json({ places, source: 'places_new' });
      }

      lastStatus = res.status;
      lastError = data?.error;
      if (res.status === 403) {
        placesRestDeniedUntil = Date.now() + 60_000;
      }
    }

    if (apiKey) {
      const geo = await geocodeFallback(
        apiKey,
        { address: textQuery },
        forwardedReferer
      );
      if (geo.quotaExceeded) {
        return NextResponse.json(
          { quotaExceeded: true, error: geo.errorMessage },
          { status: 429 }
        );
      }
      if (geo.ok) {
        return NextResponse.json({ places: geo.places, source: 'geocoding' });
      }
    }

    const grounded = await searchWithGeminiMapsGrounding(textQuery);
    if (grounded.length > 0) {
      return NextResponse.json({ places: grounded, source: 'maps_grounding' });
    }

    if (apiKey) {
      return NextResponse.json({ places: [], source: 'maps_grounding' });
    }

    return NextResponse.json(
      { error: formatGooglePlacesError(lastStatus, lastError) },
      { status: lastStatus }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Failed to search Google Maps place: ${err.message}`
            : 'Failed to search Google Maps place.',
      },
      { status: 500 }
    );
  }
}
