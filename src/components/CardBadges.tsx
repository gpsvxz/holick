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
  const code = isJp ? 'JP' : 'EN';
  const palette = isJp
    ? variant === 'solid'
      ? 'bg-rose-600 text-white border-rose-300/80 shadow-sm'
      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/50'
    : variant === 'solid'
    ? 'bg-blue-600 text-white border-blue-300/80 shadow-sm'
    : 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/50';

  const dotColor = isJp
    ? variant === 'solid'
      ? 'bg-white'
      : 'bg-rose-500'
    : variant === 'solid'
    ? 'bg-sky-200'
    : 'bg-blue-500';

  return (
    <span
      title={isJp ? 'Japanese Edition (JP)' : 'English Edition (EN)'}
      className={`inline-flex items-center gap-1 rounded-md border font-mono font-extrabold tracking-wide uppercase whitespace-nowrap shrink-0 ${SIZE_CLASSES[size]} ${palette} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
      <span>{label || code}</span>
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
