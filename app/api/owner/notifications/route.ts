import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { markNotificationsRead } from '@/lib/server/ownerStore';

export const runtime = 'nodejs';

export async function PATCH(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { notificationIds?: string[] };
    const ids = Array.isArray(body.notificationIds)
      ? body.notificationIds.filter((id) => typeof id === 'string')
      : undefined;
    const unreadNotifications = markNotificationsRead(ids);
    return NextResponse.json({ unreadNotifications }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to update notifications.',
      },
      { status: 500 }
    );
  }
}
