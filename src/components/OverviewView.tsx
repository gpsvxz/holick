import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  SOLD_FOLDER_ID,
  STAPLES_FOLDER_ID,
  type ActiveTab,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type MarketStats,
  type PortfolioFolder,
  type PortfolioItem,
  type ProductInfo,
} from '../types';
import {
  exportSnapshotsCsv,
  loadPortfolioSnapshots,
  recordManualSnapshot,
  upsertTodaySnapshot,
  type PortfolioSnapshotPoint,
} from '../utils/portfolioSnapshots';
import { useCurrency } from '../context/CurrencyContext';
import {
  computeVariantPrices,
  formatCurrencyAmount,
  formatIdr,
  formatIdrInCurrency,
  formatIdrWithPrefs,
  formatJpy,
  formatUsd,
  getVariantUnitCurrencyAmount,
  type CurrencyDisplayPrefs,
} from '../utils/pricing';
import { EditionBadge, RarityBadge } from './CardBadges';
import { CardImage } from './CardImage';
import { CurrencySelector } from './CurrencySelector';

interface OverviewViewProps {
  variants: CardVariant[];
  products: ProductInfo[];
  stats: MarketStats | null;
  variantMap: Map<string, CardVariant>;
  portfolio: PortfolioItem[];
  folders?: PortfolioFolder[];
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  theme: 'dark' | 'light';
  onSelectCard: (variant: CardVariant) => void;
  onQuickAdd: (variant: CardVariant, edition: CardEdition) => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenSetInMarket: (setCode: string) => void;
  onOpenRates: () => void;
  onOpenDeckImport: () => void;
  onQuickSearch: (query: string) => void;
}

interface SnapshotChartRow extends PortfolioSnapshotPoint {
  shortDate: string;
  pnlIdr: number;
}

function SnapshotTooltip({
  active,
  payload,
  currencyPrefs,
  rates,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SnapshotChartRow }>;
  currencyPrefs: CurrencyDisplayPrefs;
  rates: ExchangeRates;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 shadow-lg text-xs">
      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
        {row.dateKey}
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-sky-600 dark:text-sky-400">Market Value</span>
          <span className="font-semibold text-slate-950 dark:text-white">
            {formatIdrInCurrency(row.marketValueIdr, currencyPrefs.primary, rates)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Cost Basis</span>
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {formatIdrInCurrency(row.costBasisIdr, currencyPrefs.primary, rates)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-1">
          <span className="text-slate-500 dark:text-slate-400">Unrealized P&amp;L</span>
          <span
            className={`font-semibold ${
              row.pnlIdr > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : row.pnlIdr < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {row.pnlIdr > 0 ? '+' : ''}
            {formatIdrInCurrency(row.pnlIdr, currencyPrefs.primary, rates)}
          </span>
        </div>
        <div className="text-[11px] text-slate-400 dark:text-slate-500 pt-0.5">
          {row.totalCopies} copies · {row.uniqueCount} unique
        </div>
      </div>
    </div>
  );
}

export function OverviewView({
  variants,
  stats,
  variantMap,
  portfolio,
  folders = [],
  rates,
  theme,
  onSelectCard,
  onQuickAdd,
  onNavigateTab,
  onOpenRates,
  onOpenDeckImport,
  onQuickSearch,
}: OverviewViewProps) {
  const { prefs: currencyPrefs, orderedCurrencies, actionEdition } = useCurrency();
  // Real-time active portfolio valuation metrics (excludes Sold, Support Staples, and excluded folders)
  const portfolioSummary = useMemo(() => {
    let totalValueIdr = 0;
    let totalCostIdr = 0;
    let totalCopies = 0;
    let uniqueCount = 0;
    let jpSubtotalIdr = 0;
    let usSubtotalIdr = 0;

    const excludedIds = new Set<string>([SOLD_FOLDER_ID, STAPLES_FOLDER_ID]);
    for (const f of folders) {
      if (f.excludeFromValuation) {
        excludedIds.add(f.id);
      }
    }

    for (const item of portfolio) {
      if (excludedIds.has(item.folderId)) continue;
      if (actionEdition !== 'mix' && item.edition !== actionEdition) continue;
      const variant = variantMap.get(item.variantId);
      if (!variant) continue;
      const p = computeVariantPrices(variant, rates, item.edition);
      const unitIdr = p.primaryIdr ?? 0;
      const lineVal = unitIdr * item.quantity;
      totalValueIdr += lineVal;
      totalCostIdr += item.buyPriceIdr * item.quantity;
      totalCopies += item.quantity;
      uniqueCount += 1;
      if (item.edition === 'JP') {
        jpSubtotalIdr += lineVal;
      } else {
        usSubtotalIdr += lineVal;
      }
    }

    const pnlIdr = totalValueIdr - totalCostIdr;
    const pnlPct = totalCostIdr > 0 ? (pnlIdr / totalCostIdr) * 100 : 0;

    return {
      totalValueIdr,
      totalCostIdr,
      totalCopies,
      uniqueCount,
      pnlIdr,
      pnlPct,
      jpSubtotalIdr,
      usSubtotalIdr,
    };
  }, [portfolio, folders, variantMap, rates, actionEdition]);

  const [snapshots, setSnapshots] = useState<PortfolioSnapshotPoint[]>(() =>
    loadPortfolioSnapshots()
  );
  const [snapshotJustSaved, setSnapshotJustSaved] = useState(false);

  useEffect(() => {
    if (portfolioSummary.totalCopies <= 0 && portfolioSummary.totalValueIdr <= 0) {
      return;
    }
    const next = upsertTodaySnapshot({
      marketValueIdr: portfolioSummary.totalValueIdr,
      costBasisIdr: portfolioSummary.totalCostIdr,
      totalCopies: portfolioSummary.totalCopies,
      uniqueCount: portfolioSummary.uniqueCount,
    });
    setSnapshots(next);
  }, [
    portfolioSummary.totalValueIdr,
    portfolioSummary.totalCostIdr,
    portfolioSummary.totalCopies,
    portfolioSummary.uniqueCount,
  ]);

  useEffect(() => {
    if (!snapshotJustSaved) return;
    const timer = window.setTimeout(() => setSnapshotJustSaved(false), 2400);
    return () => window.clearTimeout(timer);
  }, [snapshotJustSaved]);

  const chartData = useMemo<SnapshotChartRow[]>(() => {
    return snapshots.map((point) => ({
      ...point,
      shortDate: point.dateKey.length >= 10 ? point.dateKey.slice(5) : point.dateKey,
      pnlIdr: point.marketValueIdr - point.costBasisIdr,
    }));
  }, [snapshots]);

  const handleSaveSnapshot = () => {
    const next = recordManualSnapshot({
      marketValueIdr: portfolioSummary.totalValueIdr,
      costBasisIdr: portfolioSummary.totalCostIdr,
      totalCopies: portfolioSummary.totalCopies,
      uniqueCount: portfolioSummary.uniqueCount,
    });
    setSnapshots(next);
    setSnapshotJustSaved(true);
  };

  // Top Valued JP Cards (Yuyu-tei)
  const topJpCards = useMemo(() => {
    return variants
      .filter((v) => v.priceJpy !== null && v.priceJpy > 0)
      .map((v) => ({
        variant: v,
        prices: computeVariantPrices(v, rates, 'JP'),
      }))
      .sort((a, b) => (b.prices.jpIdr ?? 0) - (a.prices.jpIdr ?? 0))
      .slice(0, 10);
  }, [variants, rates]);

  // Top Valued EN Cards (TCGplayer)
  const topEnCards = useMemo(() => {
    return variants
      .filter((v) => v.priceUsd !== null && v.priceUsd > 0)
      .map((v) => ({
        variant: v,
        prices: computeVariantPrices(v, rates, 'EN'),
      }))
      .sort((a, b) => (b.prices.usIdr ?? 0) - (a.prices.usIdr ?? 0))
      .slice(0, 10);
  }, [variants, rates]);

  // Highest single market card overall for the KPI tile
  const topCard = useMemo(() => {
    const jpTop = actionEdition === 'EN' ? undefined : topJpCards[0];
    const enTop = actionEdition === 'JP' ? undefined : topEnCards[0];
    if (!jpTop && !enTop) return null;
    if (!jpTop) return { variant: enTop!.variant, idr: enTop!.prices.usIdr ?? 0 };
    if (!enTop) return { variant: jpTop.variant, idr: jpTop.prices.jpIdr ?? 0 };
    return (jpTop.prices.jpIdr ?? 0) >= (enTop.prices.usIdr ?? 0)
      ? { variant: jpTop.variant, idr: jpTop.prices.jpIdr ?? 0 }
      : { variant: enTop.variant, idr: enTop.prices.usIdr ?? 0 };
  }, [topJpCards, topEnCards, actionEdition]);

  return (
    <div className="space-y-8">
      {/* Workspace Header & Quick Search Bar */}
      <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between border-b border-slate-200 dark:border-slate-800 pb-6">
        <div className="space-y-1.5 max-w-2xl">
          <h1
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white"
            style={{ textWrap: 'balance' }}
          >
            Hololive OCG Market & Collection Terminal
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Live Yuyu-tei JP & TCGplayer US prices converted to IDR at your custom rates
            <span className="mx-1.5 text-slate-400 dark:text-slate-600">·</span>
            <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
              ¥1 = Rp {rates.jpRate} / $1 = Rp {rates.usRate.toLocaleString('id-ID')}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <CurrencySelector variant="inline" align="right" />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.elements.namedItem('q') as HTMLInputElement;
              onQuickSearch(input.value);
            }}
            className="relative w-full sm:w-64"
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              name="q"
              type="text"
              placeholder="Search Oshi, set, hBP01..."
              aria-label="Quick card search"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </form>
          <button
            type="button"
            onClick={onOpenDeckImport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Deck Pricer</span>
          </button>
          <button
            type="button"
            onClick={onOpenRates}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Edit Rates</span>
          </button>
        </div>
      </section>

      {/* 4-Column Full-Width KPI Valuation Strip */}
      <section
        aria-label="Key Valuation Metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        {(() => {
          const valFmt = formatIdrWithPrefs(portfolioSummary.totalValueIdr, currencyPrefs, rates);
          const pnlFmt = formatIdrWithPrefs(portfolioSummary.pnlIdr, currencyPrefs, rates, {
            signed: true,
          });
          const topCardFmt = topCard
            ? formatIdrWithPrefs(topCard.idr, currencyPrefs, rates)
            : null;
          return (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>My Portfolio Value</span>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('portfolio')}
                    className="text-sky-600 dark:text-sky-400 hover:underline font-medium cursor-pointer"
                  >
                    Open
                  </button>
                </div>
                <div className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {valFmt.primaryText}
                </div>
                <div className="mt-1.5 space-y-0.5">
                  {valFmt.secondaryTexts.length > 0 && (
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {valFmt.secondaryTexts.map((s) => s.text).join(' · ')}
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{portfolioSummary.totalCopies} copies</span>
                    <span aria-hidden="true">·</span>
                    <span>{portfolioSummary.uniqueCount} unique</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Unrealized P&amp;L ({currencyPrefs.primary.toUpperCase()})
                </div>
                <div
                  className={`mt-3 font-mono text-2xl font-bold tabular-nums ${
                    portfolioSummary.pnlIdr > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : portfolioSummary.pnlIdr < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-950 dark:text-white'
                  }`}
                >
                  {pnlFmt.primaryText}
                </div>
                <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {portfolioSummary.totalCostIdr > 0
                    ? `${portfolioSummary.pnlPct >= 0 ? '+' : ''}${portfolioSummary.pnlPct.toFixed(1)}% vs ${formatIdrInCurrency(portfolioSummary.totalCostIdr, currencyPrefs.primary, rates, true)} cost`
                    : 'Add cards with buy cost to track P&L'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Highest Market Card
                </div>
                <div className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                  {topCardFmt ? topCardFmt.primaryText : '—'}
                </div>
                <div className="mt-1.5 space-y-0.5">
                  {topCardFmt && topCardFmt.secondaryTexts.length > 0 && (
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {topCardFmt.secondaryTexts.map((s) => s.text).join(' · ')}
                    </div>
                  )}
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {topCard ? (
                      <button
                        type="button"
                        onClick={() => onSelectCard(topCard.variant)}
                        className="hover:text-sky-600 dark:hover:text-sky-400 transition-colors cursor-pointer truncate max-w-full text-left"
                      >
                        {topCard.variant.nameEn} · {topCard.variant.cardNumber} ({topCard.variant.rarity})
                      </button>
                    ) : (
                      'Loading live market...'
                    )}
                  </div>
                </div>
              </div>
            </>
          );
        })()}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {actionEdition === 'JP'
              ? 'JP Market Coverage'
              : actionEdition === 'EN'
                ? 'EN Market Coverage'
                : 'Live Market Index Coverage'}
          </div>
          <div className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
            {stats
              ? (actionEdition === 'JP'
                  ? stats.pricedJp
                  : actionEdition === 'EN'
                    ? stats.pricedUs
                    : stats.totalVariants
                ).toLocaleString()
              : '—'}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {actionEdition !== 'EN' && (
              <span>{stats ? `${stats.pricedJp.toLocaleString()} JP` : '—'}</span>
            )}
            {actionEdition === 'mix' && <span aria-hidden="true">·</span>}
            {actionEdition !== 'JP' && (
              <span>{stats ? `${stats.pricedUs.toLocaleString()} EN` : '—'}</span>
            )}
          </div>
        </div>
      </section>

      {/* Portfolio Value vs. Cost Basis Snapshot History */}
      <section
        aria-label="Portfolio Value History"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                Portfolio Value vs. Cost Basis History
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono tabular-nums">
                {snapshots.length} daily snapshot{snapshots.length === 1 ? '' : 's'}
              </span>
              <span className="mx-1.5 text-slate-400 dark:text-slate-600">·</span>
              <span>Excludes Sold, Support Staples &amp; Proxy folders</span>
              {snapshots.length === 1 && (
                <>
                  <span className="mx-1.5 text-slate-400 dark:text-slate-600">·</span>
                  <span>Multi-day curve builds automatically as prices and cards update</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 mr-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sky-500" aria-hidden="true" />
                <span>Market</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-slate-400 dark:bg-slate-500" aria-hidden="true" />
                <span>Cost Basis</span>
              </span>
            </div>

            <button
              type="button"
              onClick={handleSaveSnapshot}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {snapshotJustSaved ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <Camera className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Save Snapshot</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={snapshots.length === 0}
              onClick={() => exportSnapshotsCsv(snapshots)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export History CSV</span>
            </button>
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
            No valuation snapshots recorded yet. Add cards to your portfolio or click{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">Save Snapshot</span>{' '}
            to start tracking market value against cost basis.
          </div>
        ) : (
          <div className="mt-4 h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="overviewMarketFill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="5%"
                      stopColor={theme === 'dark' ? '#38BDF8' : '#0284C7'}
                      stopOpacity={0.28}
                    />
                    <stop
                      offset="95%"
                      stopColor={theme === 'dark' ? '#38BDF8' : '#0284C7'}
                      stopOpacity={0.02}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={theme === 'dark' ? '#1E293B' : '#E2E8F0'}
                  vertical={false}
                />
                <XAxis
                  dataKey="shortDate"
                  stroke={theme === 'dark' ? '#94A3B8' : '#64748B'}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke={theme === 'dark' ? '#94A3B8' : '#64748B'}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  width={76}
                  tickFormatter={(val: number) =>
                    formatIdrInCurrency(val, currencyPrefs.primary, rates, true)
                  }
                />
                <Tooltip content={<SnapshotTooltip currencyPrefs={currencyPrefs} rates={rates} />} />
                <Area
                  type="monotone"
                  dataKey="costBasisIdr"
                  name="Cost Basis"
                  stroke={theme === 'dark' ? '#94A3B8' : '#64748B'}
                  strokeWidth={1.75}
                  strokeDasharray="5 4"
                  fill="none"
                  dot={{ r: chartData.length === 1 ? 4 : 2 }}
                  activeDot={{ r: 5 }}
                />
                <Area
                  type="monotone"
                  dataKey="marketValueIdr"
                  name="Market Value"
                  stroke={theme === 'dark' ? '#38BDF8' : '#0284C7'}
                  strokeWidth={2.25}
                  fill="url(#overviewMarketFill)"
                  dot={{ r: chartData.length === 1 ? 4 : 2.5 }}
                  activeDot={{ r: 5.5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Top Valued Hololive OCG Cards — Separated JP & EN Leaderboards */}
      <section className={`grid grid-cols-1 ${actionEdition === 'mix' ? 'lg:grid-cols-2' : ''} gap-6 items-stretch`}>
        {/* Top Valued JP Cards */}
        {actionEdition !== 'EN' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Top Valued Hololive OCG Cards (JP)
                </h2>
                <EditionBadge edition="JP" size="xs" variant="solid" label="JP · Yuyu-tei" />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Ranked by live JP Yuyu-tei market price (¥1 = Rp {rates.jpRate})
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('market')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Full Market</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-5 pr-2 w-8">#</th>
                  <th className="py-2.5 px-2">Card</th>
                  {(currencyPrefs.visible.jpy || !currencyPrefs.visible.idr) && (
                    <th className="py-2.5 px-2 text-right">
                      {currencyPrefs.visible.jpy ? 'JP (¥)' : 'USD ($)'}
                    </th>
                  )}
                  {currencyPrefs.visible.idr && (
                    <th className="py-2.5 px-2 text-right">IDR Value</th>
                  )}
                  <th className="py-2.5 pl-2 pr-5 text-right w-12">Add</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                {topJpCards.map(({ variant, prices }, idx) => (
                  <tr
                    key={`jp-${variant.id}`}
                    onClick={() => onSelectCard(variant)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 pl-5 pr-2 font-mono text-xs tabular-nums text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <CardImage
                          variant={variant}
                          preferredLang="jp"
                          compact
                          className="h-11 w-8 rounded-xs shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-950 dark:text-slate-100 truncate max-w-[160px] sm:max-w-[210px]">
                            {variant.nameEn}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono">
                            <span>{variant.cardNumber}</span>
                            <RarityBadge rarity={variant.rarity} size="xs" />
                            <span>{variant.setCode}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    {(currencyPrefs.visible.jpy || !currencyPrefs.visible.idr) && (
                      <td className="py-2.5 px-2 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {currencyPrefs.visible.jpy
                          ? formatJpy(prices.jpJpy)
                          : formatCurrencyAmount(
                              getVariantUnitCurrencyAmount(
                                prices.jpIdr ?? 0,
                                prices,
                                'JP',
                                currencyPrefs.primary,
                                rates
                              ),
                              currencyPrefs.primary
                            )}
                      </td>
                    )}
                    {currencyPrefs.visible.idr && (
                      <td className="py-2.5 px-2 text-right font-mono text-xs font-semibold tabular-nums text-slate-950 dark:text-white whitespace-nowrap">
                        {formatIdr(prices.jpIdr)}
                      </td>
                    )}
                    <td className="py-2.5 pl-2 pr-5 text-right">
                      <button
                        type="button"
                        aria-label={`Add ${variant.nameEn} to portfolio`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickAdd(variant, 'JP');
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        )}

        {/* Top Valued EN Cards */}
        {actionEdition !== 'JP' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  Top Valued Hololive OCG Cards (EN)
                </h2>
                <EditionBadge edition="EN" size="xs" variant="solid" label="EN · TCGplayer" />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Ranked by live EN TCGplayer market price ($1 = Rp {rates.usRate.toLocaleString('id-ID')})
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('market')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Full Market</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            {topEnCards.length === 0 ? (
              <div className="py-16 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No EN TCGplayer prices available yet.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-5 pr-2 w-8">#</th>
                    <th className="py-2.5 px-2">Card</th>
                    {(currencyPrefs.visible.usd || !currencyPrefs.visible.idr) && (
                      <th className="py-2.5 px-2 text-right">
                        {currencyPrefs.visible.usd ? 'EN ($)' : 'JP (¥)'}
                      </th>
                    )}
                    {currencyPrefs.visible.idr && (
                      <th className="py-2.5 px-2 text-right">IDR Value</th>
                    )}
                    <th className="py-2.5 pl-2 pr-5 text-right w-12">Add</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
                  {topEnCards.map(({ variant, prices }, idx) => (
                    <tr
                      key={`en-${variant.id}`}
                      onClick={() => onSelectCard(variant)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 pl-5 pr-2 font-mono text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <CardImage
                            variant={variant}
                            preferredLang="en"
                            compact
                            className="h-11 w-8 rounded-xs shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-950 dark:text-slate-100 truncate max-w-[160px] sm:max-w-[210px]">
                              {variant.nameEn}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono">
                              <span>{variant.cardNumber}</span>
                              <RarityBadge rarity={variant.rarity} size="xs" />
                              <span>{variant.setCode}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      {(currencyPrefs.visible.usd || !currencyPrefs.visible.idr) && (
                        <td className="py-2.5 px-2 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {currencyPrefs.visible.usd
                            ? formatUsd(prices.usUsd)
                            : formatCurrencyAmount(
                                getVariantUnitCurrencyAmount(
                                  prices.usIdr ?? 0,
                                  prices,
                                  'EN',
                                  currencyPrefs.primary,
                                  rates
                                ),
                                currencyPrefs.primary
                              )}
                        </td>
                      )}
                      {currencyPrefs.visible.idr && (
                        <td className="py-2.5 px-2 text-right font-mono text-xs font-semibold tabular-nums text-slate-950 dark:text-white whitespace-nowrap">
                          {formatIdr(prices.usIdr)}
                        </td>
                      )}
                      <td className="py-2.5 pl-2 pr-5 text-right">
                        <button
                          type="button"
                          aria-label={`Add ${variant.nameEn} to portfolio`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickAdd(variant, 'EN');
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 transition-colors cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
        )}
      </section>
    </div>
  );
}
