import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  getCatalogErrorMeta,
  queryCatalogItems,
  requireFirebaseIdToken,
  upsertCatalogItem,
} from '@/lib/server/catalogStore';
import type {
  CatalogAvailabilityStatus,
  CatalogItemCategory,
  VendorDataSourceType,
} from '@/lib/types';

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

const VALID_ORIGINS: ReadonlyArray<VendorDataSourceType> = ['scraped', 'vendor_direct', 'manual'];

export async function GET(req: Request) {
  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const url = new URL(req.url);
  const search = url.searchParams.get('search') || '';
  const rawAvail = url.searchParams.get('availability') || 'all';
  const category = url.searchParams.get('category') || 'all';
  const vendorStoreId = url.searchParams.get('vendorStoreId') || 'all';
  const rawOrigin = url.searchParams.get('dataOrigin') || 'all';
  const page = Number(url.searchParams.get('page') || '1');
  const pageSize = Number(url.searchParams.get('pageSize') || '50');

  const availability: CatalogAvailabilityStatus | 'all' = VALID_AVAILABILITIES.includes(
    rawAvail as CatalogAvailabilityStatus
  )
    ? (rawAvail as CatalogAvailabilityStatus)
    : 'all';

  const dataOrigin: VendorDataSourceType | 'all' = VALID_ORIGINS.includes(
    rawOrigin as VendorDataSourceType
  )
    ? (rawOrigin as VendorDataSourceType)
    : 'all';

  try {
    const idToken = requireFirebaseIdToken(req);
    const result = await queryCatalogItems(idToken, {
      search,
      availability,
      category,
      vendorStoreId,
      dataOrigin,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 50,
    });
    return NextResponse.json(result);
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const productName = typeof body.productName === 'string' ? body.productName.trim() : '';
  const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';

  if (!productName) {
    return NextResponse.json({ error: 'Product name is required.' }, { status: 400 });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(sourceUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('bad protocol');
    }
  } catch {
    return NextResponse.json(
      { error: 'Please provide a valid http:// or https:// source URL.' },
      { status: 400 }
    );
  }

  const rawCat = typeof body.category === 'string' ? body.category : 'plant';
  const category: CatalogItemCategory = VALID_CATEGORIES.includes(rawCat as CatalogItemCategory)
    ? (rawCat as CatalogItemCategory)
    : 'plant';

  const rawAvail = typeof body.availability === 'string' ? body.availability : 'In Stock';
  const availability: CatalogAvailabilityStatus = VALID_AVAILABILITIES.includes(
    rawAvail as CatalogAvailabilityStatus
  )
    ? (rawAvail as CatalogAvailabilityStatus)
    : 'In Stock';

  const price =
    body.price === null || body.price === '' || body.price === undefined
      ? null
      : Math.max(0, Number(body.price) || 0);

  const mrp =
    body.mrp === null || body.mrp === '' || body.mrp === undefined
      ? null
      : Math.max(0, Number(body.mrp) || 0);

  try {
    const idToken = requireFirebaseIdToken(req);
    const now = new Date().toISOString();
    const saved = await upsertCatalogItem(idToken, {
      vendorStoreId:
        typeof body.vendorStoreId === 'string' && body.vendorStoreId.trim()
          ? body.vendorStoreId.trim()
          : undefined,
      dataOrigin: 'manual',
      sourceUrl: parsedUrl.toString(),
      sourceDomain: parsedUrl.hostname.toLowerCase(),
      productName: productName.slice(0, 200),
      botanicalName:
        typeof body.botanicalName === 'string' ? body.botanicalName.trim().slice(0, 120) : undefined,
      category,
      breadcrumbs: Array.isArray(body.breadcrumbs)
        ? body.breadcrumbs.filter((b): b is string => typeof b === 'string').slice(0, 10)
        : [],
      price,
      mrp,
      currency:
        typeof body.currency === 'string' && body.currency.trim()
          ? body.currency.trim().toUpperCase().slice(0, 8)
          : 'INR',
      potOrBagSize:
        typeof body.potOrBagSize === 'string' ? body.potOrBagSize.trim().slice(0, 80) : undefined,
      availability,
      features: Array.isArray(body.features)
        ? body.features.filter((f): f is string => typeof f === 'string').slice(0, 12)
        : [],
      description: typeof body.description === 'string' ? body.description.trim().slice(0, 1500) : '',
      benefits: [],
      careTips: [],
      idealSoilMix:
        typeof body.idealSoilMix === 'string' ? body.idealSoilMix.trim().slice(0, 400) : undefined,
      faqs: [],
      extractionMethod: 'seed',
      scrapedAt: now,
    });

    return NextResponse.json({ item: saved }, { status: 201 });
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}
