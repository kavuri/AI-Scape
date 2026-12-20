import { NextResponse } from 'next/server';
import {
  recordInboundWhatsAppMessage,
  verifyMetaWebhookSignature,
  verifyWebhookVerifyToken,
} from '@/lib/server/whatsapp';

export const runtime = 'nodejs';

// Meta WhatsApp Cloud API Webhook Verification Challenge
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');

  if (mode === 'subscribe' && verifyWebhookVerifyToken(token) && challenge) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  return NextResponse.json(
    { error: 'Invalid webhook verification challenge.' },
    { status: 403 }
  );
}

interface MetaWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{
          wa_id?: string;
          profile?: { name?: string };
        }>;
        messages?: Array<{
          id?: string;
          from?: string;
          type?: string;
          text?: { body?: string };
        }>;
      };
    }>;
  }>;
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-hub-signature-256');

  if (!verifyMetaWebhookSignature(rawBody, signature)) {
    return NextResponse.json(
      { error: 'Invalid webhook signature.' },
      { status: 401 }
    );
  }

  let payload: MetaWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as MetaWebhookPayload;
  } catch {
    return NextResponse.json(
      { error: 'Invalid webhook JSON.' },
      { status: 400 }
    );
  }

  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value;
      const contactsByWaId = new Map<string, string>();
      for (const contact of value?.contacts || []) {
        if (contact.wa_id && contact.profile?.name) {
          contactsByWaId.set(contact.wa_id, contact.profile.name);
        }
      }
      for (const msg of value?.messages || []) {
        if (msg.from && msg.text?.body) {
          recordInboundWhatsAppMessage({
            phone: msg.from,
            senderName: contactsByWaId.get(msg.from) || msg.from,
            body: msg.text.body,
            externalMessageId: msg.id,
          });
        }
      }
    }
  }

  return NextResponse.json({ received: true }, { status: 200 });
}
