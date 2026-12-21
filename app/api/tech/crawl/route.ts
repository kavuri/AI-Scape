import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { getTechWorkspaceSnapshot, getVendorStoreById } from '@/lib/server/catalogStore';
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
    minDelayMs?: unknown;
    maxDelayMs?: unknown;
  };

  const vendorStoreId =
    typeof body.vendorStoreId === 'string' && body.vendorStoreId.trim()
      ? body.vendorStoreId.trim()
      : undefined;

  const linkedStore = vendorStoreId ? getVendorStoreById(vendorStoreId) : null;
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

  const maxPages =
    typeof body.maxPages === 'number' && Number.isFinite(body.maxPages)
      ? Math.max(1, Math.min(10, Math.round(body.maxPages)))
      : Math.min(10, linkedStore?.maxPagesPerCrawl ?? 6);

  const overrideMinDelayMs =
    typeof body.minDelayMs === 'number' && Number.isFinite(body.minDelayMs)
      ? Math.max(1000, Math.min(30000, Math.round(body.minDelayMs)))
      : undefined;

  const overrideMaxDelayMs =
    typeof body.maxDelayMs === 'number' && Number.isFinite(body.maxDelayMs)
      ? Math.max(overrideMinDelayMs ?? 1000, Math.min(45000, Math.round(body.maxDelayMs)))
      : undefined;

  try {
    const crawl = await crawlVendorWebsite({
      seedUrl,
      vendorStoreId,
      maxPages,
      overrideMinDelayMs,
      overrideMaxDelayMs,
    });

    return NextResponse.json({
      crawl,
      snapshot: getTechWorkspaceSnapshot(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to crawl vendor website.' },
      { status: 400 }
    );
  }
}
