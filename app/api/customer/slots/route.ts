import { NextResponse } from 'next/server';
import { getBookableSlotsForCustomer } from '@/lib/server/ownerStore';
import type { ProjectScale } from '@/lib/types';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawScale = url.searchParams.get('scale');
  const scale: ProjectScale =
    rawScale === 'large' || rawScale === 'medium' ? rawScale : 'small';
  const leadDays = Number(url.searchParams.get('leadDays')) || (scale === 'large' ? 4 : scale === 'medium' ? 3 : 2);

  const days = getBookableSlotsForCustomer({
    scale,
    leadDays,
    daysAhead: 7,
  });

  return NextResponse.json({
    scale,
    leadDays,
    days,
  });
}
