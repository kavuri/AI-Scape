export interface RawGooglePlace {
  id: string;
  name: string;
  formattedAddress: string;
  shortAddress?: string;
  rating?: number;
  userRatingCount?: number;
  location: {
    lat: number;
    lng: number;
  };
  openNow?: boolean;
  googleMapsUri?: string;
  websiteUri?: string;
  phoneNumber?: string;
}

export interface PlacesSearchResult {
  places: RawGooglePlace[];
  center: { lat: number; lng: number } | null;
  quotaExceeded?: boolean;
  error?: string;
}

interface GooglePlacesApiPlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  location?: { latitude?: number; longitude?: number };
  currentOpeningHours?: { openNow?: boolean };
  googleMapsUri?: string;
  websiteUri?: string;
  nationalPhoneNumber?: string;
}

interface GooglePlacesSearchResponse {
  places?: GooglePlacesApiPlace[];
  error?: {
    code?: number;
    status?: string;
    message?: string;
  };
}

function getGoogleMapsApiKey(): string | undefined {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY
  );
}

/**
 * Server-side Google Places API (New) Text Search.
 * Uses X-Goog-FieldMask and X-Goog-Maps-Solution-ID attribution header.
 * Never retries 429/403/400 responses automatically.
 */
export async function searchLocalNurseriesViaPlacesApi(
  locationQuery: string
): Promise<PlacesSearchResult> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return {
      places: [],
      center: null,
      error:
        'Google Maps API key is not configured on the server. Add NEXT_PUBLIC_GOOGLE_MAPS_API_KEY or VITE_GOOGLE_MAPS_API_KEY in Settings > Secrets.',
    };
  }

  const trimmed = locationQuery.trim();
  if (!trimmed) {
    return {
      places: [],
      center: null,
      error: 'Please provide a neighborhood, landmark, or city to search for nurseries.',
    };
  }

  const lower = trimmed.toLowerCase();
  const hasPlantKeyword =
    lower.includes('nursery') ||
    lower.includes('nurseries') ||
    lower.includes('garden') ||
    lower.includes('plant');
  const textQuery = hasPlantKeyword ? trimmed : `plant nurseries and garden centers near ${trimmed}`;

  const fieldMask = [
    'places.id',
    'places.displayName',
    'places.formattedAddress',
    'places.shortFormattedAddress',
    'places.location',
    'places.rating',
    'places.userRatingCount',
    'places.googleMapsUri',
    'places.currentOpeningHours.openNow',
    'places.websiteUri',
    'places.nationalPhoneNumber',
  ].join(',');

  try {
    const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': fieldMask,
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
      body: JSON.stringify({
        textQuery,
        pageSize: 8,
        languageCode: 'en',
      }),
      cache: 'no-store',
    });

    const data = (await response.json().catch(() => ({}))) as GooglePlacesSearchResponse;

    if (
      response.status === 429 ||
      data?.error?.status === 'RESOURCE_EXHAUSTED'
    ) {
      return {
        places: [],
        center: null,
        quotaExceeded: true,
        error: 'Google Maps Platform Places API quota reached for this key.',
      };
    }

    if (!response.ok) {
      const apiMsg =
        data?.error?.message ||
        `Places API returned status ${response.status}.`;
      return {
        places: [],
        center: null,
        error: apiMsg,
      };
    }

    const rawPlaces = Array.isArray(data?.places) ? data.places : [];
    const mapped: RawGooglePlace[] = rawPlaces
      .filter(
        (p) =>
          p?.id &&
          p?.displayName?.text &&
          typeof p?.location?.latitude === 'number' &&
          typeof p?.location?.longitude === 'number'
      )
      .map((p) => ({
        id: p.id as string,
        name: p.displayName!.text as string,
        formattedAddress: p.formattedAddress || p.shortFormattedAddress || '',
        shortAddress: p.shortFormattedAddress,
        rating: typeof p.rating === 'number' ? p.rating : undefined,
        userRatingCount:
          typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
        location: {
          lat: p.location!.latitude as number,
          lng: p.location!.longitude as number,
        },
        openNow: p.currentOpeningHours?.openNow,
        googleMapsUri: p.googleMapsUri,
        websiteUri: p.websiteUri,
        phoneNumber: p.nationalPhoneNumber,
      }));

    if (mapped.length === 0) {
      return {
        places: [],
        center: null,
      };
    }

    const avgLat =
      mapped.reduce((acc, item) => acc + item.location.lat, 0) / mapped.length;
    const avgLng =
      mapped.reduce((acc, item) => acc + item.location.lng, 0) / mapped.length;

    return {
      places: mapped,
      center: { lat: avgLat, lng: avgLng },
    };
  } catch (err) {
    return {
      places: [],
      center: null,
      error:
        err instanceof Error
          ? `Failed to reach Google Places API: ${err.message}`
          : 'Failed to reach Google Places API.',
    };
  }
}
