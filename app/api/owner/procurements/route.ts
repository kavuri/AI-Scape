import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  createProcurementOrder,
  getNurseryContractById,
} from '@/lib/server/ownerStore';
import { buildWaMeLink, sendWhatsAppMessage } from '@/lib/server/whatsapp';
import type { ProcurementLineItem, ProcurementOrder } from '@/lib/types';

export const runtime = 'nodejs';

interface AllocationInput {
  nurseryContractId?: string;
  isSplitFallback?: boolean;
  deadlineDate?: string;
  notes?: string;
  items?: Array<{
    item?: string;
    category?: ProcurementLineItem['category'];
    quantity?: number;
    unitPrice?: number;
    notes?: string;
  }>;
}

interface CreateProcurementBody {
  workOrderId?: string;
  allocations?: AllocationInput[];
  // Also allow flat single-PO payload for convenience
  nurseryContractId?: string;
  isSplitFallback?: boolean;
  deadlineDate?: string;
  notes?: string;
  items?: AllocationInput['items'];
}

const VALID_ITEM_CATEGORIES: ProcurementLineItem['category'][] = [
  'plants',
  'pots',
  'potting_soil',
  'compost',
  'fertilizers',
  'artificial_grass',
];

export async function POST(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CreateProcurementBody;
    const workOrderId = body.workOrderId?.trim() || 'GENERAL';

    const rawAllocations: AllocationInput[] = Array.isArray(body.allocations) && body.allocations.length > 0
      ? body.allocations
      : [
          {
            nurseryContractId: body.nurseryContractId,
            isSplitFallback: body.isSplitFallback,
            deadlineDate: body.deadlineDate,
            notes: body.notes,
            items: body.items,
          },
        ];

    const createdOrders: ProcurementOrder[] = [];

    for (const alloc of rawAllocations.slice(0, 8)) {
      const contractId = alloc.nurseryContractId?.trim() || '';
      const contract = getNurseryContractById(contractId);
      if (!contract) {
        return NextResponse.json(
          { error: 'Selected nursery contract was not found.' },
          { status: 400 }
        );
      }

      const items: ProcurementLineItem[] = (Array.isArray(alloc.items) ? alloc.items : [])
        .filter((i) => i && typeof i.item === 'string' && i.item.trim() && Number(i.quantity) > 0)
        .map((i) => {
          const quantity = Math.max(1, Math.round(Number(i.quantity) || 1));
          const unitPrice = Math.max(0, Math.round(Number(i.unitPrice) || 0));
          return {
            item: i.item!.trim().slice(0, 120),
            category:
              i.category && VALID_ITEM_CATEGORIES.includes(i.category)
                ? i.category
                : 'plants',
            quantity,
            unitPrice,
            totalPrice: quantity * unitPrice,
            ...(i.notes?.trim() ? { notes: i.notes.trim().slice(0, 160) } : {}),
          };
        });

      if (items.length === 0) {
        continue;
      }

      const deadlineDate =
        alloc.deadlineDate && /^\d{4}-\d{2}-\d{2}$/.test(alloc.deadlineDate)
          ? alloc.deadlineDate
          : new Date(Date.now() + 86400000).toISOString().split('T')[0];

      const subtotal = items.reduce((sum, i) => sum + i.totalPrice, 0);
      const netTotal = Math.round(subtotal * (1 - (contract.discountPercent || 0) / 100));
      const poText = [
        `AI Scape Purchase Order (${workOrderId})${alloc.isSplitFallback ? ' [Split Shortfall Order]' : ''}`,
        `Supplier: ${contract.nurseryName}`,
        `Delivery Needed By: ${deadlineDate}`,
        `Terms: ${contract.paymentTerms} (${contract.discountPercent}% contract discount)`,
        'Items:',
        ...items.map((i) => `- ${i.item}: ${i.quantity} × ₹${i.unitPrice} = ₹${i.totalPrice}`),
        `Estimated Net Total: ₹${netTotal.toLocaleString()}`,
        alloc.notes?.trim() ? `Note: ${alloc.notes.trim()}` : null,
      ]
        .filter(Boolean)
        .join('\n');

      const waRecord = await sendWhatsAppMessage({
        accountId: null,
        phone: contract.phone,
        recipientName: contract.contactPerson || contract.nurseryName,
        body: poText,
        messageType: 'text',
        templateName: 'general_update',
        relatedOrderId: workOrderId,
        sentByRole: 'owner',
      });

      const po = createProcurementOrder({
        workOrderId,
        nurseryContractId: contract.id,
        isSplitFallback: Boolean(alloc.isSplitFallback),
        deadlineDate,
        items,
        notes: alloc.notes,
        whatsappStatus:
          waRecord.status === 'sent'
            ? 'sent'
            : waRecord.status === 'sandbox'
              ? 'sandbox'
              : 'failed',
        waMeLink: waRecord.waMeLink || buildWaMeLink(contract.phone, poText),
      });

      if (po) {
        createdOrders.push(po);
      }
    }

    if (createdOrders.length === 0) {
      return NextResponse.json(
        { error: 'Please add at least one material line item with quantity > 0.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ procurements: createdOrders }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to create nursery purchase order.',
      },
      { status: 500 }
    );
  }
}
