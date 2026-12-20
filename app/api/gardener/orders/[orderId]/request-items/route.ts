import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { addGardenerSpecialItemRequest } from '@/lib/server/ownerStore';
import type { GardenerSpecialItemRequest } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_CATEGORIES: Array<GardenerSpecialItemRequest['category']> = [
  'plants',
  'pots',
  'potting_soil',
  'compost',
  'fertilizers',
  'artificial_grass',
  'decor',
  'lighting',
];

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
  if (!orderId) {
    return NextResponse.json({ error: 'Missing orderId.' }, { status: 400 });
  }

  try {
    const body = (await req.json()) as {
      item?: string;
      category?: string;
      quantity?: number;
      reason?: string;
      urgency?: 'normal' | 'urgent';
    };

    const category = VALID_CATEGORIES.includes(
      body.category as GardenerSpecialItemRequest['category']
    )
      ? (body.category as GardenerSpecialItemRequest['category'])
      : 'plants';

    const res = addGardenerSpecialItemRequest({
      orderId,
      accountId: auth.user.id,
      isOwner: auth.user.role === 'owner',
      item: typeof body.item === 'string' ? body.item : '',
      category,
      quantity: Number(body.quantity) || 1,
      reason: typeof body.reason === 'string' ? body.reason : '',
      urgency: body.urgency === 'urgent' ? 'urgent' : 'normal',
      requestedByName: auth.user.name,
    });

    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    return NextResponse.json({ request: res.request, order: res.order }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to submit procurement request.' },
      { status: 500 }
    );
  }
}
