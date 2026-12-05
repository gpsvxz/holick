import { useMemo } from 'react';
import {
  ArrowRight,
  FileSpreadsheet,
  Plus,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  SOLD_FOLDER_ID,
  type ActiveTab,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type MarketStats,
  type PortfolioItem,
  type ProductInfo,
} from '../types';
import {
  computeVariantPrices,
  formatIdr,
  formatJpy,
  formatUsd,
} from '../utils/pricing';
import { EditionBadge, RarityBadge } from './CardBadges';
import { CardImage } from './CardImage';

interface OverviewViewProps {
  variants: CardVariant[];
  products: ProductInfo[];
  stats: MarketStats | null;
  variantMap: Map<string, CardVariant>;
  portfolio: PortfolioItem[];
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

export function OverviewView({
  variants,
  stats,
  variantMap,
  portfolio,
  rates,
  onSelectCard,
  onQuickAdd,
  onNavigateTab,
  onOpenRates,
  onOpenDeckImport,
  onQuickSearch,
}: OverviewViewProps) {
  // Real-time active portfolio valuation metrics (excludes Sold folder)
  const portfolioSummary = useMemo(() => {
    let totalValueIdr = 0;
    let totalCostIdr = 0;
    let totalCopies = 0;
    let uniqueCount = 0;
    let jpSubtotalIdr = 0;
    let usSubtotalIdr = 0;

    for (const item of portfolio) {
      if (item.folderId === SOLD_FOLDER_ID) continue;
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
  }, [portfolio, variantMap, rates]);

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
    const jpTop = topJpCards[0];
    const enTop = topEnCards[0];
    if (!jpTop && !enTop) return null;
    if (!jpTop) return { variant: enTop.variant, idr: enTop.prices.usIdr ?? 0 };
    if (!enTop) return { variant: jpTop.variant, idr: jpTop.prices.jpIdr ?? 0 };
    return (jpTop.prices.jpIdr ?? 0) >= (enTop.prices.usIdr ?? 0)
      ? { variant: jpTop.variant, idr: jpTop.prices.jpIdr ?? 0 }
      : { variant: enTop.variant, idr: enTop.prices.usIdr ?? 0 };
  }, [topJpCards, topEnCards]);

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
            {formatIdr(portfolioSummary.totalValueIdr)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{portfolioSummary.totalCopies} copies</span>
            <span aria-hidden="true">·</span>
            <span>{portfolioSummary.uniqueCount} unique</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Unrealized P&L (IDR)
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
            {portfolioSummary.pnlIdr > 0 ? '+' : ''}
            {formatIdr(portfolioSummary.pnlIdr)}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {portfolioSummary.totalCostIdr > 0
              ? `${portfolioSummary.pnlPct >= 0 ? '+' : ''}${portfolioSummary.pnlPct.toFixed(1)}% vs ${formatIdr(portfolioSummary.totalCostIdr, true)} cost`
              : 'Add cards with buy cost to track P&L'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Highest Market Card
          </div>
          <div className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
            {topCard ? formatIdr(topCard.idr) : '—'}
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 truncate">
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

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Live Market Index Coverage
          </div>
          <div className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
            {stats ? stats.totalVariants.toLocaleString() : '—'}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>{stats ? `${stats.pricedJp.toLocaleString()} JP` : '—'}</span>
            <span aria-hidden="true">·</span>
            <span>{stats ? `${stats.pricedUs.toLocaleString()} EN` : '—'}</span>
          </div>
        </div>
      </section>

      {/* Top Valued Hololive OCG Cards — Separated JP & EN Leaderboards */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Top Valued JP Cards */}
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
                  <th className="py-2.5 px-2 text-right">JP (¥)</th>
                  <th className="py-2.5 px-2 text-right">IDR Value</th>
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
                    <td className="py-2.5 px-2 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatJpy(prices.jpJpy)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-xs font-semibold tabular-nums text-slate-950 dark:text-white whitespace-nowrap">
                      {formatIdr(prices.jpIdr)}
                    </td>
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

        {/* Top Valued EN Cards */}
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
                    <th className="py-2.5 px-2 text-right">EN ($)</th>
                    <th className="py-2.5 px-2 text-right">IDR Value</th>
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
                      <td className="py-2.5 px-2 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatUsd(prices.usUsd)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs font-semibold tabular-nums text-slate-950 dark:text-white whitespace-nowrap">
                        {formatIdr(prices.usIdr)}
                      </td>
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
      </section>
    </div>
  );
}
