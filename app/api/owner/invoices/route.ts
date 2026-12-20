import { NextResponse } from 'next/server';
import {
  isValidCsrfRequest,
  normalizePhoneNumber,
  requireRole,
  validateEmailAddress,
} from '@/lib/server/auth';
import { createMaterialsInvoice } from '@/lib/server/ownerStore';
import {
  buildTemplateText,
  buildWaMeLink,
  sendWhatsAppMessage,
} from '@/lib/server/whatsapp';
import type { MaterialInvoiceCategory } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_CATEGORIES: MaterialInvoiceCategory[] = [
  'plants',
  'pots',
  'potting_soil',
  'compost',
  'fertilizers',
  'artificial_grass',
  'lighting',
  'decor',
  'labor',
];

interface CreateInvoiceBody {
  workOrderId?: string | null;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string | null;
  city?: string;
  dueDate?: string;
  taxPercent?: number;
  deliveryFee?: number;
  notes?: string;
  sendWhatsApp?: boolean;
  items?: Array<{
    description?: string;
    category?: MaterialInvoiceCategory;
    quantity?: number;
    unit?: string;
    unitPrice?: number;
  }>;
}

export async function POST(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CreateInvoiceBody;
    const customerName = body.customerName?.trim() || '';
    if (customerName.length < 2) {
      return NextResponse.json(
        { error: 'Please enter the customer name for this invoice.' },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePhoneNumber(body.customerPhone);
    if (!normalizedPhone) {
      return NextResponse.json(
        { error: 'Please enter a valid customer mobile number.' },
        { status: 400 }
      );
    }

    const customerEmail = body.customerEmail?.trim()
      ? validateEmailAddress(body.customerEmail)
      : null;

    const validItems = (Array.isArray(body.items) ? body.items : [])
      .filter((i) => i && typeof i.description === 'string' && i.description.trim())
      .slice(0, 60)
      .map((i) => ({
        description: i.description!.trim().slice(0, 140),
        category:
          i.category && VALID_CATEGORIES.includes(i.category)
            ? i.category
            : 'plants',
        quantity: Math.max(1, Number(i.quantity) || 1),
        unit: i.unit?.trim().slice(0, 24) || 'unit',
        unitPrice: Math.max(0, Number(i.unitPrice) || 0),
      }));

    if (validItems.length === 0) {
      return NextResponse.json(
        { error: 'Please add at least one line item to the materials invoice.' },
        { status: 400 }
      );
    }

    const subtotal = validItems.reduce(
      (sum, i) => sum + Math.round(i.quantity * i.unitPrice),
      0
    );
    const taxPercent = Math.max(0, Math.min(28, Number(body.taxPercent) || 0));
    const deliveryFee = Math.max(0, Math.round(Number(body.deliveryFee) || 0));
    const estGrandTotal =
      subtotal + Math.round((subtotal * taxPercent) / 100) + deliveryFee;

    let whatsappStatus: 'sent' | 'sandbox' | 'failed' | 'not_sent' | undefined;
    let waMeLink: string | undefined;

    if (body.sendWhatsApp) {
      const msgText = buildTemplateText('invoice_delivery', {
        recipientName: customerName,
        orderId: body.workOrderId || undefined,
        amount: `₹${estGrandTotal.toLocaleString()}`,
        invoiceEmail: customerEmail || undefined,
      });
      const waRecord = await sendWhatsAppMessage({
        accountId: null,
        phone: normalizedPhone,
        recipientName: customerName,
        body: msgText,
        messageType: 'template',
        templateName: 'invoice_delivery',
        relatedOrderId: body.workOrderId || undefined,
        sentByRole: 'owner',
      });
      whatsappStatus =
        waRecord.status === 'sent'
          ? 'sent'
          : waRecord.status === 'sandbox'
            ? 'sandbox'
            : 'failed';
      waMeLink = waRecord.waMeLink || buildWaMeLink(normalizedPhone, msgText);
    }

    const invoice = createMaterialsInvoice({
      workOrderId: body.workOrderId?.trim() || null,
      customerName,
      customerPhone: normalizedPhone,
      customerEmail,
      city: body.city?.trim() || 'Bengaluru, India',
      dueDate:
        body.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)
          ? body.dueDate
          : '',
      taxPercent,
      deliveryFee,
      items: validItems,
      notes: body.notes,
      whatsappStatus,
      waMeLink,
    });

    return NextResponse.json({ invoice }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to create materials invoice.',
      },
      { status: 500 }
    );
  }
}
