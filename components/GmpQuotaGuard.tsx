'use client';

import { useEffect } from 'react';

export interface GmpMapAuthErrorDetail {
  reason: 'referer' | 'auth';
}

let mapsAuthListenersInstalled = false;
let lastMapAuthError: GmpMapAuthErrorDetail | null = null;

export function getLastMapAuthError(): GmpMapAuthErrorDetail | null {
  return lastMapAuthError;
}

export function clearLastMapAuthError(): void {
  lastMapAuthError = null;
}

function dispatchMapAuthError(detail: GmpMapAuthErrorDetail) {
  lastMapAuthError = detail;
  window.dispatchEvent(
    new CustomEvent<GmpMapAuthErrorDetail>('gmp-map-auth-error', { detail })
  );
}

function installMapsAuthListeners() {
  if (typeof window === 'undefined' || mapsAuthListenersInstalled) return;
  mapsAuthListenersInstalled = true;

  const w = window as Window & { gm_authFailure?: () => void };
  const prevAuthFailure = w.gm_authFailure;
  w.gm_authFailure = () => {
    prevAuthFailure?.();
    dispatchMapAuthError(lastMapAuthError ?? { reason: 'auth' });
  };

  const origError = console.error;
  console.error = (...args: unknown[]) => {
    const msg = args
      .map((a) => {
        try {
          return typeof a === 'string' ? a : String(a);
        } catch {
          return '';
        }
      })
      .join(' ');

    if (msg.includes('RefererNotAllowedMapError')) {
      dispatchMapAuthError({ reason: 'referer' });
      console.warn(
        '[AI Scape Maps] Embedded map blocked by API key HTTP referrer restriction:',
        msg
      );
      return;
    } else if (
      msg.includes('InvalidKeyMapError') ||
      msg.includes('ApiNotActivatedMapError') ||
      msg.includes('ApiProjectMapError')
    ) {
      dispatchMapAuthError({ reason: 'auth' });
      console.warn('[AI Scape Maps] Embedded map configuration warning:', msg);
      return;
    }

    origError.apply(console, args);
  };
}

if (typeof window !== 'undefined') {
  installMapsAuthListeners();
}

export function GmpQuotaGuard() {
  useEffect(() => {
    installMapsAuthListeners();

    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }
  }, []);

  return null;
}
