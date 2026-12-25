import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CopyPlus,
  Folder,
  Grid3x3,
  Heart,
  Layers,
  LayoutGrid,
  List,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Table2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_FOLDER_ID,
  SOLD_FOLDER_ID,
  STAPLES_FOLDER_ID,
  type CardCategory,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type PortfolioFolder,
  type PortfolioViewMode,
  type ProductInfo,
  type WishlistItem,
} from '../types';
import { useCurrency } from '../context/CurrencyContext';
import {
  COLOR_LABELS,
  RARITY_ORDER,
  RARITY_RANK,
  compareCardsByNumberThenRarity,
  computeVariantPrices,
  formatIdr,
  formatJpy,
  formatUsd,
  type CurrencyCode,
  type CurrencyDisplayPrefs,
  type VariantPriceSummary,
} from '../utils/pricing';
import { formatFolderPath } from '../utils/folderTree';
import {
  matchesHolomemBloomFilter,
  matchesSupportSubtypeFilter,
  type HolomemBloomFilter,
  type SupportSubtypeFilter,
} from '../utils/cardFilters';
import {
  EditionBadge,
  RarityBadge,
  getVariantAvailability,
  isVariantAvailableInEdition,
} from './CardBadges';
import { CardImage } from './CardImage';
import { CurrencySelector } from './CurrencySelector';
import { FOLDER_TOOLTIPS, HelpTooltip } from './HelpTooltip';
import { NumericInput } from './NumericInput';

interface WishlistViewProps {
  wishlist: WishlistItem[];
  folders: PortfolioFolder[];
  variants: CardVariant[];
  products?: ProductInfo[];
  variantMap: Map<string, CardVariant>;
  ownedVariantIds?: Set<string>;
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  onSelectCard: (variant: CardVariant) => void;
  onRunUndoableBatch?: (label: string, fn: () => void) => void;
  onUpsertWishlistCards: (
    entries: Array<{
      variantId: string;
      edition: CardEdition;
      quantity: number;
      folderId?: string;
    }>
  ) => void;
  onUpdateWishlist: (
    wishlistId: string,
    patch: Partial<Omit<WishlistItem, 'id' | 'variantId'>>
  ) => void;
  onMoveWishlistToFolder: (wishlistId: string, targetFolderId: string) => void;
  onDuplicateWishlistToFolder: (wishlistId: string, targetFolderId: string) => void;
  onRemoveWishlist: (wishlistId: string) => void;
  onAcquireCopies: (
    wishlistItem: WishlistItem,
    variant: CardVariant,
    unitPriceIdr: number,
    count: number
  ) => void;
  onOpenMarket: () => void;
}

type WishlistCurrency = CurrencyCode;

type WishlistSortMode =
  | 'number-rarity'
  | 'value-desc'
  | 'value-asc'
  | 'jp-price-desc'
  | 'jp-price-asc'
  | 'en-price-desc'
  | 'en-price-asc'
  | 'rarity-desc'
  | 'spread-desc'
  | 'qty-desc'
  | 'name-asc';

type EditionReleaseFilter =
  | 'all'
  | 'jp'
  | 'en'
  | 'both'
  | 'jp-only'
  | 'en-only'
  | 'unreleased'
  | 'unreleased-en'
  | 'unreleased-jp';

type MarketPriceFilter = 'all' | 'priced' | 'jp' | 'us' | 'both';
type OwnershipFilter = 'all' | 'owned' | 'not-owned';
type TargetStatusFilter = 'all' | 'hit' | 'above' | 'unset';

interface BaseWishlistRow {
  item: WishlistItem;
  effectiveFolderId: string;
  folder: PortfolioFolder | null;
  folderPath: string;
  variant: CardVariant;
  prices: VariantPriceSummary;
  unitMarketIdr: number;
  qty: number;
  totalMarketIdr: number;
  targetIdr: number | null;
  isHit: boolean;
  gapIdr: number | null;
}

interface DisplayWishlistRow {
  rowKey: string;
  item: WishlistItem;
  effectiveFolderId: string;
  folder: PortfolioFolder | null;
  folderPath: string;
  sourceRows: BaseWishlistRow[];
  isCombined: boolean;
  variant: CardVariant;
  prices: VariantPriceSummary;
  unitMarketIdr: number;
  qty: number;
  totalMarketIdr: number;
  displayUnit: number;
  displayTotal: number;
  targetIdr: number | null;
  isHit: boolean;
  gapIdr: number | null;
  isOwnedInPortfolio: boolean;
}

const WISHLIST_VIEW_MODE_KEY = 'holotell_wishlist_view_mode_v1';
const WISHLIST_COMBINE_KEY = 'holotell_wishlist_combine_v1';
const WISHLIST_GROUP_CAT_KEY = 'holotell_wishlist_group_category_v1';
const BINDER_PAGE_SIZE = 9;
const EMPTY_OWNED_SET = new Set<string>();
const EMPTY_PRODUCTS: ProductInfo[] = [];

const VIEW_MODES: Array<{
  id: PortfolioViewMode;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'grid', label: 'Grid', icon: LayoutGrid },
  { id: 'binder', label: 'Binder', icon: BookOpen },
  { id: 'compact', label: 'Compact', icon: Grid3x3 },
  { id: 'list', label: 'List', icon: List },
  { id: 'table', label: 'Table', icon: Table2 },
];

const WISHLIST_SECTIONS: Array<{
  key: CardCategory;
  label: string;
  hint: string;
}> = [
  { key: 'oshi', label: 'Oshi Card', hint: 'Oshi leader cards' },
  { key: 'holomem', label: 'Holomem', hint: 'Debut, 1st, 2nd, Buzz & Spot Holomem' },
  { key: 'support', label: 'Support', hint: 'Staff, Item, Event, Tool, Mascot & Fan' },
  { key: 'cheer', label: 'Cheer', hint: 'Cheer deck cards' },
];

function readSavedWishlistViewMode(): PortfolioViewMode {
  try {
    const saved = window.localStorage.getItem(WISHLIST_VIEW_MODE_KEY);
    if (
      saved === 'grid' ||
      saved === 'binder' ||
      saved === 'compact' ||
      saved === 'list' ||
      saved === 'table'
    ) {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'table';
}

function readSavedBool(key: string, fallback: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(key);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // Ignore storage access errors
  }
  return fallback;
}

function getUnitDisplayAmount(
  unitMarketIdr: number,
  prices: VariantPriceSummary,
  edition: CardEdition,
  currency: WishlistCurrency,
  rates: ExchangeRates
): number {
  if (currency === 'idr') return unitMarketIdr;
  if (currency === 'jpy') {
    if (edition === 'JP' && prices.jpJpy !== null) return prices.jpJpy;
    if (unitMarketIdr > 0 && rates.jpRate > 0) return unitMarketIdr / rates.jpRate;
    return prices.jpJpy ?? 0;
  }
  if (edition === 'EN' && prices.usUsd !== null) return prices.usUsd;
  if (unitMarketIdr > 0 && rates.usRate > 0) return unitMarketIdr / rates.usRate;
  return prices.usUsd ?? 0;
}

function convertIdrAmount(
  idrValue: number | null,
  currency: WishlistCurrency,
  rates: ExchangeRates
): number | null {
  if (idrValue === null || !Number.isFinite(idrValue)) return null;
  if (currency === 'idr') return idrValue;
  if (currency === 'jpy') return rates.jpRate > 0 ? idrValue / rates.jpRate : null;
  return rates.usRate > 0 ? idrValue / rates.usRate : null;
}

function formatMoney(
  value: number | null | undefined,
  currency: WishlistCurrency,
  compact = false
): string {
  if (currency === 'idr') return formatIdr(value, compact);
  if (currency === 'jpy') return formatJpy(value);
  return formatUsd(value);
}

interface WishlistBinderSectionProps {
  rows: DisplayWishlistRow[];
  currencyPrefs: CurrencyDisplayPrefs;
  orderedCurrencies: WishlistCurrency[];
  combineCards: boolean;
  onSelectCard: (variant: CardVariant) => void;
  onAcquireOne: (row: DisplayWishlistRow) => void;
  resetToken: string;
}

function WishlistBinderSection({
  rows,
  currencyPrefs,
  orderedCurrencies,
  combineCards,
  onSelectCard,
  onAcquireOne,
  resetToken,
}: WishlistBinderSectionProps) {
  const currency = currencyPrefs.primary;
  const secondaryCodes = orderedCurrencies.slice(1);
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [resetToken, rows.length]);

  const totalPages = Math.max(1, Math.ceil(rows.length / BINDER_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const currentSlice = rows.slice(
    safePage * BINDER_PAGE_SIZE,
    (safePage + 1) * BINDER_PAGE_SIZE
  );
  const emptySlotsCount = Math.max(0, BINDER_PAGE_SIZE - currentSlice.length);

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
          9-Pocket Wishlist Binder · Page{' '}
          <span className="font-bold text-slate-950 dark:text-white">{safePage + 1}</span> of{' '}
          {totalPages} · {rows.length} slot{rows.length === 1 ? '' : 's'}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>Prev</span>
          </button>
          <span className="px-2 font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">
            {safePage + 1} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-4xl rounded-2xl border border-slate-300 dark:border-slate-700/90 bg-slate-100/90 dark:bg-slate-950/90 p-3 sm:p-5">
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          {currentSlice.map((r) => (
            <div
              key={r.rowKey}
              className="group relative flex flex-col rounded-lg border border-dashed border-rose-500/60 bg-rose-500/[0.04] p-1.5 sm:p-2"
            >
              <button
                type="button"
                onClick={() => onSelectCard(r.variant)}
                className="relative aspect-[5/7] w-full overflow-hidden rounded-md bg-slate-200 dark:bg-slate-950 cursor-pointer"
              >
                <CardImage
                  variant={r.variant}
                  preferredLang={r.item.edition === 'EN' ? 'en' : 'jp'}
                  className="h-full w-full opacity-85 group-hover:opacity-100 transition-opacity"
                />
                <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-rose-600/90 px-1.5 py-0.5 font-mono text-[10px] sm:text-xs font-bold text-white tabular-nums">
                  <Heart className="h-2.5 w-2.5 fill-current" />
                  ×{r.qty}
                </span>
                <div className="pointer-events-none absolute right-1.5 bottom-1.5 flex items-center gap-1">
                  <RarityBadge rarity={r.variant.rarity} size="xs" variant="solid" />
                  <EditionBadge edition={r.item.edition} size="xs" variant="solid" />
                </div>
              </button>

              <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-900 dark:text-white">
                    {r.variant.nameEn}
                  </div>
                  <div className="truncate font-mono text-[10px] text-rose-600 dark:text-rose-400 tabular-nums">
                    {formatMoney(r.displayTotal, currency, true)}
                    {secondaryCodes.length > 0 && (
                      <span className="text-slate-500 dark:text-slate-400">
                        {' · '}
                        {secondaryCodes[0] === 'idr'
                          ? formatIdr(r.totalMarketIdr, true)
                          : secondaryCodes[0] === 'jpy'
                            ? formatJpy(r.prices.jpJpy !== null ? r.prices.jpJpy * r.qty : null)
                            : formatUsd(r.prices.usUsd !== null ? r.prices.usUsd * r.qty : null)}
                      </span>
                    )}
                    <span className="text-sky-600 dark:text-sky-400">
                      {' '}
                      ·{' '}
                      {combineCards && r.sourceRows.length > 1
                        ? `${r.sourceRows.length} folders`
                        : r.folderPath}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  title={r.qty > 1 ? 'Acquire 1 copy' : 'Mark acquired'}
                  onClick={() => onAcquireOne(r)}
                  className="shrink-0 rounded bg-emerald-600 hover:bg-emerald-700 px-1.5 py-1 text-[10px] font-semibold text-white cursor-pointer"
                >
                  +1
                </button>
              </div>
            </div>
          ))}

          {Array.from({ length: emptySlotsCount }).map((_, idx) => (
            <div
              key={`empty-wish-pocket-${idx}`}
              className="flex aspect-[5/7] items-center justify-center rounded-lg border border-dashed border-slate-300/70 dark:border-slate-800 bg-slate-200/30 dark:bg-slate-900/30 text-[10px] font-mono text-slate-400 dark:text-slate-600"
            >
              Empty Pocket
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function WishlistView({
  wishlist,
  folders,
  variants,
  products = EMPTY_PRODUCTS,
  variantMap,
  ownedVariantIds = EMPTY_OWNED_SET,
  rates,
  preferredLang,
  onSelectCard,
  onRunUndoableBatch,
  onUpsertWishlistCards,
  onUpdateWishlist,
  onMoveWishlistToFolder,
  onDuplicateWishlistToFolder,
  onRemoveWishlist,
  onAcquireCopies,
  onOpenMarket,
}: WishlistViewProps) {
  const { prefs: currencyPrefs, orderedCurrencies, actionEdition } = useCurrency();
  const priceCurrency = currencyPrefs.primary;
  const secondaryCurrencies = orderedCurrencies.slice(1);
  const [selectedFolderId, setSelectedFolderId] = useState<'all' | string>('all');
  const [combineCards, setCombineCards] = useState<boolean>(() =>
    readSavedBool(WISHLIST_COMBINE_KEY, false)
  );
  const [groupByCategory, setGroupByCategory] = useState<boolean>(() =>
    readSavedBool(WISHLIST_GROUP_CAT_KEY, true)
  );
  const [collapsedCategories, setCollapsedCategories] = useState<Record<CardCategory, boolean>>({
    oshi: false,
    holomem: false,
    support: false,
    cheer: false,
  });

  // Filters (full parity with Market & Portfolio tabs)
  const [search, setSearch] = useState('');
  const [setFilter, setSetFilter] = useState<string>('all');
  const [rarityFilter, setRarityFilter] = useState<string>('all');
  const [colorFilter, setColorFilter] = useState<string>('all');
  const [editionFilter, setEditionFilter] = useState<'all' | 'JP' | 'EN'>('all');
  const effectiveEditionFilter: 'all' | 'JP' | 'EN' =
    actionEdition === 'mix' ? editionFilter : actionEdition;
  const [editionAvailFilter, setEditionAvailFilter] = useState<EditionReleaseFilter>('all');
  const [marketFilter, setMarketFilter] = useState<MarketPriceFilter>('all');
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>('all');
  const [targetFilter, setTargetFilter] = useState<TargetStatusFilter>('all');
  const [cardTypeFilter, setCardTypeFilter] = useState<'all' | CardCategory>('all');
  const [holomemBloomFilter, setHolomemBloomFilter] = useState<HolomemBloomFilter>('all');
  const [supportSubtypeFilter, setSupportSubtypeFilter] = useState<SupportSubtypeFilter>('all');
  const [noAltArtOnly, setNoAltArtOnly] = useState(false);

  const [sortMode, setSortMode] = useState<WishlistSortMode>('number-rarity');
  const [viewMode, setViewMode] = useState<PortfolioViewMode>(() => readSavedWishlistViewMode());

  const [batchOpen, setBatchOpen] = useState(false);
  const [batchQuery, setBatchQuery] = useState('');
  const [batchCat, setBatchCat] = useState<'all' | CardCategory>('all');
  const [batchEdition, setBatchEdition] = useState<CardEdition>('JP');
  const effectiveBatchEdition: CardEdition =
    actionEdition === 'mix' ? batchEdition : actionEdition;
  const [batchFolderId, setBatchFolderId] = useState<string>(DEFAULT_FOLDER_ID);
  const [batchQueue, setBatchQueue] = useState<Array<{ variantId: string; quantity: number }>>([]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WISHLIST_VIEW_MODE_KEY, viewMode);
    } catch {
      // Ignore storage access errors
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WISHLIST_COMBINE_KEY, String(combineCards));
    } catch {
      // Ignore storage access errors
    }
  }, [combineCards]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WISHLIST_GROUP_CAT_KEY, String(groupByCategory));
    } catch {
      // Ignore storage access errors
    }
  }, [groupByCategory]);

  // Keep batch target folder synced when user picks a specific folder tab
  useEffect(() => {
    if (selectedFolderId !== 'all' && folders.some((f) => f.id === selectedFolderId)) {
      setBatchFolderId(selectedFolderId);
    } else if (!folders.some((f) => f.id === batchFolderId)) {
      setBatchFolderId(DEFAULT_FOLDER_ID);
    }
  }, [selectedFolderId, folders, batchFolderId]);

  const folderMap = useMemo(() => {
    const map = new Map<string, PortfolioFolder>();
    for (const f of folders) map.set(f.id, f);
    return map;
  }, [folders]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      setFilter !== 'all' ||
      rarityFilter !== 'all' ||
      colorFilter !== 'all' ||
      editionFilter !== 'all' ||
      editionAvailFilter !== 'all' ||
      marketFilter !== 'all' ||
      ownershipFilter !== 'all' ||
      targetFilter !== 'all' ||
      cardTypeFilter !== 'all' ||
      holomemBloomFilter !== 'all' ||
      supportSubtypeFilter !== 'all' ||
      noAltArtOnly
  );

  const resetFilters = () => {
    setSearch('');
    setSetFilter('all');
    setRarityFilter('all');
    setColorFilter('all');
    setEditionFilter('all');
    setEditionAvailFilter('all');
    setMarketFilter('all');
    setOwnershipFilter('all');
    setTargetFilter('all');
    setCardTypeFilter('all');
    setHolomemBloomFilter('all');
    setSupportSubtypeFilter('all');
    setNoAltArtOnly(false);
  };

  // Per-folder wishlist copy counts for the folder filter tabs
  const folderCounts = useMemo(() => {
    const counts = new Map<string, { entries: number; copies: number; costIdr: number }>();
    for (const f of folders) {
      counts.set(f.id, { entries: 0, copies: 0, costIdr: 0 });
    }
    for (const w of wishlist) {
      const fid = counts.has(w.folderId) ? w.folderId : DEFAULT_FOLDER_ID;
      const bucket = counts.get(fid);
      const v = variantMap.get(w.variantId);
      if (!bucket || !v) continue;
      const qty = Math.max(1, w.quantity || 1);
      const p = computeVariantPrices(v, rates, w.edition);
      bucket.entries += 1;
      bucket.copies += qty;
      bucket.costIdr += (p.primaryIdr ?? 0) * qty;
    }
    return counts;
  }, [folders, wishlist, variantMap, rates]);

  // Scoped entries before UI filters (used to distinguish empty folder vs empty filter result)
  const scopedEntryCount = useMemo(() => {
    return wishlist.filter((item) => {
      if (combineCards || selectedFolderId === 'all') return true;
      const effectiveFid = folderMap.has(item.folderId) ? item.folderId : DEFAULT_FOLDER_ID;
      return effectiveFid === selectedFolderId;
    }).length;
  }, [wishlist, selectedFolderId, combineCards, folderMap]);

  const rows: DisplayWishlistRow[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const baseList: BaseWishlistRow[] = wishlist
      .filter((item) => {
        if (!combineCards && selectedFolderId !== 'all') {
          const effectiveFid = folderMap.has(item.folderId) ? item.folderId : DEFAULT_FOLDER_ID;
          if (effectiveFid !== selectedFolderId) return false;
        }
        if (effectiveEditionFilter !== 'all' && item.edition !== effectiveEditionFilter) return false;
        return true;
      })
      .map((item): BaseWishlistRow | null => {
        const variant = variantMap.get(item.variantId);
        if (!variant) return null;

        if (setFilter !== 'all') {
          const matchesSet =
            variant.setCode === setFilter ||
            variant.setsJp.includes(setFilter) ||
            variant.setsEn.includes(setFilter);
          if (!matchesSet) return null;
        }

        if (rarityFilter === 'no-alt-art') {
          if (variant.artIndex !== 0) return null;
        } else if (rarityFilter !== 'all' && variant.rarity !== rarityFilter) {
          return null;
        }
        if (noAltArtOnly && variant.artIndex !== 0) return null;

        if (cardTypeFilter !== 'all' && variant.cardType !== cardTypeFilter) return null;
        if (!matchesHolomemBloomFilter(variant, holomemBloomFilter)) return null;
        if (!matchesSupportSubtypeFilter(variant, supportSubtypeFilter)) return null;

        if (colorFilter !== 'all' && !variant.colors.includes(colorFilter)) return null;

        if (editionAvailFilter !== 'all') {
          const { hasJp, hasEn } = getVariantAvailability(variant);
          if (editionAvailFilter === 'jp' && !hasJp) return null;
          if (editionAvailFilter === 'en' && !hasEn) return null;
          if (editionAvailFilter === 'both' && !(hasJp && hasEn)) return null;
          if (editionAvailFilter === 'jp-only' && !(hasJp && !hasEn)) return null;
          if (editionAvailFilter === 'en-only' && !(hasEn && !hasJp)) return null;
          if (editionAvailFilter === 'unreleased' && hasJp && hasEn) return null;
          if (editionAvailFilter === 'unreleased-en' && !(hasJp && !hasEn)) return null;
          if (editionAvailFilter === 'unreleased-jp' && !(hasEn && !hasJp)) return null;
        }

        const isOwned = ownedVariantIds.has(variant.id);
        if (ownershipFilter === 'owned' && !isOwned) return null;
        if (ownershipFilter === 'not-owned' && isOwned) return null;

        if (q) {
          const hay =
            `${variant.nameEn} ${variant.nameJp} ${variant.cardNumber} ${variant.rarity} ${variant.setCode} ${variant.illustrator} ${variant.tags.join(' ')} ${variant.colors.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return null;
        }

        const prices = computeVariantPrices(variant, rates, item.edition);
        if (marketFilter === 'priced' && prices.primaryIdr === null) return null;
        if (marketFilter === 'jp' && prices.jpIdr === null) return null;
        if (marketFilter === 'us' && prices.usIdr === null) return null;
        if (marketFilter === 'both' && (prices.jpIdr === null || prices.usIdr === null)) {
          return null;
        }

        const effectiveFolderId = folderMap.has(item.folderId)
          ? item.folderId
          : DEFAULT_FOLDER_ID;
        const folder = folderMap.get(effectiveFolderId) || null;
        const folderPath = formatFolderPath(folders, effectiveFolderId);
        const unitMarketIdr = prices.primaryIdr ?? 0;
        const qty = Math.max(1, item.quantity || 1);
        const totalMarketIdr = unitMarketIdr * qty;
        const targetIdr = item.targetPriceIdr;
        const isHit =
          targetIdr !== null && targetIdr > 0 && unitMarketIdr > 0 && unitMarketIdr <= targetIdr;
        const gapIdr = targetIdr !== null && unitMarketIdr > 0 ? unitMarketIdr - targetIdr : null;

        if (targetFilter === 'hit' && !isHit) return null;
        if (targetFilter === 'above' && !(targetIdr !== null && targetIdr > 0 && !isHit)) return null;
        if (targetFilter === 'unset' && targetIdr !== null && targetIdr > 0) return null;

        return {
          item,
          effectiveFolderId,
          folder,
          folderPath,
          variant,
          prices,
          unitMarketIdr,
          qty,
          totalMarketIdr,
          targetIdr,
          isHit,
          gapIdr,
        };
      })
      .filter((x): x is BaseWishlistRow => x !== null);

    let result: DisplayWishlistRow[];

    if (combineCards) {
      const grouped = new Map<string, BaseWishlistRow[]>();
      for (const row of baseList) {
        const key = `${row.variant.id}::${row.item.edition}`;
        const bucket = grouped.get(key);
        if (bucket) {
          bucket.push(row);
        } else {
          grouped.set(key, [row]);
        }
      }

      result = Array.from(grouped.entries()).map(([key, sourceRows]) => {
        const primary = sourceRows[0];
        const totalQty = sourceRows.reduce((s, r) => s + r.qty, 0);
        const totalMarketIdr = primary.unitMarketIdr * totalQty;
        const displayUnit = getUnitDisplayAmount(
          primary.unitMarketIdr,
          primary.prices,
          primary.item.edition,
          priceCurrency,
          rates
        );
        const displayTotal = displayUnit * totalQty;
        const positiveTargets = sourceRows
          .map((s) => s.targetIdr)
          .filter((t): t is number => t !== null && t > 0);
        const targetIdr = positiveTargets.length > 0 ? Math.min(...positiveTargets) : null;
        const isHit =
          targetIdr !== null &&
          targetIdr > 0 &&
          primary.unitMarketIdr > 0 &&
          primary.unitMarketIdr <= targetIdr;
        const gapIdr =
          targetIdr !== null && primary.unitMarketIdr > 0
            ? primary.unitMarketIdr - targetIdr
            : null;
        const folderPath =
          sourceRows.length === 1
            ? primary.folderPath
            : `${sourceRows.length} folders (${sourceRows
                .map((s) => `${s.folderPath} ×${s.qty}`)
                .join(', ')})`;

        return {
          rowKey: `combined::${key}`,
          item: { ...primary.item, quantity: totalQty, targetPriceIdr: targetIdr },
          effectiveFolderId: primary.effectiveFolderId,
          folder: primary.folder,
          folderPath,
          sourceRows,
          isCombined: sourceRows.length > 1,
          variant: primary.variant,
          prices: primary.prices,
          unitMarketIdr: primary.unitMarketIdr,
          qty: totalQty,
          totalMarketIdr,
          displayUnit,
          displayTotal,
          targetIdr,
          isHit,
          gapIdr,
          isOwnedInPortfolio: ownedVariantIds.has(primary.variant.id),
        };
      });
    } else {
      result = baseList.map((row) => {
        const displayUnit = getUnitDisplayAmount(
          row.unitMarketIdr,
          row.prices,
          row.item.edition,
          priceCurrency,
          rates
        );
        return {
          rowKey: row.item.id,
          item: row.item,
          effectiveFolderId: row.effectiveFolderId,
          folder: row.folder,
          folderPath: row.folderPath,
          sourceRows: [row],
          isCombined: false,
          variant: row.variant,
          prices: row.prices,
          unitMarketIdr: row.unitMarketIdr,
          qty: row.qty,
          totalMarketIdr: row.totalMarketIdr,
          displayUnit,
          displayTotal: displayUnit * row.qty,
          targetIdr: row.targetIdr,
          isHit: row.isHit,
          gapIdr: row.gapIdr,
          isOwnedInPortfolio: ownedVariantIds.has(row.variant.id),
        };
      });
    }

    result.sort((a, b) => {
      switch (sortMode) {
        case 'value-desc':
          return (
            b.displayTotal - a.displayTotal ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'value-asc':
          return (
            a.displayTotal - b.displayTotal ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'jp-price-desc':
          return (
            (b.prices.jpIdr ?? -1) - (a.prices.jpIdr ?? -1) ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'jp-price-asc':
          return (
            (a.prices.jpIdr ?? Number.MAX_SAFE_INTEGER) -
              (b.prices.jpIdr ?? Number.MAX_SAFE_INTEGER) ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'en-price-desc':
          return (
            (b.prices.usIdr ?? -1) - (a.prices.usIdr ?? -1) ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'en-price-asc':
          return (
            (a.prices.usIdr ?? Number.MAX_SAFE_INTEGER) -
              (b.prices.usIdr ?? Number.MAX_SAFE_INTEGER) ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'rarity-desc': {
          const rDiff =
            (RARITY_RANK[b.variant.rarity] ?? 0) - (RARITY_RANK[a.variant.rarity] ?? 0);
          if (rDiff !== 0) return rDiff;
          return (
            b.displayTotal - a.displayTotal ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        }
        case 'spread-desc':
          return (
            Math.abs(b.prices.spreadPct ?? -1) - Math.abs(a.prices.spreadPct ?? -1) ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'qty-desc':
          return b.qty - a.qty || compareCardsByNumberThenRarity(a.variant, b.variant);
        case 'name-asc':
          return (
            a.variant.nameEn.localeCompare(b.variant.nameEn) ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'number-rarity':
        default:
          return compareCardsByNumberThenRarity(a.variant, b.variant);
      }
    });

    return result;
  }, [
    wishlist,
    combineCards,
    selectedFolderId,
    folderMap,
    folders,
    variantMap,
    ownedVariantIds,
    rates,
    priceCurrency,
    search,
    setFilter,
    rarityFilter,
    noAltArtOnly,
    colorFilter,
    effectiveEditionFilter,
    editionAvailFilter,
    marketFilter,
    ownershipFilter,
    targetFilter,
    cardTypeFilter,
    holomemBloomFilter,
    supportSubtypeFilter,
    sortMode,
  ]);

  const summary = useMemo(() => {
    let totalMarketIdr = 0;
    let totalDisplayMarket = 0;
    let totalJpy = 0;
    let totalUsd = 0;
    let totalTargetIdr = 0;
    let totalCopies = 0;
    let targetHitCount = 0;
    for (const r of rows) {
      totalMarketIdr += r.totalMarketIdr;
      totalDisplayMarket += r.displayTotal;
      totalJpy +=
        getUnitDisplayAmount(r.unitMarketIdr, r.prices, r.item.edition, 'jpy', rates) * r.qty;
      totalUsd +=
        getUnitDisplayAmount(r.unitMarketIdr, r.prices, r.item.edition, 'usd', rates) * r.qty;
      totalCopies += r.qty;
      if (r.targetIdr) totalTargetIdr += r.targetIdr * r.qty;
      if (r.isHit) targetHitCount++;
    }
    const totalDisplayTarget =
      totalTargetIdr > 0 ? convertIdrAmount(totalTargetIdr, priceCurrency, rates) : null;
    return {
      totalMarketIdr,
      totalDisplayMarket,
      totalJpy,
      totalUsd,
      totalTargetIdr,
      totalDisplayTarget,
      totalCopies,
      targetHitCount,
    };
  }, [rows, priceCurrency, rates]);

  const totalAllCopies = useMemo(
    () => wishlist.reduce((sum, w) => sum + Math.max(1, w.quantity || 1), 0),
    [wishlist]
  );

  const categoryBreakdown = useMemo(() => {
    const counts: Record<
      CardCategory,
      {
        rows: DisplayWishlistRow[];
        copies: number;
        totalDisplay: number;
        totalIdr: number;
        totalJpy: number;
        totalUsd: number;
      }
    > = {
      oshi: { rows: [], copies: 0, totalDisplay: 0, totalIdr: 0, totalJpy: 0, totalUsd: 0 },
      holomem: { rows: [], copies: 0, totalDisplay: 0, totalIdr: 0, totalJpy: 0, totalUsd: 0 },
      support: { rows: [], copies: 0, totalDisplay: 0, totalIdr: 0, totalJpy: 0, totalUsd: 0 },
      cheer: { rows: [], copies: 0, totalDisplay: 0, totalIdr: 0, totalJpy: 0, totalUsd: 0 },
    };
    for (const r of rows) {
      const bucket = counts[r.variant.cardType];
      if (!bucket) continue;
      bucket.rows.push(r);
      bucket.copies += r.qty;
      bucket.totalDisplay += r.displayTotal;
      bucket.totalIdr += r.totalMarketIdr;
      bucket.totalJpy +=
        getUnitDisplayAmount(r.unitMarketIdr, r.prices, r.item.edition, 'jpy', rates) * r.qty;
      bucket.totalUsd +=
        getUnitDisplayAmount(r.unitMarketIdr, r.prices, r.item.edition, 'usd', rates) * r.qty;
    }
    return counts;
  }, [rows, rates]);

  const allCategoriesCollapsed = WISHLIST_SECTIONS.every(
    (s) => categoryBreakdown[s.key].rows.length === 0 || collapsedCategories[s.key]
  );

  const toggleAllCategories = () => {
    const nextVal = !allCategoriesCollapsed;
    setCollapsedCategories({
      oshi: nextVal,
      holomem: nextVal,
      support: nextVal,
      cheer: nextVal,
    });
  };

  // Row mutation helpers that support both single-folder entries and combined cross-folder entries
  const handleAdjustRowQty = (row: DisplayWishlistRow, delta: number) => {
    if (!row.isCombined) {
      onUpdateWishlist(row.sourceRows[0].item.id, { quantity: row.qty + delta });
      return;
    }
    if (delta > 0) {
      const target = row.sourceRows[0];
      onUpdateWishlist(target.item.id, { quantity: target.qty + delta });
    } else if (delta < 0) {
      const target = row.sourceRows[row.sourceRows.length - 1];
      const nextQty = target.qty + delta;
      if (nextQty <= 0) {
        onRemoveWishlist(target.item.id);
      } else {
        onUpdateWishlist(target.item.id, { quantity: nextQty });
      }
    }
  };

  const handleAcquireOne = (row: DisplayWishlistRow) => {
    const first = row.sourceRows[0];
    onAcquireCopies(first.item, row.variant, row.unitMarketIdr, 1);
  };

  const handleAcquireAll = (row: DisplayWishlistRow) => {
    if (!row.isCombined) {
      const single = row.sourceRows[0];
      onAcquireCopies(single.item, row.variant, row.unitMarketIdr, row.qty);
      return;
    }
    const exec = () => {
      for (const src of row.sourceRows) {
        onAcquireCopies(src.item, row.variant, row.unitMarketIdr, src.qty);
      }
    };
    if (onRunUndoableBatch) {
      onRunUndoableBatch(
        `Moved all ${row.qty}× ${row.variant.nameEn} from ${row.sourceRows.length} folders to Owned`,
        exec
      );
    } else {
      exec();
    }
  };

  const handleRemoveRow = (row: DisplayWishlistRow) => {
    if (!row.isCombined) {
      onRemoveWishlist(row.sourceRows[0].item.id);
      return;
    }
    const exec = () => {
      for (const src of row.sourceRows) {
        onRemoveWishlist(src.item.id);
      }
    };
    if (onRunUndoableBatch) {
      onRunUndoableBatch(
        `Removed ${row.variant.nameEn} from ${row.sourceRows.length} folder wishlists`,
        exec
      );
    } else {
      exec();
    }
  };

  const handleUpdateEdition = (row: DisplayWishlistRow, nextEdition: CardEdition) => {
    if (!row.isCombined) {
      onUpdateWishlist(row.sourceRows[0].item.id, { edition: nextEdition });
      return;
    }
    const exec = () => {
      for (const src of row.sourceRows) {
        onUpdateWishlist(src.item.id, { edition: nextEdition });
      }
    };
    if (onRunUndoableBatch) {
      onRunUndoableBatch(`Updated ${row.variant.nameEn} edition to ${nextEdition}`, exec);
    } else {
      exec();
    }
  };

  const batchResults = useMemo(() => {
    const q = batchQuery.trim().toLowerCase();
    if (!q && batchCat === 'all') return [];
    return variants
      .filter((v) => {
        if (batchCat !== 'all' && v.cardType !== batchCat) return false;
        if (!q) return true;
        return `${v.nameEn} ${v.nameJp} ${v.cardNumber} ${v.rarity} ${v.setCode}`
          .toLowerCase()
          .includes(q);
      })
      .sort(compareCardsByNumberThenRarity)
      .slice(0, 12);
  }, [variants, batchQuery, batchCat]);

  const addToQueue = (variantId: string, delta: number) => {
    setBatchQueue((prev) => {
      const idx = prev.findIndex((x) => x.variantId === variantId);
      if (idx >= 0) {
        const nextQty = Math.min(50, prev[idx].quantity + delta);
        if (nextQty <= 0) return prev.filter((x) => x.variantId !== variantId);
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: nextQty };
        return next;
      }
      if (delta <= 0) return prev;
      return [...prev, { variantId, quantity: Math.min(50, delta) }];
    });
  };

  const commitBatchWishlist = () => {
    if (batchQueue.length === 0) return;
    const validQueue = batchQueue.filter((q) => {
      const v = variantMap.get(q.variantId);
      return Boolean(v && isVariantAvailableInEdition(v, effectiveBatchEdition));
    });
    if (validQueue.length === 0) return;
    const targetFolder = batchFolderId || DEFAULT_FOLDER_ID;
    onUpsertWishlistCards(
      validQueue.map((q) => ({
        variantId: q.variantId,
        edition: effectiveBatchEdition,
        quantity: q.quantity,
        folderId: targetFolder,
      }))
    );
    setBatchQueue([]);
    setBatchQuery('');
    setBatchOpen(false);
  };

  const activeFolderObj =
    !combineCards && selectedFolderId !== 'all' ? folderMap.get(selectedFolderId) || null : null;

  const formatTargetDisplay = (idrVal: number | null) =>
    formatMoney(convertIdrAmount(idrVal, priceCurrency, rates), priceCurrency, true);

  const renderGridCards = (sectionRows: DisplayWishlistRow[], compactDensity = false) => (
    <div
      className={
        compactDensity
          ? 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 gap-2.5 p-4 sm:p-5'
          : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 p-4 sm:p-5'
      }
    >
      {sectionRows.map((r) => (
        <div
          key={r.rowKey}
          className="group relative flex flex-col rounded-xl border border-rose-500/35 bg-rose-500/[0.03] dark:bg-rose-500/[0.06] overflow-hidden transition-colors hover:border-rose-500/70"
        >
          <button
            type="button"
            onClick={() => onSelectCard(r.variant)}
            className="relative aspect-[5/7] w-full overflow-hidden bg-slate-100 dark:bg-slate-950 cursor-pointer"
          >
            <CardImage
              variant={r.variant}
              preferredLang={r.item.edition === 'EN' ? 'en' : 'jp'}
              compact={compactDensity}
              className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
            />
            <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-rose-600/90 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
              <Heart className="h-2.5 w-2.5 fill-current" />
              ×{r.qty}
            </span>
            {r.isOwnedInPortfolio && (
              <span
                title="You already own copies of this card in Portfolio"
                className="absolute left-1.5 bottom-1.5 rounded bg-emerald-600/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white"
              >
                Owned
              </span>
            )}
            <div className="pointer-events-none absolute right-1.5 bottom-1.5 flex items-center gap-1">
              <RarityBadge rarity={r.variant.rarity} size="xs" variant="solid" />
              <EditionBadge edition={r.item.edition} size="xs" variant="solid" />
            </div>
          </button>

          {!compactDensity ? (
            <div className="flex flex-1 flex-col justify-between p-2.5 gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                  {r.variant.nameEn}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  <span className="truncate">{r.variant.cardNumber}</span>
                  {(combineCards || selectedFolderId === 'all') && (
                    <span className="truncate text-sky-600 dark:text-sky-400" title={r.folderPath}>
                      ·{' '}
                      {r.isCombined
                        ? `${r.sourceRows.length} folders`
                        : r.folderPath}
                    </span>
                  )}
                </div>
                {r.isCombined && (
                  <div
                    className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400"
                    title={r.folderPath}
                  >
                    {r.sourceRows.map((s) => `${s.folderPath} ×${s.qty}`).join(' · ')}
                  </div>
                )}
                {r.targetIdr !== null && r.targetIdr > 0 && (
                  <div
                    className={`mt-1 font-mono text-[10px] font-semibold tabular-nums ${
                      r.isHit
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {r.isHit
                      ? `Target hit (${formatTargetDisplay(r.targetIdr)})`
                      : `+${formatTargetDisplay(r.gapIdr)} over ${formatTargetDisplay(r.targetIdr)}`}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 border-t border-rose-500/20 pt-2">
                <div className="flex items-center justify-between font-mono text-xs font-bold tabular-nums text-rose-600 dark:text-rose-400">
                  <span>{formatMoney(r.displayTotal, priceCurrency, true)}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Decrease needed copies"
                      onClick={() => handleAdjustRowQty(r, -1)}
                      className="flex h-5 w-5 items-center justify-center rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Minus className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Increase needed copies"
                      onClick={() => handleAdjustRowQty(r, 1)}
                      className="flex h-5 w-5 items-center justify-center rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Plus className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>
                {secondaryCurrencies.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] tabular-nums">
                    {secondaryCurrencies.map((code) => {
                      if (code === 'idr') {
                        return (
                          <span key={code} className="text-slate-500 dark:text-slate-400">
                            {formatIdr(r.totalMarketIdr, true)}
                          </span>
                        );
                      }
                      if (code === 'jpy') {
                        return (
                          <span
                            key={code}
                            className={
                              r.item.edition === 'JP'
                                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                : 'text-slate-400 dark:text-slate-500'
                            }
                          >
                            JP {formatJpy(r.prices.jpJpy !== null ? r.prices.jpJpy * r.qty : null)}
                          </span>
                        );
                      }
                      return (
                        <span
                          key={code}
                          className={
                            r.item.edition === 'EN'
                              ? 'text-blue-600 dark:text-blue-400 font-semibold'
                              : 'text-slate-400 dark:text-slate-500'
                          }
                        >
                          EN {formatUsd(r.prices.usUsd !== null ? r.prices.usUsd * r.qty : null)}
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleAcquireOne(r)}
                    className="flex-1 rounded bg-emerald-600 hover:bg-emerald-700 py-1 text-[10px] font-semibold text-white cursor-pointer"
                  >
                    {r.qty > 1 ? '+1 Owned' : 'Acquired'}
                  </button>
                  {r.qty > 1 && (
                    <button
                      type="button"
                      onClick={() => handleAcquireAll(r)}
                      className="rounded border border-emerald-600/50 px-1.5 py-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white cursor-pointer"
                    >
                      All
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Remove from wishlist"
                    onClick={() => handleRemoveRow(r)}
                    className="rounded border border-rose-500/30 p-1 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-1 border-t border-rose-500/20 px-1.5 py-1 text-[10px]">
              <div className="min-w-0 font-mono tabular-nums">
                <div className="truncate font-semibold text-rose-600 dark:text-rose-400">
                  {formatMoney(r.displayTotal, priceCurrency, true)}
                </div>
                {secondaryCurrencies.length > 0 && (
                  <div className="truncate text-[9px] text-slate-500 dark:text-slate-400">
                    {secondaryCurrencies[0] === 'idr'
                      ? formatIdr(r.totalMarketIdr, true)
                      : secondaryCurrencies[0] === 'jpy'
                        ? formatJpy(r.prices.jpJpy !== null ? r.prices.jpJpy * r.qty : null)
                        : formatUsd(r.prices.usUsd !== null ? r.prices.usUsd * r.qty : null)}
                  </div>
                )}
              </div>
              <button
                type="button"
                title={r.qty > 1 ? 'Acquire 1 copy' : 'Mark as acquired'}
                onClick={() => handleAcquireOne(r)}
                className="rounded bg-emerald-600 hover:bg-emerald-700 px-1.5 py-0.5 font-semibold text-white cursor-pointer shrink-0"
              >
                +1
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );

  const renderListRows = (sectionRows: DisplayWishlistRow[]) => (
    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
      {sectionRows.map((r) => {
        const canJp = isVariantAvailableInEdition(r.variant, 'JP');
        const canEn = isVariantAvailableInEdition(r.variant, 'EN');
        return (
          <div
            key={r.rowKey}
            className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
          >
            <button
              type="button"
              onClick={() => onSelectCard(r.variant)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <CardImage
                variant={r.variant}
                preferredLang={r.item.edition === 'EN' ? 'en' : 'jp'}
                compact
                className="h-10 w-7 rounded-xs shrink-0"
              />
              <div className="min-w-0">
                <div className="font-semibold text-slate-950 dark:text-white truncate max-w-[220px] sm:max-w-[300px]">
                  {r.variant.nameEn}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{r.variant.cardNumber}</span>
                  <RarityBadge rarity={r.variant.rarity} size="xs" />
                  <EditionBadge edition={r.item.edition} size="xs" variant="solid" />
                  {r.isOwnedInPortfolio && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      · Owned
                    </span>
                  )}
                  <span className="text-sky-600 dark:text-sky-400">· {r.folderPath}</span>
                  {r.targetIdr !== null && r.targetIdr > 0 && (
                    <span
                      className={
                        r.isHit
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      ·{' '}
                      {r.isHit
                        ? `At target (${formatTargetDisplay(r.targetIdr)})`
                        : `+${formatTargetDisplay(r.gapIdr)} vs target`}
                    </span>
                  )}
                </div>
              </div>
            </button>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0 ml-auto">
              <select
                aria-label="Preferred edition"
                value={r.item.edition}
                onChange={(e) => handleUpdateEdition(r, e.target.value as CardEdition)}
                className={`rounded border px-1.5 py-1 font-mono text-[11px] font-bold ${
                  r.item.edition === 'JP'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    : 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                }`}
              >
                <option value="JP" disabled={!canJp}>
                  JP{!canJp ? ' (N/A)' : ''}
                </option>
                <option value="EN" disabled={!canEn}>
                  EN{!canEn ? ' (N/A)' : ''}
                </option>
              </select>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Decrease needed copies"
                  onClick={() => handleAdjustRowQty(r, -1)}
                  className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="w-7 text-center font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                  {r.qty}
                </span>
                <button
                  type="button"
                  aria-label="Increase needed copies"
                  onClick={() => handleAdjustRowQty(r, 1)}
                  className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              <div className="min-w-[118px] text-right font-mono tabular-nums">
                <div className="font-bold text-slate-950 dark:text-white">
                  {formatMoney(r.displayTotal, priceCurrency, true)}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  @{formatMoney(r.displayUnit, priceCurrency, true)}
                  {secondaryCurrencies.map((code) => {
                    if (code === 'idr') {
                      return <span key={code}> · {formatIdr(r.totalMarketIdr, true)}</span>;
                    }
                    if (code === 'jpy') {
                      return r.prices.jpJpy !== null ? (
                        <span key={code} className="text-rose-600 dark:text-rose-400">
                          {' · '}
                          {formatJpy(r.prices.jpJpy * r.qty)}
                        </span>
                      ) : null;
                    }
                    return r.prices.usUsd !== null ? (
                      <span key={code} className="text-blue-600 dark:text-blue-400">
                        {' · '}
                        {formatUsd(r.prices.usUsd * r.qty)}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleAcquireOne(r)}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                >
                  <Check className="h-3 w-3" />
                  <span>{r.qty > 1 ? '+1 Owned' : 'Acquired'}</span>
                </button>
                {r.qty > 1 && (
                  <button
                    type="button"
                    onClick={() => handleAcquireAll(r)}
                    className="rounded-md border border-emerald-600/50 px-2 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white cursor-pointer"
                  >
                    All ({r.qty})
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Remove from wishlist"
                  onClick={() => handleRemoveRow(r)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderTable = (sectionRows: DisplayWishlistRow[]) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <th className="py-3 pl-4 pr-2">Card</th>
            <th className="py-3 px-2">Folder</th>
            <th className="py-3 px-2">Edition</th>
            <th className="py-3 px-2 text-center">Qty Needed</th>
            <th className="py-3 px-2 text-right">
              Subtotal ({priceCurrency.toUpperCase()})
            </th>
            <th className="py-3 px-2 text-right">Target Unit (IDR)</th>
            <th className="py-3 px-2">Status</th>
            <th className="py-3 pl-2 pr-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
          {sectionRows.map((r) => {
            const otherFolders = folders.filter((f) => f.id !== r.effectiveFolderId);
            const canJp = isVariantAvailableInEdition(r.variant, 'JP');
            const canEn = isVariantAvailableInEdition(r.variant, 'EN');
            const primaryItem = r.sourceRows[0].item;
            return (
              <tr
                key={r.rowKey}
                className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <td className="py-3 pl-4 pr-2">
                  <button
                    type="button"
                    onClick={() => onSelectCard(r.variant)}
                    className="flex items-center gap-3 text-left cursor-pointer"
                  >
                    <CardImage
                      variant={r.variant}
                      preferredLang={r.item.edition === 'EN' ? 'en' : 'jp'}
                      compact
                      className="h-12 w-9 rounded-xs shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-950 dark:text-white hover:text-sky-500 truncate max-w-[190px]">
                        {r.variant.nameEn}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{r.variant.cardNumber}</span>
                        <RarityBadge rarity={r.variant.rarity} size="xs" />
                        <span>{r.variant.cardTypeLabel}</span>
                        {r.isOwnedInPortfolio && (
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            · Owned
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </td>

                <td className="py-3 px-2">
                  {r.isCombined ? (
                    <div className="min-w-[150px] space-y-0.5">
                      <div className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                        {r.sourceRows.length} folders combined
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {r.sourceRows.map((s) => `${s.folderPath} (×${s.qty})`).join(' · ')}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 min-w-[140px]">
                      <select
                        aria-label="Folder for this wishlist entry"
                        value={r.effectiveFolderId}
                        onChange={(e) => onMoveWishlistToFolder(primaryItem.id, e.target.value)}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs font-medium text-slate-900 dark:text-slate-100"
                      >
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {formatFolderPath(folders, f.id)} ({f.isPile ? 'Pile' : 'Deck'})
                          </option>
                        ))}
                      </select>

                      {otherFolders.length > 0 && (
                        <div className="flex items-center gap-1">
                          <CopyPlus className="h-3 w-3 text-slate-400 shrink-0" />
                          <select
                            aria-label="Also add this card to another folder"
                            defaultValue=""
                            onChange={(e) => {
                              const dest = e.target.value;
                              if (!dest) return;
                              onDuplicateWishlistToFolder(primaryItem.id, dest);
                              e.target.value = '';
                            }}
                            className="w-full rounded border border-dashed border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5 text-[10px] text-slate-500 dark:text-slate-400 hover:border-sky-400 cursor-pointer"
                          >
                            <option value="">+ Also add to folder...</option>
                            {otherFolders.map((f) => (
                              <option key={f.id} value={f.id}>
                                {formatFolderPath(folders, f.id)}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </td>

                <td className="py-3 px-2">
                  <div className="inline-flex items-center gap-1.5">
                    <EditionBadge edition={r.item.edition} size="xs" variant="solid" />
                    <select
                      aria-label="Preferred edition"
                      value={r.item.edition}
                      onChange={(e) =>
                        handleUpdateEdition(r, e.target.value as CardEdition)
                      }
                      className={`rounded border px-2 py-1 font-mono text-xs font-bold ${
                        r.item.edition === 'JP'
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                          : 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      <option value="JP" disabled={!canJp}>
                        JP{!canJp ? ' (N/A)' : ''}
                      </option>
                      <option value="EN" disabled={!canEn}>
                        EN{!canEn ? ' (N/A)' : ''}
                      </option>
                    </select>
                  </div>
                </td>

                <td className="py-3 px-2">
                  <div className="flex items-center justify-center gap-1">
                    <button
                      type="button"
                      aria-label="Decrease needed copies"
                      onClick={() => handleAdjustRowQty(r, -1)}
                      className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-7 text-center font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                      {r.qty}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase needed copies"
                      onClick={() => handleAdjustRowQty(r, 1)}
                      className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </td>

                <td className="py-3 px-2 text-right whitespace-nowrap">
                  <div className="font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                    {formatMoney(r.displayTotal, priceCurrency)}
                  </div>
                  <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                    {formatMoney(r.displayUnit, priceCurrency, true)} ea
                    {secondaryCurrencies.map((code) => {
                      if (code === 'idr') {
                        return <span key={code}>{' · '}{formatIdr(r.totalMarketIdr, true)}</span>;
                      }
                      if (code === 'jpy') {
                        return r.prices.jpJpy !== null ? (
                          <span key={code} className="text-rose-600 dark:text-rose-400">
                            {' · '}JP {formatJpy(r.prices.jpJpy * r.qty)}
                          </span>
                        ) : null;
                      }
                      return r.prices.usUsd !== null ? (
                        <span key={code} className="text-blue-600 dark:text-blue-400">
                          {' · '}EN {formatUsd(r.prices.usUsd * r.qty)}
                        </span>
                      ) : null;
                    })}
                  </div>
                </td>

                <td className="py-3 px-2 text-right">
                  {r.isCombined ? (
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {r.targetIdr ? formatTargetDisplay(r.targetIdr) : 'Per-folder'}
                    </span>
                  ) : (
                    <div>
                      <NumericInput
                        min={0}
                        max={10000000000}
                        step={1000}
                        allowEmpty
                        placeholder="Set target..."
                        aria-label={`Target buy price in IDR for ${r.variant.nameEn}`}
                        value={r.targetIdr}
                        onChange={(num) => {
                          onUpdateWishlist(primaryItem.id, { targetPriceIdr: num });
                        }}
                        className="w-28 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                      {priceCurrency !== 'idr' && r.targetIdr !== null && r.targetIdr > 0 && (
                        <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                          ≈ {formatTargetDisplay(r.targetIdr)}
                        </div>
                      )}
                    </div>
                  )}
                </td>

                <td className="py-3 px-2 whitespace-nowrap font-mono text-[11px]">
                  {r.targetIdr === null || r.targetIdr <= 0 ? (
                    <span className="text-slate-500 dark:text-slate-400">Watching</span>
                  ) : r.isHit ? (
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      At / Below Target
                    </span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400 tabular-nums">
                      +{formatTargetDisplay(r.gapIdr)} above
                    </span>
                  )}
                </td>

                <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAcquireOne(r)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      <span>{r.qty > 1 ? '+1 Owned' : 'Acquired'}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                    {r.qty > 1 && (
                      <button
                        type="button"
                        onClick={() => handleAcquireAll(r)}
                        className="rounded-md border border-emerald-600/50 px-2 py-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white cursor-pointer"
                      >
                        All ({r.qty})
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Remove from wishlist"
                      onClick={() => handleRemoveRow(r)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const binderResetToken = `${selectedFolderId}|${combineCards}|${search}|${setFilter}|${rarityFilter}|${colorFilter}|${editionFilter}|${editionAvailFilter}|${marketFilter}|${ownershipFilter}|${targetFilter}|${cardTypeFilter}|${holomemBloomFilter}|${supportSubtypeFilter}|${noAltArtOnly}|${sortMode}|${viewMode}`;

  const renderSectionView = (sectionRows: DisplayWishlistRow[]) => {
    if (viewMode === 'binder') {
      return (
        <WishlistBinderSection
          rows={sectionRows}
          currencyPrefs={currencyPrefs}
          orderedCurrencies={orderedCurrencies}
          combineCards={combineCards}
          onSelectCard={onSelectCard}
          onAcquireOne={handleAcquireOne}
          resetToken={binderResetToken}
        />
      );
    }
    if (viewMode === 'table') return renderTable(sectionRows);
    if (viewMode === 'list') return renderListRows(sectionRows);
    return renderGridCards(sectionRows, viewMode === 'compact');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            {combineCards
              ? 'Wishlist — Combined Across Folders'
              : activeFolderObj
              ? `Wishlist — ${activeFolderObj.name}`
              : 'Deck & Chase Wishlist'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            {summary.totalCopies} copies across {rows.length}{' '}
            {combineCards ? 'unique card' : 'entr'}
            {combineCards ? (rows.length === 1 ? '' : 's') : rows.length === 1 ? 'y' : 'ies'} · Total{' '}
            {formatMoney(summary.totalDisplayMarket, priceCurrency)}
            {secondaryCurrencies.length > 0 && (
              <span className="text-slate-400 dark:text-slate-500">
                {' ('}
                {secondaryCurrencies
                  .map((c) =>
                    c === 'idr'
                      ? formatIdr(summary.totalMarketIdr, true)
                      : c === 'jpy'
                        ? formatJpy(summary.totalJpy)
                        : formatUsd(summary.totalUsd)
                  )
                  .join(' · ')}
                {')'}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <CurrencySelector variant="inline" align="right" />

          <button
            type="button"
            onClick={() => setBatchOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Heart className="h-3.5 w-3.5 fill-current" />
            <span>{batchOpen ? 'Close Multi-Add' : 'Multi-Card Deck Wishlist'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenMarket}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Browse Market</span>
          </button>
        </div>
      </div>

      {/* Per-Folder Wishlist Tabs + Combine Toggle */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => {
            setCombineCards((prev) => {
              const next = !prev;
              if (next) setSelectedFolderId('all');
              return next;
            });
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            combineCards
              ? 'border-sky-500 bg-sky-600 text-white shadow-xs'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:border-sky-400'
          }`}
          title="Merge identical cards from all folders into combined quantities instead of showing separate per-folder rows"
        >
          <Layers className="h-3.5 w-3.5" />
          <span>{combineCards ? 'Combined: All Folders' : 'Combine All Cards'}</span>
        </button>

        <div
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            !combineCards && selectedFolderId === 'all'
              ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400 hover:border-slate-400'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setCombineCards(false);
              setSelectedFolderId('all');
            }}
            className="inline-flex items-center gap-2 cursor-pointer"
          >
            <span>All Folders</span>
            <span className="font-mono text-[11px] tabular-nums opacity-80">
              ({totalAllCopies})
            </span>
          </button>
          <HelpTooltip
            text={FOLDER_TOOLTIPS.allActive}
            label="About All Folders"
            iconClassName="h-3 w-3"
          />
        </div>

        {folders.map((f) => {
          const stat = folderCounts.get(f.id) || { entries: 0, copies: 0, costIdr: 0 };
          const active = !combineCards && selectedFolderId === f.id;
          const isUnfoldered = f.id === DEFAULT_FOLDER_ID;
          const isSold = f.id === SOLD_FOLDER_ID;
          const isStaples = f.id === STAPLES_FOLDER_ID;
          const isProxy = Boolean(f.excludeFromValuation && !isSold && !isStaples);
          return (
            <div
              key={f.id}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                isUnfoldered
                  ? active
                    ? 'border-amber-500 border-l-4 border-l-amber-500 bg-amber-500/20 text-amber-900 dark:text-amber-200'
                    : 'border-amber-400/60 dark:border-amber-500/40 border-l-4 border-l-amber-500 bg-amber-50/80 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-500/15'
                  : isStaples || isSold || isProxy
                    ? active
                      ? 'border-violet-500 border-l-4 border-l-violet-500 bg-violet-500/15 text-violet-900 dark:text-violet-200'
                      : 'border-violet-400/50 dark:border-violet-500/40 border-l-4 border-l-violet-500 bg-violet-50/50 dark:bg-violet-500/10 text-violet-800 dark:text-violet-300 hover:bg-violet-100/60 dark:hover:bg-violet-500/15'
                    : active
                      ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400 hover:border-slate-400'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setCombineCards(false);
                  setSelectedFolderId(f.id);
                }}
                className="inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSold ? (
                  <Tag className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                ) : isUnfoldered ? (
                  <Layers className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{formatFolderPath(folders, f.id)}</span>
                {isUnfoldered && (
                  <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                    Default
                  </span>
                )}
                {isStaples && (
                  <span className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300">
                    Staples
                  </span>
                )}
                {isSold && (
                  <span className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300">
                    Sold
                  </span>
                )}
                {isProxy && (
                  <span className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300">
                    Proxy
                  </span>
                )}
                <span className="font-mono text-[10px] opacity-70">
                  {f.isPile ? 'Pile' : 'Deck'}
                </span>
                <span className="font-mono text-[11px] tabular-nums font-bold">
                  ({stat.copies})
                </span>
              </button>
              {(isUnfoldered || isStaples || isSold || isProxy) && (
                <HelpTooltip
                  text={
                    isUnfoldered
                      ? FOLDER_TOOLTIPS.unfoldered
                      : isStaples
                      ? FOLDER_TOOLTIPS.staples
                      : isSold
                      ? FOLDER_TOOLTIPS.sold
                      : FOLDER_TOOLTIPS.proxy
                  }
                  label={`About ${f.name}`}
                  iconClassName="h-3 w-3"
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Multi-Card Deck Wishlister Panel */}
      {batchOpen && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Batch Wishlist Multiple Cards into a Folder
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Each folder keeps its own independent wishlist—add the same card to different folders with different quantities
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBatchOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Target folder for wishlisted cards"
              value={batchFolderId}
              onChange={(e) => setBatchFolderId(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  Folder: {formatFolderPath(folders, f.id)} ({f.isPile ? 'Pile' : 'Deck'})
                </option>
              ))}
            </select>

            <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'oshi', label: 'Oshi' },
                  { id: 'holomem', label: 'Holomem' },
                  { id: 'support', label: 'Support' },
                  { id: 'cheer', label: 'Cheer' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setBatchCat(c.id)}
                  className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                    batchCat === c.id
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={batchQuery}
                onChange={(e) => setBatchQuery(e.target.value)}
                placeholder="Search card name, hBP01-038, Blue Cheer..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
              />
            </div>

            <select
              aria-label="Edition"
              value={effectiveBatchEdition}
              disabled={actionEdition !== 'mix'}
              onChange={(e) => setBatchEdition(e.target.value as CardEdition)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="JP">JP</option>
              <option value="EN">EN</option>
            </select>
          </div>

          {batchResults.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 max-h-60 overflow-y-auto">
              {batchResults.map((v) => {
                const p = computeVariantPrices(v, rates, effectiveBatchEdition);
                const batchUnit = getUnitDisplayAmount(
                  p.primaryIdr ?? 0,
                  p,
                  effectiveBatchEdition,
                  priceCurrency,
                  rates
                );
                const queued = batchQueue.find((x) => x.variantId === v.id)?.quantity || 0;
                const canAddEd = isVariantAvailableInEdition(v, effectiveBatchEdition);
                return (
                  <div
                    key={v.id}
                    className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs ${
                      canAddEd
                        ? 'hover:bg-slate-50 dark:hover:bg-slate-900/60'
                        : 'opacity-60 bg-slate-50/50 dark:bg-slate-900/30'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CardImage
                        variant={v}
                        preferredLang={effectiveBatchEdition === 'EN' ? 'en' : preferredLang}
                        compact
                        className="h-9 w-6 rounded-xs shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-950 dark:text-white truncate max-w-[240px]">
                          {v.nameEn}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          <span>{v.cardNumber}</span>
                          <RarityBadge rarity={v.rarity} size="xs" />
                          <span>{v.cardTypeLabel}</span>
                          <span>· {formatMoney(batchUnit, priceCurrency, true)}</span>
                          {secondaryCurrencies.map((code) => {
                            if (code === 'idr') {
                              return <span key={code}>· {formatIdr(p.primaryIdr, true)}</span>;
                            }
                            if (code === 'jpy') {
                              return p.jpJpy !== null ? (
                                <span key={code} className="text-rose-600 dark:text-rose-400">
                                  · {formatJpy(p.jpJpy)}
                                </span>
                              ) : null;
                            }
                            return p.usUsd !== null ? (
                              <span key={code} className="text-blue-600 dark:text-blue-400">
                                · {formatUsd(p.usUsd)}
                              </span>
                            ) : null;
                          })}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 font-mono shrink-0">
                      {!canAddEd ? (
                        <span className="rounded bg-amber-500/15 border border-amber-500/30 px-2 py-1 text-[10px] font-sans font-semibold text-amber-700 dark:text-amber-300">
                          Not in {effectiveBatchEdition}
                        </span>
                      ) : (
                        <>
                          {queued > 0 && (
                            <span className="mr-1 font-bold text-rose-500 tabular-nums">×{queued}</span>
                          )}
                          <button
                            type="button"
                            onClick={() => addToQueue(v.id, 1)}
                            className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-rose-600 hover:text-white hover:border-rose-600 cursor-pointer"
                          >
                            +1
                          </button>
                          {v.cardType !== 'oshi' && (
                            <button
                              type="button"
                              onClick={() => addToQueue(v.id, 4)}
                              className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-rose-600 hover:text-white hover:border-rose-600 cursor-pointer"
                            >
                              +4
                            </button>
                          )}
                          {v.cardType === 'cheer' && (
                            <button
                              type="button"
                              onClick={() => addToQueue(v.id, 20)}
                              className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-rose-600 hover:text-white hover:border-rose-600 cursor-pointer"
                            >
                              +20
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {batchQueue.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {batchQueue.map((q) => {
                  const v = variantMap.get(q.variantId);
                  if (!v) return null;
                  return (
                    <span
                      key={q.variantId}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                    >
                      <span className="font-mono font-bold text-rose-500">{q.quantity}×</span>
                      <span className="max-w-[140px] truncate">{v.nameEn}</span>
                      <button
                        type="button"
                        onClick={() => addToQueue(q.variantId, -q.quantity)}
                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={commitBatchWishlist}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer shrink-0"
              >
                Save {batchQueue.reduce((s, x) => s + x.quantity, 0)} Cards to “
                {folderMap.get(batchFolderId)?.name || 'Unfoldered'}”
              </button>
            </div>
          )}
        </section>
      )}

      {scopedEntryCount === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-16 text-center max-w-xl mx-auto">
          <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
            {activeFolderObj
              ? `No wishlisted cards in “${activeFolderObj.name}”`
              : 'No cards in your wishlist yet'}
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Each portfolio folder keeps its own wishlist—so you can separate the same card across multiple decks or folders with independent quantities and target prices.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setBatchOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Heart className="h-4 w-4 fill-current" />
              <span>Multi-Card Deck Wishlist</span>
            </button>
            <button
              type="button"
              onClick={onOpenMarket}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Explore Market Cards</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {combineCards
                    ? 'Combined Wishlist Cost'
                    : activeFolderObj
                    ? `${activeFolderObj.name} Cost`
                    : 'Total Wishlist Cost'}{' '}
                  ({summary.totalCopies} copies)
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                {formatMoney(summary.totalDisplayMarket, priceCurrency)}
              </div>
              {secondaryCurrencies.length > 0 && (
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5">
                  {secondaryCurrencies.map((code, idx) => (
                    <span key={code} className="inline-flex items-center gap-1.5">
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      {code === 'idr' ? (
                        <span>≈ {formatIdr(summary.totalMarketIdr)}</span>
                      ) : code === 'jpy' ? (
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">
                          JP {formatJpy(summary.totalJpy)}
                        </span>
                      ) : (
                        <span className="text-blue-600 dark:text-blue-400 font-semibold">
                          US {formatUsd(summary.totalUsd)}
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Combined Target Budget ({priceCurrency.toUpperCase()})
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                {summary.totalDisplayTarget !== null
                  ? formatMoney(summary.totalDisplayTarget, priceCurrency)
                  : 'Not set'}
              </div>
              {currencyPrefs.visible.idr && priceCurrency !== 'idr' && summary.totalTargetIdr > 0 && (
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  ≈ {formatIdr(summary.totalTargetIdr)}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Targets Reached Now
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {summary.targetHitCount} / {rows.length}
              </div>
            </div>
          </div>

          {/* Filter, Sorting, Category Separation & 5-Mode View Container */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            {/* Primary Toolbar: Search, Edition, Group Toggle, Sort, View Modes */}
            <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 p-4">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, JP name, hBP01-001, tag..."
                  aria-label="Filter wishlist cards"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-1.5 pl-9 pr-8 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Wishlisted Edition Filter */}
              <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-xs">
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
                    onClick={() => setEditionFilter(ed)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${
                      effectiveEditionFilter === ed
                        ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {ed === 'all' ? 'All' : ed}
                  </button>
                ))}
              </div>

              {/* Group by Oshi / Holomem / Support / Cheer Toggle */}
              <button
                type="button"
                onClick={() => setGroupByCategory((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  groupByCategory
                    ? 'border-sky-500/60 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                }`}
                title="Separate wishlist into Oshi Card, Holomem, Support, and Cheer sections"
              >
                <span>Separate by Type</span>
              </button>

              {groupByCategory && rows.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAllCategories}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {allCategoriesCollapsed ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronUp className="h-3.5 w-3.5" />
                  )}
                  <span>{allCategoriesCollapsed ? 'Expand All' : 'Collapse All'}</span>
                </button>
              )}

              {/* Card Sort Selector */}
              <select
                aria-label="Sort wishlist cards"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as WishlistSortMode)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                <option value="number-rarity">Card Number → Rarity</option>
                <option value="value-desc">Total Value: High → Low</option>
                <option value="value-asc">Total Value: Low → High</option>
                <option value="jp-price-desc">JP → IDR Price: High → Low</option>
                <option value="jp-price-asc">JP → IDR Price: Low → High</option>
                <option value="en-price-desc">EN → IDR Price: High → Low</option>
                <option value="en-price-asc">EN → IDR Price: Low → High</option>
                <option value="rarity-desc">Rarity: Highest First</option>
                <option value="spread-desc">JP/US Spread: Largest</option>
                <option value="qty-desc">Qty Needed: High → Low</option>
                <option value="name-asc">Name: A → Z</option>
              </select>

              {/* 5 View Modes Switcher */}
              <div
                role="group"
                aria-label="Wishlist view mode"
                className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 text-xs overflow-x-auto ml-auto"
              >
                {VIEW_MODES.map((m) => {
                  const Icon = m.icon;
                  const active = viewMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      title={`${m.label} view`}
                      onClick={() => setViewMode(m.id)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Full Filter Parity Row (matching Market Catalog & Portfolio tabs) */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-2.5">
              {products.length > 0 && (
                <select
                  aria-label="Filter by expansion set"
                  value={setFilter}
                  onChange={(e) => setSetFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none max-w-[200px] cursor-pointer"
                >
                  <option value="all">All Sets ({products.length})</option>
                  {products.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} — {p.shortNameEn}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Filter by rarity"
                value={rarityFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setRarityFilter(val);
                  setNoAltArtOnly(val === 'no-alt-art');
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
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
                value={cardTypeFilter}
                onChange={(e) => {
                  const next = e.target.value as 'all' | CardCategory;
                  setCardTypeFilter(next);
                  if (next !== 'holomem') setHolomemBloomFilter('all');
                  if (next !== 'support') setSupportSubtypeFilter('all');
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                <option value="all">All Types</option>
                <option value="oshi">Oshi Holomem</option>
                <option value="holomem">Holomem</option>
                <option value="support">Support</option>
                <option value="cheer">Cheer</option>
              </select>

              {cardTypeFilter === 'holomem' && (
                <select
                  aria-label="Filter by Holomem Bloom Level"
                  value={holomemBloomFilter}
                  onChange={(e) =>
                    setHolomemBloomFilter(e.target.value as HolomemBloomFilter)
                  }
                  className="rounded-lg border border-sky-300 dark:border-sky-600/60 bg-sky-50 dark:bg-sky-950/40 px-2.5 py-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300 focus:border-sky-500 focus:outline-none cursor-pointer"
                >
                  <option value="all">All Bloom Levels</option>
                  <option value="debut">Debut</option>
                  <option value="1st">1st Bloom</option>
                  <option value="2nd">2nd Bloom</option>
                  <option value="buzz">Buzz</option>
                  <option value="spot">Spot</option>
                </select>
              )}

              {cardTypeFilter === 'support' && (
                <select
                  aria-label="Filter by Support Subtype"
                  value={supportSubtypeFilter}
                  onChange={(e) =>
                    setSupportSubtypeFilter(e.target.value as SupportSubtypeFilter)
                  }
                  className="rounded-lg border border-emerald-300 dark:border-emerald-600/60 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 focus:border-emerald-500 focus:outline-none cursor-pointer"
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
                value={colorFilter}
                onChange={(e) => setColorFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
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
                value={editionAvailFilter}
                onChange={(e) => setEditionAvailFilter(e.target.value as EditionReleaseFilter)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                <option value="all">All Releases (JP &amp; EN)</option>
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
                value={marketFilter}
                onChange={(e) => setMarketFilter(e.target.value as MarketPriceFilter)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                <option value="all">All Variants (incl. Unpriced)</option>
                <option value="priced">Priced Only</option>
                <option value="jp">JP Yuyu-tei Priced</option>
                <option value="us">US TCGplayer Priced</option>
                <option value="both">Both JP &amp; US Priced</option>
              </select>

              <select
                aria-label="Filter by ownership"
                value={ownershipFilter}
                onChange={(e) => setOwnershipFilter(e.target.value as OwnershipFilter)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                <option value="all">All Ownership</option>
                <option value="owned">In My Portfolio</option>
                <option value="not-owned">Not Owned Yet</option>
              </select>

              <select
                aria-label="Filter by target price status"
                value={targetFilter}
                onChange={(e) => setTargetFilter(e.target.value as TargetStatusFilter)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                <option value="all">All Target Status</option>
                <option value="hit">At / Below Target</option>
                <option value="above">Above Target</option>
                <option value="unset">Watching (No Target)</option>
              </select>

              <button
                type="button"
                onClick={() => {
                  setNoAltArtOnly((v) => {
                    const next = !v;
                    if (!next && rarityFilter === 'no-alt-art') setRarityFilter('all');
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  noAltArtOnly
                    ? 'border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                }`}
              >
                <span>No Alt Art</span>
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer ml-auto"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset Filters</span>
                </button>
              )}
            </div>

            {rows.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  No wishlist cards match your current filters
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Try clearing or adjusting your set, rarity, color, card type, market, ownership, or edition filters.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Filters</span>
                </button>
              </div>
            ) : !groupByCategory ? (
              renderSectionView(rows)
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {WISHLIST_SECTIONS.map((section) => {
                  const bucket = categoryBreakdown[section.key];
                  if (bucket.rows.length === 0) return null;
                  const isCollapsed = collapsedCategories[section.key];
                  return (
                    <section key={section.key} className="bg-white dark:bg-[#111827]">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/90 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedCategories((prev) => ({
                              ...prev,
                              [section.key]: !prev[section.key],
                            }))
                          }
                          className="flex items-center gap-2 text-left cursor-pointer"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-4 w-4 text-slate-400" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400" />
                          )}
                          <h3 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                            {section.label}
                          </h3>
                          <span className="font-mono text-xs font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                            {bucket.copies} {bucket.copies === 1 ? 'copy' : 'copies'}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            · {bucket.rows.length} {bucket.rows.length === 1 ? 'card' : 'cards'}
                          </span>
                        </button>

                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {formatMoney(bucket.totalDisplay, priceCurrency)}
                          {secondaryCurrencies.length > 0 && (
                            <span className="ml-2 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              (
                              {secondaryCurrencies
                                .map((c) =>
                                  c === 'idr'
                                    ? formatIdr(bucket.totalIdr, true)
                                    : c === 'jpy'
                                      ? formatJpy(bucket.totalJpy)
                                      : formatUsd(bucket.totalUsd)
                                )
                                .join(' · ')}
                              )
                            </span>
                          )}
                        </span>
                      </div>

                      {!isCollapsed && renderSectionView(bucket.rows)}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
