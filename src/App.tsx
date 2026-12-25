import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, CloudUpload, Download, LogOut, RefreshCw, RotateCcw, ShieldAlert, X } from 'lucide-react';
import { isVariantAvailableInEdition } from './components/CardBadges';
import { LoginLocalDataModal } from './components/LoginLocalDataModal';
import { NetworkImageModal } from './components/NetworkImageModal';
import { OverviewView } from './components/OverviewView';
import { OfflineIndicator } from './components/PWAControls';
import { StorageWarningModal } from './components/StorageWarningModal';
import { TopNav } from './components/TopNav';
import { useCurrency } from './context/CurrencyContext';
import { useImageCache } from './context/ImageCacheContext';
import { ADMIN_BOOTSTRAP_EMAIL } from './firebase';
import { useHoloStore, type CollectionSnapshot } from './store/useHoloStore';
import {
  DEFAULT_FOLDER_ID,
  type ActiveTab,
  type CardEdition,
  type CardVariant,
  type WishlistItem,
} from './types';
import type { ImageQualityMode } from './utils/networkPrefs';
import { computeVariantPrices, formatRelativeDate, getCardImageUrl } from './utils/pricing';

const loadMarketExplorer = () =>
  import('./components/MarketExplorer').then((m) => ({ default: m.MarketExplorer }));
const MarketExplorer = lazy(loadMarketExplorer);
const PortfolioView = lazy(() =>
  import('./components/PortfolioView').then((m) => ({ default: m.PortfolioView }))
);
const WishlistView = lazy(() =>
  import('./components/WishlistView').then((m) => ({ default: m.WishlistView }))
);
const TradeBoardView = lazy(() =>
  import('./components/TradeBoardView').then((m) => ({ default: m.TradeBoardView }))
);
const GuideView = lazy(() =>
  import('./components/GuideView').then((m) => ({ default: m.GuideView }))
);
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const CardDetailModal = lazy(() =>
  import('./components/CardDetailModal').then((m) => ({ default: m.CardDetailModal }))
);
const DeckImportModal = lazy(() =>
  import('./components/DeckImportModal').then((m) => ({ default: m.DeckImportModal }))
);
const RatesPopover = lazy(() =>
  import('./components/RatesPopover').then((m) => ({ default: m.RatesPopover }))
);
const SignInNoticeModal = lazy(() =>
  import('./components/SignInNoticeModal').then((m) => ({ default: m.SignInNoticeModal }))
);

function ViewChunkFallback() {
  return (
    <div className="space-y-4 py-2" aria-busy="true" aria-label="Loading view">
      <div className="h-9 w-64 max-w-full rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}

function readInitialUrlRoute(): { tab: ActiveTab; listingId: string | null } {
  if (typeof window === 'undefined') {
    return { tab: 'overview', listingId: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const listingParam = params.get('listing')?.trim() || null;
    const tabParam = params.get('tab');
    if (listingParam) {
      return { tab: 'trade', listingId: listingParam };
    }
    if (
      tabParam === 'overview' ||
      tabParam === 'market' ||
      tabParam === 'portfolio' ||
      tabParam === 'wishlist' ||
      tabParam === 'trade' ||
      tabParam === 'guide'
    ) {
      return { tab: tabParam, listingId: null };
    }
  } catch {
    // Ignore malformed query string
  }
  return { tab: 'overview', listingId: null };
}

export default function App() {
  const store = useHoloStore();
  const { actionEdition } = useCurrency();
  const effectivePreferredLang: 'jp' | 'en' =
    actionEdition === 'JP' ? 'jp' : actionEdition === 'EN' ? 'en' : store.preferredLang;
  const {
    connectionInfo,
    imageLoadMode,
    imageQuality,
    hasBundledImages,
    openNetworkModal,
    bulkDownloadForOffline,
    syncMissingCardImages,
    cancelBulkDownload,
    bulkProgress,
  } = useImageCache();
  const initialRoute = useMemo(() => readInitialUrlRoute(), []);

  const [activeTab, setActiveTab] = useState<ActiveTab>(initialRoute.tab);
  const [highlightedListingId, setHighlightedListingId] = useState<string | null>(
    initialRoute.listingId
  );
  const [ratesOpen, setRatesOpen] = useState(false);
  const [signInNoticeOpen, setSignInNoticeOpen] = useState(false);
  const [deckImportOpen, setDeckImportOpen] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<CardVariant | null>(null);
  const [marketInitialQuery, setMarketInitialQuery] = useState('');
  const [marketInitialSet, setMarketInitialSet] = useState('all');
  const [toast, setToast] = useState<{
    id: number;
    message: string;
    undoSnapshot?: CollectionSnapshot;
    coalesceKey?: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);
  const suppressUndoRef = useRef(false);
  const [pendingDownloadAllQuality, setPendingDownloadAllQuality] =
    useState<ImageQualityMode | null>(null);
  const [storageWarningDismissed, setStorageWarningDismissed] = useState(false);

  const handleClearHighlight = useCallback(() => {
    setHighlightedListingId(null);
    if (typeof window !== 'undefined' && window.location.search) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('listing');
        window.history.replaceState({}, '', url.pathname + (url.search || '') + url.hash);
      } catch {
        // Ignore history API errors
      }
    }
  }, []);

  const requestSignInWithNotice = useCallback(() => {
    setSignInNoticeOpen(true);
  }, []);

  const handleConfirmSignIn = useCallback(() => {
    setSignInNoticeOpen(false);
    void store.signInWithGoogle();
  }, [store]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (
      msg: string,
      options?: {
        undoSnapshot?: CollectionSnapshot;
        coalesceKey?: string;
        durationMs?: number;
      }
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      const nextId = ++toastSeqRef.current;
      const timeoutMs =
        options?.durationMs ?? (options?.undoSnapshot ? 6500 : 2800);
      setToast((prev) => {
        const preservedSnap =
          options?.coalesceKey &&
          prev?.coalesceKey === options.coalesceKey &&
          prev.undoSnapshot
            ? prev.undoSnapshot
            : options?.undoSnapshot;
        return {
          id: nextId,
          message: msg,
          undoSnapshot: preservedSnap,
          coalesceKey: options?.coalesceKey,
        };
      });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur && cur.id === nextId ? null : cur));
        toastTimerRef.current = null;
      }, timeoutMs);
    },
    []
  );

  const runUndoable = useCallback(
    <T,>(label: string, fn: () => T, coalesceKey?: string): T => {
      if (suppressUndoRef.current) {
        return fn();
      }
      const snap = store.captureCollectionSnapshot();
      const result = fn();
      showToast(label, { undoSnapshot: snap, coalesceKey });
      return result;
    },
    [store, showToast]
  );

  const runUndoableAsync = useCallback(
    async <T,>(label: string, fn: () => Promise<T>, coalesceKey?: string): Promise<T> => {
      if (suppressUndoRef.current) {
        return fn();
      }
      const snap = store.captureCollectionSnapshot();
      const result = await fn();
      showToast(label, { undoSnapshot: snap, coalesceKey });
      return result;
    },
    [store, showToast]
  );

  const runUndoableBatch = useCallback(
    (label: string, fn: () => void) => {
      const snap = store.captureCollectionSnapshot();
      suppressUndoRef.current = true;
      try {
        fn();
      } finally {
        suppressUndoRef.current = false;
      }
      showToast(label, { undoSnapshot: snap });
    },
    [store, showToast]
  );

  const handleTriggerUndo = useCallback(async () => {
    const snap = toast?.undoSnapshot;
    if (!snap) return;
    dismissToast();
    const ok = await store.restoreCollectionSnapshot(snap);
    showToast(ok ? 'Action undone' : 'Could not restore previous state');
  }, [toast, dismissToast, store, showToast]);

  const siblingVariants = useMemo(() => {
    if (!selectedVariant) return [];
    return store.variants.filter(
      (v) => v.cardNumber === selectedVariant.cardNumber
    );
  }, [selectedVariant, store.variants]);

  const selectedPortfolioItems = useMemo(() => {
    if (!selectedVariant) return [];
    return store.portfolio.filter((p) => p.variantId === selectedVariant.id);
  }, [selectedVariant, store.portfolio]);

  const selectedWishlistItems = useMemo(() => {
    if (!selectedVariant) return [];
    return store.wishlist.filter((w) => w.variantId === selectedVariant.id);
  }, [selectedVariant, store.wishlist]);

  // Redirect away from Admin tab if the current user is not an Admin
  useEffect(() => {
    if (activeTab === 'admin' && store.authReady && store.authUser?.role !== 'admin') {
      setActiveTab('overview');
    }
  }, [activeTab, store.authReady, store.authUser?.role]);

  const collectionImageUrls = useMemo(() => {
    const urls = new Set<string>();
    const addVariant = (variantId: string) => {
      const v = store.variantMap.get(variantId);
      if (!v) return;
      const url = getCardImageUrl(v, store.preferredLang);
      if (url) urls.add(url);
    };
    for (const item of store.portfolio) addVariant(item.variantId);
    for (const item of store.wishlist) addVariant(item.variantId);
    return Array.from(urls);
  }, [store.portfolio, store.wishlist, store.variantMap, store.preferredLang]);

  const allCatalogImageUrls = useMemo(() => {
    const urls = new Set<string>();
    for (const v of store.variants) {
      const url = getCardImageUrl(v, store.preferredLang);
      if (url) urls.add(url);
    }
    return Array.from(urls);
  }, [store.variants, store.preferredLang]);

  const handleUpdateForNewCards = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    const prevIds = new Set(store.variants.map((v) => v.id));
    const fresh = await store.refreshMarket();
    if (!fresh) {
      const msg = 'Could not reach live card feed right now. Check your internet connection and try again.';
      showToast(msg);
      return { ok: false, message: msg };
    }

    const freshVariants = fresh.variants || [];
    let newCardCount = 0;
    const candidateUrls = new Set<string>();
    for (const v of freshVariants) {
      if (!prevIds.has(v.id)) {
        newCardCount++;
      }
      if (hasBundledImages) {
        if (v.imgJp) candidateUrls.add(v.imgJp);
        if (v.imgEn) candidateUrls.add(v.imgEn);
      } else {
        const u = getCardImageUrl(v, store.preferredLang);
        if (u) candidateUrls.add(u);
      }
    }

    const shouldSyncImages =
      hasBundledImages || imageLoadMode === 'download-all' || collectionImageUrls.length > 0;

    if (!shouldSyncImages) {
      const msg =
        newCardCount > 0
          ? `Card database updated: found ${newCardCount.toLocaleString()} new card variant${newCardCount === 1 ? '' : 's'} (${freshVariants.length.toLocaleString()} total).`
          : `Card database is up to date (${freshVariants.length.toLocaleString()} variants).`;
      showToast(msg);
      return { ok: true, message: msg };
    }

    const targetUrls =
      hasBundledImages || imageLoadMode === 'download-all'
        ? Array.from(candidateUrls)
        : collectionImageUrls;

    const imgRes = await syncMissingCardImages(targetUrls, 'New Cards Artwork', imageQuality);
    const parts: string[] = [];
    if (newCardCount > 0) {
      parts.push(`Found ${newCardCount.toLocaleString()} new variant${newCardCount === 1 ? '' : 's'}`);
    } else {
      parts.push(`Checked ${freshVariants.length.toLocaleString()} variants`);
    }
    if (imgRes.saved > 0) {
      parts.push(`downloaded ${imgRes.saved.toLocaleString()} new image${imgRes.saved === 1 ? '' : 's'}`);
    } else {
      parts.push('all images already up to date');
    }
    if (imgRes.failed > 0) {
      parts.push(`${imgRes.failed} unavailable`);
    }
    const msg = `${parts.join(' · ')}.`;
    showToast(msg);
    return { ok: true, message: msg };
  }, [
    store,
    hasBundledImages,
    imageLoadMode,
    imageQuality,
    collectionImageUrls,
    syncMissingCardImages,
    showToast,
  ]);

  const handleStartDownloadAll = useCallback(
    (quality: ImageQualityMode) => {
      if (allCatalogImageUrls.length > 0) {
        setPendingDownloadAllQuality(null);
        void bulkDownloadForOffline(
          allCatalogImageUrls,
          `All Catalog (${quality === 'compressed' ? 'Compressed' : 'Full'})`,
          quality
        ).then((res) => {
          showToast(
            `Downloaded ${res.saved.toLocaleString()} card images (${
              quality === 'compressed' ? 'max compressed' : 'full scale'
            })`
          );
        });
      } else {
        setPendingDownloadAllQuality(quality);
        showToast('Catalog loading — full image download will begin automatically...');
      }
    },
    [allCatalogImageUrls, bulkDownloadForOffline, showToast]
  );

  // Trigger queued "Download All Images" as soon as catalog variants arrive
  useEffect(() => {
    if (!pendingDownloadAllQuality || allCatalogImageUrls.length === 0) return;
    const q = pendingDownloadAllQuality;
    setPendingDownloadAllQuality(null);
    void bulkDownloadForOffline(
      allCatalogImageUrls,
      `All Catalog (${q === 'compressed' ? 'Compressed' : 'Full'})`,
      q
    ).then((res) => {
      showToast(
        `Downloaded ${res.saved.toLocaleString()} card images (${
          q === 'compressed' ? 'max compressed' : 'full scale'
        })`
      );
    });
  }, [pendingDownloadAllQuality, allCatalogImageUrls, bulkDownloadForOffline, showToast]);

  // Gently warm the MarketExplorer chunk during browser idle time on unmetered connections
  useEffect(() => {
    if (store.loading || activeTab === 'market') return;
    if (connectionInfo.status === 'metered' || imageLoadMode === 'none') return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(() => {
        void loadMarketExplorer();
      }, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(() => {
      void loadMarketExplorer();
    }, 1800);
    return () => clearTimeout(t);
  }, [store.loading, activeTab, connectionInfo.status, imageLoadMode]);

  const handleQuickAdd = useCallback(
    (variant: CardVariant, edition: CardEdition) => {
      if (!isVariantAvailableInEdition(variant, edition)) {
        showToast(`${variant.nameEn} is not available in ${edition}`);
        return;
      }
      const p = computeVariantPrices(variant, store.rates, edition);
      runUndoable(
        `Added ${variant.nameEn} (${edition} · ${variant.rarity}) to Unfoldered`,
        () =>
          store.addToPortfolio({
            variantId: variant.id,
            edition,
            condition: 'Raw NM',
            quantity: 1,
            buyPriceIdr: p.primaryIdr ?? 0,
            folderId: DEFAULT_FOLDER_ID,
          }),
        `quick_add_${variant.id}`
      );
    },
    [store, showToast, runUndoable]
  );

  const handleSeedStarterCards = useCallback(() => {
    const oshi = store.variants.find((v) => v.cardType === 'oshi' && (v.priceJpy ?? 0) >= 300);
    const holomems = store.variants
      .filter((v) => v.cardType === 'holomem' && (v.priceJpy ?? 0) >= 200)
      .slice(0, 2);
    const support = store.variants.find((v) => v.cardType === 'support' && (v.priceJpy ?? 0) >= 100);
    const cheer = store.variants.find((v) => v.cardType === 'cheer');
    const pilePicks = store.variants
      .filter((v) => (v.priceJpy ?? 0) >= 800)
      .sort((a, b) => (b.priceJpy ?? 0) - (a.priceJpy ?? 0))
      .slice(0, 2);

    const entries: Array<{
      variantId: string;
      edition: CardEdition;
      condition: 'Raw NM';
      quantity: number;
      buyPriceIdr: number;
      folderId?: string;
      binder?: string;
      isPileFolder?: boolean;
    }> = [];

    if (oshi) {
      const p = computeVariantPrices(oshi, store.rates, 'JP');
      entries.push({
        variantId: oshi.id,
        edition: 'JP',
        condition: 'Raw NM',
        quantity: 1,
        buyPriceIdr: Math.round(((p.primaryIdr ?? 0) * 0.92) / 1000) * 1000,
        binder: 'Starter Oshi Deck',
        isPileFolder: false,
      });
    }
    for (const h of holomems) {
      const p = computeVariantPrices(h, store.rates, 'JP');
      entries.push({
        variantId: h.id,
        edition: 'JP',
        condition: 'Raw NM',
        quantity: 4,
        buyPriceIdr: Math.round(((p.primaryIdr ?? 0) * 0.95) / 1000) * 1000,
        binder: 'Starter Oshi Deck',
        isPileFolder: false,
      });
    }
    if (support) {
      const p = computeVariantPrices(support, store.rates, 'JP');
      entries.push({
        variantId: support.id,
        edition: 'JP',
        condition: 'Raw NM',
        quantity: 4,
        buyPriceIdr: Math.round(((p.primaryIdr ?? 0) * 1.0) / 1000) * 1000,
        binder: 'Starter Oshi Deck',
        isPileFolder: false,
      });
    }
    if (cheer) {
      const p = computeVariantPrices(cheer, store.rates, 'JP');
      entries.push({
        variantId: cheer.id,
        edition: 'JP',
        condition: 'Raw NM',
        quantity: 20,
        buyPriceIdr: Math.round((p.primaryIdr ?? 0) / 1000) * 1000,
        binder: 'Starter Oshi Deck',
        isPileFolder: false,
      });
    }
    for (const [idx, pick] of pilePicks.entries()) {
      const ed: CardEdition = idx === 1 && pick.priceUsd !== null ? 'EN' : 'JP';
      const p = computeVariantPrices(pick, store.rates, ed);
      entries.push({
        variantId: pick.id,
        edition: ed,
        condition: 'Raw NM',
        quantity: 2,
        buyPriceIdr: Math.round(((p.primaryIdr ?? 0) * 0.88) / 1000) * 1000,
        binder: 'High-End Pile',
        isPileFolder: true,
      });
    }

    if (entries.length === 0) return;
    runUndoable(`Loaded starter Deck Mode & Pile folders with live prices`, () =>
      store.bulkAddPortfolio(entries)
    );
  }, [store, runUndoable]);

  const handleAcquireWishlistCopies = useCallback(
    (
      wishlistItem: WishlistItem,
      variant: CardVariant,
      unitPriceIdr: number,
      count: number
    ) => {
      const folderName = store.folderMap.get(wishlistItem.folderId)?.name || 'Unfoldered';
      runUndoable(
        `Moved ${count}× ${variant.nameEn} from ${folderName} Wishlist to Owned`,
        () => store.acquireWishlistCopies(wishlistItem, variant, unitPriceIdr, count)
      );
    },
    [store, runUndoable]
  );

  const handleOpenSetInMarket = (setCode: string) => {
    setMarketInitialSet(setCode);
    setMarketInitialQuery('');
    setActiveTab('market');
  };

  const handleQuickSearch = (query: string) => {
    setMarketInitialQuery(query);
    setMarketInitialSet('all');
    setActiveTab('market');
  };

  const showCapacityBanner =
    store.accountStatus === 'capacity_full' ||
    store.accountStatus === 'registration_closed' ||
    store.accountStatus === 'needs_admin_init';

  const effectiveStoragePercent =
    store.firebaseUsage?.usedPercent ?? store.accessConfig?.storageUsedPercent ?? 0;
  const effectiveStorageBytes =
    store.firebaseUsage?.totalBytes ?? store.accessConfig?.storageUsedBytes ?? 0;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <TopNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        rates={store.rates}
        authUser={store.authUser}
        onOpenRates={() => setRatesOpen(true)}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {/* Google Sign-In Error Banner */}
        {store.authError && (
          <div className="mb-6 flex items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-900 dark:text-rose-200">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
              <div>
                <p className="font-semibold">Google Sign-In Issue</p>
                <p className="mt-0.5 leading-relaxed opacity-95">{store.authError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={store.clearAuthError}
              aria-label="Dismiss sign-in error"
              className="rounded-lg p-1 text-rose-700 dark:text-rose-300 hover:bg-rose-500/15 cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Account Capacity / Local-to-Cloud Sync Notice */}
        {showCapacityBanner && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
              <div>
                <p className="font-semibold">
                  {store.accountStatus === 'capacity_full'
                    ? `Free-tier account limit reached (${store.accessConfig?.currentUserCount ?? 0} / ${store.accessConfig?.maxUsers ?? 50} accounts).`
                    : store.accountStatus === 'registration_closed'
                    ? 'New cloud account registrations are currently paused by the admin.'
                    : 'Cloud capacity slots are awaiting initial admin setup.'}
                </p>
                <p className="mt-0.5 opacity-90">
                  You can still browse live prices, track cards locally on this device, and view community WTS / WTB posts.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={store.signOutUser}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-white/80 dark:bg-slate-900/60 px-3 py-1.5 font-semibold text-amber-800 dark:text-amber-200 hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        )}

        {store.isCloudActive && store.localUnsyncedCount > 0 && store.localSyncDecision === null && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-900 dark:text-sky-200">
            <div className="flex items-center gap-2.5">
              <CloudUpload className="h-4 w-4 shrink-0 text-sky-500" />
              <span>
                You have <strong className="font-mono">{store.localUnsyncedCount}</strong> unsynced local card/post entries from guest mode on this device.
              </span>
            </div>
            <button
              type="button"
              disabled={store.importingLocal}
              onClick={async () => {
                await store.importLocalDataToCloud();
                showToast('Uploaded local collection, wishlist & posts to your cloud account');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white px-3.5 py-1.5 font-semibold transition-colors cursor-pointer"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              <span>
                {store.importingLocal ? 'Uploading...' : 'Upload to Cloud Account'}
              </span>
            </button>
          </div>
        )}

        {/* 24-Hour Guest Local Backup Reminder Banner */}
        {store.shouldShowBackupReminder && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-950 dark:text-emerald-100">
            <div className="flex items-start gap-2.5">
              <Clock className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="font-semibold">
                  Guest Mode 24-Hour Backup Reminder
                  {store.lastBackupAt
                    ? ` · Last backup ${formatRelativeDate(store.lastBackupAt)}`
                    : ' · Not backed up yet'}
                </p>
                <p className="mt-0.5 opacity-90">
                  Your{' '}
                  <strong className="font-mono">
                    {store.guestSavedCounts.portfolio} portfolio
                  </strong>
                  ,{' '}
                  <strong className="font-mono">
                    {store.guestSavedCounts.wishlist} wishlist
                  </strong>
                  , and{' '}
                  <strong className="font-mono">
                    {store.guestSavedCounts.posts} trade post
                  </strong>{' '}
                  entries are saved locally in this browser. Download a backup file so clearing browser storage never loses your data.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  store.exportBackupJson();
                  showToast('Backup downloaded! Next reminder in 24 hours.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 font-semibold transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Backup (.json)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  store.snoozeBackupReminder();
                  showToast('Backup reminder snoozed for 24 hours');
                }}
                className="rounded-lg border border-emerald-500/40 bg-white/80 dark:bg-slate-900/60 px-3 py-1.5 font-semibold text-emerald-900 dark:text-emerald-200 hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
              >
                Remind in 24h
              </button>
            </div>
          </div>
        )}

        {store.loading ? (
          <div className="space-y-6" aria-busy="true" aria-label="Loading live market data">
            <div className="h-12 w-80 max-w-full rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-32 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 animate-pulse"
                />
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 h-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse" />
              <div className="lg:col-span-5 h-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse" />
            </div>
          </div>
        ) : store.error ? (
          <div className="mx-auto max-w-lg rounded-xl border border-rose-500/30 bg-white dark:bg-[#111827] p-8 text-center">
            <h1 className="font-display text-lg font-bold text-slate-950 dark:text-white">
              Could not reach live Hololive OCG prices
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {store.error}
            </p>
            <button
              type="button"
              onClick={store.refreshMarket}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Live Sync</span>
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'overview' && (
              <OverviewView
                variants={store.variants}
                products={store.products}
                stats={store.stats}
                variantMap={store.variantMap}
                portfolio={store.portfolio}
                folders={store.folders}
                rates={store.rates}
                preferredLang={effectivePreferredLang}
                theme={store.theme}
                onSelectCard={setSelectedVariant}
                onQuickAdd={handleQuickAdd}
                onNavigateTab={setActiveTab}
                onOpenSetInMarket={handleOpenSetInMarket}
                onOpenRates={() => setRatesOpen(true)}
                onOpenDeckImport={() => setDeckImportOpen(true)}
                onQuickSearch={handleQuickSearch}
              />
            )}

            <Suspense fallback={<ViewChunkFallback />}>
              {activeTab === 'market' && (
                <MarketExplorer
                  variants={store.variants}
                  products={store.products}
                  rates={store.rates}
                  preferredLang={effectivePreferredLang}
                  ownedVariantIds={store.ownedVariantIds}
                  wishlistVariantIds={store.wishlistVariantIds}
                  ownedCountsByVariant={store.ownedCountsByVariant}
                  wishlistCountsByVariant={store.wishlistCountsByVariant}
                  initialQuery={marketInitialQuery}
                  initialSet={marketInitialSet}
                  onSelectCard={setSelectedVariant}
                  onSetPortfolioQuantity={(v, nextQty, edition, editionScoped) => {
                    runUndoable(
                      `Updated ${v.nameEn}${editionScoped && edition ? ` (${edition})` : ''} portfolio count to ${nextQty}`,
                      () => store.setCardPortfolioQuantity(v, nextQty, edition, editionScoped),
                      `market_qty_${v.id}_${editionScoped && edition ? edition : 'all'}`
                    );
                  }}
                  onSetWishlistQuantity={(v, nextQty, edition, editionScoped) => {
                    runUndoable(
                      `Updated ${v.nameEn}${editionScoped && edition ? ` (${edition})` : ''} wishlist count to ${nextQty}`,
                      () => store.setCardWishlistQuantity(v, nextQty, edition, editionScoped),
                      `market_wish_qty_${v.id}_${editionScoped && edition ? edition : 'all'}`
                    );
                  }}
                  onToggleWishlist={(v, edition) => {
                    const already = store.wishlistVariantIds.has(v.id);
                    runUndoable(
                      already
                        ? `Removed ${v.nameEn} from Wishlist`
                        : `Added ${v.nameEn} to Wishlist`,
                      () => store.toggleWishlist(v.id, edition),
                      `wish_toggle_${v.id}`
                    );
                  }}
                  onWishlistAllMissing={(entries) => {
                    runUndoable(
                      `Added ${entries.length} missing set cards to Wishlist`,
                      () => store.upsertWishlistCards(entries)
                    );
                  }}
                />
              )}

              {activeTab === 'portfolio' && (
                <PortfolioView
                  folders={store.folders}
                  portfolio={store.portfolio}
                  wishlist={store.wishlist}
                  variants={store.variants}
                  variantMap={store.variantMap}
                  rates={store.rates}
                  preferredLang={effectivePreferredLang}
                  theme={store.theme}
                  onSelectCard={setSelectedVariant}
                  onRunUndoableBatch={runUndoableBatch}
                  onCreateFolder={(name, isPile, parentId) =>
                    runUndoable(`Created folder “${name}”`, () =>
                      store.createFolder(name, isPile, parentId)
                    )
                  }
                  onUpdateFolder={(folderId, patch) => {
                    const fName = store.folderMap.get(folderId)?.name || 'folder';
                    runUndoable(
                      `Updated ${fName} settings`,
                      () => store.updateFolder(folderId, patch),
                      `folder_upd_${folderId}`
                    );
                  }}
                  onRenameFolder={(folderId, name) =>
                    runUndoable(`Renamed folder to “${name}”`, () =>
                      store.renameFolder(folderId, name)
                    )
                  }
                  onToggleFolderPile={(folderId, nextValue) => {
                    const fName = store.folderMap.get(folderId)?.name || 'folder';
                    runUndoable(`Updated ${fName} mode`, () =>
                      store.toggleFolderPile(folderId, nextValue)
                    );
                  }}
                  onDeleteFolder={(folderId) => {
                    const fName = store.folderMap.get(folderId)?.name || 'folder';
                    runUndoable(`Deleted folder “${fName}”`, () =>
                      store.deleteFolder(folderId)
                    );
                  }}
                  onReorderFolders={(orderedIds) =>
                    runUndoable(`Reordered folders`, () => store.reorderFolders(orderedIds))
                  }
                  onReorderPortfolioItems={(orderedIds, folderId) =>
                    runUndoable(`Updated manual card order`, () =>
                      store.reorderPortfolioItems(orderedIds, folderId)
                    )
                  }
                  onImportFolderCards={async (sourceId, targetId, customEntries) => {
                    const destName = store.folderMap.get(targetId)?.name || 'folder';
                    return runUndoableAsync(`Imported staples into ${destName}`, () =>
                      store.importFolderCards(sourceId, targetId, customEntries)
                    );
                  }}
                  onUpdateItem={(id, patch) =>
                    runUndoable(
                      patch.quantity !== undefined
                        ? `Updated quantity to ×${patch.quantity}`
                        : `Updated card entry`,
                      () => store.updatePortfolioItem(id, patch),
                      `port_upd_${id}`
                    )
                  }
                  onRemoveItem={(id) =>
                    runUndoable(`Removed card from portfolio`, () =>
                      store.removePortfolioItem(id)
                    )
                  }
                  onMoveItemToFolder={(itemId, targetFolderId, moveQty) => {
                    const destName = store.folderMap.get(targetFolderId)?.name || 'Unfoldered';
                    const msg = moveQty
                      ? `Moved ${moveQty} copy${moveQty === 1 ? '' : 's'} to ${destName}`
                      : `Moved card to ${destName}`;
                    runUndoable(msg, () =>
                      store.movePortfolioItemToFolder(itemId, targetFolderId, moveQty)
                    );
                  }}
                  onBulkMoveItemsToFolder={(itemIds, targetFolderId) => {
                    const destName = store.folderMap.get(targetFolderId)?.name || 'Unfoldered';
                    const snap = store.captureCollectionSnapshot();
                    const moved = store.bulkMovePortfolioItems(itemIds, targetFolderId);
                    if (moved > 0) {
                      showToast(`Moved ${moved} card${moved === 1 ? '' : 's'} to ${destName}`, {
                        undoSnapshot: snap,
                      });
                    }
                  }}
                  onCreateFolderAndMoveItem={async (itemId, folderName, isPile, moveQty) => {
                    const snap = store.captureCollectionSnapshot();
                    const newId = await store.createFolderAndMovePortfolioItem(
                      itemId,
                      folderName,
                      isPile,
                      moveQty
                    );
                    if (newId) {
                      showToast(`Created “${folderName}” and moved card there`, {
                        undoSnapshot: snap,
                      });
                    }
                  }}
                  onBulkAddPortfolio={(entries) => {
                    runUndoable(`Added ${entries.length} card entries to folder`, () =>
                      store.bulkAddPortfolio(entries)
                    );
                  }}
                  onUpsertWishlistCards={(entries) => {
                    const totalQty = entries.reduce((s, e) => s + e.quantity, 0);
                    runUndoable(`Wishlisted ${totalQty} card copies for deck building`, () =>
                      store.upsertWishlistCards(entries)
                    );
                  }}
                  onUpdateWishlistItem={(id, patch) =>
                    runUndoable(
                      `Updated wishlist entry`,
                      () => store.updateWishlistItem(id, patch),
                      `wish_upd_${id}`
                    )
                  }
                  onRemoveWishlistItem={(id) =>
                    runUndoable(`Removed card from wishlist`, () =>
                      store.removeWishlistItem(id)
                    )
                  }
                  onMoveWishlistToFolder={(wishlistId, targetFolderId) => {
                    const destName = store.folderMap.get(targetFolderId)?.name || 'Unfoldered';
                    runUndoable(`Moved wishlist card to ${destName}`, () =>
                      store.moveWishlistItemToFolder(wishlistId, targetFolderId)
                    );
                  }}
                  onDuplicateWishlistToFolder={(wishlistId, targetFolderId) => {
                    const destName = store.folderMap.get(targetFolderId)?.name || 'Unfoldered';
                    runUndoable(`Copied wishlist card into ${destName}`, () =>
                      store.duplicateWishlistItemToFolder(wishlistId, targetFolderId)
                    );
                  }}
                  onAcquireWishlistCopies={handleAcquireWishlistCopies}
                  onOpenMarket={() => setActiveTab('market')}
                  onOpenWishlist={() => setActiveTab('wishlist')}
                  onOpenDeckImport={() => setDeckImportOpen(true)}
                  onSeedStarterCards={handleSeedStarterCards}
                  onDownloadBackup={() => {
                    store.exportBackupJson();
                    showToast('Backup downloaded! Next reminder in 24 hours.');
                  }}
                />
              )}

              {activeTab === 'wishlist' && (
                <WishlistView
                  wishlist={store.wishlist}
                  folders={store.folders}
                  variants={store.variants}
                  products={store.products}
                  variantMap={store.variantMap}
                  ownedVariantIds={store.ownedVariantIds}
                  rates={store.rates}
                  preferredLang={effectivePreferredLang}
                  onSelectCard={setSelectedVariant}
                  onRunUndoableBatch={runUndoableBatch}
                  onUpsertWishlistCards={(entries) => {
                    const totalQty = entries.reduce((s, e) => s + e.quantity, 0);
                    runUndoable(`Added ${totalQty} card copies to Wishlist`, () =>
                      store.upsertWishlistCards(entries)
                    );
                  }}
                  onUpdateWishlist={(id, patch) =>
                    runUndoable(
                      `Updated wishlist card`,
                      () => store.updateWishlistItem(id, patch),
                      `wish_upd_${id}`
                    )
                  }
                  onMoveWishlistToFolder={(wishlistId, targetFolderId) => {
                    const destName = store.folderMap.get(targetFolderId)?.name || 'Unfoldered';
                    runUndoable(`Moved wishlist card to ${destName}`, () =>
                      store.moveWishlistItemToFolder(wishlistId, targetFolderId)
                    );
                  }}
                  onDuplicateWishlistToFolder={(wishlistId, targetFolderId) => {
                    const destName = store.folderMap.get(targetFolderId)?.name || 'Unfoldered';
                    runUndoable(`Added independent copy to ${destName} Wishlist`, () =>
                      store.duplicateWishlistItemToFolder(wishlistId, targetFolderId)
                    );
                  }}
                  onRemoveWishlist={(id) =>
                    runUndoable(`Removed card from Wishlist`, () =>
                      store.removeWishlistItem(id)
                    )
                  }
                  onAcquireCopies={handleAcquireWishlistCopies}
                  onOpenMarket={() => setActiveTab('market')}
                />
              )}

              {activeTab === 'trade' && (
                <TradeBoardView
                  listings={store.tradeListings}
                  closedListings={store.closedTradeListings}
                  tradesLoading={store.tradesLoading}
                  authUser={store.authUser}
                  guestOwnerId={store.guestOwnerId}
                  collectorHandle={store.collectorHandle}
                  isCloudActive={store.isCloudActive}
                  variants={store.variants}
                  variantMap={store.variantMap}
                  portfolio={store.portfolio}
                  folders={store.folders}
                  wishlist={store.wishlist}
                  rates={store.rates}
                  preferredLang={effectivePreferredLang}
                  highlightedListingId={highlightedListingId}
                  onClearHighlight={handleClearHighlight}
                  onSignIn={requestSignInWithNotice}
                  onChangeHandle={async (newHandle) => {
                    const res = await store.updateCollectorHandle(newHandle);
                    if (res.ok) showToast(`Updated handle to ${newHandle.trim()}`);
                    return res;
                  }}
                  onDownloadBackup={() => {
                    store.exportBackupJson();
                    showToast('Backup downloaded! Next reminder in 24 hours.');
                  }}
                  onAddListing={async (listing) => {
                    const res = await store.addTradeListing(listing);
                    if (res.id) {
                      const label = listing.type === 'GIVEAWAY' ? 'Giveaway' : listing.type;
                      showToast(`Published ${label} post to the community board`);
                    }
                    return res;
                  }}
                  onUpdateListing={async (id, patch) => {
                    const res = await store.updateTradeListing(id, patch);
                    if (res.ok) {
                      showToast('Updated trade listing');
                    }
                    return res;
                  }}
                  onCloseListing={async (id) => {
                    await store.closeTradeListing(id);
                    showToast('Marked listing closed (saved in Closed History for 3 months)');
                  }}
                  onRemoveListing={async (id) => {
                    await store.removeTradeListing(id);
                    showToast('Removed trade listing');
                  }}
                  interestedListingIds={store.interestedListingIds}
                  togglingInterestId={store.togglingInterestId}
                  onToggleInterest={async (listing) => {
                    const res = await store.toggleListingInterest(listing);
                    if (res.ok) {
                      showToast(
                        res.interested
                          ? 'Marked as interested — the seller can now see your interest count'
                          : 'Removed your interest from this listing'
                      );
                    } else if (res.error) {
                      showToast(res.error);
                    }
                    return res;
                  }}
                  onSelectCard={setSelectedVariant}
                />
              )}

              {activeTab === 'guide' && (
                <GuideView
                  onNavigateTab={setActiveTab}
                  onOpenRates={() => setRatesOpen(true)}
                  onOpenImageSettings={openNetworkModal}
                  variants={store.variants}
                  portfolio={store.portfolio}
                  folders={store.folders}
                  rates={store.rates}
                  preferredLang={effectivePreferredLang}
                  onSelectCard={setSelectedVariant}
                  onImportToPortfolio={(entries) => {
                    runUndoable(
                      `Added ${entries.length} card entries from HoloArchive Deck`,
                      () => store.bulkAddPortfolio(entries)
                    );
                    setActiveTab('portfolio');
                  }}
                  onImportAsWishlist={(entries, folderId, newFolderName) => {
                    const totalQty = entries.reduce((s, e) => s + e.quantity, 0);
                    runUndoable(
                      `Wishlisted ${totalQty} cards from HoloArchive Deck`,
                      () => {
                        if (folderId === null) {
                          store.upsertWishlistCards(entries, {
                            name: newFolderName || 'HoloArchive Deck',
                            isPile: false,
                          });
                        } else {
                          store.upsertWishlistCards(
                            entries.map((e) => ({
                              ...e,
                              folderId,
                            }))
                          );
                        }
                      }
                    );
                    setActiveTab('portfolio');
                  }}
                  onShowToast={showToast}
                />
              )}

              {activeTab === 'admin' && store.authUser?.role === 'admin' && (
                <AdminDashboardView
                  authUser={store.authUser}
                  accessConfig={store.accessConfig}
                  registeredUsers={store.registeredUsers}
                  guestAccounts={store.guestAccounts}
                  deletedAccounts={store.deletedAccounts}
                  adminInvites={store.adminInvites}
                  firebaseUsage={store.firebaseUsage}
                  loading={store.adminDashboardLoading}
                  onRefresh={store.loadAdminDashboardData}
                  onUpdateAccessConfig={async (maxUsers, registrationOpen) => {
                    await store.updateAccessConfig({ maxUsers, registrationOpen });
                    await store.loadAdminDashboardData();
                  }}
                  onSetUserAdminRole={async (targetUid, makeAdmin) => {
                    const target = store.registeredUsers.find((u) => u.uid === targetUid);
                    if (!target) return { ok: false, error: 'Account not found.' };
                    const ok = await store.setUserAdminRole(target, makeAdmin);
                    return ok ? { ok: true } : { ok: false, error: 'Could not update role.' };
                  }}
                  onCreateAdminByEmail={store.createAdminByEmail}
                  onRevokeAdminInvite={store.revokeAdminInvite}
                  onDeleteAccountWithArchive={store.deleteAccountWithArchive}
                  onRestoreDeletedAccount={store.restoreDeletedAccount}
                  onPurgeDeletedArchive={store.purgeDeletedArchive}
                  onExportAccountData={store.exportAccountData}
                  onExportAllAccountsData={store.exportAllAccountsData}
                  onDeleteDormantAccounts={async () => {
                    const summary = await store.runDormantAccountCleanup();
                    await store.loadAdminDashboardData();
                    return (
                      summary ?? {
                        checkedCount: 0,
                        dormantFound: 0,
                        deletedCount: 0,
                        ranAt: new Date().toISOString(),
                      }
                    );
                  }}
                  dormantSweepRunning={store.dormantSweepLoading}
                  lastDormantSweep={store.dormantSweepSummary}
                />
              )}
            </Suspense>
          </>
        )}
      </main>

      {/* Quiet minimal footer (padded above fixed mobile bottom tab bar) */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 pt-5 pb-20 md:py-5 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-[1440px] flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Hololive Card Game Fanmade Price Index & Portfolio Tracker for Indonesian Market. Not associated to any official channels
          </span>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-3 gap-y-1">
            <span>
              Inspired by{' '}
              <a
                href="https://cardtell.id"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-slate-700 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
              >
                cardtell.id
              </a>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <a
              href="https://qrimpuff.github.io/hocg-deck-convert/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
            >
              Market Data via hocg-deck-convert (Yuyu-tei & TCGplayer)
            </a>
          </div>
        </div>
      </footer>

      {/* Modals & Drawers (lazy-loaded only when opened) */}
      <Suspense fallback={null}>
        {ratesOpen && (
          <RatesPopover
            open={ratesOpen}
            onClose={() => setRatesOpen(false)}
            rates={store.rates}
            onChangeRates={store.setRates}
            onResetRates={store.resetRates}
            preferredLang={store.preferredLang}
            onChangeLang={store.setPreferredLang}
            theme={store.theme}
            onToggleTheme={store.toggleTheme}
            stats={store.stats}
            refreshing={store.refreshing}
            onRefreshMarket={store.refreshMarket}
            authUser={store.authUser}
            accountStatus={store.accountStatus}
            authError={store.authError}
            signingIn={store.signingIn}
            accessConfig={store.accessConfig}
            localUnsyncedCount={store.localUnsyncedCount}
            importingLocal={store.importingLocal}
            onSignIn={requestSignInWithNotice}
            onSignOut={store.signOutUser}
            onImportLocalToCloud={async () => {
              await store.importLocalDataToCloud();
              showToast('Uploaded local cards & posts to your cloud account');
            }}
            collectorHandle={store.collectorHandle}
            onChangeHandle={async (newHandle) => {
              const res = await store.updateCollectorHandle(newHandle);
              if (res.ok) showToast(`Updated handle to ${newHandle.trim()}`);
              return res;
            }}
            lastBackupAt={store.lastBackupAt}
            guestSavedCounts={store.guestSavedCounts}
            onDownloadBackup={() => {
              store.exportBackupJson();
              showToast('Backup downloaded! Next reminder in 24 hours.');
            }}
            onRestoreBackup={(rawText) => {
              const res = store.importBackupJson(rawText);
              if (res.ok && res.summary) {
                showToast(res.summary);
              }
              return res;
            }}
            guestOwnerId={store.guestOwnerId}
            localAccountMeta={store.localAccountMeta}
            onCreateLocalAccount={async (handle, options) => {
              const res = await store.createLocalAccount(handle, options);
              if (res.ok) {
                showToast('Created Local Account — download your account file to keep it portable');
              }
              return res;
            }}
            isBootstrapAdmin={
              Boolean(
                store.authUser &&
                  store.authUser.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()
              )
            }
            deletingOwnAccount={store.deletingOwnAccount}
            onDeleteMyAccountPermanently={async () => {
              const res = await store.deleteMyAccountPermanently();
              if (res.ok) {
                setRatesOpen(false);
                if (activeTab === 'admin') setActiveTab('overview');
                showToast(
                  res.warning || 'Account and all database & local data permanently deleted'
                );
              }
              return res;
            }}
            collectionImageUrls={collectionImageUrls}
            allCatalogImageUrls={allCatalogImageUrls}
            onUpdateForNewCards={handleUpdateForNewCards}
          />
        )}

        {signInNoticeOpen && (
          <SignInNoticeModal
            open={signInNoticeOpen}
            signingIn={store.signingIn}
            onClose={() => setSignInNoticeOpen(false)}
            onConfirmSignIn={handleConfirmSignIn}
          />
        )}

        {selectedVariant && (
          <CardDetailModal
            variant={selectedVariant}
            siblingVariants={siblingVariants}
            folders={store.folders}
            portfolioItems={selectedPortfolioItems}
            wishlistItems={selectedWishlistItems}
            productMap={store.productMap}
            rates={store.rates}
            preferredLang={effectivePreferredLang}
            theme={store.theme}
            onClose={() => setSelectedVariant(null)}
            onSelectVariant={setSelectedVariant}
            onAddToPortfolio={(input) => {
              const folderName = store.folderMap.get(input.folderId)?.name || 'Unfoldered';
              runUndoable(`Saved to ${folderName}`, () => store.addToPortfolio(input));
            }}
            onUpdatePortfolioItem={(id, patch) =>
              runUndoable(
                `Updated portfolio item`,
                () => store.updatePortfolioItem(id, patch),
                `port_upd_${id}`
              )
            }
            onRemovePortfolioItem={(id) =>
              runUndoable(`Removed card from portfolio`, () => store.removePortfolioItem(id))
            }
            onToggleWishlistInFolder={(variantId, edition, folderId) => {
              const folderName = store.folderMap.get(folderId)?.name || 'Unfoldered';
              const exists = store.wishlist.some(
                (w) => w.variantId === variantId && w.folderId === folderId
              );
              runUndoable(
                exists
                  ? `Removed from ${folderName} Wishlist`
                  : `Added to ${folderName} Wishlist`,
                () => store.toggleWishlist(variantId, edition, folderId)
              );
            }}
            onUpdateWishlistItem={(id, patch) =>
              runUndoable(
                `Updated wishlist entry`,
                () => store.updateWishlistItem(id, patch),
                `wish_upd_${id}`
              )
            }
            onRemoveWishlistItem={(id) =>
              runUndoable(`Removed wishlist entry`, () => store.removeWishlistItem(id))
            }
          />
        )}

        {deckImportOpen && (
          <DeckImportModal
            open={deckImportOpen}
            onClose={() => setDeckImportOpen(false)}
            variants={store.variants}
            folders={store.folders}
            rates={store.rates}
            preferredLang={effectivePreferredLang}
            onImportToPortfolio={(entries) => {
              runUndoable(`Imported ${entries.length} card entries into Portfolio`, () =>
                store.bulkAddPortfolio(entries)
              );
              setActiveTab('portfolio');
            }}
            onImportAsWishlist={(entries, folderId, newFolderName) => {
              const totalQty = entries.reduce((s, e) => s + e.quantity, 0);
              runUndoable(`Wishlisted ${totalQty} deck copies into folder`, () => {
                if (folderId === null) {
                  store.upsertWishlistCards(entries, {
                    name: newFolderName || 'Imported Deck',
                    isPile: false,
                  });
                } else {
                  store.upsertWishlistCards(
                    entries.map((e) => ({
                      ...e,
                      folderId,
                    }))
                  );
                }
              });
              setActiveTab('portfolio');
            }}
          />
        )}
      </Suspense>

      {/* Login Local-Data Upload Prompt (Upload to account vs Keep separate as Guest) */}
      <LoginLocalDataModal
        open={store.shouldPromptLocalSync}
        authUser={store.authUser}
        portfolioCount={store.localUnsyncedSummary.portfolio}
        wishlistCount={store.localUnsyncedSummary.wishlist}
        customFolderCount={store.localUnsyncedSummary.customFolders}
        localTradeCount={store.localUnsyncedSummary.trades}
        importing={store.importingLocal}
        onUploadLocalData={async () => {
          await store.importLocalDataToCloud();
          showToast('Uploaded local browser data to your signed-in cloud account');
        }}
        onKeepAsGuest={() => {
          store.declineUploadLocalDataAsGuest();
          showToast('Kept local browser data separate as a Guest profile');
        }}
      />

      {/* Metered / First-Visit Welcome + Data Saver Modal */}
      <NetworkImageModal
        totalCatalogImages={allCatalogImageUrls.length}
        onStartDownloadAll={handleStartDownloadAll}
        onOpenGuide={() => setActiveTab('guide')}
      />

      {/* >=95% Firebase Storage Warning Popup */}
      <StorageWarningModal
        open={effectiveStoragePercent >= 95 && !storageWarningDismissed}
        usedPercent={effectiveStoragePercent}
        usedBytes={effectiveStorageBytes}
        isAdmin={store.authUser?.role === 'admin'}
        onDismiss={() => setStorageWarningDismissed(true)}
        onOpenAdminDashboard={
          store.authUser?.role === 'admin'
            ? () => {
                setStorageWarningDismissed(true);
                setActiveTab('admin');
              }
            : undefined
        }
        onDownloadBackup={() => {
          store.exportBackupJson();
          showToast('Backup downloaded!');
        }}
      />

      {/* Floating Non-Blocking Bulk Image Download Progress */}
      {bulkProgress.active && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-5 left-4 sm:left-5 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-sky-500/40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-3 shadow-xl space-y-2"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              Downloading {bulkProgress.label}
            </span>
            <button
              type="button"
              onClick={cancelBulkDownload}
              className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              aria-label="Cancel image download"
              title="Cancel download"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full bg-sky-500 transition-all duration-150"
              style={{
                width: `${
                  bulkProgress.total > 0
                    ? Math.round((bulkProgress.completed / bulkProgress.total) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>
              {bulkProgress.completed.toLocaleString()} / {bulkProgress.total.toLocaleString()}
            </span>
            <span>
              {bulkProgress.total > 0
                ? `${Math.round((bulkProgress.completed / bulkProgress.total) * 100)}%`
                : '0%'}
            </span>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {/* Compact Non-Blocking Toast with Undo Action Popup Button */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-5 right-4 sm:right-5 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl border border-slate-700/90 bg-slate-900/95 backdrop-blur-md px-4 py-2.5 text-xs font-medium text-white shadow-2xl"
        >
          <span className="truncate">{toast.message}</span>
          {toast.undoSnapshot && (
            <button
              type="button"
              onClick={() => void handleTriggerUndo()}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500 hover:bg-sky-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 transition-colors shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Undo</span>
            </button>
          )}
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
