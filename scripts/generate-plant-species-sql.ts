#!/usr/bin/env tsx
/**
 * Builds both:
 *  1. public/downloads/plant_species_schema_and_seed.sql  (Downloadable PostgreSQL + pgvector SQL DDL + idempotent seed)
 *  2. public/downloads/plant_species_bootstrap.json       (Compact structured seed consumed by idempotent server bootstrap)
 *
 * Reads the uploaded CSV (public/assets/aistudio/ai-scape-catalog-all-2026-12-21_9bd45f62.csv),
 * merges any real scraped prices from data/nursery_catalog.json, maps EVERY vendor plant listing
 * to a canonical species_id in plant_species, and computes 768-dim search embeddings via gemini-embedding-2.
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  buildSpeciesEmbeddingText,
  CURATED_PLANT_SPECIES,
  inferSupplyTags,
  matchProductToCuratedSpecies,
} from '../src/db/plantTaxonomy.ts';

const CSV_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/ai-scape-catalog-all-2026-12-21_9bd45f62.csv'
);
const LOCAL_CATALOG_PATH = path.resolve(process.cwd(), 'data/nursery_catalog.json');
const OUT_DIR = path.resolve(process.cwd(), 'public/downloads');
const SQL_OUT_PATH = path.join(OUT_DIR, 'plant_species_schema_and_seed.sql');
const JSON_OUT_PATH = path.join(OUT_DIR, 'plant_species_bootstrap.json');

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  for (; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      // ignore
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function sqlEscape(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  return `'${val.replace(/'/g, "''")}'`;
}

function sqlTextArray(arr: string[] | null | undefined): string {
  if (!arr || arr.length === 0) return `'{}'::text[]`;
  const inner = arr.map((v) => sqlEscape(v)).join(', ');
  return `ARRAY[${inner}]::text[]`;
}

function sqlBool(val: boolean | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  return val ? 'TRUE' : 'FALSE';
}

function sqlNum(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'NULL';
  return String(Number(val.toFixed(2)));
}

function sqlVector(vec: number[] | null | undefined): string {
  if (!vec || vec.length !== 768) return 'NULL';
  return `'[${vec.map((n) => Number(n.toFixed(6))).join(',')}]'::vector`;
}

async function generateSpeciesEmbeddings(
  texts: string[]
): Promise<Array<number[] | null>> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('GEMINI_API_KEY not set — leaving search_embedding NULL in offline build.');
    return texts.map(() => null);
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const results: Array<number[] | null> = new Array(texts.length).fill(null);
  const batchSize = 10;

  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      slice.map(async (text) => {
        const res = await ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: text,
          config: { outputDimensionality: 768 },
        });
        const values = res.embeddings?.[0]?.values;
        return Array.isArray(values) && values.length === 768 ? values : null;
      })
    );
    settled.forEach((entry, offset) => {
      if (entry.status === 'fulfilled' && entry.value) {
        results[i + offset] = entry.value;
      } else if (entry.status === 'rejected') {
        console.warn(`Embedding failed at index ${i + offset}:`, entry.reason);
      }
    });
  }
  return results;
}

function normalizeStoreId(domain: string): string {
  const clean = domain
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `store_${clean || 'vendor'}`;
}

async function main() {
  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`CSV file not found at ${CSV_PATH}`);
  }

  const rawCsv = fs.readFileSync(CSV_PATH, 'utf8');
  const parsed = parseCsv(rawCsv);
  const dataRows = parsed.slice(1).filter((r) => r.length >= 14 && r[0]?.trim());
  console.log(`Parsed ${dataRows.length.toLocaleString()} rows from CSV.`);

  // Merge any real scraped prices from local nursery_catalog.json if present
  const localPriceByUrl = new Map<
    string,
    { price: number | null; mrp: number | null; availability: string; botanicalName?: string }
  >();
  if (fs.existsSync(LOCAL_CATALOG_PATH)) {
    try {
      const localJson = JSON.parse(fs.readFileSync(LOCAL_CATALOG_PATH, 'utf8')) as {
        items?: Array<{
          sourceUrl?: string;
          price?: number | null;
          mrp?: number | null;
          availability?: string;
          botanicalName?: string;
        }>;
      };
      for (const item of localJson.items || []) {
        if (item.sourceUrl && item.price !== null && item.price !== undefined && item.price > 0) {
          localPriceByUrl.set(item.sourceUrl.trim(), {
            price: Number(item.price),
            mrp: item.mrp !== null && item.mrp !== undefined ? Number(item.mrp) : null,
            availability: item.availability || 'In Stock',
            botanicalName: item.botanicalName,
          });
        }
      }
      console.log(`Loaded ${localPriceByUrl.size} real priced records from nursery_catalog.json.`);
    } catch {
      // ignore optional local file
    }
  }

  // Generate 768-dim embeddings for every curated species
  console.log(`Generating 768-dim embeddings for ${CURATED_PLANT_SPECIES.length} canonical species...`);
  const embeddingTexts = CURATED_PLANT_SPECIES.map((sp) => buildSpeciesEmbeddingText(sp));
  const embeddings = await generateSpeciesEmbeddings(embeddingTexts);
  const embeddedCount = embeddings.filter(Boolean).length;
  console.log(`Generated ${embeddedCount}/${CURATED_PLANT_SPECIES.length} real 768-dim vectors.`);

  const speciesSeed = CURATED_PLANT_SPECIES.map((sp, idx) => ({
    speciesId: sp.speciesId,
    commonName: sp.commonName,
    aliases: sp.aliases,
    lightNeeds: sp.lightNeeds,
    avoidConditions: sp.avoidConditions,
    waterFrequency: sp.waterFrequency,
    humidityNeed: sp.humidityNeed,
    petSafe: sp.petSafe,
    difficulty: sp.difficulty,
    balconySuitable: sp.balconySuitable,
    recommendedSupplyTags: sp.recommendedSupplyTags,
    careGuide: sp.careGuide,
    searchEmbedding: embeddings[idx],
  }));

  // Extract vendor stores + link EVERY plant row to a canonical species_id
  const storesMap = new Map<
    string,
    { storeId: string; name: string; domain: string; websiteUrl: string; dataSourceType: string }
  >();
  const plantListings: Array<{
    listingId: string;
    vendorStoreId: string;
    speciesId: string;
    productName: string;
    category: string;
    potOrBagSize: string | null;
    price: number | null;
    mrp: number | null;
    currency: string;
    quantityAvailable: number;
    availabilityStatus: string;
    sourceUrl: string;
    imageUrl: string | null;
    dataOrigin: string;
    extractionMethod: string;
  }> = [];

  const supplyListings: Array<{
    listingId: string;
    vendorStoreId: string;
    productName: string;
    category: string;
    supplyTags: string[];
    potOrBagSize: string | null;
    price: number | null;
    mrp: number | null;
    currency: string;
    quantityAvailable: number;
    availabilityStatus: string;
    sourceUrl: string;
    imageUrl: string | null;
    dataOrigin: string;
  }> = [];

  const seenListingIds = new Set<string>();
  const speciesCounts = new Map<string, number>();

  for (const row of dataRows) {
    const listingId = row[0].trim();
    if (!listingId || seenListingIds.has(listingId)) continue;
    seenListingIds.add(listingId);

    const storeName = row[1]?.trim() || 'Urvann Online Nursery';
    const dataOrigin = row[2]?.trim() || 'scraped';
    const extractionMethod = row[3]?.trim() || 'sitemap_index';
    const productName = row[4]?.trim() || '';
    const botanicalName = row[5]?.trim() || '';
    const category = (row[6]?.trim() || 'plant').toLowerCase();
    const potOrBagSize = row[7]?.trim() || null;
    const rawPrice = row[8]?.trim() ? Number(row[8].trim()) : null;
    const rawMrp = row[9]?.trim() ? Number(row[9].trim()) : null;
    const currency = row[10]?.trim() || 'INR';
    const rawAvail = row[11]?.trim() || 'Unknown';
    const domain = (row[12]?.trim() || 'www.urvann.com').toLowerCase();
    const sourceUrl = row[13]?.trim() || `https://${domain}`;
    const imageUrl = row[14]?.trim() || null;

    if (!productName) continue;

    const storeId = normalizeStoreId(domain);
    if (!storesMap.has(storeId)) {
      storesMap.set(storeId, {
        storeId,
        name: storeName,
        domain,
        websiteUrl: `https://${domain}`,
        dataSourceType: dataOrigin === 'vendor_direct' ? 'vendor_direct' : 'scraped',
      });
    }

    const merged = localPriceByUrl.get(sourceUrl);
    const price =
      rawPrice !== null && Number.isFinite(rawPrice) && rawPrice > 0
        ? rawPrice
        : merged?.price ?? null;
    const mrp =
      rawMrp !== null && Number.isFinite(rawMrp) && rawMrp > 0
        ? rawMrp
        : merged?.mrp ?? null;
    const availabilityStatus =
      rawAvail !== 'Unknown' ? rawAvail : merged?.availability || rawAvail;
    const quantityAvailable = availabilityStatus === 'Out of Stock' ? 0 : 1;

    if (category === 'plant') {
      const matched = matchProductToCuratedSpecies(
        productName,
        botanicalName || merged?.botanicalName
      );
      speciesCounts.set(matched.speciesId, (speciesCounts.get(matched.speciesId) || 0) + 1);
      plantListings.push({
        listingId,
        vendorStoreId: storeId,
        speciesId: matched.speciesId,
        productName,
        category,
        potOrBagSize,
        price,
        mrp,
        currency,
        quantityAvailable,
        availabilityStatus,
        sourceUrl,
        imageUrl,
        dataOrigin,
        extractionMethod,
      });
    } else {
      supplyListings.push({
        listingId,
        vendorStoreId: storeId,
        productName,
        category,
        supplyTags: inferSupplyTags(productName, category),
        potOrBagSize,
        price,
        mrp,
        currency,
        quantityAvailable,
        availabilityStatus,
        sourceUrl,
        imageUrl,
        dataOrigin,
      });
    }
  }

  // Also ensure any priced plant items from data/nursery_catalog.json not in CSV are included
  if (fs.existsSync(LOCAL_CATALOG_PATH)) {
    const localJson = JSON.parse(fs.readFileSync(LOCAL_CATALOG_PATH, 'utf8')) as {
      items?: Array<{
        id: string;
        vendorStoreName?: string;
        sourceDomain?: string;
        sourceUrl?: string;
        productName?: string;
        botanicalName?: string;
        category?: string;
        potOrBagSize?: string;
        price?: number | null;
        mrp?: number | null;
        currency?: string;
        availability?: string;
        imageUrl?: string;
        dataOrigin?: string;
        extractionMethod?: string;
      }>;
    };
    for (const item of localJson.items || []) {
      if (!item.id || seenListingIds.has(item.id) || !item.productName || !item.sourceUrl) continue;
      if ((item.category || 'plant').toLowerCase() !== 'plant') continue;
      if (item.price === null || item.price === undefined || item.price <= 0) continue;

      seenListingIds.add(item.id);
      const domain = (item.sourceDomain || 'www.urvann.com').toLowerCase();
      const storeId = normalizeStoreId(domain);
      if (!storesMap.has(storeId)) {
        storesMap.set(storeId, {
          storeId,
          name: item.vendorStoreName || 'Urvann Online Nursery',
          domain,
          websiteUrl: `https://${domain}`,
          dataSourceType: 'scraped',
        });
      }
      const matched = matchProductToCuratedSpecies(item.productName, item.botanicalName);
      speciesCounts.set(matched.speciesId, (speciesCounts.get(matched.speciesId) || 0) + 1);
      plantListings.push({
        listingId: item.id,
        vendorStoreId: storeId,
        speciesId: matched.speciesId,
        productName: item.productName,
        category: 'plant',
        potOrBagSize: item.potOrBagSize || null,
        price: Number(item.price),
        mrp: item.mrp !== null && item.mrp !== undefined ? Number(item.mrp) : null,
        currency: item.currency || 'INR',
        quantityAvailable: item.availability === 'Out of Stock' ? 0 : 1,
        availabilityStatus: item.availability || 'In Stock',
        sourceUrl: item.sourceUrl,
        imageUrl: item.imageUrl || null,
        dataOrigin: item.dataOrigin || 'scraped',
        extractionMethod: item.extractionMethod || 'storefront_api',
      });
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Write compact JSON bootstrap file
  const bootstrapPayload = {
    generatedAt: new Date().toISOString(),
    sourceCsv: 'ai-scape-catalog-all-2026-12-21_9bd45f62.csv',
    stats: {
      speciesCount: speciesSeed.length,
      vendorStoreCount: storesMap.size,
      plantListingCount: plantListings.length,
      supplyListingCount: supplyListings.length,
      pricedPlantListingCount: plantListings.filter((p) => p.price !== null && p.price > 0).length,
    },
    vendorStores: Array.from(storesMap.values()),
    plantSpecies: speciesSeed,
    vendorPlantListings: plantListings,
    vendorSupplyListings: supplyListings,
  };

  fs.writeFileSync(JSON_OUT_PATH, JSON.stringify(bootstrapPayload));
  console.log(
    `Wrote ${JSON_OUT_PATH} (${(fs.statSync(JSON_OUT_PATH).size / 1024 / 1024).toFixed(2)} MB)`
  );

  // 2. Write downloadable PostgreSQL + pgvector SQL schema + idempotent seed file
  const sqlStream = fs.createWriteStream(SQL_OUT_PATH, { encoding: 'utf8' });

  const headerSql = `-- ============================================================================
-- AI Scape Plant Species & Linked Vendor Catalog (PostgreSQL + pgvector)
-- Generated: ${new Date().toISOString()}
-- Source CSV: ai-scape-catalog-all-2026-12-21_9bd45f62.csv
-- Canonical plant_species rows : ${speciesSeed.length}
-- Linked vendor_plant_listings : ${plantListings.length.toLocaleString('en-US')}
-- Linked vendor_supply_listings: ${supplyListings.length.toLocaleString('en-US')}
-- Idempotent: Safe to re-run (uses CREATE IF NOT EXISTS + ON CONFLICT DO NOTHING)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS plant_species (
  species_id TEXT PRIMARY KEY,              -- e.g., 'dypsis_lutescens'
  common_name TEXT NOT NULL,                -- 'Areca Palm'
  aliases TEXT[],                           -- ['Butterfly Palm', 'Areka tale', 'Supaaree taad']

  -- 1. HARD FILTER COLUMNS (Fast SQL filtering, zero LLM cost)
  light_needs TEXT[],                       -- ['bright_indirect', 'morning_sun']
  avoid_conditions TEXT[],                  -- ['harsh_afternoon_sun', 'frost']
  water_frequency TEXT,                     -- 'moderate' | 'low' | 'high'
  humidity_need TEXT,                       -- 'high' | 'medium' | 'low'
  pet_safe BOOLEAN,                         -- true / false / NULL (unknown)
  difficulty TEXT,                          -- 'beginner' | 'intermediate' | 'expert'
  balcony_suitable BOOLEAN,                 -- true
  recommended_supply_tags TEXT[],           -- ['cocopeat', 'vermicompost', 'neem_oil']

  -- 2. CLEAN CARE SUMMARY (Passed to LLM + embedded for vector search)
  care_guide JSONB,                         -- Structured care bullets
  search_embedding VECTOR(768)              -- Vector of name + aliases + care summary
);

CREATE TABLE IF NOT EXISTS vendor_stores (
  store_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT NOT NULL UNIQUE,
  website_url TEXT NOT NULL,
  data_source_type TEXT NOT NULL DEFAULT 'scraped',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendor_plant_listings (
  listing_id TEXT PRIMARY KEY,
  vendor_store_id TEXT NOT NULL REFERENCES vendor_stores(store_id) ON DELETE CASCADE,
  species_id TEXT NOT NULL REFERENCES plant_species(species_id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'plant',
  pot_or_bag_size TEXT,
  price NUMERIC(10, 2),
  mrp NUMERIC(10, 2),
  currency TEXT NOT NULL DEFAULT 'INR',
  quantity_available INTEGER NOT NULL DEFAULT 1,
  availability_status TEXT NOT NULL DEFAULT 'Unknown',
  source_url TEXT NOT NULL,
  image_url TEXT,
  data_origin TEXT NOT NULL DEFAULT 'scraped',
  extraction_method TEXT NOT NULL DEFAULT 'sitemap_index',
  scraped_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendor_supply_listings (
  listing_id TEXT PRIMARY KEY,
  vendor_store_id TEXT NOT NULL REFERENCES vendor_stores(store_id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  category TEXT NOT NULL,
  supply_tags TEXT[] DEFAULT '{}'::text[],
  pot_or_bag_size TEXT,
  price NUMERIC(10, 2),
  mrp NUMERIC(10, 2),
  currency TEXT NOT NULL DEFAULT 'INR',
  quantity_available INTEGER NOT NULL DEFAULT 1,
  availability_status TEXT NOT NULL DEFAULT 'Unknown',
  source_url TEXT NOT NULL,
  image_url TEXT,
  data_origin TEXT NOT NULL DEFAULT 'scraped',
  scraped_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Indexes for fast hard-filtering, vector search, and vendor price aggregation
CREATE INDEX IF NOT EXISTS idx_plant_species_water_freq ON plant_species (water_frequency);
CREATE INDEX IF NOT EXISTS idx_plant_species_difficulty ON plant_species (difficulty);
CREATE INDEX IF NOT EXISTS idx_plant_species_pet_safe ON plant_species (pet_safe);
CREATE INDEX IF NOT EXISTS idx_plant_species_balcony_suitable ON plant_species (balcony_suitable);
CREATE INDEX IF NOT EXISTS idx_plant_species_light_needs_gin ON plant_species USING GIN (light_needs);
CREATE INDEX IF NOT EXISTS idx_plant_species_avoid_gin ON plant_species USING GIN (avoid_conditions);
CREATE INDEX IF NOT EXISTS idx_plant_species_aliases_gin ON plant_species USING GIN (aliases);
CREATE INDEX IF NOT EXISTS idx_plant_species_supply_tags_gin ON plant_species USING GIN (recommended_supply_tags);
CREATE INDEX IF NOT EXISTS idx_vendor_plant_listings_species_id ON vendor_plant_listings (species_id);
CREATE INDEX IF NOT EXISTS idx_vendor_plant_listings_store_id ON vendor_plant_listings (vendor_store_id);
CREATE INDEX IF NOT EXISTS idx_vendor_plant_listings_price ON vendor_plant_listings (species_id, price);

-- Aggregated view exposing average vendor price & stock per plant_species entry
CREATE OR REPLACE VIEW plant_species_vendor_pricing AS
SELECT
  ps.species_id,
  ps.common_name,
  COUNT(vpl.listing_id)::INTEGER AS vendor_listing_count,
  COUNT(vpl.price) FILTER (WHERE vpl.price IS NOT NULL AND vpl.price > 0)::INTEGER AS priced_listing_count,
  ROUND(AVG(vpl.price) FILTER (WHERE vpl.price IS NOT NULL AND vpl.price > 0), 2) AS avg_vendor_price,
  MIN(vpl.price) FILTER (WHERE vpl.price IS NOT NULL AND vpl.price > 0) AS min_vendor_price,
  MAX(vpl.price) FILTER (WHERE vpl.price IS NOT NULL AND vpl.price > 0) AS max_vendor_price,
  COALESCE(SUM(vpl.quantity_available), 0)::INTEGER AS total_vendor_quantity
FROM plant_species ps
LEFT JOIN vendor_plant_listings vpl ON vpl.species_id = ps.species_id
GROUP BY ps.species_id, ps.common_name;

BEGIN;

-- 1. Seed Vendor Stores
`;

  sqlStream.write(headerSql);

  for (const st of storesMap.values()) {
    sqlStream.write(
      `INSERT INTO vendor_stores (store_id, name, domain, website_url, data_source_type, is_active)\n` +
        `VALUES (${sqlEscape(st.storeId)}, ${sqlEscape(st.name)}, ${sqlEscape(st.domain)}, ${sqlEscape(st.websiteUrl)}, ${sqlEscape(st.dataSourceType)}, TRUE)\n` +
        `ON CONFLICT (store_id) DO NOTHING;\n\n`
    );
  }

  sqlStream.write('-- 2. Seed Canonical Plant Species\n');
  for (const sp of speciesSeed) {
    sqlStream.write(
      `INSERT INTO plant_species (species_id, common_name, aliases, light_needs, avoid_conditions, water_frequency, humidity_need, pet_safe, difficulty, balcony_suitable, recommended_supply_tags, care_guide, search_embedding)\n` +
        `VALUES (\n` +
        `  ${sqlEscape(sp.speciesId)},\n` +
        `  ${sqlEscape(sp.commonName)},\n` +
        `  ${sqlTextArray(sp.aliases)},\n` +
        `  ${sqlTextArray(sp.lightNeeds)},\n` +
        `  ${sqlTextArray(sp.avoidConditions)},\n` +
        `  ${sqlEscape(sp.waterFrequency)},\n` +
        `  ${sqlEscape(sp.humidityNeed)},\n` +
        `  ${sqlBool(sp.petSafe)},\n` +
        `  ${sqlEscape(sp.difficulty)},\n` +
        `  ${sqlBool(sp.balconySuitable)},\n` +
        `  ${sqlTextArray(sp.recommendedSupplyTags)},\n` +
        `  ${sqlEscape(JSON.stringify(sp.careGuide))}::jsonb,\n` +
        `  ${sqlVector(sp.searchEmbedding)}\n` +
        `) ON CONFLICT (species_id) DO NOTHING;\n\n`
    );
  }

  sqlStream.write('-- 3. Seed Linked Vendor Plant Listings (batched multi-row inserts)\n');
  const batchSize = 200;
  for (let i = 0; i < plantListings.length; i += batchSize) {
    const chunk = plantListings.slice(i, i + batchSize);
    sqlStream.write(
      'INSERT INTO vendor_plant_listings (listing_id, vendor_store_id, species_id, product_name, category, pot_or_bag_size, price, mrp, currency, quantity_available, availability_status, source_url, image_url, data_origin, extraction_method) VALUES\n'
    );
    const lines = chunk.map(
      (p) =>
        `  (${sqlEscape(p.listingId)}, ${sqlEscape(p.vendorStoreId)}, ${sqlEscape(p.speciesId)}, ${sqlEscape(p.productName)}, ${sqlEscape(p.category)}, ${sqlEscape(p.potOrBagSize)}, ${sqlNum(p.price)}, ${sqlNum(p.mrp)}, ${sqlEscape(p.currency)}, ${p.quantityAvailable}, ${sqlEscape(p.availabilityStatus)}, ${sqlEscape(p.sourceUrl)}, ${sqlEscape(p.imageUrl)}, ${sqlEscape(p.dataOrigin)}, ${sqlEscape(p.extractionMethod)})`
    );
    sqlStream.write(lines.join(',\n'));
    sqlStream.write('\nON CONFLICT (listing_id) DO NOTHING;\n\n');
  }

  sqlStream.write('-- 4. Seed Linked Vendor Supply Listings (pots, soil mixes, compost, fertilizers, tools)\n');
  for (let i = 0; i < supplyListings.length; i += batchSize) {
    const chunk = supplyListings.slice(i, i + batchSize);
    sqlStream.write(
      'INSERT INTO vendor_supply_listings (listing_id, vendor_store_id, product_name, category, supply_tags, pot_or_bag_size, price, mrp, currency, quantity_available, availability_status, source_url, image_url, data_origin) VALUES\n'
    );
    const lines = chunk.map(
      (s) =>
        `  (${sqlEscape(s.listingId)}, ${sqlEscape(s.vendorStoreId)}, ${sqlEscape(s.productName)}, ${sqlEscape(s.category)}, ${sqlTextArray(s.supplyTags)}, ${sqlEscape(s.potOrBagSize)}, ${sqlNum(s.price)}, ${sqlNum(s.mrp)}, ${sqlEscape(s.currency)}, ${s.quantityAvailable}, ${sqlEscape(s.availabilityStatus)}, ${sqlEscape(s.sourceUrl)}, ${sqlEscape(s.imageUrl)}, ${sqlEscape(s.dataOrigin)})`
    );
    sqlStream.write(lines.join(',\n'));
    sqlStream.write('\nON CONFLICT (listing_id) DO NOTHING;\n\n');
  }

  sqlStream.write('COMMIT;\n');
  await new Promise<void>((resolve, reject) => {
    sqlStream.end(() => resolve());
    sqlStream.on('error', reject);
  });

  const sqlSizeMb = (fs.statSync(SQL_OUT_PATH).size / 1024 / 1024).toFixed(2);
  console.log(`Wrote ${SQL_OUT_PATH} (${sqlSizeMb} MB)`);

  const topMapped = Array.from(speciesCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15);
  console.log('Top 15 mapped species counts:');
  for (const [spId, cnt] of topMapped) {
    console.log(`  ${String(cnt).padStart(6)} -> ${spId}`);
  }
}

main().catch((err) => {
  console.error('Generator failed:', err);
  process.exit(1);
});
