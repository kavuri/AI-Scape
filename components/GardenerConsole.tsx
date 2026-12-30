'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Camera,
  CarFront,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  PackageCheck,
  PackagePlus,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Truck,
  UserCircle2,
  Wallet,
} from 'lucide-react';
import {
  MIN_COMPLETION_PHOTOS,
  type AuthenticatedUser,
  type GardenerJobStage,
  type GardenerPorterVanInfo,
  type GardenerSpecialItemRequest,
  GardenerWorkspaceResponse,
  OwnerWorkOrder,
} from '@/lib/types';
import {
  GARDENER_COPY,
  GARDENER_LANG_STORAGE_KEY,
  GARDENER_LANGUAGES,
  isGardenerLanguage,
  type GardenerLanguage,
} from './gardener/gardenerI18n';
import { GardenerMediaCapture } from './gardener/GardenerMediaCapture';
import {
  BeforeAfterSlider,
  CategoryGlyph,
  LanguagePickerSheet,
  ProgressRing,
  VisualOtpBoxes,
} from './gardener/GardenerVisuals';
import { formatINR, formatShortDate } from './owner/ownerUtils';

interface GardenerConsoleProps {
  user: AuthenticatedUser;
  onOpenCustomerStudio: () => void;
  onOpenWhatsApp: () => void;
  onOpenAccount: () => void;
  onLogout: () => void;
}

type FieldTab = 'details' | 'pickup' | 'proof' | 'otp';

const STAGE_ORDER: GardenerJobStage[] = [
  'assigned',
  'picked_up_loaded',
  'in_transit',
  'at_site',
  'awaiting_otp',
  'completed',
];

const VAN_TYPES: GardenerPorterVanInfo['vehicleType'][] = [
  'Porter Mini Truck',
  'Tata Ace',
  '3-Wheeler Tempo',
  'SUV / Van',
];

const ITEM_CATEGORIES: GardenerSpecialItemRequest['category'][] = [
  'plants',
  'pots',
  'potting_soil',
  'compost',
  'fertilizers',
  'artificial_grass',
  'lighting',
  'decor',
];

async function gardenerApi<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('x-requested-with')) {
    headers.set('x-requested-with', 'ai-scape-client');
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...options, headers, credentials: 'include' });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export default function GardenerConsole({
  user,
  onOpenCustomerStudio,
  onOpenWhatsApp,
  onOpenAccount,
  onLogout,
}: GardenerConsoleProps) {
  const [language, setLanguage] = useState<GardenerLanguage>('en');
  const [langSheetOpen, setLangSheetOpen] = useState(false);
  const [translatedMap, setTranslatedMap] = useState<Record<string, string>>({});
  const [translating, setTranslating] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const inFlightKeysRef = useRef<Set<string>>(new Set());

  const [workspace, setWorkspace] = useState<GardenerWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [fieldTab, setFieldTab] = useState<FieldTab>('details');
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);
  const [saving, setSaving] = useState(false);

  // Porter van draft state
  const [vanType, setVanType] = useState<GardenerPorterVanInfo['vehicleType']>('Porter Mini Truck');
  const [vanNumber, setVanNumber] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [nurseryLocation, setNurseryLocation] = useState('Lalbagh Green Wholesale Nursery');
  const [loadingNotes, setLoadingNotes] = useState('');

  // Special item request draft state
  const [reqItem, setReqItem] = useState('');
  const [reqCategory, setReqCategory] = useState<GardenerSpecialItemRequest['category']>('plants');
  const [reqQty, setReqQty] = useState(2);
  const [reqReason, setReqReason] = useState('');
  const [reqUrgency, setReqUrgency] = useState<'normal' | 'urgent'>('urgent');

  // Completion OTP & handover notes
  const [careNotes, setCareNotes] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [sandboxOtpHint, setSandboxOtpHint] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  // Hydrate saved Indian language preference
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(GARDENER_LANG_STORAGE_KEY);
      if (isGardenerLanguage(saved)) {
        setLanguage(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSelectLanguage = useCallback((lang: GardenerLanguage) => {
    setLanguage(lang);
    setShowOriginal(false);
    try {
      window.localStorage.setItem(GARDENER_LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
  }, []);

  const t = GARDENER_COPY[language];
  const activeLangMeta =
    GARDENER_LANGUAGES.find((l) => l.code === language) ?? GARDENER_LANGUAGES[0];

  const tr = useCallback(
    (text?: string | null): string => {
      if (!text) return '';
      const trimmed = text.trim();
      if (!trimmed || language === 'en' || showOriginal) return text;
      return translatedMap[`${language}::${trimmed}`] || text;
    },
    [language, showOriginal, translatedMap]
  );

  const showToast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  }, []);

  const loadWorkspace = useCallback(async () => {
    setError('');
    try {
      const data = await gardenerApi<GardenerWorkspaceResponse>('/api/gardener/workspace');
      setWorkspace(data);
      setSelectedOrderId((prev) => {
        if (prev && data.workOrders.some((w) => w.orderId === prev)) return prev;
        return data.workOrders[0]?.orderId ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeOrder: OwnerWorkOrder | null =
    workspace?.workOrders.find((w) => w.orderId === selectedOrderId) ?? null;

  const translatableTexts = useMemo(() => {
    if (!activeOrder) return [] as string[];
    const defaultSteps = [
      'Inspect roots & foliage before loading',
      'Confirm gate / lift access',
      'Upload photo/video & take OTP',
    ];
    const items: Array<string | undefined | null> = [
      activeOrder.optionTitle,
      activeOrder.specialNotes,
      activeOrder.callSheet?.supervisorNotes,
      activeOrder.handoverCareNotes,
      activeOrder.porterVan?.loadingNotes,
      ...(activeOrder.callSheet?.checklist || defaultSteps),
      ...activeOrder.items.map((i) => i.item),
      ...(activeOrder.specialItemRequests || []).flatMap((r) => [r.item, r.reason]),
    ];
    return Array.from(
      new Set(
        items
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .filter((s) => s.length > 0 && s.length <= 600)
      )
    );
  }, [activeOrder]);

  useEffect(() => {
    if (language === 'en' || translatableTexts.length === 0) {
      setTranslating(false);
      return;
    }

    const pending = translatableTexts.filter((txt) => {
      const k = `${language}::${txt}`;
      return !(k in translatedMap) && !inFlightKeysRef.current.has(k);
    });

    if (pending.length === 0) return;

    const batchKeys = pending.map((txt) => `${language}::${txt}`);
    batchKeys.forEach((k) => inFlightKeysRef.current.add(k));
    setTranslating(true);
    let cancelled = false;

    void gardenerApi<{
      targetLanguage: string;
      provider: string;
      translations: Record<string, string>;
    }>('/api/gardener/translate', {
      method: 'POST',
      body: JSON.stringify({
        targetLanguage: language,
        texts: pending,
      }),
    })
      .then((res) => {
        if (cancelled) return;
        setTranslatedMap((prev) => {
          const next = { ...prev };
          for (const orig of pending) {
            const k = `${language}::${orig}`;
            next[k] = res.translations?.[orig] || orig;
          }
          return next;
        });
      })
      .catch(() => {
        // Keep original text silently on network error without breaking UI
      })
      .finally(() => {
        batchKeys.forEach((k) => inFlightKeysRef.current.delete(k));
        if (!cancelled) setTranslating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [language, translatableTexts, translatedMap]);

  useEffect(() => {
    if (!activeOrder) return;
    if (activeOrder.porterVan) {
      setVanType(activeOrder.porterVan.vehicleType);
      setVanNumber(activeOrder.porterVan.vehicleNumber);
      setDriverName(activeOrder.porterVan.driverName);
      setDriverPhone(activeOrder.porterVan.driverPhone);
      setNurseryLocation(activeOrder.porterVan.nurseryPickupLocation);
      setLoadingNotes(activeOrder.porterVan.loadingNotes || '');
    } else {
      setVanNumber('');
      setDriverName('');
      setDriverPhone('');
      setLoadingNotes('');
    }
    setCareNotes(activeOrder.handoverCareNotes || '');
    setOtpInput('');
    setSandboxOtpHint(null);
  }, [activeOrder?.orderId]);

  function replaceOrderInState(updated: OwnerWorkOrder) {
    setWorkspace((prev) => {
      if (!prev) return prev;
      const nextOrders = prev.workOrders.map((w) =>
        w.orderId === updated.orderId ? updated : w
      );
      return {
        ...prev,
        workOrders: nextOrders,
        stats: {
          ...prev.stats,
          proofsUploadedCount: nextOrders.reduce(
            (sum, w) => sum + (w.completionProofs?.length ?? 0),
            0
          ),
          completedCount: nextOrders.filter((w) => w.status === 'Completed').length,
          assignedCount: nextOrders.filter(
            (w) => w.status !== 'Completed' && w.status !== 'Cancelled'
          ).length,
        },
      };
    });
  }

  async function toggleItemChecked(key: string) {
    if (!activeOrder || activeOrder.status === 'Completed') return;
    const current = new Set(activeOrder.checkedItemKeys || []);
    if (current.has(key)) current.delete(key);
    else current.add(key);

    try {
      const res = await gardenerApi<{ order: OwnerWorkOrder }>(
        `/api/gardener/orders/${encodeURIComponent(activeOrder.orderId)}/progress`,
        {
          method: 'PATCH',
          body: JSON.stringify({ checkedItemKeys: Array.from(current) }),
        }
      );
      replaceOrderInState(res.order);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.toastItemFail, 'error');
    }
  }

  async function updateStage(stage: Exclude<GardenerJobStage, 'completed'>) {
    if (!activeOrder || activeOrder.status === 'Completed') return;
    setSaving(true);
    try {
      const res = await gardenerApi<{ order: OwnerWorkOrder }>(
        `/api/gardener/orders/${encodeURIComponent(activeOrder.orderId)}/progress`,
        {
          method: 'PATCH',
          body: JSON.stringify({ stage }),
        }
      );
      replaceOrderInState(res.order);
      showToast(t.toastStage);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.toastItemFail, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function savePorterVanDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrder) return;
    setSaving(true);
    try {
      const res = await gardenerApi<{ order: OwnerWorkOrder }>(
        `/api/gardener/orders/${encodeURIComponent(activeOrder.orderId)}/progress`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            stage: 'picked_up_loaded',
            porterVan: {
              vehicleType: vanType,
              vehicleNumber: vanNumber.trim(),
              driverName: driverName.trim(),
              driverPhone: driverPhone.trim(),
              nurseryPickupLocation: nurseryLocation.trim(),
              loadingNotes: loadingNotes.trim(),
            },
          }),
        }
      );
      replaceOrderInState(res.order);
      showToast(t.toastVanSaved);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.toastItemFail, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function submitSpecialItemRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrder || !reqItem.trim()) return;
    setSaving(true);
    try {
      const res = await gardenerApi<{ order: OwnerWorkOrder }>(
        `/api/gardener/orders/${encodeURIComponent(activeOrder.orderId)}/request-items`,
        {
          method: 'POST',
          body: JSON.stringify({
            item: reqItem.trim(),
            category: reqCategory,
            quantity: Math.max(1, reqQty),
            reason: reqReason.trim(),
            urgency: reqUrgency,
          }),
        }
      );
      replaceOrderInState(res.order);
      setReqItem('');
      setReqQty(2);
      setReqReason('');
      showToast(t.toastReqSent);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.toastItemFail, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendCompletionOtp() {
    if (!activeOrder) return;
    const photoCount = (activeOrder.completionProofs || []).filter(
      (p) => p.mediaType === 'image'
    ).length;
    if (photoCount < MIN_COMPLETION_PHOTOS) {
      showToast(
        `Upload at least ${MIN_COMPLETION_PHOTOS} completion photos first (${photoCount}/${MIN_COMPLETION_PHOTOS} uploaded). Video is optional.`,
        'error'
      );
      setFieldTab('proof');
      return;
    }
    setSendingOtp(true);
    try {
      const res = await gardenerApi<{
        sent: boolean;
        sentAt: string;
        whatsappStatus: string;
        sandboxOtpHint?: string;
      }>(
        `/api/gardener/orders/${encodeURIComponent(activeOrder.orderId)}/completion-otp/send`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      if (res.sandboxOtpHint) {
        setSandboxOtpHint(res.sandboxOtpHint);
      }
      replaceOrderInState({
        ...activeOrder,
        completionOtpSentAt: res.sentAt,
        gardenerProgress: 'awaiting_otp',
      });
      showToast(t.toastOtpSent);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.toastItemFail, 'error');
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleVerifyCompletionOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrder || otpInput.length !== 6) return;
    const photoCount = (activeOrder.completionProofs || []).filter(
      (p) => p.mediaType === 'image'
    ).length;
    if (photoCount < MIN_COMPLETION_PHOTOS) {
      showToast(
        `Upload at least ${MIN_COMPLETION_PHOTOS} completion photos before verifying the OTP (${photoCount}/${MIN_COMPLETION_PHOTOS} uploaded).`,
        'error'
      );
      setFieldTab('proof');
      return;
    }
    setVerifyingOtp(true);
    try {
      const res = await gardenerApi<{
        completed: boolean;
        verifiedAt: string;
        order: OwnerWorkOrder;
      }>(
        `/api/gardener/orders/${encodeURIComponent(activeOrder.orderId)}/completion-otp/verify`,
        {
          method: 'POST',
          body: JSON.stringify({
            otp: otpInput.trim(),
            handoverCareNotes: careNotes.trim(),
          }),
        }
      );
      replaceOrderInState(res.order);
      setOtpInput('');
      setSandboxOtpHint(null);
      showToast(t.toastCompleted);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.toastItemFail, 'error');
    } finally {
      setVerifyingOtp(false);
    }
  }

  function stageLabel(stage: GardenerJobStage): string {
    switch (stage) {
      case 'assigned':
        return t.stageAssigned;
      case 'procurement_requested':
        return t.sentRequests;
      case 'picked_up_loaded':
        return t.stageLoaded;
      case 'in_transit':
        return t.stageTransit;
      case 'at_site':
        return t.stageSite;
      case 'awaiting_otp':
        return t.stageOtp;
      case 'completed':
        return t.stageDone;
    }
  }

  function stageIcon(stage: GardenerJobStage) {
    switch (stage) {
      case 'assigned':
        return ClipboardCheck;
      case 'procurement_requested':
        return PackagePlus;
      case 'picked_up_loaded':
        return PackageCheck;
      case 'in_transit':
        return Truck;
      case 'at_site':
        return MapPin;
      case 'awaiting_otp':
        return KeyRound;
      case 'completed':
        return CheckCircle2;
    }
  }

  const mapsUrl = activeOrder
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(activeOrder.siteAddress)}`
    : '#';

  const currentStage: GardenerJobStage =
    activeOrder?.status === 'Completed'
      ? 'completed'
      : activeOrder?.gardenerProgress || 'assigned';
  const rawStageIdx = STAGE_ORDER.indexOf(
    currentStage === 'procurement_requested' ? 'assigned' : currentStage
  );
  const currentStageIdx = rawStageIdx === -1 ? 0 : rawStageIdx;
  const checkedKeys = activeOrder?.checkedItemKeys || [];
  const totalPickupItems = activeOrder?.items.length || 0;
  const checkedPercent =
    totalPickupItems > 0 ? Math.round((checkedKeys.length / totalPickupItems) * 100) : 0;

  const activeProofs = activeOrder?.completionProofs || [];
  const activePhotoCount = activeProofs.filter((p) => p.mediaType === 'image').length;
  const activePhotosRemaining = Math.max(0, MIN_COMPLETION_PHOTOS - activePhotoCount);
  const activePhotosReady = activePhotoCount >= MIN_COMPLETION_PHOTOS;

  const navItems: Array<{ id: FieldTab; label: string; icon: typeof MapPin; badge?: number }> = [
    { id: 'details', label: t.tabJob, icon: MapPin },
    { id: 'pickup', label: t.tabVan, icon: Truck, badge: checkedKeys.length },
    { id: 'proof', label: t.tabProof, icon: Camera, badge: activePhotoCount },
    { id: 'otp', label: t.tabOtp, icon: KeyRound },
  ];

  return (
    <div lang={language} className="min-h-screen bg-[#F6F4EE] pb-24 text-[#1D241E] lg:pb-10">
      {/* Compact Sticky Header (56px, 3 clean zones) */}
      <header className="sticky top-0 z-30 border-b border-[#E4DFD4] bg-[#FAF8F4]/95 px-4 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3">
          {/* Zone 1: Wordmark */}
          <span className="font-display text-lg font-medium tracking-tight text-[#1B3B2B] whitespace-nowrap shrink-0">
            {t.appName}
          </span>

          {/* Zone 2: Prominent Indian Language Selector */}
          <button
            type="button"
            onClick={() => setLangSheetOpen(true)}
            aria-label={t.chooseLanguage}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#1B3B2B]/20 bg-white px-3 text-sm font-semibold text-[#1B3B2B] hover:bg-[#EDF3EE] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Globe className="h-4 w-4 shrink-0" />
            <span>{activeLangMeta.nativeName}</span>
          </button>

          {/* Zone 3: Compact Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              aria-label={t.refresh}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E4DFD4] bg-white text-[#4A463E] hover:bg-[#EFECE5] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenCustomerStudio}
              aria-label={t.preview}
              title={t.preview}
              className="hidden h-10 w-10 items-center justify-center rounded-xl border border-[#E4DFD4] bg-white text-[#4A463E] hover:bg-[#EFECE5] sm:inline-flex cursor-pointer"
            >
              <ExternalLink className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenAccount}
              aria-label={t.account}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E4DFD4] bg-white text-[#4A463E] hover:bg-[#EFECE5] cursor-pointer"
            >
              <UserCircle2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label={t.signOut}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E9C4B8] bg-[#FDF1EC] text-[#8F3E21] hover:bg-[#F9E4DC] cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-4 sm:px-6 sm:py-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#E4DFD4] bg-white p-14 text-sm font-medium text-[#5C584F]">
            <RefreshCw className="h-6 w-6 animate-spin text-[#1B3B2B]" />
            <span>{t.loading}</span>
          </div>
        ) : error ? (
          <div className="flex items-center gap-3 rounded-2xl border border-[#E9C4B8] bg-[#FDF1EC] p-5 text-sm font-medium text-[#8F3E21]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : workspace ? (
          <>
            {/* Visual KPI Strip (Big numbers + SVG rings/icons + 1-word labels) */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="flex items-center gap-3 rounded-2xl border border-[#E4DFD4] bg-white p-3.5">
                <ProgressRing
                  value={workspace.stats.activeTodayCount}
                  max={Math.max(1, workspace.stats.assignedCount)}
                  size={48}
                  color="#1B3B2B"
                  label={`${workspace.stats.assignedCount}`}
                />
                <div className="min-w-0">
                  <div className="font-mono-tabular text-xl font-bold text-[#1D241E]">
                    {workspace.stats.assignedCount}
                  </div>
                  <div className="truncate text-xs text-[#7A7467]">
                    {t.kpiJobs} · {workspace.stats.activeTodayCount} {t.kpiToday}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-[#E4DFD4] bg-white p-3.5">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#E7F0E9] text-[#1B3B2B]">
                  <Camera className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <div className="font-mono-tabular text-xl font-bold text-[#1B3B2B]">
                    {workspace.stats.proofsUploadedCount}
                  </div>
                  <div className="truncate text-xs text-[#7A7467]">{t.kpiProof}</div>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-[#E4DFD4] bg-white p-3.5">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#E5F2E9] text-[#1B5E3A]">
                  <CheckCircle2 className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <div className="font-mono-tabular text-xl font-bold text-[#1B5E3A]">
                    {workspace.stats.completedCount}
                  </div>
                  <div className="truncate text-xs text-[#7A7467]">{t.kpiDone}</div>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-[#E4DFD4] bg-white p-3.5">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FAEDE6] text-[#C25E3A]">
                  <Wallet className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <div className="font-mono-tabular text-xl font-bold text-[#C25E3A]">
                    {formatINR(workspace.stats.estimatedTotalPayout)}
                  </div>
                  <div className="truncate text-xs text-[#7A7467]">{t.kpiPayout}</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left Column: Photo Job Cards & Upcoming Shifts */}
              <div className="space-y-4 lg:col-span-4">
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="font-display text-base font-medium text-[#1D241E]">
                      {t.myJobs}
                    </h2>
                    <span className="font-mono-tabular text-xs text-[#7A7467]">
                      {workspace.workOrders.length}
                    </span>
                  </div>

                  {workspace.workOrders.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#D6CFC0] bg-white p-8 text-center text-sm text-[#7A7467]">
                      {t.noJobs}
                    </div>
                  ) : (
                    <div className="flex gap-3 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
                      {workspace.workOrders.map((order) => {
                        const selected = order.orderId === activeOrder?.orderId;
                        const isDone = order.status === 'Completed';
                        const ordStage: GardenerJobStage = isDone
                          ? 'completed'
                          : order.gardenerProgress || 'assigned';
                        const ordProgressIdx = STAGE_ORDER.indexOf(
                          ordStage === 'procurement_requested' ? 'assigned' : ordStage
                        );
                        const ordProgress = Math.round(
                          ((Math.max(0, ordProgressIdx) + 1) / STAGE_ORDER.length) * 100
                        );
                        const payout =
                          order.callSheet?.estimatedPayout ?? Math.round(order.totalAmount * 0.12);

                        return (
                          <button
                            key={order.orderId}
                            type="button"
                            onClick={() => setSelectedOrderId(order.orderId)}
                            className={`group w-[264px] shrink-0 overflow-hidden rounded-2xl border text-left transition-all lg:w-full cursor-pointer ${
                              selected
                                ? 'border-[#1B3B2B] bg-white ring-2 ring-[#1B3B2B]/15'
                                : 'border-[#E4DFD4] bg-white hover:border-[#1B3B2B]/40'
                            }`}
                          >
                            <div className="relative aspect-[16/9] bg-[#1D241E]">
                              <img
                                src={
                                  order.afterImageUrl ||
                                  '/images/style_tropical_lush_1796476650431.jpg'
                                }
                                alt={order.optionTitle}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                              <div className="absolute bottom-2.5 left-3 right-3 flex items-end justify-between gap-2 text-white">
                                <span className="truncate text-sm font-semibold">
                                  {order.customerName}
                                </span>
                                <span className="font-mono-tabular text-xs font-bold shrink-0">
                                  {formatINR(payout)}
                                </span>
                              </div>
                              <span
                                className={`absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold backdrop-blur-sm ${
                                  isDone
                                    ? 'bg-[#1B5E3A]/90 text-white'
                                    : 'bg-black/65 text-white'
                                }`}
                              >
                                {isDone && <Check className="h-3 w-3" />}
                                {stageLabel(ordStage)}
                              </span>
                            </div>

                            <div className="space-y-2 p-3">
                              <div className="flex items-center justify-between gap-2 text-xs text-[#5C584F]">
                                <span className="font-mono-tabular font-semibold text-[#1B3B2B]">
                                  {order.orderId}
                                </span>
                                <span className="truncate">
                                  {formatShortDate(order.deadlineDate)} · {order.preferredSlot}
                                </span>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-[#EFECE4]">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    isDone ? 'bg-[#1B5E3A]' : 'bg-[#1B3B2B]'
                                  }`}
                                  style={{ width: `${ordProgress}%` }}
                                />
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Horizontal Visual Shift Scroller */}
                {workspace.availability.length > 0 && (
                  <section className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#1D241E]">
                      <CalendarDays className="h-4 w-4 text-[#1B3B2B]" />
                      {t.shifts}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {workspace.availability.slice(0, 6).map((a) => {
                        const statusText =
                          a.status === 'available'
                            ? t.shiftAvailable
                            : a.status === 'booked'
                              ? t.shiftBooked
                              : t.shiftOff;
                        return (
                          <div
                            key={a.id}
                            className={`rounded-xl p-2.5 text-center ${
                              a.status === 'available'
                                ? 'bg-[#EDF5EF] text-[#1B5E3A]'
                                : a.status === 'booked'
                                  ? 'bg-[#FAEDE6] text-[#A04A2A]'
                                  : 'bg-[#F2EFE8] text-[#7A7467]'
                            }`}
                          >
                            <div className="font-mono-tabular text-xs font-bold text-[#1D241E]">
                              {formatShortDate(a.date)}
                            </div>
                            <div className="mt-0.5 text-[11px] font-semibold">{statusText}</div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>

              {/* Right Column: Visual Active Job Execution */}
              <div className="space-y-4 lg:col-span-8">
                {!activeOrder ? (
                  <div className="rounded-2xl border border-[#E4DFD4] bg-white p-12 text-center text-sm text-[#7A7467]">
                    {t.selectJob}
                  </div>
                ) : (
                  <>
                    {/* Visual Step Timeline + Desktop Icon Tabs */}
                    <section className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-4">
                      {/* Icon Journey Stepper */}
                      <div className="grid grid-cols-6 gap-1">
                        {STAGE_ORDER.map((st, idx) => {
                          const Icon = stageIcon(st);
                          const reached = idx <= currentStageIdx;
                          const isCurrent = idx === currentStageIdx;
                          return (
                            <div key={st} className="flex flex-col items-center gap-1.5 text-center">
                              <div className="relative flex w-full items-center justify-center">
                                {idx > 0 && (
                                  <div
                                    className={`absolute left-0 right-1/2 h-0.5 ${
                                      reached ? 'bg-[#1B3B2B]' : 'bg-[#E4DFD4]'
                                    }`}
                                  />
                                )}
                                {idx < STAGE_ORDER.length - 1 && (
                                  <div
                                    className={`absolute left-1/2 right-0 h-0.5 ${
                                      idx < currentStageIdx ? 'bg-[#1B3B2B]' : 'bg-[#E4DFD4]'
                                    }`}
                                  />
                                )}
                                <span
                                  className={`relative z-10 inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border-2 transition-colors ${
                                    isCurrent
                                      ? 'border-[#C25E3A] bg-[#C25E3A] text-white'
                                      : reached
                                        ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                                        : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#8C8678]'
                                  }`}
                                >
                                  <Icon className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                                </span>
                              </div>
                              <span
                                className={`text-[10px] sm:text-[11px] font-semibold leading-tight ${
                                  reached ? 'text-[#1D241E]' : 'text-[#8C8678]'
                                }`}
                              >
                                {stageLabel(st)}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Segmented Tab Bar */}
                      <div className="hidden grid-cols-4 gap-2 border-t border-[#F0ECE4] pt-3 lg:grid">
                        {navItems.map((item) => {
                          const Icon = item.icon;
                          const active = fieldTab === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setFieldTab(item.id)}
                              className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                active
                                  ? 'bg-[#1B3B2B] text-white'
                                  : 'bg-[#FAF8F4] text-[#3C3933] hover:bg-[#EFECE5]'
                              }`}
                            >
                              <Icon className="h-4 w-4 shrink-0" />
                              <span>{item.label}</span>
                              {item.badge !== undefined && item.badge > 0 && (
                                <span
                                  className={`font-mono-tabular rounded-md px-1.5 py-0.5 text-[11px] ${
                                    active ? 'bg-white/20 text-white' : 'bg-[#E4DFD4] text-[#1D241E]'
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* TAB 1: SITE — Interactive Before/After + Big Action Buttons */}
                    {fieldTab === 'details' && (
                      <section className="space-y-4">
                        <BeforeAfterSlider
                          beforeUrl={
                            activeOrder.beforeImageUrl ||
                            '/images/sample_balcony_before_1796476649148.jpg'
                          }
                          afterUrl={
                            activeOrder.afterImageUrl ||
                            '/images/style_tropical_lush_1796476650431.jpg'
                          }
                          beforeLabel={t.before}
                          afterLabel={t.after}
                          compareLabel={t.compare}
                        />

                        {/* Location & 3 Big Contact Tiles */}
                        <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <h3 className="text-base font-semibold text-[#1D241E] truncate">
                                {activeOrder.customerName}
                              </h3>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5C584F]">
                                <span className="font-mono-tabular font-semibold text-[#1B3B2B]">
                                  {formatShortDate(activeOrder.deadlineDate)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{activeOrder.preferredSlot}</span>
                              </div>
                              <p className="flex items-start gap-1.5 pt-1 text-sm text-[#3C3933]">
                                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#C25E3A]" />
                                <span>{activeOrder.siteAddress}</span>
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2.5">
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-[#1B3B2B] p-2 text-white hover:bg-[#152F22]"
                            >
                              <Navigation className="h-5 w-5" />
                              <span className="text-xs font-semibold whitespace-nowrap">{t.maps}</span>
                            </a>
                            <a
                              href={`tel:${activeOrder.customerPhone}`}
                              className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#DCD6C8] bg-[#FAF8F4] p-2 text-[#1D241E] hover:bg-[#EFECE5]"
                            >
                              <Phone className="h-5 w-5 text-[#1B3B2B]" />
                              <span className="text-xs font-semibold whitespace-nowrap">{t.call}</span>
                            </a>
                            <button
                              type="button"
                              onClick={onOpenWhatsApp}
                              className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl bg-[#E7F4EC] p-2 text-[#155C34] hover:bg-[#D7ECDF] cursor-pointer"
                            >
                              <MessageCircle className="h-5 w-5" />
                              <span className="text-xs font-semibold whitespace-nowrap">
                                {t.whatsapp}
                              </span>
                            </button>
                          </div>
                        </div>

                        {/* Notes + Quick Visual Checklist */}
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <div className="rounded-2xl border border-[#E8D4B8] bg-[#FDF7EE] p-4 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6C4718]">
                                {t.customerNotes}
                                {translating && language !== 'en' && (
                                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#9A5B13]" />
                                )}
                              </span>
                              <div className="flex items-center gap-2">
                                {language !== 'en' && (
                                  <button
                                    type="button"
                                    onClick={() => setShowOriginal((v) => !v)}
                                    className="rounded-lg border border-[#DEC7A6] bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-[#6C4718] hover:bg-white cursor-pointer"
                                  >
                                    {showOriginal ? activeLangMeta.nativeName : 'EN'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setFieldTab('pickup')}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#8F3E21] hover:underline cursor-pointer"
                                >
                                  <PackagePlus className="h-3.5 w-3.5" />
                                  {t.requestExtra}
                                </button>
                              </div>
                            </div>
                            <p className="text-sm text-[#523714]">
                              {activeOrder.specialNotes ? tr(activeOrder.specialNotes) : t.noNotes}
                            </p>
                            {activeOrder.callSheet?.supervisorNotes && (
                              <p className="border-t border-[#E8D4B8] pt-2 text-xs text-[#6C4718]">
                                <strong>{t.ownerNote}:</strong> {tr(activeOrder.callSheet.supervisorNotes)}
                              </p>
                            )}
                          </div>

                          <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-sm font-semibold text-[#1D241E]">
                                <ClipboardCheck className="h-4 w-4 text-[#1B3B2B]" />
                                {t.checklist}
                                {translating && language !== 'en' && (
                                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#1B3B2B]" />
                                )}
                              </div>
                              {language !== 'en' && (
                                <button
                                  type="button"
                                  onClick={() => setShowOriginal((v) => !v)}
                                  className="rounded-lg border border-[#DCD6C8] bg-[#FAF8F4] px-2 py-0.5 text-[11px] font-semibold text-[#4A463E] hover:bg-[#EFECE5] cursor-pointer"
                                >
                                  {showOriginal ? activeLangMeta.nativeName : 'EN'}
                                </button>
                              )}
                            </div>
                            <ul className="space-y-2 text-xs text-[#3C3933]">
                              {(activeOrder.callSheet?.checklist || [
                                'Inspect roots & foliage before loading',
                                'Confirm gate / lift access',
                                'Upload photo/video & take OTP',
                              ]).map((line, i) => (
                                <li key={i} className="flex items-center gap-2.5">
                                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EDF5EF] text-[#1B5E3A]">
                                    <Check className="h-3.5 w-3.5" />
                                  </span>
                                  <span>{tr(line)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </section>
                    )}

                    {/* TAB 2: VAN — Visual Status, Tap Item Cards, Van Picker & Extra Items */}
                    {fieldTab === 'pickup' && (
                      <section className="space-y-4">
                        {/* 3 Big Status Tiles */}
                        {activeOrder.status !== 'Completed' && (
                          <div className="grid grid-cols-3 gap-2.5">
                            {(
                              [
                                { id: 'picked_up_loaded' as const, label: t.stageLoaded, Icon: PackageCheck },
                                { id: 'in_transit' as const, label: t.stageTransit, Icon: Truck },
                                { id: 'at_site' as const, label: t.stageSite, Icon: MapPin },
                              ]
                            ).map(({ id, label, Icon }) => {
                              const active = currentStage === id;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void updateStage(id)}
                                  className={`flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border p-2 transition-all cursor-pointer ${
                                    active
                                      ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                                      : 'border-[#E4DFD4] bg-white text-[#3C3933] hover:bg-[#F3F6F4]'
                                  }`}
                                >
                                  <Icon className="h-5 w-5" />
                                  <span className="text-xs font-semibold whitespace-nowrap">{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Visual Item Pickup Checklist Cards */}
                        <div className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <ProgressRing
                                value={checkedKeys.length}
                                max={Math.max(1, totalPickupItems)}
                                size={48}
                                color="#1B3B2B"
                                label={`${checkedPercent}%`}
                              />
                              <div>
                                <h3 className="text-base font-semibold text-[#1D241E]">
                                  {t.itemsLoaded}
                                </h3>
                                <div className="font-mono-tabular text-xs text-[#7A7467]">
                                  {checkedKeys.length} / {totalPickupItems} · {t.tapToTick}
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {activeOrder.items.map((item, idx) => {
                              const key = `${item.item}-${idx}`;
                              const checked = checkedKeys.includes(key);
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  disabled={activeOrder.status === 'Completed'}
                                  onClick={() => void toggleItemChecked(key)}
                                  className={`flex min-h-[68px] items-center gap-3 rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                                    checked
                                      ? 'border-[#1B5E3A] bg-[#EDF5EF]'
                                      : 'border-[#E4DFD4] bg-[#FAF8F4] hover:border-[#1B3B2B]/40'
                                  }`}
                                >
                                  <CategoryGlyph category={item.category} />
                                  <div className="min-w-0 flex-1">
                                    <div
                                      className={`truncate text-sm font-semibold ${
                                        checked ? 'line-through text-[#4F6E59]' : 'text-[#1D241E]'
                                      }`}
                                    >
                                      {tr(item.item)}
                                    </div>
                                    <div className="font-mono-tabular text-xs font-bold text-[#1B3B2B]">
                                      ×{item.quantity}
                                    </div>
                                  </div>
                                  <span
                                    className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                                      checked
                                        ? 'border-[#1B5E3A] bg-[#1B5E3A] text-white'
                                        : 'border-[#CFC8BA] bg-white text-transparent'
                                    }`}
                                  >
                                    <Check className="h-5 w-5" />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Porter Van Visual Picker & Form */}
                        <form
                          onSubmit={(e) => void savePorterVanDetails(e)}
                          className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-4"
                        >
                          <div className="flex items-center gap-2.5 text-base font-semibold text-[#1D241E]">
                            <Truck className="h-5 w-5 text-[#C25E3A]" />
                            {t.porterVan}
                          </div>

                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {VAN_TYPES.map((vt) => {
                              const active = vanType === vt;
                              const Icon = vt === 'SUV / Van' ? CarFront : Truck;
                              return (
                                <button
                                  key={vt}
                                  type="button"
                                  disabled={activeOrder.status === 'Completed'}
                                  onClick={() => setVanType(vt)}
                                  className={`flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl border p-2 text-xs font-semibold cursor-pointer ${
                                    active
                                      ? 'border-[#C25E3A] bg-[#FAEDE6] text-[#9E3E1F]'
                                      : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#4A463E]'
                                  }`}
                                >
                                  <Icon className="h-5 w-5" />
                                  <span className="truncate">{t.vanTypes[vt]}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <input
                              value={vanNumber}
                              disabled={activeOrder.status === 'Completed'}
                              onChange={(e) => setVanNumber(e.target.value.toUpperCase())}
                              placeholder={`${t.vehicleNumber} (KA-01-AB-4821)`}
                              className="min-h-[46px] rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 font-mono-tabular text-sm uppercase"
                            />
                            <input
                              value={driverName}
                              disabled={activeOrder.status === 'Completed'}
                              onChange={(e) => setDriverName(e.target.value)}
                              placeholder={t.driverName}
                              className="min-h-[46px] rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 text-sm"
                            />
                            <input
                              value={driverPhone}
                              disabled={activeOrder.status === 'Completed'}
                              onChange={(e) => setDriverPhone(e.target.value)}
                              placeholder={t.driverPhone}
                              inputMode="tel"
                              className="min-h-[46px] rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 font-mono-tabular text-sm"
                            />
                            <input
                              value={nurseryLocation}
                              disabled={activeOrder.status === 'Completed'}
                              onChange={(e) => setNurseryLocation(e.target.value)}
                              placeholder={t.nursery}
                              className="min-h-[46px] rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 text-sm"
                            />
                          </div>

                          <input
                            value={loadingNotes}
                            disabled={activeOrder.status === 'Completed'}
                            onChange={(e) => setLoadingNotes(e.target.value)}
                            placeholder={t.vanNotes}
                            className="min-h-[46px] w-full rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 text-sm"
                          />

                          {activeOrder.status !== 'Completed' && (
                            <button
                              type="submit"
                              disabled={saving}
                              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1B3B2B] text-sm font-semibold text-white hover:bg-[#152F22] disabled:opacity-60 cursor-pointer"
                            >
                              <PackageCheck className="h-5 w-5" />
                              {t.saveLoaded}
                            </button>
                          )}
                        </form>

                        {/* Extra Items Visual Procurement Request */}
                        <form
                          onSubmit={(e) => void submitSpecialItemRequest(e)}
                          className="rounded-2xl border border-[#E4DFD4] bg-white p-4 space-y-4"
                        >
                          <div className="flex items-center gap-2.5 text-base font-semibold text-[#1D241E]">
                            <PackagePlus className="h-5 w-5 text-[#1B3B2B]" />
                            {t.requestExtra}
                          </div>

                          {/* Visual Category Icon Tiles */}
                          <div className="grid grid-cols-4 gap-2">
                            {ITEM_CATEGORIES.map((cat) => {
                              const active = reqCategory === cat;
                              return (
                                <button
                                  key={cat}
                                  type="button"
                                  disabled={activeOrder.status === 'Completed'}
                                  onClick={() => setReqCategory(cat)}
                                  className={`flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-2xl border p-2 text-center transition-colors cursor-pointer ${
                                    active
                                      ? 'border-[#1B3B2B] bg-[#EDF5EF] text-[#1B3B2B]'
                                      : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#5C584F]'
                                  }`}
                                >
                                  <CategoryGlyph category={cat} size="sm" />
                                  <span className="text-[11px] font-semibold leading-tight truncate w-full">
                                    {t.categories[cat]}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {/* One-tap quick item chips */}
                          <div className="flex flex-wrap gap-2">
                            {t.quickItems.map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                disabled={activeOrder.status === 'Completed'}
                                onClick={() => setReqItem(chip)}
                                className="min-h-[38px] rounded-xl border border-[#DCD6C8] bg-[#FAF8F4] px-3 text-xs font-semibold text-[#1D241E] hover:bg-[#EFECE5] cursor-pointer"
                              >
                                + {chip}
                              </button>
                            ))}
                          </div>

                          <div className="flex flex-col gap-2.5 sm:flex-row">
                            <input
                              required
                              value={reqItem}
                              disabled={activeOrder.status === 'Completed'}
                              onChange={(e) => setReqItem(e.target.value)}
                              placeholder={t.itemName}
                              className="min-h-[46px] flex-1 rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 text-sm"
                            />
                            {/* Touch Quantity Stepper */}
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-1">
                              <button
                                type="button"
                                disabled={activeOrder.status === 'Completed'}
                                onClick={() => setReqQty((q) => Math.max(1, q - 1))}
                                aria-label="Decrease"
                                className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-white text-[#1D241E] border border-[#E4DFD4] cursor-pointer"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <span className="min-w-[36px] text-center font-mono-tabular text-base font-bold">
                                {reqQty}
                              </span>
                              <button
                                type="button"
                                disabled={activeOrder.status === 'Completed'}
                                onClick={() => setReqQty((q) => Math.min(200, q + 1))}
                                aria-label="Increase"
                                className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-white text-[#1D241E] border border-[#E4DFD4] cursor-pointer"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={activeOrder.status === 'Completed'}
                              onClick={() => setReqUrgency('urgent')}
                              className={`min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer ${
                                reqUrgency === 'urgent'
                                  ? 'border-[#C25E3A] bg-[#FAEDE6] text-[#9E3E1F]'
                                  : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#5C584F]'
                              }`}
                            >
                              {t.urgent}
                            </button>
                            <button
                              type="button"
                              disabled={activeOrder.status === 'Completed'}
                              onClick={() => setReqUrgency('normal')}
                              className={`min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer ${
                                reqUrgency === 'normal'
                                  ? 'border-[#1B3B2B] bg-[#EDF5EF] text-[#1B3B2B]'
                                  : 'border-[#E4DFD4] bg-[#FAF8F4] text-[#5C584F]'
                              }`}
                            >
                              {t.normal}
                            </button>
                          </div>

                          <input
                            value={reqReason}
                            disabled={activeOrder.status === 'Completed'}
                            onChange={(e) => setReqReason(e.target.value)}
                            placeholder={t.reasonOptional}
                            className="min-h-[46px] w-full rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 text-sm"
                          />

                          {activeOrder.status !== 'Completed' && (
                            <button
                              type="submit"
                              disabled={saving || !reqItem.trim()}
                              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#1B3B2B] bg-white text-sm font-semibold text-[#1B3B2B] hover:bg-[#EDF5EF] disabled:opacity-50 cursor-pointer"
                            >
                              <PackagePlus className="h-5 w-5" />
                              {t.sendRequest}
                            </button>
                          )}

                          {(activeOrder.specialItemRequests?.length ?? 0) > 0 && (
                            <div className="space-y-2 border-t border-[#EFECE5] pt-3">
                              <div className="text-xs font-semibold text-[#7A7467]">
                                {t.sentRequests}
                              </div>
                              {activeOrder.specialItemRequests!.map((r) => (
                                <div
                                  key={r.id}
                                  className="flex items-center gap-3 rounded-xl bg-[#FAF8F4] p-2.5"
                                >
                                  <CategoryGlyph category={r.category} size="sm" />
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-sm font-semibold text-[#1D241E]">
                                      {r.quantity}× {tr(r.item)}
                                    </div>
                                    {r.reason && (
                                      <div className="truncate text-xs text-[#7A7467]">{tr(r.reason)}</div>
                                    )}
                                  </div>
                                  <span
                                    className={`text-xs font-semibold capitalize shrink-0 ${
                                      r.urgency === 'urgent' ? 'text-[#9E3E1F]' : 'text-[#5C584F]'
                                    }`}
                                  >
                                    {r.status}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </form>
                      </section>
                    )}

                    {/* TAB 3: CAMERA — Visual Proof Capture & Gallery */}
                    {fieldTab === 'proof' && (
                      <GardenerMediaCapture
                        orderId={activeOrder.orderId}
                        proofs={activeOrder.completionProofs || []}
                        locked={activeOrder.status === 'Completed'}
                        copy={t}
                        onProofUploaded={(proof) => {
                          const nextProofs = [proof, ...(activeOrder.completionProofs || [])];
                          const nextPhotos = nextProofs.filter((p) => p.mediaType === 'image').length;
                          replaceOrderInState({
                            ...activeOrder,
                            completionProofs: nextProofs,
                            gardenerProgress:
                              nextPhotos >= MIN_COMPLETION_PHOTOS ? 'awaiting_otp' : 'at_site',
                          });
                          showToast(t.toastProofAdded);
                        }}
                        onProofRemoved={(proofId) => {
                          const nextProofs = (activeOrder.completionProofs || []).filter(
                            (p) => p.id !== proofId
                          );
                          const nextPhotos = nextProofs.filter((p) => p.mediaType === 'image').length;
                          replaceOrderInState({
                            ...activeOrder,
                            completionProofs: nextProofs,
                            gardenerProgress:
                              nextPhotos < MIN_COMPLETION_PHOTOS &&
                              activeOrder.gardenerProgress === 'awaiting_otp'
                                ? 'at_site'
                                : activeOrder.gardenerProgress,
                          });
                          showToast(t.toastProofRemoved);
                        }}
                        onProceedToOtp={() => setFieldTab('otp')}
                        onError={(msg) => showToast(msg, 'error')}
                      />
                    )}

                    {/* TAB 4: OTP — Visual 6-Box Customer Completion Gate */}
                    {fieldTab === 'otp' && (
                      <section className="rounded-2xl border border-[#E4DFD4] bg-white p-5 space-y-5">
                        {activeOrder.status === 'Completed' ? (
                          <div className="flex flex-col items-center gap-3 rounded-2xl bg-[#EDF5EF] px-6 py-10 text-center">
                            <span className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#1B5E3A] text-white">
                              <CheckCircle2 className="h-9 w-9" />
                            </span>
                            <h3 className="font-display text-2xl font-medium text-[#153C27]">
                              {t.completedTitle}
                            </h3>
                            <div className="font-mono-tabular text-xs text-[#2C553E]">
                              {t.verifiedAt} ·{' '}
                              {activeOrder.completionOtpVerifiedAt
                                ? new Date(activeOrder.completionOtpVerifiedAt).toLocaleString()
                                : 'OK'}
                            </div>
                            {activeOrder.handoverCareNotes && (
                              <p className="mt-1 max-w-md rounded-xl bg-white/90 px-4 py-2.5 text-sm text-[#1D241E]">
                                {tr(activeOrder.handoverCareNotes)}
                              </p>
                            )}
                          </div>
                        ) : (
                          <>
                            {/* 2-Step Completion Progress Strip */}
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => setFieldTab('proof')}
                                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left font-medium cursor-pointer ${
                                  activePhotosReady
                                    ? 'border-[#C6DBC9] bg-[#F2F7F3] text-[#1B5E3A]'
                                    : 'border-[#E6C2B2] bg-[#FDF6F2] text-[#8F3E21]'
                                }`}
                              >
                                {activePhotosReady ? (
                                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                                ) : (
                                  <Camera className="h-4 w-4 shrink-0" />
                                )}
                                <span className="min-w-0 truncate">
                                  1. Photos ({activePhotoCount}/{MIN_COMPLETION_PHOTOS})
                                </span>
                              </button>
                              <div
                                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 font-medium ${
                                  activePhotosReady
                                    ? 'border-[#1B3B2B]/30 bg-[#FAF8F4] text-[#1B3B2B]'
                                    : 'border-[#E4DFD4] bg-[#F5F3EE] text-[#8C8678]'
                                }`}
                              >
                                <KeyRound className="h-4 w-4 shrink-0" />
                                <span className="truncate">2. Customer OTP</span>
                              </div>
                            </div>

                            {/* Minimal visual lock banner */}
                            <div className="flex items-center gap-3 rounded-2xl bg-[#FDF7EE] p-3.5 text-[#6C4718]">
                              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F6E4C5] text-[#9A5B13]">
                                <Lock className="h-5 w-5" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold">{t.otpRequiredTitle}</div>
                                <div className="font-mono-tabular text-xs text-[#8C642C]">
                                  {activeOrder.customerName} · {activeOrder.customerPhone}
                                </div>
                              </div>
                            </div>

                            {/* Gate banner requiring at least 3 photos (video optional) before OTP */}
                            {!activePhotosReady && (
                              <button
                                type="button"
                                onClick={() => setFieldTab('proof')}
                                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-dashed border-[#C25E3A] bg-[#FDF6F2] px-4 py-2.5 text-left text-sm font-semibold text-[#8F3E21] cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-2">
                                  <Camera className="h-5 w-5 shrink-0" />
                                  <span>
                                    Upload {activePhotosRemaining} more photo
                                    {activePhotosRemaining === 1 ? '' : 's'} to unlock OTP ({activePhotoCount}/
                                    {MIN_COMPLETION_PHOTOS} · video optional)
                                  </span>
                                </span>
                                <span className="shrink-0">→ {t.goProof}</span>
                              </button>
                            )}

                            {/* Step 1: Send OTP Button (disabled until 3+ photos uploaded) */}
                            <button
                              type="button"
                              disabled={sendingOtp || !activePhotosReady}
                              onClick={() => void handleSendCompletionOtp()}
                              className="flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#1B3B2B] text-base font-semibold text-white hover:bg-[#152F22] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <MessageCircle className="h-5 w-5" />
                              {sendingOtp
                                ? t.sendingOtp
                                : activeOrder.completionOtpSentAt
                                  ? t.resendOtp
                                  : t.sendOtp}
                            </button>

                            {sandboxOtpHint && activePhotosReady && (
                              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#C6DBC9] bg-[#F2F7F3] px-4 py-3 text-[#1B5E3A]">
                                <span className="inline-flex items-center gap-2 text-xs font-semibold">
                                  <ShieldCheck className="h-4 w-4 shrink-0" />
                                  {t.testOtp} ({workspace.deployment.toUpperCase()})
                                </span>
                                <span className="font-mono-tabular text-xl font-bold tracking-[0.2em]">
                                  {sandboxOtpHint}
                                </span>
                              </div>
                            )}

                            {/* Step 2: 6 Big OTP Digit Boxes (disabled until 3+ photos uploaded) */}
                            <form
                              onSubmit={(e) => void handleVerifyCompletionOtp(e)}
                              className="space-y-4 border-t border-[#F0ECE4] pt-4"
                            >
                              <div className="flex items-center gap-2 text-sm font-semibold text-[#1D241E]">
                                <KeyRound className="h-4 w-4 text-[#C25E3A]" />
                                {t.otpStep2}
                              </div>

                              <VisualOtpBoxes
                                value={otpInput}
                                onChange={setOtpInput}
                                disabled={verifyingOtp || !activePhotosReady}
                              />

                              <input
                                type="text"
                                value={careNotes}
                                onChange={(e) => setCareNotes(e.target.value)}
                                disabled={!activePhotosReady}
                                placeholder={`${t.careNoteLabel}: ${t.careNotePlaceholder}`}
                                className="min-h-[46px] w-full rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-3.5 text-sm disabled:opacity-50"
                              />

                              <button
                                type="submit"
                                disabled={verifyingOtp || !activePhotosReady || otpInput.length !== 6}
                                className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C25E3A] text-base font-semibold text-white hover:bg-[#AA502F] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <CheckCircle2 className="h-5 w-5" />
                                {verifyingOtp ? t.verifying : t.verifyComplete}
                              </button>
                            </form>
                          </>
                        )}
                      </section>
                    )}
                  </>
                )}
              </div>
            </div>
          </>
        ) : null}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (64px) */}
      <nav
        aria-label="Field navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-4 border-t border-[#E4DFD4] bg-[#FAF8F4]/95 backdrop-blur-md lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = fieldTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setFieldTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                active ? 'text-[#1B3B2B]' : 'text-[#7A7467]'
              }`}
            >
              <span
                className={`inline-flex h-8 w-12 items-center justify-center rounded-xl transition-colors ${
                  active ? 'bg-[#E5EFE7]' : 'bg-transparent'
                }`}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span className="text-[11px] font-semibold leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Indian Language Picker Bottom Sheet / Modal */}
      <LanguagePickerSheet
        open={langSheetOpen}
        current={language}
        copy={t}
        onSelect={handleSelectLanguage}
        onClose={() => setLangSheetOpen(false)}
      />

      {toast && (
        <div
          className={`fixed bottom-20 right-4 z-[60] rounded-2xl border px-4 py-3 text-sm font-semibold shadow-lg lg:bottom-5 lg:right-5 ${
            toast.tone === 'error'
              ? 'border-[#E9C4B8] bg-[#FDF1EC] text-[#8F3E21]'
              : 'border-[#CFE0D4] bg-[#1B3B2B] text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
