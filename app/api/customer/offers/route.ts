import { NextResponse } from 'next/server';
import { getAuthenticatedUser, isValidCsrfRequest } from '@/lib/server/auth';
import {
  evaluateOfferEligibility,
  listPublicActiveOffers,
} from '@/lib/server/offersStore';
import type { CostLineItem } from '@/lib/types';

export const runtime = 'nodejs';

export async function GET() {
  const offers = listPublicActiveOffers();
  return NextResponse.json({ offers });
}

interface EvaluateOfferBody {
  context?: 'design_pass' | 'order';
  offerCode?: string | null;
  phone?: string | null;
  address?: string | null;
  items?: CostLineItem[];
  orderSubtotal?: number;
  currencyCode?: string;
}

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as EvaluateOfferBody;
    const authedUser = getAuthenticatedUser(req);
    const context = body.context === 'design_pass' ? 'design_pass' : 'order';

    // Recompute subtotal strictly from sanitized items when provided
    let subtotal = Math.max(0, Math.round(Number(body.orderSubtotal) || 0));
    const safeItems: CostLineItem[] = Array.isArray(body.items)
      ? body.items
          .filter((i) => i && Number(i.quantity) > 0)
          .map((i) => {
            const qty = Math.max(1, Math.round(Number(i.quantity) || 1));
            const unit = Math.max(0, Math.round(Number(i.unitPrice) || 0));
            return { ...i, quantity: qty, unitPrice: unit, totalPrice: qty * unit };
          })
      : [];

    if (safeItems.length > 0) {
      subtotal = safeItems.reduce((sum, i) => sum + i.totalPrice, 0);
    }

    const result = evaluateOfferEligibility({
      context,
      offerCode: body.offerCode,
      phone: body.phone?.trim() || authedUser?.phone || null,
      address: body.address?.trim() || null,
      orderSubtotal: subtotal,
      items: safeItems,
      currencyCode: body.currencyCode || 'INR',
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to evaluate offer.' },
      { status: 500 }
    );
  }
}
