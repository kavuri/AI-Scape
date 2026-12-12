import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type {
  BeforeAfterArtifact,
  CostLineItem,
  DesignPlanArtifact,
  LandscapeOptionItem,
  LandscapeOptionsArtifact,
  NurseryPlace,
  PlantRecommendation,
} from '@/lib/types';
import type { RawGooglePlace } from '@/lib/places';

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
}): Promise<{ afterImageUrl: string; caption: string }> {
  const ai = getGeminiClient();

  const prompt = [
    'You are an expert architectural landscape visualizer editing a real customer photograph.',
    params.styleLabel ? `Target Landscape Direction: ${params.styleLabel}` : '',
    `Landscape design to render: ${params.editInstructions}`,
    'STRICT PRESERVATION RULES:',
    '- Keep the EXACT original camera angle, focal length, balcony/room walls, railings, columns, doors/windows, floor plane, and exterior background view untouched.',
    '- Naturally place the specified plants, hanging baskets, railing boxes, floor planters, outdoor rugs/deck tiles, trellises, and warm subtle garden lights inside the real space.',
    '- Match natural daylight direction, shadows, perspective, and surface reflections so it looks like a real photograph taken after installation.',
    '- Never add text labels, watermarks, price tags, or split frames.',
  ]
    .filter(Boolean)
    .join('\n');

  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await ai.models.generateContent({
        model: IMAGE_EDIT_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType || 'image/jpeg',
                data: params.imageBase64,
              },
            },
            { text: prompt },
          ],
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
      if (attempt === 0 && isTransient) {
        await new Promise((resolve) => setTimeout(resolve, 2200));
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
      description: 'Short editorial heading for the 3 pictorial options',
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
      description: 'Exactly 3 visually distinct landscaping concepts for the uploaded photo',
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Memorable concept name' },
          styleLabel: {
            type: Type.STRING,
            description: '2-3 word style label, e.g. Lush Tropical, Terracotta Modern, Zen Minimal',
          },
          tagline: {
            type: Type.STRING,
            description: 'Short 1-sentence appeal of this look',
          },
          summary: {
            type: Type.STRING,
            description: '2-sentence architectural summary of plants, pots, decor, and layout',
          },
          visualEditPrompt: {
            type: Type.STRING,
            description:
              'Rich, concrete visual editing instructions describing exact plants, hanging baskets, railing boxes, floor planters, pots/materials, tiles/mats, and lighting to render directly into the uploaded photo so this option looks clearly distinct from the other two options.',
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
                name: { type: Type.STRING },
                placement: {
                  type: Type.STRING,
                  enum: ['hanging', 'railing', 'floor'],
                },
                quantity: { type: Type.INTEGER },
                potPairing: { type: Type.STRING },
              },
              required: ['name', 'placement', 'quantity', 'potPairing'],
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
              },
              required: ['name', 'category', 'quantity'],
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

/**
 * Generates 3 distinct pictorial landscaping options (each with an AI-edited photo of the user's space,
 * plant list, pots & decor items, localized itemized cost breakdown, and refundable token deposit).
 */
export async function executeGenerateLandscapeOptions(params: {
  imageBase64: string;
  mimeType: string;
  beforeImageUrl: string;
  stylePreference: string;
  lightCondition: string;
  constraints: string;
  city: string;
}): Promise<LandscapeOptionsArtifact> {
  const ai = getGeminiClient();

  const planningPrompt = [
    'Analyze the uploaded photograph of the customer space carefully (railing/wall structure, floor space, vertical height, and daylight).',
    'Create EXACTLY 3 visually distinct, realistic landscaping options tailored to this exact space.',
    `City / Region: ${params.city}`,
    `Light Condition: ${params.lightCondition}`,
    `User Style / Request: ${params.stylePreference}`,
    `Additional Constraints: ${params.constraints || 'None specified'}`,
    '',
    'Requirements for the 3 options:',
    '1. Make the 3 options clearly different in visual atmosphere, pot material, plant density, and price tier (e.g. Option 1: Accessible / Clean & Airy, Option 2: Lush Signature Canopy, Option 3: Premium Architectural / Evening Glow — all honoring any specific style or constraints the user requested).',
    '2. Recommend ONLY regionally suitable plants that thrive in the stated city climate and light condition.',
    '3. Include specific pots, hanging baskets, railing planters, floor mats/deck tiles, trellises, warm lights, potting soil, and gardener installation/setup labor in costItems.',
    '4. Localize currencyCode, currencySymbol, and realistic local nursery + gardener installation prices for the user city.',
    '5. Write vivid, concrete visualEditPrompt instructions for each option so the photo editor generates 3 unmistakably distinct after-photos of the exact uploaded space.',
  ].join('\n');

  const planRes = await ai.models.generateContent({
    model: TEXT_MODEL,
    contents: [
      {
        inlineData: {
          mimeType: params.mimeType || 'image/jpeg',
          data: params.imageBase64,
        },
      },
      { text: planningPrompt },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: threeOptionsPlanSchema,
      temperature: 0.6,
    },
  });

  if (!planRes.text) {
    throw new Error('Gemini did not return landscaping option concepts.');
  }

  const parsed = JSON.parse(planRes.text) as RawThreeOptionsResponse;
  const currencyCode = parsed.currencyCode || 'INR';
  const currencySymbol = parsed.currencySymbol || '₹';
  const rawOptions = (parsed.options || []).slice(0, 3);

  if (rawOptions.length === 0) {
    throw new Error('Could not generate landscaping concepts for this space.');
  }

  // Render all 3 pictorial options in parallel against the user's uploaded photograph
  const renderSettled = await Promise.allSettled(
    rawOptions.map((opt) =>
      renderEditedSpacePhoto({
        imageBase64: params.imageBase64,
        mimeType: params.mimeType,
        editInstructions: opt.visualEditPrompt,
        styleLabel: opt.styleLabel,
      })
    )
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

    const estimatedTotal = costItems.reduce((sum, r) => sum + r.totalPrice, 0);
    const tokenDepositAmount = computeTokenDeposit(estimatedTotal, currencyCode);

    const renderResult = renderSettled[idx];
    let afterImageUrl: string | undefined;
    let imageError: string | undefined;

    if (renderResult?.status === 'fulfilled') {
      afterImageUrl = renderResult.value.afterImageUrl;
    } else if (renderResult?.status === 'rejected') {
      imageError = formatGeminiError(renderResult.reason).message;
    }

    return {
      id: `opt-${Date.now()}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
      optionNumber: idx + 1,
      title: opt.title || `Landscape Option ${idx + 1}`,
      styleLabel: opt.styleLabel || 'Custom Scape',
      tagline: opt.tagline || '',
      summary: opt.summary || '',
      beforeImageUrl: params.beforeImageUrl,
      afterImageUrl,
      imageError,
      visualEditPrompt: opt.visualEditPrompt,
      estimatedSetupTime: opt.estimatedSetupTime || 'Half-day setup (3–4 hrs)',
      maintenanceLevel: opt.maintenanceLevel || 'Low',
      currencyCode,
      currencySymbol,
      plants: Array.isArray(opt.plants) ? opt.plants : [],
      decorItems: Array.isArray(opt.decorItems) ? opt.decorItems : [],
      costItems,
      estimatedTotal,
      tokenDepositAmount,
    };
  });

  return {
    id: `gallery-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'landscape_options',
    title: parsed.galleryTitle || `3 Landscaping Options for ${params.city}`,
    city: params.city,
    lightCondition: params.lightCondition,
    climateNote: parsed.climateNote || '',
    userRequestSummary: params.stylePreference,
    beforeImageUrl: params.beforeImageUrl,
    options,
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
    whyItFits: {
      type: Type.STRING,
      description: 'Why this plant thrives in the user city and constraints',
    },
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
    '4. Localize currencyCode, currencySymbol, and realistic local nursery & planter prices for the stated city.',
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
