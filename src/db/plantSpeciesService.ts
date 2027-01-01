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
  plantPricing,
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
  ownerPrice: number | null;
  effectivePrice: number | null;
  effectivePriceSource: 'owner_override' | 'vendor_min' | 'none';
  pricingNotes: string | null;
  pricingUpdatedBy: string | null;
  pricingUpdatedAt: string | null;
  totalVendorQuantity: number;
  sampleImageUrl: string | null;
  sampleVendorProducts: Array<{
    listingId: string;
    productName: string;
    potOrBagSize: string | null;
    price: number | null;
    sourceUrl: string;
  }>;
  matchScore?: number;
  matchLevel?: 'exact' | 'close' | 'partial';
  matchesLight?: boolean;
  matchesWater?: boolean;
  matchesHumidity?: boolean;
  matchesDifficulty?: boolean;
  hasClimateConflict?: boolean;
}

export interface PlantMatchMeta {
  exactCount: number;
  closeCount: number;
  partialCount: number;
  totalMatched: number;
  relaxedFilters: string[];
  excludedConflicts: number;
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

interface LightPreferenceProfile {
  primaryToken: string | null;
  compatibleTokens: string[];
  severeAvoidTokens: string[];
  softAvoidTokens: string[];
}

function analyzeLightPreference(raw?: string): LightPreferenceProfile {
  if (!raw || !raw.trim()) {
    return {
      primaryToken: null,
      compatibleTokens: [],
      severeAvoidTokens: [],
      softAvoidTokens: [],
    };
  }
  const lower = raw.toLowerCase();
  const isFull =
    lower.includes('full') ||
    lower.includes('direct') ||
    lower.includes('west') ||
    lower.includes('south') ||
    lower.includes('terrace') ||
    lower.includes('harsh');
  const isLow =
    lower.includes('low') ||
    lower.includes('shade') ||
    lower.includes('dim') ||
    lower.includes('indoor');
  const isMorning =
    lower.includes('morning') || lower.includes('east') || lower.includes('partial');
  const isBrightIndirect =
    lower.includes('indirect') ||
    lower.includes('medium') ||
    lower.includes('filtered') ||
    lower.includes('bright');

  if (isFull) {
    return {
      primaryToken: 'full_sun',
      compatibleTokens: ['full_sun', 'morning_sun'],
      severeAvoidTokens: ['full_sun'],
      softAvoidTokens: ['harsh_afternoon_sun'],
    };
  }
  if (isLow) {
    return {
      primaryToken: 'low_light',
      compatibleTokens: ['low_light', 'bright_indirect'],
      severeAvoidTokens: ['deep_shade'],
      softAvoidTokens: [],
    };
  }
  if (isMorning) {
    return {
      primaryToken: 'morning_sun',
      compatibleTokens: ['morning_sun', 'bright_indirect'],
      severeAvoidTokens: ['deep_shade'],
      softAvoidTokens: [],
    };
  }
  if (isBrightIndirect) {
    return {
      primaryToken: 'bright_indirect',
      compatibleTokens: ['bright_indirect', 'morning_sun'],
      severeAvoidTokens: [],
      softAvoidTokens: [],
    };
  }
  return {
    primaryToken: null,
    compatibleTokens: [],
    severeAvoidTokens: [],
    softAvoidTokens: [],
  };
}

function isAdjacentWater(
  actual: string | null | undefined,
  desired: 'low' | 'moderate' | 'high'
): boolean {
  if (!actual) return false;
  if (actual === desired) return true;
  if (actual === 'moderate' && (desired === 'low' || desired === 'high')) return true;
  if (desired === 'moderate' && (actual === 'low' || actual === 'high')) return true;
  return false;
}

function isAdjacentHumidity(
  actual: string | null | undefined,
  desired: 'low' | 'medium' | 'high'
): boolean {
  if (!actual) return false;
  if (actual === desired) return true;
  if (actual === 'medium' && (desired === 'low' || desired === 'high')) return true;
  if (desired === 'medium' && (actual === 'low' || actual === 'high')) return true;
  return false;
}

function scoreSpeciesCompatibility(
  sp: SpeciesWithVendorPricing,
  lightProfile: LightPreferenceProfile,
  criteria: PlantFilterCriteria,
  lowMaintenanceHint: boolean
): {
  scored: SpeciesWithVendorPricing;
  severeConflict: boolean;
  lightCompatible: boolean;
  sortRank: number;
} {
  const lightNeeds = sp.lightNeeds || [];
  const avoids = sp.avoidConditions || [];

  const hasSevereLightAvoid = lightProfile.severeAvoidTokens.some((tok) =>
    avoids.includes(tok)
  );
  const hasSoftLightAvoid = lightProfile.softAvoidTokens.some((tok) =>
    avoids.includes(tok)
  );

  let earned = 0;
  let maxPossible = 0;
  let matchesLight = true;
  let matchesWater = true;
  let matchesHumidity = true;
  let matchesDifficulty = true;
  let lightCompatible = true;
  let severeConflict = hasSevereLightAvoid;

  // 1. Sunlight compatibility (highest weight — never recommend shade ferns for full sun!)
  if (lightProfile.primaryToken) {
    maxPossible += 45;
    const hasPrimary = lightNeeds.includes(lightProfile.primaryToken);
    const hasCompatible = lightProfile.compatibleTokens.some((t) =>
      lightNeeds.includes(t)
    );
    lightCompatible = hasCompatible && !hasSevereLightAvoid;

    if (hasPrimary && !hasSevereLightAvoid) {
      earned += 45;
      matchesLight = true;
    } else if (hasCompatible && !hasSevereLightAvoid) {
      earned += hasSoftLightAvoid ? 22 : 34;
      matchesLight = true;
    } else {
      earned += hasSevereLightAvoid ? -30 : 0;
      matchesLight = false;
    }
    if (hasSoftLightAvoid && !hasPrimary) {
      earned -= 10;
    }
  }

  // 2. Watering preference
  if (criteria.waterFrequency) {
    maxPossible += 18;
    const avoidsDry = avoids.includes('dry_soil') || avoids.includes('dry_heat');
    const avoidsWet = avoids.includes('overwatering') || avoids.includes('waterlogging');
    if (sp.waterFrequency === criteria.waterFrequency) {
      earned += 18;
      matchesWater = true;
    } else if (isAdjacentWater(sp.waterFrequency, criteria.waterFrequency)) {
      earned += 10;
      matchesWater = false;
    } else {
      matchesWater = false;
    }
    if (criteria.waterFrequency === 'low' && avoidsDry) {
      earned -= 12;
      severeConflict = true;
    } else if (criteria.waterFrequency === 'high' && avoidsWet && sp.waterFrequency === 'low') {
      earned -= 12;
    }
  }

  // 3. Humidity preference
  if (criteria.humidityNeed) {
    maxPossible += 15;
    const avoidsDryAir =
      avoids.includes('dry_air') ||
      avoids.includes('dry_heat') ||
      avoids.includes('dry_drafts');
    const avoidsHighHum = avoids.includes('high_humidity');
    if (sp.humidityNeed === criteria.humidityNeed) {
      earned += 15;
      matchesHumidity = true;
    } else if (isAdjacentHumidity(sp.humidityNeed, criteria.humidityNeed)) {
      earned += 8;
      matchesHumidity = false;
    } else {
      matchesHumidity = false;
    }
    if (criteria.humidityNeed === 'low' && avoidsDryAir) {
      earned -= 18;
      severeConflict = true;
    } else if (criteria.humidityNeed === 'high' && avoidsHighHum) {
      earned -= 18;
      severeConflict = true;
    }
  }

  // 4. Difficulty preference (DB currently contains beginner + intermediate, 0 expert rows)
  const effectiveDifficulty =
    criteria.difficulty ?? (lowMaintenanceHint ? 'beginner' : undefined);
  if (effectiveDifficulty) {
    maxPossible += 12;
    if (effectiveDifficulty === 'expert') {
      if (sp.difficulty === 'expert' || sp.difficulty === 'intermediate') {
        earned += 12;
        matchesDifficulty = true;
      } else {
        earned += 5;
        matchesDifficulty = false;
      }
    } else if (sp.difficulty === effectiveDifficulty) {
      earned += 12;
      matchesDifficulty = true;
    } else {
      earned += 4;
      matchesDifficulty = false;
    }
  }

  const normalizedScore =
    maxPossible > 0
      ? Math.max(0, Math.min(100, Math.round((earned / maxPossible) * 100)))
      : 100;

  let matchLevel: 'exact' | 'close' | 'partial';
  if (
    !severeConflict &&
    matchesLight &&
    matchesWater &&
    matchesHumidity &&
    matchesDifficulty
  ) {
    matchLevel = 'exact';
  } else if (!severeConflict && lightCompatible && normalizedScore >= 55) {
    matchLevel = 'close';
  } else {
    matchLevel = 'partial';
  }

  const sortRank = severeConflict
    ? 3
    : matchLevel === 'exact'
      ? 0
      : matchLevel === 'close'
        ? 1
        : 2;

  return {
    scored: {
      ...sp,
      matchScore: normalizedScore,
      matchLevel,
      matchesLight,
      matchesWater,
      matchesHumidity,
      matchesDifficulty,
      hasClimateConflict: severeConflict,
    },
    severeConflict,
    lightCompatible,
    sortRank,
  };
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
  const sampleImageUrlExpr = sql<string | null>`MAX(NULLIF(TRIM(${vendorPlantListings.imageUrl}), '')) FILTER (WHERE (${vendorPlantListings.imageUrl} LIKE 'https://%' OR ${vendorPlantListings.imageUrl} LIKE 'http://%') AND ${vendorPlantListings.imageUrl} NOT LIKE '%/s/%/s/%')`;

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
      sampleImageUrl: sampleImageUrlExpr,
      tableMinVendorPrice: plantPricing.minVendorPrice,
      ownerPrice: plantPricing.ownerPrice,
      pricingNotes: plantPricing.notes,
      pricingUpdatedBy: plantPricing.updatedBy,
      pricingUpdatedAt: plantPricing.updatedAt,
    })
    .from(plantSpecies)
    .leftJoin(vendorPlantListings, eq(vendorPlantListings.speciesId, plantSpecies.speciesId))
    .leftJoin(plantPricing, eq(plantPricing.speciesId, plantSpecies.speciesId))
    .where(whereExpr)
    .groupBy(plantSpecies.speciesId, plantPricing.speciesId)
    .orderBy(...orderByClauses)
    .limit(params.limit);

  return rows.map((r) => {
    const liveMin = r.minVendorPrice !== null ? Number(r.minVendorPrice) : null;
    const storedMin = r.tableMinVendorPrice !== null ? Number(r.tableMinVendorPrice) : null;
    const minVendorPrice =
      storedMin !== null && Number.isFinite(storedMin) && storedMin > 0
        ? storedMin
        : liveMin !== null && Number.isFinite(liveMin) && liveMin > 0
          ? liveMin
          : null;
    const ownerPrice =
      r.ownerPrice !== null && Number.isFinite(Number(r.ownerPrice)) && Number(r.ownerPrice) > 0
        ? Number(r.ownerPrice)
        : null;
    const effectivePrice = ownerPrice ?? minVendorPrice;
    const effectivePriceSource: 'owner_override' | 'vendor_min' | 'none' =
      ownerPrice !== null
        ? 'owner_override'
        : minVendorPrice !== null
          ? 'vendor_min'
          : 'none';

    return {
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
      minVendorPrice,
      maxVendorPrice: r.maxVendorPrice !== null ? Number(r.maxVendorPrice) : null,
      ownerPrice,
      effectivePrice,
      effectivePriceSource,
      pricingNotes: r.pricingNotes || null,
      pricingUpdatedBy: r.pricingUpdatedBy || null,
      pricingUpdatedAt: r.pricingUpdatedAt ? r.pricingUpdatedAt.toISOString() : null,
      totalVendorQuantity: r.totalVendorQuantity ?? 0,
      sampleImageUrl:
        typeof r.sampleImageUrl === 'string' &&
        /^https?:\/\//i.test(r.sampleImageUrl.trim())
          ? r.sampleImageUrl
              .trim()
              .replace(/(\/s\/[a-f0-9]+)\1/i, '$1')
          : null,
      sampleVendorProducts: [],
    };
  });
}

/**
 * Climate-aware SQL + pgvector plant retrieval:
 *  - True safety/scope constraints (balcony_suitable, pet_safe, search) are NEVER relaxed.
 *  - Environmental preferences (light, water, humidity, difficulty) are scored against
 *    light_needs and avoid_conditions so shade plants are never recommended for full sun
 *    and rare combinations (e.g. high water / expert care) return ranked climate-safe matches
 *    instead of empty or mismatched results.
 */
export async function findCandidatePlantSpeciesWithMeta(
  criteria: PlantFilterCriteria
): Promise<{ species: SpeciesWithVendorPricing[]; meta: PlantMatchMeta }> {
  try {
    await ensurePlantSpeciesBootstrapped();

    const limit = Math.min(100, Math.max(1, criteria.limit ?? 28));
    const parsedConstraints = parseUserConstraints(
      `${criteria.constraints || ''} ${criteria.stylePreference || ''}`
    );
    const petSafeOnly = criteria.petSafeOnly ?? parsedConstraints.petSafeOnly;
    const lightProfile = analyzeLightPreference(criteria.lightCondition);

    // Strictly enforced SQL safety & scope clauses (never dropped)
    const whereClauses: SQL[] = [
      sql`${plantSpecies.speciesId} <> 'generic_indian_balcony_ornamental'`,
    ];
    if (criteria.balconyOnly !== false) {
      whereClauses.push(eq(plantSpecies.balconySuitable, true));
    }
    if (petSafeOnly) {
      whereClauses.push(eq(plantSpecies.petSafe, true));
    }
    if (criteria.search && criteria.search.trim()) {
      const q = `%${criteria.search.trim().toLowerCase()}%`;
      whereClauses.push(
        sql`(LOWER(${plantSpecies.commonName}) LIKE ${q} OR LOWER(${plantSpecies.speciesId}) LIKE ${q} OR LOWER(array_to_string(${plantSpecies.aliases}, ' ')) LIKE ${q})`
      );
    }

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

    // Pull the full safety-filtered candidate pool (~100 species max) preserving SQL order (pgvector -> priced -> listings -> name)
    const pool = await querySpeciesWithPricing({
      whereClauses,
      queryVector,
      searchText: criteria.search,
      limit: 200,
    });

    const scoredEntries = pool.map((sp, idx) => ({
      ...scoreSpeciesCompatibility(sp, lightProfile, criteria, parsedConstraints.lowMaintenance),
      sqlOrder: idx,
    }));

    // Exclude climate-conflicting species (e.g. shade ferns that avoid full_sun) whenever
    // non-conflicting alternatives exist (unless the user explicitly searched by name).
    let activePool = scoredEntries;
    let excludedConflicts = 0;
    if (!criteria.search?.trim()) {
      const lightAndSafePool = scoredEntries.filter(
        (e) => !e.severeConflict && e.lightCompatible
      );
      if (lightAndSafePool.length >= 6) {
        excludedConflicts = scoredEntries.length - lightAndSafePool.length;
        activePool = lightAndSafePool;
      } else {
        const nonConflictPool = scoredEntries.filter((e) => !e.severeConflict);
        if (nonConflictPool.length >= 1) {
          excludedConflicts = scoredEntries.length - nonConflictPool.length;
          activePool = nonConflictPool;
        }
      }
    }

    activePool.sort((a, b) => {
      if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
      const scoreDiff = (b.scored.matchScore ?? 0) - (a.scored.matchScore ?? 0);
      if (scoreDiff !== 0) return scoreDiff;
      return a.sqlOrder - b.sqlOrder;
    });

    const sliced = activePool.slice(0, limit).map((e) => e.scored);
    const exactCount = sliced.filter((s) => s.matchLevel === 'exact').length;
    const closeCount = sliced.filter((s) => s.matchLevel === 'close').length;
    const partialCount = sliced.filter((s) => s.matchLevel === 'partial').length;

    const relaxedFilters: string[] = [];
    if (exactCount === 0 && sliced.length > 0) {
      if (criteria.lightCondition && sliced.every((s) => !s.matchesLight)) {
        relaxedFilters.push('light');
      }
      if (criteria.waterFrequency && sliced.every((s) => !s.matchesWater)) {
        relaxedFilters.push('water');
      }
      if (criteria.humidityNeed && sliced.every((s) => !s.matchesHumidity)) {
        relaxedFilters.push('humidity');
      }
      if (criteria.difficulty && sliced.every((s) => !s.matchesDifficulty)) {
        relaxedFilters.push('difficulty');
      }
    }

    return {
      species: sliced,
      meta: {
        exactCount,
        closeCount,
        partialCount,
        totalMatched: sliced.length,
        relaxedFilters,
        excludedConflicts,
      },
    };
  } catch (error) {
    console.error('Failed to query plant_species candidates:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findCandidatePlantSpecies(
  criteria: PlantFilterCriteria
): Promise<SpeciesWithVendorPricing[]> {
  const { species } = await findCandidatePlantSpeciesWithMeta(criteria);
  return species;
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
 * Resolves a list of design plants (by speciesId and/or name) against the canonical
 * plant_species + plant_pricing database tables so the UI always displays real DB
 * records and authoritative pricing (owner_price ?? min_vendor_price).
 */
export async function getPlantSpeciesByIdsOrNames(params: {
  speciesIds?: string[];
  plantNames?: string[];
}): Promise<Array<{ requestedSpeciesId: string | null; requestedName: string | null; species: SpeciesWithVendorPricing }>> {
  try {
    await ensurePlantSpeciesBootstrapped();
    const speciesMap = await getAllSpeciesPricingMap();

    const ids = Array.isArray(params.speciesIds) ? params.speciesIds.slice(0, 50) : [];
    const names = Array.isArray(params.plantNames) ? params.plantNames.slice(0, 50) : [];
    const count = Math.max(ids.length, names.length);
    const results: Array<{
      requestedSpeciesId: string | null;
      requestedName: string | null;
      species: SpeciesWithVendorPricing;
    }> = [];

    for (let i = 0; i < count; i++) {
      const requestedSpeciesId = ids[i]?.trim() || null;
      const requestedName = names[i]?.trim() || null;
      if (!requestedSpeciesId && !requestedName) continue;
      const resolved = resolveDesignPlantToSpecies(
        requestedName || '',
        undefined,
        requestedSpeciesId || undefined,
        speciesMap
      );
      if (resolved) {
        results.push({ requestedSpeciesId, requestedName, species: resolved });
      }
    }

    return results;
  } catch (error) {
    console.error('Failed to resolve plant species by IDs/names:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Re-computes min_vendor_price for every species in plant_pricing from
 * vendor_plant_listings (never overwrites owner_price, notes, or updated_by).
 */
export async function syncPlantPricingFromVendors(): Promise<{
  syncedCount: number;
  withVendorMinCount: number;
}> {
  try {
    await ensurePlantSpeciesBootstrapped();
    await db.execute(sql`
      INSERT INTO plant_pricing (species_id, min_vendor_price, currency, synced_at, updated_at)
      SELECT
        ps.species_id,
        MIN(vpl.price) FILTER (WHERE vpl.price IS NOT NULL AND vpl.price > 0) AS min_vendor_price,
        'INR',
        NOW(),
        NOW()
      FROM plant_species ps
      LEFT JOIN vendor_plant_listings vpl ON vpl.species_id = ps.species_id
      GROUP BY ps.species_id
      ON CONFLICT (species_id) DO UPDATE SET
        min_vendor_price = EXCLUDED.min_vendor_price,
        synced_at = NOW();
    `);

    const [summary] = await db
      .select({
        total: sql<number>`COUNT(*)::int`,
        withMin: sql<number>`COUNT(${plantPricing.minVendorPrice}) FILTER (WHERE ${plantPricing.minVendorPrice} IS NOT NULL AND ${plantPricing.minVendorPrice} > 0)::int`,
      })
      .from(plantPricing);

    return {
      syncedCount: summary?.total ?? 0,
      withVendorMinCount: summary?.withMin ?? 0,
    };
  } catch (error) {
    console.error('Failed to sync plant_pricing from vendors:', error);
    throw new Error('Unable to sync plant pricing right now.', { cause: error });
  }
}

export async function listPlantPricingRows(params?: {
  search?: string;
  filter?: 'all' | 'overridden' | 'vendor_min' | 'unpriced';
}) {
  try {
    await ensurePlantSpeciesBootstrapped();

    const rows = await db
      .select({
        speciesId: plantSpecies.speciesId,
        commonName: plantSpecies.commonName,
        careGuide: plantSpecies.careGuide,
        difficulty: plantSpecies.difficulty,
        waterFrequency: plantSpecies.waterFrequency,
        petSafe: plantSpecies.petSafe,
        balconySuitable: plantSpecies.balconySuitable,
        vendorListingCount: sql<number>`COUNT(${vendorPlantListings.listingId})::int`,
        pricedListingCount: sql<number>`COUNT(${vendorPlantListings.price}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)::int`,
        liveMinVendorPrice: sql<string | null>`MIN(${vendorPlantListings.price}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)`,
        liveMaxVendorPrice: sql<string | null>`MAX(${vendorPlantListings.price}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)`,
        storedMinVendorPrice: plantPricing.minVendorPrice,
        ownerPrice: plantPricing.ownerPrice,
        currency: plantPricing.currency,
        notes: plantPricing.notes,
        updatedBy: plantPricing.updatedBy,
        syncedAt: plantPricing.syncedAt,
        updatedAt: plantPricing.updatedAt,
      })
      .from(plantSpecies)
      .leftJoin(vendorPlantListings, eq(vendorPlantListings.speciesId, plantSpecies.speciesId))
      .leftJoin(plantPricing, eq(plantPricing.speciesId, plantSpecies.speciesId))
      .groupBy(plantSpecies.speciesId, plantPricing.speciesId)
      .orderBy(asc(plantSpecies.commonName));

    const normalized = rows.map((r) => {
      const liveMin =
        r.liveMinVendorPrice !== null && Number(r.liveMinVendorPrice) > 0
          ? Number(r.liveMinVendorPrice)
          : null;
      const liveMax =
        r.liveMaxVendorPrice !== null && Number(r.liveMaxVendorPrice) > 0
          ? Number(r.liveMaxVendorPrice)
          : null;
      const storedMin =
        r.storedMinVendorPrice !== null && Number(r.storedMinVendorPrice) > 0
          ? Number(r.storedMinVendorPrice)
          : null;
      const minVendorPrice = storedMin ?? liveMin;
      const ownerPrice =
        r.ownerPrice !== null && Number(r.ownerPrice) > 0 ? Number(r.ownerPrice) : null;
      const effectivePrice = ownerPrice ?? minVendorPrice;
      const priceSource: 'owner_override' | 'vendor_min' | 'none' =
        ownerPrice !== null
          ? 'owner_override'
          : minVendorPrice !== null
            ? 'vendor_min'
            : 'none';

      return {
        speciesId: r.speciesId,
        commonName: r.commonName,
        botanicalName: r.careGuide?.botanicalName || null,
        difficulty: r.difficulty,
        waterFrequency: r.waterFrequency,
        petSafe: r.petSafe,
        balconySuitable: r.balconySuitable,
        vendorListingCount: r.vendorListingCount ?? 0,
        pricedListingCount: r.pricedListingCount ?? 0,
        liveMinVendorPrice: liveMin,
        liveMaxVendorPrice: liveMax,
        minVendorPrice,
        ownerPrice,
        effectivePrice,
        priceSource,
        currency: r.currency || 'INR',
        notes: r.notes || null,
        updatedBy: r.updatedBy || null,
        syncedAt: r.syncedAt ? r.syncedAt.toISOString() : null,
        updatedAt: r.updatedAt ? r.updatedAt.toISOString() : null,
      };
    });

    const summary = {
      total: normalized.length,
      overridden: normalized.filter((r) => r.priceSource === 'owner_override').length,
      vendorMin: normalized.filter((r) => r.priceSource === 'vendor_min').length,
      unpriced: normalized.filter((r) => r.priceSource === 'none').length,
    };

    const searchLower = params?.search?.trim().toLowerCase() || '';
    const filter = params?.filter || 'all';

    const filtered = normalized.filter((row) => {
      if (filter === 'overridden' && row.priceSource !== 'owner_override') return false;
      if (filter === 'vendor_min' && row.priceSource !== 'vendor_min') return false;
      if (filter === 'unpriced' && row.priceSource !== 'none') return false;
      if (!searchLower) return true;
      return (
        row.commonName.toLowerCase().includes(searchLower) ||
        row.speciesId.toLowerCase().includes(searchLower) ||
        (row.botanicalName || '').toLowerCase().includes(searchLower)
      );
    });

    // Show overridden & vendor-priced species first for quick owner management
    filtered.sort((a, b) => {
      const rank = (s: 'owner_override' | 'vendor_min' | 'none') =>
        s === 'owner_override' ? 0 : s === 'vendor_min' ? 1 : 2;
      const diff = rank(a.priceSource) - rank(b.priceSource);
      if (diff !== 0) return diff;
      return a.commonName.localeCompare(b.commonName);
    });

    return { rows: filtered, summary };
  } catch (error) {
    console.error('Failed to list plant_pricing rows:', error);
    throw new Error('Unable to load plant pricing table.', { cause: error });
  }
}

export async function updateOwnerPlantPrice(params: {
  speciesId: string;
  ownerPrice: number | null;
  notes?: string | null;
  updatedBy: string;
}) {
  try {
    await ensurePlantSpeciesBootstrapped();

    // Ensure the speciesId exists in plant_species
    const [exists] = await db
      .select({ speciesId: plantSpecies.speciesId })
      .from(plantSpecies)
      .where(eq(plantSpecies.speciesId, params.speciesId))
      .limit(1);

    if (!exists) {
      return null;
    }

    // Read current minimum vendor price to preserve/seed on upsert
    const [minRow] = await db
      .select({
        minPrice: sql<string | null>`MIN(${vendorPlantListings.price}) FILTER (WHERE ${vendorPlantListings.price} IS NOT NULL AND ${vendorPlantListings.price} > 0)`,
      })
      .from(vendorPlantListings)
      .where(eq(vendorPlantListings.speciesId, params.speciesId));

    const minVendorStr =
      minRow?.minPrice !== null && minRow?.minPrice !== undefined && Number(minRow.minPrice) > 0
        ? Number(minRow.minPrice).toFixed(2)
        : null;
    const ownerPriceStr =
      params.ownerPrice !== null ? Number(params.ownerPrice).toFixed(2) : null;
    const cleanNotes =
      typeof params.notes === 'string' && params.notes.trim()
        ? params.notes.trim().slice(0, 300)
        : null;

    await db
      .insert(plantPricing)
      .values({
        speciesId: params.speciesId,
        minVendorPrice: minVendorStr,
        ownerPrice: ownerPriceStr,
        currency: 'INR',
        notes: cleanNotes,
        updatedBy: params.updatedBy,
        syncedAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: plantPricing.speciesId,
        set: {
          minVendorPrice: sql`COALESCE(${plantPricing.minVendorPrice}, ${minVendorStr})`,
          ownerPrice: ownerPriceStr,
          notes: cleanNotes,
          updatedBy: params.updatedBy,
          updatedAt: new Date(),
        },
      });

    const { rows, summary } = await listPlantPricingRows({ search: params.speciesId });
    const updatedRow = rows.find((r) => r.speciesId === params.speciesId) || null;
    return { row: updatedRow, summary };
  } catch (error) {
    console.error('Failed to update owner plant price:', error);
    throw new Error('Unable to save owner plant price.', { cause: error });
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
    vendorSku?: string;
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
            vendorSku: item.vendorSku || null,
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
              vendorSku: item.vendorSku || null,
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
            vendorSku: item.vendorSku || null,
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
              vendorSku: item.vendorSku || null,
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

    if (syncedPlants > 0) {
      await syncPlantPricingFromVendors().catch(() => {});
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
