import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  deleteVendorStore,
  getCatalogErrorMeta,
  getTechWorkspaceSnapshot,
  requireFirebaseIdToken,
  updateVendorStore,
} from '@/lib/server/catalogStore';
import { validateSafePublicUrl } from '@/lib/server/nurseryScraper';
import type { VendorDataSourceType } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_SOURCES: ReadonlyArray<VendorDataSourceType> = [
  'scraped',
  'vendor_direct',
  'manual',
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
    return NextResponse.json({ error: 'Invalid vendor store ID.' }, { status: 400 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: Parameters<typeof updateVendorStore>[2] = {};

  if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
  if (typeof body.websiteUrl === 'string' && body.websiteUrl.trim()) {
    try {
      const parsed = await validateSafePublicUrl(body.websiteUrl.trim());
      patch.websiteUrl = parsed.toString();
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Invalid website URL.' },
        { status: 400 }
      );
    }
  }
  if (typeof body.dataSourceType === 'string') {
    if (!VALID_SOURCES.includes(body.dataSourceType as VendorDataSourceType)) {
      return NextResponse.json({ error: 'Invalid data source type.' }, { status: 400 });
    }
    patch.dataSourceType = body.dataSourceType as VendorDataSourceType;
  }
  if (typeof body.isActive === 'boolean') patch.isActive = body.isActive;
  if (typeof body.isPreferred === 'boolean') patch.isPreferred = body.isPreferred;
  if (typeof body.city === 'string') patch.city = body.city;
  if (typeof body.contactEmail === 'string') patch.contactEmail = body.contactEmail;
  if (typeof body.contactPhone === 'string') patch.contactPhone = body.contactPhone;
  if (typeof body.paymentTerms === 'string') patch.paymentTerms = body.paymentTerms;
  if (typeof body.deliverySlaDays === 'number' && Number.isFinite(body.deliverySlaDays)) {
    patch.deliverySlaDays = body.deliverySlaDays;
  }
  if (body.linkedContractId === null || typeof body.linkedContractId === 'string') {
    patch.linkedContractId = body.linkedContractId;
  }
  if (typeof body.crawlEnabled === 'boolean') patch.crawlEnabled = body.crawlEnabled;
  if (typeof body.maxPagesPerCrawl === 'number' && Number.isFinite(body.maxPagesPerCrawl)) {
    patch.maxPagesPerCrawl = body.maxPagesPerCrawl;
  }
  if (typeof body.directFeedEndpoint === 'string') {
    const trimmed = body.directFeedEndpoint.trim();
    if (!trimmed) {
      patch.directFeedEndpoint = '';
    } else {
      try {
        const u = new URL(trimmed);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad protocol');
        patch.directFeedEndpoint = u.toString();
      } catch {
        return NextResponse.json({ error: 'Invalid direct feed URL.' }, { status: 400 });
      }
    }
  }
  if (typeof body.notes === 'string') patch.notes = body.notes;

  try {
    const idToken = requireFirebaseIdToken(req);
    const updated = await updateVendorStore(idToken, id, patch);
    if (!updated) {
      return NextResponse.json({ error: 'Vendor store not found.' }, { status: 404 });
    }

    return NextResponse.json({ store: updated, snapshot: await getTechWorkspaceSnapshot(idToken) });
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

  const auth = requireRole(req, ['owner', 'tech']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const { id } = await context.params;
  if (!id || id.length > 100) {
    return NextResponse.json({ error: 'Invalid vendor store ID.' }, { status: 400 });
  }

  try {
    const idToken = requireFirebaseIdToken(req);
    const deleted = await deleteVendorStore(idToken, id);
    if (!deleted) {
      return NextResponse.json({ error: 'Vendor store not found.' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, snapshot: await getTechWorkspaceSnapshot(idToken) });
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}
