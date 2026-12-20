import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { updateGardenerJobProgress } from '@/lib/server/ownerStore';
import type { GardenerJobStage, GardenerPorterVanInfo } from '@/lib/types';

export const runtime = 'nodejs';

const ALLOWED_STAGES: Array<Exclude<GardenerJobStage, 'completed'>> = [
  'assigned',
  'procurement_requested',
  'picked_up_loaded',
  'in_transit',
  'at_site',
  'awaiting_otp',
];

const ALLOWED_VEHICLES: Array<GardenerPorterVanInfo['vehicleType']> = [
  'Porter Mini Truck',
  'Tata Ace',
  '3-Wheeler Tempo',
  'SUV / Van',
];

export async function PATCH(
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
      stage?: string;
      checkedItemKeys?: string[];
      porterVan?: GardenerPorterVanInfo | null;
      handoverCareNotes?: string | null;
    };

    if (body.stage === 'completed') {
      return NextResponse.json(
        {
          error:
            'Work orders can only be marked Completed after verifying the customer completion OTP.',
        },
        { status: 400 }
      );
    }

    const stage =
      body.stage && ALLOWED_STAGES.includes(body.stage as Exclude<GardenerJobStage, 'completed'>)
        ? (body.stage as Exclude<GardenerJobStage, 'completed'>)
        : undefined;

    let porterVan: GardenerPorterVanInfo | null | undefined = undefined;
    if (body.porterVan === null) {
      porterVan = null;
    } else if (body.porterVan && typeof body.porterVan === 'object') {
      const vt = ALLOWED_VEHICLES.includes(body.porterVan.vehicleType)
        ? body.porterVan.vehicleType
        : 'Porter Mini Truck';
      porterVan = {
        vehicleType: vt,
        vehicleNumber: String(body.porterVan.vehicleNumber || ''),
        driverName: String(body.porterVan.driverName || ''),
        driverPhone: String(body.porterVan.driverPhone || ''),
        nurseryPickupLocation: String(body.porterVan.nurseryPickupLocation || ''),
        loadingNotes:
          typeof body.porterVan.loadingNotes === 'string'
            ? body.porterVan.loadingNotes
            : undefined,
        loadedAt:
          typeof body.porterVan.loadedAt === 'string'
            ? body.porterVan.loadedAt
            : new Date().toISOString(),
      };
    }

    const res = updateGardenerJobProgress({
      orderId,
      accountId: auth.user.id,
      isOwner: auth.user.role === 'owner',
      stage,
      checkedItemKeys: Array.isArray(body.checkedItemKeys) ? body.checkedItemKeys : undefined,
      porterVan,
      handoverCareNotes:
        body.handoverCareNotes !== undefined ? body.handoverCareNotes : undefined,
    });

    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    return NextResponse.json({ order: res.order });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to update job progress.' },
      { status: 500 }
    );
  }
}
