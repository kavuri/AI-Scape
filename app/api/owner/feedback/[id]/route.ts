import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { toggleFeedbackFeatured } from '@/lib/server/ownerStore';

export const runtime = 'nodejs';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const { id } = await context.params;
  try {
    const body = (await req.json()) as { featured?: boolean };
    const updated = toggleFeedbackFeatured(id, Boolean(body.featured));
    if (!updated) {
      return NextResponse.json(
        { error: 'Feedback entry not found.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ feedback: updated }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to update testimonial status.',
      },
      { status: 500 }
    );
  }
}
