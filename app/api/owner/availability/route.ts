import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { getGardenerById, upsertGardenerAvailability } from '@/lib/server/ownerStore';
import type { AvailabilityStatus } from '@/lib/types';

export const runtime = 'nodejs';

interface UpdateAvailabilityBody {
  gardenerId?: string;
  dates?: string[];
  status?: AvailabilityStatus;
  shift?: 'Full Day' | 'Morning' | 'Afternoon';
  note?: string;
}

export async function PUT(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as UpdateAvailabilityBody;
    const gardenerId = typeof body.gardenerId === 'string' ? body.gardenerId.trim() : '';
    if (!gardenerId || !getGardenerById(gardenerId)) {
      return NextResponse.json(
        { error: 'Please select a valid gardener.' },
        { status: 400 }
      );
    }

    const dates = Array.isArray(body.dates)
      ? body.dates.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 31)
      : [];
    if (dates.length === 0) {
      return NextResponse.json(
        { error: 'Please provide at least one valid date (YYYY-MM-DD).' },
        { status: 400 }
      );
    }

    const status: AvailabilityStatus =
      body.status === 'available' ||
      body.status === 'booked' ||
      body.status === 'half_day' ||
      body.status === 'on_leave'
        ? body.status
        : 'available';

    const shift: 'Full Day' | 'Morning' | 'Afternoon' =
      body.shift === 'Morning' || body.shift === 'Afternoon' ? body.shift : 'Full Day';

    const entries = upsertGardenerAvailability({
      gardenerId,
      dates,
      status,
      shift,
      note: typeof body.note === 'string' ? body.note : '',
    });

    return NextResponse.json({ entries }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to update gardener calendar.',
      },
      { status: 500 }
    );
  }
}
