import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  isTargetIndianLanguage,
  translateTextsForGardener,
} from '@/lib/server/translate';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const auth = requireRole(req, ['gardener', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as {
    targetLanguage?: string;
    texts?: unknown;
  };

  const targetLanguage = body.targetLanguage;
  const rawTexts = Array.isArray(body.texts) ? body.texts : [];
  const texts = rawTexts.filter((t): t is string => typeof t === 'string');

  if (targetLanguage === 'en') {
    const identity: Record<string, string> = {};
    for (const t of texts) {
      const trimmed = t.trim();
      if (trimmed) identity[trimmed] = trimmed;
    }
    return NextResponse.json({
      targetLanguage: 'en',
      provider: 'none',
      translations: identity,
    });
  }

  if (!isTargetIndianLanguage(targetLanguage)) {
    return NextResponse.json(
      { error: 'Unsupported target language.' },
      { status: 400 }
    );
  }

  if (texts.length === 0) {
    return NextResponse.json({
      targetLanguage,
      provider: 'none',
      translations: {},
    });
  }

  const { translations, provider, error } = await translateTextsForGardener(
    texts,
    targetLanguage
  );

  return NextResponse.json({
    targetLanguage,
    provider,
    translations,
    ...(error && provider === 'none' ? { error } : {}),
  });
}
