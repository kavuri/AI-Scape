#!/usr/bin/env tsx
/**
 * Polite Plant Nursery Vendor Store Scraper & Crawler (CLI)
 *
 * Usage:
 *   Single URL(s):
 *     npx tsx scripts/scrape-nursery.ts <url1> [url2 ...] [--store=<vendorStoreId>] [--min-delay=2500] [--max-delay=6000]
 *
 *   Full vendor website crawl (same-domain, relevant product pages only):
 *     npx tsx scripts/scrape-nursery.ts --crawl https://example-nursery.com [--max-pages=15] [--store=<vendorStoreId>] [--min-delay=2500] [--max-delay=6000]
 */

import { getCatalogDbPath } from '../lib/server/catalogStore';
import { crawlVendorWebsite, scrapeNurseryUrl } from '../lib/server/nurseryScraper';

function parseArgs(argv: string[]) {
  const urls: string[] = [];
  let minDelayMs: number | undefined;
  let maxDelayMs: number | undefined;
  let crawl = false;
  let maxPages = 10;
  let vendorStoreId: string | undefined;

  for (const arg of argv) {
    if (arg === '--crawl') {
      crawl = true;
    } else if (arg.startsWith('--max-pages=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val >= 1) maxPages = Math.min(50, Math.round(val));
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
          '  npx tsx scripts/scrape-nursery.ts --crawl <vendor-website-url> [--max-pages=15] [--store=<id>]'
      );
      process.exit(0);
    } else if (arg.startsWith('http://') || arg.startsWith('https://')) {
      urls.push(arg);
    }
  }

  return { urls, crawl, maxPages, vendorStoreId, minDelayMs, maxDelayMs };
}

async function main() {
  const { urls, crawl, maxPages, vendorStoreId, minDelayMs, maxDelayMs } = parseArgs(
    process.argv.slice(2)
  );
  if (urls.length === 0) {
    console.error(
      'Please provide at least one nursery website or product URL.\n' +
        'Example: npx tsx scripts/scrape-nursery.ts --crawl https://example-nursery.com --max-pages=10'
    );
    process.exit(1);
  }

  console.log(`AI Scape Vendor Store Scraper — DB: ${getCatalogDbPath()}`);

  if (crawl) {
    const seedUrl = urls[0];
    console.log(`Mode: Relevant-only same-domain crawl (${maxPages} page limit) from ${seedUrl}`);
    const result = await crawlVendorWebsite({
      seedUrl,
      vendorStoreId,
      maxPages,
      overrideMinDelayMs: minDelayMs,
      overrideMaxDelayMs: maxDelayMs,
    });
    console.log(`\nVendor Store       : ${result.vendorStoreName} (${result.vendorStoreId})`);
    console.log(`Pages visited      : ${result.visitedCount}`);
    console.log(`Products saved     : ${result.savedItems.length}`);
    console.log(`Irrelevant skipped : ${result.skippedIrrelevantCount}`);
    console.log(`Blocked (robots)   : ${result.blockedCount}`);
    console.log(`Errors             : ${result.errorCount}`);
    for (const item of result.savedItems) {
      console.log(
        `  - ${item.productName} | ${item.price !== null ? `${item.currency} ${item.price}` : '—'} | ${item.availability}`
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
