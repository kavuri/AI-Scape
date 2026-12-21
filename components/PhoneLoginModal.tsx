'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  Phone,
  ShieldCheck,
  Sprout,
  User,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type {
  AuthenticatedUser,
  DeploymentStage,
  DevTestAccountPreview,
  UserRole,
} from '@/lib/types';

interface PhoneLoginModalProps {
  deployment?: DeploymentStage;
  mode: 'development' | 'production';
  smsProvider: string;
  devTestOtpHint?: string;
  testAccounts?: DevTestAccountPreview[];
  onClose: () => void;
  onAuthenticated: (user: AuthenticatedUser, isNewUser: boolean) => void;
}

const ROLE_ICONS: Record<UserRole, typeof User> = {
  owner: ShieldCheck,
  gardener: Sprout,
  customer: User,
  tech: Cpu,
};

export function PhoneLoginModal({
  deployment = 'dev',
  mode,
  smsProvider,
  devTestOtpHint,
  testAccounts = [],
  onClose,
  onAuthenticated,
}: PhoneLoginModalProps) {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [activeOtpHint, setActiveOtpHint] = useState<string | undefined>(
    devTestOtpHint
  );
  const [resendSeconds, setResendSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const handleRequestOtp = async (phoneOverride?: string) => {
    const targetPhone = (phoneOverride ?? phoneInput).trim();
    if (!targetPhone) {
      setError('Please enter your phone number.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify({ phone: targetPhone }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        phone?: string;
        resendAfterSeconds?: number;
        devTestOtpHint?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.phone) {
        setError(data.error || 'Could not send verification code.');
        return;
      }

      setNormalizedPhone(data.phone);
      setPhoneInput(data.phone);
      setResendSeconds(data.resendAfterSeconds ?? 30);
      if (data.devTestOtpHint) {
        setActiveOtpHint(data.devTestOtpHint);
      }
      setOtpInput('');
      setStep('otp');
    } catch {
      setError('Network error while requesting verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedOtp = otpInput.replace(/\D/g, '');
    if (cleanedOtp.length !== 6) {
      setError('Please enter the 6-digit OTP code.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify({
          phone: normalizedPhone || phoneInput,
          otp: cleanedOtp,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: AuthenticatedUser;
        isNewUser?: boolean;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.user) {
        setError(data.error || 'Invalid verification code.');
        return;
      }

      onAuthenticated(data.user, Boolean(data.isNewUser));
    } catch {
      setError('Network error while verifying code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectTestAccount = (account: DevTestAccountPreview) => {
    setPhoneInput(account.phone);
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181C18]/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="phone-login-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E4DFD4] bg-white px-6 py-5">
          <div className="space-y-1">
            <h2
              id="phone-login-title"
              className="font-display text-xl font-medium text-[#181C18]"
            >
              Sign in to AI Scape
            </h2>
            <p className="text-xs text-[#5B635C]">
              {mode === 'development'
                ? `${deployment.toUpperCase()} deployment · Use a test persona or any phone number with the shared OTP`
                : `${deployment.toUpperCase()} deployment · SMS verification via ${smsProvider === 'unconfigured' ? 'SMS provider (setup required)' : smsProvider.toUpperCase()}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="rounded-lg p-1.5 text-[#6B746C] hover:bg-[#EFECE4] hover:text-[#181C18] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-5 px-6 py-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {step === 'phone' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleRequestOtp();
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <label
                  htmlFor="login-phone-input"
                  className="block text-xs font-semibold text-[#2E362F]"
                >
                  Mobile Number
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B746C]" />
                  <Input
                    id="login-phone-input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="+91 90000 00003"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    className="h-11 bg-white pl-9 text-sm font-mono-tabular"
                    autoFocus
                  />
                </div>
                <p className="text-[11px] text-[#6B746C]">
                  Enter a 10-digit Indian number or include your country code (e.g. +91…).
                </p>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={submitting || !phoneInput.trim()}
                className="w-full"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                <span>Send OTP</span>
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-[#E4DFD4] bg-white px-3.5 py-2.5 text-xs">
                <span className="font-mono-tabular font-medium text-[#181C18]">
                  {normalizedPhone}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setStep('phone');
                    setOtpInput('');
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1 font-medium text-[#1B3B2B] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Change
                </button>
              </div>

              {mode === 'development' && activeOtpHint && (
                <div className="flex items-center justify-between rounded-xl border border-[#D8E2DA] bg-[#F2F6F3] px-3.5 py-2.5 text-xs text-[#1B3B2B]">
                  <span>
                    Dev test OTP:{' '}
                    <strong className="font-mono-tabular tracking-wider">
                      {activeOtpHint}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOtpInput(activeOtpHint)}
                    className="font-semibold text-[#C25E3A] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Fill code
                  </button>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="login-otp-input"
                  className="block text-xs font-semibold text-[#2E362F]"
                >
                  6-Digit Verification Code
                </label>
                <Input
                  id="login-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={otpInput}
                  onChange={(e) =>
                    setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  className="h-12 bg-white text-center text-lg font-mono-tabular tracking-[0.4em]"
                  autoFocus
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={submitting || otpInput.length !== 6}
                className="w-full"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>Verify &amp; Sign In</span>
              </Button>

              <div className="text-center">
                <button
                  type="button"
                  disabled={resendSeconds > 0 || submitting}
                  onClick={() => void handleRequestOtp(normalizedPhone)}
                  className="text-xs font-medium text-[#5B635C] hover:text-[#181C18] disabled:opacity-50 cursor-pointer"
                >
                  {resendSeconds > 0
                    ? `Resend code in ${resendSeconds}s`
                    : 'Resend OTP'}
                </button>
              </div>
            </form>
          )}

          {/* Development Dummy Personas Quick-Select */}
          {mode === 'development' && testAccounts.length > 0 && step === 'phone' && (
            <div className="space-y-2.5 border-t border-[#E4DFD4] pt-4">
              <div className="flex items-center justify-between text-[11px] text-[#5B635C]">
                <span className="font-semibold text-[#2E362F]">
                  Development test accounts
                </span>
                {devTestOtpHint && (
                  <span>
                    Shared OTP:{' '}
                    <strong className="font-mono-tabular text-[#1B3B2B]">
                      {devTestOtpHint}
                    </strong>
                  </span>
                )}
              </div>

              <div className="divide-y divide-[#ECE7DD] overflow-hidden rounded-xl border border-[#E4DFD4] bg-white">
                {testAccounts.map((acct) => {
                  const Icon = ROLE_ICONS[acct.role];
                  const isSelected = phoneInput.replace(/\s+/g, '') === acct.phone;
                  return (
                    <button
                      key={acct.phone}
                      type="button"
                      onClick={() => handleSelectTestAccount(acct)}
                      className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#EEF3EF]' : 'hover:bg-[#FAF8F4]'
                      }`}
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFECE4] text-[#1B3B2B]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#181C18]">
                          {acct.label}
                          <span className="font-normal text-[#6B746C]">
                            {' '}
                            · {acct.name}
                          </span>
                        </p>
                        <p className="text-[11px] font-mono-tabular text-[#5B635C]">
                          {acct.phone}
                        </p>
                      </div>
                      <span className="text-[11px] font-medium text-[#1B3B2B] shrink-0">
                        Use
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
