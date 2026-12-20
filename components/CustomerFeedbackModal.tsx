'use client';

import { useState } from 'react';
import { CheckCircle2, Loader2, Star, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { DispatchedWorkOrder } from '@/lib/types';

interface CustomerFeedbackModalProps {
  order: DispatchedWorkOrder;
  onClose: () => void;
  onSubmitted: (orderId: string) => void;
}

export function CustomerFeedbackModal({
  order,
  onClose,
  onSubmitted,
}: CustomerFeedbackModalProps) {
  const [rating, setRating] = useState(5);
  const [wouldRecommend, setWouldRecommend] = useState(true);
  const [onTimeDelivery, setOnTimeDelivery] = useState(true);
  const [headline, setHeadline] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/customer/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify({
          workOrderId: order.orderId,
          customerName: order.customerName,
          city: order.city,
          projectTitle: order.optionTitle,
          rating,
          wouldRecommend,
          onTimeDelivery,
          headline,
          comment,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Unable to submit feedback.');
        return;
      }
      setDone(true);
      onSubmitted(order.orderId);
    } catch {
      setError('Network error while submitting your feedback.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181C18]/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Share Post-Work Feedback"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xl">
        <div className="flex items-start justify-between border-b border-[#E4DFD4] bg-white px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C25E3A]">
              Post-Work Feedback · {order.orderId}
            </p>
            <h2 className="font-display text-lg font-medium text-[#181C18]">
              How did your garden turn out?
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback modal"
            className="rounded-lg p-1.5 text-[#5A635B] hover:bg-[#EFECE4]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {done ? (
          <div className="space-y-4 px-6 py-8 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-[#1B5E3A]" />
            <div className="space-y-1">
              <p className="font-display text-lg font-medium text-[#181C18]">
                Thank you for your feedback!
              </p>
              <p className="text-xs text-[#5B635C]">
                Your rating for <strong>{order.optionTitle}</strong> has been shared directly with the AI Scape owner team.
              </p>
            </div>
            <Button type="button" variant="primary" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[#2A302A]">
                Overall Rating
              </span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setRating(value)}
                    aria-label={`${value} star`}
                    className="rounded-lg p-1 hover:bg-[#EFECE4] cursor-pointer"
                  >
                    <Star
                      className={`h-6 w-6 ${
                        value <= rating
                          ? 'fill-[#C25E3A] text-[#C25E3A]'
                          : 'text-[#C8C2B5]'
                      }`}
                    />
                  </button>
                ))}
                <span className="ml-2 font-mono-tabular text-xs font-semibold text-[#181C18]">
                  {rating}/5
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-[#2A302A]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onTimeDelivery}
                  onChange={(e) => setOnTimeDelivery(e.target.checked)}
                  className="accent-[#1B3B2B]"
                />
                Gardener arrived on time
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wouldRecommend}
                  onChange={(e) => setWouldRecommend(e.target.checked)}
                  className="accent-[#1B3B2B]"
                />
                Would recommend AI Scape
              </label>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#2A302A]">
                Review Headline *
              </label>
              <Input
                required
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="e.g. Clean balcony makeover right on schedule"
                className="h-9 bg-white text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#2A302A]">
                Comments *
              </label>
              <Textarea
                required
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share how the plants, setup quality, and crew experience felt..."
                className="bg-white text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#E4DFD4] pt-3">
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Sending...
                  </>
                ) : (
                  'Submit Feedback'
                )}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
