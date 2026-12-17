import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Globe,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CardCategory, CardVariant, ExchangeRates } from '../types';
import {
  SAMPLE_EXTERNAL_CSV,
  SAMPLE_EXTERNAL_JSON,
  downloadTextFile,
  parseExternalCardData,
} from '../utils/externalCardImport';
import { computeVariantPrices, formatIdrWithPrefs } from '../utils/pricing';
import { useCurrency } from '../context/CurrencyContext';
import { CardImage } from './CardImage';

interface ExternalCardImportModalProps {
  open: boolean;
  onClose: () => void;
  existingVariantIds: Set<string>;
  customVariants: CardVariant[];
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  onImportCards: (cards: CardVariant[]) => { added: number; updated: number };
  onRemoveCustomCard: (variantId: string) => void;
  onClearCustomCards: () => void;
  onExportCustomCards: () => void;
}

type ModalTab = 'import' | 'single' | 'manage';

const COLOR_OPTIONS = ['white', 'green', 'red', 'blue', 'purple', 'yellow', 'colorless'];
const RARITY_SUGGESTIONS = ['SEC', 'OUR', 'UR', 'OSR', 'SY', 'SR', 'RR', 'OC', 'R', 'S', 'U', 'C', 'PR', 'P'];

export function ExternalCardImportModal({
  open,
  onClose,
  existingVariantIds,
  customVariants,
  rates,
  preferredLang,
  onImportCards,
  onRemoveCustomCard,
  onClearCustomCards,
  onExportCustomCards,
}: ExternalCardImportModalProps) {
  const { prefs: currencyPrefs } = useCurrency();
  const [activeTab, setActiveTab] = useState<ModalTab>('import');

  // Bulk import state
  const [rawText, setRawText] = useState('');
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Single card form state
  const [singleCode, setSingleCode] = useState('');
  const [singleNameEn, setSingleNameEn] = useState('');
  const [singleNameJp, setSingleNameJp] = useState('');
  const [singleRarity, setSingleRarity] = useState('PR');
  const [singleSetCode, setSingleSetCode] = useState('hPR');
  const [singleType, setSingleType] = useState<CardCategory>('holomem');
  const [singleColors, setSingleColors] = useState<string[]>(['blue']);
  const [singlePriceJpy, setSinglePriceJpy] = useState('');
  const [singlePriceUsd, setSinglePriceUsd] = useState('');
  const [singleImgJp, setSingleImgJp] = useState('');
  const [singleImgEn, setSingleImgEn] = useState('');
  const [singleIllustrator, setSingleIllustrator] = useState('');
  const [singleError, setSingleError] = useState<string | null>(null);

  // Manage imported cards state
  const [manageQuery, setManageQuery] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const parsed = useMemo(() => parseExternalCardData(rawText), [rawText]);

  const diffCounts = useMemo(() => {
    let newCount = 0;
    let updateCount = 0;
    for (const v of parsed.variants) {
      if (existingVariantIds.has(v.id)) {
        updateCount++;
      } else {
        newCount++;
      }
    }
    return { newCount, updateCount };
  }, [parsed.variants, existingVariantIds]);

  const filteredCustomVariants = useMemo(() => {
    const q = manageQuery.trim().toLowerCase();
    if (!q) return customVariants;
    return customVariants.filter((v) => {
      const hay = `${v.cardNumber} ${v.nameEn} ${v.nameJp} ${v.rarity} ${v.setCode} ${v.illustrator}`.toLowerCase();
      return hay.includes(q);
    });
  }, [customVariants, manageQuery]);

  if (!open) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFetchError(null);
    setStatusNotice(null);
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setRawText(text);
      setSourceLabel(file.name);
    };
    reader.onerror = () => {
      setFetchError('Could not read the selected file.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleFetchFromUrl = async () => {
    const trimmed = remoteUrl.trim();
    setFetchError(null);
    setStatusNotice(null);
    if (!trimmed) {
      setFetchError('Enter an https:// URL to a JSON or CSV card data file.');
      return;
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      setFetchError('Invalid URL format. Include https:// at the start.');
      return;
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      setFetchError('Only http:// and https:// URLs are supported.');
      return;
    }

    setFetchingUrl(true);
    try {
      const resp = await fetch(parsedUrl.toString(), { mode: 'cors' });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      }
      const text = await resp.text();
      if (!text.trim()) {
        throw new Error('The URL returned an empty response.');
      }
      setRawText(text);
      setSourceLabel(parsedUrl.hostname + parsedUrl.pathname.slice(0, 40));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      setFetchError(
        `Could not fetch external URL (${msg}). The remote server may block cross-origin requests (CORS) — you can download the file directly and upload it here instead.`
      );
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleCommitBulkImport = () => {
    if (parsed.variants.length === 0) return;
    const res = onImportCards(parsed.variants);
    setStatusNotice(
      `Imported ${res.added} new card${res.added === 1 ? '' : 's'}${
        res.updated > 0 ? ` and updated ${res.updated} existing` : ''
      } into the catalog.`
    );
    setRawText('');
    setSourceLabel(null);
  };

  const toggleSingleColor = (col: string) => {
    setSingleColors((prev) => {
      if (prev.includes(col)) {
        const next = prev.filter((c) => c !== col);
        return next.length > 0 ? next : ['colorless'];
      }
      const withoutColorless = prev.filter((c) => c !== 'colorless');
      if (col === 'colorless') return ['colorless'];
      return [...withoutColorless, col].slice(0, 4);
    });
  };

  const handleAddSingleCard = (e: React.FormEvent) => {
    e.preventDefault();
    setSingleError(null);
    setStatusNotice(null);

    const code = singleCode.trim();
    const nameEn = singleNameEn.trim();
    if (!code) {
      setSingleError('Card Number is required (e.g. hPR-999 or hBP04-001).');
      return;
    }
    if (!nameEn) {
      setSingleError('English Card Name is required.');
      return;
    }

    const payload = [
      {
        cardNumber: code,
        nameEn,
        nameJp: singleNameJp.trim() || nameEn,
        rarity: singleRarity.trim().toUpperCase() || 'C',
        setCode: singleSetCode.trim() || code.split('-')[0] || 'CUSTOM',
        cardType: singleType,
        colors: singleColors,
        priceJpy: singlePriceJpy.trim() ? Number(singlePriceJpy) : null,
        priceUsd: singlePriceUsd.trim() ? Number(singlePriceUsd) : null,
        imgJp: singleImgJp.trim() || null,
        imgEn: singleImgEn.trim() || null,
        illustrator: singleIllustrator.trim(),
      },
    ];

    const result = parseExternalCardData(JSON.stringify(payload));
    if (result.variants.length === 0) {
      setSingleError('Could not build card entry. Please check your inputs.');
      return;
    }

    const res = onImportCards(result.variants);
    setStatusNotice(
      `${res.updated > 0 ? 'Updated' : 'Added'} ${code} (${result.variants[0].rarity}) — ${nameEn}.`
    );
    setSingleCode('');
    setSingleNameEn('');
    setSingleNameJp('');
    setSinglePriceJpy('');
    setSinglePriceUsd('');
    setSingleImgJp('');
    setSingleImgEn('');
    setSingleIllustrator('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Import External Card Data"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 text-sky-500" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                Import External Card Data
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Load cards from external JSON, hocg_cards.json, CSV spreadsheets, or URLs into the live catalog
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close external card importer"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-5 pt-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('import');
              setStatusNotice(null);
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'import'
                ? 'border-sky-500 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import File / URL / Paste</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('single');
              setStatusNotice(null);
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'single'
                ? 'border-sky-500 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Single Card</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('manage');
              setStatusNotice(null);
              setConfirmClearAll(false);
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'manage'
                ? 'border-sky-500 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span>Imported Cards ({customVariants.length})</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {statusNotice && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
              <span>{statusNotice}</span>
            </div>
          )}

          {activeTab === 'import' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left column: Upload, Fetch URL, Paste */}
              <div className="space-y-4">
                {/* Upload File + Templates */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      1. Upload File or Download Template
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,.csv,.tsv,.txt"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Choose .json / .csv</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRawText(SAMPLE_EXTERNAL_JSON);
                        setSourceLabel('Sample JSON');
                        setFetchError(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                    >
                      <FileJson className="h-3 w-3" />
                      <span>Load Sample JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          'holotell-card-template.json',
                          SAMPLE_EXTERNAL_JSON,
                          'application/json;charset=utf-8;'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:border-slate-400 cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      <span>JSON Template</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          'holotell-card-template.csv',
                          SAMPLE_EXTERNAL_CSV,
                          'text/csv;charset=utf-8;'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:border-slate-400 cursor-pointer"
                    >
                      <FileSpreadsheet className="h-3 w-3" />
                      <span>CSV Template</span>
                    </button>
                  </div>
                </div>

                {/* Fetch from External URL */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2">
                  <label
                    htmlFor="external-card-url"
                    className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    2. Or Fetch from External URL (GitHub Raw, JSON/CSV endpoint)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Globe className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        id="external-card-url"
                        type="url"
                        value={remoteUrl}
                        onChange={(e) => setRemoteUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleFetchFromUrl();
                          }
                        }}
                        placeholder="https://raw.githubusercontent.com/.../cards.json"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-950 dark:text-white placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={fetchingUrl}
                      onClick={() => void handleFetchFromUrl()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {fetchingUrl ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Globe className="h-3.5 w-3.5" />
                      )}
                      <span>{fetchingUrl ? 'Fetching...' : 'Fetch'}</span>
                    </button>
                  </div>
                  {fetchError && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 leading-relaxed">
                      {fetchError}
                    </p>
                  )}
                </div>

                {/* Paste Data Textarea */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="external-card-paste"
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                    >
                      3. Paste JSON, hocg_cards.json, or CSV / TSV
                    </label>
                    <div className="flex items-center gap-2 text-[11px]">
                      {sourceLabel && (
                        <span className="font-mono text-sky-600 dark:text-sky-400 truncate max-w-[160px]">
                          {sourceLabel}
                        </span>
                      )}
                      {rawText && (
                        <button
                          type="button"
                          onClick={() => {
                            setRawText('');
                            setSourceLabel(null);
                          }}
                          className="text-slate-500 hover:text-rose-500 font-medium cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    id="external-card-paste"
                    rows={9}
                    value={rawText}
                    onChange={(e) => {
                      setRawText(e.target.value);
                      setSourceLabel(null);
                    }}
                    placeholder={`Paste JSON array, hocg_cards.json map, or CSV table:\ncardNumber,nameEn,rarity,setCode,priceJpy,priceUsd,imgJp\nhPR-999,"Hoshimachi Suisei",PR,hPR,4800,35,https://...`}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs text-slate-950 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Imported cards merge into Market Catalog, Portfolio, Wishlist, Deck Importer, and Trade Board. Saved in your browser and included in Backup JSON.
                  </p>
                </div>
              </div>

              {/* Right column: Live Parse Preview */}
              <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      Parsed Preview ({parsed.variants.length.toLocaleString()} cards)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Format: <span className="font-mono">{parsed.detectedFormat}</span>
                      {parsed.variants.length > 0 && (
                        <>
                          {' · '}
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            {diffCounts.newCount} new
                          </span>
                          {diffCounts.updateCount > 0 && (
                            <>
                              {', '}
                              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                {diffCounts.updateCount} override
                              </span>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {parsed.warnings.length > 0 && rawText.trim().length > 0 && (
                  <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-[11px] text-amber-800 dark:text-amber-200 space-y-1">
                    {parsed.warnings.map((w, idx) => (
                      <div key={idx} className="flex items-start gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-500" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex-1 overflow-y-auto max-h-[380px] divide-y divide-slate-200/80 dark:divide-slate-800/80">
                  {parsed.variants.length === 0 ? (
                    <div className="flex flex-col items-center justify-center px-6 py-14 text-center text-xs text-slate-500 dark:text-slate-400">
                      <Database className="h-7 w-7 mb-2 opacity-40" />
                      <p className="font-semibold text-slate-700 dark:text-slate-300">
                        No cards parsed yet
                      </p>
                      <p className="mt-1 max-w-xs">
                        Upload a JSON/CSV file, fetch an external card database URL, or click Load Sample JSON to preview.
                      </p>
                    </div>
                  ) : (
                    <>
                      {parsed.variants.slice(0, 50).map((variant) => {
                        const prices = computeVariantPrices(variant, rates);
                        const isOverride = existingVariantIds.has(variant.id);
                        return (
                          <div
                            key={variant.id}
                            className="flex items-center gap-3 px-3.5 py-2.5 text-xs"
                          >
                            <div className="h-11 w-8 shrink-0 overflow-hidden rounded bg-slate-200 dark:bg-slate-800">
                              <CardImage
                                variant={variant}
                                preferredLang={preferredLang}
                                className="h-full w-full"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-slate-950 dark:text-white truncate">
                                  {variant.nameEn}
                                </span>
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                    isOverride
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {isOverride ? 'Update' : 'New'}
                                </span>
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {variant.cardNumber} · {variant.rarity} · {variant.setCode}
                              </div>
                            </div>
                            {(() => {
                              const fmt = formatIdrWithPrefs(prices.primaryIdr, currencyPrefs, rates);
                              return (
                                <div className="text-right font-mono shrink-0">
                                  <div className="font-bold text-slate-950 dark:text-white">
                                    {fmt.primaryText}
                                  </div>
                                  {fmt.secondaryTexts.length > 0 && (
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                      {fmt.secondaryTexts.map((s) => s.text).join(' / ')}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })}
                      {parsed.variants.length > 50 && (
                        <div className="px-4 py-2.5 text-center text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          + {(parsed.variants.length - 50).toLocaleString()} more cards ready to import
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 p-3.5 bg-white dark:bg-slate-900">
                  <button
                    type="button"
                    disabled={parsed.variants.length === 0}
                    onClick={handleCommitBulkImport}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>
                      Import {parsed.variants.length.toLocaleString()} Card
                      {parsed.variants.length === 1 ? '' : 's'} into Catalog
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'single' && (
            <form onSubmit={handleAddSingleCard} className="space-y-4">
              {singleError && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{singleError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Card Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={singleCode}
                    onChange={(e) => setSingleCode(e.target.value)}
                    placeholder="e.g. hPR-999 or hBP05-001"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    English Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={singleNameEn}
                    onChange={(e) => setSingleNameEn(e.target.value)}
                    placeholder="e.g. Hoshimachi Suisei (Event Promo)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Japanese Name (optional)
                  </label>
                  <input
                    type="text"
                    value={singleNameJp}
                    onChange={(e) => setSingleNameJp(e.target.value)}
                    placeholder="e.g. 星街すいせい"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Rarity
                  </label>
                  <input
                    type="text"
                    list="holotell-rarity-list"
                    value={singleRarity}
                    onChange={(e) => setSingleRarity(e.target.value)}
                    placeholder="PR, SEC, OSR, SR, RR, C..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono uppercase text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                  <datalist id="holotell-rarity-list">
                    {RARITY_SUGGESTIONS.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Set Code
                  </label>
                  <input
                    type="text"
                    value={singleSetCode}
                    onChange={(e) => setSingleSetCode(e.target.value)}
                    placeholder="e.g. hPR, hBP05, CUSTOM"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Card Type
                  </label>
                  <select
                    value={singleType}
                    onChange={(e) => setSingleType(e.target.value as CardCategory)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  >
                    <option value="holomem">Holomem</option>
                    <option value="oshi">Oshi Holomem</option>
                    <option value="support">Support</option>
                    <option value="cheer">Cheer</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    JP Market Price (¥)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={singlePriceJpy}
                    onChange={(e) => setSinglePriceJpy(e.target.value)}
                    placeholder="e.g. 4800"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    US Market Price ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={singlePriceUsd}
                    onChange={(e) => setSinglePriceUsd(e.target.value)}
                    placeholder="e.g. 35.00"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Illustrator (optional)
                  </label>
                  <input
                    type="text"
                    value={singleIllustrator}
                    onChange={(e) => setSingleIllustrator(e.target.value)}
                    placeholder="Artist name"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Card Colors
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {COLOR_OPTIONS.map((c) => {
                      const active = singleColors.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => toggleSingleColor(c)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                            active
                              ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                          }`}
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      JP Art Image URL (https://)
                    </label>
                    <input
                      type="url"
                      value={singleImgJp}
                      onChange={(e) => setSingleImgJp(e.target.value)}
                      placeholder="https://example.com/card-jp.webp"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      EN Art Image URL (https://, optional)
                    </label>
                    <input
                      type="url"
                      value={singleImgEn}
                      onChange={(e) => setSingleImgEn(e.target.value)}
                      placeholder="https://example.com/card-en.webp"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Card to Catalog</span>
                </button>
              </div>
            </form>
          )}

          {activeTab === 'manage' && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={manageQuery}
                    onChange={(e) => setManageQuery(e.target.value)}
                    placeholder="Search imported cards..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-950 dark:text-white placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={customVariants.length === 0}
                    onClick={onExportCustomCards}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export JSON</span>
                  </button>

                  {customVariants.length > 0 && (
                    confirmClearAll ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onClearCustomCards();
                            setConfirmClearAll(false);
                            setStatusNotice('Cleared all imported custom cards.');
                          }}
                          className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                        >
                          Confirm Clear All
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Clear All</span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {filteredCustomVariants.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 py-14 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {customVariants.length === 0
                    ? 'No external cards have been imported yet. Use the Import tab or Add Single Card to add custom cards.'
                    : 'No imported cards match your search.'}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200/80 dark:divide-slate-800/80 max-h-[420px] overflow-y-auto">
                  {filteredCustomVariants.map((variant) => {
                    const prices = computeVariantPrices(variant, rates);
                    return (
                      <div
                        key={variant.id}
                        className="flex items-center gap-3 px-4 py-2.5 text-xs bg-white dark:bg-slate-950/50"
                      >
                        <div className="h-11 w-8 shrink-0 overflow-hidden rounded bg-slate-200 dark:bg-slate-800">
                          <CardImage
                            variant={variant}
                            preferredLang={preferredLang}
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-950 dark:text-white truncate">
                            {variant.nameEn}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {variant.cardNumber} · {variant.rarity} · {variant.setCode}
                          </div>
                        </div>
                        {(() => {
                          const fmt = formatIdrWithPrefs(prices.primaryIdr, currencyPrefs, rates);
                          return (
                            <div className="text-right font-mono shrink-0">
                              <div className="font-bold text-slate-950 dark:text-white">
                                {fmt.primaryText}
                              </div>
                              {fmt.secondaryTexts.length > 0 && (
                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                  {fmt.secondaryTexts.map((s) => s.text).join(' / ')}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                        <button
                          type="button"
                          aria-label={`Remove ${variant.nameEn}`}
                          onClick={() => onRemoveCustomCard(variant.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
