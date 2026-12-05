export type LightCondition = 'low-light' | 'medium' | 'outdoor';

export type ItemCategory = 'plant' | 'pot' | 'landscape';

export interface SpaceZone {
  id: string;
  name: string;
  purpose: string;
  xPercent: number;
  yPercent: number;
}

export interface SpaceAnalysis {
  lengthFt: number;
  widthFt: number;
  areaSqFt: number;
  heightOrClearanceFt: number;
  surfaceType: string;
  detectedLightCondition: LightCondition;
  lightReason: string;
  spatialSummary: string;
  zones: SpaceZone[];
}

export interface VendorCatalogHighlight {
  name: string;
  category: ItemCategory;
  unitPrice: number;
  unitLabel: string;
  lightFit: LightCondition[];
  climateNote: string;
}

export interface RegionalVendor {
  id: string;
  name: string;
  regionKey: string;
  city: string;
  climateZone: string;
  address: string;
  neighborhood: string;
  specialty: string;
  services: string[];
  rating: string;
  websiteOrMapUrl: string;
  catalogHighlights: VendorCatalogHighlight[];
  source: 'cached-nursery' | 'web-grounded';
  updatedAt: string;
}

export interface GroundingLink {
  title: string;
  uri: string;
}

export interface MapsPlaceLink {
  title: string;
  uri: string;
  reviewSnippets?: string[];
}

export interface RegionalProfile {
  regionKey: string;
  regionLabel: string;
  climateSummary: string;
  hardinessZone: string;
  adaptationGuidance: string;
  vendors: RegionalVendor[];
  groundingLinks: GroundingLink[];
  mapsPlaces?: MapsPlaceLink[];
  cacheHit: boolean;
}

export interface LandscapeLineItem {
  id: string;
  name: string;
  botanicalName?: string;
  category: ItemCategory;
  zoneId: string;
  zoneName: string;
  quantity: number;
  unitLabel: string;
  unitPrice: number;
  vendorId: string;
  vendorName: string;
  vendorAddress: string;
  placementNote: string;
  careNote: string;
}

export interface ZoneGuide {
  zoneId: string;
  zoneName: string;
  xPercent: number;
  yPercent: number;
  recommendationSummary: string;
  itemNames: string[];
}

export interface DesignRecommendation {
  id: string;
  title: string;
  subtitle: string;
  styleTag: string;
  conceptImageUrl: string;
  editedImageUrl?: string;
  climateAdaptationNote: string;
  maintenanceLevel: 'Low' | 'Moderate' | 'Hands-On';
  waterNeed: 'Low' | 'Moderate' | 'Regular';
  zoneGuides: ZoneGuide[];
  items: LandscapeLineItem[];
  estimatedTotal: number;
}

export interface SavedDesign {
  id: string;
  savedAt: string;
  projectName: string;
  photoDataUrl: string;
  editedImageUrl?: string;
  regionLabel: string;
  climateSummary: string;
  dimensions: {
    lengthFt: number;
    widthFt: number;
    areaSqFt: number;
  };
  lightCondition: LightCondition;
  userVision: string;
  design: DesignRecommendation;
  vendors: RegionalVendor[];
}

export interface IndianLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  bcp47: string;
}
