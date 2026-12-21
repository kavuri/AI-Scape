'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  ShieldCheck,
  Sprout,
  User,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AuthenticatedUser, DeploymentStage, UserRole } from '@/lib/types';

interface AccountDrawerModalProps {
  user: AuthenticatedUser;
  deployment: DeploymentStage;
  authMode: 'development' | 'production';
  onClose: () => void;
  onUserUpdated: (user: AuthenticatedUser) => void;
  onLogout: () => void;
  onOpenWhatsApp: () => void;
}

const ROLE_META: Record<
  UserRole,
  { label: string; summary: string; icon: typeof User }
> = {
  owner: {
    label: 'Owner',
    summary: 'Company owner access · Oversees team accounts, work orders, and customer WhatsApp communications.',
    icon: ShieldCheck,
  },
  gardener: {
    label: 'Gardener',
    summary: 'Field gardener access · Executes assigned work orders and sends customer visit updates.',
    icon: Sprout,
  },
  customer: {
    label: 'Customer',
    summary: 'Customer access · Designs spaces, books setups, receives WhatsApp updates and email invoices.',
    icon: User,
  },
  tech: {
    label: 'Tech User',
    summary: 'Technology access · Runs polite nursery catalog scrapes, manages proxy rotation, and maintains the plant availability table.',
    icon: Cpu,
  },
};

export function AccountDrawerModal({
  user,
  deployment,
  authMode,
  onClose,
  onUserUpdated,
  onLogout,
  onOpenWhatsApp,
}: AccountDrawerModalProps) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email || '');
  const [whatsappOptIn, setWhatsappOptIn] = useState(user.whatsappOptIn);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [directoryUsers, setDirectoryUsers] = useState<AuthenticatedUser[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  useEffect(() => {
    setName(user.name);
    setEmail(user.email || '');
    setWhatsappOptIn(user.whatsappOptIn);
  }, [user]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (user.role !== 'owner') return;
    let active = true;
    setLoadingDirectory(true);
    fetch('/api/auth/users', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : { users: [] }))
      .then((data: { users?: AuthenticatedUser[] }) => {
        if (active && Array.isArray(data.users)) {
          setDirectoryUsers(data.users);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingDirectory(false);
      });
    return () => {
      active = false;
    };
  }, [user.role]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim() || null,
          whatsappOptIn,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: AuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.user) {
        setError(data.error || 'Could not update profile.');
        return;
      }
      onUserUpdated(data.user);
      setNotice('Profile saved.');
    } catch {
      setError('Network error while saving profile.');
    } finally {
      setSaving(false);
    }
  };

  const roleMeta = ROLE_META[user.role];
  const RoleIcon = roleMeta.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#181C18]/45 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-drawer-title"
    >
      <div className="flex h-full w-full max-w-md flex-col bg-[#FAF8F4] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E4DFD4] bg-white px-6 py-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF3EF] text-[#1B3B2B]">
              <RoleIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="account-drawer-title"
                className="truncate font-display text-lg font-medium text-[#181C18]"
              >
                {user.name}
              </h2>
              <p className="text-xs text-[#5B635C]">
                {roleMeta.label} ·{' '}
                <span className="font-mono-tabular">{user.phone}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account panel"
            className="rounded-lg p-1.5 text-[#6B746C] hover:bg-[#EFECE4] hover:text-[#181C18] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <div className="space-y-1 text-xs leading-relaxed text-[#525B53]">
            <p>{roleMeta.summary}</p>
            <p className="text-[11px] text-[#6B746C]">
              Deployment:{' '}
              <span className="font-mono-tabular font-semibold uppercase">{deployment}</span>{' '}
              ·{' '}
              {authMode === 'development'
                ? 'Test personas enabled'
                : 'Production SMS OTP'}
            </p>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="flex items-center gap-2 rounded-xl border border-[#D8E2DA] bg-[#F2F6F3] px-3 py-2 text-xs text-[#1B3B2B]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="acct-name"
                className="block text-xs font-semibold text-[#2E362F]"
              >
                Display Name
              </label>
              <Input
                id="acct-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-10 bg-white text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="acct-email"
                className="flex items-center gap-1.5 text-xs font-semibold text-[#2E362F]"
              >
                <Mail className="h-3.5 w-3.5 text-[#C25E3A]" />
                <span>
                  {user.role === 'customer'
                    ? 'Email ID (for invoices)'
                    : 'Email Address'}
                </span>
              </label>
              <Input
                id="acct-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-10 bg-white text-sm"
              />
              {user.role === 'customer' && !user.email && (
                <p className="text-[11px] text-[#8F3E21]">
                  Please add your email so tax invoices for bookings can be sent automatically.
                </p>
              )}
            </div>

            <label className="flex items-start gap-3 rounded-xl border border-[#E4DFD4] bg-white px-3.5 py-3 cursor-pointer">
              <input
                type="checkbox"
                checked={whatsappOptIn}
                onChange={(e) => setWhatsappOptIn(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-[#1B3B2B]"
              />
              <span className="text-xs leading-relaxed text-[#2E362F]">
                <strong className="font-semibold">WhatsApp updates</strong>
                <br />
                <span className="text-[#5B635C]">
                  Receive design confirmations, site visit schedules, and invoice notices on {user.phone}.
                </span>
              </span>
            </label>

            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={saving}
              className="w-full"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>Save Profile</span>
            </Button>
          </form>

          {/* WhatsApp Hub Shortcut */}
          <div className="border-t border-[#E4DFD4] pt-5 space-y-2.5">
            <h3 className="text-xs font-semibold text-[#181C18]">
              WhatsApp Communication
            </h3>
            <p className="text-xs text-[#5B635C]">
              View message delivery logs, send updates, and manage Meta WhatsApp Cloud API integration.
            </p>
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={onOpenWhatsApp}
              className="w-full"
            >
              <MessageCircle className="h-4 w-4 text-[#1B3B2B]" />
              <span>Open WhatsApp Hub</span>
            </Button>
          </div>

          {/* Owner-Only Directory */}
          {user.role === 'owner' && (
            <div className="border-t border-[#E4DFD4] pt-5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#181C18]">
                <Users className="h-4 w-4 text-[#1B3B2B]" />
                <span>Registered Persona Accounts ({directoryUsers.length})</span>
              </div>
              {loadingDirectory ? (
                <div className="flex items-center gap-2 text-xs text-[#6B746C]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Loading directory…</span>
                </div>
              ) : (
                <div className="divide-y divide-[#ECE7DD] overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
                  {directoryUsers.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#181C18]">
                          {entry.name}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-[#5B635C]">
                          {entry.phone}
                          {entry.email ? ` · ${entry.email}` : ' · No email yet'}
                        </p>
                      </div>
                      <span className="text-[11px] font-medium capitalize text-[#1B3B2B] shrink-0">
                        {entry.role}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[#E4DFD4] bg-white px-6 py-4">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={onLogout}
            className="w-full"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
