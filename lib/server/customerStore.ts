import crypto from 'node:crypto';
import {
  getDesignPassFee,
  getExtraModificationFee,
  getUnlimitedModificationsFee,
  PRICING_POLICY,
} from '@/lib/pricingPolicy';

export interface DesignPassRecord {
  passId: string;
  ownerKey: string; // Authenticated user ID or visitor ID
  photoKey: string; // Hash or ID identifying 1 uploaded/captured photo
  photoLabel: string;
  feePaid: number;
  currencyCode: string;
  currencySymbol: string;
  modificationsUsed: number;
  freeModificationsLimit: number;
  extraModificationsPurchased: number;
  unlimitedModifications: boolean;
  extraFeesPaid: number;
  status: 'active' | 'redeemed';
  redeemedOrderId?: string;
  paymentMethod: 'UPI' | 'Card' | 'NetBanking';
  originalFee?: number;
  appliedOfferId?: string | null;
  appliedOfferCode?: string | null;
  appliedOfferTitle?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface CustomerStoreState {
  passesById: Map<string, DesignPassRecord>;
}

const globalForCustomer = globalThis as unknown as {
  __aiScapeCustomerState?: CustomerStoreState;
};

function getCustomerState(): CustomerStoreState {
  if (!globalForCustomer.__aiScapeCustomerState) {
    globalForCustomer.__aiScapeCustomerState = {
      passesById: new Map(),
    };
  }
  return globalForCustomer.__aiScapeCustomerState;
}

export function listDesignPassesForOwner(ownerKey: string): DesignPassRecord[] {
  const state = getCustomerState();
  return Array.from(state.passesById.values())
    .filter((p) => p.ownerKey === ownerKey)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getActivePassForPhoto(
  ownerKey: string,
  photoKey: string
): DesignPassRecord | null {
  const passes = listDesignPassesForOwner(ownerKey);
  return (
    passes.find((p) => p.photoKey === photoKey && p.status === 'active') ?? null
  );
}

export function getDesignPassById(passId: string): DesignPassRecord | null {
  return getCustomerState().passesById.get(passId) ?? null;
}

export function purchaseDesignPass(params: {
  ownerKey: string;
  photoKey: string;
  photoLabel: string;
  currencyCode?: string;
  currencySymbol?: string;
  paymentMethod?: 'UPI' | 'Card' | 'NetBanking';
  waivedByOffer?: {
    offerId: string;
    offerCode: string;
    offerTitle: string;
  } | null;
}): DesignPassRecord {
  const existing = getActivePassForPhoto(params.ownerKey, params.photoKey);
  if (existing) {
    return existing;
  }

  const currencyCode = params.currencyCode || 'INR';
  const currencySymbol = params.currencySymbol || (currencyCode === 'INR' ? '₹' : '$');
  const originalFee = getDesignPassFee(currencyCode);
  const feePaid = params.waivedByOffer ? 0 : originalFee;
  const now = new Date().toISOString();

  const record: DesignPassRecord = {
    passId: `DP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    ownerKey: params.ownerKey,
    photoKey: params.photoKey,
    photoLabel: params.photoLabel.trim().slice(0, 120) || 'Uploaded space photo',
    feePaid,
    originalFee,
    appliedOfferId: params.waivedByOffer?.offerId ?? null,
    appliedOfferCode: params.waivedByOffer?.offerCode ?? null,
    appliedOfferTitle: params.waivedByOffer?.offerTitle ?? null,
    currencyCode,
    currencySymbol,
    modificationsUsed: 0,
    freeModificationsLimit: PRICING_POLICY.freeModificationsPerPhoto,
    extraModificationsPurchased: 0,
    unlimitedModifications: false,
    extraFeesPaid: 0,
    status: 'active',
    paymentMethod: params.paymentMethod || 'UPI',
    createdAt: now,
    updatedAt: now,
  };

  getCustomerState().passesById.set(record.passId, record);
  return record;
}

export function consumeModificationOnPass(
  passId: string,
  ownerKey: string
): {
  ok: true;
  pass: DesignPassRecord;
  remaining: number | 'unlimited';
} | {
  ok: false;
  error: string;
  needsUpgrade: boolean;
  pass?: DesignPassRecord;
} {
  const pass = getCustomerState().passesById.get(passId);
  if (!pass || pass.ownerKey !== ownerKey) {
    return {
      ok: false,
      error: 'Active design pass not found for this photo.',
      needsUpgrade: false,
    };
  }
  if (pass.status !== 'active') {
    return {
      ok: false,
      error: 'This design pass has already been redeemed on an order.',
      needsUpgrade: false,
      pass,
    };
  }

  const totalAllowed = pass.freeModificationsLimit + pass.extraModificationsPurchased;
  if (!pass.unlimitedModifications && pass.modificationsUsed >= totalAllowed) {
    return {
      ok: false,
      error:
        'You have used all included modifications on this photo. Add another edit or unlock unlimited modifications.',
      needsUpgrade: true,
      pass,
    };
  }

  pass.modificationsUsed += 1;
  pass.updatedAt = new Date().toISOString();
  getCustomerState().passesById.set(pass.passId, pass);

  return {
    ok: true,
    pass,
    remaining: pass.unlimitedModifications
      ? 'unlimited'
      : Math.max(0, totalAllowed - pass.modificationsUsed),
  };
}

export function upgradeDesignPassModifications(params: {
  passId: string;
  ownerKey: string;
  pack: 'single' | 'unlimited';
}): { ok: true; pass: DesignPassRecord } | { ok: false; error: string } {
  const pass = getCustomerState().passesById.get(params.passId);
  if (!pass || pass.ownerKey !== params.ownerKey || pass.status !== 'active') {
    return { ok: false, error: 'Active design pass not found.' };
  }

  if (params.pack === 'unlimited') {
    if (!pass.unlimitedModifications) {
      pass.unlimitedModifications = true;
      pass.extraFeesPaid += getUnlimitedModificationsFee(pass.currencyCode);
    }
  } else {
    pass.extraModificationsPurchased += 1;
    pass.extraFeesPaid += getExtraModificationFee(pass.currencyCode);
  }
  pass.updatedAt = new Date().toISOString();
  getCustomerState().passesById.set(pass.passId, pass);
  return { ok: true, pass };
}

export function redeemDesignPassForOrder(params: {
  passId: string;
  ownerKey: string;
  orderId: string;
}): { ok: true; creditAmount: number; pass: DesignPassRecord } | { ok: false; error: string } {
  const pass = getCustomerState().passesById.get(params.passId);
  if (!pass || pass.ownerKey !== params.ownerKey) {
    return { ok: false, error: 'Design pass not found for this account.' };
  }
  if (pass.status === 'redeemed') {
    return { ok: false, error: 'This design pass has already been refunded on another order.' };
  }

  pass.status = 'redeemed';
  pass.redeemedOrderId = params.orderId;
  pass.updatedAt = new Date().toISOString();
  getCustomerState().passesById.set(pass.passId, pass);
  return { ok: true, creditAmount: pass.feePaid, pass };
}
