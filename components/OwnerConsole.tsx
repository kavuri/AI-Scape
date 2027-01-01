'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  CalendarDays,
  CheckCheck,
  ClipboardList,
  ExternalLink,
  FileText,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquareQuote,
  RefreshCw,
  Store,
  Tag,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import type { AuthenticatedUser, OwnerOverviewResponse } from '@/lib/types';
import OwnerCalendarView from './owner/OwnerCalendarView';
import OwnerContractsView from './owner/OwnerContractsView';
import OwnerFeedbackView from './owner/OwnerFeedbackView';
import OwnerGardenersView from './owner/OwnerGardenersView';
import OwnerInvoicesView from './owner/OwnerInvoicesView';
import OwnerOffersView from './owner/OwnerOffersView';
import OwnerOrdersView from './owner/OwnerOrdersView';
import OwnerPlantPricingView from './owner/OwnerPlantPricingView';
import OwnerVendorStoresView from './owner/OwnerVendorStoresView';
import { formatINR, ownerApiFetch } from './owner/ownerUtils';

type OwnerTab =
  | 'dashboard'
  | 'orders'
  | 'offers'
  | 'gardeners'
  | 'calendar'
  | 'contracts'
  | 'plant_pricing'
  | 'vendor_stores'
  | 'invoices'
  | 'feedback';

interface OwnerConsoleProps {
  user: AuthenticatedUser;
  onOpenCustomerStudio: () => void;
  onOpenWhatsApp: () => void;
  onOpenAccount: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{
  id: OwnerTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard & Sales', icon: LayoutDashboard },
  { id: 'orders', label: 'Work Orders', icon: ClipboardList },
  { id: 'offers', label: 'Offers & Campaigns', icon: Tag },
  { id: 'gardeners', label: 'Gardeners', icon: Users },
  { id: 'calendar', label: 'Availability', icon: CalendarDays },
  { id: 'contracts', label: 'Pre-Contracts', icon: Building2 },
  { id: 'plant_pricing', label: 'Plant Pricing', icon: IndianRupee },
  { id: 'vendor_stores', label: 'Vendor Stores', icon: Store },
  { id: 'invoices', label: 'Materials Invoices', icon: FileText },
  { id: 'feedback', label: 'Feedback & Reviews', icon: MessageSquareQuote },
];

export default function OwnerConsole({
  user,
  onOpenCustomerStudio,
  onOpenWhatsApp,
  onOpenAccount,
  onLogout,
}: OwnerConsoleProps) {
  const [activeTab, setActiveTab] = useState<OwnerTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [overview, setOverview] = useState<OwnerOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const showToast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  const loadOverview = useCallback(async () => {
    setError('');
    try {
      const data = await ownerApiFetch<OwnerOverviewResponse>('/api/owner/overview');
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load owner console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleMarkAllRead() {
    try {
      await ownerApiFetch('/api/owner/notifications', {
        method: 'PATCH',
        body: JSON.stringify({}),
      });
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to mark read.', 'error');
    }
  }

  const maxChartValue = overview
    ? Math.max(
        ...overview.salesMetrics.monthlySeries.flatMap((m) => [m.revenue, m.cost]),
        1
      )
    : 1;

  const maxCategoryValue = overview
    ? Math.max(...overview.salesMetrics.spendByCategory.map((c) => c.amount), 1)
    : 1;

  return (
    <div className="flex min-h-screen bg-[#F6F4EE] text-[#1D241E]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#E4DFD4] bg-[#FAF8F4] lg:flex">
        <div className="flex items-center justify-between border-b border-[#E4DFD4] px-5 py-4">
          <div>
            <span className="font-display text-xl font-medium tracking-tight text-[#1B3B2B]">
              AI Scape
            </span>
            <span className="block text-[11px] font-medium uppercase tracking-wider text-[#7A7467]">
              Owner Operations
            </span>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const badge =
              item.id === 'orders' && overview
                ? overview.workOrders.filter((w) => !w.assignedGardenerId).length
                : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-[#1B3B2B] text-white'
                    : 'text-[#3C3933] hover:bg-[#EFECE5]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badge > 0 && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold ${
                      active ? 'bg-white/20 text-white' : 'bg-[#FDF1EC] text-[#8F3E21]'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-[#E4DFD4] p-3">
          <button
            type="button"
            onClick={onOpenCustomerStudio}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1D241E] hover:bg-[#FAF8F4] whitespace-nowrap"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Customer Studio Preview
          </button>
          <div className="flex items-center justify-between px-2 pt-1 text-xs">
            <div className="min-w-0">
              <div className="truncate font-medium text-[#1D241E]">{user.name}</div>
              <div className="truncate font-mono-tabular text-[11px] text-[#7A7467]">
                {user.phone}
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5] hover:text-[#8F3E21]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Nav Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#1D241E]/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-[#FAF8F4] border-r border-[#E4DFD4]">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] px-5 py-4">
              <span className="font-display text-lg font-medium text-[#1B3B2B]">
                AI Scape Owner
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="rounded-lg p-1 text-[#5C584F]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-[#1B3B2B] text-white' : 'text-[#3C3933] hover:bg-[#EFECE5]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-[#E4DFD4] p-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenCustomerStudio();
                }}
                className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1D241E]"
              >
                Customer Studio Preview
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full rounded-lg border border-[#E9C4B8] bg-[#FDF1EC] px-3 py-2 text-xs font-medium text-[#8F3E21]"
              >
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#E4DFD4] bg-[#FAF8F4]/95 px-4 py-3 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="rounded-lg border border-[#DCD6C8] bg-white p-2 text-[#1D241E] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate font-display text-lg font-medium text-[#1D241E] sm:text-xl">
              {NAV_ITEMS.find((i) => i.id === activeTab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview()}
              aria-label="Refresh owner data"
              className="rounded-lg border border-[#DCD6C8] bg-white p-2 text-[#4A463E] hover:bg-[#EFECE5]"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setInboxOpen(true)}
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1D241E] hover:bg-[#EFECE5] whitespace-nowrap shrink-0"
            >
              <Bell className="h-4 w-4" />
              <span className="hidden sm:inline">Inbox</span>
              {overview && overview.unreadNotifications > 0 && (
                <span className="rounded bg-[#C25E3A] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-white">
                  {overview.unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenWhatsApp}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1B3B2B] hover:bg-[#EFECE5] whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-4 w-4" />
              <span className="hidden sm:inline">WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={onOpenAccount}
              aria-label="Owner account profile"
              className="rounded-lg border border-[#DCD6C8] bg-white p-2 text-[#4A463E] hover:bg-[#EFECE5]"
            >
              <UserCircle2 className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {loading ? (
            <div className="rounded-xl border border-[#E4DFD4] bg-white px-6 py-16 text-center text-sm text-[#5C584F]">
              Loading owner operations console...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[#E9C4B8] bg-[#FDF1EC] px-6 py-6 text-sm text-[#8F3E21]">
              {error}
            </div>
          ) : overview ? (
            <>
              {activeTab === 'dashboard' && (
                <div className="space-y-6">
                  {/* Top KPIs */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-xl border border-[#E4DFD4] bg-white p-5">
                      <div className="text-xs font-medium text-[#7A7467]">Total Revenue</div>
                      <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-[#1D241E]">
                        {formatINR(overview.salesMetrics.totalRevenue)}
                      </div>
                      <div className="mt-1 font-mono-tabular text-xs text-[#1B3B2B]">
                        Token collected: {formatINR(overview.salesMetrics.tokenCollected)}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E4DFD4] bg-white p-5">
                      <div className="text-xs font-medium text-[#7A7467]">Orders Overview</div>
                      <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-[#1D241E]">
                        {overview.salesMetrics.totalOrders}
                      </div>
                      <div className="mt-1 text-xs text-[#5C584F]">
                        {overview.salesMetrics.openOrders} open · {overview.salesMetrics.completedOrders} completed
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E4DFD4] bg-white p-5">
                      <div className="text-xs font-medium text-[#7A7467]">Material Spends & Payroll</div>
                      <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-[#C25E3A]">
                        {formatINR(overview.salesMetrics.materialSpend)}
                      </div>
                      <div className="mt-1 font-mono-tabular text-xs text-[#5C584F]">
                        Monthly payroll est: {formatINR(overview.salesMetrics.gardenerPayrollCommitment)}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E4DFD4] bg-white p-5">
                      <div className="text-xs font-medium text-[#7A7467]">Gross Profit & Margin</div>
                      <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-[#1B3B2B]">
                        {formatINR(overview.salesMetrics.grossProfit)}
                      </div>
                      <div className="mt-1 font-mono-tabular text-xs text-[#5C584F]">
                        {overview.salesMetrics.grossMarginPercent}% gross margin · {overview.salesMetrics.activeWholesalers} wholesalers
                      </div>
                    </div>
                  </div>

                  {/* Charts Row */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <section className="rounded-xl border border-[#E4DFD4] bg-white p-5 lg:col-span-7">
                      <div className="mb-4 flex items-center justify-between">
                        <div>
                          <h2 className="font-display text-lg font-medium text-[#1D241E]">
                            Revenue vs Operating Cost
                          </h2>
                          <p className="text-xs text-[#5C584F]">Monthly performance snapshot</p>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-[#5C584F]">
                          <span className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-sm bg-[#1B3B2B]" /> Revenue
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-sm bg-[#C25E3A]" /> Cost
                          </span>
                        </div>
                      </div>

                      <div className="grid h-52 grid-cols-4 gap-4 items-end border-b border-[#EFECE5] pb-2 pt-4">
                        {overview.salesMetrics.monthlySeries.map((m) => (
                          <div key={m.month} className="flex h-full flex-col items-center justify-end gap-2">
                            <div className="flex h-full w-full items-end justify-center gap-1.5">
                              <div
                                className="w-6 rounded-t bg-[#1B3B2B] transition-all"
                                style={{ height: `${Math.max(8, (m.revenue / maxChartValue) * 100)}%` }}
                                title={`Revenue: ${formatINR(m.revenue)}`}
                              />
                              <div
                                className="w-6 rounded-t bg-[#C25E3A] transition-all"
                                style={{ height: `${Math.max(8, (m.cost / maxChartValue) * 100)}%` }}
                                title={`Cost: ${formatINR(m.cost)}`}
                              />
                            </div>
                            <span className="font-mono-tabular text-xs font-medium text-[#5C584F]">
                              {m.month}
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="rounded-xl border border-[#E4DFD4] bg-white p-5 lg:col-span-5">
                      <h2 className="font-display text-lg font-medium text-[#1D241E]">
                        Invoiced Value by Category
                      </h2>
                      <p className="mb-4 text-xs text-[#5C584F]">
                        Plants, pots, soil, compost, fertilizers, turf & labor
                      </p>

                      <div className="space-y-3">
                        {overview.salesMetrics.spendByCategory.map((cat) => (
                          <div key={cat.category} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-[#3C3933]">{cat.label}</span>
                              <span className="font-mono-tabular text-[#5C584F]">
                                {formatINR(cat.amount)}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-[#EFECE5]">
                              <div
                                className="h-full rounded-full bg-[#1B3B2B]"
                                style={{
                                  width: `${Math.max(6, (cat.amount / maxCategoryValue) * 100)}%`,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>

                  {/* Wholesalers List */}
                  <section className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4DFD4] bg-[#FAF8F4] px-5 py-3.5">
                      <div>
                        <h2 className="font-display text-lg font-medium text-[#1D241E]">
                          Contracted Wholesalers & Nurseries
                        </h2>
                        <p className="text-xs text-[#5C584F]">
                          Active supply agreements and credit terms
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('contracts')}
                        className="rounded-lg border border-[#DCD6C8] bg-white px-3 py-1.5 text-xs font-medium text-[#1B3B2B] hover:bg-[#FAF8F4]"
                      >
                        Manage Pre-Contracts
                      </button>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-[#EFECE5] text-xs font-medium uppercase tracking-wide text-[#7A7467]">
                          <tr>
                            <th className="px-5 py-2.5">Wholesaler</th>
                            <th className="px-5 py-2.5">Category</th>
                            <th className="px-5 py-2.5">Contact</th>
                            <th className="px-5 py-2.5">Payment Terms</th>
                            <th className="px-5 py-2.5 text-right">Discount</th>
                            <th className="px-5 py-2.5 text-right">Catalog Items</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F3F0E9]">
                          {overview.contracts.map((c) => (
                            <tr key={c.id} className="hover:bg-[#FCFBF8]">
                              <td className="px-5 py-3 font-medium text-[#1D241E]">{c.nurseryName}</td>
                              <td className="px-5 py-3 text-xs text-[#5C584F]">{c.category}</td>
                              <td className="px-5 py-3 text-xs">
                                <div>{c.contactPerson}</div>
                                <div className="font-mono-tabular text-[#7A7467]">{c.phone}</div>
                              </td>
                              <td className="px-5 py-3 text-xs text-[#3C3933]">{c.paymentTerms}</td>
                              <td className="px-5 py-3 text-right font-mono-tabular text-xs font-medium text-[#1B3B2B]">
                                {c.discountPercent}%
                              </td>
                              <td className="px-5 py-3 text-right font-mono-tabular text-xs text-[#5C584F]">
                                {c.catalog.length}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )}

              {activeTab === 'orders' && (
                <OwnerOrdersView
                  workOrders={overview.workOrders}
                  gardeners={overview.gardeners}
                  availability={overview.availability}
                  contracts={overview.contracts}
                  procurements={overview.procurements}
                  onRefresh={loadOverview}
                  onToast={showToast}
                />
              )}

              {activeTab === 'gardeners' && (
                <OwnerGardenersView
                  gardeners={overview.gardeners}
                  availability={overview.availability}
                  onRefresh={loadOverview}
                  onToast={showToast}
                />
              )}

              {activeTab === 'calendar' && (
                <OwnerCalendarView
                  gardeners={overview.gardeners}
                  availability={overview.availability}
                  onRefresh={loadOverview}
                  onToast={showToast}
                />
              )}

              {activeTab === 'contracts' && (
                <OwnerContractsView
                  contracts={overview.contracts}
                  onRefresh={loadOverview}
                  onToast={showToast}
                />
              )}

              {activeTab === 'plant_pricing' && (
                <OwnerPlantPricingView onToast={showToast} />
              )}

              {activeTab === 'vendor_stores' && (
                <OwnerVendorStoresView
                  contracts={overview.contracts}
                  onToast={showToast}
                />
              )}

              {activeTab === 'invoices' && (
                <OwnerInvoicesView
                  invoices={overview.invoices}
                  workOrders={overview.workOrders}
                  onRefresh={loadOverview}
                  onToast={showToast}
                />
              )}

              {activeTab === 'offers' && (
                <OwnerOffersView
                  offers={overview.offers}
                  redemptions={overview.offerRedemptions}
                  stats={overview.offerStats}
                  onRefresh={loadOverview}
                  onToast={showToast}
                />
              )}

              {activeTab === 'feedback' && (
                <OwnerFeedbackView
                  feedback={overview.feedback}
                  stats={overview.feedbackStats}
                  gardeners={overview.gardeners}
                  workOrders={overview.workOrders}
                  onRefresh={loadOverview}
                  onToast={showToast}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Notification Inbox Drawer */}
      {inboxOpen && overview && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-[#1D241E]/35" onClick={() => setInboxOpen(false)} />
          <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-5 py-4">
              <div>
                <h3 className="font-display text-lg font-medium text-[#1D241E]">
                  Operations Inbox
                </h3>
                <p className="text-xs text-[#5C584F]">
                  {overview.emailConfigured
                    ? `Email forwarding active for ${overview.ownerEmail}`
                    : `In-app alerts active (add SMTP_HOST or RESEND_API_KEY for ${overview.ownerEmail} email delivery)`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInboxOpen(false)}
                aria-label="Close notifications"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center justify-between border-b border-[#EFECE5] px-5 py-2.5 text-xs">
              <span className="font-mono-tabular text-[#5C584F]">
                {overview.unreadNotifications} unread
              </span>
              {overview.unreadNotifications > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex items-center gap-1 font-medium text-[#1B3B2B] hover:underline"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>

            <div className="flex-1 divide-y divide-[#EFECE5] overflow-y-auto">
              {overview.notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (n.type === 'feedback_received') setActiveTab('feedback');
                    else setActiveTab('orders');
                    setInboxOpen(false);
                  }}
                  className={`block w-full px-5 py-4 text-left transition hover:bg-[#FCFBF8] ${
                    !n.read ? 'bg-[#F8F5EE]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1D241E]">{n.title}</span>
                    {!n.read && (
                      <span className="rounded bg-[#C25E3A] px-1.5 py-0.5 text-[10px] font-medium text-white">
                        New
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#5C584F]">{n.body}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[60] rounded-xl border px-4 py-3 text-sm font-medium shadow-sm ${
            toast.tone === 'error'
              ? 'border-[#E9C4B8] bg-[#FDF1EC] text-[#8F3E21]'
              : 'border-[#CFE0D4] bg-[#1B3B2B] text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
