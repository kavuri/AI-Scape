import { NextResponse } from 'next/server';
import {
  isValidCsrfRequest,
  normalizePhoneNumber,
  registerGardenerAccount,
  requireRole,
  validateEmailAddress,
} from '@/lib/server/auth';
import {
  addOwnerGardener,
  validateAadhaar,
  validatePan,
} from '@/lib/server/ownerStore';
import type { GardenerPaymentTerms, ProjectScale } from '@/lib/types';

export const runtime = 'nodejs';

interface CreateGardenerBody {
  name?: string;
  phone?: string;
  email?: string;
  city?: string;
  address?: string;
  skills?: string[];
  experienceYears?: number;
  maxScale?: ProjectScale;
  aadhaar?: string;
  pan?: string;
  paymentTerms?: Partial<GardenerPaymentTerms>;
}

export async function POST(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CreateGardenerBody;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2) {
      return NextResponse.json(
        { error: 'Please enter the gardener full name.' },
        { status: 400 }
      );
    }

    const phone = normalizePhoneNumber(body.phone);
    if (!phone) {
      return NextResponse.json(
        { error: 'Please enter a valid mobile number (e.g. +919876543210).' },
        { status: 400 }
      );
    }

    const email = body.email?.trim() ? validateEmailAddress(body.email) : null;
    if (body.email?.trim() && !email) {
      return NextResponse.json(
        { error: 'Please provide a valid email address or leave it blank.' },
        { status: 400 }
      );
    }

    const aadhaar = validateAadhaar(String(body.aadhaar || ''));
    if (!aadhaar) {
      return NextResponse.json(
        { error: 'Please enter a valid 12-digit Aadhaar number.' },
        { status: 400 }
      );
    }

    const pan = validatePan(String(body.pan || ''));
    if (!pan) {
      return NextResponse.json(
        { error: 'Please enter a valid 10-character PAN (e.g. ABCDE1234F).' },
        { status: 400 }
      );
    }

    const model = body.paymentTerms?.model;
    const safeModel: GardenerPaymentTerms['model'] =
      model === 'monthly_salary' || model === 'per_project' || model === 'daily_wage'
        ? model
        : 'monthly_salary';

    const paymentTerms: GardenerPaymentTerms = {
      model: safeModel,
      ...(body.paymentTerms?.monthlySalary !== undefined
        ? { monthlySalary: Math.max(0, Math.round(Number(body.paymentTerms.monthlySalary) || 0)) }
        : {}),
      ...(body.paymentTerms?.dailyWage !== undefined
        ? { dailyWage: Math.max(0, Math.round(Number(body.paymentTerms.dailyWage) || 0)) }
        : {}),
      ...(body.paymentTerms?.commissionPercent !== undefined
        ? {
            commissionPercent: Math.max(
              0,
              Math.min(100, Number(body.paymentTerms.commissionPercent) || 0)
            ),
          }
        : {}),
      paymentCycle:
        body.paymentTerms?.paymentCycle?.trim().slice(0, 80) || '1st of every month',
      advancePolicy:
        body.paymentTerms?.advancePolicy?.trim().slice(0, 140) ||
        'Up to 25% advance for site conveyance',
      payoutMethod:
        body.paymentTerms?.payoutMethod === 'UPI' ||
        body.paymentTerms?.payoutMethod === 'Cheque'
          ? body.paymentTerms.payoutMethod
          : 'Bank Transfer',
      accountLabel: body.paymentTerms?.accountLabel?.trim().slice(0, 80) || 'Pending setup',
      notes: body.paymentTerms?.notes?.trim().slice(0, 240) || undefined,
    };

    const accountRes = registerGardenerAccount({ name, phone, email });
    if (!accountRes.ok) {
      return NextResponse.json({ error: accountRes.error }, { status: 409 });
    }

    const maxScale: ProjectScale =
      body.maxScale === 'small' || body.maxScale === 'medium' || body.maxScale === 'large'
        ? body.maxScale
        : 'medium';

    const skills = Array.isArray(body.skills)
      ? body.skills
          .map((s) => String(s).trim().slice(0, 50))
          .filter(Boolean)
          .slice(0, 10)
      : ['Balcony Setup'];

    const gardener = addOwnerGardener({
      accountId: accountRes.user.id,
      name,
      phone,
      email,
      city: typeof body.city === 'string' ? body.city : 'Bengaluru',
      address: typeof body.address === 'string' ? body.address : '',
      skills,
      experienceYears: Number(body.experienceYears) || 1,
      maxScale,
      aadhaar,
      pan,
      paymentTerms,
    });

    return NextResponse.json(
      {
        gardener,
        authAccountCreated: {
          id: accountRes.user.id,
          phone: accountRes.user.phone,
          role: accountRes.user.role,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to onboard gardener right now.',
      },
      { status: 500 }
    );
  }
}
