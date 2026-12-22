import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  createVendorStore,
  getCatalogErrorMeta,
  getTechWorkspaceSnapshot,
  listVendorStores,
  requireFirebaseIdToken,
} from '@/lib/server/catalogStore';
import { validateSafePublicUrl } from '@/lib/server/nurseryScraper';
import type { VendorDataSourceType } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_SOURCES: ReadonlyArray<VendorDataSourceType> = [
  'scraped',
  'vendor_direct',
  'manual',
];

export async function GET(req: Request) {
  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const idToken = requireFirebaseIdToken(req);
    return NextResponse.json({
      stores: await listVendorStores(idToken),
    });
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
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const rawWebsite = typeof body.websiteUrl === 'string' ? body.websiteUrl.trim() : '';

  if (!name) {
    return NextResponse.json({ error: 'Vendor store name is required.' }, { status: 400 });
  }

  let safeWebsiteUrl: string;
  try {
    const parsed = await validateSafePublicUrl(
      rawWebsite.startsWith('http://') || rawWebsite.startsWith('https://')
        ? rawWebsite
        : `https://${rawWebsite}`
    );
    safeWebsiteUrl = parsed.toString();
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid vendor website URL.' },
      { status: 400 }
    );
  }

  const rawSource = typeof body.dataSourceType === 'string' ? body.dataSourceType : 'scraped';
  const dataSourceType: VendorDataSourceType = VALID_SOURCES.includes(
    rawSource as VendorDataSourceType
  )
    ? (rawSource as VendorDataSourceType)
    : 'scraped';

  let safeDirectFeed: string | undefined;
  if (typeof body.directFeedEndpoint === 'string' && body.directFeedEndpoint.trim()) {
    try {
      const parsedFeed = new URL(body.directFeedEndpoint.trim());
      if (parsedFeed.protocol === 'http:' || parsedFeed.protocol === 'https:') {
        safeDirectFeed = parsedFeed.toString();
      }
    } catch {
      return NextResponse.json({ error: 'Invalid direct feed URL.' }, { status: 400 });
    }
  }

  try {
    const idToken = requireFirebaseIdToken(req);
    const store = await createVendorStore(idToken, {
      name,
      websiteUrl: safeWebsiteUrl,
      dataSourceType,
      isActive: typeof body.isActive === 'boolean' ? body.isActive : true,
      isPreferred: typeof body.isPreferred === 'boolean' ? body.isPreferred : false,
      city: typeof body.city === 'string' ? body.city : undefined,
      contactEmail: typeof body.contactEmail === 'string' ? body.contactEmail : undefined,
      contactPhone: typeof body.contactPhone === 'string' ? body.contactPhone : undefined,
      paymentTerms: typeof body.paymentTerms === 'string' ? body.paymentTerms : undefined,
      deliverySlaDays:
        typeof body.deliverySlaDays === 'number' && Number.isFinite(body.deliverySlaDays)
          ? body.deliverySlaDays
          : undefined,
      linkedContractId:
        typeof body.linkedContractId === 'string' ? body.linkedContractId : null,
      crawlEnabled: typeof body.crawlEnabled === 'boolean' ? body.crawlEnabled : true,
      maxPagesPerCrawl:
        typeof body.maxPagesPerCrawl === 'number' && Number.isFinite(body.maxPagesPerCrawl)
          ? body.maxPagesPerCrawl
          : 500,
      directFeedEndpoint: safeDirectFeed,
      notes: typeof body.notes === 'string' ? body.notes : undefined,
    });

    return NextResponse.json(
      { store, snapshot: await getTechWorkspaceSnapshot(idToken) },
      { status: 201 }
    );
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    const status = meta.status === 500 ? 409 : meta.status;
    return NextResponse.json(meta.body, { status });
  }
}
