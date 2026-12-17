import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CloudDownload,
  ExternalLink,
  FileSpreadsheet,
  Heart,
  Layers,
  Loader2,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import {
  HOCG_STARTER_DECKS,
  formatStarterDeckText,
  type StarterDeckPreset,
} from '../data/starterDecks';
import {
  DEFAULT_FOLDER_ID,
  type CardCondition,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type PortfolioFolder,
} from '../types';
import {
  fetchStarterDecksDirectFallback,
  getApiUrl,
  isStaticHost,
} from '../utils/marketFallback';
import {
  computeVariantPrices,
  formatIdr,
  formatIdrInCurrency,
  formatIdrWithPrefs,
  formatJpy,
  formatUsd,
} from '../utils/pricing';
import { formatFolderPath } from '../utils/folderTree';
import { useCurrency } from '../context/CurrencyContext';
import { EditionBadge, RarityBadge, isVariantAvailableInEdition } from './CardBadges';
import { CardImage } from './CardImage';

interface DeckImportModalProps {
  open: boolean;
  onClose: () => void;
  variants: CardVariant[];
  folders: PortfolioFolder[];
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  onImportToPortfolio: (
    entries: Array<{
      variantId: string;
      edition: CardEdition;
      condition?: CardCondition;
      quantity: number;
      buyPriceIdr: number;
      folderId?: string;
      binder?: string;
      subfolderName?: string;
      isPileFolder?: boolean;
    }>
  ) => void;
  onImportAsWishlist: (
    entries: Array<{
      variantId: string;
      edition: CardEdition;
      quantity: number;
      subfolderName?: string;
    }>,
    folderId: string | null,
    newFolderName: string
  ) => void;
}

export function DeckImportModal({
  open,
  onClose,
  variants,
  folders,
  rates,
  preferredLang,
  onImportToPortfolio,
  onImportAsWishlist,
}: DeckImportModalProps) {
  const { prefs: currencyPrefs, orderedCurrencies } = useCurrency();
  const [rawText, setRawText] = useState('');
  const [edition, setEdition] = useState<CardEdition>(
    preferredLang === 'en' ? 'EN' : 'JP'
  );
  const [targetFolderId, setTargetFolderId] = useState<string>('__new__');
  const [newFolderName, setNewFolderName] = useState('Imported Deck');
  const [importedMode, setImportedMode] = useState<'owned' | 'wishlist' | null>(null);
  const [starterDecks, setStarterDecks] = useState<StarterDeckPreset[]>(HOCG_STARTER_DECKS);
  const [selectedStarterId, setSelectedStarterId] = useState<string>('');
  const [selectedOshiCode, setSelectedOshiCode] = useState<string>('');
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [deckLogInput, setDeckLogInput] = useState('');
  const [deckLogRegion, setDeckLogRegion] = useState<'auto' | 'jp' | 'en'>('auto');
  const [deckLogLoading, setDeckLogLoading] = useState(false);
  const [deckLogError, setDeckLogError] = useState<string | null>(null);
  const [deckLogMeta, setDeckLogMeta] = useState<{
    code: string;
    title: string;
    edition: CardEdition;
    sourceUrl: string;
    totalCards: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Opportunistically refresh starter decks from hocg-deck-convert via server proxy or direct raw.githubusercontent.com fallback
  useEffect(() => {
    if (!open) return;
    let active = true;
    const staticMode = isStaticHost() && !import.meta.env.VITE_API_BASE_URL;

    const loadStarterDecks = async () => {
      try {
        if (!staticMode) {
          const res = await fetch(getApiUrl('/api/starter-decks'));
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('application/json')) {
            const data = await res.json();
            if (active && Array.isArray(data?.decks) && data.decks.length > 0) {
              setStarterDecks(data.decks as StarterDeckPreset[]);
              return;
            }
          }
        }
        const directDecks = await fetchStarterDecksDirectFallback();
        if (active && directDecks.length > 0) {
          setStarterDecks(directDecks);
        }
      } catch {
        // Keep embedded HOCG_STARTER_DECKS fallback
      }
    };

    loadStarterDecks();
    return () => {
      active = false;
    };
  }, [open]);

  const byCardNumber = useMemo(() => {
    const map = new Map<string, CardVariant[]>();
    for (const v of variants) {
      const key = v.cardNumber.toUpperCase();
      const arr = map.get(key) || [];
      arr.push(v);
      map.set(key, arr);
    }
    return map;
  }, [variants]);

  const selectedStarterDeck = useMemo(
    () => starterDecks.find((d) => d.id === selectedStarterId) ?? null,
    [starterDecks, selectedStarterId]
  );

  const handleSelectStarterDeck = (deckId: string) => {
    setSelectedStarterId(deckId);
    setUploadNotice(null);
    setDeckLogMeta(null);
    setDeckLogError(null);
    const deck = starterDecks.find((d) => d.id === deckId);
    if (!deck) {
      setSelectedOshiCode('');
      return;
    }
    const defaultOshi = deck.oshiOptions?.[0] || deck.oshi;
    setSelectedOshiCode(defaultOshi);
    setEdition(deck.edition);
    if (targetFolderId === '__new__') {
      setNewFolderName(deck.name);
    }
    setRawText(formatStarterDeckText(deck, defaultOshi));
  };

  const handleSelectStarterOshi = (oshiCode: string) => {
    setSelectedOshiCode(oshiCode);
    if (selectedStarterDeck) {
      setRawText(formatStarterDeckText(selectedStarterDeck, oshiCode));
    }
  };

  const handleFetchDeckLog = async () => {
    const trimmed = deckLogInput.trim();
    if (!trimmed) {
      setDeckLogError('Paste a Bushiroad Deck Log URL or deck code (e.g., 5ABCD).');
      return;
    }
    const staticMode = isStaticHost() && !import.meta.env.VITE_API_BASE_URL;
    if (staticMode) {
      setDeckLogError(
        'Direct Bushiroad Deck Log lookup is unavailable on static GitHub Pages due to browser CORS. Paste your deck list text, upload a .txt/.csv/.json deck file, or pick a Starter Deck below.'
      );
      return;
    }
    setDeckLogLoading(true);
    setDeckLogError(null);
    setUploadNotice(null);
    try {
      const params = new URLSearchParams({
        input: trimmed,
        region: deckLogRegion,
      });
      const resp = await fetch(getApiUrl(`/api/decklog?${params.toString()}`));
      const ct = resp.headers.get('content-type') || '';
      const json = ct.includes('application/json')
        ? ((await resp.json().catch(() => null)) as
            | {
                error?: string;
                code?: string;
                title?: string;
                edition?: CardEdition;
                sourceUrl?: string;
                lines?: string[];
                totalCards?: number;
              }
            | null)
        : null;

      if (!resp.ok || !json || !Array.isArray(json.lines) || json.lines.length === 0) {
        setDeckLogError(
          json?.error || 'Could not load that Deck Log code. Check the code or switch JP / EN.'
        );
        return;
      }

      const loadedEdition: CardEdition = json.edition === 'EN' ? 'EN' : 'JP';
      const loadedTitle = (json.title || `Deck Log ${json.code || ''}`).trim();
      setSelectedStarterId('');
      setSelectedOshiCode('');
      setEdition(loadedEdition);
      setRawText(json.lines.join('\n'));
      if (targetFolderId === '__new__') {
        setNewFolderName(loadedTitle.slice(0, 60));
      }
      setDeckLogMeta({
        code: json.code || trimmed.toUpperCase(),
        title: loadedTitle,
        edition: loadedEdition,
        sourceUrl:
          typeof json.sourceUrl === 'string' &&
          (json.sourceUrl.startsWith('https://decklog.bushiroad.com/') ||
            json.sourceUrl.startsWith('https://decklog-en.bushiroad.com/'))
            ? json.sourceUrl
            : '',
        totalCards: Number(json.totalCards) || 0,
      });
    } catch {
      setDeckLogError('Network error while contacting Bushiroad Deck Log. Please try again.');
    } finally {
      setDeckLogLoading(false);
    }
  };

  const handleUploadDeckFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setSelectedStarterId('');
      setSelectedOshiCode('');
      setDeckLogMeta(null);
      setDeckLogError(null);
      setRawText(text);
      const baseName = file.name.replace(/\.[^.]+$/, '').trim();
      if (baseName && targetFolderId === '__new__') {
        setNewFolderName(baseName.slice(0, 60));
      }
      setUploadNotice(`Loaded "${file.name}" (${text.length.toLocaleString()} chars)`);
    } catch {
      setUploadNotice('Could not read the selected file.');
    }
  };

  const pickBestVariant = (
    candidates: CardVariant[],
    rarityTokens: string[],
    targetEdition: CardEdition
  ): CardVariant | null => {
    if (candidates.length === 0) return null;
    const normalizedTokens = rarityTokens.map((t) => (t === 'PR' ? 'P' : t));
    const availableCandidates = candidates.filter((c) =>
      isVariantAvailableInEdition(c, targetEdition)
    );
    // 1. Exact rarity + available in selected edition
    if (normalizedTokens.length > 0 && availableCandidates.length > 0) {
      const exactAvail = availableCandidates.find((c) =>
        normalizedTokens.includes(c.rarity.toUpperCase())
      );
      if (exactAvail) return exactAvail;
    }
    // 2. Exact rarity in any edition (so UI can clearly indicate edition unavailability)
    if (normalizedTokens.length > 0) {
      const exactAny = candidates.find((c) =>
        normalizedTokens.includes(c.rarity.toUpperCase())
      );
      if (exactAny) return exactAny;
    }
    // 3. Available in selected edition (any rarity)
    if (availableCandidates.length > 0) return availableCandidates[0];
    // 4. First match
    return candidates[0];
  };

  const parsedLines = useMemo(() => {
    const trimmed = rawText.trim();
    if (!trimmed) return [];

    const results: Array<{
      raw: string;
      qty: number;
      variant: CardVariant | null;
      cardCode: string;
      availableInEdition: boolean;
      subfolderName?: string;
    }> = [];

    // Support JSON exports: holoDelta, hocg-deck-convert, holoBuri, structured subfolders, or generic array of card objects
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const json = JSON.parse(trimmed);
        const tuples: Array<[string, number, string?, string?]> = [];

        if (Array.isArray(json)) {
          for (const row of json) {
            if (Array.isArray(row) && typeof row[0] === 'string') {
              tuples.push([row[0], Number(row[1]) || 1]);
            } else if (row && typeof row === 'object') {
              const code =
                row.cardNumber || row.card_number || row.code || row.id || '';
              const qty = Number(row.quantity ?? row.count ?? row.qty ?? 1) || 1;
              const rarity = typeof row.rarity === 'string' ? row.rarity : undefined;
              const sub = typeof row.subfolder === 'string' ? row.subfolder.trim() : undefined;
              if (typeof code === 'string' && code.trim()) {
                tuples.push([code.trim(), qty, rarity, sub]);
              }
            }
          }
        } else if (json && typeof json === 'object') {
          if (typeof json.oshi === 'string') {
            tuples.push([json.oshi, 1]);
          } else if (Array.isArray(json.oshi) && typeof json.oshi[0] === 'string') {
            tuples.push([json.oshi[0], 1]);
          }
          for (const key of ['deck', 'cheerDeck', 'main', 'mainDeck', 'cheer', 'cards']) {
            if (Array.isArray(json[key])) {
              for (const row of json[key]) {
                if (typeof row === 'string') {
                  tuples.push([row, 1]);
                } else if (Array.isArray(row) && typeof row[0] === 'string') {
                  tuples.push([row[0], Number(row[1]) || 1]);
                } else if (row && typeof row === 'object') {
                  const code =
                    row.cardNumber || row.card_number || row.code || row.id || '';
                  const qty = Number(row.quantity ?? row.count ?? row.qty ?? 1) || 1;
                  const rarity = typeof row.rarity === 'string' ? row.rarity : undefined;
                  const sub = typeof row.subfolder === 'string' ? row.subfolder.trim() : undefined;
                  if (typeof code === 'string' && code.trim()) {
                    tuples.push([code.trim(), qty, rarity, sub]);
                  }
                }
              }
            }
          }
          if (Array.isArray(json.subfolders)) {
            for (const sf of json.subfolders) {
              const subName =
                sf && typeof sf.name === 'string' ? sf.name.trim().slice(0, 60) : undefined;
              const sfCards = Array.isArray(sf?.cards) ? sf.cards : [];
              for (const row of sfCards) {
                if (typeof row === 'string') {
                  tuples.push([row, 1, undefined, subName]);
                } else if (row && typeof row === 'object') {
                  const code =
                    row.cardNumber || row.card_number || row.code || row.id || '';
                  const qty = Number(row.quantity ?? row.count ?? row.qty ?? 1) || 1;
                  const rarity = typeof row.rarity === 'string' ? row.rarity : undefined;
                  if (typeof code === 'string' && code.trim()) {
                    tuples.push([code.trim(), qty, rarity, subName]);
                  }
                }
              }
            }
          }
        }

        if (tuples.length > 0) {
          for (const [code, rawQty, rarity, subName] of tuples) {
            const cleanCode = code.split(/[_\s(]/)[0].toUpperCase();
            const qty = Math.max(1, Math.min(50, Math.round(rawQty)));
            const matches = byCardNumber.get(cleanCode) || [];
            const chosen = pickBestVariant(
              matches,
              rarity ? [rarity.toUpperCase()] : [],
              edition
            );
            results.push({
              raw: `${qty} ${cleanCode}`,
              qty,
              cardCode: cleanCode,
              variant: chosen,
              availableInEdition: chosen
                ? isVariantAvailableInEdition(chosen, edition)
                : false,
              subfolderName: subName || undefined,
            });
          }
          return results;
        }
      } catch {
        // Fallback to line/CSV parser
      }
    }

    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const codeRegex = /\b(h[A-Za-z0-9]+-[A-Za-z0-9]+)\b/i;
    const subfolderHeaderRegex = /^#\s*\[(?:subfolder|folder)\s*:\s*(.+?)\]\s*$/i;
    let activeSubfolder: string | undefined;

    for (const line of lines) {
      const subMatch = line.match(subfolderHeaderRegex);
      if (subMatch) {
        activeSubfolder = subMatch[1].trim().slice(0, 60) || undefined;
        continue;
      }
      if (line.startsWith('#') || line.startsWith('//')) continue;

      const codeMatch = line.match(codeRegex);
      if (!codeMatch) continue;
      const cardCode = codeMatch[1].toUpperCase();
      const withoutCode = line.replace(codeMatch[0], ' ').replace(/[",;\t]+/g, ' ');
      const qtyMatch = withoutCode.match(/\b(\d{1,2})\s*x?\b/i);
      const qty = qtyMatch ? Math.max(1, Math.min(50, Number(qtyMatch[1]))) : 1;

      const candidates = byCardNumber.get(cardCode) || [];
      const tokens = withoutCode.toUpperCase().split(/\s+/).filter(Boolean);
      const chosen = pickBestVariant(candidates, tokens, edition);

      results.push({
        raw: line,
        qty,
        cardCode,
        variant: chosen,
        availableInEdition: chosen
          ? isVariantAvailableInEdition(chosen, edition)
          : false,
        subfolderName: activeSubfolder,
      });
    }

    return results;
  }, [rawText, byCardNumber, edition]);

  const detectedSubfolders = useMemo(() => {
    const names = new Set<string>();
    for (const r of parsedLines) {
      if (r.subfolderName) names.add(r.subfolderName);
    }
    return Array.from(names);
  }, [parsedLines]);

  const summary = useMemo(() => {
    let totalJpy = 0;
    let totalUsd = 0;
    let totalIdr = 0;
    let totalCards = 0;
    let matchedCount = 0;
    let importableUnique = 0;
    let importableCards = 0;
    let unavailableEditionCount = 0;

    for (const row of parsedLines) {
      if (!row.variant) continue;
      matchedCount++;
      totalCards += row.qty;
      if (row.availableInEdition) {
        importableUnique++;
        importableCards += row.qty;
      } else {
        unavailableEditionCount++;
      }
      const p = computeVariantPrices(row.variant, rates, edition);
      if (p.jpJpy !== null) totalJpy += p.jpJpy * row.qty;
      if (p.usUsd !== null) totalUsd += p.usUsd * row.qty;
      if (p.primaryIdr !== null) totalIdr += p.primaryIdr * row.qty;
    }

    return {
      totalJpy,
      totalUsd,
      totalIdr,
      totalCards,
      matchedCount,
      importableUnique,
      importableCards,
      unavailableEditionCount,
    };
  }, [parsedLines, rates, edition]);

  if (!open) return null;

  const handleImportOwned = () => {
    const isNew = targetFolderId === '__new__';
    const entries = parsedLines
      .filter(
        (r): r is typeof r & { variant: CardVariant } =>
          Boolean(r.variant) && r.availableInEdition
      )
      .map((r) => {
        const p = computeVariantPrices(r.variant, rates, edition);
        return {
          variantId: r.variant.id,
          edition,
          quantity: r.qty,
          buyPriceIdr: p.primaryIdr ?? 0,
          folderId: isNew ? undefined : targetFolderId || DEFAULT_FOLDER_ID,
          binder: isNew ? newFolderName.trim() || 'Imported Deck' : undefined,
          subfolderName: r.subfolderName,
          isPileFolder: false,
        };
      });
    if (entries.length === 0) {
      setDeckLogError(
        `No matched cards are available in ${edition} edition. Switch Pricing Edition above to import.`
      );
      return;
    }
    onImportToPortfolio(entries);
    setImportedMode('owned');
    setTimeout(() => {
      setImportedMode(null);
      onClose();
    }, 900);
  };

  const handleImportWishlist = () => {
    const isNew = targetFolderId === '__new__';
    const entries = parsedLines
      .filter(
        (r): r is typeof r & { variant: CardVariant } =>
          Boolean(r.variant) && r.availableInEdition
      )
      .map((r) => ({
        variantId: r.variant.id,
        edition,
        quantity: r.qty,
        subfolderName: r.subfolderName,
      }));
    if (entries.length === 0) {
      setDeckLogError(
        `No matched cards are available in ${edition} edition. Switch Pricing Edition above to import.`
      );
      return;
    }
    onImportAsWishlist(
      entries,
      isNew ? null : targetFolderId || DEFAULT_FOLDER_ID,
      newFolderName.trim() || 'Imported Deck'
    );
    setImportedMode('wishlist');
    setTimeout(() => {
      setImportedMode(null);
      onClose();
    }, 900);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Deck Price Checker and Importer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-sky-500" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                Deck Price Checker &amp; Bulk Importer
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Import directly from Bushiroad Deck Log (JP &amp; EN), official Starter Decks, or upload .json / .csv / .txt files
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close deck importer"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Import from Bushiroad Deck Log (JP & EN) */}
          <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/[0.06] dark:bg-indigo-500/[0.08] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="decklog-url-input"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-950 dark:text-indigo-200"
              >
                <CloudDownload className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                <span>Import from Bushiroad Deck Log (JP / EN)</span>
              </label>
              <div className="flex items-center gap-2 text-[11px]">
                <a
                  href="https://decklog.bushiroad.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400 hover:underline"
                >
                  <span>Deck Log JP</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <a
                  href="https://decklog-en.bushiroad.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <span>Deck Log EN</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="decklog-url-input"
                type="text"
                value={deckLogInput}
                onChange={(e) => {
                  setDeckLogInput(e.target.value);
                  if (deckLogError) setDeckLogError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleFetchDeckLog();
                  }
                }}
                placeholder="Paste Deck Log URL (decklog.bushiroad.com/view/... or decklog-en.../ja/view/...) or code"
                className="flex-1 min-h-[38px] rounded-lg border border-indigo-300/80 dark:border-indigo-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
              />
              <select
                aria-label="Deck Log region"
                value={deckLogRegion}
                onChange={(e) => setDeckLogRegion(e.target.value as 'auto' | 'jp' | 'en')}
                className="min-h-[38px] rounded-lg border border-indigo-300/80 dark:border-indigo-800 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-indigo-500 focus:outline-none shrink-0"
              >
                <option value="auto">Auto (All Deck Logs)</option>
                <option value="jp">Deck Log JP</option>
                <option value="en">Deck Log EN</option>
              </select>
              <button
                type="button"
                disabled={deckLogLoading || !deckLogInput.trim()}
                onClick={() => void handleFetchDeckLog()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {deckLogLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Fetching...</span>
                  </>
                ) : (
                  <>
                    <CloudDownload className="h-3.5 w-3.5" />
                    <span>Fetch Deck</span>
                  </>
                )}
              </button>
            </div>

            {deckLogError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{deckLogError}</span>
              </div>
            )}

            {deckLogMeta && !deckLogError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <EditionBadge edition={deckLogMeta.edition} size="xs" />
                  <span className="font-semibold truncate">{deckLogMeta.title}</span>
                  <span className="font-mono text-[11px] opacity-85 tabular-nums">
                    ({deckLogMeta.code} · {deckLogMeta.totalCards} cards)
                  </span>
                </div>
                {deckLogMeta.sourceUrl && (
                  <a
                    href={deckLogMeta.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline shrink-0"
                  >
                    <span>View on Deck Log</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Official Starter Decks Picker (from hocg-deck-convert) */}
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/[0.06] dark:bg-sky-500/[0.08] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="starter-deck-select"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-900 dark:text-sky-200"
              >
                <Layers className="h-3.5 w-3.5 text-sky-500" />
                <span>Load Starter Deck ({starterDecks.length} official decks)</span>
              </label>
              <a
                href="https://qrimpuff.github.io/hocg-deck-convert/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
              >
                <span>Source: hocg-deck-convert</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className={selectedStarterDeck?.oshiOptions?.length ? 'sm:col-span-2' : 'sm:col-span-3'}>
                <select
                  id="starter-deck-select"
                  value={selectedStarterId}
                  onChange={(e) => handleSelectStarterDeck(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-sky-300/80 dark:border-sky-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                >
                  <option value="">Select a Starter Deck (hSD01 – hSD21)...</option>
                  {starterDecks.map((deck) => (
                    <option key={deck.id} value={deck.id}>
                      {deck.display}
                    </option>
                  ))}
                </select>
              </div>
              {selectedStarterDeck?.oshiOptions && selectedStarterDeck.oshiOptions.length > 1 && (
                <div>
                  <select
                    aria-label="Choose Starter Deck Oshi"
                    value={selectedOshiCode}
                    onChange={(e) => handleSelectStarterOshi(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-sky-300/80 dark:border-sky-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  >
                    {selectedStarterDeck.oshiOptions.map((code) => {
                      const match = byCardNumber.get(code.toUpperCase())?.[0];
                      return (
                        <option key={code} value={code}>
                          Oshi: {code}{match ? ` – ${match.nameEn}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Pricing Edition
              </label>
              <select
                value={edition}
                onChange={(e) => setEdition(e.target.value as CardEdition)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="JP">Japanese (Yuyu-tei ×{rates.jpRate})</option>
                <option value="EN">English (TCGplayer ×{rates.usRate.toLocaleString('id-ID')})</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Destination Folder
              </label>
              <select
                value={targetFolderId}
                onChange={(e) => setTargetFolderId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="__new__">+ New Deck Folder...</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {formatFolderPath(folders, f.id)} ({f.isPile ? 'Pile' : 'Deck'})
                  </option>
                ))}
              </select>
              {targetFolderId === '__new__' && (
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="New folder name..."
                  className="mt-2 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              )}
            </div>
            <div className="flex flex-col justify-end">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.csv,.json,text/plain,text/csv,application/json"
                onChange={handleUploadDeckFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Deck File (.json / .csv / .txt)</span>
              </button>
              {uploadNotice && (
                <span className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {uploadNotice}
                </span>
              )}
            </div>
          </div>

          <div>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                if (selectedStarterId) {
                  setSelectedStarterId('');
                  setSelectedOshiCode('');
                }
              }}
              placeholder={`Select a Starter Deck above, upload a deck file, or paste deck list / holoDelta JSON...\n1 hSD01-001\n4 hSD01-003\n10 hY01-001`}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 font-mono text-xs text-slate-950 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Live Valuation Breakdown */}
          <div
            className={`grid gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 font-mono ${
              orderedCurrencies.length === 1
                ? 'grid-cols-1'
                : orderedCurrencies.length === 2
                ? 'grid-cols-2'
                : 'grid-cols-3'
            }`}
          >
            {orderedCurrencies.map((code) => {
              const isPrimary = code === currencyPrefs.primary;
              const title =
                code === 'idr'
                  ? 'Estimated Total (IDR)'
                  : code === 'jpy'
                  ? isPrimary
                    ? 'Estimated Total (JPY)'
                    : 'Yuyu-tei Total (JPY)'
                  : isPrimary
                  ? 'Estimated Total (USD)'
                  : 'TCGplayer Total (USD)';
              const valText =
                code === 'idr'
                  ? formatIdr(summary.totalIdr)
                  : code === 'jpy'
                  ? isPrimary
                    ? formatIdrInCurrency(summary.totalIdr, 'jpy', rates)
                    : formatJpy(summary.totalJpy)
                  : isPrimary
                  ? formatIdrInCurrency(summary.totalIdr, 'usd', rates)
                  : formatUsd(summary.totalUsd);
              return (
                <div key={code}>
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    {title}
                  </div>
                  <div
                    className={`mt-1 text-base tabular-nums ${
                      isPrimary
                        ? 'font-bold text-slate-950 dark:text-white'
                        : 'font-semibold text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {valText}
                  </div>
                </div>
              );
            })}
          </div>

          {detectedSubfolders.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-800 dark:text-indigo-200">
              <span className="font-semibold">
                Nested Subfolders Detected ({detectedSubfolders.length}):
              </span>
              {detectedSubfolders.map((sub) => (
                <span
                  key={sub}
                  className="rounded bg-white/80 dark:bg-slate-900/80 px-2 py-0.5 font-mono text-[11px]"
                >
                  {sub}
                </span>
              ))}
            </div>
          )}

          {parsedLines.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
              {parsedLines.map((row, i) => {
                const p = row.variant
                  ? computeVariantPrices(row.variant, rates, edition)
                  : null;
                return (
                  <div
                    key={`${row.cardCode}-${i}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono font-bold text-slate-500 w-6">
                        {row.qty}×
                      </span>
                      {row.variant ? (
                        <>
                          <CardImage
                            variant={row.variant}
                            preferredLang={edition === 'EN' ? 'en' : 'jp'}
                            compact
                            className="h-9 w-6 rounded-xs shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {row.variant.nameEn}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500">
                              <span>{row.variant.cardNumber}</span>
                              <RarityBadge rarity={row.variant.rarity} size="xs" />
                              <EditionBadge edition={edition} size="xs" />
                              {row.subfolderName && (
                                <span className="rounded bg-sky-500/10 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                  {row.subfolderName}
                                </span>
                              )}
                              {!row.availableInEdition && (
                                <span className="font-sans text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                  Not in {edition}
                                </span>
                              )}
                            </div>
                          </div>
                        </>
                      ) : (
                        <span className="font-mono text-rose-500">
                          {row.cardCode} (not found)
                        </span>
                      )}
                    </div>
                    <div className="font-mono tabular-nums text-right shrink-0">
                      {p ? (
                        (() => {
                          const fmt = formatIdrWithPrefs(
                            (p.primaryIdr ?? 0) * row.qty,
                            currencyPrefs,
                            rates
                          );
                          return (
                            <>
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {fmt.primaryText}
                              </div>
                              {fmt.secondaryTexts.length > 0 && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  {fmt.secondaryTexts.map((s) => s.text).join(' · ')}
                                </div>
                              )}
                            </>
                          );
                        })()
                      ) : (
                        '—'
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>
              {summary.totalCards} cards matched ({summary.matchedCount} unique)
            </span>
            {summary.unavailableEditionCount > 0 && (
              <span className="ml-2 font-sans text-amber-600 dark:text-amber-400">
                · {summary.unavailableEditionCount} not in {edition} (skipped on import)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={summary.importableUnique === 0}
              onClick={handleImportWishlist}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-40 text-rose-600 dark:text-rose-400 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer"
            >
              {importedMode === 'wishlist' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Wishlisted Deck</span>
                </>
              ) : (
                <>
                  <Heart className="h-3.5 w-3.5" />
                  <span>Import as Wishlist</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={summary.importableUnique === 0}
              onClick={handleImportOwned}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
            >
              {importedMode === 'owned' ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Added to Portfolio</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  <span>Import as Owned</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
