import crypto from 'node:crypto';
import { getAuthRuntimeConfig } from '@/lib/server/auth';

interface CompletionOtpChallenge {
  orderId: string;
  customerPhone: string;
  salt: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
  cooldownUntil: number;
  sentAt: string;
}

const MAX_ATTEMPTS = 5;
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const RESEND_COOLDOWN_MS = 15 * 1000; // 15 seconds

const globalForGardenerOtp = globalThis as unknown as {
  __aiScapeGardenerCompletionOtps?: Map<string, CompletionOtpChallenge>;
};

function getOtpStore(): Map<string, CompletionOtpChallenge> {
  if (!globalForGardenerOtp.__aiScapeGardenerCompletionOtps) {
    globalForGardenerOtp.__aiScapeGardenerCompletionOtps = new Map();
  }
  return globalForGardenerOtp.__aiScapeGardenerCompletionOtps;
}

function hashOtp(otp: string, salt: string): string {
  return crypto.scryptSync(otp, salt, 32).toString('hex');
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function issueCompletionOtp(params: {
  orderId: string;
  customerPhone: string;
}):
  | {
      ok: true;
      otpForDelivery: string;
      expiresInSeconds: number;
      sentAt: string;
      sandboxOtpHint?: string;
    }
  | {
      ok: false;
      error: string;
      status: number;
    } {
  const store = getOtpStore();
  const now = Date.now();
  const existing = store.get(params.orderId);

  if (existing && existing.cooldownUntil > now) {
    const waitSec = Math.ceil((existing.cooldownUntil - now) / 1000);
    return {
      ok: false,
      error: `Please wait ${waitSec}s before resending the completion OTP.`,
      status: 429,
    };
  }

  const config = getAuthRuntimeConfig();
  if (config.deployment === 'prod' && config.smsProvider === 'unconfigured') {
    return {
      ok: false,
      error: 'SMS/OTP provider is not configured for production deployment.',
      status: 503,
    };
  }

  const otp = generateSixDigitOtp();
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(otp, salt);
  const sentAt = new Date(now).toISOString();

  store.set(params.orderId, {
    orderId: params.orderId,
    customerPhone: params.customerPhone,
    salt,
    otpHash,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    cooldownUntil: now + RESEND_COOLDOWN_MS,
    sentAt,
  });

  // Never expose OTP in production responses; show sandbox hint only in dev/uat without live SMS
  const allowHint =
    config.deployment === 'dev' ||
    (config.deployment === 'uat' && config.smsProvider === 'dev');

  return {
    ok: true,
    otpForDelivery: otp,
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    sentAt,
    ...(allowHint ? { sandboxOtpHint: otp } : {}),
  };
}

export function verifyCompletionOtp(params: {
  orderId: string;
  otp: string;
}):
  | { ok: true; verifiedAt: string }
  | { ok: false; error: string; status: number } {
  const store = getOtpStore();
  const challenge = store.get(params.orderId);

  if (!challenge) {
    return {
      ok: false,
      error: 'No completion OTP has been sent yet. Send an OTP to the customer first.',
      status: 400,
    };
  }

  const now = Date.now();
  if (challenge.expiresAt < now) {
    store.delete(params.orderId);
    return {
      ok: false,
      error: 'This completion OTP has expired. Please send a fresh OTP to the customer.',
      status: 400,
    };
  }

  if (challenge.attempts >= MAX_ATTEMPTS) {
    store.delete(params.orderId);
    return {
      ok: false,
      error: 'Too many invalid OTP attempts. Please resend a new OTP to the customer.',
      status: 429,
    };
  }

  const cleanOtp = params.otp.replace(/\D/g, '').trim();
  if (cleanOtp.length !== 6) {
    return {
      ok: false,
      error: 'Please enter the 6-digit OTP shared by the customer.',
      status: 400,
    };
  }

  const candidateHash = hashOtp(cleanOtp, challenge.salt);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(challenge.otpHash, 'hex');

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    challenge.attempts += 1;
    store.set(params.orderId, challenge);
    const left = Math.max(0, MAX_ATTEMPTS - challenge.attempts);
    return {
      ok: false,
      error:
        left > 0
          ? `Incorrect OTP. ${left} attempt${left === 1 ? '' : 's'} remaining. Work cannot be marked completed.`
          : 'Too many wrong attempts. Please resend a fresh OTP to the customer.',
      status: 401,
    };
  }

  store.delete(params.orderId);
  return { ok: true, verifiedAt: new Date(now).toISOString() };
}
