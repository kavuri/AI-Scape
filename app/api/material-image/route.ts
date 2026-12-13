import { NextResponse } from 'next/server';
import { formatGeminiError, getGeminiClient } from '@/lib/gemini';

export const runtime = 'nodejs';
export const maxDuration = 60;

const IMAGE_MODEL = 'gemini-3.1-flash-lite-image';

interface MaterialImageRequestBody {
  name?: string;
  category?: string;
  details?: string;
  styleContext?: string;
  referenceImageBase64?: string;
  referenceMimeType?: string;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as MaterialImageRequestBody;
    const name = (body.name || '').trim();
    if (!name) {
      return NextResponse.json(
        { error: 'Material name is required.' },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();
    const prompt = [
      `Create a crisp, realistic square product catalog photograph of this exact landscaping item as styled in the design:`,
      `Item: ${name}`,
      body.category ? `Category: ${body.category}` : '',
      body.details ? `Material finish & details: ${body.details}` : '',
      body.styleContext ? `Overall layout aesthetic: ${body.styleContext}` : '',
      'Requirements:',
      '- Show ONLY this single landscaping material, planter, light, decor element, or potted plant clearly centered.',
      '- Clean, soft daylight studio presentation on a subtle warm cream travertine surface (#F5F2EA).',
      '- Match the exact textures, tones, finishes, and botanical character visible in the reference design photo when provided.',
      '- No text overlays, no watermarks, no price tags, no collage grids.',
    ]
      .filter(Boolean)
      .join('\n');

    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (body.referenceImageBase64) {
      parts.push({
        inlineData: {
          mimeType: body.referenceMimeType || 'image/png',
          data: body.referenceImageBase64,
        },
      });
    }
    parts.push({ text: prompt });

    const response = await ai.models.generateContent({
      model: IMAGE_MODEL,
      contents: { parts },
    });

    const outParts = response?.candidates?.[0]?.content?.parts ?? [];
    for (const part of outParts) {
      if (part.thought) continue;
      if (part.inlineData?.data) {
        const mime = part.inlineData.mimeType || 'image/png';
        return NextResponse.json({
          imageUrl: `data:${mime};base64,${part.inlineData.data}`,
        });
      }
    }

    return NextResponse.json(
      { error: 'Could not generate material thumbnail image.' },
      { status: 500 }
    );
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
