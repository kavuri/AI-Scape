import { NextResponse } from 'next/server';
import {
  isValidCsrfRequest,
  issueOtpChallenge,
  normalizePhoneNumber,
} from '@/lib/server/auth';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json(
      { error: 'Forbidden cross-origin request.' },
      { status: 403 }
    );
  }

  let body: { phone?: unknown } = {};
  try {
    body = (await req.json()) as { phone?: unknown };
  } catch {
    return NextResponse.json(
      { error: 'Invalid request payload.' },
      { status: 400 }
    );
  }

  const normalizedPhone = normalizePhoneNumber(body.phone);
  if (!normalizedPhone) {
    return NextResponse.json(
      { error: 'Please enter a valid mobile number (10 digits or with country code, e.g. +919000000003).' },
      { status: 400 }
    );
  }

  const result = await issueOtpChallenge(normalizedPhone);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json({
    ok: true,
    phone: normalizedPhone,
    expiresInSeconds: result.expiresInSeconds,
    resendAfterSeconds: result.resendAfterSeconds,
    mode: result.mode,
    smsProvider: result.smsProvider,
    ...(result.devTestOtpHint ? { devTestOtpHint: result.devTestOtpHint } : {}),
  });
}
