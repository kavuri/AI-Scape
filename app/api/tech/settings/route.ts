import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  getCatalogErrorMeta,
  getScraperSettings,
  getTechWorkspaceSnapshot,
  requireFirebaseIdToken,
  updateScraperSettings,
} from '@/lib/server/catalogStore';
import { validateSafeProxyUrl } from '@/lib/server/nurseryScraper';

export const runtime = 'nodejs';

export async function PATCH(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    minDelayMs?: unknown;
    maxDelayMs?: unknown;
    respectRobotsTxt?: unknown;
    useAiParser?: unknown;
    proxyRotationMode?: unknown;
    proxyUrlsToAdd?: unknown;
    clearStoredProxies?: unknown;
  };

  try {
    const idToken = requireFirebaseIdToken(req);
    const current = await getScraperSettings(idToken);
    let nextProxyUrls = body.clearStoredProxies === true ? [] : [...current.proxyUrls];

    if (Array.isArray(body.proxyUrlsToAdd) && body.proxyUrlsToAdd.length > 0) {
      const validatedAdditions: string[] = [];
      const errors: string[] = [];

      for (const raw of body.proxyUrlsToAdd.slice(0, 20)) {
        if (typeof raw !== 'string' || !raw.trim()) continue;
        try {
          const safe = await validateSafeProxyUrl(raw.trim());
          validatedAdditions.push(safe);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Invalid proxy URL.';
          errors.push(msg);
        }
      }

      if (errors.length > 0 && validatedAdditions.length === 0) {
        return NextResponse.json(
          { error: `Proxy URL rejected: ${errors[0]}` },
          { status: 400 }
        );
      }

      nextProxyUrls = Array.from(new Set([...nextProxyUrls, ...validatedAdditions])).slice(0, 50);
    }

    await updateScraperSettings(idToken, {
      ...(typeof body.minDelayMs === 'number' && Number.isFinite(body.minDelayMs)
        ? { minDelayMs: body.minDelayMs }
        : {}),
      ...(typeof body.maxDelayMs === 'number' && Number.isFinite(body.maxDelayMs)
        ? { maxDelayMs: body.maxDelayMs }
        : {}),
      ...(typeof body.respectRobotsTxt === 'boolean'
        ? { respectRobotsTxt: body.respectRobotsTxt }
        : {}),
      ...(typeof body.useAiParser === 'boolean' ? { useAiParser: body.useAiParser } : {}),
      ...(body.proxyRotationMode === 'round_robin' || body.proxyRotationMode === 'random'
        ? { proxyRotationMode: body.proxyRotationMode }
        : {}),
      proxyUrls: nextProxyUrls,
    });

    // Always return masked settings via snapshot — never echo raw proxy credentials back
    return NextResponse.json({ snapshot: await getTechWorkspaceSnapshot(idToken) });
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }
}
