import { NextResponse } from 'next/server';
import { isValidCsrfRequest, requireRole } from '@/lib/server/auth';
import { getGardenerById, updateOwnerGardener } from '@/lib/server/ownerStore';
import type { GardenerPaymentTerms, ProjectScale } from '@/lib/types';

export const runtime = 'nodejs';

interface PatchGardenerBody {
  status?: 'active' | 'inactive';
  maxScale?: ProjectScale;
  skills?: string[];
  paymentTerms?: Partial<GardenerPaymentTerms>;
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const { id } = await context.params;
  const existing = getGardenerById(id);
  if (!existing) {
    return NextResponse.json({ error: 'Gardener not found.' }, { status: 404 });
  }

  try {
    const body = (await req.json()) as PatchGardenerBody;
    const status =
      body.status === 'active' || body.status === 'inactive' ? body.status : undefined;
    const maxScale =
      body.maxScale === 'small' || body.maxScale === 'medium' || body.maxScale === 'large'
        ? body.maxScale
        : undefined;
    const skills = Array.isArray(body.skills)
      ? body.skills.map((s) => String(s).trim().slice(0, 50)).filter(Boolean).slice(0, 10)
      : undefined;

    let mergedTerms: GardenerPaymentTerms | undefined;
    if (body.paymentTerms) {
      const model = body.paymentTerms.model;
      const safeModel: GardenerPaymentTerms['model'] =
        model === 'monthly_salary' || model === 'per_project' || model === 'daily_wage'
          ? model
          : existing.paymentTerms.model;

      mergedTerms = {
        ...existing.paymentTerms,
        model: safeModel,
        ...(body.paymentTerms.monthlySalary !== undefined
          ? { monthlySalary: Math.max(0, Math.round(Number(body.paymentTerms.monthlySalary) || 0)) }
          : {}),
        ...(body.paymentTerms.dailyWage !== undefined
          ? { dailyWage: Math.max(0, Math.round(Number(body.paymentTerms.dailyWage) || 0)) }
          : {}),
        ...(body.paymentTerms.commissionPercent !== undefined
          ? {
              commissionPercent: Math.max(
                0,
                Math.min(100, Number(body.paymentTerms.commissionPercent) || 0)
              ),
            }
          : {}),
        ...(body.paymentTerms.paymentCycle !== undefined
          ? { paymentCycle: body.paymentTerms.paymentCycle.trim().slice(0, 80) }
          : {}),
        ...(body.paymentTerms.advancePolicy !== undefined
          ? { advancePolicy: body.paymentTerms.advancePolicy.trim().slice(0, 140) }
          : {}),
        ...(body.paymentTerms.payoutMethod === 'Bank Transfer' ||
        body.paymentTerms.payoutMethod === 'UPI' ||
        body.paymentTerms.payoutMethod === 'Cheque'
          ? { payoutMethod: body.paymentTerms.payoutMethod }
          : {}),
        ...(body.paymentTerms.accountLabel !== undefined
          ? { accountLabel: body.paymentTerms.accountLabel.trim().slice(0, 80) }
          : {}),
        ...(body.paymentTerms.notes !== undefined
          ? { notes: body.paymentTerms.notes.trim().slice(0, 240) }
          : {}),
      };
    }

    const updated = updateOwnerGardener(id, {
      status,
      maxScale,
      skills,
      paymentTerms: mergedTerms,
    });

    return NextResponse.json({ gardener: updated }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Unable to update gardener profile.',
      },
      { status: 500 }
    );
  }
}
