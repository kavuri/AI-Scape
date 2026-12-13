import { NextResponse } from 'next/server';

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
}

export interface SelectedPlaceLocation {
  placeId: string;
  name: string;
  formattedAddress: string;
  shortAddress?: string;
  location: { lat: number; lng: number };
  googleMapsUri?: string;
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
    reasons.includes('API_KEY_SERVICE_BLOCKED')
  ) {
    return 'Places API (New) access was denied for this API key. In Google Cloud Console -> Credentials -> Edit your Maps API Key, allow "Places API (New)" and "Maps JavaScript API" under API restrictions.';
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
 * Server-side proxy for Google Places API (New):
 * - mode='autocomplete': places:autocomplete predictions
 * - mode='details': places/{placeId} place details for coordinates & formatted address
 * - mode='search': places:searchText fallback when user submits raw text
 * Never retries 429/403/400 errors automatically.
 */
export async function POST(req: Request) {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          'Google Maps API key is not configured on the server. Add VITE_GOOGLE_MAPS_API_KEY in Settings > Secrets.',
      },
      { status: 500 }
    );
  }

  const forwardedReferer =
    req.headers.get('referer') ||
    req.headers.get('origin') ||
    process.env.APP_URL ||
    '';

  const baseHeaders: Record<string, string> = {
    'X-Goog-Api-Key': apiKey,
    'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
  };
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

      if (!res.ok) {
        return NextResponse.json(
          {
            error: formatGooglePlacesError(res.status, data?.error),
          },
          { status: res.status }
        );
      }

      const suggestions: LocationSuggestionItem[] = (data.suggestions || [])
        .map((s) => s.placePrediction)
        .filter(
          (p): p is NonNullable<AutocompleteApiSuggestion['placePrediction']> =>
            Boolean(p?.placeId && (p?.text?.text || p?.structuredFormat?.mainText?.text))
        )
        .map((p) => ({
          placeId: p.placeId!,
          fullText:
            p.text?.text ||
            [p.structuredFormat?.mainText?.text, p.structuredFormat?.secondaryText?.text]
              .filter(Boolean)
              .join(', '),
          mainText:
            p.structuredFormat?.mainText?.text || p.text?.text || '',
          secondaryText: p.structuredFormat?.secondaryText?.text || '',
        }));

      return NextResponse.json({ suggestions });
    }

    if (mode === 'details') {
      const placeId = (body.placeId || '').trim();
      if (!placeId) {
        return NextResponse.json(
          { error: 'Place ID is required.' },
          { status: 400 }
        );
      }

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

      if (!res.ok) {
        return NextResponse.json(
          {
            error: formatGooglePlacesError(res.status, data?.error),
          },
          { status: res.status }
        );
      }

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

      return NextResponse.json({ place });
    }

    // Default: text search for city / neighborhood / place
    const textQuery = (body.query || '').trim();
    if (!textQuery) {
      return NextResponse.json(
        { error: 'Enter a city, neighborhood, or landmark to search.' },
        { status: 400 }
      );
    }

    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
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
    });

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

    if (!res.ok) {
      return NextResponse.json(
        {
          error: formatGooglePlacesError(res.status, data?.error),
        },
        { status: res.status }
      );
    }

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
        formattedAddress: p.formattedAddress || p.shortFormattedAddress || '',
        shortAddress: p.shortFormattedAddress,
        location: {
          lat: p.location!.latitude!,
          lng: p.location!.longitude!,
        },
        googleMapsUri: p.googleMapsUri,
      }));

    return NextResponse.json({ places });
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
