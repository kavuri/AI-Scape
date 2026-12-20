'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  ShieldCheck,
  Star,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AvailabilityStatus,
  GardenerAvailabilityEntry,
  GardenerPaymentTerms,
  OwnerGardener,
  ProjectScale,
} from '@/lib/types';
import {
  formatPaymentModelLabel,
  formatPaymentTermsShort,
  ownerApiFetch,
  scaleLabel,
  todayIso,
} from './ownerUtils';

interface OwnerGardenersViewProps {
  gardeners: OwnerGardener[];
  availability: GardenerAvailabilityEntry[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

const DEFAULT_SKILLS = [
  'Balcony Setup',
  'Drip Irrigation',
  'Vertical Wall',
  'Indoor Plants',
  'Terracotta Styling',
  'Artificial Grass',
  'Soil & Composting',
  'Courtyard Hardscape',
  'Repotting',
];

export default function OwnerGardenersView({
  gardeners,
  availability,
  onRefresh,
  onToast,
}: OwnerGardenersViewProps) {
  const [selectedDate, setSelectedDate] = useState(todayIso());
  const [search, setSearch] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available_only'>('all');
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [editingGardener, setEditingGardener] = useState<OwnerGardener | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Onboard form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+91');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [experienceYears, setExperienceYears] = useState('3');
  const [maxScale, setMaxScale] = useState<ProjectScale>('medium');
  const [selectedSkills, setSelectedSkills] = useState<string[]>(['Balcony Setup']);
  const [aadhaar, setAadhaar] = useState('');
  const [pan, setPan] = useState('');
  const [paymentModel, setPaymentModel] = useState<GardenerPaymentTerms['model']>('monthly_salary');
  const [monthlySalary, setMonthlySalary] = useState('22000');
  const [dailyWage, setDailyWage] = useState('1100');
  const [commissionPercent, setCommissionPercent] = useState('15');
  const [paymentCycle, setPaymentCycle] = useState('1st of every month');
  const [advancePolicy, setAdvancePolicy] = useState('Up to 25% advance for site conveyance');
  const [payoutMethod, setPayoutMethod] = useState<GardenerPaymentTerms['payoutMethod']>('Bank Transfer');
  const [accountLabel, setAccountLabel] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');

  // Edit payment terms state
  const [editTerms, setEditTerms] = useState<GardenerPaymentTerms | null>(null);
  const [editMaxScale, setEditMaxScale] = useState<ProjectScale>('medium');
  const [editStatus, setEditStatus] = useState<'active' | 'inactive'>('active');

  const availabilityByGardener = useMemo(() => {
    const map = new Map<string, GardenerAvailabilityEntry>();
    for (const entry of availability) {
      if (entry.date === selectedDate) {
        map.set(entry.gardenerId, entry);
      }
    }
    return map;
  }, [availability, selectedDate]);

  const availableTodayCount = useMemo(() => {
    return gardeners.filter((g) => {
      const entry = availabilityByGardener.get(g.id);
      return g.status === 'active' && (!entry || entry.status === 'available' || entry.status === 'half_day');
    }).length;
  }, [gardeners, availabilityByGardener]);

  const filteredGardeners = useMemo(() => {
    const q = search.trim().toLowerCase();
    return gardeners.filter((g) => {
      const entry = availabilityByGardener.get(g.id);
      const isAvail = !entry || entry.status === 'available' || entry.status === 'half_day';
      if (availabilityFilter === 'available_only' && (!isAvail || g.status !== 'active')) {
        return false;
      }
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.phone.toLowerCase().includes(q) ||
        g.city.toLowerCase().includes(q) ||
        g.skills.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [gardeners, availabilityByGardener, availabilityFilter, search]);

  function getStatusMeta(status: AvailabilityStatus | undefined) {
    if (status === 'booked') return { label: 'Booked', cls: 'text-[#8F3E21] bg-[#FDF1EC]' };
    if (status === 'on_leave') return { label: 'On Leave', cls: 'text-[#5C584F] bg-[#EFECE5]' };
    if (status === 'half_day') return { label: 'Half Day', cls: 'text-[#8A5A10] bg-[#FDF6E7]' };
    return { label: 'Available', cls: 'text-[#1B3B2B] bg-[#EAF2EC]' };
  }

  function resetOnboardForm() {
    setName('');
    setPhone('+91');
    setEmail('');
    setCity('Bengaluru');
    setAddress('');
    setExperienceYears('3');
    setMaxScale('medium');
    setSelectedSkills(['Balcony Setup']);
    setAadhaar('');
    setPan('');
    setPaymentModel('monthly_salary');
    setMonthlySalary('22000');
    setDailyWage('1100');
    setCommissionPercent('15');
    setPaymentCycle('1st of every month');
    setAdvancePolicy('Up to 25% advance for site conveyance');
    setPayoutMethod('Bank Transfer');
    setAccountLabel('');
    setPaymentNotes('');
    setFormError('');
  }

  function toggleSkill(skill: string) {
    setSelectedSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
    );
  }

  async function handleOnboardSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        name,
        phone,
        email: email.trim() || undefined,
        city,
        address,
        experienceYears: Number(experienceYears) || 1,
        maxScale,
        skills: selectedSkills,
        aadhaar,
        pan,
        paymentTerms: {
          model: paymentModel,
          monthlySalary: paymentModel === 'monthly_salary' ? Number(monthlySalary) || 0 : undefined,
          dailyWage: paymentModel === 'daily_wage' ? Number(dailyWage) || 0 : undefined,
          commissionPercent:
            paymentModel === 'per_project' ? Number(commissionPercent) || 0 : Number(commissionPercent) || 0,
          paymentCycle,
          advancePolicy,
          payoutMethod,
          accountLabel: accountLabel.trim() || 'Pending setup',
          notes: paymentNotes.trim() || undefined,
        },
      };

      await ownerApiFetch('/api/owner/gardeners', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      await onRefresh();
      setOnboardOpen(false);
      resetOnboardForm();
      onToast('Gardener onboarded with masked KYC and login account created.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to onboard gardener.');
    } finally {
      setSaving(false);
    }
  }

  function openEditTerms(gardener: OwnerGardener) {
    setEditingGardener(gardener);
    setEditTerms({ ...gardener.paymentTerms });
    setEditMaxScale(gardener.maxScale);
    setEditStatus(gardener.status);
    setFormError('');
  }

  async function handleSaveEditTerms(e: React.FormEvent) {
    e.preventDefault();
    if (!editingGardener || !editTerms) return;
    setSaving(true);
    setFormError('');
    try {
      await ownerApiFetch(`/api/owner/gardeners/${editingGardener.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: editStatus,
          maxScale: editMaxScale,
          paymentTerms: editTerms,
        }),
      });
      await onRefresh();
      setEditingGardener(null);
      onToast(`Updated payment terms for ${editingGardener.name}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-2xl font-medium text-[#1D241E]">
            Gardeners Directory
          </h2>
          <p className="mt-1 text-sm text-[#5C584F]">
            Track onboarding KYC, phone-OTP login accounts, payment terms, and daily availability.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            resetOnboardForm();
            setOnboardOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B3B2B] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#244E39] whitespace-nowrap shrink-0"
        >
          <UserPlus className="h-4 w-4" />
          Onboard Gardener
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E4DFD4] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A7467]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, skill..."
              className="w-full rounded-lg border border-[#DCD6C8] bg-[#FAF8F4] py-2 pl-9 pr-3 text-sm text-[#1D241E] outline-none focus:border-[#1B3B2B]"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="gardener-date-filter" className="text-xs font-medium text-[#5C584F] whitespace-nowrap">
              Check date
            </label>
            <input
              id="gardener-date-filter"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-[#DCD6C8] bg-[#FAF8F4] px-3 py-1.5 font-mono-tabular text-sm text-[#1D241E] outline-none focus:border-[#1B3B2B]"
            />
          </div>

          <button
            type="button"
            onClick={() =>
              setAvailabilityFilter((prev) =>
                prev === 'all' ? 'available_only' : 'all'
              )
            }
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
              availabilityFilter === 'available_only'
                ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                : 'border-[#DCD6C8] bg-white text-[#1D241E] hover:bg-[#FAF8F4]'
            }`}
          >
            Available on {selectedDate} ({availableTodayCount})
          </button>
        </div>

        <p className="font-mono-tabular text-xs text-[#5C584F] whitespace-nowrap">
          {filteredGardeners.length} of {gardeners.length} shown
        </p>
      </div>

      {/* Directory Table */}
      <div className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E4DFD4] bg-[#FAF8F4] text-xs font-medium uppercase tracking-wide text-[#5C584F]">
              <tr>
                <th className="px-4 py-3">Gardener</th>
                <th className="px-4 py-3">Availability ({selectedDate.slice(5)})</th>
                <th className="px-4 py-3">Scale & Skills</th>
                <th className="px-4 py-3">Salary / Payment Terms</th>
                <th className="px-4 py-3">Masked KYC</th>
                <th className="px-4 py-3">Performance</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE5]">
              {filteredGardeners.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-[#6B6559]">
                    No gardeners match your current date or search filter.
                  </td>
                </tr>
              ) : (
                filteredGardeners.map((g) => {
                  const entry = availabilityByGardener.get(g.id);
                  const statusMeta = getStatusMeta(entry?.status);
                  return (
                    <tr key={g.id} className="hover:bg-[#FCFBF8] transition-colors">
                      <td className="px-4 py-3.5 align-top">
                        <div className="font-medium text-[#1D241E]">{g.name}</div>
                        <div className="font-mono-tabular text-xs text-[#5C584F]">{g.phone}</div>
                        <div className="mt-0.5 text-xs text-[#7A7467]">{g.city}</div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${statusMeta.cls}`}>
                          {g.status === 'inactive' ? 'Inactive' : statusMeta.label}
                        </span>
                        {entry?.shift && (
                          <div className="mt-1 text-xs text-[#6B6559]">{entry.shift}</div>
                        )}
                        {entry?.note && (
                          <div className="mt-0.5 max-w-[160px] truncate text-xs text-[#7A7467]">
                            {entry.note}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="text-xs font-medium text-[#1D241E]">
                          Up to {scaleLabel(g.maxScale)} projects
                        </div>
                        <div className="mt-1 text-xs text-[#5C584F] max-w-[200px]">
                          {g.skills.slice(0, 3).join(' · ')}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="font-mono-tabular font-medium text-[#1D241E]">
                          {formatPaymentTermsShort(g.paymentTerms)}
                        </div>
                        <div className="mt-0.5 text-xs text-[#5C584F]">
                          {formatPaymentModelLabel(g.paymentTerms.model)} · {g.paymentTerms.paymentCycle}
                        </div>
                        <div className="mt-0.5 text-xs text-[#7A7467]">
                          {g.paymentTerms.payoutMethod}: {g.paymentTerms.accountLabel}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-center gap-1 text-xs font-medium text-[#1B3B2B]">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Verified
                        </div>
                        <div className="mt-1 font-mono-tabular text-xs text-[#5C584F]">
                          A: {g.aadhaarMasked}
                        </div>
                        <div className="font-mono-tabular text-xs text-[#5C584F]">
                          P: {g.panMasked}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-center gap-1 font-mono-tabular text-sm font-medium text-[#1D241E]">
                          <Star className="h-3.5 w-3.5 fill-[#C25E3A] text-[#C25E3A]" />
                          {g.rating.toFixed(1)}
                        </div>
                        <div className="font-mono-tabular text-xs text-[#5C584F]">
                          {g.completedJobs} jobs done
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-right">
                        <button
                          type="button"
                          onClick={() => openEditTerms(g)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1D241E] transition hover:bg-[#FAF8F4] whitespace-nowrap shrink-0"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Payment Terms
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Onboard Gardener Modal */}
      {onboardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-6 py-4">
              <div>
                <h3 className="font-display text-xl font-medium text-[#1D241E]">
                  Onboard New Gardener
                </h3>
                <p className="text-xs text-[#5C584F]">
                  Collect KYC (stored masked only), set payment terms, and auto-create phone-OTP login.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOnboardOpen(false)}
                aria-label="Close onboarding modal"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleOnboardSubmit} className="overflow-y-auto px-6 py-5 space-y-5">
              {formError && (
                <div className="rounded-lg border border-[#E9C4B8] bg-[#FDF1EC] px-3.5 py-2.5 text-sm text-[#8F3E21]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Full Name *</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Mahesh Verma"
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Mobile Phone (Login ID) *</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919876543210"
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Email (Optional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="gardener@example.com"
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">City</label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Home / Base Address</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Area, landmark, pincode"
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                />
              </div>

              {/* KYC Section */}
              <div className="border-t border-[#EFECE5] pt-4">
                <div className="mb-3 flex items-center gap-2 text-sm font-medium text-[#1D241E]">
                  <ShieldCheck className="h-4 w-4 text-[#1B3B2B]" />
                  Identity & KYC Verification (auto-masked on save)
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Aadhaar Number (12 digits) *</label>
                    <input
                      required
                      value={aadhaar}
                      onChange={(e) => setAadhaar(e.target.value)}
                      placeholder="1234 5678 9012"
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">PAN Card Number *</label>
                    <input
                      required
                      value={pan}
                      onChange={(e) => setPan(e.target.value.toUpperCase())}
                      placeholder="ABCDE1234F"
                      maxLength={10}
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm uppercase outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                </div>
              </div>

              {/* Skills & Scale */}
              <div className="border-t border-[#EFECE5] pt-4 space-y-3">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Max Project Scale</label>
                    <select
                      value={maxScale}
                      onChange={(e) => setMaxScale(e.target.value as ProjectScale)}
                      className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                    >
                      <option value="small">Small (Balconies & Planters)</option>
                      <option value="medium">Medium (Full Balcony / Patio)</option>
                      <option value="large">Large (Terraces & Courtyards)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Experience (Years)</label>
                    <input
                      type="number"
                      min="0"
                      max="40"
                      value={experienceYears}
                      onChange={(e) => setExperienceYears(e.target.value)}
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-xs font-medium text-[#4A463E]">Skills</span>
                  <div className="flex flex-wrap gap-2">
                    {DEFAULT_SKILLS.map((skill) => {
                      const active = selectedSkills.includes(skill);
                      return (
                        <button
                          key={skill}
                          type="button"
                          onClick={() => toggleSkill(skill)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                            active
                              ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                              : 'border-[#DCD6C8] bg-[#FAF8F4] text-[#4A463E] hover:border-[#1B3B2B]'
                          }`}
                        >
                          {skill}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Payment Terms */}
              <div className="border-t border-[#EFECE5] pt-4 space-y-4">
                <h4 className="text-sm font-medium text-[#1D241E]">Agreed Payment Terms</h4>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Compensation Model</label>
                    <select
                      value={paymentModel}
                      onChange={(e) => setPaymentModel(e.target.value as GardenerPaymentTerms['model'])}
                      className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                    >
                      <option value="monthly_salary">Monthly Salary</option>
                      <option value="daily_wage">Daily Wage</option>
                      <option value="per_project">Per-Project %</option>
                    </select>
                  </div>

                  {paymentModel === 'monthly_salary' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#4A463E]">Monthly Salary (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={monthlySalary}
                        onChange={(e) => setMonthlySalary(e.target.value)}
                        className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                      />
                    </div>
                  )}

                  {paymentModel === 'daily_wage' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#4A463E]">Daily Wage (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={dailyWage}
                        onChange={(e) => setDailyWage(e.target.value)}
                        className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">
                      {paymentModel === 'per_project' ? 'Project Share (%)' : 'Bonus Share (%)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={commissionPercent}
                      onChange={(e) => setCommissionPercent(e.target.value)}
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Payout Cycle</label>
                    <input
                      value={paymentCycle}
                      onChange={(e) => setPaymentCycle(e.target.value)}
                      placeholder="1st of every month"
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Payout Method</label>
                    <select
                      value={payoutMethod}
                      onChange={(e) => setPayoutMethod(e.target.value as GardenerPaymentTerms['payoutMethod'])}
                      className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                    >
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="UPI">UPI</option>
                      <option value="Cheque">Cheque</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Bank / UPI Label</label>
                    <input
                      value={accountLabel}
                      onChange={(e) => setAccountLabel(e.target.value)}
                      placeholder="e.g. SBI •••• 3412"
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Advance Policy</label>
                    <input
                      value={advancePolicy}
                      onChange={(e) => setAdvancePolicy(e.target.value)}
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Notes</label>
                    <input
                      value={paymentNotes}
                      onChange={(e) => setPaymentNotes(e.target.value)}
                      placeholder="Any special clauses"
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-[#E4DFD4] pt-4">
                <button
                  type="button"
                  onClick={() => setOnboardOpen(false)}
                  className="rounded-lg border border-[#DCD6C8] px-4 py-2 text-sm font-medium text-[#4A463E] hover:bg-[#FAF8F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1B3B2B] px-4 py-2 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" />
                  {saving ? 'Onboarding...' : 'Sign Up & Save Gardener'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Payment Terms Modal */}
      {editingGardener && editTerms && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-6 py-4">
              <div>
                <h3 className="font-display text-lg font-medium text-[#1D241E]">
                  Payment Terms — {editingGardener.name}
                </h3>
                <p className="text-xs text-[#5C584F] font-mono-tabular">
                  {editingGardener.phone} · Aadhaar {editingGardener.aadhaarMasked}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingGardener(null)}
                aria-label="Close payment terms modal"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditTerms} className="overflow-y-auto px-6 py-5 space-y-4">
              {formError && (
                <div className="rounded-lg border border-[#E9C4B8] bg-[#FDF1EC] px-3 py-2 text-sm text-[#8F3E21]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Account Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as 'active' | 'inactive')}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Max Scale</label>
                  <select
                    value={editMaxScale}
                    onChange={(e) => setEditMaxScale(e.target.value as ProjectScale)}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  >
                    <option value="small">Small</option>
                    <option value="medium">Medium</option>
                    <option value="large">Large</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Model</label>
                  <select
                    value={editTerms.model}
                    onChange={(e) =>
                      setEditTerms({
                        ...editTerms,
                        model: e.target.value as GardenerPaymentTerms['model'],
                      })
                    }
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  >
                    <option value="monthly_salary">Monthly Salary</option>
                    <option value="daily_wage">Daily Wage</option>
                    <option value="per_project">Per-Project %</option>
                  </select>
                </div>
                {editTerms.model === 'monthly_salary' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Monthly Salary (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={editTerms.monthlySalary ?? 0}
                      onChange={(e) =>
                        setEditTerms({ ...editTerms, monthlySalary: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                )}
                {editTerms.model === 'daily_wage' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Daily Wage (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={editTerms.dailyWage ?? 0}
                      onChange={(e) =>
                        setEditTerms({ ...editTerms, dailyWage: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                )}
                {editTerms.model === 'per_project' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#4A463E]">Share (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={editTerms.commissionPercent ?? 0}
                      onChange={(e) =>
                        setEditTerms({ ...editTerms, commissionPercent: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Payment Cycle</label>
                  <input
                    value={editTerms.paymentCycle}
                    onChange={(e) => setEditTerms({ ...editTerms, paymentCycle: e.target.value })}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Method</label>
                  <select
                    value={editTerms.payoutMethod}
                    onChange={(e) =>
                      setEditTerms({
                        ...editTerms,
                        payoutMethod: e.target.value as GardenerPaymentTerms['payoutMethod'],
                      })
                    }
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="UPI">UPI</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Account / UPI Label</label>
                <input
                  value={editTerms.accountLabel}
                  onChange={(e) => setEditTerms({ ...editTerms, accountLabel: e.target.value })}
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Advance Policy</label>
                <input
                  value={editTerms.advancePolicy}
                  onChange={(e) => setEditTerms({ ...editTerms, advancePolicy: e.target.value })}
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-[#E4DFD4] pt-4">
                <button
                  type="button"
                  onClick={() => setEditingGardener(null)}
                  className="rounded-lg border border-[#DCD6C8] px-4 py-2 text-sm font-medium text-[#4A463E] hover:bg-[#FAF8F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1B3B2B] px-4 py-2 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {saving ? 'Saving...' : 'Save Terms'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
