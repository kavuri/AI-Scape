import crypto from 'node:crypto';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

const VISITOR_COOKIE_NAME = 'ai_scape_vid';
const VISITOR_ID_REGEX = /^vis_[a-f0-9]{36}$/;

// In-memory fallback HMAC secret if VISITOR_TOKEN_SECRET is not set in env
const EPHEMERAL_HMAC_SECRET = crypto.randomBytes(32).toString('hex');

function getHmacSecret(): string {
  return process.env.VISITOR_TOKEN_SECRET || EPHEMERAL_HMAC_SECRET;
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function extractClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);

  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp.slice(0, 64);

  return 'unknown';
}

function hashIpAddress(ip: string): string {
  return crypto
    .createHmac('sha256', getHmacSecret())
    .update(ip)
    .digest('hex');
}

function extractPreferredLocale(acceptLanguage: string | null): string {
  if (!acceptLanguage) return 'en';
  const primary = acceptLanguage.split(',')[0]?.split(';')[0]?.trim();
  return (primary || 'en').slice(0, 32);
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.headers.get('x-requested-with') === 'ai-scape-client') {
    return true;
  }
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!origin || !host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  if (!isSameOriginOrCustomHeader(req)) {
    return NextResponse.json(
      { error: 'Forbidden cross-origin session request.' },
      { status: 403 }
    );
  }

  let fallbackVisitorId: string | undefined;
  try {
    const body = (await req.json().catch(() => ({}))) as {
      fallbackVisitorId?: unknown;
    };
    if (
      typeof body.fallbackVisitorId === 'string' &&
      VISITOR_ID_REGEX.test(body.fallbackVisitorId)
    ) {
      fallbackVisitorId = body.fallbackVisitorId;
    }
  } catch {
    // ignore invalid JSON body
  }

  const cookies = parseCookieHeader(req.headers.get('cookie'));
  const cookieVisitorId = cookies[VISITOR_COOKIE_NAME];
  const hasValidCookie =
    typeof cookieVisitorId === 'string' && VISITOR_ID_REGEX.test(cookieVisitorId);

  const visitorId = hasValidCookie
    ? cookieVisitorId
    : fallbackVisitorId || `vis_${crypto.randomBytes(18).toString('hex')}`;

  const ipAddress = extractClientIp(req);
  const ipHash = hashIpAddress(ipAddress);
  const userAgent = (req.headers.get('user-agent') || '').slice(0, 300);
  const acceptLanguage = extractPreferredLocale(
    req.headers.get('accept-language')
  );

  const response = NextResponse.json({
    visitorId,
    cookieId: visitorId,
    ipAddress,
    ipHash,
    userAgent,
    locale: acceptLanguage,
  });

  // Emit iframe-compatible secure HttpOnly cookie directly via Set-Cookie
  response.headers.append(
    'Set-Cookie',
    `${VISITOR_COOKIE_NAME}=${encodeURIComponent(visitorId)}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=None; Partitioned`
  );

  return response;
}
