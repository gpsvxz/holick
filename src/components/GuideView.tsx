import { useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Briefcase,
  CloudUpload,
  Heart,
  ImageOff,
  Layers,
  SlidersHorizontal,
  Store,
} from 'lucide-react';
import { BUNDLED_HOLOARCHIVE_DATA } from '../data/holoArchive';
import type {
  ActiveTab,
  CardCondition,
  CardEdition,
  CardVariant,
  ExchangeRates,
  PortfolioFolder,
  PortfolioItem,
} from '../types';
import { HoloArchiveDecksView } from './HoloArchiveDecksView';

interface GuideViewProps {
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenRates: () => void;
  onOpenImageSettings: () => void;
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

const QUICK_STEPS = [
  {
    step: '01',
    title: 'Set Your IDR Exchange Rates',
    desc: 'Open the top-right rates button to customize your ¥ (Yuyu-tei JP) and $ (TCGplayer EN) conversion rates, choose dark/light theme, and pick your default JP or EN preference.',
  },
  {
    step: '02',
    title: 'Browse Market & Track Copies',
    desc: 'Use the Market tab to search cards by name, set, rarity, color, or JP/EN release. Click + Add on any card to track it, then adjust the exact copy count inline with - / +.',
  },
  {
    step: '03',
    title: 'Organize Portfolio Folders & Decks',
    desc: 'Group cards into Unfoldered (pile), Sold, or custom Deck Mode folders split by Oshi, Holomem, Support, and Cheer. Open any card to add or edit copies across multiple folders.',
  },
  {
    step: '04',
    title: 'Post & Browse WTS / WTB / WTT',
    desc: 'Create Buy, Sell, Trade, or Rp 0 Giveaway listings with locked exchange rates, mandatory contact info, COD or Delivery options, and see how many collectors show interest.',
  },
];

export function GuideView({
  onNavigateTab,
  onOpenRates,
  onOpenImageSettings,
  variants,
  portfolio,
  folders,
  rates,
  preferredLang,
  onSelectCard,
  onImportToPortfolio,
  onImportAsWishlist,
  onShowToast,
}: GuideViewProps) {
  const [subTab, setSubTab] = useState<'guide' | 'holoarchive'>('guide');

  return (
    <div className={`space-y-6 mx-auto ${subTab === 'holoarchive' ? 'max-w-7xl' : 'max-w-5xl'}`}>
      {/* Sub-tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div
          role="tablist"
          aria-label="Guide sections"
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'guide'}
            onClick={() => setSubTab('guide')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'guide'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>User Guide</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'holoarchive'}
            onClick={() => setSubTab('holoarchive')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'holoarchive'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>HoloArchive Deck</span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                subTab === 'holoarchive'
                  ? 'bg-white/20 text-white'
                  : 'bg-purple-500/10 text-purple-700 dark:text-purple-300'
              }`}
            >
              {BUNDLED_HOLOARCHIVE_DATA.recipes.length}
            </span>
          </button>
        </div>
      </div>

      {subTab === 'holoarchive' ? (
        <HoloArchiveDecksView
          variants={variants}
          portfolio={portfolio}
          folders={folders}
          rates={rates}
          preferredLang={preferredLang}
          onSelectCard={onSelectCard}
          onImportToPortfolio={onImportToPortfolio}
          onImportAsWishlist={onImportAsWishlist}
          onShowToast={onShowToast}
        />
      ) : (
        <div className="space-y-8">
          {/* Header */}
          <section className="border-b border-slate-200 dark:border-slate-800 pb-6 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-600 dark:text-sky-400">
              <BookOpen className="h-4 w-4" />
              <span>Holick User Guide</span>
            </div>
            <h1
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              How to Use Holick
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              Everything you need to track live Hololive OCG prices in IDR, manage multi-folder
              collections and decklists, and post safely on the community trade board.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setSubTab('holoarchive')}
                className="inline-flex items-center gap-2 rounded-lg border border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20 px-3.5 py-2 text-xs font-semibold text-purple-700 dark:text-purple-300 transition-colors cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Browse HoloArchive Deck Recipes ({BUNDLED_HOLOARCHIVE_DATA.recipes.length} decks)</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>

          {/* 4-Step Quick Start */}
          <section aria-label="Quick Start Steps" className="space-y-4">
            <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
              Quick Start
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {QUICK_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-2"
                >
                  <div className="font-mono text-xs font-bold text-sky-600 dark:text-sky-400">
                    {item.step}.
                  </div>
                  <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Feature Instructions */}
          <section aria-label="Feature Instructions" className="space-y-4">
            <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
              Feature Breakdown
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Market */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-950 dark:text-white">
                    <Store className="h-4 w-4 text-sky-500 shrink-0" />
                    <span>Market Explorer &amp; JP / EN Pricing</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed list-disc pl-4">
                    <li>
                      Search by English name, Japanese name, card code (e.g. <span className="font-mono">hBP01-001</span>), set, rarity, color, or JP/EN edition.
                    </li>
                    <li>
                      When filtering or viewing JP or EN, the opposite market price dims automatically so you can read your target edition at a glance.
                    </li>
                    <li>
                      Switch between Grid and Table view, edit owned amounts inline with <span className="font-mono">- / +</span>, or click any card to view its price history chart and manage copies per folder.
                    </li>
                  </ul>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('market')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Open Market</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Portfolio & Wishlist */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-950 dark:text-white">
                    <Briefcase className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Portfolio Folders &amp; Wishlist</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed list-disc pl-4">
                    <li>
                      <strong>Unfoldered</strong> starts in Pile mode for loose binders, while <strong>Sold</strong> tracks cards you sold without inflating your active portfolio value.
                    </li>
                    <li>
                      Create custom folders in <strong>Deck Mode</strong> to split cards into Oshi, Holomem, Support, and Cheer, or import decks directly from DeckLog, Starter Decks, or JSON/CSV.
                    </li>
                    <li>
                      Click any card to add copies into multiple folders independently—both for your owned Portfolio and your Wishlist.
                    </li>
                  </ul>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigateTab('portfolio')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Open Portfolio</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('wishlist')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Heart className="h-3.5 w-3.5 text-rose-500" />
                    <span>Wishlist</span>
                  </button>
                </div>
              </div>

              {/* Trade Board */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-950 dark:text-white">
                    <ArrowLeftRight className="h-4 w-4 text-violet-500 shrink-0" />
                    <span>WTS / WTB / WTT &amp; Giveaway Board</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed list-disc pl-4">
                    <li>
                      Listing prices are locked at the exchange rate used when published, so changing viewer rates never alters a seller&apos;s posted price.
                    </li>
                    <li>
                      Set custom card prices (or Rp 0 to publish as a <strong>Giveaway</strong>), choose COD meetup or Delivery services, add your contact handle, and set an expiry up to 1 year.
                    </li>
                    <li>
                      Tap <strong>Show Interest</strong> on any active listing to let sellers know how many collectors are interested, or use <strong>Copy Post</strong> to share a direct link.
                    </li>
                  </ul>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('trade')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Open WTS / WTB</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Data Saver, Images & Accounts */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-950 dark:text-white">
                    <CloudUpload className="h-4 w-4 text-amber-500 shrink-0" />
                    <span>Image Data-Saver, Guest Mode &amp; Cloud Sync</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed list-disc pl-4">
                    <li>
                      Use the <strong>Img</strong> toggle in the top header anytime to switch between <strong>No Images</strong>, <strong>Max Compressed</strong>, or <strong>Full Scale</strong> artwork—great for mobile data.
                    </li>
                    <li>
                      Use Holick right away as a <strong>Guest</strong> (saved in your browser with JSON export backups), or sign in with Google to sync across devices and edit your own trade posts.
                    </li>
                    <li>
                      When signing in on a browser with existing local data, choose whether to upload it to your account or keep it separate as Guest data.
                    </li>
                  </ul>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenImageSettings}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ImageOff className="h-3.5 w-3.5 text-amber-500" />
                    <span>Image Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenRates}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-sky-500" />
                    <span>Rates &amp; Account</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

