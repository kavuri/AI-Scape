import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/server/auth';
import { getOwnerOverviewSnapshot } from '@/lib/server/ownerStore';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const ownerEmail = auth.user.email || 'owner@aiscape.example';
  const overview = getOwnerOverviewSnapshot(ownerEmail);
  return NextResponse.json(overview, { status: 200 });
}
