import { NextResponse } from 'next/server';
import {
  findCandidatePlantSpeciesWithMeta,
  getPlantSpeciesByIdsOrNames,
  getPlantSpeciesStats,
} from '@/src/db/plantSpeciesService.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const speciesIdsParam = url.searchParams.get('speciesIds');
    const plantNamesParam = url.searchParams.get('plantNames');

    if (speciesIdsParam !== null || plantNamesParam !== null) {
      const speciesIds = speciesIdsParam
        ? speciesIdsParam.split(',').map((s) => s.trim()).slice(0, 50)
        : [];
      const plantNames = plantNamesParam
        ? plantNamesParam.split('|').map((s) => s.trim()).slice(0, 50)
        : [];

      const resolved = await getPlantSpeciesByIdsOrNames({ speciesIds, plantNames });
      return NextResponse.json({ resolved });
    }

    const search = url.searchParams.get('search') || undefined;
    const lightCondition = url.searchParams.get('light') || undefined;
    const petSafeParam = url.searchParams.get('petSafe');
    const balconyParam = url.searchParams.get('balconyOnly');
    const waterParam = url.searchParams.get('water');
    const humidityParam = url.searchParams.get('humidity');
    const difficultyParam = url.searchParams.get('difficulty');
    const limitParam = Number(url.searchParams.get('limit') || '50');

    const petSafeOnly =
      petSafeParam === 'true' ? true : petSafeParam === 'false' ? false : undefined;
    const balconyOnly = balconyParam === 'false' ? false : true;
    const waterFrequency =
      waterParam === 'low' || waterParam === 'moderate' || waterParam === 'high'
        ? waterParam
        : undefined;
    const humidityNeed =
      humidityParam === 'low' || humidityParam === 'medium' || humidityParam === 'high'
        ? humidityParam
        : undefined;
    const difficulty =
      difficultyParam === 'beginner' ||
      difficultyParam === 'intermediate' ||
      difficultyParam === 'expert'
        ? difficultyParam
        : undefined;

    const [result, stats] = await Promise.all([
      findCandidatePlantSpeciesWithMeta({
        search,
        lightCondition,
        petSafeOnly,
        balconyOnly,
        waterFrequency,
        humidityNeed,
        difficulty,
        limit: Number.isFinite(limitParam) ? Math.min(100, Math.max(1, limitParam)) : 50,
      }),
      getPlantSpeciesStats(),
    ]);

    return NextResponse.json({
      species: result.species,
      matchMeta: result.meta,
      stats,
      downloadUrl: '/api/plant-species/download',
    });
  } catch (error) {
    console.error('GET /api/plant-species error:', error);
    return NextResponse.json(
      { error: 'Unable to query plant species catalog right now.' },
      { status: 500 }
    );
  }
}
