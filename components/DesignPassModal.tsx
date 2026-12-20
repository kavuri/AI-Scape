'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  Gift,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  getDesignPassFee,
  getExtraModificationFee,
  getUnlimitedModificationsFee,
  PRICING_POLICY,
} from '@/lib/pricingPolicy';
import type { CustomerDesignPassView, PublicMarketingOffer } from '@/lib/types';

interface DesignPassModalProps {
  mode: 'unlock' | 'upgrade_mods';
  photoKey: string;
  photoLabel: string;
  activePass?: CustomerDesignPassView | null;
  activeFreeOffer?: PublicMarketingOffer | null;
  defaultPhone?: string;
  defaultName?: string;
  defaultCity?: string;
  visitorId: string | null;
  currencyCode?: string;
  currencySymbol?: string;
  onClose: () => void;
  onPassUpdated: (pass: CustomerDesignPassView) => void;
}

export function DesignPassModal({
  mode,
  photoKey,
  photoLabel,
  activePass,
  activeFreeOffer = null,
  defaultPhone = '',
  defaultName = '',
  defaultCity = 'Bengaluru, India',
  visitorId,
  currencyCode = 'INR',
  currencySymbol = '₹',
  onClose,
  onPassUpdated,
}: DesignPassModalProps) {
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'Card' | 'NetBanking'>('UPI');
  const [selectedPack, setSelectedPack] = useState<'single' | 'unlimited'>('unlimited');
  const [claimMode, setClaimMode] = useState<'free_offer' | 'paid'>(
    activeFreeOffer ? 'free_offer' : 'paid'
  );
  const [offerPhone, setOfferPhone] = useState(defaultPhone);
  const [offerAddress, setOfferAddress] = useState('');
  const [offerCode, setOfferCode] = useState(activeFreeOffer?.code || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passFee = getDesignPassFee(currencyCode);
  const singleModFee = getExtraModificationFee(currencyCode);
  const unlimitedModFee = getUnlimitedModificationsFee(currencyCode);

  async function handleConfirm() {
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'unlock' && claimMode === 'free_offer') {
        if (!offerPhone.trim()) {
          setError('Please enter your phone number to verify new-customer eligibility.');
          setSubmitting(false);
          return;
        }
        if (activeFreeOffer?.newCustomersOnly && offerAddress.trim().length < 6) {
          setError('Please enter your installation address to claim this new-customer offer.');
          setSubmitting(false);
          return;
        }
      }

      const payload =
        mode === 'unlock'
          ? claimMode === 'free_offer'
            ? {
                action: 'purchase',
                visitorId,
                photoKey,
                photoLabel,
                currencyCode,
                currencySymbol,
                paymentMethod,
                claimFreeOffer: true,
                offerCode: offerCode.trim().toUpperCase() || null,
                phone: offerPhone.trim(),
                address: offerAddress.trim(),
                city: defaultCity,
                customerName: defaultName || undefined,
              }
            : {
                action: 'purchase',
                visitorId,
                photoKey,
                photoLabel,
                currencyCode,
                currencySymbol,
                paymentMethod,
              }
          : {
              action: 'upgrade_modifications',
              visitorId,
              passId: activePass?.passId,
              pack: selectedPack,
            };

      const res = await fetch('/api/customer/design-pass', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        pass?: CustomerDesignPassView;
        error?: string;
      };

      if (!res.ok || !data.pass) {
        setError(data.error || 'Could not complete Design Pass request.');
        return;
      }

      onPassUpdated(data.pass);
    } catch {
      setError('Network error while activating Design Pass.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181C18]/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Refundable Design Pass"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xl">
        <div className="flex items-start justify-between border-b border-[#E4DFD4] bg-white px-6 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C25E3A]">
              {mode === 'unlock'
                ? claimMode === 'free_offer' && activeFreeOffer
                  ? `${activeFreeOffer.remainingRedemptions} of ${activeFreeOffer.maxTotalRedemptions} Free Spots Left`
                  : '1 Photo · 100% Refundable on Booking'
                : 'Additional Design Modifications'}
            </p>
            <h2 className="font-display text-xl font-medium text-[#181C18]">
              {mode === 'unlock'
                ? claimMode === 'free_offer' && activeFreeOffer
                  ? 'Claim 1 Free Design Pass'
                  : `Unlock Design Pass (${currencySymbol}${passFee})`
                : 'Add More AI Modifications'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close design pass modal"
            className="rounded-lg p-1.5 text-[#5A635B] hover:bg-[#EFECE4]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5 text-xs text-[#3C3933]">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-900">
              {error}
            </div>
          )}

          {mode === 'unlock' ? (
            <>
              {activeFreeOffer && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setClaimMode('free_offer');
                      setError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                      claimMode === 'free_offer'
                        ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                        : 'border-[#DCD6C8] bg-white text-[#3C3933] hover:border-[#1B3B2B]'
                    }`}
                  >
                    <Gift className="h-3.5 w-3.5" />
                    Free Offer (₹0)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClaimMode('paid');
                      setError(null);
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                      claimMode === 'paid'
                        ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                        : 'border-[#DCD6C8] bg-white text-[#3C3933] hover:border-[#1B3B2B]'
                    }`}
                  >
                    Pay {currencySymbol}{passFee} Refundable
                  </button>
                </div>
              )}

              {claimMode === 'free_offer' && activeFreeOffer ? (
                <div className="space-y-3 rounded-xl border border-[#C6DBC9] bg-[#F2F7F3] p-4">
                  <div className="space-y-1 text-[#1B3B2B]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">{activeFreeOffer.title}</span>
                      <span className="rounded bg-white px-2 py-0.5 font-mono-tabular text-[10px] font-bold text-[#1B3B2B] border border-[#C6DBC9]">
                        {activeFreeOffer.code}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#2F533D]">
                      {activeFreeOffer.description}
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <label className="block space-y-1">
                      <span className="font-semibold text-[#181C18]">
                        Mobile Phone Number *
                      </span>
                      <Input
                        value={offerPhone}
                        onChange={(e) => setOfferPhone(e.target.value)}
                        placeholder="+91 98450 12345"
                        className="h-9 bg-white text-xs font-mono-tabular"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-semibold text-[#181C18]">
                        Installation Address * (1 free design per address)
                      </span>
                      <Input
                        value={offerAddress}
                        onChange={(e) => setOfferAddress(e.target.value)}
                        placeholder="Flat / Villa no., Building, Neighborhood"
                        className="h-9 bg-white text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-semibold text-[#181C18]">Offer Code</span>
                      <Input
                        value={offerCode}
                        onChange={(e) =>
                          setOfferCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                        }
                        placeholder="FIRST200"
                        className="h-9 bg-white text-xs font-mono-tabular uppercase"
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-[#D8E2DA] bg-[#F2F6F3] p-4 space-y-2 text-[#1B3B2B]">
                    <div className="flex items-center gap-2 font-semibold">
                      <Sparkles className="h-4 w-4" />
                      <span>What your {currencySymbol}{passFee} Design Pass covers</span>
                    </div>
                    <ul className="space-y-1.5 text-[12px] pl-1">
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                        <span>
                          <strong>1 complete landscape project</strong> tied to photo{' '}
                          <span className="font-medium">&ldquo;{photoLabel}&rdquo;</span>
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                        <span>
                          <strong>{PRICING_POLICY.freeModificationsPerPhoto} free AI modifications</strong>{' '}
                          to refine plants, layout, pots, lighting, or budget
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                        <span>
                          <strong>Unlimited free item &amp; quantity edits</strong> with live cost and setup-time updates
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                        <span>
                          <strong>100% refunded on booking:</strong> {currencySymbol}{passFee} is automatically deducted from your 20% booking token
                        </span>
                      </li>
                    </ul>
                  </div>

                  <div className="space-y-2">
                    <p className="font-semibold text-[#181C18]">Select payment method</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['UPI', 'Card', 'NetBanking'] as const).map((pm) => (
                        <button
                          key={pm}
                          type="button"
                          onClick={() => setPaymentMethod(pm)}
                          className={`rounded-xl border px-3 py-2.5 text-center font-medium transition cursor-pointer ${
                            paymentMethod === pm
                              ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                              : 'border-[#DCD6C8] bg-white text-[#3C3933] hover:border-[#1B3B2B]'
                          }`}
                        >
                          {pm}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-[#4A463E]">
                Your free AI edits for this photo are used up. Item &amp; quantity adjustments remain{' '}
                <strong>free and unlimited</strong>, or pick an AI edit pack:
              </p>

              <button
                type="button"
                onClick={() => setSelectedPack('single')}
                className={`flex w-full items-center justify-between rounded-xl border p-4 text-left transition cursor-pointer ${
                  selectedPack === 'single'
                    ? 'border-[#1B3B2B] bg-[#F2F6F3]'
                    : 'border-[#DCD6C8] bg-white hover:border-[#1B3B2B]'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-[#181C18]">
                    +1 AI Design Modification
                  </p>
                  <p className="text-[11px] text-[#5C584F] mt-0.5">
                    Good for one targeted layout or plant swap
                  </p>
                </div>
                <span className="font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                  {currencySymbol}{singleModFee}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedPack('unlimited')}
                className={`flex w-full items-center justify-between rounded-xl border p-4 text-left transition cursor-pointer ${
                  selectedPack === 'unlimited'
                    ? 'border-[#1B3B2B] bg-[#F2F6F3]'
                    : 'border-[#DCD6C8] bg-white hover:border-[#1B3B2B]'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-[#181C18]">
                    Unlimited AI Modifications (This Photo)
                  </p>
                  <p className="text-[11px] text-[#5C584F] mt-0.5">
                    Explore as many layouts, lighting styles, and plant mixes as you like
                  </p>
                </div>
                <span className="font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                  {currencySymbol}{unlimitedModFee}
                </span>
              </button>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl border border-[#E8D4B8] bg-[#FDF7EE] px-3.5 py-2.5 text-[11px] text-[#6C4718]">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#B46916]" />
            <span>
              {mode === 'unlock' && claimMode === 'free_offer'
                ? 'Offer eligibility is strictly checked once per normalized phone number and address on our server.'
                : 'Simulated demo checkout — no real card or bank details are collected or charged.'}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[#E4DFD4] bg-white px-6 py-4">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={submitting}
            onClick={() => void handleConfirm()}
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Activating...
              </>
            ) : mode === 'unlock' ? (
              claimMode === 'free_offer' && activeFreeOffer ? (
                'Claim Free Design Pass (₹0)'
              ) : (
                `Pay ${currencySymbol}${passFee} Refundable Design Pass`
              )
            ) : selectedPack === 'unlimited' ? (
              `Unlock Unlimited (${currencySymbol}${unlimitedModFee})`
            ) : (
              `Add 1 Modification (${currencySymbol}${singleModFee})`
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
