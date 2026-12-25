import { useMemo, useState } from 'react';
import {
  CheckSquare,
  Heart,
  LayoutGrid,
  List,
  Minus,
  Plus,
  Search,
  Store,
  X,
} from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import type { CardEdition, CardVariant, ExchangeRates, ProductInfo } from '../types';
import {
  COLOR_DOT_STYLES,
  COLOR_LABELS,
  RARITY_ORDER,
  RARITY_RANK,
  compareCardsByNumberThenRarity,
  computeVariantPrices,
  formatCurrencyAmount,
  formatIdr,
  formatIdrInCurrency,
  formatJpy,
  formatUsd,
} from '../utils/pricing';
import {
  matchesHolomemBloomFilter,
  matchesSupportSubtypeFilter,
  type HolomemBloomFilter,
  type SupportSubtypeFilter,
} from '../utils/cardFilters';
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
import { CurrencySelector } from './CurrencySelector';
import { SetTrackerView } from './SetTrackerView';

export interface VariantCountBreakdown {
  total: number;
  jp: number;
  en: number;
}

interface MarketExplorerProps {
  variants: CardVariant[];
  products: ProductInfo[];
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  ownedVariantIds: Set<string>;
  wishlistVariantIds: Set<string>;
  ownedCountsByVariant: Map<string, VariantCountBreakdown>;
  wishlistCountsByVariant: Map<string, VariantCountBreakdown>;
  initialQuery?: string;
  initialSet?: string;
  onSelectCard: (variant: CardVariant) => void;
  onSetPortfolioQuantity: (
    variant: CardVariant,
    nextQuantity: number,
    edition: CardEdition,
    editionScoped?: boolean
  ) => void;
  onSetWishlistQuantity: (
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

type SortOption =
  | 'number-rarity'
  | 'price-desc'
  | 'price-asc'
  | 'jp-price-desc'
  | 'jp-price-asc'
  | 'en-price-desc'
  | 'en-price-asc'
  | 'rarity-desc'
  | 'number-asc'
  | 'spread-desc';

const PAGE_SIZE = 48;

export function MarketExplorer({
  variants,
  products,
  rates,
  preferredLang,
  ownedVariantIds,
  wishlistVariantIds,
  ownedCountsByVariant,
  wishlistCountsByVariant,
  initialQuery = '',
  initialSet = 'all',
  onSelectCard,
  onSetPortfolioQuantity,
  onSetWishlistQuantity,
  onToggleWishlist,
  onWishlistAllMissing,
}: MarketExplorerProps) {
  const { prefs: currencyPrefs, orderedCurrencies, actionEdition } = useCurrency();
  const [explorerTab, setExplorerTab] = useState<'catalog' | 'sets'>('catalog');
  const [query, setQuery] = useState(initialQuery);
  const [setCode, setSetCode] = useState(initialSet);
  const [rarity, setRarity] = useState('all');
  const [cardType, setCardType] = useState('all');
  const [holomemBloom, setHolomemBloom] = useState<HolomemBloomFilter>('all');
  const [supportCategory, setSupportCategory] = useState<SupportSubtypeFilter>('all');
  const [color, setColor] = useState('all');
  const [editionAvail, setEditionAvail] = useState<
    'all' | 'jp' | 'en' | 'both' | 'jp-only' | 'en-only' | 'unreleased' | 'unreleased-en' | 'unreleased-jp'
  >('all');
  const [marketFilter, setMarketFilter] = useState<'all' | 'priced' | 'jp' | 'us' | 'both'>('all');
  const [ownership, setOwnership] = useState<'all' | 'owned' | 'not-owned' | 'wishlisted'>('all');

  const [sortBy, setSortBy] = useState<SortOption>('number-rarity');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Global edition mode overrides local edition/market filters across Market
  const effectiveEditionAvail =
    actionEdition === 'JP' ? 'jp' : actionEdition === 'EN' ? 'en' : editionAvail;
  const effectiveMarketFilter =
    actionEdition === 'JP'
      ? marketFilter === 'us' || marketFilter === 'both'
        ? 'jp'
        : marketFilter
      : actionEdition === 'EN'
        ? marketFilter === 'jp' || marketFilter === 'both'
          ? 'us'
          : marketFilter
        : marketFilter;

  // Active price highlight: highlights both JP & EN when either "Both" filter is active,
  // or dims the opposite market currency when JP or EN is active.
  const activePriceHighlight: 'jp' | 'en' | 'both' =
    actionEdition === 'JP'
      ? 'jp'
      : actionEdition === 'EN'
        ? 'en'
        : editionAvail === 'both' || marketFilter === 'both'
          ? 'both'
          : editionAvail === 'en' ||
              editionAvail === 'en-only' ||
              editionAvail === 'unreleased-jp' ||
              marketFilter === 'us' ||
              sortBy === 'en-price-desc' ||
              sortBy === 'en-price-asc'
            ? 'en'
            : editionAvail === 'jp' ||
                editionAvail === 'jp-only' ||
                editionAvail === 'unreleased-en' ||
                marketFilter === 'jp' ||
                sortBy === 'jp-price-desc' ||
                sortBy === 'jp-price-asc'
              ? 'jp'
              : preferredLang;

  const highlightJp = activePriceHighlight === 'jp' || activePriceHighlight === 'both';
  const highlightEn = activePriceHighlight === 'en' || activePriceHighlight === 'both';

  const resolveCardActionEdition = (variant: CardVariant): CardEdition => {
    if (actionEdition === 'JP' || actionEdition === 'EN') return actionEdition;
    if (activePriceHighlight === 'jp') return 'JP';
    if (activePriceHighlight === 'en') return 'EN';
    const pref: CardEdition = preferredLang === 'en' ? 'EN' : 'JP';
    if (isVariantAvailableInEdition(variant, pref)) return pref;
    const alt: CardEdition = pref === 'JP' ? 'EN' : 'JP';
    if (isVariantAvailableInEdition(variant, alt)) return alt;
    return pref;
  };

  const handleSortChange = (nextSort: SortOption) => {
    setSortBy(nextSort);
    setVisibleCount(PAGE_SIZE);
    if (nextSort === 'jp-price-desc' || nextSort === 'jp-price-asc') {
      setMarketFilter('jp');
      if (editionAvail === 'en' || editionAvail === 'en-only' || editionAvail === 'unreleased-jp') {
        setEditionAvail('jp');
      }
    } else if (nextSort === 'en-price-desc' || nextSort === 'en-price-asc') {
      setMarketFilter('us');
      if (editionAvail === 'jp' || editionAvail === 'jp-only' || editionAvail === 'unreleased-en') {
        setEditionAvail('en');
      }
    } else if (nextSort === 'price-desc' || nextSort === 'price-asc') {
      if (marketFilter !== 'both' && editionAvail !== 'both') {
        if (editionAvail === 'en' || editionAvail === 'en-only' || editionAvail === 'unreleased-jp') {
          setMarketFilter('us');
        } else if (editionAvail === 'jp' || editionAvail === 'jp-only' || editionAvail === 'unreleased-en') {
          setMarketFilter('jp');
        } else if (marketFilter === 'all' || marketFilter === 'priced') {
          setMarketFilter(preferredLang === 'en' ? 'us' : 'jp');
        }
      }
    }
  };

  // Sync external navigation filters (e.g., clicking a set chart or quick search from Overview)
  const [lastInitialSet, setLastInitialSet] = useState(initialSet);
  const [lastInitialQuery, setLastInitialQuery] = useState(initialQuery);

  if (initialSet !== lastInitialSet) {
    setLastInitialSet(initialSet);
    setSetCode(initialSet);
    setVisibleCount(PAGE_SIZE);
  }
  if (initialQuery !== lastInitialQuery) {
    setLastInitialQuery(initialQuery);
    setQuery(initialQuery);
    setVisibleCount(PAGE_SIZE);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = variants
      .map((variant) => ({
        variant,
        prices: computeVariantPrices(variant, rates),
      }))
      .filter(({ variant, prices }) => {
        if (setCode !== 'all') {
          const matchesSet =
            variant.setCode === setCode ||
            variant.setsJp.includes(setCode) ||
            variant.setsEn.includes(setCode);
          if (!matchesSet) return false;
        }
        if (rarity === 'no-alt-art') {
          if (variant.artIndex !== 0) return false;
        } else if (rarity !== 'all' && variant.rarity !== rarity) {
          return false;
        }

        if (cardType !== 'all' && variant.cardType !== cardType) return false;

        if (!matchesHolomemBloomFilter(variant, holomemBloom)) return false;
        if (!matchesSupportSubtypeFilter(variant, supportCategory)) return false;

        if (color !== 'all' && !variant.colors.includes(color)) return false;

        if (effectiveEditionAvail !== 'all') {
          const { hasJp, hasEn } = getVariantAvailability(variant);
          if (effectiveEditionAvail === 'jp' && !hasJp) return false;
          if (effectiveEditionAvail === 'en' && !hasEn) return false;
          if (effectiveEditionAvail === 'both' && !(hasJp && hasEn)) return false;
          if (effectiveEditionAvail === 'jp-only' && !(hasJp && !hasEn)) return false;
          if (effectiveEditionAvail === 'en-only' && !(hasEn && !hasJp)) return false;
          if (effectiveEditionAvail === 'unreleased' && hasJp && hasEn) return false;
          if (effectiveEditionAvail === 'unreleased-en' && !(hasJp && !hasEn)) return false;
          if (effectiveEditionAvail === 'unreleased-jp' && !(hasEn && !hasJp)) return false;
        }

        if (effectiveMarketFilter === 'priced') {
          const checkPrice =
            actionEdition === 'JP'
              ? prices.jpIdr
              : actionEdition === 'EN'
                ? prices.usIdr
                : prices.primaryIdr;
          if (checkPrice === null) return false;
        }
        if (effectiveMarketFilter === 'jp' && prices.jpIdr === null) return false;
        if (effectiveMarketFilter === 'us' && prices.usIdr === null) return false;
        if (effectiveMarketFilter === 'both' && (prices.jpIdr === null || prices.usIdr === null)) {
          return false;
        }

        if (ownership !== 'all') {
          const oInfo = ownedCountsByVariant.get(variant.id);
          const wInfo = wishlistCountsByVariant.get(variant.id);
          const isOwnedInMode =
            actionEdition === 'JP'
              ? (oInfo?.jp ?? 0) > 0
              : actionEdition === 'EN'
                ? (oInfo?.en ?? 0) > 0
                : ownedVariantIds.has(variant.id);
          const isWishInMode =
            actionEdition === 'JP'
              ? (wInfo?.jp ?? 0) > 0
              : actionEdition === 'EN'
                ? (wInfo?.en ?? 0) > 0
                : wishlistVariantIds.has(variant.id);
          if (ownership === 'owned' && !isOwnedInMode) return false;
          if (ownership === 'not-owned' && isOwnedInMode) return false;
          if (ownership === 'wishlisted' && !isWishInMode) return false;
        }

        if (q) {
          const hay = `${variant.nameEn} ${variant.nameJp} ${variant.cardNumber} ${variant.rarity} ${variant.setCode} ${variant.illustrator} ${variant.tags.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    const getActiveSortIdr = (
      p: ReturnType<typeof computeVariantPrices>,
      dir: 'desc' | 'asc'
    ): number => {
      if (activePriceHighlight === 'jp') {
        return p.jpIdr ?? (dir === 'desc' ? -1 : Number.MAX_SAFE_INTEGER);
      }
      if (activePriceHighlight === 'en') {
        return p.usIdr ?? (dir === 'desc' ? -1 : Number.MAX_SAFE_INTEGER);
      }
      if (dir === 'desc') {
        return Math.max(p.jpIdr ?? -1, p.usIdr ?? -1, p.primaryIdr ?? -1);
      }
      return Math.min(
        p.jpIdr ?? Number.MAX_SAFE_INTEGER,
        p.usIdr ?? Number.MAX_SAFE_INTEGER,
        p.primaryIdr ?? Number.MAX_SAFE_INTEGER
      );
    };

    list.sort((a, b) => {
      switch (sortBy) {
        case 'jp-price-desc':
          return (b.prices.jpIdr ?? -1) - (a.prices.jpIdr ?? -1);
        case 'jp-price-asc':
          return (
            (a.prices.jpIdr ?? Number.MAX_SAFE_INTEGER) -
            (b.prices.jpIdr ?? Number.MAX_SAFE_INTEGER)
          );
        case 'en-price-desc':
          return (b.prices.usIdr ?? -1) - (a.prices.usIdr ?? -1);
        case 'en-price-asc':
          return (
            (a.prices.usIdr ?? Number.MAX_SAFE_INTEGER) -
            (b.prices.usIdr ?? Number.MAX_SAFE_INTEGER)
          );
        case 'price-desc':
          return getActiveSortIdr(b.prices, 'desc') - getActiveSortIdr(a.prices, 'desc');
        case 'price-asc':
          return getActiveSortIdr(a.prices, 'asc') - getActiveSortIdr(b.prices, 'asc');
        case 'rarity-desc': {
          const rDiff =
            (RARITY_RANK[b.variant.rarity] ?? 0) - (RARITY_RANK[a.variant.rarity] ?? 0);
          if (rDiff !== 0) return rDiff;
          return getActiveSortIdr(b.prices, 'desc') - getActiveSortIdr(a.prices, 'desc');
        }
        case 'spread-desc':
          return Math.abs(b.prices.spreadPct ?? -1) - Math.abs(a.prices.spreadPct ?? -1);
        case 'number-rarity':
        default:
          return compareCardsByNumberThenRarity(a.variant, b.variant);
      }
    });

    return list;
  }, [
    variants,
    rates,
    query,
    setCode,
    rarity,
    cardType,
    holomemBloom,
    supportCategory,
    color,
    editionAvail,
    effectiveEditionAvail,
    marketFilter,
    effectiveMarketFilter,
    actionEdition,
    ownership,
    sortBy,
    activePriceHighlight,
    ownedVariantIds,
    wishlistVariantIds,
    ownedCountsByVariant,
    wishlistCountsByVariant,
  ]);

  const visibleItems = filtered.slice(0, visibleCount);
  const hasActiveFilters =
    query !== '' ||
    setCode !== 'all' ||
    rarity !== 'all' ||
    cardType !== 'all' ||
    holomemBloom !== 'all' ||
    supportCategory !== 'all' ||
    color !== 'all' ||
    editionAvail !== 'all' ||
    ownership !== 'all' ||
    marketFilter !== 'all';

  const clearFilters = () => {
    setQuery('');
    setSetCode('all');
    setRarity('all');
    setCardType('all');
    setHolomemBloom('all');
    setSupportCategory('all');
    setColor('all');
    setEditionAvail('all');
    setOwnership('all');
    setMarketFilter('all');
    setVisibleCount(PAGE_SIZE);
  };

  return (
    <div className="space-y-5">
      {/* Header & Search */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              {explorerTab === 'catalog' ? 'Market Price Catalog' : 'Set Completion & Master Sets'}
            </h1>
            <div
              role="tablist"
              aria-label="Market view mode"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={explorerTab === 'catalog'}
                onClick={() => setExplorerTab('catalog')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                  explorerTab === 'catalog'
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Store className="h-3.5 w-3.5" />
                <span>Catalog</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={explorerTab === 'sets'}
                onClick={() => setExplorerTab('sets')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                  explorerTab === 'sets'
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>Set Tracker</span>
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {explorerTab === 'catalog' ? (
              <>
                Showing {filtered.length.toLocaleString()} of {variants.length.toLocaleString()} variants
                <span className="mx-1.5">·</span>
                JP ×{rates.jpRate} / US ×{rates.usRate.toLocaleString('id-ID')}
              </>
            ) : (
              <>
                Tracking {products.length} sets · Excludes Sold, Support Staples &amp; Proxy
                <span className="mx-1.5">·</span>
                JP ×{rates.jpRate} / US ×{rates.usRate.toLocaleString('id-ID')}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <CurrencySelector variant="inline" align="right" />
          {explorerTab === 'catalog' && (
            <>
              <div className="relative flex-1 sm:w-80">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  placeholder="Search name, JP name, hBP01-001, #Gen 3..."
                  aria-label="Search cards"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 pl-9 pr-8 text-sm text-slate-950 dark:text-white placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Card grid view"
                  className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  aria-label="Compact price table view"
                  className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                    viewMode === 'table'
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {explorerTab === 'sets' ? (
        <SetTrackerView
          variants={variants}
          products={products}
          rates={rates}
          preferredLang={preferredLang}
          ownedCountsByVariant={ownedCountsByVariant}
          wishlistCountsByVariant={wishlistCountsByVariant}
          initialSetCode={setCode}
          onSelectCard={onSelectCard}
          onSetPortfolioQuantity={onSetPortfolioQuantity}
          onToggleWishlist={onToggleWishlist}
          onWishlistAllMissing={onWishlistAllMissing}
        />
      ) : (
        <>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3">
        <select
          aria-label="Filter by expansion set"
          value={setCode}
          onChange={(e) => {
            setSetCode(e.target.value);
            setVisibleCount(PAGE_SIZE);
          }}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none max-w-[200px]"
        >
          <option value="all">All Sets ({products.length})</option>
          {useMemo(() => {
            const sorted = [...products].sort((a, b) => {
              const nameA = (a.nameEn || a.shortNameEn || a.code).toLowerCase();
              const nameB = (b.nameEn || b.shortNameEn || b.code).toLowerCase();
              return nameA.localeCompare(nameB);
            });
            return sorted;
          }, [products]).map((p) => (
            <option key={p.code} value={p.code}>
              {p.code} — {p.shortNameEn || p.nameEn}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by rarity"
          value={rarity}
          onChange={(e) => {
            setRarity(e.target.value);
            setVisibleCount(PAGE_SIZE);
          }}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none"
        >
          <option value="all">All Rarities</option>
          <option value="no-alt-art">No Alternate Art (Base Art Only)</option>
          {RARITY_ORDER.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by card type"
          value={cardType}
          onChange={(e) => {
            setCardType(e.target.value);
            setVisibleCount(PAGE_SIZE);
          }}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none"
        >
          <option value="all">All Types</option>
          <option value="oshi">Oshi Holomem</option>
          <option value="holomem">Holomem</option>
          <option value="support">Support</option>
          <option value="cheer">Cheer</option>
        </select>

        {cardType === 'holomem' && (
          <select
            aria-label="Filter by Holomem Bloom Level"
            value={holomemBloom}
            onChange={(e) => {
              setHolomemBloom(e.target.value as typeof holomemBloom);
              setVisibleCount(PAGE_SIZE);
            }}
            className="rounded-lg border border-sky-300 dark:border-sky-600/60 bg-sky-50 dark:bg-sky-950/40 px-3 py-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300 focus:border-sky-500 focus:outline-none"
          >
            <option value="all">All Bloom Levels</option>
            <option value="debut">Debut</option>
            <option value="1st">1st Bloom</option>
            <option value="2nd">2nd Bloom</option>
            <option value="buzz">Buzz</option>
            <option value="spot">Spot</option>
          </select>
        )}

        {cardType === 'support' && (
          <select
            aria-label="Filter by Support Subtype"
            value={supportCategory}
            onChange={(e) => {
              setSupportCategory(e.target.value as typeof supportCategory);
              setVisibleCount(PAGE_SIZE);
            }}
            className="rounded-lg border border-emerald-300 dark:border-emerald-600/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 focus:border-emerald-500 focus:outline-none"
          >
            <option value="all">All Support Types</option>
            <option value="fan">Fan</option>
            <option value="mascot">Mascot</option>
            <option value="event">Event</option>
            <option value="tool">Tool</option>
            <option value="item">Item</option>
            <option value="staff">Staff</option>
            <option value="limited">Limited</option>
          </select>
        )}

        <select
          aria-label="Filter by color"
          value={color}
          onChange={(e) => {
            setColor(e.target.value);
            setVisibleCount(PAGE_SIZE);
          }}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none"
        >
          <option value="all">All Colors</option>
          {Object.entries(COLOR_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by JP or EN card release"
          value={effectiveEditionAvail}
          disabled={actionEdition !== 'mix'}
          title={
            actionEdition !== 'mix'
              ? `Locked to ${actionEdition} cards by global ${actionEdition} Mode`
              : undefined
          }
          onChange={(e) => {
            const nextVal = e.target.value as typeof editionAvail;
            setEditionAvail(nextVal);
            if (
              (nextVal === 'jp' || nextVal === 'jp-only' || nextVal === 'unreleased-en') &&
              (sortBy === 'en-price-desc' || sortBy === 'en-price-asc')
            ) {
              setSortBy(sortBy === 'en-price-desc' ? 'jp-price-desc' : 'jp-price-asc');
              setMarketFilter('jp');
            } else if (
              (nextVal === 'en' || nextVal === 'en-only' || nextVal === 'unreleased-jp') &&
              (sortBy === 'jp-price-desc' || sortBy === 'jp-price-asc')
            ) {
              setSortBy(sortBy === 'jp-price-desc' ? 'en-price-desc' : 'en-price-asc');
              setMarketFilter('us');
            }
            setVisibleCount(PAGE_SIZE);
          }}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <option value="all">All Editions (JP &amp; EN)</option>
          <option value="jp">JP Cards (incl. Both)</option>
          <option value="en">EN Cards (incl. Both)</option>
          <option value="both">Released in Both JP &amp; EN</option>
          <option value="jp-only">JP Exclusive Only</option>
          <option value="en-only">EN Exclusive Only</option>
          <option value="unreleased">Unreleased (JP or EN Pending)</option>
          <option value="unreleased-en">Unreleased in EN (JP Only / Pending EN)</option>
          <option value="unreleased-jp">Unreleased in JP (EN Only / Pending JP)</option>
        </select>

        <select
          aria-label="Filter by market data"
          value={effectiveMarketFilter}
          onChange={(e) => {
            const nextVal = e.target.value as typeof marketFilter;
            setMarketFilter(nextVal);
            if (nextVal === 'jp' && (sortBy === 'en-price-desc' || sortBy === 'en-price-asc')) {
              setSortBy(sortBy === 'en-price-desc' ? 'jp-price-desc' : 'jp-price-asc');
            } else if (nextVal === 'us' && (sortBy === 'jp-price-desc' || sortBy === 'jp-price-asc')) {
              setSortBy(sortBy === 'jp-price-desc' ? 'en-price-desc' : 'en-price-asc');
            } else if (nextVal === 'both' && (sortBy === 'jp-price-desc' || sortBy === 'jp-price-asc' || sortBy === 'en-price-desc' || sortBy === 'en-price-asc')) {
              setSortBy(sortBy.endsWith('asc') ? 'price-asc' : 'price-desc');
            }
            setVisibleCount(PAGE_SIZE);
          }}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none"
        >
          <option value="priced">Priced Only</option>
          <option value="all">All Variants (incl. Unpriced)</option>
          {actionEdition !== 'EN' && <option value="jp">JP Yuyu-tei Priced</option>}
          {actionEdition !== 'JP' && <option value="us">US TCGplayer Priced</option>}
          {actionEdition === 'mix' && <option value="both">Both JP & US Priced</option>}
        </select>

        <select
          aria-label="Filter by ownership"
          value={ownership}
          onChange={(e) => {
            setOwnership(e.target.value as typeof ownership);
            setVisibleCount(PAGE_SIZE);
          }}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none"
        >
          <option value="all">All Ownership</option>
          <option value="owned">In My Portfolio</option>
          <option value="not-owned">Not Owned Yet</option>
          <option value="wishlisted">Wishlisted</option>
        </select>

        <div className="ml-auto flex items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white px-2 py-1.5 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
          <select
            aria-label="Sort cards"
            value={sortBy}
            onChange={(e) => handleSortChange(e.target.value as SortOption)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option value="number-rarity">Card Number → Rarity</option>
            <option value="price-desc">Price (Active IDR): High → Low</option>
            <option value="price-asc">Price (Active IDR): Low → High</option>
            <option value="jp-price-desc">JP → IDR Price: High → Low</option>
            <option value="jp-price-asc">JP → IDR Price: Low → High</option>
            <option value="en-price-desc">EN → IDR Price: High → Low</option>
            <option value="en-price-asc">EN → IDR Price: Low → High</option>
            <option value="rarity-desc">Rarity: Highest First</option>
            <option value="spread-desc">JP/US Spread: Largest</option>
            <option value="number-asc">Card Number: A → Z</option>
          </select>
        </div>
      </div>

      {/* Results View */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] py-16 px-6 text-center">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No matching cards found
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Try clearing your search term or switching Market filter to All Variants.
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="mt-4 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {visibleItems.map(({ variant, prices }) => {
            const ownedInfo = ownedCountsByVariant.get(variant.id);
            const wishInfo = wishlistCountsByVariant.get(variant.id);
            const ownedJp = ownedInfo?.jp ?? 0;
            const ownedEn = ownedInfo?.en ?? 0;
            const wishJp = wishInfo?.jp ?? 0;
            const wishEn = wishInfo?.en ?? 0;
            const displayedArtEd: 'JP' | 'EN' =
              preferredLang === 'en'
                ? variant.imgEn
                  ? 'EN'
                  : 'JP'
                : variant.imgJp
                ? 'JP'
                : 'EN';
            const canAddJp = isVariantAvailableInEdition(variant, 'JP');
            const canAddEn = isVariantAvailableInEdition(variant, 'EN');
            return (
              <article
                key={variant.id}
                onClick={() => onSelectCard(variant)}
                className="group flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden hover:border-sky-500/70 transition-colors cursor-pointer"
              >
                <div className="relative aspect-[5/7] w-full overflow-hidden bg-slate-100 dark:bg-slate-900">
                  <CardImage
                    variant={variant}
                    preferredLang={preferredLang}
                    className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
                  />

                  {/* Bottom-Right: Rarity + Edition Flag */}
                  <div className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1">
                    <RarityBadge rarity={variant.rarity} size="sm" variant="solid" />
                    <EditionBadge edition={displayedArtEd} size="xs" variant="solid" />
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-2.5 gap-2">
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-slate-950 dark:text-slate-100 line-clamp-1">
                      {variant.nameEn}
                    </h3>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span className="truncate">{variant.cardNumber}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <CardAvailabilityBadges variant={variant} size="xs" />
                        {variant.isCustomImport && (
                          <span className="rounded bg-sky-500/15 px-1 py-0.5 text-[9px] font-sans font-semibold text-sky-600 dark:text-sky-400">
                            Custom
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="border-t border-slate-100 dark:border-slate-800/80 pt-1.5 space-y-0.5">
                      {activePriceHighlight === 'both' ? (
                        <div className="space-y-1">
                          <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                              JP{' '}
                              {currencyPrefs.visible.jpy
                                ? formatJpy(prices.jpJpy)
                                : currencyPrefs.visible.usd
                                  ? formatIdrInCurrency(prices.jpIdr, 'usd', rates)
                                  : ''}
                            </span>
                            {currencyPrefs.visible.idr && (
                              <span className="text-xs font-bold text-slate-950 dark:text-white">
                                {formatIdr(prices.jpIdr)}
                              </span>
                            )}
                          </div>
                          <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                            <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                              EN{' '}
                              {currencyPrefs.visible.usd
                                ? formatUsd(prices.usUsd)
                                : currencyPrefs.visible.jpy
                                  ? formatIdrInCurrency(prices.usIdr, 'jpy', rates)
                                  : ''}
                            </span>
                            {currencyPrefs.visible.idr && (
                              <span className="text-xs font-bold text-slate-950 dark:text-white">
                                {formatIdr(prices.usIdr)}
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        (() => {
                          const activeIdr =
                            activePriceHighlight === 'en'
                              ? prices.usIdr ?? prices.primaryIdr
                              : prices.jpIdr ?? prices.primaryIdr;
                          const primaryVal =
                            currencyPrefs.primary === 'idr'
                              ? activeIdr
                              : currencyPrefs.primary === 'jpy'
                                ? activePriceHighlight === 'jp' && prices.jpJpy !== null
                                  ? prices.jpJpy
                                  : activeIdr !== null && rates.jpRate > 0
                                    ? activeIdr / rates.jpRate
                                    : prices.jpJpy
                                : activePriceHighlight === 'en' && prices.usUsd !== null
                                  ? prices.usUsd
                                  : activeIdr !== null && rates.usRate > 0
                                    ? activeIdr / rates.usRate
                                    : prices.usUsd;
                          const secondaryList = orderedCurrencies.slice(1);
                          return (
                            <>
                              <div className="font-mono text-sm font-bold tabular-nums text-slate-950 dark:text-white">
                                {formatCurrencyAmount(primaryVal, currencyPrefs.primary)}
                              </div>
                              {secondaryList.length > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-x-1 font-mono text-[10px] tabular-nums">
                                  {secondaryList.map((code) => {
                                    if (code === 'idr') {
                                      return (
                                        <span
                                          key={code}
                                          className="text-slate-500 dark:text-slate-400 font-semibold"
                                        >
                                          {formatIdr(activeIdr)}
                                        </span>
                                      );
                                    }
                                    if (code === 'jpy') {
                                      return (
                                        <span
                                          key={code}
                                          className={
                                            highlightJp
                                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                              : 'text-slate-400 dark:text-slate-600 opacity-45 font-normal'
                                          }
                                        >
                                          JP {formatJpy(prices.jpJpy)}
                                        </span>
                                      );
                                    }
                                    return (
                                      <span
                                        key={code}
                                        className={
                                          highlightEn
                                            ? 'text-blue-600 dark:text-blue-400 font-semibold'
                                            : 'text-slate-400 dark:text-slate-600 opacity-45 font-normal'
                                        }
                                      >
                                        EN {formatUsd(prices.usUsd)}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </>
                          );
                        })()
                      )}
                    </div>

                    {/* Owned & Wishlist Copy Tallies (inline editable per JP/EN flag) */}
                    <div
                      className="space-y-1.5 border-t border-slate-100 dark:border-slate-800/80 pt-1.5 font-mono text-[10px] tabular-nums"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="space-y-1">
                        <div className="text-[9px] font-sans font-semibold uppercase tracking-wider leading-none text-emerald-600/85 dark:text-emerald-400/85">
                          Owned
                        </div>
                        <div className={`grid ${actionEdition === 'mix' ? 'grid-cols-2' : 'grid-cols-1'} gap-1`}>
                          {actionEdition !== 'EN' && (
                          <div
                            title={
                              canAddJp
                                ? `JP owned: ${ownedJp}`
                                : ownedJp > 0
                                  ? `JP owned: ${ownedJp}`
                                  : 'Not available in JP variant'
                            }
                            className={`flex min-w-0 items-center justify-between gap-0.5 overflow-hidden rounded-md border pl-1 pr-0.5 py-0.5 ${
                              ownedJp > 0
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold'
                                : !canAddJp
                                  ? 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/50 dark:bg-slate-900/30 text-slate-400 opacity-45'
                                  : 'border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <JapanFlagIcon className="h-2.5 w-[15px] shrink-0 rounded-[1px] ring-1 ring-black/15" />
                            <div className="inline-flex shrink-0 items-center">
                              {ownedJp > 0 && (
                                <button
                                  type="button"
                                  aria-label={`Decrease JP owned amount of ${variant.nameEn}`}
                                  onClick={() =>
                                    onSetPortfolioQuantity(
                                      variant,
                                      Math.max(0, ownedJp - 1),
                                      'JP',
                                      true
                                    )
                                  }
                                  className="flex h-4 w-3.5 shrink-0 items-center justify-center rounded hover:bg-emerald-500/20 cursor-pointer"
                                >
                                  <Minus className="h-2.5 w-2.5" />
                                </button>
                              )}
                              <span className="min-w-[10px] px-0.5 text-center">{ownedJp}</span>
                              <button
                                type="button"
                                disabled={!canAddJp}
                                title={!canAddJp ? 'Not available in JP variant' : undefined}
                                aria-label={`Increase JP owned amount of ${variant.nameEn}`}
                                onClick={() => {
                                  if (!canAddJp) return;
                                  onSetPortfolioQuantity(
                                    variant,
                                    Math.min(999, ownedJp + 1),
                                    'JP',
                                    true
                                  );
                                }}
                                className="flex h-4 w-3.5 shrink-0 items-center justify-center rounded hover:bg-emerald-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Plus className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          </div>
                          )}

                          {actionEdition !== 'JP' && (
                          <div
                            title={
                              canAddEn
                                ? `EN owned: ${ownedEn}`
                                : ownedEn > 0
                                  ? `EN owned: ${ownedEn}`
                                  : 'Not available in EN variant'
                            }
                            className={`flex min-w-0 items-center justify-between gap-0.5 overflow-hidden rounded-md border pl-1 pr-0.5 py-0.5 ${
                              ownedEn > 0
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold'
                                : !canAddEn
                                  ? 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/50 dark:bg-slate-900/30 text-slate-400 opacity-45'
                                  : 'border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <UsUkFlagIcon className="h-2.5 w-[15px] shrink-0 rounded-[1px] ring-1 ring-black/15" />
                            <div className="inline-flex shrink-0 items-center">
                              {ownedEn > 0 && (
                                <button
                                  type="button"
                                  aria-label={`Decrease EN owned amount of ${variant.nameEn}`}
                                  onClick={() =>
                                    onSetPortfolioQuantity(
                                      variant,
                                      Math.max(0, ownedEn - 1),
                                      'EN',
                                      true
                                    )
                                  }
                                  className="flex h-4 w-3.5 shrink-0 items-center justify-center rounded hover:bg-emerald-500/20 cursor-pointer"
                                >
                                  <Minus className="h-2.5 w-2.5" />
                                </button>
                              )}
                              <span className="min-w-[10px] px-0.5 text-center">{ownedEn}</span>
                              <button
                                type="button"
                                disabled={!canAddEn}
                                title={!canAddEn ? 'Not available in EN variant' : undefined}
                                aria-label={`Increase EN owned amount of ${variant.nameEn}`}
                                onClick={() => {
                                  if (!canAddEn) return;
                                  onSetPortfolioQuantity(
                                    variant,
                                    Math.min(999, ownedEn + 1),
                                    'EN',
                                    true
                                  );
                                }}
                                className="flex h-4 w-3.5 shrink-0 items-center justify-center rounded hover:bg-emerald-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Plus className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          </div>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-1 text-[9px] font-sans font-semibold uppercase tracking-wider leading-none text-rose-600/85 dark:text-rose-400/85">
                          <Heart className="h-2.5 w-2.5 fill-current" />
                          <span>Wish</span>
                        </div>
                        <div className={`grid ${actionEdition === 'mix' ? 'grid-cols-2' : 'grid-cols-1'} gap-1`}>
                          {actionEdition !== 'EN' && (
                          <div
                            title={
                              canAddJp
                                ? `JP wishlisted: ${wishJp}`
                                : wishJp > 0
                                  ? `JP wishlisted: ${wishJp}`
                                  : 'Not available in JP variant'
                            }
                            className={`flex min-w-0 items-center justify-between gap-0.5 overflow-hidden rounded-md border pl-1 pr-0.5 py-0.5 ${
                              wishJp > 0
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-bold'
                                : !canAddJp
                                  ? 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/50 dark:bg-slate-900/30 text-slate-400 opacity-45'
                                  : 'border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <JapanFlagIcon className="h-2.5 w-[15px] shrink-0 rounded-[1px] ring-1 ring-black/15" />
                            <div className="inline-flex shrink-0 items-center">
                              {wishJp > 0 && (
                                <button
                                  type="button"
                                  aria-label={`Decrease JP wishlist amount of ${variant.nameEn}`}
                                  onClick={() =>
                                    onSetWishlistQuantity(
                                      variant,
                                      Math.max(0, wishJp - 1),
                                      'JP',
                                      true
                                    )
                                  }
                                  className="flex h-4 w-3.5 shrink-0 items-center justify-center rounded hover:bg-rose-500/20 cursor-pointer"
                                >
                                  <Minus className="h-2.5 w-2.5" />
                                </button>
                              )}
                              <span className="min-w-[10px] px-0.5 text-center">{wishJp}</span>
                              <button
                                type="button"
                                disabled={!canAddJp || wishJp >= 50}
                                title={
                                  !canAddJp
                                    ? 'Not available in JP variant'
                                    : wishJp >= 50
                                      ? 'Maximum 50 copies per wishlist'
                                      : undefined
                                }
                                aria-label={`Increase JP wishlist amount of ${variant.nameEn}`}
                                onClick={() => {
                                  if (!canAddJp || wishJp >= 50) return;
                                  onSetWishlistQuantity(
                                    variant,
                                    Math.min(50, wishJp + 1),
                                    'JP',
                                    true
                                  );
                                }}
                                className="flex h-4 w-3.5 shrink-0 items-center justify-center rounded hover:bg-rose-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Plus className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          </div>
                          )}

                          {actionEdition !== 'JP' && (
                          <div
                            title={
                              canAddEn
                                ? `EN wishlisted: ${wishEn}`
                                : wishEn > 0
                                  ? `EN wishlisted: ${wishEn}`
                                  : 'Not available in EN variant'
                            }
                            className={`flex min-w-0 items-center justify-between gap-0.5 overflow-hidden rounded-md border pl-1 pr-0.5 py-0.5 ${
                              wishEn > 0
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-bold'
                                : !canAddEn
                                  ? 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/50 dark:bg-slate-900/30 text-slate-400 opacity-45'
                                  : 'border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <UsUkFlagIcon className="h-2.5 w-[15px] shrink-0 rounded-[1px] ring-1 ring-black/15" />
                            <div className="inline-flex shrink-0 items-center">
                              {wishEn > 0 && (
                                <button
                                  type="button"
                                  aria-label={`Decrease EN wishlist amount of ${variant.nameEn}`}
                                  onClick={() =>
                                    onSetWishlistQuantity(
                                      variant,
                                      Math.max(0, wishEn - 1),
                                      'EN',
                                      true
                                    )
                                  }
                                  className="flex h-4 w-3.5 shrink-0 items-center justify-center rounded hover:bg-rose-500/20 cursor-pointer"
                                >
                                  <Minus className="h-2.5 w-2.5" />
                                </button>
                              )}
                              <span className="min-w-[10px] px-0.5 text-center">{wishEn}</span>
                              <button
                                type="button"
                                disabled={!canAddEn || wishEn >= 50}
                                title={
                                  !canAddEn
                                    ? 'Not available in EN variant'
                                    : wishEn >= 50
                                      ? 'Maximum 50 copies per wishlist'
                                      : undefined
                                }
                                aria-label={`Increase EN wishlist amount of ${variant.nameEn}`}
                                onClick={() => {
                                  if (!canAddEn || wishEn >= 50) return;
                                  onSetWishlistQuantity(
                                    variant,
                                    Math.min(50, wishEn + 1),
                                    'EN',
                                    true
                                  );
                                }}
                                className="flex h-4 w-3.5 shrink-0 items-center justify-center rounded hover:bg-rose-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Plus className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-4 pr-2">Card</th>
                <th className="py-3 px-2">Set / Editions</th>
                <th className="py-3 px-2 text-center">My Tally</th>
                {actionEdition !== 'EN' && currencyPrefs.visible.jpy && (
                  <th
                    className={`py-3 px-2 text-right ${
                      highlightJp
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-400 dark:text-slate-600 opacity-45'
                    }`}
                  >
                    JP (Yuyu-tei)
                  </th>
                )}
                {actionEdition !== 'EN' && currencyPrefs.visible.idr && (
                  <th
                    className={`py-3 px-2 text-right ${
                      highlightJp ? '' : 'text-slate-400 dark:text-slate-600 opacity-45'
                    }`}
                  >
                    JP → IDR
                  </th>
                )}
                {actionEdition !== 'JP' && currencyPrefs.visible.usd && (
                  <th
                    className={`py-3 px-2 text-right ${
                      highlightEn
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-400 dark:text-slate-600 opacity-45'
                    }`}
                  >
                    EN (TCGplayer)
                  </th>
                )}
                {actionEdition !== 'JP' && currencyPrefs.visible.idr && (
                  <th
                    className={`py-3 px-2 text-right ${
                      highlightEn ? '' : 'text-slate-400 dark:text-slate-600 opacity-45'
                    }`}
                  >
                    EN → IDR
                  </th>
                )}
                <th className="py-3 pl-2 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {visibleItems.map(({ variant, prices }) => {
                const ownedInfo = ownedCountsByVariant.get(variant.id);
                const wishInfo = wishlistCountsByVariant.get(variant.id);
                const ownedCount = ownedInfo?.total ?? 0;
                const ownedJp = ownedInfo?.jp ?? 0;
                const ownedEn = ownedInfo?.en ?? 0;
                const wishCount = wishInfo?.total ?? 0;
                const wishJp = wishInfo?.jp ?? 0;
                const wishEn = wishInfo?.en ?? 0;
                const isOwned = ownedCount > 0;
                const isWished = wishCount > 0;
                const actionEdition = resolveCardActionEdition(variant);
                const canAddVariant = isVariantAvailableInEdition(variant, actionEdition);
                const canAddJp = isVariantAvailableInEdition(variant, 'JP');
                const canAddEn = isVariantAvailableInEdition(variant, 'EN');
                const unavailableReason = `Not available in ${actionEdition} variant`;
                return (
                  <tr
                    key={variant.id}
                    onClick={() => onSelectCard(variant)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 pl-4 pr-2">
                      <div className="flex items-center gap-3">
                        <CardImage
                          variant={variant}
                          preferredLang={preferredLang}
                          compact
                          className="h-11 w-8 rounded-xs shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-950 dark:text-slate-100 truncate max-w-[220px]">
                            {variant.nameEn}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{variant.cardNumber}</span>
                            <RarityBadge rarity={variant.rarity} size="xs" />
                            <span
                              className={`inline-block h-2 w-2 rounded-full ${
                                COLOR_DOT_STYLES[variant.colors[0]] || 'bg-slate-400'
                              }`}
                            />
                            {variant.isCustomImport && (
                              <span className="rounded bg-sky-500/15 px-1 py-0.5 text-[9px] font-sans font-semibold text-sky-600 dark:text-sky-400">
                                Custom
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-slate-800 dark:text-slate-200">
                          {variant.setCode}
                        </span>
                        <CardAvailabilityBadges variant={variant} size="xs" />
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {variant.cardTypeLabel}
                      </div>
                    </td>
                    <td
                      className="py-2.5 px-2 text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex flex-col items-start gap-1 font-mono text-[11px] tabular-nums">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="w-9 text-left font-sans text-[9px] font-semibold uppercase tracking-wider text-emerald-600/85 dark:text-emerald-400/85">
                            Own
                          </span>
                          <div
                            title={canAddJp ? `JP owned: ${ownedJp}` : 'Not available in JP variant'}
                            className={`inline-flex items-center gap-1 overflow-hidden rounded-md border px-1.5 py-0.5 ${
                              ownedJp > 0
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold'
                                : !canAddJp
                                  ? 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-45'
                                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <JapanFlagIcon className="h-2.5 w-[15px] shrink-0 rounded-[1px] ring-1 ring-black/15" />
                            {ownedJp > 0 && (
                              <button
                                type="button"
                                aria-label={`Decrease JP owned amount of ${variant.nameEn}`}
                                onClick={() =>
                                  onSetPortfolioQuantity(variant, Math.max(0, ownedJp - 1), 'JP', true)
                                }
                                className="flex h-4 w-4 items-center justify-center rounded hover:bg-emerald-500/20 cursor-pointer"
                              >
                                <Minus className="h-2.5 w-2.5" />
                              </button>
                            )}
                            <span className="min-w-[12px] text-center">{ownedJp}</span>
                            <button
                              type="button"
                              disabled={!canAddJp}
                              title={!canAddJp ? 'Not available in JP variant' : undefined}
                              aria-label={`Increase JP owned amount of ${variant.nameEn}`}
                              onClick={() => {
                                if (!canAddJp) return;
                                onSetPortfolioQuantity(variant, Math.min(999, ownedJp + 1), 'JP', true);
                              }}
                              className="flex h-4 w-4 items-center justify-center rounded hover:bg-emerald-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Plus className="h-2.5 w-2.5" />
                            </button>
                          </div>

                          <div
                            title={canAddEn ? `EN owned: ${ownedEn}` : 'Not available in EN variant'}
                            className={`inline-flex items-center gap-1 overflow-hidden rounded-md border px-1.5 py-0.5 ${
                              ownedEn > 0
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold'
                                : !canAddEn
                                  ? 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-45'
                                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <UsUkFlagIcon className="h-2.5 w-[15px] shrink-0 rounded-[1px] ring-1 ring-black/15" />
                            {ownedEn > 0 && (
                              <button
                                type="button"
                                aria-label={`Decrease EN owned amount of ${variant.nameEn}`}
                                onClick={() =>
                                  onSetPortfolioQuantity(variant, Math.max(0, ownedEn - 1), 'EN', true)
                                }
                                className="flex h-4 w-4 items-center justify-center rounded hover:bg-emerald-500/20 cursor-pointer"
                              >
                                <Minus className="h-2.5 w-2.5" />
                              </button>
                            )}
                            <span className="min-w-[12px] text-center">{ownedEn}</span>
                            <button
                              type="button"
                              disabled={!canAddEn}
                              title={!canAddEn ? 'Not available in EN variant' : undefined}
                              aria-label={`Increase EN owned amount of ${variant.nameEn}`}
                              onClick={() => {
                                if (!canAddEn) return;
                                onSetPortfolioQuantity(variant, Math.min(999, ownedEn + 1), 'EN', true);
                              }}
                              className="flex h-4 w-4 items-center justify-center rounded hover:bg-emerald-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Plus className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        </div>

                        <div className="inline-flex items-center gap-1.5">
                          <span className="inline-flex w-9 items-center gap-0.5 text-left font-sans text-[9px] font-semibold uppercase tracking-wider text-rose-600/85 dark:text-rose-400/85">
                            <Heart className="h-2.5 w-2.5 fill-current shrink-0" />
                            <span>Wish</span>
                          </span>
                          <div
                            title={canAddJp ? `JP wishlisted: ${wishJp}` : 'Not available in JP variant'}
                            className={`inline-flex items-center gap-1 overflow-hidden rounded-md border px-1.5 py-0.5 ${
                              wishJp > 0
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-bold'
                                : !canAddJp
                                  ? 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-45'
                                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <JapanFlagIcon className="h-2.5 w-[15px] shrink-0 rounded-[1px] ring-1 ring-black/15" />
                            {wishJp > 0 && (
                              <button
                                type="button"
                                aria-label={`Decrease JP wishlist amount of ${variant.nameEn}`}
                                onClick={() =>
                                  onSetWishlistQuantity(variant, Math.max(0, wishJp - 1), 'JP', true)
                                }
                                className="flex h-4 w-4 items-center justify-center rounded hover:bg-rose-500/20 cursor-pointer"
                              >
                                <Minus className="h-2.5 w-2.5" />
                              </button>
                            )}
                            <span className="min-w-[12px] text-center">{wishJp}</span>
                            <button
                              type="button"
                              disabled={!canAddJp || wishJp >= 50}
                              title={
                                !canAddJp
                                  ? 'Not available in JP variant'
                                  : wishJp >= 50
                                    ? 'Maximum 50 copies per wishlist'
                                    : undefined
                              }
                              aria-label={`Increase JP wishlist amount of ${variant.nameEn}`}
                              onClick={() => {
                                if (!canAddJp || wishJp >= 50) return;
                                onSetWishlistQuantity(variant, Math.min(50, wishJp + 1), 'JP', true);
                              }}
                              className="flex h-4 w-4 items-center justify-center rounded hover:bg-rose-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Plus className="h-2.5 w-2.5" />
                            </button>
                          </div>

                          <div
                            title={canAddEn ? `EN wishlisted: ${wishEn}` : 'Not available in EN variant'}
                            className={`inline-flex items-center gap-1 overflow-hidden rounded-md border px-1.5 py-0.5 ${
                              wishEn > 0
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-bold'
                                : !canAddEn
                                  ? 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-45'
                                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <UsUkFlagIcon className="h-2.5 w-[15px] shrink-0 rounded-[1px] ring-1 ring-black/15" />
                            {wishEn > 0 && (
                              <button
                                type="button"
                                aria-label={`Decrease EN wishlist amount of ${variant.nameEn}`}
                                onClick={() =>
                                  onSetWishlistQuantity(variant, Math.max(0, wishEn - 1), 'EN', true)
                                }
                                className="flex h-4 w-4 items-center justify-center rounded hover:bg-rose-500/20 cursor-pointer"
                              >
                                <Minus className="h-2.5 w-2.5" />
                              </button>
                            )}
                            <span className="min-w-[12px] text-center">{wishEn}</span>
                            <button
                              type="button"
                              disabled={!canAddEn || wishEn >= 50}
                              title={
                                !canAddEn
                                  ? 'Not available in EN variant'
                                  : wishEn >= 50
                                    ? 'Maximum 50 copies per wishlist'
                                    : undefined
                              }
                              aria-label={`Increase EN wishlist amount of ${variant.nameEn}`}
                              onClick={() => {
                                if (!canAddEn || wishEn >= 50) return;
                                onSetWishlistQuantity(variant, Math.min(50, wishEn + 1), 'EN', true);
                              }}
                              className="flex h-4 w-4 items-center justify-center rounded hover:bg-rose-500/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Plus className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </td>
                    {actionEdition !== 'EN' && currencyPrefs.visible.jpy && (
                      <td
                        className={`py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                          highlightJp
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-slate-400 dark:text-slate-600 opacity-45'
                        }`}
                      >
                        {formatJpy(prices.jpJpy)}
                      </td>
                    )}
                    {actionEdition !== 'EN' && currencyPrefs.visible.idr && (
                      <td
                        className={`py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                          highlightJp
                            ? 'font-semibold text-slate-950 dark:text-white'
                            : 'text-slate-400 dark:text-slate-600 opacity-45'
                        }`}
                      >
                        {formatIdr(prices.jpIdr)}
                      </td>
                    )}
                    {actionEdition !== 'JP' && currencyPrefs.visible.usd && (
                      <td
                        className={`py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                          highlightEn
                            ? 'text-blue-700 dark:text-blue-300'
                            : 'text-slate-400 dark:text-slate-600 opacity-45'
                        }`}
                      >
                        {formatUsd(prices.usUsd)}
                      </td>
                    )}
                    {actionEdition !== 'JP' && currencyPrefs.visible.idr && (
                      <td
                        className={`py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                          highlightEn
                            ? 'font-semibold text-slate-950 dark:text-white'
                            : 'text-slate-400 dark:text-slate-600 opacity-45'
                        }`}
                      >
                        {formatIdr(prices.usIdr)}
                      </td>
                    )}
                    <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!isWished && !canAddVariant}
                          title={!isWished && !canAddVariant ? unavailableReason : undefined}
                          aria-label={
                            !isWished && !canAddVariant ? unavailableReason : 'Toggle wishlist'
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isWished && !canAddVariant) return;
                            onToggleWishlist(variant, actionEdition);
                          }}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors ${
                            isWished
                              ? 'border-rose-500 bg-rose-500/10 text-rose-500 cursor-pointer'
                              : !canAddVariant
                                ? 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-40 cursor-not-allowed'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500 cursor-pointer'
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${isWished ? 'fill-current' : ''}`} />
                        </button>
                        {isOwned ? (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center rounded-md border border-emerald-500/40 bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 overflow-hidden"
                          >
                            <button
                              type="button"
                              aria-label="Decrease portfolio quantity"
                              onClick={() =>
                                onSetPortfolioQuantity(
                                  variant,
                                  Math.max(0, ownedCount - 1),
                                  actionEdition
                                )
                              }
                              className="inline-flex h-7 w-7 items-center justify-center hover:bg-emerald-500/20 transition-colors cursor-pointer"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <input
                              type="number"
                              min={0}
                              max={999}
                              aria-label="Portfolio quantity"
                              value={ownedCount}
                              onChange={(e) => {
                                const parsed = parseInt(e.target.value, 10);
                                const next = Number.isFinite(parsed)
                                  ? Math.max(0, Math.min(999, parsed))
                                  : 0;
                                if (next > ownedCount && !canAddVariant) return;
                                onSetPortfolioQuantity(variant, next, actionEdition);
                              }}
                              className="w-10 bg-transparent text-center font-mono text-[11px] font-bold tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <button
                              type="button"
                              disabled={!canAddVariant}
                              title={!canAddVariant ? unavailableReason : undefined}
                              aria-label="Increase portfolio quantity"
                              onClick={() => {
                                if (!canAddVariant) return;
                                onSetPortfolioQuantity(
                                  variant,
                                  Math.min(999, ownedCount + 1),
                                  actionEdition
                                );
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center hover:bg-emerald-500/20 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAddVariant}
                            title={!canAddVariant ? unavailableReason : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!canAddVariant) return;
                              onSetPortfolioQuantity(variant, 1, actionEdition);
                            }}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                              canAddVariant
                                ? 'cursor-pointer bg-sky-600 hover:bg-sky-700 text-white'
                                : 'cursor-not-allowed bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-500 opacity-60'
                            }`}
                          >
                            <Plus className="h-3 w-3" />
                            <span>{canAddVariant ? 'Add' : 'N/A'}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Load More Pagination */}
      {visibleCount < filtered.length && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-6 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Load More ({(filtered.length - visibleCount).toLocaleString()} remaining)
          </button>
        </div>
      )}
        </>
      )}
    </div>
  );
}
