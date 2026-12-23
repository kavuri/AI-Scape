import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  plantSpecies,
  vendorPlantListings,
  vendorStores,
  vendorSupplyListings,
  type PlantCareGuide,
} from './schema.ts';

export interface BootstrapResult {
  status: 'already_loaded' | 'uploaded';
  speciesCount: number;
  vendorStoreCount: number;
  plantListingCount: number;
  supplyListingCount: number;
}

interface BootstrapSeedFile {
  vendorStores: Array<{
    storeId: string;
    name: string;
    domain: string;
    websiteUrl: string;
    dataSourceType: string;
  }>;
  plantSpecies: Array<{
    speciesId: string;
    commonName: string;
    aliases: string[];
    lightNeeds: string[];
    avoidConditions: string[];
    waterFrequency: string;
    humidityNeed: string;
    petSafe: boolean | null;
    difficulty: string;
    balconySuitable: boolean;
    recommendedSupplyTags: string[];
    careGuide: PlantCareGuide;
    searchEmbedding: number[] | null;
  }>;
  vendorPlantListings: Array<{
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
  }>;
  vendorSupplyListings: Array<{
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
  }>;
}

declare global {
  var _plantSpeciesBootstrapPromise: Promise<BootstrapResult> | undefined;
  var _plantSpeciesBootstrappedDone: BootstrapResult | undefined;
}

function readBootstrapSeedFile(): BootstrapSeedFile {
  const gzPath = path.resolve(process.cwd(), 'public/downloads/plant_species_bootstrap.json.gz');
  const jsonPath = path.resolve(process.cwd(), 'public/downloads/plant_species_bootstrap.json');

  if (fs.existsSync(gzPath)) {
    const compressed = fs.readFileSync(gzPath);
    const raw = zlib.gunzipSync(compressed).toString('utf8');
    return JSON.parse(raw) as BootstrapSeedFile;
  }
  if (fs.existsSync(jsonPath)) {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as BootstrapSeedFile;
  }
  throw new Error('Plant species bootstrap seed file was not found in public/downloads.');
}

async function runIdempotentBootstrap(): Promise<BootstrapResult> {
  try {
    // Check current row counts first — skip upload if data already exists
    const [speciesRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(plantSpecies);
    const [listingRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(vendorPlantListings);
    const [storeRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(vendorStores);
    const [supplyRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(vendorSupplyListings);

    const existingSpecies = speciesRow?.count ?? 0;
    const existingListings = listingRow?.count ?? 0;
    const existingStores = storeRow?.count ?? 0;
    const existingSupplies = supplyRow?.count ?? 0;

    if (existingSpecies > 0 && existingListings > 0) {
      const done: BootstrapResult = {
        status: 'already_loaded',
        speciesCount: existingSpecies,
        vendorStoreCount: existingStores,
        plantListingCount: existingListings,
        supplyListingCount: existingSupplies,
      };
      global._plantSpeciesBootstrappedDone = done;
      return done;
    }

    const seed = readBootstrapSeedFile();

    // 1. Upload vendor_stores if missing
    if (seed.vendorStores.length > 0) {
      await db
        .insert(vendorStores)
        .values(
          seed.vendorStores.map((st) => ({
            storeId: st.storeId,
            name: st.name,
            domain: st.domain,
            websiteUrl: st.websiteUrl,
            dataSourceType: st.dataSourceType,
            isActive: true,
          }))
        )
        .onConflictDoNothing({ target: vendorStores.storeId });
    }

    // 2. Upload plant_species if empty (or fill missing species IDs without overwriting)
    if (existingSpecies === 0 && seed.plantSpecies.length > 0) {
      const spBatchSize = 50;
      for (let i = 0; i < seed.plantSpecies.length; i += spBatchSize) {
        const chunk = seed.plantSpecies.slice(i, i + spBatchSize);
        await db
          .insert(plantSpecies)
          .values(
            chunk.map((sp) => ({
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
              searchEmbedding:
                Array.isArray(sp.searchEmbedding) && sp.searchEmbedding.length === 768
                  ? sp.searchEmbedding
                  : null,
            }))
          )
          .onConflictDoNothing({ target: plantSpecies.speciesId });
      }
    }

    // 3. Upload linked vendor_plant_listings if empty
    if (existingListings === 0 && seed.vendorPlantListings.length > 0) {
      const batchSize = 500;
      for (let i = 0; i < seed.vendorPlantListings.length; i += batchSize) {
        const chunk = seed.vendorPlantListings.slice(i, i + batchSize);
        await db
          .insert(vendorPlantListings)
          .values(
            chunk.map((item) => ({
              listingId: item.listingId,
              vendorStoreId: item.vendorStoreId,
              speciesId: item.speciesId,
              productName: item.productName,
              category: item.category,
              potOrBagSize: item.potOrBagSize,
              price: item.price !== null && Number.isFinite(item.price) ? item.price.toFixed(2) : null,
              mrp: item.mrp !== null && Number.isFinite(item.mrp) ? item.mrp.toFixed(2) : null,
              currency: item.currency || 'INR',
              quantityAvailable: item.quantityAvailable ?? 1,
              availabilityStatus: item.availabilityStatus || 'Unknown',
              sourceUrl: item.sourceUrl,
              imageUrl: item.imageUrl,
              dataOrigin: item.dataOrigin || 'scraped',
              extractionMethod: item.extractionMethod || 'sitemap_index',
            }))
          )
          .onConflictDoNothing({ target: vendorPlantListings.listingId });
      }
    }

    // 4. Upload linked vendor_supply_listings if empty
    if (existingSupplies === 0 && seed.vendorSupplyListings.length > 0) {
      const batchSize = 500;
      for (let i = 0; i < seed.vendorSupplyListings.length; i += batchSize) {
        const chunk = seed.vendorSupplyListings.slice(i, i + batchSize);
        await db
          .insert(vendorSupplyListings)
          .values(
            chunk.map((item) => ({
              listingId: item.listingId,
              vendorStoreId: item.vendorStoreId,
              productName: item.productName,
              category: item.category,
              supplyTags: item.supplyTags || [],
              potOrBagSize: item.potOrBagSize,
              price: item.price !== null && Number.isFinite(item.price) ? item.price.toFixed(2) : null,
              mrp: item.mrp !== null && Number.isFinite(item.mrp) ? item.mrp.toFixed(2) : null,
              currency: item.currency || 'INR',
              quantityAvailable: item.quantityAvailable ?? 1,
              availabilityStatus: item.availabilityStatus || 'Unknown',
              sourceUrl: item.sourceUrl,
              imageUrl: item.imageUrl,
              dataOrigin: item.dataOrigin || 'scraped',
            }))
          )
          .onConflictDoNothing({ target: vendorSupplyListings.listingId });
      }
    }

    const [finalSp] = await db.select({ count: sql<number>`count(*)::int` }).from(plantSpecies);
    const [finalSt] = await db.select({ count: sql<number>`count(*)::int` }).from(vendorStores);
    const [finalPl] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(vendorPlantListings);
    const [finalSu] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(vendorSupplyListings);

    const result: BootstrapResult = {
      status: 'uploaded',
      speciesCount: finalSp?.count ?? 0,
      vendorStoreCount: finalSt?.count ?? 0,
      plantListingCount: finalPl?.count ?? 0,
      supplyListingCount: finalSu?.count ?? 0,
    };
    global._plantSpeciesBootstrappedDone = result;
    console.log(
      `[PlantSpecies Bootstrap] Uploaded ${result.speciesCount} species, ${result.plantListingCount} vendor plant listings, ${result.supplyListingCount} vendor supply listings.`
    );
    return result;
  } catch (error) {
    console.error('Plant species bootstrap failed:', error);
    throw new Error('Database bootstrap failed. Please try again later.', { cause: error });
  }
}

/**
 * Lazy, idempotent server bootstrap.
 * Never runs eagerly on module import (respects Cloud SQL scale-to-zero & no-startup-probe rules).
 * On first incoming request (or explicit server bootstrap invocation), uploads seed data ONLY if
 * plant_species / vendor_plant_listings do not already exist in PostgreSQL.
 */
export async function ensurePlantSpeciesBootstrapped(): Promise<BootstrapResult> {
  if (global._plantSpeciesBootstrappedDone) {
    return global._plantSpeciesBootstrappedDone;
  }
  if (!global._plantSpeciesBootstrapPromise) {
    global._plantSpeciesBootstrapPromise = runIdempotentBootstrap().finally(() => {
      if (!global._plantSpeciesBootstrappedDone) {
        global._plantSpeciesBootstrapPromise = undefined;
      }
    });
  }
  return global._plantSpeciesBootstrapPromise;
}
