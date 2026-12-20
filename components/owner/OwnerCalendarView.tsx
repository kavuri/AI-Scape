'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type {
  AvailabilityStatus,
  GardenerAvailabilityEntry,
  OwnerGardener,
} from '@/lib/types';
import { ownerApiFetch, scaleLabel } from './ownerUtils';

interface OwnerCalendarViewProps {
  gardeners: OwnerGardener[];
  availability: GardenerAvailabilityEntry[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

const STATUS_OPTIONS: Array<{
  value: AvailabilityStatus;
  label: string;
  cellClass: string;
}> = [
  { value: 'available', label: 'Available', cellClass: 'bg-[#EAF2EC] text-[#1B3B2B] border-[#CFE0D4]' },
  { value: 'booked', label: 'Booked', cellClass: 'bg-[#FDF1EC] text-[#8F3E21] border-[#EFCBC0]' },
  { value: 'half_day', label: 'Half Day', cellClass: 'bg-[#FDF6E7] text-[#8A5A10] border-[#EDE0BA]' },
  { value: 'on_leave', label: 'On Leave', cellClass: 'bg-[#EFECE5] text-[#5C584F] border-[#DCD6C8]' },
];

export default function OwnerCalendarView({
  gardeners,
  availability,
  onRefresh,
  onToast,
}: OwnerCalendarViewProps) {
  const [startOffsetDays, setStartOffsetDays] = useState(0);
  const [editingCell, setEditingCell] = useState<{
    gardener: OwnerGardener;
    date: string;
    existing?: GardenerAvailabilityEntry;
  } | null>(null);
  const [status, setStatus] = useState<AvailabilityStatus>('available');
  const [shift, setShift] = useState<'Full Day' | 'Morning' | 'Afternoon'>('Full Day');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const visibleDays = useMemo(() => {
    const days: Array<{ iso: string; weekday: string; dayNum: string; monthLabel: string }> = [];
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    base.setDate(base.getDate() + startOffsetDays);

    for (let i = 0; i < 10; i++) {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      const iso = d.toISOString().split('T')[0];
      days.push({
        iso,
        weekday: d.toLocaleDateString('en-IN', { weekday: 'short' }),
        dayNum: String(d.getDate()),
        monthLabel: d.toLocaleDateString('en-IN', { month: 'short' }),
      });
    }
    return days;
  }, [startOffsetDays]);

  const entryMap = useMemo(() => {
    const map = new Map<string, GardenerAvailabilityEntry>();
    for (const e of availability) {
      map.set(`${e.gardenerId}_${e.date}`, e);
    }
    return map;
  }, [availability]);

  function openCell(gardener: OwnerGardener, date: string) {
    const existing = entryMap.get(`${gardener.id}_${date}`);
    setEditingCell({ gardener, date, existing });
    setStatus(existing?.status || 'available');
    setShift(existing?.shift || 'Full Day');
    setNote(existing?.note || '');
  }

  async function handleSaveCell(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCell) return;
    setSaving(true);
    try {
      await ownerApiFetch('/api/owner/availability', {
        method: 'PUT',
        body: JSON.stringify({
          gardenerId: editingCell.gardener.id,
          dates: [editingCell.date],
          status,
          shift,
          note,
        }),
      });
      await onRefresh();
      setEditingCell(null);
      onToast(`Updated ${editingCell.gardener.name}'s schedule for ${editingCell.date}.`);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Unable to update availability.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-medium text-[#1D241E]">
            Availability Calendar
          </h2>
          <p className="mt-1 text-sm text-[#5C584F]">
            Click any date cell to mark gardeners available, half day, booked, or on leave.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setStartOffsetDays((d) => d - 7)}
            aria-label="Previous week"
            className="rounded-lg border border-[#DCD6C8] bg-white p-2 text-[#1D241E] hover:bg-[#FAF8F4]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setStartOffsetDays(0)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1D241E] hover:bg-[#FAF8F4] whitespace-nowrap shrink-0"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Today
          </button>
          <button
            type="button"
            onClick={() => setStartOffsetDays((d) => d + 7)}
            aria-label="Next week"
            className="rounded-lg border border-[#DCD6C8] bg-white p-2 text-[#1D241E] hover:bg-[#FAF8F4]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-[#5C584F]">
        {STATUS_OPTIONS.map((opt) => (
          <div key={opt.value} className="flex items-center gap-1.5">
            <span className={`inline-block h-3 w-3 rounded border ${opt.cellClass}`} />
            {opt.label}
          </div>
        ))}
      </div>

      {/* Schedule Grid */}
      <div className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#E4DFD4] bg-[#FAF8F4]">
                <th className="sticky left-0 z-10 min-w-[190px] border-r border-[#E4DFD4] bg-[#FAF8F4] px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-[#5C584F]">
                  Gardener
                </th>
                {visibleDays.map((day) => (
                  <th
                    key={day.iso}
                    className="border-r border-[#EFECE5] px-2 py-2.5 text-center last:border-r-0"
                  >
                    <div className="text-[11px] font-medium text-[#7A7467]">{day.weekday}</div>
                    <div className="font-mono-tabular text-sm font-semibold text-[#1D241E]">
                      {day.dayNum} <span className="text-[11px] font-normal text-[#5C584F]">{day.monthLabel}</span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE5]">
              {gardeners.map((g) => (
                <tr key={g.id}>
                  <td className="sticky left-0 z-10 border-r border-[#E4DFD4] bg-white px-4 py-3">
                    <div className="font-medium text-[#1D241E]">{g.name}</div>
                    <div className="text-xs text-[#6B6559]">
                      Max {scaleLabel(g.maxScale)} · {g.city}
                    </div>
                  </td>
                  {visibleDays.map((day) => {
                    const entry = entryMap.get(`${g.id}_${day.iso}`);
                    const meta =
                      STATUS_OPTIONS.find((o) => o.value === (entry?.status || 'available')) ||
                      STATUS_OPTIONS[0];
                    return (
                      <td
                        key={day.iso}
                        className="border-r border-[#EFECE5] p-1.5 text-center align-middle last:border-r-0"
                      >
                        <button
                          type="button"
                          onClick={() => openCell(g, day.iso)}
                          className={`w-full rounded-lg border px-1.5 py-2 text-center transition hover:opacity-85 ${meta.cellClass}`}
                        >
                          <div className="text-[11px] font-semibold leading-tight">
                            {meta.label}
                          </div>
                          <div className="mt-0.5 truncate text-[10px] opacity-80">
                            {entry?.orderId ? entry.orderId : entry?.shift || 'Full Day'}
                          </div>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Slot Modal */}
      {editingCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-5 py-4">
              <div>
                <h3 className="font-display text-lg font-medium text-[#1D241E]">
                  Update Availability
                </h3>
                <p className="font-mono-tabular text-xs text-[#5C584F]">
                  {editingCell.gardener.name} · {editingCell.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                aria-label="Close availability editor"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCell} className="space-y-4 px-5 py-5">
              <div>
                <span className="mb-2 block text-xs font-medium text-[#4A463E]">Status</span>
                <div className="grid grid-cols-2 gap-2">
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setStatus(opt.value)}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                        status === opt.value
                          ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                          : 'border-[#DCD6C8] bg-[#FAF8F4] text-[#4A463E] hover:border-[#1B3B2B]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Shift</label>
                <select
                  value={shift}
                  onChange={(e) => setShift(e.target.value as 'Full Day' | 'Morning' | 'Afternoon')}
                  className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                >
                  <option value="Full Day">Full Day</option>
                  <option value="Morning">Morning</option>
                  <option value="Afternoon">Afternoon</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Notes</label>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional site note or leave reason"
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E4DFD4] pt-4">
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  className="rounded-lg border border-[#DCD6C8] px-4 py-2 text-sm font-medium text-[#4A463E] hover:bg-[#FAF8F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1B3B2B] px-4 py-2 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Slot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
