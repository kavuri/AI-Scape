import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  getCatalogErrorMeta,
  requireFirebaseIdToken,
  seedStarterCatalog,
} from '@/lib/server/catalogStore';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const idToken = requireFirebaseIdToken(req);
    const result = await seedStarterCatalog(idToken);
    return NextResponse.json(result);
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}
