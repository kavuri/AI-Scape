'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Download,
  Droplets,
  Eye,
  Flower2,
  ImageIcon,
  Loader2,
  Move,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  Sun,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import {
  calculateSetupEstimate,
  computeTokenAmount,
} from '@/lib/pricingPolicy';
import {
  DEFAULT_ENVIRONMENT_CONDITIONS,
  DesignPlantPicker,
  EnvironmentConditionsStrip,
  formatLightTag,
  formatWaterLabel,
  type MatchedSpeciesCard,
} from '@/components/EnvironmentPlantMatcher';
import {
  DesignCareMaterialsPanel,
  getCareMaterialCostItemName,
} from '@/components/DesignCareMaterialsPanel';
import type {
  BeforeAfterArtifact,
  CareMaterialRecommendation,
  CostLineItem,
  EnvironmentConditions,
  LandscapeOptionItem,
  LandscapeOptionsArtifact,
  LandscapePerspectiveView,
  PersistedSelectedDesign,
} from '@/lib/types';

const PAGE_SIZE = 3;
const MAX_DESIGNS = 9;

interface PlacedPlantPin {
  id: string;
  speciesId: string;
  name: string;
  imageUrl?: string | null;
  xPct: number;
  yPct: number;
  size: 'sm' | 'md' | 'lg';
}

function describePinPosition(pin: PlacedPlantPin): string {
  const horiz = pin.xPct < 36 ? 'left' : pin.xPct > 64 ? 'right' : 'center';
  const vert = pin.yPct < 36 ? 'upper/hanging' : pin.yPct > 64 ? 'lower/foreground' : 'mid-height/railing';
  const sizeWord = pin.size === 'sm' ? 'small pot' : pin.size === 'lg' ? 'large statement pot' : 'medium pot';
  return `${pin.name} placed at ${vert} ${horiz} (${sizeWord})`;
}

interface LandscapeOptionsGalleryProps {
  artifact: LandscapeOptionsArtifact;
  environmentConditions?: EnvironmentConditions;
  onEnvironmentChange?: (next: EnvironmentConditions) => void;
  onSelectAndFinalize: (option: LandscapeOptionItem, city: string) => void;
  onOptionsUpdated?: (artifactId: string, options: LandscapeOptionItem[]) => void;
  onInspectOptionBeforeAfter?: (beforeAfter: BeforeAfterArtifact) => void;
  onSelectOption?: (
    artifactId: string,
    option: LandscapeOptionItem,
    viewMode: 'full' | 'compare',
    immediate?: boolean
  ) => void;
  onRequestModify?: (option: LandscapeOptionItem) => void;
  onRedesignWithPlants?: (
    plantNames: string[],
    conditions: EnvironmentConditions,
    replaceArtifactId?: string
  ) => void;
  selectedDesigns?: PersistedSelectedDesign[];
  onRestoreSelectedDesign?: (design: PersistedSelectedDesign) => void;
  onDeleteSelectedDesign?: (id: string) => void;
}

interface ThumbnailState {
  status: 'loading' | 'ready' | 'error';
  imageUrl?: string;
}

const CATEGORY_LABELS: Record<CostLineItem['category'], string> = {
  plant: 'Plant',
  planter: 'Pot / Planter',
  lighting: 'Lighting',
  soil_care: 'Soil & Care',
  decor: 'Decor',
  labor: 'Gardener Setup',
};

const PLACEMENT_LABELS: Record<string, string> = {
  hanging: 'Hanging',
  railing: 'Railing',
  floor: 'Floor',
  general: 'Site-wide',
};

function parseDataUrl(dataUrl: string): { base64: string; mimeType: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { base64: dataUrl, mimeType: 'image/jpeg' };
  }
  return { mimeType: match[1], base64: match[2] };
}

function formatOptionNum(num: number): string {
  return num < 10 ? `0${num}` : String(num);
}

function resolveLinePricing(
  unitPrice: number | undefined,
  totalPrice: number | undefined,
  quantity: number,
  name: string,
  costItems: CostLineItem[]
): { unitPrice: number; totalPrice: number } {
  if (typeof unitPrice === 'number' && unitPrice > 0) {
    return {
      unitPrice,
      totalPrice:
        typeof totalPrice === 'number' && totalPrice > 0
          ? totalPrice
          : unitPrice * quantity,
    };
  }
  const firstWord = (name.toLowerCase().split(/\s+/)[0] || '').trim();
  const matched = firstWord
    ? costItems.find((c) => c.item.toLowerCase().includes(firstWord))
    : undefined;
  const resolvedUnit = matched?.unitPrice ?? 0;
  return {
    unitPrice: resolvedUnit,
    totalPrice: resolvedUnit * quantity,
  };
}

function computeOptionTotals(opt: LandscapeOptionItem): {
  adjustedTotal: number;
  adjustedToken: number;
  excludedCount: number;
  activeCount: number;
  setupLabel: string;
  leadDays: number;
} {
  const excludedCount = opt.costItems.filter((c) => c.excluded).length;
  const activeCount = opt.costItems.length - excludedCount;
  const excludedSum = opt.costItems
    .filter((c) => c.excluded)
    .reduce((sum, c) => sum + c.totalPrice, 0);
  const adjustedTotal =
    excludedCount === 0
      ? opt.estimatedTotal
      : Math.max(0, opt.estimatedTotal - excludedSum);
  const adjustedToken = computeTokenAmount(adjustedTotal, opt.currencyCode);
  const estimate = calculateSetupEstimate(opt.costItems, adjustedTotal);

  return {
    adjustedTotal,
    adjustedToken,
    excludedCount,
    activeCount,
    setupLabel: estimate.setupLabel,
    leadDays: estimate.leadDays,
  };
}

export function LandscapeOptionsGallery({
  artifact,
  environmentConditions,
  onEnvironmentChange,
  onSelectAndFinalize,
  onOptionsUpdated,
  onInspectOptionBeforeAfter,
  onSelectOption,
  onRequestModify,
  onRedesignWithPlants,
  selectedDesigns = [],
  onRestoreSelectedDesign,
  onDeleteSelectedDesign,
}: LandscapeOptionsGalleryProps) {
  const [options, setOptions] = useState<LandscapeOptionItem[]>(
    artifact.options.slice(0, MAX_DESIGNS)
  );
  const [currentPage, setCurrentPage] = useState(0);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'picture' | 'materials_cost'>(
    'picture'
  );
  const [pictureMode, setPictureMode] = useState<'after' | 'slider'>('after');
  const [activeAngleIndex, setActiveAngleIndex] = useState(0);
  const [renderingAngleKey, setRenderingAngleKey] = useState<string | null>(null);
  const [showOriginalByOption, setShowOriginalByOption] = useState<
    Record<string, boolean>
  >({});
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [regeneratingPlantDesignId, setRegeneratingPlantDesignId] = useState<string | null>(null);
  const [plantRegenLabel, setPlantRegenLabel] = useState<string | null>(null);
  const [plantRegenError, setPlantRegenError] = useState<string | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<string, ThumbnailState>>(
    {}
  );
  const [localConditions, setLocalConditions] = useState<EnvironmentConditions>(
    () =>
      artifact.environmentConditions ||
      environmentConditions || {
        ...DEFAULT_ENVIRONMENT_CONDITIONS,
        lightCondition: artifact.lightCondition || 'medium indirect light',
      }
  );
  const [gallerySelectedSpeciesIds, setGallerySelectedSpeciesIds] = useState<
    string[]
  >([]);
  const [placedPinsByOption, setPlacedPinsByOption] = useState<
    Record<string, PlacedPlantPin[]>
  >({});
  const [pendingPlantEditsByOption, setPendingPlantEditsByOption] = useState<
    Record<string, string[]>
  >({});
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [draggingPin, setDraggingPin] = useState<{
    optionId: string;
    pinId: string;
  } | null>(null);
  const [changeRequestByOption, setChangeRequestByOption] = useState<
    Record<string, string>
  >({});
  const [editedMetaByOption, setEditedMetaByOption] = useState<
    Record<string, { editCount: number; lastChange: string }>
  >({});

  const effectiveConditions = environmentConditions || localConditions;
  const handleConditionsChange = (next: EnvironmentConditions) => {
    setLocalConditions(next);
    onEnvironmentChange?.(next);
  };

  const detailPanelRef = useRef<HTMLDivElement | null>(null);
  const photoCanvasRef = useRef<HTMLDivElement | null>(null);
  const changeInputRef = useRef<HTMLInputElement | null>(null);
  const startedKeysRef = useRef<Set<string>>(new Set());
  const optionsRef = useRef<LandscapeOptionItem[]>(options);
  const plantRegenTimerRef = useRef<number | null>(null);
  const plantRegenSeqRef = useRef(0);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    return () => {
      if (plantRegenTimerRef.current) {
        window.clearTimeout(plantRegenTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setOptions(artifact.options.slice(0, MAX_DESIGNS));
  }, [artifact.options]);

  useEffect(() => {
    setCurrentPage(0);
    setFocusedId(null);
    setDetailTab('picture');
  }, [artifact.id]);

  const totalGenerated = options.length;
  const pageCount = Math.max(1, Math.ceil(totalGenerated / PAGE_SIZE));
  const safePage = Math.min(currentPage, pageCount - 1);
  const pageStart = safePage * PAGE_SIZE;
  const visibleOptions = options.slice(pageStart, pageStart + PAGE_SIZE);

  const focusedOption = focusedId
    ? options.find((o) => o.id === focusedId) || null
    : null;

  const [dbPlantSyncStatus, setDbPlantSyncStatus] = useState<
    Record<string, 'loading' | 'synced' | 'error'>
  >({});

  // Fetch canonical database plants & live plant_pricing (owner override ?? min vendor price)
  // whenever the user selects a design so plants and Itemized Cost reflect the real DB.
  useEffect(() => {
    if (!focusedId) return;
    const currentOpt = options.find((o) => o.id === focusedId);
    if (!currentOpt || currentOpt.plants.length === 0) return;

    let cancelled = false;
    const controller = new AbortController();

    async function syncDesignPlantsFromDb(target: LandscapeOptionItem) {
      setDbPlantSyncStatus((prev) => ({ ...prev, [target.id]: 'loading' }));
      try {
        const speciesIds = target.plants.map((p) => p.speciesId || '').join(',');
        const plantNames = target.plants.map((p) => p.name || '').join('|');
        const params = new URLSearchParams();
        params.set('speciesIds', speciesIds);
        params.set('plantNames', plantNames);

        const res = await fetch(`/api/plant-species?${params.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) throw new Error('Unable to fetch database plants.');

        const payload = (await res.json()) as {
          resolved?: Array<{
            requestedSpeciesId: string | null;
            requestedName: string | null;
            species: MatchedSpeciesCard & {
              careGuide: {
                botanicalName?: string;
                plantType?: string;
                sunlight?: string;
                watering?: string;
                soilMix?: string;
                fertilizer?: string;
                pruningAndCare?: string;
                indianClimateNotes?: string;
              } | null;
            };
          }>;
        };

        if (cancelled) return;
        const resolvedList = Array.isArray(payload.resolved) ? payload.resolved : [];
        if (resolvedList.length === 0) {
          setDbPlantSyncStatus((prev) => ({ ...prev, [target.id]: 'synced' }));
          return;
        }

        const resolveMatch = (
          plant: LandscapeOptionItem['plants'][number],
          index: number
        ) => {
          const direct = resolvedList[index];
          if (
            direct &&
            ((plant.speciesId && direct.requestedSpeciesId === plant.speciesId) ||
              direct.requestedName === plant.name)
          ) {
            return direct.species;
          }
          const byId = plant.speciesId
            ? resolvedList.find(
                (r) =>
                  r.requestedSpeciesId === plant.speciesId ||
                  r.species.speciesId === plant.speciesId
              )
            : undefined;
          if (byId) return byId.species;
          const byName = resolvedList.find(
            (r) =>
              r.requestedName?.toLowerCase() === plant.name.toLowerCase() ||
              r.species.commonName.toLowerCase() === plant.name.toLowerCase()
          );
          return byName?.species || null;
        };

        setOptions((prevOptions) => {
          let changed = false;
          const nextOptions = prevOptions.map((opt) => {
            if (opt.id !== target.id) return opt;

            const nextPlants = opt.plants.map((plant, idx) => {
              const sp = resolveMatch(plant, idx);
              if (!sp) return plant;

              const useDbName = sp.speciesId !== 'generic_indian_balcony_ornamental';
              const nextName = useDbName ? sp.commonName : plant.name;
              const nextBotanical =
                sp.careGuide?.botanicalName || plant.botanicalName || '';
              const nextWatering =
                sp.careGuide?.watering ||
                formatWaterLabel(sp.waterFrequency) ||
                plant.watering;
              const nextFertilizer =
                sp.careGuide?.fertilizer || plant.fertilizer;
              const nextSunlight =
                sp.careGuide?.sunlight ||
                (sp.lightNeeds[0] ? formatLightTag(sp.lightNeeds[0]) : '') ||
                plant.sunlightCare;
              const nextMaintenance =
                sp.careGuide?.pruningAndCare ||
                sp.careGuide?.soilMix ||
                plant.maintenanceNeeded;

              const hasDbPrice =
                opt.currencyCode === 'INR' &&
                sp.effectivePrice !== null &&
                sp.effectivePrice !== undefined &&
                sp.effectivePrice > 0;
              const nextUnitPrice = hasDbPrice
                ? Math.max(1, Math.round(sp.effectivePrice!))
                : plant.unitPrice;
              const nextTotalPrice =
                nextUnitPrice !== undefined
                  ? plant.quantity * nextUnitPrice
                  : plant.totalPrice;
              const nextSource:
                | 'owner_override'
                | 'vendor_min'
                | 'vendor_average'
                | 'estimated' = hasDbPrice
                ? sp.effectivePriceSource === 'owner_override'
                  ? 'owner_override'
                  : 'vendor_min'
                : plant.priceSource || 'estimated';

              if (
                nextName !== plant.name ||
                sp.speciesId !== plant.speciesId ||
                nextBotanical !== (plant.botanicalName || '') ||
                nextUnitPrice !== plant.unitPrice ||
                nextSource !== plant.priceSource ||
                nextWatering !== plant.watering ||
                nextFertilizer !== plant.fertilizer ||
                nextSunlight !== plant.sunlightCare ||
                nextMaintenance !== plant.maintenanceNeeded
              ) {
                changed = true;
              }

              return {
                ...plant,
                speciesId: sp.speciesId,
                name: nextName,
                botanicalName: nextBotanical,
                watering: nextWatering,
                fertilizer: nextFertilizer,
                sunlightCare: nextSunlight,
                maintenanceNeeded: nextMaintenance,
                recommendedSupplyTags:
                  sp.recommendedSupplyTags.length > 0
                    ? sp.recommendedSupplyTags
                    : plant.recommendedSupplyTags,
                unitPrice: nextUnitPrice,
                totalPrice: nextTotalPrice,
                minVendorPrice: sp.minVendorPrice ?? null,
                ownerPrice: sp.ownerPrice ?? null,
                effectivePrice: sp.effectivePrice ?? null,
                vendorListingCount: sp.vendorListingCount,
                pricedListingCount: sp.pricedListingCount,
                priceSource: nextSource,
              };
            });

            // Sync Itemized Cost plant lines with the plant_pricing table
            const usedCostIndices = new Set<number>();
            const nextCostItems = opt.costItems.map((line) => ({ ...line }));

            for (const plant of nextPlants) {
              const idx = nextCostItems.findIndex((c, i) => {
                if (usedCostIndices.has(i) || c.category !== 'plant') return false;
                if (plant.speciesId && c.speciesId === plant.speciesId) return true;
                const itemLower = c.item.toLowerCase();
                return itemLower.includes(plant.name.toLowerCase());
              });

              const hasDbPrice =
                opt.currencyCode === 'INR' &&
                plant.effectivePrice !== null &&
                plant.effectivePrice !== undefined &&
                plant.effectivePrice > 0;

              if (idx >= 0) {
                usedCostIndices.add(idx);
                const row = nextCostItems[idx];
                const priceVal = hasDbPrice
                  ? Math.max(1, Math.round(plant.effectivePrice!))
                  : row.unitPrice;
                const nextNote = hasDbPrice
                  ? plant.priceSource === 'owner_override'
                    ? 'Owner-set catalog price'
                    : `Min vendor price across ${plant.pricedListingCount || 0} priced listing${
                        (plant.pricedListingCount || 0) === 1 ? '' : 's'
                      }`
                  : row.notes;

                if (
                  row.speciesId !== plant.speciesId ||
                  row.unitPrice !== priceVal ||
                  row.totalPrice !== row.quantity * priceVal ||
                  row.priceSource !== plant.priceSource ||
                  row.notes !== nextNote
                ) {
                  changed = true;
                  nextCostItems[idx] = {
                    ...row,
                    speciesId: plant.speciesId,
                    unitPrice: priceVal,
                    totalPrice: row.quantity * priceVal,
                    priceSource: plant.priceSource,
                    notes: nextNote,
                  };
                }
              }
            }

            if (!changed) return opt;

            const nextEstimatedTotal = nextCostItems.reduce(
              (sum, r) => sum + r.totalPrice,
              0
            );
            const nextToken = computeTokenAmount(
              nextEstimatedTotal,
              opt.currencyCode
            );

            return {
              ...opt,
              plants: nextPlants,
              costItems: nextCostItems,
              estimatedTotal: nextEstimatedTotal,
              tokenDepositAmount: nextToken,
            };
          });

          if (changed) {
            onOptionsUpdated?.(artifact.id, nextOptions);
          }
          return changed ? nextOptions : prevOptions;
        });

        if (!cancelled) {
          setDbPlantSyncStatus((prev) => ({ ...prev, [target.id]: 'synced' }));
        }
      } catch (err) {
        if (!cancelled && !(err instanceof DOMException && err.name === 'AbortError')) {
          setDbPlantSyncStatus((prev) => ({ ...prev, [target.id]: 'error' }));
        }
      }
    }

    void syncDesignPlantsFromDb(currentOpt);

    return () => {
      cancelled = true;
      controller.abort();
    };
    // Intentionally keyed on focusedId so selecting a design fetches fresh DB plants & owner pricing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId]);

  const canGoPrev = safePage > 0;
  const canGoNext = safePage < pageCount - 1;

  const fetchMaterialThumbnail = useCallback(
    async (params: {
      cacheKey: string;
      name: string;
      category: string;
      details: string;
      styleContext: string;
      afterImageUrl?: string;
    }) => {
      setThumbnails((prev) => ({
        ...prev,
        [params.cacheKey]: { status: 'loading' },
      }));

      try {
        const parsedRef = params.afterImageUrl
          ? parseDataUrl(params.afterImageUrl)
          : null;

        const res = await fetch('/api/material-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: params.name,
            category: params.category,
            details: params.details,
            styleContext: params.styleContext,
            referenceImageBase64: parsedRef?.base64,
            referenceMimeType: parsedRef?.mimeType,
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          imageUrl?: string;
        };

        if (!res.ok || !payload.imageUrl) {
          setThumbnails((prev) => ({
            ...prev,
            [params.cacheKey]: { status: 'error' },
          }));
          return;
        }

        setThumbnails((prev) => ({
          ...prev,
          [params.cacheKey]: {
            status: 'ready',
            imageUrl: payload.imageUrl,
          },
        }));
      } catch {
        setThumbnails((prev) => ({
          ...prev,
          [params.cacheKey]: { status: 'error' },
        }));
      }
    },
    []
  );

  // Generate material & plant thumbnails matching the rendered design photo when a design is selected
  useEffect(() => {
    if (!focusedOption) return;

    let cancelled = false;
    const tasks: Array<{
      cacheKey: string;
      name: string;
      category: string;
      details: string;
    }> = [];

    for (const item of focusedOption.decorItems) {
      const cacheKey = `${focusedOption.id}::decor::${item.name}`;
      if (!startedKeysRef.current.has(cacheKey)) {
        startedKeysRef.current.add(cacheKey);
        tasks.push({
          cacheKey,
          name: item.name,
          category: CATEGORY_LABELS[item.category] || item.category,
          details: item.details || `${item.category} used in the balcony layout`,
        });
      }
    }

    for (const plant of focusedOption.plants) {
      const cacheKey = `${focusedOption.id}::plant::${plant.name}`;
      if (!startedKeysRef.current.has(cacheKey)) {
        startedKeysRef.current.add(cacheKey);
        tasks.push({
          cacheKey,
          name: `${plant.name} in ${plant.potPairing}`,
          category: 'Potted Plant',
          details: `${plant.botanicalName || plant.name}, ${plant.placement} placement, paired with ${plant.potPairing}`,
        });
      }
    }

    if (tasks.length === 0) return;

    let cursor = 0;
    const runQueue = async () => {
      while (!cancelled && cursor < tasks.length) {
        const nextTask = tasks[cursor++];
        if (!nextTask) break;
        await fetchMaterialThumbnail({
          ...nextTask,
          styleContext: `${focusedOption.styleLabel} (${focusedOption.title})`,
          afterImageUrl: focusedOption.afterImageUrl,
        });
      }
    };

    // Up to 2 concurrent thumbnail requests so the selected design loads briskly
    void Promise.all([runQueue(), runQueue()]);

    return () => {
      cancelled = true;
    };
  }, [focusedOption, fetchMaterialThumbnail]);

  const handleSelectDesign = (opt: LandscapeOptionItem, shouldScroll = true) => {
    setFocusedId(opt.id);
    setActiveAngleIndex(0);
    setDetailTab('picture');
    setPictureMode('after');
    onSelectOption?.(artifact.id, opt, 'full');

    if (opt.afterImageUrl && onInspectOptionBeforeAfter) {
      onInspectOptionBeforeAfter({
        id: `ba-${opt.id}`,
        type: 'before_after',
        title: `Layout ${formatOptionNum(opt.optionNumber)} — ${opt.title}`,
        summary: opt.summary,
        beforeImageUrl: opt.beforeImageUrl,
        afterImageUrl: opt.afterImageUrl,
        editInstructions: opt.visualEditPrompt,
        preservedElements: [
          'Original structure & railing',
          'Existing floor plane',
          'Natural exterior view',
        ],
      });
    }

    if (shouldScroll) {
      setTimeout(() => {
        detailPanelRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
    }
  };

  const handleGoToPage = (targetPage: number) => {
    const clamped = Math.max(0, Math.min(pageCount - 1, targetPage));
    if (clamped === safePage) return;
    setCurrentPage(clamped);
    setFocusedId(null);
  };

  const handlePrevPage = () => {
    if (!canGoPrev) return;
    handleGoToPage(safePage - 1);
  };

  const handleNextPage = () => {
    if (!canGoNext) return;
    handleGoToPage(safePage + 1);
  };

  const handleRetryRender = async (option: LandscapeOptionItem) => {
    if (retryingId) return;
    setRetryingId(option.id);
    try {
      const parsed = parseDataUrl(option.beforeImageUrl);
      const res = await fetch('/api/render-option', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: parsed.base64,
          mimeType: parsed.mimeType,
          editInstructions: option.visualEditPrompt,
          styleLabel: option.styleLabel,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        afterImageUrl?: string;
        error?: string;
      };

      const updated = options.map((o) => {
        if (o.id !== option.id) return o;
        if (!res.ok || !payload.afterImageUrl) {
          return {
            ...o,
            imageError:
              payload.error || 'Could not render this pictorial layout.',
          };
        }
        return {
          ...o,
          afterImageUrl: payload.afterImageUrl,
          imageError: undefined,
        };
      });

      setOptions(updated);
      onOptionsUpdated?.(artifact.id, updated);
      const updatedTarget = updated.find((o) => o.id === option.id);
      if (updatedTarget && focusedId === option.id && updatedTarget.afterImageUrl) {
        onSelectOption?.(
          artifact.id,
          updatedTarget,
          pictureMode === 'slider' ? 'compare' : 'full'
        );
      }
    } catch {
      const updated = options.map((o) =>
        o.id === option.id
          ? { ...o, imageError: 'Network error retrying image render.' }
          : o
      );
      setOptions(updated);
    } finally {
      setRetryingId(null);
    }
  };

  const getOptionPerspectives = useCallback(
    (option: LandscapeOptionItem): LandscapePerspectiveView[] => {
      if (option.perspectiveViews && option.perspectiveViews.length > 0) {
        return option.perspectiveViews;
      }
      const extras = artifact.additionalBeforeImageUrls || [];
      if (extras.length === 0) {
        return [
          {
            angleIndex: 0,
            label: 'Angle 1 (Primary)',
            beforeImageUrl: option.beforeImageUrl,
            afterImageUrl: option.afterImageUrl,
            imageError: option.imageError,
          },
        ];
      }
      return [
        {
          angleIndex: 0,
          label: 'Angle 1 (Primary)',
          beforeImageUrl: option.beforeImageUrl,
          afterImageUrl: option.afterImageUrl,
          imageError: option.imageError,
        },
        ...extras.map((url, idx) => ({
          angleIndex: idx + 1,
          label: `Angle ${idx + 2}`,
          beforeImageUrl: url,
        })),
      ];
    },
    [artifact.additionalBeforeImageUrls]
  );

  const handleRenderPerspective = async (
    option: LandscapeOptionItem,
    angleIndex: number
  ) => {
    const angleKey = `${option.id}:${angleIndex}`;
    if (renderingAngleKey) return;
    const currentViews = getOptionPerspectives(option);
    const targetView = currentViews.find((v) => v.angleIndex === angleIndex);
    if (!targetView) return;

    setRenderingAngleKey(angleKey);
    try {
      const targetParsed = parseDataUrl(targetView.beforeImageUrl);
      const refParsed =
        angleIndex > 0 && option.afterImageUrl
          ? parseDataUrl(option.afterImageUrl)
          : null;

      const res = await fetch('/api/render-option', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: targetParsed.base64,
          mimeType: targetParsed.mimeType,
          editInstructions: option.visualEditPrompt,
          styleLabel: option.styleLabel,
          referenceAfterBase64: refParsed?.base64,
          referenceAfterMimeType: refParsed?.mimeType,
          angleLabel: targetView.label,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        afterImageUrl?: string;
        error?: string;
      };

      const nextViews = currentViews.map((v) => {
        if (v.angleIndex !== angleIndex) return v;
        if (!res.ok || !payload.afterImageUrl) {
          return {
            ...v,
            imageError:
              payload.error || `Could not render ${targetView.label}.`,
          };
        }
        return {
          ...v,
          afterImageUrl: payload.afterImageUrl,
          imageError: undefined,
        };
      });

      const updated = options.map((o) =>
        o.id !== option.id
          ? o
          : {
              ...o,
              ...(angleIndex === 0 && payload.afterImageUrl
                ? { afterImageUrl: payload.afterImageUrl, imageError: undefined }
                : {}),
              perspectiveViews: nextViews,
            }
      );

      setOptions(updated);
      onOptionsUpdated?.(artifact.id, updated);
    } catch {
      const nextViews = currentViews.map((v) =>
        v.angleIndex !== angleIndex
          ? v
          : {
              ...v,
              imageError: 'Network error rendering this camera angle.',
            }
      );
      const updated = options.map((o) =>
        o.id === option.id ? { ...o, perspectiveViews: nextViews } : o
      );
      setOptions(updated);
    } finally {
      setRenderingAngleKey(null);
    }
  };

  const handleToggleCostItem = (optionId: string, itemIdx: number) => {
    const updated = options.map((opt) => {
      if (opt.id !== optionId) return opt;
      return {
        ...opt,
        costItems: opt.costItems.map((line, idx) =>
          idx === itemIdx ? { ...line, excluded: !line.excluded } : line
        ),
      };
    });
    setOptions(updated);
    onOptionsUpdated?.(artifact.id, updated);
    const updatedOpt = updated.find((o) => o.id === optionId);
    if (updatedOpt && focusedId === optionId) {
      onSelectOption?.(
        artifact.id,
        updatedOpt,
        pictureMode === 'slider' ? 'compare' : 'full'
      );
    }
  };

  const handleRestoreAllCostItems = (optionId: string) => {
    const updated = options.map((opt) => {
      if (opt.id !== optionId) return opt;
      return {
        ...opt,
        costItems: opt.costItems.map((line) => ({ ...line, excluded: false })),
      };
    });
    setOptions(updated);
    onOptionsUpdated?.(artifact.id, updated);
    const updatedOpt = updated.find((o) => o.id === optionId);
    if (updatedOpt && focusedId === optionId) {
      onSelectOption?.(
        artifact.id,
        updatedOpt,
        pictureMode === 'slider' ? 'compare' : 'full'
      );
    }
  };

  const syncOptionCostMutation = (
    optionId: string,
    mutateCostItems: (items: CostLineItem[]) => CostLineItem[]
  ) => {
    const updated = options.map((opt) => {
      if (opt.id !== optionId) return opt;
      const nextCostItems = mutateCostItems(opt.costItems);
      const nextEstimatedTotal = nextCostItems.reduce(
        (sum, r) => sum + r.totalPrice,
        0
      );
      const nextToken = computeTokenAmount(nextEstimatedTotal, opt.currencyCode);
      return {
        ...opt,
        costItems: nextCostItems,
        estimatedTotal: nextEstimatedTotal,
        tokenDepositAmount: nextToken,
      };
    });
    setOptions(updated);
    onOptionsUpdated?.(artifact.id, updated);
    const updatedOpt = updated.find((o) => o.id === optionId);
    if (updatedOpt && focusedId === optionId) {
      onSelectOption?.(
        artifact.id,
        updatedOpt,
        pictureMode === 'slider' ? 'compare' : 'full'
      );
    }
  };

  const handleAddCareMaterial = (
    optionId: string,
    material: CareMaterialRecommendation
  ) => {
    const itemName = getCareMaterialCostItemName(material);
    syncOptionCostMutation(optionId, (items) => {
      const existingIdx = items.findIndex(
        (c) => c.item.toLowerCase() === itemName.toLowerCase()
      );
      if (existingIdx >= 0) {
        return items.map((line, idx) => {
          if (idx !== existingIdx) return line;
          const nextQty = line.excluded ? 1 : line.quantity + 1;
          return {
            ...line,
            excluded: false,
            quantity: nextQty,
            totalPrice: nextQty * line.unitPrice,
          };
        });
      }
      return [
        ...items,
        {
          item: itemName,
          category: 'soil_care',
          placement: 'general',
          quantity: 1,
          unitPrice: material.unitPrice,
          totalPrice: material.unitPrice,
          notes:
            material.matchedPlants.length > 0
              ? `Plant health supply for ${material.matchedPlants.join(', ')}`
              : material.whyNeeded,
        },
      ];
    });
  };

  const handleUpdateCareMaterialQty = (
    optionId: string,
    materialName: string,
    delta: number
  ) => {
    syncOptionCostMutation(optionId, (items) => {
      const next: CostLineItem[] = [];
      for (const line of items) {
        if (line.item.toLowerCase() !== materialName.toLowerCase()) {
          next.push(line);
          continue;
        }
        const nextQty = line.quantity + delta;
        if (nextQty <= 0) {
          continue;
        }
        next.push({
          ...line,
          excluded: false,
          quantity: nextQty,
          totalPrice: nextQty * line.unitPrice,
        });
      }
      return next;
    });
  };

  const handleAddAllCareMaterials = (
    optionId: string,
    materialsToAdd: CareMaterialRecommendation[]
  ) => {
    syncOptionCostMutation(optionId, (items) => {
      const next = [...items];
      for (const material of materialsToAdd) {
        const itemName = getCareMaterialCostItemName(material);
        const existingIdx = next.findIndex(
          (c) => c.item.toLowerCase() === itemName.toLowerCase()
        );
        if (existingIdx >= 0) {
          const line = next[existingIdx];
          if (line.excluded) {
            next[existingIdx] = {
              ...line,
              excluded: false,
              quantity: Math.max(1, line.quantity),
              totalPrice: Math.max(1, line.quantity) * line.unitPrice,
            };
          }
        } else {
          next.push({
            item: itemName,
            category: 'soil_care',
            placement: 'general',
            quantity: 1,
            unitPrice: material.unitPrice,
            totalPrice: material.unitPrice,
            notes:
              material.matchedPlants.length > 0
                ? `Plant health supply for ${material.matchedPlants.join(', ')}`
                : material.whyNeeded,
          });
        }
      }
      return next;
    });
  };

  const handleGenerateRealisticPreview = useCallback(
    async (targetOption: LandscapeOptionItem, customChangeText?: string) => {
      if (!targetOption.beforeImageUrl) return;
      if (plantRegenTimerRef.current) {
        window.clearTimeout(plantRegenTimerRef.current);
      }

      const trimmedCustomChange = (customChangeText ?? changeRequestByOption[targetOption.id] ?? '').trim();
      const pins = placedPinsByOption[targetOption.id] || [];
      const pendingEdits = pendingPlantEditsByOption[targetOption.id] || [];
      const changeSummary =
        trimmedCustomChange ||
        (pendingEdits.length > 0
          ? pendingEdits.slice(-3).join(', ')
          : pins.length > 0
            ? `Blending ${pins.length} pinned plant${pins.length === 1 ? '' : 's'}`
            : 'Refreshing layout preview');

      setPlantRegenError(null);
      setPlantRegenLabel(changeSummary);
      setRegeneratingPlantDesignId(targetOption.id);
      setPictureMode('after');
      setActiveAngleIndex(0);
      setActivePinId(null);

      const seq = ++plantRegenSeqRef.current;

      try {
        const latestOption =
          optionsRef.current.find((o) => o.id === targetOption.id) ||
          targetOption;
        const baseParsed = parseDataUrl(latestOption.beforeImageUrl);
        const refParsed = latestOption.afterImageUrl
          ? parseDataUrl(latestOption.afterImageUrl)
          : null;
        const plantListText = latestOption.plants
          .map((p) => `${p.quantity}× ${p.name} (${p.placement})`)
          .join(', ');
        const pinLayoutInstructions =
          pins.length > 0
            ? `Exact user-chosen plant placements on the photo: ${pins
                .map(describePinPosition)
                .join('; ')}.`
            : '';

        const editInstructions = [
          latestOption.visualEditPrompt ||
            `Transform this ${artifact.city} space in ${latestOption.styleLabel} style.`,
          trimmedCustomChange
            ? `SPECIFIC USER MODIFICATION REQUEST (apply clearly): ${trimmedCustomChange}.`
            : '',
          plantListText
            ? `Updated plant selection to feature clearly in the space: ${plantListText}.`
            : 'Simplify to clean planters and greenery matching the design style.',
          pinLayoutInstructions,
          pendingEdits.length > 0
            ? `Latest user plant changes: ${pendingEdits.join(', ')}.`
            : '',
          'Keep the existing space architecture, railing, floor, lighting, and overall layout cohesive while naturally blending all updated plants and requested changes into realistic pots with natural shadows.',
        ]
          .filter(Boolean)
          .join(' ');

        const res = await fetch('/api/render-option', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: baseParsed.base64,
            mimeType: baseParsed.mimeType,
            editInstructions,
            styleLabel: latestOption.styleLabel,
            ...(refParsed?.base64
              ? {
                  referenceAfterBase64: refParsed.base64,
                  referenceAfterMimeType: refParsed.mimeType,
                }
              : {}),
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          afterImageUrl?: string;
          error?: string;
        };

        if (seq !== plantRegenSeqRef.current) return;

        if (!res.ok || !payload.afterImageUrl) {
          setPlantRegenError(
            payload.error ||
              'Could not regenerate the design preview with your changes.'
          );
          return;
        }

        const nextOptions = optionsRef.current.map((o) => {
          if (o.id !== latestOption.id) return o;
          const nextPerspectives = o.perspectiveViews?.map((pv) =>
            pv.angleIndex === 0
              ? {
                  ...pv,
                  afterImageUrl: payload.afterImageUrl,
                  imageError: undefined,
                }
              : pv
          );
          return {
            ...o,
            afterImageUrl: payload.afterImageUrl,
            imageError: undefined,
            visualEditPrompt: editInstructions,
            ...(nextPerspectives ? { perspectiveViews: nextPerspectives } : {}),
          };
        });

        setOptions(nextOptions);
        onOptionsUpdated?.(artifact.id, nextOptions);
        const refreshed = nextOptions.find((o) => o.id === latestOption.id);
        if (refreshed) {
          onSelectOption?.(artifact.id, refreshed, 'full', true);
        }
        setEditedMetaByOption((prev) => ({
          ...prev,
          [latestOption.id]: {
            editCount: (prev[latestOption.id]?.editCount || 0) + 1,
            lastChange: changeSummary,
          },
        }));
        setPlacedPinsByOption((prev) => ({ ...prev, [latestOption.id]: [] }));
        setPendingPlantEditsByOption((prev) => ({ ...prev, [latestOption.id]: [] }));
        if (trimmedCustomChange) {
          setChangeRequestByOption((prev) => ({ ...prev, [latestOption.id]: '' }));
        }
        setPlantRegenError(null);
      } catch {
        if (seq === plantRegenSeqRef.current) {
          setPlantRegenError(
            'Network error while regenerating the design preview.'
          );
        }
      } finally {
        if (seq === plantRegenSeqRef.current) {
          setRegeneratingPlantDesignId(null);
          setPlantRegenLabel(null);
        }
      }
    },
    [
      artifact.city,
      artifact.id,
      changeRequestByOption,
      onOptionsUpdated,
      onSelectOption,
      pendingPlantEditsByOption,
      placedPinsByOption,
    ]
  );

  const handlePinPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    optionId: string,
    pinId: string
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setActivePinId(pinId);
    setDraggingPin({ optionId, pinId });
  };

  const handlePinPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingPin || !photoCanvasRef.current) return;
    const rect = photoCanvasRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const xPct = Math.min(88, Math.max(12, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.min(84, Math.max(16, ((e.clientY - rect.top) / rect.height) * 100));
    setPlacedPinsByOption((prev) => ({
      ...prev,
      [draggingPin.optionId]: (prev[draggingPin.optionId] || []).map((pin) =>
        pin.id === draggingPin.pinId ? { ...pin, xPct, yPct } : pin
      ),
    }));
  };

  const handlePinPointerUp = () => {
    setDraggingPin(null);
  };

  const handleResizePin = (
    optionId: string,
    pinId: string,
    size: PlacedPlantPin['size']
  ) => {
    setPlacedPinsByOption((prev) => ({
      ...prev,
      [optionId]: (prev[optionId] || []).map((pin) =>
        pin.id === pinId ? { ...pin, size } : pin
      ),
    }));
  };

  const handleRemovePinAndPlant = (optionId: string, pin: PlacedPlantPin) => {
    setPlacedPinsByOption((prev) => ({
      ...prev,
      [optionId]: (prev[optionId] || []).filter((p) => p.id !== pin.id),
    }));
    setActivePinId((prev) => (prev === pin.id ? null : prev));
    setGallerySelectedSpeciesIds((prev) =>
      prev.filter((id) => id !== pin.speciesId)
    );
    const updated = options.map((opt) => {
      if (opt.id !== optionId) return opt;
      const nextPlants = opt.plants.filter(
        (p) =>
          p.speciesId !== pin.speciesId &&
          p.name.toLowerCase() !== pin.name.toLowerCase()
      );
      const nextCostItems = opt.costItems.filter(
        (c) =>
          !(
            c.category === 'plant' &&
            c.item.toLowerCase().includes(pin.name.toLowerCase())
          )
      );
      const nextEstimatedTotal = nextCostItems.reduce((s, r) => s + r.totalPrice, 0);
      return {
        ...opt,
        plants: nextPlants,
        costItems: nextCostItems,
        estimatedTotal: nextEstimatedTotal,
        tokenDepositAmount: computeTokenAmount(nextEstimatedTotal, opt.currencyCode),
      };
    });
    setOptions(updated);
    onOptionsUpdated?.(artifact.id, updated);
    setPendingPlantEditsByOption((prev) => ({
      ...prev,
      [optionId]: [...(prev[optionId] || []).filter((m) => !m.includes(pin.name)), `Removed ${pin.name}`],
    }));
  };

  const handleTogglePlantSelection = (species: MatchedSpeciesCard) => {
    // Always keep gallery-level selection synced for "Redesign with Selected Plants"
    setGallerySelectedSpeciesIds((prev) =>
      prev.includes(species.speciesId)
        ? prev.filter((id) => id !== species.speciesId)
        : [...prev, species.speciesId]
    );

    // If a specific design is currently focused, immediately add or remove the plant in that design
    if (!focusedOption) return;

    const targetOptionId = focusedOption.id;
    const isAlreadyInDesign = focusedOption.plants.some(
      (p) =>
        p.speciesId === species.speciesId ||
        p.name.toLowerCase() === species.commonName.toLowerCase()
    );

    const hasPricingTablePrice =
      species.effectivePrice !== null &&
      species.effectivePrice !== undefined &&
      species.effectivePrice > 0;
    const baseInrUnit = hasPricingTablePrice
      ? Math.round(species.effectivePrice!)
      : species.minVendorPrice && species.minVendorPrice > 0
        ? Math.round(species.minVendorPrice)
        : 240;
    const resolvedUnitPrice =
      focusedOption.currencyCode === 'INR'
        ? baseInrUnit
        : Math.max(8, Math.round(baseInrUnit / 25));
    const resolvedPriceSource: 'owner_override' | 'vendor_min' | 'estimated' =
      hasPricingTablePrice
        ? species.effectivePriceSource === 'owner_override'
          ? 'owner_override'
          : 'vendor_min'
        : species.minVendorPrice && species.minVendorPrice > 0
          ? 'vendor_min'
          : 'estimated';
    const resolvedPriceNote =
      resolvedPriceSource === 'owner_override'
        ? 'Owner-set catalog price'
        : resolvedPriceSource === 'vendor_min'
          ? `Min vendor price across ${species.pricedListingCount || species.vendorListingCount} listings`
          : 'Selected plant suited to your site conditions';

    const updated = options.map((opt) => {
      if (opt.id !== targetOptionId) return opt;

      let nextPlants = opt.plants;
      let nextCostItems = opt.costItems;

      if (isAlreadyInDesign) {
        nextPlants = opt.plants.filter(
          (p) =>
            p.speciesId !== species.speciesId &&
            p.name.toLowerCase() !== species.commonName.toLowerCase()
        );
        nextCostItems = opt.costItems.filter(
          (c) =>
            !(
              c.category === 'plant' &&
              c.item.toLowerCase().includes(species.commonName.toLowerCase())
            )
        );
      } else {
        const placement: 'hanging' | 'railing' | 'floor' =
          species.recommendedSupplyTags.includes('hanging_basket')
            ? 'hanging'
            : species.recommendedSupplyTags.includes('railing_planter')
              ? 'railing'
              : 'floor';

        nextPlants = [
          ...opt.plants,
          {
            speciesId: species.speciesId,
            name: species.commonName,
            botanicalName: species.careGuide?.botanicalName || species.commonName,
            placement,
            quantity: 1,
            potPairing:
              placement === 'hanging'
                ? 'Hanging basket planter'
                : placement === 'railing'
                  ? 'Railing planter box'
                  : 'Terracotta / ceramic pot',
            sunlightCare:
              species.careGuide?.sunlight ||
              (species.lightNeeds[0]
                ? formatLightTag(species.lightNeeds[0])
                : undefined),
            watering:
              species.careGuide?.watering ||
              formatWaterLabel(species.waterFrequency),
            maintenanceNeeded: species.careGuide?.soilMix,
            unitPrice: resolvedUnitPrice,
            totalPrice: resolvedUnitPrice,
            avgVendorPrice: species.avgVendorPrice,
            minVendorPrice: species.minVendorPrice ?? null,
            ownerPrice: species.ownerPrice ?? null,
            effectivePrice: species.effectivePrice ?? null,
            vendorListingCount: species.vendorListingCount,
            pricedListingCount: species.pricedListingCount,
            priceSource: resolvedPriceSource,
            recommendedSupplyTags: species.recommendedSupplyTags,
          },
        ];

        nextCostItems = [
          ...opt.costItems,
          {
            item: species.commonName,
            category: 'plant',
            placement,
            quantity: 1,
            unitPrice: resolvedUnitPrice,
            totalPrice: resolvedUnitPrice,
            speciesId: species.speciesId,
            priceSource: resolvedPriceSource,
            notes: resolvedPriceNote,
          },
        ];
      }

      const nextEstimatedTotal = nextCostItems.reduce(
        (sum, r) => sum + r.totalPrice,
        0
      );
      const nextToken = computeTokenAmount(nextEstimatedTotal, opt.currencyCode);

      return {
        ...opt,
        plants: nextPlants,
        costItems: nextCostItems,
        estimatedTotal: nextEstimatedTotal,
        tokenDepositAmount: nextToken,
      };
    });

    setOptions(updated);
    onOptionsUpdated?.(artifact.id, updated);
    const updatedOpt = updated.find((o) => o.id === targetOptionId);
    if (updatedOpt) {
      onSelectOption?.(
        artifact.id,
        updatedOpt,
        pictureMode === 'slider' ? 'compare' : 'full'
      );
      setPictureMode('after');
      setActiveAngleIndex(0);

      if (isAlreadyInDesign) {
        setPlacedPinsByOption((prev) => ({
          ...prev,
          [targetOptionId]: (prev[targetOptionId] || []).filter(
            (pin) =>
              pin.speciesId !== species.speciesId &&
              pin.name.toLowerCase() !== species.commonName.toLowerCase()
          ),
        }));
      } else {
        const placement: 'hanging' | 'railing' | 'floor' =
          species.recommendedSupplyTags.includes('hanging_basket')
            ? 'hanging'
            : species.recommendedSupplyTags.includes('railing_planter')
              ? 'railing'
              : 'floor';
        const existingPins = placedPinsByOption[targetOptionId] || [];
        const baseY = placement === 'hanging' ? 28 : placement === 'railing' ? 50 : 70;
        const offsetX = 24 + ((existingPins.length * 19) % 56);
        const newPin: PlacedPlantPin = {
          id: `pin-${species.speciesId}-${Date.now()}`,
          speciesId: species.speciesId,
          name: species.commonName,
          imageUrl: species.sampleImageUrl ?? null,
          xPct: Math.min(82, Math.max(18, offsetX)),
          yPct: Math.min(80, Math.max(20, baseY + (existingPins.length % 2 === 0 ? -3 : 3))),
          size: 'md',
        };
        setPlacedPinsByOption((prev) => ({
          ...prev,
          [targetOptionId]: [
            ...(prev[targetOptionId] || []).filter((p) => p.speciesId !== species.speciesId),
            newPin,
          ],
        }));
        setActivePinId(newPin.id);
      }

      setPendingPlantEditsByOption((prev) => ({
        ...prev,
        [targetOptionId]: [
          ...(prev[targetOptionId] || []).filter((m) => !m.includes(species.commonName)),
          isAlreadyInDesign
            ? `Removed ${species.commonName}`
            : `Added ${species.commonName}`,
        ],
      }));
    }
  };

  const handleDownloadEnlarged = (opt: LandscapeOptionItem) => {
    if (!opt.afterImageUrl) return;
    const link = document.createElement('a');
    link.href = opt.afterImageUrl;
    link.download = `ai-scape-layout-${formatOptionNum(opt.optionNumber)}.png`;
    link.click();
  };

  if (options.length === 0) return null;

  const activeSelectedPlantIds = focusedOption
    ? Array.from(
        new Set([
          ...focusedOption.plants
            .map((p) => p.speciesId)
            .filter((id): id is string => Boolean(id)),
          ...gallerySelectedSpeciesIds,
        ])
      )
    : gallerySelectedSpeciesIds;

  const focusedTotals = focusedOption ? computeOptionTotals(focusedOption) : null;

  const focusedPerspectives: LandscapePerspectiveView[] = focusedOption
    ? getOptionPerspectives(focusedOption)
    : [];
  const activePerspective: LandscapePerspectiveView | null =
    focusedPerspectives.find((v) => v.angleIndex === activeAngleIndex) ||
    focusedPerspectives[0] ||
    null;

  const focusedBeforeAfter: BeforeAfterArtifact | null =
    focusedOption && activePerspective?.afterImageUrl
      ? {
          id: `ba-${focusedOption.id}-a${activePerspective.angleIndex}`,
          type: 'before_after',
          title: `Layout ${formatOptionNum(focusedOption.optionNumber)} — ${focusedOption.title}${
            focusedPerspectives.length > 1 ? ` (${activePerspective.label})` : ''
          }`,
          summary: focusedOption.summary,
          beforeImageUrl: activePerspective.beforeImageUrl,
          afterImageUrl: activePerspective.afterImageUrl,
          editInstructions: focusedOption.visualEditPrompt,
          preservedElements: [
            'Original structure & railing',
            'Existing floor plane',
            'Natural exterior view',
          ],
        }
      : null;

  const visibleRangeStart = pageStart + 1;
  const visibleRangeEnd = pageStart + visibleOptions.length;

  return (
    <section className="rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-2xs overflow-hidden">
      {/* Gallery Header */}
      <div className="border-b border-[#E6E0D5] bg-white px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#C25E3A] font-semibold">
              <span>Layout Options</span>
              <span aria-hidden="true">·</span>
              <span>{artifact.city}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[#5B635C]">
                {totalGenerated} designs ready
              </span>
            </div>
            <h3 className="font-display text-xl font-medium tracking-tight text-[#181C18]">
              {artifact.title}
            </h3>
            <p className="text-xs leading-relaxed text-[#576158] max-w-2xl">
              {artifact.climateNote} Compare the layout designs and estimated
              costs below—click any design to view its enlarged picture, plant
              care materials to buy (cocopeat, sand, compost, fertilizers), and
              itemized cost breakdown.
            </p>
            <EnvironmentConditionsStrip
              city={artifact.city}
              lightCondition={artifact.lightCondition}
              conditions={artifact.environmentConditions}
              className="pt-2 mt-1 border-t border-[#F0ECE4]"
            />
          </div>
        </div>
      </div>

      {/* Persistent Chosen & Edited Designs Strip (quick switching without losing work) */}
      {(() => {
        type StripEntry = {
          key: string;
          label: string;
          title: string;
          imageUrl?: string;
          currencySymbol: string;
          estimatedTotal: number;
          editCount: number;
          isActive: boolean;
          localOption?: LandscapeOptionItem;
          persistedDesign?: PersistedSelectedDesign;
        };

        const entries: StripEntry[] = [];
        const seenTitlesAndNums = new Set<string>();

        for (const opt of options) {
          const meta = editedMetaByOption[opt.id];
          const pendingCount = (pendingPlantEditsByOption[opt.id] || []).length;
          const matchesPersisted = selectedDesigns.find(
            (sd) =>
              sd.optionNumber === opt.optionNumber &&
              sd.title.toLowerCase() === opt.title.toLowerCase()
          );
          if (meta || pendingCount > 0 || matchesPersisted) {
            const key = `local-${opt.id}`;
            seenTitlesAndNums.add(`${opt.optionNumber}:${opt.title.toLowerCase()}`);
            entries.push({
              key,
              label: `Layout ${formatOptionNum(opt.optionNumber)}`,
              title: opt.title,
              imageUrl: opt.afterImageUrl || opt.beforeImageUrl,
              currencySymbol: opt.currencySymbol,
              estimatedTotal: opt.estimatedTotal,
              editCount: (meta?.editCount || 0) + (pendingCount > 0 ? 1 : 0),
              isActive: focusedOption?.id === opt.id,
              localOption: opt,
              persistedDesign: matchesPersisted,
            });
          }
        }

        for (const sd of selectedDesigns) {
          const sig = `${sd.optionNumber}:${sd.title.toLowerCase()}`;
          if (seenTitlesAndNums.has(sig)) continue;
          seenTitlesAndNums.add(sig);
          entries.push({
            key: `sd-${sd.id}`,
            label: `Layout ${formatOptionNum(sd.optionNumber)}`,
            title: sd.title,
            imageUrl: sd.afterImagePreview || sd.beforeImagePreview || undefined,
            currencySymbol: sd.currencySymbol,
            estimatedTotal: sd.estimatedTotal,
            editCount: 0,
            isActive: false,
            persistedDesign: sd,
          });
        }

        if (entries.length === 0) return null;

        return (
          <div className="border-b border-[#E6E0D5] bg-[#F4F2EC] px-4 sm:px-5 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold text-[#1B3B2B]">
                Your Chosen &amp; Edited Designs ({entries.length})
              </p>
              <span className="text-[11px] text-[#5B635C]">
                Switch back anytime to continue editing
              </span>
            </div>
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {entries.map((entry) => (
                <div
                  key={entry.key}
                  onClick={() => {
                    if (entry.localOption) {
                      const idx = options.findIndex((o) => o.id === entry.localOption!.id);
                      if (idx >= 0) setCurrentPage(Math.floor(idx / PAGE_SIZE));
                      handleSelectDesign(entry.localOption, true);
                      setDetailTab('picture');
                    } else if (entry.persistedDesign && onRestoreSelectedDesign) {
                      onRestoreSelectedDesign(entry.persistedDesign);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (entry.localOption) {
                        handleSelectDesign(entry.localOption, true);
                        setDetailTab('picture');
                      } else if (entry.persistedDesign && onRestoreSelectedDesign) {
                        onRestoreSelectedDesign(entry.persistedDesign);
                      }
                    }
                  }}
                  className={`group relative flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors cursor-pointer shrink-0 max-w-[235px] ${
                    entry.isActive
                      ? 'border-[#1B3B2B] bg-white shadow-xs'
                      : 'border-[#DDD7CA] bg-white/80 hover:border-[#1B3B2B]/50 hover:bg-white'
                  }`}
                >
                  <div className="h-10 w-12 overflow-hidden rounded-lg bg-[#EAE4D8] shrink-0">
                    {entry.imageUrl ? (
                      <img
                        src={entry.imageUrl}
                        alt={entry.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#1B3B2B]">
                        <Sprout className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 pr-4">
                    <p className="text-[11px] font-semibold text-[#181C18] truncate">
                      {entry.label} · {entry.title}
                    </p>
                    <p className="text-[10px] text-[#5B635C] font-mono-tabular truncate">
                      {entry.currencySymbol}
                      {entry.estimatedTotal.toLocaleString()}
                      {entry.editCount > 0 ? ' · Edited' : ' · Saved'}
                    </p>
                  </div>
                  {entry.persistedDesign && onDeleteSelectedDesign && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSelectedDesign(entry.persistedDesign!.id);
                      }}
                      aria-label={`Remove ${entry.title} from chosen designs`}
                      className="absolute right-1.5 top-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-[#7A827A] hover:bg-[#FCEAE6] hover:text-[#963B25] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* 3-Up Layout Selection Cards */}
      <div className="p-4 sm:p-5 space-y-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {visibleOptions.map((opt) => {
            const isSelected = focusedOption?.id === opt.id;
            const showingOriginal = Boolean(showOriginalByOption[opt.id]);
            const isRetrying = retryingId === opt.id;
            const totalPlants = opt.plants.reduce(
              (sum, p) => sum + (p.quantity || 1),
              0
            );
            const totalDecor = opt.decorItems.reduce(
              (sum, d) => sum + (d.quantity || 1),
              0
            );

            return (
              <article
                key={opt.id}
                onClick={() => handleSelectDesign(opt, true)}
                className={`group flex flex-col rounded-2xl bg-white overflow-hidden transition-all cursor-pointer ${
                  isSelected
                    ? 'border-2 border-[#1B3B2B] shadow-sm'
                    : 'border border-[#E4DFD4] hover:border-[#B9B1A1]'
                }`}
              >
                {/* Pictorial Render Preview */}
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#ECE7DD]">
                  {opt.afterImageUrl ? (
                    <>
                      <img
                        src={
                          showingOriginal
                            ? opt.beforeImageUrl
                            : opt.afterImageUrl
                        }
                        alt={`${opt.title} (${showingOriginal ? 'Original' : 'Landscaped'})`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                      <span className="absolute left-2.5 top-2.5 rounded-md bg-[#181C18]/80 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#FAF8F4] backdrop-blur-xs">
                        Layout {formatOptionNum(opt.optionNumber)} ·{' '}
                        {opt.styleLabel}
                        {editedMetaByOption[opt.id]?.editCount
                          ? ` · Edited`
                          : ''}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowOriginalByOption((prev) => ({
                            ...prev,
                            [opt.id]: !prev[opt.id],
                          }));
                        }}
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-white/92 px-2.5 py-1 text-[11px] font-medium text-[#181C18] shadow-xs hover:bg-white cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Eye className="h-3 w-3 text-[#1B3B2B]" />
                        {showingOriginal ? 'Show After' : 'Show Before'}
                      </button>
                    </>
                  ) : (
                    <div className="relative h-full w-full">
                      <img
                        src={opt.beforeImageUrl}
                        alt={opt.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover opacity-35"
                      />
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#181C18]/45 p-4 text-center text-white">
                        <AlertCircle className="h-5 w-5 text-[#F6C8B6]" />
                        <p className="text-[11px] leading-snug line-clamp-3">
                          {opt.imageError ||
                            'Pictorial render did not complete.'}
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="subtle"
                          disabled={isRetrying}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleRetryRender(opt);
                          }}
                          className="h-7 text-[11px]"
                        >
                          {isRetrying ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          {isRetrying ? 'Rendering...' : 'Retry Render'}
                        </Button>
                      </div>
                      <span className="absolute left-2.5 top-2.5 rounded-md bg-[#181C18]/80 px-2 py-0.5 text-[11px] font-semibold text-[#FAF8F4]">
                        Layout {formatOptionNum(opt.optionNumber)} ·{' '}
                        {opt.styleLabel}
                      </span>
                    </div>
                  )}
                </div>

                {/* Layout Details & Price */}
                <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B746C]">
                      <span className="truncate">
                        {opt.layoutFocus || opt.styleLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">{opt.maintenanceLevel} care</span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-display text-base font-medium leading-snug text-[#181C18]">
                        {opt.title}
                      </h4>
                      {isSelected && (
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1B3B2B] text-white">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-[#5A635B] line-clamp-2">
                      {opt.tagline}
                    </p>
                  </div>

                  <div className="space-y-2.5 border-t border-[#EFECE4] pt-2.5">
                    <div className="flex items-center justify-between text-[11px] text-[#5B635C]">
                      <span className="inline-flex items-center gap-1">
                        <Flower2 className="h-3 w-3 text-[#216342]" />
                        <span className="font-mono-tabular">{totalPlants}</span>{' '}
                        plants ·{' '}
                        <span className="font-mono-tabular">{totalDecor}</span>{' '}
                        pots &amp; decor
                      </span>
                      <span className="shrink-0">{opt.estimatedSetupTime}</span>
                    </div>

                    {(() => {
                      const cardTotals = computeOptionTotals(opt);
                      return (
                        <div className="flex items-baseline justify-between gap-2 rounded-lg bg-[#FAF8F4] px-3 py-2 border border-[#EFECE4]">
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.07em] text-[#6B746C]">
                              Est. Scaping Cost
                            </p>
                            <p className="font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                              {opt.currencySymbol}
                              {cardTotals.adjustedTotal.toLocaleString()}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] uppercase tracking-[0.07em] text-[#6B746C]">
                              Booking Token
                            </p>
                            <p className="font-mono-tabular text-xs font-semibold text-[#C25E3A]">
                              {opt.currencySymbol}
                              {cardTotals.adjustedToken.toLocaleString()}
                            </p>
                          </div>
                        </div>
                      );
                    })()}

                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected ? 'primary' : 'outline'}
                      className="w-full text-xs whitespace-nowrap"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectDesign(opt, true);
                      }}
                    >
                      {isSelected
                        ? 'Viewing Details Below'
                        : 'View Full Design & Details'}
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Page Navigation Across All 9 Designs */}
        {pageCount > 1 && (
          <nav
            aria-label="Layout pages"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DFD4] bg-white px-4 py-3"
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoPrev}
              onClick={handlePrevPage}
              className="whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Previous
            </Button>

            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-[#525B53]">
              <div className="flex items-center gap-1.5" role="group" aria-label="Page numbers">
                {Array.from({ length: pageCount }, (_, pageIdx) => {
                  const active = pageIdx === safePage;
                  return (
                    <button
                      key={pageIdx}
                      type="button"
                      aria-label={`Page ${pageIdx + 1}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleGoToPage(pageIdx)}
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-mono-tabular font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1B3B2B] text-white shadow-xs'
                          : 'border border-[#E4DFD4] bg-[#FAF8F4] text-[#4A534B] hover:bg-[#EFECE4] hover:text-[#181C18]'
                      }`}
                    >
                      {pageIdx + 1}
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] text-[#6B746C] font-mono-tabular">
                Page {safePage + 1} of {pageCount} · Layouts {visibleRangeStart}–{visibleRangeEnd} of {totalGenerated}
              </span>
            </div>

            <Button
              type="button"
              size="sm"
              variant={canGoNext ? 'primary' : 'outline'}
              disabled={!canGoNext}
              onClick={handleNextPage}
              className="whitespace-nowrap shrink-0"
            >
              Next
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </nav>
        )}

        {/* Selected Design Viewer: Enlarged Picture FIRST -> Material & Plant Care -> Itemized Cost */}
        {focusedOption && (
          <div
            ref={detailPanelRef}
            className="rounded-2xl border border-[#DFD9CC] bg-white overflow-hidden"
          >
            {/* Selected Design Header + Ordered Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECE7DD] bg-[#FCFBF8] px-4 py-3.5 sm:px-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                  <span>Layout {formatOptionNum(focusedOption.optionNumber)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{focusedOption.styleLabel}</span>
                  {focusedOption.layoutFocus && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#C25E3A]">
                        {focusedOption.layoutFocus}
                      </span>
                    </>
                  )}
                </div>
                <h4 className="font-display text-lg font-medium text-[#181C18] mt-0.5">
                  {focusedOption.title}
                </h4>
              </div>

              {/* Ordered 2-Step Flow: 1. Design & Plants -> 2. Materials & Cost */}
              <div
                role="tablist"
                aria-label="Selected design workflow steps"
                className="flex items-center gap-1 rounded-lg bg-[#EFECE4] p-1 overflow-x-auto max-w-full"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === 'picture'}
                  onClick={() => setDetailTab('picture')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    detailTab === 'picture'
                      ? 'bg-white text-[#1B3B2B] shadow-xs'
                      : 'text-[#5A635B] hover:text-[#181C18]'
                  }`}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  1. Design &amp; Plants
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === 'materials_cost'}
                  onClick={() => setDetailTab('materials_cost')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    detailTab === 'materials_cost'
                      ? 'bg-white text-[#1B3B2B] shadow-xs'
                      : 'text-[#5A635B] hover:text-[#181C18]'
                  }`}
                >
                  <Package className="h-3.5 w-3.5" />
                  2. Materials &amp; Cost
                </button>
              </div>
            </div>

            {/* Selected Design Tab Content */}
            <div className="p-4 sm:p-5 space-y-4">
              {/* STEP 1: SIDE-BY-SIDE INTERACTIVE DESIGN PHOTO + PLANT PIN SANDBOX */}
              {detailTab === 'picture' && (() => {
                const currentPins = placedPinsByOption[focusedOption.id] || [];
                const currentPendingEdits = pendingPlantEditsByOption[focusedOption.id] || [];
                const selectedPin = currentPins.find((p) => p.id === activePinId) || null;
                const isRenderingThisOption =
                  regeneratingPlantDesignId === focusedOption.id;
                const hasPendingVisualChanges =
                  currentPins.length > 0 || currentPendingEdits.length > 0;

                const resolvedPreviewAfterUrl =
                  activePerspective?.angleIndex === 0
                    ? activePerspective.afterImageUrl || focusedOption.afterImageUrl
                    : activePerspective?.afterImageUrl;

                return (
                  <div className="space-y-4">
                    <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.85fr)] 2xl:items-start">
                      {/* LEFT COLUMN: Full-Width Photo Canvas + Interactive Plant Pins */}
                      <div className="space-y-3 min-w-0">
                        {/* View Mode Controls */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1 rounded-lg bg-[#FAF8F4] border border-[#E6E0D5] p-1">
                            <button
                              type="button"
                              onClick={() => {
                                setPictureMode('after');
                                onSelectOption?.(artifact.id, focusedOption, 'full');
                              }}
                              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                pictureMode === 'after'
                                  ? 'bg-[#1B3B2B] text-white'
                                  : 'text-[#5A635B] hover:text-[#181C18]'
                              }`}
                            >
                              Full Design
                            </button>
                            {focusedBeforeAfter && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPictureMode('slider');
                                  onSelectOption?.(artifact.id, focusedOption, 'compare');
                                }}
                                className={`inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                  pictureMode === 'slider'
                                    ? 'bg-[#1B3B2B] text-white'
                                    : 'text-[#5A635B] hover:text-[#181C18]'
                                }`}
                              >
                                <SlidersHorizontal className="h-3 w-3" />
                                Compare Before / After
                              </button>
                            )}
                          </div>

                          {activePerspective?.afterImageUrl && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                if (!activePerspective.afterImageUrl) return;
                                const link = document.createElement('a');
                                link.href = activePerspective.afterImageUrl;
                                link.download = `ai-scape-layout-${formatOptionNum(
                                  focusedOption.optionNumber
                                )}-angle-${activePerspective.angleIndex + 1}.png`;
                                link.click();
                              }}
                              className="whitespace-nowrap shrink-0"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Save PNG
                            </Button>
                          )}
                        </div>

                        {/* Multi-Angle Perspective Switcher */}
                        {focusedPerspectives.length > 1 && (
                          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E6E0D5] bg-[#FAF8F4] px-3 py-2">
                            <span className="text-[11px] font-semibold text-[#5A635B] mr-1">
                              Perspectives:
                            </span>
                            {focusedPerspectives.map((view) => {
                              const isActive =
                                activePerspective?.angleIndex === view.angleIndex;
                              const isRenderingThis =
                                renderingAngleKey ===
                                `${focusedOption.id}:${view.angleIndex}`;
                              return (
                                <button
                                  key={view.angleIndex}
                                  type="button"
                                  onClick={() => {
                                    setActiveAngleIndex(view.angleIndex);
                                    if (!view.afterImageUrl) {
                                      setPictureMode('after');
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                                    isActive
                                      ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                                      : 'border-[#D9D2C5] bg-white text-[#2F3730] hover:border-[#1B3B2B]/50'
                                  }`}
                                >
                                  <img
                                    src={view.afterImageUrl || view.beforeImageUrl}
                                    alt={view.label}
                                    className="h-5 w-7 rounded object-cover shrink-0 border border-black/10"
                                  />
                                  <span className="whitespace-nowrap">{view.label}</span>
                                  {isRenderingThis ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : view.afterImageUrl ? (
                                    <Check
                                      className={`h-3 w-3 ${
                                        isActive ? 'text-[#A7E3B9]' : 'text-[#2D6A4F]'
                                      }`}
                                    />
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Enlarged Image Showcase with Draggable Plant Pins */}
                        {pictureMode === 'slider' && focusedBeforeAfter ? (
                          <BeforeAfterSlider
                            artifact={focusedBeforeAfter}
                            onInspect={onInspectOptionBeforeAfter}
                          />
                        ) : (
                          <div
                            ref={photoCanvasRef}
                            onClick={() => setActivePinId(null)}
                            onPointerMove={handlePinPointerMove}
                            onPointerUp={handlePinPointerUp}
                            onPointerCancel={handlePinPointerUp}
                            className="relative aspect-[16/10] min-h-[220px] sm:min-h-[320px] w-full overflow-hidden rounded-2xl border border-[#E4DFD4] bg-[#191D19] select-none"
                          >
                            {resolvedPreviewAfterUrl ? (
                              <>
                                <img
                                  src={resolvedPreviewAfterUrl}
                                  alt={`Enlarged view of ${focusedOption.title} — ${activePerspective?.label || 'Primary View'}`}
                                  referrerPolicy="no-referrer"
                                  draggable={false}
                                  className="h-full w-full object-cover pointer-events-none"
                                />
                                <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-[#1B3B2B]/85 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-xs">
                                  Layout {formatOptionNum(focusedOption.optionNumber)}{' '}
                                  · {focusedOption.styleLabel}
                                  {focusedPerspectives.length > 1 && activePerspective
                                    ? ` · ${activePerspective.label}`
                                    : ''}
                                </span>

                                {/* Interactive Plant Photo Pins (drag to place before blending with AI) */}
                                {(activePerspective?.angleIndex ?? 0) === 0 &&
                                  currentPins.map((pin) => {
                                    const isSelected = activePinId === pin.id;
                                    const dimClass =
                                      pin.size === 'sm'
                                        ? 'h-12 w-12 sm:h-14 sm:w-14'
                                        : pin.size === 'lg'
                                          ? 'h-20 w-20 sm:h-24 sm:w-24'
                                          : 'h-16 w-16 sm:h-[72px] sm:w-[72px]';
                                    return (
                                      <div
                                        key={pin.id}
                                        role="button"
                                        tabIndex={0}
                                        aria-label={`Drag ${pin.name} to reposition on design`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setActivePinId(pin.id);
                                        }}
                                        onPointerDown={(e) =>
                                          handlePinPointerDown(e, focusedOption.id, pin.id)
                                        }
                                        style={{
                                          left: `${pin.xPct}%`,
                                          top: `${pin.yPct}%`,
                                          transform: 'translate(-50%, -50%)',
                                        }}
                                        className={`group absolute z-10 flex flex-col items-center touch-none cursor-grab active:cursor-grabbing focus:outline-none ${
                                          isSelected ? 'z-20' : ''
                                        }`}
                                      >
                                        <div
                                          className={`relative overflow-hidden rounded-xl bg-[#F2EFE8] shadow-xl transition-transform ${dimClass} ${
                                            isSelected
                                              ? 'ring-3 ring-[#1B3B2B] scale-105'
                                              : 'ring-2 ring-white/95 hover:scale-105'
                                          }`}
                                        >
                                          {pin.imageUrl ? (
                                            <img
                                              src={pin.imageUrl}
                                              alt={pin.name}
                                              draggable={false}
                                              referrerPolicy="no-referrer"
                                              className="h-full w-full object-cover pointer-events-none"
                                            />
                                          ) : (
                                            <div className="flex h-full w-full items-center justify-center bg-[#EEF3EF] text-[#1B3B2B]">
                                              <Sprout className="h-6 w-6" />
                                            </div>
                                          )}
                                          <button
                                            type="button"
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleRemovePinAndPlant(focusedOption.id, pin);
                                            }}
                                            aria-label={`Remove ${pin.name}`}
                                            className="absolute right-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#181C18]/80 text-white hover:bg-[#963B25] cursor-pointer"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        </div>
                                        <span className="mt-1 max-w-[100px] truncate rounded bg-[#181C18]/80 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
                                          {pin.name}
                                        </span>
                                      </div>
                                    );
                                  })}

                                {(activePerspective?.angleIndex ?? 0) === 0 && currentPins.length > 0 && (
                                  <span className="pointer-events-none absolute bottom-2.5 left-3 inline-flex items-center gap-1 rounded-md bg-[#181C18]/75 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                                    <Move className="h-3 w-3" />
                                    Drag plants to arrange · then blend with AI
                                  </span>
                                )}
                              </>
                            ) : activePerspective && activePerspective.angleIndex > 0 ? (
                              <div className="relative h-full w-full">
                                <img
                                  src={activePerspective.beforeImageUrl}
                                  alt={`${focusedOption.title} — ${activePerspective.label}`}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover opacity-55"
                                />
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#181C18]/50 p-6 text-center text-white">
                                  {activePerspective.imageError ? (
                                    <AlertCircle className="h-6 w-6 text-[#F6C8B6]" />
                                  ) : (
                                    <ImageIcon className="h-6 w-6 text-[#D8E8DD]" />
                                  )}
                                  <p className="max-w-md text-xs leading-relaxed">
                                    {activePerspective.imageError ||
                                      `Preview how Layout ${formatOptionNum(
                                        focusedOption.optionNumber
                                      )} looks from ${activePerspective.label}, matching the plants, pots, and finishes from Angle 1.`}
                                  </p>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="subtle"
                                    disabled={
                                      renderingAngleKey ===
                                        `${focusedOption.id}:${activePerspective.angleIndex}` ||
                                      Boolean(renderingAngleKey)
                                    }
                                    onClick={() =>
                                      void handleRenderPerspective(
                                        focusedOption,
                                        activePerspective.angleIndex
                                      )
                                    }
                                  >
                                    {renderingAngleKey ===
                                    `${focusedOption.id}:${activePerspective.angleIndex}` ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <RefreshCw className="h-3.5 w-3.5" />
                                    )}
                                    {renderingAngleKey ===
                                    `${focusedOption.id}:${activePerspective.angleIndex}`
                                      ? `Rendering ${activePerspective.label}...`
                                      : `Render ${activePerspective.label} with This Design`}
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="relative h-full w-full">
                                <img
                                  src={focusedOption.beforeImageUrl}
                                  alt={focusedOption.title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover opacity-35"
                                />
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#181C18]/55 p-6 text-center text-white">
                                  <AlertCircle className="h-6 w-6 text-[#F6C8B6]" />
                                  <p className="max-w-md text-xs leading-relaxed">
                                    {focusedOption.imageError ||
                                      'The enlarged render for this layout did not complete.'}
                                  </p>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="subtle"
                                    disabled={retryingId === focusedOption.id}
                                    onClick={() => void handleRetryRender(focusedOption)}
                                  >
                                    {retryingId === focusedOption.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <RefreshCw className="h-3.5 w-3.5" />
                                    )}
                                    {retryingId === focusedOption.id
                                      ? 'Rendering...'
                                      : 'Retry Enlarged Render'}
                                  </Button>
                                </div>
                              </div>
                            )}
                            {isRenderingThisOption && (
                              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2.5 bg-[#181C18]/65 p-6 text-center text-white backdrop-blur-[2px]">
                                <Loader2 className="h-7 w-7 animate-spin text-[#C8E4CE]" />
                                <p className="text-sm font-semibold">
                                  Blending your plants into the photo…
                                </p>
                                {plantRegenLabel && (
                                  <p className="text-xs text-white/80 max-w-sm">
                                    {plantRegenLabel}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Selected Pin Controls (Touch-friendly resize + remove) */}
                        {selectedPin && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#B8CEBF] bg-[#F3F8F4] px-3 py-2 text-xs">
                            <span className="font-semibold text-[#1B3B2B] truncate">
                              {selectedPin.name}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-[#5B635C]">Size:</span>
                              {(['sm', 'md', 'lg'] as const).map((sz) => (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() =>
                                    handleResizePin(focusedOption.id, selectedPin.id, sz)
                                  }
                                  className={`min-w-[28px] rounded-md px-2 py-1 text-[11px] font-semibold uppercase cursor-pointer ${
                                    selectedPin.size === sz
                                      ? 'bg-[#1B3B2B] text-white'
                                      : 'bg-white text-[#384038] border border-[#D4DDD7]'
                                  }`}
                                >
                                  {sz === 'sm' ? 'S' : sz === 'md' ? 'M' : 'L'}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  handleRemovePinAndPlant(focusedOption.id, selectedPin)
                                }
                                className="ml-1 inline-flex items-center gap-1 rounded-md border border-[#E5C9C0] bg-white px-2 py-1 text-[11px] font-medium text-[#8C4532] hover:bg-[#FDF3F0] cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                                Remove
                              </button>
                            </div>
                          </div>
                        )}

                        {plantRegenError && (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E8CEC6] bg-[#FDF6F3] px-3.5 py-2 text-xs text-[#8C4532]">
                            <span className="inline-flex items-center gap-1.5">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              {plantRegenError}
                            </span>
                            <button
                              type="button"
                              onClick={() => setPlantRegenError(null)}
                              className="font-semibold hover:underline cursor-pointer shrink-0"
                            >
                              Dismiss
                            </button>
                          </div>
                        )}

                        {/* Inline Single-Design Change Input (edits ONLY this design, never regenerates 9) */}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const reqText = (changeRequestByOption[focusedOption.id] || '').trim();
                            if (!reqText || isRenderingThisOption) return;
                            void handleGenerateRealisticPreview(focusedOption, reqText);
                          }}
                          className="flex items-center gap-2 rounded-xl border border-[#DFD9CC] bg-white px-3 py-2"
                        >
                          <input
                            ref={changeInputRef}
                            type="text"
                            value={changeRequestByOption[focusedOption.id] || ''}
                            onChange={(e) =>
                              setChangeRequestByOption((prev) => ({
                                ...prev,
                                [focusedOption.id]: e.target.value,
                              }))
                            }
                            placeholder={`Ask for a change to Layout ${formatOptionNum(focusedOption.optionNumber)} (e.g. terracotta pots, fairy lights)...`}
                            aria-label="Ask for a change to this selected design"
                            className="min-w-0 flex-1 bg-transparent text-xs text-[#181C18] placeholder:text-[#7A827A] focus:outline-none"
                          />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={
                              isRenderingThisOption ||
                              !(changeRequestByOption[focusedOption.id] || '').trim()
                            }
                            className="whitespace-nowrap shrink-0"
                          >
                            Apply Change
                          </Button>
                        </form>
                      </div>

                      {/* RIGHT COLUMN: Compact Searchable Plant Picker */}
                      <div className="overflow-hidden rounded-xl border border-[#E6E0D5] bg-white min-w-0">
                        <DesignPlantPicker
                          conditions={effectiveConditions}
                          onChangeConditions={handleConditionsChange}
                          city={artifact.city}
                          selectedPlantIds={activeSelectedPlantIds}
                          focusedDesignLabel={`Layout ${formatOptionNum(focusedOption.optionNumber)} (${focusedOption.title})`}
                          layout="sidebar"
                          onTogglePlant={handleTogglePlantSelection}
                        />
                      </div>
                    </div>

                    {/* Sticky Bottom Action Bar inside Step 1 when pins/edits are ready */}
                    {typeof document !== 'undefined' &&
                      hasPendingVisualChanges &&
                      createPortal(
                        <div className="fixed inset-x-0 bottom-3 z-[60] flex justify-center px-3 pointer-events-none">
                          <div className="pointer-events-auto flex w-full max-w-xl items-center justify-between gap-3 rounded-2xl bg-[#1B3B2B] px-3.5 py-2.5 text-white shadow-xl">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold leading-tight truncate">
                                {currentPins.length > 0
                                  ? `${currentPins.length} pin${currentPins.length === 1 ? '' : 's'} placed on photo`
                                  : `${currentPendingEdits.length} plant update${currentPendingEdits.length === 1 ? '' : 's'} pending`}
                              </p>
                              <p className="text-[11px] text-white/75 truncate">
                                Drag plants to adjust, then blend realistically
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setPlacedPinsByOption((prev) => ({
                                    ...prev,
                                    [focusedOption.id]: [],
                                  }));
                                  setPendingPlantEditsByOption((prev) => ({
                                    ...prev,
                                    [focusedOption.id]: [],
                                  }));
                                  setActivePinId(null);
                                }}
                                className="rounded-lg px-2 py-2 text-[11px] font-medium text-white/80 hover:text-white cursor-pointer whitespace-nowrap"
                              >
                                Clear
                              </button>
                              <button
                                type="button"
                                disabled={isRenderingThisOption}
                                onClick={() =>
                                  void handleGenerateRealisticPreview(focusedOption)
                                }
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#1B3B2B] hover:bg-[#F3EFE6] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                {isRenderingThisOption ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5" />
                                )}
                                {isRenderingThisOption ? 'Blending...' : 'Generate Preview'}
                              </button>
                            </div>
                          </div>
                        </div>,
                        document.body
                      )}
                  </div>
                );
              })()}

              {/* STEP 2: UNIFIED MATERIALS, PLANT CARE, CARE KIT & ITEMIZED COST */}
              {detailTab === 'materials_cost' && (
                <div className="space-y-5">
                  {/* Section A: Materials Used in Rendered Photo (Picture & Details only) */}
                  <div className="rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h5 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                          Materials Used in Rendered Design
                        </h5>
                        <p className="text-[11px] text-[#6B746C] mt-0.5">
                          Materials, planters, lighting, and finish details matched to your rendered photo
                        </p>
                      </div>
                      <span className="text-[11px] text-[#6B746C] font-mono-tabular">
                        {focusedOption.decorItems.length} material groups
                      </span>
                    </div>

                    <ul className="divide-y divide-[#EAE4D8] rounded-xl border border-[#E6E0D5] bg-white">
                      {focusedOption.decorItems.map((item, idx) => {
                        const cacheKey = `${focusedOption.id}::decor::${item.name}`;
                        const thumb = thumbnails[cacheKey];

                        return (
                          <li
                            key={`${item.name}-${idx}`}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5"
                          >
                            <div className="flex items-start gap-3.5 min-w-0 flex-1">
                              {/* Material Picture Container */}
                              <div className="relative h-16 w-16 sm:h-20 sm:w-20 shrink-0 overflow-hidden rounded-xl border border-[#E4DFD4] bg-[#F5F2EA] flex items-center justify-center">
                                {thumb?.status === 'ready' && thumb.imageUrl ? (
                                  <img
                                    src={thumb.imageUrl}
                                    alt={item.name}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                ) : thumb?.status === 'error' ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void fetchMaterialThumbnail({
                                        cacheKey,
                                        name: item.name,
                                        category:
                                          CATEGORY_LABELS[item.category] ||
                                          item.category,
                                        details:
                                          item.details ||
                                          `${item.category} used in design`,
                                        styleContext: `${focusedOption.styleLabel} (${focusedOption.title})`,
                                        afterImageUrl:
                                          focusedOption.afterImageUrl,
                                      })
                                    }
                                    title="Reload material picture"
                                    className="flex flex-col items-center justify-center gap-1 p-1 text-[10px] text-[#6B746C] hover:text-[#1B3B2B] cursor-pointer"
                                  >
                                    <RefreshCw className="h-4 w-4" />
                                    <span>Retry</span>
                                  </button>
                                ) : (
                                  <div className="flex flex-col items-center justify-center gap-1 text-[#7B837C]">
                                    <Loader2 className="h-4 w-4 animate-spin text-[#1B3B2B]" />
                                    <span className="text-[9px] uppercase tracking-wider">
                                      Photo
                                    </span>
                                  </div>
                                )}
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold text-[#181C18]">
                                    {item.name}
                                  </p>
                                  <span className="text-[11px] font-medium text-[#C25E3A]">
                                    {CATEGORY_LABELS[item.category]}
                                  </span>
                                </div>
                                <p className="text-xs leading-relaxed text-[#525B53]">
                                  {item.details ||
                                    `${CATEGORY_LABELS[item.category]} styled directly in this layout.`}
                                </p>
                              </div>
                            </div>

                            {/* Quantity Only (No Prices in Material & Plant Care Tab) */}
                            <div className="flex sm:flex-col items-baseline sm:items-end justify-end gap-1 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-[#F0ECE4]">
                              <p className="font-mono-tabular text-xs font-medium text-[#525B53]">
                                Qty {item.quantity}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="flex items-center gap-2 rounded-lg border border-[#E6E0D5] bg-white px-3 py-2 text-[11px] text-[#4E574F]">
                      <Wrench className="h-3.5 w-3.5 shrink-0 text-[#1B3B2B]" />
                      Includes potting mix, delivery, arrangement, and clean-up
                      by a local gardening crew.
                    </div>
                  </div>

                  {/* Section B: Database Plants, Plant Care & Ongoing Maintenance Needed */}
                  <div className="rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h5 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                          Plants, Care Guide &amp; Maintenance
                        </h5>
                        <p className="text-[11px] text-[#6B746C] mt-0.5">
                          Fetched from the plant catalog database — watering, fertilizer, light placement, and routine care
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {dbPlantSyncStatus[focusedOption.id] === 'loading' && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#1B3B2B]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Syncing DB…
                          </span>
                        )}
                        {dbPlantSyncStatus[focusedOption.id] === 'synced' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#216342]">
                            <Check className="h-3 w-3" />
                            From plant database
                          </span>
                        )}
                        <span className="text-[11px] text-[#6B746C] font-mono-tabular">
                          {focusedOption.plants.length} varieties
                        </span>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {focusedOption.plants.map((plant, idx) => {
                        const cacheKey = `${focusedOption.id}::plant::${plant.name}`;
                        const thumb = thumbnails[cacheKey];

                        return (
                          <div
                            key={`${plant.speciesId || plant.name}-${idx}`}
                            className="rounded-xl border border-[#E6E0D5] bg-white p-3.5 sm:p-4 space-y-3"
                          >
                            {/* Top Row: Thumbnail + DB Name + Placement + Qty (No Prices) */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="flex items-start gap-3.5 min-w-0 flex-1">
                                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-[#E4DFD4] bg-[#F5F2EA] flex items-center justify-center">
                                  {thumb?.status === 'ready' && thumb.imageUrl ? (
                                    <img
                                      src={thumb.imageUrl}
                                      alt={plant.name}
                                      referrerPolicy="no-referrer"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : thumb?.status === 'error' ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void fetchMaterialThumbnail({
                                          cacheKey,
                                          name: `${plant.name} in ${plant.potPairing}`,
                                          category: 'Potted Plant',
                                          details: `${plant.botanicalName || plant.name}, paired with ${plant.potPairing}`,
                                          styleContext: `${focusedOption.styleLabel} (${focusedOption.title})`,
                                          afterImageUrl:
                                            focusedOption.afterImageUrl,
                                        })
                                      }
                                      className="flex flex-col items-center justify-center gap-0.5 text-[10px] text-[#6B746C] hover:text-[#1B3B2B] cursor-pointer"
                                    >
                                      <Flower2 className="h-4 w-4 text-[#216342]" />
                                      <span>Retry</span>
                                    </button>
                                  ) : (
                                    <Loader2 className="h-4 w-4 animate-spin text-[#216342]" />
                                  )}
                                </div>

                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-baseline gap-2">
                                    <h6 className="text-sm font-semibold text-[#181C18]">
                                      {plant.name}
                                    </h6>
                                    {plant.botanicalName && (
                                      <span className="text-xs italic text-[#636C64]">
                                        ({plant.botanicalName})
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-[#525B53]">
                                    Placement:{' '}
                                    <span className="font-medium text-[#1B3B2B]">
                                      {PLACEMENT_LABELS[plant.placement] ||
                                        plant.placement}
                                    </span>{' '}
                                    · Paired with {plant.potPairing}
                                  </p>
                                </div>
                              </div>

                              <div className="flex sm:flex-col items-baseline sm:items-end justify-end gap-1 shrink-0">
                                <p className="font-mono-tabular text-xs font-medium text-[#525B53]">
                                  Qty {plant.quantity}
                                </p>
                              </div>
                            </div>

                            {/* Plant Care & Maintenance Grid */}
                            <div className="grid gap-2.5 sm:grid-cols-2 border-t border-[#F0ECE4] pt-3 text-xs">
                              <div className="flex items-start gap-2">
                                <Droplets className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#256D85]" />
                                <div>
                                  <span className="font-semibold text-[#2A302A]">
                                    Watering:{' '}
                                  </span>
                                  <span className="text-[#4F5850]">
                                    {plant.watering ||
                                      'Water when top 1–2 inches of soil feel dry.'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-start gap-2">
                                <Sprout className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#216342]" />
                                <div>
                                  <span className="font-semibold text-[#2A302A]">
                                    Fertilizer:{' '}
                                  </span>
                                  <span className="text-[#4F5850]">
                                    {plant.fertilizer ||
                                      'Balanced organic feed every 4–6 weeks during active growth.'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-start gap-2">
                                <Sun className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#C25E3A]" />
                                <div>
                                  <span className="font-semibold text-[#2A302A]">
                                    Light Care:{' '}
                                  </span>
                                  <span className="text-[#4F5850]">
                                    {plant.sunlightCare ||
                                      `Best suited for ${artifact.lightCondition}.`}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-start gap-2">
                                <Scissors className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#7A543E]" />
                                <div>
                                  <span className="font-semibold text-[#2A302A]">
                                    Maintenance Needed:{' '}
                                  </span>
                                  <span className="text-[#4F5850]">
                                    {plant.maintenanceNeeded ||
                                      'Prune yellowed foliage monthly and keep drainage trays clear.'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Plant Health & Care Supplies (with Add Complete Care Kit) */}
                  <DesignCareMaterialsPanel
                    option={focusedOption}
                    onAddCareMaterial={handleAddCareMaterial}
                    onUpdateCareMaterialQty={handleUpdateCareMaterialQty}
                    onAddAllCareMaterials={handleAddAllCareMaterials}
                  />

                  {/* Itemized Cost Breakdown (live DB-synced pricing) */}
                  {focusedTotals && (
                    <div className="space-y-3 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h5 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#1B3B2B]">
                            Itemized Cost Breakdown
                          </h5>
                          <p className="text-[11px] text-[#6B746C] mt-0.5">
                            Live plant pricing from the database — remove any item you do not need and restore it anytime.
                          </p>
                        </div>
                      </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] px-3.5 py-2.5 text-xs">
                    <span className="text-[#525B53]">
                      Remove any item you do not need—removed items stay marked so you can add them back anytime.
                    </span>
                    {focusedTotals.excludedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => handleRestoreAllCostItems(focusedOption.id)}
                        className="inline-flex items-center gap-1 font-medium text-[#1B3B2B] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restore all ({focusedTotals.excludedCount} removed)
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-[#ECE7DD]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#ECE7DD] bg-[#FAF8F4] text-[11px] uppercase tracking-[0.07em] text-[#636C64]">
                        <tr>
                          <th className="px-3.5 py-2.5 font-semibold">Item</th>
                          <th className="px-3 py-2.5 font-semibold">Category</th>
                          <th className="px-3 py-2.5 font-semibold text-right">
                            Qty
                          </th>
                          <th className="px-3 py-2.5 font-semibold text-right">
                            Unit
                          </th>
                          <th className="px-3 py-2.5 font-semibold text-right">
                            Total
                          </th>
                          <th className="px-3.5 py-2.5 font-semibold text-right">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE4] bg-white">
                        {focusedOption.costItems.map((line, idx) => {
                          const removed = Boolean(line.excluded);
                          return (
                            <tr
                              key={`${line.item}-${idx}`}
                              className={
                                removed
                                  ? 'bg-[#F5F3EE] text-[#8C948C] transition-colors'
                                  : 'bg-white transition-colors'
                              }
                            >
                              <td className="px-3.5 py-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p
                                    className={`font-medium ${
                                      removed
                                        ? 'line-through text-[#7B827B]'
                                        : 'text-[#181C18]'
                                    }`}
                                  >
                                    {line.item}
                                  </p>
                                  {removed && (
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9A4B35]">
                                      Removed
                                    </span>
                                  )}
                                  {!removed && line.priceSource === 'owner_override' && (
                                    <span className="text-[10px] font-medium text-[#1B3B2B]">
                                      Owner price
                                    </span>
                                  )}
                                  {!removed && line.priceSource === 'vendor_min' && (
                                    <span className="text-[10px] font-medium text-[#256D85]">
                                      Min vendor
                                    </span>
                                  )}
                                </div>
                                {line.notes && (
                                  <p
                                    className={`text-[11px] ${
                                      removed ? 'text-[#969D96]' : 'text-[#6B746C]'
                                    }`}
                                  >
                                    {line.notes}
                                  </p>
                                )}
                              </td>
                              <td
                                className={`px-3 py-2.5 ${
                                  removed ? 'text-[#8C948C]' : 'text-[#5A635B]'
                                }`}
                              >
                                {CATEGORY_LABELS[line.category] || line.category}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-right font-mono-tabular ${
                                  removed ? 'text-[#8C948C]' : 'text-[#2A302A]'
                                }`}
                              >
                                {line.quantity}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-right font-mono-tabular ${
                                  removed ? 'text-[#8C948C]' : 'text-[#5A635B]'
                                }`}
                              >
                                {focusedOption.currencySymbol}
                                {line.unitPrice.toLocaleString()}
                              </td>
                              <td
                                className={`px-3.5 py-2.5 text-right font-mono-tabular font-semibold ${
                                  removed
                                    ? 'line-through text-[#8C948C]'
                                    : 'text-[#181C18]'
                                }`}
                              >
                                {focusedOption.currencySymbol}
                                {line.totalPrice.toLocaleString()}
                              </td>
                              <td className="px-3.5 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleToggleCostItem(focusedOption.id, idx)
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                    removed
                                      ? 'border-[#1B3B2B] bg-white text-[#1B3B2B] hover:bg-[#EEF4F0]'
                                      : 'border-[#DFD9CC] bg-[#FAF8F4] text-[#525B53] hover:border-[#D9A7A0] hover:bg-[#FDF4F2] hover:text-[#B9382C]'
                                  }`}
                                >
                                  {removed ? (
                                    <>
                                      <Plus className="h-3 w-3" />
                                      Add Back
                                    </>
                                  ) : (
                                    <>
                                      <Trash2 className="h-3 w-3" />
                                      Remove
                                    </>
                                  )}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t border-[#DFD9CC] bg-[#FAF8F4]">
                        <tr>
                          <td
                            colSpan={4}
                            className="px-3.5 py-2.5 text-right font-semibold text-[#181C18]"
                          >
                            Estimated Complete Scaping Total (
                            {focusedOption.currencyCode})
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                            {focusedOption.currencySymbol}
                            {focusedTotals.adjustedTotal.toLocaleString()}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-[11px] text-[#6B746C] font-mono-tabular">
                            {focusedTotals.activeCount}/{focusedOption.costItems.length} active
                          </td>
                        </tr>
                        <tr className="border-t border-[#ECE7DD]">
                          <td
                            colSpan={4}
                            className="px-3.5 py-2 text-right text-[#636C64]"
                          >
                            Refundable Token Deposit to Dispatch Gardener (15%)
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono-tabular font-semibold text-[#C25E3A]">
                            {focusedOption.currencySymbol}
                            {focusedTotals.adjustedToken.toLocaleString()}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Booking & Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE7DD] bg-[#FAF8F4] px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#525B53]">
                {focusedTotals && (
                  <span>
                    <strong className="font-mono-tabular text-[#181C18]">
                      {focusedTotals.activeCount}
                    </strong>{' '}
                    items · Total{' '}
                    <strong className="font-mono-tabular text-[#1B3B2B]">
                      {focusedOption.currencySymbol}
                      {focusedTotals.adjustedTotal.toLocaleString()}
                    </strong>{' '}
                    · 20% token{' '}
                    <strong className="font-mono-tabular text-[#C25E3A]">
                      {focusedOption.currencySymbol}
                      {focusedTotals.adjustedToken.toLocaleString()}
                    </strong>{' '}
                    · Est. <strong>{focusedTotals.setupLabel}</strong> (arrives in{' '}
                    {focusedTotals.leadDays}d)
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDetailTab('picture');
                    requestAnimationFrame(() => {
                      changeInputRef.current?.focus();
                      changeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    });
                    if (!onRequestModify) return;
                  }}
                  className="whitespace-nowrap"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Edit This Design
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={Boolean(focusedTotals && focusedTotals.activeCount === 0)}
                  onClick={() =>
                    onSelectAndFinalize(
                      focusedTotals
                        ? {
                            ...focusedOption,
                            estimatedTotal: focusedTotals.adjustedTotal,
                            tokenDepositAmount: focusedTotals.adjustedToken,
                            estimatedSetupTime: focusedTotals.setupLabel,
                          }
                        : focusedOption,
                      artifact.city
                    )
                  }
                  className="px-4 whitespace-nowrap"
                >
                  Finalize Layout
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Show plant picker below the gallery only before a specific design is selected */}
      {!focusedOption && (
        <DesignPlantPicker
          conditions={effectiveConditions}
          onChangeConditions={handleConditionsChange}
          city={artifact.city}
          selectedPlantIds={activeSelectedPlantIds}
          focusedDesignLabel={null}
          layout="grid"
          onTogglePlant={handleTogglePlantSelection}
          onClearSelected={() => setGallerySelectedSpeciesIds([])}
          onApplySelectedToDesign={
            onRedesignWithPlants
              ? (selectedSpecies) => {
                  onRedesignWithPlants(
                    selectedSpecies.map((s) => s.commonName),
                    effectiveConditions,
                    artifact.id
                  );
                }
              : undefined
          }
        />
      )}
    </section>
  );
}
