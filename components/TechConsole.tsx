'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Globe,
  LayoutGrid,
  Leaf,
  LogOut,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import type {
  AuthenticatedUser,
  CatalogAvailabilityStatus,
  CatalogItemCategory,
  ScrapedPlantCatalogItem,
  ScraperRunLog,
  TechWorkspaceResponse,
} from '@/lib/types';
import {
  CatalogApiError,
  catalogApiFetch,
  FirestoreAuthBanner,
  streamAuthenticatedExport,
  streamPlantSpeciesSqlDownload,
  useCatalogAuth,
} from '@/lib/catalogAuthClient';
import { SAMPLE_SPACES } from '@/lib/sampleSpaces';
import type { SampleSpaceOption } from '@/components/StudioWorkspacePanel';

type TechTab = 'scrape' | 'catalog' | 'settings' | 'logs' | 'samples';

interface TechConsoleProps {
  user: AuthenticatedUser;
  onOpenCustomerStudio: () => void;
  onOpenSampleInStudio?: (sample: SampleSpaceOption) => void;
  onOpenWhatsApp: () => void;
  onOpenAccount: () => void;
  onLogout: () => void;
}

interface ScrapeBatchResult {
  summary: {
    requested: number;
    successCount: number;
    blockedCount: number;
    errorCount: number;
  };
  results: Array<{
    url: string;
    item?: ScrapedPlantCatalogItem;
    log: ScraperRunLog;
  }>;
  snapshot: TechWorkspaceResponse;
}

const AVAIL_OPTIONS: CatalogAvailabilityStatus[] = [
  'In Stock',
  'Low Stock',
  'Out of Stock',
  'Pre-Order',
  'Unknown',
];

const CATEGORY_OPTIONS: Array<{ value: CatalogItemCategory; label: string }> = [
  { value: 'plant', label: 'Plant' },
  { value: 'pot', label: 'Pot / Planter' },
  { value: 'soil_mix', label: 'Soil Mix' },
  { value: 'compost', label: 'Compost' },
  { value: 'fertilizer', label: 'Fertilizer' },
  { value: 'seed', label: 'Seed' },
  { value: 'tool', label: 'Tool' },
  { value: 'decor', label: 'Decor' },
  { value: 'other', label: 'Other' },
];

const METHOD_LABELS: Record<ScrapedPlantCatalogItem['extractionMethod'], string> = {
  json_ld: 'JSON-LD',
  dom_structured: 'DOM Parser',
  gemini_ai: 'AI Structured',
  seed: 'Reference Seed',
  vendor_feed: 'Vendor Feed',
  sitemap_index: 'Sitemap Index',
  storefront_api: 'Storefront API',
};

const ORIGIN_LABELS: Record<ScrapedPlantCatalogItem['dataOrigin'], string> = {
  scraped: 'Scraped',
  vendor_direct: 'Vendor Direct',
  manual: 'Manual',
};

function isSafeHttpUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function formatPrice(price: number | null | undefined, currency = 'INR'): string {
  if (price === null || price === undefined || Number.isNaN(price)) return '—';
  const symbol = currency === 'INR' ? '₹' : `${currency} `;
  return `${symbol}${price.toLocaleString('en-IN')}`;
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function availabilityTone(status: CatalogAvailabilityStatus): string {
  switch (status) {
    case 'In Stock':
      return 'text-[#1B3B2B] bg-[#E8F1EB]';
    case 'Low Stock':
      return 'text-[#8B5A12] bg-[#FAF0DC]';
    case 'Out of Stock':
      return 'text-[#963B25] bg-[#FCEAE6]';
    case 'Pre-Order':
      return 'text-[#285075] bg-[#E8F0F8]';
    default:
      return 'text-[#5A635B] bg-[#EFECE5]';
  }
}

function availabilityDot(status: CatalogAvailabilityStatus): string {
  switch (status) {
    case 'In Stock':
      return 'bg-[#2C6B49]';
    case 'Low Stock':
      return 'bg-[#C4821D]';
    case 'Out of Stock':
      return 'bg-[#C25E3A]';
    case 'Pre-Order':
      return 'bg-[#3D72A4]';
    default:
      return 'bg-[#8A918B]';
  }
}

function csvCell(val: unknown): string {
  let str = String(val ?? '');
  if (typeof val === 'string' && str.length > 0 && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

async function techApiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  return catalogApiFetch<T>(url, init);
}

export default function TechConsole({
  user,
  onOpenCustomerStudio,
  onOpenSampleInStudio,
  onOpenWhatsApp,
  onOpenAccount,
  onLogout,
}: TechConsoleProps) {
  const catalogAuth = useCatalogAuth();
  const [activeTab, setActiveTab] = useState<TechTab>('scrape');
  const [workspace, setWorkspace] = useState<TechWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quotaUpgradeUrl, setQuotaUpgradeUrl] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  // Scrape & Crawl form state
  const [scrapeMode, setScrapeMode] = useState<'urls' | 'crawl'>('crawl');
  const [selectedVendorStoreId, setSelectedVendorStoreId] = useState<string>('auto');
  const [crawlMaxPages, setCrawlMaxPages] = useState(500);
  const [crawlStartOffset, setCrawlStartOffset] = useState(0);
  const [crawlFetchAll, setCrawlFetchAll] = useState(false);
  const [crawlSitemapOnly, setCrawlSitemapOnly] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [overrideMinDelay, setOverrideMinDelay] = useState('');
  const [overrideMaxDelay, setOverrideMaxDelay] = useState('');
  const [scraping, setScraping] = useState(false);
  const [lastBatch, setLastBatch] = useState<ScrapeBatchResult | null>(null);
  const [lastCrawl, setLastCrawl] = useState<{
    vendorStoreId: string;
    vendorStoreName: string;
    visitedCount: number;
    savedCount?: number;
    savedItems: ScrapedPlantCatalogItem[];
    skippedIrrelevantCount: number;
    blockedCount: number;
    errorCount: number;
    spaDetected?: boolean;
    sitemapProductCount?: number;
    logs: ScraperRunLog[];
  } | null>(null);

  // Catalog filter & server-side pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<CatalogAvailabilityStatus | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [dataOriginFilter, setDataOriginFilter] = useState<'all' | 'scraped' | 'vendor_direct' | 'manual'>('all');
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogPageSize, setCatalogPageSize] = useState<50 | 100>(50);
  const [pagedItems, setPagedItems] = useState<ScrapedPlantCatalogItem[]>([]);
  const [pagedTotal, setPagedTotal] = useState(0);
  const [pagedTotalPages, setPagedTotalPages] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(false);

  // Bulk selection & delete modal state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteScope, setBulkDeleteScope] = useState<
    'store_scraped' | 'store_all' | 'all_scraped' | 'all_items'
  >('store_scraped');
  const [bulkDeleteStoreId, setBulkDeleteStoreId] = useState<string>('');
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  // Modals / Drawers
  const [selectedItem, setSelectedItem] = useState<ScrapedPlantCatalogItem | null>(null);
  const [editingItem, setEditingItem] = useState<ScrapedPlantCatalogItem | null>(null);
  const [deletingItem, setDeletingItem] = useState<ScrapedPlantCatalogItem | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Edit form fields
  const [editName, setEditName] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editMrp, setEditMrp] = useState('');
  const [editAvail, setEditAvail] = useState<CatalogAvailabilityStatus>('In Stock');
  const [editCategory, setEditCategory] = useState<CatalogItemCategory>('plant');
  const [editSize, setEditSize] = useState('');
  const [editSoilMix, setEditSoilMix] = useState('');

  // Manual add fields
  const [addName, setAddName] = useState('');
  const [addUrl, setAddUrl] = useState('');
  const [addPrice, setAddPrice] = useState('');
  const [addAvail, setAddAvail] = useState<CatalogAvailabilityStatus>('In Stock');
  const [addCategory, setAddCategory] = useState<CatalogItemCategory>('plant');
  const [addSize, setAddSize] = useState('');

  // Settings form state
  const [minDelayMs, setMinDelayMs] = useState(2500);
  const [maxDelayMs, setMaxDelayMs] = useState(6000);
  const [respectRobotsTxt, setRespectRobotsTxt] = useState(true);
  const [useAiParser, setUseAiParser] = useState(true);
  const [proxyRotationMode, setProxyRotationMode] = useState<'round_robin' | 'random'>('round_robin');
  const [proxyAddInput, setProxyAddInput] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const showToast = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  const syncSettingsFromSnapshot = useCallback((data: TechWorkspaceResponse) => {
    setMinDelayMs(data.settings.minDelayMs);
    setMaxDelayMs(data.settings.maxDelayMs);
    setRespectRobotsTxt(data.settings.respectRobotsTxt);
    setUseAiParser(data.settings.useAiParser);
    setProxyRotationMode(data.settings.proxyRotationMode);
  }, []);

  const captureQuotaError = useCallback((err: unknown) => {
    if (err instanceof CatalogApiError && err.code === 'QUOTA_EXCEEDED' && err.upgradeUrl) {
      setQuotaUpgradeUrl(err.upgradeUrl);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!catalogAuth.firebaseUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await techApiFetch<TechWorkspaceResponse>('/api/tech/workspace');
      setWorkspace(data);
      setQuotaUpgradeUrl(null);
      syncSettingsFromSnapshot(data);
    } catch (err) {
      captureQuotaError(err);
      setError(err instanceof Error ? err.message : 'Unable to load tech catalog console.');
    } finally {
      setLoading(false);
    }
  }, [catalogAuth.firebaseUser, captureQuotaError, syncSettingsFromSnapshot]);

  const loadCatalogPage = useCallback(
    async (pageOverride?: number) => {
      if (!catalogAuth.firebaseUser) return;
      const targetPage = pageOverride ?? catalogPage;
      setCatalogLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(catalogPageSize),
        });
        if (searchQuery.trim()) qs.set('search', searchQuery.trim());
        if (vendorFilter !== 'all') qs.set('vendorStoreId', vendorFilter);
        if (availabilityFilter !== 'all') qs.set('availability', availabilityFilter);
        if (categoryFilter !== 'all') qs.set('category', categoryFilter);
        if (dataOriginFilter !== 'all') qs.set('dataOrigin', dataOriginFilter);

        const data = await techApiFetch<{
          items: ScrapedPlantCatalogItem[];
          total: number;
          page: number;
          pageSize: number;
          totalPages: number;
        }>(`/api/tech/catalog?${qs.toString()}`);

        setPagedItems(data.items);
        setPagedTotal(data.total);
        setPagedTotalPages(Math.max(1, data.totalPages));
        if (data.page !== catalogPage) setCatalogPage(data.page);
      } catch (err) {
        captureQuotaError(err);
        showToast(err instanceof Error ? err.message : 'Unable to load catalog items.', 'error');
      } finally {
        setCatalogLoading(false);
      }
    },
    [
      catalogAuth.firebaseUser,
      captureQuotaError,
      catalogPage,
      catalogPageSize,
      searchQuery,
      vendorFilter,
      availabilityFilter,
      categoryFilter,
      dataOriginFilter,
      showToast,
    ]
  );

  const handleSeedStarter = async () => {
    setSeeding(true);
    try {
      const res = await techApiFetch<{ seeded: boolean; snapshot: TechWorkspaceResponse }>(
        '/api/tech/seed',
        { method: 'POST' }
      );
      setWorkspace(res.snapshot);
      syncSettingsFromSnapshot(res.snapshot);
      showToast(
        res.seeded
          ? 'Seeded Urvann starter vendor store and reference Marigold record.'
          : 'Starter Urvann store is already present; refreshed reference record.'
      );
    } catch (err) {
      captureQuotaError(err);
      showToast(err instanceof Error ? err.message : 'Unable to seed starter catalog.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    if (!catalogAuth.authReady) return;
    if (!catalogAuth.firebaseUser) {
      setWorkspace(null);
      setPagedItems([]);
      setPagedTotal(0);
      setError('');
      setLoading(false);
      return;
    }
    void loadWorkspace();
  }, [catalogAuth.authReady, catalogAuth.firebaseUser, loadWorkspace]);

  useEffect(() => {
    if (activeTab === 'catalog' && catalogAuth.authReady && catalogAuth.firebaseUser) {
      const timer = setTimeout(() => {
        void loadCatalogPage();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [activeTab, catalogAuth.authReady, catalogAuth.firebaseUser, loadCatalogPage]);

  const filteredCatalog = useMemo(() => pagedItems, [pagedItems]);

  const allPageSelected =
    pagedItems.length > 0 && pagedItems.every((item) => selectedIds.has(item.id));

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const item of pagedItems) next.delete(item.id);
      } else {
        for (const item of pagedItems) next.add(item.id);
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStartScrape = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMin = Number(overrideMinDelay);
    const parsedMax = Number(overrideMaxDelay);
    const delayOverrides = {
      ...(overrideMinDelay && Number.isFinite(parsedMin) && parsedMin >= 1000
        ? { minDelayMs: Math.round(parsedMin) }
        : {}),
      ...(overrideMaxDelay && Number.isFinite(parsedMax) && parsedMax >= 1000
        ? { maxDelayMs: Math.round(parsedMax) }
        : {}),
    };
    const storeOverride =
      selectedVendorStoreId !== 'auto' ? { vendorStoreId: selectedVendorStoreId } : {};

    if (scrapeMode === 'crawl') {
      const selectedStore = workspace?.vendorStores.find((s) => s.id === selectedVendorStoreId);
      const seedUrl = urlInput.split('\n')[0]?.trim() || selectedStore?.websiteUrl || '';
      if (!seedUrl) {
        showToast('Enter a vendor website URL or choose an existing vendor store.', 'error');
        return;
      }

      setScraping(true);
      setLastBatch(null);
      try {
        const res = await techApiFetch<{
          crawl: NonNullable<typeof lastCrawl>;
          snapshot: TechWorkspaceResponse;
        }>('/api/tech/crawl', {
          method: 'POST',
          body: JSON.stringify({
            seedUrl,
            maxPages: crawlFetchAll ? 50000 : Math.max(1, Math.min(50000, crawlMaxPages)),
            startOffset: Math.max(0, Math.round(crawlStartOffset)),
            fetchAll: crawlFetchAll,
            sitemapOnly: crawlSitemapOnly,
            ...storeOverride,
            ...delayOverrides,
          }),
        });
        setLastCrawl(res.crawl);
        setWorkspace(res.snapshot);
        syncSettingsFromSnapshot(res.snapshot);
        if (activeTab === 'catalog') void loadCatalogPage(1);
        const totalSaved = res.crawl.savedCount ?? res.crawl.savedItems.length;
        showToast(
          `Crawled ${res.crawl.visitedCount.toLocaleString('en-IN')} page(s) for ${res.crawl.vendorStoreName}: saved ${totalSaved.toLocaleString('en-IN')} product(s), skipped ${res.crawl.skippedIrrelevantCount.toLocaleString('en-IN')} non-product page(s).`
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Website crawl failed.', 'error');
      } finally {
        setScraping(false);
      }
      return;
    }

    const urls = urlInput
      .split(/[\n,]+/)
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length === 0) {
      showToast('Enter at least one nursery product URL.', 'error');
      return;
    }

    setScraping(true);
    setLastCrawl(null);
    try {
      const data = await techApiFetch<ScrapeBatchResult>('/api/tech/scrape', {
        method: 'POST',
        body: JSON.stringify({
          urls: urls.slice(0, 5),
          ...storeOverride,
          ...delayOverrides,
        }),
      });
      setLastBatch(data);
      setWorkspace(data.snapshot);
      syncSettingsFromSnapshot(data.snapshot);

      const { successCount, blockedCount, errorCount } = data.summary;
      if (successCount > 0) {
        showToast(
          `Saved ${successCount} product(s)${blockedCount ? `, ${blockedCount} skipped by robots.txt` : ''}${errorCount ? `, ${errorCount} failed` : ''}.`
        );
      } else if (blockedCount > 0) {
        showToast('Target path is disallowed by robots.txt and was skipped.', 'error');
      } else {
        showToast('Could not extract product data from the provided URL(s).', 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Scrape request failed.', 'error');
    } finally {
      setScraping(false);
    }
  };

  const openEditModal = (item: ScrapedPlantCatalogItem) => {
    setEditingItem(item);
    setEditName(item.productName);
    setEditPrice(item.price !== null ? String(item.price) : '');
    setEditMrp(item.mrp !== null && item.mrp !== undefined ? String(item.mrp) : '');
    setEditAvail(item.availability);
    setEditCategory(item.category);
    setEditSize(item.potOrBagSize || '');
    setEditSoilMix(item.idealSoilMix || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    setSavingEdit(true);
    try {
      const data = await techApiFetch<{
        item: ScrapedPlantCatalogItem;
        snapshot: TechWorkspaceResponse;
      }>(`/api/tech/catalog/${encodeURIComponent(editingItem.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          productName: editName.trim(),
          price: editPrice.trim() === '' ? null : Number(editPrice),
          mrp: editMrp.trim() === '' ? null : Number(editMrp),
          availability: editAvail,
          category: editCategory,
          potOrBagSize: editSize.trim(),
          idealSoilMix: editSoilMix.trim(),
        }),
      });
      setWorkspace(data.snapshot);
      if (selectedItem?.id === data.item.id) setSelectedItem(data.item);
      setEditingItem(null);
      showToast(`Updated "${data.item.productName}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update record.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setSavingEdit(true);
    try {
      const data = await techApiFetch<{ deleted: boolean; snapshot: TechWorkspaceResponse }>(
        `/api/tech/catalog/${encodeURIComponent(deletingItem.id)}`,
        { method: 'DELETE' }
      );
      setWorkspace(data.snapshot);
      if (selectedItem?.id === deletingItem.id) setSelectedItem(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deletingItem.id);
        return next;
      });
      setDeletingItem(null);
      void loadCatalogPage();
      showToast('Removed catalog record.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete record.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleBulkDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      const data = await techApiFetch<{
        deletedCount: number;
        remainingCount: number;
        snapshot: TechWorkspaceResponse;
      }>('/api/tech/catalog/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      setWorkspace(data.snapshot);
      setSelectedIds(new Set());
      void loadCatalogPage(1);
      showToast(`Deleted ${data.deletedCount.toLocaleString('en-IN')} selected record(s).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk delete failed.', 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleConfirmBulkDeleteModal = async () => {
    setBulkDeleting(true);
    try {
      const targetStoreId =
        bulkDeleteStoreId || (vendorFilter !== 'all' ? vendorFilter : workspace?.vendorStores[0]?.id || '');

      let payload: Record<string, unknown>;
      if (bulkDeleteScope === 'store_scraped') {
        if (!targetStoreId) {
          showToast('Select a vendor store to delete scraped items from.', 'error');
          setBulkDeleting(false);
          return;
        }
        payload = { vendorStoreId: targetStoreId, onlyScraped: true };
      } else if (bulkDeleteScope === 'store_all') {
        if (!targetStoreId) {
          showToast('Select a vendor store to clear.', 'error');
          setBulkDeleting(false);
          return;
        }
        payload = { vendorStoreId: targetStoreId, onlyScraped: false };
      } else if (bulkDeleteScope === 'all_scraped') {
        payload = { deleteAll: true, onlyScraped: true };
      } else {
        payload = { deleteAll: true, onlyScraped: false };
      }

      const data = await techApiFetch<{
        deletedCount: number;
        remainingCount: number;
        snapshot: TechWorkspaceResponse;
      }>('/api/tech/catalog/bulk-delete', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setWorkspace(data.snapshot);
      setSelectedIds(new Set());
      setSelectedItem(null);
      setBulkDeleteOpen(false);
      setCatalogPage(1);
      void loadCatalogPage(1);
      showToast(
        `Bulk deleted ${data.deletedCount.toLocaleString('en-IN')} item(s). ${data.remainingCount.toLocaleString('en-IN')} remaining.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk delete failed.', 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleAddManualItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    try {
      await techApiFetch('/api/tech/catalog', {
        method: 'POST',
        body: JSON.stringify({
          productName: addName.trim(),
          sourceUrl: addUrl.trim(),
          price: addPrice.trim() === '' ? null : Number(addPrice),
          availability: addAvail,
          category: addCategory,
          potOrBagSize: addSize.trim(),
        }),
      });
      setAddModalOpen(false);
      setAddName('');
      setAddUrl('');
      setAddPrice('');
      setAddSize('');
      await loadWorkspace();
      void loadCatalogPage(1);
      showToast('Catalog entry saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add entry.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const proxyUrlsToAdd = proxyAddInput
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const data = await techApiFetch<{ snapshot: TechWorkspaceResponse }>('/api/tech/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          minDelayMs,
          maxDelayMs: Math.max(minDelayMs, maxDelayMs),
          respectRobotsTxt,
          useAiParser,
          proxyRotationMode,
          ...(proxyUrlsToAdd.length > 0 ? { proxyUrlsToAdd } : {}),
        }),
      });
      setWorkspace(data.snapshot);
      syncSettingsFromSnapshot(data.snapshot);
      setProxyAddInput('');
      showToast('Scraper politeness & proxy settings saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearStoredProxies = async () => {
    setSavingSettings(true);
    try {
      const data = await techApiFetch<{ snapshot: TechWorkspaceResponse }>('/api/tech/settings', {
        method: 'PATCH',
        body: JSON.stringify({ clearStoredProxies: true }),
      });
      setWorkspace(data.snapshot);
      showToast('Stored proxies cleared (environment proxies remain active if set).');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear proxies.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const triggerStreamExport = async (format: 'csv' | 'jsonl' | 'json', scope: 'filtered' | 'all') => {
    const qs = new URLSearchParams({ format });
    if (scope === 'filtered') {
      if (searchQuery.trim()) qs.set('search', searchQuery.trim());
      if (vendorFilter !== 'all') qs.set('vendorStoreId', vendorFilter);
      if (availabilityFilter !== 'all') qs.set('availability', availabilityFilter);
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      if (dataOriginFilter !== 'all') qs.set('dataOrigin', dataOriginFilter);
    }
    setExportMenuOpen(false);
    const label = format === 'csv' ? 'CSV' : format === 'jsonl' ? 'JSON Lines (.jsonl)' : 'JSON';
    showToast(
      scope === 'all'
        ? `Streaming full catalog export (${label})…`
        : `Streaming matching catalog records (${label})…`
    );
    try {
      await streamAuthenticatedExport({
        query: qs,
        fallbackFilename: `ai-scape-vendor-catalog-${new Date().toISOString().slice(0, 10)}.${format}`,
      });
    } catch (err) {
      captureQuotaError(err);
      showToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  };

  const [downloadingSql, setDownloadingSql] = useState(false);

  const handleDownloadPlantSpeciesSql = async () => {
    setDownloadingSql(true);
    showToast('Downloading Plant Species & Vendor SQL file…');
    try {
      await streamPlantSpeciesSqlDownload();
      showToast('Downloaded ai-scape-plant-species-schema-and-seed.sql');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'SQL download failed.', 'error');
    } finally {
      setDownloadingSql(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'ID',
      'Vendor Store',
      'Data Origin',
      'Product Name',
      'Botanical Name',
      'Category',
      'Pot / Bag Size',
      'Price',
      'MRP',
      'Currency',
      'Availability',
      'Source Domain',
      'Source URL',
      'Ideal Soil Mix',
      'Updated At',
    ];
    const rows = filteredCatalog.map((i) => [
      csvCell(i.id),
      csvCell(i.vendorStoreName),
      csvCell(i.dataOrigin),
      csvCell(i.productName),
      csvCell(i.botanicalName || ''),
      csvCell(i.category),
      csvCell(i.potOrBagSize || ''),
      csvCell(i.price ?? ''),
      csvCell(i.mrp ?? ''),
      csvCell(i.currency),
      csvCell(i.availability),
      csvCell(i.sourceDomain),
      csvCell(i.sourceUrl),
      csvCell(i.idealSoilMix || ''),
      csvCell(i.updatedAt),
    ]);
    const csv = [header.map(csvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `ai-scape-vendor-catalog-page-${catalogPage}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(dlUrl);
    setExportMenuOpen(false);
  };

  const cliSample =
    scrapeMode === 'crawl'
      ? `FIREBASE_ID_TOKEN="<paste token>" npx tsx scripts/scrape-nursery.ts --crawl "${urlInput.split('\n')[0]?.trim() || 'https://www.urvann.com'}" ${crawlFetchAll ? '--all' : `--max-pages=${crawlMaxPages}`}${crawlStartOffset > 0 ? ` --start=${Math.max(0, Math.round(crawlStartOffset))}` : ''}${crawlSitemapOnly ? ' --sitemap-only' : ''} --min-delay=${minDelayMs} --max-delay=${maxDelayMs}`
      : `FIREBASE_ID_TOKEN="<paste token>" npx tsx scripts/scrape-nursery.ts "${urlInput.split('\n')[0]?.trim() || 'https://example-nursery.com/product/marigold'}" --min-delay=${minDelayMs} --max-delay=${maxDelayMs}`;

  const copyCli = async () => {
    try {
      await navigator.clipboard.writeText(cliSample);
      showToast('CLI command copied.');
    } catch {
      showToast('Could not copy automatically.', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F4EE] text-[#181C18]">
      {/* Header */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4]/95 px-4 sm:px-6 backdrop-blur-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1B3B2B] text-[#FAF8F4]">
            <Cpu className="h-4.5 w-4.5" />
          </div>
          <div className="leading-none truncate">
            <span className="font-display text-lg font-semibold tracking-tight text-[#181C18]">
              AI Scape
            </span>
            <p className="text-[11px] text-[#6B746C] mt-0.5 truncate">
              Tech Catalog & Nursery Scraper · {user.name}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E4DFD4] bg-white px-2.5 text-xs font-medium text-[#2E352F] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap shrink-0"
            title="Refresh catalog"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={onOpenCustomerStudio}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E4DFD4] bg-white px-2.5 text-xs font-medium text-[#2E352F] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Studio Preview</span>
          </button>
          <button
            type="button"
            onClick={onOpenWhatsApp}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E4DFD4] bg-white px-2.5 text-xs font-medium text-[#2E352F] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span className="hidden md:inline">WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={onOpenAccount}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E4DFD4] bg-white px-2.5 text-xs font-medium text-[#2E352F] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap shrink-0"
          >
            <UserCircle2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">{user.phone}</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E4DFD4] bg-white px-2.5 text-xs font-medium text-[#8C3B28] hover:bg-[#FCEAE6] cursor-pointer whitespace-nowrap shrink-0"
            title="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
        {toast && (
          <div
            className={`fixed right-5 bottom-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm shadow-lg ${
              toast.tone === 'success'
                ? 'border-[#C8DDD0] bg-[#1B3B2B] text-white'
                : 'border-[#E6B8AC] bg-[#8C3B28] text-white'
            }`}
          >
            {toast.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        )}

        <FirestoreAuthBanner
          firebaseUser={catalogAuth.firebaseUser}
          authReady={catalogAuth.authReady}
          signingIn={catalogAuth.signingIn}
          authError={catalogAuth.authError}
          isExpectedOwner={catalogAuth.isExpectedOwner}
          quotaUpgradeUrl={quotaUpgradeUrl}
          onConnect={() => void catalogAuth.connectGoogle()}
          onDisconnect={() => void catalogAuth.disconnectGoogle()}
          getIdToken={catalogAuth.getIdToken}
        />

        {error && (
          <div className="rounded-xl border border-[#E6B8AC] bg-[#FCEAE6] px-4 py-3 text-sm text-[#8C3B28]">
            {error}
          </div>
        )}

        {catalogAuth.firebaseUser && workspace && workspace.vendorStores.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D7D1C4] bg-white px-4 py-3 text-xs">
            <div className="text-[#434B44]">
              <span className="font-semibold text-[#181C18]">Your Firestore catalog is empty.</span>{' '}
              Add a nursery URL below or seed the starter Urvann vendor store with a reference Marigold record.
            </div>
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedStarter()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{seeding ? 'Seeding…' : 'Seed Urvann Starter Store'}</span>
            </button>
          </div>
        )}

        {/* KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-4">
            <p className="text-xs font-medium text-[#6B746C]">Catalog Records</p>
            <p className="mt-1 font-display text-2xl font-semibold text-[#181C18] tabular-nums">
              {workspace?.stats.totalItems ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-4">
            <p className="text-xs font-medium text-[#6B746C]">In Stock</p>
            <p className="mt-1 font-display text-2xl font-semibold text-[#1B3B2B] tabular-nums">
              {workspace?.stats.inStockCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-4">
            <p className="text-xs font-medium text-[#6B746C]">Out of Stock</p>
            <p className="mt-1 font-display text-2xl font-semibold text-[#C25E3A] tabular-nums">
              {workspace?.stats.outOfStockCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-4">
            <p className="text-xs font-medium text-[#6B746C]">Vendor Stores (Active)</p>
            <p className="mt-1 font-display text-2xl font-semibold text-[#181C18] tabular-nums">
              {workspace?.stats.activeVendorStores ?? 0}
              <span className="ml-1 text-sm font-normal text-[#6B746C]">
                / {workspace?.vendorStores.length ?? 0}
              </span>
            </p>
          </div>
        </section>

        {/* Tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto border-b border-[#E4DFD4]">
          {(
            [
              { id: 'scrape', label: 'Scrape URLs', icon: Globe },
              {
                id: 'catalog',
                label: `Plant & Material DB (${(workspace?.stats.totalItems ?? 0).toLocaleString('en-IN')})`,
                icon: Database,
              },
              { id: 'settings', label: 'Politeness & Proxies', icon: ShieldCheck },
              {
                id: 'logs',
                label: `Run Logs (${workspace?.logs.length ?? 0})`,
                icon: ScrollText,
              },
              {
                id: 'samples',
                label: `Sample Spaces (${SAMPLE_SPACES.length})`,
                icon: LayoutGrid,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#1B3B2B] text-[#1B3B2B]'
                    : 'border-transparent text-[#6B746C] hover:text-[#181C18]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Tab 1: Scrape URLs */}
        {activeTab === 'scrape' && (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="space-y-5">
              <form
                onSubmit={(e) => void handleStartScrape(e)}
                className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#181C18]">
                      {scrapeMode === 'crawl'
                        ? 'Crawl Vendor Website (Products Only)'
                        : 'Scrape Specific Product URLs'}
                    </h2>
                    <p className="mt-1 text-xs text-[#6B746C]">
                      {scrapeMode === 'crawl'
                        ? 'Discovers same-domain links via sitemap & internal navigation, skips irrelevant pages (about/cart/blog/policy), and saves only plant/material products into that Vendor Store.'
                        : 'Paste 1 to 5 nursery product URLs (one per line). Each page is fetched politely with random delays, rotating proxies, and robots.txt checks.'}
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg border border-[#D7D1C4] bg-white p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setScrapeMode('crawl')}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                        scrapeMode === 'crawl'
                          ? 'bg-[#1B3B2B] text-white'
                          : 'text-[#5A635B] hover:text-[#181C18]'
                      }`}
                    >
                      Crawl Website
                    </button>
                    <button
                      type="button"
                      onClick={() => setScrapeMode('urls')}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                        scrapeMode === 'urls'
                          ? 'bg-[#1B3B2B] text-white'
                          : 'text-[#5A635B] hover:text-[#181C18]'
                      }`}
                    >
                      Specific URLs
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-[minmax(0,1fr)_160px] gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#6B746C] mb-1">
                      Target Vendor Store
                    </label>
                    <select
                      value={selectedVendorStoreId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedVendorStoreId(nextId);
                        const found = workspace?.vendorStores.find((s) => s.id === nextId);
                        if (found && scrapeMode === 'crawl') {
                          setUrlInput(found.websiteUrl);
                          setCrawlMaxPages(Math.min(50000, found.maxPagesPerCrawl || 500));
                          setCrawlFetchAll(false);
                        }
                      }}
                      className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-2.5 text-sm text-[#181C18] focus:border-[#1B3B2B] focus:outline-none"
                    >
                      <option value="auto">Auto-create / match store by website domain</option>
                      {workspace?.vendorStores.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} ({st.domain}) — {st.itemCount.toLocaleString('en-IN')} items
                        </option>
                      ))}
                    </select>
                  </div>
                  {scrapeMode === 'crawl' && (
                    <div>
                      <label className="block text-[11px] font-medium text-[#6B746C] mb-1">
                        Max pages (1–50,000)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50000}
                        disabled={crawlFetchAll}
                        value={crawlFetchAll ? 50000 : crawlMaxPages}
                        onChange={(e) => {
                          setCrawlFetchAll(false);
                          setCrawlMaxPages(Math.max(1, Math.min(50000, Number(e.target.value) || 1)));
                        }}
                        className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm tabular-nums disabled:bg-[#F3EFE6] disabled:text-[#6B746C] focus:border-[#1B3B2B] focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {scrapeMode === 'crawl' && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#E4DFD4] bg-white px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-[#6B746C] mr-1">Limit:</span>
                      {[50, 250, 1000, 5000].map((preset) => {
                        const active = !crawlFetchAll && crawlMaxPages === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setCrawlFetchAll(false);
                              setCrawlMaxPages(preset);
                            }}
                            className={`h-7 rounded-md border px-2.5 text-[11px] font-medium tabular-nums cursor-pointer ${
                              active
                                ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                                : 'border-[#D7D1C4] bg-[#FAF8F4] text-[#2E352F] hover:bg-[#EFECE5]'
                            }`}
                          >
                            {preset.toLocaleString('en-IN')}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          setCrawlFetchAll(true);
                        }}
                        className={`h-7 rounded-md border px-2.5 text-[11px] font-medium cursor-pointer ${
                          crawlFetchAll
                            ? 'border-[#1B3B2B] bg-[#1B3B2B] text-white'
                            : 'border-[#D7D1C4] bg-[#FAF8F4] text-[#2E352F] hover:bg-[#EFECE5]'
                        }`}
                      >
                        All products
                      </button>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-[#2E352F] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={crawlSitemapOnly}
                        onChange={(e) => setCrawlSitemapOnly(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#1B3B2B]"
                      />
                      <span>Names &amp; URLs only (skip prices, features &amp; care tips)</span>
                    </label>
                  </div>
                )}

                {scrapeMode === 'crawl' && (
                  <p className="text-[11px] text-[#6B746C] leading-relaxed">
                    Full product extraction fetches prices, MRP, stock, features, descriptions, care
                    tips (light, watering, soil mix, placement), FAQs, and product URLs in polite
                    batches with randomized delays. For very large sites (30,000+ products), use the
                    CLI command on the right to avoid browser timeouts—every batch saves
                    incrementally and can be resumed with <span className="font-mono">--start</span>.
                  </p>
                )}

                <textarea
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  rows={scrapeMode === 'crawl' ? 2 : 4}
                  placeholder={
                    scrapeMode === 'crawl'
                      ? 'https://www.urvann.com'
                      : 'https://www.urvann.com/product/marigold-genda-any-colour-in-4-inch-nursery-bag\nhttps://example-nursery.com/product/areca-palm'
                  }
                  className="w-full rounded-lg border border-[#D7D1C4] bg-white px-3 py-2.5 text-sm text-[#181C18] placeholder:text-[#98A098] focus:border-[#1B3B2B] focus:outline-none font-mono"
                />

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:max-w-lg">
                  <div>
                    <label className="block text-[11px] font-medium text-[#6B746C] mb-1">
                      Min delay override (ms)
                    </label>
                    <input
                      type="number"
                      min={1000}
                      max={30000}
                      value={overrideMinDelay}
                      onChange={(e) => setOverrideMinDelay(e.target.value)}
                      placeholder={String(minDelayMs)}
                      className="w-full rounded-lg border border-[#D7D1C4] bg-white px-3 py-1.5 text-sm tabular-nums focus:border-[#1B3B2B] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#6B746C] mb-1">
                      Max delay override (ms)
                    </label>
                    <input
                      type="number"
                      min={1000}
                      max={45000}
                      value={overrideMaxDelay}
                      onChange={(e) => setOverrideMaxDelay(e.target.value)}
                      placeholder={String(maxDelayMs)}
                      className="w-full rounded-lg border border-[#D7D1C4] bg-white px-3 py-1.5 text-sm tabular-nums focus:border-[#1B3B2B] focus:outline-none"
                    />
                  </div>
                  {scrapeMode === 'crawl' && (
                    <div>
                      <label className="block text-[11px] font-medium text-[#6B746C] mb-1">
                        Start offset (resume)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={crawlStartOffset}
                        onChange={(e) =>
                          setCrawlStartOffset(Math.max(0, Math.round(Number(e.target.value) || 0)))
                        }
                        placeholder="0"
                        className="w-full rounded-lg border border-[#D7D1C4] bg-white px-3 py-1.5 text-sm tabular-nums focus:border-[#1B3B2B] focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={scraping}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1B3B2B] px-4 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <Globe className={`h-4 w-4 ${scraping ? 'animate-spin' : ''}`} />
                    <span>
                      {scraping
                        ? scrapeMode === 'crawl'
                          ? 'Crawling vendor site…'
                          : 'Scraping politely…'
                        : scrapeMode === 'crawl'
                        ? 'Crawl Vendor Store'
                        : 'Start Scrape'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setUrlInput('')}
                    disabled={scraping}
                    className="inline-flex h-10 items-center rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-sm font-medium text-[#434B44] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap"
                  >
                    Clear
                  </button>
                </div>
              </form>

              {lastCrawl && (
                <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#181C18]">
                      Crawl Summary — {lastCrawl.vendorStoreName}
                    </h3>
                    <span className="text-xs text-[#6B746C] tabular-nums">
                      {lastCrawl.visitedCount.toLocaleString('en-IN')} visited ·{' '}
                      {(lastCrawl.savedCount ?? lastCrawl.savedItems.length).toLocaleString('en-IN')} saved ·{' '}
                      {lastCrawl.skippedIrrelevantCount.toLocaleString('en-IN')} irrelevant skipped ·{' '}
                      {lastCrawl.blockedCount.toLocaleString('en-IN')} robots ·{' '}
                      {lastCrawl.errorCount.toLocaleString('en-IN')} errors
                    </span>
                  </div>
                  {lastCrawl.spaDetected && (
                    <div className="rounded-lg border border-[#E5D3AD] bg-[#FAF0DC] px-3.5 py-2.5 text-xs text-[#70490F] leading-relaxed">
                      <strong>JavaScript-only storefront detected:</strong> Only product names,
                      sizes, images, and URLs were imported from the public sitemap (
                      {(lastCrawl.sitemapProductCount ?? lastCrawl.savedCount ?? lastCrawl.savedItems.length).toLocaleString('en-IN')}{' '}
                      URLs discovered). Uncheck &ldquo;Names &amp; URLs only&rdquo; to pull full
                      prices, features, descriptions, and care tips when supported, or import a{' '}
                      <strong>Vendor Direct Feed</strong> in the Owner Console&apos;s Vendor Stores tab.
                    </div>
                  )}
                  <div className="divide-y divide-[#ECE7DC]">
                    {lastCrawl.logs.map((log) => {
                      const saved = lastCrawl.savedItems.find((i) => i.id === log.productId);
                      return (
                        <div
                          key={log.id}
                          className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#181C18] truncate">
                              {saved?.productName || log.url}
                            </p>
                            <p className="text-[11px] text-[#6B746C]">{log.message}</p>
                          </div>
                          {saved && (
                            <button
                              type="button"
                              onClick={() => setSelectedItem(saved)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D7D1C4] bg-white px-2.5 text-xs font-medium text-[#1B3B2B] hover:bg-[#F3EFE6] cursor-pointer shrink-0"
                            >
                              <span>Inspect</span>
                              <ChevronRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {lastBatch && (
                <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#181C18]">Latest Run Results</h3>
                    <span className="text-xs text-[#6B746C] tabular-nums">
                      {lastBatch.summary.successCount} saved · {lastBatch.summary.blockedCount} skipped · {lastBatch.summary.errorCount} errors
                    </span>
                  </div>

                  <div className="divide-y divide-[#ECE7DC]">
                    {lastBatch.results.map((r) => (
                      <div key={r.log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${
                                r.log.status === 'success'
                                  ? 'bg-[#2C6B49]'
                                  : r.log.status === 'blocked_robots'
                                  ? 'bg-[#C4821D]'
                                  : 'bg-[#C25E3A]'
                              }`}
                            />
                            <p className="text-sm font-medium text-[#181C18] truncate">
                              {r.item?.productName || r.log.domain}
                            </p>
                          </div>
                          <p className="mt-0.5 text-xs text-[#6B746C]">{r.log.message}</p>
                          <p className="mt-0.5 text-[11px] text-[#7D857E] tabular-nums">
                            Delay: {r.log.delayAppliedMs} ms · Proxy: {r.log.proxyUsed}
                            {r.log.httpStatus ? ` · HTTP ${r.log.httpStatus}` : ''}
                          </p>
                        </div>
                        {r.item && (
                          <button
                            type="button"
                            onClick={() => setSelectedItem(r.item!)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D7D1C4] bg-white px-3 text-xs font-medium text-[#1B3B2B] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                          >
                            <span>Inspect</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CLI Script Card */}
              <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-[#1B3B2B]" />
                    <h3 className="text-sm font-semibold text-[#181C18]">Standalone CLI Script</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyCli()}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D7D1C4] bg-white px-2.5 text-xs font-medium text-[#2E352F] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </button>
                </div>
                <p className="text-xs text-[#6B746C]">
                  Run bulk nursery scrapes from your terminal directly into Firestore using
                  <code className="mx-1 rounded bg-[#ECE7DC] px-1.5 py-0.5 text-[11px]">
                    scripts/scrape-nursery.ts
                  </code>
                  (click <span className="font-medium text-[#181C18]">Copy CLI Token</span> in the top bar first):
                </p>
                <pre className="overflow-x-auto rounded-lg bg-[#1C241E] px-3.5 py-2.5 text-xs text-[#E8F1EB] font-mono">
                  {cliSample}
                </pre>
                <p className="text-[11px] text-[#6B746C]">
                  Tip: Run with <code className="rounded bg-[#ECE7DC] px-1 py-0.5">--migrate-local</code> once to upload previously saved local records from <code className="rounded bg-[#ECE7DC] px-1 py-0.5">data/nursery_catalog.json</code> into Firestore.
                </p>
              </div>
            </section>

            {/* Right Sidebar: Active Politeness Status */}
            <aside className="space-y-4">
              <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#1B3B2B]" />
                  <h3 className="text-sm font-semibold text-[#181C18]">Active Safeguards</h3>
                </div>
                <dl className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <dt className="text-[#6B746C]">Random delay</dt>
                    <dd className="font-medium text-[#181C18] tabular-nums">
                      {((workspace?.settings.minDelayMs ?? minDelayMs) / 1000).toFixed(1)}s –{' '}
                      {((workspace?.settings.maxDelayMs ?? maxDelayMs) / 1000).toFixed(1)}s
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#6B746C]">robots.txt check</dt>
                    <dd className="font-medium text-[#1B3B2B]">
                      {workspace?.settings.respectRobotsTxt ?? true ? 'Honored' : 'Off'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#6B746C]">Rotating proxy pool</dt>
                    <dd className="font-medium text-[#181C18] tabular-nums">
                      {(workspace?.settings.proxyCount ?? 0) === 0
                        ? 'Direct'
                        : `${workspace?.settings.proxyCount} proxies (${workspace?.settings.proxyRotationMode === 'random' ? 'Random' : 'Round-robin'})`}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#6B746C]">Smart field parser</dt>
                    <dd className="font-medium text-[#181C18]">
                      {workspace?.settings.useAiParser && workspace?.geminiConfigured
                        ? 'Enabled'
                        : 'DOM / JSON-LD only'}
                    </dd>
                  </div>
                </dl>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="mt-1 inline-flex w-full h-9 items-center justify-center rounded-lg border border-[#D7D1C4] bg-white text-xs font-medium text-[#1B3B2B] hover:bg-[#F3EFE6] cursor-pointer"
                >
                  Adjust Delays & Proxies
                </button>
              </div>

              <div className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#C25E3A]" />
                  <h3 className="text-sm font-semibold text-[#181C18]">Structured Schema</h3>
                </div>
                <p className="text-xs text-[#6B746C] leading-relaxed">
                  Each scraped nursery page stores product name, price, MRP, pot/bag size, stock
                  availability, breadcrumbs, features, botanical notes, benefits, care tips, ideal
                  soil mix, and FAQs.
                </p>
                {workspace?.catalog[0] && (
                  <button
                    type="button"
                    onClick={() => setSelectedItem(workspace.catalog[0])}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B3B2B] hover:underline cursor-pointer"
                  >
                    <span>Preview latest record</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </aside>
          </div>
        )}

        {/* Tab 2: Plant & Material Database Table */}
        {activeTab === 'catalog' && (
          <section className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px] max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7E877F]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCatalogPage(1);
                    }}
                    placeholder="Search plant, botanical name, domain…"
                    className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white pl-9 pr-3 text-sm focus:border-[#1B3B2B] focus:outline-none"
                  />
                </div>
                <select
                  value={vendorFilter}
                  onChange={(e) => {
                    setVendorFilter(e.target.value);
                    setCatalogPage(1);
                    setSelectedIds(new Set());
                  }}
                  className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm text-[#2E352F] focus:border-[#1B3B2B] focus:outline-none"
                >
                  <option value="all">All vendor stores</option>
                  {workspace?.vendorStores.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.itemCount.toLocaleString('en-IN')})
                    </option>
                  ))}
                </select>
                <select
                  value={dataOriginFilter}
                  onChange={(e) => {
                    setDataOriginFilter(
                      e.target.value as 'all' | 'scraped' | 'vendor_direct' | 'manual'
                    );
                    setCatalogPage(1);
                  }}
                  className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm text-[#2E352F] focus:border-[#1B3B2B] focus:outline-none"
                >
                  <option value="all">All origins</option>
                  <option value="scraped">Scraped</option>
                  <option value="vendor_direct">Vendor Direct</option>
                  <option value="manual">Manual</option>
                </select>
                <select
                  value={availabilityFilter}
                  onChange={(e) => {
                    setAvailabilityFilter(e.target.value as CatalogAvailabilityStatus | 'all');
                    setCatalogPage(1);
                  }}
                  className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm text-[#2E352F] focus:border-[#1B3B2B] focus:outline-none"
                >
                  <option value="all">All availability</option>
                  {AVAIL_OPTIONS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setCatalogPage(1);
                  }}
                  className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm text-[#2E352F] focus:border-[#1B3B2B] focus:outline-none"
                >
                  <option value="all">All categories</option>
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setBulkDeleteStoreId(
                      vendorFilter !== 'all' ? vendorFilter : workspace?.vendorStores[0]?.id || ''
                    );
                    setBulkDeleteScope('store_scraped');
                    setBulkDeleteOpen(true);
                  }}
                  disabled={(workspace?.stats.totalItems ?? 0) === 0}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E6B8AC] bg-[#FCEAE6] px-3 text-xs font-medium text-[#963B25] hover:bg-[#F7DCD5] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Bulk Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadPlantSpeciesSql()}
                  disabled={downloadingSql}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1B3B2B]/25 bg-[#F2F7F4] px-3 text-xs font-medium text-[#1B3B2B] hover:bg-[#E5F0EA] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Download className={`h-3.5 w-3.5 ${downloadingSql ? 'animate-pulse' : ''}`} />
                  <span>{downloadingSql ? 'Downloading SQL…' : 'Plant Species SQL'}</span>
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setExportMenuOpen((prev) => !prev)}
                    disabled={(workspace?.stats.totalItems ?? 0) === 0}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D7D1C4] bg-white px-3 text-xs font-medium text-[#2E352F] hover:bg-[#F3EFE6] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export All</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[#6B746C]" />
                  </button>
                  {exportMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setExportMenuOpen(false)}
                      />
                      <div className="absolute right-0 z-30 mt-1.5 w-64 rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-1.5 shadow-lg text-xs">
                        <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B746C]">
                          Stream full filtered ({pagedTotal.toLocaleString('en-IN')})
                        </p>
                        <button
                          type="button"
                          onClick={() => triggerStreamExport('csv', 'filtered')}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#181C18] hover:bg-[#EFECE5] cursor-pointer"
                        >
                          <span className="font-medium">CSV spreadsheet (.csv)</span>
                          <span className="text-[10px] text-[#6B746C]">Excel</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerStreamExport('jsonl', 'filtered')}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#181C18] hover:bg-[#EFECE5] cursor-pointer"
                        >
                          <span className="font-medium">JSON Lines (.jsonl)</span>
                          <span className="text-[10px] text-[#1B3B2B]">Low RAM</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerStreamExport('json', 'filtered')}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#181C18] hover:bg-[#EFECE5] cursor-pointer"
                        >
                          <span className="font-medium">JSON array (.json)</span>
                          <span className="text-[10px] text-[#6B746C]">API</span>
                        </button>

                        {pagedTotal < (workspace?.stats.totalItems ?? 0) && (
                          <>
                            <div className="my-1 border-t border-[#E4DFD4]" />
                            <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B746C]">
                              Entire catalog ({(workspace?.stats.totalItems ?? 0).toLocaleString('en-IN')})
                            </p>
                            <button
                              type="button"
                              onClick={() => triggerStreamExport('csv', 'all')}
                              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#181C18] hover:bg-[#EFECE5] cursor-pointer"
                            >
                              <span className="font-medium">All records (.csv)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerStreamExport('jsonl', 'all')}
                              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#181C18] hover:bg-[#EFECE5] cursor-pointer"
                            >
                              <span className="font-medium">All records (.jsonl)</span>
                            </button>
                          </>
                        )}

                        <div className="my-1 border-t border-[#E4DFD4]" />
                        <button
                          type="button"
                          onClick={handleExportCsv}
                          disabled={filteredCatalog.length === 0}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[#5A635B] hover:bg-[#EFECE5] disabled:opacity-40 cursor-pointer"
                        >
                          <span>Current page only (.csv)</span>
                          <span className="text-[10px] tabular-nums">{filteredCatalog.length} rows</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setAddModalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3 text-xs font-medium text-white hover:bg-[#244E39] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Entry</span>
                </button>
              </div>
            </div>

            {selectedIds.size > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6B8AC] bg-[#FCEAE6] px-4 py-2.5 text-xs">
                <span className="font-medium text-[#8C3B28] tabular-nums">
                  {selectedIds.size.toLocaleString('en-IN')} row(s) selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="h-8 rounded-md border border-[#E0CFC6] bg-white px-2.5 font-medium text-[#434B44] hover:bg-[#FAF8F4] cursor-pointer"
                  >
                    Clear selection
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => void handleBulkDeleteSelected()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#963B25] px-3 font-medium text-white hover:bg-[#7A2F1D] disabled:opacity-60 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>
                      {bulkDeleting
                        ? 'Deleting…'
                        : `Delete Selected (${selectedIds.size.toLocaleString('en-IN')})`}
                    </span>
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-[#FAF8F4]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead className="border-b border-[#E4DFD4] bg-[#F2EEE4] text-[11px] uppercase tracking-wider text-[#5A635B]">
                    <tr>
                      <th className="w-10 px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          aria-label="Select current page"
                          checked={allPageSelected}
                          onChange={toggleSelectPage}
                          className="h-4 w-4 accent-[#1B3B2B] cursor-pointer"
                        />
                      </th>
                      <th className="px-3 py-3 font-semibold">Product</th>
                      <th className="px-3 py-3 font-semibold">Category</th>
                      <th className="px-3 py-3 font-semibold text-right">Price</th>
                      <th className="px-3 py-3 font-semibold">Availability</th>
                      <th className="px-3 py-3 font-semibold">Vendor Store</th>
                      <th className="px-3 py-3 font-semibold">Origin / Method</th>
                      <th className="px-3 py-3 font-semibold">Updated</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7DC]">
                    {catalogLoading ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-sm text-[#6B746C]">
                          Loading catalog records…
                        </td>
                      </tr>
                    ) : filteredCatalog.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-sm text-[#6B746C]">
                          No plants or materials match your filter.
                        </td>
                      </tr>
                    ) : (
                      filteredCatalog.map((item) => {
                        const safeSrc = isSafeHttpUrl(item.sourceUrl);
                        const safeImg = isSafeHttpUrl(item.imageUrl);
                        const checked = selectedIds.has(item.id);
                        return (
                          <tr
                            key={item.id}
                            className={`transition-colors ${
                              checked ? 'bg-[#F4EAE4]/60' : 'hover:bg-[#F5F1E8]/70'
                            }`}
                          >
                            <td className="w-10 px-3 py-3 text-center">
                              <input
                                type="checkbox"
                                aria-label={`Select ${item.productName}`}
                                checked={checked}
                                onChange={() => toggleSelectRow(item.id)}
                                className="h-4 w-4 accent-[#1B3B2B] cursor-pointer"
                              />
                            </td>
                            <td className="px-3 py-3 max-w-[300px]">
                              <button
                                type="button"
                                onClick={() => setSelectedItem(item)}
                                className="flex items-center gap-3 text-left cursor-pointer group"
                              >
                                {safeImg ? (
                                  <img
                                    src={safeImg}
                                    alt={item.productName}
                                    className="h-10 w-10 rounded-lg object-cover border border-[#E4DFD4] shrink-0 bg-[#EFECE5]"
                                  />
                                ) : (
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E8F1EB] text-[#1B3B2B]">
                                    <Leaf className="h-4 w-4" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="font-medium text-[#181C18] group-hover:text-[#1B3B2B] group-hover:underline truncate">
                                    {item.productName}
                                  </p>
                                  <p className="text-[11px] text-[#6B746C] truncate">
                                    {[item.botanicalName, item.potOrBagSize].filter(Boolean).join(' · ') || '—'}
                                  </p>
                                </div>
                              </button>
                            </td>
                            <td className="px-3 py-3 text-xs text-[#434B44] capitalize">
                              {item.category.replace('_', ' ')}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">
                              <span className="font-semibold text-[#181C18]">
                                {formatPrice(item.price, item.currency)}
                              </span>
                              {item.mrp && item.price !== null && item.mrp > item.price && (
                                <span className="block text-[11px] text-[#8A918B] line-through">
                                  {formatPrice(item.mrp, item.currency)}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${availabilityTone(
                                  item.availability
                                )}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${availabilityDot(
                                    item.availability
                                  )}`}
                                />
                                {item.availability}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-xs">
                              <div className="font-medium text-[#181C18] truncate max-w-[150px]">
                                {item.vendorStoreName}
                              </div>
                              {safeSrc ? (
                                <a
                                  href={safeSrc}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-[#1B3B2B] hover:underline"
                                >
                                  <span className="truncate max-w-[125px]">{item.sourceDomain}</span>
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                </a>
                              ) : (
                                <span className="text-[11px] text-[#6B746C]">{item.sourceDomain}</span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-xs">
                              <span
                                className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  item.dataOrigin === 'vendor_direct'
                                    ? 'bg-[#E8F1EB] text-[#1B3B2B]'
                                    : item.dataOrigin === 'scraped'
                                    ? 'bg-[#FAF0DC] text-[#8B5A12]'
                                    : 'bg-[#EFECE5] text-[#4A5049]'
                                }`}
                              >
                                {ORIGIN_LABELS[item.dataOrigin]}
                              </span>
                              <span className="block mt-0.5 text-[11px] text-[#6B746C]">
                                {METHOD_LABELS[item.extractionMethod]}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-xs text-[#6B746C] tabular-nums whitespace-nowrap">
                              {formatShortTime(item.updatedAt)}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#434B44] hover:bg-[#ECE7DC] cursor-pointer"
                                title="Edit record"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingItem(item)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#963B25] hover:bg-[#FCEAE6] cursor-pointer"
                                title="Delete record"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4DFD4] bg-[#F2EEE4]/60 px-4 py-2.5 text-xs text-[#5A635B]">
                <div className="flex items-center gap-3 tabular-nums">
                  <span>
                    Showing{' '}
                    <strong className="text-[#181C18]">
                      {pagedTotal === 0 ? 0 : (catalogPage - 1) * catalogPageSize + 1}–
                      {Math.min(catalogPage * catalogPageSize, pagedTotal)}
                    </strong>{' '}
                    of <strong className="text-[#181C18]">{pagedTotal.toLocaleString('en-IN')}</strong>{' '}
                    matching records
                  </span>
                  <select
                    aria-label="Rows per page"
                    value={catalogPageSize}
                    onChange={(e) => {
                      setCatalogPageSize(Number(e.target.value) as 50 | 100);
                      setCatalogPage(1);
                    }}
                    className="h-7 rounded-md border border-[#D7D1C4] bg-white px-2 text-xs text-[#2E352F]"
                  >
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>
                </div>
                <div className="flex items-center gap-1.5 tabular-nums">
                  <button
                    type="button"
                    disabled={catalogPage <= 1 || catalogLoading}
                    onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-[#D7D1C4] bg-white px-2.5 font-medium text-[#2E352F] hover:bg-[#FAF8F4] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <span className="px-2">
                    Page {catalogPage} of {pagedTotalPages.toLocaleString('en-IN')}
                  </span>
                  <button
                    type="button"
                    disabled={catalogPage >= pagedTotalPages || catalogLoading}
                    onClick={() => setCatalogPage((p) => Math.min(pagedTotalPages, p + 1))}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-[#D7D1C4] bg-white px-2.5 font-medium text-[#2E352F] hover:bg-[#FAF8F4] disabled:opacity-40 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Tab 3: Politeness & Proxies */}
        {activeTab === 'settings' && (
          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="grid gap-6 lg:grid-cols-2"
          >
            <section className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 space-y-4">
              <h2 className="font-display text-lg font-semibold text-[#181C18]">
                Rate Limits & Extraction
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#434B44] mb-1">
                    Min random delay (ms)
                  </label>
                  <input
                    type="number"
                    min={1000}
                    max={30000}
                    step={250}
                    value={minDelayMs}
                    onChange={(e) => setMinDelayMs(Number(e.target.value) || 1000)}
                    className="h-10 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm tabular-nums focus:border-[#1B3B2B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#434B44] mb-1">
                    Max random delay (ms)
                  </label>
                  <input
                    type="number"
                    min={1000}
                    max={45000}
                    step={250}
                    value={maxDelayMs}
                    onChange={(e) => setMaxDelayMs(Number(e.target.value) || 2000)}
                    className="h-10 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm tabular-nums focus:border-[#1B3B2B] focus:outline-none"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#6B746C]">
                Minimum enforced delay is 1000 ms so nursery servers are never flooded with rapid
                requests.
              </p>

              <label className="flex items-start gap-3 rounded-lg border border-[#E4DFD4] bg-white p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={respectRobotsTxt}
                  onChange={(e) => setRespectRobotsTxt(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#1B3B2B]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#181C18]">
                    Respect robots.txt rules
                  </span>
                  <span className="block text-xs text-[#6B746C]">
                    Check the nursery’s robots.txt before fetching product pages and skip disallowed
                    paths.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3 rounded-lg border border-[#E4DFD4] bg-white p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAiParser}
                  onChange={(e) => setUseAiParser(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#1B3B2B]"
                />
                <span>
                  <span className="block text-sm font-medium text-[#181C18]">
                    Structured field enrichment
                  </span>
                  <span className="block text-xs text-[#6B746C]">
                    Automatically parse unstructured features, care tips, soil mix, and FAQs when
                    JSON-LD or clean HTML headings are missing.
                  </span>
                </span>
              </label>

              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-[#1B3B2B] px-4 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer"
              >
                {savingSettings ? 'Saving…' : 'Save Settings'}
              </button>
            </section>

            <section className="rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold text-[#181C18]">
                  Rotating Proxy Pool
                </h2>
                <span className="text-xs font-medium text-[#6B746C] tabular-nums">
                  {workspace?.settings.proxyCount ?? 0} active
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">
                  Rotation mode
                </label>
                <select
                  value={proxyRotationMode}
                  onChange={(e) =>
                    setProxyRotationMode(e.target.value as 'round_robin' | 'random')
                  }
                  className="h-10 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm focus:border-[#1B3B2B] focus:outline-none"
                >
                  <option value="round_robin">Round-robin (cycle through each proxy)</option>
                  <option value="random">Random selection per request</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">
                  Add HTTP / HTTPS proxies (one per line)
                </label>
                <textarea
                  rows={3}
                  value={proxyAddInput}
                  onChange={(e) => setProxyAddInput(e.target.value)}
                  placeholder="http://user:pass@proxy-host:8080"
                  className="w-full rounded-lg border border-[#D7D1C4] bg-white px-3 py-2 text-xs font-mono focus:border-[#1B3B2B] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#6B746C]">
                  Credentials are stored server-side only and masked in all views and logs. You can
                  also configure <code className="rounded bg-[#ECE7DC] px-1">SCRAPER_PROXY_URLS</code>{' '}
                  in your environment ({workspace?.settings.envProxyCount ?? 0} loaded).
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#434B44]">Configured Pool (masked)</span>
                  {(workspace?.settings.maskedProxies.length ?? 0) >
                    (workspace?.settings.envProxyCount ?? 0) && (
                    <button
                      type="button"
                      onClick={() => void handleClearStoredProxies()}
                      disabled={savingSettings}
                      className="text-xs font-medium text-[#963B25] hover:underline cursor-pointer"
                    >
                      Clear stored proxies
                    </button>
                  )}
                </div>
                {(workspace?.settings.maskedProxies.length ?? 0) === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#D7D1C4] px-3 py-2.5 text-xs text-[#6B746C]">
                    No proxies configured yet — scraper runs directly with randomized delays.
                  </p>
                ) : (
                  <ul className="space-y-1 max-h-36 overflow-y-auto rounded-lg border border-[#E4DFD4] bg-white p-2">
                    {workspace?.settings.maskedProxies.map((masked, idx) => (
                      <li
                        key={`${masked}-${idx}`}
                        className="font-mono text-xs text-[#2E352F] px-1.5 py-0.5"
                      >
                        {masked}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </form>
        )}

        {/* Tab 4: Scrape Logs */}
        {activeTab === 'logs' && (
          <section className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-[#FAF8F4]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-[#E4DFD4] bg-[#F2EEE4] text-[11px] uppercase tracking-wider text-[#5A635B]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Time</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-3 py-3 font-semibold">Domain / URL</th>
                    <th className="px-3 py-3 font-semibold text-right">Delay</th>
                    <th className="px-3 py-3 font-semibold">Proxy</th>
                    <th className="px-4 py-3 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE7DC]">
                  {(workspace?.logs.length ?? 0) === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#6B746C]">
                        No scrape runs logged yet. Start a scrape from the first tab to see logs
                        here.
                      </td>
                    </tr>
                  ) : (
                    workspace?.logs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-2.5 text-[#6B746C] tabular-nums whitespace-nowrap">
                          {formatShortTime(log.finishedAt)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                              log.status === 'success'
                                ? 'bg-[#E8F1EB] text-[#1B3B2B]'
                                : log.status === 'blocked_robots'
                                ? 'bg-[#FAF0DC] text-[#8B5A12]'
                                : log.status === 'skipped_irrelevant'
                                ? 'bg-[#EFECE5] text-[#5A635B]'
                                : 'bg-[#FCEAE6] text-[#963B25]'
                            }`}
                          >
                            {log.status === 'success'
                              ? 'Saved'
                              : log.status === 'blocked_robots'
                              ? 'robots.txt'
                              : log.status === 'skipped_irrelevant'
                              ? 'Irrelevant'
                              : 'Error'}
                            {log.httpStatus ? ` (${log.httpStatus})` : ''}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 max-w-[220px]">
                          <p className="font-medium text-[#181C18] truncate">
                            {log.vendorStoreName || log.domain}
                          </p>
                          <p className="text-[11px] text-[#7D857E] truncate">{log.url}</p>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#434B44]">
                          {log.delayAppliedMs} ms
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-[#5A635B] truncate max-w-[160px]">
                          {log.proxyUsed}
                        </td>
                        <td className="px-4 py-2.5 text-[#434B44]">{log.message}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Tab 5: Sample Places & Prompts (moved off customer default screen) */}
        {activeTab === 'samples' && (
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#181C18]">
                  Sample Places &amp; Prompts
                </h2>
                <p className="text-xs text-[#5B635C] mt-0.5">
                  QA reference photos and starter prompts removed from the default customer screen. Copy a prompt or launch any sample inside Studio Preview.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenCustomerStudio}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-xs font-medium text-[#2E352F] hover:border-[#1B3B2B] hover:text-[#1B3B2B] cursor-pointer whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Blank Studio Preview
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {SAMPLE_SPACES.map((sample) => (
                <article
                  key={sample.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-[#E4DFD4] bg-white"
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#EAE5DC]">
                    <img
                      src={sample.imagePath}
                      alt={sample.label}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                    <div className="space-y-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#181C18]">
                          {sample.label}
                        </h3>
                        <p className="text-xs text-[#6B746C] mt-0.5">
                          {sample.subtitle}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F4] px-3 py-2.5">
                        <p className="text-[11px] font-medium text-[#6B746C]">
                          Sample Prompt
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-[#2E362F]">
                          “{sample.defaultPrompt}”
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenSampleInStudio) {
                            onOpenSampleInStudio(sample);
                          } else {
                            onOpenCustomerStudio();
                          }
                        }}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3.5 text-xs font-medium text-white hover:bg-[#244E39] cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Open in Studio Preview
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(sample.defaultPrompt);
                            showToast(`Copied prompt for ${sample.label}.`);
                          } catch {
                            showToast('Could not copy automatically.', 'error');
                          }
                        }}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#D7D1C4] bg-white px-3 text-xs font-medium text-[#2E352F] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy Prompt
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Product Detail Drawer (Marigold-style structured layout, safe plain text) */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/35"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="flex h-full w-full max-w-2xl flex-col bg-[#FAF8F4] shadow-2xl border-l border-[#E4DFD4]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E4DFD4] px-5 py-4">
              <div className="min-w-0 pr-3">
                <p className="text-[11px] text-[#6B746C] truncate">
                  {selectedItem.breadcrumbs.length > 0
                    ? selectedItem.breadcrumbs.join(' / ')
                    : selectedItem.sourceDomain}
                </p>
                <h2 className="mt-0.5 font-display text-lg font-semibold text-[#181C18] truncate">
                  {selectedItem.productName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E4DFD4] bg-white hover:bg-[#F3EFE6] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Hero Summary */}
              <div className="flex flex-col sm:flex-row gap-4 rounded-xl border border-[#E4DFD4] bg-white p-4">
                {isSafeHttpUrl(selectedItem.imageUrl) ? (
                  <img
                    src={isSafeHttpUrl(selectedItem.imageUrl)}
                    alt={selectedItem.productName}
                    className="h-28 w-28 rounded-lg object-cover border border-[#E4DFD4] shrink-0"
                  />
                ) : (
                  <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-lg bg-[#E8F1EB] text-[#1B3B2B]">
                    <Leaf className="h-8 w-8" />
                  </div>
                )}
                <div className="space-y-1.5 min-w-0">
                  {selectedItem.botanicalName && (
                    <p className="text-xs italic text-[#5A635B]">{selectedItem.botanicalName}</p>
                  )}
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="font-display text-2xl font-semibold text-[#181C18] tabular-nums">
                      {formatPrice(selectedItem.price, selectedItem.currency)}
                    </span>
                    {selectedItem.mrp &&
                      selectedItem.price !== null &&
                      selectedItem.mrp > selectedItem.price && (
                        <span className="text-sm text-[#8A918B] line-through tabular-nums">
                          {formatPrice(selectedItem.mrp, selectedItem.currency)}
                        </span>
                      )}
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ${availabilityTone(
                        selectedItem.availability
                      )}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${availabilityDot(
                          selectedItem.availability
                        )}`}
                      />
                      {selectedItem.availability}
                    </span>
                  </div>
                  <p className="text-xs text-[#6B746C]">
                    {[
                      selectedItem.potOrBagSize,
                      `Category: ${selectedItem.category.replace('_', ' ')}`,
                      `Parsed via ${METHOD_LABELS[selectedItem.extractionMethod]}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {isSafeHttpUrl(selectedItem.sourceUrl) && (
                    <a
                      href={isSafeHttpUrl(selectedItem.sourceUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1B3B2B] hover:underline pt-1"
                    >
                      <span>View source page</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              {selectedItem.features.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5A635B]">
                    Features
                  </h3>
                  <ul className="grid sm:grid-cols-2 gap-1.5 text-sm text-[#2E352F]">
                    {selectedItem.features.map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#1B3B2B] shrink-0" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {selectedItem.description && (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5A635B]">
                    About This Plant
                  </h3>
                  <p className="text-sm leading-relaxed text-[#2E352F]">
                    {selectedItem.description}
                  </p>
                </section>
              )}

              {selectedItem.idealSoilMix && (
                <section className="rounded-xl border border-[#D4E2D9] bg-[#EEF5F0] p-4 space-y-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1B3B2B]">
                    Ideal Soil Mix
                  </h3>
                  <p className="text-sm font-medium text-[#181C18]">{selectedItem.idealSoilMix}</p>
                </section>
              )}

              {selectedItem.benefits.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5A635B]">
                    Benefits
                  </h3>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {selectedItem.benefits.map((b, i) => (
                      <div
                        key={i}
                        className="rounded-lg border border-[#E4DFD4] bg-white p-3 space-y-1"
                      >
                        <p className="text-xs font-semibold text-[#1B3B2B]">{b.title}</p>
                        <p className="text-xs text-[#434B44] leading-relaxed">{b.detail}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {selectedItem.careTips.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5A635B]">
                    Care Tips
                  </h3>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {selectedItem.careTips.map((c, i) => (
                      <div
                        key={i}
                        className="rounded-lg border border-[#E4DFD4] bg-white p-3 space-y-1"
                      >
                        <p className="text-xs font-semibold text-[#C25E3A]">{c.topic}</p>
                        <p className="text-xs text-[#434B44] leading-relaxed">{c.guidance}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {selectedItem.faqs.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5A635B]">
                    Frequently Asked Questions
                  </h3>
                  <div className="divide-y divide-[#ECE7DC] rounded-xl border border-[#E4DFD4] bg-white">
                    {selectedItem.faqs.map((faq, i) => (
                      <div key={i} className="p-3.5 space-y-1">
                        <p className="text-sm font-medium text-[#181C18]">{faq.question}</p>
                        <p className="text-xs text-[#434B44] leading-relaxed">{faq.answer}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#E4DFD4] px-5 py-3 bg-[#FAF8F4]">
              <span className="text-[11px] text-[#6B746C]">
                Updated {formatShortTime(selectedItem.updatedAt)}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(selectedItem)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D7D1C4] bg-white px-3 text-xs font-medium text-[#181C18] hover:bg-[#F3EFE6] cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingItem(selectedItem)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E6B8AC] bg-[#FCEAE6] px-3 text-xs font-medium text-[#963B25] hover:bg-[#F7DCD5] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setEditingItem(null)}
        >
          <form
            onSubmit={(e) => void handleSaveEdit(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 shadow-xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#181C18]">
                Edit Catalog Entry
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="p-1 text-[#6B746C] hover:text-[#181C18] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#434B44] mb-1">Product Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Price (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">MRP (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editMrp}
                  onChange={(e) => setEditMrp(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Availability</label>
                <select
                  value={editAvail}
                  onChange={(e) => setEditAvail(e.target.value as CatalogAvailabilityStatus)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-2.5 text-sm"
                >
                  {AVAIL_OPTIONS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Category</label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value as CatalogItemCategory)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-2.5 text-sm"
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#434B44] mb-1">Pot / Bag Size</label>
              <input
                type="text"
                value={editSize}
                onChange={(e) => setEditSize(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#434B44] mb-1">Ideal Soil Mix</label>
              <input
                type="text"
                value={editSoilMix}
                onChange={(e) => setEditSoilMix(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="h-9 rounded-lg bg-[#1B3B2B] px-4 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer"
              >
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Manual Entry Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setAddModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleAddManualItem(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 shadow-xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[#181C18]">
                Add Catalog Entry
              </h3>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="p-1 text-[#6B746C] hover:text-[#181C18] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#434B44] mb-1">Product Name</label>
              <input
                type="text"
                required
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                placeholder="e.g. Tulsi (Holy Basil) in 5 Inch Pot"
                className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#434B44] mb-1">Source URL</label>
              <input
                type="url"
                required
                value={addUrl}
                onChange={(e) => setAddUrl(e.target.value)}
                placeholder="https://example-nursery.com/product/tulsi"
                className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Price (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={addPrice}
                  onChange={(e) => setAddPrice(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Availability</label>
                <select
                  value={addAvail}
                  onChange={(e) => setAddAvail(e.target.value as CatalogAvailabilityStatus)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-2.5 text-sm"
                >
                  {AVAIL_OPTIONS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Category</label>
                <select
                  value={addCategory}
                  onChange={(e) => setAddCategory(e.target.value as CatalogItemCategory)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-2.5 text-sm"
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Pot / Bag Size</label>
                <input
                  type="text"
                  value={addSize}
                  onChange={(e) => setAddSize(e.target.value)}
                  placeholder="e.g. 5 Inch Pot"
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="h-9 rounded-lg bg-[#1B3B2B] px-4 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer"
              >
                {savingEdit ? 'Saving…' : 'Add Entry'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deletingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setDeletingItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 shadow-xl space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-semibold text-[#181C18]">
                Remove catalog item?
              </h3>
              <p className="mt-1 text-xs text-[#6B746C]">
                This permanently removes “{deletingItem.productName}” from the nursery catalog
                database.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
                className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={savingEdit}
                className="h-9 rounded-lg bg-[#963B25] px-4 text-xs font-medium text-white hover:bg-[#7A2F1D] disabled:opacity-60 cursor-pointer"
              >
                {savingEdit ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Bulk Delete Modal */}
      {bulkDeleteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setBulkDeleteOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#181C18]">
                  Bulk delete catalog items
                </h3>
                <p className="mt-1 text-xs text-[#6B746C]">
                  Choose which records to permanently remove from the catalog database.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(false)}
                className="p-1 text-[#6B746C] hover:text-[#181C18] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              {(
                [
                  {
                    id: 'store_scraped',
                    title: 'Scraped items from one vendor store',
                    desc: 'Keeps Vendor Direct and Manual records for that store.',
                  },
                  {
                    id: 'store_all',
                    title: 'All items from one vendor store',
                    desc: 'Clears every product saved under the selected vendor store.',
                  },
                  {
                    id: 'all_scraped',
                    title: 'All scraped items across every store',
                    desc: 'Removes all scraped records while keeping Vendor Direct and Manual entries.',
                  },
                  {
                    id: 'all_items',
                    title: 'All catalog items',
                    desc: 'Permanently empties the entire plant and material catalog.',
                  },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer ${
                    bulkDeleteScope === opt.id
                      ? 'border-[#C25E3A] bg-[#FCEAE6]/60'
                      : 'border-[#E4DFD4] bg-white'
                  }`}
                >
                  <input
                    type="radio"
                    name="bulkDeleteScope"
                    checked={bulkDeleteScope === opt.id}
                    onChange={() => setBulkDeleteScope(opt.id)}
                    className="mt-0.5 accent-[#963B25]"
                  />
                  <span>
                    <span className="block font-medium text-[#181C18]">{opt.title}</span>
                    <span className="block text-[11px] text-[#6B746C]">{opt.desc}</span>
                  </span>
                </label>
              ))}
            </div>

            {(bulkDeleteScope === 'store_scraped' || bulkDeleteScope === 'store_all') && (
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">
                  Target vendor store
                </label>
                <select
                  value={bulkDeleteStoreId}
                  onChange={(e) => setBulkDeleteStoreId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-2.5 text-sm"
                >
                  {workspace?.vendorStores.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.itemCount.toLocaleString('en-IN')} total ·{' '}
                      {st.scrapedCount.toLocaleString('en-IN')} scraped)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(false)}
                className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => void handleConfirmBulkDeleteModal()}
                className="h-9 rounded-lg bg-[#963B25] px-4 text-xs font-medium text-white hover:bg-[#7A2F1D] disabled:opacity-60 cursor-pointer"
              >
                {bulkDeleting ? 'Deleting…' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
