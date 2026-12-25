import {
  ArrowLeftRight,
  BookOpen,
  Briefcase,
  Heart,
  ImageDown,
  ImageOff,
  LayoutDashboard,
  Minimize2,
  Shield,
  SlidersHorizontal,
  Store,
  type LucideIcon,
} from 'lucide-react';
import { useCurrency, type ActionEditionMode } from '../context/CurrencyContext';
import { useImageCache } from '../context/ImageCacheContext';
import type { ActiveTab, AuthUserInfo, ExchangeRates, ListingOwnerRole } from '../types';
import { CurrencySelector } from './CurrencySelector';
import { RoleBadge } from './RoleBadge';

function ActionEditionSelector() {
  const { actionEdition, setActionEdition } = useCurrency();
  const options: Array<{ id: ActionEditionMode; label: string; title: string }> = [
    { id: 'mix', label: 'Mix Mode', title: 'Default: show both JP & EN cards with your saved display currencies' },
    { id: 'JP', label: 'JP', title: 'JP Mode: show JP cards (defaults to JPY with IDR subtitle, customizable)' },
    { id: 'EN', label: 'EN', title: 'EN Mode: show EN cards (defaults to USD with IDR subtitle, customizable)' },
  ];

  return (
    <div
      role="group"
      aria-label="Global edition mode selector"
      className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 text-xs"
    >
      {options.map((opt) => {
        const isActive = actionEdition === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            title={opt.title}
            onClick={() => setActionEdition(opt.id)}
            className={`rounded-md px-2 py-1 font-mono font-semibold transition-colors cursor-pointer ${
              isActive
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface TopNavProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  rates: ExchangeRates;
  authUser: AuthUserInfo | null;
  onOpenRates: () => void;
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  mobileLabel: string;
  icon: LucideIcon;
}> = [
  { id: 'overview', label: 'Overview', mobileLabel: 'Overview', icon: LayoutDashboard },
  { id: 'market', label: 'Market', mobileLabel: 'Market', icon: Store },
  { id: 'portfolio', label: 'Portfolio', mobileLabel: 'Portfolio', icon: Briefcase },
  { id: 'wishlist', label: 'Wishlist', mobileLabel: 'Wishlist', icon: Heart },
  { id: 'trade', label: 'WTS / WTB', mobileLabel: 'Trade', icon: ArrowLeftRight },
  { id: 'guide', label: 'Guide', mobileLabel: 'Guide', icon: BookOpen },
];

export function TopNav({
  activeTab,
  onTabChange,
  rates,
  authUser,
  onOpenRates,
}: TopNavProps) {
  const { imageLoadMode, imageQuality, openNetworkModal } = useImageCache();

  const usShort =
    rates.usRate >= 1000
      ? `${(rates.usRate / 1000).toFixed(rates.usRate % 1000 === 0 ? 0 : 1)}k`
      : String(rates.usRate);

  const initials = authUser?.displayName
    ? authUser.displayName.trim().slice(0, 1).toUpperCase()
    : '';

  const currentRole: ListingOwnerRole = authUser
    ? authUser.role === 'admin'
      ? 'admin'
      : 'user'
    : 'guest';

  const navItems =
    authUser?.role === 'admin'
      ? [
          ...NAV_ITEMS,
          { id: 'admin' as ActiveTab, label: 'Admin', mobileLabel: 'Admin', icon: Shield },
        ]
      : NAV_ITEMS;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 sm:gap-6 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => onTabChange('overview')}
            className="font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-sm"
          >
            Holick
          </button>

          {/* Zone 2: Clean single-line text nav links (Desktop / Tablet) */}
          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`relative py-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                    isActive
                      ? 'text-slate-950 dark:text-white font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-600 dark:bg-sky-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Currency Picker + Action Edition + Image Mode Toggle + Account & Rates Drawer */}
          <div className="flex items-center gap-2 shrink-0">
            <ActionEditionSelector />
            <CurrencySelector variant="topnav" align="right" />

            <button
              type="button"
              onClick={openNetworkModal}
              title="Change image loading mode (Download All / Stream / No Images) and compression quality"
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                imageLoadMode === 'none'
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : imageQuality === 'compressed'
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-400'
              }`}
            >
              {imageLoadMode === 'none' ? (
                <ImageOff className="h-3.5 w-3.5 shrink-0" />
              ) : imageQuality === 'compressed' ? (
                <Minimize2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ImageDown className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {imageLoadMode === 'none'
                  ? 'Img: Off'
                  : imageQuality === 'compressed'
                    ? 'Img: Compressed'
                    : 'Img: Full'}
              </span>
              <span className="sm:hidden">
                {imageLoadMode === 'none'
                  ? 'Off'
                  : imageQuality === 'compressed'
                    ? 'Low'
                    : 'Full'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenRates}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 px-3 sm:px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1120]"
            >
              {authUser ? (
                authUser.photoUrl ? (
                  <img
                    src={authUser.photoUrl}
                    alt={authUser.displayName}
                    referrerPolicy="no-referrer"
                    className="h-4 w-4 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/20 dark:bg-slate-950/20 text-[10px] font-bold shrink-0">
                    {initials}
                  </span>
                )
              ) : (
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="font-mono tabular-nums">
                ¥×{rates.jpRate} · $×{usShort}
              </span>
              <span className="hidden sm:inline-flex items-center border-l border-white/30 dark:border-slate-950/25 pl-2">
                <RoleBadge role={currentRole} size="xs" tone="inverted" />
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Thumb-Zone Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 inset-x-0 z-40 flex md:hidden items-stretch justify-around border-t border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-1 min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'text-sky-600 dark:text-sky-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isActive && (
                <span className="absolute inset-x-2 top-0 h-0.5 rounded-full bg-sky-600 dark:bg-sky-400" />
              )}
              <Icon className="h-4 w-4 shrink-0" />
              <span className="leading-none truncate max-w-full">
                {item.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
