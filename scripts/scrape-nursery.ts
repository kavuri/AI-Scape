#!/usr/bin/env tsx
/**
 * Polite Plant Nursery Vendor Store Scraper & Crawler (CLI)
 *
 * Usage:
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
 */

import { getCatalogDbPath } from '../lib/server/catalogStore';
import { crawlVendorWebsite, scrapeNurseryUrl } from '../lib/server/nurseryScraper';

function parseArgs(argv: string[]) {
  const urls: string[] = [];
  let minDelayMs: number | undefined;
  let maxDelayMs: number | undefined;
  let crawl = false;
  let fetchAll = false;
  let sitemapOnly = false;
  let maxPages = 500;
  let startOffset = 0;
  let batchSize = 50;
  let vendorStoreId: string | undefined;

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
          '  npx tsx scripts/scrape-nursery.ts <url1> [url2 ...] [--store=<id>] [--min-delay=2500] [--max-delay=6000]\n' +
          '  npx tsx scripts/scrape-nursery.ts --crawl <vendor-website-url> [--all | --max-pages=500] [--start=0] [--batch-size=50] [--sitemap-only] [--store=<id>] [--min-delay=2500] [--max-delay=6000]'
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
    maxPages,
    startOffset,
    batchSize,
    vendorStoreId,
    minDelayMs,
    maxDelayMs,
  };
}

async function main() {
  const {
    urls,
    crawl,
    fetchAll,
    sitemapOnly,
    maxPages,
    startOffset,
    batchSize,
    vendorStoreId,
    minDelayMs,
    maxDelayMs,
  } = parseArgs(process.argv.slice(2));
  if (urls.length === 0) {
    console.error(
      'Please provide at least one nursery website or product URL.\n' +
        'Example (full data): npx tsx scripts/scrape-nursery.ts --crawl https://www.urvann.com --all --min-delay=2500 --max-delay=6000'
    );
    process.exit(1);
  }

  console.log(`AI Scape Vendor Store Scraper — DB: ${getCatalogDbPath()}`);

  if (crawl) {
    const seedUrl = urls[0];
    console.log(
      `Mode: ${sitemapOnly ? 'Names & URLs only (sitemap)' : 'Full product data crawl'} ` +
        `(limit: ${fetchAll ? 'ALL up to 50,000' : maxPages}, start: ${startOffset}, batch: ${batchSize}) from ${seedUrl}`
    );

    const result = await crawlVendorWebsite({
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
