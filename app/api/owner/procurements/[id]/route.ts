import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { updateProcurementStatus } from '@/lib/server/ownerStore';
import type { ProcurementOrder } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_STATUSES: ProcurementOrder['status'][] = [
  'draft',
  'sent',
  'confirmed',
  'delivered',
  'cancelled',
];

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
  try {
    const body = (await req.json()) as { status?: ProcurementOrder['status'] };
    if (!body.status || !VALID_STATUSES.includes(body.status)) {
      return NextResponse.json(
        { error: 'Invalid procurement order status.' },
        { status: 400 }
      );
    }

    const updated = updateProcurementStatus(id, body.status);
    if (!updated) {
      return NextResponse.json(
        { error: 'Procurement order not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ procurement: updated }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to update procurement status.',
      },
      { status: 500 }
    );
  }
}
