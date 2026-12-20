import type { CostLineItem, ProjectScale } from '@/lib/types';

export interface PricingPolicyConfig {
  designPassFeeInr: number;
  designPassFeeUsd: number;
  freeModificationsPerPhoto: number;
  extraModificationFeeInr: number;
  unlimitedModificationsFeeInr: number;
  tokenPercent: number; // 20%
}

export const PRICING_POLICY: PricingPolicyConfig = {
  designPassFeeInr: 499,
  designPassFeeUsd: 9,
  freeModificationsPerPhoto: 3,
  extraModificationFeeInr: 99,
  unlimitedModificationsFeeInr: 299,
  tokenPercent: 20,
};

export function getDesignPassFee(currencyCode = 'INR'): number {
  return currencyCode === 'INR'
    ? PRICING_POLICY.designPassFeeInr
    : PRICING_POLICY.designPassFeeUsd;
}

export function getExtraModificationFee(currencyCode = 'INR'): number {
  return currencyCode === 'INR' ? PRICING_POLICY.extraModificationFeeInr : 2;
}

export function getUnlimitedModificationsFee(currencyCode = 'INR'): number {
  return currencyCode === 'INR'
    ? PRICING_POLICY.unlimitedModificationsFeeInr
    : 6;
}

export function computeTokenAmount(
  total: number,
  currencyCode = 'INR'
): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const raw = total * (PRICING_POLICY.tokenPercent / 100);
  if (currencyCode === 'INR') {
    const rounded = Math.round(raw / 50) * 50;
    return Math.max(500, Math.min(total, rounded || 500));
  }
  const rounded = Math.round(raw / 5) * 5;
  return Math.max(15, Math.min(total, rounded || 15));
}

export interface SetupTimeEstimate {
  scale: ProjectScale;
  leadDays: number; // Y days until gardener arrives with sourced items
  setupHours: number;
  setupDays: number;
  setupLabel: string; // Z duration to finish installation
  breakdown: string;
}

export function calculateSetupEstimate(
  items: Array<Pick<CostLineItem, 'item' | 'category' | 'quantity' | 'excluded'>>,
  totalAmount?: number
): SetupTimeEstimate {
  const active = items.filter((i) => !i.excluded && i.quantity > 0);
  let hours = 1.5; // Base arrival, protection sheet, cleanup & watering check
  let plantUnits = 0;
  let planterUnits = 0;
  let soilUnits = 0;
  let decorHours = 0;

  for (const row of active) {
    const qty = Math.max(1, Number(row.quantity) || 1);
    const lower = (row.item || '').toLowerCase();
    if (row.category === 'plant') {
      plantUnits += qty;
      hours += qty * 0.25;
    } else if (row.category === 'planter') {
      planterUnits += qty;
      hours += qty * 0.3;
    } else if (row.category === 'soil_care') {
      soilUnits += qty;
      hours += qty * 0.15;
    } else if (row.category === 'lighting') {
      decorHours += Math.min(2.5, qty * 0.6);
      hours += Math.min(2.5, qty * 0.6);
    } else if (row.category === 'decor') {
      if (lower.includes('grass') || lower.includes('turf')) {
        const turfHours = Math.max(1.0, qty * 0.03);
        decorHours += turfHours;
        hours += turfHours;
      } else {
        decorHours += Math.min(3, qty * 0.4);
        hours += Math.min(3, qty * 0.4);
      }
    } else if (row.category === 'labor') {
      hours += 0.5;
    }
  }

  // Enforce at least half a day (4 hours)
  const clampedHours = Math.max(4, Math.ceil(hours * 2) / 2);
  const setupDays =
    clampedHours <= 4.5
      ? 0.5
      : clampedHours <= 8.5
        ? 1
        : clampedHours <= 12.5
          ? 1.5
          : Math.ceil((clampedHours / 8) * 2) / 2;

  const computedTotal =
    typeof totalAmount === 'number' && totalAmount > 0 ? totalAmount : 0;

  let scale: ProjectScale = 'small';
  if (setupDays >= 1.5 || computedTotal >= 30000 || plantUnits + planterUnits >= 18) {
    scale = 'large';
  } else if (setupDays >= 1 || computedTotal >= 14000 || plantUnits + planterUnits >= 8) {
    scale = 'medium';
  }

  const leadDays = scale === 'large' ? 4 : scale === 'medium' ? 3 : 2;

  let setupLabel = 'Half day (3–4 hrs)';
  if (setupDays === 1) {
    setupLabel = '1 full day (6–8 hrs)';
  } else if (setupDays === 1.5) {
    setupLabel = '1.5 days (approx. 10–12 hrs)';
  } else if (setupDays === 2) {
    setupLabel = '2 full days';
  } else if (setupDays > 2) {
    setupLabel = `${setupDays} days`;
  }

  const parts: string[] = [];
  if (plantUnits > 0) parts.push(`${plantUnits} plant${plantUnits === 1 ? '' : 's'}`);
  if (planterUnits > 0) parts.push(`${planterUnits} planter${planterUnits === 1 ? '' : 's'}`);
  if (soilUnits > 0) parts.push(`${soilUnits} soil/care`);
  if (decorHours > 0) parts.push('decor/turf');

  return {
    scale,
    leadDays,
    setupHours: clampedHours,
    setupDays,
    setupLabel,
    breakdown:
      parts.length > 0
        ? `Estimated from ${parts.join(', ')}`
        : 'Base half-day installation crew minimum',
  };
}

export const CONTRACT_TERMS_AND_DISCLAIMERS: Array<{
  title: string;
  body: string;
}> = [
  {
    title: '1. Refundable Design Pass',
    body: 'The ₹499 Design Pass unlocks 1 landscape project linked to 1 uploaded or captured photo, including 3 free AI modifications and unlimited free item/quantity edits. The full ₹499 fee is credited back toward your booking deposit when you confirm an order for this design.',
  },
  {
    title: '2. AI Preview & Natural Variation',
    body: 'Rendered garden previews illustrate concept layout, style, and mood. Because plants and handcrafted planters are natural products, actual leaf fullness, shade, flower season, and ceramic/terracotta glaze tones may vary slightly from the visual preview.',
  },
  {
    title: '3. 20% Booking Token & Balance Payment',
    body: 'A 20% booking token (less any active Design Pass credit) locks your nursery procurement and gardener installation slot. The remaining balance is payable upon completion and sign-off, accompanied by an itemized materials invoice sent to your email and WhatsApp.',
  },
  {
    title: '4. Delivery Lead Time & Setup Duration',
    body: 'Estimated arrival (typically 2–4 days depending on project scale) covers plant sourcing, soil prep, and staging. Installation duration is calculated from your bill of materials (minimum half a day). Delays caused by severe weather or society access restrictions will be communicated over WhatsApp.',
  },
  {
    title: '5. Site Readiness & Permissions',
    body: 'Customers are responsible for society/HOA approval for balcony railing planters, electrical plug points for lighting, working drainage outlets, and lift/service access for heavy pots and soil bags.',
  },
  {
    title: '6. Cancellation & 30-Day Plant Care Note',
    body: 'Orders rescheduled at least 24 hours before the booked slot incur no fee. Cancellations after nursery procurement has begun may deduct actual perishable plant or custom material costs. Healthy plant replacement guidelines cover transit issues for 30 days (excluding improper watering or extreme heat neglect).',
  },
];

export const CUSTOMER_GUIDED_EXAMPLES: Array<{
  label: string;
  prompt: string;
}> = [
  {
    label: 'Sunny Balcony · Low Care',
    prompt: 'Sunny east-facing balcony, approx 10x4 ft. Want low-maintenance plants, terracotta pots, and warm fairy lights under ₹18,000.',
  },
  {
    label: 'Shaded Cozy Nook',
    prompt: 'Mostly shaded apartment balcony with privacy railing. Looking for lush hanging pothos, ferns, and artificial grass corner.',
  },
  {
    label: 'Pet-Safe Herb Garden',
    prompt: 'Small sunny kitchen balcony, pet-safe only. Add basil, mint, rosemary in railing planters with organic soil and compost.',
  },
  {
    label: 'Modern Terrace Lounge',
    prompt: 'Large open terrace corner with full sun. Minimalist ceramic floor pots, Areca palms, bamboo privacy screen, and soft evening lighting.',
  },
];

export const CUSTOMER_KEYWORDS: string[] = [
  'Full Sun',
  'Partial Shade',
  'Low Maintenance',
  'Pet-Safe',
  'Balcony Railing',
  'Artificial Grass',
  'Terracotta Pots',
  'Hanging Creepers',
  'Warm Fairy Lights',
  'Herb Corner',
  'Privacy Screen',
  'Under ₹15k',
];
