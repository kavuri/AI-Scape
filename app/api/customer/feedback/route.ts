import { NextResponse } from 'next/server';
import { getAuthenticatedUser, isValidCsrfRequest } from '@/lib/server/auth';
import {
  addCustomerFeedbackRecord,
  getOwnerWorkOrderById,
} from '@/lib/server/ownerStore';

export const runtime = 'nodejs';

interface CustomerFeedbackBody {
  workOrderId?: string;
  customerName?: string;
  city?: string;
  projectTitle?: string;
  rating?: number;
  wouldRecommend?: boolean;
  onTimeDelivery?: boolean;
  headline?: string;
  comment?: string;
}

export async function POST(req: Request) {
  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CustomerFeedbackBody;
    const workOrderId = body.workOrderId?.trim() || '';
    if (!workOrderId) {
      return NextResponse.json(
        { error: 'Please specify the order you are reviewing.' },
        { status: 400 }
      );
    }

    const headline = body.headline?.trim() || '';
    const comment = body.comment?.trim() || '';
    if (headline.length < 3 || comment.length < 5) {
      return NextResponse.json(
        { error: 'Please add a short headline and a few words about your experience.' },
        { status: 400 }
      );
    }

    const user = getAuthenticatedUser(req);
    const linkedOrder = getOwnerWorkOrderById(workOrderId);
    const rawRating = Math.round(Number(body.rating) || 5);
    const rating = Math.max(1, Math.min(5, rawRating)) as 1 | 2 | 3 | 4 | 5;

    const feedback = addCustomerFeedbackRecord({
      workOrderId,
      customerName:
        body.customerName?.trim() ||
        linkedOrder?.customerName ||
        user?.name ||
        'Verified Customer',
      city: body.city?.trim() || linkedOrder?.city || 'Bengaluru',
      projectTitle:
        body.projectTitle?.trim() ||
        linkedOrder?.optionTitle ||
        'Balcony Landscape Setup',
      gardenerId: linkedOrder?.assignedGardenerId || null,
      gardenerName: linkedOrder?.assignedGardenerName || 'AI Scape Crew',
      rating,
      wouldRecommend: Boolean(body.wouldRecommend ?? rating >= 4),
      onTimeDelivery: Boolean(body.onTimeDelivery ?? true),
      headline: headline.slice(0, 120),
      comment: comment.slice(0, 600),
      featured: false, // Owner reviews before featuring publicly
    });

    return NextResponse.json({ feedback }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to submit feedback right now.',
      },
      { status: 500 }
    );
  }
}
