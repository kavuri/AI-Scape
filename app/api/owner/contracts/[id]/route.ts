import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { getNurseryContractById, updateNurseryContract } from '@/lib/server/ownerStore';
import type { NurseryCatalogItem } from '@/lib/types';

export const runtime = 'nodejs';

interface PatchContractBody {
  status?: 'active' | 'pending' | 'expired';
  paymentTerms?: string;
  discountPercent?: number;
  notes?: string;
  catalog?: NurseryCatalogItem[];
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const { id } = await context.params;
  if (!getNurseryContractById(id)) {
    return NextResponse.json({ error: 'Nursery contract not found.' }, { status: 404 });
  }

  try {
    const body = (await req.json()) as PatchContractBody;
    const status =
      body.status === 'active' || body.status === 'pending' || body.status === 'expired'
        ? body.status
        : undefined;

    const updated = updateNurseryContract(id, {
      status,
      ...(typeof body.paymentTerms === 'string'
        ? { paymentTerms: body.paymentTerms.trim().slice(0, 80) }
        : {}),
      ...(body.discountPercent !== undefined
        ? { discountPercent: Math.max(0, Math.min(60, Number(body.discountPercent) || 0)) }
        : {}),
      ...(typeof body.notes === 'string' ? { notes: body.notes.trim().slice(0, 400) } : {}),
      ...(Array.isArray(body.catalog)
        ? {
            catalog: body.catalog.slice(0, 60).map((item) => ({
              id: String(item.id || ''),
              name: String(item.name || '').trim().slice(0, 120),
              category: item.category,
              unit: String(item.unit || 'unit').trim().slice(0, 24),
              agreedUnitPrice: Math.max(0, Math.round(Number(item.agreedUnitPrice) || 0)),
              availableQty: Math.max(0, Math.round(Number(item.availableQty) || 0)),
              stockStatus:
                item.stockStatus === 'in_stock' ||
                item.stockStatus === 'low_stock' ||
                item.stockStatus === 'out_of_stock'
                  ? item.stockStatus
                  : 'in_stock',
            })),
          }
        : {}),
    });

    return NextResponse.json({ contract: updated }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to update nursery contract.',
      },
      { status: 500 }
    );
  }
}
