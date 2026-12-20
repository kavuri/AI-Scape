import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { getWhatsAppStatusInfo } from '@/lib/server/whatsapp';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const authResult = requireAuth(req);
  if ('errorResponse' in authResult) return authResult.errorResponse;

  return NextResponse.json({
    status: getWhatsAppStatusInfo(),
  });
}
