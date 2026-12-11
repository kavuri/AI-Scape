'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

let quotaListenersInstalled = false;

function installMapsQuotaListeners() {
  if (typeof window === 'undefined' || quotaListenersInstalled) return;
  quotaListenersInstalled = true;

  const w = window as Window & { gm_authFailure?: () => void };
  const prevAuthFailure = w.gm_authFailure;
  w.gm_authFailure = () => {
    prevAuthFailure?.();
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };

  const origError = console.error;
  console.error = (...args: unknown[]) => {
    origError.apply(console, args);
    const msg = args
      .map((a) => {
        try {
          return typeof a === 'string' ? a : String(a);
        } catch {
          return '';
        }
      })
      .join(' ');
    if (
      msg.includes('OverQuotaMapError') ||
      msg.includes('QuotaExceededError')
    ) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  };
}

if (typeof window !== 'undefined') {
  installMapsQuotaListeners();
}

export function GmpQuotaGuard() {
  const [quotaReached, setQuotaReached] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    installMapsQuotaListeners();

    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }

    const handleQuota = () => {
      setQuotaReached(true);
      setDismissed(false);
    };
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuota);
    };
  }, []);

  if (!quotaReached || dismissed) {
    return null;
  }

  return (
    <div
      role="alert"
      className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm flex items-center justify-center gap-3"
    >
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss quota notice"
        className="text-amber-800 hover:text-amber-950 p-1 rounded-md cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
