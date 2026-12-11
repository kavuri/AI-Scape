import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type {
  BeforeAfterArtifact,
  CostLineItem,
  DesignPlanArtifact,
  NurseryPlace,
  PlantRecommendation,
} from '@/lib/types';
import type { RawGooglePlace } from '@/lib/places';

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
        'Gemini API rate limit or quota was reached. Wait a moment before trying again, or verify your Gemini API billing quota in Settings > Secrets.',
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

  return {
    message: raw || 'An unexpected error occurred while calling Gemini.',
    status: 500,
  };
}

/**
 * Image-to-image balcony & interior garden editing using gemini-2.5-flash-image.
 * Strictly preserves the original balcony structure, railing, floor, and background view.
 */
export async function executeEditBalconyImage(params: {
  imageBase64: string;
  mimeType: string;
  editInstructions: string;
  beforeImageUrl: string;
}): Promise<BeforeAfterArtifact> {
  const ai = getGeminiClient();

  const prompt = [
    'You are an expert architectural garden visualizer editing a real customer photograph.',
    `Requested landscape edit: ${params.editInstructions}`,
    'STRICT PRESERVATION RULES:',
    '- Keep the EXACT original camera angle, focal length, balcony walls, railings, columns, floor material, doors/windows, and exterior skyline/background view untouched.',
    '- Only add or adjust the requested plants, planters, hanging baskets, railing boxes, trellises, soft warm garden lights, and subtle botanical decor naturally inside the existing space.',
    '- Match shadows, ambient daylight direction, reflections, and depth of field to the original photograph so the result looks like a real after-photo taken from the same tripod.',
    '- Do not add text overlays, watermarks, or extra furniture unless explicitly requested.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash-image',
    contents: [
      {
        inlineData: {
          mimeType: params.mimeType || 'image/jpeg',
          data: params.imageBase64,
        },
      },
      { text: prompt },
    ],
    config: {
      responseModalities: ['TEXT', 'IMAGE'],
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  let editedBase64: string | null = null;
  let editedMime = 'image/png';
  let caption = '';

  for (const part of parts) {
    if (part.inlineData?.data) {
      editedBase64 = part.inlineData.data;
      editedMime = part.inlineData.mimeType || 'image/png';
    } else if (part.text) {
      caption += part.text;
    }
  }

  if (!editedBase64) {
    throw new Error(
      'The image editing model did not return an edited photograph. Try describing the greenery or lighting changes more specifically.'
    );
  }

  return {
    id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'before_after',
    title: 'Balcony Transformation Preview',
    summary:
      caption.trim() ||
      `Applied "${params.editInstructions}" while preserving the original balcony architecture and backdrop.`,
    beforeImageUrl: params.beforeImageUrl,
    afterImageUrl: `data:${editedMime};base64,${editedBase64}`,
    editInstructions: params.editInstructions,
    preservedElements: [
      'Original railing & walls',
      'Existing floor geometry',
      'Natural exterior view',
    ],
  };
}

const plantItemSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: 'Common plant name' },
    botanicalName: { type: Type.STRING, description: 'Scientific botanical name' },
    placement: {
      type: Type.STRING,
      enum: ['hanging', 'railing', 'floor'],
    },
    lightNeed: { type: Type.STRING, description: 'Concise light requirement' },
    watering: { type: Type.STRING, description: 'Watering frequency guidance' },
    potSuggestion: { type: Type.STRING, description: 'Recommended pot size and material' },
    whyItFits: { type: Type.STRING, description: 'Why this plant thrives in the user city and constraints' },
  },
  required: [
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
    title: { type: Type.STRING, description: 'Concise studio title for the balcony/garden concept' },
    city: { type: Type.STRING },
    climateNote: { type: Type.STRING, description: 'One-sentence local climate & plant survivability note' },
    lightCondition: { type: Type.STRING },
    constraintsSummary: { type: Type.STRING },
    currencyCode: { type: Type.STRING, description: 'ISO 4217 currency code for the city, e.g. INR, USD, GBP, EUR' },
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
            enum: ['plant', 'planter', 'lighting', 'soil_care', 'decor'],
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
      description: 'Brief note explaining how the itemized estimate fits the requested budget and constraints',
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
  constraints: string;
  city: string;
  imageBase64?: string;
  mimeType?: string;
}): Promise<DesignPlanArtifact> {
  const ai = getGeminiClient();

  const prompt = [
    'Create a practical, realistic balcony or interior garden design plan tailored to the user specifications below.',
    `City / Region: ${params.city}`,
    `Light Condition: ${params.lightCondition}`,
    `User Constraints & Preferences: ${params.constraints}`,
    '',
    'Requirements:',
    '1. Recommend ONLY regionally suitable plants that thrive naturally in the stated city climate and light condition.',
    '2. Categorize plants accurately across hanging, railing, and floor zones (provide at least 1-3 plants per applicable zone).',
    '3. Respect every constraint strictly (for example, if the user specifies no furniture, pet-safe plants, low maintenance, or a maximum budget, adhere strictly).',
    '4. Localize currencyCode, currencySymbol, and realistic local nursery & planter prices for the stated city (e.g., INR ₹ in Indian cities, USD $ in US cities, EUR € in Eurozone, GBP £ in UK).',
    '5. Include plants, planters/hooks/railing brackets, potting mix, and any requested ambient lighting or floor mats in costItems so the total reflects a real turnkey setup.',
  ].join('\n');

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
  contents.push({ text: prompt });

  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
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

  const subtotal = costItems.reduce((sum, item) => sum + item.totalPrice, 0);

  return {
    id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'design_plan',
    title: parsed.title || `${params.city} Garden Plan`,
    city: parsed.city || params.city,
    climateNote: parsed.climateNote || '',
    lightCondition: parsed.lightCondition || params.lightCondition,
    constraintsSummary: parsed.constraintsSummary || params.constraints,
    currencyCode: parsed.currencyCode || 'USD',
    currencySymbol: parsed.currencySymbol || '$',
    layoutIdeas: Array.isArray(parsed.layoutIdeas) ? parsed.layoutIdeas : [],
    plants: {
      hanging: (parsed.hangingPlants || []).map((p) => ({
        ...p,
        placement: 'hanging',
      })),
      railing: (parsed.railingPlants || []).map((p) => ({
        ...p,
        placement: 'railing',
      })),
      floor: (parsed.floorPlants || []).map((p) => ({
        ...p,
        placement: 'floor',
      })),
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
      model: 'gemini-3.5-flash-lite',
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
