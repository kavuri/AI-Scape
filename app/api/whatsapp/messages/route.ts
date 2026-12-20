import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import {
  getWhatsAppStatusInfo,
  listWhatsAppMessagesForUser,
} from '@/lib/server/whatsapp';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const authResult = requireAuth(req);
  if ('errorResponse' in authResult) return authResult.errorResponse;

  const messages = listWhatsAppMessagesForUser({
    role: authResult.user.role,
    phone: authResult.user.phone,
    limit: 50,
  });

  return NextResponse.json({
    messages,
    status: getWhatsAppStatusInfo(),
  });
}
