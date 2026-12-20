'use client';

import { useRef, useState } from 'react';
import {
  Check,
  Flower2,
  Globe,
  Lamp,
  Layers,
  Leaf,
  Mountain,
  MoveHorizontal,
  Sparkles,
  Sprout,
  Trees,
  X,
} from 'lucide-react';
import type { GardenerSpecialItemRequest } from '@/lib/types';
import {
  GARDENER_LANGUAGES,
  type GardenerCopy,
  type GardenerLanguage,
} from './gardenerI18n';

export function ProgressRing({
  value,
  max,
  size = 44,
  stroke = 4.5,
  color = '#1B3B2B',
  track = '#E8E3D8',
  label,
}: {
  value: number;
  max: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  label?: string;
}) {
  const safeMax = Math.max(1, max);
  const ratio = Math.min(1, Math.max(0, value / safeMax));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - ratio);

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={track}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-all duration-300"
        />
      </svg>
      {label !== undefined && (
        <span className="absolute font-mono-tabular text-[11px] font-bold text-[#1D241E]">
          {label}
        </span>
      )}
    </div>
  );
}

export function BeforeAfterSlider({
  beforeUrl,
  afterUrl,
  beforeLabel,
  afterLabel,
  compareLabel,
}: {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel: string;
  afterLabel: string;
  compareLabel: string;
}) {
  const [pos, setPos] = useState(50);
  const [mode, setMode] = useState<'split' | 'before' | 'after'>('split');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const effectivePos = mode === 'before' ? 100 : mode === 'after' ? 0 : pos;

  function updateFromClientX(clientX: number) {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
    setPos(Math.min(98, Math.max(2, Math.round(pct))));
    setMode('split');
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
      <div
        ref={containerRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientX(e.clientX);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        className="relative aspect-[16/10] sm:aspect-[16/9] w-full select-none touch-none overflow-hidden bg-[#1D241E] cursor-ew-resize"
      >
        {/* Target / After full background */}
        <img
          src={afterUrl}
          alt={afterLabel}
          referrerPolicy="no-referrer"
          draggable={false}
          className="h-full w-full object-cover"
        />

        {/* Before clipped overlay */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - effectivePos}% 0 0)` }}
        >
          <img
            src={beforeUrl}
            alt={beforeLabel}
            referrerPolicy="no-referrer"
            draggable={false}
            className="h-full w-full object-cover"
          />
        </div>

        {/* Contrast scrim labels */}
        <span className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/65 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
          {beforeLabel}
        </span>
        <span className="pointer-events-none absolute right-3 top-3 rounded-lg bg-[#1B3B2B]/85 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
          {afterLabel}
        </span>

        {/* Divider handle */}
        {mode === 'split' && (
          <div
            className="pointer-events-none absolute inset-y-0 z-10 flex items-center"
            style={{ left: `${effectivePos}%`, transform: 'translateX(-50%)' }}
          >
            <div className="h-full w-0.5 bg-white/95 shadow" />
            <div className="absolute flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-[#1B3B2B] text-white shadow-lg">
              <MoveHorizontal className="h-5 w-5" />
            </div>
          </div>
        )}
      </div>

      {/* Tactile mode selector */}
      <div className="grid grid-cols-3 gap-1.5 border-t border-[#EFECE5] bg-[#FAF8F4] p-2">
        {(
          [
            { id: 'before' as const, label: beforeLabel },
            { id: 'split' as const, label: compareLabel },
            { id: 'after' as const, label: afterLabel },
          ]
        ).map((btn) => (
          <button
            key={btn.id}
            type="button"
            onClick={() => {
              setMode(btn.id);
              if (btn.id === 'split') setPos(50);
            }}
            className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === btn.id
                ? 'bg-[#1B3B2B] text-white'
                : 'bg-white text-[#3C3933] border border-[#E4DFD4] hover:bg-[#EFECE5]'
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  );
}

type ItemCategory = GardenerSpecialItemRequest['category'] | string;

export function getCategoryVisual(category: ItemCategory) {
  switch (category) {
    case 'plants':
    case 'plant':
      return { Icon: Leaf, bg: 'bg-[#E6F1E9]', fg: 'text-[#1B5E3A]' };
    case 'pots':
    case 'planter':
    case 'planters':
      return { Icon: Flower2, bg: 'bg-[#FAEDE6]', fg: 'text-[#A04A2A]' };
    case 'potting_soil':
    case 'soil':
      return { Icon: Mountain, bg: 'bg-[#F0EAE2]', fg: 'text-[#6A4D30]' };
    case 'compost':
      return { Icon: Layers, bg: 'bg-[#EFECE3]', fg: 'text-[#5C5332]' };
    case 'fertilizers':
    case 'fertilizer':
      return { Icon: Sprout, bg: 'bg-[#EBF2E4]', fg: 'text-[#3F621E]' };
    case 'artificial_grass':
    case 'turf':
    case 'grass':
      return { Icon: Trees, bg: 'bg-[#E3F2EC]', fg: 'text-[#166047]' };
    case 'lighting':
    case 'lights':
      return { Icon: Lamp, bg: 'bg-[#FDF4DC]', fg: 'text-[#966308]' };
    default:
      return { Icon: Sparkles, bg: 'bg-[#F1EEE8]', fg: 'text-[#4F4B43]' };
  }
}

export function CategoryGlyph({
  category,
  size = 'md',
}: {
  category: ItemCategory;
  size?: 'sm' | 'md' | 'lg';
}) {
  const { Icon, bg, fg } = getCategoryVisual(category);
  const box =
    size === 'lg' ? 'h-12 w-12 rounded-2xl' : size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-10 w-10 rounded-xl';
  const iconSize = size === 'lg' ? 'h-6 w-6' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${box} ${bg} ${fg}`}>
      <Icon className={iconSize} />
    </span>
  );
}

export function LanguagePickerSheet({
  open,
  current,
  copy,
  onSelect,
  onClose,
}: {
  open: boolean;
  current: GardenerLanguage;
  copy: GardenerCopy;
  onSelect: (lang: GardenerLanguage) => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={copy.chooseLanguage}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl bg-[#FAF8F4] p-5 shadow-xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D6D0C4] sm:hidden" />

        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#E7F0E9] text-[#1B3B2B]">
              <Globe className="h-5 w-5" />
            </span>
            <h3 className="font-display text-lg font-medium text-[#1D241E]">
              {copy.chooseLanguage}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4DFD4] bg-white text-[#4A463E] hover:bg-[#EFECE5] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {GARDENER_LANGUAGES.map((lang) => {
            const active = lang.code === current;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => {
                  onSelect(lang.code);
                  onClose();
                }}
                className={`flex min-h-[68px] items-center gap-3 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                    : 'border-[#E4DFD4] bg-white text-[#1D241E] hover:border-[#1B3B2B]/50 hover:bg-[#F3F6F4]'
                }`}
              >
                <span
                  className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl font-bold ${
                    active ? 'bg-white/15 text-white' : 'bg-[#F1EEE6] text-[#1B3B2B]'
                  }`}
                >
                  {lang.sampleScript}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{lang.nativeName}</div>
                  <div
                    className={`truncate text-[11px] ${
                      active ? 'text-white/75' : 'text-[#7A7467]'
                    }`}
                  >
                    {lang.englishName}
                  </div>
                </div>
                {active && <Check className="h-4 w-4 shrink-0 text-white" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function VisualOtpBoxes({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  return (
    <div
      className="relative"
      onClick={() => inputRef.current?.focus()}
    >
      <input
        ref={inputRef}
        type="tel"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        aria-label="6-digit OTP"
        className="absolute inset-0 h-full w-full opacity-0 cursor-text"
      />
      <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
        {digits.map((d, i) => {
          const isCurrent = i === Math.min(value.length, 5);
          return (
            <div
              key={i}
              className={`flex h-14 sm:h-16 items-center justify-center rounded-2xl border-2 font-mono-tabular text-2xl font-bold transition-colors ${
                d
                  ? 'border-[#1B3B2B] bg-[#EDF5EF] text-[#1B3B2B]'
                  : isCurrent
                    ? 'border-[#C25E3A] bg-white text-[#1D241E]'
                    : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#7A7467]'
              }`}
            >
              {d || '•'}
            </div>
          );
        })}
      </div>
    </div>
  );
}
