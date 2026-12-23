import crypto from 'node:crypto';
import type {
  CatalogAvailabilityStatus,
  CatalogBenefit,
  CatalogCareTip,
  CatalogFaq,
  CatalogItemCategory,
  ScrapedPlantCatalogItem,
  ScraperRunLog,
  ScraperSettings,
  TechWorkspaceResponse,
  VendorDataSourceType,
  VendorStore,
  VendorStoreWithStats,
} from '@/lib/types';
import firebaseConfig from '../../firebase-applet-config.json';
import { syncVendorItemsToSql } from '@/src/db/plantSpeciesService.ts';

const PROJECT_ID = firebaseConfig.projectId;
const DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';
const DB_ROOT = `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/${DB_ROOT}`;
const FIRESTORE_DB_API = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}`;

export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${PROJECT_ID}/firestore/databases/${DATABASE_ID}/data?openUpgradeDialog=true`;

const VALID_ITEM_CATEGORIES: ReadonlyArray<CatalogItemCategory> = [
  'plant',
  'pot',
  'soil_mix',
  'compost',
  'fertilizer',
  'seed',
  'tool',
  'decor',
  'other',
];

const VALID_AVAILABILITIES: ReadonlyArray<CatalogAvailabilityStatus> = [
  'In Stock',
  'Low Stock',
  'Out of Stock',
  'Pre-Order',
  'Unknown',
];

const VALID_DATA_ORIGINS: ReadonlyArray<VendorDataSourceType> = [
  'scraped',
  'vendor_direct',
  'manual',
];

const VALID_LOG_STATUSES = ['success', 'blocked_robots', 'skipped_irrelevant', 'error'] as const;

const VALID_EXTRACTION_METHODS: ReadonlyArray<ScrapedPlantCatalogItem['extractionMethod']> = [
  'json_ld',
  'dom_structured',
  'gemini_ai',
  'seed',
  'vendor_feed',
  'sitemap_index',
  'storefront_api',
];

const DEFAULT_SETTINGS: ScraperSettings = {
  minDelayMs: 2500,
  maxDelayMs: 6000,
  respectRobotsTxt: true,
  useAiParser: true,
  proxyRotationMode: 'round_robin',
  proxyUrls: [],
};

export class CatalogAuthError extends Error {
  public readonly status: number;
  public readonly code: 'FIREBASE_AUTH_REQUIRED' | 'PERMISSION_DENIED';
  constructor(message: string, code: 'FIREBASE_AUTH_REQUIRED' | 'PERMISSION_DENIED' = 'FIREBASE_AUTH_REQUIRED', status = 401) {
    super(message);
    this.name = 'CatalogAuthError';
    this.code = code;
    this.status = status;
  }
}

export class CatalogQuotaError extends Error {
  public readonly status = 429;
  public readonly code = 'QUOTA_EXCEEDED';
  public readonly upgradeUrl = FIRESTORE_UPGRADE_URL;
  constructor(message: string) {
    super(message);
    this.name = 'CatalogQuotaError';
  }
}

export function extractFirebaseBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token || token.length < 40) return null;
  return token;
}

export function requireFirebaseIdToken(req: Request): string {
  const token = extractFirebaseBearerToken(req);
  if (!token) {
    throw new CatalogAuthError(
      'Please connect your Google account in the Tech Console to read and save catalog data in Firestore.',
      'FIREBASE_AUTH_REQUIRED',
      401
    );
  }
  return token;
}

export function getCatalogDbPath(): string {
  return `firestore://${PROJECT_ID}/${DATABASE_ID}`;
}

// ---------------------------------------------------------------------------
// Firestore v1 REST Value Codec
// ---------------------------------------------------------------------------
type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((entry) => toFirestoreValue(entry)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v === undefined) continue;
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function fromFirestoreValue(fv: FirestoreValue | undefined): unknown {
  if (!fv) return undefined;
  if ('nullValue' in fv) return null;
  if ('booleanValue' in fv) return fv.booleanValue;
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('timestampValue' in fv) return fv.timestampValue;
  if ('stringValue' in fv) return fv.stringValue;
  if ('arrayValue' in fv) {
    return (fv.arrayValue?.values || []).map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in fv) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fv.mapValue?.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function docToObject<T>(doc: FirestoreDocument): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

function docIdFromName(name: string): string {
  const parts = name.split('/');
  return parts[parts.length - 1] || '';
}

function sanitizeDocId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${crypto.randomBytes(4).toString('hex')}`;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

function normalizeDomain(rawDomain: string): string {
  return rawDomain.trim().toLowerCase().replace(/^www\./, '');
}

function storeIdFromDomain(domain: string): string {
  const clean = normalizeDomain(domain)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `store_${clean || 'vendor'}`;
}

function displayNameFromDomain(domain: string): string {
  const base = normalizeDomain(domain).split('.')[0] || 'Vendor Store';
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function isQuotaErrorText(text: string): boolean {
  const lower = text.toLowerCase();
  return lower.includes('quota exceeded') || lower.includes('resource_exhausted');
}

async function firestoreFetch<T>(
  idToken: string,
  url: string,
  init?: RequestInit & { allowNotFound?: boolean }
): Promise<T | null> {
  if (!idToken) {
    throw new CatalogAuthError(
      'Please connect your Google account in the Tech Console to access Firestore.'
    );
  }

  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    cache: 'no-store',
  });

  if (res.status === 404 && init?.allowNotFound) {
    return null;
  }

  if (!res.ok) {
    const rawText = await res.text().catch(() => '');
    let errMsg = `Firestore request failed (${res.status}).`;
    try {
      const parsed = JSON.parse(rawText) as { error?: { message?: string; status?: string } };
      if (parsed?.error?.message) errMsg = parsed.error.message;
    } catch {
      if (rawText) errMsg = rawText.slice(0, 300);
    }

    if (res.status === 429 || isQuotaErrorText(errMsg) || isQuotaErrorText(rawText)) {
      throw new CatalogQuotaError(
        `Firestore daily free-tier quota exceeded. Quota resets at midnight Pacific, or upgrade your database at ${FIRESTORE_UPGRADE_URL}`
      );
    }

    if (res.status === 401) {
      throw new CatalogAuthError(
        'Your Google session expired. Please reconnect your Google account.',
        'FIREBASE_AUTH_REQUIRED',
        401
      );
    }

    if (res.status === 403 || errMsg.toLowerCase().includes('insufficient permissions')) {
      throw new CatalogAuthError(
        'Access denied by Firestore security rules. Sign in with the verified owner Google account (sateesh.kavuri@gmail.com).',
        'PERMISSION_DENIED',
        403
      );
    }

    throw new Error(errMsg);
  }

  if (res.status === 204) return null;
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Schema-Synchronized Payload Sanitizers (matching firestore.rules verbatim)
// ---------------------------------------------------------------------------
function sanitizeVendorStorePayload(store: Omit<VendorStore, 'createdAt' | 'updatedAt'>): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: sanitizeDocId(store.id, 'store'),
    name: clampStr(store.name, 120, 'Vendor Store'),
    domain: clampStr(store.domain, 160, 'example.com'),
    websiteUrl: clampStr(store.websiteUrl, 400, 'https://example.com'),
    dataSourceType: VALID_DATA_ORIGINS.includes(store.dataSourceType) ? store.dataSourceType : 'scraped',
    isActive: Boolean(store.isActive),
    isPreferred: Boolean(store.isPreferred),
    crawlEnabled: Boolean(store.crawlEnabled),
    maxPagesPerCrawl: Math.max(1, Math.min(50000, Math.round(store.maxPagesPerCrawl || 500))),
  };
  if (store.city !== undefined) payload.city = store.city ? clampStr(store.city, 120) : null;
  if (store.contactEmail !== undefined) payload.contactEmail = store.contactEmail ? clampStr(store.contactEmail, 160) : null;
  if (store.contactPhone !== undefined) payload.contactPhone = store.contactPhone ? clampStr(store.contactPhone, 40) : null;
  if (store.paymentTerms !== undefined) payload.paymentTerms = store.paymentTerms ? clampStr(store.paymentTerms, 160) : null;
  if (store.deliverySlaDays !== undefined) {
    payload.deliverySlaDays =
      store.deliverySlaDays === null
        ? null
        : Math.max(0, Math.min(60, Math.round(Number(store.deliverySlaDays) || 0)));
  }
  if (store.linkedContractId !== undefined) {
    payload.linkedContractId = store.linkedContractId ? clampStr(store.linkedContractId, 128) : null;
  }
  if (store.directFeedEndpoint !== undefined) {
    payload.directFeedEndpoint = store.directFeedEndpoint ? clampStr(store.directFeedEndpoint, 400) : null;
  }
  if (store.notes !== undefined) payload.notes = store.notes ? clampStr(store.notes, 1000) : null;
  if (store.lastSyncedAt !== undefined) {
    payload.lastSyncedAt = store.lastSyncedAt ? clampStr(store.lastSyncedAt, 40) : null;
  }
  return payload;
}

function sanitizeCatalogItemPayload(
  item: Omit<ScrapedPlantCatalogItem, 'updatedAt'>
): Record<string, unknown> {
  const safePrice =
    item.price === null || item.price === undefined || !Number.isFinite(Number(item.price))
      ? null
      : Math.max(0, Math.min(10000000, Number(item.price)));
  const safeMrp =
    item.mrp === null || item.mrp === undefined || !Number.isFinite(Number(item.mrp))
      ? null
      : Math.max(0, Math.min(10000000, Number(item.mrp)));

  const breadcrumbs = Array.isArray(item.breadcrumbs)
    ? item.breadcrumbs
        .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
        .slice(0, 30)
        .map((b) => b.trim().slice(0, 120))
    : [];

  const features = Array.isArray(item.features)
    ? item.features
        .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
        .slice(0, 40)
        .map((f) => f.trim().slice(0, 200))
    : [];

  const benefits: CatalogBenefit[] = Array.isArray(item.benefits)
    ? item.benefits
        .filter((b): b is CatalogBenefit => Boolean(b && typeof b.title === 'string' && typeof b.detail === 'string'))
        .slice(0, 25)
        .map((b) => ({
          title: b.title.trim().slice(0, 100),
          detail: b.detail.trim().slice(0, 600),
        }))
    : [];

  const careTips: CatalogCareTip[] = Array.isArray(item.careTips)
    ? item.careTips
        .filter((c): c is CatalogCareTip => Boolean(c && typeof c.topic === 'string' && typeof c.guidance === 'string'))
        .slice(0, 25)
        .map((c) => ({
          topic: c.topic.trim().slice(0, 80),
          guidance: c.guidance.trim().slice(0, 650),
        }))
    : [];

  const faqs: CatalogFaq[] = Array.isArray(item.faqs)
    ? item.faqs
        .filter((f): f is CatalogFaq => Boolean(f && typeof f.question === 'string' && typeof f.answer === 'string'))
        .slice(0, 25)
        .map((f) => ({
          question: f.question.trim().slice(0, 240),
          answer: f.answer.trim().slice(0, 700),
        }))
    : [];

  const sourceUrl = clampStr(item.sourceUrl, 1000, 'https://example.com');
  const payload: Record<string, unknown> = {
    id: sanitizeDocId(item.id, 'cat'),
    vendorStoreId: sanitizeDocId(item.vendorStoreId, 'store'),
    vendorStoreName: clampStr(item.vendorStoreName, 120, 'Vendor Store'),
    dataOrigin: VALID_DATA_ORIGINS.includes(item.dataOrigin) ? item.dataOrigin : 'scraped',
    sourceUrl: sourceUrl.length >= 8 ? sourceUrl : 'https://example.com',
    sourceDomain: clampStr(item.sourceDomain, 160, 'example.com'),
    productName: clampStr(item.productName, 300, 'Unnamed Product'),
    category: VALID_ITEM_CATEGORIES.includes(item.category) ? item.category : 'other',
    breadcrumbs,
    price: safePrice,
    mrp: safeMrp,
    currency: clampStr(item.currency, 12, 'INR').toUpperCase(),
    availability: VALID_AVAILABILITIES.includes(item.availability) ? item.availability : 'Unknown',
    features,
    description: clampStr(item.description, 8000, ''),
    benefits,
    careTips,
    faqs,
    extractionMethod: VALID_EXTRACTION_METHODS.includes(item.extractionMethod)
      ? item.extractionMethod
      : 'dom_structured',
    scrapedAt: clampStr(item.scrapedAt, 40, new Date().toISOString()),
  };

  if (item.botanicalName !== undefined) {
    payload.botanicalName = item.botanicalName ? clampStr(item.botanicalName, 200) : null;
  }
  if (item.potOrBagSize !== undefined) {
    payload.potOrBagSize = item.potOrBagSize ? clampStr(item.potOrBagSize, 120) : null;
  }
  if (item.imageUrl !== undefined) {
    payload.imageUrl = item.imageUrl ? clampStr(item.imageUrl, 1000) : null;
  }
  if (item.idealSoilMix !== undefined) {
    payload.idealSoilMix = item.idealSoilMix ? clampStr(item.idealSoilMix, 1000) : null;
  }

  return payload;
}

function sanitizeLogPayload(log: ScraperRunLog): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: sanitizeDocId(log.id, 'log'),
    url: clampStr(log.url, 1000, 'https://example.com'),
    domain: clampStr(log.domain, 160, 'example.com'),
    status: (VALID_LOG_STATUSES as readonly string[]).includes(log.status) ? log.status : 'error',
    delayAppliedMs: Math.max(0, Math.min(120000, Math.round(log.delayAppliedMs || 0))),
    proxyUsed: clampStr(log.proxyUsed, 200, 'Direct (no proxy configured)'),
    robotsAllowed: Boolean(log.robotsAllowed),
    message: clampStr(log.message, 1000, ''),
    startedAt: clampStr(log.startedAt, 40, new Date().toISOString()),
    finishedAt: clampStr(log.finishedAt, 40, new Date().toISOString()),
  };
  if (log.vendorStoreId) payload.vendorStoreId = clampStr(log.vendorStoreId, 128);
  if (log.vendorStoreName) payload.vendorStoreName = clampStr(log.vendorStoreName, 120);
  if (typeof log.httpStatus === 'number' && Number.isFinite(log.httpStatus)) {
    payload.httpStatus = Math.max(0, Math.min(599, Math.round(log.httpStatus)));
  }
  if (log.extractionMethod) payload.extractionMethod = clampStr(log.extractionMethod, 24);
  if (log.productId) payload.productId = clampStr(log.productId, 128);
  if (log.productName) payload.productName = clampStr(log.productName, 300);
  return payload;
}

// ---------------------------------------------------------------------------
// Seed Helpers (explicit user action only; <= 2 docs)
// ---------------------------------------------------------------------------
function createSeedVendorStore(): Omit<VendorStore, 'createdAt' | 'updatedAt'> {
  return {
    id: 'store_urvann_com',
    name: 'Urvann Online Nursery',
    domain: 'www.urvann.com',
    websiteUrl: 'https://www.urvann.com',
    dataSourceType: 'scraped',
    isActive: true,
    isPreferred: true,
    city: 'Delhi NCR / Pan-India',
    paymentTerms: 'Prepaid / Net 7 (TBD on direct contract)',
    deliverySlaDays: 2,
    linkedContractId: null,
    crawlEnabled: true,
    maxPagesPerCrawl: 500,
    notes:
      'Reference nursery store. Crawl full product data or switch to Vendor Direct Feed once vendor shares API/CSV pricing.',
    lastSyncedAt: new Date().toISOString(),
  };
}

function createSeedMarigoldItem(): Omit<ScrapedPlantCatalogItem, 'updatedAt'> {
  return {
    id: 'cat_marigold_genda_4in',
    vendorStoreId: 'store_urvann_com',
    vendorStoreName: 'Urvann Online Nursery',
    dataOrigin: 'scraped',
    sourceUrl: 'https://www.urvann.com/product/marigold-genda-any-colour-in-4-inch-nursery-bag',
    sourceDomain: 'www.urvann.com',
    productName: 'Marigold / Genda (Any Colour) in 4 Inch Nursery Bag',
    botanicalName: 'Tagetes (Asteraceae)',
    category: 'plant',
    breadcrumbs: ['Home', 'Plants', 'By Pot Type', 'In Nursery Bags', 'Marigold / Genda'],
    price: 49,
    mrp: 79,
    currency: 'INR',
    potOrBagSize: '4 Inch Nursery Bag',
    availability: 'In Stock',
    imageUrl: '/images/sample_courtyard_before_1796476650586.jpg',
    features: [
      'Colorful, cheerful blooms',
      'Low-maintenance',
      'Pest-repellent',
      'Attracts butterflies',
      'Ornamental plant',
    ],
    description:
      'The Marigold plant (Tagetes) is an annual flowering plant widely used in Indian gardens and pooja ceremonies.',
    benefits: [
      { title: 'Ornamental', detail: 'Vibrant shades known for cheerful, sunny blooms.' },
      { title: 'Attract Pollinators', detail: 'Attracts butterflies, bees, and beneficial insects.' },
      { title: 'Low Maintenance', detail: 'Easy to care for in tropical and subtropical climates.' },
      { title: 'Pest Repellant', detail: 'Emits a scent that naturally deters common garden pests.' },
    ],
    careTips: [
      { topic: 'Watering', guidance: 'Keep soil moist during growing season; avoid water-logging.' },
      { topic: 'Light', guidance: 'Needs bright sunlight for at least 6–7 hours a day.' },
      { topic: 'Placement', guidance: 'Outdoor plant — sunny balcony or garden area.' },
      { topic: 'Fertilization', guidance: 'Add nitrogen, phosphorus, or vermicompost every 2 weeks.' },
      { topic: 'Pruning', guidance: 'Prune regularly to encourage branching and blooms.' },
      { topic: 'Pest Control', guidance: 'Spray neem oil solution every 2 weeks.' },
    ],
    idealSoilMix: 'Garden Soil (35%) + Cocopeat (30%) + Vermicompost (30%) + Neem Khali (5%)',
    faqs: [
      {
        question: 'Can I grow Marigold indoors?',
        answer: 'No, Marigold needs strong direct sunlight and a well-ventilated outdoor environment.',
      },
      {
        question: 'How often should I water my Marigold plant?',
        answer: 'Check if the topmost layer of soil feels dry and water accordingly.',
      },
    ],
    extractionMethod: 'seed',
    scrapedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Low-level Firestore REST Query / Commit Helpers
// ---------------------------------------------------------------------------
interface RunQueryRow {
  document?: FirestoreDocument;
}

interface RunAggregationRow {
  result?: {
    aggregateFields?: Record<string, { integerValue?: string }>;
  };
}

async function runStructuredQuery(
  idToken: string,
  parentPath: string,
  structuredQuery: Record<string, unknown>
): Promise<FirestoreDocument[]> {
  const url = parentPath ? `${FIRESTORE_BASE}/${parentPath}:runQuery` : `${FIRESTORE_BASE}:runQuery`;
  const rows = await firestoreFetch<RunQueryRow[]>(idToken, url, {
    method: 'POST',
    body: JSON.stringify({ structuredQuery }),
  });
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => r.document).filter((d): d is FirestoreDocument => Boolean(d));
}

async function countSubcollectionDocs(
  idToken: string,
  parentPath: string,
  collectionId: string,
  filters: Array<Record<string, unknown>>
): Promise<number> {
  const where =
    filters.length === 1
      ? filters[0]
      : {
          compositeFilter: {
            op: 'AND',
            filters,
          },
        };

  try {
    const rows = await firestoreFetch<RunAggregationRow[]>(
      idToken,
      `${FIRESTORE_BASE}/${parentPath}:runAggregationQuery`,
      {
        method: 'POST',
        body: JSON.stringify({
          structuredAggregationQuery: {
            structuredQuery: {
              from: [{ collectionId }],
              where,
            },
            aggregations: [{ alias: 'total', count: {} }],
          },
        }),
      }
    );
    const val = rows?.[0]?.result?.aggregateFields?.total?.integerValue;
    return val ? Number(val) : 0;
  } catch (err) {
    if (err instanceof CatalogAuthError || err instanceof CatalogQuotaError) throw err;
    return 0;
  }
}

async function commitWrites(
  idToken: string,
  writes: Array<Record<string, unknown>>
): Promise<void> {
  const CHUNK_SIZE = 50;
  for (let i = 0; i < writes.length; i += CHUNK_SIZE) {
    const slice = writes.slice(i, i + CHUNK_SIZE);
    await firestoreFetch(idToken, `${FIRESTORE_BASE}:commit`, {
      method: 'POST',
      body: JSON.stringify({ writes: slice }),
    });
  }
}

async function batchGetExistingDocNames(
  idToken: string,
  docNames: string[]
): Promise<Set<string>> {
  const found = new Set<string>();
  const CHUNK_SIZE = 100;
  for (let i = 0; i < docNames.length; i += CHUNK_SIZE) {
    const slice = docNames.slice(i, i + CHUNK_SIZE);
    const rows = await firestoreFetch<Array<{ found?: FirestoreDocument; missing?: string }>>(
      idToken,
      `${FIRESTORE_BASE}:batchGet`,
      {
        method: 'POST',
        body: JSON.stringify({ documents: slice }),
      }
    );
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (r.found?.name) found.add(r.found.name);
      }
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Proxy Helpers (env proxies never stored in Firestore)
// ---------------------------------------------------------------------------
function getEnvProxyUrls(): string[] {
  const raw = process.env.SCRAPER_PROXY_URLS || '';
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.startsWith('http://') || s.startsWith('https://'));
}

export function maskProxyUrl(proxyUrl: string): string {
  try {
    const parsed = new URL(proxyUrl);
    const hasAuth = Boolean(parsed.username || parsed.password);
    const port = parsed.port ? `:${parsed.port}` : '';
    return `${parsed.protocol}//${hasAuth ? '***@' : ''}${parsed.hostname}${port}`;
  } catch {
    return 'invalid-proxy';
  }
}

// ---------------------------------------------------------------------------
// Vendor Stores API (Firestore-backed)
// ---------------------------------------------------------------------------
async function fetchRawVendorStores(idToken: string): Promise<VendorStore[]> {
  const docs = await runStructuredQuery(idToken, '', {
    from: [{ collectionId: 'vendorStores' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'isActive' },
        op: 'IN',
        value: {
          arrayValue: {
            values: [{ booleanValue: true }, { booleanValue: false }],
          },
        },
      },
    },
    limit: 200,
  });
  return docs.map((d) => docToObject<VendorStore>(d));
}

async function computeStoreStats(
  idToken: string,
  store: VendorStore
): Promise<VendorStoreWithStats> {
  const parentPath = `vendorStores/${store.id}`;
  const storeFilter = {
    fieldFilter: {
      field: { fieldPath: 'vendorStoreId' },
      op: 'EQUAL',
      value: { stringValue: store.id },
    },
  };

  const [itemCount, inStockCount, outOfStockCount, scrapedCount, directCount] = await Promise.all([
    countSubcollectionDocs(idToken, parentPath, 'items', [storeFilter]),
    countSubcollectionDocs(idToken, parentPath, 'items', [
      storeFilter,
      {
        fieldFilter: {
          field: { fieldPath: 'availability' },
          op: 'EQUAL',
          value: { stringValue: 'In Stock' },
        },
      },
    ]),
    countSubcollectionDocs(idToken, parentPath, 'items', [
      storeFilter,
      {
        fieldFilter: {
          field: { fieldPath: 'availability' },
          op: 'EQUAL',
          value: { stringValue: 'Out of Stock' },
        },
      },
    ]),
    countSubcollectionDocs(idToken, parentPath, 'items', [
      storeFilter,
      {
        fieldFilter: {
          field: { fieldPath: 'dataOrigin' },
          op: 'EQUAL',
          value: { stringValue: 'scraped' },
        },
      },
    ]),
    countSubcollectionDocs(idToken, parentPath, 'items', [
      storeFilter,
      {
        fieldFilter: {
          field: { fieldPath: 'dataOrigin' },
          op: 'EQUAL',
          value: { stringValue: 'vendor_direct' },
        },
      },
    ]),
  ]);

  return {
    ...store,
    itemCount,
    inStockCount,
    outOfStockCount,
    scrapedCount,
    directCount,
  };
}

export async function listVendorStores(idToken: string): Promise<VendorStoreWithStats[]> {
  const stores = await fetchRawVendorStores(idToken);
  const withStats = await Promise.all(stores.map((st) => computeStoreStats(idToken, st)));
  return withStats.sort((a, b) => {
    if (a.isPreferred !== b.isPreferred) return a.isPreferred ? -1 : 1;
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export async function getVendorStoreById(
  idToken: string,
  id: string
): Promise<VendorStore | null> {
  const safeId = sanitizeDocId(id, 'store');
  const doc = await firestoreFetch<FirestoreDocument>(
    idToken,
    `${FIRESTORE_BASE}/vendorStores/${safeId}`,
    { allowNotFound: true }
  );
  return doc ? docToObject<VendorStore>(doc) : null;
}

export async function ensureVendorStoreForUrl(
  idToken: string,
  rawUrl: string,
  preferredStoreId?: string
): Promise<VendorStore> {
  if (preferredStoreId) {
    const existing = await getVendorStoreById(idToken, preferredStoreId);
    if (existing) return existing;
  }

  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const norm = normalizeDomain(host);
  const stores = await fetchRawVendorStores(idToken);
  const existingByDomain = stores.find((s) => normalizeDomain(s.domain) === norm);
  if (existingByDomain) return existingByDomain;

  const baseId = storeIdFromDomain(norm);
  const id = stores.some((s) => s.id === baseId)
    ? `${baseId}_${crypto.randomBytes(2).toString('hex')}`
    : baseId;

  const now = new Date().toISOString();
  const createdBase = sanitizeVendorStorePayload({
    id,
    name: displayNameFromDomain(host),
    domain: host,
    websiteUrl: `${parsed.protocol}//${host}`,
    dataSourceType: 'scraped',
    isActive: true,
    isPreferred: false,
    crawlEnabled: true,
    maxPagesPerCrawl: 500,
    lastSyncedAt: null,
  });

  await commitWrites(idToken, [
    {
      update: {
        name: `${DB_ROOT}/vendorStores/${id}`,
        fields: toFirestoreFields(createdBase),
      },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    },
  ]);

  return {
    ...(createdBase as unknown as VendorStore),
    createdAt: now,
    updatedAt: now,
  };
}

export async function createVendorStore(
  idToken: string,
  input: {
    name: string;
    websiteUrl: string;
    dataSourceType?: VendorDataSourceType;
    isActive?: boolean;
    isPreferred?: boolean;
    city?: string;
    contactEmail?: string;
    contactPhone?: string;
    paymentTerms?: string;
    deliverySlaDays?: number;
    linkedContractId?: string | null;
    crawlEnabled?: boolean;
    maxPagesPerCrawl?: number;
    directFeedEndpoint?: string;
    notes?: string;
  }
): Promise<VendorStore> {
  const stores = await fetchRawVendorStores(idToken);
  const parsed = new URL(input.websiteUrl);
  const host = parsed.hostname.toLowerCase();
  const norm = normalizeDomain(host);

  const existing = stores.find((s) => normalizeDomain(s.domain) === norm);
  if (existing) {
    throw new Error(`A vendor store for ${host} already exists ("${existing.name}").`);
  }

  const baseId = storeIdFromDomain(norm);
  const id = stores.some((s) => s.id === baseId)
    ? `${baseId}_${crypto.randomBytes(2).toString('hex')}`
    : baseId;

  const createdBase = sanitizeVendorStorePayload({
    id,
    name: input.name,
    domain: host,
    websiteUrl: `${parsed.protocol}//${host}`,
    dataSourceType: input.dataSourceType || 'scraped',
    isActive: input.isActive ?? true,
    isPreferred: input.isPreferred ?? false,
    city: input.city,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
    paymentTerms: input.paymentTerms,
    deliverySlaDays: input.deliverySlaDays,
    linkedContractId: input.linkedContractId ?? null,
    crawlEnabled: input.crawlEnabled ?? true,
    maxPagesPerCrawl: input.maxPagesPerCrawl ?? 500,
    directFeedEndpoint: input.directFeedEndpoint,
    notes: input.notes,
    lastSyncedAt: null,
  });

  await commitWrites(idToken, [
    {
      update: {
        name: `${DB_ROOT}/vendorStores/${id}`,
        fields: toFirestoreFields(createdBase),
      },
      updateTransforms: [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    },
  ]);

  const now = new Date().toISOString();
  return {
    ...(createdBase as unknown as VendorStore),
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateVendorStore(
  idToken: string,
  id: string,
  patch: Partial<
    Pick<
      VendorStore,
      | 'name'
      | 'websiteUrl'
      | 'dataSourceType'
      | 'isActive'
      | 'isPreferred'
      | 'city'
      | 'contactEmail'
      | 'contactPhone'
      | 'paymentTerms'
      | 'deliverySlaDays'
      | 'linkedContractId'
      | 'crawlEnabled'
      | 'maxPagesPerCrawl'
      | 'directFeedEndpoint'
      | 'notes'
      | 'lastSyncedAt'
    >
  >
): Promise<VendorStore | null> {
  const prev = await getVendorStoreById(idToken, id);
  if (!prev) return null;

  let domain = prev.domain;
  let websiteUrl = prev.websiteUrl;
  if (patch.websiteUrl) {
    const parsed = new URL(patch.websiteUrl);
    domain = parsed.hostname.toLowerCase();
    websiteUrl = `${parsed.protocol}//${domain}`;
  }

  const nextName =
    typeof patch.name === 'string' && patch.name.trim()
      ? patch.name.trim().slice(0, 120)
      : prev.name;

  const updatedFields: Record<string, unknown> = {
    name: nextName,
    domain: clampStr(domain, 160),
    websiteUrl: clampStr(websiteUrl, 400),
  };
  if (patch.dataSourceType && VALID_DATA_ORIGINS.includes(patch.dataSourceType)) {
    updatedFields.dataSourceType = patch.dataSourceType;
  }
  if (typeof patch.isActive === 'boolean') updatedFields.isActive = patch.isActive;
  if (typeof patch.isPreferred === 'boolean') updatedFields.isPreferred = patch.isPreferred;
  if (patch.city !== undefined) updatedFields.city = patch.city ? clampStr(patch.city, 120) : null;
  if (patch.contactEmail !== undefined) {
    updatedFields.contactEmail = patch.contactEmail ? clampStr(patch.contactEmail, 160) : null;
  }
  if (patch.contactPhone !== undefined) {
    updatedFields.contactPhone = patch.contactPhone ? clampStr(patch.contactPhone, 40) : null;
  }
  if (patch.paymentTerms !== undefined) {
    updatedFields.paymentTerms = patch.paymentTerms ? clampStr(patch.paymentTerms, 160) : null;
  }
  if (patch.deliverySlaDays !== undefined) {
    updatedFields.deliverySlaDays = Math.max(0, Math.min(60, Math.round(patch.deliverySlaDays)));
  }
  if (patch.linkedContractId !== undefined) {
    updatedFields.linkedContractId = patch.linkedContractId ? clampStr(patch.linkedContractId, 128) : null;
  }
  if (typeof patch.crawlEnabled === 'boolean') updatedFields.crawlEnabled = patch.crawlEnabled;
  if (patch.maxPagesPerCrawl !== undefined) {
    updatedFields.maxPagesPerCrawl = Math.max(1, Math.min(50000, Math.round(patch.maxPagesPerCrawl)));
  }
  if (patch.directFeedEndpoint !== undefined) {
    updatedFields.directFeedEndpoint = patch.directFeedEndpoint
      ? clampStr(patch.directFeedEndpoint, 400)
      : null;
  }
  if (patch.notes !== undefined) updatedFields.notes = patch.notes ? clampStr(patch.notes, 1000) : null;
  if (patch.lastSyncedAt !== undefined) {
    updatedFields.lastSyncedAt = patch.lastSyncedAt ? clampStr(patch.lastSyncedAt, 40) : null;
  }

  await commitWrites(idToken, [
    {
      update: {
        name: `${DB_ROOT}/vendorStores/${prev.id}`,
        fields: toFirestoreFields(updatedFields),
      },
      updateMask: { fieldPaths: Object.keys(updatedFields) },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    },
  ]);

  return {
    ...prev,
    ...(updatedFields as Partial<VendorStore>),
    updatedAt: new Date().toISOString(),
  };
}

export async function touchVendorStoreSynced(idToken: string, id: string): Promise<void> {
  const now = new Date().toISOString();
  await commitWrites(idToken, [
    {
      update: {
        name: `${DB_ROOT}/vendorStores/${sanitizeDocId(id, 'store')}`,
        fields: toFirestoreFields({ lastSyncedAt: now }),
      },
      updateMask: { fieldPaths: ['lastSyncedAt'] },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    },
  ]);
}

export async function deleteVendorStore(idToken: string, id: string): Promise<boolean> {
  const existing = await getVendorStoreById(idToken, id);
  if (!existing) return false;

  await bulkDeleteCatalogItems(idToken, { vendorStoreId: existing.id, onlyScraped: false });
  await commitWrites(idToken, [
    {
      delete: `${DB_ROOT}/vendorStores/${existing.id}`,
    },
  ]);
  return true;
}

// ---------------------------------------------------------------------------
// Catalog Item Filtering, Pagination & Streaming Export
// ---------------------------------------------------------------------------
export interface CatalogFilterParams {
  search?: string;
  availability?: CatalogAvailabilityStatus | 'all';
  category?: string;
  vendorStoreId?: string;
  dataOrigin?: VendorDataSourceType | 'all';
}

function matchesCatalogFilter(item: ScrapedPlantCatalogItem, params?: CatalogFilterParams): boolean {
  const q = (params?.search || '').trim().toLowerCase();
  const avail = params?.availability || 'all';
  const cat = (params?.category || 'all').toLowerCase();
  const storeId = (params?.vendorStoreId || 'all').trim();
  const origin = params?.dataOrigin || 'all';
  const itemOrigin = item.dataOrigin || 'scraped';

  if (storeId !== 'all' && item.vendorStoreId !== storeId) return false;
  if (origin !== 'all' && itemOrigin !== origin) return false;
  if (avail !== 'all' && item.availability !== avail) return false;
  if (cat !== 'all' && String(item.category || '').toLowerCase() !== cat) return false;
  if (!q) return true;

  return (
    String(item.productName || '').toLowerCase().includes(q) ||
    String(item.vendorStoreName || '').toLowerCase().includes(q) ||
    String(item.botanicalName || '').toLowerCase().includes(q) ||
    String(item.sourceDomain || '').toLowerCase().includes(q) ||
    (Array.isArray(item.breadcrumbs) &&
      item.breadcrumbs.some((b) => String(b).toLowerCase().includes(q))) ||
    (Array.isArray(item.features) && item.features.some((f) => String(f).toLowerCase().includes(q)))
  );
}

/**
 * Streams matching catalog items directly from Firestore in bounded 200-doc cursor pages
 * (zero local disk reads and zero full-catalog buffering in Node.js memory).
 */
export async function* streamCatalogItems(
  idToken: string,
  params?: CatalogFilterParams,
  signal?: AbortSignal
): AsyncGenerator<ScrapedPlantCatalogItem, void, void> {
  const stores =
    params?.vendorStoreId && params.vendorStoreId !== 'all'
      ? [{ id: sanitizeDocId(params.vendorStoreId, 'store') }]
      : await fetchRawVendorStores(idToken);

  const PAGE_SIZE = 200;

  for (const store of stores) {
    if (signal?.aborted) return;
    let lastDocName: string | null = null;

    while (!signal?.aborted) {
      const filters: Array<Record<string, unknown>> = [
        {
          fieldFilter: {
            field: { fieldPath: 'vendorStoreId' },
            op: 'EQUAL',
            value: { stringValue: store.id },
          },
        },
      ];
      if (params?.availability && params.availability !== 'all') {
        filters.push({
          fieldFilter: {
            field: { fieldPath: 'availability' },
            op: 'EQUAL',
            value: { stringValue: params.availability },
          },
        });
      }
      if (params?.category && params.category !== 'all') {
        filters.push({
          fieldFilter: {
            field: { fieldPath: 'category' },
            op: 'EQUAL',
            value: { stringValue: params.category.toLowerCase() },
          },
        });
      }
      if (params?.dataOrigin && params.dataOrigin !== 'all') {
        filters.push({
          fieldFilter: {
            field: { fieldPath: 'dataOrigin' },
            op: 'EQUAL',
            value: { stringValue: params.dataOrigin },
          },
        });
      }

      const where =
        filters.length === 1
          ? filters[0]
          : { compositeFilter: { op: 'AND', filters } };

      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: 'items' }],
        where,
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: PAGE_SIZE,
      };
      if (lastDocName) {
        structuredQuery.startAt = {
          values: [{ referenceValue: lastDocName }],
          before: false,
        };
      }

      const docs = await runStructuredQuery(idToken, `vendorStores/${store.id}`, structuredQuery);
      if (docs.length === 0) break;

      for (const d of docs) {
        if (signal?.aborted) return;
        const item = docToObject<ScrapedPlantCatalogItem>(d);
        if (matchesCatalogFilter(item, params)) {
          yield item;
        }
      }

      if (docs.length < PAGE_SIZE) break;
      lastDocName = docs[docs.length - 1].name;
    }
  }
}

export async function queryCatalogItems(
  idToken: string,
  params?: CatalogFilterParams & { page?: number; pageSize?: number }
): Promise<{
  items: ScrapedPlantCatalogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const pageSize = Math.max(1, Math.min(200, Math.round(params?.pageSize ?? 50)));
  const page = Math.max(1, Math.round(params?.page ?? 1));
  const search = (params?.search || '').trim();

  // Fast indexed count + bounded scan when no free-text search is active
  if (!search) {
    const stores =
      params?.vendorStoreId && params.vendorStoreId !== 'all'
        ? [{ id: sanitizeDocId(params.vendorStoreId, 'store') }]
        : await fetchRawVendorStores(idToken);

    let total = 0;
    for (const store of stores) {
      const filters: Array<Record<string, unknown>> = [
        {
          fieldFilter: {
            field: { fieldPath: 'vendorStoreId' },
            op: 'EQUAL',
            value: { stringValue: store.id },
          },
        },
      ];
      if (params?.availability && params.availability !== 'all') {
        filters.push({
          fieldFilter: {
            field: { fieldPath: 'availability' },
            op: 'EQUAL',
            value: { stringValue: params.availability },
          },
        });
      }
      if (params?.category && params.category !== 'all') {
        filters.push({
          fieldFilter: {
            field: { fieldPath: 'category' },
            op: 'EQUAL',
            value: { stringValue: params.category.toLowerCase() },
          },
        });
      }
      if (params?.dataOrigin && params.dataOrigin !== 'all') {
        filters.push({
          fieldFilter: {
            field: { fieldPath: 'dataOrigin' },
            op: 'EQUAL',
            value: { stringValue: params.dataOrigin },
          },
        });
      }
      total += await countSubcollectionDocs(idToken, `vendorStores/${store.id}`, 'items', filters);
    }

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const skip = (safePage - 1) * pageSize;

    const collected: ScrapedPlantCatalogItem[] = [];
    let seen = 0;
    for await (const item of streamCatalogItems(idToken, params)) {
      if (seen >= skip && collected.length < pageSize) {
        collected.push(item);
        if (collected.length >= pageSize) break;
      }
      seen++;
    }

    return {
      items: collected,
      total,
      page: safePage,
      pageSize,
      totalPages,
    };
  }

  // With free-text search: bounded streaming scan up to 5,000 docs to protect quota
  const matches: ScrapedPlantCatalogItem[] = [];
  let scanned = 0;
  for await (const item of streamCatalogItems(idToken, params)) {
    matches.push(item);
    scanned++;
    if (scanned >= 5000) break;
  }
  matches.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  const total = matches.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: matches.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

// ---------------------------------------------------------------------------
// Upsert / Bulk Upsert / Update / Delete
// ---------------------------------------------------------------------------
export async function bulkUpsertCatalogItems(
  idToken: string,
  vendorStoreId: string,
  entries: Array<
    Omit<
      ScrapedPlantCatalogItem,
      'id' | 'updatedAt' | 'vendorStoreId' | 'vendorStoreName' | 'dataOrigin'
    > & {
      id?: string;
      dataOrigin?: VendorDataSourceType;
    }
  >
): Promise<{ savedCount: number; sampleItems: ScrapedPlantCatalogItem[] }> {
  if (entries.length === 0) return { savedCount: 0, sampleItems: [] };
  const store = await getVendorStoreById(idToken, vendorStoreId);
  if (!store) return { savedCount: 0, sampleItems: [] };

  const now = new Date().toISOString();
  const prepared: Array<{ docName: string; sanitized: Record<string, unknown>; item: ScrapedPlantCatalogItem }> = [];

  for (const entry of entries) {
    const normalizedUrl = entry.sourceUrl.trim();
    const deterministicId = entry.id
      ? sanitizeDocId(entry.id, 'cat')
      : `cat_${crypto
          .createHash('sha256')
          .update(`${store.id}:${normalizedUrl}`)
          .digest('hex')
          .slice(0, 12)}`;

    const fullItem: ScrapedPlantCatalogItem = {
      ...entry,
      id: deterministicId,
      vendorStoreId: store.id,
      vendorStoreName: store.name,
      dataOrigin: entry.dataOrigin || 'scraped',
      sourceUrl: normalizedUrl,
      updatedAt: now,
    };

    prepared.push({
      docName: `${DB_ROOT}/vendorStores/${store.id}/items/${deterministicId}`,
      sanitized: sanitizeCatalogItemPayload(fullItem),
      item: fullItem,
    });
  }

  const existingSet = await batchGetExistingDocNames(
    idToken,
    prepared.map((p) => p.docName)
  );

  const writes: Array<Record<string, unknown>> = [];
  for (const p of prepared) {
    const exists = existingSet.has(p.docName);
    if (exists) {
      const updateFields = { ...p.sanitized };
      delete updateFields.id;
      delete updateFields.vendorStoreId;
      writes.push({
        update: {
          name: p.docName,
          fields: toFirestoreFields(updateFields),
        },
        updateMask: { fieldPaths: Object.keys(updateFields) },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else {
      writes.push({
        update: {
          name: p.docName,
          fields: toFirestoreFields(p.sanitized),
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
    }
  }

  // Update parent store sync timestamp in the same batch commit
  writes.push({
    update: {
      name: `${DB_ROOT}/vendorStores/${store.id}`,
      fields: toFirestoreFields({ lastSyncedAt: now }),
    },
    updateMask: { fieldPaths: ['lastSyncedAt'] },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
  });

  await commitWrites(idToken, writes);

  // Sync vendor records to PostgreSQL (linking plants to plant_species for AVG vendor pricing)
  const syncPromise = syncVendorItemsToSql(
    {
      id: store.id,
      name: store.name,
      domain: store.domain,
      websiteUrl: store.websiteUrl,
      dataSourceType: store.dataSourceType,
    },
    prepared.map((p) => p.item)
  );
  if (prepared.length <= 50) {
    await syncPromise;
  } else {
    void syncPromise;
  }

  return {
    savedCount: entries.length,
    sampleItems: prepared.slice(0, 25).map((p) => p.item),
  };
}

export async function upsertCatalogItem(
  idToken: string,
  item: Omit<
    ScrapedPlantCatalogItem,
    'id' | 'updatedAt' | 'vendorStoreId' | 'vendorStoreName' | 'dataOrigin'
  > & {
    id?: string;
    vendorStoreId?: string;
    vendorStoreName?: string;
    dataOrigin?: VendorDataSourceType;
  }
): Promise<ScrapedPlantCatalogItem> {
  const store = await ensureVendorStoreForUrl(idToken, item.sourceUrl, item.vendorStoreId);
  const { sampleItems } = await bulkUpsertCatalogItems(idToken, store.id, [
    {
      ...item,
      dataOrigin: item.dataOrigin || store.dataSourceType || 'scraped',
    },
  ]);
  return sampleItems[0];
}

async function locateCatalogItemDoc(
  idToken: string,
  id: string,
  vendorStoreId?: string
): Promise<{ docName: string; storeId: string; item: ScrapedPlantCatalogItem } | null> {
  const safeId = sanitizeDocId(id, 'cat');
  const stores = vendorStoreId
    ? [{ id: sanitizeDocId(vendorStoreId, 'store') }]
    : await fetchRawVendorStores(idToken);

  for (const st of stores) {
    const docName = `${DB_ROOT}/vendorStores/${st.id}/items/${safeId}`;
    const doc = await firestoreFetch<FirestoreDocument>(
      idToken,
      `https://firestore.googleapis.com/v1/${docName}`,
      { allowNotFound: true }
    );
    if (doc) {
      return { docName, storeId: st.id, item: docToObject<ScrapedPlantCatalogItem>(doc) };
    }
  }
  return null;
}

export async function updateCatalogItemFields(
  idToken: string,
  id: string,
  patch: Partial<
    Pick<
      ScrapedPlantCatalogItem,
      | 'productName'
      | 'price'
      | 'mrp'
      | 'availability'
      | 'category'
      | 'potOrBagSize'
      | 'idealSoilMix'
    >
  >,
  vendorStoreId?: string
): Promise<ScrapedPlantCatalogItem | null> {
  const located = await locateCatalogItemDoc(idToken, id, vendorStoreId);
  if (!located) return null;

  const updateFields: Record<string, unknown> = {};
  if (typeof patch.productName === 'string' && patch.productName.trim()) {
    updateFields.productName = patch.productName.trim().slice(0, 300);
  }
  if (patch.price !== undefined) {
    updateFields.price = patch.price === null ? null : Math.max(0, Math.min(10000000, Number(patch.price) || 0));
  }
  if (patch.mrp !== undefined) {
    updateFields.mrp = patch.mrp === null ? null : Math.max(0, Math.min(10000000, Number(patch.mrp) || 0));
  }
  if (patch.availability && VALID_AVAILABILITIES.includes(patch.availability)) {
    updateFields.availability = patch.availability;
  }
  if (patch.category && VALID_ITEM_CATEGORIES.includes(patch.category)) {
    updateFields.category = patch.category;
  }
  if (patch.potOrBagSize !== undefined) {
    updateFields.potOrBagSize = patch.potOrBagSize ? patch.potOrBagSize.trim().slice(0, 120) : null;
  }
  if (patch.idealSoilMix !== undefined) {
    updateFields.idealSoilMix = patch.idealSoilMix ? patch.idealSoilMix.trim().slice(0, 1000) : null;
  }

  if (Object.keys(updateFields).length > 0) {
    await commitWrites(idToken, [
      {
        update: {
          name: located.docName,
          fields: toFirestoreFields(updateFields),
        },
        updateMask: { fieldPaths: Object.keys(updateFields) },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
    ]);
  }

  const updatedItem: ScrapedPlantCatalogItem = {
    ...located.item,
    ...(updateFields as Partial<ScrapedPlantCatalogItem>),
    updatedAt: new Date().toISOString(),
  };

  const parentStore = await getVendorStoreById(idToken, located.storeId);
  if (parentStore) {
    await syncVendorItemsToSql(
      {
        id: parentStore.id,
        name: parentStore.name,
        domain: parentStore.domain,
        websiteUrl: parentStore.websiteUrl,
        dataSourceType: parentStore.dataSourceType,
      },
      [updatedItem]
    );
  }

  return updatedItem;
}

export async function deleteCatalogItem(
  idToken: string,
  id: string,
  vendorStoreId?: string
): Promise<boolean> {
  const located = await locateCatalogItemDoc(idToken, id, vendorStoreId);
  if (!located) return false;
  await commitWrites(idToken, [{ delete: located.docName }]);
  return true;
}

export async function bulkDeleteCatalogItems(
  idToken: string,
  options: {
    ids?: string[];
    vendorStoreId?: string;
    onlyScraped?: boolean;
    deleteAll?: boolean;
  }
): Promise<{ deletedCount: number; remainingCount: number }> {
  const stores =
    options.vendorStoreId && options.vendorStoreId !== 'all'
      ? [{ id: sanitizeDocId(options.vendorStoreId, 'store') }]
      : await fetchRawVendorStores(idToken);

  const docsToDelete: string[] = [];

  if (Array.isArray(options.ids) && options.ids.length > 0) {
    const candidateNames: string[] = [];
    for (const st of stores) {
      for (const rawId of options.ids.slice(0, 5000)) {
        candidateNames.push(`${DB_ROOT}/vendorStores/${st.id}/items/${sanitizeDocId(rawId, 'cat')}`);
      }
    }
    const existing = await batchGetExistingDocNames(idToken, candidateNames);
    for (const docName of existing) docsToDelete.push(docName);
  } else if ((options.vendorStoreId && options.vendorStoreId !== 'all') || options.deleteAll) {
    for (const st of stores) {
      let lastDocName: string | null = null;
      while (true) {
        const filters: Array<Record<string, unknown>> = [
          {
            fieldFilter: {
              field: { fieldPath: 'vendorStoreId' },
              op: 'EQUAL',
              value: { stringValue: st.id },
            },
          },
        ];
        if (options.onlyScraped) {
          filters.push({
            fieldFilter: {
              field: { fieldPath: 'dataOrigin' },
              op: 'EQUAL',
              value: { stringValue: 'scraped' },
            },
          });
        }
        const structuredQuery: Record<string, unknown> = {
          from: [{ collectionId: 'items' }],
          where: filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } },
          select: { fields: [{ fieldPath: 'vendorStoreId' }] },
          orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
          limit: 200,
        };
        if (lastDocName) {
          structuredQuery.startAt = {
            values: [{ referenceValue: lastDocName }],
            before: false,
          };
        }
        const docs = await runStructuredQuery(idToken, `vendorStores/${st.id}`, structuredQuery);
        if (docs.length === 0) break;
        for (const d of docs) docsToDelete.push(d.name);
        if (docs.length < 200) break;
        lastDocName = docs[docs.length - 1].name;
      }
    }
  }

  if (docsToDelete.length > 0) {
    await commitWrites(
      idToken,
      docsToDelete.map((name) => ({ delete: name }))
    );
  }

  // Recompute remaining total via cheap aggregation count
  const allStores = await fetchRawVendorStores(idToken);
  let remainingCount = 0;
  for (const st of allStores) {
    remainingCount += await countSubcollectionDocs(idToken, `vendorStores/${st.id}`, 'items', [
      {
        fieldFilter: {
          field: { fieldPath: 'vendorStoreId' },
          op: 'EQUAL',
          value: { stringValue: st.id },
        },
      },
    ]);
  }

  return { deletedCount: docsToDelete.length, remainingCount };
}

// ---------------------------------------------------------------------------
// Scraper Logs & Politeness Settings
// ---------------------------------------------------------------------------
export async function appendScraperLog(idToken: string, log: ScraperRunLog): Promise<void> {
  const sanitized = sanitizeLogPayload(log);
  const id = String(sanitized.id);
  await commitWrites(idToken, [
    {
      update: {
        name: `${DB_ROOT}/scraperLogs/${id}`,
        fields: toFirestoreFields(sanitized),
      },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
  ]);
}

export async function listScraperLogs(idToken: string, maxRows = 60): Promise<ScraperRunLog[]> {
  const docs = await runStructuredQuery(idToken, '', {
    from: [{ collectionId: 'scraperLogs' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'status' },
        op: 'IN',
        value: {
          arrayValue: {
            values: VALID_LOG_STATUSES.map((s) => ({ stringValue: s })),
          },
        },
      },
    },
    limit: Math.max(1, Math.min(150, maxRows)),
  });
  return docs
    .map((d) => docToObject<ScraperRunLog>(d))
    .sort((a, b) => (b.finishedAt || '').localeCompare(a.finishedAt || ''));
}

async function getRawSettingsDoc(idToken: string): Promise<ScraperSettings & { proxyCursor: number }> {
  const doc = await firestoreFetch<FirestoreDocument>(
    idToken,
    `${FIRESTORE_BASE}/scraperSettings/default`,
    { allowNotFound: true }
  );
  if (!doc) {
    return { ...DEFAULT_SETTINGS, proxyCursor: 0 };
  }
  const obj = docToObject<Partial<ScraperSettings> & { proxyCursor?: number }>(doc);
  return {
    minDelayMs: typeof obj.minDelayMs === 'number' ? obj.minDelayMs : DEFAULT_SETTINGS.minDelayMs,
    maxDelayMs: typeof obj.maxDelayMs === 'number' ? obj.maxDelayMs : DEFAULT_SETTINGS.maxDelayMs,
    respectRobotsTxt:
      typeof obj.respectRobotsTxt === 'boolean'
        ? obj.respectRobotsTxt
        : DEFAULT_SETTINGS.respectRobotsTxt,
    useAiParser:
      typeof obj.useAiParser === 'boolean' ? obj.useAiParser : DEFAULT_SETTINGS.useAiParser,
    proxyRotationMode:
      obj.proxyRotationMode === 'random' || obj.proxyRotationMode === 'round_robin'
        ? obj.proxyRotationMode
        : DEFAULT_SETTINGS.proxyRotationMode,
    proxyUrls: Array.isArray(obj.proxyUrls) ? obj.proxyUrls : [],
    proxyCursor: typeof obj.proxyCursor === 'number' ? obj.proxyCursor : 0,
  };
}

export async function getScraperSettings(idToken: string): Promise<ScraperSettings> {
  const raw = await getRawSettingsDoc(idToken);
  return {
    minDelayMs: raw.minDelayMs,
    maxDelayMs: raw.maxDelayMs,
    respectRobotsTxt: raw.respectRobotsTxt,
    useAiParser: raw.useAiParser,
    proxyRotationMode: raw.proxyRotationMode,
    proxyUrls: raw.proxyUrls,
  };
}

export async function updateScraperSettings(
  idToken: string,
  patch: Partial<ScraperSettings> & { proxyCursor?: number }
): Promise<ScraperSettings> {
  const current = await getRawSettingsDoc(idToken);
  const minDelayMs = Math.min(30000, Math.max(1000, Math.round(patch.minDelayMs ?? current.minDelayMs)));
  const maxDelayMs = Math.min(45000, Math.max(minDelayMs, Math.round(patch.maxDelayMs ?? current.maxDelayMs)));

  const next = {
    minDelayMs,
    maxDelayMs,
    respectRobotsTxt:
      typeof patch.respectRobotsTxt === 'boolean'
        ? patch.respectRobotsTxt
        : current.respectRobotsTxt,
    useAiParser:
      typeof patch.useAiParser === 'boolean' ? patch.useAiParser : current.useAiParser,
    proxyRotationMode:
      patch.proxyRotationMode === 'random' || patch.proxyRotationMode === 'round_robin'
        ? patch.proxyRotationMode
        : current.proxyRotationMode,
    proxyUrls: Array.isArray(patch.proxyUrls)
      ? patch.proxyUrls.filter((u) => typeof u === 'string' && u.trim()).slice(0, 50)
      : current.proxyUrls,
    proxyCursor: Math.max(0, Math.min(1000000, Math.round(patch.proxyCursor ?? current.proxyCursor))),
  };

  await commitWrites(idToken, [
    {
      update: {
        name: `${DB_ROOT}/scraperSettings/default`,
        fields: toFirestoreFields(next),
      },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    },
  ]);

  return {
    minDelayMs: next.minDelayMs,
    maxDelayMs: next.maxDelayMs,
    respectRobotsTxt: next.respectRobotsTxt,
    useAiParser: next.useAiParser,
    proxyRotationMode: next.proxyRotationMode,
    proxyUrls: next.proxyUrls,
  };
}

export async function pickNextProxy(idToken: string): Promise<{ url: string | null; masked: string }> {
  const raw = await getRawSettingsDoc(idToken);
  const envProxies = getEnvProxyUrls();
  const pool = [...envProxies, ...raw.proxyUrls];
  if (pool.length === 0) {
    return { url: null, masked: 'Direct (no proxy configured)' };
  }

  let selected: string;
  if (raw.proxyRotationMode === 'random') {
    selected = pool[crypto.randomInt(0, pool.length)];
  } else {
    selected = pool[raw.proxyCursor % pool.length];
    const nextCursor = (raw.proxyCursor + 1) % pool.length;
    await updateScraperSettings(idToken, { proxyCursor: nextCursor }).catch(() => {});
  }
  return { url: selected, masked: maskProxyUrl(selected) };
}

// ---------------------------------------------------------------------------
// Workspace Snapshot & Explicit One-Time Starter Seed
// ---------------------------------------------------------------------------
export async function getTechWorkspaceSnapshot(idToken: string): Promise<TechWorkspaceResponse> {
  const [vendorStores, logs, rawSettings] = await Promise.all([
    listVendorStores(idToken),
    listScraperLogs(idToken, 60),
    getRawSettingsDoc(idToken),
  ]);

  // Load up to 250 recent items across stores for initial overview preview
  const catalog: ScrapedPlantCatalogItem[] = [];
  for await (const item of streamCatalogItems(idToken)) {
    catalog.push(item);
    if (catalog.length >= 250) break;
  }
  catalog.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  const envProxies = getEnvProxyUrls();
  const combinedProxies = [...envProxies, ...rawSettings.proxyUrls];

  const totalItems = vendorStores.reduce((sum, s) => sum + s.itemCount, 0);
  const inStockCount = vendorStores.reduce((sum, s) => sum + s.inStockCount, 0);
  const outOfStockCount = vendorStores.reduce((sum, s) => sum + s.outOfStockCount, 0);
  const uniqueDomains = new Set(vendorStores.map((s) => normalizeDomain(s.domain))).size;
  const lastScrapedAt =
    logs.find((l) => l.status === 'success')?.finishedAt ||
    vendorStores.find((s) => s.lastSyncedAt)?.lastSyncedAt ||
    null;

  return {
    vendorStores,
    catalog,
    logs,
    settings: {
      minDelayMs: rawSettings.minDelayMs,
      maxDelayMs: rawSettings.maxDelayMs,
      respectRobotsTxt: rawSettings.respectRobotsTxt,
      useAiParser: rawSettings.useAiParser,
      proxyRotationMode: rawSettings.proxyRotationMode,
      proxyCount: combinedProxies.length,
      maskedProxies: combinedProxies.map(maskProxyUrl),
      envProxyCount: envProxies.length,
    },
    stats: {
      totalItems,
      inStockCount,
      outOfStockCount,
      uniqueDomains,
      activeVendorStores: vendorStores.filter((s) => s.isActive).length,
      lastScrapedAt,
    },
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
  };
}

/**
 * Explicit user-triggered starter seed (creates 1 Urvann store + 1 reference Marigold doc).
 */
export async function seedStarterCatalog(idToken: string): Promise<{ seeded: boolean; snapshot: TechWorkspaceResponse }> {
  const existing = await getVendorStoreById(idToken, 'store_urvann_com');
  if (!existing) {
    const storePayload = sanitizeVendorStorePayload(createSeedVendorStore());
    await commitWrites(idToken, [
      {
        update: {
          name: `${DB_ROOT}/vendorStores/store_urvann_com`,
          fields: toFirestoreFields(storePayload),
        },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    ]);
  }
  const seedItem = createSeedMarigoldItem();
  await bulkUpsertCatalogItems(idToken, 'store_urvann_com', [seedItem]);
  return {
    seeded: !existing,
    snapshot: await getTechWorkspaceSnapshot(idToken),
  };
}

// Helper for API routes to convert CatalogAuthError / CatalogQuotaError into JSON responses
export function getCatalogErrorMeta(err: unknown): { status: number; body: Record<string, unknown> } {
  if (err instanceof CatalogAuthError) {
    return {
      status: err.status,
      body: { error: err.message, code: err.code },
    };
  }
  if (err instanceof CatalogQuotaError) {
    return {
      status: err.status,
      body: { error: err.message, code: err.code, upgradeUrl: err.upgradeUrl },
    };
  }
  return {
    status: 500,
    body: { error: err instanceof Error ? err.message : 'Firestore catalog error.' },
  };
}

// Export database identifier for diagnostics/UI display
export const CATALOG_FIRESTORE_INFO = {
  projectId: PROJECT_ID,
  databaseId: DATABASE_ID,
  dbApiUrl: FIRESTORE_DB_API,
};

export { docIdFromName };
