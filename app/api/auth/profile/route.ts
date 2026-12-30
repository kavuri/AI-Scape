import { NextResponse } from 'next/server';
import {
  isValidCsrfRequest,
  requireAuth,
  sanitizeEnvironmentConditions,
  updateUserProfileRecord,
  validateEmailAddress,
} from '@/lib/server/auth';
import { buildTemplateText, sendWhatsAppMessage } from '@/lib/server/whatsapp';
import { sanitizeSpaceDimensions } from '@/lib/spaceSizing';
import type { EnvironmentConditions, SpaceDimensions } from '@/lib/types';

export const runtime = 'nodejs';

export async function PATCH(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json(
      { error: 'Forbidden cross-origin request.' },
      { status: 403 }
    );
  }

  const authResult = requireAuth(req);
  if ('errorResponse' in authResult) return authResult.errorResponse;

  let body: {
    name?: unknown;
    email?: unknown;
    whatsappOptIn?: unknown;
    environmentConditions?: unknown;
    spaceDimensions?: unknown;
  } = {};
  try {
    body = (await req.json()) as {
      name?: unknown;
      email?: unknown;
      whatsappOptIn?: unknown;
      environmentConditions?: unknown;
      spaceDimensions?: unknown;
    };
  } catch {
    return NextResponse.json(
      { error: 'Invalid request payload.' },
      { status: 400 }
    );
  }

  const patch: {
    name?: string;
    email?: string | null;
    whatsappOptIn?: boolean;
    environmentConditions?: EnvironmentConditions;
    spaceDimensions?: SpaceDimensions | null;
  } = {};

  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return NextResponse.json(
        { error: 'Please provide a valid display name.' },
        { status: 400 }
      );
    }
    patch.name = body.name.trim().slice(0, 120);
  }

  let addedNewEmail = false;
  if (body.email !== undefined) {
    if (body.email === null || (typeof body.email === 'string' && !body.email.trim())) {
      patch.email = null;
    } else {
      const validEmail = validateEmailAddress(body.email);
      if (!validEmail) {
        return NextResponse.json(
          { error: 'Please enter a valid email address for invoice delivery.' },
          { status: 400 }
        );
      }
      if (!authResult.user.email && validEmail) {
        addedNewEmail = true;
      }
      patch.email = validEmail;
    }
  }

  if (body.whatsappOptIn !== undefined) {
    if (typeof body.whatsappOptIn !== 'boolean') {
      return NextResponse.json(
        { error: 'whatsappOptIn must be a boolean.' },
        { status: 400 }
      );
    }
    patch.whatsappOptIn = body.whatsappOptIn;
  }

  if (body.environmentConditions !== undefined) {
    const sanitizedEnv = sanitizeEnvironmentConditions(body.environmentConditions);
    if (!sanitizedEnv) {
      return NextResponse.json(
        { error: 'Invalid environmental conditions payload.' },
        { status: 400 }
      );
    }
    patch.environmentConditions = sanitizedEnv;
  }

  if (body.spaceDimensions !== undefined) {
    if (body.spaceDimensions === null) {
      patch.spaceDimensions = null;
    } else {
      const sanitizedDims = sanitizeSpaceDimensions(body.spaceDimensions);
      if (!sanitizedDims) {
        return NextResponse.json(
          { error: 'Invalid space dimensions payload. Values must be between 0.5 and 200 ft (height up to 60 ft).' },
          { status: 400 }
        );
      }
      patch.spaceDimensions = sanitizedDims;
    }
  }

  const updated = updateUserProfileRecord(authResult.user.id, patch);
  if (!updated) {
    return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
  }

  // Acknowledge invoice email registration over WhatsApp if opted in
  if (addedNewEmail && updated.email && updated.whatsappOptIn) {
    const confirmText = buildTemplateText('general_update', {
      recipientName: updated.name,
      customNote: `Your email (${updated.email}) is now saved with AI Scape for automatic invoice delivery. All project updates will also be shared right here on WhatsApp.`,
    });
    void sendWhatsAppMessage({
      accountId: updated.id,
      phone: updated.phone,
      recipientName: updated.name,
      body: confirmText,
      messageType: 'template',
      templateName: 'general_update',
      sentByRole: 'system',
    }).catch(() => {});
  }

  return NextResponse.json({ ok: true, user: updated });
}
