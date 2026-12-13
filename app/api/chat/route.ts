import { NextResponse } from 'next/server';
import { Type, type FunctionDeclaration } from '@google/genai';
import {
  attachCuratedNurseryTips,
  executeEditBalconyImage,
  executeGenerateDesignPlan,
  executeGenerateLandscapeOptions,
  formatGeminiError,
  getGeminiClient,
} from '@/lib/gemini';
import { searchLocalNurseriesViaPlacesApi } from '@/lib/places';
import type {
  ChatArtifact,
  ChatHistoryTurn,
  NurseryMapArtifact,
  ToolExecutionTrace,
} from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 180;

interface ChatRequestBody {
  message: string;
  history?: ChatHistoryTurn[];
  activeImageBase64?: string;
  activeImageMimeType?: string;
  activeImageDataUrl?: string;
  activeCity?: string;
  activeLightCondition?: string;
}

const generateLandscapeOptionsDeclaration: FunctionDeclaration = {
  name: 'generateLandscapeOptions',
  description:
    'Generates 9 spatially and visually distinct pictorial landscaping layout options at once rendered directly onto the uploaded space photograph (varied by layout and aesthetic direction, not low/medium/high price tiers), each complete with plants, pots/planters, decor items, localized itemized cost breakdown, and refundable token deposit for booking a gardener.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      stylePreference: {
        type: Type.STRING,
        description:
          'Desired aesthetic directions, mood, or spatial layout variety requested by the user (e.g. "9 distinct balcony layout options", "vertical railing garden, corner lounge cluster, zen perimeter border, etc.").',
      },
      lightCondition: {
        type: Type.STRING,
        description:
          'Sunlight exposure such as low-light, medium indirect light, morning sun, or outdoor full sun.',
      },
      constraints: {
        type: Type.STRING,
        description:
          'Budget ceiling, no-furniture preference, pet-safe plants, low maintenance, or space notes.',
      },
      city: {
        type: Type.STRING,
        description:
          'City and country/region where the user lives so plants, pots, labor, and currency are localized.',
      },
    },
    required: ['stylePreference', 'lightCondition', 'city'],
  },
};

const editBalconyImageDeclaration: FunctionDeclaration = {
  name: 'editBalconyImage',
  description:
    'Applies a single targeted visual tweak to the uploaded balcony or interior photograph (e.g., adding one specific lighting strip or swapping one planter) while preserving original architecture.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      editInstructions: {
        type: Type.STRING,
        description:
          'Detailed visual instructions for the single targeted greenery, planter, or lighting change to render onto the uploaded photo.',
      },
    },
    required: ['editInstructions'],
  },
};

const generateDesignPlanDeclaration: FunctionDeclaration = {
  name: 'generateDesignPlan',
  description:
    'Generates a text/tabular JSON garden design plan with layout ideas, categorized plant recommendations, and itemized costs ONLY when no space photo is uploaded or when the user explicitly requests a text-only cost plan without pictorial renders.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      lightCondition: {
        type: Type.STRING,
        description:
          'Sunlight exposure such as low-light, medium indirect, bright indirect, morning sun, or full outdoor sun.',
      },
      constraints: {
        type: Type.STRING,
        description:
          'User constraints including budget, style, furniture restrictions (e.g. no furniture), pet safety, maintenance level, or space dimensions.',
      },
      city: {
        type: Type.STRING,
        description:
          'City and country/region where the user lives so plants and pricing currency are localized.',
      },
    },
    required: ['lightCondition', 'constraints', 'city'],
  },
};

const findLocalNurseriesDeclaration: FunctionDeclaration = {
  name: 'findLocalNurseries',
  description:
    'Searches real nearby plant nurseries and garden centers using Google Places API (New) and renders an interactive map with ratings, coordinates, and curated buying tips.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      locationQuery: {
        type: Type.STRING,
        description:
          'Neighborhood, landmark, or city query, e.g. "plant nurseries near Lalbagh, Bengaluru" or "garden centers in Austin, TX".',
      },
    },
    required: ['locationQuery'],
  },
};

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ChatRequestBody;
    const userMessage = (body.message || '').trim();

    if (!userMessage && !body.activeImageBase64) {
      return NextResponse.json(
        { error: 'Please enter a message or upload a balcony photo.' },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();

    const systemInstruction = [
      'You are AI Scape, an authoritative architectural balcony and interior landscape designer.',
      'You help homeowners visualize pictorial landscaping options directly on their space photo, review exact plants, pots, decor, and costs, and finalize a chosen option to book a local gardener.',
      'Available tools:',
      '1. generateLandscapeOptions(stylePreference, lightCondition, constraints, city): PRIMARY DEFAULT TOOL whenever a space photo IS uploaded and the user asks for options, ideas, landscaping designs, makeover concepts, plant/pot/cost suggestions, or uploads a photo asking what to do with the space. It renders 9 spatially distinct pictorial layout options of their exact space at once along with materials and localized itemized costs.',
      '2. editBalconyImage(editInstructions): Call ONLY when a photo is uploaded and the user asks for one single targeted visual tweak (e.g., "just add fairy lights to the railing") rather than multiple options.',
      '3. generateDesignPlan(lightCondition, constraints, city): Call ONLY when NO photo is uploaded yet, or when the user explicitly asks for a text-only/tabular plan without visual previews.',
      '4. findLocalNurseries(locationQuery): Call whenever the user asks where to buy plants, pots, or garden supplies, or asks for nurseries near a neighborhood/landmark/city.',
      '',
      'CRITICAL ROUTING RULES:',
      '- Whenever an active photo IS uploaded and the user asks for "options", "ideas", "landscaping", "makeover", "decorate", "plants and pots", or "more options", ALWAYS call generateLandscapeOptions — NEVER answer with only generateDesignPlan (tabular text) when a photo is uploaded!',
      '- You may also combine tools when relevant (e.g. generateLandscapeOptions + findLocalNurseries if the user asks for options AND nearby nurseries).',
      '- Never invent nursery names, ratings, addresses, or coordinates in text — always call findLocalNurseries so real Google Places API data is displayed.',
      '- If the user asks for pictorial options on their space but no photo has been uploaded yet, politely ask them to upload a photo via Upload Photo at the top-right (or select a sample balcony photo).',
      '- Keep conversational text crisp (2-3 sentences) because rich interactive pictorial cards, cost breakdowns, and booking flows render directly below your message.',
      `- Current workspace context: ${body.activeImageBase64 ? 'A space photo IS uploaded and ready for generateLandscapeOptions (9 pictorial layout options) or editBalconyImage.' : 'No photo is uploaded yet.'} Default city hint: ${body.activeCity || 'Bengaluru, India'}. Default light hint: ${body.activeLightCondition || 'medium indirect light'}.`,
    ].join('\n');

    const recentHistory = (body.history || []).slice(-8);
    const contents: Array<{
      role: 'user' | 'model';
      parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      >;
    }> = recentHistory.map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    }));

    const currentParts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (body.activeImageBase64) {
      currentParts.push({
        inlineData: {
          mimeType: body.activeImageMimeType || 'image/jpeg',
          data: body.activeImageBase64,
        },
      });
    }

    currentParts.push({
      text:
        userMessage ||
        'Generate 3 distinct pictorial landscaping options for this uploaded space, including plants, pots, decor items, and localized scaping costs.',
    });

    contents.push({
      role: 'user',
      parts: currentParts,
    });

    const firstResponse = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents,
      config: {
        systemInstruction,
        temperature: 0.5,
        tools: [
          {
            functionDeclarations: [
              generateLandscapeOptionsDeclaration,
              editBalconyImageDeclaration,
              generateDesignPlanDeclaration,
              findLocalNurseriesDeclaration,
            ],
          },
        ],
      },
    });

    const rawFunctionCalls = firstResponse.functionCalls || [];
    const artifacts: ChatArtifact[] = [];
    const toolTraces: ToolExecutionTrace[] = [];
    let quotaExceeded = false;

    const wantsTextOnly = /\b(text only|table only|no image|without image|no picture)\b/i.test(
      userMessage
    );
    const hasVisualCall = rawFunctionCalls.some(
      (c) =>
        c.name === 'generateLandscapeOptions' || c.name === 'editBalconyImage'
    );

    // Guarantee pictorial 3-option output whenever a photo is uploaded and the model
    // tried to answer with only a tabular design plan (or no tool call on an options query).
    const functionCalls =
      body.activeImageBase64 && body.activeImageDataUrl && !wantsTextOnly && !hasVisualCall
        ? rawFunctionCalls.some((c) => c.name === 'generateDesignPlan')
          ? rawFunctionCalls.map((c) =>
              c.name === 'generateDesignPlan'
                ? {
                    ...c,
                    name: 'generateLandscapeOptions',
                    args: {
                      stylePreference:
                        userMessage ||
                        '3 distinct pictorial landscaping options tailored to this space',
                      lightCondition:
                        (c.args as Record<string, unknown> | undefined)
                          ?.lightCondition ||
                        body.activeLightCondition ||
                        'medium indirect light',
                      constraints:
                        (c.args as Record<string, unknown> | undefined)
                          ?.constraints || userMessage,
                      city:
                        (c.args as Record<string, unknown> | undefined)?.city ||
                        body.activeCity ||
                        'Bengaluru, India',
                    },
                  }
                : c
            )
          : rawFunctionCalls.length === 0 &&
              /\b(option|idea|landscape|scaping|decor|plant|pot|makeover|design|transform|suggest)\b/i.test(
                userMessage || 'options'
              )
            ? [
                {
                  name: 'generateLandscapeOptions',
                  args: {
                    stylePreference:
                      userMessage ||
                      '3 distinct pictorial landscaping options tailored to this space',
                    lightCondition:
                      body.activeLightCondition || 'medium indirect light',
                    constraints: userMessage,
                    city: body.activeCity || 'Bengaluru, India',
                  },
                },
              ]
            : rawFunctionCalls
        : rawFunctionCalls;

    if (functionCalls.length === 0) {
      return NextResponse.json({
        reply:
          firstResponse.text ||
          'Upload a photo of your balcony or corner to generate 3 pictorial landscaping options with plants, pots, costs, and gardener booking.',
        artifacts: [],
        toolTraces: [],
        quotaExceeded: false,
      });
    }

    const functionResponseParts: Array<{
      functionResponse: {
        name: string;
        response: Record<string, unknown>;
      };
    }> = [];

    for (const call of functionCalls) {
      const args = (call.args || {}) as Record<string, unknown>;

      if (call.name === 'generateLandscapeOptions') {
        const stylePreference = String(
          args.stylePreference ||
            userMessage ||
            '3 distinct landscaping styles tailored to this space'
        );
        const lightCondition = String(
          args.lightCondition || body.activeLightCondition || 'medium indirect light'
        );
        const constraints = String(args.constraints || userMessage || '');
        const city = String(args.city || body.activeCity || 'Bengaluru, India');

        if (!body.activeImageBase64 || !body.activeImageDataUrl) {
          toolTraces.push({
            name: 'generateLandscapeOptions',
            status: 'error',
            summary: 'No space photo uploaded yet for pictorial options.',
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'generateLandscapeOptions',
              response: {
                ok: false,
                error:
                  'No space photo is uploaded yet. Ask the user to upload a photo or pick a sample space to generate 3 pictorial landscaping options.',
              },
            },
          });
          continue;
        }

        try {
          const gallery = await executeGenerateLandscapeOptions({
            imageBase64: body.activeImageBase64,
            mimeType: body.activeImageMimeType || 'image/jpeg',
            beforeImageUrl: body.activeImageDataUrl,
            stylePreference,
            lightCondition,
            constraints,
            city,
          });
          const renderedCount = gallery.options.filter(
            (o) => Boolean(o.afterImageUrl)
          ).length;
          artifacts.push(gallery);
          toolTraces.push({
            name: 'generateLandscapeOptions',
            status: renderedCount > 0 ? 'success' : 'error',
            summary:
              renderedCount === gallery.options.length
                ? `Rendered ${renderedCount} pictorial landscaping options with plants, pots & ${gallery.options[0]?.currencyCode || ''} costs`
                : renderedCount > 0
                  ? `Rendered ${renderedCount} of ${gallery.options.length} pictorial options (retry available on remaining)`
                  : 'Designed 3 options, but image rendering hit an error — retry available per card',
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'generateLandscapeOptions',
              response: {
                ok: true,
                city: gallery.city,
                renderedImages: renderedCount,
                options: gallery.options.map((opt) => ({
                  optionNumber: opt.optionNumber,
                  title: opt.title,
                  styleLabel: opt.styleLabel,
                  estimatedTotal: `${opt.currencySymbol}${opt.estimatedTotal}`,
                  tokenDeposit: `${opt.currencySymbol}${opt.tokenDepositAmount}`,
                  imageRendered: Boolean(opt.afterImageUrl),
                })),
              },
            },
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          toolTraces.push({
            name: 'generateLandscapeOptions',
            status: 'error',
            summary: formatted.message,
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'generateLandscapeOptions',
              response: {
                ok: false,
                error: formatted.message,
              },
            },
          });
        }
      } else if (call.name === 'editBalconyImage') {
        const editInstructions = String(
          args.editInstructions || userMessage || 'Add lush balcony greenery and warm lighting'
        );

        if (!body.activeImageBase64 || !body.activeImageDataUrl) {
          toolTraces.push({
            name: 'editBalconyImage',
            status: 'error',
            summary: 'No balcony photo uploaded yet.',
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'editBalconyImage',
              response: {
                ok: false,
                error:
                  'No uploaded balcony photo is available yet. Ask the user to upload a photo or pick a sample balcony first.',
              },
            },
          });
          continue;
        }

        try {
          const edited = await executeEditBalconyImage({
            imageBase64: body.activeImageBase64,
            mimeType: body.activeImageMimeType || 'image/jpeg',
            editInstructions,
            beforeImageUrl: body.activeImageDataUrl,
          });
          artifacts.push(edited);
          toolTraces.push({
            name: 'editBalconyImage',
            status: 'success',
            summary: 'Rendered interactive before/after balcony edit',
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'editBalconyImage',
              response: {
                ok: true,
                title: edited.title,
                summary: edited.summary,
              },
            },
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          toolTraces.push({
            name: 'editBalconyImage',
            status: 'error',
            summary: formatted.message,
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'editBalconyImage',
              response: {
                ok: false,
                error: formatted.message,
              },
            },
          });
        }
      } else if (call.name === 'generateDesignPlan') {
        const lightCondition = String(
          args.lightCondition || body.activeLightCondition || 'medium indirect light'
        );
        const constraints = String(args.constraints || userMessage);
        const city = String(args.city || body.activeCity || 'Bengaluru, India');

        try {
          const plan = await executeGenerateDesignPlan({
            lightCondition,
            constraints,
            city,
            imageBase64: body.activeImageBase64,
            mimeType: body.activeImageMimeType,
          });
          artifacts.push(plan);
          toolTraces.push({
            name: 'generateDesignPlan',
            status: 'success',
            summary: `Generated localized ${plan.currencyCode} design & cost plan for ${plan.city}`,
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'generateDesignPlan',
              response: {
                ok: true,
                title: plan.title,
                city: plan.city,
                currency: plan.currencyCode,
                estimatedTotal: plan.estimatedTotal,
                hangingCount: plan.plants.hanging.length,
                railingCount: plan.plants.railing.length,
                floorCount: plan.plants.floor.length,
              },
            },
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          toolTraces.push({
            name: 'generateDesignPlan',
            status: 'error',
            summary: formatted.message,
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'generateDesignPlan',
              response: {
                ok: false,
                error: formatted.message,
              },
            },
          });
        }
      } else if (call.name === 'findLocalNurseries') {
        const locationQuery = String(
          args.locationQuery || body.activeCity || userMessage
        );

        const searchResult = await searchLocalNurseriesViaPlacesApi(locationQuery);
        if (searchResult.quotaExceeded) {
          quotaExceeded = true;
        }

        if (searchResult.error) {
          toolTraces.push({
            name: 'findLocalNurseries',
            status: 'error',
            summary: searchResult.error,
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'findLocalNurseries',
              response: {
                ok: false,
                quotaExceeded: Boolean(searchResult.quotaExceeded),
                error: searchResult.error,
              },
            },
          });
        } else if (searchResult.places.length === 0 || !searchResult.center) {
          toolTraces.push({
            name: 'findLocalNurseries',
            status: 'success',
            summary: `No nurseries found matching "${locationQuery}"`,
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'findLocalNurseries',
              response: {
                ok: true,
                count: 0,
                message: `No nurseries matched "${locationQuery}". Suggest broadening the neighborhood or city name.`,
              },
            },
          });
        } else {
          const enriched = await attachCuratedNurseryTips(
            searchResult.places,
            locationQuery,
            userMessage
          );
          const mapArtifact: NurseryMapArtifact = {
            id: `map-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: 'nursery_map',
            title: `Local Nurseries near ${locationQuery}`,
            locationQuery,
            center: searchResult.center,
            nurseries: enriched,
          };
          artifacts.push(mapArtifact);
          toolTraces.push({
            name: 'findLocalNurseries',
            status: 'success',
            summary: `Mapped ${enriched.length} verified nurseries via Google Places API`,
          });
          functionResponseParts.push({
            functionResponse: {
              name: 'findLocalNurseries',
              response: {
                ok: true,
                count: enriched.length,
                topNurseries: enriched.slice(0, 4).map((n) => ({
                  name: n.name,
                  rating: n.rating,
                  address: n.shortAddress || n.formattedAddress,
                })),
              },
            },
          });
        }
      }
    }

    // Second pass to synthesize a clean, conversational architect response referencing the executed tools
    const modelToolTurn = firstResponse.candidates?.[0]?.content;
    const followupContents = [
      ...contents,
      ...(modelToolTurn ? [modelToolTurn] : []),
      {
        role: 'user' as const,
        parts: functionResponseParts,
      },
    ];

    let finalReply = '';
    try {
      const summaryResponse = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: followupContents,
        config: {
          systemInstruction:
            'Summarize the 9 layout directions you just created in 2-3 concise, friendly sentences. Do not frame them as low/medium/high price tiers and do not repeat entire tables—the interactive gallery below lets the user browse all 9 designs instantly 3 at a time, click any design to view the enlarged picture, materials, and itemized cost tabs, and finalize to book a gardener.',
          temperature: 0.4,
        },
      });
      finalReply = summaryResponse.text || '';
    } catch {
      finalReply =
        artifacts.length > 0
          ? 'Here is your updated balcony design output below. Explore the interactive cards or tell me what you want to refine next.'
          : 'I ran into an issue completing one of the design tools—check the details below and try again.';
    }

    return NextResponse.json({
      reply:
        finalReply ||
        'Your interactive garden design cards are ready below.',
      artifacts,
      toolTraces,
      quotaExceeded,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
