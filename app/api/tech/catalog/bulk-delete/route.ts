import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  bulkDeleteCatalogItems,
  getCatalogErrorMeta,
  getTechWorkspaceSnapshot,
  requireFirebaseIdToken,
} from '@/lib/server/catalogStore';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    ids?: unknown;
    vendorStoreId?: unknown;
    onlyScraped?: unknown;
    deleteAll?: unknown;
  };

  const ids = Array.isArray(body.ids)
    ? body.ids.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 5000)
    : undefined;

  const vendorStoreId =
    typeof body.vendorStoreId === 'string' && body.vendorStoreId.trim()
      ? body.vendorStoreId.trim()
      : undefined;

  const onlyScraped = body.onlyScraped === true;
  const deleteAll = body.deleteAll === true;

  if ((!ids || ids.length === 0) && !vendorStoreId && !deleteAll) {
    return NextResponse.json(
      { error: 'Specify selected item IDs, a vendorStoreId, or deleteAll: true.' },
      { status: 400 }
    );
  }

  try {
    const idToken = requireFirebaseIdToken(req);
    const result = await bulkDeleteCatalogItems(idToken, {
      ids,
      vendorStoreId,
      onlyScraped,
      deleteAll,
    });

    return NextResponse.json({
      deletedCount: result.deletedCount,
      remainingCount: result.remainingCount,
      snapshot: await getTechWorkspaceSnapshot(idToken),
    });
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}
