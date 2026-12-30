import type {
  SpaceDimensions,
  SpaceMeasureMethod,
  SpaceMeasureUnit,
} from '@/lib/types';

export const FEET_PER_METER = 3.28084;
export const SQFT_PER_SQM = 10.7639;
export const MIN_DIM_FT = 0.5;
export const MAX_DIM_FT = 200;
export const MAX_HEIGHT_FT = 60;
export const MAX_AREA_SQFT = 40000;

const ALLOWED_UNITS = new Set<SpaceMeasureUnit>(['ft', 'm']);
const ALLOWED_METHODS = new Set<SpaceMeasureMethod>([
  'ar_webxr',
  'camera_scale',
  'manual',
]);

export function roundDim(value: number, decimals = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function ftToM(ft: number): number {
  return roundDim(ft / FEET_PER_METER, 2);
}

export function mToFt(m: number): number {
  return roundDim(m * FEET_PER_METER, 2);
}

export function formatLength(ft: number, unit: SpaceMeasureUnit): string {
  if (unit === 'm') {
    return `${roundDim(ft / FEET_PER_METER, 2).toFixed(2).replace(/\.?0+$/, '')} m`;
  }
  return `${roundDim(ft, 1).toFixed(1).replace(/\.0$/, '')} ft`;
}

export function formatArea(areaSqFt: number, unit: SpaceMeasureUnit): string {
  if (unit === 'm') {
    const sqM = areaSqFt / SQFT_PER_SQM;
    return `${roundDim(sqM, 1).toFixed(1).replace(/\.0$/, '')} sq m`;
  }
  return `${Math.round(areaSqFt)} sq ft`;
}

export function formatSpaceDimensionsCompact(dims: SpaceDimensions): string {
  const l = formatLength(dims.lengthFt, dims.displayUnit);
  const w = formatLength(dims.widthFt, dims.displayUnit);
  const h =
    dims.heightFt !== null && Number.isFinite(dims.heightFt)
      ? ` × ${formatLength(dims.heightFt, dims.displayUnit)}`
      : '';
  return `${l} × ${w}${h} · ${formatArea(dims.areaSqFt, dims.displayUnit)}`;
}

export function buildSpaceDimensions(params: {
  lengthFt: number;
  widthFt: number;
  heightFt?: number | null;
  displayUnit?: SpaceMeasureUnit;
  method?: SpaceMeasureMethod;
  measuredAt?: string;
}): SpaceDimensions | null {
  const l = roundDim(Number(params.lengthFt), 2);
  const w = roundDim(Number(params.widthFt), 2);
  if (
    !Number.isFinite(l) ||
    !Number.isFinite(w) ||
    l < MIN_DIM_FT ||
    l > MAX_DIM_FT ||
    w < MIN_DIM_FT ||
    w > MAX_DIM_FT
  ) {
    return null;
  }

  let h: number | null = null;
  if (
    params.heightFt !== undefined &&
    params.heightFt !== null &&
    String(params.heightFt).trim() !== ''
  ) {
    const parsedH = roundDim(Number(params.heightFt), 2);
    if (!Number.isFinite(parsedH) || parsedH < MIN_DIM_FT || parsedH > MAX_HEIGHT_FT) {
      return null;
    }
    h = parsedH;
  }

  const areaSqFt = roundDim(l * w, 1);
  if (!Number.isFinite(areaSqFt) || areaSqFt < 0.25 || areaSqFt > MAX_AREA_SQFT) {
    return null;
  }

  const displayUnit: SpaceMeasureUnit =
    params.displayUnit && ALLOWED_UNITS.has(params.displayUnit)
      ? params.displayUnit
      : 'ft';
  const method: SpaceMeasureMethod =
    params.method && ALLOWED_METHODS.has(params.method)
      ? params.method
      : 'manual';
  const measuredAtRaw =
    typeof params.measuredAt === 'string' && params.measuredAt.trim().length >= 10
      ? params.measuredAt.trim().slice(0, 40)
      : new Date().toISOString();

  return {
    lengthFt: l,
    widthFt: w,
    heightFt: h,
    areaSqFt,
    displayUnit,
    method,
    measuredAt: measuredAtRaw,
  };
}

/**
 * Validates and normalizes untrusted SpaceDimensions payloads for API routes,
 * Firestore sync, and localStorage hydration.
 */
export function sanitizeSpaceDimensions(raw: unknown): SpaceDimensions | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.lengthFt !== 'number' || typeof obj.widthFt !== 'number') {
    return null;
  }
  if (
    obj.heightFt !== undefined &&
    obj.heightFt !== null &&
    typeof obj.heightFt !== 'number'
  ) {
    return null;
  }
  if (
    obj.displayUnit !== undefined &&
    (typeof obj.displayUnit !== 'string' ||
      !ALLOWED_UNITS.has(obj.displayUnit as SpaceMeasureUnit))
  ) {
    return null;
  }
  if (
    obj.method !== undefined &&
    (typeof obj.method !== 'string' ||
      !ALLOWED_METHODS.has(obj.method as SpaceMeasureMethod))
  ) {
    return null;
  }

  return buildSpaceDimensions({
    lengthFt: obj.lengthFt,
    widthFt: obj.widthFt,
    heightFt: obj.heightFt === undefined ? null : (obj.heightFt as number | null),
    displayUnit: obj.displayUnit as SpaceMeasureUnit | undefined,
    method: obj.method as SpaceMeasureMethod | undefined,
    measuredAt: typeof obj.measuredAt === 'string' ? obj.measuredAt : undefined,
  });
}

export function areSpaceDimensionsEqual(
  a: SpaceDimensions | null | undefined,
  b: SpaceDimensions | null | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.lengthFt === b.lengthFt &&
    a.widthFt === b.widthFt &&
    (a.heightFt ?? null) === (b.heightFt ?? null) &&
    a.displayUnit === b.displayUnit &&
    a.method === b.method &&
    a.measuredAt === b.measuredAt
  );
}

export interface SpacePlantingGuidance {
  sizeTier: 'compact' | 'medium' | 'large' | 'terrace';
  sizeLabel: string;
  areaSqFt: number;
  areaSqM: number;
  perimeterFt: number;
  longestWallFt: number;
  railingPlantersMin: number;
  railingPlantersMax: number;
  floorPotsMin: number;
  floorPotsMax: number;
  hangingBasketsMin: number;
  hangingBasketsMax: number;
  totalPlantsMin: number;
  totalPlantsMax: number;
  distinctSpeciesMin: number;
  distinctSpeciesMax: number;
  estimatedSoilKg: number;
  supportsVerticalWall: boolean;
  supportsTallTrees: boolean;
  summaryLine: string;
}

/**
 * Deterministic spatial planting & container capacity calculator based on
 * real measured length, width, and optional vertical clearance.
 */
export function computeSpacePlantingGuidance(
  dims: SpaceDimensions
): SpacePlantingGuidance {
  const longestWallFt = Math.max(dims.lengthFt, dims.widthFt);
  const shortestSideFt = Math.min(dims.lengthFt, dims.widthFt);
  const areaSqFt = Math.max(0.25, dims.areaSqFt || dims.lengthFt * dims.widthFt);
  const areaSqM = roundDim(areaSqFt / SQFT_PER_SQM, 1);
  const perimeterFt = roundDim(2 * (dims.lengthFt + dims.widthFt), 1);

  const sizeTier: SpacePlantingGuidance['sizeTier'] =
    areaSqFt < 28
      ? 'compact'
      : areaSqFt < 70
        ? 'medium'
        : areaSqFt < 150
          ? 'large'
          : 'terrace';

  const sizeLabel =
    sizeTier === 'compact'
      ? 'Compact Nook / Small Balcony'
      : sizeTier === 'medium'
        ? 'Standard Balcony'
        : sizeTier === 'large'
          ? 'Spacious Balcony / Patio'
          : 'Terrace / Courtyard Garden';

  // Railing planters typically occupy ~1.8–2.2 linear feet each along the outer edge
  const railingPlantersMax = Math.max(1, Math.min(18, Math.floor(longestWallFt / 1.9)));
  const railingPlantersMin = Math.max(1, Math.min(railingPlantersMax, Math.floor(railingPlantersMax * 0.6)));

  // Reserve walking clearance (approx 55-65% usable perimeter depending on depth)
  const depthFactor = shortestSideFt >= 6 ? 0.55 : shortestSideFt >= 4 ? 0.42 : 0.3;
  const usableFloorSqFt = areaSqFt * depthFactor;
  const floorPotsMin = Math.max(1, Math.min(20, Math.round(usableFloorSqFt / 6.5)));
  const floorPotsMax = Math.max(floorPotsMin + 1, Math.min(28, Math.round(usableFloorSqFt / 4.2)));

  // Hanging baskets only when height allows overhead clearance (>= 7.5 ft) or height unmeasured
  const canHang = dims.heightFt === null || dims.heightFt >= 7.5;
  const hangingBasketsMax = canHang
    ? Math.max(1, Math.min(10, Math.floor(longestWallFt / 2.8)))
    : 0;
  const hangingBasketsMin = canHang
    ? Math.max(1, Math.min(hangingBasketsMax, Math.ceil(hangingBasketsMax * 0.5)))
    : 0;

  const totalPlantsMin = railingPlantersMin + floorPotsMin + hangingBasketsMin;
  const totalPlantsMax = railingPlantersMax + floorPotsMax + hangingBasketsMax;

  const distinctSpeciesMin =
    sizeTier === 'compact' ? 3 : sizeTier === 'medium' ? 4 : sizeTier === 'large' ? 5 : 6;
  const distinctSpeciesMax =
    sizeTier === 'compact' ? 4 : sizeTier === 'medium' ? 6 : sizeTier === 'large' ? 8 : 10;

  const avgPots = Math.round((totalPlantsMin + totalPlantsMax) / 2);
  const estimatedSoilKg = Math.max(5, Math.round(avgPots * 4.5));

  const supportsVerticalWall = dims.heightFt === null || dims.heightFt >= 6;
  const supportsTallTrees =
    shortestSideFt >= 4.5 && (dims.heightFt === null || dims.heightFt >= 8.5);

  const summaryLine = `${sizeLabel} (${Math.round(areaSqFt)} sq ft): ~${floorPotsMin}–${floorPotsMax} floor pots, ${railingPlantersMin}–${railingPlantersMax} railing planters${
    canHang ? `, ${hangingBasketsMin}–${hangingBasketsMax} hanging baskets` : ', low ceiling — skip hanging baskets'
  } (${totalPlantsMin}–${totalPlantsMax} plants total, ~${estimatedSoilKg} kg potting mix).`;

  return {
    sizeTier,
    sizeLabel,
    areaSqFt: roundDim(areaSqFt, 1),
    areaSqM,
    perimeterFt,
    longestWallFt: roundDim(longestWallFt, 1),
    railingPlantersMin,
    railingPlantersMax,
    floorPotsMin,
    floorPotsMax,
    hangingBasketsMin,
    hangingBasketsMax,
    totalPlantsMin,
    totalPlantsMax,
    distinctSpeciesMin,
    distinctSpeciesMax,
    estimatedSoilKg,
    supportsVerticalWall,
    supportsTallTrees,
    summaryLine,
  };
}

export function buildSpaceSizingPromptBlock(dims: SpaceDimensions): string {
  const g = computeSpacePlantingGuidance(dims);
  const heightText =
    dims.heightFt !== null
      ? `${formatLength(dims.heightFt, dims.displayUnit)} (${dims.heightFt} ft)`
      : 'Not specified';

  return [
    `Measured Space Dimensions (${dims.method === 'ar_webxr' ? 'AR WebXR' : dims.method === 'camera_scale' ? 'Camera Scale Measurement' : 'User Entered'}):`,
    `- Length × Width: ${formatLength(dims.lengthFt, dims.displayUnit)} × ${formatLength(dims.widthFt, dims.displayUnit)} (${dims.lengthFt} ft × ${dims.widthFt} ft)`,
    `- Vertical Height / Clearance: ${heightText}`,
    `- Floor Area: ${Math.round(g.areaSqFt)} sq ft (${g.areaSqM} sq m), Perimeter: ${g.perimeterFt} ft, Longest Edge: ${g.longestWallFt} ft`,
    `- Space Scale Class: ${g.sizeLabel}`,
    `- Recommended Container & Plant Capacity:`,
    `  * Floor pots/planters: ${g.floorPotsMin}–${g.floorPotsMax}`,
    `  * Railing/edge planters: ${g.railingPlantersMin}–${g.railingPlantersMax}`,
    `  * Hanging baskets: ${g.hangingBasketsMax > 0 ? `${g.hangingBasketsMin}–${g.hangingBasketsMax}` : '0 (ceiling clearance below 7.5 ft — do NOT include hanging baskets)'}`,
    `  * Total plant units across the layout: ${g.totalPlantsMin}–${g.totalPlantsMax} plants`,
    `  * Recommended soil/potting mix allowance: ~${g.estimatedSoilKg} kg`,
    `  * Tall focal plants/small trees: ${g.supportsTallTrees ? 'Allowed (sufficient width & ceiling clearance)' : 'Avoid tall/wide trees — use compact shrubs, climbers, and slim planters to keep walking clearance open.'}`,
    `  * Vertical trellis / green wall: ${g.supportsVerticalWall ? 'Suitable' : 'Low vertical height — prefer compact horizontal tiers.'}`,
  ].join('\n');
}
