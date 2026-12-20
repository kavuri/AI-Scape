import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';

export type TargetIndianLanguage = 'kn' | 'hi' | 'ta' | 'te' | 'mr' | 'ml';

export const TARGET_LANGUAGE_NAMES: Record<TargetIndianLanguage, string> = {
  kn: 'Kannada (ಕನ್ನಡ)',
  hi: 'Hindi (हिन्दी)',
  ta: 'Tamil (தமிழ்)',
  te: 'Telugu (తెలుగు)',
  mr: 'Marathi (मराठी)',
  ml: 'Malayalam (മലയാളം)',
};

export function isTargetIndianLanguage(val: unknown): val is TargetIndianLanguage {
  return typeof val === 'string' && val in TARGET_LANGUAGE_NAMES;
}

export type TranslationProvider = 'google_translate' | 'gemini' | 'none';

// In-memory LRU-like cache across requests to avoid redundant translation calls
const MAX_CACHE_ENTRIES = 1500;
const translationCache = new Map<string, { text: string; provider: TranslationProvider }>();

function cacheKey(lang: TargetIndianLanguage, text: string): string {
  const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);
  return `${lang}:${hash}`;
}

function getCached(
  lang: TargetIndianLanguage,
  text: string
): { text: string; provider: TranslationProvider } | undefined {
  return translationCache.get(cacheKey(lang, text));
}

function setCached(
  lang: TargetIndianLanguage,
  text: string,
  translated: string,
  provider: TranslationProvider
) {
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey) translationCache.delete(oldestKey);
  }
  translationCache.set(cacheKey(lang, text), { text: translated, provider });
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : _;
    });
}

async function translateViaGoogleCloudApi(
  texts: string[],
  target: TargetIndianLanguage,
  apiKey: string
): Promise<string[]> {
  const endpoint = `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      q: texts,
      target,
      format: 'text',
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Translate API HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    data?: { translations?: Array<{ translatedText?: string }> };
  };
  const items = data.data?.translations;
  if (!Array.isArray(items) || items.length !== texts.length) {
    throw new Error('Google Translate API returned mismatched translation count.');
  }

  return items.map((item, idx) =>
    item.translatedText ? decodeHtmlEntities(item.translatedText) : texts[idx]
  );
}

async function translateViaGeminiFallback(
  texts: string[],
  target: TargetIndianLanguage,
  apiKey: string
): Promise<string[]> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const langLabel = TARGET_LANGUAGE_NAMES[target];

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: [
      `You are a practical translator for garden landscaping field workers in India.`,
      `Translate each English string in the input JSON array into natural, simple, everyday ${langLabel}.`,
      `Keep numbers, order IDs, vehicle registration numbers, measurements, and brand names unchanged.`,
      `Keep proper plant names natural/recognizable in ${langLabel} script.`,
      `Return ONLY a JSON array of strings in the exact same order and length as the input.`,
    ].join(' '),
    input: JSON.stringify(texts),
    generation_config: { thinking_level: 'minimal' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'array',
        items: { type: 'string' },
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Translation response was empty.');
  }

  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error('Translation returned mismatched array length.');
  }

  return parsed.map((val, idx) => (typeof val === 'string' && val.trim() ? val.trim() : texts[idx]));
}

export async function translateTextsForGardener(
  rawTexts: string[],
  target: TargetIndianLanguage
): Promise<{ translations: Record<string, string>; provider: TranslationProvider; error?: string }> {
  const unique = Array.from(
    new Set(
      rawTexts
        .map((t) => (typeof t === 'string' ? t.trim() : ''))
        .filter((t) => t.length > 0 && t.length <= 600)
    )
  ).slice(0, 60);

  const result: Record<string, string> = {};
  const missing: string[] = [];
  let cachedProvider: TranslationProvider = 'none';

  for (const text of unique) {
    const cached = getCached(target, text);
    if (cached !== undefined) {
      result[text] = cached.text;
      if (cached.provider !== 'none') cachedProvider = cached.provider;
    } else {
      missing.push(text);
    }
  }

  if (missing.length === 0) {
    return { translations: result, provider: cachedProvider };
  }

  const translateApiKey =
    process.env.GOOGLE_TRANSLATE_API_KEY || process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
  const geminiApiKey = process.env.GEMINI_API_KEY;

  let provider: TranslationProvider = 'none';
  let translatedList: string[] | null = null;
  let lastError: string | undefined;

  if (translateApiKey) {
    try {
      translatedList = await translateViaGoogleCloudApi(missing, target, translateApiKey);
      provider = 'google_translate';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.warn('[gardener-translate] Google Translate API failed, trying fallback:', lastError);
    }
  }

  if (!translatedList && geminiApiKey) {
    try {
      translatedList = await translateViaGeminiFallback(missing, target, geminiApiKey);
      provider = 'gemini';
      lastError = undefined;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.error('[gardener-translate] Gemini translation fallback failed:', lastError);
    }
  }

  if (translatedList) {
    missing.forEach((orig, idx) => {
      const translated = translatedList![idx] || orig;
      setCached(target, orig, translated, provider);
      result[orig] = translated;
    });
  } else {
    missing.forEach((orig) => {
      result[orig] = orig;
    });
  }

  return { translations: result, provider, error: lastError };
}
