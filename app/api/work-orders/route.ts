import { NextResponse } from 'next/server';
import { getAuthenticatedUser, normalizePhoneNumber } from '@/lib/server/auth';
import { ingestCustomerWorkOrderForOwner } from '@/lib/server/ownerStore';
import { buildTemplateText, sendWhatsAppMessage } from '@/lib/server/whatsapp';
import type { CostLineItem, DispatchedWorkOrder } from '@/lib/types';

export const runtime = 'nodejs';

interface WorkOrderPayload {
  city: string;
  optionTitle: string;
  styleLabel: string;
  afterImageUrl?: string;
  beforeImageUrl?: string;
  gardenerPartner: string;
  customerName: string;
  customerPhone: string;
  siteAddress: string;
  preferredDate: string;
  preferredSlot: string;
  specialNotes?: string;
  paymentMethod: 'UPI' | 'Card' | 'NetBanking';
  currencyCode: string;
  currencySymbol: string;
  items: CostLineItem[];
  tokenPaid: number;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as WorkOrderPayload;

    if (!body.customerName?.trim() || !body.customerPhone?.trim() || !body.siteAddress?.trim()) {
      return NextResponse.json(
        { error: 'Please enter your name, phone number, and installation address.' },
        { status: 400 }
      );
    }

    const sanitizedItems: CostLineItem[] = (Array.isArray(body.items) ? body.items : [])
      .filter((item) => item && item.quantity > 0)
      .map((item) => {
        const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
        const unit = Math.max(0, Math.round(Number(item.unitPrice) || 0));
        return {
          ...item,
          quantity: qty,
          unitPrice: unit,
          totalPrice: qty * unit,
        };
      });

    if (sanitizedItems.length === 0) {
      return NextResponse.json(
        { error: 'Please include at least one plant, planter, or setup item in the work order.' },
        { status: 400 }
      );
    }

    const totalAmount = sanitizedItems.reduce((sum, r) => sum + r.totalPrice, 0);
    const tokenPaid = Math.max(
      1,
      Math.min(totalAmount, Math.round(Number(body.tokenPaid) || Math.round(totalAmount * 0.15)))
    );
    const balanceOnCompletion = Math.max(0, totalAmount - tokenPaid);

    const suffix = Math.floor(1000 + Math.random() * 9000);
    const orderId = `WO-${new Date().getFullYear()}-${suffix}`;

    const workOrder: DispatchedWorkOrder = {
      orderId,
      status: 'Token Paid — Dispatched to Gardener',
      createdAt: new Date().toISOString(),
      city: body.city || 'Local City',
      optionTitle: body.optionTitle || 'Custom Landscape Setup',
      styleLabel: body.styleLabel || 'Custom Scape',
      afterImageUrl: body.afterImageUrl,
      beforeImageUrl: body.beforeImageUrl,
      gardenerPartner:
        body.gardenerPartner?.trim() ||
        `AI Scape Certified Gardening Partner (${body.city || 'Local'})`,
      customerName: body.customerName.trim(),
      customerPhone: body.customerPhone.trim(),
      siteAddress: body.siteAddress.trim(),
      preferredDate: body.preferredDate || 'Next Available Day',
      preferredSlot: body.preferredSlot || 'Morning (9:00 AM – 12:00 PM)',
      specialNotes: body.specialNotes?.trim() || undefined,
      paymentMethod: body.paymentMethod || 'UPI',
      currencyCode: body.currencyCode || 'INR',
      currencySymbol: body.currencySymbol || '₹',
      items: sanitizedItems,
      totalAmount,
      tokenPaid,
      balanceOnCompletion,
    };

    // Dispatch order confirmation via WhatsApp API (live Cloud API or sandbox log)
    const authedUser = getAuthenticatedUser(req);

    // Push immediately into the Owner Operations Inbox & unread notifications
    ingestCustomerWorkOrderForOwner(workOrder, authedUser?.email ?? null);

    const normalizedCustomerPhone =
      normalizePhoneNumber(workOrder.customerPhone) || authedUser?.phone || null;

    let whatsappNotification = null;
    if (normalizedCustomerPhone) {
      const confirmationText = buildTemplateText('order_confirmation', {
        recipientName: workOrder.customerName,
        orderId: workOrder.orderId,
        designTitle: workOrder.optionTitle,
        amount: `${workOrder.currencySymbol}${workOrder.tokenPaid.toLocaleString()}`,
        visitDate: workOrder.preferredDate,
        visitSlot: workOrder.preferredSlot,
      });

      whatsappNotification = await sendWhatsAppMessage({
        accountId: authedUser?.id ?? null,
        phone: normalizedCustomerPhone,
        recipientName: workOrder.customerName,
        body: confirmationText,
        messageType: 'template',
        templateName: 'order_confirmation',
        relatedOrderId: workOrder.orderId,
        sentByRole: 'system',
      }).catch(() => null);
    }

    return NextResponse.json(
      { workOrder, whatsappNotification },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to dispatch gardening work order.',
      },
      { status: 500 }
    );
  }
}
