import { NextResponse } from 'next/server';
import type { WeatherEnvironmentSnapshot } from '@/lib/types';

export const runtime = 'nodejs';

interface CachedEntry {
  expiresAt: number;
  data: WeatherEnvironmentSnapshot;
}

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const weatherCache = new Map<string, CachedEntry>();

function classifyWeatherKind(
  weatherCode: number,
  cloudCoverPct: number,
  rainMm: number
): { kind: WeatherEnvironmentSnapshot['conditionKind']; label: string } {
  if (
    rainMm >= 1 ||
    (weatherCode >= 51 && weatherCode <= 67) ||
    (weatherCode >= 80 && weatherCode <= 82) ||
    (weatherCode >= 95 && weatherCode <= 99)
  ) {
    return { kind: 'rainy', label: 'Rainy' };
  }
  if (weatherCode === 3 || cloudCoverPct >= 75) {
    return { kind: 'cloudy', label: 'Overcast' };
  }
  if (weatherCode === 2 || weatherCode === 45 || weatherCode === 48 || cloudCoverPct >= 35) {
    return { kind: 'partly_cloudy', label: 'Partly Sunny' };
  }
  return { kind: 'sunny', label: 'Sunny' };
}

function inferEnvironmentFromWeather(params: {
  tempMaxC: number;
  humidityPct: number;
  cloudCoverPct: number;
  sunshineHours: number;
  uvIndexMax: number;
  rainMm: number;
}): WeatherEnvironmentSnapshot['suggestedConditions'] {
  const { tempMaxC, humidityPct, cloudCoverPct, sunshineHours, uvIndexMax, rainMm } =
    params;

  // Humidity preference from ambient relative humidity
  let humidityNeed: 'low' | 'medium' | 'high' = 'medium';
  if (humidityPct < 45) {
    humidityNeed = 'low';
  } else if (humidityPct >= 70) {
    humidityNeed = 'high';
  }

  // Sunlight exposure from daily sunshine duration, UV index, and cloud cover
  let lightCondition: string = 'medium indirect light';
  if (uvIndexMax >= 7 || (sunshineHours >= 7.5 && cloudCoverPct < 45)) {
    lightCondition = 'outdoor full sun';
  } else if (sunshineHours >= 4 && cloudCoverPct < 68) {
    lightCondition = 'morning sun';
  } else if (cloudCoverPct >= 85 && sunshineHours < 2 && uvIndexMax < 3) {
    lightCondition = 'low-light';
  } else {
    lightCondition = 'medium indirect light';
  }

  // Watering frequency from heat, dryness, and rainfall
  let waterFrequency: 'low' | 'moderate' | 'high' = 'moderate';
  if ((tempMaxC >= 32 && rainMm < 2) || (humidityPct < 42 && rainMm < 1)) {
    waterFrequency = 'high';
  } else if (rainMm >= 5 || tempMaxC <= 21 || humidityPct >= 82) {
    waterFrequency = 'low';
  }

  return {
    lightCondition,
    waterFrequency,
    humidityNeed,
  };
}

async function geocodeCityWithOpenMeteo(
  city: string
): Promise<{ lat: number; lng: number; label: string } | null> {
  const cleaned = city.trim().slice(0, 120);
  if (!cleaned) return null;

  // Try full query first, then first segment (e.g. "Indiranagar, Bengaluru" -> "Bengaluru" if needed)
  const candidates = [cleaned];
  const commaParts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (commaParts.length >= 2) {
    candidates.push(commaParts[commaParts.length - 2] || commaParts[0]);
    candidates.push(commaParts[0]);
  }

  for (const term of candidates) {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.searchParams.set('name', term);
    url.searchParams.set('count', '1');
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');

    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) continue;
    const json = (await res.json()) as {
      results?: Array<{
        name?: string;
        admin1?: string;
        country?: string;
        latitude?: number;
        longitude?: number;
      }>;
    };
    const first = json.results?.[0];
    if (
      first &&
      typeof first.latitude === 'number' &&
      typeof first.longitude === 'number'
    ) {
      const label = [first.name, first.admin1, first.country]
        .filter(Boolean)
        .join(', ');
      return {
        lat: first.latitude,
        lng: first.longitude,
        label: label || cleaned,
      };
    }
  }
  return null;
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const latParam = searchParams.get('lat');
    const lngParam = searchParams.get('lng');
    const cityParam = searchParams.get('city');

    let lat: number | null = null;
    let lng: number | null = null;
    let locationLabel: string | undefined;

    if (latParam !== null && lngParam !== null) {
      const parsedLat = Number(latParam);
      const parsedLng = Number(lngParam);
      if (
        !Number.isFinite(parsedLat) ||
        !Number.isFinite(parsedLng) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        return NextResponse.json(
          { error: 'Invalid latitude or longitude coordinates.' },
          { status: 400 }
        );
      }
      lat = parsedLat;
      lng = parsedLng;
      locationLabel = cityParam?.trim().slice(0, 120) || undefined;
    } else if (cityParam && cityParam.trim().length >= 2) {
      const geocoded = await geocodeCityWithOpenMeteo(cityParam);
      if (!geocoded) {
        return NextResponse.json(
          { error: 'Could not locate that address for weather lookup.' },
          { status: 404 }
        );
      }
      lat = geocoded.lat;
      lng = geocoded.lng;
      locationLabel = geocoded.label;
    } else {
      return NextResponse.json(
        { error: 'Provide either lat/lng coordinates or a city name.' },
        { status: 400 }
      );
    }

    const cacheKey = `${lat.toFixed(1)},${lng.toFixed(1)}`;
    const cached = weatherCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return NextResponse.json({
        ok: true,
        weather: {
          ...cached.data,
          ...(locationLabel ? { locationLabel } : {}),
        },
        cached: true,
      });
    }

    const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
    forecastUrl.searchParams.set('latitude', lat.toFixed(4));
    forecastUrl.searchParams.set('longitude', lng.toFixed(4));
    forecastUrl.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,cloud_cover,precipitation,weather_code'
    );
    forecastUrl.searchParams.set(
      'daily',
      'temperature_2m_max,precipitation_sum,uv_index_max,sunshine_duration'
    );
    forecastUrl.searchParams.set('timezone', 'auto');
    forecastUrl.searchParams.set('forecast_days', '1');

    const res = await fetch(forecastUrl.toString(), {
      signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: 'Open-Meteo weather service is temporarily unavailable.' },
        { status: 502 }
      );
    }

    const payload = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        cloud_cover?: number;
        precipitation?: number;
        weather_code?: number;
      };
      daily?: {
        temperature_2m_max?: number[];
        precipitation_sum?: number[];
        uv_index_max?: number[];
        sunshine_duration?: number[];
      };
    };

    const tempC = Math.round(Number(payload.current?.temperature_2m ?? 26));
    const tempMaxC = Math.round(
      Number(payload.daily?.temperature_2m_max?.[0] ?? tempC)
    );
    const humidityPct = Math.round(
      Math.min(100, Math.max(0, Number(payload.current?.relative_humidity_2m ?? 55)))
    );
    const cloudCoverPct = Math.round(
      Math.min(100, Math.max(0, Number(payload.current?.cloud_cover ?? 40)))
    );
    const sunshineSeconds = Number(payload.daily?.sunshine_duration?.[0] ?? 18000);
    const sunshineHours = Math.round((Math.max(0, sunshineSeconds) / 3600) * 10) / 10;
    const uvIndexMax = Math.round(Number(payload.daily?.uv_index_max?.[0] ?? 5) * 10) / 10;
    const rainMm =
      Math.round(
        Math.max(
          Number(payload.daily?.precipitation_sum?.[0] ?? 0),
          Number(payload.current?.precipitation ?? 0)
        ) * 10
      ) / 10;
    const weatherCode = Number(payload.current?.weather_code ?? 0);

    const { kind: conditionKind, label: conditionLabel } = classifyWeatherKind(
      weatherCode,
      cloudCoverPct,
      rainMm
    );

    const suggestedConditions = inferEnvironmentFromWeather({
      tempMaxC,
      humidityPct,
      cloudCoverPct,
      sunshineHours,
      uvIndexMax,
      rainMm,
    });

    const snapshot: WeatherEnvironmentSnapshot = {
      lat: Number(lat.toFixed(4)),
      lng: Number(lng.toFixed(4)),
      locationLabel,
      tempC,
      tempMaxC,
      humidityPct,
      cloudCoverPct,
      sunshineHours,
      uvIndexMax,
      rainMm,
      conditionKind,
      conditionLabel,
      suggestedConditions,
      source: 'open-meteo',
      fetchedAt: new Date().toISOString(),
    };

    weatherCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: snapshot,
    });

    return NextResponse.json({
      ok: true,
      weather: snapshot,
      cached: false,
    });
  } catch (err) {
    console.error('[environment-weather] Lookup failed:', err);
    return NextResponse.json(
      { error: 'Unable to fetch local weather conditions right now.' },
      { status: 502 }
    );
  }
}
