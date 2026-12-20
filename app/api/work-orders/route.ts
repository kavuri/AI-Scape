import { NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  normalizePhoneNumber,
  validateEmailAddress,
} from '@/lib/server/auth';
import { redeemDesignPassForOrder } from '@/lib/server/customerStore';
import {
  evaluateOfferEligibility,
  recordOfferRedemption,
} from '@/lib/server/offersStore';
import { ingestCustomerWorkOrderForOwner } from '@/lib/server/ownerStore';
import { sendWhatsAppMessage } from '@/lib/server/whatsapp';
import {
  calculateSetupEstimate,
  computeTokenAmount,
} from '@/lib/pricingPolicy';
import type { CostLineItem, DispatchedWorkOrder } from '@/lib/types';

export const runtime = 'nodejs';

interface WorkOrderPayload {
  city: string;
  optionTitle: string;
  styleLabel: string;
  afterImageUrl?: string;
  beforeImageUrl?: string;
  gardenerPartner: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  siteAddress: string;
  preferredDate: string;
  preferredSlot: string;
  specialNotes?: string;
  paymentMethod: 'UPI' | 'Card' | 'NetBanking';
  currencyCode: string;
  currencySymbol: string;
  items: CostLineItem[];
  designPassId?: string | null;
  visitorId?: string | null;
  contractAccepted?: boolean;
  offerCode?: string | null;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as WorkOrderPayload;

    if (!body.customerName?.trim() || !body.customerPhone?.trim() || !body.siteAddress?.trim()) {
      return NextResponse.json(
        { error: 'Please enter your name, phone number, and installation address.' },
        { status: 400 }
      );
    }

    if (body.contractAccepted === false) {
      return NextResponse.json(
        { error: 'Please accept the contract terms and disclaimers before booking.' },
        { status: 400 }
      );
    }

    const sanitizedItems: CostLineItem[] = (Array.isArray(body.items) ? body.items : [])
      .filter((item) => item && item.quantity > 0)
      .map((item) => {
        const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
        const unit = Math.max(0, Math.round(Number(item.unitPrice) || 0));
        return {
          ...item,
          quantity: qty,
          unitPrice: unit,
          totalPrice: qty * unit,
        };
      });

    if (sanitizedItems.length === 0) {
      return NextResponse.json(
        { error: 'Please include at least one plant, planter, or setup item in the work order.' },
        { status: 400 }
      );
    }

    const currencyCode = body.currencyCode || 'INR';
    const currencySymbol = body.currencySymbol || (currencyCode === 'INR' ? '₹' : '$');

    // Authoritative server-side subtotal, marketing offer evaluation, 20% token deposit, lead days (Y), and setup duration (Z)
    const originalSubtotal = sanitizedItems.reduce((sum, r) => sum + r.totalPrice, 0);
    const authedUser = getAuthenticatedUser(req);
    const ownerKey = authedUser?.id || body.visitorId || null;

    let offerDiscountAmount = 0;
    let appliedOfferId: string | null = null;
    let appliedOfferCode: string | null = null;
    let appliedOfferTitle: string | null = null;
    let setupFeeWaived = false;
    let freePlantsBonusSummary: string | null = null;

    if (body.offerCode?.trim()) {
      const evalRes = evaluateOfferEligibility({
        context: 'order',
        offerCode: body.offerCode.trim(),
        phone: body.customerPhone.trim(),
        address: body.siteAddress.trim(),
        orderSubtotal: originalSubtotal,
        items: sanitizedItems,
        currencyCode,
      });
      if (!evalRes.eligible || !evalRes.offer) {
        return NextResponse.json(
          { error: evalRes.reason || 'That offer code is not valid for this order.' },
          { status: 400 }
        );
      }
      offerDiscountAmount = evalRes.discountAmount;
      appliedOfferId = evalRes.offer.id;
      appliedOfferCode = evalRes.offer.code;
      appliedOfferTitle = evalRes.offer.title;
      setupFeeWaived = evalRes.setupFeeWaived;
      freePlantsBonusSummary = evalRes.freePlantsBonusSummary;
    }

    const totalAmount = Math.max(0, originalSubtotal - offerDiscountAmount);
    const grossTokenAmount = computeTokenAmount(totalAmount, currencyCode);
    const setupEstimate = calculateSetupEstimate(sanitizedItems, originalSubtotal);

    const suffix = Math.floor(1000 + Math.random() * 9000);
    const orderId = `WO-${new Date().getFullYear()}-${suffix}`;

    if (appliedOfferId) {
      recordOfferRedemption({
        offerId: appliedOfferId,
        redemptionType: 'order',
        customerName: body.customerName.trim(),
        phone: body.customerPhone.trim(),
        address: body.siteAddress.trim(),
        city: body.city || 'Bengaluru, India',
        discountAmount: offerDiscountAmount,
        bonusSummary:
          [
            offerDiscountAmount > 0
              ? `${currencySymbol}${offerDiscountAmount.toLocaleString()} off`
              : '',
            setupFeeWaived ? 'Setup fee waived' : '',
            freePlantsBonusSummary || '',
          ]
            .filter(Boolean)
            .join(' · ') || appliedOfferTitle || '',
        relatedId: orderId,
      });
    }

    // Redeem refundable Design Pass credit if provided & owned by this caller
    let designPassCredit = 0;
    let redeemedPassId: string | null = null;
    if (body.designPassId && ownerKey) {
      const redeem = redeemDesignPassForOrder({
        passId: body.designPassId,
        ownerKey,
        orderId,
      });
      if (redeem.ok) {
        designPassCredit = Math.min(grossTokenAmount, redeem.creditAmount);
        redeemedPassId = redeem.pass.passId;
      }
    }

    const netTokenPaid = Math.max(0, grossTokenAmount - designPassCredit);
    const balanceOnCompletion = Math.max(0, totalAmount - grossTokenAmount);

    const customerEmail = body.customerEmail?.trim()
      ? validateEmailAddress(body.customerEmail)
      : authedUser?.email ?? null;

    const emailConfigured = Boolean(process.env.SMTP_HOST || process.env.RESEND_API_KEY);
    const smsConfigured = Boolean(
      (process.env.SMS_PROVIDER === 'twilio' && process.env.TWILIO_ACCOUNT_SID) ||
        (process.env.SMS_PROVIDER === 'msg91' && process.env.MSG91_AUTH_KEY) ||
        (process.env.SMS_PROVIDER === 'webhook' && process.env.SMS_WEBHOOK_URL)
    );

    const arrivalNote = `A gardener will reach your place with the items and set up the space as per your design in ${setupEstimate.leadDays} day${setupEstimate.leadDays === 1 ? '' : 's'} (scheduled ${body.preferredDate || 'next available slot'}). Installation will take approx. ${setupEstimate.setupLabel}.`;

    const workOrder: DispatchedWorkOrder = {
      orderId,
      status: 'Token Paid — Dispatched to Gardener',
      createdAt: new Date().toISOString(),
      city: body.city || 'Bengaluru, India',
      optionTitle: body.optionTitle || 'Custom Landscape Setup',
      styleLabel: body.styleLabel || 'Custom Scape',
      afterImageUrl: body.afterImageUrl,
      beforeImageUrl: body.beforeImageUrl,
      gardenerPartner:
        body.gardenerPartner?.trim() ||
        `AI Scape Certified Gardening Partner (${body.city || 'Local'})`,
      customerName: body.customerName.trim(),
      customerPhone: body.customerPhone.trim(),
      customerEmail,
      siteAddress: body.siteAddress.trim(),
      preferredDate: body.preferredDate || 'Next Available Day',
      preferredSlot: body.preferredSlot || 'Morning (9:00 AM – 12:00 PM)',
      specialNotes: body.specialNotes?.trim() || undefined,
      paymentMethod: body.paymentMethod || 'UPI',
      currencyCode,
      currencySymbol,
      items: sanitizedItems,
      totalAmount,
      tokenPaid: grossTokenAmount,
      designPassId: redeemedPassId,
      designPassCredit,
      netTokenPaid,
      balanceOnCompletion,
      leadDays: setupEstimate.leadDays,
      setupDays: setupEstimate.setupDays,
      setupTimeLabel: setupEstimate.setupLabel,
      contractAccepted: Boolean(body.contractAccepted ?? true),
      contractAcceptedAt: new Date().toISOString(),
      appliedOfferId,
      appliedOfferCode,
      appliedOfferTitle,
      offerDiscountAmount,
      setupFeeWaived,
      freePlantsBonusSummary,
      originalSubtotal,
    };

    // Push immediately into the Owner Operations Inbox & unread notifications
    ingestCustomerWorkOrderForOwner(workOrder, customerEmail);

    // Dispatch order confirmation via WhatsApp API (live Cloud API or sandbox log)
    const normalizedCustomerPhone =
      normalizePhoneNumber(workOrder.customerPhone) || authedUser?.phone || null;

    let whatsappNotification = null;
    let waStatus: 'sent' | 'sandbox' | 'failed' | 'skipped' = 'skipped';

    if (normalizedCustomerPhone) {
      const confirmationText = [
        `Hi ${workOrder.customerName}, your AI Scape order ${workOrder.orderId} for "${workOrder.optionTitle}" is confirmed!`,
        `Total Estimate: ${workOrder.currencySymbol}${workOrder.totalAmount.toLocaleString()}`,
        `20% Booking Token: ${workOrder.currencySymbol}${grossTokenAmount.toLocaleString()}${designPassCredit > 0 ? ` (Design Pass credit −${workOrder.currencySymbol}${designPassCredit.toLocaleString()} applied · Net paid: ${workOrder.currencySymbol}${netTokenPaid.toLocaleString()})` : ''}`,
        arrivalNote,
        `Slot: ${workOrder.preferredDate} · ${workOrder.preferredSlot}`,
        customerEmail
          ? `An itemized materials invoice will be shared to ${customerEmail} and here on WhatsApp.`
          : 'Add your email ID in your AI Scape profile to receive tax invoices.',
      ].join('\n');

      whatsappNotification = await sendWhatsAppMessage({
        accountId: authedUser?.id ?? null,
        phone: normalizedCustomerPhone,
        recipientName: workOrder.customerName,
        body: confirmationText,
        messageType: 'template',
        templateName: 'order_confirmation',
        relatedOrderId: workOrder.orderId,
        sentByRole: 'system',
      }).catch(() => null);

      waStatus =
        whatsappNotification?.status === 'sent'
          ? 'sent'
          : whatsappNotification?.status === 'sandbox'
            ? 'sandbox'
            : 'failed';
    }

    workOrder.notificationChannels = {
      whatsapp: waStatus,
      email: !customerEmail
        ? 'missing_email'
        : emailConfigured
          ? 'sent'
          : 'queued_no_smtp',
      sms: smsConfigured ? 'sent' : 'queued_no_provider',
    };

    return NextResponse.json(
      {
        workOrder,
        whatsappNotification,
        arrivalMessage: arrivalNote,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to dispatch gardening work order.',
      },
      { status: 500 }
    );
  }
}
