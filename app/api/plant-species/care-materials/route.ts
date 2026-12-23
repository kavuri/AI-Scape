import { NextResponse } from 'next/server';
import { getRecommendedCareMaterialsForSpecies } from '@/src/db/plantSpeciesService.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      speciesIds?: unknown;
      plantNames?: unknown;
      currencyCode?: unknown;
    };

    const speciesIds = Array.isArray(body.speciesIds)
      ? body.speciesIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];
    const plantNames = Array.isArray(body.plantNames)
      ? body.plantNames.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];
    const currencyCode =
      typeof body.currencyCode === 'string' && body.currencyCode.trim()
        ? body.currencyCode.trim().toUpperCase().slice(0, 8)
        : 'INR';

    const materials = await getRecommendedCareMaterialsForSpecies({
      speciesIds,
      plantNames,
      currencyCode,
    });

    return NextResponse.json({ materials });
  } catch (error) {
    console.error('POST /api/plant-species/care-materials error:', error);
    return NextResponse.json(
      { error: 'Unable to fetch plant care materials right now.' },
      { status: 500 }
    );
  }
}
