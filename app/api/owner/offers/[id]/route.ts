import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  deleteMarketingOffer,
  getOfferStatsForOwner,
  updateMarketingOffer,
} from '@/lib/server/offersStore';
import type { MarketingOfferType } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_OFFER_TYPES: MarketingOfferType[] = [
  'first_n_free_design',
  'free_design_and_setup',
  'free_plants_bonus',
  'discount_percent',
  'discount_flat',
  'launch_offer',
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
  if (!id) {
    return NextResponse.json({ error: 'Missing offer ID.' }, { status: 400 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const patch: Parameters<typeof updateMarketingOffer>[1] = {};

    if (typeof body.title === 'string') patch.title = body.title;
    if (typeof body.description === 'string') patch.description = body.description;
    if (typeof body.code === 'string') patch.code = body.code;
    if (typeof body.type === 'string' && VALID_OFFER_TYPES.includes(body.type as MarketingOfferType)) {
      patch.type = body.type as MarketingOfferType;
    }
    if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
    if (typeof body.autoApply === 'boolean') patch.autoApply = body.autoApply;
    if (typeof body.newCustomersOnly === 'boolean') patch.newCustomersOnly = body.newCustomersOnly;
    if (typeof body.waiveDesignPassFee === 'boolean') patch.waiveDesignPassFee = body.waiveDesignPassFee;
    if (typeof body.waiveSetupFee === 'boolean') patch.waiveSetupFee = body.waiveSetupFee;
    if (body.freePlantsBonusCount !== undefined) patch.freePlantsBonusCount = Number(body.freePlantsBonusCount);
    if (typeof body.freePlantsBonusLabel === 'string') patch.freePlantsBonusLabel = body.freePlantsBonusLabel;
    if (body.discountPercent !== undefined) patch.discountPercent = Number(body.discountPercent);
    if (body.discountFlatAmount !== undefined) patch.discountFlatAmount = Number(body.discountFlatAmount);
    if (body.minOrderValue !== undefined) patch.minOrderValue = Number(body.minOrderValue);
    if (body.maxDiscountAmount !== undefined) patch.maxDiscountAmount = Number(body.maxDiscountAmount);
    if (body.maxTotalRedemptions !== undefined) patch.maxTotalRedemptions = Number(body.maxTotalRedemptions);
    if (typeof body.validFrom === 'string') patch.validFrom = body.validFrom;
    if (typeof body.validUntil === 'string') patch.validUntil = body.validUntil;
    if (typeof body.badgeLabel === 'string') patch.badgeLabel = body.badgeLabel;

    const result = updateMarketingOffer(id, patch);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({
      offer: result.offer,
      stats: getOfferStatsForOwner(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to update offer.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Missing offer ID.' }, { status: 400 });
  }

  const deleted = deleteMarketingOffer(id);
  if (!deleted) {
    return NextResponse.json({ error: 'Offer not found.' }, { status: 404 });
  }

  return NextResponse.json({ deleted: true, stats: getOfferStatsForOwner() });
}
