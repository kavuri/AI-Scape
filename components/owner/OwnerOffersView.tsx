'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  Gift,
  Pencil,
  Percent,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MarketingOffer,
  MarketingOfferType,
  OfferRedemptionRecord,
  OwnerOfferStats,
} from '@/lib/types';
import { formatINR, formatShortDate, ownerApiFetch } from './ownerUtils';

interface OwnerOffersViewProps {
  offers: MarketingOffer[];
  redemptions: OfferRedemptionRecord[];
  stats: OwnerOfferStats;
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

const OFFER_TYPE_META: Record<
  MarketingOfferType,
  { label: string; hint: string; icon: typeof Tag }
> = {
  first_n_free_design: {
    label: 'First N Free Designs',
    hint: 'Waive ₹499 design fee for first X new customers (phone + address verified)',
    icon: Sparkles,
  },
  free_design_and_setup: {
    label: 'Free Design & Setup',
    hint: 'Waive both design fee and installation labor for new customers',
    icon: Gift,
  },
  free_plants_bonus: {
    label: 'Free Plants Bonus',
    hint: 'Include bonus plants when a customer books a garden setup',
    icon: Gift,
  },
  launch_offer: {
    label: 'Launch Offer',
    hint: 'Limited-time promotional discount or perk to drive early bookings',
    icon: Sparkles,
  },
  discount_percent: {
    label: '% Discount Code',
    hint: 'Percentage discount off total setup cost with optional max cap',
    icon: Percent,
  },
  discount_flat: {
    label: 'Flat ₹ Discount Code',
    hint: 'Fixed currency amount off total order value',
    icon: Tag,
  },
};

interface OfferFormState {
  title: string;
  description: string;
  code: string;
  type: MarketingOfferType;
  enabled: boolean;
  autoApply: boolean;
  newCustomersOnly: boolean;
  waiveDesignPassFee: boolean;
  waiveSetupFee: boolean;
  freePlantsBonusCount: string;
  freePlantsBonusLabel: string;
  discountPercent: string;
  discountFlatAmount: string;
  minOrderValue: string;
  maxDiscountAmount: string;
  maxTotalRedemptions: string;
  validFrom: string;
  validUntil: string;
  badgeLabel: string;
}

function defaultFormForType(type: MarketingOfferType = 'first_n_free_design'): OfferFormState {
  const today = new Date().toISOString().split('T')[0];
  const plus90 = new Date(Date.now() + 90 * 86_400_000).toISOString().split('T')[0];
  return {
    title: '',
    description: '',
    code: '',
    type,
    enabled: true,
    autoApply: type === 'first_n_free_design',
    newCustomersOnly:
      type === 'first_n_free_design' || type === 'free_design_and_setup',
    waiveDesignPassFee:
      type === 'first_n_free_design' || type === 'free_design_and_setup',
    waiveSetupFee: type === 'free_design_and_setup',
    freePlantsBonusCount: type === 'free_plants_bonus' ? '2' : '',
    freePlantsBonusLabel:
      type === 'free_plants_bonus'
        ? '2 Free Hardy Plants (Snake Plant + Jade)'
        : '',
    discountPercent:
      type === 'discount_percent' || type === 'launch_offer' ? '15' : '',
    discountFlatAmount: type === 'discount_flat' ? '1000' : '',
    minOrderValue:
      type === 'free_plants_bonus' || type === 'discount_percent' || type === 'launch_offer'
        ? '4000'
        : '',
    maxDiscountAmount:
      type === 'discount_percent' || type === 'launch_offer' ? '2500' : '',
    maxTotalRedemptions: '200',
    validFrom: today,
    validUntil: plus90,
    badgeLabel: '',
  };
}

function offerToForm(offer: MarketingOffer): OfferFormState {
  return {
    title: offer.title,
    description: offer.description,
    code: offer.code,
    type: offer.type,
    enabled: offer.enabled,
    autoApply: offer.autoApply,
    newCustomersOnly: offer.newCustomersOnly,
    waiveDesignPassFee: offer.waiveDesignPassFee,
    waiveSetupFee: offer.waiveSetupFee,
    freePlantsBonusCount: offer.freePlantsBonusCount ? String(offer.freePlantsBonusCount) : '',
    freePlantsBonusLabel: offer.freePlantsBonusLabel || '',
    discountPercent: offer.discountPercent ? String(offer.discountPercent) : '',
    discountFlatAmount: offer.discountFlatAmount ? String(offer.discountFlatAmount) : '',
    minOrderValue: offer.minOrderValue ? String(offer.minOrderValue) : '',
    maxDiscountAmount: offer.maxDiscountAmount ? String(offer.maxDiscountAmount) : '',
    maxTotalRedemptions: String(offer.maxTotalRedemptions),
    validFrom: offer.validFrom || '',
    validUntil: offer.validUntil || '',
    badgeLabel: offer.badgeLabel || '',
  };
}

export default function OwnerOffersView({
  offers,
  redemptions,
  stats,
  onRefresh,
  onToast,
}: OwnerOffersViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOffer, setEditingOffer] = useState<MarketingOffer | null>(null);
  const [form, setForm] = useState<OfferFormState>(() => defaultFormForType());
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  function openCreateModal() {
    setEditingOffer(null);
    setForm(defaultFormForType('first_n_free_design'));
    setModalOpen(true);
  }

  function openEditModal(offer: MarketingOffer) {
    setEditingOffer(offer);
    setForm(offerToForm(offer));
    setModalOpen(true);
  }

  function handleTypeChange(nextType: MarketingOfferType) {
    setForm((prev) => ({
      ...prev,
      type: nextType,
      autoApply: nextType === 'first_n_free_design' ? true : prev.autoApply,
      newCustomersOnly:
        nextType === 'first_n_free_design' || nextType === 'free_design_and_setup'
          ? true
          : prev.newCustomersOnly,
      waiveDesignPassFee:
        nextType === 'first_n_free_design' || nextType === 'free_design_and_setup'
          ? true
          : false,
      waiveSetupFee: nextType === 'free_design_and_setup',
      freePlantsBonusCount:
        nextType === 'free_plants_bonus' && !prev.freePlantsBonusCount
          ? '2'
          : prev.freePlantsBonusCount,
      discountPercent:
        (nextType === 'discount_percent' || nextType === 'launch_offer') &&
        !prev.discountPercent
          ? '15'
          : prev.discountPercent,
      discountFlatAmount:
        nextType === 'discount_flat' && !prev.discountFlatAmount
          ? '1000'
          : prev.discountFlatAmount,
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        code: form.code.trim().toUpperCase(),
        type: form.type,
        enabled: form.enabled,
        autoApply: form.autoApply,
        newCustomersOnly: form.newCustomersOnly,
        waiveDesignPassFee: form.waiveDesignPassFee,
        waiveSetupFee: form.waiveSetupFee,
        freePlantsBonusCount: form.freePlantsBonusCount ? Number(form.freePlantsBonusCount) : 0,
        freePlantsBonusLabel: form.freePlantsBonusLabel.trim(),
        discountPercent: form.discountPercent ? Number(form.discountPercent) : 0,
        discountFlatAmount: form.discountFlatAmount ? Number(form.discountFlatAmount) : 0,
        minOrderValue: form.minOrderValue ? Number(form.minOrderValue) : 0,
        maxDiscountAmount: form.maxDiscountAmount ? Number(form.maxDiscountAmount) : 0,
        maxTotalRedemptions: Number(form.maxTotalRedemptions) || 200,
        validFrom: form.validFrom,
        validUntil: form.validUntil,
        badgeLabel: form.badgeLabel.trim(),
      };

      if (editingOffer) {
        await ownerApiFetch(`/api/owner/offers/${encodeURIComponent(editingOffer.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onToast(`Updated offer "${payload.code}".`);
      } else {
        await ownerApiFetch('/api/owner/offers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast(`Created offer "${payload.code}".`);
      }

      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save offer.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleEnabled(offer: MarketingOffer) {
    setBusyId(offer.id);
    try {
      await ownerApiFetch(`/api/owner/offers/${encodeURIComponent(offer.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !offer.enabled }),
      });
      onToast(
        `${offer.code} ${!offer.enabled ? 'enabled for customers' : 'paused'}.`
      );
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to toggle offer.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(offer: MarketingOffer) {
    setBusyId(offer.id);
    try {
      await ownerApiFetch(`/api/owner/offers/${encodeURIComponent(offer.id)}`, {
        method: 'DELETE',
      });
      onToast(`Removed offer "${offer.code}".`);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete offer.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  const remainingFree = Math.max(0, stats.freeDesignQuota - stats.freeDesignClaimed);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-medium text-[#1D241E]">
            Marketing Offers &amp; Growth Campaigns
          </h2>
          <p className="text-xs text-[#5C584F]">
            Launch free designs for your first N new users (verified by phone &amp; address), free plants bonuses, setup waivers, and promo codes.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#152F22] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          New Offer
        </button>
      </div>

      {/* KPI Summary Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">Active Campaigns</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#1D241E]">
            {stats.activeOffers}
          </div>
          <div className="mt-0.5 text-xs text-[#5C584F]">
            of {stats.totalOffers} total configured
          </div>
        </div>

        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">Free-Design Spots Left</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#1B3B2B]">
            {remainingFree}
          </div>
          <div className="mt-0.5 font-mono-tabular text-xs text-[#5C584F]">
            {stats.freeDesignClaimed} / {stats.freeDesignQuota} claimed
          </div>
        </div>

        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">Total Redemptions</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#1D241E]">
            {stats.totalRedemptions}
          </div>
          <div className="mt-0.5 text-xs text-[#5C584F]">
            Across passes &amp; garden orders
          </div>
        </div>

        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">Promo Value Granted</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#C25E3A]">
            {formatINR(stats.totalDiscountValue)}
          </div>
          <div className="mt-0.5 text-xs text-[#5C584F]">
            Tracked in redemption log
          </div>
        </div>
      </div>

      {/* Offers Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {offers.map((offer) => {
          const meta = OFFER_TYPE_META[offer.type] ?? OFFER_TYPE_META.launch_offer;
          const Icon = meta.icon;
          const pct =
            offer.maxTotalRedemptions > 0
              ? Math.min(100, Math.round((offer.usedRedemptions / offer.maxTotalRedemptions) * 100))
              : 0;
          const remaining = Math.max(0, offer.maxTotalRedemptions - offer.usedRedemptions);

          return (
            <article
              key={offer.id}
              className={`flex flex-col rounded-xl border bg-white p-5 transition ${
                offer.enabled ? 'border-[#DCD6C8]' : 'border-[#E9E4D8] opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded bg-[#F2F6F3] px-2 py-0.5 text-[11px] font-semibold text-[#1B3B2B]">
                      <Icon className="h-3 w-3" />
                      {meta.label}
                    </span>
                    <span className="rounded bg-[#EFECE5] px-2 py-0.5 font-mono-tabular text-[11px] font-bold text-[#1D241E]">
                      {offer.code}
                    </span>
                    {offer.newCustomersOnly && (
                      <span className="text-[11px] font-medium text-[#8F3E21]">
                        New users (phone + address)
                      </span>
                    )}
                  </div>
                  <h3 className="font-display text-lg font-medium text-[#1D241E]">
                    {offer.title}
                  </h3>
                </div>

                <button
                  type="button"
                  disabled={busyId === offer.id}
                  onClick={() => void handleToggleEnabled(offer)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    offer.enabled
                      ? 'border-[#B9D3C0] bg-[#EDF5EF] text-[#1B5E3A] hover:bg-[#E1EFE5]'
                      : 'border-[#DCD6C8] bg-[#FAF8F4] text-[#5C584F] hover:bg-[#EFECE5]'
                  }`}
                >
                  {offer.enabled ? 'Enabled' : 'Paused'}
                </button>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-[#5C584F]">
                {offer.description}
              </p>

              {/* Perk Summary */}
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#3C3933]">
                {offer.waiveDesignPassFee && (
                  <span className="inline-flex items-center gap-1 font-medium text-[#1B3B2B]">
                    <CheckCircle2 className="h-3 w-3" /> Free Design Pass (₹499 waived)
                  </span>
                )}
                {offer.waiveSetupFee && (
                  <span className="inline-flex items-center gap-1 font-medium text-[#1B3B2B]">
                    <CheckCircle2 className="h-3 w-3" /> Setup fee waived
                  </span>
                )}
                {offer.discountPercent ? (
                  <span className="font-medium text-[#1B3B2B]">
                    {offer.discountPercent}% off
                    {offer.maxDiscountAmount ? ` (up to ${formatINR(offer.maxDiscountAmount)})` : ''}
                  </span>
                ) : null}
                {offer.discountFlatAmount ? (
                  <span className="font-medium text-[#1B3B2B]">
                    {formatINR(offer.discountFlatAmount)} flat off
                  </span>
                ) : null}
                {offer.freePlantsBonusCount ? (
                  <span className="font-medium text-[#1B3B2B]">
                    +{offer.freePlantsBonusCount} free plants
                  </span>
                ) : null}
                {offer.minOrderValue ? (
                  <span className="text-[#7A7467]">
                    Min order {formatINR(offer.minOrderValue)}
                  </span>
                ) : null}
                {offer.autoApply && (
                  <span className="text-[#C25E3A] font-medium">Auto-applied</span>
                )}
              </div>

              {/* Quota Progress Bar */}
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#4A463E]">
                    Quota Usage ({remaining} left)
                  </span>
                  <span className="font-mono-tabular font-semibold text-[#1D241E]">
                    {offer.usedRedemptions} / {offer.maxTotalRedemptions}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#EFECE5]">
                  <div
                    className={`h-full rounded-full transition-all ${
                      pct >= 90 ? 'bg-[#C25E3A]' : 'bg-[#1B3B2B]'
                    }`}
                    style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }}
                  />
                </div>
              </div>

              {/* Footer Actions */}
              <div className="mt-4 flex items-center justify-between border-t border-[#EFECE5] pt-3 text-xs">
                <span className="text-[11px] text-[#7A7467]">
                  {offer.validUntil ? `Valid until ${formatShortDate(offer.validUntil)}` : 'No expiry'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(offer)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#DCD6C8] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1D241E] hover:bg-[#FAF8F4] whitespace-nowrap cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => void handleDelete(offer)}
                    aria-label={`Delete offer ${offer.code}`}
                    className="rounded-lg border border-[#E9C4B8] bg-[#FDF1EC] p-1.5 text-[#8F3E21] hover:bg-[#F9E4DC] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Redemption Audit Log */}
      <section className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
        <div className="border-b border-[#E4DFD4] bg-[#FAF8F4] px-5 py-3.5">
          <h3 className="font-display text-lg font-medium text-[#1D241E]">
            Recent Offer Redemptions
          </h3>
          <p className="text-xs text-[#5C584F]">
            Phone numbers are masked; normalized phone &amp; address hashes enforce 1-per-new-customer rules.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#EFECE5] text-[11px] font-medium uppercase tracking-wide text-[#7A7467]">
              <tr>
                <th className="px-5 py-2.5">Customer</th>
                <th className="px-5 py-2.5">Code</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Perk / Benefit</th>
                <th className="px-5 py-2.5 text-right">Value</th>
                <th className="px-5 py-2.5 text-right">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F0E9]">
              {redemptions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-[#7A7467]">
                    No offer redemptions recorded yet.
                  </td>
                </tr>
              ) : (
                redemptions.map((rec) => (
                  <tr key={rec.id} className="hover:bg-[#FCFBF8]">
                    <td className="px-5 py-3">
                      <div className="font-medium text-[#1D241E]">{rec.customerName}</div>
                      <div className="font-mono-tabular text-[11px] text-[#7A7467]">
                        {rec.phoneMasked} · {rec.city}
                      </div>
                    </td>
                    <td className="px-5 py-3 font-mono-tabular font-semibold text-[#1B3B2B]">
                      {rec.offerCode}
                    </td>
                    <td className="px-5 py-3 text-[#4A463E]">
                      {rec.redemptionType === 'design_pass' ? 'Design Pass' : 'Setup Order'}
                    </td>
                    <td className="px-5 py-3 text-[#4A463E]">
                      {rec.bonusSummary || rec.offerTitle}
                    </td>
                    <td className="px-5 py-3 text-right font-mono-tabular font-semibold text-[#C25E3A]">
                      {formatINR(rec.discountAmount)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono-tabular text-[#5C584F]">
                      {rec.relatedId}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={editingOffer ? 'Edit marketing offer' : 'Create marketing offer'}
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-[#FAF8F4] shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-white px-5 py-4">
              <div>
                <h3 className="font-display text-lg font-medium text-[#1D241E]">
                  {editingOffer ? `Edit Offer (${editingOffer.code})` : 'Create Marketing Offer'}
                </h3>
                <p className="text-xs text-[#5C584F]">
                  Configure customer limits, eligibility rules, and discounts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close offer modal"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Campaign Type</span>
                  <select
                    value={form.type}
                    onChange={(e) => handleTypeChange(e.target.value as MarketingOfferType)}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs text-[#1D241E]"
                  >
                    {Object.entries(OFFER_TYPE_META).map(([key, meta]) => (
                      <option key={key} value={key}>
                        {meta.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Offer Code *</span>
                  <input
                    required
                    value={form.code}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                      }))
                    }
                    placeholder="e.g. FIRST200"
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs uppercase text-[#1D241E]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-semibold text-[#1D241E]">Offer Title *</span>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g. First 200 New Users — 1 Free Design"
                  className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs text-[#1D241E]"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-[#1D241E]">Customer-Facing Description</span>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Explain what customers get and any conditions."
                  className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs text-[#1D241E]"
                />
              </label>

              {/* Toggles */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 rounded-xl border border-[#E4DFD4] bg-white p-3.5">
                {[
                  { key: 'enabled', label: 'Offer enabled immediately' },
                  { key: 'newCustomersOnly', label: 'New customers only (phone + address)' },
                  { key: 'autoApply', label: 'Auto-apply on eligible design pass' },
                  { key: 'waiveDesignPassFee', label: 'Waive ₹499 Design Pass fee' },
                  { key: 'waiveSetupFee', label: 'Waive setup / labor fee' },
                ].map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form[opt.key as keyof OfferFormState])}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#1B3B2B]"
                    />
                    <span className="text-[#2A302A]">{opt.label}</span>
                  </label>
                ))}
              </div>

              {/* Numeric Limits */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Quota Cap (e.g. 200) *</span>
                  <input
                    required
                    type="number"
                    min={editingOffer ? editingOffer.usedRedemptions : 1}
                    max={100000}
                    value={form.maxTotalRedemptions}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, maxTotalRedemptions: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Discount %</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={form.discountPercent}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, discountPercent: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Flat Off (₹)</span>
                  <input
                    type="number"
                    min={0}
                    value={form.discountFlatAmount}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, discountFlatAmount: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Min Order (₹)</span>
                  <input
                    type="number"
                    min={0}
                    value={form.minOrderValue}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, minOrderValue: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Max Discount (₹)</span>
                  <input
                    type="number"
                    min={0}
                    value={form.maxDiscountAmount}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, maxDiscountAmount: e.target.value }))
                    }
                    placeholder="No cap"
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Free Plants Count</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={form.freePlantsBonusCount}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, freePlantsBonusCount: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs"
                  />
                </label>
              </div>

              {Number(form.freePlantsBonusCount) > 0 && (
                <label className="block space-y-1">
                  <span className="font-semibold text-[#1D241E]">Free Plants Bonus Label</span>
                  <input
                    value={form.freePlantsBonusLabel}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, freePlantsBonusLabel: e.target.value }))
                    }
                    placeholder="e.g. 2 Free Hardy Plants (Snake Plant + Jade)"
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs"
                  />
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Valid From</span>
                  <input
                    type="date"
                    value={form.validFrom}
                    onChange={(e) => setForm((prev) => ({ ...prev, validFrom: e.target.value }))}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[#1D241E]">Valid Until</span>
                  <input
                    type="date"
                    value={form.validUntil}
                    onChange={(e) => setForm((prev) => ({ ...prev, validUntil: e.target.value }))}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-xs"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E4DFD4] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#DCD6C8] bg-white px-3.5 py-2 text-xs font-medium text-[#3C3933] hover:bg-[#EFECE5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1B3B2B] px-4 py-2 text-xs font-medium text-white hover:bg-[#152F22] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingOffer ? 'Save Changes' : 'Create Offer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
