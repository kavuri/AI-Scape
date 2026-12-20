import { NextResponse } from 'next/server';
import {
  attachSessionCookie,
  isValidCsrfRequest,
  normalizePhoneNumber,
  verifyOtpChallenge,
} from '@/lib/server/auth';
import { buildTemplateText, sendWhatsAppMessage } from '@/lib/server/whatsapp';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json(
      { error: 'Forbidden cross-origin request.' },
      { status: 403 }
    );
  }

  let body: { phone?: unknown; otp?: unknown } = {};
  try {
    body = (await req.json()) as { phone?: unknown; otp?: unknown };
  } catch {
    return NextResponse.json(
      { error: 'Invalid request payload.' },
      { status: 400 }
    );
  }

  const normalizedPhone = normalizePhoneNumber(body.phone);
  if (!normalizedPhone) {
    return NextResponse.json(
      { error: 'Please enter a valid phone number.' },
      { status: 400 }
    );
  }

  const otp = typeof body.otp === 'string' ? body.otp : '';
  const result = verifyOtpChallenge(normalizedPhone, otp);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  if (result.isNewUser && result.user.whatsappOptIn) {
    const welcomeText = buildTemplateText('welcome_message', {
      recipientName: result.user.name,
    });
    void sendWhatsAppMessage({
      accountId: result.user.id,
      phone: result.user.phone,
      recipientName: result.user.name,
      body: welcomeText,
      messageType: 'template',
      templateName: 'welcome_message',
      sentByRole: 'system',
    }).catch(() => {});
  }

  const response = NextResponse.json({
    ok: true,
    user: result.user,
    isNewUser: result.isNewUser,
  });
  attachSessionCookie(response, result.user);
  return response;
}
