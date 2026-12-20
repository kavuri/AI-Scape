'use client';

import { useState } from 'react';
import { Building2, Plus, Trash2, X } from 'lucide-react';
import type {
  NurseryCatalogItem,
  NurseryCategory,
  NurseryContract,
} from '@/lib/types';
import {
  formatINR,
  NURSERY_ITEM_CATEGORIES,
  ownerApiFetch,
} from './ownerUtils';

interface OwnerContractsViewProps {
  contracts: NurseryContract[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

const CONTRACT_CATEGORIES: NurseryCategory[] = [
  'Plants',
  'Planters & Pots',
  'Soil & Compost',
  'Fertilizers',
  'Artificial Grass',
  'Mixed Wholesaler',
];

export default function OwnerContractsView({
  contracts,
  onRefresh,
  onToast,
}: OwnerContractsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Form state
  const [nurseryName, setNurseryName] = useState('');
  const [category, setCategory] = useState<NurseryCategory>('Plants');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('+91');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [paymentTerms, setPaymentTerms] = useState('Net 15 Days');
  const [creditDays, setCreditDays] = useState('15');
  const [discountPercent, setDiscountPercent] = useState('10');
  const [minOrderValue, setMinOrderValue] = useState('3000');
  const [deliverySlaDays, setDeliverySlaDays] = useState('1');
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [catalog, setCatalog] = useState<
    Array<{
      name: string;
      category: NurseryCatalogItem['category'];
      unit: string;
      agreedUnitPrice: string;
      availableQty: string;
    }>
  >([
    {
      name: 'Areca Palm (4 ft)',
      category: 'plants',
      unit: 'pot',
      agreedUnitPrice: '490',
      availableQty: '20',
    },
  ]);

  function addCatalogRow() {
    setCatalog((prev) => [
      ...prev,
      { name: '', category: 'plants', unit: 'pot', agreedUnitPrice: '250', availableQty: '10' },
    ]);
  }

  function removeCatalogRow(index: number) {
    setCatalog((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleCreateContract(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await ownerApiFetch('/api/owner/contracts', {
        method: 'POST',
        body: JSON.stringify({
          nurseryName,
          category,
          contactPerson,
          phone,
          email: email.trim() || undefined,
          city,
          paymentTerms,
          creditDays: Number(creditDays) || 0,
          discountPercent: Number(discountPercent) || 0,
          minOrderValue: Number(minOrderValue) || 0,
          deliverySlaDays: Number(deliverySlaDays) || 1,
          validUntil,
          notes,
          catalog: catalog
            .filter((row) => row.name.trim())
            .map((row) => ({
              name: row.name,
              category: row.category,
              unit: row.unit,
              agreedUnitPrice: Number(row.agreedUnitPrice) || 0,
              availableQty: Number(row.availableQty) || 0,
            })),
        }),
      });
      await onRefresh();
      setModalOpen(false);
      setNurseryName('');
      setContactPerson('');
      setPhone('+91');
      setEmail('');
      setNotes('');
      onToast('Nursery pre-contract saved with agreed payment terms.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save contract.');
    } finally {
      setSaving(false);
    }
  }

  async function cycleStockStatus(contract: NurseryContract, itemId: string) {
    const nextMap: Record<NurseryCatalogItem['stockStatus'], NurseryCatalogItem['stockStatus']> = {
      in_stock: 'low_stock',
      low_stock: 'out_of_stock',
      out_of_stock: 'in_stock',
    };
    const updatedCatalog = contract.catalog.map((item) =>
      item.id === itemId ? { ...item, stockStatus: nextMap[item.stockStatus] } : item
    );
    try {
      await ownerApiFetch(`/api/owner/contracts/${contract.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ catalog: updatedCatalog }),
      });
      await onRefresh();
      onToast('Updated nursery stock status.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update stock.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-medium text-[#1D241E]">
            Nursery & Wholesaler Pre-Contracts
          </h2>
          <p className="mt-1 text-sm text-[#5C584F]">
            Lock agreed unit rates, credit windows, and backup suppliers for plants, pots, soil, compost, fertilizers, and turf.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B3B2B] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#244E39] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          New Pre-Contract
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5">
        {contracts.map((contract) => (
          <section
            key={contract.id}
            className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-white"
          >
            <div className="flex flex-col gap-3 border-b border-[#E4DFD4] bg-[#FAF8F4] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCD6C8] bg-white text-[#1B3B2B]">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg font-medium text-[#1D241E]">
                      {contract.nurseryName}
                    </h3>
                    <span className="rounded bg-[#EAF2EC] px-2 py-0.5 text-[11px] font-medium text-[#1B3B2B]">
                      {contract.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#5C584F]">
                    {contract.category} · {contract.contactPerson} ·{' '}
                    <span className="font-mono-tabular">{contract.phone}</span> · {contract.city}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4 lg:text-right">
                <div>
                  <span className="block text-[#7A7467]">Payment Terms</span>
                  <span className="font-medium text-[#1D241E]">{contract.paymentTerms}</span>
                </div>
                <div>
                  <span className="block text-[#7A7467]">Contract Discount</span>
                  <span className="font-mono-tabular font-medium text-[#1B3B2B]">
                    {contract.discountPercent}% off
                  </span>
                </div>
                <div>
                  <span className="block text-[#7A7467]">Delivery SLA</span>
                  <span className="font-mono-tabular font-medium text-[#1D241E]">
                    {contract.deliverySlaDays} day{contract.deliverySlaDays === 1 ? '' : 's'}
                  </span>
                </div>
                <div>
                  <span className="block text-[#7A7467]">Valid Until</span>
                  <span className="font-mono-tabular font-medium text-[#1D241E]">
                    {contract.validUntil}
                  </span>
                </div>
              </div>
            </div>

            {contract.notes && (
              <p className="border-b border-[#EFECE5] px-5 py-2.5 text-xs text-[#5C584F]">
                {contract.notes}
              </p>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EFECE5] text-[11px] font-medium uppercase tracking-wide text-[#7A7467]">
                  <tr>
                    <th className="px-5 py-2.5">Material / Plant</th>
                    <th className="px-5 py-2.5">Category</th>
                    <th className="px-5 py-2.5 text-right">Agreed Rate</th>
                    <th className="px-5 py-2.5 text-right">Available Qty</th>
                    <th className="px-5 py-2.5 text-right">Stock Status (Click to toggle)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F0E9]">
                  {contract.catalog.map((item) => {
                    const statusStyle =
                      item.stockStatus === 'in_stock'
                        ? 'bg-[#EAF2EC] text-[#1B3B2B]'
                        : item.stockStatus === 'low_stock'
                          ? 'bg-[#FDF6E7] text-[#8A5A10]'
                          : 'bg-[#FDF1EC] text-[#8F3E21]';
                    const statusText =
                      item.stockStatus === 'in_stock'
                        ? 'In Stock'
                        : item.stockStatus === 'low_stock'
                          ? 'Low Stock'
                          : 'Out of Stock';
                    return (
                      <tr key={item.id}>
                        <td className="px-5 py-2.5 font-medium text-[#1D241E]">{item.name}</td>
                        <td className="px-5 py-2.5 text-xs capitalize text-[#5C584F]">
                          {item.category.replace('_', ' ')}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono-tabular text-[#1D241E]">
                          {formatINR(item.agreedUnitPrice)} / {item.unit}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono-tabular text-[#4A463E]">
                          {item.availableQty}
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => cycleStockStatus(contract, item.id)}
                            className={`rounded px-2.5 py-0.5 text-xs font-medium transition hover:opacity-80 ${statusStyle}`}
                          >
                            {statusText}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>

      {/* New Pre-Contract Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-6 py-4">
              <div>
                <h3 className="font-display text-xl font-medium text-[#1D241E]">
                  Create Nursery Pre-Contract
                </h3>
                <p className="text-xs text-[#5C584F]">
                  Register supplier credit terms, wholesale discount, and contracted material catalog.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close pre-contract modal"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateContract} className="overflow-y-auto px-6 py-5 space-y-4">
              {formError && (
                <div className="rounded-lg border border-[#E9C4B8] bg-[#FDF1EC] px-3 py-2 text-sm text-[#8F3E21]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Nursery / Wholesaler Name *</label>
                  <input
                    required
                    value={nurseryName}
                    onChange={(e) => setNurseryName(e.target.value)}
                    placeholder="e.g. GreenLeaf Wholesale Growers"
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Primary Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as NurseryCategory)}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  >
                    {CONTRACT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Contact Person *</label>
                  <input
                    required
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">WhatsApp / Phone *</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919845001105"
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Payment Terms *</label>
                  <input
                    required
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder="Net 15 Days"
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Email (Optional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Credit Days</label>
                  <input
                    type="number"
                    min="0"
                    value={creditDays}
                    onChange={(e) => setCreditDays(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Discount (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Min Order (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={minOrderValue}
                    onChange={(e) => setMinOrderValue(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">SLA (Days)</label>
                  <input
                    type="number"
                    min="0"
                    value={deliverySlaDays}
                    onChange={(e) => setDeliverySlaDays(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">City</label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Valid Until</label>
                  <input
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>

              {/* Catalog Items */}
              <div className="border-t border-[#EFECE5] pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-medium text-[#1D241E]">Contracted Supply Catalog</span>
                  <button
                    type="button"
                    onClick={addCatalogRow}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1B3B2B] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add item
                  </button>
                </div>

                <div className="space-y-2">
                  {catalog.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        value={row.name}
                        onChange={(e) =>
                          setCatalog((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                          )
                        }
                        placeholder="Item name"
                        className="col-span-4 rounded-lg border border-[#DCD6C8] px-2.5 py-1.5 text-xs outline-none focus:border-[#1B3B2B]"
                      />
                      <select
                        value={row.category}
                        onChange={(e) =>
                          setCatalog((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, category: e.target.value as NurseryCatalogItem['category'] }
                                : r
                            )
                          )
                        }
                        className="col-span-3 rounded-lg border border-[#DCD6C8] bg-white px-2 py-1.5 text-xs outline-none focus:border-[#1B3B2B]"
                      >
                        {NURSERY_ITEM_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>{c.label}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0"
                        value={row.agreedUnitPrice}
                        onChange={(e) =>
                          setCatalog((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, agreedUnitPrice: e.target.value } : r
                            )
                          )
                        }
                        placeholder="₹ Rate"
                        className="col-span-2 rounded-lg border border-[#DCD6C8] px-2 py-1.5 font-mono-tabular text-xs outline-none focus:border-[#1B3B2B]"
                      />
                      <input
                        type="number"
                        min="0"
                        value={row.availableQty}
                        onChange={(e) =>
                          setCatalog((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, availableQty: e.target.value } : r
                            )
                          )
                        }
                        placeholder="Qty"
                        className="col-span-2 rounded-lg border border-[#DCD6C8] px-2 py-1.5 font-mono-tabular text-xs outline-none focus:border-[#1B3B2B]"
                      />
                      <button
                        type="button"
                        onClick={() => removeCatalogRow(idx)}
                        aria-label="Remove item row"
                        className="col-span-1 flex justify-center text-[#7A7467] hover:text-[#8F3E21]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Terms / Notes</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Delivery window, replacement guarantee, etc."
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-[#E4DFD4] pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#DCD6C8] px-4 py-2 text-sm font-medium text-[#4A463E] hover:bg-[#FAF8F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1B3B2B] px-4 py-2 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Pre-Contract'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
