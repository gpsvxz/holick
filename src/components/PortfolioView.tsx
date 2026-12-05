import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  FileSpreadsheet,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Grid3x3,
  Heart,
  Layers,
  LayoutGrid,
  LayoutList,
  List,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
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
  type CardCategory,
  type CardCondition,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type PortfolioFolder,
  type PortfolioItem,
  type PortfolioViewMode,
  type WishlistItem,
} from '../types';
import {
  RARITY_RANK,
  computeVariantPrices,
  formatIdr,
  formatJpy,
  formatUsd,
} from '../utils/pricing';
import { EditionBadge, RarityBadge, isVariantAvailableInEdition } from './CardBadges';
import { CardImage } from './CardImage';
import { NumericInput } from './NumericInput';
import { PortfolioMoveModal } from './PortfolioMoveModal';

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
  onCreateFolder: (name: string, isPile: boolean) => string;
  onRenameFolder: (folderId: string, name: string) => void;
  onToggleFolderPile: (folderId: string, nextValue?: boolean) => void;
  onDeleteFolder: (folderId: string) => void;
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
      condition: CardCondition;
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
  onRenameFolder,
  onToggleFolderPile,
  onDeleteFolder,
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
}: PortfolioViewProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string>(DEFAULT_FOLDER_ID);
  const [search, setSearch] = useState('');
  const [editionFilter, setEditionFilter] = useState<'all' | 'JP' | 'EN'>('all');
  const [showWishlisted, setShowWishlisted] = useState(true);

  // View modes & Binder pagination
  const [viewMode, setViewMode] = useState<PortfolioViewMode>(() => readSavedViewMode());
  const [binderPage, setBinderPage] = useState<number>(0);

  // Collapsible UI state (Folders sidebar desktop/mobile, Summary KPIs, Deck sections, Charts)
  const [sidebarCollapsedDesktop, setSidebarCollapsedDesktop] = useState(false);
  const [mobileFoldersOpen, setMobileFoldersOpen] = useState(false);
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

  // Folder creation & rename UI state
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderIsPile, setNewFolderIsPile] = useState(true);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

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
  const isPileMode = activeFolder ? Boolean(activeFolder.isPile) : true;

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
  }, [effectiveFolderId, search, editionFilter, viewMode]);

  const folderNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of folders) map.set(f.id, f.name);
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
      const v = variantMap.get(item.variantId);
      if (!v) continue;
      const fid = map.has(item.folderId) ? item.folderId : DEFAULT_FOLDER_ID;
      const bucket = map.get(fid)!;
      const p = computeVariantPrices(v, rates, item.edition);
      bucket.ownedCopies += item.quantity;
      bucket.ownedValueIdr += (p.primaryIdr ?? 0) * item.quantity;
    }

    for (const w of wishlist) {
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
  }, [folders, portfolio, wishlist, variantMap, rates]);

  const folderCopyCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const [id, st] of folderStats.entries()) {
      map.set(id, st.ownedCopies);
    }
    return map;
  }, [folderStats]);

  // Enrich owned rows for current scope (All Active Folders excludes Sold so active totals stay accurate)
  const ownedRows: EnrichedOwnedRow[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    return portfolio
      .filter((item) => {
        if (effectiveFolderId === 'all') {
          if (item.folderId === SOLD_FOLDER_ID) return false;
        } else if (item.folderId !== effectiveFolderId) {
          return false;
        }
        if (editionFilter !== 'all' && item.edition !== editionFilter) return false;
        return true;
      })
      .map((item) => {
        const variant = variantMap.get(item.variantId);
        if (!variant) return null;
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
  }, [portfolio, effectiveFolderId, editionFilter, search, variantMap, rates, folderNameMap]);

  // Enrich wishlisted rows belonging to current folder (or all active folders)
  const folderWishlistRows: EnrichedWishlistRow[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const validFolderIds = new Set(folders.map((f) => f.id));
    return wishlist
      .filter((w) => {
        if (effectiveFolderId === 'all') return w.folderId !== SOLD_FOLDER_ID;
        const fid = validFolderIds.has(w.folderId) ? w.folderId : DEFAULT_FOLDER_ID;
        return fid === effectiveFolderId;
      })
      .filter((w) => editionFilter === 'all' || w.edition === editionFilter)
      .map((w) => {
        const variant = variantMap.get(w.variantId);
        if (!variant) return null;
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
  }, [wishlist, folders, effectiveFolderId, editionFilter, search, variantMap, rates, folderNameMap]);

  const visibleWishlistRows = showWishlisted ? folderWishlistRows : [];

  // Totals & Deck Readiness counts (Oshi / Holomem / Support / Cheer)
  const totals = useMemo(() => {
    let marketIdr = 0;
    let costIdr = 0;
    let copies = 0;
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
      marketIdr += row.totalMarketIdr;
      costIdr += row.totalCostIdr;
      copies += row.item.quantity;
      ownedByCategory[row.variant.cardType] += row.item.quantity;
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
      unique: ownedRows.length,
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
  }, [ownedRows, folderWishlistRows]);

  // Active folders summary (excludes Sold folder)
  const allActiveSummary = useMemo(() => {
    let copies = 0;
    let valueIdr = 0;
    for (const [fid, stat] of folderStats.entries()) {
      if (fid === SOLD_FOLDER_ID) continue;
      copies += stat.ownedCopies;
      valueIdr += stat.ownedValueIdr;
    }
    return { copies, valueIdr };
  }, [folderStats]);

  // Ordered entries for Binder 3x3 view (Deck Mode orders by Oshi -> Holomem -> Support -> Cheer)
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
          (a, b) =>
            categoryOrder[a.variant.cardType] - categoryOrder[b.variant.cardType] ||
            b.totalMarketIdr - a.totalMarketIdr
        );
    const sortedWish = isPileMode
      ? visibleWishlistRows
      : [...visibleWishlistRows].sort(
          (a, b) =>
            categoryOrder[a.variant.cardType] - categoryOrder[b.variant.cardType] ||
            b.totalMarketIdr - a.totalMarketIdr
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

  // Quick Multi-Card Deck Search Results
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
    const validQueue = quickQueue.filter((q) => {
      const v = variantMap.get(q.variantId);
      return Boolean(v && isVariantAvailableInEdition(v, quickAddEdition));
    });
    if (validQueue.length === 0) return;
    onUpsertWishlistCards(
      validQueue.map((q) => ({
        variantId: q.variantId,
        edition: quickAddEdition,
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
    const validQueue = quickQueue.filter((q) => {
      const v = variantMap.get(q.variantId);
      return Boolean(v && isVariantAvailableInEdition(v, quickAddEdition));
    });
    if (validQueue.length === 0) return;
    onBulkAddPortfolio(
      validQueue.map((q) => {
        const v = variantMap.get(q.variantId);
        const p = v ? computeVariantPrices(v, rates, quickAddEdition) : null;
        return {
          variantId: q.variantId,
          edition: quickAddEdition,
          condition: 'Raw NM',
          quantity: q.quantity,
          buyPriceIdr: p?.primaryIdr ?? 0,
          folderId: activeFolder.id,
        };
      })
    );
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
    const id = onCreateFolder(newFolderName.trim(), newFolderIsPile);
    setSelectedFolderId(id);
    setNewFolderName('');
    setNewFolderIsPile(true);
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
    onDeleteFolder(activeFolder.id);
    setSelectedFolderId(DEFAULT_FOLDER_ID);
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
    if (!isPileMode) {
      for (const sec of DECK_SECTIONS) {
        const secOwned = ownedRows.filter((r) => r.variant.cardType === sec.key);
        const secWish = visibleWishlistRows.filter((w) => w.variant.cardType === sec.key);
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
      for (const r of ownedRows) {
        lines.push(`${r.item.quantity} ${r.variant.cardNumber} ${r.variant.rarity}`);
      }
      if (visibleWishlistRows.length > 0) {
        lines.push('', '# Wishlisted in pile:');
        for (const w of visibleWishlistRows) {
          lines.push(`${w.qty} ${w.variant.cardNumber} ${w.variant.rarity} (${w.variant.nameEn})`);
        }
      }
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
      return [
        r.item.folderId === SOLD_FOLDER_ID ? 'Sold' : 'Owned',
        `"${(f?.name || 'Unfoldered').replace(/"/g, '""')}"`,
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
        rows.push([
          'Wishlisted',
          `"${(activeFolder?.name || 'Linked Folders').replace(/"/g, '""')}"`,
          activeFolder?.isPile ? 'Pile' : 'Deck',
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
        return (
          <div
            key={row.item.id}
            className={`group relative flex flex-col rounded-xl border bg-white dark:bg-slate-900/70 overflow-hidden transition-colors ${
              isChecked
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
                className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
              />
              {!selectMode && (
                <span className="absolute left-1.5 top-1.5 rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                  ×{row.item.quantity}
                </span>
              )}
              <div className="pointer-events-none absolute right-1.5 top-1.5 flex flex-col items-end gap-1">
                <EditionBadge edition={row.item.edition} size="xs" variant="solid" />
                <RarityBadge rarity={row.variant.rarity} size="xs" variant="solid" />
              </div>
              {compactDensity && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-transparent px-1.5 pb-1.5 pt-5 text-left">
                  <div className="truncate text-[10px] font-semibold text-white">
                    {row.variant.nameEn}
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-200 tabular-nums">
                    <span>{row.variant.cardNumber}</span>
                    <span className="font-bold text-sky-300">
                      {formatIdr(row.totalMarketIdr, true)}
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
                    {effectiveFolderId === 'all' && (
                      <span className="truncate">· {row.folderName}</span>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                  <div className="flex items-center justify-between font-mono text-xs font-bold tabular-nums text-slate-950 dark:text-white">
                    <span>{formatIdr(row.totalMarketIdr, true)}</span>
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

      {wRows.map((w) => (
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
            <div className="pointer-events-none absolute right-1.5 top-1.5 flex flex-col items-end gap-1">
              <EditionBadge edition={w.item.edition} size="xs" variant="solid" />
              <RarityBadge rarity={w.variant.rarity} size="xs" variant="solid" />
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
                  {effectiveFolderId === 'all' && (
                    <span className="truncate">· {w.folderName}</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 border-t border-rose-500/20 pt-2">
                <div className="flex items-center justify-between font-mono text-xs font-bold tabular-nums text-rose-600 dark:text-rose-400">
                  <span>{formatIdr(w.totalMarketIdr, true)}</span>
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
              <button
                type="button"
                onClick={() => onAcquireWishlistCopies(w.item, w.variant, w.unitMarketIdr, 1)}
                className="rounded bg-emerald-600 px-1.5 py-0.5 font-semibold text-white cursor-pointer"
              >
                +1
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );

  const renderCompactListRows = (
    oRows: EnrichedOwnedRow[],
    wRows: EnrichedWishlistRow[]
  ) => (
    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
      {oRows.map((row) => {
        const isChecked = selectedItemIds.has(row.item.id);
        return (
          <div
            key={row.item.id}
            className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors ${
              isChecked
                ? 'bg-sky-500/10'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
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
                  className="h-10 w-7 rounded-xs shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-950 dark:text-white truncate max-w-[220px] sm:max-w-[300px]">
                    {row.variant.nameEn}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{row.variant.cardNumber}</span>
                    <RarityBadge rarity={row.variant.rarity} size="xs" />
                    <EditionBadge edition={row.item.edition} size="xs" variant="solid" />
                    <span>· {row.item.condition}</span>
                    {effectiveFolderId === 'all' && <span>· {row.folderName}</span>}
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

              <div className="w-24 text-right font-mono tabular-nums">
                <div className="font-bold text-slate-950 dark:text-white">
                  {formatIdr(row.totalMarketIdr, true)}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  @{formatIdr(row.unitMarketIdr, true)}
                </div>
              </div>

              <div className="flex items-center gap-1">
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

      {wRows.map((w) => (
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
                {effectiveFolderId === 'all' && <span>· {w.folderName}</span>}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-3 shrink-0 ml-auto">
            <span className="font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
              ×{w.qty}
            </span>
            <span className="w-24 text-right font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
              {formatIdr(w.totalMarketIdr, true)}
            </span>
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
      ))}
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
            return (
              <tr
                key={row.item.id}
                className={`transition-colors ${
                  isChecked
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
                      className="h-11 w-8 rounded-xs shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-950 dark:text-white hover:text-sky-500 truncate max-w-[200px]">
                        {row.variant.nameEn}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{row.variant.cardNumber}</span>
                        <RarityBadge rarity={row.variant.rarity} size="xs" />
                        {effectiveFolderId === 'all' && (
                          <span>· {row.folderName}</span>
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
                    {formatIdr(row.unitMarketIdr)}
                  </div>
                  <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                    {row.prices.primarySource === 'US'
                      ? formatUsd(row.prices.usUsd)
                      : formatJpy(row.prices.jpJpy)}
                  </div>
                </td>

                <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-slate-950 dark:text-white whitespace-nowrap">
                  {formatIdr(row.totalMarketIdr)}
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
                    {formatIdr(row.pnlIdr, true)}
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

          {wRows.map((w) => (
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
                      {effectiveFolderId === 'all' && <span>· {w.folderName}</span>}
                    </div>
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
                {w.item.targetPriceIdr ? formatIdr(w.item.targetPriceIdr) : '—'}
              </td>

              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                {formatIdr(w.unitMarketIdr)}
              </td>

              <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                {formatIdr(w.totalMarketIdr)}
              </td>

              <td className="py-2.5 px-2 text-right whitespace-nowrap">
                <div className="inline-flex items-center gap-1.5">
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
          ))}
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
                return (
                  <div
                    key={row.item.id}
                    className={`group relative flex flex-col rounded-lg border p-1.5 sm:p-2 bg-white/80 dark:bg-slate-900/80 transition-colors ${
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
                        className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                      {!selectMode && (
                        <span className="absolute left-1.5 top-1.5 rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[10px] sm:text-xs font-bold text-white tabular-nums">
                          ×{row.item.quantity}
                        </span>
                      )}
                      <div className="pointer-events-none absolute right-1.5 top-1.5 flex flex-col items-end gap-1">
                        <EditionBadge edition={row.item.edition} size="xs" variant="solid" />
                        <RarityBadge rarity={row.variant.rarity} size="xs" variant="solid" />
                      </div>
                    </button>

                    <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900 dark:text-white">
                          {row.variant.nameEn}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatIdr(row.totalMarketIdr, true)}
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
                    <div className="pointer-events-none absolute right-1.5 top-1.5 flex flex-col items-end gap-1">
                      <EditionBadge edition={w.item.edition} size="xs" variant="solid" />
                      <RarityBadge rarity={w.variant.rarity} size="xs" variant="solid" />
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
              <button
                type="button"
                onClick={() => {
                  setSelectedFolderId('all');
                  setWishlistPickerOpen(false);
                  setQuickAddOpen(false);
                  setMobileFoldersOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors cursor-pointer ${
                  effectiveFolderId === 'all'
                    ? 'bg-sky-50 dark:bg-sky-500/10 text-slate-950 dark:text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FolderOpen
                    className={`h-4 w-4 shrink-0 ${
                      effectiveFolderId === 'all'
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">All Active Folders</div>
                    <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {allActiveSummary.copies} owned · excl. Sold
                    </div>
                  </div>
                </div>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                  {formatIdr(allActiveSummary.valueIdr, true)}
                </span>
              </button>

              {folders.map((folder) => {
                const stat = folderStats.get(folder.id) || {
                  ownedCopies: 0,
                  ownedValueIdr: 0,
                  wishlistCopies: 0,
                  wishlistValueIdr: 0,
                };
                const isSelected = effectiveFolderId === folder.id;
                const isUnfoldered = folder.id === DEFAULT_FOLDER_ID;
                const isSold = folder.id === SOLD_FOLDER_ID;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => {
                      setSelectedFolderId(folder.id);
                      setWishlistPickerOpen(false);
                      setQuickAddOpen(false);
                      setRenamingFolderId(null);
                      setMobileFoldersOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors cursor-pointer ${
                      isUnfoldered
                        ? isSelected
                          ? 'border-l-4 border-l-amber-500 bg-amber-100/80 dark:bg-amber-500/20 text-slate-950 dark:text-white'
                          : 'border-l-4 border-l-amber-500/80 bg-amber-50/70 dark:bg-amber-500/10 text-amber-950 dark:text-amber-100 hover:bg-amber-100/70 dark:hover:bg-amber-500/15'
                        : isSold
                          ? isSelected
                            ? 'border-l-4 border-l-emerald-500 bg-emerald-100/80 dark:bg-emerald-500/20 text-slate-950 dark:text-white'
                            : 'border-l-4 border-l-emerald-500/80 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-950 dark:text-emerald-100 hover:bg-emerald-100/70 dark:hover:bg-emerald-500/15'
                          : isSelected
                            ? 'bg-sky-50 dark:bg-sky-500/10 text-slate-950 dark:text-white'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {renderFolderIcon(folder, isSelected)}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-bold truncate">{folder.name}</span>
                          {isUnfoldered && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300 shrink-0">
                              Default
                            </span>
                          )}
                          {isSold && (
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300 shrink-0">
                              Sold
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          <span>
                            {stat.ownedCopies}
                            {isSold ? ' sold' : ''}
                          </span>
                          {stat.wishlistCopies > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-rose-500 dark:text-rose-400">
                                +{stat.wishlistCopies}w
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              isSold
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : folder.isPile
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-sky-600 dark:text-sky-400'
                            }
                          >
                            {folder.isPile ? 'Pile' : 'Deck'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                      {formatIdr(stat.ownedValueIdr, true)}
                    </span>
                  </button>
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
                : isSoldFolder
                  ? 'border-emerald-400/60 dark:border-emerald-500/40 border-l-4 border-l-emerald-500 bg-emerald-50/40 dark:bg-[#111827]'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]'
            }`}
          >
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
                    <form onSubmit={handleRenameSubmit} className="flex items-center gap-2">
                      <input
                        type="text"
                        autoFocus
                        maxLength={60}
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        className="rounded-lg border border-sky-500 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-sm font-semibold text-slate-950 dark:text-white focus:outline-none"
                      />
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
                          {folders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ({folderCopyCounts.get(f.id) ?? 0})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
                          {activeFolder ? activeFolder.name : 'All Active Folders'}
                        </h2>
                      )}
                      {activeFolder && !activeFolder.isDefault && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Rename folder"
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
                      : activeFolder
                      ? activeFolder.isPile
                        ? 'Pile of Cards — freeform stack with Grid, Binder, Compact, List, and Table views'
                        : 'Deck Mode — separated into collapsible Oshi, Holomem, Support, and Cheer sections'
                      : 'Combined active valuation across every collection folder (excludes Sold)'}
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
                                {formatIdr(p.primaryIdr, true)}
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
                        {formatIdr(quickQueueSummary.totalIdr)}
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
                  {isSoldFolder ? 'Sold Summary' : 'Valuation Summary'}
                </span>
                {summaryCollapsed && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {formatIdr(totals.marketIdr)} · {totals.copies} {isSoldFolder ? 'sold' : 'owned'}
                    {!isSoldFolder && totals.wishlistCopies > 0
                      ? ` · +${totals.wishlistCopies} wishlisted`
                      : ''}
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
                    {isSoldFolder ? 'Sold Market Reference (IDR)' : 'Owned Value (IDR)'}
                  </div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {formatIdr(totals.marketIdr)}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    JP {formatIdr(totals.jpValueIdr, true)} · EN {formatIdr(totals.enValueIdr, true)}
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isSoldFolder ? 'Market vs Cost Basis' : 'Unrealized P&L'}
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
                    {totals.pnlIdr > 0 ? '+' : ''}
                    {formatIdr(totals.pnlIdr)}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {totals.costIdr > 0
                      ? `${totals.pnlPct >= 0 ? '+' : ''}${totals.pnlPct.toFixed(1)}% vs ${formatIdr(totals.costIdr, true)}`
                      : 'Track cost in Table view'}
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isSoldFolder ? 'Sold Cards Count' : 'Deck / Folder Count'}
                  </div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {totals.copies.toLocaleString()} {isSoldFolder ? 'sold' : 'owned'}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {isSoldFolder
                      ? `${totals.unique} unique variant${totals.unique === 1 ? '' : 's'}`
                      : `+${totals.wishlistCopies} wishlisted · ${totals.copies + totals.wishlistCopies} total`}
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isSoldFolder ? 'Logged Cost Basis (IDR)' : 'Missing Cost to Complete'}
                  </div>
                  <div
                    className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
                      isSoldFolder
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isSoldFolder
                      ? formatIdr(totals.costIdr)
                      : totals.wishlistCopies > 0
                      ? formatIdr(totals.wishlistCostIdr)
                      : 'Rp 0'}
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
                {isSoldFolder
                  ? 'No cards marked as Sold yet'
                  : activeFolder
                  ? `“${activeFolder.name}” has no cards yet`
                  : 'Your Hololive OCG portfolio is empty'}
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                {isSoldFolder
                  ? 'Use the Move or Sold button on any card in your portfolio to archive sold copies here.'
                  : 'Add cards from Market Catalog, import a deck list, or move cards here from another folder.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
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
                        onClick={() => setEditionFilter(ed)}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          editionFilter === ed
                            ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {ed === 'all' ? 'All' : ed}
                      </button>
                    ))}
                  </div>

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
                              Move to: {f.name}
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
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 px-3 py-1.5 font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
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
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {isSoldFolder ? 'Sold Cards Stack' : 'Pile of Cards Stack'}
                              </div>
                              <div className="font-mono text-lg font-bold tabular-nums text-slate-950 dark:text-white">
                                {totals.copies} {isSoldFolder ? 'sold' : 'owned'} ·{' '}
                                {formatIdr(totals.marketIdr)}
                              </div>
                              <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                JP {formatJpy(totals.totalJpy)} · US {formatUsd(totals.totalUsd)}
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
                    {/* Deck Completeness Readiness Bar */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-900/50 p-4 font-mono text-xs">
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
                                {formatIdr(secOwnedIdr, true)}
                                {secWishIdr > 0 && (
                                  <span className="ml-1.5 text-rose-500 dark:text-rose-400">
                                    (+{formatIdr(secWishIdr, true)} missing)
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
                          {isSoldFolder ? 'Sold Value by Set (IDR)' : 'Owned Value by Set (IDR)'}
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
                                  formatIdr(v, true).replace('Rp ', '')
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
                                formatter={(v: unknown) => [formatIdr(Number(v)), 'Market Value']}
                              />
                              <Bar dataKey="valueIdr" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div className="p-5">
                        <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                          {isSoldFolder
                            ? 'Sold Value by Rarity (IDR)'
                            : 'Owned Value by Rarity (IDR)'}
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
                                  formatIdr(v, true).replace('Rp ', '')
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
                                formatter={(v: unknown) => [formatIdr(Number(v)), 'Rarity Value']}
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
    </div>
  );
}
