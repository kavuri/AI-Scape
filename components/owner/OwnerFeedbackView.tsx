'use client';

import { useMemo, useState } from 'react';
import { MessageSquarePlus, Star, X } from 'lucide-react';
import type {
  CustomerFeedback,
  OwnerFeedbackStats,
  OwnerGardener,
  OwnerWorkOrder,
} from '@/lib/types';
import { ownerApiFetch } from './ownerUtils';

interface OwnerFeedbackViewProps {
  feedback: CustomerFeedback[];
  stats: OwnerFeedbackStats;
  gardeners: OwnerGardener[];
  workOrders: OwnerWorkOrder[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export default function OwnerFeedbackView({
  feedback,
  stats,
  gardeners,
  workOrders,
  onRefresh,
  onToast,
}: OwnerFeedbackViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'featured' | '5star'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Add review state
  const [workOrderId, setWorkOrderId] = useState(workOrders[0]?.orderId || '');
  const [customerName, setCustomerName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [projectTitle, setProjectTitle] = useState('');
  const [gardenerId, setGardenerId] = useState(gardeners[0]?.id || '');
  const [rating, setRating] = useState('5');
  const [wouldRecommend, setWouldRecommend] = useState(true);
  const [onTimeDelivery, setOnTimeDelivery] = useState(true);
  const [headline, setHeadline] = useState('');
  const [comment, setComment] = useState('');
  const [featured, setFeatured] = useState(true);

  const filteredFeedback = useMemo(() => {
    if (filterMode === 'featured') return feedback.filter((f) => f.featured);
    if (filterMode === '5star') return feedback.filter((f) => f.rating === 5);
    return feedback;
  }, [feedback, filterMode]);

  async function toggleFeatured(fb: CustomerFeedback) {
    try {
      await ownerApiFetch(`/api/owner/feedback/${fb.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ featured: !fb.featured }),
      });
      await onRefresh();
      onToast(
        !fb.featured
          ? `Featured ${fb.customerName}'s testimonial.`
          : `Removed ${fb.customerName}'s review from featured testimonials.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update testimonial.', 'error');
    }
  }

  async function handleAddReview(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await ownerApiFetch('/api/owner/feedback', {
        method: 'POST',
        body: JSON.stringify({
          workOrderId: workOrderId || 'WO-MANUAL',
          customerName,
          city,
          projectTitle: projectTitle || 'Balcony Garden Setup',
          gardenerId: gardenerId || null,
          rating: Number(rating) || 5,
          wouldRecommend,
          onTimeDelivery,
          headline,
          comment,
          featured,
        }),
      });
      await onRefresh();
      setModalOpen(false);
      setCustomerName('');
      setHeadline('');
      setComment('');
      onToast('Customer review recorded and statistics updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add review.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-medium text-[#1D241E]">
            Customer Feedback & Testimonials
          </h2>
          <p className="mt-1 text-sm text-[#5C584F]">
            Monitor delivery satisfaction statistics and curate verified testimonials for your storefront.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B3B2B] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#244E39] whitespace-nowrap shrink-0"
        >
          <MessageSquarePlus className="h-4 w-4" />
          Log Customer Review
        </button>
      </div>

      {/* Concrete Statistics Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">Average Rating</div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono-tabular text-2xl font-semibold text-[#1D241E]">
            {stats.averageRating.toFixed(2)}
            <span className="text-xs font-normal text-[#7A7467]">/ 5.0</span>
          </div>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">Total Reviews</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#1D241E]">
            {stats.totalReviews}
          </div>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">Would Recommend</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#1B3B2B]">
            {stats.recommendPercent}%
          </div>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">On-Time Delivery</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#1D241E]">
            {stats.onTimePercent}%
          </div>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <div className="text-xs font-medium text-[#7A7467]">Featured Quotes</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-[#C25E3A]">
            {stats.featuredCount}
          </div>
        </div>
      </div>

      {/* Star Rating Distribution */}
      <div className="rounded-xl border border-[#E4DFD4] bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-[#1D241E]">Rating Distribution</h3>
          <div className="flex items-center gap-2">
            {([
              ['all', `All (${feedback.length})`],
              ['featured', `Featured (${stats.featuredCount})`],
              ['5star', '5-Star Only'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  filterMode === key
                    ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                    : 'border-[#DCD6C8] bg-[#FAF8F4] text-[#4A463E] hover:border-[#1B3B2B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          {stats.distribution.map((row) => (
            <div key={row.stars} className="flex items-center gap-3 text-xs">
              <span className="w-14 font-mono-tabular text-[#4A463E]">{row.stars} stars</span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#EFECE5]">
                <div
                  className="h-full rounded-full bg-[#1B3B2B] transition-all"
                  style={{ width: `${row.percent}%` }}
                />
              </div>
              <span className="w-16 text-right font-mono-tabular text-[#5C584F]">
                {row.count} ({row.percent}%)
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Testimonials List */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {filteredFeedback.map((fb) => (
          <article
            key={fb.id}
            className="flex flex-col justify-between rounded-xl border border-[#E4DFD4] bg-white p-5"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-0.5">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      className={`h-4 w-4 ${
                        i < fb.rating
                          ? 'fill-[#C25E3A] text-[#C25E3A]'
                          : 'text-[#DCD6C8]'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => toggleFeatured(fb)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition whitespace-nowrap shrink-0 ${
                    fb.featured
                      ? 'border-[#1B3B2B] bg-[#EAF2EC] text-[#1B3B2B]'
                      : 'border-[#DCD6C8] bg-white text-[#5C584F] hover:border-[#1B3B2B]'
                  }`}
                >
                  {fb.featured ? 'Featured Testimonial' : 'Feature'}
                </button>
              </div>

              <h4 className="mt-3 font-display text-base font-medium text-[#1D241E]">
                &ldquo;{fb.headline}&rdquo;
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-[#4A463E]">
                {fb.comment}
              </p>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE5] pt-3 text-xs text-[#6B6559]">
              <div>
                <span className="font-medium text-[#1D241E]">{fb.customerName}</span> · {fb.city}
                <div className="font-mono-tabular text-[11px] text-[#7A7467]">
                  {fb.workOrderId} · {fb.projectTitle}
                </div>
              </div>
              <div className="text-right">
                <div>Lead: {fb.gardenerName}</div>
                <div className="text-[11px] text-[#1B3B2B]">
                  {fb.onTimeDelivery ? 'On-time' : 'Slightly delayed'} ·{' '}
                  {fb.wouldRecommend ? 'Recommends' : 'Neutral'}
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* Add Review Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-6 py-4">
              <h3 className="font-display text-lg font-medium text-[#1D241E]">
                Log Customer Review
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close review modal"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddReview} className="overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Customer Name *</label>
                  <input
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Work Order</label>
                  <select
                    value={workOrderId}
                    onChange={(e) => setWorkOrderId(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-sm"
                  >
                    <option value="WO-MANUAL">Manual</option>
                    {workOrders.map((wo) => (
                      <option key={wo.orderId} value={wo.orderId}>{wo.orderId}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Project Title</label>
                  <input
                    value={projectTitle}
                    onChange={(e) => setProjectTitle(e.target.value)}
                    placeholder="Terrace Palm Setup"
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Gardener</label>
                  <select
                    value={gardenerId}
                    onChange={(e) => setGardenerId(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-sm"
                  >
                    {gardeners.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Rating</label>
                  <select
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 font-mono-tabular text-sm"
                  >
                    <option value="5">5 Stars</option>
                    <option value="4">4 Stars</option>
                    <option value="3">3 Stars</option>
                    <option value="2">2 Stars</option>
                    <option value="1">1 Star</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">City</label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Headline *</label>
                <input
                  required
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Short summary quote"
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">Detailed Review *</label>
                <textarea
                  required
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-4 text-xs text-[#1D241E]">
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={wouldRecommend} onChange={(e) => setWouldRecommend(e.target.checked)} className="accent-[#1B3B2B]" />
                  Would recommend
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={onTimeDelivery} onChange={(e) => setOnTimeDelivery(e.target.checked)} className="accent-[#1B3B2B]" />
                  Delivered on time
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} className="accent-[#1B3B2B]" />
                  Feature as testimonial
                </label>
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
                  {saving ? 'Saving...' : 'Save Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
