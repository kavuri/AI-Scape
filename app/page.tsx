'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bookmark,
  Camera,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  ImagePlus,
  Leaf,
  Loader2,
  LogOut,
  MapPin,
  MessageCircle,
  Mic,
  PanelRight,
  RotateCcw,
  Settings2,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import { CostBreakdownTable } from '@/components/CostBreakdownTable';
import { LandscapeOptionsGallery } from '@/components/LandscapeOptionsGallery';
import { FinalizeOrderModal } from '@/components/FinalizeOrderModal';
import { CameraCaptureModal } from '@/components/CameraCaptureModal';
import { PhoneLoginModal } from '@/components/PhoneLoginModal';
import { AccountDrawerModal } from '@/components/AccountDrawerModal';
import { CustomerEmailNudge } from '@/components/CustomerEmailNudge';
import { WhatsAppHubModal } from '@/components/WhatsAppHubModal';
import { DesignPassModal } from '@/components/DesignPassModal';
import { CustomerFeedbackModal } from '@/components/CustomerFeedbackModal';
import OwnerConsole from '@/components/OwnerConsole';
import GardenerConsole from '@/components/GardenerConsole';
import TechConsole from '@/components/TechConsole';
import {
  CUSTOMER_GUIDED_EXAMPLES,
  CUSTOMER_KEYWORDS,
  PRICING_POLICY,
} from '@/lib/pricingPolicy';
import {
  StudioWorkspacePanel,
  type SampleSpaceOption,
  type StudioPanelTab,
} from '@/components/StudioWorkspacePanel';
import {
  buildEnvironmentPromptSummary,
  DEFAULT_ENVIRONMENT_CONDITIONS,
  EnvironmentConditionsStrip,
  type AutoFilledEnvField,
} from '@/components/EnvironmentPlantMatcher';
import {
  formatSpaceDimensionsCompact,
  sanitizeSpaceDimensions,
} from '@/lib/spaceSizing';
import { SAMPLE_SPACES } from '@/lib/sampleSpaces';
import {
  deleteGenerationDraftFromDb,
  deleteSavedDesignFromDb,
  deleteSelectedDesignFromDb,
  deleteUploadedPhotoFromDb,
  getAccountProfileFromDb,
  initVisitorSession,
  loadVisitorWorkspaceData,
  saveAccountProfileToDb,
  saveDesignGenerationToDb,
  saveGeneratedViewsToDb,
  saveSavedDesignToDb,
  saveUploadedPhotoToDb,
  saveWhatsAppMessageToDb,
  saveWorkOrderToDb,
  syncVisitorSiteContext,
  updateDesignGenerationOptionsInDb,
  updateGeneratedViewInDb,
  updateGenerationStatusInDb,
  upsertSelectedDesignToDb,
} from '@/lib/visitorStore';
import type {
  AuthenticatedUser,
  AuthStateResponse,
  BeforeAfterArtifact,
  ChatArtifact,
  ChatMessage,
  CustomerDesignPassView,
  DeploymentStage,
  DesignPlanArtifact,
  DevTestAccountPreview,
  DispatchedWorkOrder,
  EnvironmentConditions,
  LandscapeOptionItem,
  LandscapeOptionsArtifact,
  PersistedGeneratedView,
  PersistedGenerationRecord,
  PersistedSelectedDesign,
  PersistedUploadedPhoto,
  PublicMarketingOffer,
  WeatherEnvironmentSnapshot,
  SavedDesignSnapshot,
  SpaceDimensions,
  ToolExecutionTrace,
  WhatsAppMessageRecord,
} from '@/lib/types';

const SAVED_DESIGNS_KEY = 'ai-scape-saved-designs-v1';
const WORK_ORDERS_KEY = 'ai-scape-work-orders-v1';
const SPACE_DIMENSIONS_KEY = 'ai-scape-space-dimensions-v1';

function parseDataUrl(dataUrl: string): { base64: string; mimeType: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { base64: dataUrl, mimeType: 'image/jpeg' };
  }
  return { mimeType: match[1], base64: match[2] };
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not encode recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

async function urlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Could not load sample photograph.');
  }
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to encode sample photograph.'));
    reader.readAsDataURL(blob);
  });
}

function hashStringFnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function buildSavedDesignFingerprint(params: {
  title: string;
  city?: string;
  designPlanId?: string;
  afterImageUrl?: string;
  beforeImageUrl?: string;
  editInstructions?: string;
}): string {
  const normTitle = params.title.trim().toLowerCase();
  const normCity = (params.city || '').trim().toLowerCase();
  const planKey = (params.designPlanId || '').trim().toLowerCase();
  const mediaTail = (
    params.afterImageUrl ||
    params.beforeImageUrl ||
    params.editInstructions ||
    ''
  )
    .trim()
    .slice(-120);
  return `${normTitle}|${normCity}|${planKey}|${mediaTail}`;
}

function computeDeterministicSavedId(fingerprint: string): string {
  return `snap-${hashStringFnv1a(fingerprint)}-${hashStringFnv1a(
    fingerprint.split('').reverse().join('')
  )}`;
}

function getSnapshotFingerprint(snapshot: SavedDesignSnapshot): string {
  return buildSavedDesignFingerprint({
    title: snapshot.title,
    city: snapshot.city,
    designPlanId: snapshot.designPlan?.id,
    afterImageUrl:
      snapshot.beforeAfter?.afterImageUrl ||
      snapshot.selectedOption?.afterImageUrl,
    beforeImageUrl:
      snapshot.beforeAfter?.beforeImageUrl ||
      snapshot.selectedOption?.beforeImageUrl,
    editInstructions:
      snapshot.beforeAfter?.editInstructions ||
      snapshot.selectedOption?.visualEditPrompt,
  });
}

function deduplicateSavedSnapshots(
  items: SavedDesignSnapshot[]
): SavedDesignSnapshot[] {
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();
  const unique: SavedDesignSnapshot[] = [];

  for (const item of items) {
    const fp = getSnapshotFingerprint(item);
    if (seenIds.has(item.id) || seenFingerprints.has(fp)) {
      continue;
    }
    seenIds.add(item.id);
    seenFingerprints.add(fp);
    unique.push(item);
  }
  return unique;
}

export default function AiScapePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [loadingStage, setLoadingStage] = useState('Thinking through your space...');

  // Active site context
  const [activeImageDataUrl, setActiveImageDataUrl] = useState<string | null>(null);
  const [extraSpacePhotos, setExtraSpacePhotos] = useState<string[]>([]);
  const [pendingUploadDataUrl, setPendingUploadDataUrl] = useState<string | null>(null);
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [activeImageSource, setActiveImageSource] = useState<
    'upload' | 'camera' | 'sample' | null
  >(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [centerDragOver, setCenterDragOver] = useState(false);
  const [activeCity, setActiveCity] = useState('Bengaluru, India');
  const [activeCoordinates, setActiveCoordinates] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [activeLightCondition, setActiveLightCondition] = useState('medium indirect light');
  const [environmentConditions, setEnvironmentConditions] = useState<EnvironmentConditions>(
    DEFAULT_ENVIRONMENT_CONDITIONS
  );
  const [spaceDimensions, setSpaceDimensions] = useState<SpaceDimensions | null>(null);
  const [weatherSnapshot, setWeatherSnapshot] =
    useState<WeatherEnvironmentSnapshot | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [autoFilledEnvFields, setAutoFilledEnvFields] = useState<
    AutoFilledEnvField[]
  >([]);
  const [locatingGps, setLocatingGps] = useState(false);

  const weatherAbortRef = useRef<AbortController | null>(null);

  const applyWeatherForLocation = useCallback(
    async (
      cityLabel: string,
      coords?: { lat: number; lng: number } | null
    ) => {
      const trimmedCity = cityLabel.trim();
      if (!coords && trimmedCity.length < 2) return;

      weatherAbortRef.current?.abort();
      const controller = new AbortController();
      weatherAbortRef.current = controller;

      setWeatherLoading(true);
      setWeatherError(null);

      try {
        const params = new URLSearchParams();
        if (coords) {
          params.set('lat', String(coords.lat));
          params.set('lng', String(coords.lng));
          if (trimmedCity) params.set('city', trimmedCity);
        } else {
          params.set('city', trimmedCity);
        }

        const res = await fetch(`/api/environment-weather?${params.toString()}`, {
          signal: controller.signal,
        });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          weather?: WeatherEnvironmentSnapshot;
          error?: string;
        };

        if (!res.ok || !payload.weather) {
          throw new Error(
            payload.error || 'Could not detect local weather right now.'
          );
        }

        if (controller.signal.aborted) return;

        const w = payload.weather;
        setWeatherSnapshot(w);
        if (!coords && Number.isFinite(w.lat) && Number.isFinite(w.lng)) {
          setActiveCoordinates({ lat: w.lat, lng: w.lng });
        }
        setEnvironmentConditions((prev) => ({
          ...prev,
          lightCondition: w.suggestedConditions.lightCondition,
          waterFrequency: w.suggestedConditions.waterFrequency,
          humidityNeed: w.suggestedConditions.humidityNeed,
        }));
        setActiveLightCondition(w.suggestedConditions.lightCondition);
        setAutoFilledEnvFields([
          'lightCondition',
          'waterFrequency',
          'humidityNeed',
        ]);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setWeatherError(
          err instanceof Error
            ? err.message
            : 'Could not detect local weather right now.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setWeatherLoading(false);
        }
      }
    },
    []
  );

  const handleUpdateEnvironmentConditions = useCallback(
    (next: EnvironmentConditions) => {
      const changedAutoFields: AutoFilledEnvField[] = [];
      if (next.lightCondition !== environmentConditions.lightCondition) {
        changedAutoFields.push('lightCondition');
      }
      if (next.waterFrequency !== environmentConditions.waterFrequency) {
        changedAutoFields.push('waterFrequency');
      }
      if (next.humidityNeed !== environmentConditions.humidityNeed) {
        changedAutoFields.push('humidityNeed');
      }
      setEnvironmentConditions(next);
      setActiveLightCondition(next.lightCondition);
      if (changedAutoFields.length > 0) {
        setAutoFilledEnvFields((fields) =>
          fields.filter((f) => !changedAutoFields.includes(f))
        );
      }
    },
    [environmentConditions]
  );

  const handleLightConditionChange = useCallback((light: string) => {
    setActiveLightCondition(light);
    setEnvironmentConditions((prev) => ({ ...prev, lightCondition: light }));
    setAutoFilledEnvFields((fields) =>
      fields.filter((f) => f !== 'lightCondition')
    );
  }, []);

  // Studio UI states
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<StudioPanelTab>('studio');

  // Latest / inspected artifacts, saved snapshots & gardener work orders
  const [inspectedBeforeAfter, setInspectedBeforeAfter] =
    useState<BeforeAfterArtifact | null>(null);
  const [latestDesignPlan, setLatestDesignPlan] =
    useState<DesignPlanArtifact | null>(null);
  const [savedDesigns, setSavedDesigns] = useState<SavedDesignSnapshot[]>([]);
  const [savedPlanIds, setSavedPlanIds] = useState<Record<string, boolean>>({});
  const [workOrders, setWorkOrders] = useState<DispatchedWorkOrder[]>([]);
  const [generationHistory, setGenerationHistory] = useState<
    PersistedGenerationRecord[]
  >([]);
  const [uploadedPhotos, setUploadedPhotos] = useState<
    PersistedUploadedPhoto[]
  >([]);
  const [generatedViews, setGeneratedViews] = useState<
    PersistedGeneratedView[]
  >([]);
  const [selectedDesigns, setSelectedDesigns] = useState<
    PersistedSelectedDesign[]
  >([]);
  const [activeSelectedOption, setActiveSelectedOption] =
    useState<LandscapeOptionItem | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [visitorId, setVisitorId] = useState<string | null>(null);

  // Finalize & Token Deposit Checkout Modal state
  const [finalizingTarget, setFinalizingTarget] = useState<{
    option: LandscapeOptionItem;
    city: string;
  } | null>(null);
  const [viewingWorkOrder, setViewingWorkOrder] =
    useState<DispatchedWorkOrder | null>(null);

  // Phone-OTP authentication, personas & WhatsApp communication state
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [deployment, setDeployment] = useState<DeploymentStage>('dev');
  const [authMode, setAuthMode] = useState<'development' | 'production'>('development');
  const [smsProvider, setSmsProvider] = useState<string>('dev');
  const [devTestOtpHint, setDevTestOtpHint] = useState<string | undefined>(undefined);
  const [testAccounts, setTestAccounts] = useState<DevTestAccountPreview[]>([]);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [accountDrawerOpen, setAccountDrawerOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [whatsAppHubOpen, setWhatsAppHubOpen] = useState(false);
  const [emailNudgeDismissed, setEmailNudgeDismissed] = useState(false);
  const [ownerPreviewCustomerStudio, setOwnerPreviewCustomerStudio] = useState(false);
  const [gardenerPreviewCustomerStudio, setGardenerPreviewCustomerStudio] = useState(false);
  const [techPreviewCustomerStudio, setTechPreviewCustomerStudio] = useState(false);

  // Customer refundable Design Pass, modification tracker & post-work feedback state
  const [designPasses, setDesignPasses] = useState<CustomerDesignPassView[]>([]);
  const [designPassModalMode, setDesignPassModalMode] = useState<'unlock' | 'upgrade_mods' | null>(null);
  const [feedbackOrder, setFeedbackOrder] = useState<DispatchedWorkOrder | null>(null);
  const [publicOffers, setPublicOffers] = useState<PublicMarketingOffer[]>([]);

  // Press-and-hold voice dictation state
  const [dictationState, setDictationState] = useState<
    'idle' | 'recording' | 'transcribing'
  >('idle');
  const [dictationError, setDictationError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const holdingMicRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStartAtRef = useRef<number>(0);
  const visitorIdRef = useRef<string | null>(null);
  const lastSyncedSiteRef = useRef<string>('');
  const lastSavedEnvKeyRef = useRef<string>('');
  const lastSavedDimsKeyRef = useRef<string>('null');
  const hydratedEnvForUserRef = useRef<string | null>(null);
  const activeUploadedPhotoIdRef = useRef<string | null>(null);
  const artifactToGenerationIdRef = useRef<Record<string, string>>({});
  const optionIdToViewIdRef = useRef<Record<string, string>>({});
  const optionUpdateTimerRef = useRef<number | null>(null);
  const selectedDesignTimersRef = useRef<Record<string, number>>({});
  const activeDraftIdRef = useRef<string | null>(null);
  const draftNoticeTimerRef = useRef<number | null>(null);

  const showDraftNotice = useCallback((message: string) => {
    setDraftNotice(message);
    if (draftNoticeTimerRef.current) {
      window.clearTimeout(draftNoticeTimerRef.current);
    }
    draftNoticeTimerRef.current = window.setTimeout(() => {
      setDraftNotice(null);
    }, 3200);
  }, []);

  // Close profile dropdown on outside click or Escape
  useEffect(() => {
    if (!profileMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(e.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  // Hydrate phone-OTP auth session & runtime config (dev test personas vs production SMS)
  useEffect(() => {
    let active = true;
    fetch('/api/auth/session', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AuthStateResponse | null) => {
        if (!active || !data) return;
        setDeployment(data.deployment || 'dev');
        setAuthMode(data.mode);
        setSmsProvider(data.smsProvider);
        setDevTestOtpHint(data.devTestOtpHint);
        setTestAccounts(data.testAccounts ?? []);
        setAuthUser(data.user);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Load customer refundable Design Passes linked to uploaded/captured photos
  useEffect(() => {
    const query = visitorId ? `?visitorId=${encodeURIComponent(visitorId)}` : '';
    fetch(`/api/customer/design-pass${query}`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { passes?: CustomerDesignPassView[] } | null) => {
        if (data && Array.isArray(data.passes)) {
          setDesignPasses(data.passes);
        }
      })
      .catch(() => {});
  }, [visitorId, authUser?.id]);

  // Load owner-enabled active marketing offers (e.g., First 200 Free Designs, Launch Offers)
  useEffect(() => {
    fetch('/api/customer/offers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { offers?: PublicMarketingOffer[] } | null) => {
        if (data && Array.isArray(data.offers)) {
          setPublicOffers(data.offers);
        }
      })
      .catch(() => {});
  }, [designPassModalMode]);

  // Load saved environmental conditions whenever an authenticated user signs in or restores session
  useEffect(() => {
    if (!authUser) {
      hydratedEnvForUserRef.current = null;
      lastSavedEnvKeyRef.current = '';
      lastSavedDimsKeyRef.current = 'null';
      return;
    }
    const hydrateKey = `${authUser.id}|${visitorId || 'pending'}`;
    if (hydratedEnvForUserRef.current === hydrateKey) return;
    if (hydratedEnvForUserRef.current?.startsWith(`${authUser.id}|`) && !visitorId) {
      return;
    }
    let active = true;

    const applySavedEnv = (env: EnvironmentConditions) => {
      if (!active) return;
      const envKey = JSON.stringify(env);
      lastSavedEnvKeyRef.current = envKey;
      setEnvironmentConditions(env);
      setActiveLightCondition(env.lightCondition);
    };

    const applySavedDims = (dims: SpaceDimensions | null) => {
      if (!active) return;
      lastSavedDimsKeyRef.current = JSON.stringify(dims);
      setSpaceDimensions(dims);
      try {
        if (dims) localStorage.setItem(SPACE_DIMENSIONS_KEY, JSON.stringify(dims));
        else localStorage.removeItem(SPACE_DIMENSIONS_KEY);
      } catch {
        // ignore storage quota
      }
    };

    void (async () => {
      if (visitorId) {
        try {
          const remoteProfile = await getAccountProfileFromDb(visitorId, authUser.id);
          if (!active) return;
          hydratedEnvForUserRef.current = hydrateKey;
          if (remoteProfile?.spaceDimensions) {
            applySavedDims(remoteProfile.spaceDimensions);
          } else if (authUser.spaceDimensions) {
            applySavedDims(authUser.spaceDimensions);
          }
          if (remoteProfile?.environmentConditions) {
            applySavedEnv(remoteProfile.environmentConditions);
            return;
          }
        } catch {
          // Fall through to server session profile
        }
      }
      if (!active) return;
      hydratedEnvForUserRef.current = hydrateKey;
      if (authUser.environmentConditions) {
        applySavedEnv(authUser.environmentConditions);
      }
      if (authUser.spaceDimensions) {
        applySavedDims(authUser.spaceDimensions);
      }
    })();

    return () => {
      active = false;
    };
  }, [authUser, visitorId]);

  // Sync authenticated persona profile snapshot (default environmental conditions & space dimensions) to Firestore + API
  useEffect(() => {
    if (!visitorId || !authUser) return;
    void saveAccountProfileToDb(visitorId, {
      id: authUser.id,
      phone: authUser.phone,
      role: authUser.role,
      name: authUser.name,
      email: authUser.email,
      emailVerified: authUser.emailVerified,
      whatsappOptIn: authUser.whatsappOptIn,
      environmentConditions: authUser.environmentConditions,
      spaceDimensions: authUser.spaceDimensions,
    }).catch(() => {});
  }, [visitorId, authUser]);

  // Debounced auto-save of space environmental conditions to authenticated user's profile
  useEffect(() => {
    if (!authUser) return;
    if (!hydratedEnvForUserRef.current?.startsWith(`${authUser.id}|`)) return;
    const nextEnvKey = JSON.stringify(environmentConditions);
    if (nextEnvKey === lastSavedEnvKeyRef.current) return;

    const timer = window.setTimeout(() => {
      lastSavedEnvKeyRef.current = nextEnvKey;
      void fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ai-scape-client',
        },
        credentials: 'include',
        body: JSON.stringify({ environmentConditions }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { user?: AuthenticatedUser } | null) => {
          if (data?.user) {
            setAuthUser(data.user);
          }
        })
        .catch(() => {});

      if (visitorIdRef.current) {
        void saveAccountProfileToDb(visitorIdRef.current, {
          id: authUser.id,
          phone: authUser.phone,
          role: authUser.role,
          name: authUser.name,
          email: authUser.email,
          emailVerified: authUser.emailVerified,
          whatsappOptIn: authUser.whatsappOptIn,
          environmentConditions,
          spaceDimensions,
        }).catch(() => {});
      }
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [authUser, environmentConditions, spaceDimensions]);

  const handleUpdateSpaceDimensions = useCallback(
    (next: SpaceDimensions | null) => {
      setSpaceDimensions(next);
      const nextKey = JSON.stringify(next);
      try {
        if (next) localStorage.setItem(SPACE_DIMENSIONS_KEY, nextKey);
        else localStorage.removeItem(SPACE_DIMENSIONS_KEY);
      } catch {
        // ignore storage quota
      }

      if (visitorIdRef.current) {
        void syncVisitorSiteContext(visitorIdRef.current, {
          city: activeCity,
          coordinates: activeCoordinates,
          lightCondition: activeLightCondition,
          spaceDimensions: next,
        }).catch(() => {});
      }

      if (authUser) {
        lastSavedDimsKeyRef.current = nextKey;
        void fetch('/api/auth/profile', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ai-scape-client',
          },
          credentials: 'include',
          body: JSON.stringify({ spaceDimensions: next }),
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { user?: AuthenticatedUser } | null) => {
            if (data?.user) setAuthUser(data.user);
          })
          .catch(() => {});

        if (visitorIdRef.current) {
          void saveAccountProfileToDb(visitorIdRef.current, {
            id: authUser.id,
            phone: authUser.phone,
            role: authUser.role,
            name: authUser.name,
            email: authUser.email,
            emailVerified: authUser.emailVerified,
            whatsappOptIn: authUser.whatsappOptIn,
            environmentConditions,
            spaceDimensions: next,
          }).catch(() => {});
        }
      }
    },
    [authUser, activeCity, activeCoordinates, activeLightCondition, environmentConditions]
  );

  // Hydrate cached space dimensions from localStorage on first mount
  useEffect(() => {
    try {
      const rawDims = localStorage.getItem(SPACE_DIMENSIONS_KEY);
      if (rawDims) {
        const parsed = sanitizeSpaceDimensions(JSON.parse(rawDims));
        if (parsed) {
          setSpaceDimensions((prev) => prev ?? parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Bootstrap visitor identity (cookie + IP/location/device metadata) & hydrate from Firestore
  useEffect(() => {
    let localDesigns: SavedDesignSnapshot[] = [];
    let localOrders: DispatchedWorkOrder[] = [];

    try {
      const rawDesigns = localStorage.getItem(SAVED_DESIGNS_KEY);
      if (rawDesigns) {
        const parsed = JSON.parse(rawDesigns) as SavedDesignSnapshot[];
        if (Array.isArray(parsed)) {
          localDesigns = deduplicateSavedSnapshots(parsed);
          setSavedDesigns(localDesigns);
        }
      }
      const rawOrders = localStorage.getItem(WORK_ORDERS_KEY);
      if (rawOrders) {
        const parsedOrders = JSON.parse(rawOrders) as DispatchedWorkOrder[];
        if (Array.isArray(parsedOrders)) {
          localOrders = parsedOrders;
          setWorkOrders(parsedOrders);
        }
      }
    } catch {
      // ignore localStorage read errors
    }

    let cancelled = false;

    void (async () => {
      try {
        const session = await initVisitorSession({
          city: 'Bengaluru, India',
          coordinates: null,
          lightCondition: 'medium indirect light',
        });
        if (cancelled) return;

        visitorIdRef.current = session.visitorId;
        setVisitorId(session.visitorId);

        const coordsKey = session.coordinates
          ? `${session.coordinates.lat},${session.coordinates.lng}`
          : '';
        lastSyncedSiteRef.current = `${session.city}|${coordsKey}|${session.lightCondition}`;

        if (session.isReturningVisitor) {
          setActiveCity(session.city);
          setActiveCoordinates(session.coordinates);
          if (!hydratedEnvForUserRef.current) {
            setActiveLightCondition(session.lightCondition);
            setEnvironmentConditions((prev) => ({
              ...prev,
              lightCondition: session.lightCondition,
            }));
            if (session.spaceDimensions) {
              setSpaceDimensions(session.spaceDimensions);
              try {
                localStorage.setItem(
                  SPACE_DIMENSIONS_KEY,
                  JSON.stringify(session.spaceDimensions)
                );
              } catch {
                // ignore storage quota
              }
            }
          }
        }

        const remote = await loadVisitorWorkspaceData(session.visitorId);
        if (cancelled) return;

        if (remote.savedDesigns.length > 0) {
          setSavedDesigns(remote.savedDesigns);
          try {
            localStorage.setItem(
              SAVED_DESIGNS_KEY,
              JSON.stringify(remote.savedDesigns)
            );
          } catch {
            // ignore storage quota
          }
        } else if (localDesigns.length > 0) {
          // One-time migration of pre-existing localStorage saved designs into Firestore
          for (const snap of localDesigns.slice(0, 10)) {
            void saveSavedDesignToDb(session.visitorId, snap).catch(() => {});
          }
        }

        if (remote.workOrders.length > 0) {
          setWorkOrders(remote.workOrders);
          try {
            localStorage.setItem(
              WORK_ORDERS_KEY,
              JSON.stringify(remote.workOrders)
            );
          } catch {
            // ignore storage quota
          }
        } else if (localOrders.length > 0) {
          // One-time migration of pre-existing localStorage work orders into Firestore
          for (const ord of localOrders.slice(0, 10)) {
            void saveWorkOrderToDb(session.visitorId, ord).catch(() => {});
          }
        }

        if (remote.generations.length > 0) {
          setGenerationHistory(remote.generations);
        }
        if (remote.uploadedPhotos.length > 0) {
          setUploadedPhotos(remote.uploadedPhotos);
        }
        if (remote.generatedViews.length > 0) {
          setGeneratedViews(remote.generatedViews);
        }
        if (remote.selectedDesigns.length > 0) {
          setSelectedDesigns(remote.selectedDesigns);
        }
      } catch (err) {
        console.error('Visitor Firestore initialization failed:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced sync of active location / light preferences to Firestore (>= 1.2s, skip no-ops)
  useEffect(() => {
    if (!visitorId) return;
    const coordsKey = activeCoordinates
      ? `${activeCoordinates.lat},${activeCoordinates.lng}`
      : '';
    const nextKey = `${activeCity}|${coordsKey}|${activeLightCondition}`;
    if (nextKey === lastSyncedSiteRef.current) return;

    const timer = window.setTimeout(() => {
      lastSyncedSiteRef.current = nextKey;
      void syncVisitorSiteContext(visitorId, {
        city: activeCity,
        coordinates: activeCoordinates,
        lightCondition: activeLightCondition,
      }).catch(() => {});
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [visitorId, activeCity, activeCoordinates, activeLightCondition]);

  const persistSavedDesigns = useCallback((next: SavedDesignSnapshot[]) => {
    const deduped = deduplicateSavedSnapshots(next).slice(0, 12);
    setSavedDesigns(deduped);
    try {
      localStorage.setItem(SAVED_DESIGNS_KEY, JSON.stringify(deduped));
    } catch {
      // ignore quota errors
    }
  }, []);

  const persistWorkOrders = useCallback((next: DispatchedWorkOrder[]) => {
    setWorkOrders(next);
    try {
      localStorage.setItem(WORK_ORDERS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }, []);

  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  const stopDictationAndTranscribe = useCallback(() => {
    holdingMicRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore stop errors
      }
    } else {
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      setDictationState((prev) => (prev === 'recording' ? 'idle' : prev));
    }
  }, []);

  const startDictation = useCallback(async () => {
    if (
      isSending ||
      dictationState === 'transcribing' ||
      holdingMicRef.current
    ) {
      return;
    }

    setDictationError(null);
    holdingMicRef.current = true;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      holdingMicRef.current = false;
      setDictationError('Voice dictation is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });

      // If user already released before permission/stream resolved
      if (!holdingMicRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        setDictationError('Hold the mic button while speaking, then release.');
        return;
      }

      micStreamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenType =
        preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';

      const recorder = chosenType
        ? new MediaRecorder(stream, { mimeType: chosenType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recordStartAtRef.current = Date.now();

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        mediaRecorderRef.current = null;

        const durationMs = Date.now() - recordStartAtRef.current;
        const blobType = recorder.mimeType || chosenType || 'audio/webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: blobType });
        audioChunksRef.current = [];

        if (durationMs < 250 || audioBlob.size < 400) {
          setDictationState('idle');
          setDictationError(
            'Hold the mic button while speaking, then release.'
          );
          return;
        }

        void (async () => {
          setDictationState('transcribing');
          try {
            const audioBase64 = await blobToBase64(audioBlob);
            const res = await fetch('/api/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64,
                mimeType: blobType,
              }),
            });

            const payload = (await res.json().catch(() => ({}))) as {
              text?: string;
              error?: string;
            };

            if (!res.ok) {
              setDictationError(
                payload.error || 'Could not transcribe spoken audio.'
              );
              return;
            }

            const spoken = (payload.text || '').trim();
            if (!spoken) {
              setDictationError(
                'No speech detected. Hold the mic button and speak clearly.'
              );
              return;
            }

            setInputValue((prev) =>
              prev.trim() ? `${prev.trim()} ${spoken}` : spoken
            );
            requestAnimationFrame(() => {
              textareaRef.current?.focus();
            });
          } catch {
            setDictationError('Network error while transcribing voice.');
          } finally {
            setDictationState('idle');
          }
        })();
      };

      recorder.start();
      setDictationState('recording');
    } catch {
      holdingMicRef.current = false;
      setDictationState('idle');
      setDictationError(
        'Microphone access was denied. Allow mic permission to dictate.'
      );
    }
  }, [dictationState, isSending]);

  useEffect(() => {
    const handleGlobalRelease = () => {
      if (holdingMicRef.current) {
        stopDictationAndTranscribe();
      }
    };
    window.addEventListener('pointerup', handleGlobalRelease);
    window.addEventListener('pointercancel', handleGlobalRelease);
    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
    };
  }, [stopDictationAndTranscribe]);

  useEffect(() => {
    return () => {
      holdingMicRef.current = false;
      try {
        if (
          mediaRecorderRef.current &&
          mediaRecorderRef.current.state !== 'inactive'
        ) {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
    };
  }, []);

  const handleFilesSelection = useCallback(
    async (fileList: File[]) => {
      const imageFiles = fileList.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      const dataUrls: string[] = [];
      for (const file of imageFiles.slice(0, 4)) {
        dataUrls.push(await fileToDataUrl(file));
      }

      setSelectedSampleId(null);
      setActiveImageSource('upload');

      if (!activeImageDataUrl) {
        const [primary, ...rest] = dataUrls;
        setActiveImageDataUrl(primary);
        setPendingUploadDataUrl(primary);
        if (rest.length > 0) {
          setExtraSpacePhotos((prev) => [...prev, ...rest].slice(0, 3));
        }
      } else {
        setExtraSpacePhotos((prev) => [...prev, ...dataUrls].slice(0, 3));
      }

      const currentVisitorId = visitorIdRef.current;
      if (currentVisitorId) {
        dataUrls.forEach((dataUrl, i) => {
          const f = imageFiles[i];
          void saveUploadedPhotoToDb(currentVisitorId, {
            source: 'upload',
            fileName: f?.name || `uploaded-space-${i + 1}.jpg`,
            mimeType: f?.type || 'image/jpeg',
            city: activeCity,
            lightCondition: activeLightCondition,
            imageDataUrl: dataUrl,
          })
            .then((savedPhoto) => {
              if (savedPhoto) {
                if (i === 0 && !activeImageDataUrl) {
                  activeUploadedPhotoIdRef.current = savedPhoto.id;
                }
                setUploadedPhotos((prev) => [savedPhoto, ...prev].slice(0, 16));
              }
            })
            .catch(() => {});
        });
      }
    },
    [activeCity, activeImageDataUrl, activeLightCondition]
  );

  const handleCameraCaptureMultiple = useCallback(
    (dataUrls: string[]) => {
      setCameraOpen(false);
      if (dataUrls.length === 0) return;
      setSelectedSampleId(null);
      setActiveImageSource('camera');

      if (!activeImageDataUrl) {
        const [primary, ...rest] = dataUrls;
        setActiveImageDataUrl(primary);
        setPendingUploadDataUrl(primary);
        if (rest.length > 0) {
          setExtraSpacePhotos((prev) => [...prev, ...rest].slice(0, 3));
        }
      } else {
        setExtraSpacePhotos((prev) => [...prev, ...dataUrls].slice(0, 3));
      }

      const currentVisitorId = visitorIdRef.current;
      if (currentVisitorId) {
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        dataUrls.forEach((dataUrl, i) => {
          void saveUploadedPhotoToDb(currentVisitorId, {
            source: 'upload',
            fileName: `camera-space-${stamp}-${i + 1}.jpg`,
            mimeType: 'image/jpeg',
            city: activeCity,
            lightCondition: activeLightCondition,
            imageDataUrl: dataUrl,
          })
            .then((savedPhoto) => {
              if (savedPhoto) {
                if (i === 0 && !activeImageDataUrl) {
                  activeUploadedPhotoIdRef.current = savedPhoto.id;
                }
                setUploadedPhotos((prev) => [savedPhoto, ...prev].slice(0, 16));
              }
            })
            .catch(() => {});
        });
      }
    },
    [activeCity, activeImageDataUrl, activeLightCondition]
  );

  const handleCameraCapture = useCallback(
    (dataUrl: string) => handleCameraCaptureMultiple([dataUrl]),
    [handleCameraCaptureMultiple]
  );

  const handleLoadSample = useCallback(
    async (sample: SampleSpaceOption) => {
      try {
        const dataUrl = await urlToDataUrl(sample.imagePath);
        setSelectedSampleId(sample.id);
        setActiveImageSource('sample');
        setActiveImageDataUrl(dataUrl);
        setPendingUploadDataUrl(dataUrl);
        setInputValue(sample.defaultPrompt);
        setMobileInspectorOpen(false);
        requestAnimationFrame(() => {
          textareaRef.current?.focus();
        });

        const currentVisitorId = visitorIdRef.current;
        if (currentVisitorId) {
          void saveUploadedPhotoToDb(currentVisitorId, {
            source: 'sample',
            fileName: `${sample.label}.jpg`,
            mimeType: 'image/jpeg',
            city: activeCity,
            lightCondition: activeLightCondition,
            imageDataUrl: dataUrl,
          })
            .then((savedPhoto) => {
              if (savedPhoto) {
                activeUploadedPhotoIdRef.current = savedPhoto.id;
                setUploadedPhotos((prev) => [savedPhoto, ...prev].slice(0, 16));
              }
            })
            .catch(() => {});
        }
      } catch {
        // ignore sample fetch issue
      }
    },
    [activeCity, activeLightCondition]
  );

  const handleLocationSelected = useCallback(
    (city: string, coords?: { lat: number; lng: number } | null) => {
      setActiveCity(city);
      if (coords !== undefined) {
        setActiveCoordinates(coords);
      }
      void applyWeatherForLocation(city, coords ?? null);
    },
    [applyWeatherForLocation]
  );

  const handleDetectGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setWeatherError('GPS is not available on this device.');
      return;
    }
    setLocatingGps(true);
    setWeatherError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const label = `Near ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        setActiveCity(label);
        setActiveCoordinates({ lat, lng });
        setLocatingGps(false);
        void applyWeatherForLocation(label, { lat, lng });
      },
      (err) => {
        setLocatingGps(false);
        setWeatherError(
          err.code === 1
            ? 'Location permission denied. Search your city above to auto-fill weather.'
            : 'Could not read GPS location. Search your city above instead.'
        );
      },
      { timeout: 8000 }
    );
  }, [applyWeatherForLocation]);

  const sendMessage = useCallback(
    async (
      overridePrompt?: string,
      overrideImageDataUrl?: string | null,
      sendOptions?: {
        requiredPlants?: string[];
        environmentConditions?: EnvironmentConditions;
        replaceArtifactId?: string;
      }
    ) => {
      const text = (overridePrompt ?? inputValue).trim();
      const imageForTurn =
        overrideImageDataUrl ?? pendingUploadDataUrl ?? activeImageDataUrl;
      const effectiveEnvConditions =
        sendOptions?.environmentConditions ?? environmentConditions;
      const requiredPlantsPayload = Array.isArray(sendOptions?.requiredPlants)
        ? Array.from(
            new Set(
              sendOptions.requiredPlants
                .map((p) => p.trim())
                .filter(Boolean)
            )
          ).slice(0, 12)
        : [];

      if ((!text && !imageForTurn) || isSending) return;

      // Track AI modification usage against active Design Pass when modifying an option
      if (text.startsWith('Modify Option ')) {
        const pKey =
          activeUploadedPhotoIdRef.current ||
          selectedSampleId ||
          (activeImageDataUrl ? activeImageDataUrl.slice(-48) : 'photo_current');
        const activePass = designPasses.find(
          (p) => p.photoKey === pKey && p.status === 'active'
        );
        if (activePass) {
          try {
            const modRes = await fetch('/api/customer/design-pass', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'consume_modification',
                visitorId,
                passId: activePass.passId,
              }),
            });
            const modPayload = (await modRes.json().catch(() => ({}))) as {
              pass?: CustomerDesignPassView;
              needsUpgrade?: boolean;
            };
            if (modPayload.pass) {
              setDesignPasses((prev) =>
                prev.map((p) =>
                  p.passId === modPayload.pass!.passId ? modPayload.pass! : p
                )
              );
            }
            if (modRes.status === 402 || modPayload.needsUpgrade) {
              setDesignPassModalMode('upgrade_mods');
              return;
            }
          } catch {
            // Non-blocking fallback so user isn't stuck on transient network error
          }
        }
      }

      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content:
          text ||
          'Generate 9 distinct pictorial landscaping options at once for this photo with plants, pots, decor items, and scaping costs.',
        imageUrl: pendingUploadDataUrl || overrideImageDataUrl || undefined,
        createdAt: new Date().toISOString(),
      };

      // Intercept "Modify Option 0X (...): <change>" to update ONLY that single design in place
      // instead of generating a brand new batch of 9 designs.
      const modifyMatch = text.match(/^Modify Option\s+0?(\d+)(?:\s*\([^)]*\))?:\s*(.+)$/i);
      if (modifyMatch) {
        const targetNum = Number(modifyMatch[1]);
        const changeInstruction = modifyMatch[2].trim();
        let targetArtifact: LandscapeOptionsArtifact | null = null;
        let targetOpt: LandscapeOptionItem | null = null;
        for (let i = messages.length - 1; i >= 0; i--) {
          const arts = messages[i].artifacts || [];
          for (const a of arts) {
            if (a.type === 'landscape_options') {
              const found =
                (activeSelectedOption &&
                  a.options.find((o) => o.id === activeSelectedOption.id)) ||
                a.options.find((o) => o.optionNumber === targetNum);
              if (found) {
                targetArtifact = a;
                targetOpt = found;
                break;
              }
            }
          }
          if (targetOpt) break;
        }

        if (targetArtifact && targetOpt && targetOpt.beforeImageUrl) {
          setMessages((prev) => [...prev, userMessage]);
          if (!overridePrompt) setInputValue('');
          setPendingUploadDataUrl(null);
          setIsSending(true);
          setLoadingStage(`Updating Layout ${String(targetOpt.optionNumber).padStart(2, '0')} in place...`);
          try {
            const baseParsed = parseDataUrl(targetOpt.beforeImageUrl);
            const refParsed = targetOpt.afterImageUrl
              ? parseDataUrl(targetOpt.afterImageUrl)
              : null;
            if (!baseParsed) throw new Error('Missing base photo for this design.');
            const plantListText = targetOpt.plants
              .map((p) => `${p.quantity}× ${p.name} (${p.placement})`)
              .join(', ');
            const editInstructions = [
              targetOpt.visualEditPrompt ||
                `Transform this ${targetArtifact.city} space in ${targetOpt.styleLabel} style.`,
              `SPECIFIC USER MODIFICATION REQUEST (apply clearly): ${changeInstruction}.`,
              plantListText ? `Keep these plants: ${plantListText}.` : '',
              'Keep the existing space architecture, railing, floor, and overall layout cohesive.',
            ]
              .filter(Boolean)
              .join(' ');

            const renderRes = await fetch('/api/render-option', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                imageBase64: baseParsed.base64,
                mimeType: baseParsed.mimeType,
                editInstructions,
                styleLabel: targetOpt.styleLabel,
                ...(refParsed?.base64
                  ? {
                      referenceAfterBase64: refParsed.base64,
                      referenceAfterMimeType: refParsed.mimeType,
                    }
                  : {}),
              }),
            });
            const renderPayload = (await renderRes.json().catch(() => ({}))) as {
              afterImageUrl?: string;
              error?: string;
            };
            if (!renderRes.ok || !renderPayload.afterImageUrl) {
              throw new Error(
                renderPayload.error || 'Could not update that design.'
              );
            }

            const updatedOpt: LandscapeOptionItem = {
              ...targetOpt,
              afterImageUrl: renderPayload.afterImageUrl,
              imageError: undefined,
              visualEditPrompt: editInstructions,
              ...(targetOpt.perspectiveViews
                ? {
                    perspectiveViews: targetOpt.perspectiveViews.map((pv) =>
                      pv.angleIndex === 0
                        ? { ...pv, afterImageUrl: renderPayload.afterImageUrl, imageError: undefined }
                        : pv
                    ),
                  }
                : {}),
            };
            const nextOptions = targetArtifact.options.map((o) =>
              o.id === targetOpt!.id ? updatedOpt : o
            );

            setMessages((prev) => [
              ...prev.map((m) =>
                m.artifacts?.length
                  ? {
                      ...m,
                      artifacts: m.artifacts.map((art) =>
                        art.id === targetArtifact!.id && art.type === 'landscape_options'
                          ? { ...art, options: nextOptions }
                          : art
                      ),
                    }
                  : m
              ),
              {
                id: `asst-mod-${Date.now()}`,
                role: 'assistant',
                content: `Updated Layout ${String(updatedOpt.optionNumber).padStart(2, '0')} (${updatedOpt.title}) in place with: "${changeInstruction}". Saved in your Chosen & Edited Designs.`,
                createdAt: new Date().toISOString(),
              },
            ]);
            setActiveSelectedOption(updatedOpt);

            const currentVisitorId = visitorIdRef.current;
            const genId = artifactToGenerationIdRef.current[targetArtifact.id] || null;
            if (currentVisitorId) {
              if (genId) {
                void updateDesignGenerationOptionsInDb(
                  currentVisitorId,
                  genId,
                  nextOptions
                ).catch(() => {});
              }
              const viewId = optionIdToViewIdRef.current[updatedOpt.id] || null;
              if (viewId) {
                void updateGeneratedViewInDb(currentVisitorId, viewId, updatedOpt).catch(
                  () => {}
                );
              }
              const selectionId = `sel-${genId || targetArtifact.id}-o${updatedOpt.optionNumber}`;
              void upsertSelectedDesignToDb(currentVisitorId, {
                selectionId,
                generationId: genId,
                viewId,
                option: updatedOpt,
                viewMode: 'full',
                city: targetArtifact.city || activeCity,
                lightCondition: activeLightCondition,
              })
                .then((persisted) => {
                  if (!persisted) return;
                  setSelectedDesigns((prev) => [
                    persisted,
                    ...prev.filter((item) => item.id !== persisted.id),
                  ].slice(0, 20));
                })
                .catch(() => {});
              showDraftNotice('Design updated');
            }
          } catch (err) {
            setMessages((prev) => [
              ...prev,
              {
                id: `err-mod-${Date.now()}`,
                role: 'assistant',
                content: '',
                error:
                  err instanceof Error
                    ? err.message
                    : 'Could not modify that design right now.',
                createdAt: new Date().toISOString(),
              },
            ]);
          } finally {
            setIsSending(false);
          }
          return;
        }
      }

      const historyPayload = messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
        hasImage: Boolean(m.imageUrl),
      }));

      setMessages((prev) => [...prev, userMessage]);
      if (!overridePrompt) setInputValue('');
      setPendingUploadDataUrl(null);
      setIsSending(true);

      if (imageForTurn) {
        setLoadingStage(
          sendOptions?.replaceArtifactId
            ? 'Updating layouts with your selected plants...'
            : 'Rendering all 9 pictorial layout options for your space...'
        );
      } else {
        setLoadingStage('Drafting localized planting plan & cost breakdown...');
      }

      try {
        const parsedImage = imageForTurn ? parseDataUrl(imageForTurn) : null;
        const additionalImagesPayload = extraSpacePhotos
          .slice(0, 3)
          .map((dataUrl) => {
            const p = parseDataUrl(dataUrl);
            return p ? { base64: p.base64, mimeType: p.mimeType, dataUrl } : null;
          })
          .filter(
            (x): x is { base64: string; mimeType: string; dataUrl: string } => x !== null
          );

        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: userMessage.content,
            history: historyPayload,
            activeImageBase64: parsedImage?.base64,
            activeImageMimeType: parsedImage?.mimeType,
            activeImageDataUrl: imageForTurn || undefined,
            additionalImages:
              additionalImagesPayload.length > 0 ? additionalImagesPayload : undefined,
            activeCity,
            activeLightCondition,
            environmentConditions: effectiveEnvConditions,
            spaceDimensions,
            requiredPlants:
              requiredPlantsPayload.length > 0
                ? requiredPlantsPayload
                : undefined,
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          reply?: string;
          artifacts?: ChatArtifact[];
          toolTraces?: ToolExecutionTrace[];
          quotaExceeded?: boolean;
          error?: string;
        };

        if (payload.quotaExceeded) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }

        if (!res.ok) {
          const errorMessage: ChatMessage = {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: '',
            error:
              payload.error ||
              'Something went wrong while running the AI Scape design tools.',
            createdAt: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, errorMessage]);
          return;
        }

        const artifacts = Array.isArray(payload.artifacts)
          ? payload.artifacts
          : [];

        for (const artifact of artifacts) {
          if (artifact.type === 'before_after') {
            setInspectedBeforeAfter(artifact);
          } else if (artifact.type === 'landscape_options') {
            if (artifact.city) setActiveCity(artifact.city);
            const firstRendered = artifact.options.find((o) => o.afterImageUrl);
            if (firstRendered && firstRendered.afterImageUrl) {
              setInspectedBeforeAfter({
                id: `ba-${firstRendered.id}`,
                type: 'before_after',
                title: `Option 0${firstRendered.optionNumber} — ${firstRendered.title}`,
                summary: firstRendered.summary,
                beforeImageUrl: firstRendered.beforeImageUrl,
                afterImageUrl: firstRendered.afterImageUrl,
                editInstructions: firstRendered.visualEditPrompt,
                preservedElements: [
                  'Original structure & railing',
                  'Existing floor plane',
                  'Natural exterior view',
                ],
              });
            }
          } else if (artifact.type === 'design_plan') {
            setLatestDesignPlan(artifact);
            if (artifact.city) setActiveCity(artifact.city);
          }
        }

        const replaceArtId = sendOptions?.replaceArtifactId;
        const replacementOptionsArt = replaceArtId
          ? artifacts.find(
              (a): a is LandscapeOptionsArtifact => a.type === 'landscape_options'
            )
          : undefined;

        if (replaceArtId && replacementOptionsArt) {
          setMessages((prev) => [
            ...prev.map((m) =>
              m.artifacts?.some((art) => art.id === replaceArtId)
                ? {
                    ...m,
                    artifacts: m.artifacts.map((art) =>
                      art.id === replaceArtId ? replacementOptionsArt : art
                    ),
                  }
                : m
            ),
            {
              id: `asst-${Date.now()}`,
              role: 'assistant',
              content:
                payload.reply ||
                'Updated the layouts above with your selected plants. Designs you already customized stay saved in your Chosen & Edited Designs bar.',
              toolTraces: payload.toolTraces,
              createdAt: new Date().toISOString(),
            },
          ]);
        } else {
          const assistantMessage: ChatMessage = {
            id: `asst-${Date.now()}`,
            role: 'assistant',
            content:
              payload.reply ||
              'Your interactive pictorial design options are ready below.',
            artifacts,
            toolTraces: payload.toolTraces,
            createdAt: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, assistantMessage]);
        }

        // Persist user prompt, generation summary, AND every individual generated view to Firestore
        const currentVisitorId = visitorIdRef.current;
        if (currentVisitorId) {
          const genId = `gen-${Date.now()}`;
          const optionsArt = artifacts.find(
            (a): a is LandscapeOptionsArtifact => a.type === 'landscape_options'
          );
          const beforeAfterArt = artifacts.find(
            (a): a is BeforeAfterArtifact => a.type === 'before_after'
          );

          if (optionsArt) {
            artifactToGenerationIdRef.current[optionsArt.id] = genId;
          }
          if (beforeAfterArt) {
            artifactToGenerationIdRef.current[beforeAfterArt.id] = genId;
          }
          if (optionsArt || beforeAfterArt) {
            activeDraftIdRef.current = genId;
            setActiveDraftId(genId);
          }

          void saveDesignGenerationToDb(currentVisitorId, {
            generationId: genId,
            uploadedPhotoId: activeUploadedPhotoIdRef.current,
            prompt: userMessage.content,
            assistantReply:
              payload.reply ||
              'Your interactive pictorial design options are ready below.',
            city: optionsArt?.city || activeCity,
            lightCondition: activeLightCondition,
            environmentConditions: effectiveEnvConditions,
            spaceDimensions,
            artifacts,
            uploadedImageUrl: imageForTurn,
          })
            .then((savedRecord) => {
              if (savedRecord) {
                setGenerationHistory((prev) =>
                  [savedRecord, ...prev.filter((g) => g.id !== savedRecord.id)].slice(0, 20)
                );
                if (optionsArt || beforeAfterArt) {
                  showDraftNotice('Saved as draft');
                }
              }
            })
            .catch(() => {});

          if (optionsArt || beforeAfterArt) {
            void saveGeneratedViewsToDb(currentVisitorId, {
              generationId: genId,
              city: optionsArt?.city || activeCity,
              lightCondition: activeLightCondition,
              options: optionsArt?.options,
              beforeAfter: beforeAfterArt || null,
            })
              .then(({ views, optionIdToViewId }) => {
                Object.assign(optionIdToViewIdRef.current, optionIdToViewId);
                if (views.length > 0) {
                  setGeneratedViews((prev) => [...views, ...prev].slice(0, 45));
                }
              })
              .catch(() => {});
          }
        }
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: '',
            error:
              'Network error contacting /api/chat. Please check your connection and try again.',
            createdAt: new Date().toISOString(),
          },
        ]);
      } finally {
        setIsSending(false);
      }
    },
    [
      inputValue,
      pendingUploadDataUrl,
      activeImageDataUrl,
      extraSpacePhotos,
      isSending,
      messages,
      activeCity,
      activeLightCondition,
      environmentConditions,
      spaceDimensions,
      designPasses,
      selectedSampleId,
      visitorId,
      activeSelectedOption,
      showDraftNotice,
    ]
  );

  const handleUpdateGalleryOptions = useCallback(
    (artifactId: string, updatedOptions: LandscapeOptionItem[]) => {
      const bounded = updatedOptions.slice(0, 9);
      setMessages((prev) =>
        prev.map((m) => {
          if (!m.artifacts?.length) return m;
          return {
            ...m,
            artifacts: m.artifacts.map((art) =>
              art.id === artifactId && art.type === 'landscape_options'
                ? { ...art, options: bounded }
                : art
            ),
          };
        })
      );

      setActiveSelectedOption((prev) => {
        if (!prev) return prev;
        const match = bounded.find((o) => o.id === prev.id);
        return match || prev;
      });

      // Debounced persistence of customized/retried options & itemized cost updates to Firestore
      const currentVisitorId = visitorIdRef.current;
      const genId = artifactToGenerationIdRef.current[artifactId];
      if (currentVisitorId) {
        if (optionUpdateTimerRef.current) {
          window.clearTimeout(optionUpdateTimerRef.current);
        }
        optionUpdateTimerRef.current = window.setTimeout(() => {
          if (genId) {
            void updateDesignGenerationOptionsInDb(
              currentVisitorId,
              genId,
              bounded
            )
              .then(() => {
                const nowMs = Date.now();
                setGenerationHistory((prev) =>
                  prev
                    .map((g) => (g.id === genId ? { ...g, updatedAtMs: nowMs } : g))
                    .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs))
                );
                showDraftNotice('Draft updated');
              })
              .catch(() => {});
          }
          for (const opt of bounded) {
            const viewId = optionIdToViewIdRef.current[opt.id];
            if (viewId) {
              void updateGeneratedViewInDb(currentVisitorId, viewId, opt).catch(
                () => {}
              );
            }
          }
        }, 1200);
      }
    },
    [showDraftNotice]
  );

  const handleSelectGalleryOption = useCallback(
    (
      artifactId: string,
      option: LandscapeOptionItem,
      viewMode: 'full' | 'compare',
      immediate?: boolean
    ) => {
      setActiveSelectedOption(option);

      const currentVisitorId = visitorIdRef.current;
      if (!currentVisitorId) return;

      const genId = artifactToGenerationIdRef.current[artifactId] || null;
      const viewId = optionIdToViewIdRef.current[option.id] || null;
      const selectionId = `sel-${genId || artifactId}-o${option.optionNumber}`;

      const persistNow = () => {
        void upsertSelectedDesignToDb(currentVisitorId, {
          selectionId,
          generationId: genId,
          viewId,
          option,
          viewMode,
          city: activeCity,
          lightCondition: activeLightCondition,
        })
          .then((persisted) => {
            if (!persisted) return;
            setSelectedDesigns((prev) => {
              const filtered = prev.filter((item) => item.id !== persisted.id);
              return [persisted, ...filtered].slice(0, 20);
            });
          })
          .catch(() => {});
      };

      const prevTimer = selectedDesignTimersRef.current[selectionId];
      if (prevTimer) {
        window.clearTimeout(prevTimer);
        delete selectedDesignTimersRef.current[selectionId];
      }

      if (immediate) {
        persistNow();
      } else {
        selectedDesignTimersRef.current[selectionId] = window.setTimeout(() => {
          delete selectedDesignTimersRef.current[selectionId];
          persistNow();
        }, 350);
      }
    },
    [activeCity, activeLightCondition]
  );

  const handleOrderDispatched = useCallback(
    (
      order: DispatchedWorkOrder,
      whatsappNotification?: WhatsAppMessageRecord | null
    ) => {
      persistWorkOrders([order, ...workOrders].slice(0, 20));
      if (visitorIdRef.current) {
        void saveWorkOrderToDb(visitorIdRef.current, order).catch(() => {});
        const bookedGenId = activeDraftIdRef.current;
        if (bookedGenId) {
          void updateGenerationStatusInDb(
            visitorIdRef.current,
            bookedGenId,
            'booked',
            order.orderId
          ).catch(() => {});
          const nowMs = Date.now();
          setGenerationHistory((prev) =>
            prev.map((g) =>
              g.id === bookedGenId
                ? {
                    ...g,
                    draftStatus: 'booked',
                    bookedOrderId: order.orderId,
                    updatedAtMs: nowMs,
                  }
                : g
            )
          );
        }
        if (whatsappNotification) {
          void saveWhatsAppMessageToDb(visitorIdRef.current, {
            id: whatsappNotification.id,
            accountId: whatsappNotification.accountId,
            phone: whatsappNotification.phone,
            recipientName: whatsappNotification.recipientName,
            direction: whatsappNotification.direction,
            messageType: whatsappNotification.messageType,
            templateName: whatsappNotification.templateName,
            body: whatsappNotification.body,
            status: whatsappNotification.status,
            mode: whatsappNotification.mode,
            externalMessageId: whatsappNotification.externalMessageId,
            relatedOrderId: whatsappNotification.relatedOrderId,
            sentByRole: whatsappNotification.sentByRole,
          }).catch(() => {});
        }
      }
      setInspectorTab('orders');
      setMobileInspectorOpen(true);
      setMessages((prev) => [
        ...prev,
        {
          id: `order-${Date.now()}`,
          role: 'assistant',
          content: `Work Order ${order.orderId} for "${order.optionTitle}" has been dispatched to ${order.gardenerPartner}. Token paid: ${order.currencySymbol}${order.tokenPaid.toLocaleString()} (balance ${order.currencySymbol}${order.balanceOnCompletion.toLocaleString()} due on completion). Scheduled for ${order.preferredDate} (${order.preferredSlot}).${whatsappNotification ? ` A WhatsApp confirmation has been queued for ${whatsappNotification.phone}.` : ''}`,
          createdAt: new Date().toISOString(),
        },
      ]);
    },
    [workOrders, persistWorkOrders]
  );

  const handleAuthenticated = useCallback(
    (user: AuthenticatedUser) => {
      hydratedEnvForUserRef.current = null;
      setAuthUser(user);
      setLoginModalOpen(false);
      setProfileMenuOpen(false);
      setEmailNudgeDismissed(false);
      if (user.environmentConditions) {
        lastSavedEnvKeyRef.current = JSON.stringify(user.environmentConditions);
        setEnvironmentConditions(user.environmentConditions);
        setActiveLightCondition(user.environmentConditions.lightCondition);
      }
      if (user.spaceDimensions) {
        lastSavedDimsKeyRef.current = JSON.stringify(user.spaceDimensions);
        setSpaceDimensions(user.spaceDimensions);
        try {
          localStorage.setItem(
            SPACE_DIMENSIONS_KEY,
            JSON.stringify(user.spaceDimensions)
          );
        } catch {
          // ignore storage quota
        }
      }
    },
    []
  );

  const handleUserUpdated = useCallback((updated: AuthenticatedUser) => {
    setAuthUser(updated);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'ai-scape-client' },
        credentials: 'include',
      });
    } catch {
      // ignore network error and clear local UI state
    }
    hydratedEnvForUserRef.current = null;
    lastSavedEnvKeyRef.current = '';
    setAuthUser(null);
    setProfileMenuOpen(false);
    setAccountDrawerOpen(false);
    setWhatsAppHubOpen(false);
  }, []);

  const handleWhatsAppMessageSent = useCallback(
    (message: WhatsAppMessageRecord) => {
      if (!visitorIdRef.current) return;
      void saveWhatsAppMessageToDb(visitorIdRef.current, {
        id: message.id,
        accountId: message.accountId,
        phone: message.phone,
        recipientName: message.recipientName,
        direction: message.direction,
        messageType: message.messageType,
        templateName: message.templateName,
        body: message.body,
        status: message.status,
        mode: message.mode,
        externalMessageId: message.externalMessageId,
        relatedOrderId: message.relatedOrderId,
        sentByRole: message.sentByRole,
      }).catch(() => {});
    },
    []
  );

  const findExistingSavedDesign = useCallback(
    (params: {
      title: string;
      city?: string;
      designPlan?: DesignPlanArtifact;
      beforeAfter?: BeforeAfterArtifact;
      selectedOption?: LandscapeOptionItem;
    }): {
      existing: SavedDesignSnapshot | undefined;
      deterministicId: string;
    } => {
      const fp = buildSavedDesignFingerprint({
        title: params.title,
        city: params.city,
        designPlanId: params.designPlan?.id,
        afterImageUrl:
          params.beforeAfter?.afterImageUrl ||
          params.selectedOption?.afterImageUrl,
        beforeImageUrl:
          params.beforeAfter?.beforeImageUrl ||
          params.selectedOption?.beforeImageUrl,
        editInstructions:
          params.beforeAfter?.editInstructions ||
          params.selectedOption?.visualEditPrompt,
      });
      const deterministicId = computeDeterministicSavedId(fp);
      const normTitle = params.title.trim().toLowerCase();
      const normCity = (params.city || '').trim().toLowerCase();

      const existing = savedDesigns.find((item) => {
        if (item.id === deterministicId) return true;
        if (getSnapshotFingerprint(item) === fp) return true;
        if (
          params.designPlan?.id &&
          item.designPlan?.id === params.designPlan.id
        ) {
          return true;
        }
        // Match across compressed vs raw data URLs for the same layout title & city
        if (
          item.title.trim().toLowerCase() === normTitle &&
          (item.city || '').trim().toLowerCase() === normCity &&
          Boolean(
            params.beforeAfter?.afterImageUrl ||
              params.selectedOption?.afterImageUrl
          ) === Boolean(item.beforeAfter?.afterImageUrl)
        ) {
          return true;
        }
        return false;
      });

      return { existing, deterministicId };
    },
    [savedDesigns]
  );

  const currentDesignTitle =
    latestDesignPlan?.title ||
    activeSelectedOption?.title ||
    inspectedBeforeAfter?.title ||
    `${activeCity} Balcony Concept`;
  const currentDesignCity = latestDesignPlan?.city || activeCity;

  const isCurrentDesignSaved = Boolean(
    (inspectedBeforeAfter || latestDesignPlan) &&
      findExistingSavedDesign({
        title: currentDesignTitle,
        city: currentDesignCity,
        designPlan: latestDesignPlan || undefined,
        beforeAfter: inspectedBeforeAfter || undefined,
        selectedOption: activeSelectedOption || undefined,
      }).existing
  );

  const handleSaveDesignSnapshot = useCallback(
    (planOverride?: DesignPlanArtifact) => {
      const targetPlan = planOverride || latestDesignPlan || undefined;
      const title =
        targetPlan?.title ||
        activeSelectedOption?.title ||
        inspectedBeforeAfter?.title ||
        `${activeCity} Balcony Concept`;
      const city = targetPlan?.city || activeCity;

      const { existing, deterministicId } = findExistingSavedDesign({
        title,
        city,
        designPlan: targetPlan,
        beforeAfter: inspectedBeforeAfter || undefined,
        selectedOption: activeSelectedOption || undefined,
      });

      if (existing) {
        // Already saved: update in place only if the estimate/plan changed, never duplicate
        const prevTotal =
          existing.designPlan?.estimatedTotal ??
          existing.selectedOption?.estimatedTotal ??
          0;
        const nextTotal =
          targetPlan?.estimatedTotal ??
          activeSelectedOption?.estimatedTotal ??
          0;

        if (prevTotal !== nextTotal || (!existing.designPlan && targetPlan)) {
          const updatedSnapshot: SavedDesignSnapshot = {
            ...existing,
            title,
            city,
            designPlan: targetPlan ?? existing.designPlan,
            selectedOption: activeSelectedOption ?? existing.selectedOption,
          };
          persistSavedDesigns([
            updatedSnapshot,
            ...savedDesigns.filter((item) => item.id !== existing.id),
          ]);
          if (visitorIdRef.current) {
            void saveSavedDesignToDb(visitorIdRef.current, updatedSnapshot).catch(
              () => {}
            );
          }
        }

        if (targetPlan) {
          setSavedPlanIds((prev) => ({ ...prev, [targetPlan.id]: true }));
        }
        setInspectorTab('saved');
        setMobileInspectorOpen(true);
        return;
      }

      const snapshot: SavedDesignSnapshot = {
        id: deterministicId,
        savedAt: new Date().toISOString(),
        title,
        city,
        beforeAfter: inspectedBeforeAfter || undefined,
        designPlan: targetPlan,
        selectedOption: activeSelectedOption || undefined,
      };
      persistSavedDesigns([snapshot, ...savedDesigns].slice(0, 12));
      if (visitorIdRef.current) {
        void saveSavedDesignToDb(visitorIdRef.current, snapshot).catch(
          () => {}
        );
      }
      if (targetPlan) {
        setSavedPlanIds((prev) => ({ ...prev, [targetPlan.id]: true }));
      }
      setInspectorTab('saved');
      setMobileInspectorOpen(true);
    },
    [
      latestDesignPlan,
      activeSelectedOption,
      inspectedBeforeAfter,
      activeCity,
      savedDesigns,
      findExistingSavedDesign,
      persistSavedDesigns,
    ]
  );

  const handleRestoreSavedDesign = useCallback((snapshot: SavedDesignSnapshot) => {
    const restoredArtifacts: ChatArtifact[] = [];
    if (snapshot.beforeAfter) {
      restoredArtifacts.push(snapshot.beforeAfter);
      setInspectedBeforeAfter(snapshot.beforeAfter);
      setActiveImageDataUrl(snapshot.beforeAfter.beforeImageUrl);
      setExtraSpacePhotos([]);
    }
    if (snapshot.designPlan) {
      restoredArtifacts.push(snapshot.designPlan);
      setLatestDesignPlan(snapshot.designPlan);
      setActiveCity(snapshot.designPlan.city);
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `restored-${Date.now()}`,
        role: 'assistant',
        content: `Restored saved design "${snapshot.title}" from your studio archive.`,
        artifacts: restoredArtifacts,
        createdAt: new Date().toISOString(),
      },
    ]);
    setInspectorTab('studio');
    setMobileInspectorOpen(false);
  }, []);

  const handleRestoreGeneration = useCallback(
    (record: PersistedGenerationRecord) => {
      if (record.city) setActiveCity(record.city);
      if (record.lightCondition) setActiveLightCondition(record.lightCondition);
      if (record.environmentConditions) {
        setEnvironmentConditions(record.environmentConditions);
      }
      if (record.spaceDimensions !== undefined) {
        setSpaceDimensions(record.spaceDimensions || null);
      }
      const matchingViews = generatedViews
        .filter((v) => v.generationId === record.id)
        .sort((a, b) => a.optionNumber - b.optionNumber);

      if (record.beforeImagePreview) {
        setActiveImageDataUrl(record.beforeImagePreview);
        setExtraSpacePhotos([]);
      }
      // Only attach as a pending upload when the draft has no generated views yet;
      // otherwise the confusing "Generate 9 Layout Options" bar would appear under the restored design.
      setPendingUploadDataUrl(
        matchingViews.length === 0 && record.beforeImagePreview
          ? record.beforeImagePreview
          : null
      );

      activeDraftIdRef.current = record.id;
      setActiveDraftId(record.id);

      if (matchingViews.length > 0) {
        if (
          record.artifactType === 'before_after' &&
          matchingViews.length === 1 &&
          matchingViews[0].plants.length === 0 &&
          matchingViews[0].costItems.length === 0 &&
          matchingViews[0].afterImagePreview
        ) {
          const view = matchingViews[0];
          const baArtifact: BeforeAfterArtifact = {
            id: `restored-ba-${record.id}-${Date.now()}`,
            type: 'before_after',
            title: view.title || record.title,
            summary: view.summary || record.assistantReply || '',
            beforeImageUrl:
              view.beforeImagePreview || record.beforeImagePreview || '',
            afterImageUrl: view.afterImagePreview || '',
            editInstructions: view.visualEditPrompt || record.prompt || '',
            preservedElements: [],
          };
          artifactToGenerationIdRef.current[baArtifact.id] = record.id;
          optionIdToViewIdRef.current[baArtifact.id] = view.id;
          setInspectedBeforeAfter(baArtifact);
          setMessages((prev) => [
            ...prev,
            {
              id: `restored-session-${Date.now()}`,
              role: 'assistant',
              content: `Resumed draft "${record.title}". You can keep refining this design below.`,
              artifacts: [baArtifact],
              createdAt: new Date().toISOString(),
            },
          ]);
          showDraftNotice('Draft loaded — edits auto-save');
          setInspectorTab('studio');
          setMobileInspectorOpen(false);
          return;
        }

        const artifactId = `restored-gen-${record.id}-${Date.now()}`;
        artifactToGenerationIdRef.current[artifactId] = record.id;

        const restoredOptions: LandscapeOptionItem[] = matchingViews.map((v) => {
          const optId = `restored-opt-${v.id}`;
          optionIdToViewIdRef.current[optId] = v.id;
          return {
            id: optId,
            optionNumber: v.optionNumber,
            title: v.title,
            styleLabel: v.styleLabel,
            layoutFocus: v.layoutFocus,
            tagline: v.tagline || '',
            summary: v.summary || '',
            beforeImageUrl:
              v.beforeImagePreview || record.beforeImagePreview || '',
            afterImageUrl: v.afterImagePreview,
            visualEditPrompt: v.visualEditPrompt || '',
            estimatedSetupTime: v.estimatedSetupTime || 'Half-day setup',
            maintenanceLevel: v.maintenanceLevel || 'Moderate',
            currencyCode: v.currencyCode,
            currencySymbol: v.currencySymbol,
            plants: v.plants,
            decorItems: v.decorItems,
            costItems: v.costItems,
            estimatedTotal: v.estimatedTotal,
            tokenDepositAmount: v.tokenDepositAmount,
          };
        });

        const restoredArtifact: LandscapeOptionsArtifact = {
          id: artifactId,
          type: 'landscape_options',
          title: record.title,
          city: record.city || activeCity,
          lightCondition: record.lightCondition || activeLightCondition,
          environmentConditions:
            record.environmentConditions || environmentConditions,
          spaceDimensions: record.spaceDimensions ?? spaceDimensions,
          climateNote:
            record.climateNote ||
            `Resumed ${restoredOptions.length} saved design options from your draft.`,
          userRequestSummary: record.prompt,
          beforeImageUrl:
            record.beforeImagePreview ||
            restoredOptions[0]?.beforeImageUrl ||
            '',
          options: restoredOptions,
        };

        setMessages((prev) => [
          ...prev,
          {
            id: `restored-session-${Date.now()}`,
            role: 'assistant',
            content: `Resumed draft "${record.title}" with ${restoredOptions.length} saved ${restoredOptions.length === 1 ? 'view' : 'views'}. You can continue modifying plants, costs, or generating updates.`,
            artifacts: [restoredArtifact],
            createdAt: new Date().toISOString(),
          },
        ]);
        showDraftNotice('Draft loaded — edits auto-save');
        setInspectorTab('studio');
        setMobileInspectorOpen(false);
        return;
      }

      if (record.prompt) {
        setInputValue(record.prompt);
      }
      showDraftNotice('Draft prompt loaded');
      setInspectorTab('studio');
      setMobileInspectorOpen(false);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    },
    [
      generatedViews,
      activeCity,
      activeLightCondition,
      environmentConditions,
      spaceDimensions,
      showDraftNotice,
    ]
  );

  const handleDeleteDraft = useCallback(
    (generationId: string) => {
      setGenerationHistory((prev) => prev.filter((g) => g.id !== generationId));
      setGeneratedViews((prev) =>
        prev.filter((v) => v.generationId !== generationId)
      );
      setSelectedDesigns((prev) =>
        prev.filter((s) => s.generationId !== generationId)
      );
      if (activeDraftIdRef.current === generationId) {
        activeDraftIdRef.current = null;
        setActiveDraftId(null);
      }
      if (visitorIdRef.current) {
        void deleteGenerationDraftFromDb(visitorIdRef.current, generationId).catch(
          () => {}
        );
      }
      showDraftNotice('Draft deleted');
    },
    [showDraftNotice]
  );

  const handleReuseUploadedPhoto = useCallback(
    (photo: PersistedUploadedPhoto) => {
      activeUploadedPhotoIdRef.current = photo.id;
      setSelectedSampleId(null);
      setActiveImageSource(
        photo.source === 'sample'
          ? 'sample'
          : photo.fileName?.startsWith('camera-space-')
            ? 'camera'
            : 'upload'
      );
      setActiveImageDataUrl(photo.imagePreview);
      setPendingUploadDataUrl(photo.imagePreview);
      setExtraSpacePhotos([]);
      if (photo.city) setActiveCity(photo.city);
      if (photo.lightCondition) setActiveLightCondition(photo.lightCondition);
      setInspectorTab('studio');
      setMobileInspectorOpen(false);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    },
    []
  );

  const handleDeleteUploadedPhoto = useCallback((id: string) => {
    setUploadedPhotos((prev) => prev.filter((p) => p.id !== id));
    if (visitorIdRef.current) {
      void deleteUploadedPhotoFromDb(visitorIdRef.current, id).catch(() => {});
    }
  }, []);

  const toLandscapeOptionFromSelected = useCallback(
    (design: PersistedSelectedDesign): LandscapeOptionItem => ({
      id: design.viewId || design.id,
      optionNumber: design.optionNumber,
      title: design.title,
      styleLabel: design.styleLabel,
      tagline: `${design.viewMode === 'compare' ? 'Before / After view' : 'Full design view'} saved from your selection`,
      summary: `Restored selected layout for ${design.city || activeCity}.`,
      beforeImageUrl: design.beforeImagePreview || design.afterImagePreview || '',
      afterImageUrl: design.afterImagePreview,
      visualEditPrompt: '',
      estimatedSetupTime: 'Half-day setup',
      maintenanceLevel: 'Moderate',
      currencyCode: design.currencyCode,
      currencySymbol: design.currencySymbol,
      plants: design.plants,
      decorItems: design.decorItems,
      costItems: design.costItems,
      estimatedTotal: design.estimatedTotal,
      tokenDepositAmount: design.tokenDepositAmount,
    }),
    [activeCity]
  );

  const handleRestoreSelectedDesign = useCallback(
    (design: PersistedSelectedDesign) => {
      const option = toLandscapeOptionFromSelected(design);
      setActiveSelectedOption(option);
      if (design.city) setActiveCity(design.city);
      if (design.lightCondition) setActiveLightCondition(design.lightCondition);
      if (design.beforeImagePreview) {
        setActiveImageDataUrl(design.beforeImagePreview);
      }

      const artifactId = `restored-sel-${design.id}-${Date.now()}`;
      if (design.generationId) {
        artifactToGenerationIdRef.current[artifactId] = design.generationId;
      }
      if (design.viewId) {
        optionIdToViewIdRef.current[option.id] = design.viewId;
      }

      const restoredArtifact: LandscapeOptionsArtifact = {
        id: artifactId,
        type: 'landscape_options',
        title: design.title,
        city: design.city || activeCity,
        lightCondition: design.lightCondition || activeLightCondition,
        climateNote: 'Restored from your selected designs archive.',
        userRequestSummary: design.title,
        beforeImageUrl: option.beforeImageUrl,
        options: [option],
      };

      if (option.afterImageUrl) {
        setInspectedBeforeAfter({
          id: `ba-${design.id}`,
          type: 'before_after',
          title: design.title,
          summary: option.summary,
          beforeImageUrl: option.beforeImageUrl,
          afterImageUrl: option.afterImageUrl,
          editInstructions: '',
          preservedElements: [],
        });
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `restored-sel-msg-${Date.now()}`,
          role: 'assistant',
          content: `Restored your selected design "${design.title}".`,
          artifacts: [restoredArtifact],
          createdAt: new Date().toISOString(),
        },
      ]);
      setInspectorTab('studio');
      setMobileInspectorOpen(false);
    },
    [toLandscapeOptionFromSelected, activeCity, activeLightCondition]
  );

  const handleBookSelectedDesign = useCallback(
    (design: PersistedSelectedDesign) => {
      if (design.generationId) {
        activeDraftIdRef.current = design.generationId;
        setActiveDraftId(design.generationId);
      }
      const option = toLandscapeOptionFromSelected(design);
      setMobileInspectorOpen(false);
      setFinalizingTarget({
        option,
        city: design.city || activeCity,
      });
    },
    [toLandscapeOptionFromSelected, activeCity]
  );

  const handleDeleteSelectedDesign = useCallback((id: string) => {
    setSelectedDesigns((prev) => prev.filter((item) => item.id !== id));
    if (visitorIdRef.current) {
      void deleteSelectedDesignFromDb(visitorIdRef.current, id).catch(() => {});
    }
  }, []);

  const handleDeleteSavedDesign = useCallback(
    (id: string) => {
      persistSavedDesigns(savedDesigns.filter((item) => item.id !== id));
      if (visitorIdRef.current) {
        void deleteSavedDesignFromDb(visitorIdRef.current, id).catch(() => {});
      }
    },
    [savedDesigns, persistSavedDesigns]
  );

  const handleResetCanvas = () => {
    setMessages([]);
    setInspectedBeforeAfter(null);
    setLatestDesignPlan(null);
    setActiveSelectedOption(null);
    setPendingUploadDataUrl(null);
  };

  const selectedSample =
    SAMPLE_SPACES.find((s) => s.id === selectedSampleId) || null;

  if (authUser?.role === 'owner' && !ownerPreviewCustomerStudio) {
    return (
      <>
        <OwnerConsole
          user={authUser}
          onOpenCustomerStudio={() => setOwnerPreviewCustomerStudio(true)}
          onOpenWhatsApp={() => setWhatsAppHubOpen(true)}
          onOpenAccount={() => setAccountDrawerOpen(true)}
          onLogout={() => void handleLogout()}
        />

        {loginModalOpen && (
          <PhoneLoginModal
            deployment={deployment}
            mode={authMode}
            smsProvider={smsProvider}
            devTestOtpHint={devTestOtpHint}
            testAccounts={testAccounts}
            onClose={() => setLoginModalOpen(false)}
            onAuthenticated={handleAuthenticated}
          />
        )}

        {accountDrawerOpen && (
          <AccountDrawerModal
            user={authUser}
            deployment={deployment}
            authMode={authMode}
            onClose={() => setAccountDrawerOpen(false)}
            onUserUpdated={handleUserUpdated}
            onLogout={() => void handleLogout()}
            onOpenWhatsApp={() => {
              setAccountDrawerOpen(false);
              setWhatsAppHubOpen(true);
            }}
          />
        )}

        {whatsAppHubOpen && (
          <WhatsAppHubModal
            user={authUser}
            onClose={() => setWhatsAppHubOpen(false)}
            onMessageSent={handleWhatsAppMessageSent}
          />
        )}
      </>
    );
  }

  if (authUser?.role === 'gardener' && !gardenerPreviewCustomerStudio) {
    return (
      <>
        <GardenerConsole
          user={authUser}
          onOpenCustomerStudio={() => setGardenerPreviewCustomerStudio(true)}
          onOpenWhatsApp={() => setWhatsAppHubOpen(true)}
          onOpenAccount={() => setAccountDrawerOpen(true)}
          onLogout={() => void handleLogout()}
        />

        {loginModalOpen && (
          <PhoneLoginModal
            deployment={deployment}
            mode={authMode}
            smsProvider={smsProvider}
            devTestOtpHint={devTestOtpHint}
            testAccounts={testAccounts}
            onClose={() => setLoginModalOpen(false)}
            onAuthenticated={handleAuthenticated}
          />
        )}

        {accountDrawerOpen && (
          <AccountDrawerModal
            user={authUser}
            deployment={deployment}
            authMode={authMode}
            onClose={() => setAccountDrawerOpen(false)}
            onUserUpdated={handleUserUpdated}
            onLogout={() => void handleLogout()}
            onOpenWhatsApp={() => {
              setAccountDrawerOpen(false);
              setWhatsAppHubOpen(true);
            }}
          />
        )}

        {whatsAppHubOpen && (
          <WhatsAppHubModal
            user={authUser}
            onClose={() => setWhatsAppHubOpen(false)}
            onMessageSent={handleWhatsAppMessageSent}
          />
        )}
      </>
    );
  }

  if (authUser?.role === 'tech' && !techPreviewCustomerStudio) {
    return (
      <>
        <TechConsole
          user={authUser}
          onOpenCustomerStudio={() => setTechPreviewCustomerStudio(true)}
          onOpenSampleInStudio={(sample) => {
            setTechPreviewCustomerStudio(true);
            void handleLoadSample(sample);
          }}
          onOpenWhatsApp={() => setWhatsAppHubOpen(true)}
          onOpenAccount={() => setAccountDrawerOpen(true)}
          onLogout={() => void handleLogout()}
        />

        {loginModalOpen && (
          <PhoneLoginModal
            deployment={deployment}
            mode={authMode}
            smsProvider={smsProvider}
            devTestOtpHint={devTestOtpHint}
            testAccounts={testAccounts}
            onClose={() => setLoginModalOpen(false)}
            onAuthenticated={handleAuthenticated}
          />
        )}

        {accountDrawerOpen && (
          <AccountDrawerModal
            user={authUser}
            deployment={deployment}
            authMode={authMode}
            onClose={() => setAccountDrawerOpen(false)}
            onUserUpdated={handleUserUpdated}
            onLogout={() => void handleLogout()}
            onOpenWhatsApp={() => {
              setAccountDrawerOpen(false);
              setWhatsAppHubOpen(true);
            }}
          />
        )}

        {whatsAppHubOpen && (
          <WhatsAppHubModal
            user={authUser}
            onClose={() => setWhatsAppHubOpen(false)}
            onMessageSent={handleWhatsAppMessageSent}
          />
        )}
      </>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[#F6F4EE]">
      {/* Hidden File Input (Single Upload Entry at Top-Right) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) void handleFilesSelection(files);
          e.target.value = '';
        }}
      />

      {/* Top Navigation Bar */}
      <header className="relative z-30 flex h-14 sm:h-16 shrink-0 items-center justify-between gap-1.5 sm:gap-2 border-b border-[#E4DFD4] bg-[#FAF8F4]/95 px-2.5 sm:px-6 backdrop-blur-sm">
        {/* Zone 1: Brand */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink">
          <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-[#1B3B2B] text-[#FAF8F4]">
            <Leaf className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
          </div>
          <div className="leading-none min-w-0">
            <span className="font-display block text-[15px] sm:text-lg font-semibold tracking-tight text-[#181C18] whitespace-nowrap truncate">
              AI Scape
            </span>
            <p className="text-[11px] text-[#6B746C] hidden md:block mt-0.5 whitespace-nowrap">
              Balcony &amp; Interior Garden Architect
            </p>
          </div>
        </div>

        {/* Zone 2: Primary Top Navigation (Saved stays at the top; Orders moved under Profile dropdown) */}
        <nav className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-auto sm:ml-0">
          {(authUser?.role === 'owner' && ownerPreviewCustomerStudio) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOwnerPreviewCustomerStudio(false)}
              className="whitespace-nowrap shrink-0 hidden sm:inline-flex"
            >
              Owner Console
            </Button>
          )}
          {(authUser?.role === 'gardener' && gardenerPreviewCustomerStudio) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setGardenerPreviewCustomerStudio(false)}
              className="whitespace-nowrap shrink-0 hidden sm:inline-flex"
            >
              Gardener App
            </Button>
          )}
          {(authUser?.role === 'tech' && techPreviewCustomerStudio) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setTechPreviewCustomerStudio(false)}
              className="whitespace-nowrap shrink-0 hidden sm:inline-flex"
            >
              Tech Console
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setInspectorTab('saved');
              setMobileInspectorOpen(true);
            }}
            aria-label={`Drafts (${generationHistory.length})`}
            className="h-9 sm:min-h-[34px] px-2 sm:px-3 whitespace-nowrap shrink-0"
          >
            <Bookmark className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Drafts ({generationHistory.length})</span>
            <span className="sm:hidden text-[11px] font-mono-tabular">{generationHistory.length}</span>
          </Button>
          {messages.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleResetCanvas}
              title="Start fresh canvas"
              className="whitespace-nowrap shrink-0 hidden md:inline-flex"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>New Canvas</span>
            </Button>
          )}
        </nav>

        {/* Zone 3: Far Top Right — Mobile Site Settings + Sign In / User Profile Dropdown (No Upload Photo here) */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Button
            type="button"
            size="iconSm"
            variant="outline"
            className="lg:hidden h-9 w-9 shrink-0"
            onClick={() => {
              setInspectorTab('studio');
              setMobileInspectorOpen((o) => !o);
            }}
            aria-label="Open city and environmental settings"
          >
            <PanelRight className="h-4 w-4" />
          </Button>

          {authUser ? (
            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                aria-label={`${authUser.name} account menu`}
                className="inline-flex min-h-[40px] sm:min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DFD9CC] bg-white px-2.5 sm:px-3 text-xs font-medium text-[#181C18] hover:border-[#1B3B2B] hover:bg-[#F3F6F4] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1B3B2B] text-[11px] font-semibold text-[#FAF8F4]">
                  {(authUser.name?.trim()?.charAt(0) || 'U').toUpperCase()}
                </span>
                <span className="hidden sm:inline max-w-[120px] truncate">
                  {authUser.name.split(' ')[0]}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#6B746C] transition-transform ${profileMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  aria-label="User profile menu"
                  className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-2xl border border-[#DFD9CC] bg-[#FAF8F4] shadow-xl"
                >
                  <div className="border-b border-[#E8E3D9] bg-white px-4 py-3">
                    <p className="text-sm font-semibold text-[#181C18] truncate">
                      {authUser.name}
                    </p>
                    <p className="text-[11px] text-[#6B746C] truncate mt-0.5 capitalize">
                      {authUser.role} · {authUser.phone}
                    </p>
                  </div>

                  <div className="p-1.5 space-y-0.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setInspectorTab('orders');
                        setMobileInspectorOpen(true);
                      }}
                      className="flex w-full min-h-[42px] items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#181C18] hover:bg-[#EFECE4] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <ClipboardCheck className="h-4 w-4 text-[#1B3B2B]" />
                        Orders
                      </span>
                      <span className="font-mono-tabular text-[11px] text-[#5B635C]">
                        {workOrders.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setInspectorTab('saved');
                        setMobileInspectorOpen(true);
                      }}
                      className="flex w-full min-h-[42px] items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#181C18] hover:bg-[#EFECE4] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Bookmark className="h-4 w-4 text-[#1B3B2B]" />
                        Drafts
                      </span>
                      <span className="font-mono-tabular text-[11px] text-[#5B635C]">
                        {generationHistory.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setWhatsAppHubOpen(true);
                      }}
                      className="flex w-full min-h-[42px] items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#181C18] hover:bg-[#EFECE4] cursor-pointer"
                    >
                      <MessageCircle className="h-4 w-4 text-[#1B3B2B]" />
                      WhatsApp Hub
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setAccountDrawerOpen(true);
                      }}
                      className="flex w-full min-h-[42px] items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#181C18] hover:bg-[#EFECE4] cursor-pointer"
                    >
                      <Settings2 className="h-4 w-4 text-[#1B3B2B]" />
                      Profile &amp; Account
                    </button>

                    {authUser.role === 'owner' && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          setOwnerPreviewCustomerStudio(false);
                        }}
                        className="flex w-full min-h-[42px] items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1B3B2B] hover:bg-[#EFECE4] cursor-pointer"
                      >
                        <Sparkles className="h-4 w-4" />
                        Owner Console
                      </button>
                    )}

                    {authUser.role === 'gardener' && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          setGardenerPreviewCustomerStudio(false);
                        }}
                        className="flex w-full min-h-[42px] items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1B3B2B] hover:bg-[#EFECE4] cursor-pointer"
                      >
                        <Sparkles className="h-4 w-4" />
                        Gardener App
                      </button>
                    )}

                    {authUser.role === 'tech' && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          setTechPreviewCustomerStudio(false);
                        }}
                        className="flex w-full min-h-[42px] items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1B3B2B] hover:bg-[#EFECE4] cursor-pointer"
                      >
                        <Sparkles className="h-4 w-4" />
                        Tech Console
                      </button>
                    )}

                    <div className="my-1 border-t border-[#E8E3D9]" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleLogout()}
                      className="flex w-full min-h-[42px] items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#8C3325] hover:bg-[#FDF2F0] cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => setLoginModalOpen(true)}
              aria-label="Sign In"
              className="h-9 min-h-[36px] gap-1.5 px-2.5 sm:px-3.5 text-xs whitespace-nowrap shrink-0"
            >
              <UserRound className="h-4 w-4 shrink-0" />
              <span>Sign In</span>
            </Button>
          )}
        </div>
      </header>

      {/* Customer Invoice Email Nudge Banner */}
      {authUser &&
        authUser.role === 'customer' &&
        !authUser.email &&
        !emailNudgeDismissed && (
          <CustomerEmailNudge
            user={authUser}
            onEmailSaved={handleUserUpdated}
            onDismiss={() => setEmailNudgeDismissed(true)}
          />
        )}

      {/* Subtle Persona Context Bar for Owner, Gardener & Tech */}
      {authUser && (authUser.role === 'owner' || authUser.role === 'gardener' || authUser.role === 'tech') && (
        <div className="border-b border-[#D8E2DA] bg-[#F2F6F3] px-4 py-2 sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs text-[#1B3B2B]">
            <span>
              Signed in as{' '}
              <strong className="font-semibold capitalize">
                {authUser.role}
              </strong>{' '}
              ({authUser.name} · {authUser.phone})
              {authUser.role === 'owner'
                ? ' — previewing the customer-facing landscape studio.'
                : authUser.role === 'tech'
                ? ' — previewing the customer studio from your tech catalog account.'
                : ' — gardener field portal workflows will plug directly into this authenticated session.'}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              {authUser.role === 'owner' && (
                <button
                  type="button"
                  onClick={() => setOwnerPreviewCustomerStudio(false)}
                  className="rounded-md bg-[#1B3B2B] px-2.5 py-1 font-semibold text-white hover:bg-[#244E39] cursor-pointer whitespace-nowrap"
                >
                  Back to Owner Console
                </button>
              )}
              {authUser.role === 'tech' && (
                <button
                  type="button"
                  onClick={() => setTechPreviewCustomerStudio(false)}
                  className="rounded-md bg-[#1B3B2B] px-2.5 py-1 font-semibold text-white hover:bg-[#244E39] cursor-pointer whitespace-nowrap"
                >
                  Back to Tech Console
                </button>
              )}
              <button
                type="button"
                onClick={() => setWhatsAppHubOpen(true)}
                className="font-semibold hover:underline cursor-pointer whitespace-nowrap"
              >
                WhatsApp Hub
              </button>
              <button
                type="button"
                onClick={() => setAccountDrawerOpen(true)}
                className="font-semibold hover:underline cursor-pointer whitespace-nowrap"
              >
                {authUser.role === 'owner' ? 'Accounts & Profile' : 'Profile'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Split-Screen Studio Body */}
      <div className="grid flex-1 min-h-0 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Left / Main Conversational Canvas */}
        <main className="flex min-h-0 flex-col bg-[#F6F4EE]">
          <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            <div className="mx-auto max-w-4xl space-y-6">
              {messages.length === 0 ? (
                /* Dedicated Center Stage: Upload Place Photo OR Start From Selected Sample */
                <div className="py-4 sm:py-8 space-y-6">
                  <div className="space-y-2.5 text-center sm:text-left">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C25E3A]">
                      Interactive Landscape Studio
                    </p>
                    <h1 className="font-display text-2xl sm:text-4xl font-medium tracking-tight text-[#181C18] leading-[1.15]">
                      Compare 9 pictorial layout options on your space.
                    </h1>
                    <p className="max-w-2xl text-sm leading-relaxed text-[#525B53]">
                      Take a photo with your camera or upload a picture below,
                      and set your city and environmental conditions in the side
                      panel to begin landscaping.
                    </p>
                  </div>

                  {activeImageDataUrl ? (
                    /* Selected, Captured, or Uploaded Space Photo Ready in Center */
                    <section className="overflow-hidden rounded-2xl border border-[#DFD9CC] bg-white shadow-2xs">
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#ECE7DD]">
                        <img
                          src={activeImageDataUrl}
                          alt={
                            selectedSample
                              ? selectedSample.label
                              : activeImageSource === 'camera'
                                ? 'Captured space photo ready for landscaping'
                                : 'Place photo ready for landscaping'
                          }
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-x-2 top-2 sm:inset-x-auto sm:right-3 sm:top-3 flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="subtle"
                            onClick={() => setCameraOpen(true)}
                            className="bg-white/95 text-[#181C18] shadow-xs hover:bg-white min-h-[36px] px-2.5 sm:px-3 whitespace-nowrap"
                          >
                            <Camera className="h-3.5 w-3.5 shrink-0" />
                            <span className="sm:hidden">
                              {activeImageSource === 'camera' ? 'Retake' : 'Camera'}
                            </span>
                            <span className="hidden sm:inline">
                              {activeImageSource === 'camera'
                                ? 'Retake Photo'
                                : 'Take Photo'}
                            </span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="subtle"
                            onClick={() => fileInputRef.current?.click()}
                            className="bg-white/95 text-[#181C18] shadow-xs hover:bg-white min-h-[36px] px-2.5 sm:px-3 whitespace-nowrap"
                          >
                            <ImagePlus className="h-3.5 w-3.5 shrink-0" />
                            <span className="sm:hidden">Change</span>
                            <span className="hidden sm:inline">Change Photo</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="subtle"
                            onClick={() => {
                              setActiveImageDataUrl(null);
                              setExtraSpacePhotos([]);
                              setPendingUploadDataUrl(null);
                              setSelectedSampleId(null);
                              setActiveImageSource(null);
                              activeUploadedPhotoIdRef.current = null;
                            }}
                            className="bg-white/95 text-[#181C18] shadow-xs hover:bg-white min-h-[36px] px-2.5 sm:px-3 whitespace-nowrap"
                          >
                            <X className="h-3.5 w-3.5 shrink-0" />
                            Clear
                          </Button>
                        </div>
                        <span className="absolute bottom-2 left-2 rounded-md bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
                          Angle 1 (Primary)
                          {extraSpacePhotos.length > 0
                            ? ` · ${extraSpacePhotos.length + 1} photos combined`
                            : ''}
                        </span>
                      </div>

                      {/* Multi-Angle Photo Strip (up to 4 perspectives of the same space) */}
                      <div className="flex items-center gap-2 overflow-x-auto border-t border-[#ECE7DD] bg-white px-4 py-2.5">
                        <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border-2 border-[#1B3B2B]">
                          <img
                            src={activeImageDataUrl}
                            alt="Angle 1 (Primary)"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute bottom-0 inset-x-0 bg-[#1B3B2B]/85 text-center text-[9px] font-semibold text-white">
                            Primary
                          </span>
                        </div>

                        {extraSpacePhotos.map((url, idx) => (
                          <div
                            key={`extra-${idx}`}
                            className="group relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-[#D8D1C4]"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                const previousPrimary = activeImageDataUrl;
                                setActiveImageDataUrl(url);
                                setPendingUploadDataUrl(url);
                                setExtraSpacePhotos((prev) => {
                                  const next = [...prev];
                                  next[idx] = previousPrimary;
                                  return next;
                                });
                              }}
                              title="Make primary angle"
                              className="h-full w-full cursor-pointer"
                            >
                              <img
                                src={url}
                                alt={`Angle ${idx + 2}`}
                                className="h-full w-full object-cover"
                              />
                              <span className="absolute bottom-0 inset-x-0 bg-black/65 text-center text-[9px] font-medium text-white">
                                Angle {idx + 2}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove angle ${idx + 2}`}
                              onClick={() =>
                                setExtraSpacePhotos((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                )
                              }
                              className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/75 text-white hover:bg-[#B9382C] cursor-pointer"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        ))}

                        {extraSpacePhotos.length < 3 && (
                          <>
                            <button
                              type="button"
                              onClick={() => setCameraOpen(true)}
                              className="flex h-12 shrink-0 items-center gap-1 rounded-lg border border-dashed border-[#8FA496] bg-[#F3F7F4] px-2.5 text-[11px] font-medium text-[#1B3B2B] hover:border-[#1B3B2B] cursor-pointer whitespace-nowrap"
                            >
                              <Camera className="h-3.5 w-3.5" />
                              + Angle
                            </button>
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="flex h-12 shrink-0 items-center gap-1 rounded-lg border border-dashed border-[#CFC9BC] bg-[#FAF8F4] px-2.5 text-[11px] font-medium text-[#434B44] hover:border-[#1B3B2B] cursor-pointer whitespace-nowrap"
                            >
                              <ImagePlus className="h-3.5 w-3.5" />
                              + Upload
                            </button>
                          </>
                        )}
                      </div>

                      <div className="space-y-3 border-t border-[#ECE7DD] bg-[#FAF8F4] px-5 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-semibold text-[#181C18]">
                              {selectedSample
                                ? `${selectedSample.label} (Sample)`
                                : activeImageSource === 'camera'
                                  ? 'Captured Space Photo'
                                  : 'Uploaded Space Photo'}
                            </p>
                            <p className="text-xs text-[#5B635C]">
                              {activeCity} · {activeLightCondition} ·{' '}
                              {(() => {
                                const pKey = activeUploadedPhotoIdRef.current || selectedSampleId || (activeImageDataUrl ? activeImageDataUrl.slice(-48) : 'photo_current');
                                const pass = designPasses.find((p) => p.photoKey === pKey && p.status === 'active');
                                const freeOffer = publicOffers.find((o) => o.waiveDesignPassFee && o.remainingRedemptions > 0);
                                if (!pass) {
                                  if (freeOffer) {
                                    return `${freeOffer.badgeLabel || 'Free Design Offer'} · ${freeOffer.remainingRedemptions}/${freeOffer.maxTotalRedemptions} left (${PRICING_POLICY.freeModificationsPerPhoto} free AI edits)`;
                                  }
                                  return `₹${PRICING_POLICY.designPassFeeInr} Design Pass (100% refunded on booking · ${PRICING_POLICY.freeModificationsPerPhoto} free AI edits)`;
                                }
                                if (pass.unlimitedModifications) {
                                  return `Design Pass active · Unlimited AI edits · ${pass.feePaid > 0 ? `₹${pass.feePaid} refundable` : 'Free offer'}`;
                                }
                                const rem = Math.max(0, pass.freeModificationsLimit + pass.extraModificationsPurchased - pass.modificationsUsed);
                                return `Design Pass active · ${rem} AI edit${rem === 1 ? '' : 's'} left · ${pass.feePaid > 0 ? `₹${pass.feePaid} refundable` : 'Free offer'}`;
                              })()}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {(() => {
                              const pKey = activeUploadedPhotoIdRef.current || selectedSampleId || (activeImageDataUrl ? activeImageDataUrl.slice(-48) : 'photo_current');
                              const pass = designPasses.find((p) => p.photoKey === pKey && p.status === 'active');
                              const freeOffer = publicOffers.find((o) => o.waiveDesignPassFee && o.remainingRedemptions > 0);
                              if (!pass) {
                                return (
                                  <Button
                                    type="button"
                                    size="md"
                                    variant="outline"
                                    onClick={() => setDesignPassModalMode('unlock')}
                                    className="whitespace-nowrap shrink-0"
                                  >
                                    {freeOffer
                                      ? `Claim Free Design (${freeOffer.remainingRedemptions} left)`
                                      : `Unlock ₹${PRICING_POLICY.designPassFeeInr} Design Pass`}
                                  </Button>
                                );
                              }
                              return null;
                            })()}
                            <Button
                              type="button"
                              size="md"
                              variant="primary"
                              disabled={isSending}
                              onClick={() =>
                                void sendMessage(
                                  inputValue.trim() ||
                                    selectedSample?.defaultPrompt ||
                                    `Show me 9 distinct pictorial landscaping layout options at once for this photo in ${activeCity} (${buildEnvironmentPromptSummary(environmentConditions)}${spaceDimensions ? `, space size ${formatSpaceDimensionsCompact(spaceDimensions)}` : ''}) with plants, pots, decor materials, and itemized scaping costs.`,
                                  activeImageDataUrl
                                )
                              }
                              className="w-full sm:w-auto min-h-[44px] whitespace-nowrap shrink-0"
                            >
                              <Sparkles className="h-4 w-4" />
                              Start Landscaping · Generate 9 Options
                            </Button>
                          </div>
                        </div>

                        {/* Guided Keywords & Example Specs */}
                        <div className="space-y-2 border-t border-[#E8E3D9] pt-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium text-[#6B746C] mr-1">
                              Add keywords:
                            </span>
                            {CUSTOMER_KEYWORDS.slice(0, 8).map((kw) => (
                              <button
                                key={kw}
                                type="button"
                                onClick={() =>
                                  setInputValue((prev) =>
                                    prev.trim() ? `${prev.trim()}, ${kw}` : kw
                                  )
                                }
                                className="rounded-md border border-[#DCD6C8] bg-white px-2 py-0.5 text-[11px] text-[#3C3933] hover:border-[#1B3B2B] hover:text-[#1B3B2B] cursor-pointer"
                              >
                                + {kw}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-medium text-[#6B746C]">
                              Examples:
                            </span>
                            {CUSTOMER_GUIDED_EXAMPLES.slice(0, 3).map((ex) => (
                              <button
                                key={ex.label}
                                type="button"
                                onClick={() => setInputValue(ex.prompt)}
                                className="text-[11px] font-medium text-[#1B3B2B] underline-offset-2 hover:underline cursor-pointer"
                              >
                                {ex.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </section>
                  ) : (
                    /* Clean Empty Center Camera Capture & Photo Upload Canvas */
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (!centerDragOver) setCenterDragOver(true);
                      }}
                      onDragLeave={(e) => {
                        if (e.currentTarget.contains(e.relatedTarget as Node)) {
                          return;
                        }
                        setCenterDragOver(false);
                      }}
                      onDrop={async (e) => {
                        e.preventDefault();
                        setCenterDragOver(false);
                        const files = e.dataTransfer.files
                          ? Array.from(e.dataTransfer.files)
                          : [];
                        if (files.length > 0) await handleFilesSelection(files);
                      }}
                      className={`flex min-h-[320px] sm:min-h-[370px] flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                        centerDragOver
                          ? 'border-[#1B3B2B] bg-[#EEF3EF]'
                          : 'border-[#CFC9BC] bg-white hover:border-[#1B3B2B] hover:bg-[#FAFBF9]'
                      }`}
                    >
                      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2EE] text-[#1B3B2B]">
                        <Camera className="h-7 w-7" />
                      </div>
                      <h2 className="font-display text-xl sm:text-2xl font-medium text-[#181C18]">
                        Take or upload a photo of your space
                      </h2>
                      <p className="mt-2 max-w-md text-xs sm:text-sm leading-relaxed text-[#5B635C]">
                        Snap a live photo of your balcony, courtyard, patio, or
                        indoor corner—or upload/drop an image from your device.
                      </p>
                      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                        <Button
                          type="button"
                          size="md"
                          variant="primary"
                          onClick={() => setCameraOpen(true)}
                          className="min-h-[44px] whitespace-nowrap"
                        >
                          <Camera className="h-4 w-4" />
                          Take Photo
                        </Button>
                        <Button
                          type="button"
                          size="md"
                          variant="outline"
                          onClick={() => fileInputRef.current?.click()}
                          className="min-h-[44px] whitespace-nowrap"
                        >
                          <ImagePlus className="h-4 w-4" />
                          Upload Photo
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Continue Saved Design Drafts strip on empty workspace */}
                  {generationHistory.some((g) => g.draftStatus !== 'booked') && (
                    <section className="rounded-2xl border border-[#E4DFD4] bg-white p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                            Continue a Design Draft
                          </h3>
                          <p className="mt-0.5 text-xs text-[#6B746C]">
                            Pick up where you left off and keep refining your
                            landscape layout.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setInspectorTab('saved');
                            setMobileInspectorOpen(true);
                          }}
                          className="text-xs font-semibold text-[#1B3B2B] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          View all ({generationHistory.length})
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {generationHistory
                          .filter((g) => g.draftStatus !== 'booked')
                          .slice(0, 3)
                          .map((gen) => {
                            const viewsCount = generatedViews.filter(
                              (v) => v.generationId === gen.id
                            ).length;
                            const updatedMs = gen.updatedAtMs || gen.createdAtMs;
                            const previewSrc =
                              gen.afterImagePreview || gen.beforeImagePreview;
                            return (
                              <div
                                key={gen.id}
                                className="group relative flex flex-col overflow-hidden rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] text-left transition-colors hover:border-[#1B3B2B] hover:bg-white"
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteDraft(gen.id);
                                  }}
                                  aria-label={`Remove draft ${gen.title}`}
                                  title="Delete draft and all its contents"
                                  className="absolute right-2 top-2 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#181C18]/75 text-white shadow-sm backdrop-blur-[2px] transition-colors hover:bg-[#8C4532] cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRestoreGeneration(gen)}
                                  className="flex flex-1 flex-col text-left cursor-pointer"
                                >
                                  {previewSrc && (
                                    <div className="aspect-[16/10] w-full overflow-hidden bg-[#EAE5DC]">
                                      <img
                                        src={previewSrc}
                                        alt={gen.title}
                                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                      />
                                    </div>
                                  )}
                                  <div className={`p-3 space-y-1 ${!previewSrc ? 'pr-10' : ''}`}>
                                    <p className="text-xs font-semibold text-[#181C18] line-clamp-1">
                                      {gen.title}
                                    </p>
                                    <p className="text-[11px] text-[#6B746C] truncate">
                                      {new Date(updatedMs).toLocaleDateString()}
                                      {viewsCount > 0
                                        ? ` · ${viewsCount} ${viewsCount === 1 ? 'view' : 'views'}`
                                        : ''}
                                    </p>
                                    <p className="pt-0.5 text-[11px] font-semibold text-[#1B3B2B]">
                                      Continue Draft →
                                    </p>
                                  </div>
                                </button>
                              </div>
                            );
                          })}
                      </div>
                    </section>
                  )}

                  {/* Mobile / Tablet Quick Site Settings Trigger (Right panel lives in drawer on <lg) */}
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorTab('studio');
                      setMobileInspectorOpen(true);
                    }}
                    className="lg:hidden w-full flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E4DFD4] bg-white px-4 py-3.5 text-left min-h-[52px] hover:border-[#1B3B2B] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-semibold text-[#181C18]">
                        City &amp; Space Environmental Conditions
                      </p>
                      <EnvironmentConditionsStrip
                        city={activeCity}
                        lightCondition={activeLightCondition}
                        conditions={environmentConditions}
                        weather={weatherSnapshot}
                      />
                      {spaceDimensions && (
                        <p className="text-[11px] font-medium text-[#1B3B2B] tabular-nums">
                          Measured: {formatSpaceDimensionsCompact(spaceDimensions)}
                        </p>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B3B2B] whitespace-nowrap shrink-0">
                      <PanelRight className="h-4 w-4" />
                      Edit
                    </span>
                  </button>
                </div>
              ) : (
                /* Active Conversational Stream with Dynamic Artifact Cards */
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={
                      msg.role === 'user'
                        ? 'flex flex-col items-end gap-2'
                        : 'flex flex-col items-start gap-3'
                    }
                  >
                    {msg.role === 'user' ? (
                      <div className="max-w-[85%] rounded-2xl bg-[#1B3B2B] px-4 py-3 text-sm leading-relaxed text-[#FAF8F4] shadow-xs space-y-2.5">
                        {msg.imageUrl && (
                          <img
                            src={msg.imageUrl}
                            alt="Uploaded space"
                            className="max-h-56 w-auto rounded-xl object-cover border border-white/15"
                          />
                        )}
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    ) : (
                      <div className="w-full space-y-3">
                        {/* Assistant Header & Narrative */}
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E7ECE8] text-[#1B3B2B]">
                            <Sparkles className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0 flex-1 space-y-2">
                            {msg.error ? (
                              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
                                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                <span>{msg.error}</span>
                              </div>
                            ) : (
                              <p className="text-sm leading-relaxed text-[#222822] whitespace-pre-wrap">
                                {msg.content}
                              </p>
                            )}

                            {/* Executed Tool Summary Strip */}
                            {msg.toolTraces && msg.toolTraces.length > 0 && (
                              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#5B635C]">
                                {msg.toolTraces.map((trace, i) => (
                                  <span
                                    key={`${trace.name}-${i}`}
                                    className="inline-flex items-center gap-1"
                                  >
                                    {trace.status === 'success' ? (
                                      <CheckCircle2 className="h-3 w-3 text-[#216342]" />
                                    ) : (
                                      <AlertCircle className="h-3 w-3 text-[#B9382C]" />
                                    )}
                                    <span>{trace.summary}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Dynamic Artifact Cards Rendered Directly in Chat Stream */}
                        {msg.artifacts && msg.artifacts.length > 0 && (
                          <div className="space-y-4 sm:pl-10">
                            {msg.artifacts.map((artifact) => {
                              if (artifact.type === 'landscape_options') {
                                return (
                                  <LandscapeOptionsGallery
                                    key={artifact.id}
                                    artifact={artifact}
                                    environmentConditions={environmentConditions}
                                    onEnvironmentChange={handleUpdateEnvironmentConditions}
                                    onSelectAndFinalize={(option, city) => {
                                      const genId = artifactToGenerationIdRef.current[artifact.id];
                                      if (genId) {
                                        activeDraftIdRef.current = genId;
                                        setActiveDraftId(genId);
                                      }
                                      setFinalizingTarget({ option, city });
                                    }}
                                    onOptionsUpdated={
                                      handleUpdateGalleryOptions
                                    }
                                    onSelectOption={handleSelectGalleryOption}
                                    selectedDesigns={selectedDesigns}
                                    onRestoreSelectedDesign={handleRestoreSelectedDesign}
                                    onDeleteSelectedDesign={handleDeleteSelectedDesign}
                                    onInspectOptionBeforeAfter={(ba) => {
                                      setInspectedBeforeAfter(ba);
                                      setInspectorTab('studio');
                                    }}
                                    onRedesignWithPlants={(plantNames, conds, replaceArtifactId) => {
                                      const cleanedPlants = Array.from(
                                        new Set(
                                          plantNames
                                            .map((n) => n.trim())
                                            .filter(Boolean)
                                        )
                                      ).slice(0, 12);
                                      const envSummary = buildEnvironmentPromptSummary(
                                        conds,
                                        cleanedPlants
                                      );
                                      const mustIncludeText =
                                        cleanedPlants.length > 0
                                          ? ` EVERY layout MUST prominently include these exact selected plants: ${cleanedPlants.join(', ')}.`
                                          : '';
                                      void sendMessage(
                                        `Generate updated pictorial landscaping layout options for this space in ${artifact.city || activeCity} using ${envSummary}.${mustIncludeText} Include matching pots, care materials, and itemized scaping costs.`,
                                        activeImageDataUrl || undefined,
                                        {
                                          requiredPlants: cleanedPlants,
                                          environmentConditions: conds,
                                          replaceArtifactId,
                                        }
                                      );
                                    }}
                                    onRequestModify={(opt) => {
                                      const pKey =
                                        activeUploadedPhotoIdRef.current ||
                                        selectedSampleId ||
                                        (activeImageDataUrl ? activeImageDataUrl.slice(-48) : 'photo_current');
                                      const activePass = designPasses.find(
                                        (p) => p.photoKey === pKey && p.status === 'active'
                                      );
                                      if (
                                        activePass &&
                                        !activePass.unlimitedModifications &&
                                        activePass.modificationsUsed >=
                                          activePass.freeModificationsLimit +
                                            activePass.extraModificationsPurchased
                                      ) {
                                        setDesignPassModalMode('upgrade_mods');
                                        return;
                                      }
                                      setInputValue(
                                        `Modify Option 0${opt.optionNumber} (${opt.title}): `
                                      );
                                      textareaRef.current?.focus();
                                    }}
                                  />
                                );
                              }
                              if (artifact.type === 'before_after') {
                                return (
                                  <BeforeAfterSlider
                                    key={artifact.id}
                                    artifact={artifact}
                                    onInspect={(a) => {
                                      setInspectedBeforeAfter(a);
                                      setInspectorTab('studio');
                                    }}
                                  />
                                );
                              }
                              if (artifact.type === 'design_plan') {
                                return (
                                  <CostBreakdownTable
                                    key={artifact.id}
                                    artifact={artifact}
                                    isSaved={
                                      Boolean(savedPlanIds[artifact.id]) ||
                                      savedDesigns.some(
                                        (s) => s.designPlan?.id === artifact.id
                                      )
                                    }
                                    onSave={(plan) =>
                                      handleSaveDesignSnapshot(plan)
                                    }
                                  />
                                );
                              }
                              return null;
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}

              {/* Active AI Tool Execution Loading Card */}
              {isSending && (
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E7ECE8] text-[#1B3B2B]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  </div>
                  <div className="rounded-2xl border border-[#E4DFD4] bg-white px-4 py-3 text-xs text-[#4E574F] shadow-2xs">
                    {loadingStage}
                  </div>
                </div>
              )}

              <div ref={bottomAnchorRef} />
            </div>
          </div>

          {/* Sticky Conversational Composer */}
          <div className="shrink-0 border-t border-[#E4DFD4] bg-[#FAF8F4] px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:px-8 sm:py-3.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="mx-auto max-w-4xl space-y-2.5"
            >
              {/* Attached Photo Preview Strip (shown when attaching a photo mid-conversation) */}
              {messages.length > 0 && pendingUploadDataUrl && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E4DFD4] bg-white p-2 pr-3">
                  <img
                    src={pendingUploadDataUrl}
                    alt="Ready to send"
                    className="h-12 w-16 rounded-lg object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#181C18]">
                      {activeImageSource === 'camera'
                        ? 'Captured space photo attached'
                        : 'Space photo attached'}
                    </p>
                    <p className="text-[11px] text-[#6B746C] truncate">
                      Generate all 9 pictorial layout options at once, or add
                      custom preferences below
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={isSending}
                    onClick={() =>
                      void sendMessage(
                        inputValue.trim() ||
                          `Show me 9 distinct pictorial landscaping layout options at once for this uploaded photo in ${activeCity} (${activeLightCondition}) with plants, pots, decor materials, and itemized scaping costs.`
                      )
                    }
                    className="text-xs shrink-0 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Generate 9 Layout Options
                  </Button>
                  <button
                    type="button"
                    onClick={() => setPendingUploadDataUrl(null)}
                    aria-label="Detach photo"
                    className="rounded-md p-1 text-[#6B746C] hover:bg-[#EFECE4] hover:text-[#181C18] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Subtle Draft Auto-Save Notice */}
              {draftNotice && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#D8E2DA] bg-[#F2F6F3] px-3 py-1.5 text-[11px] font-medium text-[#1B3B2B]">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {draftNotice}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorTab('saved');
                      setMobileInspectorOpen(true);
                    }}
                    className="font-semibold underline underline-offset-2 hover:opacity-80 cursor-pointer"
                  >
                    View Drafts
                  </button>
                </div>
              )}

              {/* Voice Dictation Status / Error Strip */}
              {(dictationState !== 'idle' || dictationError) && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    dictationError
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : dictationState === 'recording'
                        ? 'border-[#C25E3A] bg-[#FDF4F0] text-[#8F3E21]'
                        : 'border-[#D8E2DA] bg-[#F2F6F3] text-[#1B3B2B]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {dictationState === 'recording' ? (
                      <Mic className="h-3.5 w-3.5 shrink-0 animate-pulse text-[#C25E3A]" />
                    ) : dictationState === 'transcribing' ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate font-medium">
                      {dictationState === 'recording'
                        ? 'Listening (you can speak in your local language)... release mic to insert text'
                        : dictationState === 'transcribing'
                          ? 'Transcribing speech into chat box...'
                          : dictationError}
                    </span>
                  </div>
                  {dictationError && (
                    <button
                      type="button"
                      onClick={() => setDictationError(null)}
                      className="rounded p-0.5 hover:bg-red-100 cursor-pointer"
                      aria-label="Dismiss voice notice"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2">
                {/* Compact Voice Icon Control (Press & Hold) */}
                <button
                  type="button"
                  disabled={isSending || dictationState === 'transcribing'}
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    e.preventDefault();
                    void startDictation();
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                      e.preventDefault();
                      void startDictation();
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      stopDictationAndTranscribe();
                    }
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl shadow-sm select-none touch-none transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    dictationState === 'recording'
                      ? 'bg-[#B9382C] text-white scale-105 ring-4 ring-[#C25E3A]/30'
                      : dictationState === 'transcribing'
                        ? 'bg-[#1B3B2B] text-white'
                        : 'bg-[#C25E3A] text-white hover:bg-[#AE5130]'
                  }`}
                  title={
                    dictationState === 'recording'
                      ? 'Listening… Release to transcribe'
                      : dictationState === 'transcribing'
                        ? 'Transcribing speech…'
                        : 'Hold to speak in any local language'
                  }
                  aria-label="Hold to speak your landscaping request in any local language"
                >
                  {dictationState === 'transcribing' ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Mic
                      className={`h-5 w-5 ${dictationState === 'recording' ? 'animate-pulse' : ''}`}
                    />
                  )}
                </button>

                {/* Text Box & Send */}
                <Textarea
                  ref={textareaRef}
                  rows={1}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  placeholder={
                    dictationState === 'recording'
                      ? 'Listening… release mic to finish'
                      : dictationState === 'transcribing'
                        ? 'Transcribing your voice...'
                        : activeImageDataUrl
                          ? 'Describe style, plants, budget — or hold mic...'
                          : 'Hold mic to speak or type your ideas...'
                  }
                  className="min-h-[44px] max-h-32 flex-1 bg-white/90 text-base sm:text-sm"
                />

                <Button
                  type="submit"
                  size="icon"
                  variant="primary"
                  disabled={
                    isSending || (!inputValue.trim() && !pendingUploadDataUrl)
                  }
                  className="h-[44px] w-[44px] shrink-0 rounded-xl"
                  aria-label="Send design prompt"
                >
                  {isSending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4" />
                  )}
                </Button>
              </div>

              <div className="hidden sm:flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B746C]">
                <EnvironmentConditionsStrip
                  city={activeCity}
                  lightCondition={activeLightCondition}
                  conditions={environmentConditions}
                  weather={weatherSnapshot}
                  className="text-[11px]"
                />
                <span>
                  Press &amp; hold the <strong className="text-[#C25E3A]">mic icon</strong> to speak in any language
                </span>
              </div>
            </form>
          </div>
        </main>

        {/* Right Side Studio Panel (Desktop — Always Site & Environmental Conditions, no tabs) */}
        <div className="hidden lg:block min-h-0">
          <StudioWorkspacePanel
            panelMode="site"
            envSavedToProfile={Boolean(authUser)}
            weatherSnapshot={weatherSnapshot}
            weatherLoading={weatherLoading}
            weatherError={weatherError}
            autoFilledEnvFields={autoFilledEnvFields}
            onAutoDetectWeather={() =>
              void applyWeatherForLocation(activeCity, activeCoordinates)
            }
            activeImageDataUrl={activeImageDataUrl}
            hasConversation={messages.length > 0}
            activeCity={activeCity}
            activeCoordinates={activeCoordinates}
            activeLightCondition={activeLightCondition}
            environmentConditions={environmentConditions}
            spaceDimensions={spaceDimensions}
            additionalImageUrls={extraSpacePhotos}
            locatingGps={locatingGps}
            inspectedBeforeAfter={inspectedBeforeAfter}
            latestDesignPlan={latestDesignPlan}
            savedDesigns={savedDesigns}
            workOrders={workOrders}
            generationHistory={generationHistory}
            uploadedPhotos={uploadedPhotos}
            selectedDesigns={selectedDesigns}
            generatedViews={generatedViews}
            onOpenSaved={() => {
              setInspectorTab('saved');
              setMobileInspectorOpen(true);
            }}
            onCityChange={(city, coords) => {
              setActiveCity(city);
              if (coords !== undefined) {
                setActiveCoordinates(coords);
              }
            }}
            onLocationSelected={handleLocationSelected}
            onLightChange={handleLightConditionChange}
            onEnvironmentChange={handleUpdateEnvironmentConditions}
            onSpaceDimensionsChange={handleUpdateSpaceDimensions}
            onDetectGps={handleDetectGps}
            onClearImage={() => {
              setActiveImageDataUrl(null);
              setExtraSpacePhotos([]);
              setPendingUploadDataUrl(null);
              setSelectedSampleId(null);
              setActiveImageSource(null);
              activeUploadedPhotoIdRef.current = null;
            }}
            isCurrentDesignSaved={isCurrentDesignSaved}
            onSaveCurrentDesign={() => handleSaveDesignSnapshot()}
            onLoadSavedDesign={handleRestoreSavedDesign}
            onDeleteSavedDesign={handleDeleteSavedDesign}
            onRestoreGeneration={handleRestoreGeneration}
            onDeleteDraft={handleDeleteDraft}
            activeDraftId={activeDraftId}
            onReuseUploadedPhoto={handleReuseUploadedPhoto}
            onDeleteUploadedPhoto={handleDeleteUploadedPhoto}
            onRestoreSelectedDesign={handleRestoreSelectedDesign}
            onBookSelectedDesign={handleBookSelectedDesign}
            onDeleteSelectedDesign={handleDeleteSelectedDesign}
            onInspectWorkOrder={(order) => setViewingWorkOrder(order)}
            onLeaveFeedback={(order) => setFeedbackOrder(order)}
            onQuickPrompt={(prompt) => void sendMessage(prompt)}
            isSending={isSending}
          />
        </div>
      </div>

      {/* Slide-Over Drawer for Saved Designs (all screens), Orders (from profile menu), and Mobile Site Settings */}
      {mobileInspectorOpen && (
        <div
          className={`fixed inset-0 z-40 flex justify-end bg-[#181C18]/45 backdrop-blur-[1px] ${
            inspectorTab === 'studio' ? 'lg:hidden' : ''
          }`}
          onClick={() => setMobileInspectorOpen(false)}
        >
          <div
            className="relative h-full w-[94vw] max-w-md bg-[#FAF8F4] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <StudioWorkspacePanel
              panelMode={
                inspectorTab === 'orders'
                  ? 'orders'
                  : inspectorTab === 'saved'
                    ? 'saved'
                    : 'site'
              }
              envSavedToProfile={Boolean(authUser)}
              weatherSnapshot={weatherSnapshot}
              weatherLoading={weatherLoading}
              weatherError={weatherError}
              autoFilledEnvFields={autoFilledEnvFields}
              onAutoDetectWeather={() =>
                void applyWeatherForLocation(activeCity, activeCoordinates)
              }
              activeImageDataUrl={activeImageDataUrl}
              hasConversation={messages.length > 0}
              activeCity={activeCity}
              activeCoordinates={activeCoordinates}
              activeLightCondition={activeLightCondition}
              environmentConditions={environmentConditions}
              spaceDimensions={spaceDimensions}
              additionalImageUrls={extraSpacePhotos}
              locatingGps={locatingGps}
              onClose={() => setMobileInspectorOpen(false)}
              inspectedBeforeAfter={inspectedBeforeAfter}
              latestDesignPlan={latestDesignPlan}
              savedDesigns={savedDesigns}
              workOrders={workOrders}
              generationHistory={generationHistory}
              uploadedPhotos={uploadedPhotos}
              selectedDesigns={selectedDesigns}
              generatedViews={generatedViews}
              onOpenSaved={() => setInspectorTab('saved')}
              onCityChange={(city, coords) => {
                setActiveCity(city);
                if (coords !== undefined) {
                  setActiveCoordinates(coords);
                }
              }}
              onLocationSelected={handleLocationSelected}
              onLightChange={handleLightConditionChange}
              onEnvironmentChange={handleUpdateEnvironmentConditions}
              onSpaceDimensionsChange={handleUpdateSpaceDimensions}
              onDetectGps={handleDetectGps}
              onClearImage={() => {
                setActiveImageDataUrl(null);
                setExtraSpacePhotos([]);
                setPendingUploadDataUrl(null);
                setSelectedSampleId(null);
                setActiveImageSource(null);
                activeUploadedPhotoIdRef.current = null;
              }}
              isCurrentDesignSaved={isCurrentDesignSaved}
              onSaveCurrentDesign={() => handleSaveDesignSnapshot()}
              onLoadSavedDesign={handleRestoreSavedDesign}
              onDeleteSavedDesign={handleDeleteSavedDesign}
              onRestoreGeneration={handleRestoreGeneration}
              onDeleteDraft={handleDeleteDraft}
              activeDraftId={activeDraftId}
              onReuseUploadedPhoto={handleReuseUploadedPhoto}
              onDeleteUploadedPhoto={handleDeleteUploadedPhoto}
              onRestoreSelectedDesign={handleRestoreSelectedDesign}
              onBookSelectedDesign={handleBookSelectedDesign}
              onDeleteSelectedDesign={handleDeleteSelectedDesign}
              onInspectWorkOrder={(order) => {
                setMobileInspectorOpen(false);
                setViewingWorkOrder(order);
              }}
              onLeaveFeedback={(order) => {
                setMobileInspectorOpen(false);
                setFeedbackOrder(order);
              }}
              onQuickPrompt={(prompt) => {
                setMobileInspectorOpen(false);
                void sendMessage(prompt);
              }}
              isSending={isSending}
            />
          </div>
        </div>
      )}

      {/* Finalize Selection, Live Slot Picker, Contract Terms & 20% Token Deposit Modal */}
      {(finalizingTarget || viewingWorkOrder) && (
        <FinalizeOrderModal
          option={finalizingTarget?.option ?? null}
          city={finalizingTarget?.city ?? viewingWorkOrder?.city ?? activeCity}
          existingOrder={viewingWorkOrder}
          verifiedNurseries={[]}
          defaultCustomerName={authUser?.name || ''}
          defaultCustomerPhone={authUser?.phone || ''}
          defaultCustomerEmail={authUser?.email || ''}
          activeDesignPass={(() => {
            const pKey =
              activeUploadedPhotoIdRef.current ||
              selectedSampleId ||
              (activeImageDataUrl ? activeImageDataUrl.slice(-48) : 'photo_current');
            return (
              designPasses.find((p) => p.photoKey === pKey && p.status === 'active') ||
              designPasses.find((p) => p.status === 'active') ||
              null
            );
          })()}
          visitorId={visitorId}
          onClose={() => {
            setFinalizingTarget(null);
            setViewingWorkOrder(null);
          }}
          onLeaveFeedback={(order) => {
            setFinalizingTarget(null);
            setViewingWorkOrder(null);
            setFeedbackOrder(order);
          }}
          onOrderDispatched={(order, wa) => {
            handleOrderDispatched(order, wa);
            if (order.designPassId) {
              setDesignPasses((prev) =>
                prev.map((p) =>
                  p.passId === order.designPassId
                    ? { ...p, status: 'redeemed', redeemedOrderId: order.orderId }
                    : p
                )
              );
            }
          }}
        />
      )}

      {/* Refundable Design Pass & Modifications Modal */}
      {designPassModalMode && (
        <DesignPassModal
          mode={designPassModalMode}
          photoKey={
            activeUploadedPhotoIdRef.current ||
            selectedSampleId ||
            (activeImageDataUrl ? activeImageDataUrl.slice(-48) : 'photo_current')
          }
          photoLabel={
            selectedSample?.label ||
            (activeImageSource === 'camera'
              ? 'Captured Space Photo'
              : 'Uploaded Space Photo')
          }
          activePass={(() => {
            const pKey =
              activeUploadedPhotoIdRef.current ||
              selectedSampleId ||
              (activeImageDataUrl ? activeImageDataUrl.slice(-48) : 'photo_current');
            return (
              designPasses.find((p) => p.photoKey === pKey && p.status === 'active') ||
              null
            );
          })()}
          activeFreeOffer={
            publicOffers.find((o) => o.waiveDesignPassFee && o.remainingRedemptions > 0) ||
            null
          }
          defaultPhone={authUser?.phone || ''}
          defaultName={authUser?.name || ''}
          defaultCity={activeCity}
          visitorId={visitorId}
          onClose={() => setDesignPassModalMode(null)}
          onPassUpdated={(updatedPass) => {
            setDesignPasses((prev) => {
              const exists = prev.some((p) => p.passId === updatedPass.passId);
              return exists
                ? prev.map((p) => (p.passId === updatedPass.passId ? updatedPass : p))
                : [updatedPass, ...prev];
            });
            setDesignPassModalMode(null);
          }}
        />
      )}

      {/* Post-Work Customer Feedback Modal */}
      {feedbackOrder && (
        <CustomerFeedbackModal
          order={feedbackOrder}
          onClose={() => setFeedbackOrder(null)}
          onSubmitted={(orderId) => {
            setWorkOrders((prev) =>
              prev.map((o) =>
                o.orderId === orderId ? { ...o, feedbackSubmitted: true } : o
              )
            );
          }}
        />
      )}

      {/* In-App Full-Screen Live Camera Capture Modal (Multi-Angle) */}
      {cameraOpen && (
        <CameraCaptureModal
          onCapture={handleCameraCapture}
          onCaptureMultiple={handleCameraCaptureMultiple}
          existingPhotoCount={(activeImageDataUrl ? 1 : 0) + extraSpacePhotos.length}
          maxTotalPhotos={4}
          onClose={() => setCameraOpen(false)}
        />
      )}

      {/* Phone Number + OTP Login Modal */}
      {loginModalOpen && (
        <PhoneLoginModal
          deployment={deployment}
          mode={authMode}
          smsProvider={smsProvider}
          devTestOtpHint={devTestOtpHint}
          testAccounts={testAccounts}
          onClose={() => setLoginModalOpen(false)}
          onAuthenticated={handleAuthenticated}
        />
      )}

      {/* Authenticated Persona Account & Profile Drawer */}
      {accountDrawerOpen && authUser && (
        <AccountDrawerModal
          user={authUser}
          deployment={deployment}
          authMode={authMode}
          onClose={() => setAccountDrawerOpen(false)}
          onUserUpdated={handleUserUpdated}
          onLogout={() => void handleLogout()}
          onOpenWhatsApp={() => {
            setAccountDrawerOpen(false);
            setWhatsAppHubOpen(true);
          }}
        />
      )}

      {/* WhatsApp API Communication Hub Modal */}
      {whatsAppHubOpen && authUser && (
        <WhatsAppHubModal
          user={authUser}
          onClose={() => setWhatsAppHubOpen(false)}
          onMessageSent={handleWhatsAppMessageSent}
        />
      )}
    </div>
  );
}
