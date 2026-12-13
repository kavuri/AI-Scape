'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  CheckCircle2,
  ClipboardCheck,
  ImagePlus,
  Leaf,
  Loader2,
  MapPin,
  Mic,
  PanelRight,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import { CostBreakdownTable } from '@/components/CostBreakdownTable';
import { LandscapeOptionsGallery } from '@/components/LandscapeOptionsGallery';
import { FinalizeOrderModal } from '@/components/FinalizeOrderModal';
import {
  StudioWorkspacePanel,
  type SampleSpaceOption,
  type StudioPanelTab,
} from '@/components/StudioWorkspacePanel';
import type {
  BeforeAfterArtifact,
  ChatArtifact,
  ChatMessage,
  DesignPlanArtifact,
  DispatchedWorkOrder,
  LandscapeOptionItem,
  SavedDesignSnapshot,
  ToolExecutionTrace,
} from '@/lib/types';

const SAVED_DESIGNS_KEY = 'ai-scape-saved-designs-v1';
const WORK_ORDERS_KEY = 'ai-scape-work-orders-v1';

const SAMPLE_SPACES: SampleSpaceOption[] = [
  {
    id: 'balcony',
    label: 'Apartment Balcony',
    subtitle: 'Compact concrete railing & tiled floor',
    imagePath: '/images/sample_balcony_before_1796476649148.jpg',
    defaultPrompt:
      'Give this balcony a thick tropical look with hanging pots along the railing, plus a few clean minimalist stone-pot layouts, warm lanterns, and itemized costs.',
  },
  {
    id: 'courtyard',
    label: 'Urban Courtyard',
    subtitle: 'Partial shade stone patio wall',
    imagePath: '/images/sample_courtyard_before_1796476650586.jpg',
    defaultPrompt:
      'Show styles from a lush tropical wall with hanging ferns and terracotta planters to a clean architectural look with sleek pots, pebble borders, and full plant care.',
  },
];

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

export default function AiScapePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [loadingStage, setLoadingStage] = useState('Thinking through your space...');

  // Active site context
  const [activeImageDataUrl, setActiveImageDataUrl] = useState<string | null>(null);
  const [pendingUploadDataUrl, setPendingUploadDataUrl] = useState<string | null>(null);
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [centerDragOver, setCenterDragOver] = useState(false);
  const [activeCity, setActiveCity] = useState('Bengaluru, India');
  const [activeCoordinates, setActiveCoordinates] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [activeLightCondition, setActiveLightCondition] = useState('medium indirect light');
  const [locatingGps, setLocatingGps] = useState(false);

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

  // Finalize & Token Deposit Checkout Modal state
  const [finalizingTarget, setFinalizingTarget] = useState<{
    option: LandscapeOptionItem;
    city: string;
  } | null>(null);
  const [viewingWorkOrder, setViewingWorkOrder] =
    useState<DispatchedWorkOrder | null>(null);

  // Press-and-hold voice dictation state
  const [dictationState, setDictationState] = useState<
    'idle' | 'recording' | 'transcribing'
  >('idle');
  const [dictationError, setDictationError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const holdingMicRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordStartAtRef = useRef<number>(0);

  useEffect(() => {
    try {
      const rawDesigns = localStorage.getItem(SAVED_DESIGNS_KEY);
      if (rawDesigns) {
        const parsed = JSON.parse(rawDesigns) as SavedDesignSnapshot[];
        if (Array.isArray(parsed)) {
          setSavedDesigns(parsed);
        }
      }
      const rawOrders = localStorage.getItem(WORK_ORDERS_KEY);
      if (rawOrders) {
        const parsedOrders = JSON.parse(rawOrders) as DispatchedWorkOrder[];
        if (Array.isArray(parsedOrders)) {
          setWorkOrders(parsedOrders);
        }
      }
    } catch {
      // ignore localStorage read errors
    }
  }, []);

  const persistSavedDesigns = useCallback((next: SavedDesignSnapshot[]) => {
    setSavedDesigns(next);
    try {
      localStorage.setItem(SAVED_DESIGNS_KEY, JSON.stringify(next));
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

  const handleFileSelection = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const dataUrl = await fileToDataUrl(file);
    setSelectedSampleId(null);
    setActiveImageDataUrl(dataUrl);
    setPendingUploadDataUrl(dataUrl);
  }, []);

  const handleLoadSample = useCallback(async (sample: SampleSpaceOption) => {
    try {
      const dataUrl = await urlToDataUrl(sample.imagePath);
      setSelectedSampleId(sample.id);
      setActiveImageDataUrl(dataUrl);
      setPendingUploadDataUrl(dataUrl);
      setInputValue(sample.defaultPrompt);
      setMobileInspectorOpen(false);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    } catch {
      // ignore sample fetch issue
    }
  }, []);

  const handleDetectGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setActiveCity(`Near ${lat.toFixed(4)}, ${lng.toFixed(4)}`);
        setActiveCoordinates({ lat, lng });
        setLocatingGps(false);
      },
      () => {
        setLocatingGps(false);
      },
      { timeout: 8000 }
    );
  }, []);

  const sendMessage = useCallback(
    async (overridePrompt?: string, overrideImageDataUrl?: string | null) => {
      const text = (overridePrompt ?? inputValue).trim();
      const imageForTurn =
        overrideImageDataUrl ?? pendingUploadDataUrl ?? activeImageDataUrl;

      if ((!text && !imageForTurn) || isSending) return;

      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content:
          text ||
          'Generate 9 distinct pictorial landscaping options at once for this photo with plants, pots, decor items, and scaping costs.',
        imageUrl: pendingUploadDataUrl || overrideImageDataUrl || undefined,
        createdAt: new Date().toISOString(),
      };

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
          'Rendering all 9 pictorial layout options for your space...'
        );
      } else {
        setLoadingStage('Drafting localized planting plan & cost breakdown...');
      }

      try {
        const parsedImage = imageForTurn ? parseDataUrl(imageForTurn) : null;

        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: userMessage.content,
            history: historyPayload,
            activeImageBase64: parsedImage?.base64,
            activeImageMimeType: parsedImage?.mimeType,
            activeImageDataUrl: imageForTurn || undefined,
            activeCity,
            activeLightCondition,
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
      isSending,
      messages,
      activeCity,
      activeLightCondition,
    ]
  );

  const handleUpdateGalleryOptions = useCallback(
    (artifactId: string, updatedOptions: LandscapeOptionItem[]) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (!m.artifacts?.length) return m;
          return {
            ...m,
            artifacts: m.artifacts.map((art) =>
              art.id === artifactId && art.type === 'landscape_options'
                ? { ...art, options: updatedOptions.slice(0, 9) }
                : art
            ),
          };
        })
      );
    },
    []
  );

  const handleOrderDispatched = useCallback(
    (order: DispatchedWorkOrder) => {
      persistWorkOrders([order, ...workOrders].slice(0, 20));
      setInspectorTab('orders');
      setMessages((prev) => [
        ...prev,
        {
          id: `order-${Date.now()}`,
          role: 'assistant',
          content: `Work Order ${order.orderId} for "${order.optionTitle}" has been dispatched to ${order.gardenerPartner}. Token paid: ${order.currencySymbol}${order.tokenPaid.toLocaleString()} (balance ${order.currencySymbol}${order.balanceOnCompletion.toLocaleString()} due on completion). Scheduled for ${order.preferredDate} (${order.preferredSlot}).`,
          createdAt: new Date().toISOString(),
        },
      ]);
    },
    [workOrders, persistWorkOrders]
  );

  const handleSaveDesignSnapshot = useCallback(
    (planOverride?: DesignPlanArtifact) => {
      const targetPlan = planOverride || latestDesignPlan || undefined;
      const snapshot: SavedDesignSnapshot = {
        id: `snap-${Date.now()}`,
        savedAt: new Date().toISOString(),
        title:
          targetPlan?.title ||
          inspectedBeforeAfter?.title ||
          `${activeCity} Balcony Concept`,
        city: targetPlan?.city || activeCity,
        beforeAfter: inspectedBeforeAfter || undefined,
        designPlan: targetPlan,
      };
      persistSavedDesigns([snapshot, ...savedDesigns].slice(0, 12));
      if (targetPlan) {
        setSavedPlanIds((prev) => ({ ...prev, [targetPlan.id]: true }));
      }
      setInspectorTab('saved');
    },
    [
      latestDesignPlan,
      inspectedBeforeAfter,
      activeCity,
      savedDesigns,
      persistSavedDesigns,
    ]
  );

  const handleRestoreSavedDesign = useCallback((snapshot: SavedDesignSnapshot) => {
    const restoredArtifacts: ChatArtifact[] = [];
    if (snapshot.beforeAfter) {
      restoredArtifacts.push(snapshot.beforeAfter);
      setInspectedBeforeAfter(snapshot.beforeAfter);
      setActiveImageDataUrl(snapshot.beforeAfter.beforeImageUrl);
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

  const handleDeleteSavedDesign = useCallback(
    (id: string) => {
      persistSavedDesigns(savedDesigns.filter((item) => item.id !== id));
    },
    [savedDesigns, persistSavedDesigns]
  );

  const handleResetCanvas = () => {
    setMessages([]);
    setInspectedBeforeAfter(null);
    setLatestDesignPlan(null);
    setPendingUploadDataUrl(null);
  };

  const selectedSample =
    SAMPLE_SPACES.find((s) => s.id === selectedSampleId) || null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F6F4EE]">
      {/* Hidden File Input (Single Upload Entry at Top-Right) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFileSelection(file);
          e.target.value = '';
        }}
      />

      {/* Top Navigation Bar */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4]/95 px-4 sm:px-6 backdrop-blur-sm">
        {/* Zone 1: Brand */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1B3B2B] text-[#FAF8F4]">
            <Leaf className="h-4.5 w-4.5" />
          </div>
          <div className="leading-none">
            <span className="font-display text-lg font-semibold tracking-tight text-[#181C18]">
              AI Scape
            </span>
            <p className="text-[11px] text-[#6B746C] hidden sm:block mt-0.5">
              Balcony & Interior Garden Architect
            </p>
          </div>
        </div>

        {/* Zone 2: Primary Navigation Actions */}
        <nav className="flex items-center gap-1 sm:gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setInspectorTab('orders');
              setMobileInspectorOpen(true);
            }}
          >
            <ClipboardCheck className="h-4 w-4" />
            <span>Orders ({workOrders.length})</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setInspectorTab('saved');
              setMobileInspectorOpen(true);
            }}
          >
            <span className="hidden md:inline">Saved ({savedDesigns.length})</span>
          </Button>
          {messages.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleResetCanvas}
              title="Start fresh canvas"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden md:inline">New Canvas</span>
            </Button>
          )}
        </nav>

        {/* Zone 3: Single Top-Right Photo Upload CTA (+ mobile panel toggle) */}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={() => fileInputRef.current?.click()}
            className="whitespace-nowrap"
          >
            <ImagePlus className="h-4 w-4" />
            <span>Upload Photo</span>
          </Button>
          <Button
            type="button"
            size="iconSm"
            variant="outline"
            className="lg:hidden"
            onClick={() => setMobileInspectorOpen((o) => !o)}
            aria-label="Toggle site context panel"
          >
            <PanelRight className="h-4 w-4" />
          </Button>
        </div>
      </header>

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
                    <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-tight text-[#181C18] leading-[1.15]">
                      Compare 9 pictorial layout options on your space.
                    </h1>
                    <p className="max-w-2xl text-sm leading-relaxed text-[#525B53]">
                      Upload a photo of your place in the center below, or
                      select one of the sample spaces on the side panel to begin
                      landscaping.
                    </p>
                  </div>

                  {activeImageDataUrl ? (
                    /* Selected or Uploaded Space Photo Ready in Center */
                    <section className="overflow-hidden rounded-2xl border border-[#DFD9CC] bg-white shadow-2xs">
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#ECE7DD]">
                        <img
                          src={activeImageDataUrl}
                          alt={
                            selectedSample
                              ? selectedSample.label
                              : 'Place photo ready for landscaping'
                          }
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute right-3 top-3 flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="subtle"
                            onClick={() => fileInputRef.current?.click()}
                            className="bg-white/92 text-[#181C18] shadow-xs hover:bg-white whitespace-nowrap"
                          >
                            Change Photo
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="subtle"
                            onClick={() => {
                              setActiveImageDataUrl(null);
                              setPendingUploadDataUrl(null);
                              setSelectedSampleId(null);
                            }}
                            className="bg-white/92 text-[#181C18] shadow-xs hover:bg-white whitespace-nowrap"
                          >
                            <X className="h-3.5 w-3.5" />
                            Clear
                          </Button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#ECE7DD] bg-[#FAF8F4] px-5 py-4">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-semibold text-[#181C18]">
                            {selectedSample
                              ? `${selectedSample.label} (Sample)`
                              : 'Uploaded Space Photo'}
                          </p>
                          <p className="text-xs text-[#5B635C]">
                            {activeCity} · {activeLightCondition} · Ready to
                            generate 9 layout designs
                          </p>
                        </div>

                        <Button
                          type="button"
                          size="md"
                          variant="primary"
                          disabled={isSending}
                          onClick={() =>
                            void sendMessage(
                              inputValue.trim() ||
                                selectedSample?.defaultPrompt ||
                                `Show me 9 distinct pictorial landscaping layout options at once for this photo in ${activeCity} (${activeLightCondition}) with plants, pots, decor materials, and itemized scaping costs.`,
                              activeImageDataUrl
                            )
                          }
                          className="whitespace-nowrap shrink-0"
                        >
                          <Sparkles className="h-4 w-4" />
                          Start Landscaping · Generate 9 Options
                        </Button>
                      </div>
                    </section>
                  ) : (
                    /* Clean Empty Center Drop & Upload Canvas */
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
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
                        const file = e.dataTransfer.files?.[0];
                        if (file) await handleFileSelection(file);
                      }}
                      className={`flex min-h-[320px] sm:min-h-[370px] flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer ${
                        centerDragOver
                          ? 'border-[#1B3B2B] bg-[#EEF3EF]'
                          : 'border-[#CFC9BC] bg-white hover:border-[#1B3B2B] hover:bg-[#FAFBF9]'
                      }`}
                    >
                      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2EE] text-[#1B3B2B]">
                        <ImagePlus className="h-7 w-7" />
                      </div>
                      <h2 className="font-display text-xl sm:text-2xl font-medium text-[#181C18]">
                        Upload a picture of a place for landscaping
                      </h2>
                      <p className="mt-2 max-w-md text-xs sm:text-sm leading-relaxed text-[#5B635C]">
                        Click here or drop a photo of your balcony, courtyard,
                        patio, or indoor corner—or choose a sample space from the
                        side panel.
                      </p>
                      <Button
                        type="button"
                        size="md"
                        variant="primary"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        className="mt-6 whitespace-nowrap"
                      >
                        <ImagePlus className="h-4 w-4" />
                        Choose Space Photo
                      </Button>
                    </div>
                  )}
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
                                    onSelectAndFinalize={(option, city) =>
                                      setFinalizingTarget({ option, city })
                                    }
                                    onOptionsUpdated={
                                      handleUpdateGalleryOptions
                                    }
                                    onInspectOptionBeforeAfter={(ba) => {
                                      setInspectedBeforeAfter(ba);
                                      setInspectorTab('studio');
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
                                    isSaved={Boolean(savedPlanIds[artifact.id])}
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
          <div className="shrink-0 border-t border-[#E4DFD4] bg-[#FAF8F4] px-4 py-3.5 sm:px-8">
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
                      Space photo attached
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

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                {/* Primary Hero Voice Control (Press & Hold) */}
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
                  className={`inline-flex h-12 shrink-0 items-center justify-center gap-2.5 rounded-xl px-5 text-sm font-semibold shadow-sm select-none touch-none transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${
                    dictationState === 'recording'
                      ? 'bg-[#B9382C] text-white scale-[1.02] ring-4 ring-[#C25E3A]/30'
                      : dictationState === 'transcribing'
                        ? 'bg-[#1B3B2B] text-white'
                        : 'bg-[#C25E3A] text-white hover:bg-[#AE5130]'
                  }`}
                  title="Press and hold to speak in English or any local language"
                  aria-label="Hold to speak your landscaping request in any local language"
                >
                  {dictationState === 'transcribing' ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Mic
                      className={`h-5 w-5 ${dictationState === 'recording' ? 'animate-pulse' : ''}`}
                    />
                  )}
                  <span>
                    {dictationState === 'recording'
                      ? 'Listening… Release'
                      : dictationState === 'transcribing'
                        ? 'Transcribing…'
                        : 'Hold to Speak'}
                  </span>
                </button>

                {/* Secondary Text Box & Send */}
                <div className="flex flex-1 items-center gap-2">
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
                      activeImageDataUrl
                        ? 'Spoken words appear here — or type e.g. thick tropical look, hanging pots...'
                        : 'Hold mic to speak in any language, or type your ideas here...'
                    }
                    className="min-h-[44px] max-h-32 flex-1 bg-white/90 text-xs sm:text-sm"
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
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B746C]">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-[#C25E3A]" />
                  {activeCity} · {activeLightCondition}
                </span>
                <span>
                  Press &amp; hold <strong className="text-[#C25E3A]">Hold to Speak</strong> in any local language, then tap send
                </span>
              </div>
            </form>
          </div>
        </main>

        {/* Right Side Studio Panel (Desktop) */}
        <div className="hidden lg:block min-h-0">
          <StudioWorkspacePanel
            activeImageDataUrl={activeImageDataUrl}
            hasConversation={messages.length > 0}
            samples={SAMPLE_SPACES}
            selectedSampleId={selectedSampleId}
            activeCity={activeCity}
            activeCoordinates={activeCoordinates}
            activeLightCondition={activeLightCondition}
            locatingGps={locatingGps}
            inspectedBeforeAfter={inspectedBeforeAfter}
            latestDesignPlan={latestDesignPlan}
            savedDesigns={savedDesigns}
            workOrders={workOrders}
            activeTab={inspectorTab}
            onTabChange={setInspectorTab}
            onSelectSample={(sample) => void handleLoadSample(sample)}
            onCityChange={(city, coords) => {
              setActiveCity(city);
              if (coords !== undefined) {
                setActiveCoordinates(coords);
              }
            }}
            onLightChange={setActiveLightCondition}
            onDetectGps={handleDetectGps}
            onClearImage={() => {
              setActiveImageDataUrl(null);
              setPendingUploadDataUrl(null);
              setSelectedSampleId(null);
            }}
            onSaveCurrentDesign={() => handleSaveDesignSnapshot()}
            onLoadSavedDesign={handleRestoreSavedDesign}
            onDeleteSavedDesign={handleDeleteSavedDesign}
            onInspectWorkOrder={(order) => setViewingWorkOrder(order)}
            onQuickPrompt={(prompt) => void sendMessage(prompt)}
            isSending={isSending}
          />
        </div>
      </div>

      {/* Mobile Slide-Over Inspector */}
      {mobileInspectorOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-[#181C18]/40 lg:hidden">
          <div className="relative h-full w-full max-w-sm bg-[#FAF8F4] shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileInspectorOpen(false)}
              aria-label="Close site context drawer"
              className="absolute right-3 top-3 z-10 rounded-lg p-1.5 text-[#5A635B] hover:bg-[#EFECE4]"
            >
              <X className="h-4 w-4" />
            </button>
            <StudioWorkspacePanel
              activeImageDataUrl={activeImageDataUrl}
              hasConversation={messages.length > 0}
              samples={SAMPLE_SPACES}
              selectedSampleId={selectedSampleId}
              activeCity={activeCity}
              activeCoordinates={activeCoordinates}
              activeLightCondition={activeLightCondition}
              locatingGps={locatingGps}
              inspectedBeforeAfter={inspectedBeforeAfter}
              latestDesignPlan={latestDesignPlan}
              savedDesigns={savedDesigns}
              workOrders={workOrders}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              onSelectSample={(sample) => void handleLoadSample(sample)}
              onCityChange={(city, coords) => {
                setActiveCity(city);
                if (coords !== undefined) {
                  setActiveCoordinates(coords);
                }
              }}
              onLightChange={setActiveLightCondition}
              onDetectGps={handleDetectGps}
              onClearImage={() => {
                setActiveImageDataUrl(null);
                setPendingUploadDataUrl(null);
                setSelectedSampleId(null);
              }}
              onSaveCurrentDesign={() => handleSaveDesignSnapshot()}
              onLoadSavedDesign={handleRestoreSavedDesign}
              onDeleteSavedDesign={handleDeleteSavedDesign}
              onInspectWorkOrder={(order) => {
                setMobileInspectorOpen(false);
                setViewingWorkOrder(order);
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

      {/* Finalize Selection, Token Deposit Checkout & Gardener Work Order Modal */}
      {(finalizingTarget || viewingWorkOrder) && (
        <FinalizeOrderModal
          option={finalizingTarget?.option ?? null}
          city={finalizingTarget?.city ?? viewingWorkOrder?.city ?? activeCity}
          existingOrder={viewingWorkOrder}
          verifiedNurseries={[]}
          onClose={() => {
            setFinalizingTarget(null);
            setViewingWorkOrder(null);
          }}
          onOrderDispatched={handleOrderDispatched}
        />
      )}
    </div>
  );
}
