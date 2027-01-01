export type PlacementZone = 'hanging' | 'railing' | 'floor';

export interface BeforeAfterArtifact {
  id: string;
  type: 'before_after';
  title: string;
  summary: string;
  beforeImageUrl: string;
  afterImageUrl: string;
  editInstructions: string;
  preservedElements: string[];
}

export interface PlantRecommendation {
  speciesId?: string;
  name: string;
  botanicalName: string;
  placement: PlacementZone;
  lightNeed: string;
  watering: string;
  potSuggestion: string;
  whyItFits: string;
  avgVendorPrice?: number | null;
  minVendorPrice?: number | null;
  ownerPrice?: number | null;
  effectivePrice?: number | null;
  vendorListingCount?: number;
  pricedListingCount?: number;
  priceSource?: 'owner_override' | 'vendor_min' | 'vendor_average' | 'estimated';
}

export interface CostLineItem {
  item: string;
  category: 'plant' | 'planter' | 'lighting' | 'soil_care' | 'decor' | 'labor';
  placement: PlacementZone | 'general';
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  notes?: string;
  excluded?: boolean;
  speciesId?: string;
  priceSource?: 'owner_override' | 'vendor_min' | 'vendor_average' | 'estimated';
}

export interface EnvironmentConditions {
  lightCondition: string;
  waterFrequency: 'any' | 'low' | 'moderate' | 'high';
  humidityNeed: 'any' | 'low' | 'medium' | 'high';
  difficulty: 'any' | 'beginner' | 'intermediate' | 'expert';
  petSafeOnly: boolean;
}

export type SpaceMeasureUnit = 'ft' | 'm';
export type SpaceMeasureMethod = 'ar_webxr' | 'camera_scale' | 'manual';

export interface SpaceDimensions {
  lengthFt: number;
  widthFt: number;
  heightFt: number | null;
  areaSqFt: number;
  displayUnit: SpaceMeasureUnit;
  method: SpaceMeasureMethod;
  measuredAt: string;
}

export interface WeatherEnvironmentSnapshot {
  lat: number;
  lng: number;
  locationLabel?: string;
  tempC: number;
  tempMaxC: number;
  humidityPct: number;
  cloudCoverPct: number;
  sunshineHours: number;
  uvIndexMax: number;
  rainMm: number;
  conditionKind: 'sunny' | 'partly_cloudy' | 'cloudy' | 'rainy';
  conditionLabel: string;
  suggestedConditions: Pick<
    EnvironmentConditions,
    'lightCondition' | 'waterFrequency' | 'humidityNeed'
  >;
  source: 'open-meteo';
  fetchedAt: string;
}

export interface CareMaterialVendorListing {
  listingId: string;
  productName: string;
  potOrBagSize: string | null;
  price: number | null;
  sourceUrl: string;
  vendorStoreId: string;
}

export interface CareMaterialRecommendation {
  tag: string;
  name: string;
  packSize: string;
  role: 'growing_media' | 'drainage' | 'nutrition' | 'pest_care' | 'support';
  whyNeeded: string;
  usageTip: string;
  matchedPlants: string[];
  unitPrice: number;
  currencyCode: string;
  currencySymbol: string;
  priceSource: 'vendor_average' | 'estimated';
  vendorListingCount: number;
  pricedListingCount: number;
  sampleVendorListings: CareMaterialVendorListing[];
}

export interface LandscapePerspectiveView {
  angleIndex: number;
  label: string;
  beforeImageUrl: string;
  afterImageUrl?: string;
  imageError?: string;
}

export interface LandscapeOptionItem {
  id: string;
  optionNumber: number;
  title: string;
  styleLabel: string;
  layoutFocus?: string;
  tagline: string;
  summary: string;
  beforeImageUrl: string;
  afterImageUrl?: string;
  imageError?: string;
  visualEditPrompt: string;
  perspectiveViews?: LandscapePerspectiveView[];
  estimatedSetupTime: string;
  maintenanceLevel: 'Low' | 'Moderate' | 'Lush Care';
  currencyCode: string;
  currencySymbol: string;
  plants: Array<{
    speciesId?: string;
    name: string;
    botanicalName?: string;
    placement: PlacementZone;
    quantity: number;
    potPairing: string;
    unitPrice?: number;
    totalPrice?: number;
    avgVendorPrice?: number | null;
    minVendorPrice?: number | null;
    ownerPrice?: number | null;
    effectivePrice?: number | null;
    vendorListingCount?: number;
    pricedListingCount?: number;
    priceSource?: 'owner_override' | 'vendor_min' | 'vendor_average' | 'estimated';
    recommendedSupplyTags?: string[];
    watering?: string;
    fertilizer?: string;
    sunlightCare?: string;
    maintenanceNeeded?: string;
  }>;
  decorItems: Array<{
    name: string;
    category: 'planter' | 'lighting' | 'decor' | 'soil_care';
    quantity: number;
    unitPrice?: number;
    totalPrice?: number;
    details?: string;
  }>;
  costItems: CostLineItem[];
  estimatedTotal: number;
  tokenDepositAmount: number;
}

export interface LandscapeOptionsArtifact {
  id: string;
  type: 'landscape_options';
  title: string;
  city: string;
  lightCondition: string;
  environmentConditions?: EnvironmentConditions;
  spaceDimensions?: SpaceDimensions | null;
  climateNote: string;
  userRequestSummary: string;
  beforeImageUrl: string;
  additionalBeforeImageUrls?: string[];
  options: LandscapeOptionItem[];
}

export interface DesignPlanArtifact {
  id: string;
  type: 'design_plan';
  title: string;
  city: string;
  climateNote: string;
  lightCondition: string;
  environmentConditions?: EnvironmentConditions;
  spaceDimensions?: SpaceDimensions | null;
  constraintsSummary: string;
  currencyCode: string;
  currencySymbol: string;
  layoutIdeas: string[];
  plants: {
    hanging: PlantRecommendation[];
    railing: PlantRecommendation[];
    floor: PlantRecommendation[];
  };
  costItems: CostLineItem[];
  subtotal: number;
  estimatedTotal: number;
  budgetFitNote: string;
}

export interface NurseryPlace {
  id: string;
  name: string;
  formattedAddress: string;
  shortAddress?: string;
  rating?: number;
  userRatingCount?: number;
  location: {
    lat: number;
    lng: number;
  };
  openNow?: boolean;
  googleMapsUri?: string;
  websiteUri?: string;
  phoneNumber?: string;
  aiTip: string;
  bestFor: string;
}

export interface NurseryMapArtifact {
  id: string;
  type: 'nursery_map';
  title: string;
  locationQuery: string;
  center: {
    lat: number;
    lng: number;
  };
  nurseries: NurseryPlace[];
  quotaExceeded?: boolean;
}

export type ChatArtifact =
  | LandscapeOptionsArtifact
  | BeforeAfterArtifact
  | DesignPlanArtifact
  | NurseryMapArtifact;

export interface ToolExecutionTrace {
  name:
    | 'generateLandscapeOptions'
    | 'editBalconyImage'
    | 'generateDesignPlan'
    | 'findLocalNurseries';
  status: 'success' | 'error';
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageUrl?: string;
  artifacts?: ChatArtifact[];
  toolTraces?: ToolExecutionTrace[];
  error?: string;
  createdAt: string;
}

export interface SavedDesignSnapshot {
  id: string;
  savedAt: string;
  title: string;
  city?: string;
  beforeAfter?: BeforeAfterArtifact;
  designPlan?: DesignPlanArtifact;
  selectedOption?: LandscapeOptionItem;
}

export interface DispatchedWorkOrder {
  orderId: string;
  status: 'Token Paid — Dispatched to Gardener' | 'Site Visit Scheduled';
  createdAt: string;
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
  totalAmount: number;
  tokenPaid: number; // Gross 20% token deposit
  designPassId?: string | null;
  designPassCredit?: number; // Refunded ₹499 design pass credited toward booking
  netTokenPaid?: number; // Cash charged at booking (tokenPaid - designPassCredit)
  balanceOnCompletion: number;
  leadDays?: number; // Y days until gardener arrives with items
  setupDays?: number;
  setupTimeLabel?: string; // Z setup duration label
  contractAccepted?: boolean;
  contractAcceptedAt?: string;
  notificationChannels?: {
    whatsapp: 'sent' | 'sandbox' | 'failed' | 'skipped';
    email: 'sent' | 'queued_no_smtp' | 'missing_email';
    sms: 'sent' | 'queued_no_provider';
  };
  feedbackSubmitted?: boolean;
  appliedOfferId?: string | null;
  appliedOfferCode?: string | null;
  appliedOfferTitle?: string | null;
  offerDiscountAmount?: number;
  setupFeeWaived?: boolean;
  freePlantsBonusSummary?: string | null;
  originalSubtotal?: number;
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
  hasImage?: boolean;
}

export interface PersistedGenerationOptionSummary {
  id: string;
  optionNumber: number;
  title: string;
  styleLabel: string;
  tagline: string;
  maintenanceLevel: string;
  currencyCode: string;
  currencySymbol: string;
  estimatedTotal: number;
  tokenDepositAmount: number;
  plantCount: number;
  decorCount: number;
  excludedItems: string[];
}

export interface PersistedGenerationRecord {
  id: string;
  visitorId: string;
  userId?: string | null;
  uploadedPhotoId?: string | null;
  prompt: string;
  assistantReply: string;
  city: string;
  lightCondition: string;
  artifactType: 'landscape_options' | 'before_after' | 'design_plan' | 'chat_only';
  title: string;
  optionCount: number;
  optionsSummary: PersistedGenerationOptionSummary[];
  beforeImagePreview?: string;
  afterImagePreview?: string;
  draftStatus?: 'draft' | 'booked';
  bookedOrderId?: string | null;
  climateNote?: string;
  environmentConditions?: EnvironmentConditions | null;
  spaceDimensions?: SpaceDimensions | null;
  createdAtMs: number;
  updatedAtMs?: number;
}

export interface PersistedUploadedPhoto {
  id: string;
  visitorId: string;
  userId?: string | null;
  source: 'upload' | 'sample';
  fileName: string;
  mimeType: string;
  city: string;
  lightCondition: string;
  imagePreview: string;
  width?: number;
  height?: number;
  createdAtMs: number;
}

export interface PersistedGeneratedView {
  id: string;
  visitorId: string;
  userId?: string | null;
  generationId: string;
  optionNumber: number;
  title: string;
  styleLabel: string;
  layoutFocus?: string;
  tagline?: string;
  summary?: string;
  visualEditPrompt?: string;
  estimatedSetupTime?: string;
  maintenanceLevel?: 'Low' | 'Moderate' | 'Lush Care';
  city: string;
  lightCondition: string;
  beforeImagePreview?: string;
  afterImagePreview?: string;
  currencyCode: string;
  currencySymbol: string;
  estimatedTotal: number;
  tokenDepositAmount: number;
  plants: LandscapeOptionItem['plants'];
  decorItems: LandscapeOptionItem['decorItems'];
  costItems: CostLineItem[];
  createdAtMs: number;
}

export interface PersistedSelectedDesign {
  id: string;
  visitorId: string;
  userId?: string | null;
  generationId?: string | null;
  viewId?: string | null;
  optionNumber: number;
  title: string;
  styleLabel: string;
  viewMode: 'full' | 'compare';
  city: string;
  lightCondition: string;
  beforeImagePreview?: string;
  afterImagePreview?: string;
  currencyCode: string;
  currencySymbol: string;
  estimatedTotal: number;
  tokenDepositAmount: number;
  excludedItems: string[];
  costItems: CostLineItem[];
  plants: LandscapeOptionItem['plants'];
  decorItems: LandscapeOptionItem['decorItems'];
  createdAtMs: number;
  updatedAtMs: number;
}

export type UserRole = 'owner' | 'gardener' | 'customer' | 'tech';

export interface AuthenticatedUser {
  id: string;
  phone: string;
  role: UserRole;
  name: string;
  email: string | null;
  emailVerified: boolean;
  whatsappOptIn: boolean;
  environmentConditions?: EnvironmentConditions;
  spaceDimensions?: SpaceDimensions | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string;
}

export interface DevTestAccountPreview {
  role: UserRole;
  label: string;
  name: string;
  phone: string;
  description: string;
}

export type DeploymentStage = 'dev' | 'uat' | 'prod';

export interface AuthStateResponse {
  user: AuthenticatedUser | null;
  deployment: DeploymentStage;
  mode: 'development' | 'production';
  smsProvider: 'dev' | 'twilio' | 'msg91' | 'webhook' | 'unconfigured';
  devTestOtpHint?: string;
  testAccounts?: DevTestAccountPreview[];
}

export interface CustomerDesignPassView {
  passId: string;
  photoKey: string;
  photoLabel: string;
  feePaid: number;
  currencyCode: string;
  currencySymbol: string;
  modificationsUsed: number;
  freeModificationsLimit: number;
  extraModificationsPurchased: number;
  unlimitedModifications: boolean;
  extraFeesPaid: number;
  status: 'active' | 'redeemed';
  redeemedOrderId?: string;
  paymentMethod: 'UPI' | 'Card' | 'NetBanking';
  createdAt: string;
  updatedAt: string;
  originalFee?: number;
  appliedOfferId?: string | null;
  appliedOfferCode?: string | null;
  appliedOfferTitle?: string | null;
}

export interface BookableSlotOption {
  date: string; // YYYY-MM-DD
  weekday: string;
  displayDate: string;
  slots: Array<{
    slotId: string;
    label: string;
    availableGardeners: number;
    recommended: boolean;
    available: boolean;
  }>;
}

export type WhatsAppMessageDirection = 'outbound' | 'inbound';

export type WhatsAppMessageStatus = 'sent' | 'delivered' | 'read' | 'sandbox' | 'failed';

export type WhatsAppTemplateType =
  | 'general_update'
  | 'order_confirmation'
  | 'invoice_delivery'
  | 'site_visit_update'
  | 'welcome_message';

export interface WhatsAppMessageRecord {
  id: string;
  accountId: string | null;
  phone: string;
  recipientName: string;
  direction: WhatsAppMessageDirection;
  messageType: 'text' | 'template';
  templateName?: WhatsAppTemplateType;
  body: string;
  status: WhatsAppMessageStatus;
  mode: 'live' | 'sandbox';
  externalMessageId?: string;
  error?: string;
  waMeLink?: string;
  relatedOrderId?: string;
  sentByRole: UserRole | 'system' | 'customer';
  createdAt: string;
}

export interface WhatsAppStatusInfo {
  configured: boolean;
  mode: 'live' | 'sandbox';
  apiVersion: string;
  phoneNumberConfigured: boolean;
  webhookConfigured: boolean;
  businessAccountConfigured: boolean;
}

// =============================================================================
// Owner Operations Console Types
// =============================================================================

export type ProjectScale = 'small' | 'medium' | 'large';

export type AvailabilityStatus = 'available' | 'booked' | 'on_leave' | 'half_day';

export type PaymentModel = 'monthly_salary' | 'per_project' | 'daily_wage';

export interface GardenerPaymentTerms {
  model: PaymentModel;
  monthlySalary?: number;
  dailyWage?: number;
  commissionPercent?: number;
  paymentCycle: string;
  advancePolicy: string;
  payoutMethod: 'Bank Transfer' | 'UPI' | 'Cheque';
  accountLabel: string;
  notes?: string;
}

export interface OwnerGardener {
  id: string;
  accountId: string;
  name: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  skills: string[];
  experienceYears: number;
  maxScale: ProjectScale;
  aadhaarMasked: string;
  panMasked: string;
  kycVerified: boolean;
  status: 'active' | 'inactive';
  rating: number;
  completedJobs: number;
  paymentTerms: GardenerPaymentTerms;
  joinedAt: string;
  updatedAt: string;
}

export interface GardenerAvailabilityEntry {
  id: string;
  gardenerId: string;
  date: string; // YYYY-MM-DD
  status: AvailabilityStatus;
  shift: 'Full Day' | 'Morning' | 'Afternoon';
  orderId?: string;
  note?: string;
  updatedAt: string;
}

export type NurseryCategory =
  | 'Plants'
  | 'Planters & Pots'
  | 'Soil & Compost'
  | 'Fertilizers'
  | 'Artificial Grass'
  | 'Mixed Wholesaler';

export interface NurseryCatalogItem {
  id: string;
  name: string;
  category:
    | 'plants'
    | 'pots'
    | 'potting_soil'
    | 'compost'
    | 'fertilizers'
    | 'artificial_grass'
    | 'decor'
    | 'lighting';
  unit: string;
  agreedUnitPrice: number;
  availableQty: number;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
}

export interface NurseryContract {
  id: string;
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
  status: 'active' | 'pending' | 'expired';
  notes?: string;
  catalog: NurseryCatalogItem[];
  createdAt: string;
  updatedAt: string;
}

export interface JobCallSheet {
  callSheetId: string;
  orderId: string;
  gardenerId: string;
  gardenerName: string;
  gardenerPhone: string;
  projectTitle: string;
  scale: ProjectScale;
  customerName: string;
  customerPhone: string;
  siteAddress: string;
  deadlineDate: string;
  visitSlot: string;
  checklist: string[];
  materialsSummary: Array<{
    item: string;
    category: string;
    quantity: number;
  }>;
  supervisorNotes: string;
  estimatedPayout: number;
  whatsappStatus: 'sent' | 'sandbox' | 'failed' | 'not_sent';
  waMeLink?: string;
  dispatchedAt: string;
}

export type GardenerJobStage =
  | 'assigned'
  | 'procurement_requested'
  | 'picked_up_loaded'
  | 'in_transit'
  | 'at_site'
  | 'awaiting_otp'
  | 'completed';

export interface GardenerPorterVanInfo {
  vehicleType: 'Porter Mini Truck' | 'Tata Ace' | '3-Wheeler Tempo' | 'SUV / Van';
  vehicleNumber: string;
  driverName: string;
  driverPhone: string;
  nurseryPickupLocation: string;
  loadingNotes?: string;
  loadedAt?: string;
}

export interface GardenerSpecialItemRequest {
  id: string;
  item: string;
  category:
    | 'plants'
    | 'pots'
    | 'potting_soil'
    | 'compost'
    | 'fertilizers'
    | 'artificial_grass'
    | 'decor'
    | 'lighting';
  quantity: number;
  reason: string;
  urgency: 'normal' | 'urgent';
  status: 'pending' | 'approved' | 'procured';
  requestedAt: string;
  requestedBy: string;
}

export const MIN_COMPLETION_PHOTOS = 3;

export interface GardenerCompletionProof {
  id: string;
  mediaType: 'image' | 'video';
  fileName: string;
  mimeType: string;
  dataUrl: string;
  caption?: string;
  capturedAt: string;
}

export interface OwnerWorkOrder {
  orderId: string;
  source: 'customer_studio' | 'manual';
  status:
    | 'New — Unassigned'
    | 'Assigned — Call Sheet Sent'
    | 'Procurement In Progress'
    | 'Site Visit Scheduled'
    | 'Completed'
    | 'Cancelled';
  createdAt: string;
  deadlineDate: string;
  preferredSlot: string;
  city: string;
  optionTitle: string;
  styleLabel: string;
  scale: ProjectScale;
  beforeImageUrl?: string;
  afterImageUrl?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  siteAddress: string;
  specialNotes?: string;
  paymentMethod: 'UPI' | 'Card' | 'NetBanking';
  currencyCode: string;
  currencySymbol: string;
  items: CostLineItem[];
  totalAmount: number;
  tokenPaid: number;
  balanceOnCompletion: number;
  assignedGardenerId?: string | null;
  assignedGardenerName?: string | null;
  callSheet?: JobCallSheet | null;
  procurementOrderIds: string[];
  notificationRead: boolean;
  gardenerProgress?: GardenerJobStage;
  checkedItemKeys?: string[];
  porterVan?: GardenerPorterVanInfo | null;
  specialItemRequests?: GardenerSpecialItemRequest[];
  completionProofs?: GardenerCompletionProof[];
  completionOtpSentAt?: string | null;
  completionOtpVerified?: boolean;
  completionOtpVerifiedAt?: string | null;
  handoverCareNotes?: string | null;
}

export interface GardenerWorkspaceResponse {
  gardener: OwnerGardener | null;
  workOrders: OwnerWorkOrder[];
  availability: GardenerAvailabilityEntry[];
  deployment: DeploymentStage;
  smsConfigured: boolean;
  stats: {
    assignedCount: number;
    activeTodayCount: number;
    proofsUploadedCount: number;
    completedCount: number;
    estimatedTotalPayout: number;
  };
}

export interface PlantPricingRow {
  speciesId: string;
  commonName: string;
  botanicalName: string | null;
  difficulty: string | null;
  waterFrequency: string | null;
  petSafe: boolean | null;
  balconySuitable: boolean | null;
  vendorListingCount: number;
  pricedListingCount: number;
  liveMinVendorPrice: number | null;
  liveMaxVendorPrice: number | null;
  minVendorPrice: number | null;
  ownerPrice: number | null;
  effectivePrice: number | null;
  priceSource: 'owner_override' | 'vendor_min' | 'none';
  currency: string;
  notes: string | null;
  updatedBy: string | null;
  syncedAt: string | null;
  updatedAt: string | null;
}

export interface PlantPricingListResponse {
  rows: PlantPricingRow[];
  summary: {
    total: number;
    overridden: number;
    vendorMin: number;
    unpriced: number;
  };
}


export interface ProcurementLineItem {
  item: string;
  category:
    | 'plants'
    | 'pots'
    | 'potting_soil'
    | 'compost'
    | 'fertilizers'
    | 'artificial_grass'
    | 'decor'
    | 'lighting';
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  notes?: string;
}

export interface ProcurementOrder {
  poId: string;
  workOrderId: string;
  nurseryContractId: string;
  nurseryName: string;
  nurseryPhone: string;
  isSplitFallback: boolean;
  deadlineDate: string;
  status: 'draft' | 'sent' | 'confirmed' | 'delivered' | 'cancelled';
  items: ProcurementLineItem[];
  subtotal: number;
  discountPercent: number;
  totalAmount: number;
  paymentTerms: string;
  whatsappStatus: 'sent' | 'sandbox' | 'failed' | 'not_sent';
  waMeLink?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type MaterialInvoiceCategory =
  | 'plants'
  | 'pots'
  | 'potting_soil'
  | 'compost'
  | 'fertilizers'
  | 'artificial_grass'
  | 'lighting'
  | 'decor'
  | 'labor';

export interface MaterialsInvoiceItem {
  id: string;
  description: string;
  category: MaterialInvoiceCategory;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
}

export interface MaterialsInvoice {
  invoiceId: string;
  workOrderId?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  city: string;
  issueDate: string;
  dueDate: string;
  status: 'draft' | 'sent' | 'paid';
  currencySymbol: string;
  items: MaterialsInvoiceItem[];
  subtotal: number;
  taxPercent: number;
  taxAmount: number;
  deliveryFee: number;
  grandTotal: number;
  notes?: string;
  whatsappStatus?: 'sent' | 'sandbox' | 'failed' | 'not_sent';
  waMeLink?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerFeedback {
  id: string;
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
  createdAt: string;
}

export interface OwnerNotification {
  id: string;
  type:
    | 'new_work_order'
    | 'email_dispatched'
    | 'procurement_update'
    | 'feedback_received'
    | 'gardener_procurement_request'
    | 'work_completed_otp';
  title: string;
  body: string;
  relatedOrderId?: string;
  read: boolean;
  createdAt: string;
}

export interface OwnerSalesMetrics {
  totalOrders: number;
  openOrders: number;
  completedOrders: number;
  totalRevenue: number;
  tokenCollected: number;
  pendingBalance: number;
  materialSpend: number;
  gardenerPayrollCommitment: number;
  grossProfit: number;
  grossMarginPercent: number;
  activeWholesalers: number;
  spendByCategory: Array<{ category: string; label: string; amount: number }>;
  monthlySeries: Array<{ month: string; revenue: number; cost: number }>;
}

export interface OwnerFeedbackStats {
  totalReviews: number;
  averageRating: number;
  recommendPercent: number;
  onTimePercent: number;
  featuredCount: number;
  distribution: Array<{ stars: number; count: number; percent: number }>;
}

export type MarketingOfferType =
  | 'first_n_free_design'
  | 'free_design_and_setup'
  | 'free_plants_bonus'
  | 'discount_percent'
  | 'discount_flat'
  | 'launch_offer';

export interface MarketingOffer {
  id: string;
  title: string;
  description: string;
  code: string;
  type: MarketingOfferType;
  enabled: boolean;
  autoApply: boolean;
  newCustomersOnly: boolean;
  waiveDesignPassFee: boolean;
  waiveSetupFee: boolean;
  freePlantsBonusCount?: number;
  freePlantsBonusLabel?: string;
  discountPercent?: number;
  discountFlatAmount?: number;
  minOrderValue?: number;
  maxDiscountAmount?: number;
  maxTotalRedemptions: number;
  usedRedemptions: number;
  validFrom?: string;
  validUntil?: string;
  badgeLabel?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicMarketingOffer {
  id: string;
  title: string;
  description: string;
  code: string;
  type: MarketingOfferType;
  autoApply: boolean;
  newCustomersOnly: boolean;
  waiveDesignPassFee: boolean;
  waiveSetupFee: boolean;
  freePlantsBonusCount?: number;
  freePlantsBonusLabel?: string;
  discountPercent?: number;
  discountFlatAmount?: number;
  minOrderValue?: number;
  maxDiscountAmount?: number;
  maxTotalRedemptions: number;
  remainingRedemptions: number;
  badgeLabel?: string;
  validUntil?: string;
}

export interface OfferRedemptionRecord {
  id: string;
  offerId: string;
  offerTitle: string;
  offerCode: string;
  redemptionType: 'design_pass' | 'order';
  customerName: string;
  phoneMasked: string;
  phoneKey: string;
  addressKey: string;
  city: string;
  discountAmount: number;
  bonusSummary?: string;
  relatedId: string;
  createdAt: string;
}

export interface OfferEvaluationResult {
  eligible: boolean;
  offer?: PublicMarketingOffer;
  reason?: string;
  discountAmount: number;
  setupFeeWaived: boolean;
  designPassWaived: boolean;
  freePlantsBonusSummary: string | null;
}

export interface OwnerOfferStats {
  totalOffers: number;
  activeOffers: number;
  totalRedemptions: number;
  totalDiscountValue: number;
  freeDesignClaimed: number;
  freeDesignQuota: number;
}

export interface OwnerOverviewResponse {
  gardeners: OwnerGardener[];
  availability: GardenerAvailabilityEntry[];
  contracts: NurseryContract[];
  workOrders: OwnerWorkOrder[];
  procurements: ProcurementOrder[];
  invoices: MaterialsInvoice[];
  feedback: CustomerFeedback[];
  notifications: OwnerNotification[];
  unreadNotifications: number;
  salesMetrics: OwnerSalesMetrics;
  feedbackStats: OwnerFeedbackStats;
  offers: MarketingOffer[];
  offerRedemptions: OfferRedemptionRecord[];
  offerStats: OwnerOfferStats;
  emailConfigured: boolean;
  ownerEmail: string;
}

// =============================================================================
// Technology Persona — Polite Nursery Catalog Scraper & Availability Database
// =============================================================================

export type CatalogItemCategory =
  | 'plant'
  | 'pot'
  | 'soil_mix'
  | 'compost'
  | 'fertilizer'
  | 'seed'
  | 'tool'
  | 'decor'
  | 'other';

export type CatalogAvailabilityStatus =
  | 'In Stock'
  | 'Low Stock'
  | 'Out of Stock'
  | 'Pre-Order'
  | 'Unknown';

export interface CatalogCareTip {
  topic: string;
  guidance: string;
}

export interface CatalogBenefit {
  title: string;
  detail: string;
}

export interface CatalogFaq {
  question: string;
  answer: string;
}

export type VendorDataSourceType = 'scraped' | 'vendor_direct' | 'manual';

export interface VendorStore {
  id: string;
  name: string;
  domain: string;
  websiteUrl: string;
  dataSourceType: VendorDataSourceType;
  isActive: boolean;
  isPreferred: boolean;
  city?: string;
  contactEmail?: string;
  contactPhone?: string;
  paymentTerms?: string;
  deliverySlaDays?: number;
  linkedContractId?: string | null;
  crawlEnabled: boolean;
  maxPagesPerCrawl: number;
  directFeedEndpoint?: string;
  notes?: string;
  lastSyncedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VendorStoreWithStats extends VendorStore {
  itemCount: number;
  inStockCount: number;
  outOfStockCount: number;
  scrapedCount: number;
  directCount: number;
}

export interface ScrapedPlantCatalogItem {
  id: string;
  vendorStoreId: string;
  vendorStoreName: string;
  dataOrigin: VendorDataSourceType;
  sourceUrl: string;
  sourceDomain: string;
  productName: string;
  botanicalName?: string;
  category: CatalogItemCategory;
  breadcrumbs: string[];
  price: number | null;
  mrp?: number | null;
  currency: string;
  potOrBagSize?: string;
  availability: CatalogAvailabilityStatus;
  imageUrl?: string;
  features: string[];
  description: string;
  benefits: CatalogBenefit[];
  careTips: CatalogCareTip[];
  idealSoilMix?: string;
  faqs: CatalogFaq[];
  extractionMethod:
    | 'json_ld'
    | 'dom_structured'
    | 'gemini_ai'
    | 'seed'
    | 'vendor_feed'
    | 'sitemap_index'
    | 'storefront_api';
  scrapedAt: string;
  updatedAt: string;
}

export interface ScraperRunLog {
  id: string;
  vendorStoreId?: string;
  vendorStoreName?: string;
  url: string;
  domain: string;
  status: 'success' | 'blocked_robots' | 'skipped_irrelevant' | 'error';
  httpStatus?: number;
  delayAppliedMs: number;
  proxyUsed: string;
  robotsAllowed: boolean;
  extractionMethod?: ScrapedPlantCatalogItem['extractionMethod'];
  productId?: string;
  productName?: string;
  message: string;
  startedAt: string;
  finishedAt: string;
}

export interface ScraperSettings {
  minDelayMs: number;
  maxDelayMs: number;
  respectRobotsTxt: boolean;
  useAiParser: boolean;
  proxyRotationMode: 'round_robin' | 'random';
  proxyUrls: string[];
}

export interface TechWorkspaceResponse {
  vendorStores: VendorStoreWithStats[];
  catalog: ScrapedPlantCatalogItem[];
  logs: ScraperRunLog[];
  settings: Omit<ScraperSettings, 'proxyUrls'> & {
    proxyCount: number;
    maskedProxies: string[];
    envProxyCount: number;
  };
  stats: {
    totalItems: number;
    inStockCount: number;
    outOfStockCount: number;
    uniqueDomains: number;
    activeVendorStores: number;
    lastScrapedAt: string | null;
  };
  geminiConfigured: boolean;
}
