'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  MessageCircle,
  Send,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AuthenticatedUser } from '@/lib/types';

interface CustomerEmailNudgeProps {
  user: AuthenticatedUser;
  onEmailSaved: (updated: AuthenticatedUser) => void;
  onDismiss: () => void;
}

export function CustomerEmailNudge({
  user,
  onEmailSaved,
  onDismiss,
}: CustomerEmailNudgeProps) {
  const [emailInput, setEmailInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    setError(null);
    setSavedSuccess(false);
  }, [user.id]);

  if (user.role !== 'customer' || user.email) {
    return null;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = emailInput.trim();
    if (!trimmed) {
      setError('Enter your email address so we can send invoices.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify({ email: trimmed }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: AuthenticatedUser;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.user) {
        setError(data.error || 'Could not save email address.');
        return;
      }

      setSavedSuccess(true);
      onEmailSaved(data.user);
    } catch {
      setError('Network error while saving your email.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-b border-[#E7C9BD] bg-[#FDF6F2] px-4 py-2.5 sm:px-6">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5 text-xs text-[#6B311C]">
          <Mail className="h-4 w-4 shrink-0 text-[#C25E3A]" />
          <p className="leading-snug">
            <strong className="font-semibold text-[#4A2011]">
              Add your email for invoices.
            </strong>{' '}
            Order updates go to WhatsApp ({user.phone})
            <span className="hidden md:inline">
              {' '}
              — share your email ID so GST/tax invoices are delivered automatically.
            </span>
          </p>
        </div>

        <form
          onSubmit={handleSave}
          className="flex flex-1 sm:flex-initial items-center gap-2 min-w-[240px]"
        >
          <Input
            type="email"
            placeholder="you@example.com"
            value={emailInput}
            onChange={(e) => {
              setEmailInput(e.target.value);
              if (error) setError(null);
            }}
            className="h-8 bg-white text-xs min-w-[160px]"
            aria-label="Email address for invoices"
          />
          <Button
            type="submit"
            size="sm"
            variant="accent"
            disabled={saving || !emailInput.trim()}
            className="h-8 px-3 text-xs shrink-0 whitespace-nowrap"
          >
            {savedSuccess ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>{saving ? 'Saving…' : 'Save Email'}</span>
          </Button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss email reminder"
            className="rounded-md p-1 text-[#8F3E21] hover:bg-[#F4E3DB] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>

      {error && (
        <div className="mx-auto mt-1.5 flex max-w-7xl items-center gap-1.5 text-[11px] text-red-700">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {savedSuccess && (
        <div className="mx-auto mt-1.5 flex max-w-7xl items-center gap-1.5 text-[11px] text-[#1B3B2B]">
          <MessageCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Email saved for invoices and confirmed via WhatsApp.</span>
        </div>
      )}
    </div>
  );
}
