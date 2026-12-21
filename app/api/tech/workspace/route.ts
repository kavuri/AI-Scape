import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/server/auth';
import { getTechWorkspaceSnapshot } from '@/lib/server/catalogStore';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  return NextResponse.json(getTechWorkspaceSnapshot());
}
