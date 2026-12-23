'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { AlertCircle, Check, Copy, ExternalLink, LogOut, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '@/lib/firebase';

export const CATALOG_OWNER_EMAIL = 'sateesh.kavuri@gmail.com';

export class CatalogApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly upgradeUrl?: string;

  constructor(
    message: string,
    status: number,
    code?: string,
    upgradeUrl?: string
  ) {
    super(message);
    this.name = 'CatalogApiError';
    this.status = status;
    this.code = code;
    this.upgradeUrl = upgradeUrl;
  }
}

export async function getFirebaseAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const current = auth.currentUser;
  if (!current) {
    throw new CatalogApiError(
      'Please connect your Google account to read and save catalog data in Firestore.',
      401,
      'FIREBASE_AUTH_REQUIRED'
    );
  }
  const token = await current.getIdToken(forceRefresh);
  return { Authorization: `Bearer ${token}` };
}

export async function catalogApiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const authHeaders = await getFirebaseAuthHeaders(false);
  const headers = new Headers(init.headers || {});
  if (!headers.has('x-requested-with')) {
    headers.set('x-requested-with', 'ai-scape-client');
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Authorization', authHeaders.Authorization);

  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
    upgradeUrl?: string;
  };
  if (!res.ok) {
    throw new CatalogApiError(
      data?.error || `Request failed (${res.status})`,
      res.status,
      data?.code,
      data?.upgradeUrl
    );
  }
  return data;
}

/**
 * Streams an authenticated catalog export endpoint using Authorization: Bearer <idToken>.
 * Uses the File System Access API when available so large exports stream straight to disk,
 * with a chunked Blob download fallback for other browsers.
 */
export async function streamAuthenticatedExport(params: {
  query: URLSearchParams;
  fallbackFilename: string;
}): Promise<void> {
  const authHeaders = await getFirebaseAuthHeaders(false);
  const res = await fetch(`/api/tech/catalog/export?${params.query.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Authorization: authHeaders.Authorization,
      'x-requested-with': 'ai-scape-client',
    },
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      upgradeUrl?: string;
    };
    throw new CatalogApiError(
      payload?.error || `Export failed (${res.status})`,
      res.status,
      payload?.code,
      payload?.upgradeUrl
    );
  }

  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || params.fallbackFilename;
  const contentType = res.headers.get('content-type') || 'application/octet-stream';

  const body = res.body;
  type SavePickerFn = (opts: {
    suggestedName?: string;
  }) => Promise<{ createWritable: () => Promise<{ write: (chunk: Uint8Array) => Promise<void>; close: () => Promise<void>; abort: () => Promise<void> }> }>;

  const picker =
    typeof window !== 'undefined'
      ? (window as unknown as { showSaveFilePicker?: SavePickerFn }).showSaveFilePicker
      : undefined;

  if (body && picker) {
    try {
      const handle = await picker({ suggestedName: filename });
      const writable = await handle.createWritable();
      const reader = body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) await writable.write(value);
        }
        await writable.close();
        return;
      } catch (err) {
        await writable.abort().catch(() => undefined);
        throw err;
      }
    } catch (err) {
      // User cancelled save dialog — do not fall back to a surprise download
      if (err instanceof DOMException && err.name === 'AbortError') return;
      // Otherwise fall back to Blob download below
    }
  }

  const chunks: BlobPart[] = [];
  if (body) {
    const reader = body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
  } else {
    chunks.push(await res.arrayBuffer());
  }

  const blob = new Blob(chunks, { type: contentType });
  const dlUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = dlUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
}

/**
 * Downloads the plant_species schema & seed SQL file using an in-context authenticated fetch
 * (credentials: 'include') so embedded preview iframes never get intercepted into an HTML page.
 * Streams to disk via File System Access API when available, with Blob fallback.
 */
export async function streamPlantSpeciesSqlDownload(): Promise<void> {
  const fallbackFilename = 'ai-scape-plant-species-schema-and-seed.sql';
  const res = await fetch('/api/plant-species/download', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      Accept: 'application/sql, text/plain, */*',
      'x-requested-with': 'ai-scape-client',
    },
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload?.error || `SQL download failed (${res.status})`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error(
      'Received an HTML response instead of the SQL file. Please refresh the page and try again.'
    );
  }

  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const body = res.body;
  if (!body) {
    const text = await res.text();
    if (/^\s*<(?:!doctype|html)\b/i.test(text.slice(0, 200))) {
      throw new Error('Unexpected HTML content returned instead of SQL.');
    }
    const blob = new Blob([text], { type: 'application/sql; charset=utf-8' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(dlUrl), 5000);
    return;
  }

  const reader = body.getReader();
  const firstRead = await reader.read();
  if (firstRead.done || !firstRead.value) {
    throw new Error('Downloaded SQL file was empty.');
  }

  const headPreview = new TextDecoder().decode(firstRead.value.slice(0, 256));
  if (/^\s*<(?:!doctype|html)\b/i.test(headPreview)) {
    reader.cancel().catch(() => undefined);
    throw new Error(
      'Received HTML instead of SQL content. Please refresh the preview and retry.'
    );
  }

  type SavePickerFn = (opts: {
    suggestedName?: string;
  }) => Promise<{
    createWritable: () => Promise<{
      write: (chunk: Uint8Array) => Promise<void>;
      close: () => Promise<void>;
      abort: () => Promise<void>;
    }>;
  }>;

  const picker =
    typeof window !== 'undefined'
      ? (window as unknown as { showSaveFilePicker?: SavePickerFn }).showSaveFilePicker
      : undefined;

  if (picker) {
    try {
      const handle = await picker({ suggestedName: filename });
      const writable = await handle.createWritable();
      try {
        await writable.write(firstRead.value);
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) await writable.write(value);
        }
        await writable.close();
        return;
      } catch (err) {
        await writable.abort().catch(() => undefined);
        throw err;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        reader.cancel().catch(() => undefined);
        return;
      }
      // Fall through to Blob download if showSaveFilePicker is blocked in an iframe
    }
  }

  const chunks: BlobPart[] = [firstRead.value];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }

  const blob = new Blob(chunks, { type: 'application/sql; charset=utf-8' });
  const dlUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = dlUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(dlUrl), 5000);
}

export function useCatalogAuth() {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setFirebaseUser(nextUser);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const connectGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to sign in with Google.';
      setAuthError(
        msg.includes('popup-closed-by-user')
          ? 'Google sign-in window was closed before completing.'
          : msg
      );
    } finally {
      setSigningIn(false);
    }
  }, []);

  const disconnectGoogle = useCallback(async () => {
    setAuthError('');
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken(forceRefresh);
  }, []);

  const isExpectedOwner = Boolean(
    firebaseUser?.emailVerified &&
      firebaseUser.email?.toLowerCase() === CATALOG_OWNER_EMAIL.toLowerCase()
  );

  return {
    firebaseUser,
    authReady,
    signingIn,
    authError,
    connectGoogle,
    disconnectGoogle,
    getIdToken,
    isExpectedOwner,
  };
}

interface FirestoreAuthBannerProps {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string;
  isExpectedOwner: boolean;
  quotaUpgradeUrl?: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  compact?: boolean;
}

export function FirestoreAuthBanner({
  firebaseUser,
  authReady,
  signingIn,
  authError,
  isExpectedOwner,
  quotaUpgradeUrl,
  onConnect,
  onDisconnect,
  getIdToken,
  compact = false,
}: FirestoreAuthBannerProps) {
  const [copiedToken, setCopiedToken] = useState(false);

  const handleCopyCliToken = async () => {
    const token = await getIdToken(true);
    if (!token) return;
    await navigator.clipboard.writeText(token);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2500);
  };

  if (!authReady) {
    return (
      <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-4 py-3 text-xs text-[#6B746C]">
        Checking Firestore connection…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {quotaUpgradeUrl && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6B8AC] bg-[#FCEAE6] px-4 py-3 text-xs text-[#8C3B28]">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Daily Firestore free-tier quota reached (40,000 writes / 50,000 reads per day). Upgrade your plan or resume after midnight Pacific.
            </span>
          </div>
          <a
            href={quotaUpgradeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#8C3B28] px-3 text-xs font-medium text-white hover:bg-[#732F1F] whitespace-nowrap shrink-0"
          >
            <span>Upgrade Quota</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {!firebaseUser ? (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-[#D7D1C4] bg-[#FAF8F4] ${
            compact ? 'px-4 py-3.5' : 'p-5'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E8F1EB] text-[#1B3B2B]">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#181C18]">
                Connect Google Account to Access Firestore Catalog
              </h3>
              <p className="mt-0.5 text-xs text-[#6B746C]">
                Vendor stores, scraped products, run logs, and scraper settings are now stored in Firestore so deployed instances share the same persistent data. Sign in with{' '}
                <span className="font-medium text-[#181C18]">{CATALOG_OWNER_EMAIL}</span> (or an authorized admin account).
              </p>
              {authError && (
                <p className="mt-1.5 text-xs font-medium text-[#8C3B28]">{authError}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={signingIn}
            onClick={onConnect}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#1B3B2B] px-4 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{signingIn ? 'Connecting…' : 'Connect Google Account'}</span>
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 min-w-0 text-[#434B44]">
            <ShieldCheck
              className={`h-4 w-4 shrink-0 ${
                isExpectedOwner ? 'text-[#1B3B2B]' : 'text-[#C4821D]'
              }`}
            />
            <span className="truncate">
              Connected to Firestore as{' '}
              <span className="font-medium text-[#181C18]">
                {firebaseUser.email || firebaseUser.displayName || 'Google user'}
              </span>
              {!isExpectedOwner && (
                <span className="ml-1.5 text-[#8B5A12]">
                  (requires {CATALOG_OWNER_EMAIL} or admin role)
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyCliToken()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D7D1C4] bg-white px-2.5 text-[11px] font-medium text-[#2E352F] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap"
              title="Copy a short-lived ID token for scripts/scrape-nursery.ts"
            >
              {copiedToken ? (
                <Check className="h-3 w-3 text-[#1B3B2B]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedToken ? 'Token Copied' : 'Copy CLI Token'}</span>
            </button>
            <button
              type="button"
              onClick={onDisconnect}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E4DFD4] bg-white px-2.5 text-[11px] font-medium text-[#6B746C] hover:text-[#8C3B28] hover:border-[#E6B8AC] cursor-pointer whitespace-nowrap"
            >
              <LogOut className="h-3 w-3" />
              <span>Disconnect</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
