import crypto from 'node:crypto';
import {
  MIN_COMPLETION_PHOTOS,
  type AvailabilityStatus,
  type CustomerFeedback,
  type DispatchedWorkOrder,
  type GardenerAvailabilityEntry,
  type GardenerCompletionProof,
  type GardenerJobStage,
  type GardenerPaymentTerms,
  type GardenerPorterVanInfo,
  type GardenerSpecialItemRequest,
  type GardenerWorkspaceResponse,
  type JobCallSheet,
  type MaterialInvoiceCategory,
  type MaterialsInvoice,
  type MaterialsInvoiceItem,
  type NurseryCatalogItem,
  type NurseryCategory,
  type NurseryContract,
  type OwnerFeedbackStats,
  type OwnerGardener,
  type OwnerNotification,
  type OwnerOverviewResponse,
  type OwnerSalesMetrics,
  type OwnerWorkOrder,
  type ProcurementLineItem,
  type ProcurementOrder,
  type ProjectScale,
} from '@/lib/types';
import {
  getOfferStatsForOwner,
  listAllOffersForOwner,
  listOfferRedemptionsForOwner,
} from '@/lib/server/offersStore';

export function maskAadhaar(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 12) return 'XXXX-XXXX-XXXX';
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

export function maskPan(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 10) return 'XXXXX****X';
  return `${clean.slice(0, 5)}****${clean.slice(-1)}`;
}

export function validateAadhaar(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  return /^\d{12}$/.test(digits) ? digits : null;
}

export function validatePan(raw: string): string | null {
  const clean = raw.trim().toUpperCase().replace(/\s+/g, '');
  return /^[A-Z]{5}\d{4}[A-Z]$/.test(clean) ? clean : null;
}

function isoDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

interface OwnerServerState {
  gardeners: OwnerGardener[];
  availability: GardenerAvailabilityEntry[];
  contracts: NurseryContract[];
  workOrders: OwnerWorkOrder[];
  procurements: ProcurementOrder[];
  invoices: MaterialsInvoice[];
  feedback: CustomerFeedback[];
  notifications: OwnerNotification[];
  seeded: boolean;
}

const globalForOwner = globalThis as unknown as {
  __aiScapeOwnerState?: OwnerServerState;
};

function createInitialSeedState(): OwnerServerState {
  const now = new Date().toISOString();
  const today = isoDateOffset(0);
  const dPlus1 = isoDateOffset(1);
  const dPlus2 = isoDateOffset(2);
  const dPlus3 = isoDateOffset(3);
  const dPlus4 = isoDateOffset(4);
  const dPlus5 = isoDateOffset(5);
  const dMinus4 = isoDateOffset(-4);
  const dMinus9 = isoDateOffset(-9);
  const dMinus15 = isoDateOffset(-15);

  const gardeners: OwnerGardener[] = [
    {
      id: 'grd_ravi_01',
      accountId: 'acct_gardener_01',
      name: 'Ravi Kumar',
      phone: '+919000000002',
      email: 'ravi.gardener@aiscape.example',
      city: 'Bengaluru',
      address: '14th Cross, Indiranagar, Bengaluru',
      skills: ['Balcony Setup', 'Drip Irrigation', 'Vertical Wall', 'Repotting'],
      experienceYears: 7,
      maxScale: 'large',
      aadhaarMasked: 'XXXX-XXXX-4821',
      panMasked: 'BKJPR****K',
      kycVerified: true,
      status: 'active',
      rating: 4.9,
      completedJobs: 42,
      paymentTerms: {
        model: 'monthly_salary',
        monthlySalary: 28000,
        commissionPercent: 5,
        paymentCycle: '1st of every month',
        advancePolicy: 'Up to 30% travel/material advance per site',
        payoutMethod: 'Bank Transfer',
        accountLabel: 'HDFC •••• 7742',
        notes: 'Senior lead gardener for medium and large installations.',
      },
      joinedAt: dMinus15,
      updatedAt: now,
    },
    {
      id: 'grd_meena_02',
      accountId: 'acct_grd_meena_02',
      name: 'Meena Devi',
      phone: '+919000000012',
      email: 'meena.gardener@aiscape.example',
      city: 'Bengaluru',
      address: '4th Block, Koramangala, Bengaluru',
      skills: ['Indoor Plants', 'Terracotta Styling', 'Balcony Setup'],
      experienceYears: 4,
      maxScale: 'medium',
      aadhaarMasked: 'XXXX-XXXX-9104',
      panMasked: 'CDMPM****N',
      kycVerified: true,
      status: 'active',
      rating: 4.7,
      completedJobs: 24,
      paymentTerms: {
        model: 'per_project',
        commissionPercent: 18,
        paymentCycle: 'Within 48h of sign-off',
        advancePolicy: '20% mobilization advance',
        payoutMethod: 'UPI',
        accountLabel: 'meena.upi@okaxis',
        notes: 'Specializes in compact apartments and ceramic planter curation.',
      },
      joinedAt: dMinus15,
      updatedAt: now,
    },
    {
      id: 'grd_suresh_03',
      accountId: 'acct_grd_suresh_03',
      name: 'Suresh Gowda',
      phone: '+919000000013',
      email: null,
      city: 'Bengaluru',
      address: 'JP Nagar 6th Phase, Bengaluru',
      skills: ['Artificial Grass', 'Courtyard Hardscape', 'Soil & Composting'],
      experienceYears: 9,
      maxScale: 'large',
      aadhaarMasked: 'XXXX-XXXX-3359',
      panMasked: 'AETPG****B',
      kycVerified: true,
      status: 'active',
      rating: 4.8,
      completedJobs: 36,
      paymentTerms: {
        model: 'daily_wage',
        dailyWage: 1200,
        paymentCycle: 'Every Saturday',
        advancePolicy: 'Same-day conveyance reimbursement',
        payoutMethod: 'UPI',
        accountLabel: 'suresh.g@ybl',
        notes: 'Go-to specialist for artificial turf and heavy terrace planters.',
      },
      joinedAt: dMinus15,
      updatedAt: now,
    },
  ];

  const availability: GardenerAvailabilityEntry[] = [];
  for (let offset = -1; offset <= 10; offset++) {
    const dt = isoDateOffset(offset);
    availability.push({
      id: `av_grd_ravi_01_${dt}`,
      gardenerId: 'grd_ravi_01',
      date: dt,
      status: offset === 2 ? 'booked' : offset === 5 ? 'on_leave' : 'available',
      shift: 'Full Day',
      orderId: offset === 2 ? 'WO-2026-2041' : undefined,
      note: offset === 5 ? 'Personal leave' : offset === 2 ? 'Indiranagar balcony install' : '',
      updatedAt: now,
    });
    availability.push({
      id: `av_grd_meena_02_${dt}`,
      gardenerId: 'grd_meena_02',
      date: dt,
      status: offset === 1 ? 'half_day' : 'available',
      shift: offset === 1 ? 'Morning' : 'Full Day',
      note: offset === 1 ? 'Morning slot only' : '',
      updatedAt: now,
    });
    availability.push({
      id: `av_grd_suresh_03_${dt}`,
      gardenerId: 'grd_suresh_03',
      date: dt,
      status: offset === 0 ? 'booked' : offset === 3 ? 'available' : 'available',
      shift: 'Full Day',
      orderId: offset === 0 ? 'WO-2026-2038' : undefined,
      note: offset === 0 ? 'HSR courtyard turf installation' : '',
      updatedAt: now,
    });
  }

  const contracts: NurseryContract[] = [
    {
      id: 'con_lalbagh_01',
      nurseryName: 'Lalbagh Green Wholesale Nursery',
      category: 'Plants',
      contactPerson: 'Prakash Rao',
      phone: '+919845001101',
      email: 'orders@lalbaghgreen.example',
      city: 'Bengaluru',
      paymentTerms: 'Net 15 Days',
      creditDays: 15,
      discountPercent: 12,
      minOrderValue: 4000,
      deliverySlaDays: 1,
      validUntil: isoDateOffset(180),
      status: 'active',
      notes: 'Primary supplier for tropical foliage, palms, and trailing creepers.',
      catalog: [
        { id: 'cat_1', name: 'Areca Palm (4 ft)', category: 'plants', unit: 'pot', agreedUnitPrice: 480, availableQty: 3, stockStatus: 'low_stock' },
        { id: 'cat_2', name: 'Monstera Deliciosa', category: 'plants', unit: 'pot', agreedUnitPrice: 650, availableQty: 18, stockStatus: 'in_stock' },
        { id: 'cat_3', name: 'Golden Pothos (Hanging)', category: 'plants', unit: 'basket', agreedUnitPrice: 220, availableQty: 40, stockStatus: 'in_stock' },
        { id: 'cat_4', name: 'Boston Fern', category: 'plants', unit: 'basket', agreedUnitPrice: 260, availableQty: 14, stockStatus: 'in_stock' },
      ],
      createdAt: dMinus15,
      updatedAt: now,
    },
    {
      id: 'con_deccan_02',
      nurseryName: 'Deccan Flora & Backup Growers',
      category: 'Plants',
      contactPerson: 'Kavitha Shetty',
      phone: '+919845001102',
      email: 'supply@deccanflora.example',
      city: 'Bengaluru',
      paymentTerms: 'Net 7 Days',
      creditDays: 7,
      discountPercent: 8,
      minOrderValue: 2500,
      deliverySlaDays: 1,
      validUntil: isoDateOffset(140),
      status: 'active',
      notes: 'Backup grower for overflow quantities when primary nursery is short on stock.',
      catalog: [
        { id: 'cat_5', name: 'Areca Palm (4 ft)', category: 'plants', unit: 'pot', agreedUnitPrice: 510, availableQty: 25, stockStatus: 'in_stock' },
        { id: 'cat_6', name: 'Snake Plant Laurentii', category: 'plants', unit: 'pot', agreedUnitPrice: 290, availableQty: 35, stockStatus: 'in_stock' },
        { id: 'cat_7', name: 'Bougainvillea Dwarf', category: 'plants', unit: 'pot', agreedUnitPrice: 340, availableQty: 16, stockStatus: 'in_stock' },
      ],
      createdAt: dMinus15,
      updatedAt: now,
    },
    {
      id: 'con_terracraft_03',
      nurseryName: 'TerraCraft Pots & Planters Co.',
      category: 'Planters & Pots',
      contactPerson: 'Imran Siddiqui',
      phone: '+919845001103',
      email: 'sales@terracraft.example',
      city: 'Bengaluru',
      paymentTerms: 'Net 30 Days',
      creditDays: 30,
      discountPercent: 15,
      minOrderValue: 5000,
      deliverySlaDays: 2,
      validUntil: isoDateOffset(240),
      status: 'active',
      notes: 'Wholesale terracotta, ceramic, and railing metal planters.',
      catalog: [
        { id: 'cat_8', name: 'Matte Terracotta Floor Pot (14")', category: 'pots', unit: 'unit', agreedUnitPrice: 580, availableQty: 60, stockStatus: 'in_stock' },
        { id: 'cat_9', name: 'Powder-Coated Railing Planter', category: 'pots', unit: 'unit', agreedUnitPrice: 390, availableQty: 45, stockStatus: 'in_stock' },
        { id: 'cat_10', name: 'Fluted Ceramic Cylinder Pot', category: 'pots', unit: 'unit', agreedUnitPrice: 820, availableQty: 22, stockStatus: 'in_stock' },
      ],
      createdAt: dMinus15,
      updatedAt: now,
    },
    {
      id: 'con_soiltech_04',
      nurseryName: 'EarthBlend Soils, Compost & Turf',
      category: 'Mixed Wholesaler',
      contactPerson: 'Nandini Murthy',
      phone: '+919845001104',
      email: 'billing@earthblend.example',
      city: 'Bengaluru',
      paymentTerms: '50% Advance / 50% Delivery',
      creditDays: 10,
      discountPercent: 10,
      minOrderValue: 3000,
      deliverySlaDays: 2,
      validUntil: isoDateOffset(200),
      status: 'active',
      notes: 'Supplies potting soil, vermicompost, organic fertilizers, and 35mm artificial grass.',
      catalog: [
        { id: 'cat_11', name: 'Rich Potting Soil Mix (25 kg)', category: 'potting_soil', unit: 'bag', agreedUnitPrice: 320, availableQty: 90, stockStatus: 'in_stock' },
        { id: 'cat_12', name: 'Organic Vermicompost (10 kg)', category: 'compost', unit: 'bag', agreedUnitPrice: 210, availableQty: 75, stockStatus: 'in_stock' },
        { id: 'cat_13', name: 'Slow-Release NPK & Neem Fertilizer', category: 'fertilizers', unit: 'pack', agreedUnitPrice: 185, availableQty: 50, stockStatus: 'in_stock' },
        { id: 'cat_14', name: 'Artificial Grass Turf (35mm)', category: 'artificial_grass', unit: 'sq ft', agreedUnitPrice: 92, availableQty: 800, stockStatus: 'in_stock' },
      ],
      createdAt: dMinus15,
      updatedAt: now,
    },
  ];

  const workOrders: OwnerWorkOrder[] = [
    {
      orderId: 'WO-2026-2045',
      source: 'customer_studio',
      status: 'Assigned — Call Sheet Sent',
      createdAt: dMinus4,
      deadlineDate: today,
      preferredSlot: 'Morning (9:00 AM – 12:00 PM)',
      city: 'Bengaluru, India',
      optionTitle: 'Tropical Lush Balcony Makeover',
      styleLabel: 'Tropical Sanctuary',
      scale: 'medium',
      beforeImageUrl: '/images/sample_balcony_before_1796476649148.jpg',
      afterImageUrl: '/images/style_tropical_lush_1796476650431.jpg',
      customerName: 'Priya Sharma',
      customerPhone: '+919000000003',
      customerEmail: 'priya.sharma@example.com',
      siteAddress: 'Flat 304, Banyan Crest Apartments, 12th Main, Indiranagar, Bengaluru 560038',
      specialNotes:
        'Please pick pet-safe palms only. Service lift works till 11:30 AM. Customer asked for 2 extra clay drip saucers and warm fairy string lights along the railing.',
      paymentMethod: 'UPI',
      currencyCode: 'INR',
      currencySymbol: '₹',
      items: [
        { item: 'Areca Palm (4 ft, Pet-Safe)', category: 'plant', placement: 'floor', quantity: 4, unitPrice: 720, totalPrice: 2880 },
        { item: 'Parlor Palm & Calathea Trio', category: 'plant', placement: 'floor', quantity: 3, unitPrice: 540, totalPrice: 1620 },
        { item: 'Hanging Golden Pothos', category: 'plant', placement: 'hanging', quantity: 4, unitPrice: 360, totalPrice: 1440 },
        { item: 'Matte Terracotta Planter (14")', category: 'planter', placement: 'floor', quantity: 4, unitPrice: 850, totalPrice: 3400 },
        { item: 'Powder-Coated Railing Planters', category: 'planter', placement: 'railing', quantity: 4, unitPrice: 580, totalPrice: 2320 },
        { item: 'Rich Potting Soil Mix (25 kg)', category: 'soil_care', placement: 'general', quantity: 3, unitPrice: 450, totalPrice: 1350 },
        { item: 'Organic Vermicompost (10 kg)', category: 'soil_care', placement: 'general', quantity: 2, unitPrice: 300, totalPrice: 600 },
        { item: 'Warm LED Railing String Lights (10m)', category: 'decor', placement: 'railing', quantity: 2, unitPrice: 680, totalPrice: 1360 },
        { item: 'Setup & Installation Labor', category: 'labor', placement: 'general', quantity: 1, unitPrice: 2800, totalPrice: 2800 },
      ],
      totalAmount: 17770,
      tokenPaid: 3554,
      balanceOnCompletion: 14216,
      assignedGardenerId: 'grd_ravi_01',
      assignedGardenerName: 'Ravi Kumar',
      callSheet: {
        callSheetId: 'CS-2026-2045',
        orderId: 'WO-2026-2045',
        gardenerId: 'grd_ravi_01',
        gardenerName: 'Ravi Kumar',
        gardenerPhone: '+919000000002',
        projectTitle: 'Tropical Lush Balcony Makeover',
        scale: 'medium',
        customerName: 'Priya Sharma',
        customerPhone: '+919000000003',
        siteAddress: 'Flat 304, Banyan Crest Apartments, 12th Main, Indiranagar, Bengaluru 560038',
        deadlineDate: today,
        visitSlot: 'Morning (9:00 AM – 12:00 PM)',
        checklist: [
          'Collect plants & terracotta planters from Lalbagh Green Wholesale Nursery before 8:00 AM',
          'Secure tall Areca Palms upright inside the Porter van with jute straps',
          'Confirm service lift booking with building guard on arrival',
          'Test railing brackets & warm LED string lights before asking customer for OTP',
        ],
        materialsSummary: [
          { item: 'Areca Palm (4 ft, Pet-Safe)', category: 'plant', quantity: 4 },
          { item: 'Parlor Palm & Calathea Trio', category: 'plant', quantity: 3 },
          { item: 'Hanging Golden Pothos', category: 'plant', quantity: 4 },
          { item: 'Matte Terracotta Planter (14")', category: 'planter', quantity: 4 },
          { item: 'Powder-Coated Railing Planters', category: 'planter', quantity: 4 },
        ],
        supervisorNotes: 'Fetch 2 extra terracotta drip saucers if available at nursery; customer confirmed pet-safe only.',
        estimatedPayout: 1850,
        whatsappStatus: 'sandbox',
        dispatchedAt: dMinus4,
      },
      procurementOrderIds: [],
      notificationRead: true,
      gardenerProgress: 'assigned',
      checkedItemKeys: [],
      porterVan: null,
      specialItemRequests: [],
      completionProofs: [],
      completionOtpSentAt: null,
      completionOtpVerified: false,
      completionOtpVerifiedAt: null,
      handoverCareNotes: null,
    },
    {
      orderId: 'WO-2026-2041',
      source: 'customer_studio',
      status: 'New — Unassigned',
      createdAt: dMinus4,
      deadlineDate: dPlus2,
      preferredSlot: 'Morning (9:00 AM – 12:00 PM)',
      city: 'Bengaluru, India',
      optionTitle: 'Lush Tropical Balcony Sanctuary',
      styleLabel: 'Tropical Thick Foliage',
      scale: 'medium',
      beforeImageUrl: '/images/sample_balcony_before_1796476649148.jpg',
      afterImageUrl: '/images/style_tropical_lush_1796476650431.jpg',
      customerName: 'Priya Sharma',
      customerPhone: '+919000000003',
      customerEmail: null,
      siteAddress: '402 Palm Grove Heights, Indiranagar, Bengaluru',
      specialNotes: 'Needs 6 Areca Palms (check stock across nurseries) + warm fairy lights.',
      paymentMethod: 'UPI',
      currencyCode: 'INR',
      currencySymbol: '₹',
      items: [
        { item: 'Areca Palm (4 ft)', category: 'plant', placement: 'floor', quantity: 6, unitPrice: 720, totalPrice: 4320 },
        { item: 'Golden Pothos (Hanging)', category: 'plant', placement: 'hanging', quantity: 4, unitPrice: 360, totalPrice: 1440 },
        { item: 'Matte Terracotta Floor Pot (14")', category: 'planter', placement: 'floor', quantity: 6, unitPrice: 850, totalPrice: 5100 },
        { item: 'Rich Potting Soil Mix (25 kg)', category: 'soil_care', placement: 'general', quantity: 4, unitPrice: 450, totalPrice: 1800 },
        { item: 'Organic Vermicompost (10 kg)', category: 'soil_care', placement: 'general', quantity: 2, unitPrice: 300, totalPrice: 600 },
        { item: 'Slow-Release Fertilizer Pack', category: 'soil_care', placement: 'general', quantity: 2, unitPrice: 280, totalPrice: 560 },
        { item: 'Artificial Grass Turf (35mm)', category: 'decor', placement: 'floor', quantity: 45, unitPrice: 135, totalPrice: 6075 },
        { item: 'Setup & Installation Labor', category: 'labor', placement: 'general', quantity: 1, unitPrice: 3200, totalPrice: 3200 },
      ],
      totalAmount: 23095,
      tokenPaid: 3500,
      balanceOnCompletion: 19595,
      assignedGardenerId: null,
      assignedGardenerName: null,
      callSheet: null,
      procurementOrderIds: ['PO-2026-301', 'PO-2026-302'],
      notificationRead: false,
    },
    {
      orderId: 'WO-2026-2038',
      source: 'customer_studio',
      status: 'Site Visit Scheduled',
      createdAt: dMinus9,
      deadlineDate: today,
      preferredSlot: 'Afternoon (2:00 PM – 5:00 PM)',
      city: 'Bengaluru, India',
      optionTitle: 'Courtyard Turf & Ceramic Border',
      styleLabel: 'Minimalist Courtyard',
      scale: 'large',
      beforeImageUrl: '/images/sample_courtyard_before_1796476650586.jpg',
      afterImageUrl: '/images/style_zen_minimal_1796476650435.jpg',
      customerName: 'Ananya Kulkarni',
      customerPhone: '+919845099881',
      customerEmail: 'ananya.k@example.com',
      siteAddress: '28 Sector 2, HSR Layout, Bengaluru',
      specialNotes: 'Pet-safe plants only; ground leveling completed.',
      paymentMethod: 'Card',
      currencyCode: 'INR',
      currencySymbol: '₹',
      items: [
        { item: 'Monstera Deliciosa', category: 'plant', placement: 'floor', quantity: 4, unitPrice: 950, totalPrice: 3800 },
        { item: 'Fluted Ceramic Cylinder Pot', category: 'planter', placement: 'floor', quantity: 6, unitPrice: 1200, totalPrice: 7200 },
        { item: 'Artificial Grass Turf (35mm)', category: 'decor', placement: 'floor', quantity: 120, unitPrice: 135, totalPrice: 16200 },
        { item: 'Rich Potting Soil & Compost Kit', category: 'soil_care', placement: 'general', quantity: 5, unitPrice: 520, totalPrice: 2600 },
        { item: 'Installation & Turf Laying', category: 'labor', placement: 'general', quantity: 1, unitPrice: 6500, totalPrice: 6500 },
      ],
      totalAmount: 36300,
      tokenPaid: 5400,
      balanceOnCompletion: 30900,
      assignedGardenerId: 'grd_suresh_03',
      assignedGardenerName: 'Suresh Gowda',
      callSheet: {
        callSheetId: 'CS-2026-2038',
        orderId: 'WO-2026-2038',
        gardenerId: 'grd_suresh_03',
        gardenerName: 'Suresh Gowda',
        gardenerPhone: '+919000000013',
        projectTitle: 'Courtyard Turf & Ceramic Border',
        scale: 'large',
        customerName: 'Ananya Kulkarni',
        customerPhone: '+919845099881',
        siteAddress: '28 Sector 2, HSR Layout, Bengaluru',
        deadlineDate: today,
        visitSlot: 'Afternoon (2:00 PM – 5:00 PM)',
        checklist: [
          'Verify drainage channels before laying 35mm artificial grass',
          'Position 6 fluted ceramic pots along stone perimeter',
          'Apply vermicompost top layer and confirm pet-safe plant tags',
        ],
        materialsSummary: [
          { item: 'Monstera Deliciosa', category: 'plant', quantity: 4 },
          { item: 'Fluted Ceramic Cylinder Pot', category: 'planter', quantity: 6 },
          { item: 'Artificial Grass Turf (35mm)', category: 'decor', quantity: 120 },
        ],
        supervisorNotes: 'Customer requested call 30 minutes before arrival.',
        estimatedPayout: 2400,
        whatsappStatus: 'sandbox',
        dispatchedAt: dMinus4,
      },
      procurementOrderIds: [],
      notificationRead: true,
    },
    {
      orderId: 'WO-2026-2029',
      source: 'customer_studio',
      status: 'Completed',
      createdAt: dMinus15,
      deadlineDate: dMinus9,
      preferredSlot: 'Morning (9:00 AM – 12:00 PM)',
      city: 'Bengaluru, India',
      optionTitle: 'Terracotta Railing Herb Garden',
      styleLabel: 'Warm Earthy Railing',
      scale: 'small',
      beforeImageUrl: '/images/sample_balcony_before_1796476649148.jpg',
      afterImageUrl: '/images/style_arid_modern_1796476650157.jpg',
      customerName: 'Vikram Menon',
      customerPhone: '+919880011223',
      customerEmail: 'vikram.menon@example.com',
      siteAddress: '11B Richmond Town, Bengaluru',
      paymentMethod: 'NetBanking',
      currencyCode: 'INR',
      currencySymbol: '₹',
      items: [
        { item: 'Boston Fern', category: 'plant', placement: 'hanging', quantity: 5, unitPrice: 400, totalPrice: 2000 },
        { item: 'Powder-Coated Railing Planter', category: 'planter', placement: 'railing', quantity: 6, unitPrice: 580, totalPrice: 3480 },
        { item: 'Soil, Compost & Fertilizer Pack', category: 'soil_care', placement: 'general', quantity: 3, unitPrice: 420, totalPrice: 1260 },
        { item: 'Balcony Setup Labor', category: 'labor', placement: 'general', quantity: 1, unitPrice: 2100, totalPrice: 2100 },
      ],
      totalAmount: 8840,
      tokenPaid: 1400,
      balanceOnCompletion: 0,
      assignedGardenerId: 'grd_meena_02',
      assignedGardenerName: 'Meena Devi',
      callSheet: null,
      procurementOrderIds: [],
      notificationRead: true,
    },
  ];

  // Example split procurement demonstrating sourcing shortfall from backup nursery
  const procurements: ProcurementOrder[] = [
    {
      poId: 'PO-2026-301',
      workOrderId: 'WO-2026-2041',
      nurseryContractId: 'con_lalbagh_01',
      nurseryName: 'Lalbagh Green Wholesale Nursery',
      nurseryPhone: '+919845001101',
      isSplitFallback: false,
      deadlineDate: dPlus1,
      status: 'confirmed',
      items: [
        { item: 'Areca Palm (4 ft)', category: 'plants', quantity: 3, unitPrice: 480, totalPrice: 1440, notes: 'Only 3 in stock at primary' },
        { item: 'Golden Pothos (Hanging)', category: 'plants', quantity: 4, unitPrice: 220, totalPrice: 880 },
      ],
      subtotal: 2320,
      discountPercent: 12,
      totalAmount: 2042,
      paymentTerms: 'Net 15 Days',
      whatsappStatus: 'sandbox',
      notes: 'Primary plant allocation; shortfall of 3 Areca Palms routed to Deccan Flora.',
      createdAt: dMinus4,
      updatedAt: now,
    },
    {
      poId: 'PO-2026-302',
      workOrderId: 'WO-2026-2041',
      nurseryContractId: 'con_deccan_02',
      nurseryName: 'Deccan Flora & Backup Growers',
      nurseryPhone: '+919845001102',
      isSplitFallback: true,
      deadlineDate: dPlus1,
      status: 'sent',
      items: [
        { item: 'Areca Palm (4 ft)', category: 'plants', quantity: 3, unitPrice: 510, totalPrice: 1530, notes: 'Split shortfall fulfillment' },
      ],
      subtotal: 1530,
      discountPercent: 8,
      totalAmount: 1408,
      paymentTerms: 'Net 7 Days',
      whatsappStatus: 'sandbox',
      notes: 'Fallback order for remaining 3 Areca Palms required by deadline.',
      createdAt: dMinus4,
      updatedAt: now,
    },
  ];

  const invoices: MaterialsInvoice[] = [
    {
      invoiceId: 'INV-2026-1001',
      workOrderId: 'WO-2026-2029',
      customerName: 'Vikram Menon',
      customerPhone: '+919880011223',
      customerEmail: 'vikram.menon@example.com',
      city: 'Bengaluru, India',
      issueDate: dMinus9,
      dueDate: dMinus4,
      status: 'paid',
      currencySymbol: '₹',
      items: [
        { id: 'mi_1', description: 'Boston Fern (Hanging Basket)', category: 'plants', quantity: 5, unit: 'basket', unitPrice: 400, totalPrice: 2000 },
        { id: 'mi_2', description: 'Powder-Coated Railing Planters', category: 'pots', quantity: 6, unit: 'unit', unitPrice: 580, totalPrice: 3480 },
        { id: 'mi_3', description: 'Rich Potting Soil Mix (25 kg)', category: 'potting_soil', quantity: 2, unit: 'bag', unitPrice: 400, totalPrice: 800 },
        { id: 'mi_4', description: 'Organic Vermicompost (10 kg)', category: 'compost', quantity: 1, unit: 'bag', unitPrice: 260, totalPrice: 260 },
        { id: 'mi_5', description: 'Neem & Slow-Release Fertilizer', category: 'fertilizers', quantity: 1, unit: 'pack', unitPrice: 200, totalPrice: 200 },
        { id: 'mi_6', description: 'Balcony Setup & Anchoring Labor', category: 'labor', quantity: 1, unit: 'job', unitPrice: 2100, totalPrice: 2100 },
      ],
      subtotal: 8840,
      taxPercent: 5,
      taxAmount: 442,
      deliveryFee: 300,
      grandTotal: 9582,
      notes: 'Thank you for choosing AI Scape. 30-day plant health check included.',
      whatsappStatus: 'sandbox',
      createdAt: dMinus9,
      updatedAt: dMinus4,
    },
    {
      invoiceId: 'INV-2026-1002',
      workOrderId: 'WO-2026-2038',
      customerName: 'Ananya Kulkarni',
      customerPhone: '+919845099881',
      customerEmail: 'ananya.k@example.com',
      city: 'Bengaluru, India',
      issueDate: today,
      dueDate: dPlus4,
      status: 'sent',
      currencySymbol: '₹',
      items: [
        { id: 'mi_7', description: 'Monstera Deliciosa', category: 'plants', quantity: 4, unit: 'pot', unitPrice: 950, totalPrice: 3800 },
        { id: 'mi_8', description: 'Fluted Ceramic Cylinder Pots', category: 'pots', quantity: 6, unit: 'unit', unitPrice: 1200, totalPrice: 7200 },
        { id: 'mi_9', description: 'Artificial Grass Turf (35mm)', category: 'artificial_grass', quantity: 120, unit: 'sq ft', unitPrice: 135, totalPrice: 16200 },
        { id: 'mi_10', description: 'Potting Soil & Compost Kit', category: 'potting_soil', quantity: 5, unit: 'bag', unitPrice: 520, totalPrice: 2600 },
        { id: 'mi_11', description: 'Installation & Turf Laying Labor', category: 'labor', quantity: 1, unit: 'job', unitPrice: 6500, totalPrice: 6500 },
      ],
      subtotal: 36300,
      taxPercent: 12,
      taxAmount: 4356,
      deliveryFee: 600,
      grandTotal: 41256,
      notes: 'Advance token ₹5,400 adjusted at final settlement.',
      whatsappStatus: 'sandbox',
      createdAt: today,
      updatedAt: today,
    },
  ];

  const feedback: CustomerFeedback[] = [
    {
      id: 'fb_1',
      workOrderId: 'WO-2026-2029',
      customerName: 'Vikram Menon',
      city: 'Bengaluru',
      projectTitle: 'Terracotta Railing Herb Garden',
      gardenerId: 'grd_meena_02',
      gardenerName: 'Meena Devi',
      rating: 5,
      wouldRecommend: true,
      onTimeDelivery: true,
      headline: 'Transformed our narrow balcony in one morning',
      comment: 'Meena arrived right on time with healthy ferns, clean soil mixes, and zero mess left behind. Exact match to the AI preview.',
      featured: true,
      createdAt: dMinus9,
    },
    {
      id: 'fb_2',
      workOrderId: 'WO-2026-2018',
      customerName: 'Rohan Deshmukh',
      city: 'Bengaluru',
      projectTitle: 'Minimalist Ceramic Corner',
      gardenerId: 'grd_ravi_01',
      gardenerName: 'Ravi Kumar',
      rating: 5,
      wouldRecommend: true,
      onTimeDelivery: true,
      headline: 'Super organized call sheet and drip setup',
      comment: 'Ravi set up automated drip lines for all 12 pots and explained watering clearly. Best landscaping crew we have worked with.',
      featured: true,
      createdAt: dMinus15,
    },
    {
      id: 'fb_3',
      workOrderId: 'WO-2026-2011',
      customerName: 'Sneha Iyer',
      city: 'Bengaluru',
      projectTitle: 'Terrace Turf & Palms',
      gardenerId: 'grd_suresh_03',
      gardenerName: 'Suresh Gowda',
      rating: 4,
      wouldRecommend: true,
      onTimeDelivery: true,
      headline: 'Great artificial grass finish',
      comment: 'Seam joining on the 35mm artificial grass is virtually invisible. Two planters were delayed by a day but well communicated over WhatsApp.',
      featured: false,
      createdAt: dMinus15,
    },
    {
      id: 'fb_4',
      workOrderId: 'WO-2026-2004',
      customerName: 'Karthik Reddy',
      city: 'Bengaluru',
      projectTitle: 'Lush Tropical Patio Wall',
      gardenerId: 'grd_ravi_01',
      gardenerName: 'Ravi Kumar',
      rating: 5,
      wouldRecommend: true,
      onTimeDelivery: true,
      headline: 'Zero guesswork on itemized materials',
      comment: 'Loved having every pot, soil bag, fertilizer, and plant priced clearly on the materials invoice before installation began.',
      featured: true,
      createdAt: dMinus15,
    },
    {
      id: 'fb_5',
      workOrderId: 'WO-2026-1998',
      customerName: 'Divya Nair',
      city: 'Bengaluru',
      projectTitle: 'Entryway Snake & Pothos Setup',
      gardenerId: 'grd_meena_02',
      gardenerName: 'Meena Devi',
      rating: 4,
      wouldRecommend: true,
      onTimeDelivery: false,
      headline: 'Fresh healthy plants and neat styling',
      comment: 'Crew arrived 40 minutes late due to traffic, otherwise installation quality and plant health were excellent.',
      featured: false,
      createdAt: dMinus15,
    },
  ];

  const notifications: OwnerNotification[] = [
    {
      id: 'notif_1',
      type: 'new_work_order',
      title: 'New Work Order WO-2026-2041 received',
      body: 'Priya Sharma booked "Lush Tropical Balcony Sanctuary" (₹23,095 · Token ₹3,500 paid). Assign a gardener and finalize nursery split PO.',
      relatedOrderId: 'WO-2026-2041',
      read: false,
      createdAt: dMinus4,
    },
    {
      id: 'notif_2',
      type: 'procurement_update',
      title: 'Split nursery PO created for Areca Palms',
      body: 'Primary nursery had only 3 of 6 Areca Palms. PO-2026-302 routed remaining 3 to Deccan Flora & Backup Growers.',
      relatedOrderId: 'WO-2026-2041',
      read: false,
      createdAt: dMinus4,
    },
    {
      id: 'notif_3',
      type: 'feedback_received',
      title: 'New 5-star customer review logged',
      body: 'Vikram Menon rated WO-2026-2029 (Meena Devi) 5/5 stars.',
      relatedOrderId: 'WO-2026-2029',
      read: true,
      createdAt: dMinus9,
    },
  ];

  return {
    gardeners,
    availability,
    contracts,
    workOrders,
    procurements,
    invoices,
    feedback,
    notifications,
    seeded: true,
  };
}

function getOwnerState(): OwnerServerState {
  if (!globalForOwner.__aiScapeOwnerState) {
    globalForOwner.__aiScapeOwnerState = createInitialSeedState();
  }
  return globalForOwner.__aiScapeOwnerState;
}

export function computeSalesMetrics(state: OwnerServerState): OwnerSalesMetrics {
  const totalOrders = state.workOrders.length;
  const completedOrders = state.workOrders.filter((w) => w.status === 'Completed').length;
  const openOrders = state.workOrders.filter(
    (w) => w.status !== 'Completed' && w.status !== 'Cancelled'
  ).length;

  const totalRevenue = state.workOrders
    .filter((w) => w.status !== 'Cancelled')
    .reduce((sum, w) => sum + (Number(w.totalAmount) || 0), 0);

  const tokenCollected = state.workOrders
    .filter((w) => w.status !== 'Cancelled')
    .reduce((sum, w) => sum + (Number(w.tokenPaid) || 0), 0);

  const pendingBalance = state.workOrders
    .filter((w) => w.status !== 'Cancelled' && w.status !== 'Completed')
    .reduce((sum, w) => sum + (Number(w.balanceOnCompletion) || 0), 0);

  const poSpend = state.procurements
    .filter((p) => p.status !== 'cancelled')
    .reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);

  const gardenerPayrollCommitment = state.gardeners
    .filter((g) => g.status === 'active')
    .reduce((sum, g) => {
      if (g.paymentTerms.model === 'monthly_salary') {
        return sum + (Number(g.paymentTerms.monthlySalary) || 0);
      }
      if (g.paymentTerms.model === 'daily_wage') {
        return sum + (Number(g.paymentTerms.dailyWage) || 0) * 10;
      }
      return sum + 6000;
    }, 0);

  const categoryTotals = new Map<string, number>();
  for (const inv of state.invoices) {
    for (const item of inv.items) {
      categoryTotals.set(
        item.category,
        (categoryTotals.get(item.category) || 0) + (Number(item.totalPrice) || 0)
      );
    }
  }
  const categoryLabels: Record<string, string> = {
    plants: 'Plants',
    pots: 'Pots & Planters',
    potting_soil: 'Potting Soil',
    compost: 'Compost',
    fertilizers: 'Fertilizers',
    artificial_grass: 'Artificial Grass',
    lighting: 'Lighting',
    decor: 'Decor',
    labor: 'Labor & Setup',
  };

  const spendByCategory = Array.from(categoryTotals.entries())
    .map(([category, amount]) => ({
      category,
      label: categoryLabels[category] || category,
      amount: Math.round(amount),
    }))
    .sort((a, b) => b.amount - a.amount);

  const estMaterialCostFromInvoices = state.invoices.reduce(
    (sum, inv) =>
      sum +
      inv.items
        .filter((i) => i.category !== 'labor')
        .reduce((s, i) => s + i.totalPrice * 0.65, 0),
    0
  );

  const materialSpend = Math.round(Math.max(poSpend, estMaterialCostFromInvoices));
  const totalCost = materialSpend + Math.round(totalRevenue * 0.16);
  const grossProfit = totalRevenue - totalCost;
  const grossMarginPercent =
    totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 100) : 0;

  const monthlySeries = [
    { month: 'Sep', revenue: 48200, cost: 26800 },
    { month: 'Oct', revenue: 64500, cost: 34200 },
    { month: 'Nov', revenue: 72100, cost: 38900 },
    { month: 'Dec', revenue: Math.max(totalRevenue, 68235), cost: Math.max(totalCost, 34100) },
  ];

  return {
    totalOrders,
    openOrders,
    completedOrders,
    totalRevenue: Math.round(totalRevenue),
    tokenCollected: Math.round(tokenCollected),
    pendingBalance: Math.round(pendingBalance),
    materialSpend,
    gardenerPayrollCommitment: Math.round(gardenerPayrollCommitment),
    grossProfit: Math.round(grossProfit),
    grossMarginPercent,
    activeWholesalers: state.contracts.filter((c) => c.status === 'active').length,
    spendByCategory,
    monthlySeries,
  };
}

export function computeFeedbackStats(state: OwnerServerState): OwnerFeedbackStats {
  const totalReviews = state.feedback.length;
  if (totalReviews === 0) {
    return {
      totalReviews: 0,
      averageRating: 0,
      recommendPercent: 0,
      onTimePercent: 0,
      featuredCount: 0,
      distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: 0, percent: 0 })),
    };
  }

  const ratingSum = state.feedback.reduce((sum, f) => sum + f.rating, 0);
  const recommendCount = state.feedback.filter((f) => f.wouldRecommend).length;
  const onTimeCount = state.feedback.filter((f) => f.onTimeDelivery).length;
  const featuredCount = state.feedback.filter((f) => f.featured).length;

  const distribution = [5, 4, 3, 2, 1].map((stars) => {
    const count = state.feedback.filter((f) => f.rating === stars).length;
    return {
      stars,
      count,
      percent: Math.round((count / totalReviews) * 100),
    };
  });

  return {
    totalReviews,
    averageRating: Number((ratingSum / totalReviews).toFixed(2)),
    recommendPercent: Math.round((recommendCount / totalReviews) * 100),
    onTimePercent: Math.round((onTimeCount / totalReviews) * 100),
    featuredCount,
    distribution,
  };
}

export function getOwnerOverviewSnapshot(ownerEmail = 'owner@aiscape.example'): OwnerOverviewResponse {
  const state = getOwnerState();
  return {
    gardeners: state.gardeners,
    availability: state.availability,
    contracts: state.contracts,
    workOrders: state.workOrders,
    procurements: state.procurements,
    invoices: state.invoices,
    feedback: state.feedback,
    notifications: state.notifications,
    unreadNotifications: state.notifications.filter((n) => !n.read).length,
    salesMetrics: computeSalesMetrics(state),
    feedbackStats: computeFeedbackStats(state),
    offers: listAllOffersForOwner(),
    offerRedemptions: listOfferRedemptionsForOwner(),
    offerStats: getOfferStatsForOwner(),
    emailConfigured: Boolean(process.env.SMTP_HOST || process.env.RESEND_API_KEY),
    ownerEmail,
  };
}

export function ingestCustomerWorkOrderForOwner(
  order: DispatchedWorkOrder,
  customerEmail?: string | null
): OwnerWorkOrder {
  const state = getOwnerState();
  const scale: ProjectScale =
    order.totalAmount >= 30000
      ? 'large'
      : order.totalAmount >= 14000
        ? 'medium'
        : 'small';

  const ownerOrder: OwnerWorkOrder = {
    orderId: order.orderId,
    source: 'customer_studio',
    status: 'New — Unassigned',
    createdAt: order.createdAt,
    deadlineDate: order.preferredDate || isoDateOffset(2),
    preferredSlot: order.preferredSlot,
    city: order.city,
    optionTitle: order.optionTitle,
    styleLabel: order.styleLabel,
    scale,
    beforeImageUrl: order.beforeImageUrl,
    afterImageUrl: order.afterImageUrl,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    customerEmail: customerEmail ?? null,
    siteAddress: order.siteAddress,
    specialNotes: order.specialNotes,
    paymentMethod: order.paymentMethod,
    currencyCode: order.currencyCode,
    currencySymbol: order.currencySymbol,
    items: order.items,
    totalAmount: order.totalAmount,
    tokenPaid: order.tokenPaid,
    balanceOnCompletion: order.balanceOnCompletion,
    assignedGardenerId: null,
    assignedGardenerName: null,
    callSheet: null,
    procurementOrderIds: [],
    notificationRead: false,
  };

  state.workOrders.unshift(ownerOrder);
  state.notifications.unshift({
    id: `notif_${crypto.randomBytes(5).toString('hex')}`,
    type: 'new_work_order',
    title: `New Work Order ${order.orderId} received`,
    body: `${order.customerName} booked "${order.optionTitle}" (${order.currencySymbol}${order.totalAmount.toLocaleString()} · Token ${order.currencySymbol}${order.tokenPaid.toLocaleString()} paid). Assign a gardener and order materials.`,
    relatedOrderId: order.orderId,
    read: false,
    createdAt: new Date().toISOString(),
  });
  return ownerOrder;
}

export function addOwnerGardener(params: {
  accountId: string;
  name: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  skills: string[];
  experienceYears: number;
  maxScale: ProjectScale;
  aadhaar: string;
  pan: string;
  paymentTerms: GardenerPaymentTerms;
}): OwnerGardener {
  const state = getOwnerState();
  const now = new Date().toISOString();
  const gardener: OwnerGardener = {
    id: `grd_${crypto.randomBytes(5).toString('hex')}`,
    accountId: params.accountId,
    name: params.name.trim(),
    phone: params.phone,
    email: params.email,
    city: params.city.trim() || 'Bengaluru',
    address: params.address.trim(),
    skills: params.skills.length > 0 ? params.skills : ['Balcony Setup'],
    experienceYears: Math.max(0, Math.min(50, Math.round(params.experienceYears))),
    maxScale: params.maxScale,
    aadhaarMasked: maskAadhaar(params.aadhaar),
    panMasked: maskPan(params.pan),
    kycVerified: true,
    status: 'active',
    rating: 5.0,
    completedJobs: 0,
    paymentTerms: params.paymentTerms,
    joinedAt: now.split('T')[0],
    updatedAt: now,
  };
  state.gardeners.unshift(gardener);

  // Seed 7 days of initial availability
  for (let i = 0; i < 7; i++) {
    const dt = isoDateOffset(i);
    state.availability.push({
      id: `av_${gardener.id}_${dt}`,
      gardenerId: gardener.id,
      date: dt,
      status: 'available',
      shift: 'Full Day',
      note: '',
      updatedAt: now,
    });
  }

  return gardener;
}

export function updateOwnerGardener(
  id: string,
  patch: {
    status?: 'active' | 'inactive';
    maxScale?: ProjectScale;
    skills?: string[];
    paymentTerms?: GardenerPaymentTerms;
  }
): OwnerGardener | null {
  const state = getOwnerState();
  const idx = state.gardeners.findIndex((g) => g.id === id);
  if (idx < 0) return null;
  const updated: OwnerGardener = {
    ...state.gardeners[idx],
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.maxScale ? { maxScale: patch.maxScale } : {}),
    ...(patch.skills ? { skills: patch.skills } : {}),
    ...(patch.paymentTerms ? { paymentTerms: patch.paymentTerms } : {}),
    updatedAt: new Date().toISOString(),
  };
  state.gardeners[idx] = updated;
  return updated;
}

export function upsertGardenerAvailability(params: {
  gardenerId: string;
  dates: string[];
  status: AvailabilityStatus;
  shift: 'Full Day' | 'Morning' | 'Afternoon';
  orderId?: string;
  note?: string;
}): GardenerAvailabilityEntry[] {
  const state = getOwnerState();
  const now = new Date().toISOString();
  const results: GardenerAvailabilityEntry[] = [];

  for (const date of params.dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const id = `av_${params.gardenerId}_${date}`;
    const entry: GardenerAvailabilityEntry = {
      id,
      gardenerId: params.gardenerId,
      date,
      status: params.status,
      shift: params.shift,
      orderId: params.orderId,
      note: params.note?.trim().slice(0, 200) || '',
      updatedAt: now,
    };
    const existingIdx = state.availability.findIndex(
      (a) => a.gardenerId === params.gardenerId && a.date === date
    );
    if (existingIdx >= 0) {
      state.availability[existingIdx] = entry;
    } else {
      state.availability.push(entry);
    }
    results.push(entry);
  }
  return results;
}

export function addNurseryContract(params: {
  nurseryName: string;
  category: NurseryCategory;
  contactPerson: string;
  phone: string;
  email: string | null;
  city: string;
  paymentTerms: string;
  creditDays: number;
  discountPercent: number;
  minOrderValue: number;
  deliverySlaDays: number;
  validUntil: string;
  notes?: string;
  catalog: Omit<NurseryCatalogItem, 'id'>[];
}): NurseryContract {
  const state = getOwnerState();
  const now = new Date().toISOString();
  const contract: NurseryContract = {
    id: `con_${crypto.randomBytes(5).toString('hex')}`,
    nurseryName: params.nurseryName.trim(),
    category: params.category,
    contactPerson: params.contactPerson.trim(),
    phone: params.phone,
    email: params.email,
    city: params.city.trim() || 'Bengaluru',
    paymentTerms: params.paymentTerms.trim() || 'Net 15 Days',
    creditDays: Math.max(0, Math.min(180, Number(params.creditDays) || 0)),
    discountPercent: Math.max(0, Math.min(60, Number(params.discountPercent) || 0)),
    minOrderValue: Math.max(0, Number(params.minOrderValue) || 0),
    deliverySlaDays: Math.max(0, Math.min(30, Number(params.deliverySlaDays) || 1)),
    validUntil: params.validUntil || isoDateOffset(180),
    status: 'active',
    notes: params.notes?.trim() || undefined,
    catalog: params.catalog.map((item) => ({
      ...item,
      id: `cat_${crypto.randomBytes(4).toString('hex')}`,
    })),
    createdAt: now,
    updatedAt: now,
  };
  state.contracts.unshift(contract);
  return contract;
}

export function updateNurseryContract(
  id: string,
  patch: {
    status?: 'active' | 'pending' | 'expired';
    paymentTerms?: string;
    discountPercent?: number;
    catalog?: NurseryCatalogItem[];
    notes?: string;
  }
): NurseryContract | null {
  const state = getOwnerState();
  const idx = state.contracts.findIndex((c) => c.id === id);
  if (idx < 0) return null;
  const updated: NurseryContract = {
    ...state.contracts[idx],
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.paymentTerms !== undefined ? { paymentTerms: patch.paymentTerms } : {}),
    ...(patch.discountPercent !== undefined ? { discountPercent: patch.discountPercent } : {}),
    ...(patch.catalog ? { catalog: patch.catalog } : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    updatedAt: new Date().toISOString(),
  };
  state.contracts[idx] = updated;
  return updated;
}

export function assignGardenerAndCreateCallSheet(params: {
  orderId: string;
  gardenerId: string;
  deadlineDate: string;
  visitSlot: string;
  supervisorNotes: string;
  checklist: string[];
  estimatedPayout: number;
  whatsappStatus: 'sent' | 'sandbox' | 'failed' | 'not_sent';
  waMeLink?: string;
}): { order: OwnerWorkOrder; callSheet: JobCallSheet } | null {
  const state = getOwnerState();
  const order = state.workOrders.find((w) => w.orderId === params.orderId);
  const gardener = state.gardeners.find((g) => g.id === params.gardenerId);
  if (!order || !gardener) return null;

  const callSheet: JobCallSheet = {
    callSheetId: `CS-${order.orderId.replace(/^WO-/, '')}`,
    orderId: order.orderId,
    gardenerId: gardener.id,
    gardenerName: gardener.name,
    gardenerPhone: gardener.phone,
    projectTitle: order.optionTitle,
    scale: order.scale,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    siteAddress: order.siteAddress,
    deadlineDate: params.deadlineDate || order.deadlineDate,
    visitSlot: params.visitSlot || order.preferredSlot,
    checklist:
      params.checklist.length > 0
        ? params.checklist
        : [
            'Inspect balcony drainage and sunlight before placing plants',
            'Unpack and stage pots, soil mix, compost, and fertilizers',
            'Capture completion photo and confirm customer sign-off',
          ],
    materialsSummary: order.items.map((item) => ({
      item: item.item,
      category: item.category,
      quantity: item.quantity,
    })),
    supervisorNotes: params.supervisorNotes.trim(),
    estimatedPayout: Math.max(0, Math.round(params.estimatedPayout)),
    whatsappStatus: params.whatsappStatus,
    waMeLink: params.waMeLink,
    dispatchedAt: new Date().toISOString(),
  };

  order.assignedGardenerId = gardener.id;
  order.assignedGardenerName = gardener.name;
  order.deadlineDate = callSheet.deadlineDate;
  order.preferredSlot = callSheet.visitSlot;
  order.callSheet = callSheet;
  order.status = 'Assigned — Call Sheet Sent';
  order.notificationRead = true;

  // Automatically book gardener availability on that deadline date
  upsertGardenerAvailability({
    gardenerId: gardener.id,
    dates: [callSheet.deadlineDate],
    status: 'booked',
    shift: callSheet.visitSlot.toLowerCase().includes('afternoon')
      ? 'Afternoon'
      : callSheet.visitSlot.toLowerCase().includes('morning')
        ? 'Morning'
        : 'Full Day',
    orderId: order.orderId,
    note: `Assigned ${order.orderId} · ${order.optionTitle}`,
  });

  return { order, callSheet };
}

export function createProcurementOrder(params: {
  workOrderId: string;
  nurseryContractId: string;
  isSplitFallback: boolean;
  deadlineDate: string;
  items: ProcurementLineItem[];
  notes?: string;
  whatsappStatus: 'sent' | 'sandbox' | 'failed' | 'not_sent';
  waMeLink?: string;
}): ProcurementOrder | null {
  const state = getOwnerState();
  const contract = state.contracts.find((c) => c.id === params.nurseryContractId);
  const workOrder = state.workOrders.find((w) => w.orderId === params.workOrderId);
  if (!contract) return null;

  const subtotal = params.items.reduce((sum, i) => sum + i.totalPrice, 0);
  const discountPercent = contract.discountPercent || 0;
  const totalAmount = Math.round(subtotal * (1 - discountPercent / 100));
  const now = new Date().toISOString();

  const po: ProcurementOrder = {
    poId: `PO-${new Date().getFullYear()}-${Math.floor(300 + Math.random() * 699)}`,
    workOrderId: params.workOrderId,
    nurseryContractId: contract.id,
    nurseryName: contract.nurseryName,
    nurseryPhone: contract.phone,
    isSplitFallback: params.isSplitFallback,
    deadlineDate: params.deadlineDate || isoDateOffset(1),
    status: params.whatsappStatus === 'failed' ? 'draft' : 'sent',
    items: params.items,
    subtotal: Math.round(subtotal),
    discountPercent,
    totalAmount,
    paymentTerms: contract.paymentTerms,
    whatsappStatus: params.whatsappStatus,
    waMeLink: params.waMeLink,
    notes: params.notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };

  state.procurements.unshift(po);

  if (workOrder && !workOrder.procurementOrderIds.includes(po.poId)) {
    workOrder.procurementOrderIds.push(po.poId);
    if (workOrder.status === 'New — Unassigned') {
      workOrder.status = 'Procurement In Progress';
    }
  }

  state.notifications.unshift({
    id: `notif_${crypto.randomBytes(5).toString('hex')}`,
    type: 'procurement_update',
    title: `${po.isSplitFallback ? 'Split fallback PO' : 'Purchase order'} ${po.poId} sent`,
    body: `${po.items.length} item line(s) ordered from ${po.nurseryName} for ${po.workOrderId} (₹${po.totalAmount.toLocaleString()}).`,
    relatedOrderId: po.workOrderId,
    read: true,
    createdAt: now,
  });

  return po;
}

export function updateProcurementStatus(
  poId: string,
  status: ProcurementOrder['status']
): ProcurementOrder | null {
  const state = getOwnerState();
  const po = state.procurements.find((p) => p.poId === poId);
  if (!po) return null;
  po.status = status;
  po.updatedAt = new Date().toISOString();
  return po;
}

export function createMaterialsInvoice(params: {
  workOrderId?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  city: string;
  dueDate: string;
  taxPercent: number;
  deliveryFee: number;
  items: Array<{
    description: string;
    category: MaterialInvoiceCategory;
    quantity: number;
    unit: string;
    unitPrice: number;
  }>;
  notes?: string;
  whatsappStatus?: 'sent' | 'sandbox' | 'failed' | 'not_sent';
  waMeLink?: string;
}): MaterialsInvoice {
  const state = getOwnerState();
  const now = new Date().toISOString();
  const today = now.split('T')[0];

  const items: MaterialsInvoiceItem[] = params.items.map((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
    return {
      id: `mi_${crypto.randomBytes(4).toString('hex')}`,
      description: item.description.trim(),
      category: item.category,
      quantity: qty,
      unit: item.unit.trim() || 'unit',
      unitPrice,
      totalPrice: Math.round(qty * unitPrice),
    };
  });

  const subtotal = items.reduce((sum, i) => sum + i.totalPrice, 0);
  const taxPercent = Math.max(0, Math.min(28, Number(params.taxPercent) || 0));
  const taxAmount = Math.round((subtotal * taxPercent) / 100);
  const deliveryFee = Math.max(0, Math.round(Number(params.deliveryFee) || 0));
  const grandTotal = subtotal + taxAmount + deliveryFee;

  const invoice: MaterialsInvoice = {
    invoiceId: `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`,
    workOrderId: params.workOrderId || null,
    customerName: params.customerName.trim(),
    customerPhone: params.customerPhone.trim(),
    customerEmail: params.customerEmail,
    city: params.city.trim() || 'Bengaluru, India',
    issueDate: today,
    dueDate: params.dueDate || isoDateOffset(7),
    status: params.whatsappStatus ? 'sent' : 'draft',
    currencySymbol: '₹',
    items,
    subtotal,
    taxPercent,
    taxAmount,
    deliveryFee,
    grandTotal,
    notes: params.notes?.trim() || undefined,
    whatsappStatus: params.whatsappStatus,
    waMeLink: params.waMeLink,
    createdAt: now,
    updatedAt: now,
  };

  state.invoices.unshift(invoice);
  return invoice;
}

export function updateMaterialsInvoiceStatus(
  invoiceId: string,
  status: MaterialsInvoice['status']
): MaterialsInvoice | null {
  const state = getOwnerState();
  const inv = state.invoices.find((i) => i.invoiceId === invoiceId);
  if (!inv) return null;
  inv.status = status;
  inv.updatedAt = new Date().toISOString();
  return inv;
}

export function addCustomerFeedbackRecord(params: {
  workOrderId: string;
  customerName: string;
  city: string;
  projectTitle: string;
  gardenerId?: string | null;
  gardenerName: string;
  rating: 1 | 2 | 3 | 4 | 5;
  wouldRecommend: boolean;
  onTimeDelivery: boolean;
  headline: string;
  comment: string;
  featured: boolean;
}): CustomerFeedback {
  const state = getOwnerState();
  const record: CustomerFeedback = {
    id: `fb_${crypto.randomBytes(5).toString('hex')}`,
    workOrderId: params.workOrderId.trim(),
    customerName: params.customerName.trim(),
    city: params.city.trim() || 'Bengaluru',
    projectTitle: params.projectTitle.trim(),
    gardenerId: params.gardenerId || null,
    gardenerName: params.gardenerName.trim(),
    rating: params.rating,
    wouldRecommend: params.wouldRecommend,
    onTimeDelivery: params.onTimeDelivery,
    headline: params.headline.trim(),
    comment: params.comment.trim(),
    featured: params.featured,
    createdAt: new Date().toISOString().split('T')[0],
  };
  state.feedback.unshift(record);
  state.notifications.unshift({
    id: `notif_${crypto.randomBytes(5).toString('hex')}`,
    type: 'feedback_received',
    title: `Customer feedback logged (${record.rating}/5)`,
    body: `${record.customerName} reviewed ${record.workOrderId}: "${record.headline}"`,
    relatedOrderId: record.workOrderId,
    read: false,
    createdAt: new Date().toISOString(),
  });
  return record;
}

export function toggleFeedbackFeatured(
  id: string,
  featured: boolean
): CustomerFeedback | null {
  const state = getOwnerState();
  const fb = state.feedback.find((f) => f.id === id);
  if (!fb) return null;
  fb.featured = featured;
  return fb;
}

export function markNotificationsRead(notificationIds?: string[]): number {
  const state = getOwnerState();
  for (const notif of state.notifications) {
    if (!notificationIds || notificationIds.includes(notif.id)) {
      notif.read = true;
    }
  }
  return state.notifications.filter((n) => !n.read).length;
}

export function getGardenerById(id: string): OwnerGardener | null {
  return getOwnerState().gardeners.find((g) => g.id === id) ?? null;
}

export function getNurseryContractById(id: string): NurseryContract | null {
  return getOwnerState().contracts.find((c) => c.id === id) ?? null;
}

export function getOwnerWorkOrderById(orderId: string): OwnerWorkOrder | null {
  return getOwnerState().workOrders.find((w) => w.orderId === orderId) ?? null;
}

export function getBookableSlotsForCustomer(params: {
  scale: ProjectScale;
  leadDays: number;
  setupDays?: number;
  setupHours?: number;
  daysAhead?: number;
}): Array<{
  date: string;
  weekday: string;
  displayDate: string;
  slots: Array<{
    slotId: string;
    label: string;
    availableGardeners: number;
    recommended: boolean;
    available: boolean;
  }>;
}> {
  const state = getOwnerState();
  const rankMap: Record<ProjectScale, number> = { small: 1, medium: 2, large: 3 };
  const requiredRank = rankMap[params.scale] || 1;
  const eligibleGardeners = state.gardeners.filter(
    (g) => g.status === 'active' && rankMap[g.maxScale] >= requiredRank
  );
  const startDay = Math.max(1, Math.min(7, Math.round(params.leadDays || 2)));
  const count = Math.max(4, Math.min(12, Math.round(params.daysAhead || 7)));
  const setupDays =
    typeof params.setupDays === 'number' && Number.isFinite(params.setupDays) && params.setupDays > 0
      ? params.setupDays
      : params.scale === 'large'
        ? 1.5
        : params.scale === 'medium'
          ? 1
          : 0.5;
  const requiresFullDay = setupDays >= 1;
  const durationLabel =
    setupDays <= 0.5
      ? '4 hrs'
      : setupDays === 1
        ? '8 hrs'
        : setupDays === 1.5
          ? '1.5 days'
          : `${setupDays} days`;

  const results = [];
  for (let i = 0; i < count; i++) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + startDay + i);
    const iso = d.toISOString().split('T')[0];
    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
    const weekday = d.toLocaleDateString('en-IN', { weekday: 'short' });
    const displayDate = d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
    });

    const fullDayCount = eligibleGardeners.filter((g) => {
      const entry = state.availability.find(
        (a) => a.gardenerId === g.id && a.date === iso
      );
      if (!entry) return true;
      return entry.status === 'available';
    }).length;

    const morningCount = eligibleGardeners.filter((g) => {
      const entry = state.availability.find(
        (a) => a.gardenerId === g.id && a.date === iso
      );
      if (!entry) return true;
      if (entry.status === 'available') return true;
      if (entry.status === 'half_day' && entry.shift === 'Morning') return true;
      return false;
    }).length;

    const afternoonCount = eligibleGardeners.filter((g) => {
      const entry = state.availability.find(
        (a) => a.gardenerId === g.id && a.date === iso
      );
      if (!entry) return true;
      if (entry.status === 'available') return true;
      if (entry.status === 'half_day' && entry.shift === 'Afternoon') return true;
      return false;
    }).length;

    const slots = requiresFullDay
      ? [
          {
            slotId: `${iso}_${setupDays > 1 ? 'multiday' : 'fullday'}`,
            label:
              setupDays > 1
                ? isWeekend
                  ? `Weekend Multi-Day Start (9:30 AM – 5:30 PM · ${durationLabel})`
                  : `Multi-Day Start (9:00 AM – 5:00 PM · ${durationLabel})`
                : isWeekend
                  ? `Weekend Full Day (9:30 AM – 5:30 PM · ${durationLabel})`
                  : `Full Day (9:00 AM – 5:00 PM · ${durationLabel})`,
            availableGardeners: fullDayCount,
            recommended: i === 0 && fullDayCount > 0,
            available: fullDayCount > 0,
          },
        ]
      : isWeekend
        ? [
            {
              slotId: `${iso}_weekend_morning`,
              label: `Weekend Morning (9:30 AM – 1:30 PM · ${durationLabel})`,
              availableGardeners: morningCount,
              recommended: i === 0 && morningCount > 0,
              available: morningCount > 0,
            },
            {
              slotId: `${iso}_weekend_afternoon`,
              label: `Weekend Afternoon (2:00 PM – 6:00 PM · ${durationLabel})`,
              availableGardeners: afternoonCount,
              recommended: i === 0 && morningCount === 0 && afternoonCount > 0,
              available: afternoonCount > 0,
            },
          ]
        : [
            {
              slotId: `${iso}_morning`,
              label: `Morning (9:00 AM – 1:00 PM · ${durationLabel})`,
              availableGardeners: morningCount,
              recommended: i === 0 && morningCount > 0,
              available: morningCount > 0,
            },
            {
              slotId: `${iso}_afternoon`,
              label: `Afternoon (2:00 PM – 6:00 PM · ${durationLabel})`,
              availableGardeners: afternoonCount,
              recommended: i === 0 && morningCount === 0 && afternoonCount > 0,
              available: afternoonCount > 0,
            },
          ];

    results.push({ date: iso, weekday, displayDate, slots });
  }

  return results;
}

// =============================================================================
// Gardener Field Operations Helpers
// =============================================================================

export function getGardenerProfileByAccount(
  accountId: string,
  allowOwnerFallback = false
): OwnerGardener | null {
  const state = getOwnerState();
  const match = state.gardeners.find((g) => g.accountId === accountId);
  if (match) return match;
  if (allowOwnerFallback) {
    return state.gardeners[0] ?? null;
  }
  return null;
}

export function getAuthorizedGardenerOrder(params: {
  orderId: string;
  accountId: string;
  isOwner: boolean;
}): { ok: true; order: OwnerWorkOrder; gardener: OwnerGardener | null } | { ok: false; error: string; status: number } {
  const state = getOwnerState();
  const order = state.workOrders.find((w) => w.orderId === params.orderId);
  if (!order) {
    return { ok: false, error: 'Work order not found.', status: 404 };
  }
  const gardener = getGardenerProfileByAccount(params.accountId, params.isOwner);
  if (!params.isOwner && (!gardener || order.assignedGardenerId !== gardener.id)) {
    return {
      ok: false,
      error: 'You can only view and update work orders assigned to you.',
      status: 403,
    };
  }
  return { ok: true, order, gardener };
}

export function getGardenerWorkspaceSnapshot(params: {
  accountId: string;
  isOwner: boolean;
  deployment: 'dev' | 'uat' | 'prod';
  smsConfigured: boolean;
}): GardenerWorkspaceResponse {
  const state = getOwnerState();
  const gardener = getGardenerProfileByAccount(params.accountId, params.isOwner);
  const today = new Date().toISOString().split('T')[0];

  const workOrders = gardener
    ? state.workOrders
        .filter((w) => w.assignedGardenerId === gardener.id)
        .sort((a, b) => {
          const aDone = a.status === 'Completed' ? 1 : 0;
          const bDone = b.status === 'Completed' ? 1 : 0;
          if (aDone !== bDone) return aDone - bDone;
          return a.deadlineDate.localeCompare(b.deadlineDate);
        })
    : [];

  const availability = gardener
    ? state.availability
        .filter((a) => a.gardenerId === gardener.id && a.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 14)
    : [];

  return {
    gardener,
    workOrders,
    availability,
    deployment: params.deployment,
    smsConfigured: params.smsConfigured,
    stats: {
      assignedCount: workOrders.filter((w) => w.status !== 'Completed' && w.status !== 'Cancelled').length,
      activeTodayCount: workOrders.filter((w) => w.deadlineDate === today && w.status !== 'Completed').length,
      proofsUploadedCount: workOrders.reduce((sum, w) => sum + (w.completionProofs?.length ?? 0), 0),
      completedCount: workOrders.filter((w) => w.status === 'Completed').length,
      estimatedTotalPayout: workOrders.reduce(
        (sum, w) => sum + (w.callSheet?.estimatedPayout ?? Math.round(w.totalAmount * 0.12)),
        0
      ),
    },
  };
}

export function updateGardenerJobProgress(params: {
  orderId: string;
  accountId: string;
  isOwner: boolean;
  stage?: Exclude<GardenerJobStage, 'completed'>;
  checkedItemKeys?: string[];
  porterVan?: GardenerPorterVanInfo | null;
  handoverCareNotes?: string | null;
}): { ok: true; order: OwnerWorkOrder } | { ok: false; error: string; status: number } {
  const auth = getAuthorizedGardenerOrder({
    orderId: params.orderId,
    accountId: params.accountId,
    isOwner: params.isOwner,
  });
  if (!auth.ok) return auth;

  const { order } = auth;
  if (order.status === 'Completed') {
    return { ok: false, error: 'Completed orders are locked and cannot be edited.', status: 400 };
  }

  if (Array.isArray(params.checkedItemKeys)) {
    order.checkedItemKeys = Array.from(
      new Set(params.checkedItemKeys.filter((k) => typeof k === 'string').slice(0, 60))
    );
  }

  if (params.porterVan !== undefined) {
    order.porterVan = params.porterVan
      ? {
          vehicleType: params.porterVan.vehicleType,
          vehicleNumber: params.porterVan.vehicleNumber.trim().slice(0, 24).toUpperCase(),
          driverName: params.porterVan.driverName.trim().slice(0, 80),
          driverPhone: params.porterVan.driverPhone.trim().slice(0, 24),
          nurseryPickupLocation: params.porterVan.nurseryPickupLocation.trim().slice(0, 140),
          loadingNotes: params.porterVan.loadingNotes?.trim().slice(0, 300) || undefined,
          loadedAt: params.porterVan.loadedAt || new Date().toISOString(),
        }
      : null;
  }

  if (params.handoverCareNotes !== undefined) {
    order.handoverCareNotes = params.handoverCareNotes
      ? params.handoverCareNotes.trim().slice(0, 600)
      : null;
  }

  if (params.stage) {
    order.gardenerProgress = params.stage;
    if (params.stage === 'in_transit' || params.stage === 'at_site' || params.stage === 'picked_up_loaded') {
      order.status = 'Site Visit Scheduled';
    } else if (params.stage === 'procurement_requested') {
      order.status = 'Procurement In Progress';
    }
  }

  return { ok: true, order };
}

export function addGardenerSpecialItemRequest(params: {
  orderId: string;
  accountId: string;
  isOwner: boolean;
  item: string;
  category: GardenerSpecialItemRequest['category'];
  quantity: number;
  reason: string;
  urgency: 'normal' | 'urgent';
  requestedByName: string;
}):
  | { ok: true; request: GardenerSpecialItemRequest; order: OwnerWorkOrder }
  | { ok: false; error: string; status: number } {
  const auth = getAuthorizedGardenerOrder({
    orderId: params.orderId,
    accountId: params.accountId,
    isOwner: params.isOwner,
  });
  if (!auth.ok) return auth;

  const { order } = auth;
  const cleanItem = params.item.trim().slice(0, 120);
  if (!cleanItem) {
    return { ok: false, error: 'Please specify the item name to procure.', status: 400 };
  }

  const reqRecord: GardenerSpecialItemRequest = {
    id: `REQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    item: cleanItem,
    category: params.category,
    quantity: Math.max(1, Math.min(200, Math.round(Number(params.quantity) || 1))),
    reason: params.reason.trim().slice(0, 300) || 'Requested based on customer site notes',
    urgency: params.urgency === 'urgent' ? 'urgent' : 'normal',
    status: 'pending',
    requestedAt: new Date().toISOString(),
    requestedBy: params.requestedByName.trim().slice(0, 80) || 'Gardener',
  };

  if (!Array.isArray(order.specialItemRequests)) {
    order.specialItemRequests = [];
  }
  order.specialItemRequests.unshift(reqRecord);

  if (order.status !== 'Completed') {
    order.gardenerProgress = 'procurement_requested';
    order.status = 'Procurement In Progress';
  }

  getOwnerState().notifications.unshift({
    id: `notif_${crypto.randomBytes(5).toString('hex')}`,
    type: 'gardener_procurement_request',
    title: `Procurement request on ${order.orderId} (${reqRecord.urgency})`,
    body: `${reqRecord.requestedBy} requested ${reqRecord.quantity}× ${reqRecord.item} (${reqRecord.category.replace('_', ' ')}). Reason: ${reqRecord.reason}`,
    relatedOrderId: order.orderId,
    read: false,
    createdAt: new Date().toISOString(),
  });

  return { ok: true, request: reqRecord, order };
}

export function addGardenerCompletionProof(params: {
  orderId: string;
  accountId: string;
  isOwner: boolean;
  proof: Omit<GardenerCompletionProof, 'id' | 'capturedAt'>;
}):
  | { ok: true; proof: GardenerCompletionProof; order: OwnerWorkOrder }
  | { ok: false; error: string; status: number } {
  const auth = getAuthorizedGardenerOrder({
    orderId: params.orderId,
    accountId: params.accountId,
    isOwner: params.isOwner,
  });
  if (!auth.ok) return auth;

  const { order } = auth;
  if (order.status === 'Completed') {
    return { ok: false, error: 'Order is already completed and locked.', status: 400 };
  }

  const proofs = Array.isArray(order.completionProofs) ? order.completionProofs : [];
  if (proofs.length >= 12) {
    return { ok: false, error: 'Maximum of 12 completion photos/videos per order reached.', status: 400 };
  }

  const record: GardenerCompletionProof = {
    ...params.proof,
    id: `PRF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    capturedAt: new Date().toISOString(),
  };
  proofs.unshift(record);
  order.completionProofs = proofs;

  const photoCount = proofs.filter((p) => p.mediaType === 'image').length;
  if (photoCount >= MIN_COMPLETION_PHOTOS) {
    if (
      !order.gardenerProgress ||
      order.gardenerProgress === 'at_site' ||
      order.gardenerProgress === 'in_transit' ||
      order.gardenerProgress === 'picked_up_loaded' ||
      order.gardenerProgress === 'assigned'
    ) {
      order.gardenerProgress = 'awaiting_otp';
    }
  } else if (
    !order.gardenerProgress ||
    order.gardenerProgress === 'in_transit' ||
    order.gardenerProgress === 'picked_up_loaded' ||
    order.gardenerProgress === 'assigned'
  ) {
    order.gardenerProgress = 'at_site';
  }

  return { ok: true, proof: record, order };
}

export function removeGardenerCompletionProof(params: {
  orderId: string;
  proofId: string;
  accountId: string;
  isOwner: boolean;
}): { ok: true; order: OwnerWorkOrder } | { ok: false; error: string; status: number } {
  const auth = getAuthorizedGardenerOrder({
    orderId: params.orderId,
    accountId: params.accountId,
    isOwner: params.isOwner,
  });
  if (!auth.ok) return auth;

  const { order } = auth;
  if (order.status === 'Completed') {
    return { ok: false, error: 'Cannot delete proof after customer OTP completion.', status: 400 };
  }

  order.completionProofs = (order.completionProofs || []).filter(
    (p) => p.id !== params.proofId
  );
  const remainingPhotos = order.completionProofs.filter((p) => p.mediaType === 'image').length;
  if (remainingPhotos < MIN_COMPLETION_PHOTOS && order.gardenerProgress === 'awaiting_otp') {
    order.gardenerProgress = 'at_site';
  }
  return { ok: true, order };
}

export function markOrderCompletedViaOtp(params: {
  orderId: string;
  verifiedAt: string;
  handoverCareNotes?: string | null;
}): OwnerWorkOrder | null {
  const state = getOwnerState();
  const order = state.workOrders.find((w) => w.orderId === params.orderId);
  if (!order) return null;

  const wasAlreadyCompleted = order.status === 'Completed';
  order.status = 'Completed';
  order.gardenerProgress = 'completed';
  order.completionOtpVerified = true;
  order.completionOtpVerifiedAt = params.verifiedAt;
  order.balanceOnCompletion = 0;
  if (params.handoverCareNotes?.trim()) {
    order.handoverCareNotes = params.handoverCareNotes.trim().slice(0, 600);
  }

  if (!wasAlreadyCompleted && order.assignedGardenerId) {
    const gardener = state.gardeners.find((g) => g.id === order.assignedGardenerId);
    if (gardener) {
      gardener.completedJobs += 1;
      gardener.updatedAt = params.verifiedAt;
    }
  }

  state.notifications.unshift({
    id: `notif_${crypto.randomBytes(5).toString('hex')}`,
    type: 'work_completed_otp',
    title: `Work Completed & OTP Verified (${order.orderId})`,
    body: `${order.assignedGardenerName || 'Gardener'} completed "${order.optionTitle}" for ${order.customerName}. Customer verified completion via OTP with ${order.completionProofs?.length ?? 0} proof file(s).`,
    relatedOrderId: order.orderId,
    read: false,
    createdAt: params.verifiedAt,
  });

  return order;
}


