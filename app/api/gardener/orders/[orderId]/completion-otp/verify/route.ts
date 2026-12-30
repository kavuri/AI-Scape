import { NextResponse } from 'next/server';
import {
  isValidCsrfRequest,
  normalizePhoneNumber,
  requireRole,
} from '@/lib/server/auth';
import { verifyCompletionOtp } from '@/lib/server/gardenerOtp';
import {
  getAuthorizedGardenerOrder,
  markOrderCompletedViaOtp,
} from '@/lib/server/ownerStore';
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
    return NextResponse.json({ order, alreadyCompleted: true });
  }

  const photoCount = (order.completionProofs || []).filter(
    (p) => p.mediaType === 'image'
  ).length;
  if (photoCount < MIN_COMPLETION_PHOTOS) {
    return NextResponse.json(
      {
        error: `At least ${MIN_COMPLETION_PHOTOS} completion photos are required before verifying the OTP to complete this job (${photoCount}/${MIN_COMPLETION_PHOTOS} uploaded). Video is optional.`,
        photoCount,
        requiredPhotos: MIN_COMPLETION_PHOTOS,
      },
      { status: 400 }
    );
  }

  try {
    const body = (await req.json()) as {
      otp?: string;
      handoverCareNotes?: string;
    };

    const verified = verifyCompletionOtp({
      orderId: order.orderId,
      otp: typeof body.otp === 'string' ? body.otp : '',
    });

    if (!verified.ok) {
      return NextResponse.json({ error: verified.error }, { status: verified.status });
    }

    const completedOrder = markOrderCompletedViaOtp({
      orderId: order.orderId,
      verifiedAt: verified.verifiedAt,
      handoverCareNotes:
        typeof body.handoverCareNotes === 'string'
          ? body.handoverCareNotes
          : order.handoverCareNotes,
    });

    if (!completedOrder) {
      return NextResponse.json({ error: 'Order could not be finalized.' }, { status: 500 });
    }

    // Send completion & care handover confirmation to customer via WhatsApp
    const customerPhone = normalizePhoneNumber(completedOrder.customerPhone);
    if (customerPhone) {
      await sendWhatsAppMessage({
        accountId: auth.user.id,
        phone: customerPhone,
        recipientName: completedOrder.customerName,
        body: `Thank you ${completedOrder.customerName}! Work order ${completedOrder.orderId} ("${completedOrder.optionTitle}") is now marked COMPLETED & OTP-verified.${completedOrder.handoverCareNotes ? `\nCare Tips: ${completedOrder.handoverCareNotes}` : ''}\nPlease leave a quick rating in your AI Scape app.`,
        messageType: 'template',
        templateName: 'general_update',
        relatedOrderId: completedOrder.orderId,
        sentByRole: 'system',
      }).catch(() => {});
    }

    return NextResponse.json({
      completed: true,
      verifiedAt: verified.verifiedAt,
      order: completedOrder,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to verify completion OTP.' },
      { status: 500 }
    );
  }
}
