import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Dices,
  Layers,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { CardVariant } from '../types';
import type { SupportSubtypeFilter } from '../utils/cardFilters';
import {
  analyzeDeckLegality,
  shuffleDeckInstances,
  simulateMulliganOdds,
  type DeckAuditEntry,
  type DeckCardInstance,
  type MulliganSimResult,
} from '../utils/deckRules';
import { COLOR_DOT_STYLES, COLOR_LABELS } from '../utils/pricing';
import { EditionBadge, RarityBadge } from './CardBadges';
import { CardImage } from './CardImage';

const SUBTYPE_OPTIONS: Array<{ id: SupportSubtypeFilter; label: string }> = [
  { id: 'all', label: 'Any Support' },
  { id: 'limited', label: 'Limited' },
  { id: 'fan', label: 'Fan' },
  { id: 'mascot', label: 'Mascot' },
  { id: 'event', label: 'Event' },
  { id: 'tool', label: 'Tool' },
  { id: 'item', label: 'Item' },
  { id: 'staff', label: 'Staff' },
];

interface DeckInspectorModalProps {
  open: boolean;
  folderName: string;
  entries: DeckAuditEntry[];
  preferredLang: 'jp' | 'en';
  onClose: () => void;
  onSelectCard: (variant: CardVariant) => void;
}

export function DeckInspectorModal({
  open,
  folderName,
  entries,
  preferredLang,
  onClose,
  onSelectCard,
}: DeckInspectorModalProps) {
  const hasWishlist = useMemo(() => entries.some((e) => e.isWishlisted), [entries]);
  const [activeTab, setActiveTab] = useState<'legality' | 'playtest'>('legality');
  const [includeWishlist, setIncludeWishlist] = useState(true);
  const [shuffledDeck, setShuffledDeck] = useState<DeckCardInstance[]>([]);
  const [drawnCount, setDrawnCount] = useState(7);

  // 1,000-hand Mulligan Target Simulator state
  const [minDebuts, setMinDebuts] = useState(1);
  const [minSupports, setMinSupports] = useState(0);
  const [requiredSubtype, setRequiredSubtype] = useState<SupportSubtypeFilter>('all');
  const [requiredColor, setRequiredColor] = useState<string>('all');
  const [simSeed, setSimSeed] = useState(0);

  const audit = useMemo(
    () => analyzeDeckLegality(entries, hasWishlist ? includeWishlist : false),
    [entries, hasWishlist, includeWishlist]
  );

  const deckColors = useMemo(() => {
    const set = new Set<string>();
    for (const c of audit.mainDeckPool) {
      for (const col of c.variant.colors) {
        if (col) set.add(col);
      }
    }
    return Array.from(set);
  }, [audit.mainDeckPool]);

  const simResult: MulliganSimResult = useMemo(() => {
    void simSeed;
    return simulateMulliganOdds(
      audit.mainDeckPool,
      {
        minDebuts,
        minSupports,
        requiredSubtype,
        requiredColor,
      },
      1000
    );
  }, [audit.mainDeckPool, minDebuts, minSupports, requiredSubtype, requiredColor, simSeed]);

  // Deal fresh opening hand whenever modal opens or deck scope toggles
  useEffect(() => {
    if (!open) return;
    const shuffled = shuffleDeckInstances(audit.mainDeckPool);
    setShuffledDeck(shuffled);
    setDrawnCount(Math.min(7, shuffled.length));
  }, [open, audit.mainDeckPool]);

  if (!open) return null;

  const dealNewHand = () => {
    const shuffled = shuffleDeckInstances(audit.mainDeckPool);
    setShuffledDeck(shuffled);
    setDrawnCount(Math.min(7, shuffled.length));
  };

  const drawOneCard = () => {
    setDrawnCount((prev) => Math.min(shuffledDeck.length, prev + 1));
  };

  const hand = shuffledDeck.slice(0, drawnCount);
  const remainingCount = Math.max(0, shuffledDeck.length - drawnCount);
  const handDebuts = hand.filter((c) => c.isDebut).length;
  const handSupports = hand.filter((c) => c.variant.cardType === 'support').length;
  const handHolomems = hand.filter((c) => c.variant.cardType === 'holomem').length;

  const bloomBars = [
    { label: 'Debut', count: audit.bloomCounts.debut, tone: 'text-sky-500' },
    { label: '1st Bloom', count: audit.bloomCounts.first, tone: 'text-indigo-500' },
    { label: '2nd Bloom', count: audit.bloomCounts.second, tone: 'text-violet-500' },
    { label: 'Buzz', count: audit.bloomCounts.buzz, tone: 'text-amber-500' },
    { label: 'Spot', count: audit.bloomCounts.spot, tone: 'text-teal-500' },
    { label: 'Support', count: audit.supportCount, tone: 'text-emerald-500' },
  ];
  const maxBar = Math.max(1, ...bloomBars.map((b) => b.count));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-xs p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${folderName} Deck Legality & Playtest Inspector`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-4xl flex-col rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className={`h-5 w-5 shrink-0 ${
                  audit.isTournamentLegal
                    ? 'text-emerald-500'
                    : 'text-amber-500'
                }`}
              />
              <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
                {folderName} · Deck Inspector
              </h2>
            </div>
            <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Oshi {audit.oshiCount}/1 · Main {audit.mainDeckCount}/50 · Cheer {audit.cheerCount}/20
              {audit.wishlistedCopies > 0 && ` (incl. ${audit.wishlistedCopies} wishlisted)`}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {hasWishlist && (
              <button
                type="button"
                onClick={() => setIncludeWishlist((v) => !v)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  includeWishlist
                    ? 'border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {includeWishlist ? 'Full Plan (Owned + Wish)' : 'Owned Only'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Deck Inspector"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-6 py-2">
          <button
            type="button"
            onClick={() => setActiveTab('legality')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'legality'
                ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Legality & Deck Curve</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('playtest')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'playtest'
                ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Dices className="h-3.5 w-3.5" />
            <span>Opening Hand Playtest</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'legality' ? (
            <>
              {/* Overall Banner */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  audit.isTournamentLegal
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {audit.isTournamentLegal ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                  )}
                  <div>
                    <div className="font-semibold">
                      {audit.isTournamentLegal
                        ? 'Tournament Legal Hololive OCG Deck'
                        : 'Deck Needs Adjustments Before Play'}
                    </div>
                    <div className="text-[11px] opacity-90">
                      Requires 1 Oshi, 50 Main Deck (Holomem + Support), 20 Cheer, max 4 copies per non-Cheer card number, and Debut Holomem.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('playtest')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <Dices className="h-3.5 w-3.5" />
                  <span>Test Opening Hand</span>
                </button>
              </div>

              {/* Rules Checklist */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {audit.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 text-xs"
                  >
                    {chk.status === 'pass' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : chk.status === 'warn' ? (
                      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-950 dark:text-white">
                          {chk.label}
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            chk.status === 'pass'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : chk.status === 'warn'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {chk.summary}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        {chk.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Copy Limit Violations Detail */}
              {audit.copyLimitViolations.length > 0 && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/[0.06] p-4 space-y-2">
                  <h3 className="text-xs font-bold text-rose-700 dark:text-rose-300">
                    Cards Exceeding 4-Copy Limit (Across All Rarities)
                  </h3>
                  <div className="divide-y divide-rose-500/20 text-xs">
                    {audit.copyLimitViolations.map((v) => (
                      <div
                        key={v.cardNumber}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <div>
                          <span className="font-mono font-semibold text-slate-900 dark:text-white">
                            {v.cardNumber}
                          </span>
                          <span className="ml-2 text-slate-700 dark:text-slate-300">
                            {v.nameEn}
                          </span>
                          <span className="ml-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            ({v.variantsSummary})
                          </span>
                        </div>
                        <span className="font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                          {v.totalQty} / 4 max
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Main Deck Bloom & Support Ratio */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-xs font-bold text-slate-950 dark:text-white">
                      Main Deck Curve ({audit.mainDeckCount})
                    </h3>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {audit.holomemCount} Holomem · {audit.supportCount} Support
                    </span>
                  </div>
                  <div className="space-y-2">
                    {bloomBars.map((bar) => (
                      <div key={bar.label} className="flex items-center gap-2.5 text-xs">
                        <span className="w-20 text-slate-600 dark:text-slate-400 shrink-0">
                          {bar.label}
                        </span>
                        <progress
                          value={bar.count}
                          max={maxBar}
                          aria-label={`${bar.label}: ${bar.count}`}
                          className={`holo-meter flex-1 h-2 rounded-full ${bar.tone}`}
                        />
                        <span className="w-7 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          {bar.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Support Breakdown + Colors */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-4">
                  <div>
                    <h3 className="font-display text-xs font-bold text-slate-950 dark:text-white mb-2">
                      Support Subtypes ({audit.supportCount})
                    </h3>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-[11px]">
                      {(
                        [
                          ['Limited', audit.supportCounts.limited],
                          ['Fan', audit.supportCounts.fan],
                          ['Mascot', audit.supportCounts.mascot],
                          ['Event', audit.supportCounts.event],
                          ['Tool', audit.supportCounts.tool],
                          ['Item', audit.supportCounts.item],
                          ['Staff', audit.supportCounts.staff],
                        ] as const
                      ).map(([label, qty]) => (
                        <div
                          key={label}
                          className="flex items-center justify-between text-slate-600 dark:text-slate-400"
                        >
                          <span>{label}</span>
                          <span className="font-bold tabular-nums text-slate-950 dark:text-white">
                            {qty}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {audit.colorCounts.length > 0 && (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                      <h3 className="font-display text-xs font-bold text-slate-950 dark:text-white mb-2">
                        Color Composition (Main + Cheer)
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {audit.colorCounts.map((c) => (
                          <span
                            key={c.color}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 font-mono text-[11px] tabular-nums"
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                COLOR_DOT_STYLES[c.color] || 'bg-slate-400'
                              }`}
                            />
                            <span>{COLOR_LABELS[c.color] || c.color}</span>
                            <span className="font-bold text-slate-950 dark:text-white">
                              {c.count}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* OPENING HAND PLAYTEST TAB */
            <div className="space-y-4">
              {audit.mainDeckPool.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Add Holomem and Support cards to this deck folder (owned or wishlisted) to simulate an opening 7-card hand.
                </div>
              ) : (
                <>
                  {/* Playtest Controls & Hand Diagnostics */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                      <div>
                        <span className="text-slate-500">Hand: </span>
                        <span className="font-bold text-slate-950 dark:text-white">
                          {hand.length} cards
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Debuts: </span>
                        <span
                          className={`font-bold ${
                            handDebuts > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {handDebuts}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Holomem / Sup.: </span>
                        <span className="font-bold text-slate-950 dark:text-white">
                          {handHolomems} / {handSupports}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Library: </span>
                        <span className="font-bold text-slate-700 dark:text-slate-300">
                          {remainingCount} left
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={dealNewHand}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Mulligan / Redraw 7</span>
                      </button>
                      <button
                        type="button"
                        disabled={remainingCount === 0}
                        onClick={drawOneCard}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Draw +1</span>
                      </button>
                    </div>
                  </div>

                  {handDebuts === 0 && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                      <span>
                        No Debut Holomem in this opening 7 — in Hololive OCG you must reveal &amp; mulligan if you have 0 Debuts.
                      </span>
                    </div>
                  )}

                  {/* Drawn Hand Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-3">
                    {hand.map((card, idx) => (
                      <button
                        key={card.instanceId}
                        type="button"
                        onClick={() => onSelectCard(card.variant)}
                        className={`group flex flex-col rounded-xl border overflow-hidden text-left transition-colors cursor-pointer ${
                          card.isDebut
                            ? 'border-sky-500/60 bg-sky-500/[0.04]'
                            : card.isWishlisted
                            ? 'border-dashed border-rose-500/50 bg-rose-500/[0.04]'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70'
                        }`}
                      >
                        <div className="relative aspect-[5/7] w-full overflow-hidden bg-slate-100 dark:bg-slate-950">
                          <CardImage
                            variant={card.variant}
                            preferredLang={card.edition === 'EN' ? 'en' : preferredLang}
                            className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
                          />
                          <span className="absolute left-1.5 top-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                            #{idx + 1}
                          </span>
                          <div className="pointer-events-none absolute right-1.5 top-1.5 flex flex-col items-end gap-0.5">
                            <RarityBadge rarity={card.variant.rarity} size="xs" variant="solid" />
                            <EditionBadge edition={card.edition} size="xs" variant="solid" />
                          </div>
                        </div>
                        <div className="p-2">
                          <div className="truncate text-[11px] font-semibold text-slate-950 dark:text-white">
                            {card.variant.nameEn}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {card.isDebut
                              ? 'Debut'
                              : card.variant.bloomLevel || card.variant.cardTypeLabel}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Color & Subtype 1,000-Hand Mulligan Target Simulator */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <BarChart3 className="h-4 w-4 text-sky-500" />
                          <h3 className="font-display text-xs font-bold text-slate-950 dark:text-white">
                            Opening 7 Mulligan Target Simulator (1,000 Hands)
                          </h3>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Simulate 1,000 random opening hands from your {audit.mainDeckPool.length}-card Main Deck against custom setup conditions.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSimSeed((s) => s + 1)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-600 hover:text-white px-3 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Run 1,000 Hands</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="block font-semibold text-slate-700 dark:text-slate-300">
                          Min Debuts
                        </span>
                        <select
                          value={minDebuts}
                          onChange={(e) => setMinDebuts(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:text-white"
                        >
                          <option value={0}>0+ Debuts (Ignore)</option>
                          <option value={1}>1+ Debut (Legal Opener)</option>
                          <option value={2}>2+ Debuts</option>
                          <option value={3}>3+ Debuts</option>
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="block font-semibold text-slate-700 dark:text-slate-300">
                          Min Support Cards
                        </span>
                        <select
                          value={minSupports}
                          onChange={(e) => setMinSupports(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:text-white"
                        >
                          <option value={0}>0+ Support (Any)</option>
                          <option value={1}>1+ Support</option>
                          <option value={2}>2+ Support</option>
                          <option value={3}>3+ Support</option>
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="block font-semibold text-slate-700 dark:text-slate-300">
                          Require Support Subtype
                        </span>
                        <select
                          value={requiredSubtype}
                          onChange={(e) =>
                            setRequiredSubtype(e.target.value as SupportSubtypeFilter)
                          }
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-950 dark:text-white"
                        >
                          {SUBTYPE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="block font-semibold text-slate-700 dark:text-slate-300">
                          Require Card Color
                        </span>
                        <select
                          value={requiredColor}
                          onChange={(e) => setRequiredColor(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-950 dark:text-white"
                        >
                          <option value="all">Any Color</option>
                          {deckColors.map((col) => (
                            <option key={col} value={col}>
                              {COLOR_LABELS[col] || col}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {/* Simulation Odds Readout */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5">
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Combined Target Hit Rate
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span
                            className={`font-mono text-2xl font-bold tabular-nums ${
                              simResult.combinedPassPct >= 75
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : simResult.combinedPassPct >= 50
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {simResult.combinedPassPct.toFixed(1)}%
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            ({Math.round((simResult.combinedPassPct / 100) * simResult.trialsRun)}/
                            {simResult.trialsRun} hands)
                          </span>
                        </div>
                        <progress
                          value={simResult.combinedPassPct}
                          max={100}
                          aria-label={`Combined target hit rate ${simResult.combinedPassPct.toFixed(1)} percent`}
                          className={`holo-meter w-full h-2 rounded-full ${
                            simResult.combinedPassPct >= 75
                              ? 'text-emerald-500'
                              : simResult.combinedPassPct >= 50
                              ? 'text-sky-500'
                              : 'text-amber-500'
                          }`}
                        />
                      </div>

                      <div className="md:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs tabular-nums">
                        <div>
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            {minDebuts}+ Debuts
                          </div>
                          <div className="mt-0.5 font-bold text-slate-950 dark:text-white">
                            {simResult.debutPassPct.toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Avg {simResult.avgDebuts.toFixed(2)}/hand
                          </div>
                        </div>

                        <div>
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            Forced Mulligan
                          </div>
                          <div
                            className={`mt-0.5 font-bold ${
                              simResult.forcedMulliganPct <= 15
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {simResult.forcedMulliganPct.toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-slate-500">0 Debuts in 7</div>
                        </div>

                        <div>
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            {requiredSubtype === 'all'
                              ? `${minSupports}+ Support`
                              : `${SUBTYPE_OPTIONS.find((s) => s.id === requiredSubtype)?.label} Hit`}
                          </div>
                          <div className="mt-0.5 font-bold text-slate-950 dark:text-white">
                            {requiredSubtype === 'all'
                              ? `${simResult.supportPassPct.toFixed(1)}%`
                              : `${simResult.subtypePassPct.toFixed(1)}%`}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {requiredSubtype === 'all' ? 'Support count' : '1+ in opening 7'}
                          </div>
                        </div>

                        <div>
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            {requiredColor === 'all'
                              ? 'Color Target'
                              : `${COLOR_LABELS[requiredColor] || requiredColor} Hit`}
                          </div>
                          <div className="mt-0.5 font-bold text-slate-950 dark:text-white">
                            {simResult.colorPassPct.toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {requiredColor === 'all' ? 'Any color' : '1+ in opening 7'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
