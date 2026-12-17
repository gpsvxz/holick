import type { CardEdition, CardVariant, ExchangeRates } from '../types';

export const RARITY_RANK: Record<string, number> = {
  SEC: 14,
  OUR: 13,
  UR: 12,
  HR: 11,
  OSR: 10,
  SY: 9,
  SR: 8,
  RR: 7,
  OC: 6,
  R: 5,
  S: 4,
  P: 3,
  U: 2,
  C: 1,
};

export const RARITY_ORDER = [
  'SEC',
  'OUR',
  'UR',
  'HR',
  'OSR',
  'SY',
  'SR',
  'RR',
  'OC',
  'R',
  'S',
  'P',
  'U',
  'C',
];

export const COLOR_LABELS: Record<string, string> = {
  white: 'White',
  green: 'Green',
  red: 'Red',
  blue: 'Blue',
  purple: 'Purple',
  yellow: 'Yellow',
  colorless: 'Colorless',
};

export const COLOR_DOT_STYLES: Record<string, string> = {
  white: 'bg-slate-200 border border-slate-400',
  green: 'bg-emerald-500',
  red: 'bg-rose-500',
  blue: 'bg-sky-500',
  purple: 'bg-violet-500',
  yellow: 'bg-amber-400',
  colorless: 'bg-slate-400',
};

export interface VariantPriceSummary {
  jpJpy: number | null;
  usUsd: number | null;
  jpIdr: number | null;
  usIdr: number | null;
  primaryIdr: number | null;
  primarySource: 'JP' | 'US' | null;
  spreadPct: number | null;
}

export function computeVariantPrices(
  variant: CardVariant,
  rates: ExchangeRates,
  preferredEdition?: CardEdition
): VariantPriceSummary {
  const jpIdr = variant.priceJpy !== null ? Math.round(variant.priceJpy * rates.jpRate) : null;
  const usIdr = variant.priceUsd !== null ? Math.round(variant.priceUsd * rates.usRate) : null;

  let primaryIdr: number | null = null;
  let primarySource: 'JP' | 'US' | null = null;

  if (preferredEdition === 'JP') {
    if (jpIdr !== null) {
      primaryIdr = jpIdr;
      primarySource = 'JP';
    } else if (usIdr !== null) {
      primaryIdr = usIdr;
      primarySource = 'US';
    }
  } else if (preferredEdition === 'EN') {
    if (usIdr !== null) {
      primaryIdr = usIdr;
      primarySource = 'US';
    } else if (jpIdr !== null) {
      primaryIdr = jpIdr;
      primarySource = 'JP';
    }
  } else {
    switch (rates.valuationMode) {
      case 'jp_first':
        if (jpIdr !== null) {
          primaryIdr = jpIdr;
          primarySource = 'JP';
        } else if (usIdr !== null) {
          primaryIdr = usIdr;
          primarySource = 'US';
        }
        break;
      case 'us_first':
        if (usIdr !== null) {
          primaryIdr = usIdr;
          primarySource = 'US';
        } else if (jpIdr !== null) {
          primaryIdr = jpIdr;
          primarySource = 'JP';
        }
        break;
      case 'lowest':
        if (jpIdr !== null && usIdr !== null) {
          if (jpIdr <= usIdr) {
            primaryIdr = jpIdr;
            primarySource = 'JP';
          } else {
            primaryIdr = usIdr;
            primarySource = 'US';
          }
        } else if (jpIdr !== null) {
          primaryIdr = jpIdr;
          primarySource = 'JP';
        } else if (usIdr !== null) {
          primaryIdr = usIdr;
          primarySource = 'US';
        }
        break;
      case 'highest':
        if (jpIdr !== null && usIdr !== null) {
          if (jpIdr >= usIdr) {
            primaryIdr = jpIdr;
            primarySource = 'JP';
          } else {
            primaryIdr = usIdr;
            primarySource = 'US';
          }
        } else if (jpIdr !== null) {
          primaryIdr = jpIdr;
          primarySource = 'JP';
        } else if (usIdr !== null) {
          primaryIdr = usIdr;
          primarySource = 'US';
        }
        break;
    }
  }

  let spreadPct: number | null = null;
  if (jpIdr !== null && usIdr !== null && jpIdr > 0) {
    spreadPct = ((usIdr - jpIdr) / jpIdr) * 100;
  }

  return {
    jpJpy: variant.priceJpy,
    usUsd: variant.priceUsd,
    jpIdr,
    usIdr,
    primaryIdr,
    primarySource,
    spreadPct,
  };
}

export type CurrencyCode = 'idr' | 'jpy' | 'usd';

export interface CurrencyDisplayPrefs {
  primary: CurrencyCode;
  visible: Record<CurrencyCode, boolean>;
}

export const CURRENCY_META: Record<
  CurrencyCode,
  { code: CurrencyCode; label: string; shortLabel: string; symbol: string; pillLabel: string }
> = {
  idr: {
    code: 'idr',
    label: 'Indonesian Rupiah (IDR)',
    shortLabel: 'IDR',
    symbol: 'Rp',
    pillLabel: 'Rp IDR',
  },
  jpy: {
    code: 'jpy',
    label: 'Japanese Yen (JPY)',
    shortLabel: '¥ JPY',
    symbol: '¥',
    pillLabel: '¥ JPY',
  },
  usd: {
    code: 'usd',
    label: 'US Dollar (USD)',
    shortLabel: '$ USD',
    symbol: '$',
    pillLabel: '$ USD',
  },
};

export function formatIdr(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (compact) {
    if (abs >= 1_000_000_000) {
      return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2)}B`;
    }
    if (abs >= 1_000_000) {
      return `${sign}Rp ${(abs / 1_000_000).toFixed(2)}M`;
    }
    if (abs >= 100_000) {
      return `${sign}Rp ${Math.round(abs / 1_000)}k`;
    }
  }
  return `${sign}Rp ${Math.round(abs).toLocaleString('id-ID')}`;
}

export function formatJpy(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (compact && abs >= 1_000_000) {
    return `${sign}¥${(abs / 1_000_000).toFixed(2)}M`;
  }
  return `${sign}¥${Math.round(abs).toLocaleString('en-US')}`;
}

export function formatUsd(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (compact && abs >= 100_000) {
    return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  }
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCurrencyAmount(
  value: number | null | undefined,
  currency: CurrencyCode,
  compact = false
): string {
  if (currency === 'idr') return formatIdr(value, compact);
  if (currency === 'jpy') return formatJpy(value, compact);
  return formatUsd(value, compact);
}

export function convertIdrToCurrency(
  idrAmount: number,
  currency: CurrencyCode,
  rates: Pick<ExchangeRates, 'jpRate' | 'usRate'>
): number {
  if (currency === 'idr') return idrAmount;
  if (currency === 'jpy') return rates.jpRate > 0 ? idrAmount / rates.jpRate : 0;
  return rates.usRate > 0 ? idrAmount / rates.usRate : 0;
}

export function formatIdrInCurrency(
  idrAmount: number | null | undefined,
  currency: CurrencyCode,
  rates: Pick<ExchangeRates, 'jpRate' | 'usRate'>,
  compact = false
): string {
  if (idrAmount === null || idrAmount === undefined || !Number.isFinite(idrAmount)) {
    return '—';
  }
  return formatCurrencyAmount(convertIdrToCurrency(idrAmount, currency, rates), currency, compact);
}

export function getOrderedVisibleCurrencies(prefs: CurrencyDisplayPrefs): CurrencyCode[] {
  const order: CurrencyCode[] = ['idr', 'jpy', 'usd'];
  const visible = order.filter((c) => prefs.visible[c]);
  if (visible.length === 0) return [prefs.primary];
  const rest = visible.filter((c) => c !== prefs.primary);
  return prefs.visible[prefs.primary] ? [prefs.primary, ...rest] : visible;
}

export function getVariantUnitCurrencyAmount(
  unitMarketIdr: number,
  prices: VariantPriceSummary,
  edition: CardEdition | undefined,
  currency: CurrencyCode,
  rates: Pick<ExchangeRates, 'jpRate' | 'usRate'>
): number | null {
  if (currency === 'idr') {
    return unitMarketIdr;
  }
  if (currency === 'jpy') {
    if (edition === 'JP' && prices.jpJpy !== null) return prices.jpJpy;
    if (!edition && prices.primarySource === 'JP' && prices.jpJpy !== null) return prices.jpJpy;
    if (unitMarketIdr > 0 && rates.jpRate > 0) return unitMarketIdr / rates.jpRate;
    if (prices.jpJpy !== null) return prices.jpJpy;
    return unitMarketIdr === 0 ? 0 : null;
  }
  if (edition === 'EN' && prices.usUsd !== null) return prices.usUsd;
  if (!edition && prices.primarySource === 'US' && prices.usUsd !== null) return prices.usUsd;
  if (unitMarketIdr > 0 && rates.usRate > 0) return unitMarketIdr / rates.usRate;
  if (prices.usUsd !== null) return prices.usUsd;
  return unitMarketIdr === 0 ? 0 : null;
}

export function getSignedPrefix(value: number): string {
  return value > 0 ? '+' : '';
}

export function formatIdrWithPrefs(
  idrAmount: number | null | undefined,
  prefs: CurrencyDisplayPrefs,
  rates: Pick<ExchangeRates, 'jpRate' | 'usRate'>,
  options?: { compact?: boolean; signed?: boolean }
): {
  primaryText: string;
  secondaryTexts: Array<{ code: CurrencyCode; text: string }>;
} {
  const compact = options?.compact ?? false;
  const signed = options?.signed ?? false;
  const ordered = getOrderedVisibleCurrencies(prefs);
  const formatOne = (code: CurrencyCode): string => {
    if (idrAmount === null || idrAmount === undefined || !Number.isFinite(idrAmount)) {
      return '—';
    }
    const val = convertIdrToCurrency(idrAmount, code, rates);
    const prefix = signed && val > 0 ? '+' : '';
    return `${prefix}${formatCurrencyAmount(val, code, compact)}`;
  };
  return {
    primaryText: formatOne(ordered[0]),
    secondaryTexts: ordered.slice(1).map((code) => ({
      code,
      text: formatOne(code),
    })),
  };
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return 'N/A';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'N/A';
  const diffMs = Date.now() - ts;
  const days = Math.floor(diffMs / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1d ago';
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function getCardImageUrl(variant: CardVariant, preferredLang: 'jp' | 'en'): string | null {
  if (preferredLang === 'en') {
    return variant.imgEn || variant.imgJp;
  }
  return variant.imgJp || variant.imgEn;
}

export function isSafeExternalUrl(url: string): boolean {
  return (
    url.startsWith('https://yuyu-tei.jp/') ||
    url.startsWith('https://www.tcgplayer.com/')
  );
}

export function compareCardsByNumberThenRarity(
  a: { cardNumber: string; rarity: string; artIndex?: number },
  b: { cardNumber: string; rarity: string; artIndex?: number }
): number {
  const numCmp = a.cardNumber.localeCompare(b.cardNumber, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  if (numCmp !== 0) return numCmp;
  const rankA = RARITY_RANK[a.rarity] ?? 0;
  const rankB = RARITY_RANK[b.rarity] ?? 0;
  if (rankA !== rankB) return rankB - rankA; // Highest rarity first for same card number
  return (a.artIndex ?? 0) - (b.artIndex ?? 0);
}
