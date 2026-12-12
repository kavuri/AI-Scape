'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  AudioLines,
  CheckCircle2,
  ClipboardCheck,
  ImagePlus,
  Leaf,
  Loader2,
  MapPin,
  PanelRight,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import { CostBreakdownTable } from '@/components/CostBreakdownTable';
import { NurseryMapCard } from '@/components/NurseryMapCard';
import { LandscapeOptionsGallery } from '@/components/LandscapeOptionsGallery';
import { FinalizeOrderModal } from '@/components/FinalizeOrderModal';
import { LiveVoiceDock } from '@/components/LiveVoiceDock';
import {
  StudioWorkspacePanel,
  type StudioPanelTab,
} from '@/components/StudioWorkspacePanel';
import type {
  BeforeAfterArtifact,
  ChatArtifact,
  ChatMessage,
  DesignPlanArtifact,
  DispatchedWorkOrder,
  LandscapeOptionItem,
  LandscapeOptionsArtifact,
  NurseryMapArtifact,
  SavedDesignSnapshot,
  ToolExecutionTrace,
} from '@/lib/types';

const SAVED_DESIGNS_KEY = 'ai-scape-saved-designs-v1';
const WORK_ORDERS_KEY = 'ai-scape-work-orders-v1';

const SAMPLE_SPACES = [
  {
    id: 'balcony',
    label: 'Apartment Balcony',
    subtitle: 'Compact concrete railing & tiled floor',
    imagePath: '/images/sample_balcony_before_1796476649148.jpg',
    defaultPrompt:
      'Show me 3 pictorial landscaping options for this balcony with plants, pots, lighting, decor, and full scaping costs.',
  },
  {
    id: 'courtyard',
    label: 'Urban Courtyard',
    subtitle: 'Partial shade stone patio wall',
    imagePath: '/images/sample_courtyard_before_1796476650586.jpg',
    defaultPrompt:
      'Give me 3 pictorial garden makeover options for this courtyard with layered plants, planters, decor, and localized costs.',
  },
];

const QUICK_STARTERS = [
  {
    title: '3 Pictorial Space Options',
    prompt:
      'Show me 3 distinct pictorial landscaping options for this balcony with recommended plants, pots, decor items, and scaping costs.',
    requiresPhoto: true,
  },
  {
    title: 'Localized Plan & Budget',
    prompt:
      'Design a low-light balcony garden in Bengaluru under ₹8,000 with no furniture—include hanging, railing, and floor plants with an itemized cost table.',
    requiresPhoto: false,
  },
  {
    title: 'Nearby Nursery Map',
    prompt: 'Show me plant nurseries near Lalbagh, Bengaluru with buying tips.',
    requiresPhoto: false,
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
  const [activeCity, setActiveCity] = useState('Bengaluru, India');
  const [activeLightCondition, setActiveLightCondition] = useState('medium indirect light');
  const [locatingGps, setLocatingGps] = useState(false);

  // Studio UI states
  const [dragActive, setDragActive] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<StudioPanelTab>('studio');

  // Latest / inspected artifacts, saved snapshots & gardener work orders
  const [inspectedBeforeAfter, setInspectedBeforeAfter] =
    useState<BeforeAfterArtifact | null>(null);
  const [latestDesignPlan, setLatestDesignPlan] =
    useState<DesignPlanArtifact | null>(null);
  const [latestNurseryMap, setLatestNurseryMap] =
    useState<NurseryMapArtifact | null>(null);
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);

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
  }, [messages, isSending]);

  const handleFileSelection = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const dataUrl = await fileToDataUrl(file);
    setActiveImageDataUrl(dataUrl);
    setPendingUploadDataUrl(dataUrl);
  }, []);

  const handleLoadSample = useCallback(
    async (sample: (typeof SAMPLE_SPACES)[number], autoPrompt = false) => {
      try {
        const dataUrl = await urlToDataUrl(sample.imagePath);
        setActiveImageDataUrl(dataUrl);
        setPendingUploadDataUrl(dataUrl);
        if (autoPrompt) {
          setInputValue(sample.defaultPrompt);
        }
      } catch {
        // ignore sample fetch issue
      }
    },
    []
  );

  const handleDetectGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(4);
        const lng = pos.coords.longitude.toFixed(4);
        setActiveCity(`Near ${lat}, ${lng}`);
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
          'Generate 3 distinct pictorial landscaping options for this photo with plants, pots, decor items, and scaping costs.',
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

      const lower = userMessage.content.toLowerCase();
      if (
        lower.includes('nurser') ||
        lower.includes('where to buy') ||
        lower.includes('shop')
      ) {
        setLoadingStage('Searching verified local nurseries via Google Places...');
      } else if (imageForTurn) {
        setLoadingStage(
          'Rendering 3 pictorial landscaping options with plants, pots & localized costs...'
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
          } else if (artifact.type === 'nursery_map') {
            setLatestNurseryMap(artifact);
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

  const handleGenerateMoreOptions = useCallback(
    (gallery: LandscapeOptionsArtifact) => {
      const priorStyles = gallery.options
        .map((o) => `${o.styleLabel} (${o.title})`)
        .join(', ');
      void sendMessage(
        `Generate 3 fresh, visually distinct pictorial landscaping options for my uploaded photo in ${gallery.city} (${gallery.lightCondition}). Make them clearly different from these earlier options: ${priorStyles}. Include plants, pots, decor items, and scaping costs.`
      );
    },
    [sendMessage]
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
    setLatestNurseryMap(null);
    setPendingUploadDataUrl(null);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await handleFileSelection(file);
    }
  };

  const parsedActiveForVoice = activeImageDataUrl
    ? parseDataUrl(activeImageDataUrl)
    : null;

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-[#F6F4EE]"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      {/* Hidden File Input */}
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

      {/* Drag-and-Drop Overlay */}
      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#1B3B2B]/20 backdrop-blur-[2px] p-6">
          <div className="rounded-3xl border-2 border-dashed border-[#1B3B2B] bg-[#FAF8F4] px-10 py-8 text-center shadow-xl">
            <Upload className="h-8 w-8 text-[#1B3B2B] mx-auto mb-3" />
            <p className="font-display text-xl font-medium text-[#181C18]">
              Drop your balcony or interior photo
            </p>
            <p className="text-xs text-[#5B635C] mt-1">
              AI Scape will render 3 pictorial landscaping options with plants,
              pots, decor & costs
            </p>
          </div>
        </div>
      )}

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
            variant={voiceOpen ? 'accent' : 'ghost'}
            onClick={() => setVoiceOpen((o) => !o)}
          >
            <AudioLines className="h-4 w-4" />
            <span className="hidden sm:inline">Voice Studio</span>
          </Button>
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

        {/* Zone 3: Single Primary CTA (+ mobile panel toggle) */}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus className="h-4 w-4" />
            <span className="hidden sm:inline">Upload Photo</span>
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

      {/* Gemini Multimodal Live API Voice Fine-Tuning Bar */}
      <LiveVoiceDock
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        activeCity={activeCity}
        activeLightCondition={activeLightCondition}
        activeImageBase64={parsedActiveForVoice?.base64}
        activeImageMimeType={parsedActiveForVoice?.mimeType}
        onApplyVoiceNotes={(prompt) => void sendMessage(prompt)}
      />

      {/* Split-Screen Studio Body */}
      <div className="grid flex-1 min-h-0 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Left / Main Conversational Canvas */}
        <main className="flex min-h-0 flex-col bg-[#F6F4EE]">
          <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            <div className="mx-auto max-w-4xl space-y-6">
              {messages.length === 0 ? (
                /* Crisp Editorial Welcome Canvas */
                <div className="py-4 sm:py-8 space-y-8">
                  <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C25E3A]">
                      Interactive Landscape Studio
                    </p>
                    <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-tight text-[#181C18] leading-[1.15]">
                      See 3 pictorial garden makeovers on your real space, then
                      book a gardener.
                    </h1>
                    <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-[#525B53]">
                      Upload your balcony or interior photo to generate 3
                      pictorial landscaping options rendered directly onto your
                      space—complete with plants, pots, lighting, and localized
                      costs. Pick your favorite, pay a booking token, and
                      dispatch the work order to a local gardening team.
                    </p>
                  </div>

                  {/* Sample Space Starters */}
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                        Start With a Space Photo
                      </h2>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs font-medium text-[#1B3B2B] hover:underline cursor-pointer"
                      >
                        Or upload your own →
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {SAMPLE_SPACES.map((sample) => (
                        <button
                          key={sample.id}
                          type="button"
                          onClick={() => void handleLoadSample(sample, true)}
                          className="group overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white text-left transition-all hover:border-[#1B3B2B] hover:shadow-sm cursor-pointer"
                        >
                          <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#EAE5DC]">
                            <img
                              src={sample.imagePath}
                              alt={sample.label}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                            <span className="absolute bottom-2.5 left-2.5 rounded-md bg-[#181C18]/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                              Load Sample Photo
                            </span>
                          </div>
                          <div className="p-3.5">
                            <p className="text-sm font-semibold text-[#181C18]">
                              {sample.label}
                            </p>
                            <p className="text-xs text-[#6B746C] mt-0.5">
                              {sample.subtitle}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Curated Tool-Trigger Prompts */}
                  <section className="space-y-2.5">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.11em] text-[#5B635C]">
                      Try an Architectural Prompt
                    </h2>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {QUICK_STARTERS.map((starter) => (
                        <button
                          key={starter.title}
                          type="button"
                          onClick={async () => {
                            if (starter.requiresPhoto && !activeImageDataUrl) {
                              const sampleUrl = await urlToDataUrl(
                                SAMPLE_SPACES[0].imagePath
                              );
                              setActiveImageDataUrl(sampleUrl);
                              void sendMessage(starter.prompt, sampleUrl);
                            } else {
                              void sendMessage(starter.prompt);
                            }
                          }}
                          className="flex flex-col justify-between rounded-2xl border border-[#E4DFD4] bg-white p-4 text-left transition-colors hover:border-[#1B3B2B] hover:bg-[#FAFBF9] cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-[#1B3B2B]">
                            {starter.title}
                          </p>
                          <p className="mt-1.5 text-xs leading-relaxed text-[#525B53]">
                            “{starter.prompt}”
                          </p>
                        </button>
                      ))}
                    </div>
                  </section>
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
                                    isGeneratingMore={isSending}
                                    onSelectAndFinalize={(option, city) =>
                                      setFinalizingTarget({ option, city })
                                    }
                                    onGenerateMoreOptions={
                                      handleGenerateMoreOptions
                                    }
                                    onInspectOptionBeforeAfter={(ba) => {
                                      setInspectedBeforeAfter(ba);
                                      setInspectorTab('studio');
                                    }}
                                    onFindNurseries={(city) =>
                                      void sendMessage(
                                        `Show me verified plant nurseries near ${city} where I can buy these plants and planters`
                                      )
                                    }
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
                                    onFindNurseries={(city) =>
                                      void sendMessage(
                                        `Show me verified plant nurseries near ${city} where I can buy these plants and planters`
                                      )
                                    }
                                  />
                                );
                              }
                              if (artifact.type === 'nursery_map') {
                                return (
                                  <NurseryMapCard
                                    key={artifact.id}
                                    artifact={artifact}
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
              {/* Attached Photo Preview Strip with 1-Click 3 Pictorial Options CTA */}
              {pendingUploadDataUrl && (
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
                      Generate 3 pictorial landscaping options with plants, pots
                      & costs, or type custom constraints below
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
                          `Show me 3 distinct pictorial landscaping options for this uploaded photo in ${activeCity} (${activeLightCondition}) with plants, pots, decor items, and scaping costs.`
                      )
                    }
                    className="text-xs shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Generate 3 Pictorial Options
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

              <div className="flex items-end gap-2">
                <div className="flex items-center gap-1 pb-0.5">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    title="Upload balcony or interior photo"
                  >
                    <ImagePlus className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant={voiceOpen ? 'accent' : 'outline'}
                    onClick={() => setVoiceOpen((o) => !o)}
                    title="Open Gemini Live Voice Fine-Tuning Studio"
                  >
                    <AudioLines className="h-4 w-4" />
                  </Button>
                </div>

                <Textarea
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
                      ? 'Ask for 3 pictorial landscaping options, specify budget/style, or request 3 more options...'
                      : 'Upload a space photo to see 3 pictorial options, or ask for a garden plan & nearby nurseries...'
                  }
                  className="min-h-[42px] max-h-36 flex-1"
                />

                <Button
                  type="submit"
                  size="icon"
                  variant="primary"
                  disabled={
                    isSending || (!inputValue.trim() && !pendingUploadDataUrl)
                  }
                  className="h-[42px] w-[42px] shrink-0 rounded-xl"
                  aria-label="Send design prompt"
                >
                  {isSending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4" />
                  )}
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B746C]">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-[#C25E3A]" />
                  {activeCity} · {activeLightCondition}
                </span>
                <span>Drag & drop a photo anywhere · Enter to send</span>
              </div>
            </form>
          </div>
        </main>

        {/* Right Side Studio Panel (Desktop) */}
        <div className="hidden lg:block min-h-0">
          <StudioWorkspacePanel
            activeImageDataUrl={activeImageDataUrl}
            activeCity={activeCity}
            activeLightCondition={activeLightCondition}
            locatingGps={locatingGps}
            inspectedBeforeAfter={inspectedBeforeAfter}
            latestDesignPlan={latestDesignPlan}
            savedDesigns={savedDesigns}
            workOrders={workOrders}
            activeTab={inspectorTab}
            onTabChange={setInspectorTab}
            onCityChange={setActiveCity}
            onLightChange={setActiveLightCondition}
            onDetectGps={handleDetectGps}
            onRequestUpload={() => fileInputRef.current?.click()}
            onClearImage={() => {
              setActiveImageDataUrl(null);
              setPendingUploadDataUrl(null);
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
              activeCity={activeCity}
              activeLightCondition={activeLightCondition}
              locatingGps={locatingGps}
              inspectedBeforeAfter={inspectedBeforeAfter}
              latestDesignPlan={latestDesignPlan}
              savedDesigns={savedDesigns}
              workOrders={workOrders}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              onCityChange={setActiveCity}
              onLightChange={setActiveLightCondition}
              onDetectGps={handleDetectGps}
              onRequestUpload={() => fileInputRef.current?.click()}
              onClearImage={() => {
                setActiveImageDataUrl(null);
                setPendingUploadDataUrl(null);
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
          verifiedNurseries={latestNurseryMap?.nurseries ?? []}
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
