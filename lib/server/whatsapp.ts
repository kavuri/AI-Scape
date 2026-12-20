import crypto from 'node:crypto';
import type {
  UserRole,
  WhatsAppMessageDirection,
  WhatsAppMessageRecord,
  WhatsAppStatusInfo,
  WhatsAppTemplateType,
} from '@/lib/types';

const MAX_WHATSAPP_LOGS = 200;

interface WhatsAppMemoryState {
  messages: WhatsAppMessageRecord[];
}

const globalForWhatsApp = globalThis as unknown as {
  __aiScapeWhatsAppState?: WhatsAppMemoryState;
};

function getWhatsAppState(): WhatsAppMemoryState {
  if (!globalForWhatsApp.__aiScapeWhatsAppState) {
    globalForWhatsApp.__aiScapeWhatsAppState = { messages: [] };
  }
  return globalForWhatsApp.__aiScapeWhatsAppState;
}

export function getWhatsAppStatusInfo(): WhatsAppStatusInfo {
  const accessToken = Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim());
  const phoneNumberId = Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
  const businessAccountId = Boolean(
    process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim()
  );
  const webhookVerify = Boolean(
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim()
  );
  const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').trim();
  const configured = accessToken && phoneNumberId;

  return {
    configured,
    mode: configured ? 'live' : 'sandbox',
    apiVersion: /^v\d+\.\d+$/.test(apiVersion) ? apiVersion : 'v21.0',
    phoneNumberConfigured: phoneNumberId,
    webhookConfigured: webhookVerify,
    businessAccountConfigured: businessAccountId,
  };
}

export function buildWaMeLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  const encoded = encodeURIComponent(text.slice(0, 1000));
  return `https://wa.me/${digits}?text=${encoded}`;
}

export function buildTemplateText(
  templateName: WhatsAppTemplateType,
  params: {
    recipientName?: string;
    orderId?: string;
    designTitle?: string;
    amount?: string;
    visitDate?: string;
    visitSlot?: string;
    customNote?: string;
    invoiceEmail?: string;
  }
): string {
  const name = params.recipientName || 'there';
  switch (templateName) {
    case 'welcome_message':
      return `Welcome to AI Scape, ${name}! All design updates, booking confirmations, and invoices will be shared right here on WhatsApp.`;
    case 'order_confirmation':
      return `Hi ${name}, your AI Scape work order ${params.orderId || ''} for "${params.designTitle || 'your balcony garden'}" is confirmed${params.amount ? ` (Token paid: ${params.amount})` : ''}.${params.visitDate ? ` Scheduled visit: ${params.visitDate}${params.visitSlot ? `, ${params.visitSlot}` : ''}.` : ''} Reply here anytime for updates.`;
    case 'invoice_delivery':
      return `Hi ${name}, your AI Scape invoice${params.orderId ? ` for ${params.orderId}` : ''}${params.amount ? ` (${params.amount})` : ''} is ready.${params.invoiceEmail ? ` We have also queued a copy for ${params.invoiceEmail}.` : ' Add your email in your AI Scape profile to receive PDF invoices automatically.'}`;
    case 'site_visit_update':
      return `AI Scape visit update for ${name}${params.orderId ? ` (${params.orderId})` : ''}: ${params.customNote || 'Our gardening team is on schedule for your upcoming visit.'}`;
    case 'general_update':
    default:
      return (
        params.customNote?.trim() ||
        `Hi ${name}, here is an update from AI Scape regarding your garden project.`
      );
  }
}

export function recordWhatsAppMessage(
  msg: Omit<WhatsAppMessageRecord, 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: string;
  }
): WhatsAppMessageRecord {
  const record: WhatsAppMessageRecord = {
    ...msg,
    id: msg.id || `wa_${crypto.randomBytes(8).toString('hex')}`,
    createdAt: msg.createdAt || new Date().toISOString(),
  };

  const state = getWhatsAppState();
  state.messages.unshift(record);
  if (state.messages.length > MAX_WHATSAPP_LOGS) {
    state.messages.length = MAX_WHATSAPP_LOGS;
  }
  return record;
}

export function listWhatsAppMessagesForUser(params: {
  role: UserRole;
  phone: string;
  limit?: number;
}): WhatsAppMessageRecord[] {
  const maxItems = Math.min(100, Math.max(1, params.limit ?? 50));
  const all = getWhatsAppState().messages;
  if (params.role === 'owner') {
    return all.slice(0, maxItems);
  }
  if (params.role === 'gardener') {
    // Gardener sees messages related to their own phone or work order dispatch updates
    return all
      .filter(
        (m) =>
          m.phone === params.phone ||
          m.templateName === 'site_visit_update' ||
          m.templateName === 'order_confirmation' ||
          Boolean(m.relatedOrderId)
      )
      .slice(0, maxItems);
  }
  // Customer sees strictly their own phone conversation
  return all.filter((m) => m.phone === params.phone).slice(0, maxItems);
}

export async function sendWhatsAppMessage(params: {
  accountId: string | null;
  phone: string;
  recipientName: string;
  body: string;
  messageType?: 'text' | 'template';
  templateName?: WhatsAppTemplateType;
  relatedOrderId?: string;
  sentByRole: UserRole | 'system' | 'customer';
}): Promise<WhatsAppMessageRecord> {
  const statusInfo = getWhatsAppStatusInfo();
  const safeBody = params.body.trim().slice(0, 2000);
  const waMeLink = buildWaMeLink(params.phone, safeBody);
  const recipientDigits = params.phone.replace(/\D/g, '');

  if (!statusInfo.configured) {
    return recordWhatsAppMessage({
      accountId: params.accountId,
      phone: params.phone,
      recipientName: params.recipientName,
      direction: 'outbound',
      messageType: params.messageType || 'text',
      templateName: params.templateName,
      body: safeBody,
      status: 'sandbox',
      mode: 'sandbox',
      waMeLink,
      relatedOrderId: params.relatedOrderId,
      sentByRole: params.sentByRole,
    });
  }

  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  const endpoint = `https://graph.facebook.com/${statusInfo.apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: safeBody,
        },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return recordWhatsAppMessage({
        accountId: params.accountId,
        phone: params.phone,
        recipientName: params.recipientName,
        direction: 'outbound',
        messageType: params.messageType || 'text',
        templateName: params.templateName,
        body: safeBody,
        status: 'failed',
        mode: 'live',
        error:
          data.error?.message?.slice(0, 240) ||
          `Meta WhatsApp API returned HTTP ${res.status}.`,
        waMeLink,
        relatedOrderId: params.relatedOrderId,
        sentByRole: params.sentByRole,
      });
    }

    return recordWhatsAppMessage({
      accountId: params.accountId,
      phone: params.phone,
      recipientName: params.recipientName,
      direction: 'outbound',
      messageType: params.messageType || 'text',
      templateName: params.templateName,
      body: safeBody,
      status: 'sent',
      mode: 'live',
      externalMessageId: data.messages?.[0]?.id,
      waMeLink,
      relatedOrderId: params.relatedOrderId,
      sentByRole: params.sentByRole,
    });
  } catch (err) {
    return recordWhatsAppMessage({
      accountId: params.accountId,
      phone: params.phone,
      recipientName: params.recipientName,
      direction: 'outbound',
      messageType: params.messageType || 'text',
      templateName: params.templateName,
      body: safeBody,
      status: 'failed',
      mode: 'live',
      error:
        err instanceof Error
          ? err.message.slice(0, 240)
          : 'Network error contacting Meta WhatsApp API.',
      waMeLink,
      relatedOrderId: params.relatedOrderId,
      sentByRole: params.sentByRole,
    });
  }
}

export function verifyWebhookVerifyToken(token: string | null): boolean {
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!expected || !token) return false;
  const bufA = Buffer.from(token, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyMetaWebhookSignature(
  rawBody: string,
  signatureHeader: string | null
): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  // If WHATSAPP_APP_SECRET is not configured in dev sandbox, skip HMAC check only when webhook token isn't in strict live mode
  if (!appSecret) {
    return !getWhatsAppStatusInfo().configured;
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const provided = signatureHeader.slice('sha256='.length);
  const expected = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody, 'utf8')
    .digest('hex');
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function recordInboundWhatsAppMessage(params: {
  phone: string;
  senderName: string;
  body: string;
  externalMessageId?: string;
}): WhatsAppMessageRecord {
  const direction: WhatsAppMessageDirection = 'inbound';
  return recordWhatsAppMessage({
    accountId: null,
    phone: params.phone.startsWith('+') ? params.phone : `+${params.phone}`,
    recipientName: params.senderName || params.phone,
    direction,
    messageType: 'text',
    body: params.body.slice(0, 2000),
    status: 'delivered',
    mode: 'live',
    externalMessageId: params.externalMessageId,
    sentByRole: 'customer',
  });
}
