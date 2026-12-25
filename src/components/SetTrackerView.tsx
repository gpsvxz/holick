import { useCallback, useMemo, useState } from 'react';
import { CheckCircle2, Heart, Layers, Minus, Plus, Search, Sparkles, X } from 'lucide-react';
import type { CardEdition, CardVariant, ExchangeRates, ProductInfo } from '../types';
import { useCurrency } from '../context/CurrencyContext';
import {
  compareCardsByNumberThenRarity,
  computeVariantPrices,
  formatCurrencyAmount,
  formatIdrInCurrency,
  getVariantUnitCurrencyAmount,
} from '../utils/pricing';
import {
  CardAvailabilityBadges,
  EditionBadge,
  RarityBadge,
  getVariantAvailability,
  isVariantAvailableInEdition,
} from './CardBadges';
import { CardImage } from './CardImage';
import type { VariantCountBreakdown } from './MarketExplorer';

interface SetTrackerViewProps {
  variants: CardVariant[];
  products: ProductInfo[];
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  ownedCountsByVariant: Map<string, VariantCountBreakdown>;
  wishlistCountsByVariant: Map<string, VariantCountBreakdown>;
  initialSetCode?: string;
  onSelectCard: (variant: CardVariant) => void;
  onSetPortfolioQuantity: (
    variant: CardVariant,
    nextQuantity: number,
    edition: CardEdition,
    editionScoped?: boolean
  ) => void;
  onToggleWishlist: (variant: CardVariant, edition: CardEdition) => void;
  onWishlistAllMissing?: (
    entries: Array<{ variantId: string; edition: CardEdition; quantity: number }>
  ) => void;
}

interface SetSummary {
  code: string;
  product: ProductInfo | null;
  variants: CardVariant[];
  ownedCount: number;
  totalCount: number;
  pct: number;
  missingCostIdr: number;
  ownedValueIdr: number;
  packVariant?: CardVariant | null;
}

export function SetTrackerView({
  variants,
  products,
  rates,
  preferredLang,
  ownedCountsByVariant,
  wishlistCountsByVariant,
  initialSetCode,
  onSelectCard,
  onSetPortfolioQuantity,
  onToggleWishlist,
  onWishlistAllMissing,
}: SetTrackerViewProps) {
  const { prefs: currencyPrefs, orderedCurrencies, actionEdition } = useCurrency();
  const [editionScope, setEditionScope] = useState<'all' | 'JP' | 'EN'>('all');
  const effectiveEditionScope: 'all' | 'JP' | 'EN' =
    actionEdition === 'mix' ? editionScope : actionEdition;
  const [noAltArtOnly, setNoAltArtOnly] = useState(false);
  const [checklistFilter, setChecklistFilter] = useState<'all' | 'missing' | 'owned'>('all');
  const [setSearch, setSetSearch] = useState('');
  const [selectedSetCode, setSelectedSetCode] = useState<string>(
    initialSetCode && initialSetCode !== 'all' ? initialSetCode : products[0]?.code || ''
  );

  const productMap = useMemo(() => {
    const map = new Map<string, ProductInfo>();
    for (const p of products) map.set(p.code, p);
    return map;
  }, [products]);

  const preferredEditionFor = useCallback(
    (variant: CardVariant): CardEdition => {
      if (effectiveEditionScope === 'JP' || effectiveEditionScope === 'EN') {
        return effectiveEditionScope;
      }
      const pref: CardEdition = preferredLang === 'en' ? 'EN' : 'JP';
      if (isVariantAvailableInEdition(variant, pref)) return pref;
      const alt: CardEdition = pref === 'JP' ? 'EN' : 'JP';
      return isVariantAvailableInEdition(variant, alt) ? alt : pref;
    },
    [effectiveEditionScope, preferredLang]
  );

  const isOwnedInScope = useCallback(
    (variantId: string): number => {
      const info = ownedCountsByVariant.get(variantId);
      if (!info) return 0;
      if (effectiveEditionScope === 'JP') return info.jp;
      if (effectiveEditionScope === 'EN') return info.en;
      return info.total;
    },
    [ownedCountsByVariant, effectiveEditionScope]
  );

  // Group variants per set respecting editionScope & noAltArtOnly
  const setSummaries = useMemo<SetSummary[]>(() => {
    const grouped = new Map<string, CardVariant[]>();

    for (const v of variants) {
      if (noAltArtOnly && v.artIndex !== 0) continue;

      const { hasJp, hasEn } = getVariantAvailability(v);
      if (effectiveEditionScope === 'JP' && !hasJp) continue;
      if (effectiveEditionScope === 'EN' && !hasEn) continue;

      const codes = new Set<string>([v.setCode]);
      if (effectiveEditionScope === 'JP') {
        for (const c of v.setsJp) codes.add(c);
      } else if (effectiveEditionScope === 'EN') {
        for (const c of v.setsEn) codes.add(c);
      } else {
        for (const c of v.setsJp) codes.add(c);
        for (const c of v.setsEn) codes.add(c);
      }

      for (const code of codes) {
        if (!code) continue;
        const arr = grouped.get(code) || [];
        arr.push(v);
        grouped.set(code, arr);
      }
    }

    const q = setSearch.trim().toLowerCase();
    const list: SetSummary[] = [];

    for (const [code, setVars] of grouped.entries()) {
      const product = productMap.get(code) || null;
      if (!product) continue; // Exclude non-product set codes
      if (q) {
        const hay = `${code} ${product?.nameEn || ''} ${product?.shortNameEn || ''} ${product?.nameJp || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      let ownedCount = 0;
      let missingCostIdr = 0;
      let ownedValueIdr = 0;

      for (const v of setVars) {
        const ed: CardEdition =
          effectiveEditionScope === 'JP' || effectiveEditionScope === 'EN'
            ? effectiveEditionScope
            : preferredLang === 'en'
            ? 'EN'
            : 'JP';
        const priceIdr = computeVariantPrices(v, rates, ed).primaryIdr ?? 0;
        const ownedQty = isOwnedInScope(v.id);
        if (ownedQty > 0) {
          ownedCount += 1;
          ownedValueIdr += priceIdr;
        } else {
          missingCostIdr += priceIdr;
        }
      }

      const sortedVars = [...setVars].sort(compareCardsByNumberThenRarity);
      const totalCount = sortedVars.length;
      const pct = totalCount > 0 ? (ownedCount / totalCount) * 100 : 0;
      const packVariant = sortedVars.find((v) => v.imgJp || v.imgEn) || sortedVars[0] || null;

      list.push({
        code,
        product,
        variants: sortedVars,
        ownedCount,
        totalCount,
        pct,
        missingCostIdr,
        ownedValueIdr,
        packVariant,
      });
    }

    list.sort((a, b) => {
      const nameA = (a.product?.nameEn || a.product?.shortNameEn || a.code).toLowerCase();
      const nameB = (b.product?.nameEn || b.product?.shortNameEn || b.code).toLowerCase();
      return nameA.localeCompare(nameB);
    });

    return list;
  }, [
    variants,
    products,
    productMap,
    effectiveEditionScope,
    noAltArtOnly,
    setSearch,
    isOwnedInScope,
    rates,
    preferredLang,
  ]);

  const activeSet = useMemo(
    () => setSummaries.find((s) => s.code === selectedSetCode) || setSummaries[0] || null,
    [setSummaries, selectedSetCode]
  );

  // Global unique completion (deduplicated across shared cards)
  const overallStats = useMemo(() => {
    const seen = new Set<string>();
    let total = 0;
    let owned = 0;
    let missingIdr = 0;
    for (const v of variants) {
      if (noAltArtOnly && v.artIndex !== 0) continue;
      const { hasJp, hasEn } = getVariantAvailability(v);
      if (effectiveEditionScope === 'JP' && !hasJp) continue;
      if (effectiveEditionScope === 'EN' && !hasEn) continue;
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      total += 1;
      const ed = preferredEditionFor(v);
      const priceIdr = computeVariantPrices(v, rates, ed).primaryIdr ?? 0;
      if (isOwnedInScope(v.id) > 0) {
        owned += 1;
      } else {
        missingIdr += priceIdr;
      }
    }
    return {
      total,
      owned,
      pct: total > 0 ? (owned / total) * 100 : 0,
      missingIdr,
    };
  }, [variants, noAltArtOnly, effectiveEditionScope, preferredEditionFor, isOwnedInScope, rates]);

  const visibleSetVariants = useMemo(() => {
    if (!activeSet) return [];
    return activeSet.variants.filter((v) => {
      const ownedQty = isOwnedInScope(v.id);
      if (checklistFilter === 'missing') return ownedQty === 0;
      if (checklistFilter === 'owned') return ownedQty > 0;
      return true;
    });
  }, [activeSet, checklistFilter, isOwnedInScope]);

  const missingToWishlistEntries = useMemo(() => {
    if (!activeSet) return [];
    const entries: Array<{ variantId: string; edition: CardEdition; quantity: number }> = [];
    for (const v of activeSet.variants) {
      if (isOwnedInScope(v.id) > 0) continue;
      if ((wishlistCountsByVariant.get(v.id)?.total ?? 0) > 0) continue;
      const ed = preferredEditionFor(v);
      if (!isVariantAvailableInEdition(v, ed)) continue;
      entries.push({ variantId: v.id, edition: ed, quantity: 1 });
    }
    return entries;
  }, [activeSet, isOwnedInScope, wishlistCountsByVariant, preferredEditionFor]);

  return (
    <div className="space-y-5">
      {/* Overall Completion & Controls Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Catalog Completion
              </span>
              <div className="font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                {overallStats.owned.toLocaleString()} / {overallStats.total.toLocaleString()}{' '}
                <span className="text-sm font-semibold text-sky-600 dark:text-sky-400">
                  ({overallStats.pct.toFixed(1)}%)
                </span>
              </div>
            </div>
            <div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Est. Cost to Complete
              </span>
              <div className="font-mono text-sm font-bold tabular-nums text-slate-800 dark:text-slate-200">
                {formatIdrInCurrency(overallStats.missingIdr, currencyPrefs.primary, rates, true)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search Sets */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={setSearch}
                onChange={(e) => setSetSearch(e.target.value)}
                placeholder="Filter set code or name..."
                aria-label="Filter sets"
                className="w-44 sm:w-52 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-1.5 pl-8 pr-7 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
              />
              {setSearch && (
                <button
                  type="button"
                  onClick={() => setSetSearch('')}
                  aria-label="Clear set filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Edition Scope */}
            <div
              role="group"
              aria-label="Edition completion scope"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 text-xs"
            >
              {(['all', 'JP', 'EN'] as const).map((ed) => (
                <button
                  key={ed}
                  type="button"
                  disabled={actionEdition !== 'mix'}
                  title={
                    actionEdition !== 'mix'
                      ? `Locked to ${actionEdition} Mode`
                      : undefined
                  }
                  onClick={() => setEditionScope(ed)}
                  className={`rounded-md px-2.5 py-1 font-mono font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${
                    effectiveEditionScope === ed
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {ed === 'all' ? 'All Ed.' : ed}
                </button>
              ))}
            </div>

            {/* Base Set (No Alt Art) vs Master Set Toggle */}
            <button
              type="button"
              onClick={() => setNoAltArtOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                noAltArtOnly
                  ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{noAltArtOnly ? 'Base Set (No Alt Art)' : 'Master Set (All Arts)'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Sets Progress Grid */}
      {setSummaries.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] py-12 px-6 text-center text-sm text-slate-500 dark:text-slate-400">
          No sets match the current edition or search filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {setSummaries.map((set) => {
            const isSelected = activeSet?.code === set.code;
            const isComplete = set.ownedCount === set.totalCount && set.totalCount > 0;
            return (
              <button
                key={set.code}
                type="button"
                onClick={() => setSelectedSetCode(set.code)}
                className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-sky-500 bg-sky-500/[0.06] dark:bg-sky-500/10 ring-1 ring-sky-500/40'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start gap-3">
                  {set.packVariant ? (
                    <CardImage
                      variant={set.packVariant}
                      preferredLang={preferredLang}
                      compact
                      className="h-12 w-8 rounded-[3px] border border-slate-200 dark:border-slate-700 object-cover shrink-0 shadow-xs"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-950 dark:text-white">
                        {set.code}
                      </span>
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${
                          isComplete
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        {set.pct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                      {set.product?.nameEn || set.product?.shortNameEn || set.code}
                    </div>
                  </div>
                </div>

                <div className="mt-3 space-y-1.5">
                  <progress
                    value={set.ownedCount}
                    max={Math.max(1, set.totalCount)}
                    aria-label={`${set.code} completion`}
                    className={`holo-meter w-full h-1.5 rounded-full ${
                      isComplete ? 'text-emerald-500' : 'text-sky-500'
                    }`}
                  />
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    <span>
                      {set.ownedCount} / {set.totalCount} cards
                    </span>
                    <span>
                      {set.missingCostIdr > 0
                        ? `-${formatIdrInCurrency(set.missingCostIdr, currencyPrefs.primary, rates, true)}`
                        : 'Complete'}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Set Checklist */}
      {activeSet && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-5 py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 text-sky-500 shrink-0" />
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  {activeSet.code} — {activeSet.product?.nameEn || activeSet.code}
                </h2>
                {activeSet.ownedCount === activeSet.totalCount && activeSet.totalCount > 0 && (
                  <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Mastered</span>
                  </span>
                )}
              </div>
              <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {activeSet.ownedCount} / {activeSet.totalCount} collected ({activeSet.pct.toFixed(1)}%)
                {activeSet.missingCostIdr > 0 &&
                  ` · Missing est: ${formatIdrInCurrency(activeSet.missingCostIdr, currencyPrefs.primary, rates)}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter set checklist"
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs"
              >
                {(
                  [
                    ['all', `All (${activeSet.totalCount})`],
                    ['missing', `Missing (${activeSet.totalCount - activeSet.ownedCount})`],
                    ['owned', `Owned (${activeSet.ownedCount})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setChecklistFilter(key)}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                      checklistFilter === key
                        ? 'bg-sky-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {onWishlistAllMissing && missingToWishlistEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => onWishlistAllMissing(missingToWishlistEntries)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <Heart className="h-3.5 w-3.5" />
                  <span>Wishlist Missing ({missingToWishlistEntries.length})</span>
                </button>
              )}
            </div>
          </div>

          {visibleSetVariants.length === 0 ? (
            <div className="py-12 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {checklistFilter === 'missing'
                ? 'Every card in this set view is already in your collection!'
                : 'No cards match this filter.'}
            </div>
          ) : (
            <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
              {visibleSetVariants.map((variant) => {
                const ownedQty = isOwnedInScope(variant.id);
                const isOwned = ownedQty > 0;
                const wishCount = wishlistCountsByVariant.get(variant.id)?.total ?? 0;
                const isWished = wishCount > 0;
                const actionEdition = preferredEditionFor(variant);
                const canAdd = isVariantAvailableInEdition(variant, actionEdition);
                const prices = computeVariantPrices(variant, rates, actionEdition);

                return (
                  <article
                    key={variant.id}
                    onClick={() => onSelectCard(variant)}
                    className={`group flex flex-col rounded-xl border overflow-hidden transition-colors cursor-pointer ${
                      isOwned
                        ? 'border-emerald-500/45 bg-white dark:bg-[#111827] hover:border-emerald-500'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 hover:border-sky-500/70'
                    }`}
                  >
                    <div className="relative aspect-[5/7] w-full overflow-hidden bg-slate-100 dark:bg-slate-950">
                      <CardImage
                        variant={variant}
                        preferredLang={actionEdition === 'EN' ? 'en' : preferredLang}
                        className={`h-full w-full transition-transform duration-200 group-hover:scale-[1.03] ${
                          isOwned ? '' : 'opacity-65 group-hover:opacity-95'
                        }`}
                      />
                      <div className="pointer-events-none absolute right-1.5 bottom-1.5 flex items-center gap-1">
                        <RarityBadge rarity={variant.rarity} size="xs" variant="solid" />
                        <EditionBadge edition={actionEdition} size="xs" variant="solid" />
                      </div>
                      {isOwned && (
                        <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-emerald-600/95 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                          ×{ownedQty}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-2 gap-1.5">
                      <div>
                        <div className="truncate text-xs font-semibold text-slate-950 dark:text-white">
                          {variant.nameEn}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          <span className="truncate">{variant.cardNumber}</span>
                          <CardAvailabilityBadges variant={variant} size="xs" />
                        </div>
                      </div>

                      <div
                        className="flex items-center justify-between gap-1 border-t border-slate-100 dark:border-slate-800 pt-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="font-mono text-[11px] font-bold tabular-nums text-slate-900 dark:text-white min-w-0">
                          {formatCurrencyAmount(
                            getVariantUnitCurrencyAmount(
                              prices.primaryIdr ?? 0,
                              prices,
                              undefined,
                              currencyPrefs.primary,
                              rates
                            ),
                            currencyPrefs.primary,
                            true
                          )}
                          {orderedCurrencies.length > 1 && (
                            <span className="block text-[9px] font-normal text-slate-500 dark:text-slate-400 truncate">
                              {orderedCurrencies
                                .slice(1)
                                .map((c) =>
                                  formatCurrencyAmount(
                                    getVariantUnitCurrencyAmount(
                                      prices.primaryIdr ?? 0,
                                      prices,
                                      undefined,
                                      c,
                                      rates
                                    ),
                                    c,
                                    true
                                  )
                                )
                                .join(' · ')}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={!isWished && !canAdd}
                            aria-label={isWished ? 'Wishlisted' : 'Add to wishlist'}
                            onClick={() => {
                              if (!isWished && !canAdd) return;
                              onToggleWishlist(variant, actionEdition);
                            }}
                            className={`flex h-6 w-6 items-center justify-center rounded border transition-colors ${
                              isWished
                                ? 'border-rose-500 bg-rose-500 text-white cursor-pointer'
                                : !canAdd
                                ? 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-45 cursor-not-allowed'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:border-rose-400 hover:text-rose-500 cursor-pointer'
                            }`}
                          >
                            <Heart className={`h-3 w-3 ${isWished ? 'fill-current' : ''}`} />
                          </button>
                          {isOwned ? (
                            <div className="inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                              <button
                                type="button"
                                aria-label="Decrease copy"
                                onClick={() =>
                                  onSetPortfolioQuantity(
                                    variant,
                                    Math.max(0, ownedQty - 1),
                                    actionEdition,
                                    editionScope !== 'all'
                                  )
                                }
                                className="flex h-6 w-5 items-center justify-center hover:bg-emerald-500/20 cursor-pointer"
                              >
                                <Minus className="h-2.5 w-2.5" />
                              </button>
                              <span className="px-1 font-mono text-[10px] font-bold tabular-nums">
                                {ownedQty}
                              </span>
                              <button
                                type="button"
                                disabled={!canAdd}
                                aria-label="Increase copy"
                                onClick={() => {
                                  if (!canAdd) return;
                                  onSetPortfolioQuantity(
                                    variant,
                                    ownedQty + 1,
                                    actionEdition,
                                    editionScope !== 'all'
                                  );
                                }}
                                className="flex h-6 w-5 items-center justify-center hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={!canAdd}
                              onClick={() => {
                                if (!canAdd) return;
                                onSetPortfolioQuantity(
                                  variant,
                                  1,
                                  actionEdition,
                                  editionScope !== 'all'
                                );
                              }}
                              className={`inline-flex items-center gap-0.5 rounded px-2 py-1 text-[10px] font-semibold transition-colors ${
                                canAdd
                                  ? 'bg-sky-600 hover:bg-sky-700 text-white cursor-pointer'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                              }`}
                            >
                              <Plus className="h-2.5 w-2.5" />
                              <span>Own</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
