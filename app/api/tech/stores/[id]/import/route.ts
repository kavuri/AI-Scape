import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  getTechWorkspaceSnapshot,
  getVendorStoreById,
  updateVendorStore,
  upsertCatalogItem,
} from '@/lib/server/catalogStore';
import type { CatalogAvailabilityStatus, CatalogItemCategory } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_AVAIL: ReadonlyArray<CatalogAvailabilityStatus> = [
  'In Stock',
  'Low Stock',
  'Out of Stock',
  'Pre-Order',
  'Unknown',
];

const VALID_CATS: ReadonlyArray<CatalogItemCategory> = [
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

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['owner', 'tech']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const { id } = await context.params;
  const store = getVendorStoreById(id);
  if (!store) {
    return NextResponse.json({ error: 'Vendor store not found.' }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    items?: unknown;
    switchStoreToDirect?: boolean;
  };

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json(
      { error: 'Provide a non-empty array of vendor product records.' },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  let importedCount = 0;

  for (const raw of body.items.slice(0, 200)) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const productName =
      typeof rec.productName === 'string'
        ? rec.productName.trim()
        : typeof rec.name === 'string'
        ? rec.name.trim()
        : '';
    if (!productName) continue;

    const rawAvail = typeof rec.availability === 'string' ? rec.availability : 'In Stock';
    const availability: CatalogAvailabilityStatus = VALID_AVAIL.includes(
      rawAvail as CatalogAvailabilityStatus
    )
      ? (rawAvail as CatalogAvailabilityStatus)
      : 'In Stock';

    const rawCat = typeof rec.category === 'string' ? rec.category.toLowerCase() : 'plant';
    const category: CatalogItemCategory = VALID_CATS.includes(rawCat as CatalogItemCategory)
      ? (rawCat as CatalogItemCategory)
      : 'plant';

    const price =
      rec.price === null || rec.price === '' || rec.price === undefined
        ? null
        : Math.max(0, Number(rec.price) || 0);

    const mrp =
      rec.mrp === null || rec.mrp === '' || rec.mrp === undefined
        ? null
        : Math.max(0, Number(rec.mrp) || 0);

    const sourceUrl =
      typeof rec.sourceUrl === 'string' &&
      (rec.sourceUrl.startsWith('http://') || rec.sourceUrl.startsWith('https://'))
        ? rec.sourceUrl
        : store.websiteUrl;

    upsertCatalogItem({
      vendorStoreId: store.id,
      vendorStoreName: store.name,
      dataOrigin: 'vendor_direct',
      sourceUrl,
      sourceDomain: store.domain,
      productName: productName.slice(0, 200),
      botanicalName:
        typeof rec.botanicalName === 'string' ? rec.botanicalName.trim().slice(0, 120) : undefined,
      category,
      breadcrumbs: Array.isArray(rec.breadcrumbs)
        ? rec.breadcrumbs.filter((b): b is string => typeof b === 'string').slice(0, 10)
        : [store.name, category],
      price,
      mrp,
      currency:
        typeof rec.currency === 'string' && rec.currency.trim()
          ? rec.currency.trim().toUpperCase().slice(0, 8)
          : 'INR',
      potOrBagSize:
        typeof rec.potOrBagSize === 'string' ? rec.potOrBagSize.trim().slice(0, 80) : undefined,
      availability,
      features: Array.isArray(rec.features)
        ? rec.features.filter((f): f is string => typeof f === 'string').slice(0, 12)
        : [],
      description:
        typeof rec.description === 'string' ? rec.description.trim().slice(0, 1500) : '',
      benefits: [],
      careTips: [],
      idealSoilMix:
        typeof rec.idealSoilMix === 'string' ? rec.idealSoilMix.trim().slice(0, 400) : undefined,
      faqs: [],
      extractionMethod: 'vendor_feed',
      scrapedAt: now,
    });
    importedCount++;
  }

  if (body.switchStoreToDirect !== false && importedCount > 0) {
    updateVendorStore(store.id, { dataSourceType: 'vendor_direct', lastSyncedAt: now });
  }

  return NextResponse.json({
    importedCount,
    snapshot: getTechWorkspaceSnapshot(),
  });
}
