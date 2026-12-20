import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import {
  addGardenerCompletionProof,
  removeGardenerCompletionProof,
} from '@/lib/server/ownerStore';

export const runtime = 'nodejs';

const MAX_DATA_URL_LENGTH = 8 * 1024 * 1024; // ~6MB binary media in base64 data URL

function isAllowedProofDataUrl(dataUrl: string): { ok: true; mediaType: 'image' | 'video'; mimeType: string } | { ok: false; error: string } {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { ok: false, error: 'Missing media file data.' };
  }
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    return { ok: false, error: 'File is too large. Keep photos/videos under 6 MB.' };
  }
  const match = dataUrl.match(/^data:(image\/(jpeg|jpg|png|webp|gif)|video\/(mp4|webm|quicktime));base64,[A-Za-z0-9+/=]+$/);
  if (!match) {
    return {
      ok: false,
      error: 'Unsupported media format. Upload JPG, PNG, WebP images or MP4/WebM/MOV videos.',
    };
  }
  const mimeType = match[1];
  const mediaType = mimeType.startsWith('video/') ? 'video' : 'image';
  return { ok: true, mediaType, mimeType };
}

export async function POST(
  req: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const auth = requireRole(req, ['gardener', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const { orderId } = await context.params;
  if (!orderId) {
    return NextResponse.json({ error: 'Missing orderId.' }, { status: 400 });
  }

  try {
    const body = (await req.json()) as {
      dataUrl?: string;
      fileName?: string;
      caption?: string;
    };

    const validated = isAllowedProofDataUrl(body.dataUrl || '');
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const res = addGardenerCompletionProof({
      orderId,
      accountId: auth.user.id,
      isOwner: auth.user.role === 'owner',
      proof: {
        mediaType: validated.mediaType,
        mimeType: validated.mimeType,
        fileName: (body.fileName || `${validated.mediaType}-${Date.now()}`).trim().slice(0, 120),
        dataUrl: body.dataUrl!,
        caption: typeof body.caption === 'string' ? body.caption.trim().slice(0, 200) : undefined,
      },
    });

    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    return NextResponse.json({ proof: res.proof, order: res.order }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to upload completion proof.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const auth = requireRole(req, ['gardener', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const { orderId } = await context.params;
  const url = new URL(req.url);
  const proofId = url.searchParams.get('proofId') || '';
  if (!orderId || !proofId) {
    return NextResponse.json({ error: 'Missing orderId or proofId.' }, { status: 400 });
  }

  const res = removeGardenerCompletionProof({
    orderId,
    proofId,
    accountId: auth.user.id,
    isOwner: auth.user.role === 'owner',
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  return NextResponse.json({ order: res.order });
}
