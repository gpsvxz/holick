import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  ClipboardCopy,
  ExternalLink,
  Heart,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BUNDLED_HOLOARCHIVE_DATA,
  HOLOARCHIVE_COLOR_META,
  HOLOARCHIVE_COLOR_ORDER,
  formatRecipeDeckListText,
  getHoloArchiveDocUrl,
  pickBestRecipeVariant,
  type HoloArchiveColor,
  type HoloArchiveDataset,
  type HoloArchiveLegacyDataset,
  type HoloArchiveLegacyRecipe,
  type HoloArchiveRecipe,
} from '../data/holoArchive';
import { useCurrency } from '../context/CurrencyContext';
import {
  DEFAULT_FOLDER_ID,
  type CardCondition,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type PortfolioFolder,
  type PortfolioItem,
} from '../types';
import { formatFolderPath } from '../utils/folderTree';
import { getApiUrl, isStaticHost } from '../utils/marketFallback';
import {
  computeVariantPrices,
  formatIdrInCurrency,
  formatIdrWithPrefs,
  formatRelativeDate,
} from '../utils/pricing';
import { EditionBadge, RarityBadge, isVariantAvailableInEdition } from './CardBadges';
import { CardImage } from './CardImage';

const CACHE_KEY = 'holick_holoarchive_cache_v1';

interface HoloArchiveDecksViewProps {
  variants: CardVariant[];
  portfolio: PortfolioItem[];
  folders: PortfolioFolder[];
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  onSelectCard: (variant: CardVariant) => void;
  onImportToPortfolio: (
    entries: Array<{
      variantId: string;
      edition: CardEdition;
      condition?: CardCondition;
      quantity: number;
      buyPriceIdr: number;
      folderId?: string;
      binder?: string;
      isPileFolder?: boolean;
    }>
  ) => void;
  onImportAsWishlist: (
    entries: Array<{
      variantId: string;
      edition: CardEdition;
      quantity: number;
    }>,
    folderId: string | null,
    newFolderName: string
  ) => void;
  onShowToast?: (message: string) => void;
}

type SortMode = 'default' | 'owned-desc' | 'price-asc' | 'price-desc' | 'name-asc';

interface ResolvedCardRow {
  section: 'oshi' | 'main' | 'cheer';
  cardNumber: string;
  quantity: number;
  rarity?: string;
  variant: CardVariant | null;
  availableInEdition: boolean;
  ownedQty: number;
  missingQty: number;
  unitIdr: number;
  totalIdr: number;
}

interface EnrichedRecipe {
  recipe: HoloArchiveRecipe;
  edition: CardEdition;
  oshiVariant: CardVariant | null;
  rows: ResolvedCardRow[];
  totalCards: number;
  ownedCards: number;
  missingCards: number;
  totalIdr: number;
  missingIdr: number;
  ownedPct: number;
  searchText: string;
}

function loadCachedDataset(): HoloArchiveDataset {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as HoloArchiveDataset;
        if (
          parsed &&
          Array.isArray(parsed.recipes) &&
          parsed.recipes.length > 0 &&
          parsed.docs
        ) {
          return parsed;
        }
      }
    } catch {
      // Ignore corrupt cache
    }
  }
  return BUNDLED_HOLOARCHIVE_DATA;
}

function ratingColorClass(value: string | undefined): string {
  const v = (value || '').toLowerCase();
  if (!v) return 'text-slate-400 dark:text-slate-500';
  if (v.includes('high') && !v.includes('medium')) {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  if (v.includes('medium-high') || v.includes('med-high')) {
    return 'text-sky-700 dark:text-sky-400';
  }
  if (v.includes('low-medium') || v.includes('low-med')) {
    return 'text-amber-700 dark:text-amber-400';
  }
  if (v.includes('low')) {
    return 'text-rose-700 dark:text-rose-400';
  }
  return 'text-slate-700 dark:text-slate-200';
}

function difficultyColorClass(value: string | undefined): string {
  const v = (value || '').toLowerCase();
  if (!v) return 'text-slate-400 dark:text-slate-500';
  if (v.includes('hard') || (v.includes('high') && !v.includes('medium'))) {
    return 'text-rose-700 dark:text-rose-400';
  }
  if (v.includes('low') && !v.includes('medium')) {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  return 'text-amber-700 dark:text-amber-400';
}

function formatShortCardList(rows: ResolvedCardRow[], titleComment: string): string {
  const bySec: Record<'oshi' | 'main' | 'cheer', string[]> = {
    oshi: [],
    main: [],
    cheer: [],
  };
  for (const r of rows) {
    if (r.quantity <= 0) continue;
    bySec[r.section].push(
      r.rarity ? `${r.quantity} ${r.cardNumber} ${r.rarity}` : `${r.quantity} ${r.cardNumber}`
    );
  }
  const lines = [`# ${titleComment}`];
  if (bySec.oshi.length > 0) lines.push('# Oshi', ...bySec.oshi);
  if (bySec.main.length > 0) lines.push('# Main Deck', ...bySec.main);
  if (bySec.cheer.length > 0) lines.push('# Cheer Deck', ...bySec.cheer);
  return lines.join('\n');
}

export function HoloArchiveDecksView({
  variants,
  portfolio,
  folders,
  rates,
  preferredLang,
  onSelectCard,
  onImportToPortfolio,
  onImportAsWishlist,
  onShowToast,
}: HoloArchiveDecksViewProps) {
  const { prefs: currencyPrefs, actionEdition } = useCurrency();
  const [dataset, setDataset] = useState<HoloArchiveDataset>(() => loadCachedDataset());
  const [updating, setUpdating] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<{
    kind: 'ok' | 'error';
    message: string;
  } | null>(null);

  const [sourceMode, setSourceMode] = useState<'decklog' | 'older'>('decklog');
  const [legacyData, setLegacyData] = useState<HoloArchiveLegacyDataset | null>(null);
  const [legacyLoading, setLegacyLoading] = useState(false);
  const [legacyError, setLegacyError] = useState<string | null>(null);
  const [legacyVisibleCount, setLegacyVisibleCount] = useState(24);
  const [selectedLegacy, setSelectedLegacy] = useState<HoloArchiveLegacyRecipe | null>(null);
  const [legacyZoom, setLegacyZoom] = useState(1);

  const [colorFilter, setColorFilter] = useState<'all' | HoloArchiveColor>('all');
  const [setFilter, setSetFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null);

  // Modal state
  const [modalEdition, setModalEdition] = useState<CardEdition>('JP');
  const [modalTargetFolderId, setModalTargetFolderId] = useState<string>('__new__');
  const [modalFolderName, setModalFolderName] = useState('');
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [modalCopiedMode, setModalCopiedMode] = useState<'all' | 'missing' | null>(null);

  const activeEditionForCalc: CardEdition =
    actionEdition === 'mix' ? (preferredLang === 'en' ? 'EN' : 'JP') : actionEdition;

  const variantsByNumber = useMemo(() => {
    const map = new Map<string, CardVariant[]>();
    for (const v of variants) {
      const key = v.cardNumber.toUpperCase();
      const arr = map.get(key) || [];
      arr.push(v);
      map.set(key, arr);
    }
    return map;
  }, [variants]);

  // Count owned copies per card number (excluding Sold / Proxy / Staples folders)
  const ownedCopiesByCardNumber = useMemo(() => {
    const excludedFolders = new Set<string>(['__sold__', '__staples__']);
    for (const f of folders) {
      if (f.excludeFromValuation) excludedFolders.add(f.id);
    }
    const map = new Map<string, number>();
    const variantById = new Map<string, CardVariant>();
    for (const v of variants) variantById.set(v.id, v);
    for (const item of portfolio) {
      if (excludedFolders.has(item.folderId)) continue;
      if (actionEdition !== 'mix' && item.edition !== actionEdition) continue;
      const v = variantById.get(item.variantId);
      if (!v) continue;
      const key = v.cardNumber.toUpperCase();
      map.set(key, (map.get(key) || 0) + Math.max(0, item.quantity || 0));
    }
    return map;
  }, [portfolio, folders, variants, actionEdition]);

  const enrichRecipe = (recipe: HoloArchiveRecipe, editionOverride?: CardEdition): EnrichedRecipe => {
    const targetEd: CardEdition = editionOverride || (actionEdition === 'mix' ? recipe.edition : actionEdition);
    const remainingOwned = new Map(ownedCopiesByCardNumber);
    const rows: ResolvedCardRow[] = [];

    const pushSection = (
      section: 'oshi' | 'main' | 'cheer',
      entries: HoloArchiveRecipe['oshi']
    ) => {
      for (const entry of entries) {
        const cn = entry.cardNumber.toUpperCase();
        const candidates = variantsByNumber.get(cn) || [];
        const variant = pickBestRecipeVariant(candidates, entry.rarity, targetEd);
        const avail = variant ? isVariantAvailableInEdition(variant, targetEd) : false;
        const p = variant ? computeVariantPrices(variant, rates, targetEd) : null;
        const unitIdr = p?.primaryIdr ?? 0;

        const pool = remainingOwned.get(cn) ?? 0;
        const ownedQty = Math.min(entry.quantity, pool);
        remainingOwned.set(cn, Math.max(0, pool - ownedQty));
        const missingQty = Math.max(0, entry.quantity - ownedQty);

        rows.push({
          section,
          cardNumber: entry.cardNumber,
          quantity: entry.quantity,
          rarity: entry.rarity,
          variant,
          availableInEdition: avail,
          ownedQty,
          missingQty,
          unitIdr,
          totalIdr: unitIdr * entry.quantity,
        });
      }
    };

    pushSection('oshi', recipe.oshi);
    pushSection('main', recipe.mainDeck);
    pushSection('cheer', recipe.cheerDeck);

    const oshiVariant = rows.find((r) => r.section === 'oshi' && r.variant)?.variant || null;
    const totalCards = rows.reduce((s, r) => s + r.quantity, 0);
    const ownedCards = rows.reduce((s, r) => s + r.ownedQty, 0);
    const missingCards = Math.max(0, totalCards - ownedCards);
    const totalIdr = rows.reduce((s, r) => s + r.totalIdr, 0);
    const missingIdr = rows.reduce((s, r) => s + r.unitIdr * r.missingQty, 0);
    const ownedPct = totalCards > 0 ? Math.round((ownedCards / totalCards) * 100) : 0;

    const searchText = [
      recipe.deck,
      recipe.variant,
      recipe.deckNote || '',
      recipe.set,
      recipe.code,
      recipe.color,
      recipe.summary,
      oshiVariant?.nameEn || '',
      oshiVariant?.nameJp || '',
      ...rows.map((r) => `${r.cardNumber} ${r.variant?.nameEn || ''}`),
    ]
      .join(' ')
      .toLowerCase();

    return {
      recipe,
      edition: targetEd,
      oshiVariant,
      rows,
      totalCards,
      ownedCards,
      missingCards,
      totalIdr,
      missingIdr,
      ownedPct,
      searchText,
    };
  };

  const enrichedRecipes = useMemo(
    () => dataset.recipes.map((r) => enrichRecipe(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataset.recipes, variantsByNumber, ownedCopiesByCardNumber, rates, actionEdition]
  );

  const colorCounts = useMemo(() => {
    const counts: Record<HoloArchiveColor, number> = {
      white: 0,
      green: 0,
      red: 0,
      blue: 0,
      purple: 0,
      yellow: 0,
    };
    for (const r of dataset.recipes) {
      counts[r.color] = (counts[r.color] || 0) + 1;
    }
    return counts;
  }, [dataset.recipes]);

  const availableSets = useMemo(() => {
    const set = new Set<string>();
    for (const r of dataset.recipes) {
      if (r.set) set.add(r.set);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [dataset.recipes]);

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enrichedRecipes.filter((er) => {
      if (colorFilter !== 'all' && er.recipe.color !== colorFilter) return false;
      if (setFilter !== 'all' && er.recipe.set !== setFilter) return false;
      if (q && !er.searchText.includes(q)) return false;
      return true;
    });

    if (sortMode === 'owned-desc') {
      list.sort((a, b) => b.ownedPct - a.ownedPct || a.missingIdr - b.missingIdr);
    } else if (sortMode === 'price-asc') {
      list.sort((a, b) => a.totalIdr - b.totalIdr);
    } else if (sortMode === 'price-desc') {
      list.sort((a, b) => b.totalIdr - a.totalIdr);
    } else if (sortMode === 'name-asc') {
      list.sort((a, b) => a.recipe.deck.localeCompare(b.recipe.deck));
    }
    return list;
  }, [enrichedRecipes, colorFilter, setFilter, search, sortMode]);

  const selectedRecipeRaw = useMemo(
    () => dataset.recipes.find((r) => r.id === selectedRecipeId) || null,
    [dataset.recipes, selectedRecipeId]
  );

  const selectedEnriched = useMemo(
    () => (selectedRecipeRaw ? enrichRecipe(selectedRecipeRaw, modalEdition) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedRecipeRaw, modalEdition, variantsByNumber, ownedCopiesByCardNumber, rates]
  );

  // Initialize modal state whenever a recipe is opened
  useEffect(() => {
    if (!selectedRecipeRaw) return;
    const initEd: CardEdition =
      actionEdition === 'mix' ? selectedRecipeRaw.edition : actionEdition;
    setModalEdition(initEd);
    setModalTargetFolderId('__new__');
    const folderLabel = [selectedRecipeRaw.deck, selectedRecipeRaw.set]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 60);
    setModalFolderName(folderLabel || `HoloArchive ${selectedRecipeRaw.code}`);
    setModalCopiedMode(null);

    const enriched = enrichRecipe(selectedRecipeRaw, initEd);
    const ownedKeys = new Set<string>();
    enriched.rows.forEach((row, idx) => {
      if (row.ownedQty >= row.quantity) {
        ownedKeys.add(`${row.section}_${row.cardNumber}_${idx}`);
      }
    });
    setCheckedKeys(ownedKeys);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRecipeRaw?.id]);

  const loadOlderRecipes = async (forceRefresh = false) => {
    const staticMode = isStaticHost() && !import.meta.env.VITE_API_BASE_URL;
    if (staticMode) {
      setLegacyError(
        'Older GDoc decklist images require the Holick backend server to bypass Google Docs cross-origin restrictions.'
      );
      return;
    }
    setLegacyLoading(true);
    setLegacyError(null);
    try {
      const resp = await fetch(
        getApiUrl(`/api/holoarchive/older${forceRefresh ? '?refresh=1' : ''}`)
      );
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : null;
      if (!resp.ok || !data || !Array.isArray(data.recipes)) {
        setLegacyError(data?.error || 'Could not load older HoloArchive decklist images.');
        return;
      }
      setLegacyData(data as HoloArchiveLegacyDataset);
      setLegacyVisibleCount(24);
      if (forceRefresh) {
        const msg = `Synced ${data.recipes.length} older decklist recipes from all 6 Google Docs.`;
        setUpdateStatus({ kind: 'ok', message: msg });
        onShowToast?.(msg);
      }
    } catch {
      setLegacyError('Network error while loading older decklist images from Google Docs.');
    } finally {
      setLegacyLoading(false);
    }
  };

  useEffect(() => {
    if (sourceMode === 'older' && !legacyData && !legacyLoading && !legacyError) {
      void loadOlderRecipes(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceMode]);

  useEffect(() => {
    setLegacyVisibleCount(24);
  }, [colorFilter, setFilter, search, sourceMode]);

  const legacyColorCounts = useMemo(() => {
    const counts: Record<HoloArchiveColor, number> = {
      white: 0,
      green: 0,
      red: 0,
      blue: 0,
      purple: 0,
      yellow: 0,
    };
    for (const r of legacyData?.recipes || []) {
      counts[r.color] = (counts[r.color] || 0) + 1;
    }
    return counts;
  }, [legacyData]);

  const legacyAvailableSets = useMemo(() => {
    const s = new Set<string>();
    for (const r of legacyData?.recipes || []) {
      if (r.set) s.add(r.set);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [legacyData]);

  const filteredLegacy = useMemo(() => {
    const list = legacyData?.recipes || [];
    const q = search.trim().toLowerCase();
    const out = list.filter((r) => {
      if (colorFilter !== 'all' && r.color !== colorFilter) return false;
      if (setFilter !== 'all' && r.set !== setFilter) return false;
      if (q) {
        const hay = `${r.deck} ${r.deckNote || ''} ${r.set} ${r.color} ${r.summary} ${r.deckLogCode || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortMode === 'name-asc') {
      out.sort((a, b) => a.deck.localeCompare(b.deck) || a.set.localeCompare(b.set));
    }
    return out;
  }, [legacyData, colorFilter, setFilter, search, sortMode]);

  const getProxyImgUrl = (rawUrl: string, compact: boolean) =>
    getApiUrl(
      `/api/holoarchive-image?${compact ? 'compact=1&' : ''}url=${encodeURIComponent(rawUrl)}`
    );

  const handleUpdateFromDocs = async () => {
    const staticMode = isStaticHost() && !import.meta.env.VITE_API_BASE_URL;
    if (staticMode) {
      setUpdateStatus({
        kind: 'error',
        message:
          'Live Google Docs syncing requires the Holick backend server. Currently showing the bundled HoloArchive snapshot.',
      });
      return;
    }

    if (sourceMode === 'older') {
      setUpdating(true);
      try {
        await loadOlderRecipes(true);
      } finally {
        setUpdating(false);
      }
      return;
    }

    setUpdating(true);
    setUpdateStatus(null);
    try {
      const resp = await fetch(getApiUrl('/api/holoarchive?refresh=1'));
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : null;
      if (!resp.ok || !data || !Array.isArray(data.recipes) || data.recipes.length === 0) {
        setUpdateStatus({
          kind: 'error',
          message:
            data?.error || 'Could not update HoloArchive docs right now. Kept existing recipes.',
        });
        return;
      }

      const prevCount = dataset.recipes.length;
      const nextDataset = data as HoloArchiveDataset;
      setDataset(nextDataset);
      try {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(nextDataset));
      } catch {
        // Ignore storage quota issues
      }
      const diff = nextDataset.recipes.length - prevCount;
      const failedCount = nextDataset.failedCodes?.length ?? 0;
      const msg =
        diff > 0
          ? `Synced ${nextDataset.recipes.length} recipes (+${diff} new from HoloArchive docs)!`
          : `Synced ${nextDataset.recipes.length} recipes from all 6 HoloArchive Google Docs${
              failedCount > 0 ? ` (${failedCount} unavailable)` : ''
            }.`;
      setUpdateStatus({ kind: 'ok', message: msg });
      onShowToast?.(msg);
    } catch {
      setUpdateStatus({
        kind: 'error',
        message: 'Network error while updating from HoloArchive docs. Please try again shortly.',
      });
    } finally {
      setUpdating(false);
    }
  };

  const handleCopyText = async (text: string, id: string, toastMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onShowToast?.(toastMsg);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1800);
    } catch {
      onShowToast?.('Could not access clipboard. Open View / Checklist to copy manually.');
    }
  };

  const handleQuickWishlist = (er: EnrichedRecipe) => {
    const entries = er.rows
      .filter((r): r is ResolvedCardRow & { variant: CardVariant } => Boolean(r.variant))
      .map((r) => {
        const useEd: CardEdition = r.availableInEdition
          ? er.edition
          : er.edition === 'JP'
          ? 'EN'
          : 'JP';
        return {
          variantId: r.variant.id,
          edition: useEd,
          quantity: r.quantity,
        };
      });
    if (entries.length === 0) return;
    const folderLabel = [er.recipe.deck, er.recipe.set].filter(Boolean).join(' · ').slice(0, 60);
    onImportAsWishlist(entries, null, folderLabel);
  };

  const handleModalWishlistRows = (rowsToAdd: ResolvedCardRow[], missingOnly: boolean) => {
    if (!selectedEnriched) return;
    const entries = rowsToAdd
      .filter((r): r is ResolvedCardRow & { variant: CardVariant } => Boolean(r.variant))
      .map((r) => {
        const qty = missingOnly ? r.missingQty : r.quantity;
        const useEd: CardEdition = r.availableInEdition
          ? modalEdition
          : modalEdition === 'JP'
          ? 'EN'
          : 'JP';
        return { variantId: r.variant.id, edition: useEd, quantity: qty };
      })
      .filter((e) => e.quantity > 0);
    if (entries.length === 0) {
      onShowToast?.(
        missingOnly
          ? 'You already own every card in this deck recipe!'
          : 'No matching cards available to add.'
      );
      return;
    }
    const isNew = modalTargetFolderId === '__new__';
    onImportAsWishlist(
      entries,
      isNew ? null : modalTargetFolderId || DEFAULT_FOLDER_ID,
      modalFolderName.trim() || selectedEnriched.recipe.deck
    );
    setSelectedRecipeId(null);
  };

  const handleModalAddOwnedChecked = () => {
    if (!selectedEnriched) return;
    const isNew = modalTargetFolderId === '__new__';
    const entries = selectedEnriched.rows
      .map((r, idx) => ({ r, key: `${r.section}_${r.cardNumber}_${idx}` }))
      .filter(
        (x): x is { r: ResolvedCardRow & { variant: CardVariant }; key: string } =>
          checkedKeys.has(x.key) && Boolean(x.r.variant)
      )
      .map(({ r }) => {
        const useEd: CardEdition = r.availableInEdition
          ? modalEdition
          : modalEdition === 'JP'
          ? 'EN'
          : 'JP';
        const p = computeVariantPrices(r.variant, rates, useEd);
        return {
          variantId: r.variant.id,
          edition: useEd,
          quantity: r.quantity,
          buyPriceIdr: p.primaryIdr ?? 0,
          folderId: isNew ? undefined : modalTargetFolderId || DEFAULT_FOLDER_ID,
          binder: isNew ? modalFolderName.trim() || selectedEnriched.recipe.deck : undefined,
          isPileFolder: false,
        };
      });
    if (entries.length === 0) {
      onShowToast?.('Check at least one card first to add it as Owned.');
      return;
    }
    onImportToPortfolio(entries);
    setSelectedRecipeId(null);
  };

  const handleModalCopy = async (mode: 'all' | 'missing') => {
    if (!selectedEnriched) return;
    const rows =
      mode === 'missing'
        ? selectedEnriched.rows
            .filter((r) => r.missingQty > 0)
            .map((r) => ({ ...r, quantity: r.missingQty }))
        : selectedEnriched.rows;
    if (rows.length === 0) {
      onShowToast?.('No missing cards to copy — deck complete!');
      return;
    }
    const label = `${selectedEnriched.recipe.deck}${
      selectedEnriched.recipe.set ? ` — ${selectedEnriched.recipe.set}` : ''
    }${mode === 'missing' ? ' (Missing)' : ''} (${selectedEnriched.recipe.code})`;
    const text = formatShortCardList(rows, label);
    try {
      await navigator.clipboard.writeText(text);
      setModalCopiedMode(mode);
      onShowToast?.(
        mode === 'missing'
          ? 'Copied missing cards list — paste into Portfolio Deck Importer'
          : 'Copied full deck recipe — paste into Portfolio Deck Importer'
      );
      window.setTimeout(() => setModalCopiedMode(null), 1800);
    } catch {
      onShowToast?.('Could not access clipboard.');
    }
  };

  const toggleCheckedKey = (key: string) => {
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const modalCheckedCount = useMemo(() => {
    if (!selectedEnriched) return 0;
    let total = 0;
    selectedEnriched.rows.forEach((r, idx) => {
      if (checkedKeys.has(`${r.section}_${r.cardNumber}_${idx}`)) {
        total += r.quantity;
      }
    });
    return total;
  }, [selectedEnriched, checkedKeys]);

  const modalUncheckedRows = useMemo(() => {
    if (!selectedEnriched) return [];
    return selectedEnriched.rows.filter(
      (r, idx) => !checkedKeys.has(`${r.section}_${r.cardNumber}_${idx}`)
    );
  }, [selectedEnriched, checkedKeys]);

  return (
    <div className="space-y-6">
      {/* Top Info & Live Update Banner */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="h-4 w-4 text-purple-500 shrink-0" />
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                HoloArchive Deck Recipes
              </h2>
              <span className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-purple-700 dark:text-purple-300 tabular-nums">
                {dataset.recipes.length} decks
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
              Curated community deck templates compiled from{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                HoloArchive by Chocolat
              </span>{' '}
              across all 6 colors, linked directly to Bushiroad Deck Log. Copy any list into the
              Deck Importer, send it to your Wishlist, or use the interactive Checklist to mark what
              you already own.
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
            <button
              type="button"
              disabled={updating}
              onClick={() => void handleUpdateFromDocs()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-55 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {updating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Syncing 6 Docs...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Update Data</span>
                </>
              )}
            </button>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Updated {formatRelativeDate(dataset.updatedAt)}
            </span>
          </div>
        </div>

        {/* Source Google Docs Quick Links */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
            Source Docs:
          </span>
          {HOLOARCHIVE_COLOR_ORDER.map((c) => {
            const docId = dataset.docs[c];
            if (!docId) return null;
            const meta = HOLOARCHIVE_COLOR_META[c];
            return (
              <a
                key={c}
                href={getHoloArchiveDocUrl(docId)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/70 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-purple-400 hover:text-purple-600 dark:hover:text-purple-400 transition-colors"
              >
                <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                <span>{meta.label}</span>
                <ExternalLink className="h-2.5 w-2.5 opacity-60" />
              </a>
            );
          })}
        </div>

        {updateStatus && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs ${
              updateStatus.kind === 'ok'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
            }`}
          >
            {updateStatus.message}
          </div>
        )}
      </section>

      {/* Filters & Sort */}
      <section className="space-y-3">
        {/* Source Mode Switcher: Interactive DeckLog vs Older Sets (GDoc Screenshots) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-1">
          <div
            role="tablist"
            aria-label="Deck recipe source"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'decklog'}
              onClick={() => {
                setSourceMode('decklog');
                setSetFilter('all');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                sourceMode === 'decklog'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>DeckLog Recipes</span>
              <span className="font-mono text-[10px] opacity-80 tabular-nums">
                {dataset.recipes.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'older'}
              onClick={() => {
                setSourceMode('older');
                setSetFilter('all');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                sourceMode === 'older'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Older Sets (GDoc)</span>
              {legacyData && (
                <span className="font-mono text-[10px] opacity-80 tabular-nums">
                  {legacyData.recipes.length}
                </span>
              )}
            </button>
          </div>
          {sourceMode === 'decklog' ? (
            <button
              type="button"
              onClick={() => {
                setSourceMode('older');
                setSetFilter('all');
              }}
              className="text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
            >
              Looking for Set 1–8 older decklists? View GDoc archive →
            </button>
          ) : (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Historical decklist images pulled directly from all 6 Google Docs (click any image to zoom)
            </span>
          )}
        </div>

        {/* Color Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setColorFilter('all')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              colorFilter === 'all'
                ? 'border-purple-500 bg-purple-600 text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <span>All Colors</span>
            <span className="font-mono text-[10px] opacity-80 tabular-nums">
              {sourceMode === 'older' ? legacyData?.recipes.length ?? '…' : dataset.recipes.length}
            </span>
          </button>
          {HOLOARCHIVE_COLOR_ORDER.map((c) => {
            const meta = HOLOARCHIVE_COLOR_META[c];
            const active = colorFilter === c;
            const cnt = sourceMode === 'older' ? legacyColorCounts[c] : colorCounts[c];
            return (
              <button
                key={c}
                type="button"
                onClick={() => setColorFilter(c)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-slate-900 dark:border-white bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className={`h-2.5 w-2.5 rounded-full ${meta.dotClass}`} />
                <span>{meta.label}</span>
                <span className="font-mono text-[10px] opacity-75 tabular-nums">
                  {sourceMode === 'older' && !legacyData ? '…' : cnt}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search, Set & Sort */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                sourceMode === 'older'
                  ? 'Search older deck name (e.g. Calli, Shion, Takamori, Set 2)...'
                  : 'Search deck, Oshi, card code (e.g. hBP08-015), or playstyle...'
              }
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] pl-9 pr-8 py-2 text-xs text-slate-950 dark:text-white placeholder:text-slate-400 focus:border-purple-500 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear deck search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by set"
            value={setFilter}
            onChange={(e) => setSetFilter(e.target.value)}
            className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-purple-500 focus:outline-none"
          >
            <option value="all">
              All Sets ({sourceMode === 'older' ? legacyAvailableSets.length : availableSets.length})
            </option>
            {(sourceMode === 'older' ? legacyAvailableSets : availableSets).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort deck recipes"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-purple-500 focus:outline-none"
          >
            <option value="default">Sort: Archive Order</option>
            {sourceMode === 'decklog' && (
              <>
                <option value="owned-desc">Sort: Most Owned %</option>
                <option value="price-asc">Sort: Price Low → High</option>
                <option value="price-desc">Sort: Price High → Low</option>
              </>
            )}
            <option value="name-asc">Sort: Deck Name A–Z</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          {sourceMode === 'older' ? (
            <span className="font-mono tabular-nums">
              {legacyData
                ? `Showing ${Math.min(legacyVisibleCount, filteredLegacy.length)} of ${filteredLegacy.length} older decklist images`
                : 'Loading older deck recipes from Google Docs...'}
            </span>
          ) : (
            <span className="font-mono tabular-nums">
              Showing {filteredRecipes.length} of {dataset.recipes.length} recipes
              {actionEdition !== 'mix' ? ` · Locked to ${actionEdition} edition` : ''}
            </span>
          )}
          {sourceMode === 'decklog' && (
            <span>
              Edition pricing follows your header selector (default:{' '}
              <strong className="text-slate-700 dark:text-slate-300">{activeEditionForCalc}</strong>)
            </span>
          )}
        </div>
      </section>

      {/* Older Sets (GDoc Screenshots) Grid */}
      {sourceMode === 'older' ? (
        legacyLoading ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-12 text-center space-y-3">
            <Loader2 className="h-6 w-6 animate-spin text-amber-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Scanning all 6 HoloArchive Google Docs for older deck recipes...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              First sync takes a few seconds, then it is cached for instant browsing.
            </p>
          </div>
        ) : legacyError ? (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              {legacyError}
            </p>
            <button
              type="button"
              onClick={() => void loadOlderRecipes(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : filteredLegacy.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              No older deck recipes match your filters
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Try clearing your search or choosing All Colors / All Sets.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredLegacy.slice(0, legacyVisibleCount).map((lr) => {
                const colorMeta = HOLOARCHIVE_COLOR_META[lr.color];
                return (
                  <article
                    key={lr.id}
                    className={`rounded-xl border border-slate-200 dark:border-slate-800 border-t-4 ${colorMeta.borderClass.replace('border-l-', 'border-t-')} bg-white dark:bg-[#111827] overflow-hidden flex flex-col`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLegacy(lr);
                        setLegacyZoom(1);
                      }}
                      className="relative group block w-full bg-slate-100 dark:bg-slate-900 aspect-[4/4] overflow-hidden cursor-pointer focus:outline-none"
                      aria-label={`View ${lr.deck} ${lr.set} decklist image`}
                    >
                      <img
                        src={getProxyImgUrl(lr.imageUrl, true)}
                        alt={`${lr.deck} (${lr.set}) decklist`}
                        loading="lazy"
                        className="h-full w-full object-contain group-hover:scale-[1.03] transition-transform duration-200"
                      />
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] font-semibold text-white opacity-90 group-hover:opacity-100">
                        <ZoomIn className="h-3 w-3" />
                        <span>Zoom</span>
                      </span>
                    </button>

                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${colorMeta.badgeClass}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${colorMeta.dotClass}`} />
                            {colorMeta.label}
                          </span>
                          <span className="rounded border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 dark:text-slate-300">
                            {lr.set}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                            <ImageIcon className="h-2.5 w-2.5" />
                            GDoc
                          </span>
                        </div>
                        <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white leading-snug">
                          {lr.deck}
                        </h3>
                        {lr.deckNote && (
                          <p className="text-[11px] font-medium text-purple-600 dark:text-purple-400">
                            {lr.deckNote}
                          </p>
                        )}
                        {lr.summary && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                            {lr.summary}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                        {(lr.stats.early ||
                          lr.stats.late ||
                          lr.stats.difficulty ||
                          lr.stats.consistency) && (
                          <div className="grid grid-cols-2 gap-1 text-[10px]">
                            <div>
                              <span className="text-slate-400">Early: </span>
                              <span className={`font-semibold ${ratingColorClass(lr.stats.early)}`}>
                                {lr.stats.early || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400">Late: </span>
                              <span className={`font-semibold ${ratingColorClass(lr.stats.late)}`}>
                                {lr.stats.late || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400">Diff: </span>
                              <span className={`font-semibold ${difficultyColorClass(lr.stats.difficulty)}`}>
                                {lr.stats.difficulty || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400">Consist: </span>
                              <span className={`font-semibold ${ratingColorClass(lr.stats.consistency)}`}>
                                {lr.stats.consistency || '—'}
                              </span>
                            </div>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <a
                            href={lr.docUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-400 hover:text-purple-600 dark:hover:text-purple-400"
                          >
                            <span>Source Doc</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          {lr.deckLogCode && (
                            <button
                              type="button"
                              onClick={() => {
                                const match = dataset.recipes.find(
                                  (r) => r.code.toUpperCase() === lr.deckLogCode!.toUpperCase()
                                );
                                if (match) {
                                  setSelectedRecipeId(match.id);
                                } else if (lr.deckLogUrl) {
                                  window.open(lr.deckLogUrl, '_blank', 'noopener,noreferrer');
                                }
                              }}
                              className="inline-flex items-center gap-1 font-mono font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              <span>Interactive {lr.deckLogCode}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {filteredLegacy.length > legacyVisibleCount && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setLegacyVisibleCount((c) => c + 24)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 px-5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <span>
                    Show More ({filteredLegacy.length - legacyVisibleCount} remaining)
                  </span>
                </button>
              </div>
            )}
          </div>
        )
      ) : filteredRecipes.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No deck recipes match your filters
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Try clearing the search query or switching back to All Colors / All Sets.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredRecipes.map((er) => {
            const { recipe, oshiVariant } = er;
            const colorMeta = HOLOARCHIVE_COLOR_META[recipe.color];
            const fmtPrice = formatIdrWithPrefs(er.totalIdr, currencyPrefs, rates, { compact: true });
            const isCopied = copiedId === recipe.id;

            return (
              <article
                key={recipe.id}
                className={`rounded-xl border border-slate-200 dark:border-slate-800 border-l-4 ${colorMeta.borderClass} bg-white dark:bg-[#111827] p-4 flex flex-col justify-between gap-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors`}
              >
                <div className="flex gap-3.5">
                  {/* Oshi Artwork */}
                  <button
                    type="button"
                    onClick={() => setSelectedRecipeId(recipe.id)}
                    className="shrink-0 group cursor-pointer focus:outline-none"
                    aria-label={`Open ${recipe.deck} recipe`}
                  >
                    {oshiVariant ? (
                      <CardImage
                        variant={oshiVariant}
                        preferredLang={er.edition === 'EN' ? 'en' : 'jp'}
                        compact
                        className="h-28 w-20 rounded-md border border-slate-200 dark:border-slate-700 shadow-xs group-hover:ring-2 group-hover:ring-purple-500 transition"
                      />
                    ) : (
                      <div className="h-28 w-20 rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 flex items-center justify-center text-[10px] font-mono text-slate-400">
                        {recipe.code}
                      </div>
                    )}
                  </button>

                  {/* Deck Info */}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${colorMeta.badgeClass}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${colorMeta.dotClass}`} />
                            {colorMeta.label}
                          </span>
                          {recipe.set && (
                            <span className="rounded border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 dark:text-slate-300">
                              {recipe.set}
                            </span>
                          )}
                          <EditionBadge edition={er.edition} size="xs" />
                        </div>
                        <h3 className="mt-1 font-display text-sm font-bold text-slate-950 dark:text-white leading-snug">
                          {recipe.deck}
                        </h3>
                        {recipe.deckNote && (
                          <p className="text-[11px] font-medium text-purple-600 dark:text-purple-400">
                            {recipe.deckNote}
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-sm font-bold text-slate-950 dark:text-white">
                          {er.totalIdr > 0 ? fmtPrice.primaryText : '—'}
                        </div>
                        {er.totalIdr > 0 && fmtPrice.secondaryTexts.length > 0 && (
                          <div className="text-[10px] text-slate-400 dark:text-slate-500">
                            {fmtPrice.secondaryTexts[0].text}
                          </div>
                        )}
                      </div>
                    </div>

                    {recipe.summary && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                        {recipe.summary}
                      </p>
                    )}

                    {/* Ratings row */}
                    {(recipe.stats.early ||
                      recipe.stats.late ||
                      recipe.stats.difficulty ||
                      recipe.stats.consistency) && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 text-[10px]">
                        <div className="rounded bg-slate-50 dark:bg-slate-900/70 px-2 py-1 border border-slate-100 dark:border-slate-800">
                          <span className="block text-slate-400 dark:text-slate-500">Early</span>
                          <span className={`font-semibold ${ratingColorClass(recipe.stats.early)}`}>
                            {recipe.stats.early || '—'}
                          </span>
                        </div>
                        <div className="rounded bg-slate-50 dark:bg-slate-900/70 px-2 py-1 border border-slate-100 dark:border-slate-800">
                          <span className="block text-slate-400 dark:text-slate-500">Late</span>
                          <span className={`font-semibold ${ratingColorClass(recipe.stats.late)}`}>
                            {recipe.stats.late || '—'}
                          </span>
                        </div>
                        <div className="rounded bg-slate-50 dark:bg-slate-900/70 px-2 py-1 border border-slate-100 dark:border-slate-800">
                          <span className="block text-slate-400 dark:text-slate-500">Diff</span>
                          <span className={`font-semibold ${difficultyColorClass(recipe.stats.difficulty)}`}>
                            {recipe.stats.difficulty || '—'}
                          </span>
                        </div>
                        <div className="rounded bg-slate-50 dark:bg-slate-900/70 px-2 py-1 border border-slate-100 dark:border-slate-800">
                          <span className="block text-slate-400 dark:text-slate-500">Consist</span>
                          <span className={`font-semibold ${ratingColorClass(recipe.stats.consistency)}`}>
                            {recipe.stats.consistency || '—'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Owned Progress + Actions */}
                <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        {er.ownedCards}/{er.totalCards} owned ({er.ownedPct}%)
                      </span>
                      {er.missingCards > 0 && er.missingIdr > 0 && (
                        <span className="font-mono text-slate-400 dark:text-slate-500 truncate">
                          · Missing {formatIdrInCurrency(er.missingIdr, currencyPrefs.primary, rates, true)}
                        </span>
                      )}
                    </div>
                    <a
                      href={recipe.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-sky-600 dark:text-sky-400 hover:underline shrink-0"
                    >
                      <span>{recipe.code}</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.min(100, er.ownedPct)}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRecipeId(recipe.id)}
                      className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      <span>Recipe &amp; Checklist</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          formatRecipeDeckListText(recipe),
                          recipe.id,
                          `Copied ${recipe.deck} — paste into Portfolio Deck Importer`
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <ClipboardCopy className="h-3.5 w-3.5" />
                          <span>Copy List</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickWishlist(er)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
                    >
                      <Heart className="h-3.5 w-3.5" />
                      <span>Wishlist</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full Recipe & Interactive Checklist Modal */}
      {selectedEnriched && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedEnriched.recipe.deck} Recipe`}
          onClick={() => setSelectedRecipeId(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
              <div className="flex items-start gap-3 min-w-0">
                {selectedEnriched.oshiVariant && (
                  <CardImage
                    variant={selectedEnriched.oshiVariant}
                    preferredLang={modalEdition === 'EN' ? 'en' : 'jp'}
                    compact
                    className="h-16 w-12 rounded-md border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        HOLOARCHIVE_COLOR_META[selectedEnriched.recipe.color].badgeClass
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          HOLOARCHIVE_COLOR_META[selectedEnriched.recipe.color].dotClass
                        }`}
                      />
                      {HOLOARCHIVE_COLOR_META[selectedEnriched.recipe.color].label}
                    </span>
                    {selectedEnriched.recipe.set && (
                      <span className="rounded border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                        {selectedEnriched.recipe.set}
                      </span>
                    )}
                    <a
                      href={selectedEnriched.recipe.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      <span>Deck Log: {selectedEnriched.recipe.code}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-950 dark:text-white leading-snug">
                    {selectedEnriched.recipe.deck}
                  </h2>
                  {selectedEnriched.recipe.summary && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {selectedEnriched.recipe.summary}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecipeId(null)}
                aria-label="Close recipe modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Destination & Checklist Controls */}
            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-5 py-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                    Edition
                  </label>
                  <select
                    value={modalEdition}
                    onChange={(e) => setModalEdition(e.target.value as CardEdition)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="JP">Japanese (¥ × {rates.jpRate})</option>
                    <option value="EN">English ($ × {rates.usRate.toLocaleString('id-ID')})</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                    Target Portfolio Folder
                  </label>
                  <select
                    value={modalTargetFolderId}
                    onChange={(e) => setModalTargetFolderId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="__new__">+ New Deck Folder...</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {formatFolderPath(folders, f.id)} ({f.isPile ? 'Pile' : 'Deck'})
                      </option>
                    ))}
                  </select>
                </div>
                {modalTargetFolderId === '__new__' ? (
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                      New Folder Name
                    </label>
                    <input
                      type="text"
                      value={modalFolderName}
                      onChange={(e) => setModalFolderName(e.target.value)}
                      placeholder="Folder name..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                ) : (
                  <div className="flex flex-col justify-end">
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Deck Total:{' '}
                      <strong className="text-slate-950 dark:text-white">
                        {formatIdrInCurrency(
                          selectedEnriched.totalIdr,
                          currencyPrefs.primary,
                          rates
                        )}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Checklist Selection Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-700 dark:text-slate-300 mr-1">
                    Checklist:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const all = new Set<string>();
                      selectedEnriched.rows.forEach((r, idx) =>
                        all.add(`${r.section}_${r.cardNumber}_${idx}`)
                      );
                      setCheckedKeys(all);
                    }}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Check All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const owned = new Set<string>();
                      selectedEnriched.rows.forEach((r, idx) => {
                        if (r.ownedQty >= r.quantity) {
                          owned.add(`${r.section}_${r.cardNumber}_${idx}`);
                        }
                      });
                      setCheckedKeys(owned);
                    }}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Match Owned
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckedKeys(new Set())}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>

                <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                  {modalCheckedCount}/{selectedEnriched.totalCards} checked ·{' '}
                  {formatIdrInCurrency(
                    selectedEnriched.totalIdr,
                    currencyPrefs.primary,
                    rates
                  )}
                </div>
              </div>
            </div>

            {/* Card-by-Card List */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {(['oshi', 'main', 'cheer'] as const).map((sec) => {
                const secRows = selectedEnriched.rows
                  .map((r, idx) => ({ r, idx }))
                  .filter((x) => x.r.section === sec);
                if (secRows.length === 0) return null;
                const secQty = secRows.reduce((s, x) => s + x.r.quantity, 0);
                const secLabel =
                  sec === 'oshi'
                    ? 'Oshi Holomem'
                    : sec === 'main'
                    ? 'Main Deck'
                    : 'Cheer Deck';
                return (
                  <div key={sec} className="space-y-2">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                        {secLabel}
                      </h3>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {secQty} card{secQty === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                      {secRows.map(({ r, idx }) => {
                        const rowKey = `${r.section}_${r.cardNumber}_${idx}`;
                        const checked = checkedKeys.has(rowKey);
                        const fmt = formatIdrWithPrefs(
                          r.totalIdr,
                          currencyPrefs,
                          rates
                        );
                        return (
                          <div
                            key={rowKey}
                            className={`flex items-center justify-between gap-3 px-3 py-2 text-xs transition-colors ${
                              checked
                                ? 'bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08]'
                                : 'bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => toggleCheckedKey(rowKey)}
                                aria-label={`Toggle ${r.cardNumber}`}
                                className="text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer shrink-0"
                              >
                                {checked ? (
                                  <CheckSquare className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Square className="h-4 w-4" />
                                )}
                              </button>
                              <span className="font-mono font-bold text-slate-600 dark:text-slate-300 w-6 shrink-0 tabular-nums">
                                {r.quantity}×
                              </span>
                              {r.variant ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectCard(r.variant!)}
                                  className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                                >
                                  <CardImage
                                    variant={r.variant}
                                    preferredLang={modalEdition === 'EN' ? 'en' : 'jp'}
                                    compact
                                    className="h-10 w-7 rounded-xs shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 truncate">
                                      {r.variant.nameEn}
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500">
                                      <span>{r.cardNumber}</span>
                                      <RarityBadge rarity={r.variant.rarity} size="xs" />
                                      {r.ownedQty > 0 && (
                                        <span className="font-sans font-semibold text-emerald-600 dark:text-emerald-400">
                                          Own {r.ownedQty}/{r.quantity}
                                        </span>
                                      )}
                                      {!r.availableInEdition && (
                                        <span className="font-sans font-semibold text-amber-600 dark:text-amber-400">
                                          No {modalEdition} print
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </button>
                              ) : (
                                <span className="font-mono text-rose-500">
                                  {r.cardNumber} (not in market feed)
                                </span>
                              )}
                            </div>

                            <div className="font-mono tabular-nums text-right shrink-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {r.totalIdr > 0 ? fmt.primaryText : '—'}
                              </div>
                              {r.totalIdr > 0 && fmt.secondaryTexts.length > 0 && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  {fmt.secondaryTexts[0].text}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Modal Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleModalCopy('all')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {modalCopiedMode === 'all' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy Full List</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleModalCopy('missing')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {modalCopiedMode === 'missing' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy Missing ({selectedEnriched.missingCards})</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {modalUncheckedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleModalWishlistRows(modalUncheckedRows, false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                  >
                    <Heart className="h-3.5 w-3.5" />
                    <span>
                      Wishlist Unchecked (
                      {modalUncheckedRows.reduce((s, r) => s + r.quantity, 0)})
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleModalWishlistRows(selectedEnriched.rows, false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-white dark:bg-slate-900 hover:bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                >
                  <Heart className="h-3.5 w-3.5" />
                  <span>Wishlist Full Deck</span>
                </button>
                <button
                  type="button"
                  disabled={modalCheckedCount === 0}
                  onClick={handleModalAddOwnedChecked}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Checked Owned ({modalCheckedCount})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Resolution Zoomable Older Decklist Image Modal */}
      {selectedLegacy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-xs p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedLegacy.deck} ${selectedLegacy.set} image`}
          onClick={() => setSelectedLegacy(null)}
        >
          <div
            className="w-full max-w-5xl max-h-[94vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                      HOLOARCHIVE_COLOR_META[selectedLegacy.color].badgeClass
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        HOLOARCHIVE_COLOR_META[selectedLegacy.color].dotClass
                      }`}
                    />
                    {HOLOARCHIVE_COLOR_META[selectedLegacy.color].label}
                  </span>
                  <span className="rounded border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                    {selectedLegacy.set}
                  </span>
                </div>
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white truncate">
                  {selectedLegacy.deck}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setLegacyZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                  aria-label="Zoom out"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="w-11 text-center font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                  {Math.round(legacyZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setLegacyZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                  aria-label="Zoom in"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedLegacy(null)}
                  aria-label="Close decklist image viewer"
                  className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-950 p-4 flex items-start justify-center">
              <img
                src={getProxyImgUrl(selectedLegacy.imageUrl, false)}
                alt={`${selectedLegacy.deck} (${selectedLegacy.set}) full decklist`}
                className="rounded-lg shadow-lg max-w-none transition-all duration-150"
                style={{ width: `${Math.round(legacyZoom * 100)}%`, maxWidth: legacyZoom <= 1 ? '820px' : 'none' }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-5 py-3 text-xs">
              <p className="text-slate-600 dark:text-slate-400 truncate max-w-xl">
                {selectedLegacy.summary || `From HoloArchive ${selectedLegacy.color} document`}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                {selectedLegacy.deckLogCode && (
                  <button
                    type="button"
                    onClick={() => {
                      const code = selectedLegacy.deckLogCode!.toUpperCase();
                      const match = dataset.recipes.find((r) => r.code.toUpperCase() === code);
                      setSelectedLegacy(null);
                      if (match) {
                        setSelectedRecipeId(match.id);
                      } else if (selectedLegacy.deckLogUrl) {
                        window.open(selectedLegacy.deckLogUrl, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Open Interactive List</span>
                  </button>
                )}
                <a
                  href={selectedLegacy.docUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <span>Open Google Doc</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
