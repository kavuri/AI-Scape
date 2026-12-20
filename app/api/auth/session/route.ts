import { NextResponse } from 'next/server';
import {
  DEV_TEST_ACCOUNTS,
  getAuthenticatedUser,
  getAuthRuntimeConfig,
} from '@/lib/server/auth';
import type { AuthStateResponse } from '@/lib/types';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const user = getAuthenticatedUser(req);
  const config = getAuthRuntimeConfig();

  const payload: AuthStateResponse = {
    user,
    deployment: config.deployment,
    mode: config.mode,
    smsProvider: config.smsProvider,
    ...(config.mode === 'development'
      ? {
          devTestOtpHint: config.devOtp,
          testAccounts: DEV_TEST_ACCOUNTS,
        }
      : {}),
  };

  return NextResponse.json(payload);
}
