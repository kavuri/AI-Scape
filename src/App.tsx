import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  CheckCircle2,
  CloudSun,
  Compass,
  ExternalLink,
  ImagePlus,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  Ruler,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Sun,
  SunDim,
  Upload,
  Wand2,
} from 'lucide-react';
import { CameraModal } from './components/CameraModal.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { RightCostPane } from './components/RightCostPane.tsx';
import { SavedDesignsView } from './components/SavedDesignsView.tsx';
import { SelectedDesignView } from './components/SelectedDesignView.tsx';
import { VendorsDirectoryView } from './components/VendorsDirectoryView.tsx';
import { INDIAN_LANGUAGES, VoiceVisionInput } from './components/VoiceVisionInput.tsx';
import type {
  DesignRecommendation,
  IndianLanguageOption,
  LightCondition,
  RegionalProfile,
  SavedDesign,
  SpaceAnalysis,
} from './types/garden.ts';

type ActiveTab = 'studio' | 'items' | 'vendors' | 'saved';

const SAMPLE_SPACES = [
  {
    id: 'sample-balcony',
    label: 'Urban Balcony · 40 sq ft',
    url: '/src/assets/images/sample_balcony_before_1796476649148.jpg',
    fallbackAnalysis: {
      lengthFt: 8,
      widthFt: 5,
      areaSqFt: 40,
      heightOrClearanceFt: 9,
      surfaceType: 'Concrete balcony slab with black steel railing',
      detectedLightCondition: 'medium' as LightCondition,
      lightReason:
        'Covered upper overhang with open sky ahead; appears partial sun / bright indirect. Confirm if direct afternoon sun hits this side.',
      spatialSummary:
        'Compact 8 × 5 ft urban balcony with strong vertical wall space on the left and continuous railing for hanging planters.',
      zones: [
        { id: 'z1', name: 'Left Stucco Corner', purpose: 'Tall statement container & privacy canopy', xPercent: 28, yPercent: 52 },
        { id: 'z2', name: 'Front Metal Railing', purpose: 'Hanging baskets & trailing planters', xPercent: 62, yPercent: 48 },
        { id: 'z3', name: 'Concrete Balcony Floor', purpose: 'Interlocking teak deck tiles & runner mat', xPercent: 48, yPercent: 78 },
        { id: 'z4', name: 'Back Recessed Alcove', purpose: 'Tiered medium pots & herb shelf', xPercent: 42, yPercent: 34 },
      ],
    },
  },
  {
    id: 'sample-courtyard',
    label: 'Backyard Courtyard · 240 sq ft',
    url: '/src/assets/images/sample_courtyard_before_1796476650586.jpg',
    fallbackAnalysis: {
      lengthFt: 20,
      widthFt: 12,
      areaSqFt: 240,
      heightOrClearanceFt: 14,
      surfaceType: 'Poured concrete patio + bare soil planting bed along brick wall',
      detectedLightCondition: 'outdoor' as LightCondition,
      lightReason:
        'Open sky overhead with crisp directional sunlight across the brick wall and bed; full outdoor exposure.',
      spatialSummary:
        'Generous 20 × 12 ft residential courtyard combining an open concrete patio slab with a deep 4-ft soil border bed.',
      zones: [
        { id: 'z1', name: 'Brick Wall Soil Bed', purpose: 'Layered shrubs, vertical climbers & mulch mat', xPercent: 25, yPercent: 56 },
        { id: 'z2', name: 'Back Corner Focal Point', purpose: 'Ornamental specimen tree in architectural planter', xPercent: 48, yPercent: 44 },
        { id: 'z3', name: 'Concrete Patio Edge', purpose: 'Grouped pottery cluster & stepping pavers', xPercent: 68, yPercent: 72 },
        { id: 'z4', name: 'Wall Mounted Rail', purpose: 'Trailing baskets & sconce-lit greenery', xPercent: 18, yPercent: 30 },
      ],
    },
  },
];

const LIGHT_OPTIONS: Array<{
  value: LightCondition;
  label: string;
  hint: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  {
    value: 'low-light',
    label: 'Low-Light',
    hint: 'Shaded, covered porch or indoor',
    Icon: SunDim,
  },
  {
    value: 'medium',
    label: 'Medium',
    hint: 'Partial sun, morning or dappled light',
    Icon: CloudSun,
  },
  {
    value: 'outdoor',
    label: 'Outdoor',
    hint: 'Full direct sun & open sky',
    Icon: Sun,
  },
];

const LOCAL_SAVED_KEY = 'verdant_saved_designs_v1';

async function imageSrcToCompressedBase64(
  src: string
): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });

  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return {
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
    dataUrl,
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('studio');
  const [photoPreview, setPhotoPreview] = useState<string>('');
  const [editedPhotoUrl, setEditedPhotoUrl] = useState<string>('');
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  const [spaceAnalysis, setSpaceAnalysis] = useState<SpaceAnalysis | null>(null);
  const [lengthFt, setLengthFt] = useState<number>(8);
  const [widthFt, setWidthFt] = useState<number>(5);
  const [areaSqFt, setAreaSqFt] = useState<number>(40);
  const [lightCondition, setLightCondition] = useState<LightCondition>('medium');

  const [regionInput, setRegionInput] = useState<string>('Bengaluru, India');
  const [regionProfile, setRegionProfile] = useState<RegionalProfile | null>(null);
  const [areaSuggestions, setAreaSuggestions] = useState<Array<{ label: string; climateHint: string }>>([]);
  const [isSearchingAreas, setIsSearchingAreas] = useState(false);
  const [locationSourceNote, setLocationSourceNote] = useState<string>('Checking GPS or area selection...');

  const [selectedLanguage, setSelectedLanguage] = useState<IndianLanguageOption>(INDIAN_LANGUAGES[0]);
  const [userVision, setUserVision] = useState<string>('Thick tropical look with hanging plants');

  const [recommendations, setRecommendations] = useState<DesignRecommendation[]>([]);
  const [activeDesignIndex, setActiveDesignIndex] = useState<number>(0);
  const [selectedDesign, setSelectedDesign] = useState<DesignRecommendation | null>(null);
  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'edited' | 'space' | 'split'>('edited');
  const [splitPercent, setSplitPercent] = useState<number>(50);

  const [savedDesigns, setSavedDesigns] = useState<SavedDesign[]>([]);

  const [isAnalyzingPhoto, setIsAnalyzingPhoto] = useState(false);
  const [isLoadingRegion, setIsLoadingRegion] = useState(false);
  const [isGeneratingDesigns, setIsGeneratingDesigns] = useState(false);
  const [isEditingPhoto, setIsEditingPhoto] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCameraInputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  // Auto-select GPS location on startup with clean fallback to default area
  useEffect(() => {
    loadSavedDesigns();

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          lookupRegionByCoords(pos.coords.latitude, pos.coords.longitude);
        },
        () => {
          setLocationSourceNote('GPS unavailable — search and select your area below');
          lookupRegion('Bengaluru, India', false);
        },
        { timeout: 5000 }
      );
    } else {
      setLocationSourceNote('Search and select your area below');
      lookupRegion('Bengaluru, India', false);
    }
  }, []);

  const loadSavedDesigns = async () => {
    try {
      const localRaw = localStorage.getItem(LOCAL_SAVED_KEY);
      if (localRaw) {
        const parsed = JSON.parse(localRaw) as SavedDesign[];
        if (Array.isArray(parsed)) setSavedDesigns(parsed);
      }
    } catch {
      // ignore localStorage read errors
    }

    try {
      const resp = await fetch('/api/designs');
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.designs)) {
          setSavedDesigns(data.designs);
          localStorage.setItem(LOCAL_SAVED_KEY, JSON.stringify(data.designs));
        }
      }
    } catch {
      // offline mode uses localStorage
    }
  };

  const lookupRegionByCoords = async (lat: number, lng: number) => {
    setIsLoadingRegion(true);
    setErrorMessage(null);
    try {
      const resp = await fetch('/api/vendors/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat, lng }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'GPS location lookup failed.');
      setRegionProfile(data.profile);
      setRegionInput(data.profile.regionLabel);
      setLocationSourceNote('Auto-selected from GPS');
    } catch {
      setLocationSourceNote('GPS lookup fallback — select your area');
      await lookupRegion('Bengaluru, India', false);
    } finally {
      setIsLoadingRegion(false);
    }
  };

  const lookupRegion = async (query: string, forceRefresh = false) => {
    setIsLoadingRegion(true);
    setErrorMessage(null);
    try {
      const resp = await fetch('/api/vendors/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regionQuery: query, forceRefresh }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not load regional vendors.');
      setRegionProfile(data.profile);
      setRegionInput(data.profile.regionLabel);
      setAreaSuggestions([]);
      setLocationSourceNote('Selected area');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load regional vendors.');
    } finally {
      setIsLoadingRegion(false);
    }
  };

  const handleSearchAreas = async () => {
    const q = regionInput.trim();
    if (!q) return;
    setIsSearchingAreas(true);
    setErrorMessage(null);
    try {
      const resp = await fetch('/api/locations/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Area search failed.');
      setAreaSuggestions(data.suggestions ?? []);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Area search failed.');
    } finally {
      setIsSearchingAreas(false);
    }
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setErrorMessage('Geolocation is not supported in this browser. Search and select your area instead.');
      return;
    }
    setIsLoadingRegion(true);
    setErrorMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => lookupRegionByCoords(pos.coords.latitude, pos.coords.longitude),
      () => {
        setIsLoadingRegion(false);
        setErrorMessage('GPS permission declined. Search and select your neighborhood or city.');
      }
    );
  };

  const runPhotoAnalysis = async (src: string, fallback?: SpaceAnalysis) => {
    setPhotoPreview(src);
    setEditedPhotoUrl('');
    setPreviewMode('space');
    setIsAnalyzingPhoto(true);
    setErrorMessage(null);
    setSelectedDesign(null);

    try {
      const { base64, mimeType, dataUrl } = await imageSrcToCompressedBase64(src);
      setPhotoPreview(dataUrl);

      const resp = await fetch('/api/analyze-space', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: base64, mimeType }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to analyze space photo.');

      const analysis = data.analysis as SpaceAnalysis;
      setSpaceAnalysis(analysis);
      setLengthFt(analysis.lengthFt);
      setWidthFt(analysis.widthFt);
      setAreaSqFt(analysis.areaSqFt);
      setLightCondition(analysis.detectedLightCondition);
      setActiveZoneId(analysis.zones[0]?.id ?? null);
    } catch (err) {
      if (fallback) {
        setSpaceAnalysis(fallback);
        setLengthFt(fallback.lengthFt);
        setWidthFt(fallback.widthFt);
        setAreaSqFt(fallback.areaSqFt);
        setLightCondition(fallback.detectedLightCondition);
        setActiveZoneId(fallback.zones[0]?.id ?? null);
      } else {
        setErrorMessage(
          err instanceof Error
            ? `${err.message} You can still enter your dimensions and lighting manually below.`
            : 'Could not analyze photo automatically. Enter dimensions below.'
        );
      }
    } finally {
      setIsAnalyzingPhoto(false);
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        runPhotoAnalysis(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleLengthChange = (val: number) => {
    const safe = Math.max(1, val);
    setLengthFt(safe);
    setAreaSqFt(Math.round(safe * widthFt));
  };

  const handleWidthChange = (val: number) => {
    const safe = Math.max(1, val);
    setWidthFt(safe);
    setAreaSqFt(Math.round(lengthFt * safe));
  };

  const runLandscapePhotoEdit = async (
    visionPrompt: string,
    designOverride?: DesignRecommendation
  ) => {
    if (!photoPreview) return;
    setIsEditingPhoto(true);
    setErrorMessage(null);
    try {
      const { base64, mimeType } = await imageSrcToCompressedBase64(photoPreview);
      const targetDesign = designOverride ?? recommendations[activeDesignIndex];
      const keyItems = targetDesign?.items.map((i) => i.name) ?? [];

      const resp = await fetch('/api/edit-landscape-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          userVision: visionPrompt,
          regionLabel: regionProfile?.regionLabel ?? regionInput,
          climateSummary: regionProfile?.climateSummary ?? '',
          lightCondition,
          areaSqFt,
          designTitle: targetDesign?.title,
          keyItems,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to edit space photo.');

      setEditedPhotoUrl(data.editedImageUrl);
      setPreviewMode('edited');
      if (targetDesign) {
        setRecommendations((prev) =>
          prev.map((rec) =>
            rec.id === targetDesign.id
              ? { ...rec, editedImageUrl: data.editedImageUrl }
              : rec
          )
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not render edited landscape image.'
      );
    } finally {
      setIsEditingPhoto(false);
    }
  };

  const handleGenerateRecommendations = async () => {
    if (!regionProfile) {
      setErrorMessage('Please select or load your regional location first.');
      return;
    }

    setIsGeneratingDesigns(true);
    setErrorMessage(null);
    setSelectedDesign(null);

    const activeSpace: SpaceAnalysis = spaceAnalysis
      ? {
          ...spaceAnalysis,
          lengthFt,
          widthFt,
          areaSqFt,
        }
      : {
          lengthFt,
          widthFt,
          areaSqFt,
          heightOrClearanceFt: 9,
          surfaceType: areaSqFt > 100 ? 'Courtyard slab & soil border' : 'Balcony / patio surface',
          detectedLightCondition: lightCondition,
          lightReason: 'User-confirmed site light level.',
          spatialSummary: `${lengthFt} × ${widthFt} ft (${areaSqFt} sq ft) outdoor planting zone.`,
          zones: [
            { id: 'z1', name: 'Back Perimeter', purpose: 'Tall structural plants & screening', xPercent: 30, yPercent: 45 },
            { id: 'z2', name: 'Overhead / Rail', purpose: 'Trailing & hanging greenery', xPercent: 65, yPercent: 32 },
            { id: 'z3', name: 'Floor & Walkway', purpose: 'Tiles, drainage mats & border pots', xPercent: 50, yPercent: 76 },
          ],
        };

    if (!spaceAnalysis) {
      setSpaceAnalysis(activeSpace);
    }

    try {
      const resp = await fetch('/api/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          space: activeSpace,
          lightCondition,
          regionProfile,
          userVision,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to generate recommendations.');

      const recs = (data.recommendations ?? []) as DesignRecommendation[];
      setRecommendations(recs);
      setActiveDesignIndex(0);
      if (recs[0]?.zoneGuides?.[0]) {
        setActiveZoneId(recs[0].zoneGuides[0].zoneId);
      }

      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);

      // Edit the uploaded space photo with the primary recommendation & user vision
      if (photoPreview && recs[0]) {
        await runLandscapePhotoEdit(userVision, recs[0]);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Recommendation generation failed.');
    } finally {
      setIsGeneratingDesigns(false);
    }
  };

  const activeDesign = recommendations[activeDesignIndex] ?? null;

  const handleUpdateQuantity = (itemId: string, delta: number) => {
    setRecommendations((prev) =>
      prev.map((rec, idx) => {
        if (idx !== activeDesignIndex) return rec;
        const updatedItems = rec.items.map((item) =>
          item.id === itemId
            ? { ...item, quantity: Math.max(1, item.quantity + delta) }
            : item
        );
        const estimatedTotal = updatedItems.reduce(
          (sum, i) => sum + i.quantity * i.unitPrice,
          0
        );
        return { ...rec, items: updatedItems, estimatedTotal };
      })
    );
  };

  const isDesignSaved = (design: DesignRecommendation | null) => {
    if (!design) return false;
    return savedDesigns.some(
      (s) => s.design.id === design.id && s.design.title === design.title
    );
  };

  const handleSaveDesign = async (designToSave: DesignRecommendation | null) => {
    if (!designToSave || !regionProfile) return;

    const record: SavedDesign = {
      id: `saved-${designToSave.id}-${Date.now()}`,
      savedAt: new Date().toISOString(),
      projectName: designToSave.title,
      photoDataUrl: designToSave.editedImageUrl || editedPhotoUrl || photoPreview || designToSave.conceptImageUrl,
      editedImageUrl: designToSave.editedImageUrl || editedPhotoUrl || undefined,
      regionLabel: regionProfile.regionLabel,
      climateSummary: regionProfile.climateSummary,
      dimensions: { lengthFt, widthFt, areaSqFt },
      lightCondition,
      userVision,
      design: designToSave,
      vendors: regionProfile.vendors,
    };

    const nextLocal = [
      record,
      ...savedDesigns.filter((s) => s.design.title !== designToSave.title),
    ];
    setSavedDesigns(nextLocal);
    localStorage.setItem(LOCAL_SAVED_KEY, JSON.stringify(nextLocal));

    try {
      const resp = await fetch('/api/designs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ design: record }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.designs)) {
          setSavedDesigns(data.designs);
          localStorage.setItem(LOCAL_SAVED_KEY, JSON.stringify(data.designs));
        }
      }
    } catch {
      // offline fallback
    }
  };

  const handleDeleteSavedDesign = async (id: string) => {
    const nextLocal = savedDesigns.filter((d) => d.id !== id);
    setSavedDesigns(nextLocal);
    localStorage.setItem(LOCAL_SAVED_KEY, JSON.stringify(nextLocal));

    try {
      await fetch(`/api/designs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // local removal preserved
    }
  };

  const handleOpenSavedDesign = (saved: SavedDesign) => {
    setPhotoPreview(saved.photoDataUrl);
    setEditedPhotoUrl(saved.editedImageUrl || '');
    setLengthFt(saved.dimensions.lengthFt);
    setWidthFt(saved.dimensions.widthFt);
    setAreaSqFt(saved.dimensions.areaSqFt);
    setLightCondition(saved.lightCondition);
    setUserVision(saved.userVision);
    setSpaceAnalysis({
      lengthFt: saved.dimensions.lengthFt,
      widthFt: saved.dimensions.widthFt,
      areaSqFt: saved.dimensions.areaSqFt,
      heightOrClearanceFt: 9,
      surfaceType: 'Saved space layout',
      detectedLightCondition: saved.lightCondition,
      lightReason: 'Loaded from saved design.',
      spatialSummary: `${saved.dimensions.lengthFt} × ${saved.dimensions.widthFt} ft space`,
      zones: saved.design.zoneGuides.map((zg) => ({
        id: zg.zoneId,
        name: zg.zoneName,
        purpose: zg.recommendationSummary,
        xPercent: zg.xPercent,
        yPercent: zg.yPercent,
      })),
    });
    if (saved.vendors.length > 0) {
      setRegionProfile({
        regionKey: saved.regionLabel.toLowerCase(),
        regionLabel: saved.regionLabel,
        climateSummary: saved.climateSummary,
        hardinessZone: saved.vendors[0].climateZone,
        adaptationGuidance: saved.design.climateAdaptationNote,
        vendors: saved.vendors,
        groundingLinks: [],
        cacheHit: true,
      });
    }
    setRecommendations([saved.design]);
    setActiveDesignIndex(0);
    setSelectedDesign(saved.design);
    setActiveTab('studio');
  };

  const handleResetSpace = () => {
    setPhotoPreview('');
    setEditedPhotoUrl('');
    setSpaceAnalysis(null);
    setRecommendations([]);
    setSelectedDesign(null);
    setActiveDesignIndex(0);
    setActiveTab('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeGrandTotal = activeDesign
    ? activeDesign.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0)
    : 0;

  const currentEditedImage = activeDesign?.editedImageUrl || editedPhotoUrl;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9F7] text-[#141E18]">
      {/* Desktop Top Bar: Strict 3-Zone Contract separated by gap-8 */}
      <header className="hidden md:flex sticky top-0 z-30 bg-[#F8F9F7]/95 backdrop-blur-md border-b border-[#E1E5DD] px-6 lg:px-10 h-16 items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => {
            setSelectedDesign(null);
            setActiveTab('studio');
          }}
          className="font-display text-xl font-semibold tracking-tight text-[#141E18] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Verdant Studio
        </button>

        <nav aria-label="Primary Navigation" className="flex items-center gap-7 text-sm font-medium text-[#526056]">
          <button
            type="button"
            onClick={() => {
              setSelectedDesign(null);
              setActiveTab('studio');
            }}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'studio'
                ? 'text-[#141E18] border-[#1F5E3B]'
                : 'border-transparent hover:text-[#141E18]'
            }`}
          >
            Design Studio
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vendors')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'vendors'
                ? 'text-[#141E18] border-[#1F5E3B]'
                : 'border-transparent hover:text-[#141E18]'
            }`}
          >
            Local Vendors
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'saved'
                ? 'text-[#141E18] border-[#1F5E3B]'
                : 'border-transparent hover:text-[#141E18]'
            }`}
          >
            Saved Designs ({savedDesigns.length})
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={handleResetSpace}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1F5E3B] text-white text-xs font-semibold hover:bg-[#184C2F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Space
          </button>
        </div>
      </header>

      {/* Mobile Compact Header (<= 52px) */}
      <header className="md:hidden sticky top-0 z-30 bg-[#F8F9F7]/95 backdrop-blur-md border-b border-[#E1E5DD] px-4 h-[52px] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setSelectedDesign(null);
            setActiveTab('studio');
          }}
          className="font-display text-lg font-semibold text-[#141E18] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Verdant Studio
        </button>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={handleResetSpace}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1F5E3B] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            New
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-10 py-6 lg:py-8 pb-24 md:pb-12">
        {errorMessage && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 flex items-center justify-between gap-4"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'items' && (
          <div className="md:hidden space-y-4">
            <RightCostPane
              design={activeDesign}
              onUpdateQuantity={handleUpdateQuantity}
              onSelectDesign={() => {
                if (activeDesign) {
                  setSelectedDesign(activeDesign);
                  setActiveTab('studio');
                }
              }}
              onSaveDesign={() => handleSaveDesign(activeDesign)}
              isSaved={isDesignSaved(activeDesign)}
            />
          </div>
        )}

        {activeTab === 'vendors' && (
          <VendorsDirectoryView
            activeRegion={regionProfile}
            isLoading={isLoadingRegion}
            onLookupRegion={lookupRegion}
            onLocateMe={handleLocateMe}
          />
        )}

        {activeTab === 'saved' && (
          <SavedDesignsView
            designs={savedDesigns}
            onOpenDesign={handleOpenSavedDesign}
            onDeleteDesign={handleDeleteSavedDesign}
            onStartNew={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'studio' && selectedDesign && spaceAnalysis && regionProfile && (
          <SelectedDesignView
            design={selectedDesign}
            space={spaceAnalysis}
            lightCondition={lightCondition}
            regionProfile={regionProfile}
            photoPreview={photoPreview}
            isSaved={isDesignSaved(selectedDesign)}
            onSaveDesign={() => handleSaveDesign(selectedDesign)}
            onBackToStudio={() => setSelectedDesign(null)}
          />
        )}

        {activeTab === 'studio' && !selectedDesign && (
          <div className="space-y-10">
            <section className="space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="max-w-2xl">
                  <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#141E18]">
                    Design &amp; visualize your garden in your own space
                  </h1>
                  <p className="mt-2.5 text-sm sm:text-base text-[#526056] leading-relaxed">
                    Auto-locate via GPS or search your area, upload a photo, and speak in English or any Indian regional language to see your photo edited with local plants, pots, tiles, and nursery pricing.
                  </p>
                </div>
                <div className="hidden md:block shrink-0">
                  <PWAInstallButton variant="compact" />
                </div>
              </div>

              {/* 2-Column Survey Workspace */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* Left Column: Photo Capture + AI Space Extraction + Live Edited Preview */}
                <div className="lg:col-span-6 rounded-2xl border border-[#E1E5DD] bg-white p-5 sm:p-6 flex flex-col justify-between gap-5">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="font-display text-lg font-semibold text-[#141E18]">
                        01. Capture or Upload Your Space
                      </h2>
                      {currentEditedImage ? (
                        <span className="text-xs font-semibold text-[#1F5E3B]">
                          Edited with landscape
                        </span>
                      ) : spaceAnalysis ? (
                        <span className="text-xs font-medium text-[#1F5E3B]">
                          Dimensions &amp; light extracted
                        </span>
                      ) : null}
                    </div>

                    {/* Photo Viewport */}
                    <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-[#F0F2EE] border border-[#E1E5DD] flex items-center justify-center">
                      {photoPreview ? (
                        <>
                          <img
                            src={currentEditedImage && previewMode === 'edited' ? currentEditedImage : photoPreview}
                            alt="Space photo"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          {(isAnalyzingPhoto || isEditingPhoto) && (
                            <div className="absolute inset-0 bg-[#141E18]/70 backdrop-blur-xs flex flex-col items-center justify-center text-white gap-2.5 p-4 text-center">
                              <Loader2 className="w-7 h-7 animate-spin" />
                              <p className="text-sm font-medium">
                                {isEditingPhoto
                                  ? 'Editing your space photo with your new landscape...'
                                  : 'Measuring space dimensions, lighting & placement zones...'}
                              </p>
                            </div>
                          )}
                          {!isAnalyzingPhoto &&
                            !isEditingPhoto &&
                            !currentEditedImage &&
                            spaceAnalysis?.zones.map((zone, idx) => (
                              <button
                                key={zone.id}
                                type="button"
                                onClick={() => setActiveZoneId(zone.id)}
                                style={{
                                  left: `${Math.min(90, Math.max(10, zone.xPercent))}%`,
                                  top: `${Math.min(88, Math.max(12, zone.yPercent))}%`,
                                }}
                                className={`absolute -translate-x-1/2 -translate-y-1/2 min-w-[32px] h-8 px-2.5 rounded-full text-xs font-semibold shadow-md transition-transform cursor-pointer border ${
                                  activeZoneId === zone.id
                                    ? 'bg-[#1F5E3B] text-white border-white scale-110'
                                    : 'bg-white/95 text-[#141E18] border-[#141E18]/20 hover:scale-105'
                                }`}
                                title={zone.name}
                              >
                                {idx + 1}. {zone.name}
                              </button>
                            ))}
                        </>
                      ) : (
                        <div className="p-6 text-center max-w-sm space-y-3">
                          <ImagePlus className="w-9 h-9 text-[#7A877E] mx-auto" />
                          <p className="text-sm font-medium text-[#141E18]">
                            Add a photo of your balcony, courtyard, or yard
                          </p>
                          <p className="text-xs text-[#526056] leading-relaxed">
                            Works for spaces from a 15 sq ft balcony to a 2,500+ sq ft garden.
                          </p>
                        </div>
                      )}
                    </div>

                    {currentEditedImage && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="inline-flex rounded-lg bg-[#ECEFE9] p-1">
                          <button
                            type="button"
                            onClick={() => setPreviewMode('edited')}
                            className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                              previewMode === 'edited' ? 'bg-white text-[#141E18] shadow-xs' : 'text-[#526056]'
                            }`}
                          >
                            Edited Photo
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewMode('space')}
                            className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                              previewMode === 'space' ? 'bg-white text-[#141E18] shadow-xs' : 'text-[#526056]'
                            }`}
                          >
                            Original Photo
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => runLandscapePhotoEdit(userVision)}
                          disabled={isEditingPhoto}
                          className="inline-flex items-center gap-1.5 text-[#1F5E3B] font-semibold hover:underline cursor-pointer"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>Re-edit with latest input</span>
                        </button>
                      </div>
                    )}

                    {/* Hidden File Inputs */}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileSelected}
                      className="hidden"
                    />
                    <input
                      ref={mobileCameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleFileSelected}
                      className="hidden"
                    />

                    {/* Primary Photo Action Buttons */}
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          const isTouch = /iphone|ipad|ipod|android/i.test(navigator.userAgent);
                          if (isTouch && mobileCameraInputRef.current) {
                            mobileCameraInputRef.current.click();
                          } else {
                            setIsCameraOpen(true);
                          }
                        }}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1F5E3B] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#184C2F] transition-colors cursor-pointer"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>Take Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D4DBD1] bg-white text-[#141E18] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#F0F2EE] transition-colors cursor-pointer"
                      >
                        <Upload className="w-4 h-4 shrink-0 text-[#1F5E3B]" />
                        <span>Upload Photo</span>
                      </button>
                    </div>
                  </div>

                  {/* Sample Spaces Bar */}
                  <div className="pt-4 border-t border-[#ECEFE9] space-y-2">
                    <p className="text-xs font-medium text-[#526056]">
                      Or test with a sample residential space:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {SAMPLE_SPACES.map((sample) => (
                        <button
                          key={sample.id}
                          type="button"
                          onClick={() => runPhotoAnalysis(sample.url, sample.fallbackAnalysis)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#E1E5DD] bg-[#F8F9F7] text-xs font-medium text-[#141E18] hover:border-[#1F5E3B]/50 transition-colors cursor-pointer"
                        >
                          {sample.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right Column: Dimensions, Light Options, GPS/Search Area & Multilingual Voice Input */}
                <div className="lg:col-span-6 rounded-2xl border border-[#E1E5DD] bg-white p-5 sm:p-6 flex flex-col justify-between gap-6">
                  <div className="space-y-6">
                    {/* Dimensions */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <h2 className="font-display text-lg font-semibold text-[#141E18] flex items-center gap-2">
                          <Ruler className="w-4 h-4 text-[#1F5E3B]" />
                          <span>02. Space Dimensions</span>
                        </h2>
                        <span className="font-mono-num text-xs font-semibold text-[#1F5E3B]">
                          {areaSqFt.toLocaleString()} sq ft total
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs text-[#526056]">Length (ft)</span>
                          <input
                            type="number"
                            min={1}
                            max={500}
                            step="0.5"
                            value={lengthFt}
                            onChange={(e) => handleLengthChange(Number(e.target.value) || 1)}
                            className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD1] bg-[#F8F9F7] font-mono-num text-sm font-medium text-[#141E18] focus:outline-none focus:ring-2 focus:ring-[#1F5E3B]/30"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs text-[#526056]">Width (ft)</span>
                          <input
                            type="number"
                            min={1}
                            max={500}
                            step="0.5"
                            value={widthFt}
                            onChange={(e) => handleWidthChange(Number(e.target.value) || 1)}
                            className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD1] bg-[#F8F9F7] font-mono-num text-sm font-medium text-[#141E18] focus:outline-none focus:ring-2 focus:ring-[#1F5E3B]/30"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs text-[#526056]">Area (sq ft)</span>
                          <input
                            type="number"
                            min={4}
                            max={20000}
                            value={areaSqFt}
                            onChange={(e) => setAreaSqFt(Math.max(4, Number(e.target.value) || 4))}
                            className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4DBD1] bg-[#F8F9F7] font-mono-num text-sm font-medium text-[#141E18] focus:outline-none focus:ring-2 focus:ring-[#1F5E3B]/30"
                          />
                        </label>
                      </div>
                      {spaceAnalysis && (
                        <p className="text-xs text-[#526056]">
                          Surface detected:{' '}
                          <strong className="font-medium text-[#141E18]">
                            {spaceAnalysis.surfaceType}
                          </strong>
                        </p>
                      )}
                    </div>

                    {/* 3 Light Condition Options */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#141E18]">
                          03. Confirm Site Light Conditions
                        </span>
                        {spaceAnalysis && (
                          <span className="text-xs text-[#526056]">
                            AI detected:{' '}
                            <strong className="capitalize text-[#141E18]">
                              {spaceAnalysis.detectedLightCondition}
                            </strong>
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        {LIGHT_OPTIONS.map(({ value, label, hint, Icon }) => {
                          const active = lightCondition === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              onClick={() => setLightCondition(value)}
                              className={`min-h-[64px] p-3 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between ${
                                active
                                  ? 'bg-[#1F5E3B] text-white border-[#1F5E3B]'
                                  : 'bg-[#F8F9F7] text-[#141E18] border-[#E1E5DD] hover:border-[#1F5E3B]/40'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs sm:text-sm font-semibold whitespace-nowrap">
                                  {label}
                                </span>
                                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-[#1F5E3B]'}`} />
                              </div>
                              <span className={`text-[11px] leading-tight mt-1 ${active ? 'text-white/85' : 'text-[#526056]'}`}>
                                {hint}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      {spaceAnalysis?.lightReason && (
                        <p className="text-xs text-[#526056] leading-relaxed">
                          {spaceAnalysis.lightReason}
                        </p>
                      )}
                    </div>

                    {/* GPS Auto-Select + Search & Select Residential Area */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="region-input" className="text-sm font-semibold text-[#141E18] flex items-center gap-1.5">
                          <MapPin className="w-4 h-4 text-[#1F5E3B]" />
                          <span>04. Your Area &amp; Local Nurseries</span>
                        </label>
                        <button
                          type="button"
                          onClick={handleLocateMe}
                          disabled={isLoadingRegion}
                          className="text-xs font-semibold text-[#1F5E3B] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Compass className="w-3.5 h-3.5" />
                          <span>Auto-Select GPS</span>
                        </button>
                      </div>

                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <Search className="w-4 h-4 text-[#7A877E] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            id="region-input"
                            type="text"
                            value={regionInput}
                            onChange={(e) => setRegionInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleSearchAreas();
                              }
                            }}
                            placeholder="Search your neighborhood or city (e.g. Indiranagar Bengaluru)"
                            className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl border border-[#D4DBD1] bg-[#F8F9F7] text-sm text-[#141E18] focus:outline-none focus:ring-2 focus:ring-[#1F5E3B]/30"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleSearchAreas}
                          disabled={isSearchingAreas || isLoadingRegion}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4DBD1] bg-white text-xs font-semibold text-[#141E18] hover:bg-[#F0F2EE] whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {isSearchingAreas ? 'Searching...' : 'Search Area'}
                        </button>
                        <button
                          type="button"
                          onClick={() => lookupRegion(regionInput, false)}
                          disabled={isLoadingRegion}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#141E18] text-white text-xs font-semibold hover:bg-[#233229] whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {isLoadingRegion ? 'Loading...' : 'Select'}
                        </button>
                      </div>

                      {areaSuggestions.length > 0 && (
                        <div className="rounded-xl border border-[#DDE2DA] bg-[#F8F9F7] p-2.5 space-y-1.5">
                          <p className="text-[11px] font-semibold text-[#526056]">
                            Select matching residential area:
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {areaSuggestions.map((area) => (
                              <button
                                key={area.label}
                                type="button"
                                onClick={() => lookupRegion(area.label, false)}
                                className="min-h-[36px] px-3 py-1 rounded-lg bg-white border border-[#D4DBD1] text-xs font-medium text-[#141E18] hover:border-[#1F5E3B] cursor-pointer"
                              >
                                {area.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {regionProfile && (
                        <div className="rounded-xl bg-[#F4F6F3] px-3.5 py-2.5 text-xs text-[#526056] flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <strong className="text-[#141E18]">{regionProfile.regionLabel}</strong> · {locationSourceNote} · {regionProfile.vendors.length} nurseries cached
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('vendors')}
                            className="font-semibold text-[#1F5E3B] hover:underline cursor-pointer"
                          >
                            View Vendors &amp; Maps
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Indian Language Live Speech-to-Speech Translation + Vision Prompt */}
                    <VoiceVisionInput
                      value={userVision}
                      onChange={setUserVision}
                      selectedLanguage={selectedLanguage}
                      onLanguageChange={setSelectedLanguage}
                      onApplyAndEditPhoto={(prompt) => runLandscapePhotoEdit(prompt)}
                      canEditPhoto={Boolean(photoPreview)}
                      isEditingPhoto={isEditingPhoto}
                    />
                  </div>

                  <button
                    type="button"
                    disabled={isGeneratingDesigns || isLoadingRegion || isEditingPhoto}
                    onClick={handleGenerateRecommendations}
                    className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#1F5E3B] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#184C2F] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {isGeneratingDesigns || isEditingPhoto ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>
                          {isEditingPhoto
                            ? 'Editing Space Photo with New Landscape...'
                            : 'Curating Climate-Adapted Designs & Local Pricing...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <SlidersHorizontal className="w-4 h-4" />
                        <span>
                          {photoPreview
                            ? 'Generate Recommendations & Edit Photo'
                            : 'Generate Landscape Recommendations'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>

            {/* Stage 2: Edited Photo + Zone Recommendations (Left) + Itemized Cost & Vendors (Right Pane) */}
            {recommendations.length > 0 && activeDesign && (
              <section ref={resultsRef} className="pt-4 border-t border-[#E1E5DD] space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#141E18]">
                      Tailored Recommendations for {regionProfile?.regionLabel}
                    </h2>
                    <p className="mt-1 text-sm text-[#526056]">
                      Compare your edited landscape photo, zone placements, and itemized local shop costs on the right.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateRecommendations}
                    disabled={isGeneratingDesigns || isEditingPhoto}
                    className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D4DBD1] bg-white text-xs font-semibold text-[#141E18] hover:bg-[#F0F2EE] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isGeneratingDesigns ? 'animate-spin' : ''}`} />
                    <span>Regenerate Options</span>
                  </button>
                </div>

                {/* 3 Concept Switcher Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {recommendations.map((rec, idx) => {
                    const isSelectedTab = idx === activeDesignIndex;
                    const recTotal = rec.items.reduce(
                      (sum, i) => sum + i.quantity * i.unitPrice,
                      0
                    );
                    return (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => {
                          setActiveDesignIndex(idx);
                          setActiveZoneId(rec.zoneGuides[0]?.zoneId ?? null);
                        }}
                        className={`text-left p-5 rounded-2xl border transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                          isSelectedTab
                            ? 'bg-white border-[#1F5E3B] ring-2 ring-[#1F5E3B]/15'
                            : 'bg-white border-[#E1E5DD] hover:border-[#1F5E3B]/40'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs text-[#526056]">
                            <span>Option 0{idx + 1} · {rec.styleTag}</span>
                            <span className="font-mono-num font-semibold text-[#1F5E3B]">
                              ${recTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                            </span>
                          </div>
                          <h3 className="mt-1.5 font-display text-lg font-semibold text-[#141E18]">
                            {rec.title}
                          </h3>
                          <p className="mt-1 text-xs text-[#526056] line-clamp-2">
                            {rec.subtitle}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 text-xs text-[#526056] pt-2 border-t border-[#F2F4F0]">
                          <span>{rec.maintenanceLevel} upkeep</span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.waterNeed} water</span>
                          <span aria-hidden="true">·</span>
                          <span>{rec.items.length} items</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Two-Pane Studio: Left Spatial/Edited Visual + Right Itemized Costs */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <div className="lg:col-span-7 xl:col-span-8 space-y-6">
                    {/* Edited Space Preview & Before/After Switcher */}
                    <div className="rounded-2xl border border-[#E1E5DD] bg-white overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-[#ECEFE9] flex flex-wrap items-center justify-between gap-3 bg-[#F4F6F3]">
                        <span className="text-xs font-semibold text-[#141E18]">
                          {currentEditedImage
                            ? 'Edited Landscape Preview (based on your voice/text inputs)'
                            : 'Tap a numbered zone pin to inspect placement'}
                        </span>
                        <div className="flex items-center gap-2">
                          <div className="inline-flex rounded-lg bg-[#E4E9E1] p-1">
                            {currentEditedImage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setPreviewMode('edited')}
                                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                                    previewMode === 'edited'
                                      ? 'bg-white text-[#141E18] shadow-xs'
                                      : 'text-[#526056] hover:text-[#141E18]'
                                  }`}
                                >
                                  Edited After
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPreviewMode('split')}
                                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                                    previewMode === 'split'
                                      ? 'bg-white text-[#141E18] shadow-xs'
                                      : 'text-[#526056] hover:text-[#141E18]'
                                  }`}
                                >
                                  Compare
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setPreviewMode('space')}
                              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                                previewMode === 'space'
                                  ? 'bg-white text-[#141E18] shadow-xs'
                                  : 'text-[#526056] hover:text-[#141E18]'
                              }`}
                            >
                              Original + Zones
                            </button>
                          </div>
                          {photoPreview && (
                            <button
                              type="button"
                              disabled={isEditingPhoto}
                              onClick={() => runLandscapePhotoEdit(userVision, activeDesign)}
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-[#1F5E3B] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#184C2F] cursor-pointer disabled:opacity-50"
                            >
                              <Wand2 className="w-3.5 h-3.5" />
                              <span>{isEditingPhoto ? 'Editing...' : 'Render Edit'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="relative aspect-[16/10] bg-[#F0F2EE] overflow-hidden select-none">
                        {previewMode === 'split' && currentEditedImage && photoPreview ? (
                          <>
                            <img
                              src={currentEditedImage}
                              alt="Edited landscape view"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            <div
                              style={{ width: `${splitPercent}%` }}
                              className="absolute inset-y-0 left-0 overflow-hidden border-r-2 border-white shadow-lg"
                            >
                              <img
                                src={photoPreview}
                                alt="Original space view"
                                referrerPolicy="no-referrer"
                                className="h-full max-w-none object-cover"
                                style={{ width: '100cqw' }}
                              />
                            </div>
                            <input
                              type="range"
                              aria-label="Before and after comparison slider"
                              min={5}
                              max={95}
                              value={splitPercent}
                              onChange={(e) => setSplitPercent(Number(e.target.value))}
                              className="absolute inset-x-4 bottom-3 z-20 accent-[#1F5E3B] cursor-pointer"
                            />
                          </>
                        ) : (
                          <img
                            src={
                              previewMode === 'edited' && currentEditedImage
                                ? currentEditedImage
                                : photoPreview || activeDesign.conceptImageUrl
                            }
                            alt={activeDesign.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )}

                        {isEditingPhoto && (
                          <div className="absolute inset-0 bg-[#141E18]/65 backdrop-blur-xs flex flex-col items-center justify-center text-white gap-2 p-4 text-center">
                            <Loader2 className="w-7 h-7 animate-spin" />
                            <p className="text-sm font-medium">
                              Editing photo with {activeDesign.title}...
                            </p>
                          </div>
                        )}

                        {previewMode === 'space' &&
                          activeDesign.zoneGuides.map((zg, idx) => {
                            const selectedPin = activeZoneId === zg.zoneId;
                            return (
                              <button
                                key={zg.zoneId}
                                type="button"
                                onClick={() => setActiveZoneId(zg.zoneId)}
                                style={{
                                  left: `${Math.min(88, Math.max(12, zg.xPercent))}%`,
                                  top: `${Math.min(86, Math.max(14, zg.yPercent))}%`,
                                }}
                                className={`absolute -translate-x-1/2 -translate-y-1/2 min-h-[36px] px-3 py-1 rounded-full text-xs font-semibold shadow-lg transition-transform cursor-pointer border ${
                                  selectedPin
                                    ? 'bg-[#1F5E3B] text-white border-white scale-110'
                                    : 'bg-white/95 text-[#141E18] border-[#141E18]/15 hover:scale-105'
                                }`}
                              >
                                {idx + 1}. {zg.zoneName}
                              </button>
                            );
                          })}
                      </div>

                      {/* Regional Climate Adaptation Note + Grounding Links */}
                      <div className="p-5 border-t border-[#ECEFE9] bg-[#F8F9F7] space-y-2.5">
                        <p className="text-xs font-semibold text-[#1F5E3B]">
                          Regional Climate Adaptation · {regionProfile?.regionLabel}
                        </p>
                        <p className="text-sm text-[#141E18] leading-relaxed">
                          {activeDesign.climateAdaptationNote}
                        </p>
                        {regionProfile?.mapsPlaces && regionProfile.mapsPlaces.length > 0 && (
                          <div className="pt-2 border-t border-[#E6EAE3] flex flex-wrap items-center gap-3 text-xs">
                            <span className="font-medium text-[#526056]">Nearby Google Maps Nurseries:</span>
                            {regionProfile.mapsPlaces.slice(0, 3).map((mp) => (
                              <a
                                key={mp.uri}
                                href={mp.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#1F5E3B] hover:underline inline-flex items-center gap-1 font-medium"
                              >
                                <span>{mp.title}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Zone-by-Zone Plant & Hardscape Placement Cards */}
                    <div className="space-y-3">
                      <h3 className="font-display text-xl font-semibold text-[#141E18]">
                        Specific Area &amp; Zone Placement Guide
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {activeDesign.zoneGuides.map((zg, idx) => {
                          const isFocused = activeZoneId === zg.zoneId;
                          const zoneItems = activeDesign.items.filter(
                            (i) =>
                              i.zoneId === zg.zoneId ||
                              i.zoneName.toLowerCase() === zg.zoneName.toLowerCase()
                          );
                          return (
                            <div
                              key={zg.zoneId}
                              onClick={() => setActiveZoneId(zg.zoneId)}
                              className={`rounded-2xl border p-5 transition-colors cursor-pointer ${
                                isFocused
                                  ? 'bg-white border-[#1F5E3B] ring-1 ring-[#1F5E3B]/20'
                                  : 'bg-white border-[#E1E5DD] hover:border-[#1F5E3B]/40'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[#1F5E3B]">
                                  Zone 0{idx + 1}
                                </span>
                                <CheckCircle2
                                  className={`w-4 h-4 ${
                                    isFocused ? 'text-[#1F5E3B]' : 'text-[#C6CFC4]'
                                  }`}
                                />
                              </div>
                              <h4 className="mt-1 font-display text-base font-semibold text-[#141E18]">
                                {zg.zoneName}
                              </h4>
                              <p className="mt-1 text-xs text-[#526056] leading-relaxed">
                                {zg.recommendationSummary}
                              </p>
                              <ul className="mt-3 pt-3 border-t border-[#F0F2EE] space-y-1.5 text-xs text-[#141E18]">
                                {(zoneItems.length > 0
                                  ? zoneItems.map((zi) => `${zi.quantity}× ${zi.name}`)
                                  : zg.itemNames
                                ).map((label) => (
                                  <li key={label} className="flex items-start gap-2">
                                    <span className="text-[#1F5E3B] font-semibold">·</span>
                                    <span>{label}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Right Pane (Desktop Sticky Studio Cost & Items Inspector) */}
                  <div className="hidden lg:block lg:col-span-5 xl:col-span-4 lg:sticky lg:top-22">
                    <RightCostPane
                      design={activeDesign}
                      onUpdateQuantity={handleUpdateQuantity}
                      onSelectDesign={() => setSelectedDesign(activeDesign)}
                      onSaveDesign={() => handleSaveDesign(activeDesign)}
                      isSaved={isDesignSaved(activeDesign)}
                    />
                  </div>
                </div>

                {/* Mobile Inline Cost Summary Bar */}
                <div className="lg:hidden rounded-2xl border border-[#E1E5DD] bg-white p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#526056]">
                      {activeDesign.items.length} items · {activeDesign.title}
                    </p>
                    <p className="font-mono-num text-xl font-semibold text-[#1F5E3B]">
                      ${activeGrandTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('items')}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4DBD1] text-xs font-semibold text-[#141E18] cursor-pointer"
                    >
                      View Items
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDesign(activeDesign)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1F5E3B] text-white text-xs font-semibold cursor-pointer"
                    >
                      Select
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (64px height) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#F8F9F7]/95 backdrop-blur-md border-t border-[#E1E5DD] pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeTab === 'studio' ? 'text-[#1F5E3B]' : 'text-[#526056]'
            }`}
          >
            <Layers className="w-5 h-5" />
            <span className="text-[11px] font-medium leading-none">Studio</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('items')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeTab === 'items' ? 'text-[#1F5E3B]' : 'text-[#526056]'
            }`}
          >
            <ShoppingBag className="w-5 h-5" />
            <span className="text-[11px] font-medium leading-none">
              {activeDesign ? `$${Math.round(activeGrandTotal)}` : 'Items'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('vendors')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeTab === 'vendors' ? 'text-[#1F5E3B]' : 'text-[#526056]'
            }`}
          >
            <Store className="w-5 h-5" />
            <span className="text-[11px] font-medium leading-none">Vendors</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 cursor-pointer ${
              activeTab === 'saved' ? 'text-[#1F5E3B]' : 'text-[#526056]'
            }`}
          >
            <Bookmark className="w-5 h-5" />
            <span className="text-[11px] font-medium leading-none">
              Saved ({savedDesigns.length})
            </span>
          </button>
        </div>
      </nav>

      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={(dataUrl) => runPhotoAnalysis(dataUrl)}
      />

      <OfflineIndicator />
    </div>
  );
}
