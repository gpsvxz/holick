import { useId } from 'react';
import type { CardEdition, CardVariant } from '../types';

export type RarityBadgeSize = 'xs' | 'sm' | 'md';
export type BadgeStyleVariant = 'solid' | 'tinted';

interface RarityVisualSpec {
  solid: string;
  tinted: string;
  label: string;
}

const RARITY_SPECS: Record<string, RarityVisualSpec> = {
  SEC: {
    solid:
      'bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-300 text-slate-950 border-amber-200 shadow-sm shadow-amber-500/30',
    tinted:
      'bg-amber-400/20 text-amber-900 dark:text-amber-300 border-amber-500/60',
    label: 'Secret Rare',
  },
  OUR: {
    solid:
      'bg-gradient-to-r from-amber-400 to-rose-400 text-slate-950 border-amber-200 shadow-sm shadow-amber-500/30',
    tinted:
      'bg-amber-500/20 text-amber-900 dark:text-amber-200 border-amber-500/60',
    label: 'Oshi Ultra Rare',
  },
  UR: {
    solid:
      'bg-fuchsia-600 text-white border-fuchsia-300/80 shadow-sm shadow-fuchsia-600/30',
    tinted:
      'bg-fuchsia-500/15 text-fuchsia-800 dark:text-fuchsia-300 border-fuchsia-500/50',
    label: 'Ultra Rare',
  },
  HR: {
    solid:
      'bg-pink-600 text-white border-pink-300/80 shadow-sm shadow-pink-600/30',
    tinted:
      'bg-pink-500/15 text-pink-800 dark:text-pink-300 border-pink-500/50',
    label: 'Holo Rare',
  },
  OSR: {
    solid:
      'bg-purple-600 text-white border-purple-300/80 shadow-sm shadow-purple-600/30',
    tinted:
      'bg-purple-500/15 text-purple-800 dark:text-purple-300 border-purple-500/50',
    label: 'Oshi Super Rare',
  },
  SY: {
    solid:
      'bg-indigo-600 text-white border-indigo-300/80 shadow-sm shadow-indigo-600/30',
    tinted:
      'bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border-indigo-500/50',
    label: 'Special Yell / Cheer',
  },
  SR: {
    solid:
      'bg-violet-600 text-white border-violet-300/80 shadow-sm shadow-violet-600/30',
    tinted:
      'bg-violet-500/15 text-violet-800 dark:text-violet-300 border-violet-500/50',
    label: 'Super Rare',
  },
  RR: {
    solid:
      'bg-sky-600 text-white border-sky-300/80 shadow-sm shadow-sky-600/30',
    tinted:
      'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/50',
    label: 'Double Rare',
  },
  OC: {
    solid:
      'bg-teal-600 text-white border-teal-300/80 shadow-sm',
    tinted:
      'bg-teal-500/15 text-teal-800 dark:text-teal-300 border-teal-500/50',
    label: 'Oshi Common',
  },
  R: {
    solid:
      'bg-emerald-600 text-white border-emerald-300/80 shadow-sm',
    tinted:
      'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/50',
    label: 'Rare',
  },
  S: {
    solid:
      'bg-cyan-600 text-white border-cyan-300/80 shadow-sm',
    tinted:
      'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border-cyan-500/50',
    label: 'Special Parallel',
  },
  P: {
    solid:
      'bg-orange-600 text-white border-orange-300/80 shadow-sm',
    tinted:
      'bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-500/50',
    label: 'Promo',
  },
  U: {
    solid:
      'bg-slate-700 text-white border-slate-500/80 shadow-sm',
    tinted:
      'bg-slate-500/15 text-slate-800 dark:text-slate-200 border-slate-400/60 dark:border-slate-600',
    label: 'Uncommon',
  },
  C: {
    solid:
      'bg-slate-800 text-slate-100 border-slate-600/80 shadow-sm',
    tinted:
      'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700',
    label: 'Common',
  },
};

const DEFAULT_RARITY_SPEC: RarityVisualSpec = {
  solid: 'bg-slate-800 text-white border-slate-600 shadow-sm',
  tinted:
    'bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700',
  label: 'Card Rarity',
};

const SIZE_CLASSES: Record<RarityBadgeSize, string> = {
  xs: 'px-1.5 py-0.5 text-[10px] leading-none',
  sm: 'px-1.5 py-0.5 text-[11px] leading-none',
  md: 'px-2 py-1 text-xs leading-none',
};

const FLAG_SIZE_CLASSES: Record<RarityBadgeSize, string> = {
  xs: 'h-3.5 w-[21px]',
  sm: 'h-4 w-6',
  md: 'h-[18px] w-[27px]',
};

const INLINE_FLAG_SIZE_CLASSES: Record<RarityBadgeSize, string> = {
  xs: 'h-3 w-[18px]',
  sm: 'h-3.5 w-[21px]',
  md: 'h-4 w-6',
};

export function JapanFlagIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 16"
      aria-hidden="true"
      className={`block shrink-0 ${className}`}
    >
      <rect width="24" height="16" fill="#FFFFFF" />
      <circle cx="12" cy="8" r="4.6" fill="#BC002D" />
    </svg>
  );
}

export function UsUkFlagIcon({ className = '' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const ukClipId = `uk-half-${uid}`;
  const usClipId = `us-half-${uid}`;
  return (
    <svg
      viewBox="0 0 24 16"
      aria-hidden="true"
      className={`block shrink-0 ${className}`}
    >
      <defs>
        <clipPath id={ukClipId}>
          <polygon points="0,0 24,0 0,16" />
        </clipPath>
        <clipPath id={usClipId}>
          <polygon points="24,0 24,16 0,16" />
        </clipPath>
      </defs>

      {/* Top-Left Half: UK Union Jack */}
      <g clipPath={`url(#${ukClipId})`}>
        <rect width="24" height="16" fill="#012169" />
        <path d="M0,0 L24,16 M24,0 L0,16" stroke="#FFFFFF" strokeWidth="3.2" />
        <path d="M0,0 L24,16 M24,0 L0,16" stroke="#C8102E" strokeWidth="1.6" />
        <path d="M12,0 L12,16 M0,8 L24,8" stroke="#FFFFFF" strokeWidth="4.2" />
        <path d="M12,0 L12,16 M0,8 L24,8" stroke="#C8102E" strokeWidth="2.4" />
      </g>

      {/* Bottom-Right Half: US Stars & Stripes */}
      <g clipPath={`url(#${usClipId})`}>
        <rect width="24" height="16" fill="#FFFFFF" />
        <rect y="0" width="24" height="2.3" fill="#B22234" />
        <rect y="4.6" width="24" height="2.3" fill="#B22234" />
        <rect y="9.2" width="24" height="2.3" fill="#B22234" />
        <rect y="13.7" width="24" height="2.3" fill="#B22234" />
        <rect x="13" y="8" width="11" height="8" fill="#3C3B6E" opacity="0.95" />
        <circle cx="15.4" cy="10" r="0.65" fill="#FFFFFF" />
        <circle cx="18.2" cy="10" r="0.65" fill="#FFFFFF" />
        <circle cx="21" cy="10" r="0.65" fill="#FFFFFF" />
        <circle cx="16.8" cy="12" r="0.65" fill="#FFFFFF" />
        <circle cx="19.6" cy="12" r="0.65" fill="#FFFFFF" />
        <circle cx="15.4" cy="14" r="0.65" fill="#FFFFFF" />
        <circle cx="18.2" cy="14" r="0.65" fill="#FFFFFF" />
        <circle cx="21" cy="14" r="0.65" fill="#FFFFFF" />
      </g>

      {/* Crisp Diagonal Split Line */}
      <line
        x1="24"
        y1="0"
        x2="0"
        y2="16"
        stroke="rgba(255,255,255,0.85)"
        strokeWidth="0.9"
      />
    </svg>
  );
}

export function RarityBadge({
  rarity,
  size = 'sm',
  variant = 'tinted',
  className = '',
}: {
  rarity: string;
  size?: RarityBadgeSize;
  variant?: BadgeStyleVariant;
  className?: string;
}) {
  const key = rarity.trim().toUpperCase();
  const spec = RARITY_SPECS[key] || DEFAULT_RARITY_SPEC;
  return (
    <span
      title={`${key} — ${spec.label}`}
      className={`inline-flex items-center justify-center rounded-md border font-mono font-extrabold tracking-wide uppercase whitespace-nowrap shrink-0 ${SIZE_CLASSES[size]} ${spec[variant]} ${className}`}
    >
      {key}
    </span>
  );
}

export function EditionBadge({
  edition,
  size = 'sm',
  variant = 'tinted',
  label,
  className = '',
}: {
  edition: CardEdition | 'jp' | 'en';
  size?: RarityBadgeSize;
  variant?: BadgeStyleVariant;
  label?: string;
  className?: string;
}) {
  const isJp = edition === 'JP' || edition === 'jp';
  const titleText = isJp ? 'Japanese Edition (JP)' : 'English Edition (US/UK)';

  if (label) {
    const palette = isJp
      ? variant === 'solid'
        ? 'bg-rose-600 text-white border-rose-300/80 shadow-sm'
        : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/50'
      : variant === 'solid'
      ? 'bg-blue-600 text-white border-blue-300/80 shadow-sm'
      : 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/50';

    return (
      <span
        title={titleText}
        className={`inline-flex items-center gap-1.5 rounded-md border font-mono font-extrabold tracking-wide uppercase whitespace-nowrap shrink-0 ${SIZE_CLASSES[size]} ${palette} ${className}`}
      >
        <span className="overflow-hidden rounded-[2px] border border-black/20 dark:border-white/25 shrink-0">
          {isJp ? (
            <JapanFlagIcon className={INLINE_FLAG_SIZE_CLASSES[size]} />
          ) : (
            <UsUkFlagIcon className={INLINE_FLAG_SIZE_CLASSES[size]} />
          )}
        </span>
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span
      title={titleText}
      aria-label={titleText}
      className={`inline-flex items-center justify-center overflow-hidden rounded-[3px] border shrink-0 ${
        variant === 'solid'
          ? 'border-white/80 dark:border-slate-200/80 shadow-sm shadow-black/40'
          : 'border-slate-300 dark:border-slate-600/80 shadow-2xs'
      } ${FLAG_SIZE_CLASSES[size]} ${className}`}
    >
      {isJp ? (
        <JapanFlagIcon className="h-full w-full" />
      ) : (
        <UsUkFlagIcon className="h-full w-full" />
      )}
    </span>
  );
}

export function getVariantAvailability(variant: CardVariant): {
  hasJp: boolean;
  hasEn: boolean;
} {
  const hasJp = Boolean(
    variant.imgJp || variant.setsJp.length > 0 || variant.priceJpy !== null
  );
  const hasEn = Boolean(
    variant.imgEn || variant.setsEn.length > 0 || variant.priceUsd !== null
  );
  return { hasJp, hasEn };
}

export function isVariantAvailableInEdition(
  variant: CardVariant,
  edition: CardEdition | 'jp' | 'en'
): boolean {
  const { hasJp, hasEn } = getVariantAvailability(variant);
  return edition === 'JP' || edition === 'jp' ? hasJp : hasEn;
}

export function CardAvailabilityBadges({
  variant,
  size = 'xs',
  className = '',
}: {
  variant: CardVariant;
  size?: RarityBadgeSize;
  className?: string;
}) {
  const { hasJp, hasEn } = getVariantAvailability(variant);
  if (!hasJp && !hasEn) return null;
  return (
    <span className={`inline-flex items-center gap-1 shrink-0 ${className}`}>
      {hasJp && <EditionBadge edition="JP" size={size} variant="tinted" />}
      {hasEn && <EditionBadge edition="EN" size={size} variant="tinted" />}
    </span>
  );
}
