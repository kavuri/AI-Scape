import { NextResponse } from 'next/server';
import { attachCuratedNurseryTips } from '@/lib/gemini';
import { searchLocalNurseriesViaPlacesApi } from '@/lib/places';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      locationQuery?: string;
      designContext?: string;
    };

    const query = (body.locationQuery || '').trim();
    if (!query) {
      return NextResponse.json(
        { error: 'Please provide a location query.' },
        { status: 400 }
      );
    }

    const result = await searchLocalNurseriesViaPlacesApi(query);

    if (result.quotaExceeded) {
      return NextResponse.json(
        {
          error: result.error,
          quotaExceeded: true,
          nurseries: [],
        },
        { status: 429 }
      );
    }

    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 502 });
    }

    const enriched = await attachCuratedNurseryTips(
      result.places,
      query,
      body.designContext
    );

    return NextResponse.json({
      locationQuery: query,
      center: result.center,
      nurseries: enriched,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to search nurseries.',
      },
      { status: 500 }
    );
  }
}
