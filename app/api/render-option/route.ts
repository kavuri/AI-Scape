import { NextResponse } from 'next/server';
import { formatGeminiError, renderEditedSpacePhoto } from '@/lib/gemini';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      imageBase64?: string;
      mimeType?: string;
      editInstructions?: string;
      styleLabel?: string;
      referenceAfterBase64?: string;
      referenceAfterMimeType?: string;
      angleLabel?: string;
    };

    if (!body.imageBase64 || !body.editInstructions) {
      return NextResponse.json(
        { error: 'Missing space photograph or visual edit instructions.' },
        { status: 400 }
      );
    }

    const rendered = await renderEditedSpacePhoto({
      imageBase64: body.imageBase64,
      mimeType: body.mimeType || 'image/jpeg',
      editInstructions: body.editInstructions,
      styleLabel: body.styleLabel,
      referenceAfterBase64: body.referenceAfterBase64,
      referenceAfterMimeType: body.referenceAfterMimeType,
      angleLabel: body.angleLabel,
    });

    return NextResponse.json(rendered);
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
