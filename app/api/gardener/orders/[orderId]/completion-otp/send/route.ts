import { NextResponse } from 'next/server';
import {
  isValidCsrfRequest,
  normalizePhoneNumber,
  requireRole,
} from '@/lib/server/auth';
import { issueCompletionOtp } from '@/lib/server/gardenerOtp';
import { getAuthorizedGardenerOrder } from '@/lib/server/ownerStore';
import { sendWhatsAppMessage } from '@/lib/server/whatsapp';

import { MIN_COMPLETION_PHOTOS } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(
  req: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const auth = requireRole(req, ['gardener', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const { orderId } = await context.params;
  const orderCheck = getAuthorizedGardenerOrder({
    orderId,
    accountId: auth.user.id,
    isOwner: auth.user.role === 'owner',
  });
  if (!orderCheck.ok) {
    return NextResponse.json({ error: orderCheck.error }, { status: orderCheck.status });
  }

  const { order } = orderCheck;
  if (order.status === 'Completed') {
    return NextResponse.json(
      { error: 'This work order has already been completed and verified.' },
      { status: 400 }
    );
  }

  const photoCount = (order.completionProofs || []).filter(
    (p) => p.mediaType === 'image'
  ).length;
  if (photoCount < MIN_COMPLETION_PHOTOS) {
    return NextResponse.json(
      {
        error: `Please upload at least ${MIN_COMPLETION_PHOTOS} completion photos before requesting the customer OTP (${photoCount}/${MIN_COMPLETION_PHOTOS} uploaded). Video is optional.`,
        photoCount,
        requiredPhotos: MIN_COMPLETION_PHOTOS,
      },
      { status: 400 }
    );
  }

  const issued = issueCompletionOtp({
    orderId: order.orderId,
    customerPhone: order.customerPhone,
  });

  if (!issued.ok) {
    return NextResponse.json({ error: issued.error }, { status: issued.status });
  }

  order.completionOtpSentAt = issued.sentAt;
  order.gardenerProgress = 'awaiting_otp';

  // Send OTP to the customer over WhatsApp (live Cloud API or sandbox log)
  const customerPhone = normalizePhoneNumber(order.customerPhone);
  let whatsappStatus: string = 'skipped';
  if (customerPhone) {
    const waRes = await sendWhatsAppMessage({
      accountId: auth.user.id,
      phone: customerPhone,
      recipientName: order.customerName,
      body: `Hi ${order.customerName}, your AI Scape gardener (${order.assignedGardenerName || auth.user.name}) has finished "${order.optionTitle}" (${order.orderId}). Please inspect the setup and share completion OTP ${issued.otpForDelivery} only when you are satisfied. Valid for 10 minutes.`,
      messageType: 'template',
      templateName: 'site_visit_update',
      relatedOrderId: order.orderId,
      sentByRole: 'system',
    }).catch(() => null);
    whatsappStatus = waRes?.status || 'failed';
  }

  return NextResponse.json({
    sent: true,
    sentAt: issued.sentAt,
    expiresInSeconds: issued.expiresInSeconds,
    whatsappStatus,
    ...(issued.sandboxOtpHint ? { sandboxOtpHint: issued.sandboxOtpHint } : {}),
  });
}
