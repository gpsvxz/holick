import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

export const FOLDER_TOOLTIPS = {
  allActive:
    'Combined view of all active collection folders. Automatically excludes Sold, Support Staples, and Proxy folders from owned counts and total value.',
  unfoldered:
    'Default catch-all folder for cards not assigned to a deck or pile. Cards added quickly from Market Catalog land here.',
  staples:
    'Reusable template core of common Support/Trainer cards. Never counted as owned cards or added to portfolio value until imported into a folder.',
  sold:
    'Archive for cards you have sold. Excluded from active portfolio valuation, total owned counts, Market Catalog owned badges, and trade surplus.',
  proxy:
    'Proxy mode: Cards inside a Proxy folder act as playtest stand-ins. They do not count as owned cards, are excluded from portfolio prices, and do not show as owned in the Market Catalog.',
} as const;

interface HelpTooltipProps {
  text: string;
  label?: string;
  className?: string;
  iconClassName?: string;
}

/**
 * Portal-rendered hover/focus/click tooltip that never clips inside
 * overflow-hidden sidebars, scrolled drawers, or cards.
 */
export function HelpTooltip({
  text,
  label = 'More info',
  className = '',
  iconClassName = 'h-3.5 w-3.5',
}: HelpTooltipProps) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'top' | 'bottom' }>(
    { top: 0, left: 0, placement: 'top' }
  );

  useEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const showBelow = rect.top < 110;
      const clampedLeft = Math.min(
        Math.max(rect.left + rect.width / 2, 136),
        window.innerWidth - 136
      );
      setCoords({
        top: showBelow ? rect.bottom + 8 : rect.top - 8,
        left: clampedLeft,
        placement: showBelow ? 'bottom' : 'top',
      });
    };
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open]);

  return (
    <>
      <span
        ref={triggerRef}
        role="button"
        tabIndex={0}
        aria-label={label}
        title={text}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            setOpen((v) => !v);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className={`inline-flex items-center justify-center rounded-full text-slate-400 hover:text-sky-500 dark:hover:text-sky-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-help shrink-0 ${className}`}
      >
        <Info className={iconClassName} />
      </span>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              top: coords.top,
              left: coords.left,
              transform:
                coords.placement === 'top'
                  ? 'translate(-50%, -100%)'
                  : 'translate(-50%, 0)',
            }}
            className="pointer-events-none fixed z-[100] w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-800 px-3 py-2 text-[11px] font-normal leading-relaxed text-slate-100 shadow-xl"
          >
            {text}
          </div>,
          document.body
        )}
    </>
  );
}
