'use client';

import { useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MaterialInvoiceCategory,
  MaterialsInvoice,
  OwnerWorkOrder,
} from '@/lib/types';
import {
  formatINR,
  MATERIAL_CATEGORY_LABELS,
  ownerApiFetch,
} from './ownerUtils';

interface OwnerInvoicesViewProps {
  invoices: MaterialsInvoice[];
  workOrders: OwnerWorkOrder[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

const ALL_CATEGORIES: MaterialInvoiceCategory[] = [
  'plants',
  'pots',
  'potting_soil',
  'compost',
  'fertilizers',
  'artificial_grass',
  'lighting',
  'decor',
  'labor',
];

export default function OwnerInvoicesView({
  invoices,
  workOrders,
  onRefresh,
  onToast,
}: OwnerInvoicesViewProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<MaterialsInvoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Form state
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('+91');
  const [customerEmail, setCustomerEmail] = useState('');
  const [city, setCity] = useState('Bengaluru, India');
  const [dueDate, setDueDate] = useState('');
  const [taxPercent, setTaxPercent] = useState('5');
  const [deliveryFee, setDeliveryFee] = useState('350');
  const [notes, setNotes] = useState('Includes 30-day plant health check.');
  const [sendWhatsApp, setSendWhatsApp] = useState(true);
  const [items, setItems] = useState<
    Array<{
      description: string;
      category: MaterialInvoiceCategory;
      quantity: string;
      unit: string;
      unitPrice: string;
    }>
  >([
    { description: 'Areca Palm (4 ft)', category: 'plants', quantity: '2', unit: 'pot', unitPrice: '720' },
    { description: 'Terracotta Floor Pot (14")', category: 'pots', quantity: '2', unit: 'unit', unitPrice: '850' },
    { description: 'Rich Potting Soil Mix (25 kg)', category: 'potting_soil', quantity: '2', unit: 'bag', unitPrice: '450' },
    { description: 'Organic Vermicompost (10 kg)', category: 'compost', quantity: '1', unit: 'bag', unitPrice: '300' },
    { description: 'Slow-Release Fertilizer Pack', category: 'fertilizers', quantity: '1', unit: 'pack', unitPrice: '280' },
    { description: 'Artificial Grass Turf (35mm)', category: 'artificial_grass', quantity: '20', unit: 'sq ft', unitPrice: '135' },
  ]);

  function loadFromWorkOrder(orderId: string) {
    setSelectedOrderId(orderId);
    const wo = workOrders.find((w) => w.orderId === orderId);
    if (!wo) return;
    setCustomerName(wo.customerName);
    setCustomerPhone(wo.customerPhone);
    setCustomerEmail(wo.customerEmail || '');
    setCity(wo.city);
    setItems(
      wo.items.map((item) => {
        const lower = item.item.toLowerCase();
        const category: MaterialInvoiceCategory = lower.includes('grass') || lower.includes('turf')
          ? 'artificial_grass'
          : lower.includes('compost')
            ? 'compost'
            : lower.includes('fertilizer')
              ? 'fertilizers'
              : lower.includes('soil')
                ? 'potting_soil'
                : item.category === 'planter'
                  ? 'pots'
                  : item.category === 'labor'
                    ? 'labor'
                    : item.category === 'lighting'
                      ? 'lighting'
                      : item.category === 'decor'
                        ? 'decor'
                        : 'plants';
        return {
          description: item.item,
          category,
          quantity: String(item.quantity),
          unit: category === 'artificial_grass' ? 'sq ft' : category === 'potting_soil' || category === 'compost' ? 'bag' : category === 'labor' ? 'job' : 'unit',
          unitPrice: String(item.unitPrice),
        };
      })
    );
  }

  const draftSubtotal = items.reduce(
    (sum, i) => sum + Math.round((Number(i.quantity) || 0) * (Number(i.unitPrice) || 0)),
    0
  );
  const draftTax = Math.round((draftSubtotal * (Number(taxPercent) || 0)) / 100);
  const draftTotal = draftSubtotal + draftTax + (Number(deliveryFee) || 0);

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await ownerApiFetch('/api/owner/invoices', {
        method: 'POST',
        body: JSON.stringify({
          workOrderId: selectedOrderId || null,
          customerName,
          customerPhone,
          customerEmail: customerEmail.trim() || null,
          city,
          dueDate,
          taxPercent: Number(taxPercent) || 0,
          deliveryFee: Number(deliveryFee) || 0,
          notes,
          sendWhatsApp,
          items: items
            .filter((i) => i.description.trim())
            .map((i) => ({
              description: i.description,
              category: i.category,
              quantity: Number(i.quantity) || 1,
              unit: i.unit || 'unit',
              unitPrice: Number(i.unitPrice) || 0,
            })),
        }),
      });
      await onRefresh();
      setCreateOpen(false);
      onToast(
        sendWhatsApp
          ? 'Materials invoice created and queued via WhatsApp.'
          : 'Materials invoice saved as draft.'
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create invoice.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(invoiceId: string, status: MaterialsInvoice['status']) {
    try {
      await ownerApiFetch(`/api/owner/invoices/${invoiceId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefresh();
      onToast(`Invoice ${invoiceId} marked as ${status}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update invoice.', 'error');
    }
  }

  function downloadInvoiceText(inv: MaterialsInvoice) {
    const lines = [
      `AI SCAPE — ITEMIZED MATERIALS INVOICE`,
      `Invoice ID: ${inv.invoiceId}`,
      inv.workOrderId ? `Work Order: ${inv.workOrderId}` : null,
      `Issue Date: ${inv.issueDate}   Due Date: ${inv.dueDate}`,
      `Customer: ${inv.customerName} (${inv.customerPhone})`,
      inv.customerEmail ? `Email: ${inv.customerEmail}` : null,
      `City: ${inv.city}`,
      `--------------------------------------------------`,
      ...inv.items.map(
        (i) =>
          `${i.description} [${MATERIAL_CATEGORY_LABELS[i.category]}] — ${i.quantity} ${i.unit} × ₹${i.unitPrice} = ₹${i.totalPrice}`
      ),
      `--------------------------------------------------`,
      `Subtotal: ₹${inv.subtotal}`,
      `Tax (${inv.taxPercent}%): ₹${inv.taxAmount}`,
      `Delivery Fee: ₹${inv.deliveryFee}`,
      `GRAND TOTAL: ₹${inv.grandTotal}`,
      inv.notes ? `\nNotes: ${inv.notes}` : null,
    ].filter(Boolean);

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${inv.invoiceId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-medium text-[#1D241E]">
            Materials Invoices
          </h2>
          <p className="mt-1 text-sm text-[#5C584F]">
            Itemized billing for plants, pots, potting soil, compost, fertilizers, artificial grass, lighting, decor, and labor.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B3B2B] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#244E39] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          New Materials Invoice
        </button>
      </div>

      {/* Invoices Table */}
      <div className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E4DFD4] bg-[#FAF8F4] text-xs font-medium uppercase tracking-wide text-[#5C584F]">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Categories Included</th>
                <th className="px-4 py-3 text-right">Subtotal</th>
                <th className="px-4 py-3 text-right">Grand Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE5]">
              {invoices.map((inv) => {
                const uniqueCats = Array.from(new Set(inv.items.map((i) => i.category)));
                return (
                  <tr key={inv.invoiceId} className="hover:bg-[#FCFBF8]">
                    <td className="px-4 py-3.5 align-top">
                      <div className="font-mono-tabular font-semibold text-[#1D241E]">
                        {inv.invoiceId}
                      </div>
                      <div className="font-mono-tabular text-xs text-[#5C584F]">
                        {inv.workOrderId || 'Manual'} · {inv.issueDate}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <div className="font-medium text-[#1D241E]">{inv.customerName}</div>
                      <div className="font-mono-tabular text-xs text-[#5C584F]">{inv.customerPhone}</div>
                      {inv.customerEmail && (
                        <div className="text-xs text-[#7A7467]">{inv.customerEmail}</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-top text-xs text-[#4A463E] max-w-[260px]">
                      {uniqueCats.map((c) => MATERIAL_CATEGORY_LABELS[c]).join(' · ')}
                    </td>
                    <td className="px-4 py-3.5 align-top text-right font-mono-tabular text-[#4A463E]">
                      {formatINR(inv.subtotal, inv.currencySymbol)}
                    </td>
                    <td className="px-4 py-3.5 align-top text-right font-mono-tabular font-semibold text-[#1D241E]">
                      {formatINR(inv.grandTotal, inv.currencySymbol)}
                      <div className="text-[11px] font-normal text-[#7A7467]">
                        incl. {inv.taxPercent}% tax
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <select
                        value={inv.status}
                        onChange={(e) =>
                          handleStatusChange(inv.invoiceId, e.target.value as MaterialsInvoice['status'])
                        }
                        className={`rounded border px-2 py-1 text-xs font-medium outline-none ${
                          inv.status === 'paid'
                            ? 'border-[#CFE0D4] bg-[#EAF2EC] text-[#1B3B2B]'
                            : inv.status === 'sent'
                              ? 'border-[#EDE0BA] bg-[#FDF6E7] text-[#8A5A10]'
                              : 'border-[#DCD6C8] bg-[#FAF8F4] text-[#5C584F]'
                        }`}
                      >
                        <option value="draft">Draft</option>
                        <option value="sent">Sent</option>
                        <option value="paid">Paid</option>
                      </select>
                    </td>
                    <td className="px-4 py-3.5 align-top text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewInvoice(inv)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DCD6C8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1D241E] hover:bg-[#FAF8F4]"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadInvoiceText(inv)}
                          aria-label={`Download ${inv.invoiceId}`}
                          className="rounded-lg border border-[#DCD6C8] bg-white p-1.5 text-[#5C584F] hover:bg-[#FAF8F4]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Materials Invoice Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-6 py-4">
              <div>
                <h3 className="font-display text-xl font-medium text-[#1D241E]">
                  Create Itemized Materials Invoice
                </h3>
                <p className="text-xs text-[#5C584F]">
                  Load items from an existing work order or build a custom materials bill.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close invoice creator"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateInvoice} className="overflow-y-auto px-6 py-5 space-y-4">
              {formError && (
                <div className="rounded-lg border border-[#E9C4B8] bg-[#FDF1EC] px-3 py-2 text-sm text-[#8F3E21]">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">
                  Auto-fill from Work Order (Optional)
                </label>
                <select
                  value={selectedOrderId}
                  onChange={(e) => loadFromWorkOrder(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                >
                  <option value="">Manual invoice / choose a work order...</option>
                  {workOrders.map((wo) => (
                    <option key={wo.orderId} value={wo.orderId}>
                      {wo.orderId} — {wo.customerName} ({wo.optionTitle})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Customer Name *</label>
                  <input
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Customer Phone *</label>
                  <input
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Invoice Email</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>

              <div className="border-t border-[#EFECE5] pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-[#1D241E]">Materials & Labor Line Items</span>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => [
                        ...prev,
                        { description: '', category: 'plants', quantity: '1', unit: 'unit', unitPrice: '300' },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1B3B2B] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add row
                  </button>
                </div>

                {items.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      value={row.description}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r))
                        )
                      }
                      placeholder="Description"
                      className="col-span-4 rounded-lg border border-[#DCD6C8] px-2.5 py-1.5 text-xs outline-none focus:border-[#1B3B2B]"
                    />
                    <select
                      value={row.category}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, category: e.target.value as MaterialInvoiceCategory }
                              : r
                          )
                        )
                      }
                      className="col-span-3 rounded-lg border border-[#DCD6C8] bg-white px-2 py-1.5 text-xs"
                    >
                      {ALL_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{MATERIAL_CATEGORY_LABELS[c]}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      value={row.quantity}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                        )
                      }
                      placeholder="Qty"
                      className="col-span-1 rounded-lg border border-[#DCD6C8] px-1.5 py-1.5 font-mono-tabular text-xs"
                    />
                    <input
                      value={row.unit}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r))
                        )
                      }
                      placeholder="unit"
                      className="col-span-1 rounded-lg border border-[#DCD6C8] px-1.5 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      min="0"
                      value={row.unitPrice}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r))
                        )
                      }
                      placeholder="₹"
                      className="col-span-2 rounded-lg border border-[#DCD6C8] px-2 py-1.5 font-mono-tabular text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove invoice line"
                      className="col-span-1 flex justify-center text-[#7A7467] hover:text-[#8F3E21]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[#EFECE5] pt-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Due Date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-1.5 font-mono-tabular text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">GST / Tax (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="28"
                    value={taxPercent}
                    onChange={(e) => setTaxPercent(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-1.5 font-mono-tabular text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Delivery Fee (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={deliveryFee}
                    onChange={(e) => setDeliveryFee(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-1.5 font-mono-tabular text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3 rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1D241E]">
                  <input
                    type="checkbox"
                    checked={sendWhatsApp}
                    onChange={(e) => setSendWhatsApp(e.target.checked)}
                    className="h-4 w-4 accent-[#1B3B2B]"
                  />
                  Send invoice notice on WhatsApp
                </label>

                <div className="text-right font-mono-tabular text-xs text-[#5C584F]">
                  Subtotal {formatINR(draftSubtotal)} + Tax {formatINR(draftTax)} + Delivery{' '}
                  {formatINR(Number(deliveryFee) || 0)} ={' '}
                  <span className="text-sm font-semibold text-[#1D241E]">
                    {formatINR(draftTotal)}
                  </span>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Invoice Notes</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-[#E4DFD4] pt-4">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-[#DCD6C8] px-4 py-2 text-sm font-medium text-[#4A463E] hover:bg-[#FAF8F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1B3B2B] px-4 py-2 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60"
                >
                  {saving ? 'Generating...' : 'Generate Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice Preview Modal */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-6 py-4">
              <div>
                <h3 className="font-display text-lg font-medium text-[#1D241E]">
                  {previewInvoice.invoiceId}
                </h3>
                <p className="text-xs text-[#5C584F]">
                  {previewInvoice.customerName} · Issued {previewInvoice.issueDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                aria-label="Close invoice preview"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5 space-y-4">
              <div className="overflow-x-auto rounded-lg border border-[#E4DFD4]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E4DFD4] bg-[#FAF8F4] text-[#5C584F]">
                    <tr>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Rate</th>
                      <th className="px-3 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE5]">
                    {previewInvoice.items.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2 font-medium text-[#1D241E]">{item.description}</td>
                        <td className="px-3 py-2 text-[#5C584F]">
                          {MATERIAL_CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular">
                          {formatINR(item.unitPrice)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-tabular font-medium text-[#1D241E]">
                          {formatINR(item.totalPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="ml-auto max-w-xs space-y-1 text-xs">
                <div className="flex justify-between text-[#5C584F]">
                  <span>Subtotal</span>
                  <span className="font-mono-tabular">{formatINR(previewInvoice.subtotal)}</span>
                </div>
                <div className="flex justify-between text-[#5C584F]">
                  <span>Tax ({previewInvoice.taxPercent}%)</span>
                  <span className="font-mono-tabular">{formatINR(previewInvoice.taxAmount)}</span>
                </div>
                <div className="flex justify-between text-[#5C584F]">
                  <span>Delivery</span>
                  <span className="font-mono-tabular">{formatINR(previewInvoice.deliveryFee)}</span>
                </div>
                <div className="flex justify-between border-t border-[#E4DFD4] pt-1.5 text-sm font-semibold text-[#1D241E]">
                  <span>Grand Total</span>
                  <span className="font-mono-tabular">{formatINR(previewInvoice.grandTotal)}</span>
                </div>
              </div>

              {previewInvoice.notes && (
                <p className="text-xs text-[#5C584F]">{previewInvoice.notes}</p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E4DFD4] pt-4">
                {previewInvoice.waMeLink && (
                  <a
                    href={previewInvoice.waMeLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] px-3 py-1.5 text-xs font-medium text-[#1B3B2B] hover:bg-[#FAF8F4]"
                  >
                    WhatsApp <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => downloadInvoiceText(previewInvoice)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] px-3 py-1.5 text-xs font-medium text-[#1D241E] hover:bg-[#FAF8F4]"
                >
                  <Download className="h-3.5 w-3.5" /> Download
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#244E39]"
                >
                  <Printer className="h-3.5 w-3.5" /> Print
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
