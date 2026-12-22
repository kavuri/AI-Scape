import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  deleteCatalogItem,
  getCatalogErrorMeta,
  getTechWorkspaceSnapshot,
  requireFirebaseIdToken,
  updateCatalogItemFields,
} from '@/lib/server/catalogStore';
import type { CatalogAvailabilityStatus, CatalogItemCategory } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_AVAILABILITIES: ReadonlyArray<CatalogAvailabilityStatus> = [
  'In Stock',
  'Low Stock',
  'Out of Stock',
  'Pre-Order',
  'Unknown',
];

const VALID_CATEGORIES: ReadonlyArray<CatalogItemCategory> = [
  'plant',
  'pot',
  'soil_mix',
  'compost',
  'fertilizer',
  'seed',
  'tool',
  'decor',
  'other',
];

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const { id } = await context.params;
  if (!id || id.length > 100) {
    return NextResponse.json({ error: 'Invalid catalog item ID.' }, { status: 400 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: Parameters<typeof updateCatalogItemFields>[2] = {};

  if (typeof body.productName === 'string' && body.productName.trim()) {
    patch.productName = body.productName.trim().slice(0, 200);
  }
  if (body.price === null) {
    patch.price = null;
  } else if (body.price !== undefined) {
    const n = Number(body.price);
    if (!Number.isFinite(n) || n < 0) {
      return NextResponse.json({ error: 'Price must be a non-negative number.' }, { status: 400 });
    }
    patch.price = n;
  }
  if (body.mrp === null) {
    patch.mrp = null;
  } else if (body.mrp !== undefined) {
    const n = Number(body.mrp);
    if (!Number.isFinite(n) || n < 0) {
      return NextResponse.json({ error: 'MRP must be a non-negative number.' }, { status: 400 });
    }
    patch.mrp = n;
  }
  if (typeof body.availability === 'string') {
    if (!VALID_AVAILABILITIES.includes(body.availability as CatalogAvailabilityStatus)) {
      return NextResponse.json({ error: 'Invalid availability status.' }, { status: 400 });
    }
    patch.availability = body.availability as CatalogAvailabilityStatus;
  }
  if (typeof body.category === 'string') {
    if (!VALID_CATEGORIES.includes(body.category as CatalogItemCategory)) {
      return NextResponse.json({ error: 'Invalid item category.' }, { status: 400 });
    }
    patch.category = body.category as CatalogItemCategory;
  }
  if (typeof body.potOrBagSize === 'string') {
    patch.potOrBagSize = body.potOrBagSize.trim().slice(0, 80);
  }
  if (typeof body.idealSoilMix === 'string') {
    patch.idealSoilMix = body.idealSoilMix.trim().slice(0, 400);
  }
  const vendorStoreId =
    typeof body.vendorStoreId === 'string' && body.vendorStoreId.trim()
      ? body.vendorStoreId.trim()
      : undefined;

  try {
    const idToken = requireFirebaseIdToken(req);
    const updated = await updateCatalogItemFields(idToken, id, patch, vendorStoreId);
    if (!updated) {
      return NextResponse.json({ error: 'Catalog item not found.' }, { status: 404 });
    }

    return NextResponse.json({ item: updated, snapshot: await getTechWorkspaceSnapshot(idToken) });
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const { id } = await context.params;
  if (!id || id.length > 100) {
    return NextResponse.json({ error: 'Invalid catalog item ID.' }, { status: 400 });
  }

  const url = new URL(req.url);
  const vendorStoreId = url.searchParams.get('vendorStoreId') || undefined;

  try {
    const idToken = requireFirebaseIdToken(req);
    const deleted = await deleteCatalogItem(idToken, id, vendorStoreId);
    if (!deleted) {
      return NextResponse.json({ error: 'Catalog item not found.' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, snapshot: await getTechWorkspaceSnapshot(idToken) });
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}
