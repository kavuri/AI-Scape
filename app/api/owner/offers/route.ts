import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  createMarketingOffer,
  getOfferStatsForOwner,
  listAllOffersForOwner,
  listOfferRedemptionsForOwner,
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

export async function GET(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  return NextResponse.json({
    offers: listAllOffersForOwner(),
    redemptions: listOfferRedemptionsForOwner(),
    stats: getOfferStatsForOwner(),
  });
}

export async function POST(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const rawType = typeof body.type === 'string' ? body.type : 'launch_offer';
    const type: MarketingOfferType = VALID_OFFER_TYPES.includes(rawType as MarketingOfferType)
      ? (rawType as MarketingOfferType)
      : 'launch_offer';

    const result = createMarketingOffer({
      title: typeof body.title === 'string' ? body.title : '',
      description: typeof body.description === 'string' ? body.description : '',
      code: typeof body.code === 'string' ? body.code : '',
      type,
      enabled: body.enabled !== false,
      autoApply: Boolean(body.autoApply),
      newCustomersOnly: Boolean(body.newCustomersOnly),
      waiveDesignPassFee: Boolean(body.waiveDesignPassFee),
      waiveSetupFee: Boolean(body.waiveSetupFee),
      freePlantsBonusCount:
        body.freePlantsBonusCount !== undefined ? Number(body.freePlantsBonusCount) : undefined,
      freePlantsBonusLabel:
        typeof body.freePlantsBonusLabel === 'string' ? body.freePlantsBonusLabel : undefined,
      discountPercent:
        body.discountPercent !== undefined ? Number(body.discountPercent) : undefined,
      discountFlatAmount:
        body.discountFlatAmount !== undefined ? Number(body.discountFlatAmount) : undefined,
      minOrderValue:
        body.minOrderValue !== undefined ? Number(body.minOrderValue) : undefined,
      maxDiscountAmount:
        body.maxDiscountAmount !== undefined ? Number(body.maxDiscountAmount) : undefined,
      maxTotalRedemptions: Number(body.maxTotalRedemptions) || 200,
      validFrom: typeof body.validFrom === 'string' ? body.validFrom : undefined,
      validUntil: typeof body.validUntil === 'string' ? body.validUntil : undefined,
      badgeLabel: typeof body.badgeLabel === 'string' ? body.badgeLabel : undefined,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json(
      {
        offer: result.offer,
        stats: getOfferStatsForOwner(),
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to create offer.' },
      { status: 500 }
    );
  }
}
