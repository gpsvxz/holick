import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CopyPlus,
  Folder,
  Heart,
  Layers,
  Minus,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_FOLDER_ID,
  SOLD_FOLDER_ID,
  type CardCategory,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type PortfolioFolder,
  type WishlistItem,
} from '../types';
import {
  compareCardsByNumberThenRarity,
  computeVariantPrices,
  formatIdr,
  formatJpy,
  formatUsd,
} from '../utils/pricing';
import { formatFolderPath } from '../utils/folderTree';
import { EditionBadge, RarityBadge, isVariantAvailableInEdition } from './CardBadges';
import { CardImage } from './CardImage';
import { NumericInput } from './NumericInput';

interface WishlistViewProps {
  wishlist: WishlistItem[];
  folders: PortfolioFolder[];
  variants: CardVariant[];
  variantMap: Map<string, CardVariant>;
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  onSelectCard: (variant: CardVariant) => void;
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

export function WishlistView({
  wishlist,
  folders,
  variants,
  variantMap,
  rates,
  preferredLang,
  onSelectCard,
  onUpsertWishlistCards,
  onUpdateWishlist,
  onMoveWishlistToFolder,
  onDuplicateWishlistToFolder,
  onRemoveWishlist,
  onAcquireCopies,
  onOpenMarket,
}: WishlistViewProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<'all' | string>('all');
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchQuery, setBatchQuery] = useState('');
  const [batchCat, setBatchCat] = useState<'all' | CardCategory>('all');
  const [batchEdition, setBatchEdition] = useState<CardEdition>('JP');
  const [batchFolderId, setBatchFolderId] = useState<string>(DEFAULT_FOLDER_ID);
  const [batchQueue, setBatchQueue] = useState<Array<{ variantId: string; quantity: number }>>([]);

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

  const rows = useMemo(() => {
    return wishlist
      .filter((item) => {
        if (selectedFolderId === 'all') return true;
        const effectiveFid = folderMap.has(item.folderId) ? item.folderId : DEFAULT_FOLDER_ID;
        return effectiveFid === selectedFolderId;
      })
      .map((item) => {
        const variant = variantMap.get(item.variantId);
        if (!variant) return null;
        const effectiveFolderId = folderMap.has(item.folderId)
          ? item.folderId
          : DEFAULT_FOLDER_ID;
        const folder = folderMap.get(effectiveFolderId) || null;
        const prices = computeVariantPrices(variant, rates, item.edition);
        const unitMarketIdr = prices.primaryIdr ?? 0;
        const qty = Math.max(1, item.quantity || 1);
        const totalMarketIdr = unitMarketIdr * qty;
        const targetIdr = item.targetPriceIdr;
        const isHit =
          targetIdr !== null && targetIdr > 0 && unitMarketIdr > 0 && unitMarketIdr <= targetIdr;
        const gapIdr = targetIdr !== null && unitMarketIdr > 0 ? unitMarketIdr - targetIdr : null;
        return {
          item,
          effectiveFolderId,
          folder,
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
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => compareCardsByNumberThenRarity(a.variant, b.variant));
  }, [wishlist, selectedFolderId, folderMap, variantMap, rates]);

  const summary = useMemo(() => {
    let totalMarketIdr = 0;
    let totalTargetIdr = 0;
    let totalCopies = 0;
    let targetHitCount = 0;
    for (const r of rows) {
      totalMarketIdr += r.totalMarketIdr;
      totalCopies += r.qty;
      if (r.targetIdr) totalTargetIdr += r.targetIdr * r.qty;
      if (r.isHit) targetHitCount++;
    }
    return { totalMarketIdr, totalTargetIdr, totalCopies, targetHitCount };
  }, [rows]);

  const totalAllCopies = useMemo(
    () => wishlist.reduce((sum, w) => sum + Math.max(1, w.quantity || 1), 0),
    [wishlist]
  );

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
      return Boolean(v && isVariantAvailableInEdition(v, batchEdition));
    });
    if (validQueue.length === 0) return;
    const targetFolder = batchFolderId || DEFAULT_FOLDER_ID;
    onUpsertWishlistCards(
      validQueue.map((q) => ({
        variantId: q.variantId,
        edition: batchEdition,
        quantity: q.quantity,
        folderId: targetFolder,
      }))
    );
    setBatchQueue([]);
    setBatchQuery('');
    setBatchOpen(false);
  };

  const activeFolderObj =
    selectedFolderId !== 'all' ? folderMap.get(selectedFolderId) || null : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            {activeFolderObj ? `Wishlist — ${activeFolderObj.name}` : 'Deck & Chase Wishlist'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            {summary.totalCopies} copies across {rows.length} entries · Total{' '}
            {formatIdr(summary.totalMarketIdr)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setBatchOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer"
          >
            <Heart className="h-3.5 w-3.5 fill-current" />
            <span>{batchOpen ? 'Close Multi-Add' : 'Multi-Card Deck Wishlist'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenMarket}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Browse Market</span>
          </button>
        </div>
      </div>

      {/* Per-Folder Wishlist Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setSelectedFolderId('all')}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            selectedFolderId === 'all'
              ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400 hover:border-slate-400'
          }`}
        >
          <span>All Folders</span>
          <span className="font-mono text-[11px] tabular-nums opacity-80">
            ({totalAllCopies})
          </span>
        </button>

        {folders.map((f) => {
          const stat = folderCounts.get(f.id) || { entries: 0, copies: 0, costIdr: 0 };
          const active = selectedFolderId === f.id;
          const isUnfoldered = f.id === DEFAULT_FOLDER_ID;
          const isSold = f.id === SOLD_FOLDER_ID;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSelectedFolderId(f.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                isUnfoldered
                  ? active
                    ? 'border-amber-500 border-l-4 border-l-amber-500 bg-amber-500/20 text-amber-900 dark:text-amber-200'
                    : 'border-amber-400/60 dark:border-amber-500/40 border-l-4 border-l-amber-500 bg-amber-50/80 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-500/15'
                  : isSold
                    ? active
                      ? 'border-emerald-500 border-l-4 border-l-emerald-500 bg-emerald-500/20 text-emerald-900 dark:text-emerald-200'
                      : 'border-emerald-400/60 dark:border-emerald-500/40 border-l-4 border-l-emerald-500 bg-emerald-50/80 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-500/15'
                    : active
                      ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400 hover:border-slate-400'
              }`}
            >
              {isSold ? (
                <Tag className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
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
              {isSold && (
                <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                  Sold
                </span>
              )}
              <span className="font-mono text-[10px] opacity-70">
                {f.isPile ? 'Pile' : 'Deck'}
              </span>
              <span className="font-mono text-[11px] tabular-nums font-bold">
                ({stat.copies})
              </span>
            </button>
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
              value={batchEdition}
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
                const p = computeVariantPrices(v, rates, batchEdition);
                const queued = batchQueue.find((x) => x.variantId === v.id)?.quantity || 0;
                const canAddEd = isVariantAvailableInEdition(v, batchEdition);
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
                        preferredLang={batchEdition === 'EN' ? 'en' : preferredLang}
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
                          <span>· {formatIdr(p.primaryIdr, true)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 font-mono shrink-0">
                      {!canAddEd ? (
                        <span className="rounded bg-amber-500/15 border border-amber-500/30 px-2 py-1 text-[10px] font-sans font-semibold text-amber-700 dark:text-amber-300">
                          Not in {batchEdition}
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

      {rows.length === 0 ? (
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
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {activeFolderObj ? `${activeFolderObj.name} Cost` : 'Total Wishlist Cost'} (
                {summary.totalCopies} copies)
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                {formatIdr(summary.totalMarketIdr)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Combined Target Budget
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
                {summary.totalTargetIdr > 0 ? formatIdr(summary.totalTargetIdr) : 'Not set'}
              </div>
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

          {/* Per-Folder Wishlist Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-4 pr-2">Card</th>
                  <th className="py-3 px-2">Folder</th>
                  <th className="py-3 px-2">Edition</th>
                  <th className="py-3 px-2 text-center">Qty Needed</th>
                  <th className="py-3 px-2 text-right">Subtotal (IDR)</th>
                  <th className="py-3 px-2 text-right">Target Unit (IDR)</th>
                  <th className="py-3 px-2">Status</th>
                  <th className="py-3 pl-2 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {rows.map((r) => {
                  const otherFolders = folders.filter((f) => f.id !== r.effectiveFolderId);
                  return (
                    <tr
                      key={r.item.id}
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
                            </div>
                          </div>
                        </button>
                      </td>

                      <td className="py-3 px-2">
                        <div className="flex flex-col gap-1.5 min-w-[140px]">
                          <select
                            aria-label="Folder for this wishlist entry"
                            value={r.effectiveFolderId}
                            onChange={(e) =>
                              onMoveWishlistToFolder(r.item.id, e.target.value)
                            }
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
                                  onDuplicateWishlistToFolder(r.item.id, dest);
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
                      </td>

                      <td className="py-3 px-2">
                        <div className="inline-flex items-center gap-1.5">
                          <EditionBadge edition={r.item.edition} size="xs" variant="solid" />
                          <select
                            aria-label="Preferred edition"
                            value={r.item.edition}
                            onChange={(e) =>
                              onUpdateWishlist(r.item.id, {
                                edition: e.target.value as CardEdition,
                              })
                            }
                            className={`rounded border px-2 py-1 font-mono text-xs font-bold ${
                              r.item.edition === 'JP'
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                : 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                            }`}
                          >
                            <option value="JP">JP</option>
                            <option value="EN">EN</option>
                          </select>
                        </div>
                      </td>

                      <td className="py-3 px-2">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            aria-label="Decrease needed copies"
                            onClick={() =>
                              onUpdateWishlist(r.item.id, { quantity: r.qty - 1 })
                            }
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
                            onClick={() =>
                              onUpdateWishlist(r.item.id, { quantity: r.qty + 1 })
                            }
                            className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-2 text-right whitespace-nowrap">
                        <div className="font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                          {formatIdr(r.totalMarketIdr)}
                        </div>
                        <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                          {formatIdr(r.unitMarketIdr, true)} ea ·{' '}
                          {r.prices.primarySource === 'US'
                            ? formatUsd(r.prices.usUsd)
                            : formatJpy(r.prices.jpJpy)}
                        </div>
                      </td>

                      <td className="py-3 px-2 text-right">
                        <NumericInput
                          min={0}
                          max={10000000000}
                          step={1000}
                          allowEmpty
                          placeholder="Set target..."
                          aria-label={`Target buy price in IDR for ${r.variant.nameEn}`}
                          value={r.targetIdr}
                          onChange={(num) => {
                            onUpdateWishlist(r.item.id, { targetPriceIdr: num });
                          }}
                          className="w-28 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
                        />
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
                            +{formatIdr(r.gapIdr, true)} above
                          </span>
                        )}
                      </td>

                      <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onAcquireCopies(r.item, r.variant, r.unitMarketIdr, 1)
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            <span>{r.qty > 1 ? '+1 Owned' : 'Acquired'}</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                          {r.qty > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                onAcquireCopies(r.item, r.variant, r.unitMarketIdr, r.qty)
                              }
                              className="rounded-md border border-emerald-600/50 px-2 py-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white cursor-pointer"
                            >
                              All ({r.qty})
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label="Remove from this folder wishlist"
                            onClick={() => onRemoveWishlist(r.item.id)}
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
        </>
      )}
    </div>
  );
}
