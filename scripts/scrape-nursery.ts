#!/usr/bin/env tsx
/**
 * Polite Plant Nursery Vendor Store Scraper & Crawler (CLI)
 *
 * Writes directly to the shared Firestore catalog datastore using a Firebase
 * Auth Google ID token belonging to the catalog owner/admin account.
 *
 * Usage:
 *   Set token via env var (recommended so it is not stored in shell history):
 *     export FIREBASE_ID_TOKEN="<copy from Tech Console>"
 *
 *   Or pass --id-token="<token>".
 *
 *   Single URL(s):
 *     npx tsx scripts/scrape-nursery.ts <url1> [url2 ...] [--store=<vendorStoreId>] [--min-delay=2500] [--max-delay=6000]
 *
 *   Full vendor website crawl with full product details (resumable, polite random delays):
 *     npx tsx scripts/scrape-nursery.ts --crawl https://www.urvann.com --all --min-delay=2500 --max-delay=6000
 *
 *   Resume a large crawl from a specific offset:
 *     npx tsx scripts/scrape-nursery.ts --crawl https://www.urvann.com --all --start=5000 --min-delay=2500 --max-delay=6000
 *
 *   Fast names/URLs-only sitemap import (skips prices, features, and care tips):
 *     npx tsx scripts/scrape-nursery.ts --crawl https://www.urvann.com --all --sitemap-only
 *
 *   One-time migration of legacy local data/nursery_catalog.json into Firestore:
 *     npx tsx scripts/scrape-nursery.ts --migrate-local [--file=data/nursery_catalog.json]
 */

import fs from 'node:fs';
import path from 'node:path';
import type { ScrapedPlantCatalogItem, VendorStore } from '../lib/types';
import {
  bulkUpsertCatalogItems,
  ensureVendorStoreForUrl,
  getCatalogDbPath,
} from '../lib/server/catalogStore';
import { crawlVendorWebsite, scrapeNurseryUrl } from '../lib/server/nurseryScraper';

function parseArgs(argv: string[]) {
  const urls: string[] = [];
  let minDelayMs: number | undefined;
  let maxDelayMs: number | undefined;
  let crawl = false;
  let fetchAll = false;
  let sitemapOnly = false;
  let migrateLocal = false;
  let migrateFile = 'data/nursery_catalog.json';
  let maxPages = 500;
  let startOffset = 0;
  let batchSize = 50;
  let vendorStoreId: string | undefined;
  let idToken = process.env.FIREBASE_ID_TOKEN?.trim() || '';

  for (const arg of argv) {
    if (arg === '--crawl') {
      crawl = true;
    } else if (arg === '--all') {
      crawl = true;
      fetchAll = true;
      maxPages = 50000;
    } else if (arg === '--sitemap-only') {
      crawl = true;
      sitemapOnly = true;
    } else if (arg === '--migrate-local') {
      migrateLocal = true;
    } else if (arg.startsWith('--file=')) {
      const val = arg.slice('--file='.length).trim();
      if (val) migrateFile = val;
    } else if (arg.startsWith('--id-token=')) {
      const val = arg.slice('--id-token='.length).trim();
      if (val) idToken = val;
    } else if (arg.startsWith('--max-pages=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val >= 1) maxPages = Math.min(50000, Math.round(val));
    } else if (arg.startsWith('--start=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val >= 0) startOffset = Math.round(val);
    } else if (arg.startsWith('--batch-size=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val >= 1) batchSize = Math.min(50, Math.round(val));
    } else if (arg.startsWith('--store=')) {
      const val = arg.split('=')[1]?.trim();
      if (val) vendorStoreId = val;
    } else if (arg.startsWith('--min-delay=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val >= 1000) minDelayMs = Math.round(val);
    } else if (arg.startsWith('--max-delay=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val >= 1000) maxDelayMs = Math.round(val);
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage:\n' +
          '  FIREBASE_ID_TOKEN="<token>" npx tsx scripts/scrape-nursery.ts <url1> [url2 ...] [--store=<id>] [--min-delay=2500] [--max-delay=6000]\n' +
          '  FIREBASE_ID_TOKEN="<token>" npx tsx scripts/scrape-nursery.ts --crawl <vendor-website-url> [--all | --max-pages=500] [--start=0] [--batch-size=50] [--sitemap-only] [--store=<id>] [--min-delay=2500] [--max-delay=6000]\n' +
          '  FIREBASE_ID_TOKEN="<token>" npx tsx scripts/scrape-nursery.ts --migrate-local [--file=data/nursery_catalog.json]'
      );
      process.exit(0);
    } else if (arg.startsWith('http://') || arg.startsWith('https://')) {
      urls.push(arg);
    }
  }

  return {
    urls,
    crawl,
    fetchAll,
    sitemapOnly,
    migrateLocal,
    migrateFile,
    maxPages,
    startOffset,
    batchSize,
    vendorStoreId,
    minDelayMs,
    maxDelayMs,
    idToken,
  };
}

function requireCliToken(token: string): string {
  if (!token || token.length < 40) {
    console.error(
      'Missing Firebase ID token.\n' +
        'Sign in with Google inside the AI Scape Tech Console, click "Copy CLI Token",\n' +
        'and run again with FIREBASE_ID_TOKEN="<token>" (or --id-token="<token>").'
    );
    process.exit(1);
  }
  return token;
}

async function migrateLocalFile(idToken: string, filePath: string, batchSize: number) {
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    console.error(`Local catalog file not found: ${resolved}`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8')) as {
    vendorStores?: VendorStore[];
    items?: ScrapedPlantCatalogItem[];
  };

  const stores = Array.isArray(raw.vendorStores) ? raw.vendorStores : [];
  const items = Array.isArray(raw.items) ? raw.items : [];
  console.log(
    `Migrating ${stores.length} vendor store(s) and ${items.length.toLocaleString('en-IN')} item(s) from ${resolved} -> ${getCatalogDbPath()}`
  );

  const storeMap = new Map<string, string>();
  for (const st of stores) {
    const ensured = await ensureVendorStoreForUrl(idToken, st.websiteUrl, st.id);
    storeMap.set(st.id, ensured.id);
    console.log(`  [store] ${ensured.name} (${ensured.id})`);
  }

  // Group items by target Firestore store ID
  const byStore = new Map<string, ScrapedPlantCatalogItem[]>();
  for (const item of items) {
    if (!item || !item.sourceUrl) continue;
    let targetStoreId = storeMap.get(item.vendorStoreId);
    if (!targetStoreId) {
      const ensured = await ensureVendorStoreForUrl(idToken, item.sourceUrl, item.vendorStoreId);
      targetStoreId = ensured.id;
      storeMap.set(item.vendorStoreId, targetStoreId);
    }
    const list = byStore.get(targetStoreId) || [];
    list.push(item);
    byStore.set(targetStoreId, list);
  }

  let totalUploaded = 0;
  const chunkSize = Math.max(1, Math.min(50, batchSize));
  for (const [targetStoreId, storeItems] of byStore.entries()) {
    for (let i = 0; i < storeItems.length; i += chunkSize) {
      const slice = storeItems.slice(i, i + chunkSize).map((item) => {
        const {
          id,
          updatedAt: _updatedAt,
          vendorStoreId: _vendorStoreId,
          vendorStoreName: _vendorStoreName,
          ...rest
        } = item;
        return { ...rest, id };
      });
      const res = await bulkUpsertCatalogItems(idToken, targetStoreId, slice);
      totalUploaded += res.savedCount;
      console.log(
        `  [upload] ${targetStoreId}: ${Math.min(i + chunkSize, storeItems.length).toLocaleString('en-IN')}/${storeItems.length.toLocaleString('en-IN')} saved`
      );
    }
  }

  console.log(`\nMigration complete — uploaded ${totalUploaded.toLocaleString('en-IN')} catalog item(s) to Firestore.`);
}

async function main() {
  const {
    urls,
    crawl,
    fetchAll,
    sitemapOnly,
    migrateLocal,
    migrateFile,
    maxPages,
    startOffset,
    batchSize,
    vendorStoreId,
    minDelayMs,
    maxDelayMs,
    idToken,
  } = parseArgs(process.argv.slice(2));

  if (migrateLocal) {
    const token = requireCliToken(idToken);
    await migrateLocalFile(token, migrateFile, batchSize);
    return;
  }

  if (urls.length === 0) {
    console.error(
      'Please provide at least one nursery website or product URL (or pass --migrate-local).\n' +
        'Example (full data): FIREBASE_ID_TOKEN="<token>" npx tsx scripts/scrape-nursery.ts --crawl https://www.urvann.com --all --min-delay=2500 --max-delay=6000'
    );
    process.exit(1);
  }

  const token = requireCliToken(idToken);
  console.log(`AI Scape Vendor Store Scraper — DB: ${getCatalogDbPath()}`);

  if (crawl) {
    const seedUrl = urls[0];
    console.log(
      `Mode: ${sitemapOnly ? 'Names & URLs only (sitemap)' : 'Full product data crawl'} ` +
        `(limit: ${fetchAll ? 'ALL up to 50,000' : maxPages}, start: ${startOffset}, batch: ${batchSize}) from ${seedUrl}`
    );

    const result = await crawlVendorWebsite({
      idToken: token,
      seedUrl,
      vendorStoreId,
      maxPages,
      fetchAll,
      sitemapOnly,
      startOffset,
      batchSize,
      overrideMinDelayMs: minDelayMs,
      overrideMaxDelayMs: maxDelayMs,
      onProgress: (evt) => {
        if (
          evt.status === 'discover' ||
          evt.status === 'spa_detected' ||
          evt.status === 'sitemap_index'
        ) {
          console.log(`  [*] ${evt.message}`);
        } else if (evt.status === 'storefront_api') {
          console.log(`  [${evt.current.toLocaleString('en-IN')}/${evt.total.toLocaleString('en-IN')}] ${evt.message}`);
        } else {
          console.log(`  [${evt.current}/${evt.total}] ${evt.message}`);
        }
      },
    });

    console.log(`\nVendor Store       : ${result.vendorStoreName} (${result.vendorStoreId})`);
    console.log(`Sitemap URLs found : ${result.sitemapProductCount.toLocaleString('en-IN')}`);
    console.log(`Pages processed    : ${result.visitedCount.toLocaleString('en-IN')}`);
    console.log(`Products saved     : ${result.savedCount.toLocaleString('en-IN')}`);
    console.log(`Irrelevant skipped : ${result.skippedIrrelevantCount.toLocaleString('en-IN')}`);
    console.log(`Blocked (robots)   : ${result.blockedCount.toLocaleString('en-IN')}`);
    console.log(`Errors             : ${result.errorCount.toLocaleString('en-IN')}`);
    if (result.spaDetected && sitemapOnly) {
      console.log(
        '\nNote: You ran with --sitemap-only, so only names, sizes, images, and URLs were imported.\n' +
          'Remove --sitemap-only to fetch full prices, stock, features, descriptions, and care tips.'
      );
    } else if (result.spaDetected) {
      console.log(
        '\nNote: This site renders prices and stock in client-side JavaScript.\n' +
          'Where a public storefront catalog API is not supported, only sitemap URLs and names were imported.'
      );
    }
    return;
  }

  let success = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    console.log(`\n[${i + 1}/${urls.length}] Checking ${url}`);
    const { item, log } = await scrapeNurseryUrl({
      idToken: token,
      url,
      vendorStoreId,
      overrideMinDelayMs: minDelayMs,
      overrideMaxDelayMs: maxDelayMs,
    });

    if (log.status === 'success' && item) {
      success++;
      console.log(`  Store      : ${item.vendorStoreName}`);
      console.log(`  Product    : ${item.productName}`);
      console.log(
        `  Price      : ${item.price !== null ? `${item.currency} ${item.price}` : 'Not listed'} | ${item.availability}`
      );
      console.log(`  Delay/Proxy: ${log.delayAppliedMs} ms | ${log.proxyUsed}`);
    } else if (log.status === 'blocked_robots' || log.status === 'skipped_irrelevant') {
      skipped++;
      console.log(`  Skipped    : ${log.message}`);
    } else {
      failed++;
      console.log(`  Error      : ${log.message}`);
    }
  }

  console.log(`\nDone — saved: ${success}, skipped: ${skipped}, errors: ${failed}`);
  if (failed > 0 && success === 0) process.exit(1);
}

main().catch((err) => {
  console.error('Fatal scraper error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
