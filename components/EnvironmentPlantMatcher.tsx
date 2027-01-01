'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudMoon,
  CloudRain,
  CloudSun,
  Droplet,
  Droplets,
  Flower2,
  Leaf,
  Loader2,
  MapPin,
  PawPrint,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Sprout,
  Sun,
  Sunrise,
  Thermometer,
  Trees,
  Wand2,
  Waves,
  Wind,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  EnvironmentConditions,
  WeatherEnvironmentSnapshot,
} from '@/lib/types';

export type AutoFilledEnvField =
  | 'lightCondition'
  | 'waterFrequency'
  | 'humidityNeed';

export interface MatchedSpeciesCard {
  speciesId: string;
  commonName: string;
  aliases: string[];
  lightNeeds: string[];
  avoidConditions: string[];
  waterFrequency: string | null;
  humidityNeed: string | null;
  petSafe: boolean | null;
  difficulty: string | null;
  balconySuitable: boolean | null;
  recommendedSupplyTags: string[];
  careGuide: {
    botanicalName?: string;
    plantType?: string;
    sunlight?: string;
    watering?: string;
    soilMix?: string;
    indianClimateNotes?: string;
  } | null;
  vendorListingCount: number;
  pricedListingCount: number;
  avgVendorPrice: number | null;
  minVendorPrice?: number | null;
  ownerPrice?: number | null;
  effectivePrice?: number | null;
  effectivePriceSource?: 'owner_override' | 'vendor_min' | 'none';
  matchScore?: number;
  matchLevel?: 'exact' | 'close' | 'partial';
  matchesLight?: boolean;
  matchesWater?: boolean;
  matchesHumidity?: boolean;
  matchesDifficulty?: boolean;
  hasClimateConflict?: boolean;
  sampleImageUrl?: string | null;
}

interface PlantMatchMeta {
  exactCount: number;
  closeCount: number;
  partialCount: number;
  totalMatched: number;
  relaxedFilters: string[];
  excludedConflicts: number;
}

export const DEFAULT_ENVIRONMENT_CONDITIONS: EnvironmentConditions = {
  lightCondition: 'medium indirect light',
  waterFrequency: 'any',
  humidityNeed: 'any',
  difficulty: 'any',
  petSafeOnly: false,
};

export const LIGHT_CONDITION_OPTIONS = [
  {
    value: 'low-light',
    label: 'Low Light',
    shortDesc: 'Indoor shade',
    Icon: CloudMoon,
  },
  {
    value: 'medium indirect light',
    label: 'Bright Indirect',
    shortDesc: 'Filtered balcony',
    Icon: CloudSun,
  },
  {
    value: 'morning sun',
    label: 'Morning Sun',
    shortDesc: 'East 3–4 hrs',
    Icon: Sunrise,
  },
  {
    value: 'outdoor full sun',
    label: 'Full Sun',
    shortDesc: 'Direct 5+ hrs',
    Icon: Sun,
  },
] as const;

export const WATER_OPTIONS = [
  { value: 'any', label: 'Any Water', Icon: Droplets },
  { value: 'low', label: 'Low Water', Icon: Droplet },
  { value: 'moderate', label: 'Moderate', Icon: Droplets },
  { value: 'high', label: 'Frequent', Icon: Waves },
] as const;

export const HUMIDITY_OPTIONS = [
  { value: 'any', label: 'Any Humidity', Icon: Wind },
  { value: 'low', label: 'Dry Air', Icon: Wind },
  { value: 'medium', label: 'Balanced', Icon: Wind },
  { value: 'high', label: 'Humid', Icon: Wind },
] as const;

export const DIFFICULTY_OPTIONS = [
  { value: 'any', label: 'Any Effort', Icon: Leaf },
  { value: 'beginner', label: 'Easy Care', Icon: Sprout },
  { value: 'intermediate', label: 'Moderate', Icon: Leaf },
  { value: 'expert', label: 'Enthusiast', Icon: Award },
] as const;

export type PlantKindFilter =
  | 'all'
  | 'flowering'
  | 'foliage'
  | 'trailing'
  | 'succulent'
  | 'herbs';

const PLANT_KIND_OPTIONS: Array<{
  id: PlantKindFilter;
  label: string;
  Icon: typeof Leaf;
}> = [
  { id: 'all', label: 'All Kinds', Icon: Sprout },
  { id: 'flowering', label: 'Flowering', Icon: Flower2 },
  { id: 'foliage', label: 'Foliage & Palms', Icon: Trees },
  { id: 'trailing', label: 'Vines & Hanging', Icon: Leaf },
  { id: 'succulent', label: 'Succulents & Hardy', Icon: Sun },
  { id: 'herbs', label: 'Herbs & Sacred', Icon: Sparkles },
];

export function classifyPlantKind(sp: MatchedSpeciesCard): PlantKindFilter[] {
  const haystack = [
    sp.commonName,
    sp.careGuide?.plantType || '',
    sp.careGuide?.botanicalName || '',
    sp.careGuide?.indianClimateNotes || '',
    ...(sp.aliases || []),
  ]
    .join(' ')
    .toLowerCase();

  const kinds: PlantKindFilter[] = [];

  if (
    /flower|bloom|rose|hibiscus|bougainvillea|jasmine|mogra|marigold|periwinkle|vinca|ixora|adenium|peace lily|anthurium|chrysanthemum|petunia|portulaca|lantana|plumeria|champa|kalanchoe|geranium|begonia|orchid|tagetes|madhumalti|aparajita|aprajita|raat ki rani|jasmine/.test(
      haystack
    )
  ) {
    kinds.push('flowering');
  }

  if (
    /vine|creeper|climber|trailer|trailing|hanging|pothos|money plant|philodendron|ivy|string of|spider plant|syngonium|betel|paan|bougainvillea|madhumalti|curtain|tradescantia|wandering/.test(
      haystack
    ) ||
    sp.recommendedSupplyTags.includes('hanging_basket') ||
    sp.recommendedSupplyTags.includes('moss_stick')
  ) {
    kinds.push('trailing');
  }

  if (
    /succulent|cactus|jade|aloe|snake plant|sansevieria|zz plant|zamioculcas|adenium|echeveria|haworthia|crassula|sedum|portulacaria|agave|kalanchoe|euphorbia/.test(
      haystack
    ) ||
    (sp.waterFrequency === 'low' &&
      sp.recommendedSupplyTags.includes('coarse_sand'))
  ) {
    kinds.push('succulent');
  }

  if (
    /herb|tulsi|basil|mint|pudina|curry leaf|kadi patta|rosemary|lemongrass|coriander|ajwain|oregano|thyme|betel|paan|aloe|medicinal|edible|chilli|tomato|lemon|citrus|brahmi/.test(
      haystack
    )
  ) {
    kinds.push('herbs');
  }

  if (
    kinds.length === 0 ||
    /palm|fern|ficus|rubber|monstera|calathea|aglaonema|dieffenbachia|dracaena|croton|bamboo|foliage|areca|rhapis|song of india|cordyline|zz|snake|peace lily/.test(
      haystack
    )
  ) {
    kinds.push('foliage');
  }

  return kinds;
}

export function getLightLabel(value: string): string {
  const lower = (value || '').toLowerCase();
  if (lower.includes('low') || lower.includes('shade')) return 'Low Light';
  if (lower.includes('morning')) return 'Morning Sun';
  if (lower.includes('full') || lower.includes('direct')) return 'Full Sun';
  return 'Bright Indirect';
}

export function getLightIcon(value: string) {
  const lower = (value || '').toLowerCase();
  if (lower.includes('low') || lower.includes('shade')) return CloudMoon;
  if (lower.includes('morning')) return Sunrise;
  if (lower.includes('full') || lower.includes('direct')) return Sun;
  return CloudSun;
}

export function formatLightTag(tag: string): string {
  if (tag === 'low_light') return 'Low Light';
  if (tag === 'bright_indirect') return 'Bright Indirect';
  if (tag === 'morning_sun') return 'Morning Sun';
  if (tag === 'full_sun') return 'Full Sun';
  return tag.replace(/_/g, ' ');
}

export function formatWaterLabel(val?: string | null): string {
  if (val === 'low') return 'Low Water';
  if (val === 'high') return 'Frequent Water';
  return 'Moderate Water';
}

export function formatDifficultyLabel(val?: string | null): string {
  if (val === 'beginner') return 'Easy Care';
  if (val === 'expert') return 'Enthusiast';
  return 'Moderate Care';
}

export function formatHumidityLabel(val?: string | null): string {
  if (val === 'low') return 'Dry Air';
  if (val === 'high') return 'High Humidity';
  return 'Balanced Humidity';
}

export function buildEnvironmentPromptSummary(
  env: EnvironmentConditions,
  selectedPlantNames: string[] = []
): string {
  const parts: string[] = [getLightLabel(env.lightCondition)];
  if (env.waterFrequency !== 'any') parts.push(formatWaterLabel(env.waterFrequency));
  if (env.humidityNeed !== 'any') parts.push(formatHumidityLabel(env.humidityNeed));
  if (env.difficulty !== 'any') parts.push(formatDifficultyLabel(env.difficulty));
  if (env.petSafeOnly) parts.push('pet-safe non-toxic plants only');
  if (selectedPlantNames.length > 0) {
    parts.push(`prioritize plants: ${selectedPlantNames.join(', ')}`);
  }
  return parts.join(', ');
}

export function getWeatherIcon(
  kind?: WeatherEnvironmentSnapshot['conditionKind']
) {
  if (kind === 'rainy') return CloudRain;
  if (kind === 'cloudy') return Cloud;
  if (kind === 'partly_cloudy') return CloudSun;
  return Sun;
}

/**
 * Compact pictorial weather readout showing that sunlight, humidity & watering
 * were auto-selected from live local weather (Open-Meteo, zero API key needed).
 */
export function WeatherAutoHintStrip({
  weather,
  loading = false,
  error = null,
  autoFilledCount = 0,
  onAutoDetect,
}: {
  weather?: WeatherEnvironmentSnapshot | null;
  loading?: boolean;
  error?: string | null;
  autoFilledCount?: number;
  onAutoDetect?: () => void;
}) {
  const WeatherIcon = getWeatherIcon(weather?.conditionKind);

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[#DCE6DF] bg-[#F3F7F4] px-3 py-2 text-[11px] text-[#1B3B2B]">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span className="truncate font-medium">Reading local sunlight &amp; humidity…</span>
      </div>
    );
  }

  if (weather) {
    return (
      <div className="rounded-xl border border-[#DCE6DF] bg-[#F3F7F4] px-3 py-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-semibold text-[#1B3B2B]">
            <Wand2 className="h-3.5 w-3.5 shrink-0 text-[#C25E3A]" />
            <span className="truncate">
              {autoFilledCount > 0
                ? 'Auto-set from local weather'
                : 'Local weather snapshot'}
            </span>
          </div>
          {onAutoDetect && (
            <button
              type="button"
              onClick={onAutoDetect}
              title="Re-apply from local weather"
              aria-label="Re-apply environmental conditions from local weather"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#CBD8CE] bg-white text-[#1B3B2B] hover:bg-[#E7F0EA] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Pictorial telemetry row: Sky · Temp · Humidity · Sunshine hrs */}
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <div className="flex flex-col items-center justify-center rounded-lg bg-white/90 py-1.5 px-1 border border-[#E2EAE4]">
            <WeatherIcon className="h-4 w-4 text-[#C25E3A]" />
            <span className="text-[10px] font-medium text-[#2A302A] mt-0.5 truncate max-w-full">
              {weather.conditionLabel.split(' ')[0]}
            </span>
          </div>
          <div className="flex flex-col items-center justify-center rounded-lg bg-white/90 py-1.5 px-1 border border-[#E2EAE4]">
            <Thermometer className="h-4 w-4 text-[#C25E3A]" />
            <span className="font-mono-tabular text-[10px] font-semibold text-[#181C18] mt-0.5">
              {weather.tempC}°C
            </span>
          </div>
          <div className="flex flex-col items-center justify-center rounded-lg bg-white/90 py-1.5 px-1 border border-[#E2EAE4]">
            <Droplets className="h-4 w-4 text-[#256D85]" />
            <span className="font-mono-tabular text-[10px] font-semibold text-[#181C18] mt-0.5">
              {weather.humidityPct}%
            </span>
          </div>
          <div className="flex flex-col items-center justify-center rounded-lg bg-white/90 py-1.5 px-1 border border-[#E2EAE4]">
            <Sun className="h-4 w-4 text-[#D9822B]" />
            <span className="font-mono-tabular text-[10px] font-semibold text-[#181C18] mt-0.5">
              {weather.sunshineHours}h
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {onAutoDetect && (
        <button
          type="button"
          onClick={onAutoDetect}
          className="flex w-full min-h-[40px] items-center justify-between gap-2 rounded-xl border border-dashed border-[#C7D4CB] bg-[#F6F9F7] px-3 py-2 text-[11px] font-medium text-[#1B3B2B] hover:border-[#1B3B2B] hover:bg-[#EDF3EF] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <CloudSun className="h-4 w-4 text-[#C25E3A] shrink-0" />
            <span>Auto-fill sun, humidity &amp; water from weather</span>
          </span>
          <Wand2 className="h-3.5 w-3.5 shrink-0 text-[#1B3B2B]" />
        </button>
      )}
      {error && (
        <p className="text-[10px] text-[#8C4532]">{error}</p>
      )}
    </div>
  );
}

/**
 * Compact horizontal icon + text summary bar showing the active environmental conditions
 * (used on generated design headers, design plans, and workspace context lines).
 */
export function EnvironmentConditionsStrip({
  city,
  lightCondition,
  conditions,
  weather,
  className = '',
}: {
  city?: string;
  lightCondition?: string;
  conditions?: EnvironmentConditions;
  weather?: WeatherEnvironmentSnapshot | null;
  className?: string;
}) {
  const effectiveLight =
    conditions?.lightCondition || lightCondition || 'medium indirect light';
  const LightIcon = getLightIcon(effectiveLight);
  const WeatherIcon = getWeatherIcon(weather?.conditionKind);

  return (
    <div
      className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#434B44] ${className}`}
    >
      {city && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <MapPin className="h-3.5 w-3.5 text-[#C25E3A] shrink-0" />
          <span className="font-medium text-[#181C18]">{city}</span>
        </span>
      )}
      {weather && (
        <span
          className="inline-flex items-center gap-1 whitespace-nowrap font-mono-tabular text-[#1B3B2B]"
          title={`Auto-detected weather: ${weather.conditionLabel}, ${weather.tempC}°C, ${weather.humidityPct}% humidity, ${weather.sunshineHours}h sun`}
        >
          <WeatherIcon className="h-3.5 w-3.5 text-[#C25E3A] shrink-0" />
          <span>{weather.tempC}°C</span>
          <span className="text-[#9CA39D]">·</span>
          <span>{weather.humidityPct}%</span>
        </span>
      )}
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <LightIcon className="h-3.5 w-3.5 text-[#C25E3A] shrink-0" />
        <span>{getLightLabel(effectiveLight)}</span>
      </span>
      {conditions && conditions.waterFrequency !== 'any' && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Droplets className="h-3.5 w-3.5 text-[#256D85] shrink-0" />
          <span>{formatWaterLabel(conditions.waterFrequency)}</span>
        </span>
      )}
      {conditions && conditions.humidityNeed !== 'any' && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Wind className="h-3.5 w-3.5 text-[#4E6B5E] shrink-0" />
          <span>{formatHumidityLabel(conditions.humidityNeed)}</span>
        </span>
      )}
      {conditions && conditions.difficulty !== 'any' && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Sprout className="h-3.5 w-3.5 text-[#1B3B2B] shrink-0" />
          <span>{formatDifficultyLabel(conditions.difficulty)}</span>
        </span>
      )}
      {conditions?.petSafeOnly && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-[#1B3B2B]">
          <PawPrint className="h-3.5 w-3.5 text-[#1B3B2B] shrink-0" />
          <span>Pet Safe Only</span>
        </span>
      )}
    </div>
  );
}

function AutoWeatherHint() {
  return (
    <span
      title="Auto-selected from local weather — tap any option to override"
      className="inline-flex items-center gap-1 text-[10px] font-medium text-[#1B5E3A] whitespace-nowrap shrink-0"
    >
      <Wand2 className="h-3 w-3 text-[#C25E3A]" />
      Auto
    </span>
  );
}

/**
 * Reusable icon + text controls for selecting environmental conditions.
 * Used both before design generation (without showing plants yet) and optionally
 * inside the post-design plant picker if the user refines conditions.
 */
export function EnvironmentalControlsGrid({
  conditions,
  onChange,
  compact = false,
  autoFilledFields = [],
}: {
  conditions: EnvironmentConditions;
  onChange: (next: EnvironmentConditions) => void;
  compact?: boolean;
  autoFilledFields?: AutoFilledEnvField[];
}) {
  const isLightAuto = autoFilledFields.includes('lightCondition');
  const isWaterAuto = autoFilledFields.includes('waterFrequency');
  const isHumidityAuto = autoFilledFields.includes('humidityNeed');

  return (
    <div className={compact ? 'space-y-3.5' : 'space-y-4'}>
      {/* Row 1: Sunlight Condition Icons + Text */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]">
            <Sun className="h-3.5 w-3.5 text-[#C25E3A]" />
            <span>Sunlight Exposure</span>
          </div>
          {isLightAuto && <AutoWeatherHint />}
        </div>
        <div
          className={`grid gap-2 ${
            compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {LIGHT_CONDITION_OPTIONS.map((opt) => {
            const active = conditions.lightCondition === opt.value;
            const Icon = opt.Icon;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChange({ ...conditions, lightCondition: opt.value })}
                className={`flex items-center gap-2 rounded-xl border min-h-[44px] ${
                  compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
                } text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                    : 'border-[#E4DFD4] bg-white text-[#2A302A] hover:border-[#1B3B2B]/50'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-[#F3E6D0]' : 'text-[#C25E3A]'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-tight truncate">
                    {opt.label}
                  </p>
                  <p
                    className={`text-[11px] leading-tight truncate mt-0.5 ${
                      active ? 'text-white/75' : 'text-[#6B746C]'
                    }`}
                  >
                    {opt.shortDesc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 2: Watering, Care Effort, Humidity & Pet Safety */}
      <div className={`grid gap-3 pt-1 ${compact ? 'grid-cols-1' : 'md:grid-cols-3'}`}>
        {/* Watering */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]">
              <Droplets className="h-3.5 w-3.5 text-[#256D85]" />
              Watering Schedule
            </span>
            {isWaterAuto && <AutoWeatherHint />}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {WATER_OPTIONS.map((opt) => {
              const active = conditions.waterFrequency === opt.value;
              const Icon = opt.Icon;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange({ ...conditions, waterFrequency: opt.value })}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                      : 'border-[#E4DFD4] bg-white text-[#434B44] hover:border-[#C7C0B2]'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-white' : 'text-[#256D85]'
                    }`}
                  />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Care Difficulty */}
        <div className="space-y-1.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]">
            <Sprout className="h-3.5 w-3.5 text-[#1B3B2B]" />
            Care Effort
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {DIFFICULTY_OPTIONS.map((opt) => {
              const active = conditions.difficulty === opt.value;
              const Icon = opt.Icon;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange({ ...conditions, difficulty: opt.value })}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                      : 'border-[#E4DFD4] bg-white text-[#434B44] hover:border-[#C7C0B2]'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-white' : 'text-[#216342]'
                    }`}
                  />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Humidity + Pet Safe */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2A302A]">
              <Wind className="h-3.5 w-3.5 text-[#4E6B5E]" />
              Humidity &amp; Home Safety
            </span>
            {isHumidityAuto && <AutoWeatherHint />}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...conditions,
                  petSafeOnly: !conditions.petSafeOnly,
                })
              }
              className={`col-span-2 inline-flex min-h-[40px] items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                conditions.petSafeOnly
                  ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                  : 'border-[#E4DFD4] bg-white text-[#434B44] hover:border-[#C7C0B2]'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <PawPrint
                  className={`h-3.5 w-3.5 shrink-0 ${
                    conditions.petSafeOnly ? 'text-white' : 'text-[#C25E3A]'
                  }`}
                />
                Pet-Safe Plants Only
              </span>
              {conditions.petSafeOnly && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>

            {HUMIDITY_OPTIONS.filter((h) => h.value !== 'any').map((opt) => {
              const active = conditions.humidityNeed === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...conditions,
                      humidityNeed: active ? 'any' : opt.value,
                    })
                  }
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                      : 'border-[#E4DFD4] bg-white text-[#434B44] hover:border-[#C7C0B2]'
                  }`}
                >
                  <Wind
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-white' : 'text-[#4E6B5E]'
                    }`}
                  />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface EnvironmentConditionsSelectorProps {
  conditions: EnvironmentConditions;
  onChange: (next: EnvironmentConditions) => void;
  city: string;
  onGenerateWithConditions?: () => void;
  hasActivePhoto?: boolean;
  isSending?: boolean;
}

/**
 * Shown on the initial studio screen BEFORE designs are generated.
 * Displays environmental condition selectors as clear icons + text without
 * listing plants yet — plants are shown after designs are generated.
 */
export function EnvironmentConditionsSelector({
  conditions,
  onChange,
  city,
  onGenerateWithConditions,
  hasActivePhoto = false,
  isSending = false,
}: EnvironmentConditionsSelectorProps) {
  return (
    <section
      aria-label="Space environmental conditions"
      className="rounded-2xl border border-[#E4DFD4] bg-[#FAF8F4] px-5 py-4 space-y-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-medium text-[#181C18]">
            Space Environmental Conditions
          </h3>
          <p className="text-xs text-[#5B635C] mt-0.5">
            Set your sunlight, watering, humidity, and pet preferences for {city}. Once your designs are ready, you can pick the exact kinds of plants you want.
          </p>
        </div>
        {onGenerateWithConditions && (
          <button
            type="button"
            disabled={isSending}
            onClick={onGenerateWithConditions}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {hasActivePhoto
              ? 'Generate Designs for These Conditions'
              : 'Plan Garden for These Conditions'}
          </button>
        )}
      </div>

      <EnvironmentalControlsGrid conditions={conditions} onChange={onChange} />
    </section>
  );
}

interface DesignPlantPickerProps {
  conditions: EnvironmentConditions;
  onChangeConditions?: (next: EnvironmentConditions) => void;
  city: string;
  /** Species IDs already included in the active chosen design (or user selection). */
  selectedPlantIds: string[];
  /** Optional active chosen design label so button copy reflects live insertion. */
  focusedDesignLabel?: string | null;
  /** Layout mode: 'grid' for below gallery, 'sidebar' for side-by-side next to design photo. */
  layout?: 'grid' | 'sidebar';
  onTogglePlant: (species: MatchedSpeciesCard) => void;
  onApplySelectedToDesign?: (selectedSpecies: MatchedSpeciesCard[]) => void;
  onClearSelected?: () => void;
}

/**
 * Shown AFTER the user uploads a photo and views the generated designs.
 * Pulls matching species from Cloud SQL for the active environmental conditions
 * and lets the user filter, search, and choose plants without scrolling off-screen.
 */
export function DesignPlantPicker({
  conditions,
  onChangeConditions,
  city,
  selectedPlantIds,
  focusedDesignLabel,
  layout = 'grid',
  onTogglePlant,
  onApplySelectedToDesign,
  onClearSelected,
}: DesignPlantPickerProps) {
  const [species, setSpecies] = useState<MatchedSpeciesCard[]>([]);
  const [matchMeta, setMatchMeta] = useState<PlantMatchMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeKind, setActiveKind] = useState<PlantKindFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [hoveredPreview, setHoveredPreview] = useState<{
    species: MatchedSpeciesCard;
    top: number;
    left: number;
  } | null>(null);
  const [inspectedPlant, setInspectedPlant] = useState<MatchedSpeciesCard | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!hoveredPreview) return;
    const clear = () => setHoveredPreview(null);
    window.addEventListener('scroll', clear, { passive: true, capture: true });
    window.addEventListener('resize', clear, { passive: true });
    return () => {
      window.removeEventListener('scroll', clear, true);
      window.removeEventListener('resize', clear);
    };
  }, [hoveredPreview]);

  useEffect(() => {
    if (!inspectedPlant) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectedPlant(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedPlant]);

  const openHoverPreview = (
    speciesCard: MatchedSpeciesCard,
    el: HTMLElement
  ) => {
    if (
      typeof window === 'undefined' ||
      !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    ) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const cardWidth = 312;
    const estimatedHeight = 420;
    const margin = 12;
    const fitsRight = rect.right + margin + cardWidth <= window.innerWidth - margin;
    const left = fitsRight
      ? rect.right + margin
      : Math.max(margin, rect.left - cardWidth - margin);
    const maxTop = Math.max(margin, window.innerHeight - estimatedHeight - margin);
    const top = Math.min(Math.max(margin, rect.top - 16), maxTop);
    setHoveredPreview({ species: speciesCard, top, left });
  };

  const handleResetConditions = () => {
    setActiveKind('all');
    setSearchQuery('');
    setShowSelectedOnly(false);
    setError(null);
    setResetNotice('Conditions reset to Bright Indirect — showing all compatible plants.');
    if (onChangeConditions) {
      onChangeConditions(DEFAULT_ENVIRONMENT_CONDITIONS);
    }
    setRefreshNonce((n) => n + 1);
    requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function fetchMatchedPlants() {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams();
        qs.set('light', conditions.lightCondition);
        qs.set('balconyOnly', 'true');
        qs.set('limit', '60');
        if (conditions.waterFrequency !== 'any') {
          qs.set('water', conditions.waterFrequency);
        }
        if (conditions.humidityNeed !== 'any') {
          qs.set('humidity', conditions.humidityNeed);
        }
        if (conditions.difficulty !== 'any') {
          qs.set('difficulty', conditions.difficulty);
        }
        if (conditions.petSafeOnly) {
          qs.set('petSafe', 'true');
        }

        const res = await fetch(`/api/plant-species?${qs.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error('Could not load matching plants.');
        }
        const data = (await res.json()) as {
          species?: MatchedSpeciesCard[];
          matchMeta?: PlantMatchMeta;
        };
        if (active) {
          setSpecies(Array.isArray(data.species) ? data.species : []);
          setMatchMeta(data.matchMeta ?? null);
        }
      } catch (err) {
        if (active && !(err instanceof DOMException && err.name === 'AbortError')) {
          setError(err instanceof Error ? err.message : 'Unable to load plants.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void fetchMatchedPlants();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    conditions.lightCondition,
    conditions.waterFrequency,
    conditions.humidityNeed,
    conditions.difficulty,
    conditions.petSafeOnly,
    refreshNonce,
  ]);

  const kindCounts = useMemo(() => {
    const counts: Record<PlantKindFilter, number> = {
      all: species.length,
      flowering: 0,
      foliage: 0,
      trailing: 0,
      succulent: 0,
      herbs: 0,
    };
    for (const sp of species) {
      const kinds = classifyPlantKind(sp);
      for (const k of kinds) {
        counts[k] += 1;
      }
    }
    return counts;
  }, [species]);

  const filteredSpecies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = species.filter((sp) => {
      if (showSelectedOnly && !selectedPlantIds.includes(sp.speciesId)) {
        return false;
      }
      if (activeKind !== 'all' && !classifyPlantKind(sp).includes(activeKind)) {
        return false;
      }
      if (q) {
        const hay = [
          sp.commonName,
          sp.careGuide?.botanicalName || '',
          ...sp.aliases,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (selectedPlantIds.length === 0) return matched;
    const selectedSet = new Set(selectedPlantIds);
    return [...matched].sort((a, b) => {
      const aSel = selectedSet.has(a.speciesId) ? 0 : 1;
      const bSel = selectedSet.has(b.speciesId) ? 0 : 1;
      return aSel - bSel;
    });
  }, [species, activeKind, searchQuery, showSelectedOnly, selectedPlantIds]);

  const selectedSpeciesObjects = useMemo(
    () => species.filter((sp) => selectedPlantIds.includes(sp.speciesId)),
    [species, selectedPlantIds]
  );

  const isSidebar = layout === 'sidebar';

  return (
    <section
      ref={sectionRef}
      aria-label="Choose plants suited to your environmental conditions"
      className={
        isSidebar
          ? 'flex h-full flex-col bg-white p-3.5 sm:p-4 space-y-3'
          : 'border-t border-[#E6E0D5] bg-white px-4 py-4 sm:px-5 sm:py-5 space-y-3.5'
      }
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1B3B2B]">
            <Sprout className="h-4 w-4 shrink-0 text-[#1B3B2B]" />
            <span>
              {isSidebar ? 'Add or Pin Plants' : 'Select the Kind of Plants You Want'}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-[#5B635C]">
            {focusedDesignLabel
              ? 'Tap plants to pin them onto your photo — drag to arrange, then click Generate Realistic Preview.'
              : `Pick plants for your ${city} conditions, then click Redesign below to generate matching layouts.`}
          </p>
        </div>

        {onApplySelectedToDesign && selectedSpeciesObjects.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {onClearSelected && (
              <button
                type="button"
                onClick={onClearSelected}
                className="text-[11px] font-medium text-[#5B635C] hover:text-[#181C18] hover:underline cursor-pointer whitespace-nowrap"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => onApplySelectedToDesign(selectedSpeciesObjects)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#244E39] transition-colors cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Redesign with {selectedSpeciesObjects.length}{' '}
              {selectedSpeciesObjects.length === 1 ? 'Plant' : 'Plants'}
            </button>
          </div>
        )}
      </div>

      {/* Active Environmental Conditions (compact in sidebar mode) */}
      {!isSidebar && (
        <div className="rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] px-3.5 py-2 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <EnvironmentConditionsStrip conditions={conditions} city={city} />
            <span className="font-mono-tabular text-[11px] text-[#6B746C] whitespace-nowrap">
              {loading ? 'Loading…' : `${filteredSpecies.length} shown`}
              {selectedPlantIds.length > 0 && ` · ${selectedPlantIds.length} selected`}
            </span>
          </div>
          {!loading && matchMeta && matchMeta.exactCount === 0 && matchMeta.totalMatched > 0 && (
            <p className="text-[11px] text-[#5B635C]">
              Showing closest{' '}
              {conditions.petSafeOnly ? 'pet-safe ' : ''}
              climate-compatible plants for {getLightLabel(conditions.lightCondition)}
              {matchMeta.relaxedFilters.length > 0
                ? ` (broadened ${matchMeta.relaxedFilters.join(', ')} preference)`
                : ''}
              .
            </p>
          )}
        </div>
      )}

      {/* Search + Plant Kind Filter Bar */}
      <div className="space-y-2 border-b border-[#EFECE4] pb-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B746C]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search plants (e.g. monstera, tulsi, palm)..."
            aria-label="Search matching plants"
            className="w-full rounded-lg border border-[#DDD7CB] bg-[#FAF8F4] py-2 pl-8 pr-8 text-xs text-[#181C18] placeholder:text-[#7A827A] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear plant search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#6B746C] hover:text-[#181C18] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {selectedPlantIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setShowSelectedOnly((prev) => !prev);
                setActiveKind('all');
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                showSelectedOnly
                  ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                  : 'border-[#B8CEBF] bg-[#EEF5F0] text-[#1B3B2B] hover:bg-[#E2EFE6]'
              }`}
            >
              <Check className="h-3 w-3 shrink-0" />
              <span>Selected</span>
              <span className="font-mono-tabular">({selectedPlantIds.length})</span>
            </button>
          )}
          {PLANT_KIND_OPTIONS.map((kind) => {
            const Icon = kind.Icon;
            const count = kindCounts[kind.id];
            const active = !showSelectedOnly && activeKind === kind.id;
            return (
              <button
                key={kind.id}
                type="button"
                onClick={() => {
                  setShowSelectedOnly(false);
                  setActiveKind(kind.id);
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                    : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#434B44] hover:border-[#1B3B2B]/50 hover:text-[#181C18]'
                }`}
              >
                <Icon
                  className={`h-3 w-3 shrink-0 ${
                    active ? 'text-[#F3E6D0]' : 'text-[#216342]'
                  }`}
                />
                <span>{kind.label}</span>
                <span
                  className={`font-mono-tabular ${
                    active ? 'text-white/75' : 'text-[#6B746C]'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {resetNotice && !loading && (
        <p className="text-[11px] text-[#1B3B2B] bg-[#EEF4F0] rounded-lg px-3 py-1.5 flex items-center justify-between gap-2">
          <span>{resetNotice}</span>
          <button
            type="button"
            onClick={() => setResetNotice(null)}
            className="font-semibold text-[#1B3B2B] hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </p>
      )}

      {error && (
        <p className="text-xs text-[#963B25] bg-[#FCEAE6] rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-xs text-[#6B746C]">
          <Loader2 className="h-4 w-4 animate-spin text-[#1B3B2B]" />
          <span>
            Finding plants suited for {getLightLabel(conditions.lightCondition)}…
          </span>
        </div>
      ) : filteredSpecies.length === 0 ? (
        <div className="rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] px-4 py-5 text-center space-y-2">
          <p className="text-xs font-medium text-[#2A302A]">
            {searchQuery.trim()
              ? `No plants matched "${searchQuery.trim()}".`
              : showSelectedOnly
                ? 'No plants selected yet.'
                : activeKind !== 'all'
                  ? `No ${PLANT_KIND_OPTIONS.find((k) => k.id === activeKind)?.label.toLowerCase() ?? 'matching'} plants in this ${getLightLabel(conditions.lightCondition).toLowerCase()} selection.`
                  : 'No plants matched the active conditions.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {(searchQuery.trim() || showSelectedOnly || activeKind !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setShowSelectedOnly(false);
                  setActiveKind('all');
                }}
                className="text-xs font-semibold text-[#1B3B2B] hover:underline cursor-pointer"
              >
                Show all plants ({kindCounts.all})
              </button>
            )}
            <button
              type="button"
              onClick={handleResetConditions}
              className="text-xs font-semibold text-[#C25E3A] hover:underline cursor-pointer"
            >
              Reset conditions
            </button>
          </div>
        </div>
      ) : isSidebar ? (
        <div className="max-h-[360px] lg:max-h-[460px] overflow-y-auto pr-1 divide-y divide-[#EFECE4]">
          {filteredSpecies.map((sp) => {
            const isSelected = selectedPlantIds.includes(sp.speciesId);
            const primaryLight = sp.lightNeeds[0] || 'bright_indirect';
            const displayPrice =
              sp.effectivePrice && sp.effectivePrice > 0
                ? Math.round(sp.effectivePrice)
                : sp.minVendorPrice && sp.minVendorPrice > 0
                  ? Math.round(sp.minVendorPrice)
                  : null;
            return (
              <article
                key={sp.speciesId}
                onMouseEnter={(e) => openHoverPreview(sp, e.currentTarget)}
                onMouseLeave={() =>
                  setHoveredPreview((prev) =>
                    prev?.species.speciesId === sp.speciesId ? null : prev
                  )
                }
                className={`flex items-center justify-between gap-2.5 py-2.5 px-2 transition-colors rounded-lg ${
                  isSelected ? 'bg-[#F3F8F4]' : 'hover:bg-[#FAF8F4]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setHoveredPreview(null);
                    setInspectedPlant(sp);
                  }}
                  aria-label={`View zoomed photo and details for ${sp.commonName}`}
                  className="group/thumb flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="relative h-11 w-11 shrink-0">
                    {sp.sampleImageUrl && !failedImages[sp.speciesId] ? (
                      <img
                        src={sp.sampleImageUrl}
                        alt={sp.commonName}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({
                            ...prev,
                            [sp.speciesId]: true,
                          }))
                        }
                        className="h-11 w-11 rounded-lg border border-[#E4DFD4] bg-[#F2EFE8] object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#E4DFD4] bg-[#EEF3EF] text-[#1B3B2B]">
                        <Sprout className="h-4 w-4" />
                      </div>
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-white bg-[#1B3B2B] text-white">
                      <ZoomIn className="h-2.5 w-2.5" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#181C18] truncate group-hover/thumb:text-[#1B3B2B]">
                      {sp.commonName}
                    </p>
                    <p className="text-[11px] text-[#5B635C] truncate">
                      {formatLightTag(primaryLight)} · {formatWaterLabel(sp.waterFrequency)}
                      {sp.petSafe === true ? ' · Pet safe' : ''}
                    </p>
                    {displayPrice !== null && (
                      <p className="font-mono-tabular text-[11px] font-medium text-[#1B3B2B]">
                        ₹{displayPrice}
                        <span className="text-[#6B746C] font-normal">
                          {' '}
                          {sp.effectivePriceSource === 'owner_override' ? 'set' : 'min'}
                        </span>
                      </p>
                    )}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePlant(sp)}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-[#1B3B2B] text-white hover:bg-[#244E39]'
                      : 'border border-[#D7D1C4] bg-white text-[#2A302A] hover:border-[#1B3B2B] hover:text-[#1B3B2B]'
                  }`}
                >
                  {isSelected ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Added
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      Pin
                    </>
                  )}
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="max-h-[420px] overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSpecies.map((sp) => {
              const isSelected = selectedPlantIds.includes(sp.speciesId);
              const primaryLight = sp.lightNeeds[0] || 'bright_indirect';
              const PrimaryLightIcon = getLightIcon(primaryLight.replace(/_/g, ' '));
              return (
                <article
                  key={sp.speciesId}
                  onMouseEnter={(e) => openHoverPreview(sp, e.currentTarget)}
                  onMouseLeave={() =>
                    setHoveredPreview((prev) =>
                      prev?.species.speciesId === sp.speciesId ? null : prev
                    )
                  }
                  className={`flex flex-col justify-between rounded-xl border p-3 transition-colors ${
                    isSelected
                      ? 'border-[#1B3B2B] bg-[#F5F9F6]'
                      : 'border-[#E6E0D5] bg-[#FCFBF8] hover:border-[#C8C1B2]'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setHoveredPreview(null);
                          setInspectedPlant(sp);
                        }}
                        aria-label={`View zoomed photo and details for ${sp.commonName}`}
                        className="group/thumb flex items-start gap-2.5 min-w-0 text-left cursor-pointer"
                      >
                        <div className="relative h-12 w-12 shrink-0">
                          {sp.sampleImageUrl && !failedImages[sp.speciesId] ? (
                            <img
                              src={sp.sampleImageUrl}
                              alt={sp.commonName}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImages((prev) => ({
                                  ...prev,
                                  [sp.speciesId]: true,
                                }))
                              }
                              className="h-12 w-12 rounded-lg border border-[#E4DFD4] bg-[#F2EFE8] object-cover transition-transform duration-200 group-hover/thumb:scale-[1.04]"
                            />
                          ) : (
                            <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#E4DFD4] bg-[#EEF3EF] text-[#1B3B2B]">
                              <Sprout className="h-5 w-5" />
                            </div>
                          )}
                          <span className="absolute -bottom-1 -right-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-white bg-[#1B3B2B] text-white shadow-xs">
                            <ZoomIn className="h-2.5 w-2.5" />
                          </span>
                        </div>
                        <div className="min-w-0 pt-0.5">
                          <h5 className="text-sm font-semibold text-[#181C18] leading-snug truncate group-hover/thumb:text-[#1B3B2B] group-hover/thumb:underline underline-offset-2">
                            {sp.commonName}
                          </h5>
                          {sp.careGuide?.botanicalName && (
                            <p className="text-[11px] italic text-[#636C64] truncate">
                              {sp.careGuide.botanicalName}
                            </p>
                          )}
                        </div>
                      </button>
                      <div className="text-right shrink-0">
                        {sp.effectivePrice !== null &&
                        sp.effectivePrice !== undefined &&
                        sp.effectivePrice > 0 ? (
                          <p className="font-mono-tabular text-xs font-semibold text-[#1B3B2B]">
                            ₹{Math.round(sp.effectivePrice)}{' '}
                            <span className="text-[10px] font-normal text-[#6B746C]">
                              {sp.effectivePriceSource === 'owner_override'
                                ? 'set'
                                : 'min'}
                            </span>
                          </p>
                        ) : sp.minVendorPrice !== null &&
                          sp.minVendorPrice !== undefined &&
                          sp.minVendorPrice > 0 ? (
                          <p className="font-mono-tabular text-xs font-semibold text-[#1B3B2B]">
                            ₹{Math.round(sp.minVendorPrice)}{' '}
                            <span className="text-[10px] font-normal text-[#6B746C]">
                              min
                            </span>
                          </p>
                        ) : (
                          <p className="font-mono-tabular text-[11px] text-[#6B746C]">
                            {sp.vendorListingCount.toLocaleString('en-IN')} listings
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#4A534B] pt-1 border-t border-[#EFECE4]">
                      <span className="inline-flex items-center gap-1">
                        <PrimaryLightIcon className="h-3 w-3 shrink-0 text-[#C25E3A]" />
                        {formatLightTag(primaryLight)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Droplets className="h-3 w-3 shrink-0 text-[#256D85]" />
                        {formatWaterLabel(sp.waterFrequency)}
                      </span>
                      {sp.petSafe === true && (
                        <span className="inline-flex items-center gap-1 text-[#1B3B2B] font-medium">
                          <PawPrint className="h-3 w-3 shrink-0" />
                          Pet Safe
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-[#EFECE4] flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#6B746C] truncate">
                      {formatDifficultyLabel(sp.difficulty)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onTogglePlant(sp)}
                      className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-[#1B3B2B] text-white'
                          : 'border border-[#D7D1C4] bg-white text-[#2A302A] hover:border-[#1B3B2B] hover:text-[#1B3B2B]'
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-3 w-3" />
                          {focusedDesignLabel ? 'In Design' : 'Selected'}
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" />
                          {focusedDesignLabel ? 'Add to Design' : 'Select Plant'}
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Sticky Bottom Action Bar for Gallery Redesign Mode */}
      {typeof document !== 'undefined' &&
        onApplySelectedToDesign &&
        selectedSpeciesObjects.length > 0 &&
        createPortal(
          <div className="fixed inset-x-0 bottom-3 z-[60] flex justify-center px-3 pointer-events-none">
            <div className="pointer-events-auto flex w-full max-w-xl items-center justify-between gap-3 rounded-2xl border border-[#1B3B2B]/15 bg-[#1B3B2B] px-3.5 py-2.5 text-white shadow-xl">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex -space-x-2 shrink-0">
                  {selectedSpeciesObjects.slice(0, 3).map((sp) =>
                    sp.sampleImageUrl && !failedImages[sp.speciesId] ? (
                      <img
                        key={sp.speciesId}
                        src={sp.sampleImageUrl}
                        alt={sp.commonName}
                        referrerPolicy="no-referrer"
                        className="h-8 w-8 rounded-full border-2 border-[#1B3B2B] object-cover bg-[#F2EFE8]"
                      />
                    ) : (
                      <span
                        key={sp.speciesId}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#1B3B2B] bg-[#2D5A43]"
                      >
                        <Sprout className="h-3.5 w-3.5 text-white" />
                      </span>
                    )
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-tight truncate">
                    {selectedSpeciesObjects.length}{' '}
                    {selectedSpeciesObjects.length === 1 ? 'plant' : 'plants'} selected
                  </p>
                  <p className="text-[11px] text-white/75 truncate">
                    {selectedSpeciesObjects
                      .slice(0, 2)
                      .map((s) => s.commonName)
                      .join(', ')}
                    {selectedSpeciesObjects.length > 2
                      ? ` +${selectedSpeciesObjects.length - 2}`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onClearSelected && (
                  <button
                    type="button"
                    onClick={onClearSelected}
                    className="rounded-lg px-2 py-2 text-[11px] font-medium text-white/80 hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onApplySelectedToDesign(selectedSpeciesObjects)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#1B3B2B] hover:bg-[#F3EFE6] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Redesign
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Desktop Hover Floating Zoom Preview */}
      {typeof document !== 'undefined' &&
        hoveredPreview &&
        !inspectedPlant &&
        createPortal(
          <div
            style={{ top: hoveredPreview.top, left: hoveredPreview.left }}
            role="tooltip"
            className="pointer-events-none fixed z-[70] hidden w-[312px] overflow-hidden rounded-2xl border border-[#DFD9CC] bg-white shadow-2xl md:block"
          >
            {(() => {
              const sp = hoveredPreview.species;
              const primaryLight = sp.lightNeeds[0] || 'bright_indirect';
              const PrimaryLightIcon = getLightIcon(primaryLight.replace(/_/g, ' '));
              return (
                <>
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F2EFE8]">
                    {sp.sampleImageUrl && !failedImages[sp.speciesId] ? (
                      <img
                        src={sp.sampleImageUrl}
                        alt={sp.commonName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[#EEF3EF] text-[#1B3B2B]">
                        <Sprout className="h-12 w-12" />
                      </div>
                    )}
                    {sp.petSafe === true && (
                      <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-[#1B3B2B]/90 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
                        <PawPrint className="h-3 w-3" />
                        Pet Safe
                      </span>
                    )}
                    {sp.petSafe === false && (
                      <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-[#8C4532]/90 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
                        <ShieldAlert className="h-3 w-3" />
                        Keep from pets
                      </span>
                    )}
                  </div>
                  <div className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#181C18] leading-snug">
                          {sp.commonName}
                        </p>
                        {sp.careGuide?.botanicalName && (
                          <p className="text-[11px] italic text-[#636C64]">
                            {sp.careGuide.botanicalName}
                          </p>
                        )}
                      </div>
                      {(sp.effectivePrice || sp.minVendorPrice) ? (
                        <p className="shrink-0 font-mono-tabular text-xs font-semibold text-[#1B3B2B]">
                          ₹{Math.round((sp.effectivePrice || sp.minVendorPrice) as number)}{' '}
                          <span className="text-[10px] font-normal text-[#6B746C]">
                            {sp.effectivePriceSource === 'owner_override' ? 'set' : 'min'}
                          </span>
                        </p>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 border-t border-[#EFECE4] pt-2 text-[11px] text-[#3E473F]">
                      <span className="inline-flex items-center gap-1.5">
                        <PrimaryLightIcon className="h-3.5 w-3.5 shrink-0 text-[#C25E3A]" />
                        <span className="truncate">{formatLightTag(primaryLight)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Droplets className="h-3.5 w-3.5 shrink-0 text-[#256D85]" />
                        <span className="truncate">{formatWaterLabel(sp.waterFrequency)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Wind className="h-3.5 w-3.5 shrink-0 text-[#4E6B5E]" />
                        <span className="truncate">{formatHumidityLabel(sp.humidityNeed)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Sprout className="h-3.5 w-3.5 shrink-0 text-[#216342]" />
                        <span className="truncate">{formatDifficultyLabel(sp.difficulty)}</span>
                      </span>
                    </div>
                    {sp.careGuide?.watering && (
                      <p className="text-[11px] leading-relaxed text-[#4E574F]">
                        <span className="font-semibold text-[#181C18]">Watering: </span>
                        {sp.careGuide.watering}
                      </p>
                    )}
                    {sp.careGuide?.soilMix && (
                      <p className="text-[11px] leading-relaxed text-[#4E574F]">
                        <span className="font-semibold text-[#181C18]">Soil mix: </span>
                        {sp.careGuide.soilMix}
                      </p>
                    )}
                    {sp.careGuide?.indianClimateNotes && (
                      <p className="text-[11px] leading-relaxed text-[#5B635C]">
                        {sp.careGuide.indianClimateNotes}
                      </p>
                    )}
                  </div>
                </>
              );
            })()}
          </div>,
          document.body
        )}

      {/* Mobile & Click Floating Plant Zoom / Details Modal */}
      {typeof document !== 'undefined' &&
        inspectedPlant &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${inspectedPlant.commonName} details`}
            onClick={() => setInspectedPlant(null)}
            className="fixed inset-0 z-[80] flex items-end justify-center bg-[#181C18]/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-6"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#DFD9CC] bg-white shadow-2xl"
            >
              {(() => {
                const sp = inspectedPlant;
                const isSelected = selectedPlantIds.includes(sp.speciesId);
                const primaryLight = sp.lightNeeds[0] || 'bright_indirect';
                const PrimaryLightIcon = getLightIcon(primaryLight.replace(/_/g, ' '));
                return (
                  <>
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F2EFE8]">
                      {sp.sampleImageUrl && !failedImages[sp.speciesId] ? (
                        <img
                          src={sp.sampleImageUrl}
                          alt={sp.commonName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-[#EEF3EF] text-[#1B3B2B]">
                          <Sprout className="h-14 w-14" />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setInspectedPlant(null)}
                        aria-label="Close plant preview"
                        className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#181C18]/75 text-white shadow-sm backdrop-blur-xs transition-colors hover:bg-[#181C18] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                      {sp.petSafe === true && (
                        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-md bg-[#1B3B2B]/90 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                          <PawPrint className="h-3.5 w-3.5" />
                          Pet Safe
                        </span>
                      )}
                      {sp.petSafe === false && (
                        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-md bg-[#8C4532]/90 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Keep from pets
                        </span>
                      )}
                    </div>

                    <div className="space-y-3.5 p-4 sm:p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="font-display text-xl font-medium text-[#181C18] leading-snug">
                            {sp.commonName}
                          </h4>
                          {sp.careGuide?.botanicalName && (
                            <p className="text-xs italic text-[#636C64]">
                              {sp.careGuide.botanicalName}
                            </p>
                          )}
                        </div>
                        {(sp.effectivePrice || sp.minVendorPrice) ? (
                          <p className="shrink-0 font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                            ₹{Math.round((sp.effectivePrice || sp.minVendorPrice) as number)}{' '}
                            <span className="text-[11px] font-normal text-[#6B746C]">
                              {sp.effectivePriceSource === 'owner_override' ? 'set' : 'min'}
                            </span>
                          </p>
                        ) : null}
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#ECE7DD] bg-[#FAF8F4] p-3 text-xs text-[#384038]">
                        <span className="inline-flex items-center gap-2">
                          <PrimaryLightIcon className="h-4 w-4 shrink-0 text-[#C25E3A]" />
                          <span className="truncate">{formatLightTag(primaryLight)}</span>
                        </span>
                        <span className="inline-flex items-center gap-2">
                          <Droplets className="h-4 w-4 shrink-0 text-[#256D85]" />
                          <span className="truncate">{formatWaterLabel(sp.waterFrequency)}</span>
                        </span>
                        <span className="inline-flex items-center gap-2">
                          <Wind className="h-4 w-4 shrink-0 text-[#4E6B5E]" />
                          <span className="truncate">{formatHumidityLabel(sp.humidityNeed)}</span>
                        </span>
                        <span className="inline-flex items-center gap-2">
                          <Sprout className="h-4 w-4 shrink-0 text-[#216342]" />
                          <span className="truncate">{formatDifficultyLabel(sp.difficulty)}</span>
                        </span>
                      </div>

                      <div className="space-y-2 text-xs leading-relaxed text-[#4A534B]">
                        {sp.careGuide?.sunlight && (
                          <p>
                            <span className="font-semibold text-[#181C18]">Sunlight: </span>
                            {sp.careGuide.sunlight}
                          </p>
                        )}
                        {sp.careGuide?.watering && (
                          <p>
                            <span className="font-semibold text-[#181C18]">Watering: </span>
                            {sp.careGuide.watering}
                          </p>
                        )}
                        {sp.careGuide?.soilMix && (
                          <p>
                            <span className="font-semibold text-[#181C18]">Soil Mix: </span>
                            {sp.careGuide.soilMix}
                          </p>
                        )}
                        {sp.careGuide?.indianClimateNotes && (
                          <p className="border-t border-[#F0ECE4] pt-2 text-[#5B635C]">
                            {sp.careGuide.indianClimateNotes}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onTogglePlant(sp);
                            setInspectedPlant(null);
                          }}
                          className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors cursor-pointer ${
                            isSelected
                              ? 'border border-[#D7D1C4] bg-[#F5F9F6] text-[#1B3B2B] hover:bg-[#EAEFE9]'
                              : 'bg-[#1B3B2B] text-white hover:bg-[#244E39]'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="h-4 w-4" />
                              {focusedDesignLabel ? 'Remove from Design' : 'Selected'}
                            </>
                          ) : (
                            <>
                              <Plus className="h-4 w-4" />
                              {focusedDesignLabel ? 'Add to Design' : 'Select Plant'}
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
