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
  category: 'plant' | 'planter' | 'lighting' | 'soil_care' | 'decor';
  placement: PlacementZone | 'general';
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  notes?: string;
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
  | BeforeAfterArtifact
  | DesignPlanArtifact
  | NurseryMapArtifact;

export interface ToolExecutionTrace {
  name: 'editBalconyImage' | 'generateDesignPlan' | 'findLocalNurseries';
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
  nurseryMap?: NurseryMapArtifact;
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
  hasImage?: boolean;
}
