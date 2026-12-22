import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/server/auth';
import {
  getCatalogErrorMeta,
  getTechWorkspaceSnapshot,
  requireFirebaseIdToken,
} from '@/lib/server/catalogStore';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const idToken = requireFirebaseIdToken(req);
    const snapshot = await getTechWorkspaceSnapshot(idToken);
    return NextResponse.json(snapshot);
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}
