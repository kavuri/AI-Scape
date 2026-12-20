'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type {
  CostLineItem,
  DispatchedWorkOrder,
  LandscapeOptionItem,
  NurseryPlace,
  WhatsAppMessageRecord,
} from '@/lib/types';

interface FinalizeOrderModalProps {
  option: LandscapeOptionItem | null;
  city: string;
  existingOrder?: DispatchedWorkOrder | null;
  verifiedNurseries?: NurseryPlace[];
  defaultCustomerName?: string;
  defaultCustomerPhone?: string;
  onClose: () => void;
  onOrderDispatched: (
    order: DispatchedWorkOrder,
    whatsappNotification?: WhatsAppMessageRecord | null
  ) => void;
}

const TIME_SLOTS = [
  'Morning (9:00 AM – 12:00 PM)',
  'Afternoon (2:00 PM – 5:00 PM)',
  'Weekend Morning (9:30 AM – 1:00 PM)',
];

const PAYMENT_METHODS: Array<{
  id: 'UPI' | 'Card' | 'NetBanking';
  label: string;
  hint: string;
}> = [
  { id: 'UPI', label: 'UPI / Instant Pay', hint: 'Instant token receipt' },
  { id: 'Card', label: 'Debit / Credit Card', hint: 'Simulated demo checkout' },
  { id: 'NetBanking', label: 'NetBanking', hint: 'Direct bank transfer' },
];

function getDefaultInstallDate(): string {
  const date = new Date();
  date.setDate(date.getDate() + 2);
  return date.toISOString().split('T')[0];
}

function computeTokenAmount(total: number, currencyCode: string): number {
  const raw = total * 0.15;
  if (currencyCode === 'INR') {
    const rounded = Math.round(raw / 100) * 100;
    return Math.max(500, Math.min(total, rounded || 500));
  }
  const rounded = Math.round(raw / 5) * 5;
  return Math.max(15, Math.min(total, rounded || 15));
}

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
    ``,
    `CUSTOMER & SITE SCHEDULE`,
    `Customer:      ${order.customerName}`,
    `Phone:         ${order.customerPhone}`,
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
    `Token Deposit Paid:      ${order.currencySymbol}${order.tokenPaid.toLocaleString()} via ${order.paymentMethod} (Demo Checkout)`,
    `Balance on Completion:   ${order.currencySymbol}${order.balanceOnCompletion.toLocaleString()}`,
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
  onClose,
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

  // Site visit & contact form
  const [customerName, setCustomerName] = useState(defaultCustomerName);
  const [customerPhone, setCustomerPhone] = useState(defaultCustomerPhone);
  const [siteAddress, setSiteAddress] = useState('');
  const [preferredDate, setPreferredDate] = useState(getDefaultInstallDate);
  const [preferredSlot, setPreferredSlot] = useState(TIME_SLOTS[0]);
  const [specialNotes, setSpecialNotes] = useState('');

  // Simulated token checkout state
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

  const tokenAmount = useMemo(
    () => computeTokenAmount(totalAmount, currencyCode),
    [totalAmount, currencyCode]
  );
  const balanceOnCompletion = Math.max(0, totalAmount - tokenAmount);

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
    setFormError(null);
    setStep(3);
  };

  const handleDispatchOrder = async () => {
    if (!option || submitting) return;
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
          siteAddress: siteAddress.trim(),
          preferredDate,
          preferredSlot,
          specialNotes: specialNotes.trim() || undefined,
          paymentMethod,
          currencyCode,
          currencySymbol,
          items: activeItems.map(({ excluded: _excluded, ...rest }) => rest),
          tokenPaid: tokenAmount,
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
                : 'Finalize Scape & Dispatch Gardener'}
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
              { num: 1 as const, label: '1. Scope & Cost' },
              { num: 2 as const, label: '2. Site & Schedule' },
              { num: 3 as const, label: '3. Token Deposit' },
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
            <div className="space-y-5">
              <div className="flex items-start gap-3.5 rounded-2xl border border-[#CBE0D1] bg-[#F1F8F3] p-4">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-[#1B5E3A] mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#153C27]">
                    Token Deposit Recorded & Work Order Dispatched
                  </p>
                  <p className="text-xs leading-relaxed text-[#2C553E]">
                    Work Order{' '}
                    <span className="font-mono-tabular font-semibold">
                      {dispatchedOrder.orderId}
                    </span>{' '}
                    has been sent to{' '}
                    <strong>{dispatchedOrder.gardenerPartner}</strong> with your
                    pictorial layout and full bill of materials. They will
                    confirm your site visit for{' '}
                    <strong>{dispatchedOrder.preferredDate}</strong> (
                    {dispatchedOrder.preferredSlot}).
                  </p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-[180px_minmax(0,1fr)] rounded-2xl border border-[#E4DFD4] bg-white p-4">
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
                <div className="space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#181C18]">
                      {dispatchedOrder.optionTitle}
                    </span>
                    <span className="rounded bg-[#EFECE4] px-2 py-0.5 text-[11px] font-medium text-[#1B3B2B]">
                      {dispatchedOrder.styleLabel}
                    </span>
                  </div>
                  <p className="text-[#525B53]">
                    <strong>Gardener Partner:</strong>{' '}
                    {dispatchedOrder.gardenerPartner}
                  </p>
                  <p className="text-[#525B53]">
                    <strong>Customer:</strong> {dispatchedOrder.customerName} (
                    {dispatchedOrder.customerPhone})
                  </p>
                  <p className="text-[#525B53]">
                    <strong>Site:</strong> {dispatchedOrder.siteAddress}
                  </p>
                  <p className="text-[#525B53]">
                    <strong>Schedule:</strong> {dispatchedOrder.preferredDate} ·{' '}
                    {dispatchedOrder.preferredSlot}
                  </p>
                </div>
              </div>

              {/* Receipt Line Items */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white overflow-hidden">
                <div className="border-b border-[#EFECE4] bg-[#FCFBF8] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-[#5B635C]">
                  Dispatched Scope & Payment Ledger
                </div>
                <div className="divide-y divide-[#F0ECE4] px-4">
                  {dispatchedOrder.items.map((item, i) => (
                    <div
                      key={`${item.item}-${i}`}
                      className="flex items-center justify-between py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-medium text-[#181C18]">
                          {item.item}
                        </span>
                        <span className="ml-2 font-mono-tabular text-[#6B746C]">
                          ×{item.quantity}
                        </span>
                      </div>
                      <span className="font-mono-tabular font-semibold text-[#181C18]">
                        {dispatchedOrder.currencySymbol}
                        {item.totalPrice.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="border-t border-[#E4DFD4] bg-[#FAF8F4] px-4 py-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#4A534B]">
                    <span>Total Scaping Estimate</span>
                    <span className="font-mono-tabular font-semibold text-[#181C18]">
                      {dispatchedOrder.currencySymbol}
                      {dispatchedOrder.totalAmount.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#1B5E3A] font-medium">
                    <span>
                      Token Paid ({dispatchedOrder.paymentMethod} · Demo)
                    </span>
                    <span className="font-mono-tabular font-semibold">
                      −{dispatchedOrder.currencySymbol}
                      {dispatchedOrder.tokenPaid.toLocaleString()}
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
            /* Step 1: Customize Items & Select Gardening Partner */
            <div className="space-y-5">
              {/* Chosen Option Banner */}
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
                    Option 0{option.optionNumber} · {option.styleLabel}
                  </p>
                  <p className="text-sm font-semibold text-[#181C18] truncate">
                    {option.title}
                  </p>
                  <p className="text-xs text-[#636C64]">
                    {option.estimatedSetupTime} · {option.maintenanceLevel} care
                    · {city}
                  </p>
                </div>
              </div>

              {/* Editable Line Items */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#EFECE4] bg-[#FCFBF8] px-4 py-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[#5B635C]">
                    Customize Plants, Pots, Decor & Labor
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

              {/* Gardening Company / Partner Selection */}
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

              {/* Cost Summary Strip */}
              <div className="grid grid-cols-3 gap-2.5 rounded-2xl border border-[#DFD9CC] bg-white p-3.5 text-center">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.08em] text-[#6B746C]">
                    Total Scaping Cost
                  </p>
                  <p className="font-mono-tabular text-base font-semibold text-[#181C18] mt-0.5">
                    {currencySymbol}
                    {totalAmount.toLocaleString()}
                  </p>
                </div>
                <div className="border-x border-[#EFECE4]">
                  <p className="text-[10px] uppercase tracking-[0.08em] text-[#C25E3A]">
                    Token Deposit (15%)
                  </p>
                  <p className="font-mono-tabular text-base font-semibold text-[#C25E3A] mt-0.5">
                    {currencySymbol}
                    {tokenAmount.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.08em] text-[#6B746C]">
                    Balance Later
                  </p>
                  <p className="font-mono-tabular text-base font-semibold text-[#1B3B2B] mt-0.5">
                    {currencySymbol}
                    {balanceOnCompletion.toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          ) : step === 2 ? (
            /* Step 2: Site Visit & Gardener Dispatch Form */
            <div className="space-y-4 rounded-2xl border border-[#E4DFD4] bg-white p-4 sm:p-5">
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#2A302A]">
                    Your Name *
                  </label>
                  <Input
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Ananya Rao"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#2A302A]">
                    Phone / WhatsApp *
                  </label>
                  <Input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="e.g. +91 98450 12345"
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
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

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]">
                    <Calendar className="h-3.5 w-3.5 text-[#C25E3A]" />
                    Preferred Installation Date
                  </label>
                  <Input
                    type="date"
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#2A302A]">
                    Preferred Time Slot
                  </label>
                  <select
                    value={preferredSlot}
                    onChange={(e) => setPreferredSlot(e.target.value)}
                    className="h-9 w-full rounded-xl border border-[#DFD9CC] bg-white px-3 text-xs text-[#181C18] focus:border-[#1B3B2B] focus:outline-none"
                  >
                    {TIME_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#2A302A]">
                  Access or Care Notes (Optional)
                </label>
                <Input
                  value={specialNotes}
                  onChange={(e) => setSpecialNotes(e.target.value)}
                  placeholder="e.g. Service lift available, pet-friendly plants preferred, water tap on balcony"
                  className="h-9 text-xs"
                />
              </div>
            </div>
          ) : (
            /* Step 3: Token Deposit Checkout */
            <div className="space-y-4">
              {/* Transparent Demo Checkout Notice */}
              <div className="flex items-start gap-2.5 rounded-xl border border-[#E8D4B8] bg-[#FDF7EE] px-4 py-3 text-xs text-[#6C4718]">
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#B46916]" />
                <div>
                  <p className="font-semibold">
                    Simulated Token Deposit Checkout (Demo Mode)
                  </p>
                  <p className="text-[11px] leading-relaxed mt-0.5">
                    No real payment credentials are collected or charged.
                    Confirming records a refundable 15% booking token and
                    generates your live Gardener Work Order immediately.
                  </p>
                </div>
              </div>

              {/* Payment Method Picker */}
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
                        <p className="text-xs font-semibold text-[#181C18]">
                          {pm.label}
                        </p>
                        <p className="text-[11px] text-[#6B746C] mt-0.5">
                          {pm.hint}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Final Work Order Review Card */}
              <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-2.5 text-xs">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[#5B635C]">
                  Dispatch Summary
                </p>
                <div className="space-y-1.5 text-[#4A534B]">
                  <div className="flex justify-between gap-2">
                    <span>Selected Concept</span>
                    <span className="font-medium text-[#181C18] text-right">
                      {option?.title} ({activeItems.length} line items)
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Assigned Gardener</span>
                    <span className="font-medium text-[#181C18] text-right">
                      {selectedPartner === '__custom__'
                        ? customPartnerName.trim() || defaultPartner
                        : selectedPartner}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Site & Slot</span>
                    <span className="font-medium text-[#181C18] text-right">
                      {preferredDate} · {preferredSlot}
                    </span>
                  </div>
                </div>

                <div className="border-t border-[#EFECE4] pt-2.5 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[#5A635B]">Total Scaping Cost</span>
                    <span className="font-mono-tabular font-semibold text-[#181C18]">
                      {currencySymbol}
                      {totalAmount.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#C25E3A] font-semibold">
                    <span>Token Payable Now (Adjustable)</span>
                    <span className="font-mono-tabular text-sm">
                      {currencySymbol}
                      {tokenAmount.toLocaleString()}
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
            </div>
          )}
        </div>

        {/* Sticky Modal Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#E6E0D5] bg-white px-5 py-3.5">
          {dispatchedOrder ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadWorkOrderSummary(dispatchedOrder)}
              >
                <Download className="h-3.5 w-3.5" />
                Download Work Order
              </Button>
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
                Continue to Site Details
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
                Review Token Deposit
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
                disabled={submitting}
                onClick={() => void handleDispatchOrder()}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Dispatching Work Order...
                  </>
                ) : (
                  <>
                    Pay {currencySymbol}
                    {tokenAmount.toLocaleString()} Token & Dispatch Gardener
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
