import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  assignGardenerAndCreateCallSheet,
  getGardenerById,
  getOwnerWorkOrderById,
} from '@/lib/server/ownerStore';
import { buildWaMeLink, sendWhatsAppMessage } from '@/lib/server/whatsapp';

export const runtime = 'nodejs';

interface AssignOrderBody {
  orderId?: string;
  gardenerId?: string;
  deadlineDate?: string;
  visitSlot?: string;
  supervisorNotes?: string;
  checklist?: string[];
  estimatedPayout?: number;
}

export async function POST(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as AssignOrderBody;
    const orderId = body.orderId?.trim() || '';
    const gardenerId = body.gardenerId?.trim() || '';

    const order = getOwnerWorkOrderById(orderId);
    if (!order) {
      return NextResponse.json({ error: 'Work order not found.' }, { status: 404 });
    }
    const gardener = getGardenerById(gardenerId);
    if (!gardener) {
      return NextResponse.json({ error: 'Gardener not found.' }, { status: 404 });
    }

    const deadlineDate =
      body.deadlineDate && /^\d{4}-\d{2}-\d{2}$/.test(body.deadlineDate)
        ? body.deadlineDate
        : order.deadlineDate;
    const visitSlot = body.visitSlot?.trim().slice(0, 80) || order.preferredSlot;
    const supervisorNotes = body.supervisorNotes?.trim().slice(0, 500) || '';
    const checklist = Array.isArray(body.checklist)
      ? body.checklist.map((c) => String(c).trim().slice(0, 200)).filter(Boolean).slice(0, 12)
      : [];
    const estimatedPayout = Math.max(0, Math.round(Number(body.estimatedPayout) || 0));

    const callSheetText = [
      `AI Scape Job Call Sheet — ${order.orderId}`,
      `Assigned to: ${gardener.name}`,
      `Project: ${order.optionTitle} (${order.scale.toUpperCase()} scale)`,
      `Customer: ${order.customerName} (${order.customerPhone})`,
      `Address: ${order.siteAddress}`,
      `Deadline / Visit: ${deadlineDate} · ${visitSlot}`,
      estimatedPayout > 0 ? `Estimated Payout: ₹${estimatedPayout.toLocaleString()}` : null,
      checklist.length > 0 ? `Checklist:\n${checklist.map((c) => `- ${c}`).join('\n')}` : null,
      supervisorNotes ? `Supervisor Note: ${supervisorNotes}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const waRecord = await sendWhatsAppMessage({
      accountId: gardener.accountId,
      phone: gardener.phone,
      recipientName: gardener.name,
      body: callSheetText,
      messageType: 'template',
      templateName: 'site_visit_update',
      relatedOrderId: order.orderId,
      sentByRole: 'owner',
    });

    const result = assignGardenerAndCreateCallSheet({
      orderId,
      gardenerId,
      deadlineDate,
      visitSlot,
      supervisorNotes,
      checklist,
      estimatedPayout,
      whatsappStatus:
        waRecord.status === 'sent'
          ? 'sent'
          : waRecord.status === 'sandbox'
            ? 'sandbox'
            : 'failed',
      waMeLink: waRecord.waMeLink || buildWaMeLink(gardener.phone, callSheetText),
    });

    if (!result) {
      return NextResponse.json(
        { error: 'Unable to assign gardener to this work order.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        order: result.order,
        callSheet: result.callSheet,
        whatsapp: waRecord,
      },
      { status: 200 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to send call sheet.',
      },
      { status: 500 }
    );
  }
}
