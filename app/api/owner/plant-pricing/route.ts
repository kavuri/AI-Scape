import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/server/auth';
import {
  listPlantPricingRows,
  syncPlantPricingFromVendors,
  updateOwnerPlantPrice,
} from '@/src/db/plantSpeciesService.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const url = new URL(req.url);
    const search = url.searchParams.get('search') || undefined;
    const filterParam = url.searchParams.get('filter') || 'all';
    const filter =
      filterParam === 'overridden' ||
      filterParam === 'vendor_min' ||
      filterParam === 'unpriced'
        ? filterParam
        : 'all';

    const data = await listPlantPricingRows({ search, filter });
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    console.error('GET /api/owner/plant-pricing error:', error);
    return NextResponse.json(
      { error: 'Unable to load plant pricing table.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      speciesId?: unknown;
      ownerPrice?: unknown;
      notes?: unknown;
    };

    const speciesId =
      typeof body.speciesId === 'string' ? body.speciesId.trim() : '';
    if (!speciesId || speciesId.length > 160 || !/^[a-zA-Z0-9_-]+$/.test(speciesId)) {
      return NextResponse.json(
        { error: 'A valid plant speciesId is required.' },
        { status: 400 }
      );
    }

    let ownerPrice: number | null = null;
    if (body.ownerPrice === null || body.ownerPrice === '' || body.ownerPrice === undefined) {
      ownerPrice = null;
    } else {
      const parsed = Number(body.ownerPrice);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1000000) {
        return NextResponse.json(
          { error: 'Owner price must be a positive number up to ₹10,00,000 (or empty to reset).' },
          { status: 400 }
        );
      }
      ownerPrice = Math.round(parsed * 100) / 100;
    }

    const notes =
      typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : null;

    const updatedBy = auth.user.email || auth.user.id || 'owner';
    const result = await updateOwnerPlantPrice({
      speciesId,
      ownerPrice,
      notes,
      updatedBy,
    });

    if (!result) {
      return NextResponse.json(
        { error: 'Plant species not found in database.' },
        { status: 404 }
      );
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error('PATCH /api/owner/plant-pricing error:', error);
    return NextResponse.json(
      { error: 'Unable to update plant price right now.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const syncStats = await syncPlantPricingFromVendors();
    const data = await listPlantPricingRows();
    return NextResponse.json({ ...data, syncStats }, { status: 200 });
  } catch (error) {
    console.error('POST /api/owner/plant-pricing sync error:', error);
    return NextResponse.json(
      { error: 'Unable to sync minimum vendor prices.' },
      { status: 500 }
    );
  }
}
