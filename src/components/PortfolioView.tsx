import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  BookOpen,
  Bookmark,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Dices,
  Download,
  FileSpreadsheet,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Grid3x3,
  GripVertical,
  Heart,
  Info,
  Layers,
  LayoutGrid,
  LayoutList,
  List,
  Minus,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Table2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DEFAULT_FOLDER_ID,
  SOLD_FOLDER_ID,
  STAPLES_FOLDER_ID,
  isDefaultFolderId,
  type CardCategory,
  type CardCondition,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type PortfolioCardSortMode,
  type PortfolioFolder,
  type PortfolioItem,
  type PortfolioViewMode,
  type WishlistItem,
} from '../types';
import { useCurrency } from '../context/CurrencyContext';
import {
  RARITY_RANK,
  compareCardsByNumberThenRarity,
  computeVariantPrices,
  formatCurrencyAmount,
  formatIdr,
  formatIdrInCurrency,
  formatIdrWithPrefs,
  formatJpy,
  formatUsd,
  getVariantUnitCurrencyAmount,
} from '../utils/pricing';
import {
  buildFolderTree,
  flattenFolderTree,
  formatFolderPath,
  getAllFolderAndDescendantIds,
  getDescendantFolderIds,
  getFolderBreadcrumbs,
} from '../utils/folderTree';
import {
  matchesHolomemBloomFilter,
  matchesSupportSubtypeFilter,
  type HolomemBloomFilter,
  type SupportSubtypeFilter,
} from '../utils/cardFilters';
import { EditionBadge, RarityBadge, isVariantAvailableInEdition } from './CardBadges';
import { CardImage } from './CardImage';
import { CurrencySelector } from './CurrencySelector';
import { DeckInspectorModal } from './DeckInspectorModal';
import { FOLDER_TOOLTIPS, HelpTooltip } from './HelpTooltip';
import { NumericInput } from './NumericInput';
import { PortfolioMoveModal } from './PortfolioMoveModal';
import { StapleImportModal, type StapleImportEntry } from './StapleImportModal';

interface PortfolioViewProps {
  folders: PortfolioFolder[];
  portfolio: PortfolioItem[];
  wishlist: WishlistItem[];
  variants: CardVariant[];
  variantMap: Map<string, CardVariant>;
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  theme: 'dark' | 'light';
  onSelectCard: (variant: CardVariant) => void;
  onCreateFolder: (name: string, isPile: boolean, parentId?: string | null) => string;
  onUpdateFolder: (
    folderId: string,
    patch: Partial<Omit<PortfolioFolder, 'id' | 'createdAt'>>
  ) => void;
  onRenameFolder: (folderId: string, name: string) => void;
  onToggleFolderPile: (folderId: string, nextValue?: boolean) => void;
  onDeleteFolder: (folderId: string) => void;
  onReorderFolders: (orderedSiblingIds: string[]) => void;
  onReorderPortfolioItems: (orderedIds: string[], folderId?: string) => void;
  onImportFolderCards: (
    sourceFolderId: string,
    targetFolderId: string,
    customEntries?: StapleImportEntry[]
  ) => Promise<number>;
  onUpdateItem: (
    id: string,
    patch: Partial<Omit<PortfolioItem, 'id' | 'variantId'>>
  ) => void;
  onRemoveItem: (id: string) => void;
  onMoveItemToFolder: (
    itemId: string,
    targetFolderId: string,
    moveQuantity?: number
  ) => void;
  onBulkMoveItemsToFolder: (itemIds: string[], targetFolderId: string) => void;
  onCreateFolderAndMoveItem: (
    itemId: string,
    folderName: string,
    isPile: boolean,
    moveQuantity?: number
  ) => void;
  onBulkAddPortfolio: (
    entries: Array<{
      variantId: string;
      edition: CardEdition;
      condition?: CardCondition;
      quantity: number;
      buyPriceIdr: number;
      folderId?: string;
    }>
  ) => void;
  onUpsertWishlistCards: (
    entries: Array<{
      variantId: string;
      edition: CardEdition;
      quantity: number;
      folderId?: string;
    }>
  ) => void;
  onUpdateWishlistItem: (
    wishlistId: string,
    patch: Partial<Omit<WishlistItem, 'id' | 'variantId'>>
  ) => void;
  onRemoveWishlistItem: (wishlistId: string) => void;
  onMoveWishlistToFolder: (wishlistId: string, targetFolderId: string) => void;
  onDuplicateWishlistToFolder: (wishlistId: string, targetFolderId: string) => void;
  onAcquireWishlistCopies: (
    wishlistItem: WishlistItem,
    variant: CardVariant,
    unitPriceIdr: number,
    count: number
  ) => void;
  onOpenMarket: () => void;
  onOpenWishlist: () => void;
  onOpenDeckImport: () => void;
  onSeedStarterCards: () => void;
  onDownloadBackup: () => void;
  onRunUndoableBatch?: (label: string, fn: () => void) => void;
}

const DECK_SECTIONS: Array<{
  key: CardCategory;
  label: string;
  target: number | null;
  hint: string;
}> = [
  { key: 'oshi', label: 'Oshi Holomem', target: 1, hint: '1 Oshi leads your deck' },
  {
    key: 'holomem',
    label: 'Holomem',
    target: null,
    hint: 'Debut, 1st, 2nd & Spot Holomem (Main Deck)',
  },
  {
    key: 'support',
    label: 'Support',
    target: null,
    hint: 'Staff, Item, Event, Tool, Mascot & Fan (Main Deck)',
  },
  { key: 'cheer', label: 'Cheer', target: 20, hint: '20 Cheer cards in Cheer Deck' },
];

const VIEW_MODE_KEY = 'holotell_portfolio_view_mode_v1';
const BINDER_PAGE_SIZE = 9;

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

function readSavedViewMode(): PortfolioViewMode {
  if (typeof window === 'undefined') return 'grid';
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_KEY);
    if (
      raw === 'grid' ||
      raw === 'binder' ||
      raw === 'compact' ||
      raw === 'list' ||
      raw === 'table'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'grid';
}

interface EnrichedOwnedRow {
  item: PortfolioItem;
  variant: CardVariant;
  prices: ReturnType<typeof computeVariantPrices>;
  unitMarketIdr: number;
  totalMarketIdr: number;
  totalCostIdr: number;
  pnlIdr: number;
  pnlPct: number;
  folderName: string;
}

interface EnrichedWishlistRow {
  item: WishlistItem;
  variant: CardVariant;
  prices: ReturnType<typeof computeVariantPrices>;
  unitMarketIdr: number;
  qty: number;
  totalMarketIdr: number;
  folderName: string;
}

export function PortfolioView({
  folders,
  portfolio,
  wishlist,
  variants,
  variantMap,
  rates,
  preferredLang,
  theme,
  onSelectCard,
  onCreateFolder,
  onUpdateFolder,
  onRenameFolder,
  onToggleFolderPile,
  onDeleteFolder,
  onReorderFolders,
  onReorderPortfolioItems,
  onImportFolderCards,
  onUpdateItem,
  onRemoveItem,
  onMoveItemToFolder,
  onBulkMoveItemsToFolder,
  onCreateFolderAndMoveItem,
  onBulkAddPortfolio,
  onUpsertWishlistCards,
  onUpdateWishlistItem,
  onRemoveWishlistItem,
  onMoveWishlistToFolder,
  onDuplicateWishlistToFolder,
  onAcquireWishlistCopies,
  onOpenMarket,
  onOpenDeckImport,
  onSeedStarterCards,
  onDownloadBackup,
  onRunUndoableBatch,
}: PortfolioViewProps) {
  const { prefs: currencyPrefs, orderedCurrencies, actionEdition } = useCurrency();
  const secondaryCurrencies = orderedCurrencies.slice(1);
  const fmtMoney = (idrVal: number | null | undefined, compact = false) =>
    formatIdrInCurrency(idrVal, currencyPrefs.primary, rates, compact);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editionFilter, setEditionFilter] = useState<'all' | 'JP' | 'EN'>('all');
  const effectiveEditionFilter: 'all' | 'JP' | 'EN' =
    actionEdition === 'mix' ? editionFilter : actionEdition;
  const isMutedOtherEdition = (ed: CardEdition) =>
    (actionEdition === 'EN' && ed === 'JP') || (actionEdition === 'JP' && ed === 'EN');
  const mutedEditionLabel = (ed: CardEdition) =>
    ed === 'JP' ? 'Japanese cards' : 'English cards';
  const [cardTypeFilter, setCardTypeFilter] = useState<'all' | CardCategory>('all');
  const [holomemBloomFilter, setHolomemBloomFilter] = useState<HolomemBloomFilter>('all');
  const [supportSubtypeFilter, setSupportSubtypeFilter] = useState<SupportSubtypeFilter>('all');
  const [noAltArtOnly, setNoAltArtOnly] = useState(false);
  const [includeNestedCards, setIncludeNestedCards] = useState(true);
  const [showWishlisted, setShowWishlisted] = useState(true);
  const [allFoldersSortMode, setAllFoldersSortMode] = useState<PortfolioCardSortMode>('number-rarity');

  // View modes & Binder pagination
  const [viewMode, setViewMode] = useState<PortfolioViewMode>(() => readSavedViewMode());
  const [binderPage, setBinderPage] = useState<number>(0);

  // Collapsible UI state (Folders sidebar desktop/mobile, Summary KPIs, Deck sections, Charts, Folder tree)
  const [sidebarCollapsedDesktop, setSidebarCollapsedDesktop] = useState(false);
  const [mobileFoldersOpen, setMobileFoldersOpen] = useState(false);
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Set<string>>(new Set());
  const [summaryCollapsed, setSummaryCollapsed] = useState(false);
  const [chartsCollapsed, setChartsCollapsed] = useState(false);
  const [collapsedDeckSections, setCollapsedDeckSections] = useState<
    Record<CardCategory, boolean>
  >({
    oshi: false,
    holomem: false,
    support: false,
    cheer: false,
  });

  // Move cards state (single modal + bulk selection mode)
  const [movingItemId, setMovingItemId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [bulkTargetFolderId, setBulkTargetFolderId] = useState<string>(SOLD_FOLDER_ID);

  // Folder creation, nesting, drag-reorder & rename UI state
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderIsPile, setNewFolderIsPile] = useState(true);
  const [newFolderParentId, setNewFolderParentId] = useState<string | null>(null);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [dragOverCardId, setDragOverCardId] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [stapleImportSourceId, setStapleImportSourceId] = useState<string | null>(null);
  const [deckInspectorOpen, setDeckInspectorOpen] = useState(false);
  const [confirmGapMoveOpen, setConfirmGapMoveOpen] = useState(false);
  const [excludedGapWishIds, setExcludedGapWishIds] = useState<Set<string>>(new Set());

  // Drawers inside folder: (1) Include existing wishlist, (2) Quick Multi-Card Deck Wishlister
  const [wishlistPickerOpen, setWishlistPickerOpen] = useState(false);
  const [wishlistSearch, setWishlistSearch] = useState('');

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddQuery, setQuickAddQuery] = useState('');
  const [quickAddCategory, setQuickAddCategory] = useState<'all' | CardCategory>('all');
  const [quickAddEdition, setQuickAddEdition] = useState<CardEdition>('JP');
  const [quickQueue, setQuickQueue] = useState<Array<{ variantId: string; quantity: number }>>(
    []
  );

  const [copiedList, setCopiedList] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // Ignore storage errors
    }
  }, [viewMode]);

  const activeFolder = useMemo(() => {
    if (selectedFolderId === 'all') return null;
    return (
      folders.find((f) => f.id === selectedFolderId) ||
      folders.find((f) => f.id === DEFAULT_FOLDER_ID) ||
      folders[0] ||
      null
    );
  }, [folders, selectedFolderId]);

  const effectiveFolderId =
    selectedFolderId === 'all' ? 'all' : activeFolder?.id || DEFAULT_FOLDER_ID;
  const isSoldFolder = effectiveFolderId === SOLD_FOLDER_ID;
  const isStaplesFolder = effectiveFolderId === STAPLES_FOLDER_ID;
  const isProxyFolder = Boolean(
    activeFolder?.excludeFromValuation && !isSoldFolder && !isStaplesFolder
  );
  const isPileMode = activeFolder ? Boolean(activeFolder.isPile) : true;
  const activeCardSortMode: PortfolioCardSortMode = activeFolder
    ? activeFolder.cardSortMode || 'number-rarity'
    : allFoldersSortMode;

  const proxyBtnRef = useRef<HTMLButtonElement>(null);
  const [proxyTooltipOpen, setProxyTooltipOpen] = useState(false);
  const [proxyTooltipCoords, setProxyTooltipCoords] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  }>({ top: 0, left: 0, placement: 'top' });

  useEffect(() => {
    if (!proxyTooltipOpen || !proxyBtnRef.current) return;
    const updatePosition = () => {
      if (!proxyBtnRef.current) return;
      const rect = proxyBtnRef.current.getBoundingClientRect();
      const showBelow = rect.top < 110;
      const clampedLeft = Math.min(
        Math.max(rect.left + rect.width / 2, 144),
        window.innerWidth - 144
      );
      setProxyTooltipCoords({
        top: showBelow ? rect.bottom + 8 : rect.top - 8,
        left: clampedLeft,
        placement: showBelow ? 'bottom' : 'top',
      });
    };
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [proxyTooltipOpen]);

  const folderTreeNodes = useMemo(() => buildFolderTree(folders), [folders]);
  const visibleTreeRows = useMemo(
    () => flattenFolderTree(folderTreeNodes, collapsedFolderIds),
    [folderTreeNodes, collapsedFolderIds]
  );
  const allTreeRows = useMemo(() => flattenFolderTree(folderTreeNodes), [folderTreeNodes]);
  const activeBreadcrumbs = useMemo(
    () => getFolderBreadcrumbs(folders, effectiveFolderId),
    [folders, effectiveFolderId]
  );
  const activeChildFolders = useMemo(
    () =>
      allTreeRows
        .filter((r) => (r.folder.parentId || null) === (activeFolder?.id || '__none__'))
        .map((r) => r.folder),
    [allTreeRows, activeFolder]
  );

  const activeDescendantIds = useMemo(
    () =>
      activeFolder ? getDescendantFolderIds(folders, activeFolder.id) : new Set<string>(),
    [folders, activeFolder]
  );
  const showingRolledUpSubfolders = Boolean(
    activeFolder && includeNestedCards && activeDescendantIds.size > 0
  );
  const scopedFolderIds = useMemo(() => {
    if (!activeFolder) return new Set<string>();
    if (showingRolledUpSubfolders) {
      return getAllFolderAndDescendantIds(folders, activeFolder.id);
    }
    return new Set<string>([activeFolder.id]);
  }, [activeFolder, folders, showingRolledUpSubfolders]);

  const canManualReorderCards = Boolean(activeFolder && !showingRolledUpSubfolders);

  const excludedValuationFolderIds = useMemo(() => {
    const set = new Set<string>([SOLD_FOLDER_ID, STAPLES_FOLDER_ID]);
    for (const f of folders) {
      if (f.excludeFromValuation) set.add(f.id);
    }
    return set;
  }, [folders]);

  const toggleFolderCollapsed = (folderId: string) => {
    setCollapsedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const handleCardSortChange = (nextMode: PortfolioCardSortMode) => {
    if (activeFolder) {
      onUpdateFolder(activeFolder.id, { cardSortMode: nextMode });
    } else {
      setAllFoldersSortMode(nextMode);
    }
  };

  const hasActivePortfolioFilters = Boolean(
    search.trim() ||
      editionFilter !== 'all' ||
      cardTypeFilter !== 'all' ||
      holomemBloomFilter !== 'all' ||
      supportSubtypeFilter !== 'all' ||
      noAltArtOnly
  );

  const resetPortfolioFilters = () => {
    setSearch('');
    setEditionFilter('all');
    setCardTypeFilter('all');
    setHolomemBloomFilter('all');
    setSupportSubtypeFilter('all');
    setNoAltArtOnly(false);
  };

  // Keep bulk target folder valid & different from active folder when possible
  useEffect(() => {
    const fallback =
      folders.find((f) => f.id !== effectiveFolderId)?.id || DEFAULT_FOLDER_ID;
    if (
      !folders.some((f) => f.id === bulkTargetFolderId) ||
      bulkTargetFolderId === effectiveFolderId
    ) {
      setBulkTargetFolderId(fallback);
    }
  }, [folders, effectiveFolderId, bulkTargetFolderId]);

  // Reset binder page and selection when folder or filters change
  useEffect(() => {
    setBinderPage(0);
    setSelectedItemIds(new Set());
    setImportFeedback(null);
  }, [
    effectiveFolderId,
    search,
    editionFilter,
    cardTypeFilter,
    holomemBloomFilter,
    supportSubtypeFilter,
    noAltArtOnly,
    includeNestedCards,
    viewMode,
  ]);

  const folderNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of folders) map.set(f.id, formatFolderPath(folders, f.id));
    return map;
  }, [folders]);

  // Per-folder metrics (owned copies, owned value IDR, wishlisted copies, wishlist cost IDR)
  const folderStats = useMemo(() => {
    const map = new Map<
      string,
      {
        ownedCopies: number;
        ownedValueIdr: number;
        wishlistCopies: number;
        wishlistValueIdr: number;
      }
    >();
    for (const f of folders) {
      map.set(f.id, {
        ownedCopies: 0,
        ownedValueIdr: 0,
        wishlistCopies: 0,
        wishlistValueIdr: 0,
      });
    }

    for (const item of portfolio) {
      if (effectiveEditionFilter !== 'all' && item.edition !== effectiveEditionFilter) continue;
      const v = variantMap.get(item.variantId);
      if (!v) continue;
      const fid = map.has(item.folderId) ? item.folderId : DEFAULT_FOLDER_ID;
      const bucket = map.get(fid)!;
      const p = computeVariantPrices(v, rates, item.edition);
      bucket.ownedCopies += item.quantity;
      bucket.ownedValueIdr += (p.primaryIdr ?? 0) * item.quantity;
    }

    for (const w of wishlist) {
      if (effectiveEditionFilter !== 'all' && w.edition !== effectiveEditionFilter) continue;
      const v = variantMap.get(w.variantId);
      if (!v) continue;
      const fid = map.has(w.folderId) ? w.folderId : DEFAULT_FOLDER_ID;
      const bucket = map.get(fid);
      if (!bucket) continue;
      const p = computeVariantPrices(v, rates, w.edition);
      const qty = Math.max(1, w.quantity || 1);
      bucket.wishlistCopies += qty;
      bucket.wishlistValueIdr += (p.primaryIdr ?? 0) * qty;
    }

    return map;
  }, [folders, portfolio, wishlist, variantMap, rates, effectiveEditionFilter]);

  const folderRollupStats = useMemo(() => {
    const map = new Map<
      string,
      {
        totalOwnedCopies: number;
        nestedOwnedCopies: number;
        totalOwnedValueIdr: number;
        totalWishlistCopies: number;
      }
    >();
    for (const f of folders) {
      const scopeIds = getAllFolderAndDescendantIds(folders, f.id);
      const directStat = folderStats.get(f.id);
      let totalOwnedCopies = 0;
      let totalOwnedValueIdr = 0;
      let totalWishlistCopies = 0;
      for (const id of scopeIds) {
        if (id !== f.id && excludedValuationFolderIds.has(id)) continue;
        const st = folderStats.get(id);
        if (!st) continue;
        totalOwnedCopies += st.ownedCopies;
        totalOwnedValueIdr += st.ownedValueIdr;
        totalWishlistCopies += st.wishlistCopies;
      }
      map.set(f.id, {
        totalOwnedCopies,
        nestedOwnedCopies: Math.max(0, totalOwnedCopies - (directStat?.ownedCopies ?? 0)),
        totalOwnedValueIdr,
        totalWishlistCopies,
      });
    }
    return map;
  }, [folders, folderStats, excludedValuationFolderIds]);

  const folderCopyCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const [id, st] of folderRollupStats.entries()) {
      map.set(id, st.totalOwnedCopies);
    }
    return map;
  }, [folderRollupStats]);

  const validFolderIdsSet = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);

  // Enrich owned rows for current scope (All Active Folders excludes Sold, Support Staples & Proxy folders so owned counts/totals stay accurate)
  const ownedRows: EnrichedOwnedRow[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = portfolio
      .filter((item) => {
        const fid = validFolderIdsSet.has(item.folderId) ? item.folderId : DEFAULT_FOLDER_ID;
        if (effectiveFolderId === 'all') {
          if (excludedValuationFolderIds.has(fid)) return false;
        } else if (!scopedFolderIds.has(fid)) {
          return false;
        }
        // In EN/JP mode, keep opposite-edition cards visible (greyed out with label)
        if (
          effectiveEditionFilter !== 'all' &&
          item.edition !== effectiveEditionFilter &&
          !isMutedOtherEdition(item.edition)
        ) {
          return false;
        }
        return true;
      })
      .map((item) => {
        const variant = variantMap.get(item.variantId);
        if (!variant) return null;
        if (cardTypeFilter !== 'all' && variant.cardType !== cardTypeFilter) return null;
        if (
          cardTypeFilter === 'holomem' &&
          !matchesHolomemBloomFilter(variant, holomemBloomFilter)
        ) {
          return null;
        }
        if (
          cardTypeFilter === 'support' &&
          !matchesSupportSubtypeFilter(variant, supportSubtypeFilter)
        ) {
          return null;
        }
        if (noAltArtOnly && variant.artIndex !== 0) return null;
        if (q) {
          const hay =
            `${variant.nameEn} ${variant.nameJp} ${variant.cardNumber} ${variant.rarity}`.toLowerCase();
          if (!hay.includes(q)) return null;
        }
        const prices = computeVariantPrices(variant, rates, item.edition);
        const unitMarketIdr = prices.primaryIdr ?? 0;
        const totalMarketIdr = unitMarketIdr * item.quantity;
        const totalCostIdr = item.buyPriceIdr * item.quantity;
        const pnlIdr = totalMarketIdr - totalCostIdr;
        const pnlPct = totalCostIdr > 0 ? (pnlIdr / totalCostIdr) * 100 : 0;
        const folderName = folderNameMap.get(item.folderId) || 'Unfoldered';
        return {
          item,
          variant,
          prices,
          unitMarketIdr,
          totalMarketIdr,
          totalCostIdr,
          pnlIdr,
          pnlPct,
          folderName,
        };
      })
      .filter((x): x is EnrichedOwnedRow => x !== null);

    list.sort((a, b) => {
      switch (activeCardSortMode) {
        case 'manual': {
          const orderA = a.item.sortOrder ?? Number.MAX_SAFE_INTEGER;
          const orderB = b.item.sortOrder ?? Number.MAX_SAFE_INTEGER;
          if (orderA !== orderB) return orderA - orderB;
          return compareCardsByNumberThenRarity(a.variant, b.variant);
        }
        case 'value-desc':
          return (
            b.totalMarketIdr - a.totalMarketIdr ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
        case 'value-asc':
          return (
            a.totalMarketIdr - b.totalMarketIdr ||
            compareCardsByNumberThenRarity(a.variant, b.variant)
          );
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

    return list;
  }, [
    portfolio,
    validFolderIdsSet,
    effectiveFolderId,
    scopedFolderIds,
    effectiveEditionFilter,
    actionEdition,
    cardTypeFilter,
    holomemBloomFilter,
    supportSubtypeFilter,
    noAltArtOnly,
    search,
    variantMap,
    rates,
    folderNameMap,
    activeCardSortMode,
    excludedValuationFolderIds,
  ]);

  // Enrich wishlisted rows belonging to current folder (or all active folders / nested subfolders)
  const folderWishlistRows: EnrichedWishlistRow[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = wishlist
      .filter((w) => {
        const fid = validFolderIdsSet.has(w.folderId) ? w.folderId : DEFAULT_FOLDER_ID;
        if (effectiveFolderId === 'all') {
          return fid !== SOLD_FOLDER_ID && fid !== STAPLES_FOLDER_ID;
        }
        return scopedFolderIds.has(fid);
      })
      .filter((w) => effectiveEditionFilter === 'all' || w.edition === effectiveEditionFilter)
      .map((w) => {
        const variant = variantMap.get(w.variantId);
        if (!variant) return null;
        if (cardTypeFilter !== 'all' && variant.cardType !== cardTypeFilter) return null;
        if (
          cardTypeFilter === 'holomem' &&
          !matchesHolomemBloomFilter(variant, holomemBloomFilter)
        ) {
          return null;
        }
        if (
          cardTypeFilter === 'support' &&
          !matchesSupportSubtypeFilter(variant, supportSubtypeFilter)
        ) {
          return null;
        }
        if (noAltArtOnly && variant.artIndex !== 0) return null;
        if (q) {
          const hay =
            `${variant.nameEn} ${variant.nameJp} ${variant.cardNumber} ${variant.rarity}`.toLowerCase();
          if (!hay.includes(q)) return null;
        }
        const prices = computeVariantPrices(variant, rates, w.edition);
        const unitMarketIdr = prices.primaryIdr ?? 0;
        const qty = Math.max(1, w.quantity || 1);
        const totalMarketIdr = unitMarketIdr * qty;
        const folderName = folderNameMap.get(w.folderId) || 'Unfoldered';
        return { item: w, variant, prices, unitMarketIdr, qty, totalMarketIdr, folderName };
      })
      .filter((x): x is EnrichedWishlistRow => x !== null);

    list.sort((a, b) => compareCardsByNumberThenRarity(a.variant, b.variant));
    return list;
  }, [
    wishlist,
    validFolderIdsSet,
    effectiveFolderId,
    scopedFolderIds,
    effectiveEditionFilter,
    cardTypeFilter,
    holomemBloomFilter,
    supportSubtypeFilter,
    noAltArtOnly,
    search,
    variantMap,
    rates,
    folderNameMap,
  ]);

  const visibleWishlistRows = showWishlisted ? folderWishlistRows : [];

  // Index copies already owned in OTHER active folders (excludes Sold, Support Staples, and current folder scope)
  const ownedElsewhereIndex = useMemo(() => {
    type OwnedMatch = {
      item: PortfolioItem;
      folderId: string;
      folderName: string;
      qty: number;
      rarity: string;
      edition: CardEdition;
    };
    const exactByVariantEdition = new Map<string, OwnedMatch[]>();
    const anyByVariant = new Map<string, OwnedMatch[]>();
    const byCardNumber = new Map<string, OwnedMatch[]>();

    for (const item of portfolio) {
      const fid = validFolderIdsSet.has(item.folderId) ? item.folderId : DEFAULT_FOLDER_ID;
      if (excludedValuationFolderIds.has(fid)) continue;
      if (effectiveFolderId !== 'all' && scopedFolderIds.has(fid)) continue;
      const qty = Math.max(0, Math.round(item.quantity || 0));
      if (qty <= 0) continue;
      const variant = variantMap.get(item.variantId);
      if (!variant) continue;

      const match: OwnedMatch = {
        item,
        folderId: fid,
        folderName: folderNameMap.get(fid) || 'Unfoldered',
        qty,
        rarity: variant.rarity,
        edition: item.edition,
      };

      const exactKey = `${item.variantId}::${item.edition}`;
      const exactList = exactByVariantEdition.get(exactKey) || [];
      exactList.push(match);
      exactByVariantEdition.set(exactKey, exactList);

      const varList = anyByVariant.get(item.variantId) || [];
      varList.push(match);
      anyByVariant.set(item.variantId, varList);

      const code = variant.cardNumber.trim().toUpperCase();
      const numList = byCardNumber.get(code) || [];
      numList.push(match);
      byCardNumber.set(code, numList);
    }

    return { exactByVariantEdition, anyByVariant, byCardNumber };
  }, [
    portfolio,
    validFolderIdsSet,
    effectiveFolderId,
    scopedFolderIds,
    variantMap,
    folderNameMap,
    excludedValuationFolderIds,
  ]);

  const getWishlistGapMatch = (w: EnrichedWishlistRow) => {
    if (effectiveFolderId === 'all' || isSoldFolder || isStaplesFolder) return null;
    const exactKey = `${w.item.variantId}::${w.item.edition}`;
    const exactMatches = ownedElsewhereIndex.exactByVariantEdition.get(exactKey) || [];
    if (exactMatches.length > 0) {
      const totalAvailable = exactMatches.reduce((s, m) => s + m.qty, 0);
      return { kind: 'exact' as const, primary: exactMatches[0], matches: exactMatches, totalAvailable };
    }
    const sameVariantDiffEd = ownedElsewhereIndex.anyByVariant.get(w.item.variantId) || [];
    if (sameVariantDiffEd.length > 0) {
      const totalAvailable = sameVariantDiffEd.reduce((s, m) => s + m.qty, 0);
      return {
        kind: 'edition' as const,
        primary: sameVariantDiffEd[0],
        matches: sameVariantDiffEd,
        totalAvailable,
      };
    }
    const code = w.variant.cardNumber.trim().toUpperCase();
    const altCardMatches = (ownedElsewhereIndex.byCardNumber.get(code) || []).filter(
      (m) => m.item.variantId !== w.item.variantId
    );
    if (altCardMatches.length > 0) {
      const totalAvailable = altCardMatches.reduce((s, m) => s + m.qty, 0);
      return {
        kind: 'rarity' as const,
        primary: altCardMatches[0],
        matches: altCardMatches,
        totalAvailable,
      };
    }
    return null;
  };

  const executeFulfillWishlistTransfer = (
    w: EnrichedWishlistRow,
    sourceItem: PortfolioItem,
    availableQty: number
  ) => {
    const moveQty = Math.min(w.qty, availableQty);
    if (moveQty <= 0) return;
    onMoveItemToFolder(sourceItem.id, w.item.folderId, moveQty);
    if (w.qty <= moveQty) {
      onRemoveWishlistItem(w.item.id);
    } else {
      onUpdateWishlistItem(w.item.id, { quantity: w.qty - moveQty });
    }
  };

  const handleFulfillWishlistFromOwned = (
    w: EnrichedWishlistRow,
    sourceItem: PortfolioItem,
    availableQty: number
  ) => {
    const moveQty = Math.min(w.qty, availableQty);
    if (moveQty <= 0) return;
    if (onRunUndoableBatch) {
      onRunUndoableBatch(
        `Moved ${moveQty}× ${w.variant.nameEn} to ${w.folderName}`,
        () => executeFulfillWishlistTransfer(w, sourceItem, availableQty)
      );
    } else {
      executeFulfillWishlistTransfer(w, sourceItem, availableQty);
    }
  };

  const gapFulfillableRows = useMemo(() => {
    if (effectiveFolderId === 'all' || isSoldFolder || isStaplesFolder) return [];
    const results: Array<{
      wish: EnrichedWishlistRow;
      sourceItem: PortfolioItem;
      folderName: string;
      moveQty: number;
    }> = [];
    const remainingBySourceId = new Map<string, number>();
    for (const w of folderWishlistRows) {
      const exactKey = `${w.item.variantId}::${w.item.edition}`;
      const exactMatches = ownedElsewhereIndex.exactByVariantEdition.get(exactKey) || [];
      if (exactMatches.length === 0) continue;
      for (const m of exactMatches) {
        const avail = remainingBySourceId.get(m.item.id) ?? m.item.quantity;
        if (avail <= 0) continue;
        const moveQty = Math.min(w.qty, avail);
        results.push({
          wish: w,
          sourceItem: m.item,
          folderName: m.folderName,
          moveQty,
        });
        remainingBySourceId.set(m.item.id, avail - moveQty);
        break;
      }
    }
    return results;
  }, [effectiveFolderId, isSoldFolder, isStaplesFolder, folderWishlistRows, ownedElsewhereIndex]);

  const handleConfirmBulkMoveAvailable = () => {
    const selectedEntries = gapFulfillableRows.filter(
      (entry) => !excludedGapWishIds.has(entry.wish.item.id)
    );
    if (selectedEntries.length === 0) {
      setConfirmGapMoveOpen(false);
      return;
    }
    const totalMoved = selectedEntries.reduce((s, r) => s + r.moveQty, 0);
    const destLabel = activeFolder?.name || 'deck folder';
    const runMoves = () => {
      for (const entry of selectedEntries) {
        executeFulfillWishlistTransfer(entry.wish, entry.sourceItem, entry.moveQty);
      }
    };
    if (onRunUndoableBatch) {
      onRunUndoableBatch(
        `Moved ${totalMoved} available card${totalMoved === 1 ? '' : 's'} into ${destLabel}`,
        runMoves
      );
    } else {
      runMoves();
    }
    setConfirmGapMoveOpen(false);
    setExcludedGapWishIds(new Set());
  };

  const deckAuditEntries = useMemo(
    () => [
      ...ownedRows.map((r) => ({
        variant: r.variant,
        quantity: r.item.quantity,
        edition: r.item.edition,
        isWishlisted: false,
      })),
      ...folderWishlistRows.map((w) => ({
        variant: w.variant,
        quantity: w.qty,
        edition: w.item.edition,
        isWishlisted: true,
      })),
    ],
    [ownedRows, folderWishlistRows]
  );

  // Totals & Deck Readiness counts (Support Staples & Proxy folders never count toward owned cards or portfolio value)
  const totals = useMemo(() => {
    let marketIdr = 0;
    let costIdr = 0;
    let copies = 0;
    let unique = 0;
    let templateCopies = 0;
    let templateReferenceIdr = 0;
    let proxyCopies = 0;
    let proxyReferenceIdr = 0;
    let jpValueIdr = 0;
    let enValueIdr = 0;
    let totalJpy = 0;
    let totalUsd = 0;

    const ownedByCategory: Record<CardCategory, number> = {
      oshi: 0,
      holomem: 0,
      support: 0,
      cheer: 0,
    };
    const wishByCategory: Record<CardCategory, number> = {
      oshi: 0,
      holomem: 0,
      support: 0,
      cheer: 0,
    };

    for (const row of ownedRows) {
      if (isMutedOtherEdition(row.item.edition)) continue;
      unique += 1;
      if (isStaplesFolder || row.item.folderId === STAPLES_FOLDER_ID) {
        templateCopies += row.item.quantity;
        templateReferenceIdr += row.totalMarketIdr;
        ownedByCategory[row.variant.cardType] += row.item.quantity;
        continue;
      }
      const isRowProxy =
        isProxyFolder ||
        (row.item.folderId !== SOLD_FOLDER_ID &&
          excludedValuationFolderIds.has(row.item.folderId));
      if (isRowProxy) {
        proxyCopies += row.item.quantity;
        proxyReferenceIdr += row.totalMarketIdr;
        ownedByCategory[row.variant.cardType] += row.item.quantity;
        continue;
      }
      copies += row.item.quantity;
      ownedByCategory[row.variant.cardType] += row.item.quantity;
      marketIdr += row.totalMarketIdr;
      costIdr += row.totalCostIdr;
      if (row.item.edition === 'JP') jpValueIdr += row.totalMarketIdr;
      else enValueIdr += row.totalMarketIdr;
      if (row.prices.jpJpy !== null) totalJpy += row.prices.jpJpy * row.item.quantity;
      if (row.prices.usUsd !== null) totalUsd += row.prices.usUsd * row.item.quantity;
    }

    let wishlistCopies = 0;
    let wishlistCostIdr = 0;
    for (const w of folderWishlistRows) {
      wishlistCopies += w.qty;
      wishlistCostIdr += w.totalMarketIdr;
      wishByCategory[w.variant.cardType] += w.qty;
    }

    const pnlIdr = marketIdr - costIdr;
    const pnlPct = costIdr > 0 ? (pnlIdr / costIdr) * 100 : 0;

    return {
      marketIdr,
      costIdr,
      pnlIdr,
      pnlPct,
      copies,
      templateCopies,
      templateReferenceIdr,
      proxyCopies,
      proxyReferenceIdr,
      unique,
      jpValueIdr,
      enValueIdr,
      totalJpy,
      totalUsd,
      wishlistUnique: folderWishlistRows.length,
      wishlistCopies,
      wishlistCostIdr,
      ownedByCategory,
      wishByCategory,
    };
  }, [
    ownedRows,
    folderWishlistRows,
    excludedValuationFolderIds,
    isStaplesFolder,
    isProxyFolder,
    actionEdition,
  ]);

  // Active folders summary (excludes Sold, Support Staples & Proxy folders completely from counts & value)
  const allActiveSummary = useMemo(() => {
    let copies = 0;
    let valueIdr = 0;
    for (const [fid, stat] of folderStats.entries()) {
      if (excludedValuationFolderIds.has(fid)) continue;
      copies += stat.ownedCopies;
      valueIdr += stat.ownedValueIdr;
    }
    return { copies, valueIdr };
  }, [folderStats, excludedValuationFolderIds]);

  // Ordered entries for Binder 3x3 view (Deck Mode groups by Oshi -> Holomem -> Support -> Cheer, preserving active sort order inside sections)
  const binderEntries = useMemo(() => {
    const categoryOrder: Record<CardCategory, number> = {
      oshi: 0,
      holomem: 1,
      support: 2,
      cheer: 3,
    };
    const sortedOwned = isPileMode
      ? ownedRows
      : [...ownedRows].sort(
          (a, b) => categoryOrder[a.variant.cardType] - categoryOrder[b.variant.cardType]
        );
    const sortedWish = isPileMode
      ? visibleWishlistRows
      : [...visibleWishlistRows].sort(
          (a, b) => categoryOrder[a.variant.cardType] - categoryOrder[b.variant.cardType]
        );
    return [
      ...sortedOwned.map((row) => ({ kind: 'owned' as const, row })),
      ...sortedWish.map((row) => ({ kind: 'wish' as const, row })),
    ];
  }, [ownedRows, visibleWishlistRows, isPileMode]);

  const totalBinderPages = Math.max(1, Math.ceil(binderEntries.length / BINDER_PAGE_SIZE));
  const safeBinderPage = Math.min(binderPage, totalBinderPages - 1);
  const currentBinderSlice = binderEntries.slice(
    safeBinderPage * BINDER_PAGE_SIZE,
    (safeBinderPage + 1) * BINDER_PAGE_SIZE
  );

  // Quick Multi-Card Deck Search Results (default sorted by Card # -> Rarity)
  const quickSearchResults = useMemo(() => {
    const q = quickAddQuery.trim().toLowerCase();
    if (!q && quickAddCategory === 'all') return [];
    return variants
      .filter((v) => {
        if (quickAddCategory !== 'all' && v.cardType !== quickAddCategory) return false;
        if (!q) return true;
        const hay =
          `${v.nameEn} ${v.nameJp} ${v.cardNumber} ${v.rarity} ${v.setCode} ${v.colors.join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .sort(compareCardsByNumberThenRarity)
      .slice(0, 14);
  }, [variants, quickAddQuery, quickAddCategory]);

  const queueQuickCard = (variantId: string, delta: number) => {
    setQuickQueue((prev) => {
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

  const quickQueueSummary = useMemo(() => {
    let totalCards = 0;
    let totalIdr = 0;
    for (const q of quickQueue) {
      const v = variantMap.get(q.variantId);
      if (!v) continue;
      const p = computeVariantPrices(v, rates, quickAddEdition);
      totalCards += q.quantity;
      totalIdr += (p.primaryIdr ?? 0) * q.quantity;
    }
    return { totalCards, totalIdr };
  }, [quickQueue, variantMap, rates, quickAddEdition]);

  const commitQuickQueueAsWishlist = () => {
    if (!activeFolder || quickQueue.length === 0) return;
    const resolvedQueue = quickQueue
      .map((q) => {
        const v = variantMap.get(q.variantId);
        if (!v) return null;
        let ed = quickAddEdition;
        if (!isVariantAvailableInEdition(v, ed)) {
          const alt: CardEdition = ed === 'JP' ? 'EN' : 'JP';
          if (isVariantAvailableInEdition(v, alt)) {
            ed = alt;
          }
        }
        return { ...q, edition: ed };
      })
      .filter((q): q is NonNullable<typeof q> => q !== null);

    if (resolvedQueue.length === 0) return;
    onUpsertWishlistCards(
      resolvedQueue.map((q) => ({
        variantId: q.variantId,
        edition: q.edition,
        quantity: q.quantity,
        folderId: activeFolder.id,
      }))
    );
    setQuickQueue([]);
    setQuickAddQuery('');
    setQuickAddOpen(false);
  };

  const commitQuickQueueAsOwned = () => {
    if (!activeFolder || quickQueue.length === 0) return;
    const resolvedQueue = quickQueue
      .map((q) => {
        const v = variantMap.get(q.variantId);
        if (!v) return null;
        let ed = quickAddEdition;
        if (!isVariantAvailableInEdition(v, ed)) {
          const alt: CardEdition = ed === 'JP' ? 'EN' : 'JP';
          if (isVariantAvailableInEdition(v, alt)) {
            ed = alt;
          }
        }
        const p = computeVariantPrices(v, rates, ed);
        return {
          variantId: q.variantId,
          edition: ed,
          quantity: q.quantity,
          buyPriceIdr: p?.primaryIdr ?? 0,
          folderId: activeFolder.id,
        };
      })
      .filter((q): q is NonNullable<typeof q> => q !== null);

    if (resolvedQueue.length === 0) return;
    onBulkAddPortfolio(resolvedQueue);
    setQuickQueue([]);
    setQuickAddQuery('');
    setQuickAddOpen(false);
  };

  // Wishlist entries from OTHER folders that can be copied or moved into activeFolder
  const wishlistPickerRows = useMemo(() => {
    if (!activeFolder) return [];
    const q = wishlistSearch.trim().toLowerCase();
    const activeVariantIds = new Set(
      wishlist.filter((w) => w.folderId === activeFolder.id).map((w) => w.variantId)
    );
    return wishlist
      .filter((w) => w.folderId !== activeFolder.id)
      .map((w) => {
        const variant = variantMap.get(w.variantId);
        if (!variant) return null;
        if (q) {
          const hay =
            `${variant.nameEn} ${variant.nameJp} ${variant.cardNumber} ${variant.rarity}`.toLowerCase();
          if (!hay.includes(q)) return null;
        }
        const prices = computeVariantPrices(variant, rates, w.edition);
        const sourceFolderName = folderNameMap.get(w.folderId) || 'Unfoldered';
        return {
          item: w,
          variant,
          prices,
          sourceFolderName,
          alreadyInActive: activeVariantIds.has(w.variantId),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [wishlist, folderNameMap, activeFolder, wishlistSearch, variantMap, rates]);

  // Charts for current folder / scope
  const valueBySet = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of ownedRows) {
      map.set(row.variant.setCode, (map.get(row.variant.setCode) || 0) + row.totalMarketIdr);
    }
    return Array.from(map.entries())
      .map(([setCode, valueIdr]) => ({ setCode, valueIdr }))
      .sort((a, b) => b.valueIdr - a.valueIdr)
      .slice(0, 8);
  }, [ownedRows]);

  const valueByRarity = useMemo(() => {
    const map = new Map<string, { valueIdr: number; count: number }>();
    for (const row of ownedRows) {
      const cur = map.get(row.variant.rarity) || { valueIdr: 0, count: 0 };
      cur.valueIdr += row.totalMarketIdr;
      cur.count += row.item.quantity;
      map.set(row.variant.rarity, cur);
    }
    return Array.from(map.entries())
      .map(([rarity, info]) => ({ rarity, valueIdr: info.valueIdr, count: info.count }))
      .sort((a, b) => (RARITY_RANK[b.rarity] ?? 0) - (RARITY_RANK[a.rarity] ?? 0));
  }, [ownedRows]);

  const movingItem = useMemo(
    () => (movingItemId ? portfolio.find((i) => i.id === movingItemId) || null : null),
    [movingItemId, portfolio]
  );
  const movingVariant = useMemo(
    () => (movingItem ? variantMap.get(movingItem.variantId) || null : null),
    [movingItem, variantMap]
  );

  const toggleItemSelection = (itemId: string) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedItemIds(new Set(ownedRows.map((r) => r.item.id)));
  };

  const handleBulkMoveSubmit = (targetId: string) => {
    const ids = Array.from(selectedItemIds);
    if (ids.length === 0 || !targetId) return;
    onBulkMoveItemsToFolder(ids, targetId);
    setSelectedItemIds(new Set());
    setSelectMode(false);
  };

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const id = onCreateFolder(newFolderName.trim(), newFolderIsPile, newFolderParentId);
    if (newFolderParentId) {
      setCollapsedFolderIds((prev) => {
        const next = new Set(prev);
        next.delete(newFolderParentId);
        return next;
      });
    }
    setSelectedFolderId(id);
    setNewFolderName('');
    setNewFolderIsPile(true);
    setNewFolderParentId(null);
    setCreatingFolder(false);
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (renamingFolderId && renameText.trim()) {
      onRenameFolder(renamingFolderId, renameText.trim());
    }
    setRenamingFolderId(null);
    setRenameText('');
  };

  const handleDeleteActiveFolder = () => {
    if (!activeFolder || activeFolder.isDefault) return;
    const fallbackParent = activeFolder.parentId || 'all';
    onDeleteFolder(activeFolder.id);
    setSelectedFolderId(fallbackParent);
  };

  const nudgeFolderOrder = (folder: PortfolioFolder, delta: -1 | 1) => {
    if (isDefaultFolderId(folder.id)) return;
    const siblings = allTreeRows
      .filter(
        (r) =>
          (r.folder.parentId || null) === (folder.parentId || null) &&
          !isDefaultFolderId(r.folder.id)
      )
      .map((r) => r.folder.id);
    const idx = siblings.indexOf(folder.id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= siblings.length) return;
    const nextOrder = [...siblings];
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(targetIdx, 0, moved);
    onReorderFolders(nextOrder);
  };

  const handleFolderDrop = (targetFolder: PortfolioFolder) => {
    const sourceId = draggingFolderId;
    setDraggingFolderId(null);
    setDragOverFolderId(null);
    if (!sourceId || sourceId === targetFolder.id) return;
    const srcFolder = folders.find((f) => f.id === sourceId);
    if (!srcFolder || isDefaultFolderId(srcFolder.id) || isDefaultFolderId(targetFolder.id)) {
      return;
    }
    // Same parent -> reorder sibling order
    if ((srcFolder.parentId || null) === (targetFolder.parentId || null)) {
      const siblings = allTreeRows
        .filter(
          (r) =>
            (r.folder.parentId || null) === (srcFolder.parentId || null) &&
            !isDefaultFolderId(r.folder.id)
        )
        .map((r) => r.folder.id);
      const fromIdx = siblings.indexOf(sourceId);
      const toIdx = siblings.indexOf(targetFolder.id);
      if (fromIdx >= 0 && toIdx >= 0) {
        const nextOrder = [...siblings];
        const [moved] = nextOrder.splice(fromIdx, 1);
        nextOrder.splice(toIdx, 0, moved);
        onReorderFolders(nextOrder);
      }
      return;
    }
    // Different parent -> nest under targetFolder (cycle-safe)
    const descendants = getDescendantFolderIds(folders, srcFolder.id);
    if (!descendants.has(targetFolder.id)) {
      onUpdateFolder(srcFolder.id, { parentId: targetFolder.id });
    }
  };

  const nudgeCardOrder = (itemId: string, delta: -1 | 1) => {
    if (!activeFolder || !canManualReorderCards) return;
    const ids = ownedRows.map((r) => r.item.id);
    const idx = ids.indexOf(itemId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= ids.length) return;
    const nextIds = [...ids];
    const [moved] = nextIds.splice(idx, 1);
    nextIds.splice(targetIdx, 0, moved);
    onReorderPortfolioItems(nextIds, activeFolder.id);
  };

  const handleCardDrop = (targetItemId: string) => {
    const sourceId = draggingCardId;
    setDraggingCardId(null);
    setDragOverCardId(null);
    if (!activeFolder || !canManualReorderCards || !sourceId || sourceId === targetItemId) return;
    const ids = ownedRows.map((r) => r.item.id);
    const fromIdx = ids.indexOf(sourceId);
    const toIdx = ids.indexOf(targetItemId);
    if (fromIdx < 0 || toIdx < 0) return;
    const nextIds = [...ids];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    onReorderPortfolioItems(nextIds, activeFolder.id);
  };

  const handleConfirmFolderImport = async (
    sourceFolderId: string,
    targetFolderId: string,
    customEntries: StapleImportEntry[]
  ): Promise<number> => {
    if (importBusy) return 0;
    setImportBusy(true);
    setImportFeedback(null);
    try {
      const count = await onImportFolderCards(sourceFolderId, targetFolderId, customEntries);
      const srcName = folderNameMap.get(sourceFolderId) || 'Folder';
      setImportFeedback(
        count > 0
          ? `Imported ${count} card cop${count === 1 ? 'y' : 'ies'} from ${srcName}`
          : `No new copies imported from ${srcName}`
      );
      return count;
    } finally {
      setImportBusy(false);
    }
  };

  const allDeckSectionsCollapsed = DECK_SECTIONS.every(
    (s) => collapsedDeckSections[s.key]
  );

  const toggleAllDeckSections = () => {
    const nextVal = !allDeckSectionsCollapsed;
    setCollapsedDeckSections({
      oshi: nextVal,
      holomem: nextVal,
      support: nextVal,
      cheer: nextVal,
    });
  };

  const copyFolderList = async () => {
    const lines: string[] = [];

    const appendGroupLines = (oRows: EnrichedOwnedRow[], wRows: EnrichedWishlistRow[]) => {
      if (!isPileMode) {
        for (const sec of DECK_SECTIONS) {
          const secOwned = oRows.filter((r) => r.variant.cardType === sec.key);
          const secWish = wRows.filter((w) => w.variant.cardType === sec.key);
          if (secOwned.length === 0 && secWish.length === 0) continue;
          lines.push(`# ${sec.label}`);
          for (const r of secOwned) {
            lines.push(`${r.item.quantity} ${r.variant.cardNumber} ${r.variant.rarity}`);
          }
          for (const w of secWish) {
            lines.push(`${w.qty} ${w.variant.cardNumber} ${w.variant.rarity} # wishlisted`);
          }
          lines.push('');
        }
      } else {
        for (const r of oRows) {
          lines.push(`${r.item.quantity} ${r.variant.cardNumber} ${r.variant.rarity}`);
        }
        if (wRows.length > 0) {
          lines.push('', '# Wishlisted in pile:');
          for (const w of wRows) {
            lines.push(`${w.qty} ${w.variant.cardNumber} ${w.variant.rarity} (${w.variant.nameEn})`);
          }
        }
      }
    };

    if (showingRolledUpSubfolders && activeFolder) {
      lines.push(`# [Folder: ${activeFolder.name}]`);
      const rootOwned = ownedRows.filter((r) => r.item.folderId === activeFolder.id);
      const rootWish = visibleWishlistRows.filter((w) => w.item.folderId === activeFolder.id);
      if (rootOwned.length > 0 || rootWish.length > 0) {
        appendGroupLines(rootOwned, rootWish);
      }

      for (const node of allTreeRows) {
        if (!activeDescendantIds.has(node.folder.id)) continue;
        const subOwned = ownedRows.filter((r) => r.item.folderId === node.folder.id);
        const subWish = visibleWishlistRows.filter((w) => w.item.folderId === node.folder.id);
        if (subOwned.length === 0 && subWish.length === 0) continue;
        lines.push('', `# [Subfolder: ${node.folder.name}]`);
        appendGroupLines(subOwned, subWish);
      }
    } else {
      appendGroupLines(ownedRows, visibleWishlistRows);
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n').trim());
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const exportCsv = () => {
    const headers = [
      'Status',
      'Folder',
      'Mode',
      'Deck Section',
      'Card Number',
      'Name (EN)',
      'Rarity',
      'Set',
      'Edition',
      'Quantity',
      'Buy / Target (IDR)',
      'Unit Market (IDR)',
      'Total Market (IDR)',
      'P&L (IDR)',
    ];
    const rows: Array<Array<string | number>> = ownedRows.map((r) => {
      const f = folders.find((fl) => fl.id === r.item.folderId);
      const folderLabel = folderNameMap.get(r.item.folderId) || f?.name || 'Unfoldered';
      return [
        r.item.folderId === SOLD_FOLDER_ID
          ? 'Sold'
          : r.item.folderId === STAPLES_FOLDER_ID
          ? 'Staple Template'
          : f?.excludeFromValuation
          ? 'Proxy'
          : 'Owned',
        `"${folderLabel.replace(/"/g, '""')}"`,
        f?.isPile ? 'Pile' : 'Deck',
        r.variant.cardType,
        r.variant.cardNumber,
        `"${r.variant.nameEn.replace(/"/g, '""')}"`,
        r.variant.rarity,
        r.variant.setCode,
        r.item.edition,
        r.item.quantity,
        r.item.buyPriceIdr,
        r.unitMarketIdr,
        r.totalMarketIdr,
        r.pnlIdr,
      ];
    });
    if (showWishlisted) {
      for (const w of folderWishlistRows) {
        const wf = folders.find((fl) => fl.id === w.item.folderId);
        const wFolderLabel = folderNameMap.get(w.item.folderId) || wf?.name || 'Linked Folders';
        rows.push([
          'Wishlisted',
          `"${wFolderLabel.replace(/"/g, '""')}"`,
          wf?.isPile ? 'Pile' : 'Deck',
          w.variant.cardType,
          w.variant.cardNumber,
          `"${w.variant.nameEn.replace(/"/g, '""')}"`,
          w.variant.rarity,
          w.variant.setCode,
          w.item.edition,
          w.qty,
          w.item.targetPriceIdr ?? 0,
          w.unitMarketIdr,
          w.totalMarketIdr,
          0,
        ]);
      }
    }
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `holick-${(activeFolder?.name || 'all-active-folders')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const chartGridColor = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const chartTextColor = theme === 'dark' ? '#94A3B8' : '#64748B';
  const hasAnyVisibleCards = ownedRows.length > 0 || visibleWishlistRows.length > 0;

  const oshiTotal =
    totals.ownedByCategory.oshi + (showWishlisted ? totals.wishByCategory.oshi : 0);
  const holomemTotal =
    totals.ownedByCategory.holomem + (showWishlisted ? totals.wishByCategory.holomem : 0);
  const supportTotal =
    totals.ownedByCategory.support + (showWishlisted ? totals.wishByCategory.support : 0);
  const mainDeckTotal = holomemTotal + supportTotal;
  const cheerTotal =
    totals.ownedByCategory.cheer + (showWishlisted ? totals.wishByCategory.cheer : 0);

  // Reusable View Renderers for both Pile Mode and Deck Mode sections
  const renderGridCards = (
    oRows: EnrichedOwnedRow[],
    wRows: EnrichedWishlistRow[],
    compactDensity = false
  ) => (
    <div
      className={
        compactDensity
          ? 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 gap-2.5'
          : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4'
      }
    >
      {oRows.map((row) => {
        const isChecked = selectedItemIds.has(row.item.id);
        const isMutedJp = isMutedOtherEdition(row.item.edition);
        const isCardDragOver =
          dragOverCardId === row.item.id && draggingCardId !== row.item.id;
        const showFolderBadge =
          effectiveFolderId === 'all' ||
          (showingRolledUpSubfolders && row.item.folderId !== effectiveFolderId);
        return (
          <div
            key={row.item.id}
            draggable={canManualReorderCards}
            onDragStart={(e) => {
              if (!canManualReorderCards) return;
              e.dataTransfer.effectAllowed = 'move';
              setDraggingCardId(row.item.id);
            }}
            onDragOver={(e) => {
              if (!canManualReorderCards || !draggingCardId) return;
              e.preventDefault();
              setDragOverCardId(row.item.id);
            }}
            onDragLeave={() =>
              setDragOverCardId((prev) => (prev === row.item.id ? null : prev))
            }
            onDrop={(e) => {
              if (!canManualReorderCards) return;
              e.preventDefault();
              handleCardDrop(row.item.id);
            }}
            onDragEnd={() => {
              setDraggingCardId(null);
              setDragOverCardId(null);
            }}
            className={`group relative flex flex-col rounded-xl border bg-white dark:bg-slate-900/70 overflow-hidden transition-colors ${
              isMutedJp ? 'opacity-60 hover:opacity-85 ' : ''
            }${
              isCardDragOver
                ? 'border-sky-500 ring-2 ring-sky-400/50'
                : isChecked
                ? 'border-sky-500 ring-2 ring-sky-500/30'
                : 'border-slate-200 dark:border-slate-800 hover:border-sky-500/70'
            }`}
          >
            {selectMode && (
              <button
                type="button"
                aria-label={`Select ${row.variant.nameEn}`}
                onClick={() => toggleItemSelection(row.item.id)}
                className="absolute left-2 top-2 z-20 flex h-6 w-6 items-center justify-center rounded-md bg-slate-950/85 text-white cursor-pointer"
              >
                {isChecked ? (
                  <CheckSquare className="h-4 w-4 text-sky-400" />
                ) : (
                  <Square className="h-4 w-4 text-slate-300" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                selectMode ? toggleItemSelection(row.item.id) : onSelectCard(row.variant)
              }
              className="relative aspect-[5/7] w-full overflow-hidden bg-slate-100 dark:bg-slate-950 cursor-pointer"
            >
              <CardImage
                variant={row.variant}
                preferredLang={row.item.edition === 'EN' ? 'en' : 'jp'}
                compact={compactDensity}
                className={`h-full w-full transition-transform duration-200 group-hover:scale-[1.03] ${
                  isMutedJp ? 'grayscale' : ''
                }`}
              />
              {isMutedJp && (
                <div className="pointer-events-none absolute inset-x-1.5 top-1/2 -translate-y-1/2 flex justify-center">
                  <span className="rounded bg-slate-950/85 border border-slate-500/60 px-2 py-0.5 text-[10px] font-bold tracking-wide text-slate-100 shadow-sm text-center">
                    {mutedEditionLabel(row.item.edition)}
                  </span>
                </div>
              )}
              {!selectMode && (
                <span className="absolute left-1.5 top-1.5 rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                  ×{row.item.quantity}
                </span>
              )}
              <div
                className={`pointer-events-none absolute right-1.5 ${
                  compactDensity ? 'top-1.5 flex-col items-end' : 'bottom-1.5 items-center'
                } flex gap-1`}
              >
                <RarityBadge rarity={row.variant.rarity} size="xs" variant="solid" />
                <EditionBadge edition={row.item.edition} size="xs" variant="solid" />
              </div>
              {compactDensity && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-transparent px-1.5 pb-1.5 pt-5 text-left">
                  <div className="truncate text-[10px] font-semibold text-white">
                    {row.variant.nameEn}
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-200 tabular-nums">
                    <span>{row.variant.cardNumber}</span>
                    <span className="font-bold text-sky-300">
                      {fmtMoney(row.totalMarketIdr, true)}
                    </span>
                  </div>
                </div>
              )}
            </button>

            {compactDensity ? (
              <div className="flex items-center justify-between gap-1 border-t border-slate-100 dark:border-slate-800 px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => setMovingItemId(row.item.id)}
                  title="Move card to folder"
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-sky-500/10 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                >
                  <FolderInput className="h-3 w-3" />
                  <span>Move</span>
                </button>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label="Decrease copy"
                    onClick={() =>
                      onUpdateItem(row.item.id, { quantity: row.item.quantity - 1 })
                    }
                    className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Minus className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Increase copy"
                    onClick={() =>
                      onUpdateItem(row.item.id, { quantity: row.item.quantity + 1 })
                    }
                    className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="h-2.5 w-2.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                    {row.variant.nameEn}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="truncate">{row.variant.cardNumber}</span>
                    <RarityBadge rarity={row.variant.rarity} size="xs" />
                    <EditionBadge edition={row.item.edition} size="xs" />
                    {isMutedJp && (
                      <span className="rounded bg-slate-200 dark:bg-slate-800 px-1 py-0.5 font-sans text-[9px] font-semibold text-slate-700 dark:text-slate-300">
                        {mutedEditionLabel(row.item.edition)}
                      </span>
                    )}
                    {showFolderBadge && (
                      <span className="truncate text-sky-600 dark:text-sky-400">
                        · {row.folderName}
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                  <div className="flex items-center justify-between font-mono text-xs font-bold tabular-nums text-slate-950 dark:text-white">
                    <div className="min-w-0">
                      <div>{fmtMoney(row.totalMarketIdr, true)}</div>
                      {secondaryCurrencies.length > 0 && (
                        <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400 truncate">
                          {secondaryCurrencies
                            .map((c) => {
                              const unit = getVariantUnitCurrencyAmount(
                                row.unitMarketIdr,
                                row.prices,
                                row.item.edition,
                                c,
                                rates
                              );
                              return formatCurrencyAmount(
                                unit !== null ? unit * row.item.quantity : null,
                                c,
                                true
                              );
                            })
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Decrease copy"
                        onClick={() =>
                          onUpdateItem(row.item.id, {
                            quantity: row.item.quantity - 1,
                          })
                        }
                        className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="Increase copy"
                        onClick={() =>
                          onUpdateItem(row.item.id, {
                            quantity: row.item.quantity + 1,
                          })
                        }
                        className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {canManualReorderCards && activeCardSortMode === 'manual' && (
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          title="Move card earlier"
                          aria-label={`Move ${row.variant.nameEn} earlier`}
                          onClick={() => nudgeCardOrder(row.item.id, -1)}
                          className="flex h-6 w-5 items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Move card later"
                          aria-label={`Move ${row.variant.nameEn} later`}
                          onClick={() => nudgeCardOrder(row.item.id, 1)}
                          className="flex h-6 w-5 items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setMovingItemId(row.item.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-slate-200 dark:border-slate-700 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 transition-colors cursor-pointer"
                    >
                      <FolderInput className="h-3 w-3" />
                      <span>Move</span>
                    </button>
                    {row.item.folderId !== SOLD_FOLDER_ID && (
                      <button
                        type="button"
                        title="Move to Sold folder"
                        onClick={() =>
                          onMoveItemToFolder(row.item.id, SOLD_FOLDER_ID, row.item.quantity)
                        }
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer"
                      >
                        <Tag className="h-3 w-3" />
                        <span>Sold</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {wRows.map((w) => {
        const gapMatch = getWishlistGapMatch(w);
        return (
          <div
            key={`wish-${w.item.id}`}
            className="relative flex flex-col rounded-xl border border-dashed border-rose-500/60 bg-rose-500/[0.03] dark:bg-rose-500/[0.06] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => onSelectCard(w.variant)}
              className="relative aspect-[5/7] w-full overflow-hidden bg-slate-100 dark:bg-slate-950 cursor-pointer"
            >
              <CardImage
                variant={w.variant}
                preferredLang={w.item.edition === 'EN' ? 'en' : 'jp'}
                compact={compactDensity}
                className="h-full w-full opacity-70 hover:opacity-95 transition-opacity"
              />
              <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-rose-600/90 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                <Heart className="h-2.5 w-2.5 fill-current" />
                ×{w.qty}
              </span>
              <div className="pointer-events-none absolute right-1.5 bottom-1.5 flex items-center gap-1">
                <RarityBadge rarity={w.variant.rarity} size="xs" variant="solid" />
                <EditionBadge edition={w.item.edition} size="xs" variant="solid" />
              </div>
            </button>

            {!compactDensity ? (
              <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                    {w.variant.nameEn}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="truncate">{w.variant.cardNumber}</span>
                    <RarityBadge rarity={w.variant.rarity} size="xs" />
                    <EditionBadge edition={w.item.edition} size="xs" />
                    {(effectiveFolderId === 'all' ||
                      (showingRolledUpSubfolders && w.item.folderId !== effectiveFolderId)) && (
                      <span className="truncate text-sky-600 dark:text-sky-400">
                        · {w.folderName}
                      </span>
                    )}
                  </div>
                  {gapMatch && (
                    <div
                      title={`Already owned in ${gapMatch.primary.folderName}`}
                      className="mt-1.5 flex items-center justify-between gap-1 rounded border border-sky-500/35 bg-sky-500/10 px-1.5 py-1 text-[10px] text-sky-700 dark:text-sky-300"
                    >
                      <span className="truncate font-medium">
                        {gapMatch.kind === 'exact'
                          ? `×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`
                          : gapMatch.kind === 'edition'
                          ? `${gapMatch.primary.edition} ×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`
                          : `${gapMatch.primary.rarity} ×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`}
                      </span>
                      {gapMatch.kind === 'exact' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleFulfillWishlistFromOwned(
                              w,
                              gapMatch.primary.item,
                              gapMatch.primary.qty
                            )
                          }
                          className="shrink-0 rounded bg-sky-600 hover:bg-sky-700 px-1.5 py-0.5 font-semibold text-white cursor-pointer"
                        >
                          Move ×{Math.min(w.qty, gapMatch.primary.qty)}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 border-t border-rose-500/20 pt-2">
                  <div className="flex items-center justify-between font-mono text-xs font-bold tabular-nums text-rose-600 dark:text-rose-400">
                    <span>{fmtMoney(w.totalMarketIdr, true)}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Decrease wanted copies"
                        onClick={() => onUpdateWishlistItem(w.item.id, { quantity: w.qty - 1 })}
                        className="flex h-5 w-5 items-center justify-center rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 cursor-pointer"
                      >
                        <Minus className="h-2.5 w-2.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Increase wanted copies"
                        onClick={() => onUpdateWishlistItem(w.item.id, { quantity: w.qty + 1 })}
                        className="flex h-5 w-5 items-center justify-center rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 cursor-pointer"
                      >
                        <Plus className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onAcquireWishlistCopies(w.item, w.variant, w.unitMarketIdr, 1)
                      }
                      className="flex-1 rounded bg-emerald-600 hover:bg-emerald-700 py-1 text-[10px] font-semibold text-white cursor-pointer"
                    >
                      {w.qty > 1 ? '+1 Owned' : 'Acquired'}
                    </button>
                    {w.qty > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onAcquireWishlistCopies(w.item, w.variant, w.unitMarketIdr, w.qty)
                        }
                        className="rounded border border-emerald-600/50 px-1.5 py-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white cursor-pointer"
                      >
                        All
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Remove from this folder wishlist"
                      onClick={() => onRemoveWishlistItem(w.item.id)}
                      className="rounded border border-rose-500/30 p-1 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between border-t border-rose-500/20 px-1.5 py-1 text-[10px]">
                <span className="truncate font-semibold text-rose-600 dark:text-rose-400">
                  {w.variant.rarity}
                </span>
                {gapMatch?.kind === 'exact' ? (
                  <button
                    type="button"
                    title={`Move from ${gapMatch.primary.folderName}`}
                    onClick={() =>
                      handleFulfillWishlistFromOwned(
                        w,
                        gapMatch.primary.item,
                        gapMatch.primary.qty
                      )
                    }
                    className="rounded bg-sky-600 px-1.5 py-0.5 font-semibold text-white cursor-pointer"
                  >
                    Move
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAcquireWishlistCopies(w.item, w.variant, w.unitMarketIdr, 1)}
                    className="rounded bg-emerald-600 px-1.5 py-0.5 font-semibold text-white cursor-pointer"
                  >
                    +1
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderCompactListRows = (
    oRows: EnrichedOwnedRow[],
    wRows: EnrichedWishlistRow[]
  ) => (
    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
      {oRows.map((row) => {
        const isChecked = selectedItemIds.has(row.item.id);
        const isMutedJp = isMutedOtherEdition(row.item.edition);
        const isCardDragOver =
          dragOverCardId === row.item.id && draggingCardId !== row.item.id;
        const showFolderBadge =
          effectiveFolderId === 'all' ||
          (showingRolledUpSubfolders && row.item.folderId !== effectiveFolderId);
        return (
          <div
            key={row.item.id}
            draggable={canManualReorderCards}
            onDragStart={(e) => {
              if (!canManualReorderCards) return;
              e.dataTransfer.effectAllowed = 'move';
              setDraggingCardId(row.item.id);
            }}
            onDragOver={(e) => {
              if (!canManualReorderCards || !draggingCardId) return;
              e.preventDefault();
              setDragOverCardId(row.item.id);
            }}
            onDragLeave={() =>
              setDragOverCardId((prev) => (prev === row.item.id ? null : prev))
            }
            onDrop={(e) => {
              if (!canManualReorderCards) return;
              e.preventDefault();
              handleCardDrop(row.item.id);
            }}
            onDragEnd={() => {
              setDraggingCardId(null);
              setDragOverCardId(null);
            }}
            className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors ${
              isMutedJp ? 'opacity-55 hover:opacity-80 ' : ''
            }${
              isCardDragOver
                ? 'bg-sky-500/15 ring-1 ring-inset ring-sky-500'
                : isChecked
                ? 'bg-sky-500/10'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {canManualReorderCards && (
                <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600 cursor-grab" />
              )}
              {selectMode && (
                <button
                  type="button"
                  aria-label={`Select ${row.variant.nameEn}`}
                  onClick={() => toggleItemSelection(row.item.id)}
                  className="shrink-0 text-slate-400 hover:text-sky-500 cursor-pointer"
                >
                  {isChecked ? (
                    <CheckSquare className="h-4 w-4 text-sky-500" />
                  ) : (
                    <Square className="h-4 w-4" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  selectMode ? toggleItemSelection(row.item.id) : onSelectCard(row.variant)
                }
                className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
              >
                <CardImage
                  variant={row.variant}
                  preferredLang={row.item.edition === 'EN' ? 'en' : 'jp'}
                  compact
                  className={`h-10 w-7 rounded-xs shrink-0 ${isMutedJp ? 'grayscale' : ''}`}
                />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-950 dark:text-white truncate max-w-[220px] sm:max-w-[300px]">
                    {row.variant.nameEn}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{row.variant.cardNumber}</span>
                    <RarityBadge rarity={row.variant.rarity} size="xs" />
                    <EditionBadge edition={row.item.edition} size="xs" variant="solid" />
                    {isMutedJp && (
                      <span className="rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                        {mutedEditionLabel(row.item.edition)}
                      </span>
                    )}
                    {showFolderBadge && (
                      <span className="text-sky-600 dark:text-sky-400">· {row.folderName}</span>
                    )}
                  </div>
                </div>
              </button>
            </div>

            <div className="flex items-center gap-3 shrink-0 ml-auto">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() =>
                    onUpdateItem(row.item.id, { quantity: row.item.quantity - 1 })
                  }
                  className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="w-7 text-center font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                  {row.item.quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() =>
                    onUpdateItem(row.item.id, { quantity: row.item.quantity + 1 })
                  }
                  className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              <div className="w-28 text-right font-mono tabular-nums">
                <div className="font-bold text-slate-950 dark:text-white">
                  {fmtMoney(row.totalMarketIdr, true)}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  @{fmtMoney(row.unitMarketIdr, true)}
                  {secondaryCurrencies.length > 0 && (
                    <span> · {formatIdrInCurrency(row.totalMarketIdr, secondaryCurrencies[0], rates, true)}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1">
                {canManualReorderCards && activeCardSortMode === 'manual' && (
                  <>
                    <button
                      type="button"
                      title="Move card up"
                      aria-label={`Move ${row.variant.nameEn} up`}
                      onClick={() => nudgeCardOrder(row.item.id, -1)}
                      className="inline-flex h-7 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Move card down"
                      aria-label={`Move ${row.variant.nameEn} down`}
                      onClick={() => nudgeCardOrder(row.item.id, 1)}
                      className="inline-flex h-7 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setMovingItemId(row.item.id)}
                  title="Move to folder"
                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                >
                  <FolderInput className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Move</span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${row.variant.nameEn}`}
                  onClick={() => onRemoveItem(row.item.id)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {wRows.map((w) => {
        const gapMatch = getWishlistGapMatch(w);
        return (
          <div
            key={`wish-list-${w.item.id}`}
            className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 bg-rose-500/[0.03] dark:bg-rose-500/[0.06] px-4 py-2.5 text-xs"
          >
            <button
              type="button"
              onClick={() => onSelectCard(w.variant)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <CardImage
                variant={w.variant}
                preferredLang={w.item.edition === 'EN' ? 'en' : 'jp'}
                compact
                className="h-10 w-7 rounded-xs shrink-0 opacity-75"
              />
              <div className="min-w-0">
                <div className="font-semibold text-slate-950 dark:text-white truncate">
                  {w.variant.nameEn}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-rose-600 dark:text-rose-400">
                  <span>Wishlisted</span>
                  <span>· {w.variant.cardNumber}</span>
                  <RarityBadge rarity={w.variant.rarity} size="xs" />
                  <EditionBadge edition={w.item.edition} size="xs" variant="solid" />
                  {(effectiveFolderId === 'all' ||
                    (showingRolledUpSubfolders && w.item.folderId !== effectiveFolderId)) && (
                    <span className="text-sky-600 dark:text-sky-400">· {w.folderName}</span>
                  )}
                  {gapMatch && (
                    <span className="font-sans text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                      ·{' '}
                      {gapMatch.kind === 'exact'
                        ? `Owned ×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`
                        : gapMatch.kind === 'edition'
                        ? `${gapMatch.primary.edition} owned ×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`
                        : `${gapMatch.primary.rarity} owned ×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`}
                    </span>
                  )}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0 ml-auto">
              <span className="font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                ×{w.qty}
              </span>
              <span className="w-24 text-right font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                {fmtMoney(w.totalMarketIdr, true)}
              </span>
              {gapMatch?.kind === 'exact' && (
                <button
                  type="button"
                  onClick={() =>
                    handleFulfillWishlistFromOwned(w, gapMatch.primary.item, gapMatch.primary.qty)
                  }
                  title={`Move owned copy from ${gapMatch.primary.folderName}`}
                  className="inline-flex items-center gap-1 rounded bg-sky-600 hover:bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  <ArrowRightLeft className="h-3 w-3" />
                  <span>Move ×{Math.min(w.qty, gapMatch.primary.qty)}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onAcquireWishlistCopies(w.item, w.variant, w.unitMarketIdr, 1)}
                className="rounded bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
              >
                {w.qty > 1 ? '+1 Owned' : 'Acquired'}
              </button>
              <button
                type="button"
                aria-label="Remove wishlisted card"
                onClick={() => onRemoveWishlistItem(w.item.id)}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:text-rose-500 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderLedgerTable = (
    oRows: EnrichedOwnedRow[],
    wRows: EnrichedWishlistRow[]
  ) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-100 dark:border-slate-800/80 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {selectMode && <th className="py-2 pl-4 pr-1 w-8"></th>}
            <th className={`py-2 ${selectMode ? 'pl-2' : 'pl-4'} pr-2`}>Card</th>
            <th className="py-2 px-2">Edition / Status</th>
            <th className="py-2 px-2 text-center">Qty</th>
            <th className="py-2 px-2 text-right">Buy / Target</th>
            <th className="py-2 px-2 text-right">Unit Market</th>
            <th className="py-2 px-2 text-right">Subtotal</th>
            <th className="py-2 px-2 text-right">P&L / Action</th>
            <th className="py-2 pl-2 pr-4 text-right">Move / Del</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
          {oRows.map((row) => {
            const isChecked = selectedItemIds.has(row.item.id);
            const isMutedJp = isMutedOtherEdition(row.item.edition);
            const isCardDragOver =
              dragOverCardId === row.item.id && draggingCardId !== row.item.id;
            const showFolderBadge =
              effectiveFolderId === 'all' ||
              (showingRolledUpSubfolders && row.item.folderId !== effectiveFolderId);
            return (
              <tr
                key={row.item.id}
                draggable={canManualReorderCards}
                onDragStart={(e) => {
                  if (!canManualReorderCards) return;
                  e.dataTransfer.effectAllowed = 'move';
                  setDraggingCardId(row.item.id);
                }}
                onDragOver={(e) => {
                  if (!canManualReorderCards || !draggingCardId) return;
                  e.preventDefault();
                  setDragOverCardId(row.item.id);
                }}
                onDragLeave={() =>
                  setDragOverCardId((prev) => (prev === row.item.id ? null : prev))
                }
                onDrop={(e) => {
                  if (!canManualReorderCards) return;
                  e.preventDefault();
                  handleCardDrop(row.item.id);
                }}
                onDragEnd={() => {
                  setDraggingCardId(null);
                  setDragOverCardId(null);
                }}
                className={`transition-colors ${
                  isMutedJp ? 'opacity-55 hover:opacity-80 ' : ''
                }${
                  isCardDragOver
                    ? 'bg-sky-500/15'
                    : isChecked
                    ? 'bg-sky-500/10'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                {selectMode && (
                  <td className="py-2.5 pl-4 pr-1">
                    <button
                      type="button"
                      aria-label={`Select ${row.variant.nameEn}`}
                      onClick={() => toggleItemSelection(row.item.id)}
                      className="text-slate-400 hover:text-sky-500 cursor-pointer"
                    >
                      {isChecked ? (
                        <CheckSquare className="h-4 w-4 text-sky-500" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  </td>
                )}
                <td className={`py-2.5 ${selectMode ? 'pl-2' : 'pl-4'} pr-2`}>
                  <button
                    type="button"
                    onClick={() =>
                      selectMode ? toggleItemSelection(row.item.id) : onSelectCard(row.variant)
                    }
                    className="flex items-center gap-3 text-left cursor-pointer"
                  >
                    <CardImage
                      variant={row.variant}
                      preferredLang={row.item.edition === 'EN' ? 'en' : 'jp'}
                      compact
                      className={`h-11 w-8 rounded-xs shrink-0 ${isMutedJp ? 'grayscale' : ''}`}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-950 dark:text-white hover:text-sky-500 truncate max-w-[200px]">
                        {row.variant.nameEn}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{row.variant.cardNumber}</span>
                        <RarityBadge rarity={row.variant.rarity} size="xs" />
                        {isMutedJp && (
                          <span className="rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                            {mutedEditionLabel(row.item.edition)}
                          </span>
                        )}
                        {showFolderBadge && (
                          <span className="text-sky-600 dark:text-sky-400">· {row.folderName}</span>
                        )}
                      </div>
                    </div>
                  </button>
                </td>

                <td className="py-2.5 px-2 whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <EditionBadge edition={row.item.edition} size="xs" variant="solid" />
                    <select
                      aria-label="Edition"
                      value={row.item.edition}
                      onChange={(e) =>
                        onUpdateItem(row.item.id, {
                          edition: e.target.value as CardEdition,
                        })
                      }
                      className={`rounded border px-1.5 py-1 font-mono text-[11px] font-bold ${
                        row.item.edition === 'JP'
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                          : 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      <option value="JP">JP</option>
                      <option value="EN">EN</option>
                    </select>
                  </div>
                </td>

                <td className="py-2.5 px-2">
                  <div className="flex items-center justify-center gap-1">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() =>
                        onUpdateItem(row.item.id, { quantity: row.item.quantity - 1 })
                      }
                      className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-7 text-center font-mono font-semibold tabular-nums text-slate-950 dark:text-white">
                      {row.item.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() =>
                        onUpdateItem(row.item.id, { quantity: row.item.quantity + 1 })
                      }
                      className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </td>

                <td className="py-2.5 px-2 text-right">
                  <NumericInput
                    min={0}
                    max={10000000000}
                    step={1000}
                    aria-label={`Buy price in IDR for ${row.variant.nameEn}`}
                    value={row.item.buyPriceIdr}
                    onChange={(v) => {
                      if (v !== null) {
                        onUpdateItem(row.item.id, { buyPriceIdr: v });
                      }
                    }}
                    className="w-24 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </td>

                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                  <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {fmtMoney(row.unitMarketIdr)}
                  </div>
                  {secondaryCurrencies.length > 0 && (
                    <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      {secondaryCurrencies
                        .map((c) =>
                          formatCurrencyAmount(
                            getVariantUnitCurrencyAmount(
                              row.unitMarketIdr,
                              row.prices,
                              row.item.edition,
                              c,
                              rates
                            ),
                            c,
                            true
                          )
                        )
                        .join(' · ')}
                    </div>
                  )}
                </td>

                <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-slate-950 dark:text-white whitespace-nowrap">
                  {fmtMoney(row.totalMarketIdr)}
                </td>

                <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                  <div
                    className={
                      row.pnlIdr > 0
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : row.pnlIdr < 0
                        ? 'text-rose-600 dark:text-rose-400 font-semibold'
                        : 'text-slate-500'
                    }
                  >
                    {row.pnlIdr > 0 ? '+' : ''}
                    {fmtMoney(row.pnlIdr, true)}
                  </div>
                  {row.totalCostIdr > 0 && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {row.pnlPct >= 0 ? '+' : ''}
                      {row.pnlPct.toFixed(1)}%
                    </div>
                  )}
                </td>

                <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    {canManualReorderCards && activeCardSortMode === 'manual' && (
                      <>
                        <button
                          type="button"
                          title="Move card up"
                          aria-label={`Move ${row.variant.nameEn} up`}
                          onClick={() => nudgeCardOrder(row.item.id, -1)}
                          className="inline-flex h-7 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Move card down"
                          aria-label={`Move ${row.variant.nameEn} down`}
                          onClick={() => nudgeCardOrder(row.item.id, 1)}
                          className="inline-flex h-7 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      title="Move to another folder"
                      aria-label={`Move ${row.variant.nameEn} to folder`}
                      onClick={() => setMovingItemId(row.item.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-sky-500/10 hover:text-sky-600 dark:hover:text-sky-400 transition-colors cursor-pointer"
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${row.variant.nameEn}`}
                      onClick={() => onRemoveItem(row.item.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}

          {wRows.map((w) => {
            const gapMatch = getWishlistGapMatch(w);
            return (
              <tr
                key={`wish-sec-${w.item.id}`}
                className="bg-rose-500/[0.03] dark:bg-rose-500/[0.06] hover:bg-rose-500/[0.08] transition-colors"
              >
                {selectMode && <td className="py-2.5 pl-4 pr-1"></td>}
                <td className={`py-2.5 ${selectMode ? 'pl-2' : 'pl-4'} pr-2`}>
                  <button
                    type="button"
                    onClick={() => onSelectCard(w.variant)}
                    className="flex items-center gap-3 text-left cursor-pointer"
                  >
                    <CardImage
                      variant={w.variant}
                      preferredLang={w.item.edition === 'EN' ? 'en' : 'jp'}
                      compact
                      className="h-11 w-8 rounded-xs shrink-0 opacity-75"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-950 dark:text-white hover:text-sky-500 truncate max-w-[200px]">
                        {w.variant.nameEn}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-rose-600 dark:text-rose-400">
                        <span>Wishlisted</span>
                        <span>· {w.variant.cardNumber}</span>
                        <RarityBadge rarity={w.variant.rarity} size="xs" />
                        {(effectiveFolderId === 'all' ||
                          (showingRolledUpSubfolders && w.item.folderId !== effectiveFolderId)) && (
                          <span className="text-sky-600 dark:text-sky-400">· {w.folderName}</span>
                        )}
                      </div>
                      {gapMatch && (
                        <div className="mt-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                          {gapMatch.kind === 'exact'
                            ? `Owned ×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`
                            : gapMatch.kind === 'edition'
                            ? `${gapMatch.primary.edition} owned ×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`
                            : `${gapMatch.primary.rarity} owned ×${gapMatch.totalAvailable} in ${gapMatch.primary.folderName}`}
                        </div>
                      )}
                    </div>
                  </button>
                </td>

                <td className="py-2.5 px-2 whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <EditionBadge edition={w.item.edition} size="xs" variant="solid" />
                    <span className="font-mono text-[10px] text-rose-600 dark:text-rose-400">
                      Needed
                    </span>
                  </div>
                </td>

                <td className="py-2.5 px-2">
                  <div className="flex items-center justify-center gap-1">
                    <button
                      type="button"
                      aria-label="Decrease needed copies"
                      onClick={() => onUpdateWishlistItem(w.item.id, { quantity: w.qty - 1 })}
                      className="flex h-6 w-6 items-center justify-center rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-7 text-center font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                      {w.qty}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase needed copies"
                      onClick={() => onUpdateWishlistItem(w.item.id, { quantity: w.qty + 1 })}
                      className="flex h-6 w-6 items-center justify-center rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </td>

                <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {w.item.targetPriceIdr ? fmtMoney(w.item.targetPriceIdr) : '—'}
                </td>

                <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  {fmtMoney(w.unitMarketIdr)}
                </td>

                <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                  {fmtMoney(w.totalMarketIdr)}
                </td>

                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    {gapMatch?.kind === 'exact' && (
                      <button
                        type="button"
                        onClick={() =>
                          handleFulfillWishlistFromOwned(
                            w,
                            gapMatch.primary.item,
                            gapMatch.primary.qty
                          )
                        }
                        title={`Move owned copy from ${gapMatch.primary.folderName}`}
                        className="inline-flex items-center gap-1 rounded-md bg-sky-600 hover:bg-sky-700 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        <ArrowRightLeft className="h-3 w-3" />
                        <span>Move ×{Math.min(w.qty, gapMatch.primary.qty)}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onAcquireWishlistCopies(w.item, w.variant, w.unitMarketIdr, 1)
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <Check className="h-3 w-3" />
                      <span>{w.qty > 1 ? '+1 Owned' : 'Acquired'}</span>
                    </button>
                    {w.qty > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onAcquireWishlistCopies(w.item, w.variant, w.unitMarketIdr, w.qty)
                        }
                        className="rounded-md border border-emerald-600/40 px-2 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white cursor-pointer"
                      >
                        All ({w.qty})
                      </button>
                    )}
                  </div>
                </td>

                <td className="py-2.5 pl-2 pr-4 text-right">
                  <button
                    type="button"
                    aria-label="Remove wishlisted card from this folder"
                    onClick={() => onRemoveWishlistItem(w.item.id)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:text-rose-500 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const renderBinderView = () => {
    const emptySlotsCount = Math.max(0, BINDER_PAGE_SIZE - currentBinderSlice.length);
    return (
      <div className="p-4 sm:p-6 space-y-4">
        {/* Binder Page Navigation Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            9-Pocket Collector Binder · Page{' '}
            <span className="font-bold text-slate-950 dark:text-white">
              {safeBinderPage + 1}
            </span>{' '}
            of {totalBinderPages} · {binderEntries.length} slot
            {binderEntries.length === 1 ? '' : 's'}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safeBinderPage === 0}
              onClick={() => setBinderPage((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Prev</span>
            </button>
            <span className="px-2 font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">
              {safeBinderPage + 1} / {totalBinderPages}
            </span>
            <button
              type="button"
              disabled={safeBinderPage >= totalBinderPages - 1}
              onClick={() => setBinderPage((p) => Math.min(totalBinderPages - 1, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 3x3 Binder Sheet Folio */}
        <div className="mx-auto max-w-4xl rounded-2xl border border-slate-300 dark:border-slate-700/90 bg-slate-100/90 dark:bg-slate-950/90 p-3 sm:p-5">
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            {currentBinderSlice.map((entry) => {
              if (entry.kind === 'owned') {
                const { row } = entry;
                const isChecked = selectedItemIds.has(row.item.id);
                const isMutedJp = isMutedOtherEdition(row.item.edition);
                return (
                  <div
                    key={row.item.id}
                    className={`group relative flex flex-col rounded-lg border p-1.5 sm:p-2 bg-white/80 dark:bg-slate-900/80 transition-colors ${
                      isMutedJp ? 'opacity-60 hover:opacity-85 ' : ''
                    }${
                      isChecked
                        ? 'border-sky-500 ring-2 ring-sky-500/30'
                        : 'border-slate-300/80 dark:border-slate-800 hover:border-sky-500/70'
                    }`}
                  >
                    {selectMode && (
                      <button
                        type="button"
                        aria-label={`Select ${row.variant.nameEn}`}
                        onClick={() => toggleItemSelection(row.item.id)}
                        className="absolute left-2.5 top-2.5 z-20 flex h-6 w-6 items-center justify-center rounded-md bg-slate-950/85 text-white cursor-pointer"
                      >
                        {isChecked ? (
                          <CheckSquare className="h-4 w-4 text-sky-400" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-300" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        selectMode
                          ? toggleItemSelection(row.item.id)
                          : onSelectCard(row.variant)
                      }
                      className="relative aspect-[5/7] w-full overflow-hidden rounded-md bg-slate-200 dark:bg-slate-950 cursor-pointer"
                    >
                      <CardImage
                        variant={row.variant}
                        preferredLang={row.item.edition === 'EN' ? 'en' : 'jp'}
                        className={`h-full w-full transition-transform duration-200 group-hover:scale-[1.03] ${
                          isMutedJp ? 'grayscale' : ''
                        }`}
                      />
                      {isMutedJp && (
                        <div className="pointer-events-none absolute inset-x-1 top-1/2 -translate-y-1/2 flex justify-center">
                          <span className="rounded bg-slate-950/85 border border-slate-500/60 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold tracking-wide text-slate-100 shadow-sm text-center">
                            {mutedEditionLabel(row.item.edition)}
                          </span>
                        </div>
                      )}
                      {!selectMode && (
                        <span className="absolute left-1.5 top-1.5 rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[10px] sm:text-xs font-bold text-white tabular-nums">
                          ×{row.item.quantity}
                        </span>
                      )}
                      <div className="pointer-events-none absolute right-1.5 bottom-1.5 flex items-center gap-1">
                        <RarityBadge rarity={row.variant.rarity} size="xs" variant="solid" />
                        <EditionBadge edition={row.item.edition} size="xs" variant="solid" />
                      </div>
                    </button>

                    <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900 dark:text-white">
                          {row.variant.nameEn}
                        </div>
                        <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {fmtMoney(row.totalMarketIdr, true)}
                          {(effectiveFolderId === 'all' ||
                            (showingRolledUpSubfolders &&
                              row.item.folderId !== effectiveFolderId)) && (
                            <span className="text-sky-600 dark:text-sky-400">
                              {' '}
                              · {row.folderName}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMovingItemId(row.item.id)}
                        title="Move card to folder"
                        aria-label={`Move ${row.variant.nameEn}`}
                        className="shrink-0 rounded border border-slate-200 dark:border-slate-700 p-1 text-slate-500 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                      >
                        <FolderInput className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }

              const { row: w } = entry;
              return (
                <div
                  key={`binder-wish-${w.item.id}`}
                  className="relative flex flex-col rounded-lg border border-dashed border-rose-500/60 bg-rose-500/[0.04] p-1.5 sm:p-2"
                >
                  <button
                    type="button"
                    onClick={() => onSelectCard(w.variant)}
                    className="relative aspect-[5/7] w-full overflow-hidden rounded-md bg-slate-200 dark:bg-slate-950 cursor-pointer"
                  >
                    <CardImage
                      variant={w.variant}
                      preferredLang={w.item.edition === 'EN' ? 'en' : 'jp'}
                      className="h-full w-full opacity-60 hover:opacity-90 transition-opacity"
                    />
                    <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-rose-600/90 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                      <Heart className="h-2.5 w-2.5 fill-current" />
                      ×{w.qty}
                    </span>
                    <div className="pointer-events-none absolute right-1.5 bottom-1.5 flex items-center gap-1">
                      <RarityBadge rarity={w.variant.rarity} size="xs" variant="solid" />
                      <EditionBadge edition={w.item.edition} size="xs" variant="solid" />
                    </div>
                  </button>
                  <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                    <span className="truncate font-semibold text-rose-600 dark:text-rose-400">
                      {w.variant.nameEn}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onAcquireWishlistCopies(w.item, w.variant, w.unitMarketIdr, 1)
                      }
                      className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white cursor-pointer"
                    >
                      +1
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Translucent Empty Binder Pockets */}
            {Array.from({ length: emptySlotsCount }).map((_, i) => (
              <div
                key={`empty-pocket-${i}`}
                aria-hidden="true"
                className="flex flex-col rounded-lg border border-dashed border-slate-300/70 dark:border-slate-800/80 bg-slate-200/30 dark:bg-slate-900/30 p-1.5 sm:p-2"
              >
                <div className="aspect-[5/7] w-full rounded-md border border-dashed border-slate-300/60 dark:border-slate-800/70 flex items-center justify-center">
                  <span className="font-mono text-[10px] text-slate-400 dark:text-slate-600">
                    Empty Slot
                  </span>
                </div>
                <div className="mt-1.5 h-6" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderSectionCards = (
    oRows: EnrichedOwnedRow[],
    wRows: EnrichedWishlistRow[]
  ) => {
    if (viewMode === 'table') return renderLedgerTable(oRows, wRows);
    if (viewMode === 'list') return renderCompactListRows(oRows, wRows);
    if (viewMode === 'compact') {
      return <div className="p-4">{renderGridCards(oRows, wRows, true)}</div>;
    }
    return <div className="p-4">{renderGridCards(oRows, wRows, false)}</div>;
  };

  const renderFolderIcon = (folder: PortfolioFolder, isSelected: boolean) => {
    if (folder.id === SOLD_FOLDER_ID) {
      return (
        <Tag
          className={`h-4 w-4 shrink-0 ${
            isSelected
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-emerald-500/80 dark:text-emerald-400/80'
          }`}
        />
      );
    }
    if (folder.id === STAPLES_FOLDER_ID) {
      return (
        <Bookmark
          className={`h-4 w-4 shrink-0 ${
            isSelected
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-indigo-500/80 dark:text-indigo-400/80'
          }`}
        />
      );
    }
    if (folder.isPile) {
      return (
        <Layers
          className={`h-4 w-4 shrink-0 ${
            isSelected
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-amber-500/80 dark:text-amber-400/80'
          }`}
        />
      );
    }
    return (
      <Folder
        className={`h-4 w-4 shrink-0 ${
          isSelected ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
        }`}
      />
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            Collection Portfolio & Deck Builder
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            Organize cards into Pile, Deck, and Sold folders · JP ×{rates.jpRate} · US ×
            {rates.usRate.toLocaleString('id-ID')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CurrencySelector variant="inline" align="right" />
          <button
            type="button"
            onClick={onOpenDeckImport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-sky-500" />
            <span>Import Deck</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!hasAnyVisibleCards}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={onDownloadBackup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Backup (.json)</span>
          </button>
          <button
            type="button"
            onClick={onOpenMarket}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Browse Market</span>
          </button>
        </div>
      </div>

      {/* Main Folder Sidebar (Collapsible on Desktop & Mobile) + Active Folder Workspace */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Folder Sidebar */}
        <aside
          aria-label="Portfolio Folders"
          className={`w-full shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden ${
            sidebarCollapsedDesktop ? 'lg:hidden' : 'lg:w-64'
          }`}
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
            <button
              type="button"
              onClick={() => setMobileFoldersOpen((v) => !v)}
              className="flex items-center gap-2 text-left lg:pointer-events-none cursor-pointer lg:cursor-default"
            >
              <span className="lg:hidden text-slate-400">
                {mobileFoldersOpen ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </span>
              <h2 className="font-display text-xs font-bold text-slate-950 dark:text-white">
                Folders ({folders.length})
              </h2>
              <span className="lg:hidden font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                · {activeFolder ? activeFolder.name : 'All Active'}
              </span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setNewFolderParentId(null);
                  setCreatingFolder((v) => !v);
                  setMobileFoldersOpen(true);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>New</span>
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsedDesktop(true)}
                title="Collapse folders panel"
                aria-label="Collapse folders panel"
                className="hidden lg:inline-flex items-center justify-center rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Collapsible body on mobile, always visible when sidebar open on desktop */}
          <div className={`${mobileFoldersOpen ? 'block' : 'hidden'} lg:block`}>
            {/* Inline New Folder Form */}
            {creatingFolder && (
              <form
                onSubmit={handleCreateFolderSubmit}
                className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 space-y-2.5"
              >
                <input
                  type="text"
                  autoFocus
                  maxLength={60}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name (e.g. Suisei Deck)"
                  aria-label="New folder name"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                />
                <div className="space-y-1">
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Parent Folder
                  </label>
                  <select
                    aria-label="Parent folder"
                    value={newFolderParentId || ''}
                    onChange={(e) => setNewFolderParentId(e.target.value || null)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
                  >
                    <option value="">Root (Top Level)</option>
                    {allTreeRows
                      .filter((r) => !isDefaultFolderId(r.folder.id))
                      .map((r) => (
                        <option key={r.folder.id} value={r.folder.id}>
                          {'— '.repeat(r.depth)}
                          {r.folder.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setNewFolderIsPile(true)}
                    className={`rounded-md py-1 font-semibold cursor-pointer ${
                      newFolderIsPile
                        ? 'bg-white dark:bg-slate-700 text-slate-950 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Pile of Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewFolderIsPile(false)}
                    className={`rounded-md py-1 font-semibold cursor-pointer ${
                      !newFolderIsPile
                        ? 'bg-white dark:bg-slate-700 text-slate-950 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Deck Mode
                  </button>
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingFolder(false);
                      setNewFolderName('');
                      setNewFolderParentId(null);
                    }}
                    className="rounded-md px-2.5 py-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newFolderName.trim()}
                    className="rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-40 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                  >
                    Create
                  </button>
                </div>
              </form>
            )}

            {/* Folder List */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              <div
                className={`flex w-full items-center justify-between gap-2 px-4 py-3 transition-colors ${
                  effectiveFolderId === 'all'
                    ? 'bg-sky-50 dark:bg-sky-500/10 text-slate-950 dark:text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFolderId('all');
                    setWishlistPickerOpen(false);
                    setQuickAddOpen(false);
                    setMobileFoldersOpen(false);
                  }}
                  className="flex flex-1 items-center gap-2.5 min-w-0 text-left cursor-pointer"
                >
                  <FolderOpen
                    className={`h-4 w-4 shrink-0 ${
                      effectiveFolderId === 'all'
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-semibold truncate">All Active Folders</span>
                      <HelpTooltip
                        text={FOLDER_TOOLTIPS.allActive}
                        label="About All Active Folders"
                        iconClassName="h-3 w-3"
                      />
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {allActiveSummary.copies} owned · excl. Sold, Staples &amp; Proxy
                    </div>
                  </div>
                </button>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                  {fmtMoney(allActiveSummary.valueIdr, true)}
                </span>
              </div>

              {visibleTreeRows.map(({ folder, depth, hasChildren }) => {
                const stat = folderStats.get(folder.id) || {
                  ownedCopies: 0,
                  ownedValueIdr: 0,
                  wishlistCopies: 0,
                  wishlistValueIdr: 0,
                };
                const rollup = folderRollupStats.get(folder.id) || {
                  totalOwnedCopies: stat.ownedCopies,
                  nestedOwnedCopies: 0,
                  totalOwnedValueIdr: stat.ownedValueIdr,
                  totalWishlistCopies: stat.wishlistCopies,
                };
                const isSelected = effectiveFolderId === folder.id;
                const isUnfoldered = folder.id === DEFAULT_FOLDER_ID;
                const isSold = folder.id === SOLD_FOLDER_ID;
                const isStaples = folder.id === STAPLES_FOLDER_ID;
                const isProxy = Boolean(folder.excludeFromValuation && !isSold && !isStaples);
                const isCustom = !isDefaultFolderId(folder.id);
                const isCollapsed = collapsedFolderIds.has(folder.id);
                const isDragOver =
                  dragOverFolderId === folder.id && draggingFolderId !== folder.id;
                const depthIndentClass =
                  depth === 0
                    ? 'pl-3'
                    : depth === 1
                    ? 'pl-6'
                    : depth === 2
                    ? 'pl-9'
                    : depth === 3
                    ? 'pl-12'
                    : 'pl-14';
                return (
                  <div
                    key={folder.id}
                    draggable={isCustom}
                    onDragStart={(e) => {
                      if (!isCustom) return;
                      e.dataTransfer.effectAllowed = 'move';
                      setDraggingFolderId(folder.id);
                    }}
                    onDragOver={(e) => {
                      if (!isCustom || !draggingFolderId) return;
                      e.preventDefault();
                      setDragOverFolderId(folder.id);
                    }}
                    onDragLeave={() =>
                      setDragOverFolderId((prev) => (prev === folder.id ? null : prev))
                    }
                    onDrop={(e) => {
                      if (!isCustom) return;
                      e.preventDefault();
                      handleFolderDrop(folder);
                    }}
                    onDragEnd={() => {
                      setDraggingFolderId(null);
                      setDragOverFolderId(null);
                    }}
                    className={`group flex w-full items-center justify-between gap-1.5 ${depthIndentClass} pr-2.5 py-2.5 transition-colors ${
                      isDragOver
                        ? 'ring-2 ring-inset ring-sky-500 bg-sky-500/15'
                        : isUnfoldered
                        ? isSelected
                          ? 'border-l-4 border-l-amber-500 bg-amber-100/80 dark:bg-amber-500/20 text-slate-950 dark:text-white'
                          : 'border-l-4 border-l-amber-500/80 bg-amber-50/70 dark:bg-amber-500/10 text-amber-950 dark:text-amber-100 hover:bg-amber-100/70 dark:hover:bg-amber-500/15'
                        : isStaples || isSold || isProxy
                        ? isSelected
                          ? 'border-l-4 border-l-violet-500 bg-violet-100/80 dark:bg-violet-500/20 text-slate-950 dark:text-white'
                          : 'border-l-4 border-l-violet-500/70 bg-violet-50/50 dark:bg-violet-500/10 text-slate-800 dark:text-slate-100 hover:bg-violet-100/60 dark:hover:bg-violet-500/15'
                        : isSelected
                        ? 'bg-sky-50 dark:bg-sky-500/10 text-slate-950 dark:text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      {hasChildren ? (
                        <button
                          type="button"
                          aria-label={isCollapsed ? `Expand ${folder.name}` : `Collapse ${folder.name}`}
                          onClick={() => toggleFolderCollapsed(folder.id)}
                          className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : isCustom ? (
                        <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-slate-600 cursor-grab" />
                      ) : null}

                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFolderId(folder.id);
                            setWishlistPickerOpen(false);
                            setQuickAddOpen(false);
                            setRenamingFolderId(null);
                            setMobileFoldersOpen(false);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {renderFolderIcon(folder, isSelected)}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-xs font-bold truncate">{folder.name}</span>
                              {isUnfoldered && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300 shrink-0">
                                  Default
                                </span>
                              )}
                              {isStaples && (
                                <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300 shrink-0">
                                  Staples
                                </span>
                              )}
                              {isSold && (
                                <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300 shrink-0">
                                  Sold
                                </span>
                              )}
                              {isProxy && (
                                <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300 shrink-0">
                                  Proxy
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              <span>
                                {stat.ownedCopies}
                                {rollup.nestedOwnedCopies > 0
                                  ? ` (+${rollup.nestedOwnedCopies})`
                                  : ''}
                                {isSold
                                  ? ' sold'
                                  : isStaples
                                  ? ' template'
                                  : isProxy
                                  ? ' proxy'
                                  : ''}
                              </span>
                              {rollup.totalWishlistCopies > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-rose-500 dark:text-rose-400">
                                    +{rollup.totalWishlistCopies}w
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  isSold || isStaples || isProxy
                                    ? 'text-violet-600 dark:text-violet-400'
                                    : folder.isPile
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-sky-600 dark:text-sky-400'
                                }
                              >
                                {folder.isPile ? 'Pile' : 'Deck'}
                              </span>
                            </div>
                          </div>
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
                            label={`About ${folder.name}`}
                            iconClassName="h-3 w-3"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isCustom && (
                        <div className="hidden group-hover:flex items-center gap-0.5">
                          <button
                            type="button"
                            title="New subfolder inside this folder"
                            aria-label={`New subfolder inside ${folder.name}`}
                            onClick={() => {
                              setNewFolderParentId(folder.id);
                              setCreatingFolder(true);
                              setMobileFoldersOpen(true);
                            }}
                            className="rounded p-0.5 text-slate-400 hover:bg-sky-500/10 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Move folder up"
                            aria-label={`Move ${folder.name} up`}
                            onClick={() => nudgeFolderOrder(folder, -1)}
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Move folder down"
                            aria-label={`Move ${folder.name} down`}
                            onClick={() => nudgeFolderOrder(folder, 1)}
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                      <span
                        className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                          isStaples || isProxy || isSold
                            ? 'text-violet-600 dark:text-violet-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {isStaples || isProxy
                          ? 'Not counted'
                          : fmtMoney(rollup.totalOwnedValueIdr, true)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right Workspace Column */}
        <div className="flex-1 min-w-0 w-full space-y-5">
          {/* Active Folder Header Bar */}
          <section
            className={`rounded-xl border p-4 sm:p-5 space-y-4 ${
              activeFolder?.id === DEFAULT_FOLDER_ID
                ? 'border-amber-400/60 dark:border-amber-500/40 border-l-4 border-l-amber-500 bg-amber-50/40 dark:bg-[#111827]'
                : isStaplesFolder || isSoldFolder || isProxyFolder
                ? 'border-violet-400/60 dark:border-violet-500/40 border-l-4 border-l-violet-500 bg-violet-50/30 dark:bg-[#111827]'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]'
            }`}
          >
            {activeFolder && activeBreadcrumbs.length > 0 && (
              <nav aria-label="Folder breadcrumbs" className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <button
                  type="button"
                  onClick={() => setSelectedFolderId('all')}
                  className="hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                >
                  All Active
                </button>
                {activeBreadcrumbs.map((crumb, idx) => (
                  <span key={crumb.id} className="inline-flex items-center gap-1">
                    <ChevronRight className="h-3 w-3" />
                    {idx === activeBreadcrumbs.length - 1 ? (
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {crumb.name}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedFolderId(crumb.id)}
                        className="hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                      >
                        {crumb.name}
                      </button>
                    )}
                  </span>
                ))}
              </nav>
            )}

            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="min-w-0 flex items-start gap-2.5">
                {sidebarCollapsedDesktop && (
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsedDesktop(false)}
                    title="Expand folders panel"
                    aria-label="Expand folders panel"
                    className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-sky-500 shrink-0 cursor-pointer"
                  >
                    <PanelLeftOpen className="h-3.5 w-3.5 text-sky-500" />
                    <span>Folders</span>
                  </button>
                )}

                <div className="min-w-0">
                  {renamingFolderId && activeFolder && renamingFolderId === activeFolder.id ? (
                    <form onSubmit={handleRenameSubmit} className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        autoFocus
                        maxLength={60}
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        className="rounded-lg border border-sky-500 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-sm font-semibold text-slate-950 dark:text-white focus:outline-none"
                      />
                      <select
                        aria-label="Parent folder"
                        value={activeFolder.parentId || ''}
                        onChange={(e) =>
                          onUpdateFolder(activeFolder.id, {
                            parentId: e.target.value || null,
                          })
                        }
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:outline-none"
                      >
                        <option value="">Parent: Root</option>
                        {allTreeRows
                          .filter((r) => {
                            if (isDefaultFolderId(r.folder.id) || r.folder.id === activeFolder.id) {
                              return false;
                            }
                            const descendants = getDescendantFolderIds(folders, activeFolder.id);
                            return !descendants.has(r.folder.id);
                          })
                          .map((r) => (
                            <option key={r.folder.id} value={r.folder.id}>
                              Parent: {'— '.repeat(r.depth)}
                              {r.folder.name}
                            </option>
                          ))}
                      </select>
                      <button
                        type="submit"
                        className="rounded-md bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingFolderId(null)}
                        className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {sidebarCollapsedDesktop ? (
                        <select
                          aria-label="Switch portfolio folder"
                          value={effectiveFolderId}
                          onChange={(e) => {
                            setSelectedFolderId(e.target.value);
                            setWishlistPickerOpen(false);
                            setQuickAddOpen(false);
                          }}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 font-display text-base font-bold text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                        >
                          <option value="all">All Active Folders</option>
                          {allTreeRows.map((r) => (
                            <option key={r.folder.id} value={r.folder.id}>
                              {'— '.repeat(r.depth)}
                              {r.folder.name} ({folderCopyCounts.get(r.folder.id) ?? 0})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
                            {activeFolder ? activeFolder.name : 'All Active Folders'}
                          </h2>
                          {(effectiveFolderId === 'all' ||
                            activeFolder?.id === DEFAULT_FOLDER_ID ||
                            isStaplesFolder ||
                            isSoldFolder ||
                            isProxyFolder) && (
                            <HelpTooltip
                              text={
                                effectiveFolderId === 'all'
                                  ? FOLDER_TOOLTIPS.allActive
                                  : activeFolder?.id === DEFAULT_FOLDER_ID
                                  ? FOLDER_TOOLTIPS.unfoldered
                                  : isStaplesFolder
                                  ? FOLDER_TOOLTIPS.staples
                                  : isSoldFolder
                                  ? FOLDER_TOOLTIPS.sold
                                  : FOLDER_TOOLTIPS.proxy
                              }
                              label={`About ${activeFolder ? activeFolder.name : 'All Active Folders'}`}
                            />
                          )}
                        </div>
                      )}
                      {activeFolder && !isDefaultFolderId(activeFolder.id) && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Rename or nest folder"
                            onClick={() => {
                              setRenamingFolderId(activeFolder.id);
                              setRenameText(activeFolder.name);
                            }}
                            className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="New subfolder"
                            title="Create subfolder inside this folder"
                            onClick={() => {
                              setNewFolderParentId(activeFolder.id);
                              setCreatingFolder(true);
                              setSidebarCollapsedDesktop(false);
                              setMobileFoldersOpen(true);
                            }}
                            className="p-1 text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                          >
                            <FolderPlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete folder"
                            onClick={handleDeleteActiveFolder}
                            className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {isSoldFolder
                      ? 'Sold cards archive — excluded from active collection value on Overview and WTS suggestions'
                      : isStaplesFolder
                      ? 'Support Staples — reusable template core (never counted toward portfolio cards or value)'
                      : isProxyFolder
                      ? 'Proxy Folder — cards do not count as owned, are excluded from portfolio prices, and do not appear as owned in Market Catalog'
                      : activeFolder
                      ? activeFolder.isPile
                        ? 'Pile of Cards — freeform stack with Grid, Binder, Compact, List, and Table views'
                        : 'Deck Mode — separated into collapsible Oshi, Holomem, Support, and Cheer sections'
                      : 'Combined active valuation across every collection folder (excludes Sold, Support Staples & Proxy folders)'}
                  </p>
                </div>
              </div>

              {activeFolder && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {/* Segmented Organization Mode: Pile of Cards <-> Deck Mode */}
                  <div
                    role="group"
                    aria-label="Folder organization mode"
                    className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleFolderPile(activeFolder.id, true)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        activeFolder.isPile
                          ? 'bg-amber-500 text-slate-950 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>Pile</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFolderPile(activeFolder.id, false)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        !activeFolder.isPile
                          ? 'bg-sky-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      <LayoutList className="h-3.5 w-3.5" />
                      <span>Deck</span>
                    </button>
                  </div>

                  {activeDescendantIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setIncludeNestedCards((v) => !v)}
                      title="Toggle showing cards inside nested subfolders"
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        includeNestedCards
                          ? 'border-sky-500/60 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>
                        {includeNestedCards ? 'Nested Cards Included' : 'Direct Only'}
                      </span>
                    </button>
                  )}

                  {!isSoldFolder && !isStaplesFolder && (
                    <>
                      <button
                        ref={proxyBtnRef}
                        type="button"
                        aria-pressed={Boolean(activeFolder.excludeFromValuation)}
                        onClick={() =>
                          onUpdateFolder(activeFolder.id, {
                            excludeFromValuation: !activeFolder.excludeFromValuation,
                          })
                        }
                        onMouseEnter={() => setProxyTooltipOpen(true)}
                        onMouseLeave={() => setProxyTooltipOpen(false)}
                        onFocus={() => setProxyTooltipOpen(true)}
                        onBlur={() => setProxyTooltipOpen(false)}
                        title={FOLDER_TOOLTIPS.proxy}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          activeFolder.excludeFromValuation
                            ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-violet-400 hover:text-violet-600 dark:hover:text-violet-300'
                        }`}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>{activeFolder.excludeFromValuation ? 'Proxy: On' : 'Proxy'}</span>
                        <Info className="h-3.5 w-3.5 opacity-75" />
                      </button>
                      {proxyTooltipOpen &&
                        typeof document !== 'undefined' &&
                        createPortal(
                          <div
                            role="tooltip"
                            style={{
                              top: proxyTooltipCoords.top,
                              left: proxyTooltipCoords.left,
                              transform:
                                proxyTooltipCoords.placement === 'top'
                                  ? 'translate(-50%, -100%)'
                                  : 'translate(-50%, 0)',
                            }}
                            className="pointer-events-none fixed z-[100] w-68 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-800 px-3 py-2 text-[11px] font-normal leading-relaxed text-slate-100 shadow-xl"
                          >
                            <div className="font-semibold text-violet-300 mb-0.5">
                              {activeFolder.excludeFromValuation
                                ? 'Proxy Mode Active (Click to turn off)'
                                : 'Mark Folder as Proxy'}
                            </div>
                            {FOLDER_TOOLTIPS.proxy}
                          </div>,
                          document.body
                        )}
                    </>
                  )}

                  {!isSoldFolder && !isStaplesFolder && (
                    <button
                      type="button"
                      disabled={importBusy || (folderCopyCounts.get(STAPLES_FOLDER_ID) ?? 0) === 0}
                      onClick={() => setStapleImportSourceId(STAPLES_FOLDER_ID)}
                      title="Preview and copy missing cards from Support Staples into this folder"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-2.5 py-2 text-xs font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <PackagePlus className="h-3.5 w-3.5" />
                      <span>
                        Import Staples ({folderCopyCounts.get(STAPLES_FOLDER_ID) ?? 0})
                      </span>
                    </button>
                  )}

                  {!isSoldFolder && (
                    <select
                      aria-label="Import cards from another folder"
                      value=""
                      disabled={importBusy}
                      onChange={(e) => {
                        if (e.target.value) setStapleImportSourceId(e.target.value);
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
                    >
                      <option value="">Import from Folder...</option>
                      {allTreeRows
                        .filter(
                          (r) =>
                            r.folder.id !== activeFolder.id &&
                            r.folder.id !== SOLD_FOLDER_ID &&
                            (folderCopyCounts.get(r.folder.id) ?? 0) > 0
                        )
                        .map((r) => (
                          <option key={r.folder.id} value={r.folder.id}>
                            {'— '.repeat(r.depth)}
                            {r.folder.name} ({folderCopyCounts.get(r.folder.id) ?? 0})
                          </option>
                        ))}
                    </select>
                  )}

                  {/* Quick Multi-Card Deck Wishlister / Add Cards */}
                  <button
                    type="button"
                    onClick={() => {
                      setQuickAddOpen((v) => !v);
                      setWishlistPickerOpen(false);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      quickAddOpen
                        ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-sky-400'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5 text-sky-500" />
                    <span>Quick Add</span>
                  </button>

                  {!isSoldFolder && (
                    <button
                      type="button"
                      onClick={() => {
                        setWishlistPickerOpen((v) => !v);
                        setQuickAddOpen(false);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        wishlistPickerOpen
                          ? 'border-rose-500 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-rose-400'
                      }`}
                    >
                      <Heart className="h-3.5 w-3.5 text-rose-500" />
                      <span>Wishlists ({wishlistPickerRows.length})</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {importFeedback && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-800 dark:text-indigo-200">
                <span>{importFeedback}</span>
                <button
                  type="button"
                  onClick={() => setImportFeedback(null)}
                  className="text-indigo-600 dark:text-indigo-300 hover:opacity-75 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {activeFolder && activeChildFolders.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Subfolders:
                </span>
                {activeChildFolders.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => setSelectedFolderId(child.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                  >
                    <Folder className="h-3 w-3 text-sky-500" />
                    <span>{child.name}</span>
                    <span className="font-mono text-[10px] text-slate-400">
                      ({folderCopyCounts.get(child.id) ?? 0})
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* DRAWER 1: Quick Multi-Card Wishlist / Deck Builder Search */}
            {activeFolder && quickAddOpen && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                      Quick Add Cards to “{activeFolder.name}”
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Queue multiple cards & quantities (+1, +4, +20 Cheer) to add as owned or wishlist in one batch
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickAddOpen(false)}
                    aria-label="Close quick add drawer"
                    className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-xs">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'oshi', label: 'Oshi' },
                        { id: 'holomem', label: 'Holomem' },
                        { id: 'support', label: 'Support' },
                        { id: 'cheer', label: 'Cheer' },
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setQuickAddCategory(cat.id)}
                        className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                          quickAddCategory === cat.id
                            ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={quickAddQuery}
                      onChange={(e) => setQuickAddQuery(e.target.value)}
                      placeholder="Search Suisei, Pekora, Spring Party, Blue Cheer, hBP01..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  <select
                    aria-label="Edition for quick add"
                    value={quickAddEdition}
                    onChange={(e) => setQuickAddEdition(e.target.value as CardEdition)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="JP">JP</option>
                    <option value="EN">EN</option>
                  </select>
                </div>

                {quickSearchResults.length > 0 && (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 max-h-60 overflow-y-auto">
                    {quickSearchResults.map((v) => {
                      const p = computeVariantPrices(v, rates, quickAddEdition);
                      const queued = quickQueue.find((x) => x.variantId === v.id)?.quantity || 0;
                      const canAddEd = isVariantAvailableInEdition(v, quickAddEdition);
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
                              preferredLang={quickAddEdition === 'EN' ? 'en' : preferredLang}
                              compact
                              className="h-9 w-6 rounded-xs shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-950 dark:text-white truncate max-w-[240px]">
                                {v.nameEn}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {v.cardNumber} · {v.rarity} · {v.cardTypeLabel} ·{' '}
                                {fmtMoney(p.primaryIdr, true)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 font-mono">
                            {!canAddEd ? (
                              <span className="rounded bg-amber-500/15 border border-amber-500/30 px-2 py-1 text-[10px] font-sans font-semibold text-amber-700 dark:text-amber-300">
                                Not in {quickAddEdition}
                              </span>
                            ) : (
                              <>
                                {queued > 0 && (
                                  <span className="mr-1 font-bold text-rose-500 tabular-nums">
                                    ×{queued}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => queueQuickCard(v.id, 1)}
                                  className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-sky-600 hover:text-white hover:border-sky-600 cursor-pointer"
                                >
                                  +1
                                </button>
                                {v.cardType !== 'oshi' && (
                                  <button
                                    type="button"
                                    onClick={() => queueQuickCard(v.id, 4)}
                                    className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-sky-600 hover:text-white hover:border-sky-600 cursor-pointer"
                                  >
                                    +4
                                  </button>
                                )}
                                {v.cardType === 'cheer' && (
                                  <button
                                    type="button"
                                    onClick={() => queueQuickCard(v.id, 20)}
                                    className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-sky-600 hover:text-white hover:border-sky-600 cursor-pointer"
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

                {quickQueue.length > 0 && (
                  <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-950 dark:text-white font-mono tabular-nums">
                        Queued: {quickQueueSummary.totalCards} cards ({quickQueue.length} unique) ·{' '}
                        {fmtMoney(quickQueueSummary.totalIdr)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQuickQueue([])}
                        className="text-[11px] text-slate-500 hover:text-rose-500 cursor-pointer"
                      >
                        Clear Queue
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {quickQueue.map((q) => {
                        const v = variantMap.get(q.variantId);
                        if (!v) return null;
                        return (
                          <span
                            key={q.variantId}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                          >
                            <span className="font-mono font-bold text-rose-500">
                              {q.quantity}×
                            </span>
                            <span className="text-slate-800 dark:text-slate-200 max-w-[140px] truncate">
                              {v.nameEn} ({v.rarity})
                            </span>
                            <button
                              type="button"
                              aria-label="Remove from queue"
                              onClick={() => queueQuickCard(q.variantId, -q.quantity)}
                              className="text-slate-400 hover:text-rose-500 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={commitQuickQueueAsOwned}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                        <span>
                          {isSoldFolder ? 'Log All in Sold' : 'Add All as Owned'}
                        </span>
                      </button>
                      {!isSoldFolder && (
                        <button
                          type="button"
                          onClick={commitQuickQueueAsWishlist}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Heart className="h-3.5 w-3.5 fill-current" />
                          <span>Wishlist All to “{activeFolder.name}”</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* DRAWER 2: Copy or Move Wishlist Cards from Other Folders */}
            {activeFolder && !isSoldFolder && wishlistPickerOpen && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                      Copy or Move Wishlisted Cards into “{activeFolder.name}”
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Each folder keeps its own independent wishlist—Copy duplicates the card here or Move transfers it
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWishlistPickerOpen(false)}
                    aria-label="Close wishlist picker"
                    className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {wishlistPickerRows.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      No wishlisted cards in other folders right now. Use “Quick Add” to wishlist directly into “{activeFolder.name}”.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setWishlistPickerOpen(false);
                        setQuickAddOpen(true);
                      }}
                      className="font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      Open Quick Add →
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={wishlistSearch}
                        onChange={(e) => setWishlistSearch(e.target.value)}
                        placeholder="Filter wishlisted cards from other folders..."
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                      {wishlistPickerRows.map((row) => (
                        <div
                          key={row.item.id}
                          className="flex items-center justify-between gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 p-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <CardImage
                              variant={row.variant}
                              preferredLang={row.item.edition === 'EN' ? 'en' : preferredLang}
                              compact
                              className="h-9 w-6 rounded-xs shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-950 dark:text-white truncate">
                                {row.item.quantity || 1}× {row.variant.nameEn}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                From {row.sourceFolderName} · {row.variant.rarity}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                onDuplicateWishlistToFolder(row.item.id, activeFolder.id)
                              }
                              className="rounded border border-rose-500/40 bg-rose-500/10 hover:bg-rose-600 hover:text-white px-2 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-300 cursor-pointer"
                            >
                              {row.alreadyInActive ? '+ Add More' : 'Copy Here'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onMoveWishlistToFolder(row.item.id, activeFolder.id)
                              }
                              className="rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              Move
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Collapsible 4-Column Valuation KPI Strip */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <button
              type="button"
              onClick={() => setSummaryCollapsed((v) => !v)}
              className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors cursor-pointer"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="font-display font-bold text-slate-950 dark:text-white">
                  {isSoldFolder
                    ? 'Sold Summary'
                    : isStaplesFolder
                    ? 'Support Staples Template'
                    : isProxyFolder
                    ? 'Proxy Folder Summary'
                    : 'Valuation Summary'}
                </span>
                {isStaplesFolder && (
                  <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                    Not counted in Portfolio (0 copies · Rp 0)
                  </span>
                )}
                {isProxyFolder && (
                  <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                    Proxy — Not counted in Portfolio or Market (0 owned · Rp 0)
                  </span>
                )}
                {summaryCollapsed && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {isStaplesFolder
                      ? `${formatCurrencyAmount(0, currencyPrefs.primary)} portfolio · ${totals.templateCopies} staple template (Ref ${fmtMoney(
                          totals.templateReferenceIdr,
                          true
                        )})`
                      : isProxyFolder
                      ? `${formatCurrencyAmount(0, currencyPrefs.primary)} portfolio · ${totals.proxyCopies} proxy (Ref ${fmtMoney(
                          totals.proxyReferenceIdr,
                          true
                        )})`
                      : `${fmtMoney(totals.marketIdr)} · ${totals.copies} ${
                          isSoldFolder ? 'sold' : 'owned'
                        }${
                          !isSoldFolder && totals.wishlistCopies > 0
                            ? ` · +${totals.wishlistCopies} wishlisted`
                            : ''
                        }`}
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span>{summaryCollapsed ? 'Expand' : 'Collapse'}</span>
                {summaryCollapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </span>
            </button>

            {!summaryCollapsed && (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isSoldFolder
                      ? `Sold Market Reference (${currencyPrefs.primary.toUpperCase()})`
                      : isStaplesFolder || isProxyFolder
                      ? `Portfolio Value (${currencyPrefs.primary.toUpperCase()})`
                      : `Owned Value (${currencyPrefs.primary.toUpperCase()})`}
                  </div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {fmtMoney(totals.marketIdr)}
                  </div>
                  {(() => {
                    const extra = formatIdrWithPrefs(totals.marketIdr, currencyPrefs, rates).secondaryTexts;
                    return (
                      <>
                        {extra.length > 0 && !isStaplesFolder && !isProxyFolder && (
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                            {extra.map((s) => s.text).join(' · ')}
                          </div>
                        )}
                        <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {isStaplesFolder
                            ? `Ref value: ${fmtMoney(totals.templateReferenceIdr, true)} (not added)`
                            : isProxyFolder
                            ? `Ref value: ${fmtMoney(totals.proxyReferenceIdr, true)} (proxy)`
                            : `JP ${fmtMoney(totals.jpValueIdr, true)} · EN ${fmtMoney(totals.enValueIdr, true)}`}
                        </div>
                      </>
                    );
                  })()}
                </div>

                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isSoldFolder
                      ? 'Market vs Cost Basis'
                      : isStaplesFolder
                      ? 'Template Valuation Impact'
                      : isProxyFolder
                      ? 'Portfolio & Market Impact'
                      : 'Unrealized P&L'}
                  </div>
                  <div
                    className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
                      totals.pnlIdr > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : totals.pnlIdr < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-950 dark:text-white'
                    }`}
                  >
                    {isStaplesFolder
                      ? 'Excluded'
                      : isProxyFolder
                      ? 'Proxy'
                      : `${totals.pnlIdr > 0 ? '+' : ''}${fmtMoney(totals.pnlIdr)}`}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {isStaplesFolder
                      ? 'Staples count only when imported to a deck'
                      : isProxyFolder
                      ? 'Not counted as owned or shown in Market Catalog'
                      : totals.costIdr > 0
                      ? `${totals.pnlPct >= 0 ? '+' : ''}${totals.pnlPct.toFixed(1)}% vs ${fmtMoney(totals.costIdr, true)}`
                      : 'Track cost in Table view'}
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isSoldFolder
                      ? 'Sold Cards Count'
                      : isStaplesFolder || isProxyFolder
                      ? 'Portfolio Count'
                      : 'Deck / Folder Count'}
                  </div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {isStaplesFolder || isProxyFolder
                      ? '0 counted'
                      : `${totals.copies.toLocaleString()} ${isSoldFolder ? 'sold' : 'owned'}`}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {isStaplesFolder
                      ? `${totals.templateCopies} staple template cop${
                          totals.templateCopies === 1 ? 'y' : 'ies'
                        }`
                      : isProxyFolder
                      ? `${totals.proxyCopies} proxy cop${
                          totals.proxyCopies === 1 ? 'y' : 'ies'
                        }`
                      : isSoldFolder
                      ? `${totals.unique} unique variant${totals.unique === 1 ? '' : 's'}`
                      : `+${totals.wishlistCopies} wishlisted · ${totals.copies + totals.wishlistCopies} total`}
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isSoldFolder
                      ? `Logged Cost Basis (${currencyPrefs.primary.toUpperCase()})`
                      : isStaplesFolder
                      ? 'Template Wishlist Ref'
                      : 'Missing Cost to Complete'}
                  </div>
                  <div
                    className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
                      isSoldFolder
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isSoldFolder
                      ? fmtMoney(totals.costIdr)
                      : totals.wishlistCopies > 0
                      ? fmtMoney(totals.wishlistCostIdr)
                      : formatCurrencyAmount(0, currencyPrefs.primary)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {isSoldFolder
                      ? 'Edit unit cost in Table view'
                      : totals.wishlistCopies > 0
                      ? `${totals.wishlistCopies} copies across ${totals.wishlistUnique} card${totals.wishlistUnique === 1 ? '' : 's'}`
                      : 'No missing wishlist cards'}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Empty State */}
          {!hasAnyVisibleCards ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-14 text-center">
              <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                {hasActivePortfolioFilters
                  ? 'No cards match your current filters'
                  : isSoldFolder
                  ? 'No cards marked as Sold yet'
                  : activeFolder
                  ? `“${activeFolder.name}” has no cards yet`
                  : 'Your Hololive OCG portfolio is empty'}
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                {hasActivePortfolioFilters
                  ? 'Try clearing or adjusting your card type, bloom, support subtype, No Alt Art, or edition filter.'
                  : isSoldFolder
                  ? 'Use the Move or Sold button on any card in your portfolio to archive sold copies here.'
                  : 'Add cards from Market Catalog, import a deck list, or move cards here from another folder.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {hasActivePortfolioFilters && (
                  <button
                    type="button"
                    onClick={resetPortfolioFilters}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset Filters</span>
                  </button>
                )}
                {activeFolder && (
                  <button
                    type="button"
                    onClick={() => setQuickAddOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isSoldFolder ? 'Log Sold Cards' : 'Quick Add Cards'}</span>
                  </button>
                )}
                {!isSoldFolder && (
                  <button
                    type="button"
                    onClick={onOpenDeckImport}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-sky-500" />
                    <span>Import Deck List</span>
                  </button>
                )}
                {portfolio.length === 0 && !isSoldFolder && (
                  <button
                    type="button"
                    onClick={onSeedStarterCards}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    <span>Load 6 Iconic Live Cards</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Active Content Container */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                {/* Filter, View Mode Switcher & Bulk Move Toolbar */}
                <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 p-4">
                  <div className="relative flex-1 min-w-[170px]">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter cards in this folder..."
                      aria-label="Filter cards in folder"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-1.5 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  {/* Edition Filter */}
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

                  {/* Card Type Filter */}
                  <select
                    aria-label="Filter by card type"
                    value={cardTypeFilter}
                    onChange={(e) => {
                      const next = e.target.value as 'all' | CardCategory;
                      setCardTypeFilter(next);
                      if (next !== 'holomem') setHolomemBloomFilter('all');
                      if (next !== 'support') setSupportSubtypeFilter('all');
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
                  >
                    <option value="all">All Card Types</option>
                    <option value="oshi">Oshi</option>
                    <option value="holomem">Holomem</option>
                    <option value="support">Support</option>
                    <option value="cheer">Cheer</option>
                  </select>

                  {cardTypeFilter === 'holomem' && (
                    <select
                      aria-label="Filter Holomem bloom stage"
                      value={holomemBloomFilter}
                      onChange={(e) =>
                        setHolomemBloomFilter(e.target.value as HolomemBloomFilter)
                      }
                      className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 focus:border-sky-500 focus:outline-none cursor-pointer"
                    >
                      <option value="all">All Holomem Stages</option>
                      <option value="debut">Debut</option>
                      <option value="1st">1st</option>
                      <option value="2nd">2nd</option>
                      <option value="buzz">Buzz</option>
                      <option value="spot">Spot</option>
                    </select>
                  )}

                  {cardTypeFilter === 'support' && (
                    <select
                      aria-label="Filter Support subtype"
                      value={supportSubtypeFilter}
                      onChange={(e) =>
                        setSupportSubtypeFilter(e.target.value as SupportSubtypeFilter)
                      }
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 focus:border-emerald-500 focus:outline-none cursor-pointer"
                    >
                      <option value="all">All Support Subtypes</option>
                      <option value="fan">Fan</option>
                      <option value="mascot">Mascot</option>
                      <option value="event">Event</option>
                      <option value="tool">Tool</option>
                      <option value="item">Item</option>
                      <option value="staff">Staff</option>
                      <option value="limited">Limited</option>
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => setNoAltArtOnly((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      noAltArtOnly
                        ? 'border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                    }`}
                  >
                    <span>No Alt Art</span>
                  </button>

                  {hasActivePortfolioFilters && (
                    <button
                      type="button"
                      onClick={resetPortfolioFilters}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  )}

                  {/* Card Sort Selector (defaults to Card # -> Rarity) */}
                  <select
                    aria-label="Sort cards in folder"
                    value={activeCardSortMode}
                    onChange={(e) =>
                      handleCardSortChange(e.target.value as PortfolioCardSortMode)
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:border-sky-500 focus:outline-none cursor-pointer"
                  >
                    <option value="number-rarity">Sort: Card # → Rarity</option>
                    {canManualReorderCards && <option value="manual">Sort: Manual Order</option>}
                    <option value="value-desc">Sort: Value High → Low</option>
                    <option value="value-asc">Sort: Value Low → High</option>
                    <option value="name-asc">Sort: Name A → Z</option>
                  </select>

                  {/* 5 View Modes Switcher */}
                  <div
                    role="group"
                    aria-label="Portfolio view mode"
                    className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 text-xs overflow-x-auto"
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

                  {/* Multi-select Bulk Move Toggle */}
                  {ownedRows.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode((v) => {
                          if (v) setSelectedItemIds(new Set());
                          return !v;
                        });
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectMode
                          ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                      <span>{selectMode ? 'Cancel Select' : 'Select & Move'}</span>
                    </button>
                  )}

                  {folderWishlistRows.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowWishlisted((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        showWishlisted
                          ? 'border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Heart className={`h-3 w-3 ${showWishlisted ? 'fill-current' : ''}`} />
                      <span>Wish ({totals.wishlistCopies})</span>
                    </button>
                  )}

                  {!isPileMode && viewMode !== 'binder' && (
                    <button
                      type="button"
                      onClick={toggleAllDeckSections}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {allDeckSectionsCollapsed ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronUp className="h-3.5 w-3.5" />
                      )}
                      <span>{allDeckSectionsCollapsed ? 'Expand All' : 'Collapse All'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={copyFolderList}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedList ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                        <span className="text-emerald-500">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy List</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Bulk Move Selection Bar */}
                {selectMode && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold tabular-nums text-sky-900 dark:text-sky-200">
                        {selectedItemIds.size} selected
                      </span>
                      <button
                        type="button"
                        onClick={
                          selectedItemIds.size === ownedRows.length
                            ? () => setSelectedItemIds(new Set())
                            : selectAllVisible
                        }
                        className="font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                      >
                        {selectedItemIds.size === ownedRows.length
                          ? 'Clear Selection'
                          : `Select All (${ownedRows.length})`}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Destination folder for bulk move"
                        value={bulkTargetFolderId}
                        onChange={(e) => setBulkTargetFolderId(e.target.value)}
                        className="rounded-lg border border-sky-500/40 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
                      >
                        {folders
                          .filter((f) => f.id !== effectiveFolderId)
                          .map((f) => (
                            <option key={f.id} value={f.id}>
                              Move to: {formatFolderPath(folders, f.id)}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={selectedItemIds.size === 0}
                        onClick={() => handleBulkMoveSubmit(bulkTargetFolderId)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 px-3 py-1.5 font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <FolderInput className="h-3.5 w-3.5" />
                        <span>Move Selected</span>
                      </button>
                      {!isSoldFolder && (
                        <button
                          type="button"
                          disabled={selectedItemIds.size === 0}
                          onClick={() => handleBulkMoveSubmit(SOLD_FOLDER_ID)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-40 px-3 py-1.5 font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Tag className="h-3.5 w-3.5" />
                          <span>Mark Sold</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* VIEW CONTENT: Binder 3x3 works cleanly across both Pile & Deck modes */}
                {viewMode === 'binder' ? (
                  renderBinderView()
                ) : isPileMode ? (
                  /* PILE OF CARDS MODE */
                  <div className="space-y-4">
                    {/* Visual Stacked Pile Fan Header */}
                    {ownedRows.length > 0 && (
                      <div className="px-4 pt-4 sm:px-5 sm:pt-5">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4">
                          <div className="flex items-center gap-4">
                            <div className="flex items-center shrink-0 pl-1">
                              {ownedRows.slice(0, 6).map((row, idx) => (
                                <button
                                  key={row.item.id}
                                  type="button"
                                  onClick={() => onSelectCard(row.variant)}
                                  style={{
                                    marginLeft: idx === 0 ? 0 : -34,
                                    zIndex: 20 - idx,
                                    transform: `rotate(${(idx - 2.5) * 2.5}deg)`,
                                  }}
                                  className="relative h-20 w-14 rounded-sm overflow-hidden border border-slate-300 dark:border-slate-700 shadow-md hover:-translate-y-1.5 transition-transform cursor-pointer"
                                >
                                  <CardImage
                                    variant={row.variant}
                                    preferredLang={
                                      row.item.edition === 'EN' ? 'en' : preferredLang
                                    }
                                    compact
                                    className="h-full w-full"
                                  />
                                </button>
                              ))}
                              {ownedRows.length > 6 && (
                                <span
                                  style={{ marginLeft: -18, zIndex: 5 }}
                                  className="relative flex h-20 w-10 items-center justify-end pr-1.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs font-bold text-slate-600 dark:text-slate-300"
                                >
                                  +{ownedRows.length - 6}
                                </span>
                              )}
                            </div>

                            <div>
                              <div
                                className={`text-xs font-semibold ${
                                  isSoldFolder
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : isStaplesFolder
                                    ? 'text-indigo-600 dark:text-indigo-400'
                                    : isProxyFolder
                                    ? 'text-violet-600 dark:text-violet-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {isSoldFolder
                                  ? 'Sold Cards Stack'
                                  : isStaplesFolder
                                  ? 'Support Staples Template (Not Counted)'
                                  : isProxyFolder
                                  ? 'Proxy Cards Stack (Not Counted)'
                                  : 'Pile of Cards Stack'}
                              </div>
                              <div className="font-mono text-lg font-bold tabular-nums text-slate-950 dark:text-white">
                                {isStaplesFolder
                                  ? `${totals.templateCopies} staple template · ${formatCurrencyAmount(0, currencyPrefs.primary)} portfolio`
                                  : isProxyFolder
                                  ? `${totals.proxyCopies} proxy · ${formatCurrencyAmount(0, currencyPrefs.primary)} portfolio`
                                  : `${totals.copies} ${isSoldFolder ? 'sold' : 'owned'} · ${fmtMoney(
                                      totals.marketIdr
                                    )}`}
                              </div>
                              <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                {isStaplesFolder
                                  ? `Ref market value: ${fmtMoney(totals.templateReferenceIdr)} (excluded from totals)`
                                  : isProxyFolder
                                  ? `Ref market value: ${fmtMoney(totals.proxyReferenceIdr)} (excluded from owned & totals)`
                                  : orderedCurrencies
                                      .filter((c) => c !== currencyPrefs.primary)
                                      .map((c) =>
                                        c === 'idr'
                                          ? formatIdr(totals.marketIdr)
                                          : c === 'jpy'
                                            ? `JP ${formatJpy(totals.totalJpy)}`
                                            : `US ${formatUsd(totals.totalUsd)}`
                                      )
                                      .join(' · ') || `${totals.unique} unique`}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Pile View Body (Grid / Compact / List / Table) */}
                    {viewMode === 'table' || viewMode === 'list' ? (
                      <div className="border-t border-slate-100 dark:border-slate-800">
                        {renderSectionCards(ownedRows, visibleWishlistRows)}
                      </div>
                    ) : (
                      <div className="px-4 pb-5 sm:px-5">
                        {renderGridCards(
                          ownedRows,
                          visibleWishlistRows,
                          viewMode === 'compact'
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  /* HOLOLIVE OCG DECK MODE (Collapsible Oshi / Holomem / Support / Cheer Sections) */
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {/* Deck Completeness Readiness Bar + Inspector Trigger */}
                    <div className="space-y-3 bg-slate-50 dark:bg-slate-900/50 p-4">
                      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 font-mono text-xs">
                        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
                          <span className="font-sans font-semibold text-slate-600 dark:text-slate-400">
                            Oshi
                          </span>
                          <span
                            className={`font-bold tabular-nums ${
                              oshiTotal === 1
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : oshiTotal > 1
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-950 dark:text-white'
                            }`}
                          >
                            {oshiTotal} / 1
                          </span>
                        </div>

                        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
                          <span className="font-sans font-semibold text-slate-600 dark:text-slate-400">
                            Main Deck
                          </span>
                          <span
                            className={`font-bold tabular-nums ${
                              mainDeckTotal === 50
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : mainDeckTotal > 50
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-950 dark:text-white'
                            }`}
                          >
                            {mainDeckTotal} / 50
                          </span>
                        </div>

                        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
                          <span className="font-sans font-semibold text-slate-600 dark:text-slate-400">
                            Holomem / Sup.
                          </span>
                          <span className="font-bold tabular-nums text-slate-950 dark:text-white">
                            {holomemTotal} / {supportTotal}
                          </span>
                        </div>

                        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
                          <span className="font-sans font-semibold text-slate-600 dark:text-slate-400">
                            Cheer Deck
                          </span>
                          <span
                            className={`font-bold tabular-nums ${
                              cheerTotal === 20
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : cheerTotal > 20
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-950 dark:text-white'
                            }`}
                          >
                            {cheerTotal} / 20
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setDeckInspectorOpen(true)}
                          className="col-span-2 lg:col-span-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-2 font-sans text-xs font-semibold text-white transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>Check &amp; Playtest</span>
                          <Dices className="h-3.5 w-3.5 shrink-0 opacity-85" />
                        </button>
                      </div>

                      {gapFulfillableRows.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3.5 py-2 text-xs text-sky-900 dark:text-sky-200">
                          <div className="flex items-center gap-2">
                            <ArrowRightLeft className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                            <span>
                              <strong className="font-mono">{gapFulfillableRows.length}</strong> wishlisted{' '}
                              {gapFulfillableRows.length === 1 ? 'card is' : 'cards are'} already owned in other folders (e.g.{' '}
                              {gapFulfillableRows[0].folderName}).
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setExcludedGapWishIds(new Set());
                              setConfirmGapMoveOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-sky-600 hover:bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            <ArrowRightLeft className="h-3 w-3" />
                            <span>
                              Move Available ({gapFulfillableRows.reduce((s, r) => s + r.moveQty, 0)})
                            </span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 4 Collapsible Deck Sections */}
                    {DECK_SECTIONS.map((section) => {
                      const secOwned = ownedRows.filter(
                        (r) => r.variant.cardType === section.key
                      );
                      const secWish = visibleWishlistRows.filter(
                        (w) => w.variant.cardType === section.key
                      );
                      const ownedCount = secOwned.reduce((s, r) => s + r.item.quantity, 0);
                      const wishCount = secWish.reduce((s, w) => s + w.qty, 0);
                      const secTotalCount = ownedCount + wishCount;
                      const secOwnedIdr = secOwned.reduce((s, r) => s + r.totalMarketIdr, 0);
                      const secWishIdr = secWish.reduce((s, w) => s + w.totalMarketIdr, 0);
                      const isCollapsed = collapsedDeckSections[section.key];

                      return (
                        <section key={section.key} className="bg-white dark:bg-[#111827]">
                          {/* Collapsible Section Header */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/90 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedDeckSections((prev) => ({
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
                              <span className="font-mono text-xs font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                                {secTotalCount}
                                {section.target !== null ? ` / ${section.target}` : ''}
                              </span>
                              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                ({ownedCount} owned
                                {wishCount > 0 ? ` · ${wishCount} wishlisted` : ''})
                              </span>
                            </button>

                            <div className="flex items-center gap-3">
                              <span className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                                {fmtMoney(secOwnedIdr, true)}
                                {secWishIdr > 0 && (
                                  <span className="ml-1.5 text-rose-500 dark:text-rose-400">
                                    (+{fmtMoney(secWishIdr, true)} missing)
                                  </span>
                                )}
                              </span>
                              {activeFolder && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuickAddCategory(section.key);
                                    setQuickAddOpen(true);
                                    setWishlistPickerOpen(false);
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Add {section.label.split(' ')[0]}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {!isCollapsed &&
                            (secOwned.length === 0 && secWish.length === 0 ? (
                              <div className="px-4 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                                No {section.label.toLowerCase()} cards yet — {section.hint}
                              </div>
                            ) : (
                              renderSectionCards(secOwned, secWish)
                            ))}
                        </section>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible Valuation Breakdown Charts */}
              {ownedRows.length > 0 && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setChartsCollapsed((v) => !v)}
                    className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-display font-bold text-slate-950 dark:text-white">
                        Valuation Breakdown Charts
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        · By Set & Rarity
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <span>{chartsCollapsed ? 'Expand' : 'Collapse'}</span>
                      {chartsCollapsed ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronUp className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </button>

                  {!chartsCollapsed && (
                    <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                      <div className="p-5">
                        <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                          {isSoldFolder
                            ? `Sold Value by Set (${currencyPrefs.primary.toUpperCase()})`
                            : `Owned Value by Set (${currencyPrefs.primary.toUpperCase()})`}
                        </h3>
                        <div className="mt-4 h-48 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={valueBySet}
                              margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                            >
                              <CartesianGrid
                                strokeDasharray="3 3"
                                stroke={chartGridColor}
                                vertical={false}
                              />
                              <XAxis
                                dataKey="setCode"
                                tick={{
                                  fill: chartTextColor,
                                  fontSize: 11,
                                  fontFamily: 'JetBrains Mono',
                                }}
                                axisLine={false}
                                tickLine={false}
                              />
                              <YAxis
                                tickFormatter={(v: number) =>
                                  fmtMoney(v, true).replace('Rp ', '')
                                }
                                tick={{
                                  fill: chartTextColor,
                                  fontSize: 11,
                                  fontFamily: 'JetBrains Mono',
                                }}
                                axisLine={false}
                                tickLine={false}
                                width={54}
                              />
                              <Tooltip
                                cursor={{
                                  fill:
                                    theme === 'dark'
                                      ? 'rgba(56,189,248,0.08)'
                                      : 'rgba(2,132,199,0.08)',
                                }}
                                contentStyle={{
                                  backgroundColor:
                                    theme === 'dark' ? '#0F172A' : '#FFFFFF',
                                  borderColor: theme === 'dark' ? '#1E293B' : '#E2E8F0',
                                  borderRadius: '8px',
                                  fontSize: '12px',
                                }}
                                formatter={(v: unknown) => [fmtMoney(Number(v)), 'Market Value']}
                              />
                              <Bar dataKey="valueIdr" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div className="p-5">
                        <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                          {isSoldFolder
                            ? `Sold Value by Rarity (${currencyPrefs.primary.toUpperCase()})`
                            : `Owned Value by Rarity (${currencyPrefs.primary.toUpperCase()})`}
                        </h3>
                        <div className="mt-4 h-48 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={valueByRarity}
                              layout="vertical"
                              margin={{ top: 4, right: 16, left: 4, bottom: 0 }}
                            >
                              <CartesianGrid
                                strokeDasharray="3 3"
                                stroke={chartGridColor}
                                horizontal={false}
                              />
                              <XAxis
                                type="number"
                                tickFormatter={(v: number) =>
                                  fmtMoney(v, true).replace('Rp ', '')
                                }
                                tick={{
                                  fill: chartTextColor,
                                  fontSize: 11,
                                  fontFamily: 'JetBrains Mono',
                                }}
                                axisLine={false}
                                tickLine={false}
                              />
                              <YAxis
                                type="category"
                                dataKey="rarity"
                                tick={{
                                  fill: chartTextColor,
                                  fontSize: 11,
                                  fontFamily: 'JetBrains Mono',
                                }}
                                axisLine={false}
                                tickLine={false}
                                width={42}
                              />
                              <Tooltip
                                cursor={{
                                  fill: 'rgba(16,185,129,0.08)',
                                }}
                                contentStyle={{
                                  backgroundColor:
                                    theme === 'dark' ? '#0F172A' : '#FFFFFF',
                                  borderColor: theme === 'dark' ? '#1E293B' : '#E2E8F0',
                                  borderRadius: '8px',
                                  fontSize: '12px',
                                }}
                                formatter={(v: unknown) => [fmtMoney(Number(v)), 'Rarity Value']}
                              />
                              <Bar dataKey="valueIdr" fill="#10B981" radius={[0, 4, 4, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {/* Move Card to Folder Modal */}
      <PortfolioMoveModal
        item={movingItem}
        variant={movingVariant}
        folders={folders}
        folderCounts={folderCopyCounts}
        preferredLang={preferredLang}
        onClose={() => setMovingItemId(null)}
        onMove={(itemId, targetId, qty) => onMoveItemToFolder(itemId, targetId, qty)}
        onCreateFolderAndMove={(itemId, name, isPile, qty) => {
          onCreateFolderAndMoveItem(itemId, name, isPile, qty);
        }}
      />

      {/* Smart Staple / Folder Import Preview Modal (Duplicate & Missing Detector) */}
      <StapleImportModal
        open={Boolean(stapleImportSourceId && activeFolder)}
        sourceFolder={
          stapleImportSourceId
            ? folders.find((f) => f.id === stapleImportSourceId) || null
            : null
        }
        targetFolder={activeFolder}
        folders={folders}
        portfolio={portfolio}
        variantMap={variantMap}
        rates={rates}
        onClose={() => setStapleImportSourceId(null)}
        onConfirmImport={handleConfirmFolderImport}
      />

      {/* Deck Legality & Opening Hand Playtest Inspector */}
      <DeckInspectorModal
        open={Boolean(deckInspectorOpen && activeFolder && !isPileMode)}
        folderName={activeFolder?.name || 'Deck'}
        entries={deckAuditEntries}
        preferredLang={preferredLang}
        onClose={() => setDeckInspectorOpen(false)}
        onSelectCard={onSelectCard}
      />

      {/* Bulk Move Available Confirmation Modal */}
      {confirmGapMoveOpen && gapFulfillableRows.length > 0 && (() => {
        const selectedRows = gapFulfillableRows.filter(
          (r) => !excludedGapWishIds.has(r.wish.item.id)
        );
        const totalMoveCopies = selectedRows.reduce((s, r) => s + r.moveQty, 0);
        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-xs p-0 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-move-available-title"
            onClick={() => setConfirmGapMoveOpen(false)}
          >
            <div
              className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <ArrowRightLeft className="h-4 w-4 text-sky-500 shrink-0" />
                    <h2
                      id="confirm-move-available-title"
                      className="font-display text-base font-bold text-slate-950 dark:text-white truncate"
                    >
                      Confirm Move Available Cards
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Review the owned cards that will transfer into{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {activeFolder?.name || 'this folder'}
                    </strong>{' '}
                    and fulfill matching wishlist needs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmGapMoveOpen(false)}
                  aria-label="Close confirmation dialog"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-5 py-2 text-xs">
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {selectedRows.length} of {gapFulfillableRows.length} card lines selected ·{' '}
                  <strong>{totalMoveCopies}</strong> copies total
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExcludedGapWishIds(new Set())}
                    className="font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Select All
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <button
                    type="button"
                    onClick={() =>
                      setExcludedGapWishIds(
                        new Set(gapFulfillableRows.map((r) => r.wish.item.id))
                      )
                    }
                    className="font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 px-5">
                {gapFulfillableRows.map((entry) => {
                  const checked = !excludedGapWishIds.has(entry.wish.item.id);
                  const willFulfillAll = entry.moveQty >= entry.wish.qty;
                  const destName = entry.wish.folderName || activeFolder?.name || 'Deck';
                  return (
                    <label
                      key={entry.wish.item.id}
                      className={`flex items-center justify-between gap-3 py-3 text-xs cursor-pointer transition-opacity ${
                        checked ? 'opacity-100' : 'opacity-45'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setExcludedGapWishIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(entry.wish.item.id)) {
                                next.delete(entry.wish.item.id);
                              } else {
                                next.add(entry.wish.item.id);
                              }
                              return next;
                            });
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 shrink-0 cursor-pointer"
                        />
                        <CardImage
                          variant={entry.wish.variant}
                          preferredLang={entry.wish.item.edition === 'EN' ? 'en' : preferredLang}
                          compact
                          className="h-11 w-8 rounded-xs shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-950 dark:text-white truncate">
                            {entry.wish.variant.nameEn}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{entry.wish.variant.cardNumber}</span>
                            <RarityBadge rarity={entry.wish.variant.rarity} size="xs" />
                            <EditionBadge edition={entry.wish.item.edition} size="xs" />
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            From <span className="font-semibold">{entry.folderName}</span> →{' '}
                            <span className="font-semibold text-sky-600 dark:text-sky-400">
                              {destName}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-xs font-bold text-slate-950 dark:text-white">
                          Moving ×{entry.moveQty}
                        </div>
                        <div
                          className={`text-[10px] ${
                            willFulfillAll
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {willFulfillAll
                            ? 'Wishlist fulfilled'
                            : `${entry.wish.qty - entry.moveQty} still needed`}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setConfirmGapMoveOpen(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={totalMoveCopies === 0}
                  onClick={handleConfirmBulkMoveAvailable}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>
                    Confirm Move ({totalMoveCopies} {totalMoveCopies === 1 ? 'copy' : 'copies'})
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
