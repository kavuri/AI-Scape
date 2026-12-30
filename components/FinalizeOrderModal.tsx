'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Gift,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  calculateSetupEstimate,
  computeTokenAmount,
  CONTRACT_TERMS_AND_DISCLAIMERS,
  PRICING_POLICY,
} from '@/lib/pricingPolicy';
import type {
  BookableSlotOption,
  CostLineItem,
  CustomerDesignPassView,
  DispatchedWorkOrder,
  LandscapeOptionItem,
  NurseryPlace,
  OfferEvaluationResult,
  PublicMarketingOffer,
  WhatsAppMessageRecord,
} from '@/lib/types';

interface FinalizeOrderModalProps {
  option: LandscapeOptionItem | null;
  city: string;
  existingOrder?: DispatchedWorkOrder | null;
  verifiedNurseries?: NurseryPlace[];
  defaultCustomerName?: string;
  defaultCustomerPhone?: string;
  defaultCustomerEmail?: string;
  activeDesignPass?: CustomerDesignPassView | null;
  visitorId?: string | null;
  onClose: () => void;
  onLeaveFeedback?: (order: DispatchedWorkOrder) => void;
  onOrderDispatched: (
    order: DispatchedWorkOrder,
    whatsappNotification?: WhatsAppMessageRecord | null
  ) => void;
}

const PAYMENT_METHODS: Array<{
  id: 'UPI' | 'Card' | 'NetBanking';
  label: string;
  hint: string;
}> = [
  { id: 'UPI', label: 'UPI / Instant Pay', hint: 'Instant token receipt' },
  { id: 'Card', label: 'Debit / Credit Card', hint: 'Simulated demo checkout' },
  { id: 'NetBanking', label: 'NetBanking', hint: 'Direct bank transfer' },
];

function downloadWorkOrderSummary(order: DispatchedWorkOrder) {
  const lines = [
    `AI SCAPE — GARDENER LANDSCAPING WORK ORDER`,
    `==========================================`,
    `Work Order ID: ${order.orderId}`,
    `Status:        ${order.status}`,
    `Dispatched At: ${new Date(order.createdAt).toLocaleString()}`,
    ``,
    `SELECTED DESIGN`,
    `Option:        ${order.optionTitle} (${order.styleLabel})`,
    `City:          ${order.city}`,
    `Partner:       ${order.gardenerPartner}`,
    order.leadDays ? `Arrival Lead:  ${order.leadDays} days` : '',
    order.setupTimeLabel ? `Setup Time:    ${order.setupTimeLabel}` : '',
    ``,
    `CUSTOMER & SITE SCHEDULE`,
    `Customer:      ${order.customerName}`,
    `Phone:         ${order.customerPhone}`,
    order.customerEmail ? `Email:         ${order.customerEmail}` : '',
    `Site Address:  ${order.siteAddress}`,
    `Install Date:  ${order.preferredDate}`,
    `Time Slot:     ${order.preferredSlot}`,
    order.specialNotes ? `Notes:         ${order.specialNotes}` : '',
    ``,
    `ITEMIZED BILL OF MATERIALS`,
    ...order.items.map(
      (item, idx) =>
        `${idx + 1}. ${item.item} [${item.category}] x${item.quantity} @ ${order.currencySymbol}${item.unitPrice.toLocaleString()} = ${order.currencySymbol}${item.totalPrice.toLocaleString()}`
    ),
    ``,
    `PAYMENT LEDGER`,
    `Total Scaping Estimate:  ${order.currencySymbol}${order.totalAmount.toLocaleString()} (${order.currencyCode})`,
    `20% Booking Token:       ${order.currencySymbol}${order.tokenPaid.toLocaleString()}`,
    order.designPassCredit
      ? `Design Pass Refunded:    -${order.currencySymbol}${order.designPassCredit.toLocaleString()}`
      : '',
    `Net Token Paid Now:      ${order.currencySymbol}${(order.netTokenPaid ?? order.tokenPaid).toLocaleString()} via ${order.paymentMethod} (Demo)`,
    `Balance on Completion:   ${order.currencySymbol}${order.balanceOnCompletion.toLocaleString()}`,
    order.contractAccepted ? `Contract Terms:          Accepted` : '',
  ].filter(Boolean);

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${order.orderId}-AI-Scape-Work-Order.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function FinalizeOrderModal({
  option,
  city,
  existingOrder = null,
  verifiedNurseries = [],
  defaultCustomerName = '',
  defaultCustomerPhone = '',
  defaultCustomerEmail = '',
  activeDesignPass = null,
  visitorId = null,
  onClose,
  onLeaveFeedback,
  onOrderDispatched,
}: FinalizeOrderModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [dispatchedOrder, setDispatchedOrder] =
    useState<DispatchedWorkOrder | null>(existingOrder);

  // Editable bill of materials
  const [editableItems, setEditableItems] = useState<
    Array<CostLineItem & { excluded?: boolean }>
  >(() =>
    option
      ? option.costItems.map((item) => ({
          ...item,
          excluded: Boolean(item.excluded),
        }))
      : []
  );

  // Partner selection
  const defaultPartner = `AI Scape Certified Gardening Company — ${city}`;
  const partnerOptions = useMemo(() => {
    const list = [defaultPartner];
    for (const nursery of verifiedNurseries.slice(0, 4)) {
      const label = `${nursery.name}${nursery.rating ? ` (${nursery.rating}★)` : ''}`;
      if (!list.includes(label)) list.push(label);
    }
    return list;
  }, [defaultPartner, verifiedNurseries]);

  const [selectedPartner, setSelectedPartner] = useState(defaultPartner);
  const [customPartnerName, setCustomPartnerName] = useState('');

  // Customer contact & live available slot state
  const [customerName, setCustomerName] = useState(defaultCustomerName);
  const [customerPhone, setCustomerPhone] = useState(defaultCustomerPhone);
  const [customerEmail, setCustomerEmail] = useState(defaultCustomerEmail);
  const [siteAddress, setSiteAddress] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredSlot, setPreferredSlot] = useState('Morning (9:00 AM – 12:00 PM)');
  const [specialNotes, setSpecialNotes] = useState('');

  const [availableDays, setAvailableDays] = useState<BookableSlotOption[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  // Contract & token payment state
  const [contractAccepted, setContractAccepted] = useState(false);
  const [showFullContract, setShowFullContract] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<
    'UPI' | 'Card' | 'NetBanking'
  >('UPI');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeItems = useMemo(
    () => editableItems.filter((item) => !item.excluded && item.quantity > 0),
    [editableItems]
  );

  const totalAmount = useMemo(
    () => activeItems.reduce((sum, item) => sum + item.totalPrice, 0),
    [activeItems]
  );

  const currencyCode = option?.currencyCode || dispatchedOrder?.currencyCode || 'INR';
  const currencySymbol =
    option?.currencySymbol || dispatchedOrder?.currencySymbol || '₹';

  // Live Setup Time (Z) and Lead Days (Y) calculation
  const setupEstimate = useMemo(
    () => calculateSetupEstimate(editableItems, totalAmount),
    [editableItems, totalAmount]
  );

  // Marketing offer / promo code state
  const [publicOffers, setPublicOffers] = useState<PublicMarketingOffer[]>([]);
  const [offerCodeInput, setOfferCodeInput] = useState('');
  const [appliedOffer, setAppliedOffer] = useState<OfferEvaluationResult | null>(null);
  const [offerError, setOfferError] = useState<string | null>(null);
  const [checkingOffer, setCheckingOffer] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/customer/offers')
      .then((res) => (res.ok ? res.json() : { offers: [] }))
      .then((data: { offers?: PublicMarketingOffer[] }) => {
        if (!active || !Array.isArray(data.offers)) return;
        setPublicOffers(
          data.offers.filter(
            (o) =>
              o.waiveSetupFee ||
              (o.discountPercent ?? 0) > 0 ||
              (o.discountFlatAmount ?? 0) > 0 ||
              (o.freePlantsBonusCount ?? 0) > 0
          )
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const applyOfferCode = async (overrideCode?: string) => {
    const code = (overrideCode ?? offerCodeInput).trim().toUpperCase();
    if (!code) {
      setOfferError('Enter an offer code to apply.');
      return;
    }
    setCheckingOffer(true);
    setOfferError(null);
    try {
      const res = await fetch('/api/customer/offers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        body: JSON.stringify({
          context: 'order',
          offerCode: code,
          phone: customerPhone.trim(),
          address: siteAddress.trim(),
          items: activeItems.map(({ excluded: _excluded, ...rest }) => rest),
          orderSubtotal: totalAmount,
          currencyCode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as OfferEvaluationResult & {
        error?: string;
      };
      if (!res.ok || !data.eligible) {
        setAppliedOffer(null);
        setOfferError(data.reason || data.error || 'Offer code is not eligible.');
        return;
      }
      setOfferCodeInput(code);
      setAppliedOffer(data);
    } catch {
      setOfferError('Unable to validate offer code right now.');
    } finally {
      setCheckingOffer(false);
    }
  };

  const offerDiscountAmount = appliedOffer?.eligible ? appliedOffer.discountAmount : 0;
  const discountedTotalAmount = Math.max(0, totalAmount - offerDiscountAmount);

  // 20% Token Deposit minus refundable Design Pass fee (0 if claimed via free offer)
  const grossTokenAmount = useMemo(
    () => computeTokenAmount(discountedTotalAmount, currencyCode),
    [discountedTotalAmount, currencyCode]
  );
  const designPassCredit =
    activeDesignPass && activeDesignPass.status === 'active'
      ? Math.min(grossTokenAmount, activeDesignPass.feePaid)
      : 0;
  const netTokenPayable = Math.max(0, grossTokenAmount - designPassCredit);
  const balanceOnCompletion = Math.max(0, discountedTotalAmount - grossTokenAmount);

  // Fetch live bookable slots matched to project scale & setup duration when entering Step 2
  useEffect(() => {
    if (step !== 2 || dispatchedOrder) return;
    let active = true;
    setLoadingSlots(true);
    fetch(
      `/api/customer/slots?scale=${encodeURIComponent(setupEstimate.scale)}&leadDays=${setupEstimate.leadDays}&setupDays=${setupEstimate.setupDays}&setupHours=${setupEstimate.setupHours}`
    )
      .then((res) => (res.ok ? res.json() : { days: [] }))
      .then((data: { days?: BookableSlotOption[] }) => {
        if (!active) return;
        const days = Array.isArray(data.days) ? data.days : [];
        setAvailableDays(days);
        const selectionStillValid = days.some(
          (d) =>
            d.date === preferredDate &&
            d.slots.some((s) => s.label === preferredSlot && s.available)
        );
        if (!selectionStillValid && days.length > 0) {
          const firstWithSlot =
            days.find((d) => d.slots.some((s) => s.available)) || days[0];
          const firstSlot =
            firstWithSlot.slots.find((s) => s.available) ||
            firstWithSlot.slots[0];
          if (firstWithSlot && firstSlot) {
            setPreferredDate(firstWithSlot.date);
            setPreferredSlot(firstSlot.label);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [
    step,
    setupEstimate.scale,
    setupEstimate.leadDays,
    setupEstimate.setupDays,
    setupEstimate.setupHours,
    dispatchedOrder,
  ]);

  const updateItemQty = (index: number, delta: number) => {
    setEditableItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const nextQty = Math.max(1, item.quantity + delta);
        return {
          ...item,
          excluded: false,
          quantity: nextQty,
          totalPrice: nextQty * item.unitPrice,
        };
      })
    );
  };

  const toggleExcludeItem = (index: number) => {
    setEditableItems((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, excluded: !item.excluded } : item
      )
    );
  };

  const handleContinueFromStep1 = () => {
    if (activeItems.length === 0) {
      setFormError('Keep at least one item in your landscaping scope.');
      return;
    }
    setFormError(null);
    setStep(2);
  };

  const handleContinueFromStep2 = () => {
    if (!customerName.trim() || !customerPhone.trim() || !siteAddress.trim()) {
      setFormError(
        'Please fill in your name, phone number, and site installation address.'
      );
      return;
    }
    if (!preferredDate) {
      setFormError('Please select an available installation slot.');
      return;
    }
    setFormError(null);
    setStep(3);
  };

  const handleDispatchOrder = async () => {
    if (!option || submitting) return;
    if (!contractAccepted) {
      setFormError(
        'Please read and accept the contract terms and disclaimers to place your order.'
      );
      return;
    }
    setSubmitting(true);
    setFormError(null);

    const finalPartner =
      selectedPartner === '__custom__'
        ? customPartnerName.trim() || defaultPartner
        : selectedPartner;

    try {
      const res = await fetch('/api/work-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city,
          optionTitle: option.title,
          styleLabel: option.styleLabel,
          afterImageUrl: option.afterImageUrl,
          beforeImageUrl: option.beforeImageUrl,
          gardenerPartner: finalPartner,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim() || null,
          siteAddress: siteAddress.trim(),
          preferredDate,
          preferredSlot,
          specialNotes: specialNotes.trim() || undefined,
          paymentMethod,
          currencyCode,
          currencySymbol,
          items: activeItems.map(({ excluded: _excluded, ...rest }) => rest),
          designPassId:
            activeDesignPass && activeDesignPass.status === 'active'
              ? activeDesignPass.passId
              : null,
          visitorId,
          contractAccepted: true,
          offerCode: appliedOffer?.eligible ? appliedOffer.offer?.code || null : null,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        workOrder?: DispatchedWorkOrder;
        whatsappNotification?: WhatsAppMessageRecord | null;
        error?: string;
      };

      if (!res.ok || !payload.workOrder) {
        setFormError(
          payload.error || 'Could not dispatch gardening work order.'
        );
        return;
      }

      setDispatchedOrder(payload.workOrder);
      onOrderDispatched(payload.workOrder, payload.whatsappNotification);
    } catch {
      setFormError('Network error while dispatching work order. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!option && !dispatchedOrder) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181C18]/50 p-3 sm:p-5 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Finalize Landscaping Option & Book Gardener"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-[#E6E0D5] bg-white px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C25E3A]">
              {dispatchedOrder
                ? 'Gardener Work Order Confirmed'
                : 'Finalize Scape & Book Installation'}
            </p>
            <h2 className="font-display text-xl font-medium text-[#181C18]">
              {dispatchedOrder
                ? `${dispatchedOrder.orderId} · ${dispatchedOrder.optionTitle}`
                : option?.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[#5A635B] hover:bg-[#EFECE4] hover:text-[#181C18] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Stepper (Checkout Mode Only) */}
        {!dispatchedOrder && (
          <div className="grid grid-cols-3 border-b border-[#E6E0D5] bg-[#FAF8F4] px-5 py-2.5 text-xs">
            {[
              { num: 1 as const, label: '1. Scope & Time' },
              { num: 2 as const, label: '2. Choose Slot' },
              { num: 3 as const, label: '3. Terms & 20% Token' },
            ].map((s) => (
              <div
                key={s.num}
                className={`flex items-center gap-2 font-medium ${
                  step === s.num
                    ? 'text-[#1B3B2B]'
                    : step > s.num
                      ? 'text-[#216342]'
                      : 'text-[#8C948C]'
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                    step === s.num
                      ? 'bg-[#1B3B2B] text-white'
                      : step > s.num
                        ? 'bg-[#E4EFE8] text-[#1B3B2B]'
                        : 'bg-[#E8E3D9] text-[#6B746C]'
                  }`}
                >
                  {step > s.num ? '✓' : s.num}
                </span>
                <span className="truncate">{s.label}</span>
              </div>
            ))}
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {formError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {dispatchedOrder ? (
            /* Dispatched Work Order Receipt */
            <div className="space-y-4">
              <div className="flex items-start gap-3.5 rounded-2xl border border-[#CBE0D1] bg-[#F1F8F3] p-4">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-[#1B5E3A] mt-0.5" />
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-[#153C27]">
                    Order Placed — Gardener Dispatched
                  </p>
                  <p className="text-xs leading-relaxed text-[#2C553E]">
                    A gardener will reach your place with the items and set up the space as per your design in{' '}
                    <strong>{dispatchedOrder.leadDays || setupEstimate.leadDays} days</strong>{' '}
                    (slot: <strong>{dispatchedOrder.preferredDate} · {dispatchedOrder.preferredSlot}</strong>).
                    Installation will take approx.{' '}
                    <strong>{dispatchedOrder.setupTimeLabel || setupEstimate.setupLabel}</strong>.
                  </p>
                </div>
              </div>

              {/* Notification Channels Confirmation */}
              {dispatchedOrder.notificationChannels && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
                  <div className="flex items-center gap-2 rounded-xl border border-[#E4DFD4] bg-white px-3 py-2.5">
                    <MessageCircle className="h-4 w-4 shrink-0 text-[#1B5E3A]" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#181C18]">WhatsApp</div>
                      <div className="truncate text-[11px] text-[#5B635C]">
                        {dispatchedOrder.notificationChannels.whatsapp === 'sent'
                          ? 'Sent live'
                          : 'Queued (sandbox link)'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-[#E4DFD4] bg-white px-3 py-2.5">
                    <Mail className="h-4 w-4 shrink-0 text-[#1B3B2B]" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#181C18]">Email</div>
                      <div className="truncate text-[11px] text-[#5B635C]">
                        {dispatchedOrder.notificationChannels.email === 'sent'
                          ? 'Confirmation sent'
                          : dispatchedOrder.notificationChannels.email === 'missing_email'
                            ? 'Add email in profile'
                            : 'Queued (SMTP pending)'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-[#E4DFD4] bg-white px-3 py-2.5">
                    <MessageSquare className="h-4 w-4 shrink-0 text-[#C25E3A]" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#181C18]">SMS</div>
                      <div className="truncate text-[11px] text-[#5B635C]">
                        {dispatchedOrder.notificationChannels.sms === 'sent'
                          ? 'Sent via SMS'
                          : 'Queued (SMS setup)'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-[160px_minmax(0,1fr)] rounded-2xl border border-[#E4DFD4] bg-white p-4">
                {(dispatchedOrder.afterImageUrl ||
                  dispatchedOrder.beforeImageUrl) && (
                  <img
                    src={
                      dispatchedOrder.afterImageUrl ||
                      dispatchedOrder.beforeImageUrl
                    }
                    alt={dispatchedOrder.optionTitle}
                    className="aspect-[4/3] w-full rounded-xl object-cover border border-[#EFECE4]"
                  />
                )}
                <div className="space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#181C18]">
                      {dispatchedOrder.optionTitle}
                    </span>
                    <span className="rounded bg-[#EFECE4] px-2 py-0.5 text-[11px] font-medium text-[#1B3B2B]">
                      {dispatchedOrder.orderId}
                    </span>
                  </div>
                  <p className="text-[#525B53]">
                    <strong>Gardener Partner:</strong> {dispatchedOrder.gardenerPartner}
                  </p>
                  <p className="text-[#525B53]">
                    <strong>Customer:</strong> {dispatchedOrder.customerName} ({dispatchedOrder.customerPhone})
                  </p>
                  <p className="text-[#525B53]">
                    <strong>Site:</strong> {dispatchedOrder.siteAddress}
                  </p>
                  <p className="text-[#525B53]">
                    <strong>Schedule:</strong> {dispatchedOrder.preferredDate} · {dispatchedOrder.preferredSlot}
                  </p>
                </div>
              </div>

              {/* Payment Ledger */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white overflow-hidden">
                <div className="border-b border-[#EFECE4] bg-[#FCFBF8] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-[#5B635C]">
                  Payment Ledger
                </div>
                <div className="px-4 py-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#4A534B]">
                    <span>Total Scaping Estimate ({dispatchedOrder.items.length} items)</span>
                    <span className="font-mono-tabular font-semibold text-[#181C18]">
                      {dispatchedOrder.currencySymbol}
                      {dispatchedOrder.totalAmount.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#4A534B]">
                    <span>20% Booking Token</span>
                    <span className="font-mono-tabular font-medium text-[#181C18]">
                      {dispatchedOrder.currencySymbol}
                      {dispatchedOrder.tokenPaid.toLocaleString()}
                    </span>
                  </div>
                  {(dispatchedOrder.offerDiscountAmount ?? 0) > 0 && (
                    <div className="flex justify-between text-[#1B5E3A] font-medium">
                      <span>Offer Discount ({dispatchedOrder.appliedOfferCode})</span>
                      <span className="font-mono-tabular">
                        −{dispatchedOrder.currencySymbol}
                        {dispatchedOrder.offerDiscountAmount!.toLocaleString()}
                      </span>
                    </div>
                  )}
                  {dispatchedOrder.freePlantsBonusSummary && (
                    <div className="flex justify-between text-[#1B5E3A] font-medium">
                      <span>Bonus Included</span>
                      <span>{dispatchedOrder.freePlantsBonusSummary}</span>
                    </div>
                  )}
                  {(dispatchedOrder.designPassCredit ?? 0) > 0 && (
                    <div className="flex justify-between text-[#1B5E3A] font-medium">
                      <span>Refundable Design Pass Credited</span>
                      <span className="font-mono-tabular">
                        −{dispatchedOrder.currencySymbol}
                        {dispatchedOrder.designPassCredit!.toLocaleString()}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#C25E3A] font-semibold">
                    <span>Net Token Paid Now ({dispatchedOrder.paymentMethod} · Demo)</span>
                    <span className="font-mono-tabular">
                      {dispatchedOrder.currencySymbol}
                      {(dispatchedOrder.netTokenPaid ?? dispatchedOrder.tokenPaid).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#E4DFD4] pt-1.5 font-semibold text-[#181C18]">
                    <span>Balance Payable on Completion</span>
                    <span className="font-mono-tabular">
                      {dispatchedOrder.currencySymbol}
                      {dispatchedOrder.balanceOnCompletion.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : step === 1 && option ? (
            /* Step 1: Customize Items, Live Setup Time & Cost */
            <div className="space-y-4">
              {/* Chosen Option Banner + Live Setup Time */}
              <div className="flex items-center gap-3.5 rounded-2xl border border-[#E4DFD4] bg-white p-3">
                {(option.afterImageUrl || option.beforeImageUrl) && (
                  <img
                    src={option.afterImageUrl || option.beforeImageUrl}
                    alt={option.title}
                    className="h-20 w-28 shrink-0 rounded-xl object-cover border border-[#EFECE4]"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[#1B3B2B]">
                    Option 0{option.optionNumber} · {option.styleLabel} · {setupEstimate.scale.toUpperCase()} scale
                  </p>
                  <p className="text-sm font-semibold text-[#181C18] truncate">
                    {option.title}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#4A534B]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#C25E3A]" />
                      Setup: <strong>{setupEstimate.setupLabel}</strong>
                    </span>
                    <span>
                      Arrives in <strong>{setupEstimate.leadDays} days</strong>
                    </span>
                  </p>
                </div>
              </div>

              {/* Editable Line Items */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#EFECE4] bg-[#FCFBF8] px-4 py-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[#5B635C]">
                    Unlimited Free Item Adjustments (Live Cost &amp; Time)
                  </span>
                  <span className="text-[11px] text-[#6B746C]">
                    {activeItems.length} of {editableItems.length} active
                  </span>
                </div>
                <div className="divide-y divide-[#F0ECE4]">
                  {editableItems.map((item, idx) => (
                    <div
                      key={`${item.item}-${idx}`}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs ${
                        item.excluded ? 'opacity-45 bg-[#FAF8F4]' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className={`font-medium text-[#181C18] ${
                            item.excluded ? 'line-through' : ''
                          }`}
                        >
                          {item.item}
                        </p>
                        <p className="text-[11px] text-[#6B746C]">
                          {currencySymbol}
                          {item.unitPrice.toLocaleString()} each ·{' '}
                          {item.category.replace('_', ' ')}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!item.excluded && (
                          <div className="inline-flex items-center rounded-lg border border-[#DFD9CC] bg-[#FAF8F4]">
                            <button
                              type="button"
                              onClick={() => updateItemQty(idx, -1)}
                              disabled={item.quantity <= 1}
                              className="p-1 text-[#4A534B] hover:text-[#181C18] disabled:opacity-35 cursor-pointer"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="min-w-[24px] text-center font-mono-tabular font-semibold text-[#181C18]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateItemQty(idx, 1)}
                              className="p-1 text-[#4A534B] hover:text-[#181C18] cursor-pointer"
                              aria-label="Increase quantity"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        )}

                        <span className="w-20 text-right font-mono-tabular font-semibold text-[#181C18]">
                          {item.excluded
                            ? '—'
                            : `${currencySymbol}${item.totalPrice.toLocaleString()}`}
                        </span>

                        <button
                          type="button"
                          onClick={() => toggleExcludeItem(idx)}
                          title={item.excluded ? 'Restore item' : 'Remove item'}
                          className="rounded-md p-1 text-[#7A827A] hover:bg-[#EFECE4] hover:text-[#B9382C] cursor-pointer"
                        >
                          {item.excluded ? (
                            <RotateCcw className="h-3.5 w-3.5 text-[#1B3B2B]" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Gardening Partner */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-2.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#181C18]">
                  <Building2 className="h-3.5 w-3.5 text-[#C25E3A]" />
                  Assign Gardener or Gardening Company
                </label>
                <div className="space-y-1.5">
                  {partnerOptions.map((partner) => (
                    <label
                      key={partner}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs cursor-pointer transition-colors ${
                        selectedPartner === partner
                          ? 'border-[#1B3B2B] bg-[#F5F9F6] text-[#181C18]'
                          : 'border-[#E6E0D5] bg-[#FAF8F4] text-[#4A534B] hover:border-[#C7C0B2]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="gardenerPartner"
                        checked={selectedPartner === partner}
                        onChange={() => setSelectedPartner(partner)}
                        className="accent-[#1B3B2B]"
                      />
                      <span className="font-medium">{partner}</span>
                    </label>
                  ))}
                  <label
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs cursor-pointer transition-colors ${
                      selectedPartner === '__custom__'
                        ? 'border-[#1B3B2B] bg-[#F5F9F6] text-[#181C18]'
                        : 'border-[#E6E0D5] bg-[#FAF8F4] text-[#4A534B] hover:border-[#C7C0B2]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="gardenerPartner"
                      checked={selectedPartner === '__custom__'}
                      onChange={() => setSelectedPartner('__custom__')}
                      className="accent-[#1B3B2B]"
                    />
                    <span className="font-medium">
                      Specify my preferred local gardener / nursery
                    </span>
                  </label>
                  {selectedPartner === '__custom__' && (
                    <Input
                      value={customPartnerName}
                      onChange={(e) => setCustomPartnerName(e.target.value)}
                      placeholder="Enter gardening company or nursery name"
                      className="h-9 text-xs mt-1.5"
                    />
                  )}
                </div>
              </div>

              {/* Cost & Time Summary Strip */}
              <div className="grid grid-cols-3 gap-2.5 rounded-2xl border border-[#DFD9CC] bg-white p-3.5 text-center">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.08em] text-[#6B746C]">
                    Total Cost
                  </p>
                  <p className="font-mono-tabular text-base font-semibold text-[#181C18] mt-0.5">
                    {currencySymbol}
                    {totalAmount.toLocaleString()}
                  </p>
                </div>
                <div className="border-x border-[#EFECE4]">
                  <p className="text-[10px] uppercase tracking-[0.08em] text-[#C25E3A]">
                    {PRICING_POLICY.tokenPercent}% Token Deposit
                  </p>
                  <p className="font-mono-tabular text-base font-semibold text-[#C25E3A] mt-0.5">
                    {currencySymbol}
                    {grossTokenAmount.toLocaleString()}
                  </p>
                  {designPassCredit > 0 && (
                    <p className="text-[10px] font-medium text-[#1B5E3A]">
                      −{currencySymbol}{designPassCredit} pass credit
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.08em] text-[#6B746C]">
                    Est. Setup
                  </p>
                  <p className="text-xs font-semibold text-[#1B3B2B] mt-1">
                    {setupEstimate.setupLabel}
                  </p>
                  <p className="text-[10px] text-[#6B746C]">
                    {setupEstimate.breakdown}
                  </p>
                </div>
              </div>
            </div>
          ) : step === 2 ? (
            /* Step 2: Live Available Slot Picker & Site Details */
            <div className="space-y-4">
              {/* Slot Picker */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#181C18]">
                    <Calendar className="h-3.5 w-3.5 text-[#C25E3A]" />
                    Choose an Available Gardener Slot
                  </div>
                  <span className="text-[11px] text-[#5B635C]">
                    Est. setup: <strong>{setupEstimate.setupLabel}</strong> · Earliest arrival:{' '}
                    <strong>{setupEstimate.leadDays} days</strong>
                  </span>
                </div>

                {loadingSlots ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-[#6B746C]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking live gardener calendar...
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                    {availableDays.map((day) => (
                      <div key={day.date} className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-[#4A534B]">
                          {day.weekday}, {day.displayDate}{' '}
                          <span className="font-mono-tabular font-normal text-[#8C948C]">
                            ({day.date})
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {day.slots.map((slot) => {
                            const selected =
                              preferredDate === day.date &&
                              preferredSlot === slot.label;
                            return (
                              <button
                                key={slot.slotId}
                                type="button"
                                disabled={!slot.available}
                                onClick={() => {
                                  setPreferredDate(day.date);
                                  setPreferredSlot(slot.label);
                                }}
                                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                  selected
                                    ? 'border-[#1B3B2B] bg-[#F1F8F3] text-[#153C27]'
                                    : 'border-[#E6E0D5] bg-[#FAF8F4] text-[#3C3933] hover:border-[#1B3B2B]'
                                }`}
                              >
                                <span className="font-medium truncate pr-2">
                                  {slot.label}
                                </span>
                                <span className="font-mono-tabular text-[10px] shrink-0 text-[#1B3B2B]">
                                  {slot.available
                                    ? `${slot.availableGardeners} free`
                                    : 'Full'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Site & Contact Details */}
              <div className="space-y-3.5 rounded-2xl border border-[#E4DFD4] bg-white p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#2A302A]">Your Name *</label>
                    <Input
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Priya Sharma"
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#2A302A]">Phone / WhatsApp *</label>
                    <Input
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="e.g. +91 98450 12345"
                      className="h-9 text-xs font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#2A302A]">
                    Email ID (for itemized tax invoice &amp; copy)
                  </label>
                  <Input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#2A302A]">
                    Installation Site Address *
                  </label>
                  <Textarea
                    rows={2}
                    value={siteAddress}
                    onChange={(e) => setSiteAddress(e.target.value)}
                    placeholder="Flat / Villa no., Building name, Neighborhood, Floor & Landmark"
                    className="text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#2A302A]">
                    Access or Care Notes (Optional)
                  </label>
                  <Input
                    value={specialNotes}
                    onChange={(e) => setSpecialNotes(e.target.value)}
                    placeholder="Service lift available, pet-safe plants, water tap location"
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            </div>
          ) : (
            /* Step 3: Contract Terms, Disclaimers & 20% Token Deposit */
            <div className="space-y-4">
              {/* Contract Terms & Disclaimers */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowFullContract((prev) => !prev)}
                  className="flex w-full items-center justify-between border-b border-[#EFECE4] bg-[#FCFBF8] px-4 py-3 text-left text-xs font-semibold text-[#181C18] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#C25E3A]" />
                    Contract Terms &amp; Disclaimers
                  </span>
                  <span className="text-[11px] font-medium text-[#1B3B2B]">
                    {showFullContract ? 'Hide' : 'Read terms'}
                  </span>
                </button>
                {showFullContract && (
                  <div className="max-h-44 overflow-y-auto px-4 py-3 space-y-2.5 text-[11px] leading-relaxed text-[#4A534B]">
                    {CONTRACT_TERMS_AND_DISCLAIMERS.map((clause) => (
                      <div key={clause.title}>
                        <p className="font-semibold text-[#181C18]">{clause.title}</p>
                        <p>{clause.body}</p>
                      </div>
                    ))}
                  </div>
                )}
                <label className="flex items-start gap-2.5 border-t border-[#EFECE4] bg-[#FAF8F4] px-4 py-3 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={contractAccepted}
                    onChange={(e) => setContractAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#1B3B2B]"
                  />
                  <span className="text-[#181C18]">
                    I have read and accept the <strong>Contract Terms &amp; Disclaimers</strong>, including the natural plant variation note, 20% booking token policy, and site readiness terms.
                  </span>
                </label>
              </div>

              {/* Payment Method */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-2.5">
                <p className="text-xs font-semibold text-[#181C18]">
                  Select Token Payment Method
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {PAYMENT_METHODS.map((pm) => {
                    const active = paymentMethod === pm.id;
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPaymentMethod(pm.id)}
                        className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1B3B2B] bg-[#F5F9F6]'
                            : 'border-[#E6E0D5] bg-[#FAF8F4] hover:border-[#C7C0B2]'
                        }`}
                      >
                        <p className="text-xs font-semibold text-[#181C18]">{pm.label}</p>
                        <p className="text-[11px] text-[#6B746C] mt-0.5">{pm.hint}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Promo / Offer Code Section */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#181C18]">
                    <Tag className="h-3.5 w-3.5 text-[#1B3B2B]" />
                    Apply Offer or Promo Code
                  </span>
                  {appliedOffer?.eligible && appliedOffer.offer && (
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedOffer(null);
                        setOfferCodeInput('');
                        setOfferError(null);
                      }}
                      className="text-[11px] font-medium text-[#8F3E21] hover:underline cursor-pointer"
                    >
                      Remove ({appliedOffer.offer.code})
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  <Input
                    value={offerCodeInput}
                    onChange={(e) =>
                      setOfferCodeInput(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '')
                      )
                    }
                    placeholder="e.g. LAUNCH15 or GREENBONUS"
                    className="h-9 text-xs font-mono-tabular uppercase"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={checkingOffer}
                    onClick={() => void applyOfferCode()}
                    className="whitespace-nowrap shrink-0"
                  >
                    {checkingOffer ? 'Checking...' : 'Apply'}
                  </Button>
                </div>

                {offerError && (
                  <p className="text-[11px] text-[#8F3E21]">{offerError}</p>
                )}

                {appliedOffer?.eligible && appliedOffer.offer && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#C6DBC9] bg-[#F2F7F3] px-3 py-2 text-[11px] text-[#1B5E3A]">
                    <Gift className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>
                      <strong>{appliedOffer.offer.code} applied:</strong>{' '}
                      {appliedOffer.discountAmount > 0
                        ? `Save ${currencySymbol}${appliedOffer.discountAmount.toLocaleString()}`
                        : ''}
                      {appliedOffer.discountAmount > 0 &&
                      appliedOffer.freePlantsBonusSummary
                        ? ' + '
                        : ''}
                      {appliedOffer.freePlantsBonusSummary || ''}
                      {appliedOffer.setupFeeWaived ? ' (Setup fee waived)' : ''}
                    </span>
                  </div>
                )}

                {publicOffers.length > 0 && !appliedOffer?.eligible && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11px] text-[#6B746C]">Available:</span>
                    {publicOffers.slice(0, 4).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => void applyOfferCode(o.code)}
                        className="rounded-lg border border-[#DCD6C8] bg-[#FAF8F4] px-2 py-1 text-[11px] font-medium text-[#1B3B2B] hover:border-[#1B3B2B] cursor-pointer"
                      >
                        {o.code}
                        {o.badgeLabel ? ` · ${o.badgeLabel}` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Final Ledger Card */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2 text-[#4A534B]">
                  <span>Selected Concept &amp; Slot</span>
                  <span className="font-medium text-[#181C18] text-right">
                    {preferredDate} · {preferredSlot}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[#4A534B]">
                  <span>Arrival &amp; Setup Duration</span>
                  <span className="font-medium text-[#181C18] text-right">
                    In {setupEstimate.leadDays} days · Takes {setupEstimate.setupLabel}
                  </span>
                </div>

                <div className="border-t border-[#EFECE4] pt-2 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[#5A635B]">Scaping Subtotal</span>
                    <span className="font-mono-tabular font-semibold text-[#181C18]">
                      {currencySymbol}
                      {totalAmount.toLocaleString()}
                    </span>
                  </div>
                  {offerDiscountAmount > 0 && (
                    <div className="flex justify-between text-[#1B5E3A] font-medium">
                      <span>Offer Discount ({appliedOffer?.offer?.code})</span>
                      <span className="font-mono-tabular">
                        −{currencySymbol}
                        {offerDiscountAmount.toLocaleString()}
                      </span>
                    </div>
                  )}
                  {appliedOffer?.freePlantsBonusSummary && (
                    <div className="flex justify-between text-[#1B5E3A] font-medium">
                      <span>Bonus Included</span>
                      <span>{appliedOffer.freePlantsBonusSummary}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-[#5A635B]">20% Booking Token</span>
                    <span className="font-mono-tabular font-medium text-[#181C18]">
                      {currencySymbol}
                      {grossTokenAmount.toLocaleString()}
                    </span>
                  </div>
                  {designPassCredit > 0 && (
                    <div className="flex justify-between text-[#1B5E3A] font-medium">
                      <span>Less: Refundable Design Pass Credit</span>
                      <span className="font-mono-tabular">
                        −{currencySymbol}
                        {designPassCredit.toLocaleString()}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#C25E3A] font-semibold">
                    <span>Net Token Payable Now</span>
                    <span className="font-mono-tabular text-sm">
                      {currencySymbol}
                      {netTokenPayable.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#5A635B]">
                    <span>Balance Due After Completion</span>
                    <span className="font-mono-tabular">
                      {currencySymbol}
                      {balanceOnCompletion.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-[#E8D4B8] bg-[#FDF7EE] px-3.5 py-2.5 text-[11px] text-[#6C4718]">
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#B46916]" />
                <span>
                  Simulated demo checkout — no real payment details are collected or charged.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Modal Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#E6E0D5] bg-white px-5 py-3.5">
          {dispatchedOrder ? (
            <>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => downloadWorkOrderSummary(dispatchedOrder)}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </Button>
                {onLeaveFeedback && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onLeaveFeedback(dispatchedOrder)}
                  >
                    Leave Feedback
                  </Button>
                )}
              </div>
              <Button type="button" size="sm" variant="primary" onClick={onClose}>
                Done
              </Button>
            </>
          ) : step === 1 ? (
            <>
              <Button type="button" size="sm" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={handleContinueFromStep1}
              >
                Choose Available Slot
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : step === 2 ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setFormError(null);
                  setStep(1);
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Scope
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={handleContinueFromStep2}
              >
                Review Terms &amp; 20% Token
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setFormError(null);
                  setStep(2);
                }}
                disabled={submitting}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={submitting || !contractAccepted}
                onClick={() => void handleDispatchOrder()}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Placing Order...
                  </>
                ) : (
                  <>
                    Pay {currencySymbol}
                    {netTokenPayable.toLocaleString()} &amp; Book Gardener
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
