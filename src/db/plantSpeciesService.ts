import { GoogleGenAI } from '@google/genai';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { ensurePlantSpeciesBootstrapped } from './bootstrap.ts';
import { db } from './index.ts';
import {
  buildSpeciesEmbeddingText,
  inferSupplyTags,
  matchProductToCuratedSpecies,
} from './plantTaxonomy.ts';
import {
  plantSpecies,
  users,
  vendorPlantListings,
  vendorStores,
  vendorSupplyListings,
  type PlantCareGuide,
} from './schema.ts';

export interface SpeciesWithVendorPricing {
  speciesId: string;
  commonName: string;
  aliases: string[];
  lightNeeds: string[];
  avoidConditions: string[];
  waterFrequency: string | null;
  humidityNeed: string | null;
  petSafe: boolean | null;
  difficulty: string | null;
  balconySuitable: boolean | null;
  recommendedSupplyTags: string[];
  careGuide: PlantCareGuide | null;
  hasEmbedding: boolean;
  vendorListingCount: number;
  pricedListingCount: number;
  avgVendorPrice: number | null;
  minVendorPrice: number | null;
  maxVendorPrice: number | null;
  totalVendorQuantity: number;
  sampleVendorProducts: Array<{
    listingId: string;
    productName: string;
    potOrBagSize: string | null;
    price: number | null;
    sourceUrl: string;
  }>;
}

export interface PlantFilterCriteria {
  lightCondition?: string;
  constraints?: string;
  stylePreference?: string;
  city?: string;
  search?: string;
  petSafeOnly?: boolean;
  balconyOnly?: boolean;
  waterFrequency?: 'low' | 'moderate' | 'high';
  humidityNeed?: 'low' | 'medium' | 'high';
  difficulty?: 'beginner' | 'intermediate' | 'expert';
  limit?: number;
}

export async function getOrCreateSqlUser(uid: string, email: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

function normalizeLightTokens(raw?: string): string[] {
  if (!raw) return [];
  const lower = raw.toLowerCase();
  const tokens = new Set<string>();
  if (lower.includes('low') || lower.includes('shade') || lower.includes('dim') || lower.includes('indoor')) {
    tokens.add('low_light');
    tokens.add('bright_indirect');
  }
  if (lower.includes('indirect') || lower.includes('medium') || lower.includes('filtered') || lower.includes('bright')) {
    tokens.add('bright_indirect');
    tokens.add('morning_sun');
  }
  if (lower.includes('morning') || lower.includes('east') || lower.includes('partial')) {
    tokens.add('morning_sun');
    tokens.add('bright_indirect');
  }
  if (lower.includes('full') || lower.includes('direct') || lower.includes('west') || lower.includes('south') || lower.includes('terrace') || lower.includes('harsh')) {
    tokens.add('full_sun');
    tokens.add('morning_sun');
  }
  return Array.from(tokens);
}

function parseUserConstraints(raw?: string) {
  const lower = (raw || '').toLowerCase();
  const petSafeOnly =
    /\b(pet[\s-]*safe|dog[\s-]*safe|cat[\s-]*safe|non[\s-]*toxic|safe for pets|pets?|dogs?|cats?)\b/i.test(
      lower
    ) && !/\bno pets?\b/i.test(lower);
  const lowMaintenance =
    /\b(low[\s-]*maintenance|beginner|easy[\s-]*care|hardy|busy|travel|neglect|drought|less water)\b/i.test(
      lower
    );
  const avoidHarshSun = /\b(west[\s-]*facing|harsh afternoon|hot balcony|blazing sun)\b/i.test(lower);
  return { petSafeOnly, lowMaintenance, avoidHarshSun };
}

async function embedQueryText(text: string): Promise<number[] | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !text.trim()) return null;
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const res = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: text.slice(0, 1200),
      config: { outputDimensionality: 768 },
    });
    const values = res.embeddings?.[0]?.values;
    return Array.isArray(values) && values.length === 768 ? values : null;
  } catch {
    return null;
  }
}

async function querySpeciesWithPricing(params: {
  whereClauses: SQL[];
  queryVector: number[] | null;
  searchText?: string;
  limit: number;
}): Promise<SpeciesWithVendorPricing[]> {
  const whereExpr = params.whereClauses.length > 0 ? and(...params.whereClauses) : undefined;

  const avgPriceExpr = sql<string | null>`ROUND(AVG(${vendorPlantListings.price}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0), 2)`;
  const minPriceExpr = sql<string | null>`MIN(${vendorPlantListings.price}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)`;
  const maxPriceExpr = sql<string | null>`MAX(${vendorPlantListings.price}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)`;
  const listingCountExpr = sql<number>`COUNT(${vendorPlantListings.listingId})::int`;
  const pricedCountExpr = sql<number>`COUNT(${vendorPlantListings.price}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)::int`;
  const totalQtyExpr = sql<number>`COALESCE(SUM(${vendorPlantListings.quantityAvailable}), 0)::int`;
  const hasEmbeddingExpr = sql<boolean>`(${plantSpecies.searchEmbedding} IS NOT NULL)`;

  const orderByClauses: SQL[] = [];
  if (params.queryVector && params.queryVector.length === 768) {
    const vecLiteral = `[${params.queryVector.map((n) => Number(n.toFixed(6))).join(',')}]`;
    orderByClauses.push(
      sql`CASE WHEN ${plantSpecies.searchEmbedding} IS NOT NULL THEN (${plantSpecies.searchEmbedding} <=> ${vecLiteral}::vector) ELSE 2.0 END ASC`
    );
  }
  orderByClauses.push(sql`${pricedCountExpr} DESC`);
  orderByClauses.push(sql`${listingCountExpr} DESC`);
  orderByClauses.push(asc(plantSpecies.commonName));

  const rows = await db
    .select({
      speciesId: plantSpecies.speciesId,
      commonName: plantSpecies.commonName,
      aliases: plantSpecies.aliases,
      lightNeeds: plantSpecies.lightNeeds,
      avoidConditions: plantSpecies.avoidConditions,
      waterFrequency: plantSpecies.waterFrequency,
      humidityNeed: plantSpecies.humidityNeed,
      petSafe: plantSpecies.petSafe,
      difficulty: plantSpecies.difficulty,
      balconySuitable: plantSpecies.balconySuitable,
      recommendedSupplyTags: plantSpecies.recommendedSupplyTags,
      careGuide: plantSpecies.careGuide,
      hasEmbedding: hasEmbeddingExpr,
      vendorListingCount: listingCountExpr,
      pricedListingCount: pricedCountExpr,
      avgVendorPrice: avgPriceExpr,
      minVendorPrice: minPriceExpr,
      maxVendorPrice: maxPriceExpr,
      totalVendorQuantity: totalQtyExpr,
    })
    .from(plantSpecies)
    .leftJoin(vendorPlantListings, eq(vendorPlantListings.speciesId, plantSpecies.speciesId))
    .where(whereExpr)
    .groupBy(plantSpecies.speciesId)
    .orderBy(...orderByClauses)
    .limit(params.limit);

  return rows.map((r) => ({
    speciesId: r.speciesId,
    commonName: r.commonName,
    aliases: r.aliases || [],
    lightNeeds: r.lightNeeds || [],
    avoidConditions: r.avoidConditions || [],
    waterFrequency: r.waterFrequency,
    humidityNeed: r.humidityNeed,
    petSafe: r.petSafe,
    difficulty: r.difficulty,
    balconySuitable: r.balconySuitable,
    recommendedSupplyTags: r.recommendedSupplyTags || [],
    careGuide: r.careGuide || null,
    hasEmbedding: Boolean(r.hasEmbedding),
    vendorListingCount: r.vendorListingCount ?? 0,
    pricedListingCount: r.pricedListingCount ?? 0,
    avgVendorPrice: r.avgVendorPrice !== null ? Number(r.avgVendorPrice) : null,
    minVendorPrice: r.minVendorPrice !== null ? Number(r.minVendorPrice) : null,
    maxVendorPrice: r.maxVendorPrice !== null ? Number(r.maxVendorPrice) : null,
    totalVendorQuantity: r.totalVendorQuantity ?? 0,
    sampleVendorProducts: [],
  }));
}

/**
 * Two-stage SQL + pgvector plant retrieval:
 *  Stage 1: Fast zero-LLM-cost SQL hard filters (light_needs, pet_safe, difficulty, balcony_suitable)
 *  Stage 2: Optional pgvector cosine similarity ranking joined with AVG(vendor_plant_listings.price)
 */
export async function findCandidatePlantSpecies(
  criteria: PlantFilterCriteria
): Promise<SpeciesWithVendorPricing[]> {
  try {
    await ensurePlantSpeciesBootstrapped();

    const limit = Math.min(100, Math.max(1, criteria.limit ?? 28));
    const parsedConstraints = parseUserConstraints(
      `${criteria.constraints || ''} ${criteria.stylePreference || ''}`
    );
    const petSafeOnly = criteria.petSafeOnly ?? parsedConstraints.petSafeOnly;
    const lightTokens = normalizeLightTokens(criteria.lightCondition);

    const buildWhere = (relaxSoftFilters: boolean): SQL[] => {
      const clauses: SQL[] = [sql`${plantSpecies.speciesId} <> 'generic_indian_balcony_ornamental'`];

      if (criteria.balconyOnly !== false) {
        clauses.push(eq(plantSpecies.balconySuitable, true));
      }
      if (petSafeOnly) {
        clauses.push(eq(plantSpecies.petSafe, true));
      }
      if (criteria.waterFrequency) {
        clauses.push(eq(plantSpecies.waterFrequency, criteria.waterFrequency));
      }
      if (!relaxSoftFilters && criteria.humidityNeed) {
        clauses.push(eq(plantSpecies.humidityNeed, criteria.humidityNeed));
      }
      if (criteria.difficulty) {
        clauses.push(eq(plantSpecies.difficulty, criteria.difficulty));
      } else if (!relaxSoftFilters && parsedConstraints.lowMaintenance) {
        clauses.push(eq(plantSpecies.difficulty, 'beginner'));
      }
      if (!relaxSoftFilters && lightTokens.length > 0) {
        const arrSql = sql.join(
          lightTokens.map((t) => sql`${t}`),
          sql`, `
        );
        clauses.push(sql`${plantSpecies.lightNeeds} && ARRAY[${arrSql}]::text[]`);
      }
      if (criteria.search && criteria.search.trim()) {
        const q = `%${criteria.search.trim().toLowerCase()}%`;
        clauses.push(
          sql`(LOWER(${plantSpecies.commonName}) LIKE ${q} OR LOWER(${plantSpecies.speciesId}) LIKE ${q} OR LOWER(array_to_string(${plantSpecies.aliases}, ' ')) LIKE ${q})`
        );
      }
      return clauses;
    };

    // Only invoke embedding if at least one row in plant_species already has a vector
    const [embeddedCheck] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(plantSpecies)
      .where(sql`${plantSpecies.searchEmbedding} IS NOT NULL`);

    let queryVector: number[] | null = null;
    if ((embeddedCheck?.count ?? 0) > 0 && (criteria.stylePreference || criteria.constraints)) {
      const querySummary = [
        criteria.stylePreference || '',
        criteria.lightCondition ? `Light: ${criteria.lightCondition}` : '',
        criteria.constraints ? `Constraints: ${criteria.constraints}` : '',
        criteria.city ? `City: ${criteria.city}` : '',
      ]
        .filter(Boolean)
        .join('. ');
      queryVector = await embedQueryText(querySummary);
    }

    let results = await querySpeciesWithPricing({
      whereClauses: buildWhere(false),
      queryVector,
      searchText: criteria.search,
      limit,
    });

    // If strict filters yielded too few plants (e.g. narrow combo), relax soft light/difficulty while preserving pet_safe!
    if (results.length < 8 && !criteria.search) {
      results = await querySpeciesWithPricing({
        whereClauses: buildWhere(true),
        queryVector,
        limit,
      });
    }

    return results;
  } catch (error) {
    console.error('Failed to query plant_species candidates:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getAllSpeciesPricingMap(): Promise<Map<string, SpeciesWithVendorPricing>> {
  try {
    await ensurePlantSpeciesBootstrapped();
    const all = await querySpeciesWithPricing({
      whereClauses: [],
      queryVector: null,
      limit: 500,
    });
    return new Map(all.map((s) => [s.speciesId, s]));
  } catch (error) {
    console.error('Failed to build species pricing map:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Guarantees every plant chosen in a design maps to a real plant_species row in PostgreSQL.
 */
export function resolveDesignPlantToSpecies(
  plantName: string,
  botanicalName: string | undefined,
  speciesIdHint: string | undefined,
  speciesMap: Map<string, SpeciesWithVendorPricing>
): SpeciesWithVendorPricing | null {
  if (speciesIdHint && speciesMap.has(speciesIdHint)) {
    return speciesMap.get(speciesIdHint)!;
  }

  const lowerName = (plantName || '').toLowerCase().trim();
  const lowerBot = (botanicalName || '').toLowerCase().trim();

  for (const sp of speciesMap.values()) {
    if (sp.speciesId === 'generic_indian_balcony_ornamental') continue;
    if (sp.commonName.toLowerCase() === lowerName) return sp;
    if (lowerBot && sp.careGuide?.botanicalName?.toLowerCase() === lowerBot) return sp;
    if (sp.aliases.some((a) => a.toLowerCase() === lowerName)) return sp;
  }

  // Fallback to curated keyword matcher (maps any common variant -> canonical species_id)
  const matched = matchProductToCuratedSpecies(plantName, botanicalName);
  if (speciesMap.has(matched.speciesId)) {
    return speciesMap.get(matched.speciesId)!;
  }

  return speciesMap.get('generic_indian_balcony_ornamental') || null;
}

export async function getPlantSpeciesStats() {
  try {
    const boot = await ensurePlantSpeciesBootstrapped();
    const [pricedRow] = await db
      .select({
        pricedListings: sql<number>`COUNT(*) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)::int`,
        speciesWithPrices: sql<number>`COUNT(DISTINCT ${vendorPlantListings.speciesId}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)::int`,
      })
      .from(vendorPlantListings);
    const [embeddedRow] = await db
      .select({
        embeddedSpecies: sql<number>`COUNT(*) FILTER (WHERE ${plantSpecies.searchEmbedding} IS NOT NULL)::int`,
      })
      .from(plantSpecies);

    return {
      bootstrapStatus: boot.status,
      speciesCount: boot.speciesCount,
      vendorStoreCount: boot.vendorStoreCount,
      plantListingCount: boot.plantListingCount,
      supplyListingCount: boot.supplyListingCount,
      pricedListings: pricedRow?.pricedListings ?? 0,
      speciesWithPrices: pricedRow?.speciesWithPrices ?? 0,
      embeddedSpecies: embeddedRow?.embeddedSpecies ?? 0,
    };
  } catch (error) {
    console.error('Failed to fetch plant_species stats:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Syncs newly scraped or vendor-direct catalog items into PostgreSQL vendor_plant_listings /
 * vendor_supply_listings, linking every plant item to plant_species.species_id so AVG(price)
 * stays automatically up-to-date.
 */
export async function syncVendorItemsToSql(
  store: {
    id: string;
    name: string;
    domain: string;
    websiteUrl: string;
    dataSourceType?: string;
  },
  items: Array<{
    id: string;
    productName: string;
    botanicalName?: string;
    category: string;
    potOrBagSize?: string;
    price: number | null;
    mrp?: number | null;
    currency?: string;
    availability?: string;
    sourceUrl: string;
    imageUrl?: string;
    dataOrigin?: string;
    extractionMethod?: string;
  }>
): Promise<{ syncedPlants: number; syncedSupplies: number }> {
  if (items.length === 0) return { syncedPlants: 0, syncedSupplies: 0 };
  try {
    await ensurePlantSpeciesBootstrapped();

    await db
      .insert(vendorStores)
      .values({
        storeId: store.id,
        name: store.name,
        domain: store.domain.toLowerCase(),
        websiteUrl: store.websiteUrl,
        dataSourceType: store.dataSourceType || 'scraped',
        isActive: true,
      })
      .onConflictDoUpdate({
        target: vendorStores.storeId,
        set: {
          name: store.name,
          websiteUrl: store.websiteUrl,
          dataSourceType: store.dataSourceType || 'scraped',
          updatedAt: new Date(),
        },
      });

    let syncedPlants = 0;
    let syncedSupplies = 0;

    for (const item of items) {
      const cat = (item.category || 'plant').toLowerCase();
      const priceStr =
        item.price !== null && Number.isFinite(item.price) && item.price > 0
          ? Number(item.price).toFixed(2)
          : null;
      const mrpStr =
        item.mrp !== null && item.mrp !== undefined && Number.isFinite(item.mrp) && item.mrp > 0
          ? Number(item.mrp).toFixed(2)
          : null;
      const qty = item.availability === 'Out of Stock' ? 0 : 1;

      if (cat === 'plant') {
        const matched = matchProductToCuratedSpecies(item.productName, item.botanicalName);
        await db
          .insert(vendorPlantListings)
          .values({
            listingId: item.id,
            vendorStoreId: store.id,
            speciesId: matched.speciesId,
            productName: item.productName,
            category: cat,
            potOrBagSize: item.potOrBagSize || null,
            price: priceStr,
            mrp: mrpStr,
            currency: item.currency || 'INR',
            quantityAvailable: qty,
            availabilityStatus: item.availability || 'Unknown',
            sourceUrl: item.sourceUrl,
            imageUrl: item.imageUrl || null,
            dataOrigin: item.dataOrigin || 'scraped',
            extractionMethod: item.extractionMethod || 'dom_structured',
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: vendorPlantListings.listingId,
            set: {
              speciesId: matched.speciesId,
              productName: item.productName,
              potOrBagSize: item.potOrBagSize || null,
              price: priceStr,
              mrp: mrpStr,
              quantityAvailable: qty,
              availabilityStatus: item.availability || 'Unknown',
              imageUrl: item.imageUrl || null,
              extractionMethod: item.extractionMethod || 'dom_structured',
              updatedAt: new Date(),
            },
          });
        syncedPlants++;
      } else {
        await db
          .insert(vendorSupplyListings)
          .values({
            listingId: item.id,
            vendorStoreId: store.id,
            productName: item.productName,
            category: cat,
            supplyTags: inferSupplyTags(item.productName, cat),
            potOrBagSize: item.potOrBagSize || null,
            price: priceStr,
            mrp: mrpStr,
            currency: item.currency || 'INR',
            quantityAvailable: qty,
            availabilityStatus: item.availability || 'Unknown',
            sourceUrl: item.sourceUrl,
            imageUrl: item.imageUrl || null,
            dataOrigin: item.dataOrigin || 'scraped',
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: vendorSupplyListings.listingId,
            set: {
              productName: item.productName,
              price: priceStr,
              mrp: mrpStr,
              quantityAvailable: qty,
              availabilityStatus: item.availability || 'Unknown',
              updatedAt: new Date(),
            },
          });
        syncedSupplies++;
      }
    }

    return { syncedPlants, syncedSupplies };
  } catch (error) {
    console.error('SQL vendor sync failed:', error);
    return { syncedPlants: 0, syncedSupplies: 0 };
  }
}

export async function backfillSpeciesEmbeddings(maxRows = 25): Promise<{
  updated: number;
  remaining: number;
}> {
  try {
    await ensurePlantSpeciesBootstrapped();
    const missing = await db
      .select()
      .from(plantSpecies)
      .where(isNull(plantSpecies.searchEmbedding))
      .limit(maxRows);

    let updated = 0;
    for (const sp of missing) {
      const text = buildSpeciesEmbeddingText(sp);
      const vector = await embedQueryText(text);
      if (!vector) break; // stop immediately on quota/API limit
      await db
        .update(plantSpecies)
        .set({ searchEmbedding: vector })
        .where(eq(plantSpecies.speciesId, sp.speciesId));
      updated++;
    }

    const [rem] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(plantSpecies)
      .where(isNull(plantSpecies.searchEmbedding));

    return { updated, remaining: rem?.count ?? 0 };
  } catch (error) {
    console.error('Embedding backfill failed:', error);
    throw new Error('Failed to generate species embeddings.', { cause: error });
  }
}

interface CareMaterialTemplate {
  tag: string;
  matchVendorTags: string[];
  name: string;
  packSize: string;
  role: 'growing_media' | 'drainage' | 'nutrition' | 'pest_care' | 'support';
  whyNeeded: string;
  usageTip: string;
  fallbackInrPrice: number;
}

const CARE_MATERIAL_CATALOG: Record<string, CareMaterialTemplate> = {
  cocopeat: {
    tag: 'cocopeat',
    matchVendorTags: ['cocopeat', 'soil_mix'],
    name: 'Washed Cocopeat Block',
    packSize: '5 kg compressed brick',
    role: 'growing_media',
    whyNeeded: 'Retains gentle moisture and keeps balcony potting soil light and airy.',
    usageTip: 'Soak in water for 20 min, rinse once, and blend 30–40% into potting mix.',
    fallbackInrPrice: 240,
  },
  vermicompost: {
    tag: 'vermicompost',
    matchVendorTags: ['vermicompost', 'compost'],
    name: 'Organic Vermicompost',
    packSize: '5 kg breathable bag',
    role: 'nutrition',
    whyNeeded: 'Slow-release organic humus that feeds steady leaf and root growth.',
    usageTip: 'Mix 25% into initial potting soil and top-dress a handful every 30 days.',
    fallbackInrPrice: 190,
  },
  coarse_sand: {
    tag: 'coarse_sand',
    matchVendorTags: ['coarse_sand', 'soil_mix'],
    name: 'Coarse Horticultural River Sand',
    packSize: '5 kg washed pack',
    role: 'drainage',
    whyNeeded: 'Prevents root rot by improving fast drainage for succulents and hardy palms.',
    usageTip: 'Blend 20–30% with garden soil for cacti, jade, bougainvillea, and herbs.',
    fallbackInrPrice: 140,
  },
  perlite: {
    tag: 'perlite',
    matchVendorTags: ['perlite', 'soil_mix'],
    name: 'Horticultural Perlite',
    packSize: '2 kg lightweight pack',
    role: 'drainage',
    whyNeeded: 'Aerates container roots and stops balcony pots from compacting over time.',
    usageTip: 'Mix 15–20% into indoor foliage and hanging planter mixes.',
    fallbackInrPrice: 260,
  },
  neem_oil: {
    tag: 'neem_oil',
    matchVendorTags: ['neem_oil', 'neem_khali'],
    name: 'Cold-Pressed Neem Oil Spray',
    packSize: '250 ml concentrate',
    role: 'pest_care',
    whyNeeded: 'Natural preventive spray against mealybugs, aphids, and spider mites.',
    usageTip: 'Dilute 5 ml per litre of water and mist foliage undersides every 15 days at dusk.',
    fallbackInrPrice: 220,
  },
  neem_khali: {
    tag: 'neem_khali',
    matchVendorTags: ['neem_khali', 'organic_fertilizer'],
    name: 'Organic Neem Khali (Cake Powder)',
    packSize: '1 kg resealable pouch',
    role: 'pest_care',
    whyNeeded: 'Protects container roots from soil fungus and enriches potting mix with nitrogen.',
    usageTip: 'Add 1–2 tablespoons per pot during repotting and every 45 days.',
    fallbackInrPrice: 160,
  },
  organic_fertilizer: {
    tag: 'organic_fertilizer',
    matchVendorTags: ['organic_fertilizer', 'liquid_fertilizer', 'compost'],
    name: 'Balanced Organic Plant Fertilizer',
    packSize: '1 kg granular / liquid pack',
    role: 'nutrition',
    whyNeeded: 'Replenishes macro and micronutrients depleted by frequent balcony watering.',
    usageTip: 'Apply lightly around the pot rim once every 3–4 weeks during active growth.',
    fallbackInrPrice: 260,
  },
  liquid_fertilizer: {
    tag: 'liquid_fertilizer',
    matchVendorTags: ['liquid_fertilizer', 'organic_fertilizer'],
    name: 'Seaweed & Humic Liquid Fertilizer',
    packSize: '500 ml bottle',
    role: 'nutrition',
    whyNeeded: 'Boosts lush green foliage and helps potted plants bounce back from heat stress.',
    usageTip: 'Mix 5 ml per litre of water and water at the soil base every 2–3 weeks.',
    fallbackInrPrice: 290,
  },
  bone_meal: {
    tag: 'bone_meal',
    matchVendorTags: ['bone_meal', 'organic_fertilizer'],
    name: 'Steamed Bone Meal (Bloom Booster)',
    packSize: '1 kg pouch',
    role: 'nutrition',
    whyNeeded: 'Rich in natural phosphorus and calcium to support fuller flowers and strong stems.',
    usageTip: 'Mix 1 tablespoon per flowering planter once a month before bloom cycles.',
    fallbackInrPrice: 210,
  },
  potash_organic: {
    tag: 'potash_organic',
    matchVendorTags: ['organic_fertilizer', 'bone_meal'],
    name: 'Organic Potash & Flower Feed',
    packSize: '1 kg pouch',
    role: 'nutrition',
    whyNeeded: 'Enhances vibrant flower colour and bud count on sunlit flowering varieties.',
    usageTip: 'Top-dress 1 teaspoon per flowering pot every 3 weeks.',
    fallbackInrPrice: 230,
  },
  moss_stick: {
    tag: 'moss_stick',
    matchVendorTags: ['moss_stick', 'tool'],
    name: 'Coir Moss Climbing Pole',
    packSize: '3 ft natural coir pole',
    role: 'support',
    whyNeeded: 'Supports aerial roots on climbers like money plant, philodendron, and monstera.',
    usageTip: 'Insert gently near the main stem and mist the coir pole weekly.',
    fallbackInrPrice: 180,
  },
  pebbles: {
    tag: 'pebbles',
    matchVendorTags: ['pebbles', 'decor'],
    name: 'Natural Drainage & Top-Dressing Pebbles',
    packSize: '2 kg washed river pebbles',
    role: 'drainage',
    whyNeeded: 'Keeps pot drainage holes clear and reduces topsoil evaporation on sunny ledges.',
    usageTip: 'Place a thin layer at the pot base or over topsoil for a clean finish.',
    fallbackInrPrice: 180,
  },
};

export interface RecommendedCareMaterialResult {
  tag: string;
  name: string;
  packSize: string;
  role: 'growing_media' | 'drainage' | 'nutrition' | 'pest_care' | 'support';
  whyNeeded: string;
  usageTip: string;
  matchedPlants: string[];
  unitPrice: number;
  currencyCode: string;
  currencySymbol: string;
  priceSource: 'vendor_average' | 'estimated';
  vendorListingCount: number;
  pricedListingCount: number;
  sampleVendorListings: Array<{
    listingId: string;
    productName: string;
    potOrBagSize: string | null;
    price: number | null;
    sourceUrl: string;
    vendorStoreId: string;
  }>;
}

/**
 * Given a chosen design's plants (speciesIds and/or plantNames), resolves the exact
 * plant-health materials (cocopeat, coarse sand, vermicompost, perlite, fertilizers, neem oil, etc.)
 * from plant_species.recommended_supply_tags and links them to vendor_supply_listings.
 */
export async function getRecommendedCareMaterialsForSpecies(params: {
  speciesIds?: string[];
  plantNames?: string[];
  currencyCode?: string;
}): Promise<RecommendedCareMaterialResult[]> {
  try {
    await ensurePlantSpeciesBootstrapped();

    const speciesMap = await getAllSpeciesPricingMap();
    const resolvedSpecies: Array<{ displayName: string; sp: SpeciesWithVendorPricing }> = [];
    const seenSpeciesIds = new Set<string>();

    const ids = Array.isArray(params.speciesIds) ? params.speciesIds : [];
    const names = Array.isArray(params.plantNames) ? params.plantNames : [];

    for (let i = 0; i < Math.max(ids.length, names.length); i++) {
      const spId = ids[i];
      const name = names[i] || '';
      const resolved = resolveDesignPlantToSpecies(name, undefined, spId, speciesMap);
      if (resolved && !seenSpeciesIds.has(resolved.speciesId)) {
        seenSpeciesIds.add(resolved.speciesId);
        resolvedSpecies.push({
          displayName: name || resolved.commonName,
          sp: resolved,
        });
      }
    }

    // Map each plant-health supply tag -> plants in this chosen design that need it
    const tagToPlants = new Map<string, Set<string>>();

    for (const { displayName, sp } of resolvedSpecies) {
      const tags = sp.recommendedSupplyTags || [];
      for (const rawTag of tags) {
        if (!CARE_MATERIAL_CATALOG[rawTag]) continue;
        if (!tagToPlants.has(rawTag)) tagToPlants.set(rawTag, new Set());
        tagToPlants.get(rawTag)!.add(displayName);
      }

      // Also infer coarse_sand / organic_fertilizer from careGuide text when relevant
      const soilText = `${sp.careGuide?.soilMix || ''} ${sp.careGuide?.fertilizer || ''} ${sp.careGuide?.pestControl || ''}`.toLowerCase();
      if (soilText.includes('sand') && !tagToPlants.get('coarse_sand')?.has(displayName)) {
        if (!tagToPlants.has('coarse_sand')) tagToPlants.set('coarse_sand', new Set());
        tagToPlants.get('coarse_sand')!.add(displayName);
      }
      if (soilText.includes('cocopeat') && !tagToPlants.get('cocopeat')?.has(displayName)) {
        if (!tagToPlants.has('cocopeat')) tagToPlants.set('cocopeat', new Set());
        tagToPlants.get('cocopeat')!.add(displayName);
      }
      if (
        (soilText.includes('npk') || soilText.includes('fertilizer') || soilText.includes('seaweed')) &&
        !tagToPlants.get('organic_fertilizer')?.has(displayName)
      ) {
        if (!tagToPlants.has('organic_fertilizer')) tagToPlants.set('organic_fertilizer', new Set());
        tagToPlants.get('organic_fertilizer')!.add(displayName);
      }
      if (soilText.includes('neem') && !tagToPlants.get('neem_oil')?.has(displayName)) {
        if (!tagToPlants.has('neem_oil')) tagToPlants.set('neem_oil', new Set());
        tagToPlants.get('neem_oil')!.add(displayName);
      }
    }

    // Ensure foundational plant-care essentials appear even if a custom/unmapped design is opened
    const allDesignNames = resolvedSpecies.map((r) => r.displayName);
    const defaultEssentialTags = ['cocopeat', 'vermicompost', 'coarse_sand', 'organic_fertilizer', 'neem_oil'];
    for (const essential of defaultEssentialTags) {
      if (tagToPlants.size < 4 && !tagToPlants.has(essential)) {
        tagToPlants.set(essential, new Set(allDesignNames.slice(0, 3)));
      }
    }

    const sortedTags = Array.from(tagToPlants.entries())
      .sort((a, b) => b[1].size - a[1].size)
      .slice(0, 8);

    const currencyCode = params.currencyCode || 'INR';
    const currencySymbol =
      currencyCode === 'USD'
        ? '$'
        : currencyCode === 'EUR'
          ? '€'
          : currencyCode === 'GBP'
            ? '£'
            : '₹';

    const results: RecommendedCareMaterialResult[] = [];

    for (const [tag, plantSet] of sortedTags) {
      const tpl = CARE_MATERIAL_CATALOG[tag];
      if (!tpl) continue;

      const vendorTagsSql = sql.join(
        tpl.matchVendorTags.map((t) => sql`${t}`),
        sql`, `
      );

      const [agg] = await db
        .select({
          totalCount: sql<number>`COUNT(*)::int`,
          pricedCount: sql<number>`COUNT(${vendorSupplyListings.price}) FILTER (WHERE ${vendorSupplyListings.price} IS NOT NULL AND ${vendorSupplyListings.price} > 0)::int`,
          avgPrice: sql<string | null>`ROUND(AVG(${vendorSupplyListings.price}) FILTER (WHERE ${vendorSupplyListings.price} IS NOT NULL AND ${vendorSupplyListings.price} > 0), 2)`,
        })
        .from(vendorSupplyListings)
        .where(sql`${vendorSupplyListings.supplyTags} && ARRAY[${vendorTagsSql}]::text[]`);

      const sampleRows = await db
        .select({
          listingId: vendorSupplyListings.listingId,
          productName: vendorSupplyListings.productName,
          potOrBagSize: vendorSupplyListings.potOrBagSize,
          price: vendorSupplyListings.price,
          sourceUrl: vendorSupplyListings.sourceUrl,
          vendorStoreId: vendorSupplyListings.vendorStoreId,
        })
        .from(vendorSupplyListings)
        .where(sql`${vendorSupplyListings.supplyTags} && ARRAY[${vendorTagsSql}]::text[]`)
        .orderBy(
          sql`CASE WHEN ${vendorSupplyListings.price} IS NOT NULL AND ${vendorSupplyListings.price} > 0 THEN 0 ELSE 1 END ASC`,
          asc(vendorSupplyListings.productName)
        )
        .limit(3);

      const avgNum = agg?.avgPrice !== null && agg?.avgPrice !== undefined ? Number(agg.avgPrice) : null;
      const hasVendorAvg = currencyCode === 'INR' && avgNum !== null && Number.isFinite(avgNum) && avgNum > 0;

      const unitPrice = hasVendorAvg
        ? Math.max(1, Math.round(avgNum!))
        : currencyCode === 'INR'
          ? tpl.fallbackInrPrice
          : Math.max(4, Math.round(tpl.fallbackInrPrice / 25));

      results.push({
        tag: tpl.tag,
        name: tpl.name,
        packSize: tpl.packSize,
        role: tpl.role,
        whyNeeded: tpl.whyNeeded,
        usageTip: tpl.usageTip,
        matchedPlants: Array.from(plantSet),
        unitPrice,
        currencyCode,
        currencySymbol,
        priceSource: hasVendorAvg ? 'vendor_average' : 'estimated',
        vendorListingCount: agg?.totalCount ?? 0,
        pricedListingCount: agg?.pricedCount ?? 0,
        sampleVendorListings: sampleRows.map((r) => ({
          listingId: r.listingId,
          productName: r.productName,
          potOrBagSize: r.potOrBagSize,
          price: r.price !== null ? Number(r.price) : null,
          sourceUrl: r.sourceUrl,
          vendorStoreId: r.vendorStoreId,
        })),
      });
    }

    return results;
  } catch (error) {
    console.error('Failed to resolve care materials for species:', error);
    throw new Error('Unable to load recommended plant care materials.', { cause: error });
  }
}
