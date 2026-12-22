import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';
import * as cheerio from 'cheerio';
import { fetch as undiciFetch, ProxyAgent } from 'undici';
import type {
  CatalogAvailabilityStatus,
  CatalogBenefit,
  CatalogCareTip,
  CatalogFaq,
  CatalogItemCategory,
  ScrapedPlantCatalogItem,
  ScraperRunLog,
} from '@/lib/types';
import {
  appendScraperLog,
  bulkUpsertCatalogItems,
  CatalogAuthError,
  CatalogQuotaError,
  ensureVendorStoreForUrl,
  getScraperSettings,
  pickNextProxy,
  touchVendorStoreSynced,
  upsertCatalogItem,
} from '@/lib/server/catalogStore';

const BOT_USER_AGENT = 'AI-Scape-Catalog-Bot/1.0 (+polite-rate-limited-catalog-sync)';
const MAX_REDIRECTS = 4;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }
  if (net.isIPv6(clean)) {
    if (
      clean === '::1' ||
      clean === '::' ||
      clean.startsWith('fc') ||
      clean.startsWith('fd') ||
      clean.startsWith('fe80:') ||
      clean.startsWith('ff')
    ) {
      return true;
    }
    // Check IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
    }
    return false;
  }
  return true;
}

export async function validateSafePublicUrl(rawUrl: string): Promise<URL> {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048) {
    throw new Error('Please provide a valid http:// or https:// nursery URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local or internal hostnames are blocked.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or reserved IP addresses are blocked.');
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      throw new Error(`Could not resolve hostname: ${host}`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('Target URL resolves to a private or blocked IP address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('blocked')) throw err;
    throw new Error(`Unable to verify host "${host}". Check the URL and try again.`);
  }

  return parsed;
}

export async function validateSafeProxyUrl(rawProxy: string): Promise<string> {
  const parsed = await validateSafePublicUrl(rawProxy);
  return parsed.toString();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeRandomDelayMs(minDelayMs: number, maxDelayMs: number): number {
  const safeMin = Math.max(1000, Math.min(30000, Math.round(minDelayMs)));
  const safeMax = Math.max(safeMin, Math.min(45000, Math.round(maxDelayMs)));
  return safeMin === safeMax ? safeMin : crypto.randomInt(safeMin, safeMax + 1);
}

async function fetchWithSafeRedirects(
  targetUrl: URL,
  proxyUrl: string | null,
  maxBytes = MAX_RESPONSE_BYTES,
  extraHeaders?: Record<string, string>,
  allowJson = false
): Promise<{ html: string; status: number; finalUrl: string; setCookies: string[] }> {
  let currentUrl = targetUrl;
  const dispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : undefined;

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      let res;
      try {
        res = await undiciFetch(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          ...(dispatcher ? { dispatcher } : {}),
          headers: {
            'User-Agent': BOT_USER_AGENT,
            Accept: allowJson
              ? 'application/json,text/plain;q=0.8'
              : 'text/html,application/xhtml+xml,text/plain;q=0.8',
            'Accept-Language': 'en-IN,en;q=0.9',
            ...(extraHeaders || {}),
          },
        });
      } finally {
        clearTimeout(timeout);
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error(`Redirect (${res.status}) missing Location header.`);
        }
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await validateSafePublicUrl(nextUrl.toString());
        continue;
      }

      const contentType = res.headers.get('content-type') || '';
      const rawBuf = Buffer.from(await res.arrayBuffer());
      if (rawBuf.length > maxBytes) {
        throw new Error(`Response exceeded maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
      }

      const isSupportedText =
        contentType.includes('text/') ||
        contentType.includes('html') ||
        contentType.includes('xml') ||
        contentType.includes('javascript') ||
        (allowJson && contentType.includes('json'));

      if (!isSupportedText) {
        const peek = rawBuf.subarray(0, 128).toString('utf8').toLowerCase();
        if (!peek.includes('<html') && !peek.includes('<!doctype') && !(allowJson && peek.trim().startsWith('{'))) {
          throw new Error(`Unsupported content type: ${contentType || 'unknown'}`);
        }
      }

      const setCookies =
        typeof res.headers.getSetCookie === 'function'
          ? res.headers.getSetCookie().map((c) => c.split(';')[0]).filter(Boolean)
          : [];

      return {
        html: rawBuf.toString('utf8'),
        status: res.status,
        finalUrl: currentUrl.toString(),
        setCookies,
      };
    }

    throw new Error('Too many redirects while fetching nursery page.');
  } finally {
    if (dispatcher) {
      await dispatcher.close().catch(() => {});
    }
  }
}

async function checkRobotsTxtAllowed(targetUrl: URL, proxyUrl: string | null): Promise<boolean> {
  try {
    const robotsUrl = new URL('/robots.txt', targetUrl.origin);
    const dispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : undefined;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await undiciFetch(robotsUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        ...(dispatcher ? { dispatcher } : {}),
        headers: { 'User-Agent': BOT_USER_AGENT },
      });
      if (!res.ok) return true; // No robots.txt means crawl permitted
      const text = (await res.text()).slice(0, 50_000);
      const lines = text.split(/\r?\n/);

      let inRelevantGroup = false;
      const disallows: string[] = [];
      const allows: string[] = [];

      for (const rawLine of lines) {
        const line = rawLine.split('#')[0].trim();
        if (!line) continue;
        const colonIdx = line.indexOf(':');
        if (colonIdx < 0) continue;
        const directive = line.slice(0, colonIdx).trim().toLowerCase();
        const value = line.slice(colonIdx + 1).trim();

        if (directive === 'user-agent') {
          const ua = value.toLowerCase();
          inRelevantGroup = ua === '*' || ua.includes('ai-scape');
        } else if (inRelevantGroup && directive === 'disallow' && value) {
          disallows.push(value);
        } else if (inRelevantGroup && directive === 'allow' && value) {
          allows.push(value);
        }
      }

      const reqPath = targetUrl.pathname + targetUrl.search;
      const matchedAllow = allows.some((p) => reqPath.startsWith(p));
      if (matchedAllow) return true;
      const matchedDisallow = disallows.some((p) => p === '/' || reqPath.startsWith(p));
      return !matchedDisallow;
    } finally {
      clearTimeout(timeout);
      if (dispatcher) {
        await dispatcher.close().catch(() => {});
      }
    }
  } catch {
    return true; // If robots.txt cannot be reached, proceed politely with configured delays
  }
}

function sanitizeWebImageUrl(raw: unknown, baseUrl: string): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const resolved = new URL(raw.trim(), baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return undefined;
    return resolved.toString();
  } catch {
    return undefined;
  }
}

function parsePriceNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw * 100) / 100;
  }
  if (typeof raw !== 'string') return null;
  const match = raw.replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function mapAvailability(raw: string): CatalogAvailabilityStatus {
  const lower = raw.toLowerCase();
  if (lower.includes('outofstock') || lower.includes('out of stock') || lower.includes('sold out') || lower.includes('unavailable')) {
    return 'Out of Stock';
  }
  if (lower.includes('limited') || lower.includes('low stock') || lower.includes('few left') || lower.includes('only ')) {
    return 'Low Stock';
  }
  if (lower.includes('preorder') || lower.includes('pre-order')) {
    return 'Pre-Order';
  }
  if (lower.includes('instock') || lower.includes('in stock') || lower.includes('available') || lower.includes('add to cart')) {
    return 'In Stock';
  }
  return 'Unknown';
}

function inferCategory(title: string, breadcrumbs: string[]): CatalogItemCategory {
  const blob = `${title} ${breadcrumbs.join(' ')}`.toLowerCase();
  if (blob.includes('compost') || blob.includes('vermicompost') || blob.includes('manure')) return 'compost';
  if (blob.includes('soil') || blob.includes('cocopeat') || blob.includes('perlite') || blob.includes('potting mix')) return 'soil_mix';
  if (blob.includes('fertiliz') || blob.includes('neem khali') || blob.includes('plant food') || blob.includes('npk')) return 'fertilizer';
  if (blob.includes('seed')) return 'seed';
  if (blob.includes('pot') || blob.includes('planter') || blob.includes('grow bag')) {
    // Distinguish "Rose in 4 inch Pot" (plant) vs "Terracotta Pot" (pot)
    if (blob.includes(' in ') || blob.includes('plant') || blob.includes('nursery bag')) return 'plant';
    return 'pot';
  }
  if (blob.includes('pruner') || blob.includes('trowel') || blob.includes('watering can') || blob.includes('tool')) return 'tool';
  if (blob.includes('pebble') || blob.includes('lamp') || blob.includes('stand') || blob.includes('decor')) return 'decor';
  return 'plant';
}

function parseJsonLd($: cheerio.CheerioAPI, baseUrl: string) {
  let productName = '';
  let description = '';
  let price: number | null = null;
  let currency = 'INR';
  let availability: CatalogAvailabilityStatus = 'Unknown';
  let imageUrl: string | undefined;
  const breadcrumbs: string[] = [];
  const faqs: CatalogFaq[] = [];
  let foundProduct = false;

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const nodes = Array.isArray(parsed)
        ? parsed
        : (parsed as { '@graph'?: unknown[] })?.['@graph'] || [parsed];

      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const rec = node as Record<string, unknown>;
        const typeStr = String(rec['@type'] || '').toLowerCase();

        if (typeStr.includes('product')) {
          foundProduct = true;
          if (!productName && typeof rec.name === 'string') productName = rec.name.trim();
          if (!description && typeof rec.description === 'string') description = rec.description.trim();
          if (!imageUrl) {
            const imgField = Array.isArray(rec.image) ? rec.image[0] : rec.image;
            imageUrl = sanitizeWebImageUrl(
              typeof imgField === 'object' && imgField && 'url' in imgField
                ? (imgField as { url?: unknown }).url
                : imgField,
              baseUrl
            );
          }
          const offersRaw = Array.isArray(rec.offers) ? rec.offers[0] : rec.offers;
          if (offersRaw && typeof offersRaw === 'object') {
            const offer = offersRaw as Record<string, unknown>;
            if (price === null) price = parsePriceNumber(offer.price ?? offer.lowPrice);
            if (typeof offer.priceCurrency === 'string' && offer.priceCurrency.trim()) {
              currency = offer.priceCurrency.trim().toUpperCase();
            }
            if (typeof offer.availability === 'string') {
              availability = mapAvailability(offer.availability);
            }
          }
        }

        if (typeStr.includes('breadcrumblist') && Array.isArray(rec.itemListElement)) {
          for (const item of rec.itemListElement) {
            if (item && typeof item === 'object') {
              const name = (item as { name?: unknown }).name;
              if (typeof name === 'string' && name.trim()) {
                breadcrumbs.push(name.trim());
              }
            }
          }
        }

        if (typeStr.includes('faqpage') && Array.isArray(rec.mainEntity)) {
          for (const q of rec.mainEntity) {
            if (q && typeof q === 'object') {
              const qObj = q as { name?: unknown; acceptedAnswer?: { text?: unknown } };
              const question = typeof qObj.name === 'string' ? qObj.name.trim() : '';
              const answer =
                typeof qObj.acceptedAnswer?.text === 'string'
                  ? qObj.acceptedAnswer.text.trim()
                  : '';
              if (question && answer) {
                faqs.push({ question, answer });
              }
            }
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return { foundProduct, productName, description, price, currency, availability, imageUrl, breadcrumbs, faqs };
}

function parseDomSections($: cheerio.CheerioAPI, baseUrl: string) {
  const title =
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim();

  const metaDesc =
    $('meta[property="og:description"]').attr('content')?.trim() ||
    $('meta[name="description"]').attr('content')?.trim() ||
    '';

  const metaImage = sanitizeWebImageUrl(
    $('meta[property="og:image"]').attr('content'),
    baseUrl
  );

  const metaPrice = parsePriceNumber($('meta[property="product:price:amount"]').attr('content'));
  const metaAvailability = $('meta[property="product:availability"]').attr('content') || '';

  const breadcrumbs: string[] = [];
  $('[aria-label*="breadcrumb" i] a, [aria-label*="breadcrumb" i] span, .breadcrumb a, .breadcrumb li, .breadcrumbs a').each(
    (_, el) => {
      const txt = $(el).text().trim();
      if (txt && txt.length <= 80 && !breadcrumbs.includes(txt)) {
        breadcrumbs.push(txt);
      }
    }
  );

  // Extract body price if meta/json-ld missing
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  let domPrice = metaPrice;
  if (domPrice === null) {
    const priceMatch = bodyText.match(/(?:₹|Rs\.?\s*|INR\s*)([0-9,]{1,8}(?:\.[0-9]{1,2})?)/i);
    if (priceMatch) domPrice = parsePriceNumber(priceMatch[1]);
  }

  let availability: CatalogAvailabilityStatus = metaAvailability
    ? mapAvailability(metaAvailability)
    : 'Unknown';
  if (availability === 'Unknown') {
    const lowerBody = bodyText.toLowerCase();
    if (lowerBody.includes('out of stock') || lowerBody.includes('sold out')) {
      availability = 'Out of Stock';
    } else if (lowerBody.includes('low stock') || lowerBody.includes('few left')) {
      availability = 'Low Stock';
    } else if (lowerBody.includes('in stock') || lowerBody.includes('add to cart')) {
      availability = 'In Stock';
    }
  }

  const features: string[] = [];
  const benefits: CatalogBenefit[] = [];
  const careTips: CatalogCareTip[] = [];
  const faqs: CatalogFaq[] = [];
  let idealSoilMix: string | undefined;

  const extractSectionBody = ($el: ReturnType<typeof $>, tag?: string): string => {
    const nextPara = $el.nextAll('p').first().text().replace(/\s+/g, ' ').trim();
    if (nextPara && nextPara.length <= 650) return nextPara;
    if (tag === 'strong' || tag === 'b') {
      const parent = $el.parent();
      const parentTag = parent.prop('tagName')?.toLowerCase();
      if (parentTag === 'h2' || parentTag === 'h3' || parentTag === 'h4') {
        const afterHeading = parent.nextAll('p').first().text().replace(/\s+/g, ' ').trim();
        if (afterHeading && afterHeading.length <= 650) return afterHeading;
      }
      const inline = parent
        .text()
        .replace($el.text(), '')
        .replace(/^[:\s\-–—]+/, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (inline && inline.length <= 650) return inline;
    }
    return '';
  };

  $('h2, h3, h4, strong, b').each((_, el) => {
    const tag = el.tagName?.toLowerCase();
    // Avoid processing nested <strong> inside an <h2>/<h3>/<h4> twice
    if ((tag === 'strong' || tag === 'b') && $(el).closest('h2, h3, h4').length > 0) {
      return;
    }
    const heading = $(el).text().replace(/\s+/g, ' ').trim();
    const cleanHeading = heading.replace(/[:\s\-–—]+$/, '').trim();
    const lower = cleanHeading.toLowerCase();
    if (!lower) return;

    if (lower === 'features' || lower.includes('key features')) {
      const nextList = $(el).nextAll('ul, ol').first();
      nextList.find('li').each((__, li) => {
        const txt = $(li).text().replace(/\s+/g, ' ').trim();
        if (txt && txt.length <= 160 && !features.includes(txt)) features.push(txt);
      });
    }

    if (lower.includes('ideal soil mix') || lower === 'soil mix' || lower === 'potting mix') {
      const nextText = extractSectionBody($(el), tag);
      if (nextText && nextText.length <= 500 && !idealSoilMix) {
        idealSoilMix = nextText.replace(/^ideal soil mix\s*:?\s*/i, '').trim();
      }
    }

    const careKeywords = [
      'watering',
      'water',
      'light',
      'sunlight',
      'placement',
      'fertilization',
      'fertilizer',
      'pruning',
      'pest control',
      'temperature',
      'humidity',
      'soil',
    ];
    for (const kw of careKeywords) {
      if (
        (lower === kw || lower.startsWith(`${kw} `) || lower.startsWith(`${kw}:`)) &&
        cleanHeading.length <= 36
      ) {
        const guidance = extractSectionBody($(el), tag);
        const canonicalTopic =
          kw === 'water'
            ? 'Watering'
            : kw === 'sunlight'
            ? 'Light'
            : kw === 'fertilizer'
            ? 'Fertilization'
            : kw.charAt(0).toUpperCase() + kw.slice(1);
        if (
          guidance &&
          guidance.length >= 6 &&
          guidance.length <= 600 &&
          !careTips.some((c) => c.topic.toLowerCase() === canonicalTopic.toLowerCase())
        ) {
          careTips.push({ topic: canonicalTopic, guidance });
        }
        break;
      }
    }

    const benefitKeywords = [
      'ornamental',
      'attract pollinators',
      'low maintenance',
      'pest repellant',
      'pest repellent',
      'air purifying',
      'air purifier',
      'fragrant',
      'medicinal',
      'vastu',
      'pet friendly',
      'easy to care',
      'drought tolerant',
      'indoor friendly',
      'oxygen',
      'stress relief',
      'beginner friendly',
    ];
    for (const kw of benefitKeywords) {
      if (lower.startsWith(kw) && cleanHeading.length <= 42) {
        const detail = extractSectionBody($(el), tag);
        if (
          detail &&
          detail.length >= 6 &&
          detail.length <= 600 &&
          !benefits.some((b) => b.title.toLowerCase() === cleanHeading.toLowerCase())
        ) {
          benefits.push({ title: cleanHeading, detail });
        }
        break;
      }
    }

    if (heading.endsWith('?') && heading.length >= 12 && heading.length <= 200) {
      const answer = $(el).nextAll('p, div').first().text().replace(/\s+/g, ' ').trim();
      if (
        answer &&
        answer.length >= 4 &&
        answer.length <= 650 &&
        !faqs.some((f) => f.question === heading)
      ) {
        faqs.push({ question: heading, answer });
      }
    }
  });

  // Extract botanical name if present in prose
  const botMatch =
    bodyText.match(/also called the\s*[‘'"“]?([A-Z][a-z]+(?:\s+[a-z]+)?)[’'"”]?\s*botanically/i) ||
    bodyText.match(/botanical(?:\s+name)?\s*(?:is|:|-|–)\s*[‘'"“]?([A-Z][a-z]+(?:\s+[a-z]+)?)[’'"”]?/i) ||
    bodyText.match(/scientifically known as\s*[‘'"“]?([A-Z][a-z]+(?:\s+[a-z]+)?)[’'"”]?/i);
  const botanicalName = botMatch?.[1]?.trim();

  // Extract pot/bag size from title (e.g., "4 Inch Nursery Bag")
  const sizeMatch = title.match(/(\d+(?:\.\d+)?\s*(?:inch|in|cm|ft|kg|l|litre|liter)(?:\s+(?:nursery\s+)?(?:bag|pot|planter|grow\s+bag))?)/i);

  return {
    title,
    metaDesc,
    metaImage,
    domPrice,
    availability,
    breadcrumbs,
    features,
    benefits,
    careTips,
    idealSoilMix,
    faqs,
    botanicalName,
    potOrBagSize: sizeMatch?.[1]?.trim(),
    cleanedBodyText: bodyText.slice(0, 12000),
  };
}

async function enrichWithGemini(
  cleanedText: string,
  url: string,
  partial: Partial<ScrapedPlantCatalogItem>
): Promise<Partial<ScrapedPlantCatalogItem> | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || cleanedText.length < 80) return null;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'Extract structured plant or gardening material product catalog fields ONLY from the provided page text. Never invent prices, URLs, or facts not present in the text. Return null for missing prices and "Unknown" for unclear availability.',
    input: `URL: ${url}\n\nPAGE TEXT:\n${cleanedText.slice(0, 10000)}`,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          productName: { type: 'string' },
          botanicalName: { type: 'string' },
          potOrBagSize: { type: 'string' },
          price: { type: 'number' },
          mrp: { type: 'number' },
          currency: { type: 'string' },
          availability: {
            type: 'string',
            enum: ['In Stock', 'Low Stock', 'Out of Stock', 'Pre-Order', 'Unknown'],
          },
          breadcrumbs: { type: 'array', items: { type: 'string' } },
          features: { type: 'array', items: { type: 'string' } },
          description: { type: 'string' },
          idealSoilMix: { type: 'string' },
          benefits: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                detail: { type: 'string' },
              },
              required: ['title', 'detail'],
            },
          },
          careTips: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                topic: { type: 'string' },
                guidance: { type: 'string' },
              },
              required: ['topic', 'guidance'],
            },
          },
          faqs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                question: { type: 'string' },
                answer: { type: 'string' },
              },
              required: ['question', 'answer'],
            },
          },
        },
        required: ['productName', 'availability'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) return null;

  const parsed = JSON.parse(raw) as Partial<ScrapedPlantCatalogItem>;
  return {
    productName: parsed.productName || partial.productName,
    botanicalName: parsed.botanicalName || partial.botanicalName,
    potOrBagSize: parsed.potOrBagSize || partial.potOrBagSize,
    price: typeof parsed.price === 'number' && parsed.price > 0 ? parsed.price : partial.price,
    mrp: typeof parsed.mrp === 'number' && parsed.mrp > 0 ? parsed.mrp : partial.mrp,
    currency: parsed.currency || partial.currency || 'INR',
    availability: parsed.availability && parsed.availability !== 'Unknown'
      ? parsed.availability
      : partial.availability,
    breadcrumbs:
      parsed.breadcrumbs && parsed.breadcrumbs.length > 0
        ? parsed.breadcrumbs.slice(0, 8)
        : partial.breadcrumbs,
    features:
      parsed.features && parsed.features.length > 0
        ? parsed.features.slice(0, 12)
        : partial.features,
    description: parsed.description || partial.description,
    idealSoilMix: parsed.idealSoilMix || partial.idealSoilMix,
    benefits:
      parsed.benefits && parsed.benefits.length > 0
        ? parsed.benefits.slice(0, 10)
        : partial.benefits,
    careTips:
      parsed.careTips && parsed.careTips.length > 0
        ? parsed.careTips.slice(0, 12)
        : partial.careTips,
    faqs:
      parsed.faqs && parsed.faqs.length > 0 ? parsed.faqs.slice(0, 12) : partial.faqs,
  };
}

const IRRELEVANT_PATH_PATTERN =
  /\/(cart|checkout|login|signin|sign-in|signup|sign-up|register|account|my-account|wishlist|compare|privacy|privacy-policy|terms|terms-of-service|refund|return-policy|shipping|cancellation|about|about-us|contact|contact-us|faq|faqs|blog|news|article|articles|press|careers|jobs|track-order|search|tag|author|wp-json|wp-admin|feed|cdn-cgi)(\/|$|\?)/i;

const NON_HTML_EXT_PATTERN =
  /\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|css|js|json|xml|mp4|mp3|woff2?|ttf|eot)$/i;

const PRODUCT_URL_HINT_PATTERN =
  /\/(product|products|item|items|shop|plant|plants|seed|seeds|pot|pots|planter|planters|soil|compost|fertiliz|buy)(\/|$|-)/i;

const NURSERY_TERM_PATTERN =
  /\b(plant|marigold|genda|palm|ficus|tulsi|rose|jasmine|mogra|succulent|fern|money plant|pot|planter|nursery|bag|soil|cocopeat|compost|vermicompost|fertilizer|neem|seed|herb|shrub|flower|indoor|outdoor|watering|sunlight)\b/i;

function normalizeDomainOnly(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

function isSameVendorDomain(candidate: URL, seed: URL): boolean {
  return normalizeDomainOnly(candidate.hostname) === normalizeDomainOnly(seed.hostname);
}

function isCandidateCrawlUrl(url: URL, seed: URL): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (!isSameVendorDomain(url, seed)) return false;
  const fullPath = `${url.pathname}${url.search}`;
  if (NON_HTML_EXT_PATTERN.test(url.pathname)) return false;
  if (IRRELEVANT_PATH_PATTERN.test(fullPath)) return false;
  return true;
}

function scoreCandidatePriority(url: URL): number {
  const path = url.pathname.toLowerCase();
  if (/\/product(s)?\/[^/]+/.test(path)) return 100;
  if (PRODUCT_URL_HINT_PATTERN.test(path)) return 60;
  return 10;
}

function isRelevantProductPage(params: {
  url: string;
  foundJsonLdProduct: boolean;
  price: number | null;
  availability: CatalogAvailabilityStatus;
  title: string;
  featuresCount: number;
  careTipsCount: number;
  breadcrumbsCount: number;
  cleanedBodyText: string;
}): { relevant: boolean; reason: string } {
  if (params.foundJsonLdProduct) {
    return { relevant: true, reason: 'Structured product metadata found.' };
  }
  const hasNurseryKeyword =
    NURSERY_TERM_PATTERN.test(params.title) ||
    NURSERY_TERM_PATTERN.test(params.cleanedBodyText.slice(0, 2000));
  const hasProductUrlHint = PRODUCT_URL_HINT_PATTERN.test(new URL(params.url).pathname);
  const hasCommerceSignal =
    params.price !== null ||
    params.availability !== 'Unknown' ||
    params.featuresCount > 0 ||
    params.careTipsCount > 0;

  if (hasCommerceSignal && hasNurseryKeyword) {
    return { relevant: true, reason: 'Contains plant/material details and price or availability.' };
  }
  if (hasProductUrlHint && params.price !== null && params.title.length >= 3) {
    return { relevant: true, reason: 'Product URL with valid price and title.' };
  }
  if (!hasNurseryKeyword) {
    return { relevant: false, reason: 'Skipped: page does not appear related to plants or garden materials.' };
  }
  return { relevant: false, reason: 'Skipped: no product price, stock status, or structured product data found.' };
}

function extractInternalLinks($: cheerio.CheerioAPI, baseUrl: string, seedUrl: URL): string[] {
  const found = new Set<string>();
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
      return;
    }
    try {
      const resolved = new URL(href, baseUrl);
      resolved.hash = '';
      if (isCandidateCrawlUrl(resolved, seedUrl)) {
        found.add(resolved.toString());
      }
    } catch {
      // Ignore malformed links
    }
  });
  return Array.from(found).sort((a, b) => scoreCandidatePriority(new URL(b)) - scoreCandidatePriority(new URL(a)));
}

interface SitemapProductEntry {
  loc: string;
  imageUrl?: string;
  lastmod?: string;
}

const MAX_SITEMAP_BYTES = 10 * 1024 * 1024; // 10 MB

function humanizeSlug(productUrl: string): string {
  try {
    const u = new URL(productUrl);
    const segments = u.pathname.split('/').filter(Boolean);
    const slug = segments[segments.length - 1] || '';
    const cleaned = slug
      .replace(/\.html?$/i, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return u.hostname;
    return cleaned
      .split(' ')
      .map((w) => {
        if (/^(in|of|and|with|for|or|to|a|an)$/i.test(w)) return w.toLowerCase();
        return w.charAt(0).toUpperCase() + w.slice(1);
      })
      .join(' ')
      .replace(/^./, (c) => c.toUpperCase());
  } catch {
    return productUrl;
  }
}

function isJsSpaShell(rawHtml: string, visibleTextLength: number): boolean {
  if (visibleTextLength >= 180) return false;
  const lower = rawHtml.toLowerCase();
  const hasAppMount =
    lower.includes('id="body"') ||
    lower.includes('id="app"') ||
    lower.includes('id="root"') ||
    lower.includes('id="__next"') ||
    lower.includes('vue') ||
    lower.includes('react');
  return hasAppMount;
}

async function discoverRobotsSitemaps(seedUrl: URL, proxyUrl: string | null): Promise<string[]> {
  try {
    const robotsUrl = new URL('/robots.txt', seedUrl.origin);
    const fetched = await fetchWithSafeRedirects(robotsUrl, proxyUrl, 256 * 1024);
    if (fetched.status >= 400) return [];
    const results: string[] = [];
    for (const line of fetched.html.split(/\r?\n/)) {
      const m = line.match(/^\s*sitemap:\s*(\S+)/i);
      if (m && m[1]) {
        try {
          const smUrl = new URL(m[1].trim());
          if (isSameVendorDomain(smUrl, seedUrl)) results.push(smUrl.toString());
        } catch {
          // ignore malformed sitemap URL
        }
      }
    }
    return results;
  } catch {
    return [];
  }
}

function prioritizeSitemapUrl(url: string): number {
  const lower = url.toLowerCase();
  if (lower.includes('product')) return 100;
  if (lower.includes('item') || lower.includes('plant') || lower.includes('shop')) return 70;
  if (lower.includes('group') || lower.includes('category') || lower.includes('collection')) return 20;
  if (lower.includes('content') || lower.includes('blog') || lower.includes('page')) return 5;
  return 40;
}

async function fetchSitemapProductEntries(
  seedUrl: URL,
  proxyUrl: string | null,
  limit: number,
  onProgress?: (msg: string) => void
): Promise<SitemapProductEntry[]> {
  const seenSitemaps = new Set<string>();
  const sitemapQueue: string[] = [new URL('/sitemap.xml', seedUrl.origin).toString()];
  const fromRobots = await discoverRobotsSitemaps(seedUrl, proxyUrl);
  for (const sm of fromRobots) {
    if (!sitemapQueue.includes(sm)) sitemapQueue.push(sm);
  }

  const collected = new Map<string, SitemapProductEntry>();
  const MAX_SITEMAP_FILES = 50;
  let fetchedFiles = 0;

  while (sitemapQueue.length > 0 && fetchedFiles < MAX_SITEMAP_FILES && collected.size < limit) {
    sitemapQueue.sort((a, b) => prioritizeSitemapUrl(b) - prioritizeSitemapUrl(a));
    const smUrlStr = sitemapQueue.shift()!;
    if (seenSitemaps.has(smUrlStr)) continue;
    seenSitemaps.add(smUrlStr);
    fetchedFiles++;

    try {
      const validatedSm = await validateSafePublicUrl(smUrlStr);
      if (!isSameVendorDomain(validatedSm, seedUrl)) continue;
      onProgress?.(`Reading sitemap: ${validatedSm.pathname}`);
      const fetched = await fetchWithSafeRedirects(validatedSm, proxyUrl, MAX_SITEMAP_BYTES);
      if (fetched.status >= 400) continue;

      const $ = cheerio.load(fetched.html, { xmlMode: true });

      // Handle <sitemapindex> pointing to child sitemaps (e.g. sitemap-products-range-*.xml)
      const childSitemaps: string[] = [];
      $('sitemap > loc').each((_, el) => {
        const raw = $(el).text().trim();
        if (raw && !seenSitemaps.has(raw)) childSitemaps.push(raw);
      });
      if (childSitemaps.length > 0) {
        onProgress?.(`Found ${childSitemaps.length} child sitemap(s) in index`);
        for (const child of childSitemaps) {
          if (!sitemapQueue.includes(child) && !seenSitemaps.has(child)) {
            sitemapQueue.push(child);
          }
        }
        continue;
      }

      // Parse <urlset> product entries (capturing official <image:loc> when present)
      $('url').each((_, el) => {
        if (collected.size >= limit) return;
        const rawLoc = $(el).find('loc').first().text().trim();
        if (!rawLoc) return;
        try {
          const u = new URL(rawLoc);
          if (!isCandidateCrawlUrl(u, seedUrl)) return;
          const imgLoc =
            $(el).find('image\\:loc').first().text().trim() ||
            $(el).find('loc').eq(1).text().trim();
          const lastmod = $(el).find('lastmod').first().text().trim() || undefined;
          const key = u.toString();
          if (!collected.has(key)) {
            collected.set(key, {
              loc: key,
              imageUrl: sanitizeWebImageUrl(imgLoc, seedUrl.origin),
              lastmod,
            });
          }
        } catch {
          // ignore invalid url
        }
      });
    } catch {
      // Skip unreachable child sitemap and continue
    }
  }

  return Array.from(collected.values())
    .sort((a, b) => scoreCandidatePriority(new URL(b.loc)) - scoreCandidatePriority(new URL(a.loc)))
    .slice(0, limit);
}

interface StoreHippoSession {
  origin: string;
  domain: string;
  storeId: string;
  serverTimestamp: string;
  sessionTid: string;
  cookies: string;
}

interface StoreHippoProductRaw {
  name?: unknown;
  alias?: unknown;
  price?: unknown;
  compare_price?: unknown;
  inventory_quantity?: unknown;
  inventory_allow_out_of_stock?: unknown;
  inventory_management?: unknown;
  available?: unknown;
  categories?: unknown;
  features?: unknown;
  description?: unknown;
  images?: unknown;
  SEO?: { description?: unknown; title?: unknown } | null;
}

async function initStoreHippoSession(
  seedUrl: URL,
  proxyUrl: string | null
): Promise<StoreHippoSession | null> {
  try {
    const originUrl = await validateSafePublicUrl(`${seedUrl.origin}/`);
    const page = await fetchWithSafeRedirects(originUrl, proxyUrl, MAX_RESPONSE_BYTES);
    if (page.status >= 400) return null;

    const html = page.html;
    if (!html.includes('serverTimestamp') || !html.includes('storeinfo.js')) {
      return null;
    }

    const serverTimestamp = html.match(/serverTimestamp\s*=\s*"([^"]+)"/)?.[1];
    const storeInfoSrc = html.match(/src=["'](\/ms\/store\/[^"']*storeinfo\.js[^"']*)["']/i)?.[1];
    const userInfoSrc =
      html.match(/src=["']?(\/user\/info\.js[^\s"'>]*)["']?/i)?.[1] || '/user/info.js';
    if (!serverTimestamp || !storeInfoSrc) return null;

    const c1 = page.setCookies;
    const cookieHdr = c1.join('; ');
    const userInfoUrl = await validateSafePublicUrl(new URL(userInfoSrc, originUrl.origin).toString());
    const storeInfoUrl = await validateSafePublicUrl(new URL(storeInfoSrc, originUrl.origin).toString());
    if (!isSameVendorDomain(userInfoUrl, originUrl) || !isSameVendorDomain(storeInfoUrl, originUrl)) {
      return null;
    }

    const [uRes, sRes] = await Promise.all([
      fetchWithSafeRedirects(userInfoUrl, proxyUrl, 256 * 1024, cookieHdr ? { Cookie: cookieHdr } : undefined),
      fetchWithSafeRedirects(storeInfoUrl, proxyUrl, 2 * 1024 * 1024, cookieHdr ? { Cookie: cookieHdr } : undefined),
    ]);

    const sessionTid = uRes.html.match(/"tid"\s*:\s*"([^"]+)"/)?.[1];
    const storeId = sRes.html.match(/"storeId"\s*:\s*"([^"]+)"/)?.[1];
    if (!sessionTid || !storeId) return null;

    const cookies = [...c1, ...uRes.setCookies].join('; ');
    return {
      origin: originUrl.origin,
      domain: originUrl.hostname.toLowerCase(),
      storeId,
      serverTimestamp,
      sessionTid,
      cookies,
    };
  } catch {
    return null;
  }
}

function buildStoreHippoTidHeader(session: StoreHippoSession): string {
  const rand = crypto.randomInt(0, 1000);
  const hash = crypto
    .createHash('sha256')
    .update(`${session.storeId}:${session.serverTimestamp}:${rand}:${session.sessionTid}`)
    .digest('hex');
  return `${session.serverTimestamp}:${rand}:${hash}`;
}

async function fetchStoreHippoProductsBatch(
  session: StoreHippoSession,
  params: { start?: number; limit?: number; alias?: string },
  proxyUrl: string | null
): Promise<{
  status: number;
  data: StoreHippoProductRaw[];
  total: number;
  fileBaseUrl: string;
}> {
  const limit = Math.max(1, Math.min(50, Math.round(params.limit ?? 50)));
  const start = Math.max(0, Math.round(params.start ?? 0));
  const qs = new URLSearchParams({
    limit: String(limit),
    start: String(start),
    total: '1',
  });
  if (params.alias) {
    qs.set('filters', JSON.stringify([{ field: 'alias', value: params.alias }]));
  }
  const apiUrl = await validateSafePublicUrl(
    `${session.origin}/api/1.1/entity/ms.products?${qs.toString()}`
  );
  const res = await fetchWithSafeRedirects(
    apiUrl,
    proxyUrl,
    6 * 1024 * 1024,
    {
      Accept: 'application/json',
      Origin: session.origin,
      Referer: `${session.origin}/`,
      ...(session.cookies ? { Cookie: session.cookies } : {}),
      tid: buildStoreHippoTidHeader(session),
      frontend: '1',
      'x-forwarded-base-url': `${session.origin}/`,
      'x-forwarded-base-path': '/',
    },
    true
  );

  if (res.status >= 400) {
    return { status: res.status, data: [], total: 0, fileBaseUrl: `${session.origin}/` };
  }

  const parsed = JSON.parse(res.html) as {
    data?: unknown;
    paging?: { total?: unknown };
    fileBaseUrl?: unknown;
  };
  const data = Array.isArray(parsed.data) ? (parsed.data as StoreHippoProductRaw[]) : [];
  const total =
    typeof parsed.paging?.total === 'number' && Number.isFinite(parsed.paging.total)
      ? parsed.paging.total
      : data.length;
  const fileBaseUrl =
    typeof parsed.fileBaseUrl === 'string' && parsed.fileBaseUrl.startsWith('http')
      ? parsed.fileBaseUrl
      : `${session.origin}/`;

  return { status: res.status, data, total, fileBaseUrl };
}

function humanizeCategoryTag(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function mapStoreHippoProductToItem(
  raw: StoreHippoProductRaw,
  fileBaseUrl: string,
  session: StoreHippoSession,
  now: string
): Omit<
  ScrapedPlantCatalogItem,
  'id' | 'updatedAt' | 'vendorStoreId' | 'vendorStoreName' | 'dataOrigin'
> | null {
  const alias = typeof raw.alias === 'string' ? raw.alias.trim() : '';
  const productName = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim() : '';
  if (!alias || !productName) return null;

  const sourceUrl = `${session.origin}/product/${alias}`;
  const price = parsePriceNumber(raw.price);
  const rawCompare = parsePriceNumber(raw.compare_price);
  // Ignore obvious placeholder compare prices (e.g. 999999) or compare prices <= sale price
  const mrp =
    rawCompare !== null && price !== null && rawCompare > price && rawCompare < 500000
      ? rawCompare
      : rawCompare !== null && price === null && rawCompare < 500000
      ? rawCompare
      : null;

  const qty = typeof raw.inventory_quantity === 'number' ? raw.inventory_quantity : null;
  const isAvailableFlag = raw.available === 1 || raw.available === true || raw.available === '1';
  const allowOos =
    raw.inventory_allow_out_of_stock === 1 || raw.inventory_allow_out_of_stock === true;
  let availability: CatalogAvailabilityStatus = 'Unknown';
  if (!isAvailableFlag && raw.available !== undefined) {
    availability = 'Out of Stock';
  } else if (raw.inventory_management === 'automatic' && !allowOos && qty !== null && qty <= 0) {
    availability = 'Out of Stock';
  } else if (qty !== null && qty > 0 && qty <= 5) {
    availability = 'Low Stock';
  } else if (isAvailableFlag || (qty !== null && qty > 5)) {
    availability = 'In Stock';
  }

  const rawCategories = Array.isArray(raw.categories)
    ? raw.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];
  const breadcrumbs = rawCategories.slice(0, 16).map(humanizeCategoryTag);

  let imageUrl: string | undefined;
  if (Array.isArray(raw.images) && raw.images.length > 0) {
    const first = raw.images[0] as { image?: unknown; url?: unknown } | string;
    const rawImg =
      typeof first === 'string'
        ? first
        : typeof first?.image === 'string'
        ? first.image
        : typeof first?.url === 'string'
        ? first.url
        : undefined;
    if (rawImg) {
      const fullImg = /^https?:\/\//i.test(rawImg)
        ? rawImg
        : `${fileBaseUrl.replace(/\/+$/, '')}/${rawImg.replace(/^\/+/, '')}`;
      imageUrl = sanitizeWebImageUrl(fullImg, session.origin);
    }
  }

  // Parse full HTML description into structured LLM-ready sections (benefits, care tips, soil mix, FAQs, botanical name)
  const descHtml = typeof raw.description === 'string' ? raw.description : '';
  const $desc = cheerio.load(`<div>${descHtml}</div>`);
  $desc('script, style, noscript, svg').remove();
  const parsedDom = parseDomSections($desc, sourceUrl);

  const explicitFeatures: string[] = [];
  if (Array.isArray(raw.features)) {
    for (const f of raw.features) {
      const str =
        typeof f === 'string'
          ? f.trim()
          : f && typeof f === 'object' && 'name' in f && typeof (f as { name?: unknown }).name === 'string'
          ? String((f as { name: string }).name).trim()
          : '';
      if (str && str.length <= 160 && !explicitFeatures.includes(str)) {
        explicitFeatures.push(str);
      }
    }
  }

  const combinedFeatures = [...explicitFeatures];
  for (const f of parsedDom.features) {
    if (!combinedFeatures.includes(f) && combinedFeatures.length < 16) combinedFeatures.push(f);
  }
  // If no explicit bullet features exist, surface concise plant attribute tags from categories
  if (combinedFeatures.length === 0 && breadcrumbs.length > 0) {
    for (const label of breadcrumbs) {
      if (
        /indoor|outdoor|balcony|terrace|low light|bright light|sun|shade|flowering|air purifying|pet friendly|repellent|pollinator|low maintenance|succulent|winter|summer|pooja|vastu|hanging|medicinal|herb|seed|organic|ceramic|terracotta/i.test(
          label
        ) &&
        !combinedFeatures.includes(label) &&
        combinedFeatures.length < 10
      ) {
        combinedFeatures.push(label);
      }
    }
  }

  const seoDesc =
    raw.SEO && typeof raw.SEO.description === 'string' ? raw.SEO.description.trim() : '';
  const description = (parsedDom.cleanedBodyText || seoDesc || '').slice(0, 4000);
  const sizeMatch = productName.match(
    /(\d+(?:\.\d+)?\s*(?:inch|in|cm|ft|kg|l|litre|liter)(?:\s+(?:nursery\s+)?(?:bag|pot|planter|grow\s+bag))?)/i
  );

  return {
    sourceUrl,
    sourceDomain: session.domain,
    productName: productName.slice(0, 200),
    botanicalName: parsedDom.botanicalName,
    category: inferCategory(productName, breadcrumbs),
    breadcrumbs,
    price,
    mrp,
    currency: 'INR',
    potOrBagSize: sizeMatch?.[1]?.trim(),
    availability,
    imageUrl,
    features: combinedFeatures,
    description,
    benefits: parsedDom.benefits.slice(0, 12),
    careTips: parsedDom.careTips.slice(0, 12),
    idealSoilMix: parsedDom.idealSoilMix,
    faqs: parsedDom.faqs.slice(0, 12),
    extractionMethod: 'storefront_api',
    scrapedAt: now,
  };
}

function buildSitemapStubEntry(
  entry: SitemapProductEntry,
  vendorStore: { id: string; name: string },
  domain: string,
  now: string
): Omit<
  ScrapedPlantCatalogItem,
  'id' | 'updatedAt' | 'vendorStoreId' | 'vendorStoreName' | 'dataOrigin'
> {
  const productName = humanizeSlug(entry.loc).slice(0, 200);
  const sizeMatch = productName.match(
    /(\d+(?:\.\d+)?\s*(?:inch|in|cm|ft|kg|l|litre|liter)(?:\s+(?:nursery\s+)?(?:bag|pot|planter|grow\s+bag))?)/i
  );
  const category = inferCategory(productName, []);

  return {
    sourceUrl: entry.loc,
    sourceDomain: domain,
    productName,
    category,
    breadcrumbs: [vendorStore.name, category.replace('_', ' ')],
    price: null,
    currency: 'INR',
    potOrBagSize: sizeMatch?.[1]?.trim(),
    availability: 'Unknown',
    imageUrl: entry.imageUrl,
    features: [],
    description: '',
    benefits: [],
    careTips: [],
    faqs: [],
    extractionMethod: 'sitemap_index',
    scrapedAt: now,
  };
}

function buildSitemapSummaryLog(params: {
  vendorStoreId: string;
  vendorStoreName: string;
  seedUrl: string;
  domain: string;
  savedCount: number;
  sitemapTotal: number;
  reason: 'sitemap_only' | 'spa_detected' | 'storefront_api';
}): ScraperRunLog {
  const now = new Date().toISOString();
  const message =
    params.reason === 'storefront_api'
      ? `Pulled full product data (price, MRP, stock, description, features, care tips, soil mix, FAQs & URLs) for ${params.savedCount.toLocaleString('en-IN')} of ${params.sitemapTotal.toLocaleString('en-IN')} product(s) into ${params.vendorStoreName}.`
      : params.reason === 'spa_detected'
      ? `JavaScript-only storefront detected. Bulk-imported ${params.savedCount.toLocaleString('en-IN')} product(s) into ${params.vendorStoreName} from ${params.sitemapTotal.toLocaleString('en-IN')} sitemap URLs (names, sizes, images & URLs; prices require direct vendor feed).`
      : `Fast sitemap import saved ${params.savedCount.toLocaleString('en-IN')} product(s) into ${params.vendorStoreName} from ${params.sitemapTotal.toLocaleString('en-IN')} discovered sitemap URLs.`;

  return {
    id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    vendorStoreId: params.vendorStoreId,
    vendorStoreName: params.vendorStoreName,
    url: params.seedUrl,
    domain: params.domain,
    status: 'success',
    httpStatus: 200,
    delayAppliedMs: 0,
    proxyUsed: params.reason === 'storefront_api' ? 'storefront-api' : 'sitemap-index',
    robotsAllowed: true,
    extractionMethod: params.reason === 'storefront_api' ? 'storefront_api' : 'sitemap_index',
    message,
    startedAt: now,
    finishedAt: now,
  };
}

export async function scrapeNurseryUrl(params: {
  idToken: string;
  url: string;
  vendorStoreId?: string;
  onlyRelevantProducts?: boolean;
  overrideMinDelayMs?: number;
  overrideMaxDelayMs?: number;
  skipDelay?: boolean;
}): Promise<{
  item?: ScrapedPlantCatalogItem;
  discoveredLinks?: string[];
  spaShell?: boolean;
  log: ScraperRunLog;
}> {
  const startedAt = new Date().toISOString();
  const logId = `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const settings = await getScraperSettings(params.idToken);
  let domain = 'invalid';

  try {
    const validatedUrl = await validateSafePublicUrl(params.url);
    domain = validatedUrl.hostname.toLowerCase();
    const vendorStore = await ensureVendorStoreForUrl(
      params.idToken,
      validatedUrl.toString(),
      params.vendorStoreId
    );

    const proxy = await pickNextProxy(params.idToken);

    // Respect robots.txt before fetching product page
    let robotsAllowed = true;
    if (settings.respectRobotsTxt) {
      robotsAllowed = await checkRobotsTxtAllowed(validatedUrl, proxy.url);
      if (!robotsAllowed) {
        const log: ScraperRunLog = {
          id: logId,
          vendorStoreId: vendorStore.id,
          vendorStoreName: vendorStore.name,
          url: validatedUrl.toString(),
          domain,
          status: 'blocked_robots',
          delayAppliedMs: 0,
          proxyUsed: proxy.masked,
          robotsAllowed: false,
          message: `Skipped: robots.txt disallows scraping this path on ${domain}.`,
          startedAt,
          finishedAt: new Date().toISOString(),
        };
        await appendScraperLog(params.idToken, log);
        return { log };
      }
    }

    // Apply polite randomized delay to avoid overloading the nursery server
    const delayMs = params.skipDelay
      ? 0
      : computeRandomDelayMs(
          params.overrideMinDelayMs ?? settings.minDelayMs,
          params.overrideMaxDelayMs ?? settings.maxDelayMs
        );
    if (delayMs > 0) {
      await sleep(delayMs);
    }

    const fetched = await fetchWithSafeRedirects(validatedUrl, proxy.url);
    if (fetched.status >= 400) {
      const log: ScraperRunLog = {
        id: logId,
        vendorStoreId: vendorStore.id,
        vendorStoreName: vendorStore.name,
        url: fetched.finalUrl,
        domain,
        status: 'error',
        httpStatus: fetched.status,
        delayAppliedMs: delayMs,
        proxyUsed: proxy.masked,
        robotsAllowed,
        message: `Target server returned HTTP ${fetched.status}.`,
        startedAt,
        finishedAt: new Date().toISOString(),
      };
      await appendScraperLog(params.idToken, log);
      return { log };
    }

    const $ = cheerio.load(fetched.html);
    const discoveredLinks = extractInternalLinks($, fetched.finalUrl, validatedUrl);
    $('script:not([type="application/ld+json"]), style, noscript, svg').remove();

    const jsonLd = parseJsonLd($, fetched.finalUrl);
    const dom = parseDomSections($, fetched.finalUrl);
    const detectedSpaShell =
      !jsonLd.foundProduct &&
      discoveredLinks.length < 3 &&
      isJsSpaShell(fetched.html, dom.cleanedBodyText.length);

    // If this is a JS-rendered StoreHippo product URL, fetch full product data from its public storefront JSON API
    if (detectedSpaShell) {
      const productAliasMatch = new URL(fetched.finalUrl).pathname.match(/\/product\/([^/?#]+)/i);
      if (productAliasMatch && productAliasMatch[1]) {
        const shSession = await initStoreHippoSession(validatedUrl, proxy.url);
        if (shSession) {
          const batchRes = await fetchStoreHippoProductsBatch(
            shSession,
            { alias: decodeURIComponent(productAliasMatch[1]), limit: 1 },
            proxy.url
          );
          const rawProd = batchRes.data[0];
          const mapped = rawProd
            ? mapStoreHippoProductToItem(rawProd, batchRes.fileBaseUrl, shSession, new Date().toISOString())
            : null;
          if (mapped) {
            const saved = await upsertCatalogItem(params.idToken, {
              ...mapped,
              vendorStoreId: vendorStore.id,
              vendorStoreName: vendorStore.name,
              dataOrigin: 'scraped',
            });
            const log: ScraperRunLog = {
              id: logId,
              vendorStoreId: vendorStore.id,
              vendorStoreName: vendorStore.name,
              url: saved.sourceUrl,
              domain: saved.sourceDomain,
              status: 'success',
              httpStatus: batchRes.status,
              delayAppliedMs: delayMs,
              proxyUsed: proxy.masked,
              robotsAllowed,
              extractionMethod: 'storefront_api',
              productId: saved.id,
              productName: saved.productName,
              message: `Saved full product data to ${vendorStore.name}: "${saved.productName}" (${saved.availability}${saved.price !== null ? ` · ₹${saved.price}` : ''} · ${saved.careTips.length} care tip(s) · ${saved.faqs.length} FAQ(s)).`,
              startedAt,
              finishedAt: new Date().toISOString(),
            };
            await appendScraperLog(params.idToken, log);
            return { item: saved, discoveredLinks, log };
          }
        }
      }
    }

    if (detectedSpaShell && params.onlyRelevantProducts) {
      const log: ScraperRunLog = {
        id: logId,
        vendorStoreId: vendorStore.id,
        vendorStoreName: vendorStore.name,
        url: fetched.finalUrl,
        domain,
        status: 'skipped_irrelevant',
        httpStatus: fetched.status,
        delayAppliedMs: delayMs,
        proxyUsed: proxy.masked,
        robotsAllowed,
        message:
          'JavaScript-only storefront detected (no server-rendered product HTML). Using public product sitemap instead.',
        startedAt,
        finishedAt: new Date().toISOString(),
      };
      await appendScraperLog(params.idToken, log);
      return { discoveredLinks, spaShell: true, log };
    }

    const productName = jsonLd.productName || dom.title || fetched.finalUrl;
    const breadcrumbs = jsonLd.breadcrumbs.length > 0 ? jsonLd.breadcrumbs : dom.breadcrumbs;
    let extractionMethod: ScrapedPlantCatalogItem['extractionMethod'] = jsonLd.foundProduct
      ? 'json_ld'
      : 'dom_structured';

    const effectivePrice = jsonLd.price ?? dom.domPrice;
    const effectiveAvailability =
      jsonLd.availability !== 'Unknown' ? jsonLd.availability : dom.availability;

    // During website crawls, keep ONLY pages relevant to the vendor store catalog
    if (params.onlyRelevantProducts) {
      const relevance = isRelevantProductPage({
        url: fetched.finalUrl,
        foundJsonLdProduct: jsonLd.foundProduct,
        price: effectivePrice,
        availability: effectiveAvailability,
        title: productName,
        featuresCount: dom.features.length,
        careTipsCount: dom.careTips.length,
        breadcrumbsCount: breadcrumbs.length,
        cleanedBodyText: dom.cleanedBodyText,
      });

      if (!relevance.relevant) {
        const log: ScraperRunLog = {
          id: logId,
          vendorStoreId: vendorStore.id,
          vendorStoreName: vendorStore.name,
          url: fetched.finalUrl,
          domain,
          status: 'skipped_irrelevant',
          httpStatus: fetched.status,
          delayAppliedMs: delayMs,
          proxyUsed: proxy.masked,
          robotsAllowed,
          message: relevance.reason,
          startedAt,
          finishedAt: new Date().toISOString(),
        };
        await appendScraperLog(params.idToken, log);
        return { discoveredLinks, log };
      }
    }

    let merged: Omit<
      ScrapedPlantCatalogItem,
      'id' | 'updatedAt' | 'vendorStoreId' | 'vendorStoreName' | 'dataOrigin'
    > = {
      sourceUrl: fetched.finalUrl,
      sourceDomain: new URL(fetched.finalUrl).hostname.toLowerCase(),
      productName: productName.slice(0, 200),
      category: inferCategory(productName, breadcrumbs),
      breadcrumbs: breadcrumbs.slice(0, 10),
      price: effectivePrice,
      currency: jsonLd.currency || 'INR',
      potOrBagSize: dom.potOrBagSize,
      availability: effectiveAvailability,
      imageUrl: jsonLd.imageUrl || dom.metaImage,
      features: dom.features.slice(0, 12),
      description: (jsonLd.description || dom.metaDesc || '').slice(0, 1500),
      benefits: dom.benefits.slice(0, 10),
      careTips: dom.careTips.slice(0, 12),
      idealSoilMix: dom.idealSoilMix,
      faqs: jsonLd.faqs.length > 0 ? jsonLd.faqs.slice(0, 12) : dom.faqs.slice(0, 12),
      extractionMethod,
      scrapedAt: new Date().toISOString(),
    };

    // Enrich unstructured sections (features, benefits, care tips, soil mix, FAQs) via Gemini if enabled
    const needsEnrichment =
      settings.useAiParser &&
      process.env.GEMINI_API_KEY &&
      (merged.features.length === 0 ||
        merged.careTips.length === 0 ||
        merged.benefits.length === 0 ||
        merged.price === null ||
        !merged.description);

    if (needsEnrichment) {
      try {
        const enriched = await enrichWithGemini(dom.cleanedBodyText, fetched.finalUrl, merged);
        if (enriched) {
          extractionMethod = 'gemini_ai';
          merged = {
            ...merged,
            ...enriched,
            extractionMethod,
          };
        }
      } catch (err) {
        console.warn('[nurseryScraper] Gemini enrichment skipped:', err);
      }
    }

    const saved = await upsertCatalogItem(params.idToken, {
      ...merged,
      vendorStoreId: vendorStore.id,
      vendorStoreName: vendorStore.name,
      dataOrigin: 'scraped',
    });
    const log: ScraperRunLog = {
      id: logId,
      vendorStoreId: vendorStore.id,
      vendorStoreName: vendorStore.name,
      url: fetched.finalUrl,
      domain: saved.sourceDomain,
      status: 'success',
      httpStatus: fetched.status,
      delayAppliedMs: delayMs,
      proxyUsed: proxy.masked,
      robotsAllowed,
      extractionMethod: saved.extractionMethod,
      productId: saved.id,
      productName: saved.productName,
      message: `Saved to ${vendorStore.name}: "${saved.productName}" (${saved.availability}${saved.price !== null ? ` · ${saved.currency} ${saved.price}` : ''}).`,
      startedAt,
      finishedAt: new Date().toISOString(),
    };
    await appendScraperLog(params.idToken, log);

    return { item: saved, discoveredLinks, log };
  } catch (err) {
    if (err instanceof CatalogAuthError || err instanceof CatalogQuotaError) {
      throw err;
    }
    const message = err instanceof Error ? err.message : 'Unable to scrape URL.';
    const log: ScraperRunLog = {
      id: logId,
      vendorStoreId: params.vendorStoreId,
      url: params.url.trim().slice(0, 500),
      domain,
      status: 'error',
      delayAppliedMs: 0,
      proxyUsed: 'none',
      robotsAllowed: true,
      message,
      startedAt,
      finishedAt: new Date().toISOString(),
    };
    await appendScraperLog(params.idToken, log).catch(() => {});
    return { log };
  }
}

export async function crawlVendorWebsite(params: {
  idToken: string;
  seedUrl: string;
  vendorStoreId?: string;
  maxPages?: number;
  fetchAll?: boolean;
  sitemapOnly?: boolean;
  startOffset?: number;
  batchSize?: number;
  overrideMinDelayMs?: number;
  overrideMaxDelayMs?: number;
  onProgress?: (event: {
    current: number;
    total: number;
    status: string;
    message: string;
  }) => void;
}): Promise<{
  vendorStoreId: string;
  vendorStoreName: string;
  seedUrl: string;
  visitedCount: number;
  savedCount: number;
  savedItems: ScrapedPlantCatalogItem[];
  skippedIrrelevantCount: number;
  blockedCount: number;
  errorCount: number;
  spaDetected: boolean;
  sitemapProductCount: number;
  logs: ScraperRunLog[];
}> {
  const validatedSeed = await validateSafePublicUrl(params.seedUrl);
  const vendorStore = await ensureVendorStoreForUrl(
    params.idToken,
    validatedSeed.toString(),
    params.vendorStoreId
  );
  const seedDomain = validatedSeed.hostname.toLowerCase();
  const settings = await getScraperSettings(params.idToken);
  const maxPages = params.fetchAll
    ? 50000
    : Math.max(
        1,
        Math.min(50000, Math.round(params.maxPages ?? vendorStore.maxPagesPerCrawl ?? 500))
      );
  const startOffset = Math.max(0, Math.round(params.startOffset ?? 0));
  const batchSize = Math.max(1, Math.min(50, Math.round(params.batchSize ?? 50)));
  const minDelayMs = params.overrideMinDelayMs ?? settings.minDelayMs;
  const maxDelayMs = params.overrideMaxDelayMs ?? settings.maxDelayMs;

  // When full product data is requested (not sitemapOnly), check if this storefront exposes
  // a public StoreHippo JSON catalog API (like urvann.com) so we fetch price, MRP, stock,
  // features, description, botanical name, benefits, care tips (light/water/placement),
  // ideal soil mix, FAQs, image URL, and product URL cleanly in polite rate-limited batches.
  if (!params.sitemapOnly) {
    const robotsAllowed = settings.respectRobotsTxt
      ? await checkRobotsTxtAllowed(validatedSeed, (await pickNextProxy(params.idToken)).url)
      : true;
    if (robotsAllowed) {
      const initProxy = await pickNextProxy(params.idToken);
      let session = await initStoreHippoSession(validatedSeed, initProxy.url);
      if (session) {
        params.onProgress?.({
          current: 0,
          total: maxPages,
          status: 'discover',
          message: `Connected to ${vendorStore.name} public storefront catalog API — fetching full product details politely (${minDelayMs}–${maxDelayMs} ms delay per batch of ${batchSize}).`,
        });

        let offset = startOffset;
        let apiTotal = 0;
        let savedCount = 0;
        let errorCount = 0;
        let batchIdx = 0;
        let consecutiveErrors = 0;
        const sampleItems: ScrapedPlantCatalogItem[] = [];
        const logs: ScraperRunLog[] = [];
        let targetCount = maxPages;

        while (savedCount < targetCount) {
          const remaining = targetCount - savedCount;
          const reqLimit = Math.min(batchSize, remaining);
          const proxy = await pickNextProxy(params.idToken);

          // Polite randomized delay before every batch after the first probe
          if (batchIdx > 0) {
            const delayMs = computeRandomDelayMs(minDelayMs, maxDelayMs);
            await sleep(delayMs);
          }

          let batchRes: Awaited<ReturnType<typeof fetchStoreHippoProductsBatch>>;
          try {
            batchRes = await fetchStoreHippoProductsBatch(
              session,
              { start: offset, limit: reqLimit },
              proxy.url
            );
          } catch (err) {
            consecutiveErrors++;
            errorCount++;
            params.onProgress?.({
              current: savedCount,
              total: apiTotal || targetCount,
              status: 'error',
              message: `Batch at offset ${offset} failed (${err instanceof Error ? err.message : 'network error'}). Backing off…`,
            });
            if (consecutiveErrors >= 5) break;
            await sleep(computeRandomDelayMs(Math.max(4000, minDelayMs), Math.max(8000, maxDelayMs)));
            continue;
          }

          // Refresh session once if expired (401/403/503) or back off on rate limit (429)
          if (batchRes.status === 429) {
            consecutiveErrors++;
            errorCount++;
            const backoff = Math.min(60000, 10000 * consecutiveErrors);
            params.onProgress?.({
              current: savedCount,
              total: apiTotal || targetCount,
              status: 'error',
              message: `Rate limited (HTTP 429) at offset ${offset}. Waiting ${Math.round(backoff / 1000)}s politely…`,
            });
            if (consecutiveErrors >= 5) break;
            await sleep(backoff);
            continue;
          }

          if (batchRes.status === 401 || batchRes.status === 403 || batchRes.status === 503) {
            consecutiveErrors++;
            const refreshed = await initStoreHippoSession(validatedSeed, proxy.url);
            if (refreshed) {
              session = refreshed;
              await sleep(computeRandomDelayMs(minDelayMs, maxDelayMs));
              if (consecutiveErrors < 5) continue;
            }
            errorCount++;
            break;
          }

          consecutiveErrors = 0;
          batchIdx++;
          if (batchRes.total > 0) {
            apiTotal = batchRes.total;
            const availableFromOffset = Math.max(0, apiTotal - startOffset);
            targetCount = params.fetchAll
              ? availableFromOffset
              : Math.min(maxPages, availableFromOffset);
          }

          if (batchRes.data.length === 0) break;

          const now = new Date().toISOString();
          const mappedBatch = batchRes.data
            .map((raw) => mapStoreHippoProductToItem(raw, batchRes.fileBaseUrl, session!, now))
            .filter((x): x is NonNullable<typeof x> => x !== null);

          if (mappedBatch.length > 0) {
            const upserted = await bulkUpsertCatalogItems(params.idToken, vendorStore.id, mappedBatch);
            savedCount += upserted.savedCount;
            for (const s of upserted.sampleItems) {
              if (sampleItems.length < 25) sampleItems.push(s);
            }
            if (logs.length < 80) {
              logs.push({
                id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
                vendorStoreId: vendorStore.id,
                vendorStoreName: vendorStore.name,
                url: `${session.origin}/api/1.1/entity/ms.products?start=${offset}&limit=${reqLimit}`,
                domain: session.domain,
                status: 'success',
                httpStatus: batchRes.status,
                delayAppliedMs: batchIdx === 1 ? 0 : minDelayMs,
                proxyUsed: proxy.masked,
                robotsAllowed: true,
                extractionMethod: 'storefront_api',
                message: `Saved batch offset ${offset} (${upserted.savedCount} rich products — priced: ${mappedBatch.filter((m) => m.price !== null).length}, with care tips: ${mappedBatch.filter((m) => m.careTips.length > 0).length}).`,
                startedAt: now,
                finishedAt: new Date().toISOString(),
              });
            }
          }

          offset += batchRes.data.length;
          params.onProgress?.({
            current: savedCount,
            total: targetCount || apiTotal || savedCount,
            status: 'storefront_api',
            message: `Saved ${savedCount.toLocaleString('en-IN')} / ${(targetCount || apiTotal).toLocaleString('en-IN')} full products (offset ${offset.toLocaleString('en-IN')})`,
          });

          if (apiTotal > 0 && offset >= apiTotal) break;
        }

        const summaryLog = buildSitemapSummaryLog({
          vendorStoreId: vendorStore.id,
          vendorStoreName: vendorStore.name,
          seedUrl: validatedSeed.toString(),
          domain: seedDomain,
          savedCount,
          sitemapTotal: apiTotal || savedCount,
          reason: 'storefront_api',
        });
        await appendScraperLog(params.idToken, summaryLog);
        logs.unshift(summaryLog);

        return {
          vendorStoreId: vendorStore.id,
          vendorStoreName: vendorStore.name,
          seedUrl: validatedSeed.toString(),
          visitedCount: batchIdx,
          savedCount,
          savedItems: sampleItems.slice(0, 25),
          skippedIrrelevantCount: 0,
          blockedCount: 0,
          errorCount,
          spaDetected: false,
          sitemapProductCount: apiTotal || savedCount,
          logs: logs.slice(0, 80),
        };
      }
    }
  }

  const sitemapLimit = params.fetchAll ? 50000 : Math.min(50000, Math.max(maxPages * 2, 100));

  const visited = new Set<string>();
  const queued = new Set<string>();
  const queue: string[] = [];

  const enqueue = (rawUrl: string) => {
    try {
      const normalized = new URL(rawUrl);
      normalized.hash = '';
      const key = normalized.toString();
      if (!visited.has(key) && !queued.has(key) && isCandidateCrawlUrl(normalized, validatedSeed)) {
        queued.add(key);
        queue.push(key);
      }
    } catch {
      // ignore invalid
    }
  };

  // Discover product URLs from /sitemap.xml (including recursive <sitemapindex>) & robots.txt Sitemap:
  const sitemapProxy = await pickNextProxy(params.idToken);
  const sitemapEntries = await fetchSitemapProductEntries(
    validatedSeed,
    sitemapProxy.url,
    sitemapLimit,
    (msg) => params.onProgress?.({ current: 0, total: maxPages, status: 'discover', message: msg })
  );

  for (const entry of sitemapEntries) {
    enqueue(entry.loc);
  }

  // Only put the homepage/seed URL first if no sitemap products were found
  if (sitemapEntries.length === 0) {
    enqueue(validatedSeed.toString());
  }

  const savedItems: ScrapedPlantCatalogItem[] = [];
  let savedCount = 0;
  const logs: ScraperRunLog[] = [];
  let skippedIrrelevantCount = 0;
  let blockedCount = 0;
  let errorCount = 0;
  let spaDetected = false;

  const chooseProductSitemapEntries = (entries: SitemapProductEntry[], limit: number) => {
    const productOnly = entries.filter((e) => {
      try {
        return PRODUCT_URL_HINT_PATTERN.test(new URL(e.loc).pathname);
      } catch {
        return false;
      }
    });
    const source = productOnly.length > 0 ? productOnly : entries;
    return source.slice(0, limit);
  };

  // Fast path: if caller asked for sitemap-only, bulk-save discovered product entries in one atomic write
  if (params.sitemapOnly && sitemapEntries.length > 0) {
    const chosen = chooseProductSitemapEntries(sitemapEntries, maxPages);
    const now = new Date().toISOString();
    const stubs = chosen.map((entry) => buildSitemapStubEntry(entry, vendorStore, seedDomain, now));
    params.onProgress?.({
      current: 0,
      total: chosen.length,
      status: 'sitemap_index',
      message: `Saving ${chosen.length.toLocaleString('en-IN')} product(s) to ${vendorStore.name} in one batch…`,
    });
    const batch = await bulkUpsertCatalogItems(params.idToken, vendorStore.id, stubs);
    const summaryLog = buildSitemapSummaryLog({
      vendorStoreId: vendorStore.id,
      vendorStoreName: vendorStore.name,
      seedUrl: validatedSeed.toString(),
      domain: seedDomain,
      savedCount: batch.savedCount,
      sitemapTotal: sitemapEntries.length,
      reason: 'sitemap_only',
    });
    await appendScraperLog(params.idToken, summaryLog);
    params.onProgress?.({
      current: batch.savedCount,
      total: chosen.length,
      status: 'sitemap_index',
      message: `Saved ${batch.savedCount.toLocaleString('en-IN')} product(s) into ${vendorStore.name}.`,
    });

    return {
      vendorStoreId: vendorStore.id,
      vendorStoreName: vendorStore.name,
      seedUrl: validatedSeed.toString(),
      visitedCount: chosen.length,
      savedCount: batch.savedCount,
      savedItems: batch.sampleItems.slice(0, 25),
      skippedIrrelevantCount: 0,
      blockedCount: 0,
      errorCount: 0,
      spaDetected: false,
      sitemapProductCount: sitemapEntries.length,
      logs: [summaryLog],
    };
  }

  while (queue.length > 0 && visited.size < maxPages) {
    queue.sort((a, b) => scoreCandidatePriority(new URL(b)) - scoreCandidatePriority(new URL(a)));
    const nextUrl = queue.shift()!;
    if (visited.has(nextUrl)) continue;
    visited.add(nextUrl);

    const res = await scrapeNurseryUrl({
      idToken: params.idToken,
      url: nextUrl,
      vendorStoreId: vendorStore.id,
      onlyRelevantProducts: true,
      overrideMinDelayMs: params.overrideMinDelayMs,
      overrideMaxDelayMs: params.overrideMaxDelayMs,
    });

    if (logs.length < 80) logs.push(res.log);

    // Switch immediately on page 1 when a JS-only SPA shell is detected and bulk-import all sitemap products
    if (res.spaShell && sitemapEntries.length > 0) {
      spaDetected = true;
      const chosen = chooseProductSitemapEntries(sitemapEntries, maxPages);
      params.onProgress?.({
        current: visited.size,
        total: chosen.length,
        status: 'spa_detected',
        message: `Detected client-side JS storefront. Bulk-importing ${chosen.length.toLocaleString('en-IN')} product(s) from public product sitemap…`,
      });
      const now = new Date().toISOString();
      const alreadySavedUrls = new Set(savedItems.map((i) => i.sourceUrl.toLowerCase()));
      const remainingEntries = chosen.filter((e) => !alreadySavedUrls.has(e.loc.toLowerCase()));
      const stubs = remainingEntries.map((entry) =>
        buildSitemapStubEntry(entry, vendorStore, seedDomain, now)
      );
      const batch = await bulkUpsertCatalogItems(params.idToken, vendorStore.id, stubs);
      savedCount += batch.savedCount;
      for (const sample of batch.sampleItems) {
        if (savedItems.length < 25) savedItems.push(sample);
      }
      const summaryLog = buildSitemapSummaryLog({
        vendorStoreId: vendorStore.id,
        vendorStoreName: vendorStore.name,
        seedUrl: validatedSeed.toString(),
        domain: seedDomain,
        savedCount,
        sitemapTotal: sitemapEntries.length,
        reason: 'spa_detected',
      });
      await appendScraperLog(params.idToken, summaryLog);
      logs.unshift(summaryLog);
      return {
        vendorStoreId: vendorStore.id,
        vendorStoreName: vendorStore.name,
        seedUrl: validatedSeed.toString(),
        visitedCount: Math.max(visited.size, chosen.length),
        savedCount,
        savedItems: savedItems.slice(0, 25),
        skippedIrrelevantCount,
        blockedCount,
        errorCount,
        spaDetected: true,
        sitemapProductCount: sitemapEntries.length,
        logs: logs.slice(0, 80),
      };
    }

    if (res.item) {
      savedCount++;
      if (savedItems.length < 25) savedItems.push(res.item);
    } else if (res.log.status === 'skipped_irrelevant') {
      skippedIrrelevantCount++;
    } else if (res.log.status === 'blocked_robots') {
      blockedCount++;
    } else if (res.log.status === 'error') {
      errorCount++;
    }

    params.onProgress?.({
      current: visited.size,
      total: maxPages,
      status: res.log.status,
      message: res.item
        ? `Saved (${res.item.productName}) — ${res.log.delayAppliedMs}ms`
        : `${res.log.status}: ${res.log.url}`,
    });

    if (res.discoveredLinks && res.discoveredLinks.length > 0) {
      for (const link of res.discoveredLinks.slice(0, 250)) {
        enqueue(link);
      }
    }
  }

  await touchVendorStoreSynced(params.idToken, vendorStore.id);

  return {
    vendorStoreId: vendorStore.id,
    vendorStoreName: vendorStore.name,
    seedUrl: validatedSeed.toString(),
    visitedCount: visited.size,
    savedCount,
    savedItems: savedItems.slice(0, 25),
    skippedIrrelevantCount,
    blockedCount,
    errorCount,
    spaDetected,
    sitemapProductCount: sitemapEntries.length,
    logs: logs.slice(0, 80),
  };
}
