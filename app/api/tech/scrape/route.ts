import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  getCatalogErrorMeta,
  getTechWorkspaceSnapshot,
  requireFirebaseIdToken,
} from '@/lib/server/catalogStore';
import { scrapeNurseryUrl } from '@/lib/server/nurseryScraper';
import type { ScrapedPlantCatalogItem, ScraperRunLog } from '@/lib/types';

export const runtime = 'nodejs';

const MAX_URLS_PER_BATCH = 5;

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    url?: unknown;
    urls?: unknown;
    vendorStoreId?: unknown;
    minDelayMs?: unknown;
    maxDelayMs?: unknown;
  };

  const vendorStoreId =
    typeof body.vendorStoreId === 'string' && body.vendorStoreId.trim()
      ? body.vendorStoreId.trim()
      : undefined;

  const candidates: string[] = [];
  if (typeof body.url === 'string' && body.url.trim()) {
    candidates.push(body.url.trim());
  }
  if (Array.isArray(body.urls)) {
    for (const u of body.urls) {
      if (typeof u === 'string' && u.trim()) {
        candidates.push(u.trim());
      }
    }
  }

  const uniqueUrls = Array.from(new Set(candidates)).slice(0, MAX_URLS_PER_BATCH);
  if (uniqueUrls.length === 0) {
    return NextResponse.json(
      { error: 'Provide at least one valid http:// or https:// nursery product URL.' },
      { status: 400 }
    );
  }

  const overrideMinDelayMs =
    typeof body.minDelayMs === 'number' && Number.isFinite(body.minDelayMs)
      ? Math.max(1000, Math.min(30000, Math.round(body.minDelayMs)))
      : undefined;

  const overrideMaxDelayMs =
    typeof body.maxDelayMs === 'number' && Number.isFinite(body.maxDelayMs)
      ? Math.max(overrideMinDelayMs ?? 1000, Math.min(45000, Math.round(body.maxDelayMs)))
      : undefined;

  try {
    const idToken = requireFirebaseIdToken(req);
    const results: Array<{ url: string; item?: ScrapedPlantCatalogItem; log: ScraperRunLog }> = [];

    // Process URLs strictly sequentially so polite delays and proxy rotation take effect
    for (const targetUrl of uniqueUrls) {
      const res = await scrapeNurseryUrl({
        idToken,
        url: targetUrl,
        vendorStoreId,
        overrideMinDelayMs,
        overrideMaxDelayMs,
      });
      results.push({ url: targetUrl, ...res });
    }

    const successCount = results.filter((r) => r.log.status === 'success').length;
    const blockedCount = results.filter((r) => r.log.status === 'blocked_robots').length;
    const errorCount = results.filter((r) => r.log.status === 'error').length;

    return NextResponse.json({
      summary: {
        requested: uniqueUrls.length,
        successCount,
        blockedCount,
        errorCount,
      },
      results,
      snapshot: await getTechWorkspaceSnapshot(idToken),
    });
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}
