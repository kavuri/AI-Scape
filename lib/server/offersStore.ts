import crypto from 'node:crypto';
import { normalizePhoneNumber } from '@/lib/server/auth';
import { getDesignPassFee } from '@/lib/pricingPolicy';
import type {
  CostLineItem,
  MarketingOffer,
  MarketingOfferType,
  OfferEvaluationResult,
  OfferRedemptionRecord,
  OwnerOfferStats,
  PublicMarketingOffer,
} from '@/lib/types';

interface OffersStoreState {
  offers: Map<string, MarketingOffer>;
  redemptions: OfferRedemptionRecord[];
  seeded: boolean;
}

const globalForOffers = globalThis as unknown as {
  __aiScapeOffersState?: OffersStoreState;
};

export function hashEligibilityKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

export function normalizePhoneKey(rawPhone?: string | null): string | null {
  if (!rawPhone || !rawPhone.trim()) return null;
  const e164 = normalizePhoneNumber(rawPhone);
  if (e164) return hashEligibilityKey(`phone:${e164}`);
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length >= 8) {
    return hashEligibilityKey(`phone_digits:${digits.slice(-10)}`);
  }
  return null;
}

export function normalizeAddressText(rawAddress?: string | null): string {
  if (!rawAddress) return '';
  return rawAddress
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAddressKey(rawAddress?: string | null): string | null {
  const norm = normalizeAddressText(rawAddress);
  if (norm.length < 6) return null;
  return hashEligibilityKey(`addr:${norm}`);
}

export function maskPhoneNumber(rawPhone?: string | null): string {
  if (!rawPhone) return 'Not provided';
  const cleaned = rawPhone.replace(/\s+/g, '');
  if (cleaned.length <= 4) return '••••';
  return `${cleaned.slice(0, Math.min(3, cleaned.length - 4))} ••••• ${cleaned.slice(-4)}`;
}

export function sanitizeOfferCode(raw?: string | null): string {
  return (raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 28);
}

function getOffersState(): OffersStoreState {
  if (!globalForOffers.__aiScapeOffersState) {
    globalForOffers.__aiScapeOffersState = {
      offers: new Map(),
      redemptions: [],
      seeded: false,
    };
  }
  const state = globalForOffers.__aiScapeOffersState;
  if (!state.seeded) {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const in90Days = new Date(now.getTime() + 90 * 86_400_000)
      .toISOString()
      .split('T')[0];
    const nowIso = now.toISOString();

    const seedOffers: MarketingOffer[] = [
      {
        id: 'off_first_200_free',
        title: 'First 200 New Users — 1 Free Design',
        description:
          'New customers (verified once per phone number and address) unlock their first photo design pass completely free (₹499 waived) with 3 AI edits included.',
        code: 'FIRST200',
        type: 'first_n_free_design',
        enabled: true,
        autoApply: true,
        newCustomersOnly: true,
        waiveDesignPassFee: true,
        waiveSetupFee: false,
        maxTotalRedemptions: 200,
        usedRedemptions: 34,
        validFrom: todayStr,
        validUntil: in90Days,
        badgeLabel: 'First 200 Free',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'off_launch_15',
        title: 'Launch Offer — 15% Off Garden Setup',
        description:
          'Celebrate our launch with 15% off any balcony, terrace, or courtyard setup (minimum order ₹4,000, max discount ₹2,500).',
        code: 'LAUNCH15',
        type: 'launch_offer',
        enabled: true,
        autoApply: false,
        newCustomersOnly: false,
        waiveDesignPassFee: false,
        waiveSetupFee: false,
        discountPercent: 15,
        maxDiscountAmount: 2500,
        minOrderValue: 4000,
        maxTotalRedemptions: 500,
        usedRedemptions: 12,
        validFrom: todayStr,
        validUntil: in90Days,
        badgeLabel: '15% Off Launch',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'off_free_plants',
        title: '2 Free Bonus Plants on Setup',
        description:
          'Book a garden setup of ₹5,000 or more and receive 2 hardy air-purifying starter plants (Snake Plant + Jade) free with installation.',
        code: 'GREENBONUS',
        type: 'free_plants_bonus',
        enabled: true,
        autoApply: false,
        newCustomersOnly: false,
        waiveDesignPassFee: false,
        waiveSetupFee: false,
        freePlantsBonusCount: 2,
        freePlantsBonusLabel: '2 Free Hardy Plants (Snake Plant + Jade)',
        minOrderValue: 5000,
        maxTotalRedemptions: 150,
        usedRedemptions: 8,
        validFrom: todayStr,
        validUntil: in90Days,
        badgeLabel: '2 Free Plants',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'off_welcome_free_setup',
        title: '1 Free Design & Setup (New Customer Promo)',
        description:
          'High-impact promotional campaign giving selected new customers 1 free design pass plus waived installation labor fee.',
        code: 'WELCOME_FREE',
        type: 'free_design_and_setup',
        enabled: false,
        autoApply: false,
        newCustomersOnly: true,
        waiveDesignPassFee: true,
        waiveSetupFee: true,
        maxTotalRedemptions: 25,
        usedRedemptions: 0,
        validFrom: todayStr,
        validUntil: in90Days,
        badgeLabel: 'Free Design + Setup',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    for (const offer of seedOffers) {
      state.offers.set(offer.id, offer);
    }

    // Seed a couple of example redemptions so the owner immediately sees the audit table
    state.redemptions = [
      {
        id: 'red_seed_01',
        offerId: 'off_first_200_free',
        offerTitle: 'First 200 New Users — 1 Free Design',
        offerCode: 'FIRST200',
        redemptionType: 'design_pass',
        customerName: 'Ananya Rao',
        phoneMasked: '+91 ••••• 4821',
        phoneKey: hashEligibilityKey('phone:+919845004821'),
        addressKey: hashEligibilityKey('addr:flat 402 greenwood heights indiranagar bengaluru'),
        city: 'Bengaluru, India',
        discountAmount: 499,
        bonusSummary: '₹499 Design Pass waived',
        relatedId: 'DP-2026-SEED01',
        createdAt: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
      },
      {
        id: 'red_seed_02',
        offerId: 'off_launch_15',
        offerTitle: 'Launch Offer — 15% Off Garden Setup',
        offerCode: 'LAUNCH15',
        redemptionType: 'order',
        customerName: 'Karthik Menon',
        phoneMasked: '+91 ••••• 7390',
        phoneKey: hashEligibilityKey('phone:+919900117390'),
        addressKey: hashEligibilityKey('addr:14 maple court koramangala 4th block bengaluru'),
        city: 'Bengaluru, India',
        discountAmount: 1350,
        bonusSummary: '15% launch discount applied',
        relatedId: 'WO-2026-4102',
        createdAt: new Date(now.getTime() - 86_400_000).toISOString(),
      },
    ];

    state.seeded = true;
  }
  return state;
}

export function toPublicOffer(offer: MarketingOffer): PublicMarketingOffer {
  return {
    id: offer.id,
    title: offer.title,
    description: offer.description,
    code: offer.code,
    type: offer.type,
    autoApply: offer.autoApply,
    newCustomersOnly: offer.newCustomersOnly,
    waiveDesignPassFee: offer.waiveDesignPassFee,
    waiveSetupFee: offer.waiveSetupFee,
    freePlantsBonusCount: offer.freePlantsBonusCount,
    freePlantsBonusLabel: offer.freePlantsBonusLabel,
    discountPercent: offer.discountPercent,
    discountFlatAmount: offer.discountFlatAmount,
    minOrderValue: offer.minOrderValue,
    maxDiscountAmount: offer.maxDiscountAmount,
    maxTotalRedemptions: offer.maxTotalRedemptions,
    remainingRedemptions: Math.max(0, offer.maxTotalRedemptions - offer.usedRedemptions),
    badgeLabel: offer.badgeLabel,
    validUntil: offer.validUntil,
  };
}

export function listAllOffersForOwner(): MarketingOffer[] {
  return Array.from(getOffersState().offers.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export function listOfferRedemptionsForOwner(): OfferRedemptionRecord[] {
  return [...getOffersState().redemptions].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export function getOfferStatsForOwner(): OwnerOfferStats {
  const offers = listAllOffersForOwner();
  const redemptions = getOffersState().redemptions;
  const freeDesignOffers = offers.filter((o) => o.waiveDesignPassFee && o.enabled);

  return {
    totalOffers: offers.length,
    activeOffers: offers.filter((o) => o.enabled).length,
    totalRedemptions: offers.reduce((sum, o) => sum + o.usedRedemptions, 0),
    totalDiscountValue: redemptions.reduce((sum, r) => sum + r.discountAmount, 0),
    freeDesignClaimed: freeDesignOffers.reduce((sum, o) => sum + o.usedRedemptions, 0),
    freeDesignQuota: freeDesignOffers.reduce((sum, o) => sum + o.maxTotalRedemptions, 0),
  };
}

export function listPublicActiveOffers(): PublicMarketingOffer[] {
  const today = new Date().toISOString().split('T')[0];
  return Array.from(getOffersState().offers.values())
    .filter((o) => {
      if (!o.enabled) return false;
      if (o.validFrom && o.validFrom > today) return false;
      if (o.validUntil && o.validUntil < today) return false;
      if (o.usedRedemptions >= o.maxTotalRedemptions) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.autoApply !== b.autoApply) return a.autoApply ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .map(toPublicOffer);
}

export function createMarketingOffer(input: {
  title: string;
  description: string;
  code: string;
  type: MarketingOfferType;
  enabled: boolean;
  autoApply: boolean;
  newCustomersOnly: boolean;
  waiveDesignPassFee: boolean;
  waiveSetupFee: boolean;
  freePlantsBonusCount?: number;
  freePlantsBonusLabel?: string;
  discountPercent?: number;
  discountFlatAmount?: number;
  minOrderValue?: number;
  maxDiscountAmount?: number;
  maxTotalRedemptions: number;
  validFrom?: string;
  validUntil?: string;
  badgeLabel?: string;
}): { ok: true; offer: MarketingOffer } | { ok: false; error: string } {
  const state = getOffersState();
  const title = input.title.trim().slice(0, 120);
  if (!title) {
    return { ok: false, error: 'Offer title is required.' };
  }

  const code = sanitizeOfferCode(input.code);
  if (!code || code.length < 3) {
    return {
      ok: false,
      error: 'Please enter a valid offer code (3–28 uppercase letters/numbers).',
    };
  }

  const duplicate = Array.from(state.offers.values()).find((o) => o.code === code);
  if (duplicate) {
    return { ok: false, error: `Offer code "${code}" is already in use.` };
  }

  const maxTotalRedemptions = Math.max(1, Math.min(100_000, Math.round(Number(input.maxTotalRedemptions) || 200)));
  const now = new Date().toISOString();
  const offer: MarketingOffer = {
    id: `off_${crypto.randomBytes(4).toString('hex')}`,
    title,
    description: input.description.trim().slice(0, 400),
    code,
    type: input.type,
    enabled: Boolean(input.enabled),
    autoApply: Boolean(input.autoApply),
    newCustomersOnly: Boolean(input.newCustomersOnly),
    waiveDesignPassFee: Boolean(input.waiveDesignPassFee),
    waiveSetupFee: Boolean(input.waiveSetupFee),
    freePlantsBonusCount:
      input.freePlantsBonusCount !== undefined
        ? Math.max(0, Math.min(20, Math.round(Number(input.freePlantsBonusCount) || 0)))
        : undefined,
    freePlantsBonusLabel: input.freePlantsBonusLabel?.trim().slice(0, 120) || undefined,
    discountPercent:
      input.discountPercent !== undefined
        ? Math.max(0, Math.min(100, Math.round(Number(input.discountPercent) || 0)))
        : undefined,
    discountFlatAmount:
      input.discountFlatAmount !== undefined
        ? Math.max(0, Math.min(500_000, Math.round(Number(input.discountFlatAmount) || 0)))
        : undefined,
    minOrderValue:
      input.minOrderValue !== undefined
        ? Math.max(0, Math.min(500_000, Math.round(Number(input.minOrderValue) || 0)))
        : undefined,
    maxDiscountAmount:
      input.maxDiscountAmount !== undefined
        ? Math.max(0, Math.min(500_000, Math.round(Number(input.maxDiscountAmount) || 0)))
        : undefined,
    maxTotalRedemptions,
    usedRedemptions: 0,
    validFrom: input.validFrom?.trim() || undefined,
    validUntil: input.validUntil?.trim() || undefined,
    badgeLabel: input.badgeLabel?.trim().slice(0, 32) || undefined,
    createdAt: now,
    updatedAt: now,
  };

  state.offers.set(offer.id, offer);
  return { ok: true, offer };
}

export function updateMarketingOffer(
  id: string,
  patch: Partial<{
    title: string;
    description: string;
    code: string;
    type: MarketingOfferType;
    enabled: boolean;
    autoApply: boolean;
    newCustomersOnly: boolean;
    waiveDesignPassFee: boolean;
    waiveSetupFee: boolean;
    freePlantsBonusCount: number;
    freePlantsBonusLabel: string;
    discountPercent: number;
    discountFlatAmount: number;
    minOrderValue: number;
    maxDiscountAmount: number;
    maxTotalRedemptions: number;
    validFrom: string;
    validUntil: string;
    badgeLabel: string;
  }>
): { ok: true; offer: MarketingOffer } | { ok: false; error: string } {
  const state = getOffersState();
  const existing = state.offers.get(id);
  if (!existing) {
    return { ok: false, error: 'Offer not found.' };
  }

  let nextCode = existing.code;
  if (typeof patch.code === 'string') {
    const cleaned = sanitizeOfferCode(patch.code);
    if (!cleaned || cleaned.length < 3) {
      return { ok: false, error: 'Offer code must be 3–28 uppercase characters.' };
    }
    const conflict = Array.from(state.offers.values()).find(
      (o) => o.id !== id && o.code === cleaned
    );
    if (conflict) {
      return { ok: false, error: `Offer code "${cleaned}" is already in use.` };
    }
    nextCode = cleaned;
  }

  const updated: MarketingOffer = {
    ...existing,
    ...(typeof patch.title === 'string' && patch.title.trim()
      ? { title: patch.title.trim().slice(0, 120) }
      : {}),
    ...(typeof patch.description === 'string'
      ? { description: patch.description.trim().slice(0, 400) }
      : {}),
    code: nextCode,
    ...(patch.type ? { type: patch.type } : {}),
    ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
    ...(typeof patch.autoApply === 'boolean' ? { autoApply: patch.autoApply } : {}),
    ...(typeof patch.newCustomersOnly === 'boolean'
      ? { newCustomersOnly: patch.newCustomersOnly }
      : {}),
    ...(typeof patch.waiveDesignPassFee === 'boolean'
      ? { waiveDesignPassFee: patch.waiveDesignPassFee }
      : {}),
    ...(typeof patch.waiveSetupFee === 'boolean'
      ? { waiveSetupFee: patch.waiveSetupFee }
      : {}),
    ...(patch.freePlantsBonusCount !== undefined
      ? {
          freePlantsBonusCount: Math.max(
            0,
            Math.min(20, Math.round(Number(patch.freePlantsBonusCount) || 0))
          ),
        }
      : {}),
    ...(typeof patch.freePlantsBonusLabel === 'string'
      ? { freePlantsBonusLabel: patch.freePlantsBonusLabel.trim().slice(0, 120) || undefined }
      : {}),
    ...(patch.discountPercent !== undefined
      ? {
          discountPercent: Math.max(
            0,
            Math.min(100, Math.round(Number(patch.discountPercent) || 0))
          ),
        }
      : {}),
    ...(patch.discountFlatAmount !== undefined
      ? {
          discountFlatAmount: Math.max(
            0,
            Math.min(500_000, Math.round(Number(patch.discountFlatAmount) || 0))
          ),
        }
      : {}),
    ...(patch.minOrderValue !== undefined
      ? {
          minOrderValue: Math.max(
            0,
            Math.min(500_000, Math.round(Number(patch.minOrderValue) || 0))
          ),
        }
      : {}),
    ...(patch.maxDiscountAmount !== undefined
      ? {
          maxDiscountAmount: Math.max(
            0,
            Math.min(500_000, Math.round(Number(patch.maxDiscountAmount) || 0))
          ),
        }
      : {}),
    ...(patch.maxTotalRedemptions !== undefined
      ? {
          maxTotalRedemptions: Math.max(
            existing.usedRedemptions,
            Math.min(100_000, Math.round(Number(patch.maxTotalRedemptions) || 200))
          ),
        }
      : {}),
    ...(typeof patch.validFrom === 'string'
      ? { validFrom: patch.validFrom.trim() || undefined }
      : {}),
    ...(typeof patch.validUntil === 'string'
      ? { validUntil: patch.validUntil.trim() || undefined }
      : {}),
    ...(typeof patch.badgeLabel === 'string'
      ? { badgeLabel: patch.badgeLabel.trim().slice(0, 32) || undefined }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  state.offers.set(id, updated);
  return { ok: true, offer: updated };
}

export function deleteMarketingOffer(id: string): boolean {
  return getOffersState().offers.delete(id);
}

function findOfferByCodeOrAuto(params: {
  offerCode?: string | null;
  context: 'design_pass' | 'order';
}): MarketingOffer | null {
  const state = getOffersState();
  const cleanCode = sanitizeOfferCode(params.offerCode);
  if (cleanCode) {
    return (
      Array.from(state.offers.values()).find((o) => o.code === cleanCode) ?? null
    );
  }

  const today = new Date().toISOString().split('T')[0];
  const candidates = Array.from(state.offers.values()).filter((o) => {
    if (!o.enabled || !o.autoApply) return false;
    if (o.validFrom && o.validFrom > today) return false;
    if (o.validUntil && o.validUntil < today) return false;
    if (o.usedRedemptions >= o.maxTotalRedemptions) return false;
    if (params.context === 'design_pass') return o.waiveDesignPassFee;
    return (
      o.waiveSetupFee ||
      (o.discountPercent ?? 0) > 0 ||
      (o.discountFlatAmount ?? 0) > 0 ||
      (o.freePlantsBonusCount ?? 0) > 0
    );
  });

  return candidates[0] ?? null;
}

export function evaluateOfferEligibility(params: {
  context: 'design_pass' | 'order';
  offerCode?: string | null;
  phone?: string | null;
  address?: string | null;
  orderSubtotal?: number;
  items?: CostLineItem[];
  currencyCode?: string;
}): OfferEvaluationResult {
  const state = getOffersState();
  const offer = findOfferByCodeOrAuto({
    offerCode: params.offerCode,
    context: params.context,
  });

  if (!offer) {
    return {
      eligible: false,
      reason: params.offerCode
        ? `Offer code "${sanitizeOfferCode(params.offerCode)}" was not found.`
        : 'No auto-applied offer is active right now.',
      discountAmount: 0,
      setupFeeWaived: false,
      designPassWaived: false,
      freePlantsBonusSummary: null,
    };
  }

  const today = new Date().toISOString().split('T')[0];
  if (!offer.enabled) {
    return {
      eligible: false,
      offer: toPublicOffer(offer),
      reason: `Offer "${offer.code}" is currently paused by the owner.`,
      discountAmount: 0,
      setupFeeWaived: false,
      designPassWaived: false,
      freePlantsBonusSummary: null,
    };
  }
  if (offer.validFrom && offer.validFrom > today) {
    return {
      eligible: false,
      offer: toPublicOffer(offer),
      reason: `Offer "${offer.code}" starts on ${offer.validFrom}.`,
      discountAmount: 0,
      setupFeeWaived: false,
      designPassWaived: false,
      freePlantsBonusSummary: null,
    };
  }
  if (offer.validUntil && offer.validUntil < today) {
    return {
      eligible: false,
      offer: toPublicOffer(offer),
      reason: `Offer "${offer.code}" expired on ${offer.validUntil}.`,
      discountAmount: 0,
      setupFeeWaived: false,
      designPassWaived: false,
      freePlantsBonusSummary: null,
    };
  }
  if (offer.usedRedemptions >= offer.maxTotalRedemptions) {
    return {
      eligible: false,
      offer: toPublicOffer(offer),
      reason: `All ${offer.maxTotalRedemptions} spots for "${offer.code}" have been claimed.`,
      discountAmount: 0,
      setupFeeWaived: false,
      designPassWaived: false,
      freePlantsBonusSummary: null,
    };
  }

  // Enforce phone + address uniqueness strictly on new-customer offers
  const phoneKey = normalizePhoneKey(params.phone);
  const addressKey = normalizeAddressKey(params.address);

  if (offer.newCustomersOnly) {
    if (!phoneKey) {
      return {
        eligible: false,
        offer: toPublicOffer(offer),
        reason: 'Please enter a valid phone number to verify new-customer eligibility.',
        discountAmount: 0,
        setupFeeWaived: false,
        designPassWaived: false,
        freePlantsBonusSummary: null,
      };
    }

    const phoneUsed = state.redemptions.some(
      (r) =>
        r.phoneKey === phoneKey &&
        (r.offerId === offer.id ||
          (params.context === 'design_pass' && r.redemptionType === 'design_pass'))
    );
    if (phoneUsed) {
      return {
        eligible: false,
        offer: toPublicOffer(offer),
        reason: 'This phone number has already claimed a free new-customer design offer.',
        discountAmount: 0,
        setupFeeWaived: false,
        designPassWaived: false,
        freePlantsBonusSummary: null,
      };
    }

    if (addressKey) {
      const addressUsed = state.redemptions.some(
        (r) =>
          r.addressKey &&
          r.addressKey === addressKey &&
          (r.offerId === offer.id ||
            (params.context === 'design_pass' && r.redemptionType === 'design_pass'))
      );
      if (addressUsed) {
        return {
          eligible: false,
          offer: toPublicOffer(offer),
          reason: 'This installation address has already claimed a new-customer offer.',
          discountAmount: 0,
          setupFeeWaived: false,
          designPassWaived: false,
          freePlantsBonusSummary: null,
        };
      }
    }
  }

  if (params.context === 'design_pass') {
    if (!offer.waiveDesignPassFee) {
      return {
        eligible: false,
        offer: toPublicOffer(offer),
        reason: `Offer "${offer.code}" applies to garden setup orders, not the design pass.`,
        discountAmount: 0,
        setupFeeWaived: false,
        designPassWaived: false,
        freePlantsBonusSummary: null,
      };
    }
    const fee = getDesignPassFee(params.currencyCode || 'INR');
    return {
      eligible: true,
      offer: toPublicOffer(offer),
      discountAmount: fee,
      setupFeeWaived: offer.waiveSetupFee,
      designPassWaived: true,
      freePlantsBonusSummary:
        offer.freePlantsBonusCount && offer.freePlantsBonusCount > 0
          ? offer.freePlantsBonusLabel || `${offer.freePlantsBonusCount} Free Bonus Plants`
          : null,
    };
  }

  // Order checkout evaluation
  const subtotal = Math.max(0, Math.round(Number(params.orderSubtotal) || 0));
  if (offer.minOrderValue && subtotal < offer.minOrderValue) {
    return {
      eligible: false,
      offer: toPublicOffer(offer),
      reason: `Minimum order value for "${offer.code}" is ₹${offer.minOrderValue.toLocaleString('en-IN')}.`,
      discountAmount: 0,
      setupFeeWaived: false,
      designPassWaived: false,
      freePlantsBonusSummary: null,
    };
  }

  let discountAmount = 0;

  if (offer.waiveSetupFee && Array.isArray(params.items)) {
    const laborSum = params.items
      .filter((i) => i.category === 'labor' || /setup|install|labor|labour/i.test(i.item))
      .reduce((sum, i) => sum + Math.max(0, Number(i.totalPrice) || 0), 0);
    discountAmount += laborSum > 0 ? laborSum : Math.round(subtotal * 0.12);
  }

  if (offer.discountPercent && offer.discountPercent > 0) {
    const pctAmt = Math.round((subtotal * offer.discountPercent) / 100);
    const capped =
      offer.maxDiscountAmount && offer.maxDiscountAmount > 0
        ? Math.min(pctAmt, offer.maxDiscountAmount)
        : pctAmt;
    discountAmount += capped;
  }

  if (offer.discountFlatAmount && offer.discountFlatAmount > 0) {
    discountAmount += Math.round(offer.discountFlatAmount);
  }

  discountAmount = Math.min(subtotal, Math.max(0, discountAmount));

  const freePlantsBonusSummary =
    offer.freePlantsBonusCount && offer.freePlantsBonusCount > 0
      ? offer.freePlantsBonusLabel || `${offer.freePlantsBonusCount} Free Starter Plants`
      : null;

  return {
    eligible: true,
    offer: toPublicOffer(offer),
    discountAmount,
    setupFeeWaived: offer.waiveSetupFee,
    designPassWaived: offer.waiveDesignPassFee,
    freePlantsBonusSummary,
  };
}

export function recordOfferRedemption(params: {
  offerId: string;
  redemptionType: 'design_pass' | 'order';
  customerName: string;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  discountAmount: number;
  bonusSummary?: string | null;
  relatedId: string;
}): OfferRedemptionRecord | null {
  const state = getOffersState();
  const offer = state.offers.get(params.offerId);
  if (!offer) return null;
  if (offer.usedRedemptions >= offer.maxTotalRedemptions) return null;

  const phoneKey = normalizePhoneKey(params.phone) || hashEligibilityKey(`anon:${params.relatedId}`);
  const addressKey = normalizeAddressKey(params.address) || '';

  offer.usedRedemptions += 1;
  offer.updatedAt = new Date().toISOString();
  state.offers.set(offer.id, offer);

  const rec: OfferRedemptionRecord = {
    id: `red_${crypto.randomBytes(4).toString('hex')}`,
    offerId: offer.id,
    offerTitle: offer.title,
    offerCode: offer.code,
    redemptionType: params.redemptionType,
    customerName: params.customerName.trim().slice(0, 120) || 'Customer',
    phoneMasked: maskPhoneNumber(params.phone),
    phoneKey,
    addressKey,
    city: params.city?.trim().slice(0, 80) || 'Bengaluru, India',
    discountAmount: Math.max(0, Math.round(params.discountAmount)),
    bonusSummary: params.bonusSummary?.trim().slice(0, 160) || undefined,
    relatedId: params.relatedId,
    createdAt: new Date().toISOString(),
  };

  state.redemptions.unshift(rec);
  return rec;
}
