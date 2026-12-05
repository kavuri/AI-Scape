import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  DesignRecommendation,
  GroundingLink,
  LightCondition,
  MapsPlaceLink,
  RegionalProfile,
  RegionalVendor,
  SpaceAnalysis,
} from '../src/types/garden.ts';
import { findCachedRegion, normalizeRegionKey, saveRegionToCache } from './vendorCache.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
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

// Dedicated v1beta Live API client (module-scope singleton per live_api.md)
export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const CONCEPT_IMAGES: Record<string, string> = {
  tropical: '/src/assets/images/style_tropical_lush_1796476650431.jpg',
  arid: '/src/assets/images/style_arid_modern_1796476650157.jpg',
  zen: '/src/assets/images/style_zen_minimal_1796476650435.jpg',
};

function pickConceptImage(styleText: string, regionSummary: string, index: number): string {
  const combined = `${styleText} ${regionSummary}`.toLowerCase();
  if (
    combined.includes('desert') ||
    combined.includes('arid') ||
    combined.includes('xeriscape') ||
    combined.includes('succulent') ||
    combined.includes('agave')
  ) {
    return index === 1 ? CONCEPT_IMAGES.zen : CONCEPT_IMAGES.arid;
  }
  if (
    combined.includes('zen') ||
    combined.includes('japanese') ||
    combined.includes('minimal') ||
    combined.includes('bamboo') ||
    combined.includes('slate')
  ) {
    return index === 2 ? CONCEPT_IMAGES.tropical : CONCEPT_IMAGES.zen;
  }
  if (
    combined.includes('tropical') ||
    combined.includes('lush') ||
    combined.includes('hanging') ||
    combined.includes('fern')
  ) {
    return index === 2 ? CONCEPT_IMAGES.zen : CONCEPT_IMAGES.tropical;
  }
  const cycle = [CONCEPT_IMAGES.tropical, CONCEPT_IMAGES.arid, CONCEPT_IMAGES.zen];
  return cycle[index % cycle.length];
}

export async function analyzeSpacePhoto(
  imageBase64: string,
  mimeType: string
): Promise<SpaceAnalysis> {
  const ai = getAiClient();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: imageBase64,
          },
        },
        {
          text: `You are an expert architectural landscape surveyor. Examine this residential space (balcony, porch, patio, courtyard, or yard) carefully.
Estimate its realistic physical dimensions in feet (lengthFt, widthFt, areaSqFt, heightOrClearanceFt) based on architectural clues like railings (~3.5 ft high), doors (~6.8 ft high), brick courses, concrete joints, or furniture scale.
Identify the floor/ground surfaceType.
Classify the apparent lighting into one of three exact categories: "low-light" (covered/indoor/deep shade), "medium" (partial sun/dappled/side-lit balcony), or "outdoor" (open sky / direct full sun). Explain in lightReason why you chose it and note that cloud cover or time of day may change peak sun exposure.
Identify 3 to 4 distinct placement zones visible in the photo (with approximate xPercent 12..88 and yPercent 15..85 coordinates on the photo where plants, hanging planters, or floor tiles/mats should go).`,
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          lengthFt: { type: Type.NUMBER },
          widthFt: { type: Type.NUMBER },
          areaSqFt: { type: Type.NUMBER },
          heightOrClearanceFt: { type: Type.NUMBER },
          surfaceType: { type: Type.STRING },
          detectedLightCondition: { type: Type.STRING, enum: ['low-light', 'medium', 'outdoor'] },
          lightReason: { type: Type.STRING },
          spatialSummary: { type: Type.STRING },
          zones: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                name: { type: Type.STRING },
                purpose: { type: Type.STRING },
                xPercent: { type: Type.NUMBER },
                yPercent: { type: Type.NUMBER },
              },
              required: ['id', 'name', 'purpose', 'xPercent', 'yPercent'],
            },
          },
        },
        required: [
          'lengthFt',
          'widthFt',
          'areaSqFt',
          'heightOrClearanceFt',
          'surfaceType',
          'detectedLightCondition',
          'lightReason',
          'spatialSummary',
          'zones',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as SpaceAnalysis;
  return {
    ...parsed,
    lengthFt: Math.max(2, Math.round((parsed.lengthFt || 8) * 10) / 10),
    widthFt: Math.max(2, Math.round((parsed.widthFt || 5) * 10) / 10),
    areaSqFt: Math.max(4, Math.round(parsed.areaSqFt || (parsed.lengthFt || 8) * (parsed.widthFt || 5))),
    zones: (parsed.zones ?? []).slice(0, 5),
  };
}

export async function searchLocationsByQuery(params: {
  query: string;
  lat?: number;
  lng?: number;
}): Promise<{
  suggestions: Array<{ label: string; climateHint: string }>;
  mapsPlaces: MapsPlaceLink[];
}> {
  const ai = getAiClient();
  const q = params.query.trim();

  // Use Google Maps Grounding to find matching neighborhoods/areas & nearby nurseries
  const mapsConfig: Record<string, unknown> = {
    tools: [{ googleMaps: {} }],
  };
  if (typeof params.lat === 'number' && typeof params.lng === 'number') {
    mapsConfig.toolConfig = {
      retrievalConfig: {
        latLng: { latitude: params.lat, longitude: params.lng },
      },
    };
  }

  const mapsResp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `The user is searching for their residential neighborhood/city "${q}" to plan a garden and find plant nurseries. List 4 matching city/neighborhood area names and nearby garden centers or plant nurseries.`,
    config: mapsConfig,
  });

  const mapsChunks = mapsResp.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const mapsPlaces: MapsPlaceLink[] = [];
  for (const chunk of mapsChunks) {
    const mapsObj = (chunk as unknown as {
      maps?: {
        uri?: string;
        title?: string;
        placeAnswerSources?: { reviewSnippets?: Array<{ content?: string }> };
      };
    }).maps;
    if (mapsObj?.uri && mapsObj?.title) {
      const snippets = (mapsObj.placeAnswerSources?.reviewSnippets ?? [])
        .map((r) => r.content)
        .filter((s): s is string => Boolean(s))
        .slice(0, 2);
      mapsPlaces.push({
        title: mapsObj.title,
        uri: mapsObj.uri,
        reviewSnippets: snippets.length > 0 ? snippets : undefined,
      });
    }
  }

  const structuredResp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Based on the user's location query "${q}" and these search notes, return up to 5 clean, selectable residential area suggestions in "Neighborhood, City, State/Country" or "City, State/Country" format, each with a short 5-word climateHint.\nNotes:\n${mapsResp.text ?? ''}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            label: { type: Type.STRING },
            climateHint: { type: Type.STRING },
          },
          required: ['label', 'climateHint'],
        },
      },
    },
  });

  const suggestions = JSON.parse((structuredResp.text ?? '[]').trim()) as Array<{
    label: string;
    climateHint: string;
  }>;

  return {
    suggestions: suggestions.slice(0, 5),
    mapsPlaces: mapsPlaces.slice(0, 6),
  };
}

export async function lookupOrDiscoverRegion(params: {
  regionQuery?: string;
  lat?: number;
  lng?: number;
  forceRefresh?: boolean;
}): Promise<RegionalProfile> {
  const ai = getAiClient();
  let queryLabel = (params.regionQuery ?? '').trim();

  if (!queryLabel && typeof params.lat === 'number' && typeof params.lng === 'number') {
    // Use Google Maps grounding with exact GPS latLng to resolve the neighborhood/city
    const geoResp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Identify the exact neighborhood, city, and state/country for coordinates (${params.lat}, ${params.lng}). Reply concisely with ONLY "Neighborhood, City, State/Country" or "City, State/Country".`,
      config: {
        tools: [{ googleMaps: {} }],
        toolConfig: {
          retrievalConfig: {
            latLng: { latitude: params.lat, longitude: params.lng },
          },
        },
      },
    });
    queryLabel = (geoResp.text ?? 'Bengaluru, India')
      .split('\n')[0]
      .trim()
      .replace(/^["'*]+|["'*]+$/g, '');
  }

  if (!queryLabel) {
    queryLabel = 'Bengaluru, India';
  }

  if (!params.forceRefresh) {
    const cached = findCachedRegion(queryLabel);
    if (cached && (cached.mapsPlaces?.length || cached.groundingLinks.length)) {
      return cached;
    }
    if (cached && !params.lat) {
      return cached;
    }
  }

  // Step 1A: Google Search grounding for climate zone, regional plants & nursery info
  const searchResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Research local climate, hardiness/humidity profile, regional native & adapted garden plants, and 3 to 4 real local plant nurseries, garden centers, and pottery/hardscape suppliers in "${queryLabel}". Include how to adapt popular styles (e.g. tropical look) safely for "${queryLabel}" climate.`,
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const searchChunks = searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const groundingLinks: GroundingLink[] = searchChunks
    .filter((c) => c.web?.uri && c.web?.title)
    .map((c) => ({ title: c.web!.title!, uri: c.web!.uri! }))
    .slice(0, 6);

  // Step 1B: Google Maps grounding (kept separate from googleSearch and responseSchema per API rules)
  const mapsConfig: Record<string, unknown> = {
    tools: [{ googleMaps: {} }],
  };
  if (typeof params.lat === 'number' && typeof params.lng === 'number') {
    mapsConfig.toolConfig = {
      retrievalConfig: {
        latLng: { latitude: params.lat, longitude: params.lng },
      },
    };
  }

  const mapsResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Find the best local plant nurseries, garden centers, terracotta/pottery shops, and landscaping supply stores in or near "${queryLabel}". Include exact place names, addresses, and highlights.`,
    config: mapsConfig,
  });

  const mapsChunks = mapsResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const mapsPlaces: MapsPlaceLink[] = [];
  for (const chunk of mapsChunks) {
    const mapsObj = (chunk as unknown as {
      maps?: {
        uri?: string;
        title?: string;
        placeAnswerSources?: { reviewSnippets?: Array<{ content?: string }> };
      };
    }).maps;
    if (mapsObj?.uri && mapsObj?.title) {
      const snippets = (mapsObj.placeAnswerSources?.reviewSnippets ?? [])
        .map((r) => r.content)
        .filter((s): s is string => Boolean(s))
        .slice(0, 2);
      mapsPlaces.push({
        title: mapsObj.title,
        uri: mapsObj.uri,
        reviewSnippets: snippets.length > 0 ? snippets : undefined,
      });
    }
  }

  const combinedResearch = `WEB SEARCH RESEARCH:\n${searchResponse.text ?? ''}\n\nGOOGLE MAPS PLACES:\n${mapsResponse.text ?? ''}`;

  // Step 2: Structure into RegionalProfile JSON cache
  const structuredResp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Convert this local nursery, Maps places, and climate research for "${queryLabel}" into a clean regional vendor cache JSON.
Each vendor must have 3-5 realistic catalogHighlights covering "plant", "pot", and "landscape" (tiles, mats, gravel, soil, drip kits) suitable for "${queryLabel}". Prices should be realistic retail estimates in USD numbers.
Research notes:\n${combinedResearch}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          regionLabel: { type: Type.STRING },
          climateSummary: { type: Type.STRING },
          hardinessZone: { type: Type.STRING },
          adaptationGuidance: { type: Type.STRING },
          vendors: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                name: { type: Type.STRING },
                city: { type: Type.STRING },
                climateZone: { type: Type.STRING },
                address: { type: Type.STRING },
                neighborhood: { type: Type.STRING },
                specialty: { type: Type.STRING },
                services: { type: Type.ARRAY, items: { type: Type.STRING } },
                rating: { type: Type.STRING },
                catalogHighlights: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      category: { type: Type.STRING, enum: ['plant', 'pot', 'landscape'] },
                      unitPrice: { type: Type.NUMBER },
                      unitLabel: { type: Type.STRING },
                      lightFit: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING, enum: ['low-light', 'medium', 'outdoor'] },
                      },
                      climateNote: { type: Type.STRING },
                    },
                    required: ['name', 'category', 'unitPrice', 'unitLabel', 'lightFit', 'climateNote'],
                  },
                },
              },
              required: [
                'id',
                'name',
                'city',
                'climateZone',
                'address',
                'neighborhood',
                'specialty',
                'services',
                'rating',
                'catalogHighlights',
              ],
            },
          },
        },
        required: ['regionLabel', 'climateSummary', 'hardinessZone', 'adaptationGuidance', 'vendors'],
      },
    },
  });

  const rawProfile = JSON.parse((structuredResp.text ?? '{}').trim()) as {
    regionLabel: string;
    climateSummary: string;
    hardinessZone: string;
    adaptationGuidance: string;
    vendors: Array<Omit<RegionalVendor, 'regionKey' | 'websiteOrMapUrl' | 'source' | 'updatedAt'>>;
  };

  const regionKey = normalizeRegionKey(rawProfile.regionLabel || queryLabel);
  const nowIso = new Date().toISOString();

  const vendors: RegionalVendor[] = (rawProfile.vendors ?? []).map((v, idx) => {
    const matchedMap = mapsPlaces.find(
      (mp) =>
        mp.title.toLowerCase().includes(v.name.toLowerCase()) ||
        v.name.toLowerCase().includes(mp.title.toLowerCase())
    );
    return {
      ...v,
      id: v.id || `vendor-${regionKey.replace(/\s+/g, '-')}-${idx + 1}`,
      regionKey,
      websiteOrMapUrl:
        matchedMap?.uri ??
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${v.name} ${v.address || rawProfile.regionLabel}`
        )}`,
      source: 'web-grounded',
      updatedAt: nowIso,
    };
  });

  const profile: RegionalProfile = {
    regionKey,
    regionLabel: rawProfile.regionLabel || queryLabel,
    climateSummary: rawProfile.climateSummary,
    hardinessZone: rawProfile.hardinessZone,
    adaptationGuidance: rawProfile.adaptationGuidance,
    vendors,
    groundingLinks,
    mapsPlaces: mapsPlaces.slice(0, 6),
    cacheHit: false,
  };

  saveRegionToCache(profile);
  return profile;
}

export async function generateLandscapeRecommendations(params: {
  space: SpaceAnalysis;
  lightCondition: LightCondition;
  regionProfile: RegionalProfile;
  userVision: string;
}): Promise<DesignRecommendation[]> {
  const ai = getAiClient();
  const { space, lightCondition, regionProfile, userVision } = params;

  const vendorContext = regionProfile.vendors.map((v) => ({
    vendorId: v.id,
    vendorName: v.name,
    vendorAddress: v.address,
    specialty: v.specialty,
    services: v.services,
    sampleCatalog: v.catalogHighlights,
  }));

  const prompt = `You are Verdant Studio's master landscape architect. Create 3 distinct, practical, costed garden/balcony landscaping design recommendations tailored to:
1) Space Dimensions: ${space.lengthFt} ft × ${space.widthFt} ft (${space.areaSqFt} sq ft), clearance ${space.heightOrClearanceFt} ft, surface: "${space.surfaceType}".
   - Scale quantities accurately to ${space.areaSqFt} sq ft!
2) Confirmed Site Light Condition: "${lightCondition}" ("low-light" = shaded/indoor, "medium" = partial sun/dappled, "outdoor" = full direct sun). ONLY recommend plants that genuinely survive in "${lightCondition}".
3) User's Region & Climate: ${regionProfile.regionLabel} (${regionProfile.climateSummary}).
   Adaptation Guidance: ${regionProfile.adaptationGuidance}
   - CRITICAL: If the user's request conflicts with the climate (for example, asking for a "thick tropical look" in a dry/arid city), explain the regional adaptation in "climateAdaptationNote" and select climate-resilient species from the local vendors that achieve that aesthetic!
4) User's Spoken / Typed Landscape Vision (may be in English or an Indian language such as Hindi, Kannada, Tamil, Telugu, Marathi, Malayalam, Bengali, Gujarati, or Punjabi — understand it accurately and output clear English recommendations): "${userVision || 'Balanced lush greenery with easy maintenance, textured pots, and clean ground tiling'}".
5) Identified Spatial Zones in User's Photo:
${JSON.stringify(space.zones, null, 2)}
6) Cached Local Vendors in ${regionProfile.regionLabel} (pick EVERY item from one of these local vendors, using their exact vendorId, vendorName, and vendorAddress):
${JSON.stringify(vendorContext, null, 2)}

For EACH of the 3 recommendations:
- Include plants matched to specific zones ("zoneGuides" referencing the zoneId and xPercent/yPercent).
- Include pots/planters AND landscape hardscape items (deck tiles, stepping pavers, coir weed/drainage mats, pebbles, potting soil, drip irrigation kit).
- Every item must have realistic quantity, unitLabel, and unitPrice in USD, assigned to one of the local vendors above.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            title: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            styleTag: { type: Type.STRING },
            climateAdaptationNote: { type: Type.STRING },
            maintenanceLevel: { type: Type.STRING, enum: ['Low', 'Moderate', 'Hands-On'] },
            waterNeed: { type: Type.STRING, enum: ['Low', 'Moderate', 'Regular'] },
            zoneGuides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  zoneId: { type: Type.STRING },
                  zoneName: { type: Type.STRING },
                  xPercent: { type: Type.NUMBER },
                  yPercent: { type: Type.NUMBER },
                  recommendationSummary: { type: Type.STRING },
                  itemNames: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['zoneId', 'zoneName', 'xPercent', 'yPercent', 'recommendationSummary', 'itemNames'],
              },
            },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  name: { type: Type.STRING },
                  botanicalName: { type: Type.STRING },
                  category: { type: Type.STRING, enum: ['plant', 'pot', 'landscape'] },
                  zoneId: { type: Type.STRING },
                  zoneName: { type: Type.STRING },
                  quantity: { type: Type.INTEGER },
                  unitLabel: { type: Type.STRING },
                  unitPrice: { type: Type.NUMBER },
                  vendorId: { type: Type.STRING },
                  vendorName: { type: Type.STRING },
                  vendorAddress: { type: Type.STRING },
                  placementNote: { type: Type.STRING },
                  careNote: { type: Type.STRING },
                },
                required: [
                  'id',
                  'name',
                  'category',
                  'zoneId',
                  'zoneName',
                  'quantity',
                  'unitLabel',
                  'unitPrice',
                  'vendorId',
                  'vendorName',
                  'vendorAddress',
                  'placementNote',
                  'careNote',
                ],
              },
            },
          },
          required: [
            'id',
            'title',
            'subtitle',
            'styleTag',
            'climateAdaptationNote',
            'maintenanceLevel',
            'waterNeed',
            'zoneGuides',
            'items',
          ],
        },
      },
    },
  });

  const rawDesigns = JSON.parse((response.text ?? '[]').trim()) as Array<
    Omit<DesignRecommendation, 'conceptImageUrl' | 'estimatedTotal'>
  >;

  return rawDesigns.slice(0, 3).map((design, idx) => {
    const cleanItems = (design.items ?? []).map((item, itemIdx) => ({
      ...item,
      id: item.id || `item-${idx}-${itemIdx}`,
      quantity: Math.max(1, Math.round(item.quantity || 1)),
      unitPrice: Math.max(1, Math.round((item.unitPrice || 15) * 100) / 100),
    }));
    const estimatedTotal = cleanItems.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0
    );
    return {
      ...design,
      id: design.id || `design-${idx + 1}`,
      conceptImageUrl: pickConceptImage(
        `${design.title} ${design.styleTag} ${userVision}`,
        regionProfile.climateSummary,
        idx
      ),
      items: cleanItems,
      estimatedTotal: Math.round(estimatedTotal * 100) / 100,
    };
  });
}

export async function editSpaceWithLandscape(params: {
  imageBase64: string;
  mimeType: string;
  userVision: string;
  regionLabel: string;
  climateSummary: string;
  lightCondition: LightCondition;
  areaSqFt: number;
  designTitle?: string;
  keyItems?: string[];
}): Promise<{ editedImageUrl: string; note: string }> {
  const ai = getAiClient();

  const itemsList =
    params.keyItems && params.keyItems.length > 0
      ? `Incorporate these specific regionally suited items: ${params.keyItems.slice(0, 10).join(', ')}.`
      : '';

  const editPrompt = `Edit this exact residential photo to visualize a realistic completed garden landscaping transformation while preserving the building walls, windows, doors, railings, and perspective geometry intact.
Space size: ~${params.areaSqFt} sq ft. Lighting condition: ${params.lightCondition}.
Location & Climate: ${params.regionLabel} (${params.climateSummary}).
User's landscape vision: "${params.userVision || 'Lush layered foliage with hanging plants, artisanal pots, and warm interlocking deck tiles'}".
${params.designTitle ? `Design concept: "${params.designTitle}".` : ''}
${itemsList}
Place healthy, regionally appropriate plants, hanging baskets along railings or overhead beams, textured terracotta/ceramic planters, and clean ground tiles/mats/pebbles naturally inside the existing space. Photorealistic architectural photography matching the original daylight and shadows.`;

  const response = await ai.models.generateContent({
    model: 'gemini-nano-banana-2.1',
    contents: {
      parts: [
        {
          inlineData: {
            data: params.imageBase64,
            mimeType: params.mimeType,
          },
        },
        { text: editPrompt },
      ],
    },
    config: {
      imageConfig: {
        aspectRatio: '4:3',
        imageSize: '1K',
      },
    },
  });

  let editedImageUrl = '';
  let note = '';

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType ?? 'image/png';
      editedImageUrl = `data:${mime};base64,${part.inlineData.data}`;
    } else if (part.text) {
      note += part.text;
    }
  }

  if (!editedImageUrl) {
    throw new Error('Image editor did not return an edited landscape photo. Please try refining your prompt.');
  }

  return { editedImageUrl, note: note.trim() };
}

export async function transcribeAudioVision(
  audioBase64: string,
  mimeType: string,
  languageHint?: string
): Promise<string> {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: audioBase64,
          },
        },
        {
          text: `Transcribe this spoken garden landscaping request${
            languageHint ? ` (speaker may speak ${languageHint})` : ''
          }. If spoken in an Indian regional language, provide a natural English translation as well so both the native phrasing and clear English meaning are captured.`,
        },
      ],
    },
  });
  return (response.text ?? '').trim();
}
