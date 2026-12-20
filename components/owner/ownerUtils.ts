import type { GardenerPaymentTerms, MaterialInvoiceCategory, ProjectScale } from '@/lib/types';

export function formatINR(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${symbol}${safe.toLocaleString('en-IN')}`;
}

export function formatPaymentTermsShort(terms: GardenerPaymentTerms): string {
  if (terms.model === 'monthly_salary') {
    const base = formatINR(terms.monthlySalary || 0);
    return terms.commissionPercent
      ? `${base}/mo + ${terms.commissionPercent}%`
      : `${base}/mo`;
  }
  if (terms.model === 'daily_wage') {
    return `${formatINR(terms.dailyWage || 0)}/day`;
  }
  return `${terms.commissionPercent || 0}% / project`;
}

export function formatPaymentModelLabel(model: GardenerPaymentTerms['model']): string {
  if (model === 'monthly_salary') return 'Monthly Salary';
  if (model === 'daily_wage') return 'Daily Wage';
  return 'Per-Project Share';
}

export function scaleRank(scale: ProjectScale): number {
  if (scale === 'large') return 3;
  if (scale === 'medium') return 2;
  return 1;
}

export function scaleLabel(scale: ProjectScale): string {
  if (scale === 'large') return 'Large';
  if (scale === 'medium') return 'Medium';
  return 'Small';
}

export const MATERIAL_CATEGORY_LABELS: Record<MaterialInvoiceCategory, string> = {
  plants: 'Plants',
  pots: 'Pots & Planters',
  potting_soil: 'Potting Soil',
  compost: 'Compost',
  fertilizers: 'Fertilizers',
  artificial_grass: 'Artificial Grass',
  lighting: 'Lighting',
  decor: 'Decor',
  labor: 'Labor & Setup',
};

export const NURSERY_ITEM_CATEGORIES: Array<{
  value: 'plants' | 'pots' | 'potting_soil' | 'compost' | 'fertilizers' | 'artificial_grass';
  label: string;
}> = [
  { value: 'plants', label: 'Plants' },
  { value: 'pots', label: 'Pots & Planters' },
  { value: 'potting_soil', label: 'Potting Soil' },
  { value: 'compost', label: 'Compost' },
  { value: 'fertilizers', label: 'Fertilizers' },
  { value: 'artificial_grass', label: 'Artificial Grass' },
];

export function todayIso(): string {
  return new Date().toISOString().split('T')[0];
}

export function formatShortDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export async function ownerApiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('x-requested-with')) {
    headers.set('x-requested-with', 'ai-scape-client');
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}
