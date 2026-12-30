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
  const rawSetupDays = Number(url.searchParams.get('setupDays'));
  const rawSetupHours = Number(url.searchParams.get('setupHours'));
  const setupDays = Number.isFinite(rawSetupDays) && rawSetupDays > 0 ? rawSetupDays : undefined;
  const setupHours = Number.isFinite(rawSetupHours) && rawSetupHours > 0 ? rawSetupHours : undefined;

  const days = getBookableSlotsForCustomer({
    scale,
    leadDays,
    setupDays,
    setupHours,
    daysAhead: 7,
  });

  return NextResponse.json({
    scale,
    leadDays,
    setupDays,
    setupHours,
    days,
  });
}
