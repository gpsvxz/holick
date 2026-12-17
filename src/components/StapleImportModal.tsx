import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  PackagePlus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  STAPLES_FOLDER_ID,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type PortfolioFolder,
  type PortfolioItem,
} from '../types';
import {
  compareCardsByNumberThenRarity,
  computeVariantPrices,
  formatIdrInCurrency,
} from '../utils/pricing';
import { formatFolderPath, getAllFolderAndDescendantIds, getDescendantFolderIds } from '../utils/folderTree';
import { useCurrency } from '../context/CurrencyContext';
import { EditionBadge, RarityBadge } from './CardBadges';
import { CardImage } from './CardImage';

export interface StapleImportEntry {
  variantId: string;
  edition: CardEdition;
  quantity: number;
  buyPriceIdr: number;
  notes?: string;
}

interface StapleImportModalProps {
  open: boolean;
  sourceFolder: PortfolioFolder | null;
  targetFolder: PortfolioFolder | null;
  folders: PortfolioFolder[];
  portfolio: PortfolioItem[];
  variantMap: Map<string, CardVariant>;
  rates: ExchangeRates;
  onClose: () => void;
  onConfirmImport: (
    sourceFolderId: string,
    targetFolderId: string,
    entries: StapleImportEntry[]
  ) => Promise<number>;
}

interface DetectedStapleRow {
  key: string;
  variantId: string;
  variant: CardVariant;
  edition: CardEdition;
  sourceQty: number;
  targetQty: number;
  missingQty: number;
  buyPriceIdr: number;
  unitMarketIdr: number;
  notes?: string;
  status: 'missing' | 'partial' | 'complete';
}

export function StapleImportModal({
  open,
  sourceFolder,
  targetFolder,
  folders,
  portfolio,
  variantMap,
  rates,
  onClose,
  onConfirmImport,
}: StapleImportModalProps) {
  const { prefs: currencyPrefs } = useCurrency();
  const [includeSourceSubfolders, setIncludeSourceSubfolders] = useState(true);
  const [checkTargetSubfolders, setCheckTargetSubfolders] = useState(true);
  const [mode, setMode] = useState<'missing_only' | 'add_all'>('missing_only');
  const [customQuantities, setCustomQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  const sourceHasChildren = useMemo(() => {
    if (!sourceFolder) return false;
    return getDescendantFolderIds(folders, sourceFolder.id).size > 0;
  }, [folders, sourceFolder]);

  const targetHasChildren = useMemo(() => {
    if (!targetFolder) return false;
    return getDescendantFolderIds(folders, targetFolder.id).size > 0;
  }, [folders, targetFolder]);

  const detectedRows = useMemo<DetectedStapleRow[]>(() => {
    if (!open || !sourceFolder || !targetFolder) return [];

    const sourceScope = includeSourceSubfolders
      ? getAllFolderAndDescendantIds(folders, sourceFolder.id)
      : new Set([sourceFolder.id]);

    const targetScope = checkTargetSubfolders
      ? getAllFolderAndDescendantIds(folders, targetFolder.id)
      : new Set([targetFolder.id]);

    // Aggregate source quantities by variantId|edition
    const srcAgg = new Map<
      string,
      { variantId: string; edition: CardEdition; qty: number; buyPriceIdr: number; notes?: string }
    >();
    for (const item of portfolio) {
      if (!sourceScope.has(item.folderId)) continue;
      const key = `${item.variantId}|${item.edition}`;
      const existing = srcAgg.get(key);
      if (existing) {
        const nextQty = existing.qty + item.quantity;
        existing.buyPriceIdr = Math.round(
          (existing.buyPriceIdr * existing.qty + item.buyPriceIdr * item.quantity) /
            Math.max(1, nextQty)
        );
        existing.qty = nextQty;
      } else {
        srcAgg.set(key, {
          variantId: item.variantId,
          edition: item.edition,
          qty: item.quantity,
          buyPriceIdr: item.buyPriceIdr,
          notes: item.notes,
        });
      }
    }

    // Aggregate target quantities by variantId|edition
    const targetAgg = new Map<string, number>();
    for (const item of portfolio) {
      if (!targetScope.has(item.folderId)) continue;
      const key = `${item.variantId}|${item.edition}`;
      targetAgg.set(key, (targetAgg.get(key) || 0) + item.quantity);
    }

    const rows: DetectedStapleRow[] = [];
    for (const [key, src] of srcAgg.entries()) {
      const variant = variantMap.get(src.variantId);
      if (!variant) continue;
      const targetQty = targetAgg.get(key) || 0;
      const missingQty = Math.max(0, src.qty - targetQty);
      const status: DetectedStapleRow['status'] =
        targetQty === 0 ? 'missing' : missingQty > 0 ? 'partial' : 'complete';
      const prices = computeVariantPrices(variant, rates, src.edition);
      rows.push({
        key,
        variantId: src.variantId,
        variant,
        edition: src.edition,
        sourceQty: src.qty,
        targetQty,
        missingQty,
        buyPriceIdr: src.buyPriceIdr,
        unitMarketIdr: prices.primaryIdr ?? 0,
        notes: src.notes,
        status,
      });
    }

    rows.sort((a, b) => compareCardsByNumberThenRarity(a.variant, b.variant));
    return rows;
  }, [
    open,
    sourceFolder,
    targetFolder,
    folders,
    portfolio,
    variantMap,
    rates,
    includeSourceSubfolders,
    checkTargetSubfolders,
  ]);

  // Reset per-row quantities when source/target/mode/scope changes
  useEffect(() => {
    if (!open) return;
    const next: Record<string, number> = {};
    for (const row of detectedRows) {
      next[row.key] = mode === 'missing_only' ? row.missingQty : row.sourceQty;
    }
    setCustomQuantities(next);
  }, [open, detectedRows, mode]);

  const stats = useMemo(() => {
    let missingCards = 0;
    let partialCards = 0;
    let completeCards = 0;
    let totalImportCopies = 0;
    let totalImportValueIdr = 0;

    for (const row of detectedRows) {
      if (row.status === 'missing') missingCards++;
      else if (row.status === 'partial') partialCards++;
      else completeCards++;

      const q = Math.max(0, customQuantities[row.key] ?? 0);
      totalImportCopies += q;
      totalImportValueIdr += q * row.unitMarketIdr;
    }
    return {
      missingCards,
      partialCards,
      completeCards,
      totalImportCopies,
      totalImportValueIdr,
    };
  }, [detectedRows, customQuantities]);

  if (!open || !sourceFolder || !targetFolder) return null;

  const isStaples = sourceFolder.id === STAPLES_FOLDER_ID;

  const handleApply = async () => {
    if (busy || stats.totalImportCopies === 0) return;
    setBusy(true);
    try {
      const entries: StapleImportEntry[] = detectedRows
        .map((row) => ({
          variantId: row.variantId,
          edition: row.edition,
          quantity: Math.max(0, Math.min(99, Math.round(customQuantities[row.key] ?? 0))),
          buyPriceIdr: row.buyPriceIdr,
          notes: row.notes,
        }))
        .filter((e) => e.quantity > 0);
      await onConfirmImport(sourceFolder.id, targetFolder.id, entries);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import folder cards and detect duplicates"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <PackagePlus className="h-5 w-5 text-indigo-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-white truncate">
                Import {sourceFolder.name} → {targetFolder.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Duplicate &amp; missing staple detector · Dest: {formatFolderPath(folders, targetFolder.id)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import preview"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Import Mode Switcher & Scope Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
            <div className="inline-flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('missing_only')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                  mode === 'missing_only'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Top Up Missing Only</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('add_all')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                  mode === 'add_all'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <PackagePlus className="h-3.5 w-3.5" />
                <span>Add Full Copies</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
              <span className="text-sky-600 dark:text-sky-400 font-semibold">
                {stats.missingCards} missing
              </span>
              {stats.partialCards > 0 && (
                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                  {stats.partialCards} partial
                </span>
              )}
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {stats.completeCards} already complete
              </span>
            </div>
          </div>

          {(sourceHasChildren || targetHasChildren) && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
              {sourceHasChildren && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSourceSubfolders}
                    onChange={(e) => setIncludeSourceSubfolders(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Include nested folders inside {sourceFolder.name}</span>
                </label>
              )}
              {targetHasChildren && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checkTargetSubfolders}
                    onChange={(e) => setCheckTargetSubfolders(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Detect duplicates across nested subfolders in {targetFolder.name}</span>
                </label>
              )}
            </div>
          )}

          {detectedRows.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No cards found in {sourceFolder.name}.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              {detectedRows.map((row) => {
                const importQty = customQuantities[row.key] ?? 0;
                return (
                  <div
                    key={row.key}
                    className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                      row.status === 'complete' && importQty === 0
                        ? 'bg-emerald-500/[0.04] opacity-75'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <CardImage
                        variant={row.variant}
                        preferredLang={row.edition === 'EN' ? 'en' : 'jp'}
                        compact
                        className="h-10 w-7 rounded-xs shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-950 dark:text-white truncate">
                          {row.variant.nameEn}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          <span>{row.variant.cardNumber}</span>
                          <RarityBadge rarity={row.variant.rarity} size="xs" />
                          <EditionBadge edition={row.edition} size="xs" />
                          <span>· {isStaples ? 'Staple' : 'Source'}: ×{row.sourceQty}</span>
                          <span>· In Deck: ×{row.targetQty}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0 ml-auto">
                      {row.status === 'complete' ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Already ×{row.targetQty}</span>
                        </span>
                      ) : row.status === 'partial' ? (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="h-3 w-3" />
                          <span>Need +{row.missingQty}</span>
                        </span>
                      ) : (
                        <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                          Missing ({row.sourceQty})
                        </span>
                      )}

                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-400">Add</span>
                        <input
                          type="number"
                          min={0}
                          max={99}
                          aria-label={`Import quantity for ${row.variant.nameEn}`}
                          value={importQty}
                          onChange={(e) => {
                            const val = Math.max(
                              0,
                              Math.min(99, Math.floor(Number(e.target.value) || 0))
                            );
                            setCustomQuantities((prev) => ({ ...prev, [row.key]: val }));
                          }}
                          className="w-12 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-center font-mono text-xs font-bold text-slate-950 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
            Adding <strong className="text-slate-950 dark:text-white">{stats.totalImportCopies}</strong>{' '}
            cop{stats.totalImportCopies === 1 ? 'y' : 'ies'} (
            {formatIdrInCurrency(stats.totalImportValueIdr, currencyPrefs.primary, rates, true)} ref)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || stats.totalImportCopies === 0}
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>
                {busy
                  ? 'Importing...'
                  : stats.totalImportCopies === 0
                  ? 'All Staples Already in Deck'
                  : `Import ${stats.totalImportCopies} Cop${stats.totalImportCopies === 1 ? 'y' : 'ies'}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
