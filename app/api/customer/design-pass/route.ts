import { NextResponse } from 'next/server';
import { getAuthenticatedUser, isValidCsrfRequest } from '@/lib/server/auth';
import {
  consumeModificationOnPass,
  listDesignPassesForOwner,
  purchaseDesignPass,
  upgradeDesignPassModifications,
} from '@/lib/server/customerStore';
import { PRICING_POLICY } from '@/lib/pricingPolicy';

export const runtime = 'nodejs';

function resolveOwnerKey(req: Request, fallbackVisitorId?: string | null): string | null {
  const user = getAuthenticatedUser(req);
  if (user?.id) return user.id;
  if (fallbackVisitorId && /^[a-zA-Z0-9_-]{6,80}$/.test(fallbackVisitorId)) {
    return fallbackVisitorId;
  }
  return null;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const visitorId = url.searchParams.get('visitorId');
  const ownerKey = resolveOwnerKey(req, visitorId);

  if (!ownerKey) {
    return NextResponse.json({
      policy: PRICING_POLICY,
      passes: [],
    });
  }

  const passes = listDesignPassesForOwner(ownerKey);
  return NextResponse.json({
    policy: PRICING_POLICY,
    passes,
  });
}

interface DesignPassActionBody {
  action?: 'purchase' | 'consume_modification' | 'upgrade_modifications';
  visitorId?: string;
  photoKey?: string;
  photoLabel?: string;
  passId?: string;
  pack?: 'single' | 'unlimited';
  currencyCode?: string;
  currencySymbol?: string;
  paymentMethod?: 'UPI' | 'Card' | 'NetBanking';
  offerCode?: string | null;
  claimFreeOffer?: boolean;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  customerName?: string | null;
}

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as DesignPassActionBody;
    const authedUser = getAuthenticatedUser(req);
    const ownerKey = resolveOwnerKey(req, body.visitorId);
    if (!ownerKey) {
      return NextResponse.json(
        { error: 'Please sign in or wait for your session to initialize.' },
        { status: 401 }
      );
    }

    if (body.action === 'purchase') {
      const photoKey = body.photoKey?.trim() || '';
      if (!photoKey) {
        return NextResponse.json(
          { error: 'Please upload or capture a photo first before unlocking a Design Pass.' },
          { status: 400 }
        );
      }

      let waivedByOffer: { offerId: string; offerCode: string; offerTitle: string } | null = null;
      let offerDiscount = 0;

      if (body.claimFreeOffer || body.offerCode) {
        const phoneToCheck = body.phone?.trim() || authedUser?.phone || null;
        const addressToCheck = body.address?.trim() || null;
        const { evaluateOfferEligibility, recordOfferRedemption } = await import(
          '@/lib/server/offersStore'
        );
        const evalResult = evaluateOfferEligibility({
          context: 'design_pass',
          offerCode: body.offerCode || null,
          phone: phoneToCheck,
          address: addressToCheck,
          currencyCode: body.currencyCode || 'INR',
        });

        if (!evalResult.eligible || !evalResult.offer) {
          return NextResponse.json(
            {
              error:
                evalResult.reason ||
                'This free design offer is not eligible for your phone number or address.',
            },
            { status: 400 }
          );
        }

        waivedByOffer = {
          offerId: evalResult.offer.id,
          offerCode: evalResult.offer.code,
          offerTitle: evalResult.offer.title,
        };
        offerDiscount = evalResult.discountAmount;

        const { getActivePassForPhoto } = await import('@/lib/server/customerStore');
        const alreadyActive = getActivePassForPhoto(ownerKey, photoKey);
        if (alreadyActive) {
          return NextResponse.json(
            { pass: alreadyActive, policy: PRICING_POLICY },
            { status: 200 }
          );
        }

        const pass = purchaseDesignPass({
          ownerKey,
          photoKey,
          photoLabel: body.photoLabel || 'Space photo',
          currencyCode: body.currencyCode || 'INR',
          currencySymbol: body.currencySymbol || '₹',
          paymentMethod: body.paymentMethod || 'UPI',
          waivedByOffer,
        });

        recordOfferRedemption({
          offerId: waivedByOffer.offerId,
          redemptionType: 'design_pass',
          customerName: body.customerName?.trim() || authedUser?.name || 'New Customer',
          phone: phoneToCheck,
          address: addressToCheck,
          city: body.city || 'Bengaluru, India',
          discountAmount: offerDiscount,
          bonusSummary: `${body.currencySymbol || '₹'}${offerDiscount} Design Pass waived`,
          relatedId: pass.passId,
        });

        return NextResponse.json(
          { pass, policy: PRICING_POLICY, waivedByOffer },
          { status: 201 }
        );
      }

      const pass = purchaseDesignPass({
        ownerKey,
        photoKey,
        photoLabel: body.photoLabel || 'Space photo',
        currencyCode: body.currencyCode || 'INR',
        currencySymbol: body.currencySymbol || '₹',
        paymentMethod: body.paymentMethod || 'UPI',
      });

      return NextResponse.json({ pass, policy: PRICING_POLICY }, { status: 201 });
    }

    if (body.action === 'consume_modification') {
      if (!body.passId) {
        return NextResponse.json({ error: 'Missing passId.' }, { status: 400 });
      }
      const res = consumeModificationOnPass(body.passId, ownerKey);
      if (!res.ok) {
        return NextResponse.json(
          { error: res.error, needsUpgrade: res.needsUpgrade, pass: res.pass },
          { status: 402 }
        );
      }
      return NextResponse.json({ pass: res.pass, remaining: res.remaining });
    }

    if (body.action === 'upgrade_modifications') {
      if (!body.passId) {
        return NextResponse.json({ error: 'Missing passId.' }, { status: 400 });
      }
      const pack = body.pack === 'unlimited' ? 'unlimited' : 'single';
      const res = upgradeDesignPassModifications({
        passId: body.passId,
        ownerKey,
        pack,
      });
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: 404 });
      }
      return NextResponse.json({ pass: res.pass });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to process Design Pass request.',
      },
      { status: 500 }
    );
  }
}
