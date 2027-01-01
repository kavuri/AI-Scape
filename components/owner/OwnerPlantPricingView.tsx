'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  IndianRupee,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sprout,
} from 'lucide-react';
import type { PlantPricingListResponse, PlantPricingRow } from '@/lib/types';
import { formatINR, ownerApiFetch } from './ownerUtils';

interface OwnerPlantPricingViewProps {
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

type FilterMode = 'all' | 'overridden' | 'vendor_min' | 'unpriced';

export default function OwnerPlantPricingView({
  onToast,
}: OwnerPlantPricingViewProps) {
  const [rows, setRows] = useState<PlantPricingRow[]>([]);
  const [summary, setSummary] = useState<PlantPricingListResponse['summary']>({
    total: 0,
    overridden: 0,
    vendorMin: 0,
    unpriced: 0,
  });
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [draftPrices, setDraftPrices] = useState<Record<string, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadPricing = useCallback(
    async (opts?: { search?: string; filter?: FilterMode }) => {
      const q = (opts?.search ?? search).trim();
      const f = opts?.filter ?? filter;
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (q) params.set('search', q);
        if (f !== 'all') params.set('filter', f);
        const data = await ownerApiFetch<PlantPricingListResponse>(
          `/api/owner/plant-pricing${params.toString() ? `?${params.toString()}` : ''}`
        );
        setRows(data.rows || []);
        if (data.summary) setSummary(data.summary);

        const nextPrices: Record<string, string> = {};
        const nextNotes: Record<string, string> = {};
        for (const r of data.rows || []) {
          nextPrices[r.speciesId] = r.ownerPrice !== null ? String(r.ownerPrice) : '';
          nextNotes[r.speciesId] = r.notes || '';
        }
        setDraftPrices(nextPrices);
        setDraftNotes(nextNotes);
      } catch (err) {
        onToast(
          err instanceof Error ? err.message : 'Unable to load plant pricing.',
          'error'
        );
      } finally {
        setLoading(false);
      }
    },
    [search, filter, onToast]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPricing({ search, filter });
    }, 180);
    return () => clearTimeout(timer);
  }, [search, filter, loadPricing]);

  const handleSyncVendorMinPrices = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await ownerApiFetch<
        PlantPricingListResponse & {
          syncStats?: { syncedCount: number; withVendorMinCount: number };
        }
      >('/api/owner/plant-pricing', { method: 'POST' });
      onToast(
        `Synced minimum vendor prices for ${res.syncStats?.syncedCount ?? res.rows.length} plants (${res.syncStats?.withVendorMinCount ?? 0} with vendor prices). Owner overrides were preserved.`
      );
      await loadPricing({ search, filter });
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Failed to sync vendor minimum prices.',
        'error'
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveOwnerPrice = async (
    row: PlantPricingRow,
    overrideValue?: number | null
  ) => {
    if (savingId) return;
    const rawStr = (draftPrices[row.speciesId] ?? '').trim();
    const notesStr = (draftNotes[row.speciesId] ?? '').trim();

    let payloadPrice: number | null;
    if (overrideValue === null) {
      payloadPrice = null;
    } else if (rawStr === '') {
      payloadPrice = null;
    } else {
      const num = Number(rawStr);
      if (!Number.isFinite(num) || num <= 0 || num > 1000000) {
        onToast('Enter a valid price between ₹1 and ₹10,00,000.', 'error');
        return;
      }
      payloadPrice = Math.round(num * 100) / 100;
    }

    setSavingId(row.speciesId);
    try {
      const res = await ownerApiFetch<{
        row: PlantPricingRow | null;
        summary: PlantPricingListResponse['summary'];
      }>('/api/owner/plant-pricing', {
        method: 'PATCH',
        body: JSON.stringify({
          speciesId: row.speciesId,
          ownerPrice: payloadPrice,
          notes: notesStr || null,
        }),
      });

      if (res.summary) setSummary(res.summary);
      if (res.row) {
        setRows((prev) =>
          prev.map((item) => (item.speciesId === row.speciesId ? res.row! : item))
        );
        setDraftPrices((prev) => ({
          ...prev,
          [row.speciesId]:
            res.row!.ownerPrice !== null ? String(res.row!.ownerPrice) : '',
        }));
        setDraftNotes((prev) => ({
          ...prev,
          [row.speciesId]: res.row!.notes || '',
        }));
      }

      onToast(
        payloadPrice === null
          ? `Reset ${row.commonName} to minimum vendor price.`
          : `Saved ${row.commonName} price at ${formatINR(payloadPrice)}.`
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Unable to save plant price.',
        'error'
      );
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Sync Action */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#DFD9CC] bg-white p-5">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#1B3B2B]">
            <IndianRupee className="h-3.5 w-3.5 text-[#C25E3A]" />
            <span>Authoritative Plant Pricing Table</span>
          </div>
          <h2 className="font-display text-xl font-medium text-[#181C18]">
            Plant Prices for Itemized Cost
          </h2>
          <p className="text-xs leading-relaxed text-[#576158]">
            Each plant automatically pulls the <strong>minimum vendor price</strong>{' '}
            from connected nurseries. Set a custom <strong>Owner Price</strong> to
            override it for any plant—that price is used directly in customer
            Itemized Cost quotes.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSyncVendorMinPrices()}
          disabled={syncing}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {syncing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {syncing ? 'Syncing…' : 'Sync Min Vendor Prices'}
        </button>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-3.5">
          <p className="text-[11px] font-medium text-[#6B746C]">Total Plants</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[#181C18]">
            {summary.total}
          </p>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-3.5">
          <p className="text-[11px] font-medium text-[#6B746C]">Owner Overrides</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[#1B3B2B]">
            {summary.overridden}
          </p>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-3.5">
          <p className="text-[11px] font-medium text-[#6B746C]">Min Vendor Priced</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[#256D85]">
            {summary.vendorMin}
          </p>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-3.5">
          <p className="text-[11px] font-medium text-[#6B746C]">Pending Price</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[#C25E3A]">
            {summary.unpriced}
          </p>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DFD9CC] bg-white p-3.5">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#7B837C]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search plant name or botanical name…"
            className="w-full rounded-lg border border-[#DFD9CC] bg-[#FAF8F4] pl-8 pr-3 py-2 text-xs text-[#181C18] placeholder:text-[#8A918A] focus:border-[#1B3B2B] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-[#F4F1EA] p-1 overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: `All (${summary.total})` },
              { id: 'overridden', label: `Owner Set (${summary.overridden})` },
              { id: 'vendor_min', label: `Min Vendor (${summary.vendorMin})` },
              { id: 'unpriced', label: `Unpriced (${summary.unpriced})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                filter === item.id
                  ? 'bg-white text-[#1B3B2B] shadow-xs'
                  : 'text-[#5A635B] hover:text-[#181C18]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Pricing Table */}
      <div className="overflow-hidden rounded-2xl border border-[#DFD9CC] bg-white">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#6B746C]">
            <Loader2 className="h-4 w-4 animate-spin text-[#1B3B2B]" />
            <span>Loading plant pricing table…</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-[#6B746C]">
            <Sprout className="h-6 w-6 text-[#9BA39C]" />
            <p>No plants match the current filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E0D5] bg-[#FAF8F4] text-[11px] uppercase tracking-[0.06em] text-[#636C64]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Plant (DB Species)</th>
                  <th className="px-3 py-3 font-semibold text-right">
                    Min Vendor Price
                  </th>
                  <th className="px-3 py-3 font-semibold">Owner Price (₹)</th>
                  <th className="px-3 py-3 font-semibold">Notes</th>
                  <th className="px-3 py-3 font-semibold text-right">
                    Active Quote Price
                  </th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0ECE4]">
                {rows.map((row) => {
                  const isSaving = savingId === row.speciesId;
                  const draftPrice = draftPrices[row.speciesId] ?? '';
                  const draftNote = draftNotes[row.speciesId] ?? '';
                  const currentOwnerStr =
                    row.ownerPrice !== null ? String(row.ownerPrice) : '';
                  const isDirty =
                    draftPrice.trim() !== currentOwnerStr ||
                    draftNote.trim() !== (row.notes || '');

                  return (
                    <tr
                      key={row.speciesId}
                      className="hover:bg-[#FCFBF8] transition-colors align-middle"
                    >
                      <td className="px-4 py-3 min-w-[200px]">
                        <p className="font-semibold text-[#181C18]">
                          {row.commonName}
                        </p>
                        <p className="text-[11px] text-[#6B746C] truncate">
                          {row.botanicalName ? (
                            <span className="italic">{row.botanicalName}</span>
                          ) : (
                            row.speciesId
                          )}{' '}
                          · {row.vendorListingCount.toLocaleString('en-IN')} vendor
                          listing{row.vendorListingCount === 1 ? '' : 's'}
                        </p>
                      </td>

                      <td className="px-3 py-3 text-right font-mono-tabular whitespace-nowrap">
                        {row.minVendorPrice !== null ? (
                          <div>
                            <p className="font-medium text-[#2A302A]">
                              {formatINR(row.minVendorPrice)}
                            </p>
                            {row.liveMaxVendorPrice !== null &&
                              row.liveMaxVendorPrice > row.minVendorPrice && (
                                <p className="text-[10px] text-[#7B837C]">
                                  up to {formatINR(row.liveMaxVendorPrice)}
                                </p>
                              )}
                          </div>
                        ) : (
                          <span className="text-[#9BA39C]">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3 min-w-[130px]">
                        <input
                          type="number"
                          min="1"
                          max="1000000"
                          step="1"
                          inputMode="decimal"
                          value={draftPrice}
                          onChange={(e) =>
                            setDraftPrices((prev) => ({
                              ...prev,
                              [row.speciesId]: e.target.value,
                            }))
                          }
                          placeholder={
                            row.minVendorPrice !== null
                              ? `${Math.round(row.minVendorPrice)}`
                              : 'Set price'
                          }
                          className="w-28 rounded-lg border border-[#D8D2C5] bg-white px-2.5 py-1.5 font-mono-tabular text-xs text-[#181C18] placeholder:text-[#A0A7A0] focus:border-[#1B3B2B] focus:outline-none"
                        />
                      </td>

                      <td className="px-3 py-3 min-w-[170px]">
                        <input
                          type="text"
                          maxLength={300}
                          value={draftNote}
                          onChange={(e) =>
                            setDraftNotes((prev) => ({
                              ...prev,
                              [row.speciesId]: e.target.value,
                            }))
                          }
                          placeholder="e.g., 8-inch nursery pot"
                          className="w-full max-w-[200px] rounded-lg border border-[#E4DFD4] bg-[#FAF8F4] px-2.5 py-1.5 text-[11px] text-[#2A302A] placeholder:text-[#A0A7A0] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                        />
                      </td>

                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        {row.effectivePrice !== null ? (
                          <div>
                            <p className="font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                              {formatINR(row.effectivePrice)}
                            </p>
                            <p
                              className={`text-[10px] font-medium ${
                                row.priceSource === 'owner_override'
                                  ? 'text-[#1B3B2B]'
                                  : 'text-[#256D85]'
                              }`}
                            >
                              {row.priceSource === 'owner_override'
                                ? 'Owner price'
                                : 'Min vendor'}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#9A4B35]">
                            Unpriced
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isSaving || !isDirty}
                            onClick={() => void handleSaveOwnerPrice(row)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1B3B2B] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#244E39] disabled:opacity-40 transition-colors cursor-pointer"
                          >
                            {isSaving ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            Save
                          </button>

                          {row.ownerPrice !== null && (
                            <button
                              type="button"
                              disabled={isSaving}
                              title="Reset to minimum vendor price"
                              onClick={() => void handleSaveOwnerPrice(row, null)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#DFD9CC] bg-white px-2 py-1.5 text-[11px] font-medium text-[#5A635B] hover:border-[#1B3B2B] hover:text-[#1B3B2B] disabled:opacity-40 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reset
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
