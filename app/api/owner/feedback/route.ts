import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { addCustomerFeedbackRecord, getGardenerById } from '@/lib/server/ownerStore';

export const runtime = 'nodejs';

interface CreateFeedbackBody {
  workOrderId?: string;
  customerName?: string;
  city?: string;
  projectTitle?: string;
  gardenerId?: string | null;
  gardenerName?: string;
  rating?: number;
  wouldRecommend?: boolean;
  onTimeDelivery?: boolean;
  headline?: string;
  comment?: string;
  featured?: boolean;
}

export async function POST(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CreateFeedbackBody;
    const customerName = body.customerName?.trim() || '';
    const headline = body.headline?.trim() || '';
    const comment = body.comment?.trim() || '';

    if (customerName.length < 2 || !headline || !comment) {
      return NextResponse.json(
        { error: 'Please enter customer name, review headline, and comment.' },
        { status: 400 }
      );
    }

    const rawRating = Math.round(Number(body.rating) || 5);
    const rating = Math.max(1, Math.min(5, rawRating)) as 1 | 2 | 3 | 4 | 5;
    const gardener = body.gardenerId ? getGardenerById(body.gardenerId) : null;

    const feedback = addCustomerFeedbackRecord({
      workOrderId: body.workOrderId?.trim() || 'WO-MANUAL',
      customerName,
      city: body.city?.trim() || 'Bengaluru',
      projectTitle: body.projectTitle?.trim() || 'Garden Installation',
      gardenerId: gardener?.id || null,
      gardenerName: gardener?.name || body.gardenerName?.trim() || 'Field Team',
      rating,
      wouldRecommend: Boolean(body.wouldRecommend ?? rating >= 4),
      onTimeDelivery: Boolean(body.onTimeDelivery ?? true),
      headline: headline.slice(0, 120),
      comment: comment.slice(0, 600),
      featured: Boolean(body.featured),
    });

    return NextResponse.json({ feedback }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to save customer feedback.',
      },
      { status: 500 }
    );
  }
}
