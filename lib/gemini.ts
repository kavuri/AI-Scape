import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type {
  BeforeAfterArtifact,
  CostLineItem,
  DesignPlanArtifact,
  EnvironmentConditions,
  LandscapeOptionItem,
  LandscapeOptionsArtifact,
  LandscapePerspectiveView,
  NurseryPlace,
  PlantRecommendation,
  SpaceDimensions,
} from '@/lib/types';
import { buildSpaceSizingPromptBlock } from '@/lib/spaceSizing';
import type { RawGooglePlace } from '@/lib/places';
import {
  findCandidatePlantSpecies,
  getAllSpeciesPricingMap,
  resolveDesignPlantToSpecies,
  type SpeciesWithVendorPricing,
} from '@/src/db/plantSpeciesService.ts';

function formatSpeciesCatalogForPrompt(candidates: SpeciesWithVendorPricing[]): string {
  if (candidates.length === 0) return '';
  const lines = candidates.map((sp) => {
    const aliases = sp.aliases.slice(0, 3).join(', ');
    const priceInfo =
      sp.effectivePrice !== null && sp.effectivePrice > 0
        ? sp.effectivePriceSource === 'owner_override'
          ? `price=₹${Math.round(sp.effectivePrice)} (owner-set catalog price)`
          : `price=₹${Math.round(sp.effectivePrice)} (min vendor price across ${sp.pricedListingCount} priced / ${sp.vendorListingCount} total vendor listings)`
        : `vendor_listings=${sp.vendorListingCount} (price pending)`;
    const petLabel =
      sp.petSafe === true ? 'pet_safe=true' : sp.petSafe === false ? 'pet_safe=false' : 'pet_safe=unknown';
    const light = sp.lightNeeds.join(',');
    const avoid = sp.avoidConditions.length > 0 ? ` avoid=[${sp.avoidConditions.join(',')}]` : '';
    const zones = sp.careGuide?.placementZones?.length
      ? ` zones=[${sp.careGuide.placementZones.join(',')}]`
      : '';
    const care = sp.careGuide?.indianClimateNotes
      ? ` care="${sp.careGuide.indianClimateNotes}"`
      : '';
    const matchTag = sp.matchLevel
      ? ` match=${sp.matchLevel}${typeof sp.matchScore === 'number' ? `(${sp.matchScore}%)` : ''}`
      : '';
    return `- species_id="${sp.speciesId}" | name="${sp.commonName}"${aliases ? ` (aliases: ${aliases})` : ''} | light=[${light}]${avoid}${zones} | water=${sp.waterFrequency || 'moderate'} | humidity=${sp.humidityNeed || 'medium'} | ${petLabel} | difficulty=${sp.difficulty || 'beginner'}${matchTag} | ${priceInfo}${care}`;
  });
  return [
    'APPROVED PLANT SPECIES CATALOG (from plant_species database — EVERY recommended plant MUST come from this list and include its exact speciesId):',
    ...lines,
  ].join('\n');
}

function matchCostItemForPlant(
  costItems: CostLineItem[],
  plantName: string,
  speciesCommonName: string,
  speciesId: string,
  usedIndices: Set<number>
): number {
  const tokens = `${plantName} ${speciesCommonName} ${speciesId.replace(/_/g, ' ')}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  let bestIdx = -1;
  let bestScore = 0;

  for (let i = 0; i < costItems.length; i++) {
    if (usedIndices.has(i)) continue;
    const item = costItems[i];
    if (item.category !== 'plant') continue;
    const hay = item.item.toLowerCase();
    let score = 0;
    if (hay.includes(plantName.toLowerCase()) || hay.includes(speciesCommonName.toLowerCase())) {
      score += 10;
    }
    for (const tk of tokens) {
      if (hay.includes(tk)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestScore > 0 ? bestIdx : -1;
}

function resolveRequiredPlants(
  rawNames: string[] | undefined,
  speciesMap: Map<string, SpeciesWithVendorPricing>
): {
  requiredSpecies: SpeciesWithVendorPricing[];
  unresolvedNames: string[];
  allRequiredLabels: string[];
} {
  const cleaned = Array.isArray(rawNames)
    ? Array.from(
        new Set(
          rawNames
            .filter((n): n is string => typeof n === 'string')
            .map((n) => n.trim())
            .filter(Boolean)
        )
      ).slice(0, 12)
    : [];

  const requiredSpecies: SpeciesWithVendorPricing[] = [];
  const seenIds = new Set<string>();
  const unresolvedNames: string[] = [];
  const allRequiredLabels: string[] = [];

  for (const raw of cleaned) {
    const resolved =
      speciesMap.size > 0
        ? resolveDesignPlantToSpecies(raw, undefined, raw, speciesMap)
        : null;
    if (resolved && resolved.speciesId !== 'generic_indian_balcony_ornamental') {
      if (!seenIds.has(resolved.speciesId)) {
        seenIds.add(resolved.speciesId);
        requiredSpecies.push(resolved);
        allRequiredLabels.push(resolved.commonName);
      }
    } else {
      unresolvedNames.push(raw);
      allRequiredLabels.push(raw);
    }
  }

  return { requiredSpecies, unresolvedNames, allRequiredLabels };
}

function pinRequiredSpeciesFirst(
  candidates: SpeciesWithVendorPricing[],
  requiredSpecies: SpeciesWithVendorPricing[]
): SpeciesWithVendorPricing[] {
  if (requiredSpecies.length === 0) return candidates;
  const requiredIds = new Set(requiredSpecies.map((s) => s.speciesId));
  return [...requiredSpecies, ...candidates.filter((c) => !requiredIds.has(c.speciesId))];
}

function pickPlacementZone(
  sp: SpeciesWithVendorPricing,
  allowHanging: boolean
): 'hanging' | 'railing' | 'floor' {
  const zones = (sp.careGuide?.placementZones || []).map((z) => z.toLowerCase());
  if (allowHanging && zones.some((z) => z.includes('hang'))) return 'hanging';
  if (zones.some((z) => z.includes('rail'))) return 'railing';
  return 'floor';
}

function defaultPotForPlacement(placement: 'hanging' | 'railing' | 'floor'): string {
  if (placement === 'hanging') return 'Hanging macramé basket';
  if (placement === 'railing') return 'Railing planter box';
  return 'Terracotta or ceramic floor pot';
}

function formatMandatoryPlantsBlock(
  requiredSpecies: SpeciesWithVendorPricing[],
  unresolvedNames: string[]
): string {
  if (requiredSpecies.length === 0 && unresolvedNames.length === 0) return '';
  const lines = [
    ...requiredSpecies.map(
      (sp) =>
        `- MANDATORY: species_id="${sp.speciesId}" | name="${sp.commonName}"${sp.careGuide?.botanicalName ? ` (${sp.careGuide.botanicalName})` : ''}`
    ),
    ...unresolvedNames.map((name) => `- MANDATORY: name="${name}"`),
  ];
  return [
    'MANDATORY USER-SELECTED PLANTS (STRICT REQUIREMENT):',
    'The user specifically chose the following plants for this redesign. EVERY generated layout option MUST prominently feature ALL of these exact plants as core focal plants in:',
    '(a) the plants[] array (with exact speciesId and name),',
    '(b) the costItems[] array (matching plant line items), AND',
    '(c) the visualEditPrompt (explicitly naming each selected plant and describing its visible placement in the photo).',
    ...lines,
  ].join('\n');
}

const TEXT_MODEL = 'gemini-3.5-flash-lite';
const IMAGE_EDIT_MODEL = 'gemini-3.1-flash-lite-image';

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please set GEMINI_API_KEY in Settings > Secrets or .env.local.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function getGeminiBetaClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please set GEMINI_API_KEY in Settings > Secrets or .env.local.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function formatGeminiError(err: unknown): {
  message: string;
  status: number;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota')
  ) {
    return {
      message:
        'Gemini API quota or rate limit was reached. Wait a moment or select a billing-enabled API key in Settings > Secrets.',
      status: 429,
    };
  }

  if (
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      message:
        'Gemini API key authentication failed. Check that GEMINI_API_KEY is valid in Settings > Secrets.',
      status: 403,
    };
  }

  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      message:
        'The requested Gemini model was not found for this API key. Check your model access or billing tier in Settings > Secrets.',
      status: 404,
    };
  }

  return {
    message: raw || 'An unexpected error occurred while calling Gemini.',
    status: 500,
  };
}

/**
 * Low-level image-to-image editor using gemini-3.1-flash-lite-image.
 * Preserves the exact customer space geometry, walls, railings, floor, and skyline.
 */
export async function renderEditedSpacePhoto(params: {
  imageBase64: string;
  mimeType: string;
  editInstructions: string;
  styleLabel?: string;
  referenceAfterBase64?: string;
  referenceAfterMimeType?: string;
  angleLabel?: string;
}): Promise<{ afterImageUrl: string; caption: string }> {
  const ai = getGeminiClient();
  const hasStyleRef = Boolean(params.referenceAfterBase64);

  const prompt = [
    'You are an expert architectural landscape visualizer editing a real customer photograph.',
    params.styleLabel ? `Target Landscape Direction: ${params.styleLabel}` : '',
    params.angleLabel ? `Target Camera Perspective: ${params.angleLabel}` : '',
    `Landscape design to render: ${params.editInstructions}`,
    hasStyleRef
      ? 'MULTI-PERSPECTIVE CONSISTENCY RULE: The FIRST image is the exact raw camera angle to edit. The SECOND image is the ALREADY-APPROVED finished design rendered from another angle of the SAME space. Render the exact same plant species, planter styles/colors/materials, lighting fixtures, deck tiles/rugs, and layout aesthetic into the FIRST image so both angles clearly show the same completed installation from different perspectives.'
      : '',
    'STRICT PRESERVATION RULES:',
    '- Keep the EXACT original camera angle, focal length, balcony/room walls, railings, columns, doors/windows, floor plane, and exterior background view of the FIRST image untouched.',
    '- Naturally place the specified plants, hanging baskets, railing boxes, floor planters, outdoor rugs/deck tiles, trellises, and warm subtle garden lights inside the real space.',
    '- Match natural daylight direction, shadows, perspective, and surface reflections so it looks like a real photograph taken after installation.',
    '- Never add text labels, watermarks, price tags, or split frames.',
  ]
    .filter(Boolean)
    .join('\n');

  const requestParts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [
    {
      inlineData: {
        mimeType: params.mimeType || 'image/jpeg',
        data: params.imageBase64,
      },
    },
  ];
  if (params.referenceAfterBase64) {
    requestParts.push({
      inlineData: {
        mimeType: params.referenceAfterMimeType || 'image/png',
        data: params.referenceAfterBase64,
      },
    });
  }
  requestParts.push({ text: prompt });

  let response;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await ai.models.generateContent({
        model: IMAGE_EDIT_MODEL,
        contents: {
          parts: requestParts,
        },
      });
      break;
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const isTransient =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('resource_exhausted') ||
        msg.includes('unavailable');
      if (attempt < 2 && isTransient) {
        await new Promise((resolve) => setTimeout(resolve, 1600 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }

  const parts = response?.candidates?.[0]?.content?.parts ?? [];
  let editedBase64: string | null = null;
  let editedMime = 'image/png';
  let caption = '';

  for (const part of parts) {
    if (part.thought) continue;
    if (part.inlineData?.data) {
      editedBase64 = part.inlineData.data;
      editedMime = part.inlineData.mimeType || 'image/png';
    } else if (part.text) {
      caption += part.text;
    }
  }

  if (!editedBase64) {
    throw new Error(
      'The image editing model did not return an edited photograph. Try a slightly clearer prompt or verify image model billing access in Settings > Secrets.'
    );
  }

  return {
    afterImageUrl: `data:${editedMime};base64,${editedBase64}`,
    caption: caption.trim(),
  };
}

/**
 * Single targeted image edit artifact.
 */
export async function executeEditBalconyImage(params: {
  imageBase64: string;
  mimeType: string;
  editInstructions: string;
  beforeImageUrl: string;
}): Promise<BeforeAfterArtifact> {
  const rendered = await renderEditedSpacePhoto({
    imageBase64: params.imageBase64,
    mimeType: params.mimeType,
    editInstructions: params.editInstructions,
  });

  return {
    id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'before_after',
    title: 'Balcony Transformation Preview',
    summary:
      rendered.caption ||
      `Applied "${params.editInstructions}" while preserving the original space architecture and view.`,
    beforeImageUrl: params.beforeImageUrl,
    afterImageUrl: rendered.afterImageUrl,
    editInstructions: params.editInstructions,
    preservedElements: [
      'Original railing & walls',
      'Existing floor geometry',
      'Natural exterior view',
    ],
  };
}

const threeOptionsPlanSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    galleryTitle: {
      type: Type.STRING,
      description: 'Short editorial heading for the pictorial layout options',
    },
    climateNote: {
      type: Type.STRING,
      description: 'One concise sentence on regional plant suitability for the city',
    },
    currencyCode: {
      type: Type.STRING,
      description: 'ISO 4217 code localized to the user city, e.g. INR, USD, EUR, GBP',
    },
    currencySymbol: {
      type: Type.STRING,
      description: 'Currency symbol, e.g. ₹, $, €, £',
    },
    options: {
      type: Type.ARRAY,
      description: 'Visually and spatially distinct landscaping layout concepts for the uploaded photo',
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Memorable layout concept name (never mention price tiers like Low, Medium, High, Budget, or Luxury)',
          },
          styleLabel: {
            type: Type.STRING,
            description: '2-3 word style label, e.g. Lush Tropical, Terracotta Courtyard, Zen Minimal',
          },
          layoutFocus: {
            type: Type.STRING,
            description: 'Short 2-4 word spatial arrangement descriptor, e.g. Vertical Railing Cascade, Tiered Corner Cluster, Linear Perimeter Frame',
          },
          tagline: {
            type: Type.STRING,
            description: 'Short 1-sentence spatial and botanical appeal of this layout',
          },
          summary: {
            type: Type.STRING,
            description: '2-sentence architectural summary of layout geometry, plants, pots, and decor',
          },
          visualEditPrompt: {
            type: Type.STRING,
            description:
              'Rich, concrete visual editing instructions describing exact spatial placement, plants, hanging baskets, railing boxes, floor planters, pot materials, tiles/mats, and lighting to render directly into the uploaded photo so this layout looks unmistakably distinct from every other option.',
          },
          estimatedSetupTime: {
            type: Type.STRING,
            description: 'e.g. Half-day setup (3-4 hrs)',
          },
          maintenanceLevel: {
            type: Type.STRING,
            enum: ['Low', 'Moderate', 'Lush Care'],
          },
          plants: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                speciesId: {
                  type: Type.STRING,
                  description: 'Exact species_id from the APPROVED PLANT SPECIES CATALOG',
                },
                name: { type: Type.STRING },
                botanicalName: {
                  type: Type.STRING,
                  description: 'Concise scientific name',
                },
                placement: {
                  type: Type.STRING,
                  enum: ['hanging', 'railing', 'floor'],
                },
                quantity: { type: Type.INTEGER },
                potPairing: { type: Type.STRING },
                unitPrice: {
                  type: Type.NUMBER,
                  description: 'Local nursery price per plant in city currency (use avg_vendor_price when provided)',
                },
                watering: {
                  type: Type.STRING,
                  description: 'Concise watering schedule, e.g. 2-3x weekly when top inch dries',
                },
                fertilizer: {
                  type: Type.STRING,
                  description: 'Concise fertilizer feed, e.g. Balanced NPK monthly in warm months',
                },
                sunlightCare: {
                  type: Type.STRING,
                  description: 'Concise sun/humidity exposure, e.g. Bright indirect light, avoid harsh noon glare',
                },
                maintenanceNeeded: {
                  type: Type.STRING,
                  description: 'Concise ongoing maintenance, e.g. Prune yellow leaves monthly, wipe dust off foliage',
                },
              },
              required: [
                'speciesId',
                'name',
                'botanicalName',
                'placement',
                'quantity',
                'potPairing',
                'unitPrice',
                'watering',
                'fertilizer',
                'sunlightCare',
                'maintenanceNeeded',
              ],
            },
          },
          decorItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  enum: ['planter', 'lighting', 'decor', 'soil_care'],
                },
                quantity: { type: Type.INTEGER },
                unitPrice: {
                  type: Type.NUMBER,
                  description: 'Local unit price per material/pot/decor item in city currency',
                },
                details: {
                  type: Type.STRING,
                  description: 'Short dimensions, finish/material, and exact placement visible in the render',
                },
              },
              required: ['name', 'category', 'quantity', 'unitPrice', 'details'],
            },
          },
          costItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                item: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  enum: ['plant', 'planter', 'lighting', 'soil_care', 'decor', 'labor'],
                },
                placement: {
                  type: Type.STRING,
                  enum: ['hanging', 'railing', 'floor', 'general'],
                },
                quantity: { type: Type.INTEGER },
                unitPrice: { type: Type.NUMBER },
                notes: { type: Type.STRING },
              },
              required: ['item', 'category', 'placement', 'quantity', 'unitPrice'],
            },
          },
        },
        required: [
          'title',
          'styleLabel',
          'layoutFocus',
          'tagline',
          'summary',
          'visualEditPrompt',
          'estimatedSetupTime',
          'maintenanceLevel',
          'plants',
          'decorItems',
          'costItems',
        ],
      },
    },
  },
  required: ['galleryTitle', 'climateNote', 'currencyCode', 'currencySymbol', 'options'],
};

interface RawThreeOptionsResponse {
  galleryTitle: string;
  climateNote: string;
  currencyCode: string;
  currencySymbol: string;
  options: Array<{
    title: string;
    styleLabel: string;
    layoutFocus?: string;
    tagline: string;
    summary: string;
    visualEditPrompt: string;
    estimatedSetupTime: string;
    maintenanceLevel: 'Low' | 'Moderate' | 'Lush Care';
    plants: LandscapeOptionItem['plants'];
    decorItems: LandscapeOptionItem['decorItems'];
    costItems: Array<{
      item: string;
      category: CostLineItem['category'];
      placement: CostLineItem['placement'];
      quantity: number;
      unitPrice: number;
      notes?: string;
    }>;
  }>;
}

function computeTokenDeposit(total: number, currencyCode: string): number {
  const raw = total * 0.15;
  if (currencyCode === 'INR') {
    const rounded = Math.round(raw / 100) * 100;
    return Math.max(500, Math.min(total, rounded || 500));
  }
  const rounded = Math.round(raw / 5) * 5;
  return Math.max(15, Math.min(total, rounded || 15));
}

async function mapSettledWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let cursor = 0;

  async function runWorker() {
    while (cursor < items.length) {
      const idx = cursor++;
      try {
        const value = await worker(items[idx], idx);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

/**
 * Generates all 9 distinct pictorial landscaping layout options in one batch (each with an AI-edited
 * photo of the user's space, plant/material list, localized itemized cost breakdown, and token deposit).
 */
export async function executeGenerateLandscapeOptions(params: {
  imageBase64: string;
  mimeType: string;
  beforeImageUrl: string;
  additionalImages?: Array<{ base64: string; mimeType: string; dataUrl: string }>;
  stylePreference: string;
  lightCondition: string;
  environmentConditions?: EnvironmentConditions;
  spaceDimensions?: SpaceDimensions | null;
  constraints: string;
  city: string;
  count?: number;
  startOptionNumber?: number;
  existingLayouts?: Array<{ title: string; styleLabel: string; layoutFocus?: string }>;
  requiredPlants?: string[];
}): Promise<LandscapeOptionsArtifact> {
  const ai = getGeminiClient();
  const requestedCount = Math.min(9, Math.max(1, params.count ?? 9));
  const startOptionNumber = Math.max(1, params.startOptionNumber ?? 1);
  const priorDesigns = params.existingLayouts || [];
  const env = params.environmentConditions;

  const priorText =
    priorDesigns.length > 0
      ? `Previously generated layouts to AVOID repeating (create fresh spatial arrangements, materials, and plant palettes unlike any of these):\n${priorDesigns
          .map(
            (d, i) =>
              `- #${i + 1}: ${d.title} (${d.styleLabel}${d.layoutFocus ? ` — ${d.layoutFocus}` : ''})`
          )
          .join('\n')}`
      : '';

  // Stage 1 + 2: Retrieve grounded plant_species candidates & full pricing map from Cloud SQL
  let candidateSpecies: SpeciesWithVendorPricing[] = [];
  let speciesMap = new Map<string, SpeciesWithVendorPricing>();
  try {
    const [candidates, allMap] = await Promise.all([
      findCandidatePlantSpecies({
        lightCondition: env?.lightCondition || params.lightCondition,
        waterFrequency:
          env?.waterFrequency && env.waterFrequency !== 'any'
            ? env.waterFrequency
            : undefined,
        humidityNeed:
          env?.humidityNeed && env.humidityNeed !== 'any'
            ? env.humidityNeed
            : undefined,
        difficulty:
          env?.difficulty && env.difficulty !== 'any'
            ? env.difficulty
            : undefined,
        petSafeOnly: env?.petSafeOnly ? true : undefined,
        constraints: params.constraints,
        stylePreference: params.stylePreference,
        city: params.city,
        balconyOnly: true,
        limit: 32,
      }),
      getAllSpeciesPricingMap(),
    ]);
    candidateSpecies = candidates;
    speciesMap = allMap;
  } catch (err) {
    console.warn('Could not load plant_species catalog for landscape options:', err);
  }

  const { requiredSpecies, unresolvedNames, allRequiredLabels } = resolveRequiredPlants(
    params.requiredPlants,
    speciesMap
  );
  const prioritizedCandidates = pinRequiredSpeciesFirst(candidateSpecies, requiredSpecies);
  const mandatoryPlantsBlock = formatMandatoryPlantsBlock(requiredSpecies, unresolvedNames);
  const speciesCatalogPrompt = formatSpeciesCatalogForPrompt(prioritizedCandidates);

  const envSummaryLines = env
    ? [
        env.waterFrequency !== 'any' ? `Watering Preference: ${env.waterFrequency}` : '',
        env.humidityNeed !== 'any' ? `Humidity Level: ${env.humidityNeed}` : '',
        env.difficulty !== 'any' ? `Care Difficulty: ${env.difficulty}` : '',
        env.petSafeOnly ? 'Pet Safety: Strictly pet-safe non-toxic plants only' : '',
      ].filter(Boolean)
    : [];

  const spaceBlock = params.spaceDimensions
    ? buildSpaceSizingPromptBlock(params.spaceDimensions)
    : '';

  const extraImages = (params.additionalImages || []).slice(0, 3);
  const multiAngleNote =
    extraImages.length > 0
      ? `MULTI-ANGLE INPUT: You are given ${extraImages.length + 1} photos of the SAME space taken from different perspectives (Image 1 is the primary angle; Images 2–${extraImages.length + 1} show additional corners, walls, or railings). Combine details from ALL photos to design a cohesive layout that fits every visible edge and corner realistically.`
      : '';

  const planningPrompt = [
    extraImages.length > 0
      ? `Analyze ALL ${extraImages.length + 1} uploaded photographs of the same customer space carefully (combine railing/wall spans, corners, doors, floor space, vertical height, and daylight across every angle).`
      : 'Analyze the uploaded photograph of the customer space carefully (railing/wall structure, floor space, vertical height, and daylight).',
    multiAngleNote,
    `Create EXACTLY ${requestedCount} visually and spatially distinct landscaping layout option${requestedCount === 1 ? '' : 's'} tailored to this exact space in one JSON array.`,
    `City / Region: ${params.city}`,
    `Light Condition: ${env?.lightCondition || params.lightCondition}`,
    ...envSummaryLines,
    spaceBlock,
    `User Style / Request: ${params.stylePreference}`,
    `Additional Constraints: ${params.constraints || 'None specified'}`,
    priorText,
    mandatoryPlantsBlock,
    speciesCatalogPrompt,
    '',
    `Requirements for the ${requestedCount} layout option${requestedCount === 1 ? '' : 's'}:`,
    '1. DO NOT organize, name, or differentiate options as low-cost, medium-cost, or high-cost tiers (never use words like "Budget", "Low Cost", "Mid-Tier", "Economy", "Premium", or "Luxury" in titles or labels). Instead, vary the SPATIAL LAYOUT and aesthetic direction across all 9 concepts—such as vertical railing cascades with open floor, tiered corner sanctuaries, asymmetric perimeter frames, sculptural specimen groupings, herb & trellis walls, stepped timber/stone borders, Mediterranean terracotta rows, hanging macramé canopies, and warm lantern evening nooks.',
    allRequiredLabels.length > 0
      ? `2. Include ALL ${allRequiredLabels.length} MANDATORY USER-SELECTED PLANTS listed above as the primary plants at the front of EVERY option's plants[] array (vary their arrangement, pot styles, heights, and pairings across the ${requestedCount} layouts so each option feels spatially distinct while showcasing the exact same selected plants).${params.spaceDimensions ? ' Scale plant quantities and containers to the Measured Space Dimensions above.' : ''}`
      : params.spaceDimensions
        ? '2. SCALE plant counts, planter counts, hanging baskets, and potting soil strictly to the Measured Space Dimensions above! Choose 3–6 distinct plant entries whose summed quantities match the Recommended Container & Plant Capacity range (floor pots, railing planters, hanging baskets, and soil kg). Do NOT add hanging baskets if clearance is below 7.5 ft, and avoid oversized trees in narrow spaces.'
        : '2. Keep each option concise and crisp (3 plant entries, 2-3 decor/material entries, 5-6 costItems) so all 9 options fit cleanly and completely in the JSON response.',
    allRequiredLabels.length > 0
      ? '3. Use the exact speciesId and avg_vendor_price/price from the catalog for every plant. Include watering, fertilizer, sunlightCare, and maintenanceNeeded (all concise phrases) for EVERY plant. Only add extra non-selected plants if needed to complete the layout, and prioritize the selected plants first.'
      : '3. Recommend ONLY plants present in the APPROVED PLANT SPECIES CATALOG above that thrive in the stated city climate, light condition, and user constraints (such as pet safety or low maintenance). Set each plant\'s speciesId to its exact catalog species_id and use its avg_vendor_price as unitPrice when listed. Include watering, fertilizer, sunlightCare, and maintenanceNeeded (all concise phrases) for EVERY plant.',
    '4. For every decor/material item (pots, hanging baskets, railing planters, floor mats/deck tiles, trellises, warm lights), specify exact localized unitPrice, realistic quantities matching the measured space, and concise visual details (dimensions, finish, color, and where placed in the rendered layout).',
    '5. Include plants, planters, lighting, potting soil (sized to the measured space when provided), and gardener installation/setup labor in costItems.',
    '6. Localize currencyCode, currencySymbol, and realistic local nursery + gardener installation prices for the user city.',
    allRequiredLabels.length > 0
      ? `7. Write vivid, concrete 2-sentence visualEditPrompt instructions for each option that EXPLICITLY name and visibly place ALL of these user-selected plants: ${allRequiredLabels.join(', ')}. Make the ${requestedCount} after-photos unmistakably distinct in layout while clearly displaying these exact plants.`
      : '7. Write vivid, concrete 2-sentence visualEditPrompt instructions for each option so the photo editor generates 9 unmistakably distinct after-photos of the exact uploaded space.',
  ]
    .filter(Boolean)
    .join('\n');

  const planContents: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [
    {
      inlineData: {
        mimeType: params.mimeType || 'image/jpeg',
        data: params.imageBase64,
      },
    },
    ...extraImages.map((img) => ({
      inlineData: {
        mimeType: img.mimeType || 'image/jpeg',
        data: img.base64,
      },
    })),
    { text: planningPrompt },
  ];

  const planRes = await ai.models.generateContent({
    model: TEXT_MODEL,
    contents: planContents,
    config: {
      responseMimeType: 'application/json',
      responseSchema: threeOptionsPlanSchema,
      temperature: 0.65,
    },
  });

  if (!planRes.text) {
    throw new Error('Gemini did not return landscaping layout concepts.');
  }

  const parsed = JSON.parse(planRes.text) as RawThreeOptionsResponse;
  const currencyCode = parsed.currencyCode || 'INR';
  const currencySymbol = parsed.currencySymbol || '₹';
  const rawOptions = (parsed.options || []).slice(0, requestedCount);

  if (rawOptions.length === 0) {
    throw new Error('Could not generate landscaping layout concepts for this space.');
  }

  // Deterministically guarantee every user-selected plant is in every option's plants[]
  // and visualEditPrompt BEFORE image rendering so both visuals and itemized lists match.
  const allowHanging = !(
    params.spaceDimensions?.heightFt && params.spaceDimensions.heightFt < 7.5
  );
  if (requiredSpecies.length > 0 || unresolvedNames.length > 0) {
    for (const opt of rawOptions) {
      const currentPlants = Array.isArray(opt.plants) ? [...opt.plants] : [];
      const presentSpeciesIds = new Set<string>();
      const presentNames = new Set<string>();

      for (const p of currentPlants) {
        const resolved =
          speciesMap.size > 0
            ? resolveDesignPlantToSpecies(p.name, p.botanicalName, p.speciesId, speciesMap)
            : null;
        if (resolved && resolved.speciesId !== 'generic_indian_balcony_ornamental') {
          presentSpeciesIds.add(resolved.speciesId);
          presentNames.add(resolved.commonName.toLowerCase());
        }
        if (p.name) presentNames.add(p.name.toLowerCase().trim());
      }

      const injectedPlants: LandscapeOptionItem['plants'] = [];
      for (const sp of requiredSpecies) {
        if (presentSpeciesIds.has(sp.speciesId)) continue;
        const placement = pickPlacementZone(sp, allowHanging);
        const unitPrice =
          currencyCode === 'INR' && sp.effectivePrice && sp.effectivePrice > 0
            ? Math.max(1, Math.round(sp.effectivePrice))
            : 0;
        injectedPlants.push({
          speciesId: sp.speciesId,
          name: sp.commonName,
          botanicalName: sp.careGuide?.botanicalName || '',
          placement,
          quantity: 1,
          potPairing: defaultPotForPlacement(placement),
          unitPrice,
          totalPrice: unitPrice,
          avgVendorPrice: sp.avgVendorPrice ?? null,
          minVendorPrice: sp.minVendorPrice ?? null,
          ownerPrice: sp.ownerPrice ?? null,
          effectivePrice: sp.effectivePrice ?? null,
          vendorListingCount: sp.vendorListingCount ?? 0,
          pricedListingCount: sp.pricedListingCount ?? 0,
          recommendedSupplyTags: sp.recommendedSupplyTags || [],
          watering:
            sp.careGuide?.watering || 'Water when top 1–2 inches of soil feel dry.',
          fertilizer:
            sp.careGuide?.fertilizer || 'Slow-release organic feed every 4–6 weeks.',
          sunlightCare:
            sp.careGuide?.sunlight || `Acclimated to ${params.lightCondition}.`,
          maintenanceNeeded:
            sp.careGuide?.pruningAndCare ||
            'Trim spent leaves monthly and check pot drainage holes.',
        });
      }

      for (const name of unresolvedNames) {
        if (presentNames.has(name.toLowerCase())) continue;
        injectedPlants.push({
          name,
          botanicalName: '',
          placement: 'floor',
          quantity: 1,
          potPairing: 'Terracotta or ceramic floor pot',
          unitPrice: 0,
          totalPrice: 0,
          watering: 'Water when top 1–2 inches of soil feel dry.',
          fertilizer: 'Slow-release organic feed every 4–6 weeks.',
          sunlightCare: `Acclimated to ${params.lightCondition}.`,
          maintenanceNeeded: 'Trim spent leaves monthly and check pot drainage holes.',
        });
      }

      if (injectedPlants.length > 0) {
        opt.plants = [...injectedPlants, ...currentPlants];
      }

      const lowerVisualPrompt = (opt.visualEditPrompt || '').toLowerCase();
      const missingVisualNames = allRequiredLabels.filter((label) => {
        const lower = label.toLowerCase();
        if (lowerVisualPrompt.includes(lower)) return false;
        const mainWord = lower.split(/[^a-z0-9]+/).find((w) => w.length >= 4);
        return mainWord ? !lowerVisualPrompt.includes(mainWord) : true;
      });
      if (missingVisualNames.length > 0) {
        opt.visualEditPrompt = `IMPORTANT — MUST VISIBLY INCLUDE THESE EXACT PLANTS: ${missingVisualNames.join(', ')} arranged prominently in the space. ${opt.visualEditPrompt || ''}`.trim();
      } else if (allRequiredLabels.length > 0 && opt.visualEditPrompt) {
        opt.visualEditPrompt = `Prominently showcase these exact user-selected plants: ${allRequiredLabels.join(', ')}. ${opt.visualEditPrompt}`;
      }
    }
  }

  // Render all 9 pictorial options with controlled concurrency against the user's uploaded photograph
  const renderSettled = await mapSettledWithConcurrency(
    rawOptions,
    4,
    (opt) =>
      renderEditedSpacePhoto({
        imageBase64: params.imageBase64,
        mimeType: params.mimeType,
        editInstructions: opt.visualEditPrompt,
        styleLabel: `${opt.styleLabel}${opt.layoutFocus ? ` · ${opt.layoutFocus}` : ''}`,
      })
  );

  const options: LandscapeOptionItem[] = rawOptions.map((opt, idx) => {
    const costItems: CostLineItem[] = (opt.costItems || []).map((row) => {
      const qty = Math.max(1, Math.round(Number(row.quantity) || 1));
      const unitPrice = Math.max(0, Math.round(Number(row.unitPrice) || 0));
      return {
        item: row.item,
        category: row.category || 'plant',
        placement: row.placement || 'general',
        quantity: qty,
        unitPrice,
        totalPrice: qty * unitPrice,
        notes: row.notes,
      };
    });

    const renderResult = renderSettled[idx];
    let afterImageUrl: string | undefined;
    let imageError: string | undefined;

    if (renderResult?.status === 'fulfilled') {
      afterImageUrl = renderResult.value.afterImageUrl;
    } else if (renderResult?.status === 'rejected') {
      imageError = formatGeminiError(renderResult.reason).message;
    }

    const optionNumber = startOptionNumber + idx;
    const usedCostIndices = new Set<number>();

    const normalizedPlants: LandscapeOptionItem['plants'] = (
      Array.isArray(opt.plants) ? opt.plants : []
    ).map((p) => {
      const qty = Math.max(1, Math.round(Number(p.quantity) || 1));

      // Guarantee every plant in the design maps to a canonical plant_species entry
      const resolved =
        speciesMap.size > 0
          ? resolveDesignPlantToSpecies(p.name, p.botanicalName, p.speciesId, speciesMap)
          : null;

      const canonicalName =
        resolved && resolved.speciesId !== 'generic_indian_balcony_ornamental'
          ? resolved.commonName
          : p.name;
      const canonicalBotanical =
        p.botanicalName || resolved?.careGuide?.botanicalName || '';

      const costIdx = matchCostItemForPlant(
        costItems,
        p.name,
        canonicalName,
        resolved?.speciesId || '',
        usedCostIndices
      );
      if (costIdx >= 0) usedCostIndices.add(costIdx);
      const matchedCost = costIdx >= 0 ? costItems[costIdx] : undefined;

      // Apply authoritative plant_pricing table price (owner_price ?? min_vendor_price)
      const hasPricingTablePrice =
        currencyCode === 'INR' &&
        resolved !== null &&
        resolved.effectivePrice !== null &&
        resolved.effectivePrice > 0;

      const unitPrice = hasPricingTablePrice
        ? Math.max(1, Math.round(resolved!.effectivePrice!))
        : Math.max(0, Math.round(Number(p.unitPrice) || matchedCost?.unitPrice || 0));

      const priceSource: 'owner_override' | 'vendor_min' | 'estimated' = hasPricingTablePrice
        ? resolved!.effectivePriceSource === 'owner_override'
          ? 'owner_override'
          : 'vendor_min'
        : 'estimated';

      const pricingNoteText = hasPricingTablePrice
        ? priceSource === 'owner_override'
          ? 'Owner-set catalog price'
          : `Min vendor price across ${resolved!.pricedListingCount} priced listing${resolved!.pricedListingCount === 1 ? '' : 's'}`
        : undefined;

      // Keep corresponding costItems entry synchronized with plant_pricing table
      if (matchedCost) {
        matchedCost.speciesId = resolved?.speciesId;
        matchedCost.priceSource = priceSource;
        if (hasPricingTablePrice) {
          matchedCost.unitPrice = unitPrice;
          matchedCost.totalPrice = matchedCost.quantity * unitPrice;
          matchedCost.notes = pricingNoteText;
        }
      } else if (resolved) {
        costItems.unshift({
          item: `${canonicalName} (${p.potPairing || 'Nursery Plant'})`,
          category: 'plant',
          placement: p.placement || 'floor',
          quantity: qty,
          unitPrice,
          totalPrice: qty * unitPrice,
          speciesId: resolved.speciesId,
          priceSource,
          notes: pricingNoteText,
        });
      }

      return {
        speciesId: resolved?.speciesId || p.speciesId,
        name: canonicalName,
        botanicalName: canonicalBotanical,
        placement: p.placement || 'floor',
        quantity: qty,
        potPairing: p.potPairing || 'Matched planter',
        unitPrice,
        totalPrice: qty * unitPrice,
        avgVendorPrice: resolved?.avgVendorPrice ?? null,
        minVendorPrice: resolved?.minVendorPrice ?? null,
        ownerPrice: resolved?.ownerPrice ?? null,
        effectivePrice: resolved?.effectivePrice ?? null,
        vendorListingCount: resolved?.vendorListingCount ?? 0,
        pricedListingCount: resolved?.pricedListingCount ?? 0,
        priceSource,
        recommendedSupplyTags: resolved?.recommendedSupplyTags || [],
        watering:
          p.watering ||
          resolved?.careGuide?.watering ||
          'Water when top 1–2 inches of soil feel dry.',
        fertilizer:
          p.fertilizer ||
          resolved?.careGuide?.fertilizer ||
          'Slow-release organic feed every 4–6 weeks.',
        sunlightCare:
          p.sunlightCare ||
          resolved?.careGuide?.sunlight ||
          `Acclimated to ${params.lightCondition}.`,
        maintenanceNeeded:
          p.maintenanceNeeded ||
          resolved?.careGuide?.pruningAndCare ||
          'Trim spent leaves monthly and check pot drainage holes.',
      };
    });

    const normalizedDecor: LandscapeOptionItem['decorItems'] = (
      Array.isArray(opt.decorItems) ? opt.decorItems : []
    ).map((d) => {
      const qty = Math.max(1, Math.round(Number(d.quantity) || 1));
      const matchedCost = costItems.find(
        (c) =>
          c.category === d.category &&
          c.item.toLowerCase().includes(d.name.toLowerCase().split(' ')[0] || '')
      );
      const unitPrice = Math.max(
        0,
        Math.round(Number(d.unitPrice) || matchedCost?.unitPrice || 0)
      );
      return {
        name: d.name,
        category: d.category || 'decor',
        quantity: qty,
        unitPrice,
        totalPrice: qty * unitPrice,
        details: d.details || `${d.category.replace('_', ' ')} featured in layout`,
      };
    });

    const estimatedTotal = costItems.reduce((sum, r) => sum + r.totalPrice, 0);
    const tokenDepositAmount = computeTokenDeposit(estimatedTotal, currencyCode);

    const perspectiveViews: LandscapePerspectiveView[] =
      extraImages.length > 0
        ? [
            {
              angleIndex: 0,
              label: 'Angle 1 (Primary)',
              beforeImageUrl: params.beforeImageUrl,
              afterImageUrl,
              imageError,
            },
            ...extraImages.map((img, i) => ({
              angleIndex: i + 1,
              label: `Angle ${i + 2}`,
              beforeImageUrl: img.dataUrl,
            })),
          ]
        : [];

    return {
      id: `opt-${Date.now()}-${optionNumber}-${Math.random().toString(36).slice(2, 6)}`,
      optionNumber,
      title: opt.title || `Layout Concept ${optionNumber}`,
      styleLabel: opt.styleLabel || 'Custom Scape',
      layoutFocus: opt.layoutFocus || 'Spatial Arrangement',
      tagline: opt.tagline || '',
      summary: opt.summary || '',
      beforeImageUrl: params.beforeImageUrl,
      afterImageUrl,
      imageError,
      visualEditPrompt: opt.visualEditPrompt,
      perspectiveViews: perspectiveViews.length > 0 ? perspectiveViews : undefined,
      estimatedSetupTime: opt.estimatedSetupTime || 'Half-day setup (3–4 hrs)',
      maintenanceLevel: opt.maintenanceLevel || 'Low',
      currencyCode,
      currencySymbol,
      plants: normalizedPlants,
      decorItems: normalizedDecor,
      costItems,
      estimatedTotal,
      tokenDepositAmount,
    };
  });

  return {
    id: `gallery-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'landscape_options',
    title: parsed.galleryTitle || `Landscaping Layouts for ${params.city}`,
    city: params.city,
    lightCondition: env?.lightCondition || params.lightCondition,
    environmentConditions: env,
    spaceDimensions: params.spaceDimensions ?? null,
    climateNote: parsed.climateNote || '',
    userRequestSummary: params.stylePreference,
    beforeImageUrl: params.beforeImageUrl,
    additionalBeforeImageUrls:
      extraImages.length > 0 ? extraImages.map((img) => img.dataUrl) : undefined,
    options,
  };
}

const plantItemSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    speciesId: {
      type: Type.STRING,
      description: 'Exact species_id from the APPROVED PLANT SPECIES CATALOG',
    },
    name: { type: Type.STRING, description: 'Common plant name' },
    botanicalName: { type: Type.STRING, description: 'Scientific botanical name' },
    placement: {
      type: Type.STRING,
      enum: ['hanging', 'railing', 'floor'],
    },
    lightNeed: { type: Type.STRING, description: 'Concise light requirement' },
    watering: { type: Type.STRING, description: 'Watering frequency guidance' },
    potSuggestion: { type: Type.STRING, description: 'Recommended pot size and material' },
    whyItFits: {
      type: Type.STRING,
      description: 'Why this plant thrives in the user city and constraints',
    },
  },
  required: [
    'speciesId',
    'name',
    'botanicalName',
    'placement',
    'lightNeed',
    'watering',
    'potSuggestion',
    'whyItFits',
  ],
};

const designPlanSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: 'Concise studio title for the balcony/garden concept',
    },
    city: { type: Type.STRING },
    climateNote: {
      type: Type.STRING,
      description: 'One-sentence local climate & plant survivability note',
    },
    lightCondition: { type: Type.STRING },
    constraintsSummary: { type: Type.STRING },
    currencyCode: {
      type: Type.STRING,
      description: 'ISO 4217 currency code for the city, e.g. INR, USD, GBP, EUR',
    },
    currencySymbol: { type: Type.STRING, description: 'Currency symbol, e.g. ₹, $, £, €' },
    layoutIdeas: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 5 specific architectural layout ideas respecting constraints',
    },
    hangingPlants: {
      type: Type.ARRAY,
      items: plantItemSchema,
    },
    railingPlants: {
      type: Type.ARRAY,
      items: plantItemSchema,
    },
    floorPlants: {
      type: Type.ARRAY,
      items: plantItemSchema,
    },
    costItems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING },
          category: {
            type: Type.STRING,
            enum: ['plant', 'planter', 'lighting', 'soil_care', 'decor', 'labor'],
          },
          placement: {
            type: Type.STRING,
            enum: ['hanging', 'railing', 'floor', 'general'],
          },
          quantity: { type: Type.INTEGER },
          unitPrice: { type: Type.NUMBER },
          notes: { type: Type.STRING },
        },
        required: ['item', 'category', 'placement', 'quantity', 'unitPrice'],
      },
    },
    budgetFitNote: {
      type: Type.STRING,
      description:
        'Brief note explaining how the itemized estimate fits the requested budget and constraints',
    },
  },
  required: [
    'title',
    'city',
    'climateNote',
    'lightCondition',
    'constraintsSummary',
    'currencyCode',
    'currencySymbol',
    'layoutIdeas',
    'hangingPlants',
    'railingPlants',
    'floorPlants',
    'costItems',
    'budgetFitNote',
  ],
};

interface RawDesignPlanResponse {
  title: string;
  city: string;
  climateNote: string;
  lightCondition: string;
  constraintsSummary: string;
  currencyCode: string;
  currencySymbol: string;
  layoutIdeas: string[];
  hangingPlants: PlantRecommendation[];
  railingPlants: PlantRecommendation[];
  floorPlants: PlantRecommendation[];
  costItems: Array<{
    item: string;
    category: CostLineItem['category'];
    placement: CostLineItem['placement'];
    quantity: number;
    unitPrice: number;
    notes?: string;
  }>;
  budgetFitNote: string;
}

/**
 * Generates a structured JSON balcony/garden design plan & localized cost breakdown using gemini-3.5-flash-lite.
 */
export async function executeGenerateDesignPlan(params: {
  lightCondition: string;
  environmentConditions?: EnvironmentConditions;
  spaceDimensions?: SpaceDimensions | null;
  constraints: string;
  city: string;
  imageBase64?: string;
  mimeType?: string;
  additionalImages?: Array<{ base64: string; mimeType: string; dataUrl: string }>;
  requiredPlants?: string[];
}): Promise<DesignPlanArtifact> {
  const ai = getGeminiClient();
  const env = params.environmentConditions;

  let candidateSpecies: SpeciesWithVendorPricing[] = [];
  let speciesMap = new Map<string, SpeciesWithVendorPricing>();
  try {
    const [candidates, allMap] = await Promise.all([
      findCandidatePlantSpecies({
        lightCondition: env?.lightCondition || params.lightCondition,
        waterFrequency:
          env?.waterFrequency && env.waterFrequency !== 'any'
            ? env.waterFrequency
            : undefined,
        humidityNeed:
          env?.humidityNeed && env.humidityNeed !== 'any'
            ? env.humidityNeed
            : undefined,
        difficulty:
          env?.difficulty && env.difficulty !== 'any'
            ? env.difficulty
            : undefined,
        petSafeOnly: env?.petSafeOnly ? true : undefined,
        constraints: params.constraints,
        city: params.city,
        balconyOnly: true,
        limit: 30,
      }),
      getAllSpeciesPricingMap(),
    ]);
    candidateSpecies = candidates;
    speciesMap = allMap;
  } catch (err) {
    console.warn('Could not load plant_species catalog for design plan:', err);
  }

  const { requiredSpecies, unresolvedNames, allRequiredLabels } = resolveRequiredPlants(
    params.requiredPlants,
    speciesMap
  );
  const prioritizedCandidates = pinRequiredSpeciesFirst(candidateSpecies, requiredSpecies);
  const mandatoryPlantsBlock = formatMandatoryPlantsBlock(requiredSpecies, unresolvedNames);
  const speciesCatalogPrompt = formatSpeciesCatalogForPrompt(prioritizedCandidates);

  const spaceBlock = params.spaceDimensions
    ? buildSpaceSizingPromptBlock(params.spaceDimensions)
    : '';

  const prompt = [
    'Create a practical, realistic balcony or interior garden design plan tailored to the user specifications below.',
    `City / Region: ${params.city}`,
    `Light Condition: ${env?.lightCondition || params.lightCondition}`,
    env?.waterFrequency && env.waterFrequency !== 'any'
      ? `Watering Preference: ${env.waterFrequency}`
      : '',
    env?.humidityNeed && env.humidityNeed !== 'any'
      ? `Humidity Level: ${env.humidityNeed}`
      : '',
    env?.difficulty && env.difficulty !== 'any'
      ? `Care Difficulty: ${env.difficulty}`
      : '',
    env?.petSafeOnly ? 'Pet Safety: Strictly pet-safe non-toxic plants only' : '',
    spaceBlock,
    `User Constraints & Preferences: ${params.constraints}`,
    mandatoryPlantsBlock,
    speciesCatalogPrompt,
    '',
    'Requirements:',
    allRequiredLabels.length > 0
      ? `1. MUST include ALL of these user-selected plants first across the appropriate zones: ${allRequiredLabels.join(', ')}. Set speciesId to the exact catalog species_id and use avg_vendor_price/price when listed.`
      : '1. Recommend ONLY plants from the APPROVED PLANT SPECIES CATALOG above that thrive naturally in the stated city climate, light condition, and user constraints. Set speciesId to the exact catalog species_id and use avg_vendor_price when listed.',
    params.spaceDimensions
      ? '2. Size the exact number of hanging baskets, railing planters, floor pots, and potting soil bags strictly to the Measured Space Dimensions and Recommended Container & Plant Capacity above. Omit hanging plants if vertical clearance is below 7.5 ft.'
      : '2. Categorize plants accurately across hanging, railing, and floor zones (provide at least 1-3 plants per applicable zone).',
    '3. Respect every constraint strictly (for example, if the user specifies no furniture, pet-safe plants, low maintenance, or a maximum budget, adhere strictly).',
    '4. Localize currencyCode, currencySymbol, and realistic local nursery & planter prices for the stated city.',
    '5. Include plants, planters/hooks/railing brackets, potting mix, and any requested ambient lighting or floor mats in costItems so the total reflects a real turnkey setup.',
  ]
    .filter(Boolean)
    .join('\n');

  const contents: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (params.imageBase64) {
    contents.push({
      inlineData: {
        mimeType: params.mimeType || 'image/jpeg',
        data: params.imageBase64,
      },
    });
  }
  for (const extra of (params.additionalImages || []).slice(0, 3)) {
    contents.push({
      inlineData: {
        mimeType: extra.mimeType || 'image/jpeg',
        data: extra.base64,
      },
    });
  }
  contents.push({ text: prompt });

  const response = await ai.models.generateContent({
    model: TEXT_MODEL,
    contents,
    config: {
      responseMimeType: 'application/json',
      responseSchema: designPlanSchema,
      temperature: 0.4,
    },
  });

  const rawText = response.text;
  if (!rawText) {
    throw new Error('Gemini returned an empty design plan response.');
  }

  const parsed = JSON.parse(rawText) as RawDesignPlanResponse;
  const currencyCode = parsed.currencyCode || 'INR';
  const currencySymbol = parsed.currencySymbol || '₹';

  const costItems: CostLineItem[] = (parsed.costItems || []).map((row) => {
    const qty = Math.max(1, Math.round(Number(row.quantity) || 1));
    const unitPrice = Math.max(0, Math.round(Number(row.unitPrice) || 0));
    return {
      item: row.item,
      category: row.category || 'plant',
      placement: row.placement || 'general',
      quantity: qty,
      unitPrice,
      totalPrice: qty * unitPrice,
      notes: row.notes,
    };
  });

  const usedCostIndices = new Set<number>();

  const enrichPlanPlant = (
    p: PlantRecommendation,
    placement: 'hanging' | 'railing' | 'floor'
  ): PlantRecommendation => {
    const resolved =
      speciesMap.size > 0
        ? resolveDesignPlantToSpecies(p.name, p.botanicalName, p.speciesId, speciesMap)
        : null;

    const canonicalName =
      resolved && resolved.speciesId !== 'generic_indian_balcony_ornamental'
        ? resolved.commonName
        : p.name;

    const hasPricingTablePrice =
      currencyCode === 'INR' &&
      resolved !== null &&
      resolved.effectivePrice !== null &&
      resolved.effectivePrice > 0;

    const priceSource: 'owner_override' | 'vendor_min' | 'estimated' = hasPricingTablePrice
      ? resolved!.effectivePriceSource === 'owner_override'
        ? 'owner_override'
        : 'vendor_min'
      : 'estimated';

    const costIdx = matchCostItemForPlant(
      costItems,
      p.name,
      canonicalName,
      resolved?.speciesId || '',
      usedCostIndices
    );
    if (costIdx >= 0) {
      usedCostIndices.add(costIdx);
      const row = costItems[costIdx];
      row.speciesId = resolved?.speciesId;
      row.priceSource = priceSource;
      if (hasPricingTablePrice) {
        const effective = Math.max(1, Math.round(resolved!.effectivePrice!));
        row.unitPrice = effective;
        row.totalPrice = row.quantity * effective;
        row.notes =
          priceSource === 'owner_override'
            ? 'Owner-set catalog price'
            : `Min vendor price across ${resolved!.pricedListingCount} priced listing${resolved!.pricedListingCount === 1 ? '' : 's'}`;
      }
    }

    return {
      ...p,
      speciesId: resolved?.speciesId || p.speciesId,
      name: canonicalName,
      botanicalName: p.botanicalName || resolved?.careGuide?.botanicalName || '',
      placement,
      avgVendorPrice: resolved?.avgVendorPrice ?? null,
      minVendorPrice: resolved?.minVendorPrice ?? null,
      ownerPrice: resolved?.ownerPrice ?? null,
      effectivePrice: resolved?.effectivePrice ?? null,
      vendorListingCount: resolved?.vendorListingCount ?? 0,
      pricedListingCount: resolved?.pricedListingCount ?? 0,
      priceSource,
    };
  };

  const hanging = (parsed.hangingPlants || []).map((p) => enrichPlanPlant(p, 'hanging'));
  const railing = (parsed.railingPlants || []).map((p) => enrichPlanPlant(p, 'railing'));
  const floor = (parsed.floorPlants || []).map((p) => enrichPlanPlant(p, 'floor'));

  // Deterministically inject any missing user-selected plants into the design plan zones + costItems
  const planAllowHanging = !(
    params.spaceDimensions?.heightFt && params.spaceDimensions.heightFt < 7.5
  );
  if (requiredSpecies.length > 0 || unresolvedNames.length > 0) {
    const allExisting = [...hanging, ...railing, ...floor];
    const presentIds = new Set(
      allExisting.map((p) => p.speciesId).filter((id): id is string => Boolean(id))
    );
    const presentLowerNames = new Set(allExisting.map((p) => p.name.toLowerCase().trim()));

    for (const sp of requiredSpecies) {
      if (presentIds.has(sp.speciesId) || presentLowerNames.has(sp.commonName.toLowerCase())) {
        continue;
      }
      const zone = pickPlacementZone(sp, planAllowHanging);
      const hasPricing =
        currencyCode === 'INR' && sp.effectivePrice !== null && sp.effectivePrice > 0;
      const priceSource: 'owner_override' | 'vendor_min' | 'estimated' = hasPricing
        ? sp.effectivePriceSource === 'owner_override'
          ? 'owner_override'
          : 'vendor_min'
        : 'estimated';
      const unitPrice = hasPricing ? Math.max(1, Math.round(sp.effectivePrice!)) : 0;

      const injected: PlantRecommendation = {
        speciesId: sp.speciesId,
        name: sp.commonName,
        botanicalName: sp.careGuide?.botanicalName || '',
        placement: zone,
        lightNeed: sp.careGuide?.sunlight || params.lightCondition,
        watering: sp.careGuide?.watering || 'Water when top 1–2 inches of soil feel dry.',
        potSuggestion: defaultPotForPlacement(zone),
        whyItFits: 'User-selected plant for this landscape design.',
        avgVendorPrice: sp.avgVendorPrice ?? null,
        minVendorPrice: sp.minVendorPrice ?? null,
        ownerPrice: sp.ownerPrice ?? null,
        effectivePrice: sp.effectivePrice ?? null,
        vendorListingCount: sp.vendorListingCount ?? 0,
        pricedListingCount: sp.pricedListingCount ?? 0,
        priceSource,
      };
      if (zone === 'hanging') hanging.unshift(injected);
      else if (zone === 'railing') railing.unshift(injected);
      else floor.unshift(injected);

      costItems.unshift({
        item: `${sp.commonName} (${defaultPotForPlacement(zone)})`,
        category: 'plant',
        placement: zone,
        quantity: 1,
        unitPrice,
        totalPrice: unitPrice,
        speciesId: sp.speciesId,
        priceSource,
        notes: hasPricing
          ? priceSource === 'owner_override'
            ? 'Owner-set catalog price'
            : `Min vendor price across ${sp.pricedListingCount} priced listing${sp.pricedListingCount === 1 ? '' : 's'}`
          : undefined,
      });
    }

    for (const name of unresolvedNames) {
      if (presentLowerNames.has(name.toLowerCase())) continue;
      const injected: PlantRecommendation = {
        name,
        botanicalName: '',
        placement: 'floor',
        lightNeed: params.lightCondition,
        watering: 'Water when top 1–2 inches of soil feel dry.',
        potSuggestion: 'Terracotta or ceramic floor pot',
        whyItFits: 'User-selected plant for this landscape design.',
      };
      floor.unshift(injected);
      costItems.unshift({
        item: `${name} (Nursery Plant)`,
        category: 'plant',
        placement: 'floor',
        quantity: 1,
        unitPrice: 0,
        totalPrice: 0,
      });
    }
  }

  const subtotal = costItems.reduce((sum, item) => sum + item.totalPrice, 0);

  return {
    id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'design_plan',
    title: parsed.title || `${params.city} Garden Plan`,
    city: parsed.city || params.city,
    climateNote: parsed.climateNote || '',
    lightCondition: env?.lightCondition || parsed.lightCondition || params.lightCondition,
    environmentConditions: env,
    spaceDimensions: params.spaceDimensions ?? null,
    constraintsSummary: parsed.constraintsSummary || params.constraints,
    currencyCode,
    currencySymbol,
    layoutIdeas: Array.isArray(parsed.layoutIdeas) ? parsed.layoutIdeas : [],
    plants: {
      hanging,
      railing,
      floor,
    },
    costItems,
    subtotal,
    estimatedTotal: subtotal,
    budgetFitNote: parsed.budgetFitNote || '',
  };
}

const nurseryTipsSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    tips: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          bestFor: {
            type: Type.STRING,
            description: 'Short 3-5 word shopping focus, e.g. Terracotta pots & trailing vines',
          },
          aiTip: {
            type: Type.STRING,
            description: 'One concise practical shopping tip for visiting this nursery',
          },
        },
        required: ['id', 'bestFor', 'aiTip'],
      },
    },
  },
  required: ['tips'],
};

/**
 * Generates curated shopping tips for REAL nurseries returned by Google Places API (New).
 * Never alters place names, ratings, addresses, or coordinates.
 */
export async function attachCuratedNurseryTips(
  places: RawGooglePlace[],
  locationQuery: string,
  designContext?: string
): Promise<NurseryPlace[]> {
  if (places.length === 0) return [];

  const fallbackResult: NurseryPlace[] = places.map((place) => ({
    ...place,
    bestFor: 'Local foliage & planters',
    aiTip:
      'Inspect root health and ask for locally acclimated potting mix suited for balcony drainage.',
  }));

  try {
    const ai = getGeminiClient();
    const listSummary = places
      .map(
        (p) =>
          `- id: "${p.id}", name: "${p.name}", address: "${p.formattedAddress}", rating: ${p.rating ?? 'N/A'} (${p.userRatingCount ?? 0} reviews)`
      )
      .join('\n');

    const response = await ai.models.generateContent({
      model: TEXT_MODEL,
      contents: [
        {
          text: [
            `The user searched for plant nurseries near "${locationQuery}".`,
            designContext ? `User garden context: ${designContext}` : '',
            'Below are real places returned by Google Places API. For each id, write a concise, practical balcony-gardener shopping tip (1 sentence) and a short "bestFor" label (3-5 words). Do NOT invent fake facts, hours, or addresses.',
            listSummary,
          ]
            .filter(Boolean)
            .join('\n\n'),
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: nurseryTipsSchema,
        temperature: 0.4,
      },
    });

    const parsed = JSON.parse(response.text || '{"tips":[]}') as {
      tips?: Array<{ id: string; bestFor: string; aiTip: string }>;
    };

    const tipById: Record<string, { bestFor: string; aiTip: string }> = {};
    for (const tip of parsed.tips || []) {
      if (tip?.id) {
        tipById[tip.id] = {
          bestFor: tip.bestFor || 'Local foliage & planters',
          aiTip:
            tip.aiTip ||
            'Check drainage holes on pots and ask for locally grown foliage.',
        };
      }
    }

    return places.map((place) => ({
      ...place,
      bestFor: tipById[place.id]?.bestFor || 'Local foliage & planters',
      aiTip:
        tipById[place.id]?.aiTip ||
        'Inspect root drainage and ask for nursery-acclimated soil mix for balcony containers.',
    }));
  } catch {
    return fallbackResult;
  }
}
