import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Coins } from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import { CURRENCY_META, type CurrencyCode } from '../utils/pricing';

interface CurrencySelectorProps {
  variant?: 'topnav' | 'inline';
  align?: 'left' | 'right';
}

const ALL_CURRENCIES: CurrencyCode[] = ['idr', 'jpy', 'usd'];

export function CurrencySelector({
  variant = 'inline',
  align = 'right',
}: CurrencySelectorProps) {
  const {
    prefs,
    orderedCurrencies,
    actionEdition,
    setPrimaryCurrency,
    toggleCurrencyVisibility,
    selectOnlyCurrency,
    showAllCurrencies,
  } = useCurrency();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeCount = orderedCurrencies.length;
  const triggerSummary =
    activeCount === 1
      ? CURRENCY_META[orderedCurrencies[0]].shortLabel
      : orderedCurrencies.map((c) => CURRENCY_META[c].symbol).join(' · ');

  const isAllOn = activeCount === 3;

  return (
    <div ref={rootRef} className="relative inline-block shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Choose which currencies show up across the page"
        className={
          variant === 'topnav'
            ? 'inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400'
            : 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400'
        }
      >
        <Coins className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
        {variant === 'inline' && (
          <span className="hidden sm:inline text-slate-500 dark:text-slate-400 font-medium">
            Currency:
          </span>
        )}
        <span className="font-mono font-bold tabular-nums">{triggerSummary}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Currency display options"
          className={`absolute top-full mt-2 z-50 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-3.5 shadow-xl space-y-3 ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          <div>
            <div className="text-xs font-bold text-slate-950 dark:text-white">
              Display Currencies
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {actionEdition !== 'mix'
                ? `Customizing prices for ${actionEdition} Mode. Switching back to Mix Mode restores your default selection.`
                : 'Choose which currencies appear on the page.'}
            </p>
          </div>

          {/* Multi-select toggles */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Show on Page
            </div>
            <div className="space-y-1">
              {ALL_CURRENCIES.map((code) => {
                const meta = CURRENCY_META[code];
                const isVisible = prefs.visible[code];
                const isOnlyOne = isVisible && activeCount === 1;
                const isPrimary = prefs.primary === code;

                return (
                  <div
                    key={code}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                      isVisible
                        ? 'border-sky-500/40 bg-sky-500/5 dark:bg-sky-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 opacity-75'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isOnlyOne}
                      onClick={() => toggleCurrencyVisibility(code)}
                      title={
                        isOnlyOne
                          ? 'At least one currency must stay visible'
                          : isVisible
                          ? `Hide ${meta.shortLabel}`
                          : `Show ${meta.shortLabel}`
                      }
                      className={`flex flex-1 items-center gap-2 text-left text-xs ${
                        isOnlyOne ? 'cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border transition-colors shrink-0 ${
                          isVisible
                            ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                        }`}
                      >
                        {isVisible && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {meta.shortLabel}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {code === 'idr' ? 'Rupiah' : code === 'jpy' ? 'Yen' : 'Dollar'}
                      </span>
                    </button>

                    {isVisible && (
                      <button
                        type="button"
                        onClick={() => setPrimaryCurrency(code)}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors shrink-0 cursor-pointer ${
                          isPrimary
                            ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                        }`}
                        title={`Set ${meta.shortLabel} as main headline price`}
                      >
                        {isPrimary ? 'Main' : 'Set Main'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Quick 1-click presets */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Quick Switch
            </div>
            <div className="grid grid-cols-4 gap-1">
              {ALL_CURRENCIES.map((code) => {
                const onlyThis = activeCount === 1 && prefs.visible[code];
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      selectOnlyCurrency(code);
                      setOpen(false);
                    }}
                    className={`rounded-md border px-1.5 py-1.5 text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                      onlyThis
                        ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {code === 'idr' ? 'IDR' : code === 'jpy' ? '¥ Only' : '$ Only'}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  showAllCurrencies();
                  setOpen(false);
                }}
                className={`rounded-md border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  isAllOn
                    ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                All 3
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
