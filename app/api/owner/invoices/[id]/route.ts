import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { updateMaterialsInvoiceStatus } from '@/lib/server/ownerStore';
import type { MaterialsInvoice } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_STATUSES: MaterialsInvoice['status'][] = ['draft', 'sent', 'paid'];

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
    const body = (await req.json()) as { status?: MaterialsInvoice['status'] };
    if (!body.status || !VALID_STATUSES.includes(body.status)) {
      return NextResponse.json(
        { error: 'Invalid invoice status.' },
        { status: 400 }
      );
    }

    const updated = updateMaterialsInvoiceStatus(id, body.status);
    if (!updated) {
      return NextResponse.json(
        { error: 'Materials invoice not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ invoice: updated }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to update invoice status.',
      },
      { status: 500 }
    );
  }
}
