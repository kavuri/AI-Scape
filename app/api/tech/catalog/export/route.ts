import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/server/auth';
import {
  getCatalogErrorMeta,
  requireFirebaseIdToken,
  streamCatalogItems,
} from '@/lib/server/catalogStore';
import type {
  CatalogAvailabilityStatus,
  CatalogItemCategory,
  ScrapedPlantCatalogItem,
  VendorDataSourceType,
} from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ExportFormat = 'csv' | 'jsonl' | 'json';

const VALID_FORMATS: ReadonlyArray<ExportFormat> = ['csv', 'jsonl', 'json'];

const VALID_AVAILABILITIES: ReadonlyArray<CatalogAvailabilityStatus> = [
  'In Stock',
  'Low Stock',
  'Out of Stock',
  'Pre-Order',
  'Unknown',
];

const VALID_CATEGORIES: ReadonlyArray<CatalogItemCategory> = [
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

const VALID_ORIGINS: ReadonlyArray<VendorDataSourceType> = ['scraped', 'vendor_direct', 'manual'];

const CSV_HEADERS = [
  'ID',
  'Vendor Store',
  'Data Origin',
  'Extraction Method',
  'Product Name',
  'Botanical Name',
  'Category',
  'Pot / Bag Size',
  'Price',
  'MRP',
  'Currency',
  'Availability',
  'Source Domain',
  'Source URL',
  'Image URL',
  'Categories / Breadcrumbs',
  'Features',
  'Light',
  'Watering',
  'Placement',
  'Ideal Soil Mix',
  'Benefits',
  'Care Tips',
  'Description',
  'FAQs',
  'Scraped At',
  'Updated At',
] as const;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  // Protect spreadsheet users against formula injection when opening scraped text
  if (typeof value === 'string' && str.length > 0 && FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function findCareTip(item: ScrapedPlantCatalogItem, topic: string): string {
  if (!Array.isArray(item.careTips)) return '';
  const target = topic.toLowerCase();
  const hit = item.careTips.find((c) => String(c.topic || '').toLowerCase().includes(target));
  return hit ? hit.guidance : '';
}

function itemToCsvLine(item: ScrapedPlantCatalogItem): string {
  const benefitsText = Array.isArray(item.benefits)
    ? item.benefits.map((b) => `${b.title}: ${b.detail}`).join(' | ')
    : '';
  const careText = Array.isArray(item.careTips)
    ? item.careTips.map((c) => `${c.topic}: ${c.guidance}`).join(' | ')
    : '';
  const faqsText = Array.isArray(item.faqs)
    ? item.faqs.map((f) => `Q: ${f.question} A: ${f.answer}`).join(' | ')
    : '';

  return (
    [
      csvCell(item.id),
      csvCell(item.vendorStoreName),
      csvCell(item.dataOrigin),
      csvCell(item.extractionMethod),
      csvCell(item.productName),
      csvCell(item.botanicalName || ''),
      csvCell(item.category),
      csvCell(item.potOrBagSize || ''),
      item.price === null || item.price === undefined ? '""' : String(item.price),
      item.mrp === null || item.mrp === undefined ? '""' : String(item.mrp),
      csvCell(item.currency || 'INR'),
      csvCell(item.availability),
      csvCell(item.sourceDomain),
      csvCell(item.sourceUrl),
      csvCell(item.imageUrl || ''),
      csvCell(Array.isArray(item.breadcrumbs) ? item.breadcrumbs.join(' > ') : ''),
      csvCell(Array.isArray(item.features) ? item.features.join(' | ') : ''),
      csvCell(findCareTip(item, 'light')),
      csvCell(findCareTip(item, 'watering')),
      csvCell(findCareTip(item, 'placement')),
      csvCell(item.idealSoilMix || ''),
      csvCell(benefitsText),
      csvCell(careText),
      csvCell(item.description || ''),
      csvCell(faqsText),
      csvCell(item.scrapedAt || ''),
      csvCell(item.updatedAt || ''),
    ].join(',') + '\n'
  );
}

function safeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export async function GET(req: Request) {
  const auth = requireRole(req, ['tech', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const url = new URL(req.url);
  const rawFormat = (url.searchParams.get('format') || 'csv').toLowerCase();
  const format: ExportFormat = VALID_FORMATS.includes(rawFormat as ExportFormat)
    ? (rawFormat as ExportFormat)
    : 'csv';

  const search = (url.searchParams.get('search') || '').trim().slice(0, 200);
  const rawAvail = url.searchParams.get('availability') || 'all';
  const rawCategory = (url.searchParams.get('category') || 'all').toLowerCase();
  const vendorStoreId = (url.searchParams.get('vendorStoreId') || 'all').trim().slice(0, 100);
  const rawOrigin = url.searchParams.get('dataOrigin') || 'all';

  const availability: CatalogAvailabilityStatus | 'all' = VALID_AVAILABILITIES.includes(
    rawAvail as CatalogAvailabilityStatus
  )
    ? (rawAvail as CatalogAvailabilityStatus)
    : 'all';

  const category =
    rawCategory !== 'all' && VALID_CATEGORIES.includes(rawCategory as CatalogItemCategory)
      ? rawCategory
      : 'all';

  const dataOrigin: VendorDataSourceType | 'all' = VALID_ORIGINS.includes(
    rawOrigin as VendorDataSourceType
  )
    ? (rawOrigin as VendorDataSourceType)
    : 'all';

  const dateStamp = new Date().toISOString().slice(0, 10);
  const scopeSlug = vendorStoreId !== 'all' ? safeSlug(vendorStoreId) || 'store' : 'all';
  const filename = `ai-scape-catalog-${scopeSlug}-${dateStamp}.${format}`;

  const contentType =
    format === 'csv'
      ? 'text/csv; charset=utf-8'
      : format === 'jsonl'
      ? 'application/x-ndjson; charset=utf-8'
      : 'application/json; charset=utf-8';

  const encoder = new TextEncoder();
  const FLUSH_BATCH_BYTES = 64 * 1024;
  const abortController = new AbortController();

  if (req.signal) {
    if (req.signal.aborted) {
      abortController.abort();
    } else {
      req.signal.addEventListener('abort', () => abortController.abort(), { once: true });
    }
  }

  const filterParams = {
    search,
    availability,
    category,
    vendorStoreId,
    dataOrigin,
  };

  let idToken: string;
  try {
    idToken = requireFirebaseIdToken(req);
  } catch (err) {
    const meta = getCatalogErrorMeta(err);
    return NextResponse.json(meta.body, { status: meta.status });
  }

  const iterator = streamCatalogItems(idToken, filterParams, abortController.signal);
  let headerSent = false;
  let wroteFirstJson = false;
  let finished = false;

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (finished || abortController.signal.aborted) {
        try {
          controller.close();
        } catch {
          // already closed
        }
        return;
      }

      const chunks: string[] = [];
      let bufferedChars = 0;

      if (!headerSent) {
        headerSent = true;
        if (format === 'csv') {
          // UTF-8 BOM ensures Excel opens ₹ and Indian-language text accurately
          const header = `\uFEFF${CSV_HEADERS.map(csvCell).join(',')}\n`;
          chunks.push(header);
          bufferedChars += header.length;
        } else if (format === 'json') {
          chunks.push('[\n');
          bufferedChars += 2;
        }
      }

      try {
        // Pull-based streaming respects client download speed & prevents RAM buildup
        while (bufferedChars < FLUSH_BATCH_BYTES) {
          if (abortController.signal.aborted) {
            finished = true;
            break;
          }
          const { value: item, done } = await iterator.next();
          if (done) {
            finished = true;
            if (format === 'json') {
              chunks.push(wroteFirstJson ? '\n]\n' : ']\n');
            }
            break;
          }

          let line: string;
          if (format === 'csv') {
            line = itemToCsvLine(item);
          } else if (format === 'jsonl') {
            line = JSON.stringify(item) + '\n';
          } else {
            line = (wroteFirstJson ? ',\n' : '') + JSON.stringify(item);
            wroteFirstJson = true;
          }

          chunks.push(line);
          bufferedChars += line.length;
        }

        if (chunks.length > 0 && !abortController.signal.aborted) {
          controller.enqueue(encoder.encode(chunks.join('')));
        }

        if (finished) {
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      } catch (err) {
        finished = true;
        await iterator.return?.().catch(() => {});
        if (!abortController.signal.aborted) {
          controller.error(err);
        }
      }
    },
    async cancel() {
      finished = true;
      abortController.abort();
      await iterator.return?.().catch(() => {});
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
