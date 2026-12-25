import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  ExternalLink,
  HardDriveDownload,
  Heart,
  ImageDown,
  Minus,
  Plus,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import { useImageCache } from '../context/ImageCacheContext';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DEFAULT_FOLDER_ID,
  SOLD_FOLDER_ID,
  STAPLES_FOLDER_ID,
  type CardEdition,
  type CardHistoryResponse,
  type CardVariant,
  type ExchangeRates,
  type PortfolioFolder,
  type PortfolioItem,
  type ProductInfo,
  type WishlistItem,
} from '../types';
import {
  fetchCardHistoryDirectFallback,
  getApiUrl,
  isStaticHost,
} from '../utils/marketFallback';
import {
  computeVariantPrices,
  formatCurrencyAmount,
  formatIdr,
  formatIdrInCurrency,
  formatJpy,
  formatRelativeDate,
  formatUsd,
  getCardImageUrl,
  getVariantUnitCurrencyAmount,
  isSafeExternalUrl,
} from '../utils/pricing';
import { formatFolderPath } from '../utils/folderTree';
import { getCardFoilTier, getFoilTierLabel } from '../utils/foil';
import {
  CardAvailabilityBadges,
  EditionBadge,
  JapanFlagIcon,
  RarityBadge,
  UsUkFlagIcon,
  getVariantAvailability,
  isVariantAvailableInEdition,
} from './CardBadges';
import { CardImage } from './CardImage';
import { NumericInput } from './NumericInput';

interface CardDetailModalProps {
  variant: CardVariant | null;
  siblingVariants: CardVariant[];
  folders: PortfolioFolder[];
  portfolioItems: PortfolioItem[];
  wishlistItems: WishlistItem[];
  productMap: Map<string, ProductInfo>;
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  theme: 'dark' | 'light';
  onClose: () => void;
  onSelectVariant: (variant: CardVariant) => void;
  onAddToPortfolio: (input: {
    variantId: string;
    edition: CardEdition;
    quantity: number;
    buyPriceIdr: number;
    folderId: string;
  }) => void;
  onUpdatePortfolioItem: (
    itemId: string,
    patch: Partial<Omit<PortfolioItem, 'id' | 'variantId'>>
  ) => void;
  onRemovePortfolioItem: (itemId: string) => void;
  onToggleWishlistInFolder: (
    variantId: string,
    edition: CardEdition,
    folderId: string
  ) => void;
  onUpdateWishlistItem: (
    wishlistId: string,
    patch: Partial<Omit<WishlistItem, 'id' | 'variantId'>>
  ) => void;
  onRemoveWishlistItem: (wishlistId: string) => void;
}

type Timeframe = '30D' | '90D' | '180D' | 'ALL';
type ChartCurrency = 'IDR' | 'JPY' | 'USD';

export function CardDetailModal({
  variant,
  siblingVariants,
  folders,
  portfolioItems,
  wishlistItems,
  productMap,
  rates,
  preferredLang,
  theme,
  onClose,
  onSelectVariant,
  onAddToPortfolio,
  onUpdatePortfolioItem,
  onRemovePortfolioItem,
  onToggleWishlistInFolder,
  onUpdateWishlistItem,
  onRemoveWishlistItem,
}: CardDetailModalProps) {
  const { prefs: currencyPrefs, orderedCurrencies, actionEdition } = useCurrency();
  const [artLang, setArtLang] = useState<'jp' | 'en'>(preferredLang);
  const [historyData, setHistoryData] = useState<CardHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [timeframe, setTimeframe] = useState<Timeframe>('ALL');
  const [chartCurrency, setChartCurrency] = useState<ChartCurrency>(
    () => currencyPrefs.primary.toUpperCase() as ChartCurrency
  );

  useEffect(() => {
    setChartCurrency(currencyPrefs.primary.toUpperCase() as ChartCurrency);
  }, [currencyPrefs.primary]);

  const {
    cachedUrls,
    saveImageOffline,
    downloadImageToDevice,
    markSessionLoaded,
  } = useImageCache();

  // Shared defaults for adding to portfolio folders
  const [edition, setEdition] = useState<CardEdition>('JP');
  const [buyPriceIdr, setBuyPriceIdr] = useState(0);
  const [imageActionBusy, setImageActionBusy] = useState<'offline' | 'download' | null>(null);
  const [imageLoadedOverride, setImageLoadedOverride] = useState(false);

  const prices = useMemo(
    () => (variant ? computeVariantPrices(variant, rates) : null),
    [variant, rates]
  );

  // Sync defaults when selected variant changes
  useEffect(() => {
    if (!variant) return;
    const effectiveLang: 'jp' | 'en' =
      actionEdition === 'JP' ? 'jp' : actionEdition === 'EN' ? 'en' : preferredLang;
    setArtLang(effectiveLang);
    const { hasJp, hasEn } = getVariantAvailability(variant);
    let chosenEd: CardEdition = effectiveLang === 'en' ? 'EN' : 'JP';
    if (actionEdition === 'mix') {
      if (chosenEd === 'EN' && !hasEn && hasJp) {
        chosenEd = 'JP';
      } else if (chosenEd === 'JP' && !hasJp && hasEn) {
        chosenEd = 'EN';
      }
    }
    setEdition(chosenEd);
    const p = computeVariantPrices(variant, rates, chosenEd);
    setBuyPriceIdr(p.primaryIdr ?? 0);
    setImageLoadedOverride(false);
  }, [variant, preferredLang, actionEdition, rates]);

  // Fetch real historical prices from hocg-fan-sim-prices via server proxy or direct GitHub Pages CORS fallback
  useEffect(() => {
    if (!variant) return;
    let active = true;
    setHistoryLoading(true);
    setHistoryData(null);

    const staticMode = isStaticHost() && !import.meta.env.VITE_API_BASE_URL;
    const url = getApiUrl(
      `/api/history/${encodeURIComponent(variant.cardNumber)}${
        variant.isCheer ? '?isCheer=1' : ''
      }`
    );

    const loadHistory = async () => {
      try {
        if (!staticMode) {
          const r = await fetch(url);
          const ct = r.headers.get('content-type') || '';
          if (r.ok && ct.includes('application/json')) {
            const json = (await r.json()) as CardHistoryResponse;
            if (active) setHistoryData(json);
            return;
          }
        }
        const fallback = await fetchCardHistoryDirectFallback(
          variant.cardNumber,
          variant.isCheer
        );
        if (active) setHistoryData(fallback);
      } catch {
        const fallback = await fetchCardHistoryDirectFallback(
          variant.cardNumber,
          variant.isCheer
        );
        if (active) setHistoryData(fallback);
      } finally {
        if (active) setHistoryLoading(false);
      }
    };

    loadHistory();

    return () => {
      active = false;
    };
  }, [variant]);

  // Build merged chart timeline for this specific variant's Yuyu-tei & TCGplayer keys
  const chartSeries = useMemo(() => {
    if (!variant || !historyData?.seriesByKey) return [];

    const byDate = new Map<string, { date: string; ts: number; jp?: number; us?: number }>();

    const jpPoints = variant.yuyuteiKeys
      .flatMap((k) => historyData.seriesByKey[k] || [])
      .filter((pt) => typeof pt.jpy === 'number' && pt.jpy > 0);

    const usPoints = variant.tcgplayerKeys
      .flatMap((k) => historyData.seriesByKey[k] || [])
      .filter((pt) => typeof pt.usd === 'number' && pt.usd > 0);

    for (const pt of jpPoints) {
      const existing = byDate.get(pt.date) || { date: pt.date, ts: pt.ts };
      const val = chartCurrency === 'IDR' ? Math.round((pt.jpy ?? 0) * rates.jpRate) : pt.jpy;
      if (chartCurrency !== 'USD') {
        existing.jp = existing.jp !== undefined ? Math.min(existing.jp, val ?? existing.jp) : val;
      }
      byDate.set(pt.date, existing);
    }

    for (const pt of usPoints) {
      const existing = byDate.get(pt.date) || { date: pt.date, ts: pt.ts };
      const val =
        chartCurrency === 'IDR' ? Math.round((pt.usd ?? 0) * rates.usRate) : pt.usd;
      if (chartCurrency !== 'JPY') {
        existing.us = existing.us !== undefined ? Math.min(existing.us, val ?? existing.us) : val;
      }
      byDate.set(pt.date, existing);
    }

    // Append current spot price as latest data point
    const todayStr = new Date().toISOString().slice(0, 10);
    if (variant.priceJpy !== null && chartCurrency !== 'USD') {
      const cur = byDate.get(todayStr) || { date: todayStr, ts: Date.now() };
      cur.jp =
        chartCurrency === 'IDR'
          ? Math.round(variant.priceJpy * rates.jpRate)
          : variant.priceJpy;
      byDate.set(todayStr, cur);
    }
    if (variant.priceUsd !== null && chartCurrency !== 'JPY') {
      const cur = byDate.get(todayStr) || { date: todayStr, ts: Date.now() };
      cur.us =
        chartCurrency === 'IDR'
          ? Math.round(variant.priceUsd * rates.usRate)
          : variant.priceUsd;
      byDate.set(todayStr, cur);
    }

    let sorted = Array.from(byDate.values()).sort((a, b) => a.ts - b.ts);

    if (timeframe !== 'ALL' && sorted.length > 0) {
      const days = timeframe === '30D' ? 30 : timeframe === '90D' ? 90 : 180;
      const cutoff = Date.now() - days * 86_400_000;
      const filtered = sorted.filter((pt) => pt.ts >= cutoff);
      if (filtered.length >= 2) {
        sorted = filtered;
      }
    }

    // Carry forward last known value for smooth dual-line comparison
    let lastJp: number | undefined;
    let lastUs: number | undefined;
    return sorted.map((pt) => {
      if (pt.jp !== undefined) lastJp = pt.jp;
      if (pt.us !== undefined) lastUs = pt.us;
      return {
        date: pt.date,
        jp: chartCurrency === 'USD' ? undefined : lastJp,
        us: chartCurrency === 'JPY' ? undefined : lastUs,
      };
    });
  }, [variant, historyData, rates, chartCurrency, timeframe]);

  const trendSummary = useMemo(() => {
    const jpVals = chartSeries.map((c) => c.jp).filter((v): v is number => v !== undefined);
    const usVals = chartSeries.map((c) => c.us).filter((v): v is number => v !== undefined);
    const activeVals = jpVals.length >= 2 ? jpVals : usVals;
    if (activeVals.length < 2) return null;
    const first = activeVals[0];
    const last = activeVals[activeVals.length - 1];
    if (first <= 0) return null;
    const pct = ((last - first) / first) * 100;
    return { pct, diff: last - first, label: jpVals.length >= 2 ? 'JP Trend' : 'US Trend' };
  }, [chartSeries]);

  if (!variant || !prices) return null;

  const setInfo = productMap.get(variant.setCode);
  const safeYuyuteiUrl = variant.yuyuteiKeys.find(isSafeExternalUrl) || null;
  const safeTcgplayerUrl = variant.tcgplayerKeys.find(isSafeExternalUrl) || null;
  const chartGridColor = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const chartTextColor = theme === 'dark' ? '#94A3B8' : '#64748B';

  const { hasJp, hasEn } = getVariantAvailability(variant);
  const isEditionAvailable = isVariantAvailableInEdition(variant, edition);
  const alternateEdition: CardEdition = edition === 'JP' ? 'EN' : 'JP';
  const hasAlternateEdition = edition === 'JP' ? hasEn : hasJp;

  const excludedOwnedFolderIds = new Set<string>([SOLD_FOLDER_ID, STAPLES_FOLDER_ID]);
  for (const f of folders) {
    if (f.excludeFromValuation) excludedOwnedFolderIds.add(f.id);
  }
  const countedPortfolioItems = portfolioItems.filter(
    (p) => !excludedOwnedFolderIds.has(p.folderId)
  );
  const totalOwnedQty = countedPortfolioItems.reduce((s, p) => s + (p.quantity || 1), 0);
  const ownedFolderCount = new Set(countedPortfolioItems.map((p) => p.folderId)).size;

  const activeImgUrl = getCardImageUrl(variant, artLang);
  const isCurrentImgOffline = Boolean(activeImgUrl && cachedUrls.has(activeImgUrl));

  const handleSaveOffline = async () => {
    if (!activeImgUrl) return;
    setImageActionBusy('offline');
    try {
      await saveImageOffline(activeImgUrl);
      setImageLoadedOverride(true);
    } finally {
      setImageActionBusy(null);
    }
  };

  const handleDownloadFile = async () => {
    if (!activeImgUrl) return;
    setImageActionBusy('download');
    try {
      await downloadImageToDevice(
        activeImgUrl,
        `${variant.cardNumber}_${variant.rarity}_${artLang}`
      );
      setImageLoadedOverride(true);
    } finally {
      setImageActionBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-xs p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${variant.nameEn} Market Valuation Details`}
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[94vh] sm:max-h-[92vh] w-full max-w-5xl flex-col rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
              <span>{variant.cardNumber}</span>
              <RarityBadge rarity={variant.rarity} size="md" variant="solid" />
              <CardAvailabilityBadges variant={variant} size="sm" />
              <span aria-hidden="true">·</span>
              <span>{variant.cardTypeLabel}</span>
              {setInfo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{setInfo.shortNameEn}</span>
                </>
              )}
            </div>
            <h2 className="mt-1 font-display text-xl font-bold text-slate-950 dark:text-white truncate">
              {variant.nameEn}
              {variant.nameJp && variant.nameJp !== variant.nameEn && (
                <span className="ml-2 text-sm font-normal text-slate-500 dark:text-slate-400">
                  {variant.nameJp}
                </span>
              )}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={wishlistItems.length === 0 && !isEditionAvailable}
              title={
                wishlistItems.length === 0 && !isEditionAvailable
                  ? `Not available in ${edition} variant`
                  : undefined
              }
              onClick={() => {
                if (wishlistItems.length === 0 && !isEditionAvailable) return;
                onToggleWishlistInFolder(variant.id, edition, DEFAULT_FOLDER_ID);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                wishlistItems.length > 0
                  ? 'border-rose-500 bg-rose-500/10 text-rose-500 cursor-pointer'
                  : !isEditionAvailable
                    ? 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-50 cursor-not-allowed'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-rose-400 cursor-pointer'
              }`}
            >
              <Heart
                className={`h-3.5 w-3.5 ${wishlistItems.length > 0 ? 'fill-current' : ''}`}
              />
              <span>
                {wishlistItems.length > 0
                  ? `Wishlisted (${wishlistItems.length} folder${wishlistItems.length === 1 ? '' : 's'})`
                  : isEditionAvailable
                    ? 'Wishlist'
                    : `${edition} N/A`}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close card detail"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Artwork + Variant Switcher + Card Info */}
            <div className="lg:col-span-4 space-y-4">
              <div className="foil-interactive overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
                <CardImage
                  variant={variant}
                  preferredLang={artLang}
                  forceLoad={imageLoadedOverride}
                  className="aspect-[5/7] w-full"
                />
              </div>

              {activeImgUrl && (
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      markSessionLoaded(activeImgUrl);
                      setImageLoadedOverride(true);
                    }}
                    className="inline-flex items-center justify-center gap-1 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200 hover:border-sky-500 transition-colors cursor-pointer"
                  >
                    <ImageDown className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                    <span className="truncate">Load</span>
                  </button>
                  <button
                    type="button"
                    disabled={imageActionBusy !== null}
                    onClick={handleSaveOffline}
                    className={`inline-flex items-center justify-center gap-1 min-h-[38px] rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                      isCurrentImgOffline
                        ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-emerald-500'
                    }`}
                  >
                    {isCurrentImgOffline ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <HardDriveDownload className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    )}
                    <span className="truncate">
                      {imageActionBusy === 'offline'
                        ? 'Saving...'
                        : isCurrentImgOffline
                        ? 'Offline ✓'
                        : 'Save Offline'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={imageActionBusy !== null}
                    onClick={handleDownloadFile}
                    className="inline-flex items-center justify-center gap-1 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200 hover:border-sky-500 transition-colors cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                    <span className="truncate">
                      {imageActionBusy === 'download' ? 'Saving...' : 'Download'}
                    </span>
                  </button>
                </div>
              )}

              {(variant.imgJp || variant.imgEn) && (
                <div className="grid grid-cols-2 rounded-lg bg-slate-100 dark:bg-slate-900 p-1 text-xs gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setArtLang('jp');
                      setEdition('JP');
                      const p = computeVariantPrices(variant, rates, 'JP');
                      if (p.jpIdr !== null) setBuyPriceIdr(p.jpIdr);
                    }}
                    className={`rounded-md py-1.5 font-semibold transition-colors cursor-pointer ${
                      artLang === 'jp'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400'
                    }`}
                  >
                    JP Artwork{!variant.imgJp ? ' (N/A)' : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setArtLang('en');
                      setEdition('EN');
                      const p = computeVariantPrices(variant, rates, 'EN');
                      if (p.usIdr !== null) setBuyPriceIdr(p.usIdr);
                    }}
                    className={`rounded-md py-1.5 font-semibold transition-colors cursor-pointer ${
                      artLang === 'en'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
                    }`}
                  >
                    EN Artwork{!variant.imgEn ? ' (N/A)' : ''}
                  </button>
                </div>
              )}

              {/* Sibling rarity variants */}
              {siblingVariants.length > 1 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Other Rarities ({siblingVariants.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {siblingVariants.map((sib) => {
                      const sp = computeVariantPrices(sib, rates);
                      const active = sib.id === variant.id;
                      return (
                        <button
                          key={sib.id}
                          type="button"
                          onClick={() => onSelectVariant(sib)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left font-mono text-xs transition-colors cursor-pointer ${
                            active
                              ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300 font-bold ring-1 ring-sky-500/40'
                              : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                          }`}
                        >
                          <RarityBadge
                            rarity={sib.rarity}
                            size="xs"
                            variant={active ? 'solid' : 'tinted'}
                          />
                          {sp.primaryIdr !== null && (
                            <span className="text-[10px] opacity-85 tabular-nums">
                              {formatCurrencyAmount(
                                getVariantUnitCurrencyAmount(
                                  sp.primaryIdr,
                                  sp,
                                  undefined,
                                  currencyPrefs.primary,
                                  rates
                                ),
                                currencyPrefs.primary,
                                true
                              )}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Compact Specs */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Finish</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {getFoilTierLabel(getCardFoilTier(variant))}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Colors</span>
                  <span className="font-medium capitalize text-slate-900 dark:text-slate-100">
                    {variant.colors.join(', ')}
                  </span>
                </div>
                {variant.life !== null && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Oshi Life</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {variant.life}
                    </span>
                  </div>
                )}
                {variant.hp !== null && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">HP / Bloom</span>
                    <span className="font-mono font-semibold capitalize text-slate-900 dark:text-slate-100">
                      {variant.hp} {variant.bloomLevel ? `· ${variant.bloomLevel}` : ''}
                    </span>
                  </div>
                )}
                {variant.illustrator && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Illustrator</span>
                    <span className="text-right text-slate-900 dark:text-slate-100 truncate">
                      {variant.illustrator}
                    </span>
                  </div>
                )}
                {variant.tags.length > 0 && (
                  <div className="pt-1 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    {variant.tags.join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Dual-Market Pricing, Real Price History Chart, Add to Portfolio, Skills */}
            <div className="lg:col-span-8 space-y-6">
              {/* Live Market Price Comparison (shows only active market in JP/EN mode) */}
              <div className={`grid grid-cols-1 ${actionEdition === 'mix' ? 'sm:grid-cols-2' : ''} gap-4`}>
                {actionEdition !== 'EN' && (
                <div
                  className={`rounded-xl border p-4 flex flex-col justify-between transition-opacity ${
                    artLang === 'jp'
                      ? 'border-rose-500/35 bg-rose-500/[0.04] dark:bg-[#111827]'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/40 opacity-40 grayscale hover:opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300">
                      <EditionBadge edition="JP" size="xs" variant="solid" />
                      <span>Japanese Market (Yuyu-tei)</span>
                    </span>
                    <span className="font-mono">×{rates.jpRate}</span>
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {currencyPrefs.primary === 'idr'
                      ? formatIdr(prices.jpIdr)
                      : currencyPrefs.primary === 'jpy'
                        ? formatJpy(prices.jpJpy)
                        : formatIdrInCurrency(prices.jpIdr, 'usd', rates)}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-600 dark:text-slate-300">
                      {orderedCurrencies
                        .slice(1)
                        .map((c) =>
                          c === 'idr'
                            ? formatIdr(prices.jpIdr)
                            : c === 'jpy'
                              ? formatJpy(prices.jpJpy)
                              : formatIdrInCurrency(prices.jpIdr, 'usd', rates)
                        )
                        .join(' · ')}
                      {variant.jpUpdatedAt && (
                        <span className={orderedCurrencies.length > 1 ? 'ml-2 text-slate-400' : 'text-slate-400'}>
                          {orderedCurrencies.length > 1 ? '· ' : ''}
                          {formatRelativeDate(variant.jpUpdatedAt)}
                        </span>
                      )}
                    </span>
                    {safeYuyuteiUrl && (
                      <a
                        href={safeYuyuteiUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline font-sans font-semibold"
                      >
                        <span>Yuyu-tei</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                )}

                {actionEdition !== 'JP' && (
                <div
                  className={`rounded-xl border p-4 flex flex-col justify-between transition-opacity ${
                    artLang === 'en'
                      ? 'border-blue-500/35 bg-blue-500/[0.04] dark:bg-[#111827]'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/40 opacity-40 grayscale hover:opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700 dark:text-blue-300">
                      <EditionBadge edition="EN" size="xs" variant="solid" />
                      <span>English / US Market (TCGplayer)</span>
                    </span>
                    <span className="font-mono">×{rates.usRate.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {currencyPrefs.primary === 'idr'
                      ? formatIdr(prices.usIdr)
                      : currencyPrefs.primary === 'usd'
                        ? formatUsd(prices.usUsd)
                        : formatIdrInCurrency(prices.usIdr, 'jpy', rates)}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-600 dark:text-slate-300">
                      {orderedCurrencies
                        .slice(1)
                        .map((c) =>
                          c === 'idr'
                            ? formatIdr(prices.usIdr)
                            : c === 'usd'
                              ? formatUsd(prices.usUsd)
                              : formatIdrInCurrency(prices.usIdr, 'jpy', rates)
                        )
                        .join(' · ')}
                      {variant.usUpdatedAt && (
                        <span className={orderedCurrencies.length > 1 ? 'ml-2 text-slate-400' : 'text-slate-400'}>
                          {orderedCurrencies.length > 1 ? '· ' : ''}
                          {formatRelativeDate(variant.usUpdatedAt)}
                        </span>
                      )}
                    </span>
                    {safeTcgplayerUrl && (
                      <a
                        href={safeTcgplayerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline font-sans font-semibold"
                      >
                        <span>TCGplayer</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                )}
              </div>

              {/* Historical Price Chart */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                        Market Price History
                      </h3>
                      {trendSummary && (
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                            trendSummary.pct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {trendSummary.pct >= 0 ? (
                            <TrendingUp className="h-3.5 w-3.5" />
                          ) : (
                            <TrendingDown className="h-3.5 w-3.5" />
                          )}
                          {trendSummary.pct >= 0 ? '+' : ''}
                          {trendSummary.pct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Historical series from hocg-fan-sim-prices converted at active rates
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-[11px]">
                      {(['IDR', 'JPY', 'USD'] as ChartCurrency[]).map((cur) => (
                        <button
                          key={cur}
                          type="button"
                          onClick={() => setChartCurrency(cur)}
                          className={`rounded-md px-2 py-1 font-mono font-semibold cursor-pointer ${
                            chartCurrency === cur
                              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {cur}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-[11px]">
                      {(['30D', '90D', '180D', 'ALL'] as Timeframe[]).map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => setTimeframe(tf)}
                          className={`rounded-md px-2 py-1 font-mono font-semibold cursor-pointer ${
                            timeframe === tf
                              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="h-56 w-full">
                  {historyLoading ? (
                    <div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                      Loading historical price points...
                    </div>
                  ) : chartSeries.length < 2 ? (
                    <div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center px-4">
                      Limited historical snapshots recorded for this variant so far. Current spot prices are shown above.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={chartSeries}
                        margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} vertical={false} />
                        <XAxis
                          dataKey="date"
                          tick={{ fill: chartTextColor, fontSize: 10, fontFamily: 'JetBrains Mono' }}
                          axisLine={false}
                          tickLine={false}
                          minTickGap={24}
                        />
                        <YAxis
                          tickFormatter={(v: number) =>
                            chartCurrency === 'IDR'
                              ? formatIdr(v, true).replace('Rp ', '')
                              : chartCurrency === 'JPY'
                              ? `¥${v}`
                              : `$${v}`
                          }
                          tick={{ fill: chartTextColor, fontSize: 10, fontFamily: 'JetBrains Mono' }}
                          axisLine={false}
                          tickLine={false}
                          width={56}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: theme === 'dark' ? '#0F172A' : '#FFFFFF',
                            borderColor: theme === 'dark' ? '#1E293B' : '#E2E8F0',
                            borderRadius: '8px',
                            fontSize: '12px',
                          }}
                          formatter={(value: unknown, name: unknown) => {
                            const num = Number(value);
                            const formatted =
                              chartCurrency === 'IDR'
                                ? formatIdr(num)
                                : chartCurrency === 'JPY'
                                ? formatJpy(num)
                                : formatUsd(num);
                            return [formatted, String(name)];
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        {chartCurrency !== 'USD' && (
                          <Line
                            type="stepAfter"
                            dataKey="jp"
                            name={`Yuyu-tei JP (${chartCurrency})`}
                            stroke="#0EA5E9"
                            strokeWidth={2}
                            dot={false}
                            connectNulls
                          />
                        )}
                        {chartCurrency !== 'JPY' && (
                          <Line
                            type="monotone"
                            dataKey="us"
                            name={`TCGplayer US (${chartCurrency})`}
                            stroke="#10B981"
                            strokeWidth={2}
                            dot={false}
                            connectNulls
                          />
                        )}
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              {/* Multi-Folder Collection Portfolio & Wishlist Controls */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                      Add to Collection Portfolio
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Manage copies independently across multiple folders — just like Wishlist
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                    {totalOwnedQty > 0
                      ? `${totalOwnedQty}× owned in ${ownedFolderCount} folder${ownedFolderCount === 1 ? '' : 's'}`
                      : 'Not owned yet'}
                  </span>
                </div>

                {/* Shared Defaults for New Folder Additions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <span className="block text-[11px] text-slate-500 mb-1">Edition</span>
                    <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Card edition">
                      <button
                        type="button"
                        aria-pressed={edition === 'JP'}
                        onClick={() => {
                          setEdition('JP');
                          setArtLang('jp');
                          const p = computeVariantPrices(variant, rates, 'JP');
                          if (p.primaryIdr !== null) setBuyPriceIdr(p.primaryIdr);
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          edition === 'JP'
                            ? 'border-rose-600 bg-rose-600 text-white shadow-xs'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-rose-400'
                        } ${!hasJp && edition !== 'JP' ? 'opacity-60' : ''}`}
                      >
                        <JapanFlagIcon className="h-3.5 w-[21px] rounded-[2px] ring-1 ring-black/15" />
                        <span>JP{!hasJp ? ' (N/A)' : ''}</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={edition === 'EN'}
                        onClick={() => {
                          setEdition('EN');
                          setArtLang('en');
                          const p = computeVariantPrices(variant, rates, 'EN');
                          if (p.primaryIdr !== null) setBuyPriceIdr(p.primaryIdr);
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          edition === 'EN'
                            ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                        } ${!hasEn && edition !== 'EN' ? 'opacity-60' : ''}`}
                      >
                        <UsUkFlagIcon className="h-3.5 w-[21px] rounded-[2px] ring-1 ring-black/15" />
                        <span>EN{!hasEn ? ' (N/A)' : ''}</span>
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      Default Buy Price (IDR)
                    </label>
                    <NumericInput
                      min={0}
                      max={10000000000}
                      step={1000}
                      value={buyPriceIdr}
                      onChange={(val) => {
                        if (val !== null) setBuyPriceIdr(val);
                      }}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                {!isEditionAvailable && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <span>
                        Not available in <strong>{edition}</strong> variant — cannot add to portfolio or wishlist.
                      </span>
                    </div>
                    {hasAlternateEdition && (
                      <button
                        type="button"
                        onClick={() => {
                          setEdition(alternateEdition);
                          setArtLang(alternateEdition === 'EN' ? 'en' : 'jp');
                          const p = computeVariantPrices(variant, rates, alternateEdition);
                          if (p.primaryIdr !== null) setBuyPriceIdr(p.primaryIdr);
                        }}
                        className="rounded-md bg-amber-500 hover:bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-slate-950 transition-colors cursor-pointer shrink-0"
                      >
                        Switch to {alternateEdition}
                      </button>
                    )}
                  </div>
                )}

                {/* Per-Folder Independent Portfolio Controls */}
                <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Portfolio by Folder ({edition})
                    </span>
                    {totalOwnedQty > 0 && (
                      <span className="font-mono text-slate-500 tabular-nums">
                        {totalOwnedQty}× total
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {folders.map((f) => {
                      const folderEntries = portfolioItems.filter((p) => p.folderId === f.id);
                      const entry = folderEntries.find((p) => p.edition === edition);
                      const otherQty = folderEntries
                        .filter((p) => p.id !== entry?.id)
                        .reduce((s, p) => s + (p.quantity || 1), 0);
                      const isUnfoldered = f.id === DEFAULT_FOLDER_ID;
                      const isSold = f.id === SOLD_FOLDER_ID;
                      const isStaples = f.id === STAPLES_FOLDER_ID;
                      const isProxy = Boolean(f.excludeFromValuation && !isSold && !isStaples);

                      return (
                        <div
                          key={f.id}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                            entry
                              ? isProxy || isSold || isStaples
                                ? 'border-violet-500/50 bg-violet-500/5 dark:bg-violet-500/10'
                                : 'border-emerald-500/50 bg-emerald-500/5 dark:bg-emerald-500/10'
                              : isUnfoldered
                                ? 'border-amber-400/60 dark:border-amber-500/40 border-l-4 border-l-amber-500 bg-amber-50/70 dark:bg-amber-500/10'
                                : isProxy || isSold || isStaples
                                  ? 'border-violet-400/50 dark:border-violet-500/40 border-l-4 border-l-violet-500 bg-violet-50/40 dark:bg-violet-500/5'
                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`font-semibold truncate ${
                                  isUnfoldered
                                    ? 'text-amber-900 dark:text-amber-200'
                                    : isSold || isStaples
                                      ? 'text-violet-900 dark:text-violet-200'
                                      : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {formatFolderPath(folders, f.id)}
                              </span>
                              {isUnfoldered && (
                                <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300 shrink-0">
                                  Default
                                </span>
                              )}
                              {isSold && (
                                <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300 shrink-0">
                                  Sold
                                </span>
                              )}
                              {isStaples && (
                                <span className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300 shrink-0">
                                  Staples
                                </span>
                              )}
                              {isProxy && (
                                <span
                                  title="Proxy folder: not counted as owned or priced"
                                  className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300 shrink-0"
                                >
                                  Proxy
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 truncate">
                              {f.isPile ? 'Pile' : 'Deck'}
                              {entry ? ` · ${entry.edition}` : ''}
                              {otherQty > 0 ? ` (+${otherQty} other)` : ''}
                            </div>
                          </div>

                          {entry ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`Decrease owned copies in ${f.name}`}
                                onClick={() => {
                                  const next = (entry.quantity || 1) - 1;
                                  if (next <= 0) {
                                    onRemovePortfolioItem(entry.id);
                                  } else {
                                    onUpdatePortfolioItem(entry.id, { quantity: next });
                                  }
                                }}
                                className="flex h-6 w-6 items-center justify-center rounded border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                max={999}
                                aria-label={`Owned copies in ${f.name}`}
                                value={entry.quantity || 1}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  if (raw === '') return;
                                  const parsed = Math.max(0, Math.min(999, Math.floor(Number(raw))));
                                  if (!Number.isFinite(parsed)) return;
                                  if (parsed <= 0) {
                                    onRemovePortfolioItem(entry.id);
                                  } else {
                                    onUpdatePortfolioItem(entry.id, { quantity: parsed });
                                  }
                                }}
                                className="w-8 bg-transparent text-center font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                aria-label={`Increase owned copies in ${f.name}`}
                                onClick={() =>
                                  onUpdatePortfolioItem(entry.id, {
                                    quantity: Math.min(999, (entry.quantity || 1) + 1),
                                  })
                                }
                                className="flex h-6 w-6 items-center justify-center rounded border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove from ${f.name} portfolio`}
                                onClick={() => onRemovePortfolioItem(entry.id)}
                                className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-rose-500 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            (() => {
                              const canAdd = isEditionAvailable || hasAlternateEdition;
                              const effectiveEdition = isEditionAvailable ? edition : alternateEdition;
                              return (
                                <button
                                  type="button"
                                  disabled={!canAdd}
                                  title={
                                    !canAdd
                                      ? `Not available in JP or EN variant`
                                      : !isEditionAvailable
                                        ? `Card is only released in ${alternateEdition}. Click to add as ${alternateEdition}`
                                        : undefined
                                  }
                                  onClick={() => {
                                    if (!canAdd) return;
                                    onAddToPortfolio({
                                      variantId: variant.id,
                                      edition: effectiveEdition,
                                      quantity: 1,
                                      buyPriceIdr: Math.max(0, buyPriceIdr),
                                      folderId: f.id,
                                    });
                                  }}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors shrink-0 ${
                                    canAdd
                                      ? 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer'
                                      : 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-45 cursor-not-allowed'
                                  }`}
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>{isEditionAvailable ? 'Add' : `Add (${alternateEdition})`}</span>
                                </button>
                              );
                            })()
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Per-Folder Independent Wishlist Controls */}
                <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      Wishlist by Folder (independent copy count per folder)
                    </span>
                    {wishlistItems.length > 0 && (
                      <span className="font-mono text-slate-500 tabular-nums">
                        {wishlistItems.reduce((s, w) => s + (w.quantity || 1), 0)}× total
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {folders.map((f) => {
                      const entry =
                        wishlistItems.find((w) => w.folderId === f.id && w.edition === edition) ??
                        wishlistItems.find((w) => w.folderId === f.id);
                      const isUnfoldered = f.id === DEFAULT_FOLDER_ID;
                      const isSold = f.id === SOLD_FOLDER_ID;
                      const isStaples = f.id === STAPLES_FOLDER_ID;
                      const isProxy = Boolean(f.excludeFromValuation && !isSold && !isStaples);
                      return (
                        <div
                          key={f.id}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                            entry
                              ? 'border-rose-500/50 bg-rose-500/5 dark:bg-rose-500/10'
                              : isUnfoldered
                                ? 'border-amber-400/60 dark:border-amber-500/40 border-l-4 border-l-amber-500 bg-amber-50/70 dark:bg-amber-500/10'
                                : isProxy || isSold || isStaples
                                  ? 'border-violet-400/50 dark:border-violet-500/40 border-l-4 border-l-violet-500 bg-violet-50/40 dark:bg-violet-500/5'
                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`font-semibold truncate ${
                                  isUnfoldered
                                    ? 'text-amber-900 dark:text-amber-200'
                                    : isSold || isStaples || isProxy
                                      ? 'text-violet-900 dark:text-violet-200'
                                      : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {f.name}
                              </span>
                              {isUnfoldered && (
                                <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300 shrink-0">
                                  Default
                                </span>
                              )}
                              {isSold && (
                                <span className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300 shrink-0">
                                  Sold
                                </span>
                              )}
                              {isStaples && (
                                <span className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300 shrink-0">
                                  Staples
                                </span>
                              )}
                              {isProxy && (
                                <span
                                  title="Proxy folder: not counted as owned or priced"
                                  className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300 shrink-0"
                                >
                                  Proxy
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {f.isPile ? 'Pile' : 'Deck'}
                              {entry ? ` · ${entry.edition}` : ''}
                            </div>
                          </div>

                          {entry ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`Decrease wishlist copies in ${f.name}`}
                                onClick={() =>
                                  onUpdateWishlistItem(entry.id, {
                                    quantity: (entry.quantity || 1) - 1,
                                  })
                                }
                                className="flex h-6 w-6 items-center justify-center rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-7 text-center font-mono text-xs font-bold tabular-nums text-rose-600 dark:text-rose-400">
                                {entry.quantity || 1}×
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase wishlist copies in ${f.name}`}
                                onClick={() =>
                                  onUpdateWishlistItem(entry.id, {
                                    quantity: Math.min(50, (entry.quantity || 1) + 1),
                                  })
                                }
                                className="flex h-6 w-6 items-center justify-center rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove from ${f.name} wishlist`}
                                onClick={() => onRemoveWishlistItem(entry.id)}
                                className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-rose-500 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            (() => {
                              const canWish = isEditionAvailable || hasAlternateEdition;
                              const effectiveEdition = isEditionAvailable ? edition : alternateEdition;
                              return (
                                <button
                                  type="button"
                                  disabled={!canWish}
                                  title={
                                    !canWish
                                      ? `Not available in JP or EN variant`
                                      : !isEditionAvailable
                                        ? `Card is only released in ${alternateEdition}. Click to wishlist as ${alternateEdition}`
                                        : undefined
                                  }
                                  onClick={() => {
                                    if (!canWish) return;
                                    onToggleWishlistInFolder(variant.id, effectiveEdition, f.id);
                                  }}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors shrink-0 ${
                                    canWish
                                      ? 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-rose-400 hover:text-rose-500 cursor-pointer'
                                      : 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-45 cursor-not-allowed'
                                  }`}
                                >
                                  <Heart className="h-3 w-3" />
                                  <span>{isEditionAvailable ? '+ Add' : `+ Add (${alternateEdition})`}</span>
                                </button>
                              );
                            })()
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Card Skills & Text */}
              {variant.skills.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                    Card Skills & Text
                  </h3>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                    {variant.skills.map((skill, idx) => (
                      <div key={idx} className="p-3.5 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-950 dark:text-white">
                            {skill.name}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {skill.kind}
                            {skill.cost ? ` · ${skill.cost}` : ''}
                          </span>
                        </div>
                        {skill.text && (
                          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {skill.text}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
