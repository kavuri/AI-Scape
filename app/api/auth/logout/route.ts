import { NextResponse } from 'next/server';
import { clearSessionCookie, isValidCsrfRequest } from '@/lib/server/auth';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json(
      { error: 'Forbidden cross-origin request.' },
      { status: 403 }
    );
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
