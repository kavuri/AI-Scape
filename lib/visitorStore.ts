'use client';

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import {
  areSpaceDimensionsEqual,
  sanitizeSpaceDimensions,
} from '@/lib/spaceSizing';
import type {
  BeforeAfterArtifact,
  ChatArtifact,
  CostLineItem,
  DesignPlanArtifact,
  DispatchedWorkOrder,
  EnvironmentConditions,
  LandscapeOptionItem,
  PersistedGeneratedView,
  PersistedGenerationOptionSummary,
  PersistedGenerationRecord,
  PersistedSelectedDesign,
  PersistedUploadedPhoto,
  SavedDesignSnapshot,
  SpaceDimensions,
} from '@/lib/types';

// Schema constraints synchronized verbatim with firebase-blueprint.json & firestore.rules
const VISITOR_ID_REGEX = /^vis_[a-f0-9]{36}$/;
const DOC_ID_SAFE_REGEX = /[^a-zA-Z0-9_\-]/g;
const FALLBACK_VID_STORAGE_KEY = 'ai-scape-visitor-id-v1';

const VALID_LIGHT_CONDITIONS = [
  'low-light',
  'medium indirect light',
  'morning sun',
  'outdoor full sun',
] as const;

type ValidLightCondition = (typeof VALID_LIGHT_CONDITIONS)[number];

export interface VisitorSessionInfo {
  visitorId: string;
  cookieId: string;
  ipAddress: string;
  ipHash: string;
  userAgent: string;
  locale: string;
  city: string;
  coordinates: { lat: number; lng: number } | null;
  lightCondition: ValidLightCondition;
  spaceDimensions: SpaceDimensions | null;
  isReturningVisitor: boolean;
}

export interface VisitorWorkspaceData {
  uploadedPhotos: PersistedUploadedPhoto[];
  generatedViews: PersistedGeneratedView[];
  selectedDesigns: PersistedSelectedDesign[];
  savedDesigns: SavedDesignSnapshot[];
  workOrders: DispatchedWorkOrder[];
  generations: PersistedGenerationRecord[];
}

function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  const s = typeof value === 'string' ? value.trim() : fallback;
  return s.slice(0, maxLen);
}

function sanitizeDocId(raw: string, prefix: string): string {
  const cleaned = raw.replace(DOC_ID_SAFE_REGEX, '-').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${prefix}-${Date.now()}`;
}

function normalizeLightCondition(value: string): ValidLightCondition {
  const trimmed = value.trim();
  if ((VALID_LIGHT_CONDITIONS as readonly string[]).includes(trimmed)) {
    return trimmed as ValidLightCondition;
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes('low')) return 'low-light';
  if (lower.includes('morning')) return 'morning sun';
  if (lower.includes('full') || lower.includes('outdoor')) {
    return 'outdoor full sun';
  }
  return 'medium indirect light';
}

function normalizeMaintenanceLevel(
  value?: string
): 'Low' | 'Moderate' | 'Lush Care' {
  if (value === 'Low' || value === 'Lush Care') return value;
  return 'Moderate';
}

function normalizeCoordinates(
  coords?: { lat: number; lng: number } | null
): { lat: number; lng: number } | null {
  if (
    coords &&
    typeof coords.lat === 'number' &&
    typeof coords.lng === 'number' &&
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng) &&
    coords.lat >= -90 &&
    coords.lat <= 90 &&
    coords.lng >= -180 &&
    coords.lng <= 180
  ) {
    return {
      lat: Number(coords.lat.toFixed(6)),
      lng: Number(coords.lng.toFixed(6)),
    };
  }
  return null;
}

function timestampToMs(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function computeAdjustedOptionPricing(opt: LandscapeOptionItem): {
  estimatedTotal: number;
  tokenDepositAmount: number;
  excludedItems: string[];
} {
  const items = Array.isArray(opt.costItems) ? opt.costItems : [];
  const excludedItems = items
    .filter((c) => c.excluded)
    .map((c) => clampStr(c.item, 80))
    .filter(Boolean)
    .slice(0, 40);

  if (excludedItems.length === 0) {
    return {
      estimatedTotal: Math.max(0, Math.round(Number(opt.estimatedTotal) || 0)),
      tokenDepositAmount: Math.max(
        0,
        Math.round(Number(opt.tokenDepositAmount) || 0)
      ),
      excludedItems: [],
    };
  }

  const excludedSum = items
    .filter((c) => c.excluded)
    .reduce((sum, c) => sum + (Number(c.totalPrice) || 0), 0);
  const adjustedTotal = Math.max(
    0,
    Math.round((Number(opt.estimatedTotal) || 0) - excludedSum)
  );

  let adjustedToken = 0;
  if (adjustedTotal > 0) {
    const raw = adjustedTotal * 0.15;
    if ((opt.currencyCode || 'INR') === 'INR') {
      const rounded = Math.round(raw / 100) * 100;
      adjustedToken = Math.max(500, Math.min(adjustedTotal, rounded || 500));
    } else {
      const rounded = Math.round(raw / 5) * 5;
      adjustedToken = Math.max(15, Math.min(adjustedTotal, rounded || 15));
    }
  }

  return {
    estimatedTotal: adjustedTotal,
    tokenDepositAmount: adjustedToken,
    excludedItems,
  };
}

/**
 * Extracts natural image pixel dimensions from a data URL or image URL.
 */
async function getImageDimensions(
  imageUrl?: string | null
): Promise<{ width?: number; height?: number }> {
  if (
    !imageUrl ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return {};
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      resolve({
        width: width > 0 && width <= 20000 ? Math.round(width) : undefined,
        height: height > 0 && height <= 20000 ? Math.round(height) : undefined,
      });
    };
    img.onerror = () => resolve({});
    img.src = imageUrl;
  });
}

/**
 * Compresses base64 data URLs into crisp JPEG previews (<= 200KB by default)
 * so every uploaded photo, generated view, selected design, saved design, and
 * booked order fits cleanly under Firestore's 1MB single-document limit and
 * the 220,000-char rule cap.
 */
export async function compressImageForFirestore(
  imageUrl?: string | null,
  maxChars = 200_000
): Promise<string> {
  if (!imageUrl || typeof imageUrl !== 'string') return '';
  const trimmed = imageUrl.trim();
  if (!trimmed) return '';

  // Relative asset paths and remote URLs are already compact
  if (!trimmed.startsWith('data:image/')) {
    return trimmed.slice(0, 2000);
  }

  if (trimmed.length <= maxChars) {
    return trimmed;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return '';
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const attempts: Array<{ maxW: number; quality: number }> = [
          { maxW: 960, quality: 0.78 },
          { maxW: 760, quality: 0.72 },
          { maxW: 580, quality: 0.65 },
          { maxW: 420, quality: 0.56 },
          { maxW: 280, quality: 0.45 },
        ];
        for (const { maxW, quality } of attempts) {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) break;
          ctx.drawImage(img, 0, 0, width, height);
          const out = canvas.toDataURL('image/jpeg', quality);
          if (out.length <= maxChars) {
            resolve(out);
            return;
          }
        }
        resolve('');
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = trimmed;
  });
}

function summarizeOptions(
  options: LandscapeOptionItem[]
): PersistedGenerationOptionSummary[] {
  return options.slice(0, 9).map((opt) => {
    const pricing = computeAdjustedOptionPricing(opt);

    return {
      id: sanitizeDocId(opt.id || `opt-${opt.optionNumber}`, 'opt'),
      optionNumber: Number(opt.optionNumber) || 1,
      title: clampStr(opt.title, 120, 'Layout Option'),
      styleLabel: clampStr(opt.styleLabel, 80, 'Custom'),
      tagline: clampStr(opt.tagline, 160),
      maintenanceLevel: normalizeMaintenanceLevel(opt.maintenanceLevel),
      currencyCode: clampStr(opt.currencyCode, 12, 'INR'),
      currencySymbol: clampStr(opt.currencySymbol, 8, '₹'),
      estimatedTotal: pricing.estimatedTotal,
      tokenDepositAmount: pricing.tokenDepositAmount,
      plantCount: Array.isArray(opt.plants) ? opt.plants.length : 0,
      decorCount: Array.isArray(opt.decorItems) ? opt.decorItems.length : 0,
      excludedItems: pricing.excludedItems.slice(0, 20),
    };
  });
}

function isValidPriceSource(
  val: unknown
): val is 'owner_override' | 'vendor_min' | 'vendor_average' | 'estimated' {
  return (
    val === 'owner_override' ||
    val === 'vendor_min' ||
    val === 'vendor_average' ||
    val === 'estimated'
  );
}

function sanitizeCostItems(items: CostLineItem[]): CostLineItem[] {
  return (items || []).slice(0, 40).map((item) => ({
    item: clampStr(item.item, 120, 'Item'),
    category: item.category || 'plant',
    placement: item.placement || 'general',
    quantity: Math.max(0, Number(item.quantity) || 1),
    unitPrice: Math.max(0, Number(item.unitPrice) || 0),
    totalPrice: Math.max(0, Number(item.totalPrice) || 0),
    ...(item.notes ? { notes: clampStr(item.notes, 200) } : {}),
    ...(item.excluded ? { excluded: true } : {}),
    ...(item.speciesId ? { speciesId: clampStr(item.speciesId, 120) } : {}),
    ...(isValidPriceSource(item.priceSource)
      ? { priceSource: item.priceSource }
      : {}),
  }));
}

function sanitizePlants(
  plants: LandscapeOptionItem['plants']
): LandscapeOptionItem['plants'] {
  return (plants || []).slice(0, 24).map((p) => ({
    ...(p.speciesId ? { speciesId: clampStr(p.speciesId, 120) } : {}),
    name: clampStr(p.name, 100, 'Plant'),
    ...(p.botanicalName
      ? { botanicalName: clampStr(p.botanicalName, 120) }
      : {}),
    placement:
      p.placement === 'hanging' || p.placement === 'railing'
        ? p.placement
        : 'floor',
    quantity: Math.max(1, Number(p.quantity) || 1),
    potPairing: clampStr(p.potPairing, 120, 'Planter'),
    ...(typeof p.unitPrice === 'number'
      ? { unitPrice: Math.max(0, Number(p.unitPrice) || 0) }
      : {}),
    ...(typeof p.totalPrice === 'number'
      ? { totalPrice: Math.max(0, Number(p.totalPrice) || 0) }
      : {}),
    ...(typeof p.avgVendorPrice === 'number' && Number.isFinite(p.avgVendorPrice)
      ? { avgVendorPrice: Math.max(0, p.avgVendorPrice) }
      : {}),
    ...(typeof p.minVendorPrice === 'number' && Number.isFinite(p.minVendorPrice)
      ? { minVendorPrice: Math.max(0, p.minVendorPrice) }
      : {}),
    ...(typeof p.ownerPrice === 'number' && Number.isFinite(p.ownerPrice)
      ? { ownerPrice: Math.max(0, p.ownerPrice) }
      : {}),
    ...(typeof p.effectivePrice === 'number' && Number.isFinite(p.effectivePrice)
      ? { effectivePrice: Math.max(0, p.effectivePrice) }
      : {}),
    ...(typeof p.vendorListingCount === 'number' && Number.isFinite(p.vendorListingCount)
      ? { vendorListingCount: Math.max(0, Math.floor(p.vendorListingCount)) }
      : {}),
    ...(typeof p.pricedListingCount === 'number' && Number.isFinite(p.pricedListingCount)
      ? { pricedListingCount: Math.max(0, Math.floor(p.pricedListingCount)) }
      : {}),
    ...(isValidPriceSource(p.priceSource)
      ? { priceSource: p.priceSource }
      : {}),
    ...(Array.isArray(p.recommendedSupplyTags) && p.recommendedSupplyTags.length > 0
      ? {
          recommendedSupplyTags: p.recommendedSupplyTags
            .slice(0, 8)
            .map((t) => clampStr(String(t), 48))
            .filter(Boolean),
        }
      : {}),
    ...(p.watering ? { watering: clampStr(p.watering, 200) } : {}),
    ...(p.fertilizer ? { fertilizer: clampStr(p.fertilizer, 200) } : {}),
    ...(p.sunlightCare ? { sunlightCare: clampStr(p.sunlightCare, 200) } : {}),
    ...(p.maintenanceNeeded
      ? { maintenanceNeeded: clampStr(p.maintenanceNeeded, 240) }
      : {}),
  }));
}

function sanitizeDecorItems(
  decorItems: LandscapeOptionItem['decorItems']
): LandscapeOptionItem['decorItems'] {
  return (decorItems || []).slice(0, 24).map((d) => ({
    name: clampStr(d.name, 120, 'Material'),
    category:
      d.category === 'lighting' ||
      d.category === 'decor' ||
      d.category === 'soil_care'
        ? d.category
        : 'planter',
    quantity: Math.max(1, Number(d.quantity) || 1),
    ...(typeof d.unitPrice === 'number'
      ? { unitPrice: Math.max(0, Number(d.unitPrice) || 0) }
      : {}),
    ...(typeof d.totalPrice === 'number'
      ? { totalPrice: Math.max(0, Number(d.totalPrice) || 0) }
      : {}),
    ...(d.details ? { details: clampStr(d.details, 240) } : {}),
  }));
}

function sanitizeDesignPlan(
  plan?: DesignPlanArtifact | null
): Record<string, unknown> | null {
  if (!plan) return null;
  return {
    id: sanitizeDocId(plan.id || 'plan', 'plan'),
    type: 'design_plan',
    title: clampStr(plan.title, 200, 'Design Plan'),
    city: clampStr(plan.city, 160),
    climateNote: clampStr(plan.climateNote, 400),
    lightCondition: clampStr(plan.lightCondition, 64),
    constraintsSummary: clampStr(plan.constraintsSummary, 400),
    currencyCode: clampStr(plan.currencyCode, 12, 'INR'),
    currencySymbol: clampStr(plan.currencySymbol, 8, '₹'),
    layoutIdeas: (plan.layoutIdeas || [])
      .slice(0, 8)
      .map((s) => clampStr(s, 200)),
    plants: {
      hanging: (plan.plants?.hanging || []).slice(0, 12),
      railing: (plan.plants?.railing || []).slice(0, 12),
      floor: (plan.plants?.floor || []).slice(0, 12),
    },
    costItems: sanitizeCostItems(plan.costItems || []),
    subtotal: Math.max(0, Number(plan.subtotal) || 0),
    estimatedTotal: Math.max(0, Number(plan.estimatedTotal) || 0),
    budgetFitNote: clampStr(plan.budgetFitNote, 400),
  };
}

/**
 * Establishes or resumes the anonymous visitor identity via server-issued
 * HttpOnly cookie + IP metadata + browser/device context, and ensures the
 * master /visitors/{visitorId} document exists in Firestore.
 */
export async function initVisitorSession(defaults: {
  city: string;
  coordinates: { lat: number; lng: number } | null;
  lightCondition: string;
}): Promise<VisitorSessionInfo> {
  let storedFallbackId: string | undefined;
  try {
    const raw = localStorage.getItem(FALLBACK_VID_STORAGE_KEY);
    if (raw && VISITOR_ID_REGEX.test(raw)) {
      storedFallbackId = raw;
    }
  } catch {
    // ignore storage read errors
  }

  const res = await fetch('/api/visitor/session', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ai-scape-client',
    },
    credentials: 'include',
    body: JSON.stringify({
      fallbackVisitorId: storedFallbackId,
    }),
  });

  if (!res.ok) {
    throw new Error(
      `Unable to initialize visitor session (status ${res.status}).`
    );
  }

  const serverMeta = (await res.json()) as {
    visitorId: string;
    cookieId: string;
    ipAddress: string;
    ipHash: string;
    userAgent: string;
    locale: string;
  };

  if (!VISITOR_ID_REGEX.test(serverMeta.visitorId)) {
    throw new Error('Server returned an invalid visitor identifier.');
  }

  try {
    localStorage.setItem(FALLBACK_VID_STORAGE_KEY, serverMeta.visitorId);
  } catch {
    // ignore storage write errors
  }

  const timezone = clampStr(
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : '',
    64
  );
  const browserLocale = clampStr(
    (typeof navigator !== 'undefined' && navigator.language) ||
      serverMeta.locale ||
      'en',
    32
  );
  const platform = clampStr(
    typeof navigator !== 'undefined' ? navigator.platform || '' : '',
    80
  );
  const screenResolution = clampStr(
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}x${window.screen.height}`
      : '',
    32
  );
  const referrer = clampStr(
    typeof document !== 'undefined' ? document.referrer || '' : '',
    300
  );

  const visitorPath = `visitors/${serverMeta.visitorId}`;
  const visitorRef = doc(db, 'visitors', serverMeta.visitorId);

  let existingSnap;
  try {
    existingSnap = await getDoc(visitorRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, visitorPath);
  }

  const defaultCity = clampStr(defaults.city, 160, 'Bengaluru, India');
  const defaultCoords = normalizeCoordinates(defaults.coordinates);
  const defaultLight = normalizeLightCondition(defaults.lightCondition);

  if (!existingSnap.exists()) {
    try {
      await setDoc(visitorRef, {
        visitorId: serverMeta.visitorId,
        userId: null,
        cookieId: clampStr(serverMeta.cookieId, 128, serverMeta.visitorId),
        ipAddress: clampStr(serverMeta.ipAddress, 64, 'unknown'),
        ipHash: clampStr(serverMeta.ipHash, 128),
        city: defaultCity,
        coordinates: defaultCoords,
        lightCondition: defaultLight,
        timezone,
        locale: browserLocale,
        userAgent: clampStr(serverMeta.userAgent, 300),
        platform,
        screenResolution,
        referrer,
        visitCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, visitorPath);
    }

    return {
      ...serverMeta,
      locale: browserLocale,
      city: defaultCity,
      coordinates: defaultCoords,
      lightCondition: defaultLight,
      spaceDimensions: null,
      isReturningVisitor: false,
    };
  }

  const data = existingSnap.data();
  const persistedCity = clampStr(data.city, 160, defaultCity);
  const persistedCoords = normalizeCoordinates(
    data.coordinates as { lat: number; lng: number } | null | undefined
  );
  const persistedLight = normalizeLightCondition(
    typeof data.lightCondition === 'string' ? data.lightCondition : defaultLight
  );
  const persistedDims = sanitizeSpaceDimensions(data.spaceDimensions);

  try {
    await updateDoc(visitorRef, {
      cookieId: clampStr(serverMeta.cookieId, 128, serverMeta.visitorId),
      ipAddress: clampStr(serverMeta.ipAddress, 64, 'unknown'),
      ipHash: clampStr(serverMeta.ipHash, 128),
      timezone,
      locale: browserLocale,
      userAgent: clampStr(serverMeta.userAgent, 300),
      platform,
      screenResolution,
      referrer,
      visitCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, visitorPath);
  }

  return {
    ...serverMeta,
    locale: browserLocale,
    city: persistedCity,
    coordinates: persistedCoords,
    lightCondition: persistedLight,
    spaceDimensions: persistedDims,
    isReturningVisitor: true,
  };
}

/**
 * Updates the visitor's active location, coordinates, light, and space dimension preferences.
 */
export async function syncVisitorSiteContext(
  visitorId: string,
  context: {
    city: string;
    coordinates: { lat: number; lng: number } | null;
    lightCondition: string;
    spaceDimensions?: SpaceDimensions | null;
  }
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const visitorPath = `visitors/${visitorId}`;
  const dimsPatch =
    context.spaceDimensions !== undefined
      ? {
          spaceDimensions:
            context.spaceDimensions === null
              ? null
              : sanitizeSpaceDimensions(context.spaceDimensions),
        }
      : {};
  try {
    await updateDoc(doc(db, 'visitors', visitorId), {
      city: clampStr(context.city, 160, 'Bengaluru, India'),
      coordinates: normalizeCoordinates(context.coordinates),
      lightCondition: normalizeLightCondition(context.lightCondition),
      ...dimsPatch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, visitorPath);
  }
}

/**
 * Loads all uploaded photos, generated views, selected designs, saved designs,
 * dispatched work orders, and recent generations for the current visitor using
 * bounded, rule-aligned queries.
 */
export async function loadVisitorWorkspaceData(
  visitorId: string
): Promise<VisitorWorkspaceData> {
  if (!VISITOR_ID_REGEX.test(visitorId)) {
    return {
      uploadedPhotos: [],
      generatedViews: [],
      selectedDesigns: [],
      savedDesigns: [],
      workOrders: [],
      generations: [],
    };
  }

  const photosPath = `visitors/${visitorId}/uploadedPhotos`;
  const viewsPath = `visitors/${visitorId}/generatedViews`;
  const selectedPath = `visitors/${visitorId}/selectedDesigns`;
  const savedPath = `visitors/${visitorId}/savedDesigns`;
  const ordersPath = `visitors/${visitorId}/workOrders`;
  const gensPath = `visitors/${visitorId}/generations`;

  const [photosSnap, viewsSnap, selectedSnap, savedSnap, ordersSnap, gensSnap] =
    await Promise.all([
      getDocs(
        query(
          collection(db, 'visitors', visitorId, 'uploadedPhotos'),
          where('visitorId', '==', visitorId),
          limit(16)
        )
      ).catch((err) =>
        handleFirestoreError(err, OperationType.LIST, photosPath)
      ),
      getDocs(
        query(
          collection(db, 'visitors', visitorId, 'generatedViews'),
          where('visitorId', '==', visitorId),
          limit(36)
        )
      ).catch((err) =>
        handleFirestoreError(err, OperationType.LIST, viewsPath)
      ),
      getDocs(
        query(
          collection(db, 'visitors', visitorId, 'selectedDesigns'),
          where('visitorId', '==', visitorId),
          limit(20)
        )
      ).catch((err) =>
        handleFirestoreError(err, OperationType.LIST, selectedPath)
      ),
      getDocs(
        query(
          collection(db, 'visitors', visitorId, 'savedDesigns'),
          where('visitorId', '==', visitorId),
          limit(24)
        )
      ).catch((err) =>
        handleFirestoreError(err, OperationType.LIST, savedPath)
      ),
      getDocs(
        query(
          collection(db, 'visitors', visitorId, 'workOrders'),
          where('visitorId', '==', visitorId),
          limit(24)
        )
      ).catch((err) =>
        handleFirestoreError(err, OperationType.LIST, ordersPath)
      ),
      getDocs(
        query(
          collection(db, 'visitors', visitorId, 'generations'),
          where('visitorId', '==', visitorId),
          limit(20)
        )
      ).catch((err) => handleFirestoreError(err, OperationType.LIST, gensPath)),
    ]);

  const uploadedPhotos: PersistedUploadedPhoto[] = photosSnap.docs
    .map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        visitorId: String(d.visitorId || visitorId),
        userId: typeof d.userId === 'string' ? d.userId : null,
        source: d.source === 'sample' ? ('sample' as const) : ('upload' as const),
        fileName: String(d.fileName || 'space-photo.jpg'),
        mimeType: String(d.mimeType || 'image/jpeg'),
        city: String(d.city || ''),
        lightCondition: String(d.lightCondition || ''),
        imagePreview: String(d.imagePreview || ''),
        width: typeof d.width === 'number' ? d.width : undefined,
        height: typeof d.height === 'number' ? d.height : undefined,
        createdAtMs: timestampToMs(d.createdAt) || Date.now(),
      };
    })
    .filter((p) => Boolean(p.imagePreview))
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  const generatedViews: PersistedGeneratedView[] = viewsSnap.docs
    .map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        visitorId: String(d.visitorId || visitorId),
        userId: typeof d.userId === 'string' ? d.userId : null,
        generationId: String(d.generationId || ''),
        optionNumber: Number(d.optionNumber) || 1,
        title: String(d.title || 'Generated View'),
        styleLabel: String(d.styleLabel || ''),
        layoutFocus:
          typeof d.layoutFocus === 'string' && d.layoutFocus
            ? d.layoutFocus
            : undefined,
        tagline: typeof d.tagline === 'string' ? d.tagline : undefined,
        summary: typeof d.summary === 'string' ? d.summary : undefined,
        visualEditPrompt:
          typeof d.visualEditPrompt === 'string'
            ? d.visualEditPrompt
            : undefined,
        estimatedSetupTime:
          typeof d.estimatedSetupTime === 'string'
            ? d.estimatedSetupTime
            : undefined,
        maintenanceLevel: normalizeMaintenanceLevel(
          typeof d.maintenanceLevel === 'string' ? d.maintenanceLevel : undefined
        ),
        city: String(d.city || ''),
        lightCondition: String(d.lightCondition || ''),
        beforeImagePreview:
          typeof d.beforeImagePreview === 'string' && d.beforeImagePreview
            ? d.beforeImagePreview
            : undefined,
        afterImagePreview:
          typeof d.afterImagePreview === 'string' && d.afterImagePreview
            ? d.afterImagePreview
            : undefined,
        currencyCode: String(d.currencyCode || 'INR'),
        currencySymbol: String(d.currencySymbol || '₹'),
        estimatedTotal: Number(d.estimatedTotal) || 0,
        tokenDepositAmount: Number(d.tokenDepositAmount) || 0,
        plants: Array.isArray(d.plants)
          ? (d.plants as LandscapeOptionItem['plants'])
          : [],
        decorItems: Array.isArray(d.decorItems)
          ? (d.decorItems as LandscapeOptionItem['decorItems'])
          : [],
        costItems: Array.isArray(d.costItems)
          ? (d.costItems as CostLineItem[])
          : [],
        createdAtMs: timestampToMs(d.createdAt) || Date.now(),
      };
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  const selectedDesigns: PersistedSelectedDesign[] = selectedSnap.docs
    .map((docSnap) => {
      const d = docSnap.data();
      const createdAtMs = timestampToMs(d.createdAt) || Date.now();
      return {
        id: String(d.id || docSnap.id),
        visitorId: String(d.visitorId || visitorId),
        userId: typeof d.userId === 'string' ? d.userId : null,
        generationId:
          typeof d.generationId === 'string' ? d.generationId : null,
        viewId: typeof d.viewId === 'string' ? d.viewId : null,
        optionNumber: Number(d.optionNumber) || 1,
        title: String(d.title || 'Selected Design'),
        styleLabel: String(d.styleLabel || ''),
        viewMode:
          d.viewMode === 'compare' ? ('compare' as const) : ('full' as const),
        city: String(d.city || ''),
        lightCondition: String(d.lightCondition || ''),
        beforeImagePreview:
          typeof d.beforeImagePreview === 'string' && d.beforeImagePreview
            ? d.beforeImagePreview
            : undefined,
        afterImagePreview:
          typeof d.afterImagePreview === 'string' && d.afterImagePreview
            ? d.afterImagePreview
            : undefined,
        currencyCode: String(d.currencyCode || 'INR'),
        currencySymbol: String(d.currencySymbol || '₹'),
        estimatedTotal: Number(d.estimatedTotal) || 0,
        tokenDepositAmount: Number(d.tokenDepositAmount) || 0,
        excludedItems: Array.isArray(d.excludedItems)
          ? (d.excludedItems as string[])
          : [],
        costItems: Array.isArray(d.costItems)
          ? (d.costItems as CostLineItem[])
          : [],
        plants: Array.isArray(d.plants)
          ? (d.plants as LandscapeOptionItem['plants'])
          : [],
        decorItems: Array.isArray(d.decorItems)
          ? (d.decorItems as LandscapeOptionItem['decorItems'])
          : [],
        createdAtMs,
        updatedAtMs: timestampToMs(d.updatedAt) || createdAtMs,
      };
    })
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

  const rawSavedEntries = savedSnap.docs
    .map((docSnap) => {
      const d = docSnap.data();
      const beforePreview =
        typeof d.beforeImagePreview === 'string' ? d.beforeImagePreview : '';
      const afterPreview =
        typeof d.afterImagePreview === 'string' ? d.afterImagePreview : '';
      const hasBeforeAfter = Boolean(beforePreview || afterPreview);

      const snapshot: SavedDesignSnapshot = {
        id: String(d.id || docSnap.id),
        savedAt:
          typeof d.savedAtIso === 'string' && d.savedAtIso
            ? d.savedAtIso
            : new Date(timestampToMs(d.createdAt) || Date.now()).toISOString(),
        title: typeof d.title === 'string' ? d.title : 'Saved Design',
        city: typeof d.city === 'string' ? d.city : undefined,
        ...(hasBeforeAfter
          ? {
              beforeAfter: {
                id: `ba-${docSnap.id}`,
                type: 'before_after',
                title: typeof d.title === 'string' ? d.title : 'Saved Design',
                summary:
                  typeof d.beforeAfterSummary === 'string'
                    ? d.beforeAfterSummary
                    : '',
                beforeImageUrl: beforePreview || afterPreview,
                afterImageUrl: afterPreview || beforePreview,
                editInstructions:
                  typeof d.editInstructions === 'string'
                    ? d.editInstructions
                    : '',
                preservedElements: [],
              },
            }
          : {}),
        ...(d.designPlan && typeof d.designPlan === 'object'
          ? { designPlan: d.designPlan as DesignPlanArtifact }
          : {}),
      };
      const dedupeKey = [
        snapshot.title.trim().toLowerCase(),
        (snapshot.city || '').trim().toLowerCase(),
        snapshot.designPlan?.id || '',
        (afterPreview || beforePreview).slice(-120),
      ].join('|');

      return {
        docId: docSnap.id,
        dedupeKey,
        sortMs: timestampToMs(d.createdAt) || Date.parse(snapshot.savedAt) || 0,
        snapshot,
      };
    })
    .sort((a, b) => b.sortMs - a.sortMs);

  const seenSavedKeys = new Set<string>();
  const savedDesigns: SavedDesignSnapshot[] = [];
  const duplicateSavedDocIds: string[] = [];

  for (const entry of rawSavedEntries) {
    if (seenSavedKeys.has(entry.dedupeKey)) {
      duplicateSavedDocIds.push(entry.docId);
      continue;
    }
    seenSavedKeys.add(entry.dedupeKey);
    savedDesigns.push(entry.snapshot);
  }

  // Clean up any pre-existing duplicate saved design documents in the background
  if (duplicateSavedDocIds.length > 0) {
    void Promise.all(
      duplicateSavedDocIds.map((dupId) =>
        deleteDoc(doc(db, 'visitors', visitorId, 'savedDesigns', dupId)).catch(
          () => {}
        )
      )
    );
  }

  const workOrders: DispatchedWorkOrder[] = ordersSnap.docs
    .map((docSnap) => {
      const d = docSnap.data();
      const order: DispatchedWorkOrder = {
        orderId: String(d.orderId || docSnap.id),
        status:
          d.status === 'Site Visit Scheduled'
            ? 'Site Visit Scheduled'
            : 'Token Paid — Dispatched to Gardener',
        createdAt:
          typeof d.createdAtIso === 'string' && d.createdAtIso
            ? d.createdAtIso
            : new Date(timestampToMs(d.createdAt) || Date.now()).toISOString(),
        city: String(d.city || ''),
        optionTitle: String(d.optionTitle || ''),
        styleLabel: String(d.styleLabel || ''),
        beforeImageUrl:
          typeof d.beforeImagePreview === 'string' && d.beforeImagePreview
            ? d.beforeImagePreview
            : undefined,
        afterImageUrl:
          typeof d.afterImagePreview === 'string' && d.afterImagePreview
            ? d.afterImagePreview
            : undefined,
        gardenerPartner: String(d.gardenerPartner || ''),
        customerName: String(d.customerName || ''),
        customerPhone: String(d.customerPhone || ''),
        siteAddress: String(d.siteAddress || ''),
        preferredDate: String(d.preferredDate || ''),
        preferredSlot: String(d.preferredSlot || ''),
        specialNotes:
          typeof d.specialNotes === 'string' && d.specialNotes
            ? d.specialNotes
            : undefined,
        paymentMethod:
          d.paymentMethod === 'Card' || d.paymentMethod === 'NetBanking'
            ? d.paymentMethod
            : 'UPI',
        currencyCode: String(d.currencyCode || 'INR'),
        currencySymbol: String(d.currencySymbol || '₹'),
        items: Array.isArray(d.items) ? (d.items as CostLineItem[]) : [],
        totalAmount: Number(d.totalAmount) || 0,
        tokenPaid: Number(d.tokenPaid) || 0,
        balanceOnCompletion: Number(d.balanceOnCompletion) || 0,
      };
      return {
        sortMs: timestampToMs(d.createdAt) || Date.parse(order.createdAt) || 0,
        order,
      };
    })
    .sort((a, b) => b.sortMs - a.sortMs)
    .map((entry) => entry.order);

  const generations: PersistedGenerationRecord[] = gensSnap.docs
    .map((docSnap) => {
      const d = docSnap.data();
      const record: PersistedGenerationRecord = {
        id: String(d.id || docSnap.id),
        visitorId: String(d.visitorId || visitorId),
        userId: typeof d.userId === 'string' ? d.userId : null,
        uploadedPhotoId:
          typeof d.uploadedPhotoId === 'string' ? d.uploadedPhotoId : null,
        prompt: String(d.prompt || ''),
        assistantReply: String(d.assistantReply || ''),
        city: String(d.city || ''),
        lightCondition: String(d.lightCondition || ''),
        artifactType:
          d.artifactType === 'landscape_options' ||
          d.artifactType === 'before_after' ||
          d.artifactType === 'design_plan'
            ? d.artifactType
            : 'chat_only',
        title: String(d.title || 'Landscape Session'),
        optionCount: Number(d.optionCount) || 0,
        optionsSummary: Array.isArray(d.optionsSummary)
          ? (d.optionsSummary as PersistedGenerationOptionSummary[])
          : [],
        beforeImagePreview:
          typeof d.beforeImagePreview === 'string' && d.beforeImagePreview
            ? d.beforeImagePreview
            : undefined,
        afterImagePreview:
          typeof d.afterImagePreview === 'string' && d.afterImagePreview
            ? d.afterImagePreview
            : undefined,
        draftStatus: d.draftStatus === 'booked' ? 'booked' : 'draft',
        bookedOrderId:
          typeof d.bookedOrderId === 'string' && d.bookedOrderId
            ? d.bookedOrderId
            : null,
        climateNote:
          typeof d.climateNote === 'string' && d.climateNote
            ? d.climateNote
            : undefined,
        environmentConditions: normalizeEnvConditions(d.environmentConditions),
        spaceDimensions: sanitizeSpaceDimensions(d.spaceDimensions),
        createdAtMs: timestampToMs(d.createdAt) || Date.now(),
        updatedAtMs:
          timestampToMs(d.updatedAt) ||
          (typeof d.lastModifiedAtIso === 'string'
            ? Date.parse(d.lastModifiedAtIso) || 0
            : 0) ||
          timestampToMs(d.createdAt) ||
          Date.now(),
      };
      return record;
    })
    .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));

  return {
    uploadedPhotos,
    generatedViews,
    selectedDesigns,
    savedDesigns,
    workOrders,
    generations,
  };
}

/**
 * Immediately persists a user-uploaded space photo (or selected sample space)
 * into /visitors/{visitorId}/uploadedPhotos/{photoId}.
 */
export async function saveUploadedPhotoToDb(
  visitorId: string,
  params: {
    photoId?: string;
    source: 'upload' | 'sample';
    fileName: string;
    mimeType: string;
    city: string;
    lightCondition: string;
    imageDataUrl: string;
  }
): Promise<PersistedUploadedPhoto | null> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return null;

  const docId = sanitizeDocId(
    params.photoId || `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    'photo'
  );
  const docPath = `visitors/${visitorId}/uploadedPhotos/${docId}`;

  const [imagePreview, dims] = await Promise.all([
    compressImageForFirestore(params.imageDataUrl, 200_000),
    getImageDimensions(params.imageDataUrl),
  ]);

  if (!imagePreview) return null;

  const payload = {
    id: docId,
    visitorId,
    userId: null,
    source: params.source === 'sample' ? 'sample' : 'upload',
    fileName: clampStr(params.fileName, 180, 'space-photo.jpg'),
    mimeType: clampStr(params.mimeType, 64, 'image/jpeg'),
    city: clampStr(params.city, 160, 'Bengaluru, India'),
    lightCondition: clampStr(params.lightCondition, 64, 'medium indirect light'),
    imagePreview,
    width: dims.width ?? null,
    height: dims.height ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(
      doc(db, 'visitors', visitorId, 'uploadedPhotos', docId),
      payload
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  return {
    id: docId,
    visitorId,
    userId: null,
    source: params.source,
    fileName: payload.fileName,
    mimeType: payload.mimeType,
    city: payload.city,
    lightCondition: payload.lightCondition,
    imagePreview,
    width: dims.width,
    height: dims.height,
    createdAtMs: Date.now(),
  };
}

/**
 * Deletes an uploaded photo from Firestore.
 */
export async function deleteUploadedPhotoFromDb(
  visitorId: string,
  photoId: string
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const docId = sanitizeDocId(photoId, 'photo');
  const docPath = `visitors/${visitorId}/uploadedPhotos/${docId}`;
  try {
    await deleteDoc(doc(db, 'visitors', visitorId, 'uploadedPhotos', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

/**
 * Persists a user prompt and its AI-generated landscaping session summary.
 */
export async function saveDesignGenerationToDb(
  visitorId: string,
  params: {
    generationId: string;
    uploadedPhotoId?: string | null;
    prompt: string;
    assistantReply: string;
    city: string;
    lightCondition: string;
    environmentConditions?: EnvironmentConditions | null;
    spaceDimensions?: SpaceDimensions | null;
    artifacts: ChatArtifact[];
    uploadedImageUrl?: string | null;
  }
): Promise<PersistedGenerationRecord | null> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return null;

  const docId = sanitizeDocId(params.generationId, 'gen');
  const docPath = `visitors/${visitorId}/generations/${docId}`;

  const optionsArt = params.artifacts.find(
    (a): a is Extract<ChatArtifact, { type: 'landscape_options' }> =>
      a.type === 'landscape_options'
  );
  const beforeAfterArt = params.artifacts.find(
    (a): a is Extract<ChatArtifact, { type: 'before_after' }> =>
      a.type === 'before_after'
  );
  const planArt = params.artifacts.find(
    (a): a is Extract<ChatArtifact, { type: 'design_plan' }> =>
      a.type === 'design_plan'
  );

  const artifactType: PersistedGenerationRecord['artifactType'] = optionsArt
    ? 'landscape_options'
    : beforeAfterArt
      ? 'before_after'
      : planArt
        ? 'design_plan'
        : 'chat_only';

  const title = clampStr(
    optionsArt?.title ||
      beforeAfterArt?.title ||
      planArt?.title ||
      params.prompt ||
      'Landscape Design Session',
    200,
    'Landscape Design Session'
  );

  const optionsSummary = optionsArt
    ? summarizeOptions(optionsArt.options)
    : [];

  const rawBefore =
    optionsArt?.beforeImageUrl ||
    beforeAfterArt?.beforeImageUrl ||
    params.uploadedImageUrl ||
    '';
  const rawAfter =
    optionsArt?.options.find((o) => o.afterImageUrl)?.afterImageUrl ||
    beforeAfterArt?.afterImageUrl ||
    '';

  const [beforeImagePreview, afterImagePreview] = await Promise.all([
    compressImageForFirestore(rawBefore, 180_000),
    compressImageForFirestore(rawAfter, 180_000),
  ]);

  const normalizedEnv = normalizeEnvConditions(
    optionsArt?.environmentConditions ||
      planArt?.environmentConditions ||
      params.environmentConditions ||
      null
  );
  const normalizedDims = sanitizeSpaceDimensions(
    optionsArt?.spaceDimensions ||
      planArt?.spaceDimensions ||
      params.spaceDimensions ||
      null
  );
  const climateNote = clampStr(
    optionsArt?.climateNote || planArt?.climateNote || '',
    600
  );
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  const payload = {
    id: docId,
    visitorId,
    userId: null,
    uploadedPhotoId: params.uploadedPhotoId
      ? sanitizeDocId(params.uploadedPhotoId, 'photo')
      : null,
    prompt: clampStr(params.prompt, 2000),
    assistantReply: clampStr(params.assistantReply, 4000),
    city: clampStr(params.city, 160),
    lightCondition: clampStr(params.lightCondition, 64),
    artifactType,
    title,
    optionCount: optionsSummary.length,
    optionsSummary,
    beforeImagePreview,
    afterImagePreview,
    draftStatus: 'draft' as const,
    climateNote,
    environmentConditions: normalizedEnv,
    spaceDimensions: normalizedDims,
    lastModifiedAtIso: nowIso,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'visitors', visitorId, 'generations', docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  return {
    id: docId,
    visitorId,
    userId: null,
    uploadedPhotoId: payload.uploadedPhotoId,
    prompt: payload.prompt,
    assistantReply: payload.assistantReply,
    city: payload.city,
    lightCondition: payload.lightCondition,
    artifactType,
    title: payload.title,
    optionCount: payload.optionCount,
    optionsSummary,
    beforeImagePreview: beforeImagePreview || undefined,
    afterImagePreview: afterImagePreview || undefined,
    draftStatus: 'draft',
    bookedOrderId: null,
    climateNote: climateNote || undefined,
    environmentConditions: normalizedEnv,
    spaceDimensions: normalizedDims,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
}

/**
 * Persists EVERY individual AI-generated visual view (each of the 9 landscape
 * options or a standalone before/after visual edit) in its own Firestore doc
 * under /visitors/{visitorId}/generatedViews/{viewId}.
 */
export async function saveGeneratedViewsToDb(
  visitorId: string,
  params: {
    generationId: string;
    city: string;
    lightCondition: string;
    options?: LandscapeOptionItem[];
    beforeAfter?: BeforeAfterArtifact | null;
  }
): Promise<{
  views: PersistedGeneratedView[];
  optionIdToViewId: Record<string, string>;
}> {
  if (!VISITOR_ID_REGEX.test(visitorId)) {
    return { views: [], optionIdToViewId: {} };
  }

  const cleanGenId = sanitizeDocId(params.generationId, 'gen');
  const optionIdToViewId: Record<string, string> = {};

  if (params.options && params.options.length > 0) {
    // Compress the shared before image once for all 9 options
    const sharedBeforePreview = await compressImageForFirestore(
      params.options[0]?.beforeImageUrl,
      170_000
    );

    const results = await Promise.all(
      params.options.slice(0, 9).map(async (opt, idx) => {
        const optionNum = Math.min(9, Math.max(1, Number(opt.optionNumber) || idx + 1));
        const viewId = sanitizeDocId(`${cleanGenId}-v${optionNum}`, 'view');
        const docPath = `visitors/${visitorId}/generatedViews/${viewId}`;
        optionIdToViewId[opt.id] = viewId;

        const beforeImagePreview =
          opt.beforeImageUrl === params.options?.[0]?.beforeImageUrl
            ? sharedBeforePreview
            : await compressImageForFirestore(opt.beforeImageUrl, 170_000);
        const afterImagePreview = await compressImageForFirestore(
          opt.afterImageUrl,
          190_000
        );

        const pricing = computeAdjustedOptionPricing(opt);
        const plants = sanitizePlants(opt.plants);
        const decorItems = sanitizeDecorItems(opt.decorItems);
        const costItems = sanitizeCostItems(opt.costItems);
        const maintenanceLevel = normalizeMaintenanceLevel(opt.maintenanceLevel);

        const payload = {
          id: viewId,
          visitorId,
          userId: null,
          generationId: cleanGenId,
          optionNumber: optionNum,
          title: clampStr(opt.title, 200, `Layout ${optionNum}`),
          styleLabel: clampStr(opt.styleLabel, 120, 'Custom'),
          layoutFocus: clampStr(opt.layoutFocus, 120),
          tagline: clampStr(opt.tagline, 240),
          summary: clampStr(opt.summary, 1500),
          visualEditPrompt: clampStr(opt.visualEditPrompt, 2000),
          estimatedSetupTime: clampStr(opt.estimatedSetupTime, 80),
          maintenanceLevel,
          city: clampStr(params.city, 160),
          lightCondition: clampStr(params.lightCondition, 64),
          beforeImagePreview,
          afterImagePreview,
          currencyCode: clampStr(opt.currencyCode, 12, 'INR'),
          currencySymbol: clampStr(opt.currencySymbol, 8, '₹'),
          estimatedTotal: pricing.estimatedTotal,
          tokenDepositAmount: pricing.tokenDepositAmount,
          plants,
          decorItems,
          costItems,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        try {
          await setDoc(
            doc(db, 'visitors', visitorId, 'generatedViews', viewId),
            payload
          );
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, docPath);
        }

        const persisted: PersistedGeneratedView = {
          id: viewId,
          visitorId,
          userId: null,
          generationId: cleanGenId,
          optionNumber: optionNum,
          title: payload.title,
          styleLabel: payload.styleLabel,
          layoutFocus: payload.layoutFocus || undefined,
          tagline: payload.tagline || undefined,
          summary: payload.summary || undefined,
          visualEditPrompt: payload.visualEditPrompt || undefined,
          estimatedSetupTime: payload.estimatedSetupTime || undefined,
          maintenanceLevel,
          city: payload.city,
          lightCondition: payload.lightCondition,
          beforeImagePreview: beforeImagePreview || undefined,
          afterImagePreview: afterImagePreview || undefined,
          currencyCode: payload.currencyCode,
          currencySymbol: payload.currencySymbol,
          estimatedTotal: payload.estimatedTotal,
          tokenDepositAmount: payload.tokenDepositAmount,
          plants,
          decorItems,
          costItems,
          createdAtMs: Date.now(),
        };

        return persisted;
      })
    );

    return { views: results, optionIdToViewId };
  }

  if (params.beforeAfter) {
    const ba = params.beforeAfter;
    const viewId = sanitizeDocId(`${cleanGenId}-v1`, 'view');
    const docPath = `visitors/${visitorId}/generatedViews/${viewId}`;

    const [beforeImagePreview, afterImagePreview] = await Promise.all([
      compressImageForFirestore(ba.beforeImageUrl, 180_000),
      compressImageForFirestore(ba.afterImageUrl, 190_000),
    ]);

    const payload = {
      id: viewId,
      visitorId,
      userId: null,
      generationId: cleanGenId,
      optionNumber: 1,
      title: clampStr(ba.title, 200, 'Generated Space Render'),
      styleLabel: 'Visual Edit',
      tagline: '',
      summary: clampStr(ba.summary, 1500),
      visualEditPrompt: clampStr(ba.editInstructions, 2000),
      estimatedSetupTime: '',
      maintenanceLevel: 'Moderate' as const,
      city: clampStr(params.city, 160),
      lightCondition: clampStr(params.lightCondition, 64),
      beforeImagePreview,
      afterImagePreview,
      currencyCode: 'INR',
      currencySymbol: '₹',
      estimatedTotal: 0,
      tokenDepositAmount: 0,
      plants: [],
      decorItems: [],
      costItems: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(
        doc(db, 'visitors', visitorId, 'generatedViews', viewId),
        payload
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }

    return {
      views: [
        {
          id: viewId,
          visitorId,
          userId: null,
          generationId: cleanGenId,
          optionNumber: 1,
          title: payload.title,
          styleLabel: payload.styleLabel,
          summary: payload.summary || undefined,
          visualEditPrompt: payload.visualEditPrompt || undefined,
          maintenanceLevel: 'Moderate',
          city: payload.city,
          lightCondition: payload.lightCondition,
          beforeImagePreview: beforeImagePreview || undefined,
          afterImagePreview: afterImagePreview || undefined,
          currencyCode: 'INR',
          currencySymbol: '₹',
          estimatedTotal: 0,
          tokenDepositAmount: 0,
          plants: [],
          decorItems: [],
          costItems: [],
          createdAtMs: Date.now(),
        },
      ],
      optionIdToViewId: { [ba.id]: viewId },
    };
  }

  return { views: [], optionIdToViewId: {} };
}

/**
 * Updates an individual generated view doc when its image is retried or its
 * itemized costs are toggled/customized.
 */
export async function updateGeneratedViewInDb(
  visitorId: string,
  viewId: string,
  option: LandscapeOptionItem
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const cleanViewId = sanitizeDocId(viewId, 'view');
  const docPath = `visitors/${visitorId}/generatedViews/${cleanViewId}`;

  const pricing = computeAdjustedOptionPricing(option);
  const afterImagePreview = await compressImageForFirestore(
    option.afterImageUrl,
    190_000
  );

  try {
    await updateDoc(doc(db, 'visitors', visitorId, 'generatedViews', cleanViewId), {
      ...(afterImagePreview ? { afterImagePreview } : {}),
      costItems: sanitizeCostItems(option.costItems),
      estimatedTotal: pricing.estimatedTotal,
      tokenDepositAmount: pricing.tokenDepositAmount,
      plants: sanitizePlants(option.plants),
      decorItems: sanitizeDecorItems(option.decorItems),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

/**
 * Persists or updates a user-selected design and active view mode
 * ('full' or 'compare'), including removed/restored itemized cost state.
 */
export async function upsertSelectedDesignToDb(
  visitorId: string,
  params: {
    selectionId: string;
    generationId?: string | null;
    viewId?: string | null;
    option: LandscapeOptionItem;
    viewMode: 'full' | 'compare';
    city: string;
    lightCondition: string;
  }
): Promise<PersistedSelectedDesign | null> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return null;
  const docId = sanitizeDocId(params.selectionId, 'sel');
  const docPath = `visitors/${visitorId}/selectedDesigns/${docId}`;
  const docRef = doc(db, 'visitors', visitorId, 'selectedDesigns', docId);

  const pricing = computeAdjustedOptionPricing(params.option);
  const costItems = sanitizeCostItems(params.option.costItems);
  const plants = sanitizePlants(params.option.plants);
  const decorItems = sanitizeDecorItems(params.option.decorItems);
  const viewMode: 'full' | 'compare' =
    params.viewMode === 'compare' ? 'compare' : 'full';

  let existingSnap;
  try {
    existingSnap = await getDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  const [beforeImagePreview, afterImagePreview] = await Promise.all([
    existingSnap.exists()
      ? Promise.resolve(
          typeof existingSnap.data().beforeImagePreview === 'string'
            ? existingSnap.data().beforeImagePreview
            : ''
        )
      : compressImageForFirestore(params.option.beforeImageUrl, 175_000),
    compressImageForFirestore(params.option.afterImageUrl, 190_000),
  ]);

  if (existingSnap.exists()) {
    try {
      await updateDoc(docRef, {
        viewMode,
        ...(afterImagePreview ? { afterImagePreview } : {}),
        estimatedTotal: pricing.estimatedTotal,
        tokenDepositAmount: pricing.tokenDepositAmount,
        excludedItems: pricing.excludedItems,
        costItems,
        plants,
        decorItems,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }

    const prev = existingSnap.data();
    return {
      id: docId,
      visitorId,
      userId: typeof prev.userId === 'string' ? prev.userId : null,
      generationId:
        typeof prev.generationId === 'string'
          ? prev.generationId
          : params.generationId ?? null,
      viewId:
        typeof prev.viewId === 'string' ? prev.viewId : params.viewId ?? null,
      optionNumber: Number(prev.optionNumber) || params.option.optionNumber || 1,
      title: String(prev.title || params.option.title),
      styleLabel: String(prev.styleLabel || params.option.styleLabel),
      viewMode,
      city: String(prev.city || params.city),
      lightCondition: String(prev.lightCondition || params.lightCondition),
      beforeImagePreview: beforeImagePreview || undefined,
      afterImagePreview:
        afterImagePreview ||
        (typeof prev.afterImagePreview === 'string'
          ? prev.afterImagePreview
          : undefined),
      currencyCode: String(prev.currencyCode || params.option.currencyCode || 'INR'),
      currencySymbol: String(prev.currencySymbol || params.option.currencySymbol || '₹'),
      estimatedTotal: pricing.estimatedTotal,
      tokenDepositAmount: pricing.tokenDepositAmount,
      excludedItems: pricing.excludedItems,
      costItems,
      plants,
      decorItems,
      createdAtMs: timestampToMs(prev.createdAt) || Date.now(),
      updatedAtMs: Date.now(),
    };
  }

  const optionNum = Math.min(
    9,
    Math.max(1, Number(params.option.optionNumber) || 1)
  );
  const payload = {
    id: docId,
    visitorId,
    userId: null,
    generationId: params.generationId
      ? sanitizeDocId(params.generationId, 'gen')
      : null,
    viewId: params.viewId ? sanitizeDocId(params.viewId, 'view') : null,
    optionNumber: optionNum,
    title: clampStr(params.option.title, 200, `Layout ${optionNum}`),
    styleLabel: clampStr(params.option.styleLabel, 120, 'Custom'),
    viewMode,
    city: clampStr(params.city, 160),
    lightCondition: clampStr(params.lightCondition, 64),
    beforeImagePreview,
    afterImagePreview,
    currencyCode: clampStr(params.option.currencyCode, 12, 'INR'),
    currencySymbol: clampStr(params.option.currencySymbol, 8, '₹'),
    estimatedTotal: pricing.estimatedTotal,
    tokenDepositAmount: pricing.tokenDepositAmount,
    excludedItems: pricing.excludedItems,
    costItems,
    plants,
    decorItems,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(docRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  return {
    id: docId,
    visitorId,
    userId: null,
    generationId: payload.generationId,
    viewId: payload.viewId,
    optionNumber: optionNum,
    title: payload.title,
    styleLabel: payload.styleLabel,
    viewMode,
    city: payload.city,
    lightCondition: payload.lightCondition,
    beforeImagePreview: beforeImagePreview || undefined,
    afterImagePreview: afterImagePreview || undefined,
    currencyCode: payload.currencyCode,
    currencySymbol: payload.currencySymbol,
    estimatedTotal: payload.estimatedTotal,
    tokenDepositAmount: payload.tokenDepositAmount,
    excludedItems: payload.excludedItems,
    costItems,
    plants,
    decorItems,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
}

/**
 * Deletes a selected design record from Firestore.
 */
export async function deleteSelectedDesignFromDb(
  visitorId: string,
  selectionId: string
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const docId = sanitizeDocId(selectionId, 'sel');
  const docPath = `visitors/${visitorId}/selectedDesigns/${docId}`;
  try {
    await deleteDoc(doc(db, 'visitors', visitorId, 'selectedDesigns', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

/**
 * Syncs updated options (e.g., customized plant/pot swaps or removed/restored cost items)
 * back to the corresponding generation document in Firestore.
 */
export async function updateDesignGenerationOptionsInDb(
  visitorId: string,
  generationId: string,
  updatedOptions: LandscapeOptionItem[]
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const docId = sanitizeDocId(generationId, 'gen');
  const docPath = `visitors/${visitorId}/generations/${docId}`;
  const optionsSummary = summarizeOptions(updatedOptions);

  try {
    await updateDoc(doc(db, 'visitors', visitorId, 'generations', docId), {
      optionsSummary,
      optionCount: optionsSummary.length,
      lastModifiedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

/**
 * Transitions a saved generation draft between 'draft' and 'booked'
 * (optionally attaching the resulting work order ID).
 */
export async function updateGenerationStatusInDb(
  visitorId: string,
  generationId: string,
  draftStatus: 'draft' | 'booked',
  bookedOrderId?: string | null
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const docId = sanitizeDocId(generationId, 'gen');
  const docPath = `visitors/${visitorId}/generations/${docId}`;

  try {
    await updateDoc(doc(db, 'visitors', visitorId, 'generations', docId), {
      draftStatus,
      ...(bookedOrderId !== undefined
        ? { bookedOrderId: bookedOrderId ? clampStr(bookedOrderId, 80) : null }
        : {}),
      lastModifiedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

/**
 * Deletes a generation draft document along with all its persisted
 * generatedViews and selectedDesigns documents inside a single batched write.
 */
export async function deleteGenerationDraftFromDb(
  visitorId: string,
  generationId: string
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const docId = sanitizeDocId(generationId, 'gen');
  const docPath = `visitors/${visitorId}/generations/${docId}`;

  try {
    const [viewsSnap, selectedSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'visitors', visitorId, 'generatedViews'),
          where('visitorId', '==', visitorId),
          where('generationId', '==', docId)
        )
      ),
      getDocs(
        query(
          collection(db, 'visitors', visitorId, 'selectedDesigns'),
          where('visitorId', '==', visitorId),
          where('generationId', '==', docId)
        )
      ),
    ]);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'visitors', visitorId, 'generations', docId));
    for (const viewDoc of viewsSnap.docs) {
      batch.delete(viewDoc.ref);
    }
    for (const selDoc of selectedSnap.docs) {
      batch.delete(selDoc.ref);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

const inFlightSavedDesignIds = new Set<string>();

/**
 * Saves or updates a bookmarked design snapshot in Firestore without creating duplicates.
 */
export async function saveSavedDesignToDb(
  visitorId: string,
  snapshot: SavedDesignSnapshot
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const docId = sanitizeDocId(snapshot.id, 'snap');
  const lockKey = `${visitorId}/${docId}`;
  if (inFlightSavedDesignIds.has(lockKey)) return;
  inFlightSavedDesignIds.add(lockKey);

  const docPath = `visitors/${visitorId}/savedDesigns/${docId}`;
  const docRef = doc(db, 'visitors', visitorId, 'savedDesigns', docId);

  try {
    const selectedPricing = snapshot.selectedOption
      ? computeAdjustedOptionPricing(snapshot.selectedOption)
      : null;

    const title = clampStr(snapshot.title, 200, 'Saved Design');
    const city = clampStr(snapshot.city, 160);
    const estimatedTotal = Math.max(
      0,
      Number(
        snapshot.designPlan?.estimatedTotal ??
          selectedPricing?.estimatedTotal ??
          0
      ) || 0
    );
    const sanitizedPlan = sanitizeDesignPlan(snapshot.designPlan);

    let existingSnap;
    try {
      existingSnap = await getDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, docPath);
    }

    if (existingSnap.exists()) {
      try {
        await updateDoc(docRef, {
          title,
          city,
          designPlan: sanitizedPlan,
          estimatedTotal,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, docPath);
      }
      return;
    }

    const [beforeImagePreview, afterImagePreview] = await Promise.all([
      compressImageForFirestore(
        snapshot.beforeAfter?.beforeImageUrl ||
          snapshot.selectedOption?.beforeImageUrl,
        180_000
      ),
      compressImageForFirestore(
        snapshot.beforeAfter?.afterImageUrl ||
          snapshot.selectedOption?.afterImageUrl,
        190_000
      ),
    ]);

    const payload = {
      id: docId,
      visitorId,
      userId: null,
      title,
      city,
      savedAtIso: clampStr(snapshot.savedAt, 40, new Date().toISOString()),
      beforeImagePreview,
      afterImagePreview,
      beforeAfterSummary: clampStr(
        snapshot.beforeAfter?.summary || snapshot.selectedOption?.summary,
        1000
      ),
      editInstructions: clampStr(
        snapshot.beforeAfter?.editInstructions ||
          snapshot.selectedOption?.visualEditPrompt,
        1500
      ),
      currencySymbol: clampStr(
        snapshot.designPlan?.currencySymbol ||
          snapshot.selectedOption?.currencySymbol,
        8,
        '₹'
      ),
      estimatedTotal,
      designPlan: sanitizedPlan,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(docRef, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  } finally {
    inFlightSavedDesignIds.delete(lockKey);
  }
}

/**
 * Deletes a bookmarked design snapshot from Firestore.
 */
export async function deleteSavedDesignFromDb(
  visitorId: string,
  designId: string
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const docId = sanitizeDocId(designId, 'snap');
  const docPath = `visitors/${visitorId}/savedDesigns/${docId}`;
  try {
    await deleteDoc(doc(db, 'visitors', visitorId, 'savedDesigns', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

/**
 * Persists a dispatched gardener work order to Firestore under the visitor's isolated path.
 */
export async function saveWorkOrderToDb(
  visitorId: string,
  order: DispatchedWorkOrder
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId)) return;
  const docId = sanitizeDocId(order.orderId, 'ord');
  const docPath = `visitors/${visitorId}/workOrders/${docId}`;

  const [beforeImagePreview, afterImagePreview] = await Promise.all([
    compressImageForFirestore(order.beforeImageUrl, 180_000),
    compressImageForFirestore(order.afterImageUrl, 190_000),
  ]);

  const payload = {
    orderId: docId,
    visitorId,
    userId: null,
    status:
      order.status === 'Site Visit Scheduled'
        ? 'Site Visit Scheduled'
        : 'Token Paid — Dispatched to Gardener',
    createdAtIso: clampStr(order.createdAt, 40, new Date().toISOString()),
    city: clampStr(order.city, 160),
    optionTitle: clampStr(order.optionTitle, 200, 'Landscape Option'),
    styleLabel: clampStr(order.styleLabel, 120),
    beforeImagePreview,
    afterImagePreview,
    gardenerPartner: clampStr(order.gardenerPartner, 160, 'Local Partner'),
    customerName: clampStr(order.customerName, 120, 'Customer'),
    customerPhone: clampStr(order.customerPhone, 40, '0000'),
    siteAddress: clampStr(order.siteAddress, 300, 'Site Address'),
    preferredDate: clampStr(order.preferredDate, 40),
    preferredSlot: clampStr(order.preferredSlot, 80),
    specialNotes: clampStr(order.specialNotes, 500),
    paymentMethod:
      order.paymentMethod === 'Card' || order.paymentMethod === 'NetBanking'
        ? order.paymentMethod
        : 'UPI',
    currencyCode: clampStr(order.currencyCode, 12, 'INR'),
    currencySymbol: clampStr(order.currencySymbol, 8, '₹'),
    items: sanitizeCostItems(order.items),
    totalAmount: Math.max(0, Number(order.totalAmount) || 0),
    tokenPaid: Math.max(0, Number(order.tokenPaid) || 0),
    balanceOnCompletion: Math.max(0, Number(order.balanceOnCompletion) || 0),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'visitors', visitorId, 'workOrders', docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

/**
 * Future login hook: atomically claims an anonymous visitor profile and ALL of
 * its uploaded photos, generations, generated views, selected designs, saved
 * designs, and work orders under an authenticated Firebase userId.
 */
export async function claimVisitorDataForUser(
  visitorId: string,
  uid: string
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId) || !uid) return;
  const visitorPath = `visitors/${visitorId}`;

  let batch = writeBatch(db);
  let opCount = 0;

  const commitIfFull = async () => {
    if (opCount >= 400) {
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, visitorPath);
      }
      batch = writeBatch(db);
      opCount = 0;
    }
  };

  batch.update(doc(db, 'visitors', visitorId), {
    userId: uid,
    updatedAt: serverTimestamp(),
  });
  opCount++;

  const subcollections = [
    'uploadedPhotos',
    'generations',
    'generatedViews',
    'selectedDesigns',
    'savedDesigns',
    'workOrders',
    'accountProfiles',
    'whatsappMessages',
  ] as const;

  for (const sub of subcollections) {
    const snap = await getDocs(
      query(
        collection(db, 'visitors', visitorId, sub),
        where('visitorId', '==', visitorId),
        limit(100)
      )
    ).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, `${visitorPath}/${sub}`)
    );

    for (const d of snap.docs) {
      if (!d.data().userId) {
        batch.update(d.ref, {
          userId: uid,
          updatedAt: serverTimestamp(),
        });
        opCount++;
        await commitIfFull();
      }
    }
  }

  if (opCount > 0) {
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, visitorPath);
    }
  }
}

const accountProfileWriteQueue = new Map<string, Promise<void>>();

const VALID_WATER_FREQ = new Set(['any', 'low', 'moderate', 'high']);
const VALID_HUMIDITY = new Set(['any', 'low', 'medium', 'high']);
const VALID_DIFFICULTY = new Set(['any', 'beginner', 'intermediate', 'expert']);

function normalizeEnvConditions(
  raw: unknown
): EnvironmentConditions | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const lightCondition = normalizeLightCondition(
    typeof obj.lightCondition === 'string'
      ? obj.lightCondition
      : 'medium indirect light'
  );
  const waterFrequency =
    typeof obj.waterFrequency === 'string' && VALID_WATER_FREQ.has(obj.waterFrequency)
      ? (obj.waterFrequency as EnvironmentConditions['waterFrequency'])
      : 'any';
  const humidityNeed =
    typeof obj.humidityNeed === 'string' && VALID_HUMIDITY.has(obj.humidityNeed)
      ? (obj.humidityNeed as EnvironmentConditions['humidityNeed'])
      : 'any';
  const difficulty =
    typeof obj.difficulty === 'string' && VALID_DIFFICULTY.has(obj.difficulty)
      ? (obj.difficulty as EnvironmentConditions['difficulty'])
      : 'any';
  return {
    lightCondition,
    waterFrequency,
    humidityNeed,
    difficulty,
    petSafeOnly: Boolean(obj.petSafeOnly),
  };
}

function areEnvConditionsEqual(
  a: EnvironmentConditions | null | undefined,
  b: EnvironmentConditions | null | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.lightCondition === b.lightCondition &&
    a.waterFrequency === b.waterFrequency &&
    a.humidityNeed === b.humidityNeed &&
    a.difficulty === b.difficulty &&
    Boolean(a.petSafeOnly) === Boolean(b.petSafeOnly)
  );
}

/**
 * Loads the persisted account profile snapshot (including saved environmental conditions)
 * from /visitors/{visitorId}/accountProfiles/{accountId}.
 */
export async function getAccountProfileFromDb(
  visitorId: string,
  accountId: string
): Promise<{
  environmentConditions: EnvironmentConditions | null;
  spaceDimensions: SpaceDimensions | null;
} | null> {
  if (!VISITOR_ID_REGEX.test(visitorId) || !accountId) return null;
  const docId = sanitizeDocId(accountId, 'acct');
  const docPath = `visitors/${visitorId}/accountProfiles/${docId}`;
  try {
    const snap = await getDoc(doc(db, 'visitors', visitorId, 'accountProfiles', docId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      environmentConditions: normalizeEnvConditions(data.environmentConditions),
      spaceDimensions: sanitizeSpaceDimensions(data.spaceDimensions),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
    return null;
  }
}

/**
 * Persists or updates the authenticated persona profile snapshot (including
 * customer invoice email, WhatsApp opt-in, default environmental conditions,
 * and saved measured space dimensions)
 * under /visitors/{visitorId}/accountProfiles/{accountId}.
 */
export async function saveAccountProfileToDb(
  visitorId: string,
  user: {
    id: string;
    phone: string;
    role: 'owner' | 'gardener' | 'customer' | 'tech';
    name: string;
    email: string | null;
    emailVerified: boolean;
    whatsappOptIn: boolean;
    environmentConditions?: EnvironmentConditions;
    spaceDimensions?: SpaceDimensions | null;
  }
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId) || !user.id) return;
  const docId = sanitizeDocId(user.id, 'acct');
  const docPath = `visitors/${visitorId}/accountProfiles/${docId}`;
  const docRef = doc(db, 'visitors', visitorId, 'accountProfiles', docId);

  const prevTask = accountProfileWriteQueue.get(docPath) ?? Promise.resolve();
  const nextTask = prevTask
    .catch(() => {})
    .then(async () => {
      const nextName = clampStr(user.name, 120, 'User');
      const nextEmail = user.email ? clampStr(user.email, 160) : null;
      const nextEmailVerified = Boolean(user.emailVerified);
      const nextWhatsappOptIn = Boolean(user.whatsappOptIn);
      const nextEnv = user.environmentConditions
        ? normalizeEnvConditions(user.environmentConditions)
        : undefined;
      const nextDims =
        user.spaceDimensions === undefined
          ? undefined
          : user.spaceDimensions === null
            ? null
            : sanitizeSpaceDimensions(user.spaceDimensions);

      try {
        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          const cur = existingSnap.data();
          const curEnv = normalizeEnvConditions(cur.environmentConditions);
          const curDims = sanitizeSpaceDimensions(cur.spaceDimensions);
          const envUnchanged =
            nextEnv === undefined || areEnvConditionsEqual(curEnv, nextEnv);
          const dimsUnchanged =
            nextDims === undefined || areSpaceDimensionsEqual(curDims, nextDims);
          if (
            cur.name === nextName &&
            (cur.email ?? null) === nextEmail &&
            Boolean(cur.emailVerified) === nextEmailVerified &&
            Boolean(cur.whatsappOptIn) === nextWhatsappOptIn &&
            envUnchanged &&
            dimsUnchanged
          ) {
            return;
          }
          await updateDoc(docRef, {
            name: nextName,
            email: nextEmail,
            emailVerified: nextEmailVerified,
            whatsappOptIn: nextWhatsappOptIn,
            ...(nextEnv !== undefined ? { environmentConditions: nextEnv } : {}),
            ...(nextDims !== undefined ? { spaceDimensions: nextDims } : {}),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            id: docId,
            visitorId,
            userId: null,
            phone: clampStr(user.phone, 20),
            role: user.role,
            name: nextName,
            email: nextEmail,
            emailVerified: nextEmailVerified,
            whatsappOptIn: nextWhatsappOptIn,
            ...(nextEnv ? { environmentConditions: nextEnv } : {}),
            ...(nextDims ? { spaceDimensions: nextDims } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, docPath);
      }
    });

  accountProfileWriteQueue.set(docPath, nextTask);
  try {
    await nextTask;
  } finally {
    if (accountProfileWriteQueue.get(docPath) === nextTask) {
      accountProfileWriteQueue.delete(docPath);
    }
  }
}

/**
 * Persists a WhatsApp communication message log snapshot under /visitors/{visitorId}/whatsappMessages/{messageId}.
 */
export async function saveWhatsAppMessageToDb(
  visitorId: string,
  message: {
    id: string;
    accountId: string | null;
    phone: string;
    recipientName: string;
    direction: 'outbound' | 'inbound';
    messageType: 'text' | 'template';
    templateName?: string;
    body: string;
    status: 'sent' | 'delivered' | 'read' | 'sandbox' | 'failed';
    mode: 'live' | 'sandbox';
    externalMessageId?: string;
    relatedOrderId?: string;
    sentByRole: 'owner' | 'gardener' | 'customer' | 'tech' | 'system';
  }
): Promise<void> {
  if (!VISITOR_ID_REGEX.test(visitorId) || !message.id) return;
  const docId = sanitizeDocId(message.id, 'wa');
  const docPath = `visitors/${visitorId}/whatsappMessages/${docId}`;

  try {
    await setDoc(doc(db, 'visitors', visitorId, 'whatsappMessages', docId), {
      id: docId,
      visitorId,
      userId: null,
      accountId: message.accountId ? clampStr(message.accountId, 128) : null,
      phone: clampStr(message.phone, 24),
      recipientName: clampStr(message.recipientName, 120, 'Customer'),
      direction: message.direction,
      messageType: message.messageType,
      templateName: message.templateName
        ? clampStr(message.templateName, 48)
        : null,
      body: clampStr(message.body, 2000),
      status: message.status,
      mode: message.mode,
      externalMessageId: message.externalMessageId
        ? clampStr(message.externalMessageId, 160)
        : null,
      relatedOrderId: message.relatedOrderId
        ? clampStr(message.relatedOrderId, 80)
        : null,
      sentByRole: message.sentByRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

