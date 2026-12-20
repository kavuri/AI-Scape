import { NextResponse } from 'next/server';
import { listAllUsers, requireRole } from '@/lib/server/auth';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const authResult = requireRole(req, ['owner']);
  if ('errorResponse' in authResult) return authResult.errorResponse;

  return NextResponse.json({
    users: listAllUsers(),
  });
}
