import { NextResponse } from 'next/server';
import { executeGenerateLandscapeOptions, formatGeminiError } from '@/lib/gemini';
import { sanitizeSpaceDimensions } from '@/lib/spaceSizing';
import type { EnvironmentConditions, SpaceDimensions } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 180;

const MAX_DESIGNS_PER_GALLERY = 9;

interface BatchRequestBody {
  imageBase64?: string;
  mimeType?: string;
  beforeImageUrl?: string;
  stylePreference?: string;
  lightCondition?: string;
  environmentConditions?: EnvironmentConditions;
  spaceDimensions?: SpaceDimensions | null;
  constraints?: string;
  city?: string;
  count?: number;
  startOptionNumber?: number;
  existingLayouts?: Array<{
    title: string;
    styleLabel: string;
    layoutFocus?: string;
  }>;
  additionalImages?: Array<{
    base64: string;
    mimeType?: string;
    dataUrl: string;
  }>;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as BatchRequestBody;

    if (!body.imageBase64 || !body.beforeImageUrl) {
      return NextResponse.json(
        { error: 'Space photograph is required to generate layout designs.' },
        { status: 400 }
      );
    }

    const startOptionNumber = Math.max(1, Math.round(body.startOptionNumber ?? 1));
    if (startOptionNumber > MAX_DESIGNS_PER_GALLERY) {
      return NextResponse.json(
        {
          error: `Maximum limit of ${MAX_DESIGNS_PER_GALLERY} designs reached for this space.`,
        },
        { status: 400 }
      );
    }

    const remaining = MAX_DESIGNS_PER_GALLERY - startOptionNumber + 1;
    const requestedCount = Math.min(
      MAX_DESIGNS_PER_GALLERY,
      remaining,
      Math.max(1, Math.round(body.count ?? MAX_DESIGNS_PER_GALLERY))
    );

    const sanitizedAdditionalImages = Array.isArray(body.additionalImages)
      ? body.additionalImages
          .filter(
            (img): img is { base64: string; mimeType?: string; dataUrl: string } =>
              Boolean(
                img &&
                  typeof img.base64 === 'string' &&
                  img.base64.length > 0 &&
                  typeof img.dataUrl === 'string' &&
                  img.dataUrl.length > 0
              )
          )
          .slice(0, 3)
          .map((img) => ({
            base64: img.base64,
            mimeType: img.mimeType || 'image/jpeg',
            dataUrl: img.dataUrl,
          }))
      : [];

    const gallery = await executeGenerateLandscapeOptions({
      imageBase64: body.imageBase64,
      mimeType: body.mimeType || 'image/jpeg',
      beforeImageUrl: body.beforeImageUrl,
      additionalImages:
        sanitizedAdditionalImages.length > 0 ? sanitizedAdditionalImages : undefined,
      stylePreference:
        body.stylePreference ||
        '9 spatially distinct landscaping layouts tailored to this space',
      lightCondition: body.lightCondition || 'medium indirect light',
      environmentConditions: body.environmentConditions,
      spaceDimensions: sanitizeSpaceDimensions(body.spaceDimensions),
      constraints: body.constraints || '',
      city: body.city || 'Bengaluru, India',
      count: requestedCount,
      startOptionNumber,
      existingLayouts: Array.isArray(body.existingLayouts)
        ? body.existingLayouts
        : [],
    });

    return NextResponse.json({
      options: gallery.options,
      city: gallery.city,
      climateNote: gallery.climateNote,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
