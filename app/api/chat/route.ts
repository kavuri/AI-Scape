import { NextResponse } from 'next/server';
import { Type, type FunctionDeclaration } from '@google/genai';
import {
  attachCuratedNurseryTips,
  executeEditBalconyImage,
  executeGenerateDesignPlan,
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
export const maxDuration = 60;

interface ChatRequestBody {
  message: string;
  history?: ChatHistoryTurn[];
  activeImageBase64?: string;
  activeImageMimeType?: string;
  activeImageDataUrl?: string;
  activeCity?: string;
  activeLightCondition?: string;
}

const editBalconyImageDeclaration: FunctionDeclaration = {
  name: 'editBalconyImage',
  description:
    'Edits the user uploaded balcony or interior photograph to add or modify plants, planters, hanging baskets, railings greenery, lighting, or decor while preserving the original balcony structure, railing, floor, and background view.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      editInstructions: {
        type: Type.STRING,
        description:
          'Detailed visual instructions for the greenery, planters, placement zones, and lighting to overlay onto the uploaded photo while keeping original structure intact.',
      },
    },
    required: ['editInstructions'],
  },
};

const generateDesignPlanDeclaration: FunctionDeclaration = {
  name: 'generateDesignPlan',
  description:
    'Generates a structured JSON balcony or interior garden design plan with layout ideas, categorized plant recommendations (hanging, railing, floor), and a localized itemized cost table for the user city.',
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
      'You are AI Scape, a warm, authoritative architectural balcony and interior garden designer.',
      'You help homeowners transform balconies, patios, and indoor corners into thriving regional gardens.',
      'Available tools:',
      '1. editBalconyImage(editInstructions): Call whenever the user has provided a photo (active photo available) and asks to visualize, redesign, add plants, add lights, change pots, or iterate on the look of their space.',
      '2. generateDesignPlan(lightCondition, constraints, city): Call whenever the user asks for plant suggestions, layout plans, itemized costs, or mentions constraints (budget, light level, no furniture, pet-safe, city/region).',
      '3. findLocalNurseries(locationQuery): Call whenever the user asks where to buy plants, pots, or garden supplies, or asks for nurseries near a neighborhood/landmark/city.',
      '',
      'Rules:',
      '- You may call multiple tools in the same turn when the user asks for multiple things (e.g. visualize the balcony AND give a cost breakdown AND show nearby nurseries).',
      '- Never invent nursery names, ratings, addresses, or coordinates in text — always call findLocalNurseries so real Google Places API data is displayed.',
      '- If the user asks to edit a photo but no photo has been uploaded yet, politely ask them to drop or select a photo (or try one of the sample balcony photos).',
      '- Keep conversational text crisp, structured, and helpful because rich interactive artifact cards will render right below your message.',
      `- Current workspace context: ${body.activeImageBase64 ? 'A balcony/space photo IS uploaded and ready for editBalconyImage.' : 'No photo is uploaded yet.'} Default city hint: ${body.activeCity || 'not specified yet'}. Default light hint: ${body.activeLightCondition || 'not specified yet'}.`,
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
        'Analyze this space and suggest how I can transform it into a lush balcony garden.',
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
              editBalconyImageDeclaration,
              generateDesignPlanDeclaration,
              findLocalNurseriesDeclaration,
            ],
          },
        ],
      },
    });

    const functionCalls = firstResponse.functionCalls || [];
    const artifacts: ChatArtifact[] = [];
    const toolTraces: ToolExecutionTrace[] = [];
    let quotaExceeded = false;

    if (functionCalls.length === 0) {
      return NextResponse.json({
        reply:
          firstResponse.text ||
          'Tell me about your balcony light, city, and budget—or upload a photo to start designing.',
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

      if (call.name === 'editBalconyImage') {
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
            'Summarize what you just created for the user in 2-3 concise, friendly sentences. Do not repeat entire JSON tables or invent extra nursery names—the interactive visual cards below your message display the full slider, itemized cost table, and Google Map.',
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
