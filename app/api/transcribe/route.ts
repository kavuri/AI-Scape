import { NextResponse } from 'next/server';
import { formatGeminiError, getGeminiBetaClient } from '@/lib/gemini';

export const runtime = 'nodejs';
export const maxDuration = 60;

interface TranscribeRequestBody {
  audioBase64?: string;
  mimeType?: string;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as TranscribeRequestBody;
    const audioBase64 = (body.audioBase64 || '').trim();
    const rawMime = (body.mimeType || 'audio/webm').split(';')[0].trim();

    if (!audioBase64) {
      return NextResponse.json(
        { error: 'No recorded audio was received.' },
        { status: 400 }
      );
    }

    const ai = getGeminiBetaClient();

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: rawMime || 'audio/webm',
              data: audioBase64,
            },
          },
          {
            text: 'The user may speak in English or any local or regional language (such as Hindi, Kannada, Tamil, Telugu, Malayalam, Marathi, Bengali, Gujarati, Spanish, French, Arabic, etc.). Transcribe the spoken audio accurately in its natural spoken language (or clear readable text in that language) suitable for a landscaping design chat input. Return only the transcribed words with natural punctuation and no surrounding quotes or extra commentary. If no speech is audible, return an empty string.',
          },
        ],
      },
    });

    const text = (response.text || '').trim();
    return NextResponse.json({ text });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
