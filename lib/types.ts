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
  name: string;
  botanicalName: string;
  placement: PlacementZone;
  lightNeed: string;
  watering: string;
  potSuggestion: string;
  whyItFits: string;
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
  estimatedSetupTime: string;
  maintenanceLevel: 'Low' | 'Moderate' | 'Lush Care';
  currencyCode: string;
  currencySymbol: string;
  plants: Array<{
    name: string;
    botanicalName?: string;
    placement: PlacementZone;
    quantity: number;
    potPairing: string;
    unitPrice?: number;
    totalPrice?: number;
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
  climateNote: string;
  userRequestSummary: string;
  beforeImageUrl: string;
  options: LandscapeOptionItem[];
}

export interface DesignPlanArtifact {
  id: string;
  type: 'design_plan';
  title: string;
  city: string;
  climateNote: string;
  lightCondition: string;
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
  siteAddress: string;
  preferredDate: string;
  preferredSlot: string;
  specialNotes?: string;
  paymentMethod: 'UPI' | 'Card' | 'NetBanking';
  currencyCode: string;
  currencySymbol: string;
  items: CostLineItem[];
  totalAmount: number;
  tokenPaid: number;
  balanceOnCompletion: number;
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
  createdAtMs: number;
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


