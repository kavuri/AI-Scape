import { NextResponse } from 'next/server';
import { getAuthRuntimeConfig, requireRole } from '@/lib/server/auth';
import { getGardenerWorkspaceSnapshot } from '@/lib/server/ownerStore';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = requireRole(req, ['gardener', 'owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const config = getAuthRuntimeConfig();
  const snapshot = getGardenerWorkspaceSnapshot({
    accountId: auth.user.id,
    isOwner: auth.user.role === 'owner',
    deployment: config.deployment,
    smsConfigured: config.smsProvider !== 'dev' && config.smsProvider !== 'unconfigured',
  });

  return NextResponse.json(snapshot);
}
