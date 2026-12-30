import crypto from 'node:crypto';
import net from 'node:net';
import { NextResponse } from 'next/server';
import type {
  AuthenticatedUser,
  DevTestAccountPreview,
  EnvironmentConditions,
  SpaceDimensions,
  UserRole,
} from '@/lib/types';

export const SESSION_COOKIE_NAME = 'ai_scape_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
const OTP_MAX_ATTEMPTS = 5;

const E164_PHONE_REGEX = /^\+[1-9]\d{7,14}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Read SESSION_SECRET from env with an in-memory ephemeral fallback (never hardcoded)
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET || EPHEMERAL_SESSION_SECRET;
}

export type SmsProviderType =
  | 'dev'
  | 'twilio'
  | 'msg91'
  | 'webhook'
  | 'unconfigured';

export type DeploymentStage = 'dev' | 'uat' | 'prod';

export interface AuthRuntimeConfig {
  deployment: DeploymentStage;
  mode: 'development' | 'production';
  smsProvider: SmsProviderType;
  devOtp: string;
}

function detectLiveSmsProvider(): Exclude<SmsProviderType, 'dev' | 'unconfigured'> | null {
  const configured = (process.env.SMS_PROVIDER || '').trim().toLowerCase();
  if (
    configured === 'twilio' &&
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    return 'twilio';
  }
  if (
    configured === 'msg91' &&
    process.env.MSG91_AUTH_KEY &&
    process.env.MSG91_TEMPLATE_ID
  ) {
    return 'msg91';
  }
  if (configured === 'webhook' && process.env.SMS_WEBHOOK_URL) {
    return 'webhook';
  }
  return null;
}

export function getAuthRuntimeConfig(): AuthRuntimeConfig {
  const rawDeploy = (process.env.DEPLOYMENT || 'dev').trim().toLowerCase();
  const deployment: DeploymentStage =
    rawDeploy === 'prod' || rawDeploy === 'production'
      ? 'prod'
      : rawDeploy === 'uat'
        ? 'uat'
        : 'dev';

  const liveProvider = detectLiveSmsProvider();

  // Prod deployment strictly requires a real SMS provider and disables dummy OTP
  if (deployment === 'prod') {
    return {
      deployment: 'prod',
      mode: 'production',
      smsProvider: liveProvider || 'unconfigured',
      devOtp: '',
    };
  }

  // If a real SMS provider is fully configured in UAT, use live SMS
  if (liveProvider && deployment === 'uat') {
    return {
      deployment: 'uat',
      mode: 'production',
      smsProvider: liveProvider,
      devOtp: '',
    };
  }

  // Dev / UAT (without live SMS creds): 3 dummy phone users + shared test OTP
  const rawDevOtp = (process.env.DEV_TEST_OTP || '123456').trim();
  const devOtp = /^\d{6}$/.test(rawDevOtp) ? rawDevOtp : '123456';
  return {
    deployment,
    mode: 'development',
    smsProvider: 'dev',
    devOtp,
  };
}

export const DEV_TEST_ACCOUNTS: DevTestAccountPreview[] = [
  {
    role: 'owner',
    label: 'Owner',
    name: 'Arjun Nair',
    phone: '+919000000001',
    description: 'Company owner account with studio oversight and WhatsApp hub access.',
  },
  {
    role: 'gardener',
    label: 'Gardener',
    name: 'Ravi Kumar',
    phone: '+919000000002',
    description: 'Field gardener account for assigned work orders and site updates.',
  },
  {
    role: 'customer',
    label: 'Customer',
    name: 'Priya Sharma',
    phone: '+919000000003',
    description: 'Homeowner account with design studio, bookings, and invoice email prompt.',
  },
  {
    role: 'tech',
    label: 'Tech User',
    name: 'Vikram Rao',
    phone: '+919000000004',
    description: 'Technology admin account for polite nursery catalog scraping and availability DB.',
  },
];

interface StoredOtpChallenge {
  phone: string;
  otpHash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

interface ServerAuthMemoryState {
  usersByPhone: Map<string, AuthenticatedUser>;
  usersById: Map<string, AuthenticatedUser>;
  otpChallenges: Map<string, StoredOtpChallenge>;
  seedInitialized: boolean;
}

const globalForAuth = globalThis as unknown as {
  __aiScapeAuthState?: ServerAuthMemoryState;
};

function getAuthState(): ServerAuthMemoryState {
  if (!globalForAuth.__aiScapeAuthState) {
    globalForAuth.__aiScapeAuthState = {
      usersByPhone: new Map(),
      usersById: new Map(),
      otpChallenges: new Map(),
      seedInitialized: false,
    };
  }
  const state = globalForAuth.__aiScapeAuthState;
  if (!state.seedInitialized) {
    const now = new Date().toISOString();
    const seeds: AuthenticatedUser[] = [
      {
        id: 'acct_owner_01',
        phone: '+919000000001',
        role: 'owner',
        name: 'Arjun Nair',
        email: 'owner@aiscape.example',
        emailVerified: true,
        whatsappOptIn: true,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      },
      {
        id: 'acct_gardener_01',
        phone: '+919000000002',
        role: 'gardener',
        name: 'Ravi Kumar',
        email: 'ravi.gardener@aiscape.example',
        emailVerified: true,
        whatsappOptIn: true,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      },
      {
        id: 'acct_customer_01',
        phone: '+919000000003',
        role: 'customer',
        name: 'Priya Sharma',
        email: null, // Intentionally blank to trigger the invoice email nudge
        emailVerified: false,
        whatsappOptIn: true,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      },
      {
        id: 'acct_tech_01',
        phone: '+919000000004',
        role: 'tech',
        name: 'Vikram Rao',
        email: 'tech@aiscape.example',
        emailVerified: true,
        whatsappOptIn: false,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      },
    ];
    for (const user of seeds) {
      state.usersByPhone.set(user.phone, user);
      state.usersById.set(user.id, user);
    }
    state.seedInitialized = true;
  }
  return state;
}

export function normalizePhoneNumber(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return null;

  let candidate = cleaned;
  if (/^\d{10}$/.test(cleaned)) {
    // Default 10-digit numbers to India (+91) matching AI Scape's primary market
    candidate = `+91${cleaned}`;
  } else if (/^0\d{10}$/.test(cleaned)) {
    candidate = `+91${cleaned.slice(1)}`;
  } else if (/^[1-9]\d{9,14}$/.test(cleaned)) {
    candidate = `+${cleaned}`;
  }

  if (!E164_PHONE_REGEX.test(candidate)) {
    return null;
  }
  return candidate;
}

export function validateEmailAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 160 || !EMAIL_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function hashOtp(otp: string, salt: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`${salt}:${otp}`)
    .digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isBlockedPrivateHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }

  if (net.isIPv6(lower)) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
  }

  return false;
}

async function sendSmsViaProvider(
  provider: Exclude<SmsProviderType, 'dev' | 'unconfigured'>,
  phone: string,
  otp: string
): Promise<void> {
  const messageBody = `Your AI Scape login code is ${otp}. Valid for 5 minutes. Do not share this code with anyone.`;

  if (provider === 'twilio') {
    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const token = process.env.TWILIO_AUTH_TOKEN!;
    const from = process.env.TWILIO_FROM_NUMBER!;
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
    const body = new URLSearchParams({
      To: phone,
      From: from,
      Body: messageBody,
    });
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`SMS delivery failed via Twilio (${res.status}). ${errText.slice(0, 120)}`);
    }
    return;
  }

  if (provider === 'msg91') {
    const authKey = process.env.MSG91_AUTH_KEY!;
    const templateId = process.env.MSG91_TEMPLATE_ID!;
    const mobile = phone.replace(/^\+/, '');
    const res = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        template_id: templateId,
        mobile,
        otp,
      }),
    });
    if (!res.ok) {
      throw new Error(`SMS delivery failed via MSG91 (${res.status}).`);
    }
    return;
  }

  if (provider === 'webhook') {
    const webhookUrl = process.env.SMS_WEBHOOK_URL!;
    const parsed = new URL(webhookUrl);
    if (parsed.protocol !== 'https:' || isBlockedPrivateHost(parsed.hostname)) {
      throw new Error('SMS_WEBHOOK_URL must use a public HTTPS endpoint.');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (process.env.SMS_WEBHOOK_TOKEN) {
      headers.Authorization = `Bearer ${process.env.SMS_WEBHOOK_TOKEN}`;
    }
    const res = await fetch(parsed.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        phone,
        otp,
        message: messageBody,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      }),
    });
    if (!res.ok) {
      throw new Error(`SMS webhook delivery failed (${res.status}).`);
    }
  }
}

export async function issueOtpChallenge(phone: string): Promise<{
  ok: true;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  mode: 'development' | 'production';
  smsProvider: SmsProviderType;
  devTestOtpHint?: string;
} | {
  ok: false;
  status: number;
  error: string;
}> {
  const config = getAuthRuntimeConfig();
  if (config.mode === 'production' && config.smsProvider === 'unconfigured') {
    return {
      ok: false,
      status: 503,
      error:
        'Production SMS OTP service is not configured yet. Set SMS_PROVIDER and provider credentials in environment settings.',
    };
  }

  const state = getAuthState();
  const now = Date.now();
  const existing = state.otpChallenges.get(phone);
  if (existing && now - existing.sentAt < OTP_RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil(
      (OTP_RESEND_COOLDOWN_MS - (now - existing.sentAt)) / 1000
    );
    return {
      ok: false,
      status: 429,
      error: `Please wait ${waitSeconds}s before requesting another OTP.`,
    };
  }

  const otp =
    config.mode === 'development'
      ? config.devOtp
      : String(crypto.randomInt(100000, 1000000));

  if (config.mode === 'production' && config.smsProvider !== 'dev' && config.smsProvider !== 'unconfigured') {
    try {
      await sendSmsViaProvider(config.smsProvider, phone, otp);
    } catch (err) {
      return {
        ok: false,
        status: 502,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to deliver SMS verification code.',
      };
    }
  }

  const salt = crypto.randomBytes(16).toString('hex');
  state.otpChallenges.set(phone, {
    phone,
    otpHash: hashOtp(otp, salt),
    salt,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    sentAt: now,
  });

  return {
    ok: true,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    resendAfterSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    mode: config.mode,
    smsProvider: config.smsProvider,
    ...(config.mode === 'development' ? { devTestOtpHint: config.devOtp } : {}),
  };
}

export function verifyOtpChallenge(
  phone: string,
  otpInput: string
): {
  ok: true;
  user: AuthenticatedUser;
  isNewUser: boolean;
} | {
  ok: false;
  status: number;
  error: string;
} {
  const cleanedOtp = otpInput.trim();
  if (!/^\d{6}$/.test(cleanedOtp)) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter the 6-digit verification code.',
    };
  }

  const state = getAuthState();
  const challenge = state.otpChallenges.get(phone);
  const now = Date.now();

  if (!challenge || now > challenge.expiresAt) {
    state.otpChallenges.delete(phone);
    return {
      ok: false,
      status: 400,
      error: 'This OTP has expired or was not requested. Please request a new code.',
    };
  }

  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    state.otpChallenges.delete(phone);
    return {
      ok: false,
      status: 429,
      error: 'Too many invalid attempts. Please request a new OTP.',
    };
  }

  const expectedHash = challenge.otpHash;
  const actualHash = hashOtp(cleanedOtp, challenge.salt);
  if (!safeHexEqual(actualHash, expectedHash)) {
    challenge.attempts += 1;
    state.otpChallenges.set(phone, challenge);
    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - challenge.attempts);
    return {
      ok: false,
      status: 401,
      error:
        remaining > 0
          ? `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Too many invalid attempts. Please request a new OTP.',
    };
  }

  // Single-use OTP: invalidate immediately on success
  state.otpChallenges.delete(phone);

  const existingUser = state.usersByPhone.get(phone);
  const isoNow = new Date().toISOString();

  if (existingUser) {
    const updated: AuthenticatedUser = {
      ...existingUser,
      lastLoginAt: isoNow,
      updatedAt: isoNow,
    };
    state.usersByPhone.set(phone, updated);
    state.usersById.set(updated.id, updated);
    return { ok: true, user: updated, isNewUser: false };
  }

  // Any newly verified phone number strictly receives the 'customer' role (never self-assigned owner/gardener)
  const newId = `acct_${crypto.createHash('sha256').update(phone).digest('hex').slice(0, 16)}`;
  const newUser: AuthenticatedUser = {
    id: newId,
    phone,
    role: 'customer',
    name: `Customer ${phone.slice(-4)}`,
    email: null,
    emailVerified: false,
    whatsappOptIn: true,
    createdAt: isoNow,
    updatedAt: isoNow,
    lastLoginAt: isoNow,
  };
  state.usersByPhone.set(phone, newUser);
  state.usersById.set(newUser.id, newUser);
  return { ok: true, user: newUser, isNewUser: true };
}

export function getUserById(userId: string): AuthenticatedUser | null {
  return getAuthState().usersById.get(userId) ?? null;
}

const ALLOWED_ENV_LIGHT_CONDITIONS = new Set([
  'low-light',
  'medium indirect light',
  'morning sun',
  'outdoor full sun',
]);
const ALLOWED_ENV_WATER = new Set(['any', 'low', 'moderate', 'high']);
const ALLOWED_ENV_HUMIDITY = new Set(['any', 'low', 'medium', 'high']);
const ALLOWED_ENV_DIFFICULTY = new Set([
  'any',
  'beginner',
  'intermediate',
  'expert',
]);

export function sanitizeEnvironmentConditions(
  raw: unknown
): EnvironmentConditions | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const lightRaw =
    typeof obj.lightCondition === 'string'
      ? obj.lightCondition.trim()
      : 'medium indirect light';
  const lightCondition = ALLOWED_ENV_LIGHT_CONDITIONS.has(lightRaw)
    ? lightRaw
    : 'medium indirect light';
  const waterRaw =
    typeof obj.waterFrequency === 'string' ? obj.waterFrequency : 'any';
  const humidityRaw =
    typeof obj.humidityNeed === 'string' ? obj.humidityNeed : 'any';
  const difficultyRaw =
    typeof obj.difficulty === 'string' ? obj.difficulty : 'any';

  if (
    !ALLOWED_ENV_WATER.has(waterRaw) ||
    !ALLOWED_ENV_HUMIDITY.has(humidityRaw) ||
    !ALLOWED_ENV_DIFFICULTY.has(difficultyRaw) ||
    typeof obj.petSafeOnly !== 'boolean'
  ) {
    return null;
  }

  return {
    lightCondition,
    waterFrequency: waterRaw as EnvironmentConditions['waterFrequency'],
    humidityNeed: humidityRaw as EnvironmentConditions['humidityNeed'],
    difficulty: difficultyRaw as EnvironmentConditions['difficulty'],
    petSafeOnly: obj.petSafeOnly,
  };
}

export function updateUserProfileRecord(
  userId: string,
  patch: {
    name?: string;
    email?: string | null;
    whatsappOptIn?: boolean;
    environmentConditions?: EnvironmentConditions;
    spaceDimensions?: SpaceDimensions | null;
  }
): AuthenticatedUser | null {
  const state = getAuthState();
  const existing = state.usersById.get(userId);
  if (!existing) return null;

  const updated: AuthenticatedUser = {
    ...existing,
    ...(typeof patch.name === 'string' && patch.name.trim()
      ? { name: patch.name.trim().slice(0, 120) }
      : {}),
    ...(patch.email !== undefined
      ? {
          email: patch.email,
          emailVerified: Boolean(patch.email && existing.email === patch.email ? existing.emailVerified : false),
        }
      : {}),
    ...(typeof patch.whatsappOptIn === 'boolean'
      ? { whatsappOptIn: patch.whatsappOptIn }
      : {}),
    ...(patch.environmentConditions
      ? { environmentConditions: patch.environmentConditions }
      : {}),
    ...(patch.spaceDimensions !== undefined
      ? { spaceDimensions: patch.spaceDimensions }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  state.usersByPhone.set(updated.phone, updated);
  state.usersById.set(updated.id, updated);
  return updated;
}

export function registerGardenerAccount(params: {
  name: string;
  phone: string;
  email?: string | null;
}): { ok: true; user: AuthenticatedUser } | { ok: false; error: string } {
  const state = getAuthState();
  const existing = state.usersByPhone.get(params.phone);
  if (existing) {
    if (existing.role === 'owner') {
      return {
        ok: false,
        error: 'This phone number is already registered to an Owner account.',
      };
    }
    // Upgrade or sync existing gardener/customer phone strictly by Owner action
    const updated: AuthenticatedUser = {
      ...existing,
      role: 'gardener',
      name: params.name.trim().slice(0, 120) || existing.name,
      email: params.email !== undefined ? params.email : existing.email,
      updatedAt: new Date().toISOString(),
    };
    state.usersByPhone.set(updated.phone, updated);
    state.usersById.set(updated.id, updated);
    return { ok: true, user: updated };
  }

  const now = new Date().toISOString();
  const accountId = `acct_grd_${crypto.createHash('sha256').update(params.phone).digest('hex').slice(0, 12)}`;
  const user: AuthenticatedUser = {
    id: accountId,
    phone: params.phone,
    role: 'gardener',
    name: params.name.trim().slice(0, 120),
    email: params.email ?? null,
    emailVerified: false,
    whatsappOptIn: true,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  };
  state.usersByPhone.set(user.phone, user);
  state.usersById.set(user.id, user);
  return { ok: true, user };
}

export function listAllUsers(): AuthenticatedUser[] {
  return Array.from(getAuthState().usersById.values());
}

interface SessionTokenPayload {
  sub: string;
  role: UserRole;
  phone: string;
  iat: number;
  exp: number;
}

export function createSignedSessionToken(user: AuthenticatedUser): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionTokenPayload = {
    sub: user.id,
    role: user.role,
    phone: user.phone,
    iat: nowSec,
    exp: nowSec + SESSION_MAX_AGE_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySignedSessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  if (!safeHexEqual(signature, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SessionTokenPayload;
    if (
      !parsed ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.phone !== 'string' ||
      (parsed.role !== 'owner' &&
        parsed.role !== 'gardener' &&
        parsed.role !== 'customer' &&
        parsed.role !== 'tech') ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function getAuthenticatedUser(req: Request): AuthenticatedUser | null {
  const cookies = parseCookieHeader(req.headers.get('cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const verified = verifySignedSessionToken(token);
  if (!verified) return null;

  const stored = getUserById(verified.sub);
  if (stored) return stored;

  // Recover minimal profile from signed token if server restarted in-memory
  // Note: preserves verified role & phone without trusting any client input
  const isoNow = new Date().toISOString();
  const recovered: AuthenticatedUser = {
    id: verified.sub,
    phone: verified.phone,
    role: verified.role,
    name:
      verified.role === 'owner'
        ? 'Arjun Nair'
        : verified.role === 'gardener'
          ? 'Ravi Kumar'
          : verified.role === 'tech'
            ? 'Vikram Rao'
            : `Customer ${verified.phone.slice(-4)}`,
    email:
      verified.role === 'owner'
        ? 'owner@aiscape.example'
        : verified.role === 'gardener'
          ? 'ravi.gardener@aiscape.example'
          : verified.role === 'tech'
            ? 'tech@aiscape.example'
            : null,
    emailVerified: verified.role !== 'customer',
    whatsappOptIn: true,
    createdAt: isoNow,
    updatedAt: isoNow,
    lastLoginAt: isoNow,
  };
  const state = getAuthState();
  state.usersByPhone.set(recovered.phone, recovered);
  state.usersById.set(recovered.id, recovered);
  return recovered;
}

export function isValidCsrfRequest(req: Request): boolean {
  if (req.headers.get('x-requested-with') === 'ai-scape-client') {
    return true;
  }
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function attachSessionCookie(res: NextResponse, user: AuthenticatedUser): void {
  const token = createSignedSessionToken(user);
  res.headers.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: NextResponse): void {
  res.headers.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function requireAuth(req: Request): {
  user: AuthenticatedUser;
} | {
  errorResponse: NextResponse;
} {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Please sign in with your phone number to continue.' },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export function requireRole(
  req: Request,
  allowedRoles: UserRole[]
): {
  user: AuthenticatedUser;
} | {
  errorResponse: NextResponse;
} {
  const authResult = requireAuth(req);
  if ('errorResponse' in authResult) return authResult;
  if (!allowedRoles.includes(authResult.user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: 'You do not have permission to perform this action.' },
        { status: 403 }
      ),
    };
  }
  return authResult;
}
