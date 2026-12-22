import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  getCatalogErrorMeta,
  getTechWorkspaceSnapshot,
  getVendorStoreById,
  requireFirebaseIdToken,
} from '@/lib/server/catalogStore';
import { crawlVendorWebsite } from '@/lib/server/nurseryScraper';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    seedUrl?: unknown;
    vendorStoreId?: unknown;
    maxPages?: unknown;
    fetchAll?: unknown;
    sitemapOnly?: unknown;
    startOffset?: unknown;
    batchSize?: unknown;
    minDelayMs?: unknown;
    maxDelayMs?: unknown;
  };

  try {
    const idToken = requireFirebaseIdToken(req);

    const vendorStoreId =
      typeof body.vendorStoreId === 'string' && body.vendorStoreId.trim()
        ? body.vendorStoreId.trim()
        : undefined;

    const linkedStore = vendorStoreId ? await getVendorStoreById(idToken, vendorStoreId) : null;
    const seedUrl =
      typeof body.seedUrl === 'string' && body.seedUrl.trim()
        ? body.seedUrl.trim()
        : linkedStore?.websiteUrl || '';

    if (!seedUrl) {
      return NextResponse.json(
        { error: 'Provide a vendor website URL or choose an existing vendor store.' },
        { status: 400 }
      );
    }

    const fetchAll = body.fetchAll === true;
    const sitemapOnly = body.sitemapOnly === true;
    const cap = fetchAll || sitemapOnly ? 50000 : 500;
    const maxPages = fetchAll
      ? 50000
      : typeof body.maxPages === 'number' && Number.isFinite(body.maxPages)
      ? Math.max(1, Math.min(cap, Math.round(body.maxPages)))
      : Math.min(cap, linkedStore?.maxPagesPerCrawl ?? 500);

    const startOffset =
      typeof body.startOffset === 'number' && Number.isFinite(body.startOffset)
        ? Math.max(0, Math.round(body.startOffset))
        : 0;

    const batchSize =
      typeof body.batchSize === 'number' && Number.isFinite(body.batchSize)
        ? Math.max(1, Math.min(50, Math.round(body.batchSize)))
        : 50;

    const overrideMinDelayMs =
      typeof body.minDelayMs === 'number' && Number.isFinite(body.minDelayMs)
        ? Math.max(1000, Math.min(30000, Math.round(body.minDelayMs)))
        : undefined;

    const overrideMaxDelayMs =
      typeof body.maxDelayMs === 'number' && Number.isFinite(body.maxDelayMs)
        ? Math.max(overrideMinDelayMs ?? 1000, Math.min(45000, Math.round(body.maxDelayMs)))
        : undefined;

    const crawl = await crawlVendorWebsite({
      idToken,
      seedUrl,
      vendorStoreId,
      maxPages,
      fetchAll,
      sitemapOnly,
      startOffset,
      batchSize,
      overrideMinDelayMs,
      overrideMaxDelayMs,
    });

    return NextResponse.json({
      crawl,
      snapshot: await getTechWorkspaceSnapshot(idToken),
    });
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    const status = meta.status === 500 ? 400 : meta.status;
    return NextResponse.json(meta.body, { status });
  }
}
