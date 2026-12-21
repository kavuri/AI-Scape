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
  proxyUrl: string | null
): Promise<{ html: string; status: number; finalUrl: string }> {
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
            Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
            'Accept-Language': 'en-IN,en;q=0.9',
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
      if (rawBuf.length > MAX_RESPONSE_BYTES) {
        throw new Error('Response exceeded maximum allowed size (2 MB).');
      }

      if (!contentType.includes('text/') && !contentType.includes('html') && !contentType.includes('xml')) {
        // Still allow plain empty content-type only when HTTP 200 looks like HTML
        const peek = rawBuf.subarray(0, 128).toString('utf8').toLowerCase();
        if (!peek.includes('<html') && !peek.includes('<!doctype')) {
          throw new Error(`Unsupported content type: ${contentType || 'unknown'}`);
        }
      }

      return {
        html: rawBuf.toString('utf8'),
        status: res.status,
        finalUrl: currentUrl.toString(),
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

  $('h2, h3, h4, strong').each((_, el) => {
    const heading = $(el).text().replace(/\s+/g, ' ').trim();
    const lower = heading.toLowerCase();

    if (lower === 'features' || lower.includes('key features')) {
      const nextList = $(el).nextAll('ul, ol').first();
      nextList.find('li').each((__, li) => {
        const txt = $(li).text().replace(/\s+/g, ' ').trim();
        if (txt && txt.length <= 140 && !features.includes(txt)) features.push(txt);
      });
    }

    if (lower.includes('ideal soil mix')) {
      const nextText = $(el).parent().text().replace(/\s+/g, ' ').trim() || $(el).next('p').text().trim();
      if (nextText && nextText.length <= 360) {
        idealSoilMix = nextText.replace(/^ideal soil mix\s*:?\s*/i, '').trim();
      }
    }

    const careKeywords = ['watering', 'light', 'placement', 'fertilization', 'pruning', 'pest control'];
    for (const kw of careKeywords) {
      if (lower.startsWith(kw) && heading.length <= 32) {
        const guidance =
          $(el).next('p').text().replace(/\s+/g, ' ').trim() ||
          $(el).parent().text().replace(heading, '').replace(/^[:\s-]+/, '').trim();
        if (guidance && guidance.length <= 350 && !careTips.some((c) => c.topic.toLowerCase() === kw)) {
          careTips.push({
            topic: kw.charAt(0).toUpperCase() + kw.slice(1),
            guidance,
          });
        }
      }
    }

    const benefitKeywords = ['ornamental', 'attract pollinators', 'low maintenance', 'pest repellant', 'pest repellent'];
    for (const kw of benefitKeywords) {
      if (lower.startsWith(kw) && heading.length <= 32) {
        const detail =
          $(el).next('p').text().replace(/\s+/g, ' ').trim() ||
          $(el).parent().text().replace(heading, '').replace(/^[:\s-]+/, '').trim();
        if (detail && detail.length <= 350 && !benefits.some((b) => b.title.toLowerCase() === kw)) {
          benefits.push({
            title: heading.replace(/[:\s]+$/, ''),
            detail,
          });
        }
      }
    }

    if (heading.endsWith('?') && heading.length >= 12 && heading.length <= 180) {
      const answer = $(el).next('p, div').text().replace(/\s+/g, ' ').trim();
      if (answer && answer.length <= 450 && !faqs.some((f) => f.question === heading)) {
        faqs.push({ question: heading, answer });
      }
    }
  });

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

async function fetchSitemapProductCandidates(
  seedUrl: URL,
  proxyUrl: string | null,
  limit: number
): Promise<string[]> {
  try {
    const sitemapUrl = new URL('/sitemap.xml', seedUrl.origin);
    const fetched = await fetchWithSafeRedirects(sitemapUrl, proxyUrl);
    if (fetched.status >= 400) return [];
    const $ = cheerio.load(fetched.html, { xmlMode: true });
    const urls: string[] = [];

    $('url > loc').each((_, el) => {
      const raw = $(el).text().trim();
      if (!raw) return;
      try {
        const u = new URL(raw);
        if (isCandidateCrawlUrl(u, seedUrl)) {
          urls.push(u.toString());
        }
      } catch {
        // Ignore invalid loc
      }
    });

    return urls
      .sort((a, b) => scoreCandidatePriority(new URL(b)) - scoreCandidatePriority(new URL(a)))
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function scrapeNurseryUrl(params: {
  url: string;
  vendorStoreId?: string;
  onlyRelevantProducts?: boolean;
  overrideMinDelayMs?: number;
  overrideMaxDelayMs?: number;
  skipDelay?: boolean;
}): Promise<{ item?: ScrapedPlantCatalogItem; discoveredLinks?: string[]; log: ScraperRunLog }> {
  const startedAt = new Date().toISOString();
  const logId = `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const settings = getScraperSettings();
  let domain = 'invalid';

  try {
    const validatedUrl = await validateSafePublicUrl(params.url);
    domain = validatedUrl.hostname.toLowerCase();
    const vendorStore = ensureVendorStoreForUrl(validatedUrl.toString(), params.vendorStoreId);

    const proxy = pickNextProxy();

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
        appendScraperLog(log);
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
      appendScraperLog(log);
      return { log };
    }

    const $ = cheerio.load(fetched.html);
    const discoveredLinks = extractInternalLinks($, fetched.finalUrl, validatedUrl);
    $('script:not([type="application/ld+json"]), style, noscript, svg').remove();

    const jsonLd = parseJsonLd($, fetched.finalUrl);
    const dom = parseDomSections($, fetched.finalUrl);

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
        appendScraperLog(log);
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

    const saved = upsertCatalogItem({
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
    appendScraperLog(log);

    return { item: saved, discoveredLinks, log };
  } catch (err) {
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
    appendScraperLog(log);
    return { log };
  }
}

export async function crawlVendorWebsite(params: {
  seedUrl: string;
  vendorStoreId?: string;
  maxPages?: number;
  overrideMinDelayMs?: number;
  overrideMaxDelayMs?: number;
}): Promise<{
  vendorStoreId: string;
  vendorStoreName: string;
  seedUrl: string;
  visitedCount: number;
  savedItems: ScrapedPlantCatalogItem[];
  skippedIrrelevantCount: number;
  blockedCount: number;
  errorCount: number;
  logs: ScraperRunLog[];
}> {
  const validatedSeed = await validateSafePublicUrl(params.seedUrl);
  const vendorStore = ensureVendorStoreForUrl(validatedSeed.toString(), params.vendorStoreId);
  const maxPages = Math.max(1, Math.min(50, Math.round(params.maxPages ?? vendorStore.maxPagesPerCrawl ?? 6)));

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

  // Start with the seed URL, then supplement from sitemap.xml (prioritizing product paths)
  enqueue(validatedSeed.toString());
  const sitemapProxy = pickNextProxy();
  const sitemapLinks = await fetchSitemapProductCandidates(validatedSeed, sitemapProxy.url, maxPages * 3);
  for (const link of sitemapLinks) {
    enqueue(link);
  }

  const savedItems: ScrapedPlantCatalogItem[] = [];
  const logs: ScraperRunLog[] = [];
  let skippedIrrelevantCount = 0;
  let blockedCount = 0;
  let errorCount = 0;

  while (queue.length > 0 && visited.size < maxPages) {
    // Re-prioritize product-like URLs before popping next page
    queue.sort((a, b) => scoreCandidatePriority(new URL(b)) - scoreCandidatePriority(new URL(a)));
    const nextUrl = queue.shift()!;
    if (visited.has(nextUrl)) continue;
    visited.add(nextUrl);

    const res = await scrapeNurseryUrl({
      url: nextUrl,
      vendorStoreId: vendorStore.id,
      onlyRelevantProducts: true,
      overrideMinDelayMs: params.overrideMinDelayMs,
      overrideMaxDelayMs: params.overrideMaxDelayMs,
    });

    logs.push(res.log);
    if (res.item) {
      savedItems.push(res.item);
    } else if (res.log.status === 'skipped_irrelevant') {
      skippedIrrelevantCount++;
    } else if (res.log.status === 'blocked_robots') {
      blockedCount++;
    } else if (res.log.status === 'error') {
      errorCount++;
    }

    if (res.discoveredLinks && res.discoveredLinks.length > 0) {
      for (const link of res.discoveredLinks.slice(0, 30)) {
        enqueue(link);
      }
    }
  }

  touchVendorStoreSynced(vendorStore.id);

  return {
    vendorStoreId: vendorStore.id,
    vendorStoreName: vendorStore.name,
    seedUrl: validatedSeed.toString(),
    visitedCount: visited.size,
    savedItems,
    skippedIrrelevantCount,
    blockedCount,
    errorCount,
    logs,
  };
}
