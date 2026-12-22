import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CatalogAvailabilityStatus,
  ScrapedPlantCatalogItem,
  ScraperRunLog,
  ScraperSettings,
  TechWorkspaceResponse,
  VendorDataSourceType,
  VendorStore,
  VendorStoreWithStats,
} from '@/lib/types';

interface CatalogDbFile {
  vendorStores: VendorStore[];
  items: ScrapedPlantCatalogItem[];
  logs: ScraperRunLog[];
  settings: ScraperSettings;
  proxyCursor: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE_PATH = path.resolve(DATA_DIR, 'nursery_catalog.json');

if (!DB_FILE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid catalog database path configuration.');
}

const DEFAULT_SETTINGS: ScraperSettings = {
  minDelayMs: 2500,
  maxDelayMs: 6000,
  respectRobotsTxt: true,
  useAiParser: true,
  proxyRotationMode: 'round_robin',
  proxyUrls: [],
};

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

function createSeedVendorStore(): VendorStore {
  const now = new Date().toISOString();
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
    maxPagesPerCrawl: 6,
    notes:
      'Reference nursery store seeded from your Marigold / Genda example. Can be switched to Vendor Direct Feed once vendor shares API/CSV pricing.',
    lastSyncedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

function createSeedMarigoldItem(): ScrapedPlantCatalogItem {
  const now = new Date().toISOString();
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
    breadcrumbs: [
      'Home',
      'Plants',
      'By Pot Type',
      'In Nursery Bags',
      'Marigold / Genda (Any Colour) in 4 Inch Nursery Bag',
    ],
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
      'The Marigold plant is also called Tagetes botanically and is a genus of annual plants in the family Asteraceae. Native to Mexico with pinnate green leaves, its blooms naturally occur in golden, orange, yellow, and white colors, often with maroon highlights. Widely used in Indian gardens and pooja ceremonies.',
    benefits: [
      {
        title: 'Ornamental',
        detail: 'Comes in vibrant shades known for cheerful, sunny blooms.',
      },
      {
        title: 'Attract Pollinators',
        detail: 'Attracts butterflies, bees, and beneficial insects that promote biodiversity.',
      },
      {
        title: 'Low Maintenance',
        detail: 'Easy to care for in tropical and subtropical Indian climates with regular watering and light pruning.',
      },
      {
        title: 'Pest Repellant',
        detail: 'Emits a scent that naturally deters many common garden pests.',
      },
    ],
    careTips: [
      {
        topic: 'Watering',
        guidance: 'Keep soil moist during the growing season. Water consistently but avoid water-logging.',
      },
      {
        topic: 'Light',
        guidance: 'Loves bright sunlight for at least 6–7 hours a day.',
      },
      {
        topic: 'Placement',
        guidance: 'Outdoor plant — keep in a sunny balcony or garden area with good airflow.',
      },
      {
        topic: 'Fertilization',
        guidance: 'Add nitrogen and phosphorus, dry banana peels, or vermicompost every 2 weeks.',
      },
      {
        topic: 'Pruning',
        guidance: 'Prune regularly to encourage branching and fuller blooms.',
      },
      {
        topic: 'Pest Control',
        guidance: 'Spray neem oil solution every 2 weeks as a precautionary measure.',
      },
    ],
    idealSoilMix: 'Garden Soil (35%) + Cocopeat (30%) + Vermicompost (30%) + Neem Khali (5%)',
    faqs: [
      {
        question: 'What are the common colors of Marigold plants?',
        answer: 'Marigold plants commonly have flowers in shades of red, maroon, yellow, and golden.',
      },
      {
        question: 'Can I grow Marigold indoors?',
        answer: 'No, Marigold needs strong direct sunlight and a well-ventilated outdoor environment.',
      },
      {
        question: 'How often should I water my Marigold plant?',
        answer: 'Check if the topmost layer of soil feels dry and water accordingly.',
      },
      {
        question: 'Can I grow Marigold in cold climates?',
        answer: 'Marigold thrives in India’s cool winter season with bright daytime sun.',
      },
    ],
    extractionMethod: 'seed',
    scrapedAt: now,
    updatedAt: now,
  };
}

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

function migrateDbShape(parsed: Partial<CatalogDbFile>): { db: CatalogDbFile; mutated: boolean } {
  let mutated = false;
  const vendorStores: VendorStore[] = Array.isArray(parsed.vendorStores)
    ? [...parsed.vendorStores]
    : [];
  if (!Array.isArray(parsed.vendorStores)) mutated = true;

  const rawItems = Array.isArray(parsed.items) ? parsed.items : [createSeedMarigoldItem()];
  if (!Array.isArray(parsed.items)) mutated = true;

  const storeByNormDomain = new Map<string, VendorStore>();
  for (const st of vendorStores) {
    storeByNormDomain.set(normalizeDomain(st.domain), st);
  }

  const now = new Date().toISOString();
  const items: ScrapedPlantCatalogItem[] = rawItems.map((item) => {
    const norm = normalizeDomain(item.sourceDomain || 'urvann.com');
    let matched =
      (item.vendorStoreId && vendorStores.find((s) => s.id === item.vendorStoreId)) ||
      storeByNormDomain.get(norm);

    if (!matched) {
      mutated = true;
      matched =
        norm === 'urvann.com'
          ? createSeedVendorStore()
          : {
              id: storeIdFromDomain(norm),
              name: displayNameFromDomain(norm),
              domain: item.sourceDomain || norm,
              websiteUrl: `https://${item.sourceDomain || norm}`,
              dataSourceType: 'scraped',
              isActive: true,
              isPreferred: false,
              crawlEnabled: true,
              maxPagesPerCrawl: 6,
              lastSyncedAt: item.scrapedAt || now,
              createdAt: now,
              updatedAt: now,
            };
      vendorStores.push(matched);
      storeByNormDomain.set(norm, matched);
    }

    if (!item.vendorStoreId || !item.vendorStoreName || !item.dataOrigin) {
      mutated = true;
      return {
        ...item,
        vendorStoreId: matched.id,
        vendorStoreName: matched.name,
        dataOrigin: item.dataOrigin || matched.dataSourceType || 'scraped',
      };
    }
    return item;
  });

  if (vendorStores.length === 0) {
    mutated = true;
    vendorStores.push(createSeedVendorStore());
  }

  return {
    db: {
      vendorStores,
      items,
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings || {}),
        proxyUrls: Array.isArray(parsed.settings?.proxyUrls) ? parsed.settings.proxyUrls : [],
      },
      proxyCursor: typeof parsed.proxyCursor === 'number' ? parsed.proxyCursor : 0,
    },
    mutated,
  };
}

function loadDb(): CatalogDbFile {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_FILE_PATH)) {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CatalogDbFile>;
      const { db, mutated } = migrateDbShape(parsed);
      if (mutated) saveDb(db);
      return db;
    }
  } catch (err) {
    console.warn('[catalogStore] Re-initializing catalog database:', err);
  }

  const seed: CatalogDbFile = {
    vendorStores: [createSeedVendorStore()],
    items: [createSeedMarigoldItem()],
    logs: [],
    settings: { ...DEFAULT_SETTINGS },
    proxyCursor: 0,
  };
  saveDb(seed);
  return seed;
}

function saveDb(db: CatalogDbFile): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(DATA_DIR, `nursery_catalog.${process.pid}.tmp`);
  if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temporary database path.');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_FILE_PATH);
}

export function getCatalogDbPath(): string {
  return DB_FILE_PATH;
}

function attachStoreStats(db: CatalogDbFile): VendorStoreWithStats[] {
  return db.vendorStores
    .map((store) => {
      const storeItems = db.items.filter((i) => i.vendorStoreId === store.id);
      return {
        ...store,
        itemCount: storeItems.length,
        inStockCount: storeItems.filter((i) => i.availability === 'In Stock').length,
        outOfStockCount: storeItems.filter((i) => i.availability === 'Out of Stock').length,
        scrapedCount: storeItems.filter((i) => i.dataOrigin === 'scraped').length,
        directCount: storeItems.filter((i) => i.dataOrigin === 'vendor_direct').length,
      };
    })
    .sort((a, b) => {
      if (a.isPreferred !== b.isPreferred) return a.isPreferred ? -1 : 1;
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

export function listVendorStores(): VendorStoreWithStats[] {
  return attachStoreStats(loadDb());
}

export function getVendorStoreById(id: string): VendorStore | null {
  const db = loadDb();
  return db.vendorStores.find((s) => s.id === id) || null;
}

export function ensureVendorStoreForUrl(
  rawUrl: string,
  preferredStoreId?: string
): VendorStore {
  const db = loadDb();
  if (preferredStoreId) {
    const existing = db.vendorStores.find((s) => s.id === preferredStoreId);
    if (existing) return existing;
  }

  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const norm = normalizeDomain(host);
  const existingByDomain = db.vendorStores.find((s) => normalizeDomain(s.domain) === norm);
  if (existingByDomain) return existingByDomain;

  const now = new Date().toISOString();
  const baseId = storeIdFromDomain(norm);
  const id = db.vendorStores.some((s) => s.id === baseId)
    ? `${baseId}_${crypto.randomBytes(2).toString('hex')}`
    : baseId;

  const created: VendorStore = {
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
    createdAt: now,
    updatedAt: now,
  };
  db.vendorStores.push(created);
  saveDb(db);
  return created;
}

export function createVendorStore(input: {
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
}): VendorStore {
  const db = loadDb();
  const parsed = new URL(input.websiteUrl);
  const host = parsed.hostname.toLowerCase();
  const norm = normalizeDomain(host);
  const now = new Date().toISOString();

  const existing = db.vendorStores.find((s) => normalizeDomain(s.domain) === norm);
  if (existing) {
    throw new Error(`A vendor store for ${host} already exists ("${existing.name}").`);
  }

  const baseId = storeIdFromDomain(norm);
  const id = db.vendorStores.some((s) => s.id === baseId)
    ? `${baseId}_${crypto.randomBytes(2).toString('hex')}`
    : baseId;

  const created: VendorStore = {
    id,
    name: input.name.trim().slice(0, 120),
    domain: host,
    websiteUrl: `${parsed.protocol}//${host}`,
    dataSourceType: input.dataSourceType || 'scraped',
    isActive: input.isActive ?? true,
    isPreferred: input.isPreferred ?? false,
    city: input.city?.trim().slice(0, 80) || undefined,
    contactEmail: input.contactEmail?.trim().slice(0, 120) || undefined,
    contactPhone: input.contactPhone?.trim().slice(0, 32) || undefined,
    paymentTerms: input.paymentTerms?.trim().slice(0, 120) || undefined,
    deliverySlaDays:
      input.deliverySlaDays !== undefined
        ? Math.max(0, Math.min(60, Math.round(input.deliverySlaDays)))
        : undefined,
    linkedContractId: input.linkedContractId || null,
    crawlEnabled: input.crawlEnabled ?? true,
    maxPagesPerCrawl: Math.max(1, Math.min(50000, Math.round(input.maxPagesPerCrawl ?? 500))),
    directFeedEndpoint: input.directFeedEndpoint?.trim().slice(0, 300) || undefined,
    notes: input.notes?.trim().slice(0, 600) || undefined,
    lastSyncedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  db.vendorStores.push(created);
  saveDb(db);
  return created;
}

export function updateVendorStore(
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
): VendorStore | null {
  const db = loadDb();
  const idx = db.vendorStores.findIndex((s) => s.id === id);
  if (idx < 0) return null;

  const prev = db.vendorStores[idx];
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

  const updated: VendorStore = {
    ...prev,
    name: nextName,
    domain,
    websiteUrl,
    ...(patch.dataSourceType ? { dataSourceType: patch.dataSourceType } : {}),
    ...(typeof patch.isActive === 'boolean' ? { isActive: patch.isActive } : {}),
    ...(typeof patch.isPreferred === 'boolean' ? { isPreferred: patch.isPreferred } : {}),
    ...(patch.city !== undefined ? { city: patch.city?.trim().slice(0, 80) || undefined } : {}),
    ...(patch.contactEmail !== undefined
      ? { contactEmail: patch.contactEmail?.trim().slice(0, 120) || undefined }
      : {}),
    ...(patch.contactPhone !== undefined
      ? { contactPhone: patch.contactPhone?.trim().slice(0, 32) || undefined }
      : {}),
    ...(patch.paymentTerms !== undefined
      ? { paymentTerms: patch.paymentTerms?.trim().slice(0, 120) || undefined }
      : {}),
    ...(patch.deliverySlaDays !== undefined
      ? { deliverySlaDays: Math.max(0, Math.min(60, Math.round(patch.deliverySlaDays))) }
      : {}),
    ...(patch.linkedContractId !== undefined
      ? { linkedContractId: patch.linkedContractId || null }
      : {}),
    ...(typeof patch.crawlEnabled === 'boolean' ? { crawlEnabled: patch.crawlEnabled } : {}),
    ...(patch.maxPagesPerCrawl !== undefined
      ? { maxPagesPerCrawl: Math.max(1, Math.min(50000, Math.round(patch.maxPagesPerCrawl))) }
      : {}),
    ...(patch.directFeedEndpoint !== undefined
      ? { directFeedEndpoint: patch.directFeedEndpoint?.trim().slice(0, 300) || undefined }
      : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes?.trim().slice(0, 600) || undefined } : {}),
    ...(patch.lastSyncedAt !== undefined ? { lastSyncedAt: patch.lastSyncedAt } : {}),
    updatedAt: new Date().toISOString(),
  };

  db.vendorStores[idx] = updated;

  // Keep denormalized store name synchronized on existing catalog items
  if (nextName !== prev.name) {
    db.items = db.items.map((item) =>
      item.vendorStoreId === id ? { ...item, vendorStoreName: nextName } : item
    );
  }

  saveDb(db);
  return updated;
}

export function deleteVendorStore(id: string): boolean {
  const db = loadDb();
  const nextStores = db.vendorStores.filter((s) => s.id !== id);
  if (nextStores.length === db.vendorStores.length) return false;
  db.vendorStores = nextStores;
  db.items = db.items.filter((i) => i.vendorStoreId !== id);
  saveDb(db);
  return true;
}

export function touchVendorStoreSynced(id: string): void {
  const db = loadDb();
  const idx = db.vendorStores.findIndex((s) => s.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();
  db.vendorStores[idx] = { ...db.vendorStores[idx], lastSyncedAt: now, updatedAt: now };
  saveDb(db);
}

export function queryCatalogItems(params?: {
  search?: string;
  availability?: CatalogAvailabilityStatus | 'all';
  category?: string;
  vendorStoreId?: string;
  dataOrigin?: VendorDataSourceType | 'all';
  page?: number;
  pageSize?: number;
}): {
  items: ScrapedPlantCatalogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
} {
  const all = listCatalogItems(params);
  const pageSize = Math.max(1, Math.min(200, Math.round(params?.pageSize ?? 50)));
  const total = all.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(totalPages, Math.round(params?.page ?? 1)));
  const start = (page - 1) * pageSize;
  return {
    items: all.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
  };
}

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

export function listCatalogItems(params?: CatalogFilterParams): ScrapedPlantCatalogItem[] {
  const db = loadDb();
  return db.items
    .filter((item) => matchesCatalogFilter(item, params))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Streams matching catalog items directly from `data/nursery_catalog.json` using a
 * bounded 64 KB read buffer and chunked string parsing so exports of 50,000+ items
 * never load the full catalog file into Node.js memory.
 */
export async function* streamCatalogItems(
  params?: CatalogFilterParams,
  signal?: AbortSignal
): AsyncGenerator<ScrapedPlantCatalogItem, void, void> {
  if (!fs.existsSync(DB_FILE_PATH)) {
    return;
  }

  const stream = fs.createReadStream(DB_FILE_PATH, {
    encoding: 'utf8',
    highWaterMark: 64 * 1024,
  });

  const onAbort = () => {
    stream.destroy();
  };
  if (signal) {
    if (signal.aborted) {
      stream.destroy();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  // Parser state across 64 KB chunks
  let mode: 'seek_key' | 'seek_colon' | 'seek_array' | 'in_array' | 'done' = 'seek_key';
  let depth = 0; // JSON nesting depth before entering items[]
  let arrayDepth = 0; // Nesting depth inside a single item object in items[]
  let inString = false;
  let escaped = false;
  let capturingKey = false;
  let keyParts: string[] = [];
  let itemParts: string[] = [];

  try {
    for await (const rawChunk of stream) {
      if (signal?.aborted) break;
      const chunk = typeof rawChunk === 'string' ? rawChunk : String(rawChunk);
      const len = chunk.length;
      let itemSliceStart = arrayDepth > 0 ? 0 : -1;
      let keySliceStart = capturingKey ? 0 : -1;

      for (let i = 0; i < len; i++) {
        const ch = chunk.charCodeAt(i);

        if (inString) {
          if (escaped) {
            escaped = false;
            continue;
          }
          if (ch === 92 /* \ */) {
            escaped = true;
            continue;
          }
          if (ch === 34 /* " */) {
            inString = false;
            if (capturingKey) {
              if (keySliceStart >= 0 && i > keySliceStart) {
                keyParts.push(chunk.slice(keySliceStart, i));
              }
              const keyName = keyParts.join('');
              keyParts = [];
              capturingKey = false;
              keySliceStart = -1;
              if (keyName === 'items') {
                mode = 'seek_colon';
              }
            }
          }
          continue;
        }

        // Not inside a string literal
        if (ch === 34 /* " */) {
          inString = true;
          if (mode === 'seek_key' && depth === 1) {
            capturingKey = true;
            keyParts = [];
            keySliceStart = i + 1;
          }
          continue;
        }

        if (mode === 'in_array') {
          if (arrayDepth === 0) {
            if (ch === 123 /* { */) {
              arrayDepth = 1;
              itemParts = [];
              itemSliceStart = i;
            } else if (ch === 93 /* ] */) {
              mode = 'done';
              break;
            }
          } else {
            if (ch === 123 /* { */ || ch === 91 /* [ */) {
              arrayDepth++;
            } else if (ch === 125 /* } */ || ch === 93 /* ] */) {
              arrayDepth--;
              if (arrayDepth === 0) {
                if (itemSliceStart >= 0) {
                  itemParts.push(chunk.slice(itemSliceStart, i + 1));
                }
                const rawItem = itemParts.join('');
                itemParts = [];
                itemSliceStart = -1;
                try {
                  if (signal?.aborted) break;
                  const parsed = JSON.parse(rawItem) as ScrapedPlantCatalogItem;
                  if (parsed && typeof parsed === 'object' && matchesCatalogFilter(parsed, params)) {
                    yield parsed;
                  }
                } catch {
                  // Skip malformed entry instead of aborting full export
                }
              }
            }
          }
          continue;
        }

        if (mode === 'seek_colon') {
          if (ch === 58 /* : */) {
            mode = 'seek_array';
          } else if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13) {
            mode = 'seek_key';
          }
          continue;
        }

        if (mode === 'seek_array') {
          if (ch === 91 /* [ */) {
            mode = 'in_array';
            arrayDepth = 0;
          } else if (ch !== 32 && ch !== 9 && ch !== 10 && ch !== 13) {
            mode = 'seek_key';
          }
          continue;
        }

        // seek_key mode: track nesting depth so we only match top-level "items"
        if (ch === 123 /* { */ || ch === 91 /* [ */) {
          depth++;
        } else if (ch === 125 /* } */ || ch === 93 /* ] */) {
          depth = Math.max(0, depth - 1);
        }
      }

      if (capturingKey && keySliceStart >= 0 && keySliceStart < len) {
        keyParts.push(chunk.slice(keySliceStart));
      }
      if (mode === 'in_array' && arrayDepth > 0 && itemSliceStart >= 0 && itemSliceStart < len) {
        itemParts.push(chunk.slice(itemSliceStart));
      }
      if (mode === 'done') break;
    }
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (!(signal?.aborted && (code === 'ERR_STREAM_PREMATURE_CLOSE' || code === 'ABORT_ERR'))) {
      throw err;
    }
  } finally {
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
    if (!stream.destroyed) {
      stream.destroy();
    }
  }
}

export function bulkUpsertCatalogItems(
  vendorStoreId: string,
  entries: Array<
    Omit<
      ScrapedPlantCatalogItem,
      'id' | 'updatedAt' | 'vendorStoreId' | 'vendorStoreName' | 'dataOrigin'
    > & {
      dataOrigin?: VendorDataSourceType;
    }
  >
): { savedCount: number; sampleItems: ScrapedPlantCatalogItem[] } {
  if (entries.length === 0) return { savedCount: 0, sampleItems: [] };
  const db = loadDb();
  const storeIdx = db.vendorStores.findIndex((s) => s.id === vendorStoreId);
  if (storeIdx < 0) return { savedCount: 0, sampleItems: [] };
  const store = db.vendorStores[storeIdx];
  const now = new Date().toISOString();

  // Index existing items for this store by lowercase sourceUrl for O(1) upsert
  const indexByUrl = new Map<string, number>();
  for (let i = 0; i < db.items.length; i++) {
    const it = db.items[i];
    if (it.vendorStoreId === store.id) {
      indexByUrl.set(it.sourceUrl.toLowerCase(), i);
    }
  }

  const sampleItems: ScrapedPlantCatalogItem[] = [];
  for (const item of entries) {
    const normalizedUrl = item.sourceUrl.trim();
    const urlKey = normalizedUrl.toLowerCase();
    const existingIdx = indexByUrl.get(urlKey);
    const deterministicId =
      existingIdx !== undefined
        ? db.items[existingIdx].id
        : `cat_${crypto
            .createHash('sha256')
            .update(`${store.id}:${normalizedUrl}`)
            .digest('hex')
            .slice(0, 12)}`;

    const saved: ScrapedPlantCatalogItem = {
      ...item,
      id: deterministicId,
      vendorStoreId: store.id,
      vendorStoreName: store.name,
      dataOrigin: item.dataOrigin || 'scraped',
      sourceUrl: normalizedUrl,
      updatedAt: now,
    };

    if (existingIdx !== undefined) {
      db.items[existingIdx] = saved;
    } else {
      indexByUrl.set(urlKey, db.items.length);
      db.items.push(saved);
    }
    if (sampleItems.length < 25) sampleItems.push(saved);
  }

  db.vendorStores[storeIdx] = {
    ...store,
    lastSyncedAt: now,
    updatedAt: now,
  };

  saveDb(db);
  return { savedCount: entries.length, sampleItems };
}

export function upsertCatalogItem(
  item: Omit<ScrapedPlantCatalogItem, 'id' | 'updatedAt' | 'vendorStoreId' | 'vendorStoreName' | 'dataOrigin'> & {
    id?: string;
    vendorStoreId?: string;
    vendorStoreName?: string;
    dataOrigin?: VendorDataSourceType;
  }
): ScrapedPlantCatalogItem {
  const store = ensureVendorStoreForUrl(item.sourceUrl, item.vendorStoreId);
  const db = loadDb();
  const now = new Date().toISOString();
  const normalizedUrl = item.sourceUrl.trim();
  const existingIdx = db.items.findIndex(
    (entry) =>
      (item.id && entry.id === item.id) ||
      (entry.vendorStoreId === store.id &&
        entry.sourceUrl.toLowerCase() === normalizedUrl.toLowerCase()) ||
      (entry.vendorStoreId === store.id &&
        entry.productName.toLowerCase() === item.productName.trim().toLowerCase() &&
        item.dataOrigin === 'vendor_direct')
  );

  const deterministicId =
    existingIdx >= 0
      ? db.items[existingIdx].id
      : item.id ||
        `cat_${crypto
          .createHash('sha256')
          .update(`${store.id}:${normalizedUrl}`)
          .digest('hex')
          .slice(0, 12)}`;

  const saved: ScrapedPlantCatalogItem = {
    ...item,
    id: deterministicId,
    vendorStoreId: store.id,
    vendorStoreName: item.vendorStoreName || store.name,
    dataOrigin: item.dataOrigin || store.dataSourceType || 'scraped',
    sourceUrl: normalizedUrl,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    db.items[existingIdx] = saved;
  } else {
    db.items.unshift(saved);
  }

  // Update vendor store lastSyncedAt timestamp
  const storeIdx = db.vendorStores.findIndex((s) => s.id === store.id);
  if (storeIdx >= 0) {
    db.vendorStores[storeIdx] = {
      ...db.vendorStores[storeIdx],
      lastSyncedAt: now,
      updatedAt: now,
    };
  }

  saveDb(db);
  return saved;
}

export function updateCatalogItemFields(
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
  >
): ScrapedPlantCatalogItem | null {
  const db = loadDb();
  const idx = db.items.findIndex((i) => i.id === id);
  if (idx < 0) return null;

  const updated: ScrapedPlantCatalogItem = {
    ...db.items[idx],
    ...(typeof patch.productName === 'string' && patch.productName.trim()
      ? { productName: patch.productName.trim().slice(0, 200) }
      : {}),
    ...(patch.price !== undefined
      ? { price: patch.price === null ? null : Math.max(0, Number(patch.price) || 0) }
      : {}),
    ...(patch.mrp !== undefined
      ? { mrp: patch.mrp === null ? null : Math.max(0, Number(patch.mrp) || 0) }
      : {}),
    ...(patch.availability ? { availability: patch.availability } : {}),
    ...(patch.category ? { category: patch.category } : {}),
    ...(patch.potOrBagSize !== undefined
      ? { potOrBagSize: patch.potOrBagSize?.trim().slice(0, 80) || undefined }
      : {}),
    ...(patch.idealSoilMix !== undefined
      ? { idealSoilMix: patch.idealSoilMix?.trim().slice(0, 400) || undefined }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  db.items[idx] = updated;
  saveDb(db);
  return updated;
}

export function deleteCatalogItem(id: string): boolean {
  const db = loadDb();
  const next = db.items.filter((i) => i.id !== id);
  if (next.length === db.items.length) return false;
  db.items = next;
  saveDb(db);
  return true;
}

export function bulkDeleteCatalogItems(options: {
  ids?: string[];
  vendorStoreId?: string;
  onlyScraped?: boolean;
  deleteAll?: boolean;
}): { deletedCount: number; remainingCount: number } {
  const db = loadDb();
  const before = db.items.length;

  if (Array.isArray(options.ids) && options.ids.length > 0) {
    const idSet = new Set(options.ids);
    db.items = db.items.filter((i) => !idSet.has(i.id));
  } else if (options.vendorStoreId && options.vendorStoreId !== 'all') {
    db.items = db.items.filter((i) => {
      if (i.vendorStoreId !== options.vendorStoreId) return true;
      if (options.onlyScraped) return i.dataOrigin !== 'scraped';
      return false;
    });
  } else if (options.deleteAll) {
    db.items = options.onlyScraped ? db.items.filter((i) => i.dataOrigin !== 'scraped') : [];
  }

  const deletedCount = before - db.items.length;
  if (deletedCount > 0) saveDb(db);
  return { deletedCount, remainingCount: db.items.length };
}

export function appendScraperLog(log: ScraperRunLog): void {
  const db = loadDb();
  db.logs.unshift(log);
  db.logs = db.logs.slice(0, 150);
  saveDb(db);
}

export function getScraperSettings(): ScraperSettings {
  return loadDb().settings;
}

export function updateScraperSettings(patch: Partial<ScraperSettings>): ScraperSettings {
  const db = loadDb();
  const minDelay = Math.min(
    30000,
    Math.max(1000, Math.round(patch.minDelayMs ?? db.settings.minDelayMs))
  );
  const maxDelay = Math.min(
    45000,
    Math.max(minDelay, Math.round(patch.maxDelayMs ?? db.settings.maxDelayMs))
  );

  db.settings = {
    minDelayMs: minDelay,
    maxDelayMs: maxDelay,
    respectRobotsTxt:
      typeof patch.respectRobotsTxt === 'boolean'
        ? patch.respectRobotsTxt
        : db.settings.respectRobotsTxt,
    useAiParser:
      typeof patch.useAiParser === 'boolean' ? patch.useAiParser : db.settings.useAiParser,
    proxyRotationMode:
      patch.proxyRotationMode === 'random' || patch.proxyRotationMode === 'round_robin'
        ? patch.proxyRotationMode
        : db.settings.proxyRotationMode,
    proxyUrls: Array.isArray(patch.proxyUrls)
      ? patch.proxyUrls.filter((u) => typeof u === 'string' && u.trim()).slice(0, 50)
      : db.settings.proxyUrls,
  };
  saveDb(db);
  return db.settings;
}

export function pickNextProxy(): { url: string | null; masked: string } {
  const db = loadDb();
  const envProxies = getEnvProxyUrls();
  const pool = [...envProxies, ...db.settings.proxyUrls];
  if (pool.length === 0) {
    return { url: null, masked: 'Direct (no proxy configured)' };
  }

  let selected: string;
  if (db.settings.proxyRotationMode === 'random') {
    selected = pool[crypto.randomInt(0, pool.length)];
  } else {
    selected = pool[db.proxyCursor % pool.length];
    db.proxyCursor = (db.proxyCursor + 1) % pool.length;
    saveDb(db);
  }
  return { url: selected, masked: maskProxyUrl(selected) };
}

export function getTechWorkspaceSnapshot(): TechWorkspaceResponse {
  const db = loadDb();
  const envProxies = getEnvProxyUrls();
  const combinedProxies = [...envProxies, ...db.settings.proxyUrls];
  const uniqueDomains = new Set(db.items.map((i) => i.sourceDomain)).size;
  const vendorStores = attachStoreStats(db);
  const lastScrapedAt =
    db.logs.find((l) => l.status === 'success')?.finishedAt ||
    db.items[0]?.scrapedAt ||
    null;

  return {
    vendorStores,
    catalog: [...db.items]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 250),
    logs: db.logs.slice(0, 60),
    settings: {
      minDelayMs: db.settings.minDelayMs,
      maxDelayMs: db.settings.maxDelayMs,
      respectRobotsTxt: db.settings.respectRobotsTxt,
      useAiParser: db.settings.useAiParser,
      proxyRotationMode: db.settings.proxyRotationMode,
      proxyCount: combinedProxies.length,
      maskedProxies: combinedProxies.map(maskProxyUrl),
      envProxyCount: envProxies.length,
    },
    stats: {
      totalItems: db.items.length,
      inStockCount: db.items.filter((i) => i.availability === 'In Stock').length,
      outOfStockCount: db.items.filter((i) => i.availability === 'Out of Stock').length,
      uniqueDomains,
      activeVendorStores: vendorStores.filter((s) => s.isActive).length,
      lastScrapedAt,
    },
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
  };
}
