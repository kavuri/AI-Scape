import { NextResponse } from 'next/server';
import {
  isValidCsrfRequest,
  normalizePhoneNumber,
  requireRole,
  validateEmailAddress,
} from '@/lib/server/auth';
import { addNurseryContract } from '@/lib/server/ownerStore';
import type { NurseryCatalogItem, NurseryCategory } from '@/lib/types';

export const runtime = 'nodejs';

const VALID_CATEGORIES: NurseryCategory[] = [
  'Plants',
  'Planters & Pots',
  'Soil & Compost',
  'Fertilizers',
  'Artificial Grass',
  'Mixed Wholesaler',
];

const VALID_ITEM_CATEGORIES: NurseryCatalogItem['category'][] = [
  'plants',
  'pots',
  'potting_soil',
  'compost',
  'fertilizers',
  'artificial_grass',
];

interface CreateContractBody {
  nurseryName?: string;
  category?: NurseryCategory;
  contactPerson?: string;
  phone?: string;
  email?: string;
  city?: string;
  paymentTerms?: string;
  creditDays?: number;
  discountPercent?: number;
  minOrderValue?: number;
  deliverySlaDays?: number;
  validUntil?: string;
  notes?: string;
  catalog?: Array<{
    name?: string;
    category?: NurseryCatalogItem['category'];
    unit?: string;
    agreedUnitPrice?: number;
    availableQty?: number;
    stockStatus?: NurseryCatalogItem['stockStatus'];
  }>;
}

export async function POST(req: Request) {
  const auth = requireRole(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;

  if (!isValidCsrfRequest(req)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as CreateContractBody;
    const nurseryName = body.nurseryName?.trim() || '';
    const contactPerson = body.contactPerson?.trim() || '';
    if (nurseryName.length < 2 || contactPerson.length < 2) {
      return NextResponse.json(
        { error: 'Please provide both nursery name and contact person.' },
        { status: 400 }
      );
    }

    const phone = normalizePhoneNumber(body.phone);
    if (!phone) {
      return NextResponse.json(
        { error: 'Please provide a valid nursery phone number.' },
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

    const category: NurseryCategory =
      body.category && VALID_CATEGORIES.includes(body.category)
        ? body.category
        : 'Plants';

    const catalog: Omit<NurseryCatalogItem, 'id'>[] = (Array.isArray(body.catalog)
      ? body.catalog
      : []
    )
      .filter((item) => item && typeof item.name === 'string' && item.name.trim())
      .slice(0, 40)
      .map((item) => {
        const qty = Math.max(0, Math.round(Number(item.availableQty) || 0));
        const stockStatus: NurseryCatalogItem['stockStatus'] =
          item.stockStatus === 'in_stock' ||
          item.stockStatus === 'low_stock' ||
          item.stockStatus === 'out_of_stock'
            ? item.stockStatus
            : qty === 0
              ? 'out_of_stock'
              : qty <= 5
                ? 'low_stock'
                : 'in_stock';
        return {
          name: item.name!.trim().slice(0, 120),
          category:
            item.category && VALID_ITEM_CATEGORIES.includes(item.category)
              ? item.category
              : 'plants',
          unit: item.unit?.trim().slice(0, 24) || 'unit',
          agreedUnitPrice: Math.max(0, Math.round(Number(item.agreedUnitPrice) || 0)),
          availableQty: qty,
          stockStatus,
        };
      });

    const contract = addNurseryContract({
      nurseryName,
      category,
      contactPerson,
      phone,
      email,
      city: body.city?.trim() || 'Bengaluru',
      paymentTerms: body.paymentTerms?.trim() || 'Net 15 Days',
      creditDays: Number(body.creditDays) || 15,
      discountPercent: Number(body.discountPercent) || 0,
      minOrderValue: Number(body.minOrderValue) || 0,
      deliverySlaDays: Number(body.deliverySlaDays) || 1,
      validUntil:
        body.validUntil && /^\d{4}-\d{2}-\d{2}$/.test(body.validUntil)
          ? body.validUntil
          : '',
      notes: body.notes,
      catalog,
    });

    return NextResponse.json({ contract }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to create nursery pre-contract.',
      },
      { status: 500 }
    );
  }
}
