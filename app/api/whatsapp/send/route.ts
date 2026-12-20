import { NextResponse } from 'next/server';
import {
  isValidCsrfRequest,
  normalizePhoneNumber,
  requireAuth,
} from '@/lib/server/auth';
import {
  buildTemplateText,
  getWhatsAppStatusInfo,
  sendWhatsAppMessage,
} from '@/lib/server/whatsapp';
import type { WhatsAppTemplateType } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_TEMPLATES: WhatsAppTemplateType[] = [
  'general_update',
  'order_confirmation',
  'invoice_delivery',
  'site_visit_update',
  'welcome_message',
];

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json(
      { error: 'Forbidden cross-origin request.' },
      { status: 403 }
    );
  }

  const authResult = requireAuth(req);
  if ('errorResponse' in authResult) return authResult.errorResponse;
  const { user } = authResult;

  let body: {
    phone?: unknown;
    recipientName?: unknown;
    message?: unknown;
    templateName?: unknown;
    orderId?: unknown;
    designTitle?: unknown;
    amount?: unknown;
    visitDate?: unknown;
    visitSlot?: unknown;
    invoiceEmail?: unknown;
  } = {};

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: 'Invalid request payload.' },
      { status: 400 }
    );
  }

  const requestedPhone =
    body.phone !== undefined ? normalizePhoneNumber(body.phone) : user.phone;

  if (!requestedPhone) {
    return NextResponse.json(
      { error: 'Please enter a valid recipient phone number with country code.' },
      { status: 400 }
    );
  }

  // Customers may only send WhatsApp notifications to their own verified phone number
  if (user.role === 'customer' && requestedPhone !== user.phone) {
    return NextResponse.json(
      { error: 'Customers can only send WhatsApp updates to their own phone number.' },
      { status: 403 }
    );
  }

  const rawTemplate =
    typeof body.templateName === 'string' ? body.templateName : '';
  const templateName = (VALID_TEMPLATES as string[]).includes(rawTemplate)
    ? (rawTemplate as WhatsAppTemplateType)
    : undefined;

  const recipientName =
    typeof body.recipientName === 'string' && body.recipientName.trim()
      ? body.recipientName.trim().slice(0, 120)
      : requestedPhone === user.phone
        ? user.name
        : 'Valued Customer';

  const customNote =
    typeof body.message === 'string' ? body.message.trim().slice(0, 1600) : '';

  const textBody = templateName
    ? buildTemplateText(templateName, {
        recipientName,
        orderId: typeof body.orderId === 'string' ? body.orderId.slice(0, 80) : undefined,
        designTitle:
          typeof body.designTitle === 'string'
            ? body.designTitle.slice(0, 160)
            : undefined,
        amount: typeof body.amount === 'string' ? body.amount.slice(0, 40) : undefined,
        visitDate:
          typeof body.visitDate === 'string' ? body.visitDate.slice(0, 40) : undefined,
        visitSlot:
          typeof body.visitSlot === 'string' ? body.visitSlot.slice(0, 60) : undefined,
        invoiceEmail:
          typeof body.invoiceEmail === 'string'
            ? body.invoiceEmail.slice(0, 160)
            : user.email || undefined,
        customNote,
      })
    : customNote;

  if (!textBody) {
    return NextResponse.json(
      { error: 'Please enter a message or choose a WhatsApp template.' },
      { status: 400 }
    );
  }

  const record = await sendWhatsAppMessage({
    accountId: user.id,
    phone: requestedPhone,
    recipientName,
    body: textBody,
    messageType: templateName ? 'template' : 'text',
    templateName,
    relatedOrderId:
      typeof body.orderId === 'string' && body.orderId.trim()
        ? body.orderId.trim().slice(0, 80)
        : undefined,
    sentByRole: user.role,
  });

  return NextResponse.json({
    ok: record.status !== 'failed',
    message: record,
    status: getWhatsAppStatusInfo(),
  });
}
