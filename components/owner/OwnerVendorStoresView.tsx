'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Globe,
  Plus,
  RefreshCw,
  Star,
  Store,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  NurseryContract,
  ScrapedPlantCatalogItem,
  TechWorkspaceResponse,
  VendorDataSourceType,
  VendorStoreWithStats,
} from '@/lib/types';
import {
  CatalogApiError,
  catalogApiFetch,
  FirestoreAuthBanner,
  streamAuthenticatedExport,
  streamPlantSpeciesSqlDownload,
  useCatalogAuth,
} from '@/lib/catalogAuthClient';

interface OwnerVendorStoresViewProps {
  contracts: NurseryContract[];
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

const SOURCE_LABELS: Record<VendorDataSourceType, string> = {
  scraped: 'Scraped Website',
  vendor_direct: 'Vendor Direct Feed',
  manual: 'Manual Catalog',
};

const SOURCE_TONES: Record<VendorDataSourceType, string> = {
  scraped: 'bg-[#FAF0DC] text-[#8B5A12]',
  vendor_direct: 'bg-[#E8F1EB] text-[#1B3B2B]',
  manual: 'bg-[#EFECE5] text-[#4A5049]',
};

function safeUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export default function OwnerVendorStoresView({
  contracts,
  onToast,
}: OwnerVendorStoresViewProps) {
  const catalogAuth = useCatalogAuth();
  const [workspace, setWorkspace] = useState<TechWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyStoreId, setBusyStoreId] = useState<string | null>(null);
  const [quotaUpgradeUrl, setQuotaUpgradeUrl] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [downloadingSql, setDownloadingSql] = useState(false);

  // Add Store modal
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [dataSourceType, setDataSourceType] = useState<VendorDataSourceType>('scraped');
  const [city, setCity] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('Net 15 Days');
  const [deliverySlaDays, setDeliverySlaDays] = useState('2');
  const [linkedContractId, setLinkedContractId] = useState('');
  const [maxPagesPerCrawl, setMaxPagesPerCrawl] = useState('500');
  const [directFeedEndpoint, setDirectFeedEndpoint] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Inspect catalog modal
  const [inspectStore, setInspectStore] = useState<VendorStoreWithStats | null>(null);
  const [confirmClearScraped, setConfirmClearScraped] = useState(false);

  // Direct vendor feed import modal
  const [importStore, setImportStore] = useState<VendorStoreWithStats | null>(null);
  const [feedJsonText, setFeedJsonText] = useState(
    '[\n  {\n    "productName": "Areca Palm in 10 Inch Grow Bag",\n    "category": "plant",\n    "price": 320,\n    "mrp": 450,\n    "availability": "In Stock",\n    "potOrBagSize": "10 Inch Grow Bag"\n  }\n]'
  );

  // Delete confirm modal
  const [deletingStore, setDeletingStore] = useState<VendorStoreWithStats | null>(null);

  const handleApiError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof CatalogApiError && err.code === 'QUOTA_EXCEEDED' && err.upgradeUrl) {
        setQuotaUpgradeUrl(err.upgradeUrl);
      }
      onToast(err instanceof Error ? err.message : fallback, 'error');
    },
    [onToast]
  );

  const loadWorkspace = useCallback(async () => {
    if (!catalogAuth.firebaseUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await catalogApiFetch<TechWorkspaceResponse>('/api/tech/workspace');
      setWorkspace(data);
      setQuotaUpgradeUrl(null);
    } catch (err) {
      handleApiError(err, 'Unable to load vendor stores.');
    } finally {
      setLoading(false);
    }
  }, [catalogAuth.firebaseUser, handleApiError]);

  useEffect(() => {
    if (!catalogAuth.authReady) return;
    if (!catalogAuth.firebaseUser) {
      setWorkspace(null);
      setLoading(false);
      return;
    }
    void loadWorkspace();
  }, [catalogAuth.authReady, catalogAuth.firebaseUser, loadWorkspace]);

  async function handleSeedStarter() {
    setSeeding(true);
    try {
      const res = await catalogApiFetch<{ seeded: boolean; snapshot: TechWorkspaceResponse }>(
        '/api/tech/seed',
        { method: 'POST' }
      );
      setWorkspace(res.snapshot);
      onToast(
        res.seeded
          ? 'Seeded Urvann starter vendor store and reference Marigold record.'
          : 'Starter Urvann store is already present; refreshed reference record.'
      );
    } catch (err) {
      handleApiError(err, 'Unable to seed starter catalog.');
    } finally {
      setSeeding(false);
    }
  }

  async function handleExportStoreCsv(store: VendorStoreWithStats) {
    onToast(`Streaming CSV export for ${store.name}…`);
    try {
      const qs = new URLSearchParams({
        format: 'csv',
        vendorStoreId: store.id,
      });
      await streamAuthenticatedExport({
        query: qs,
        fallbackFilename: `${store.id}-catalog-${new Date().toISOString().slice(0, 10)}.csv`,
      });
    } catch (err) {
      handleApiError(err, 'Export failed.');
    }
  }

  async function handleDownloadPlantSpeciesSql() {
    setDownloadingSql(true);
    onToast('Downloading Plant Species & Vendor SQL file…');
    try {
      await streamPlantSpeciesSqlDownload();
      onToast('Downloaded ai-scape-plant-species-schema-and-seed.sql');
    } catch (err) {
      handleApiError(err, 'SQL download failed.');
    } finally {
      setDownloadingSql(false);
    }
  }

  async function handleCreateStore(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await catalogApiFetch<{ snapshot: TechWorkspaceResponse }>('/api/tech/stores', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          websiteUrl: websiteUrl.trim(),
          dataSourceType,
          city: city.trim() || undefined,
          contactPhone: contactPhone.trim() || undefined,
          contactEmail: contactEmail.trim() || undefined,
          paymentTerms: paymentTerms.trim() || undefined,
          deliverySlaDays: Number(deliverySlaDays) || 2,
          linkedContractId: linkedContractId || null,
          maxPagesPerCrawl: Math.max(1, Math.min(50000, Number(maxPagesPerCrawl) || 500)),
          directFeedEndpoint: directFeedEndpoint.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      setWorkspace(res.snapshot);
      setAddOpen(false);
      setName('');
      setWebsiteUrl('');
      setCity('');
      setContactPhone('');
      setContactEmail('');
      setDirectFeedEndpoint('');
      setNotes('');
      onToast('Vendor store added to sourcing configuration.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add vendor store.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handlePatchStore(
    store: VendorStoreWithStats,
    patch: Record<string, unknown>,
    successMessage: string
  ) {
    setBusyStoreId(store.id);
    try {
      const res = await catalogApiFetch<{ snapshot: TechWorkspaceResponse }>(
        `/api/tech/stores/${encodeURIComponent(store.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        }
      );
      setWorkspace(res.snapshot);
      onToast(successMessage);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setBusyStoreId(null);
    }
  }

  async function handleCrawlStore(store: VendorStoreWithStats) {
    setBusyStoreId(store.id);
    try {
      const res = await catalogApiFetch<{
        crawl: {
          visitedCount: number;
          savedCount?: number;
          savedItems: ScrapedPlantCatalogItem[];
          skippedIrrelevantCount: number;
          blockedCount: number;
          errorCount: number;
        };
        snapshot: TechWorkspaceResponse;
      }>('/api/tech/crawl', {
        method: 'POST',
        body: JSON.stringify({
          vendorStoreId: store.id,
          seedUrl: store.websiteUrl,
          maxPages: Math.min(50000, store.maxPagesPerCrawl || 500),
          sitemapOnly: (store.maxPagesPerCrawl || 500) >= 100,
        }),
      });
      setWorkspace(res.snapshot);
      const { savedItems, savedCount, visitedCount, skippedIrrelevantCount } = res.crawl;
      const totalSaved = savedCount ?? savedItems.length;
      onToast(
        `Crawled ${visitedCount.toLocaleString('en-IN')} page(s) from ${store.name}: saved ${totalSaved.toLocaleString('en-IN')} product(s), skipped ${skippedIrrelevantCount.toLocaleString('en-IN')} non-product page(s).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Crawl failed.', 'error');
    } finally {
      setBusyStoreId(null);
    }
  }

  async function handleClearScrapedItems(store: VendorStoreWithStats) {
    setBusyStoreId(store.id);
    try {
      const res = await catalogApiFetch<{
        deletedCount: number;
        remainingCount: number;
        snapshot: TechWorkspaceResponse;
      }>('/api/tech/catalog/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({
          vendorStoreId: store.id,
          onlyScraped: true,
        }),
      });
      setWorkspace(res.snapshot);
      const updatedStore = res.snapshot.vendorStores.find((s) => s.id === store.id) || null;
      setInspectStore(updatedStore);
      setConfirmClearScraped(false);
      onToast(
        `Cleared ${res.deletedCount.toLocaleString('en-IN')} scraped item(s) from ${store.name}.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to clear scraped items.', 'error');
    } finally {
      setBusyStoreId(null);
    }
  }

  async function handleImportDirectFeed(e: React.FormEvent) {
    e.preventDefault();
    if (!importStore) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(feedJsonText);
    } catch {
      onToast('Feed JSON is invalid. Please provide a JSON array of products.', 'error');
      return;
    }
    if (!Array.isArray(parsed)) {
      onToast('Feed JSON must be an array of product objects.', 'error');
      return;
    }

    setBusyStoreId(importStore.id);
    try {
      const res = await catalogApiFetch<{
        importedCount: number;
        snapshot: TechWorkspaceResponse;
      }>(`/api/tech/stores/${encodeURIComponent(importStore.id)}/import`, {
        method: 'POST',
        body: JSON.stringify({
          items: parsed,
          switchStoreToDirect: true,
        }),
      });
      setWorkspace(res.snapshot);
      setImportStore(null);
      onToast(
        `Imported ${res.importedCount} direct vendor record(s) into ${importStore.name} and switched source mode to Vendor Direct Feed.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Direct feed import failed.', 'error');
    } finally {
      setBusyStoreId(null);
    }
  }

  async function handleDeleteStore() {
    if (!deletingStore) return;
    setBusyStoreId(deletingStore.id);
    try {
      const res = await catalogApiFetch<{ snapshot: TechWorkspaceResponse }>(
        `/api/tech/stores/${encodeURIComponent(deletingStore.id)}`,
        { method: 'DELETE' }
      );
      setWorkspace(res.snapshot);
      setDeletingStore(null);
      onToast('Vendor store removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete store.', 'error');
    } finally {
      setBusyStoreId(null);
    }
  }

  const stores = workspace?.vendorStores || [];
  const inspectedItems = inspectStore
    ? (workspace?.catalog || []).filter((i) => i.vendorStoreId === inspectStore.id)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-medium text-[#1D241E]">
            Vendor Stores & Sourcing Data
          </h2>
          <p className="mt-1 text-sm text-[#5C584F]">
            Configure multiple nursery websites where plants and materials are sourced from.
            Data starts as politely scraped catalogs and can switch seamlessly to direct vendor feeds.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDownloadPlantSpeciesSql()}
            disabled={downloadingSql}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#1B3B2B]/25 bg-[#F2F7F4] px-3 text-xs font-medium text-[#1B3B2B] hover:bg-[#E5F0EA] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Download className={`h-3.5 w-3.5 ${downloadingSql ? 'animate-pulse' : ''}`} />
            {downloadingSql ? 'Downloading SQL…' : 'Plant Species SQL'}
          </button>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-3 text-xs font-medium text-[#1D241E] hover:bg-[#FAF8F4] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-4 text-sm font-medium text-white hover:bg-[#244E39] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add Vendor Store
          </button>
        </div>
      </div>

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
        compact
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <p className="text-xs text-[#6B746C]">Vendor Stores</p>
          <p className="mt-1 font-display text-2xl font-medium tabular-nums text-[#1D241E]">
            {stores.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <p className="text-xs text-[#6B746C]">Active Sourcing</p>
          <p className="mt-1 font-display text-2xl font-medium tabular-nums text-[#1B3B2B]">
            {stores.filter((s) => s.isActive).length}
          </p>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <p className="text-xs text-[#6B746C]">Direct Vendor Feeds</p>
          <p className="mt-1 font-display text-2xl font-medium tabular-nums text-[#1B3B2B]">
            {stores.filter((s) => s.dataSourceType === 'vendor_direct').length}
          </p>
        </div>
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-4">
          <p className="text-xs text-[#6B746C]">Total Catalog Items</p>
          <p className="mt-1 font-display text-2xl font-medium tabular-nums text-[#1D241E]">
            {workspace?.stats.totalItems ?? 0}
          </p>
        </div>
      </div>

      {/* Store Cards */}
      {loading ? (
        <div className="rounded-xl border border-[#E4DFD4] bg-white p-8 text-center text-sm text-[#6B746C]">
          Loading configured vendor stores…
        </div>
      ) : stores.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D7D1C4] bg-white p-10 text-center space-y-3">
          <Store className="mx-auto h-7 w-7 text-[#7A7467]" />
          <p className="text-sm font-medium text-[#1D241E]">
            {catalogAuth.firebaseUser
              ? 'No vendor stores configured yet'
              : 'Connect your Google account above to view vendor stores'}
          </p>
          <p className="text-xs text-[#6B746C]">
            {catalogAuth.firebaseUser
              ? 'Add a nursery website URL to store its scraped or direct product catalog in Firestore.'
              : 'Vendor store data is stored securely in Firestore.'}
          </p>
          {catalogAuth.firebaseUser && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedStarter()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3.5 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" />
              <span>{seeding ? 'Seeding…' : 'Seed Urvann Starter Store'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {stores.map((store) => {
            const busy = busyStoreId === store.id;
            const linkContract = contracts.find((c) => c.id === store.linkedContractId);
            const href = safeUrl(store.websiteUrl);
            return (
              <div
                key={store.id}
                className="flex flex-col justify-between rounded-xl border border-[#E4DFD4] bg-white p-5 space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-lg font-medium text-[#1D241E] truncate">
                          {store.name}
                        </h3>
                        {store.isPreferred && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#E8F1EB] px-2 py-0.5 text-[11px] font-medium text-[#1B3B2B]">
                            <Star className="h-3 w-3" />
                            Preferred
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B746C]">
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#1B3B2B] hover:underline"
                          >
                            <Globe className="h-3 w-3" />
                            {store.domain}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ) : (
                          <span>{store.domain}</span>
                        )}
                        {store.city && <span>· {store.city}</span>}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium ${SOURCE_TONES[store.dataSourceType]}`}
                    >
                      {SOURCE_LABELS[store.dataSourceType]}
                    </span>
                  </div>

                  {/* Metrics Row */}
                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#EFECE5] bg-[#FAF8F4] p-3 text-xs">
                    <div>
                      <span className="block text-[#6B746C]">Products</span>
                      <span className="font-semibold tabular-nums text-[#1D241E]">
                        {store.itemCount}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[#6B746C]">In Stock</span>
                      <span className="font-semibold tabular-nums text-[#1B3B2B]">
                        {store.inStockCount}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[#6B746C]">Scraped / Direct</span>
                      <span className="font-semibold tabular-nums text-[#1D241E]">
                        {store.scrapedCount} / {store.directCount}
                      </span>
                    </div>
                  </div>

                  {/* Config Row */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#5C584F]">
                    <span>Terms: {store.paymentTerms || 'Not set'}</span>
                    {store.deliverySlaDays !== undefined && (
                      <span>SLA: {store.deliverySlaDays}d</span>
                    )}
                    <span>Crawl cap: {store.maxPagesPerCrawl} pgs</span>
                    {linkContract && <span>Contract: {linkContract.nurseryName}</span>}
                  </div>

                  {/* Controls */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handlePatchStore(
                          store,
                          { isActive: !store.isActive },
                          store.isActive
                            ? `${store.name} paused from sourcing.`
                            : `${store.name} activated for sourcing.`
                        )
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium cursor-pointer ${
                        store.isActive
                          ? 'border-[#C8DDD0] bg-[#E8F1EB] text-[#1B3B2B]'
                          : 'border-[#DCD6C8] bg-white text-[#6B746C]'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {store.isActive ? 'Active' : 'Paused'}
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handlePatchStore(
                          store,
                          { isPreferred: !store.isPreferred },
                          store.isPreferred
                            ? `${store.name} removed from preferred vendors.`
                            : `${store.name} marked as preferred vendor.`
                        )
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-2.5 text-xs font-medium text-[#3C3933] hover:bg-[#FAF8F4] cursor-pointer"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          store.isPreferred ? 'fill-[#C4821D] text-[#C4821D]' : ''
                        }`}
                      />
                      {store.isPreferred ? 'Preferred' : 'Set Preferred'}
                    </button>

                    <select
                      aria-label={`Data source mode for ${store.name}`}
                      disabled={busy}
                      value={store.dataSourceType}
                      onChange={(e) =>
                        void handlePatchStore(
                          store,
                          { dataSourceType: e.target.value as VendorDataSourceType },
                          `${store.name} switched to ${
                            SOURCE_LABELS[e.target.value as VendorDataSourceType]
                          }.`
                        )
                      }
                      className="h-8 rounded-lg border border-[#DCD6C8] bg-white px-2 text-xs text-[#2E352F]"
                    >
                      <option value="scraped">Scraped Website</option>
                      <option value="vendor_direct">Vendor Direct Feed</option>
                      <option value="manual">Manual Catalog</option>
                    </select>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE5] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setInspectStore(store)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-2.5 text-xs font-medium text-[#1D241E] hover:bg-[#FAF8F4] cursor-pointer"
                    >
                      <Database className="h-3.5 w-3.5" />
                      View Items ({store.itemCount})
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCrawlStore(store)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-2.5 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                      Crawl & Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportStore(store)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#C8DDD0] bg-[#F2F7F4] px-2.5 text-xs font-medium text-[#1B3B2B] hover:bg-[#E4EFE8] cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import Direct Feed
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeletingStore(store)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#963B25] hover:bg-[#FCEAE6] cursor-pointer"
                    title="Remove vendor store"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Vendor Store Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setAddOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateStore(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 shadow-xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-medium text-[#1D241E]">
                Add Vendor Store
              </h3>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1 text-[#6B746C] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Store Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Greenleaf Nursery"
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Website URL</label>
                <input
                  type="text"
                  required
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://example-nursery.com"
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">
                  Data Source Mode
                </label>
                <select
                  value={dataSourceType}
                  onChange={(e) => setDataSourceType(e.target.value as VendorDataSourceType)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-2.5 text-sm"
                >
                  <option value="scraped">Scraped Website (for now)</option>
                  <option value="vendor_direct">Vendor Direct Feed (API / JSON)</option>
                  <option value="manual">Manual Entry</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">City / Region</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Bengaluru"
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">
                  Payment Terms
                </label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">
                  Linked Pre-Contract
                </label>
                <select
                  value={linkedContractId}
                  onChange={(e) => setLinkedContractId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-2.5 text-sm"
                >
                  <option value="">None</option>
                  {contracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nurseryName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">SLA (days)</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={deliverySlaDays}
                  onChange={(e) => setDeliverySlaDays(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">
                  Max crawl pages
                </label>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  value={maxPagesPerCrawl}
                  onChange={(e) => setMaxPagesPerCrawl(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#434B44] mb-1">Phone</label>
                <input
                  type="text"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+91..."
                  className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#434B44] mb-1">
                Direct Vendor Feed URL (optional — for future direct integration)
              </label>
              <input
                type="url"
                value={directFeedEndpoint}
                onChange={(e) => setDirectFeedEndpoint(e.target.value)}
                placeholder="https://vendor.example.com/api/catalog.json"
                className="h-9 w-full rounded-lg border border-[#D7D1C4] bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#434B44] mb-1">Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-[#D7D1C4] bg-white px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-lg bg-[#1B3B2B] px-4 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving…' : 'Save Vendor Store'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inspect Store Catalog Modal */}
      {inspectStore && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/35"
          onClick={() => {
            setInspectStore(null);
            setConfirmClearScraped(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-xl flex-col bg-[#FAF8F4] border-l border-[#E4DFD4] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#E4DFD4] px-5 py-4">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-medium text-[#1D241E] truncate">
                  {inspectStore.name}
                </h3>
                <p className="text-xs text-[#6B746C] tabular-nums">
                  {inspectStore.itemCount.toLocaleString('en-IN')} total ({inspectStore.scrapedCount.toLocaleString('en-IN')} scraped) · {SOURCE_LABELS[inspectStore.dataSourceType]}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {inspectStore.itemCount > 0 && !confirmClearScraped && (
                  <button
                    type="button"
                    onClick={() => void handleExportStoreCsv(inspectStore)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCD6C8] bg-white px-2.5 text-xs font-medium text-[#1D241E] hover:bg-[#F3EFE6] cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export All
                  </button>
                )}
                {inspectStore.scrapedCount > 0 && !confirmClearScraped && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearScraped(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E6B8AC] bg-[#FCEAE6] px-2.5 text-xs font-medium text-[#963B25] hover:bg-[#F7DCD5] cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear Scraped
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setInspectStore(null);
                    setConfirmClearScraped(false);
                  }}
                  className="rounded-lg border border-[#E4DFD4] bg-white p-1.5 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {confirmClearScraped && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6B8AC] bg-[#FCEAE6] px-5 py-3 text-xs">
                <span className="font-medium text-[#8C3B28]">
                  Delete all {inspectStore.scrapedCount.toLocaleString('en-IN')} scraped item(s)
                  from {inspectStore.name}?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClearScraped(false)}
                    className="h-7 rounded-md border border-[#E0CFC6] bg-white px-2.5 font-medium text-[#434B44] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busyStoreId === inspectStore.id}
                    onClick={() => void handleClearScrapedItems(inspectStore)}
                    className="h-7 rounded-md bg-[#963B25] px-2.5 font-medium text-white hover:bg-[#7A2F1D] disabled:opacity-60 cursor-pointer"
                  >
                    {busyStoreId === inspectStore.id ? 'Clearing…' : 'Confirm Delete'}
                  </button>
                </div>
              </div>
            )}
            <div className="flex-1 overflow-y-auto divide-y divide-[#ECE7DC] px-5">
              {inspectedItems.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#6B746C]">
                  No items stored for this vendor yet. Run “Crawl & Sync” or import a direct feed.
                </p>
              ) : (
                inspectedItems.map((item) => (
                  <div key={item.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1D241E] truncate">
                        {item.productName}
                      </p>
                      <p className="text-xs text-[#6B746C]">
                        {[item.potOrBagSize, item.availability, SOURCE_LABELS[item.dataOrigin]]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-[#1D241E]">
                      {item.price !== null ? `₹${item.price.toLocaleString('en-IN')}` : '—'}
                    </span>
                  </div>
                ))
              )}
              {inspectStore.itemCount > inspectedItems.length && (
                <p className="py-3 text-center text-[11px] text-[#6B746C] tabular-nums">
                  Showing latest {inspectedItems.length} of{' '}
                  {inspectStore.itemCount.toLocaleString('en-IN')} items. Browse all records in the
                  Tech Catalog console.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Import Direct Vendor Feed Modal */}
      {importStore && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setImportStore(null)}
        >
          <form
            onSubmit={(e) => void handleImportDirectFeed(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 shadow-xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-medium text-[#1D241E]">
                  Import Direct Vendor Feed — {importStore.name}
                </h3>
                <p className="text-xs text-[#6B746C]">
                  Paste a JSON array directly from the vendor. Records replace matching names and
                  switch this store to Vendor Direct Feed mode.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportStore(null)}
                className="p-1 text-[#6B746C] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={9}
              value={feedJsonText}
              onChange={(e) => setFeedJsonText(e.target.value)}
              className="w-full rounded-lg border border-[#D7D1C4] bg-white p-3 font-mono text-xs focus:border-[#1B3B2B] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportStore(null)}
                className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyStoreId === importStore.id}
                className="h-9 rounded-lg bg-[#1B3B2B] px-4 text-xs font-medium text-white hover:bg-[#244E39] disabled:opacity-60 cursor-pointer"
              >
                {busyStoreId === importStore.id ? 'Importing…' : 'Import & Switch to Direct'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Vendor Store Confirm */}
      {deletingStore && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setDeletingStore(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#E4DFD4] bg-[#FAF8F4] p-5 shadow-xl space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-medium text-[#1D241E]">
                Remove vendor store?
              </h3>
              <p className="mt-1 text-xs text-[#6B746C]">
                Removes “{deletingStore.name}” and its {deletingStore.itemCount} stored catalog
                item(s).
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingStore(null)}
                className="h-9 rounded-lg border border-[#D7D1C4] bg-white px-3.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteStore()}
                disabled={busyStoreId === deletingStore.id}
                className="h-9 rounded-lg bg-[#963B25] px-4 text-xs font-medium text-white hover:bg-[#7A2F1D] disabled:opacity-60 cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
