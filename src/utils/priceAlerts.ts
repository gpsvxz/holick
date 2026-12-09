import {
  DEFAULT_FOLDER_ID,
  type CardEdition,
  type CardVariant,
  type ExchangeRates,
  type PortfolioFolder,
  type WishlistItem,
} from '../types';
import { computeVariantPrices } from './pricing';

export interface PriceBaselineRecord {
  highIdr: number;
  updatedAt: number;
}

export type PriceBaselineMap = Record<string, PriceBaselineRecord>;

export interface WishlistAlertStatus {
  unitMarketIdr: number;
  targetPriceIdr: number | null;
  isTargetHit: boolean;
  savingsVsTargetIdr: number;
  savingsVsTargetPct: number;
  gapAboveTargetIdr: number | null;
  altEditionDeal: { edition: CardEdition; unitIdr: number } | null;
  baselineIdr: number | null;
  dropIdr: number;
  dropPct: number;
  isPriceDrop: boolean;
  isDeal: boolean;
}

export interface WishlistDealEntry {
  item: WishlistItem;
  variant: CardVariant;
  folderName: string;
  alert: WishlistAlertStatus;
}

const BASELINE_STORAGE_KEY = 'holick_wishlist_price_baselines_v1';

export function makeBaselineKey(variantId: string, edition: CardEdition): string {
  return `${variantId}__${edition}`;
}

export function loadWishlistBaselines(): PriceBaselineMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BASELINE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: PriceBaselineMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (
        v &&
        typeof v === 'object' &&
        typeof (v as PriceBaselineRecord).highIdr === 'number' &&
        Number.isFinite((v as PriceBaselineRecord).highIdr)
      ) {
        clean[k] = {
          highIdr: Math.max(0, Math.round((v as PriceBaselineRecord).highIdr)),
          updatedAt:
            typeof (v as PriceBaselineRecord).updatedAt === 'number'
              ? (v as PriceBaselineRecord).updatedAt
              : Date.now(),
        };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveWishlistBaselines(map: PriceBaselineMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BASELINE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function syncWishlistBaselines(
  wishlist: WishlistItem[],
  variantMap: Map<string, CardVariant>,
  rates: ExchangeRates
): PriceBaselineMap {
  const existing = loadWishlistBaselines();
  const next: PriceBaselineMap = {};
  const now = Date.now();
  let changed = false;

  for (const w of wishlist) {
    const key = makeBaselineKey(w.variantId, w.edition);
    const variant = variantMap.get(w.variantId);
    if (!variant) continue;
    const unitIdr = computeVariantPrices(variant, rates, w.edition).primaryIdr ?? 0;
    const prev = existing[key];
    if (prev) {
      if (unitIdr > prev.highIdr) {
        next[key] = { highIdr: unitIdr, updatedAt: now };
        changed = true;
      } else {
        next[key] = prev;
      }
    } else if (unitIdr > 0) {
      next[key] = { highIdr: unitIdr, updatedAt: now };
      changed = true;
    }
  }

  if (Object.keys(existing).length !== Object.keys(next).length) {
    changed = true;
  }

  if (changed) {
    saveWishlistBaselines(next);
  }
  return next;
}

export function resetWishlistBaseline(
  variantId: string,
  edition: CardEdition,
  currentIdr: number
): PriceBaselineMap {
  const existing = loadWishlistBaselines();
  const key = makeBaselineKey(variantId, edition);
  const next: PriceBaselineMap = {
    ...existing,
    [key]: { highIdr: Math.max(0, Math.round(currentIdr)), updatedAt: Date.now() },
  };
  saveWishlistBaselines(next);
  return next;
}

export function suggestDiscountTargetIdr(unitMarketIdr: number, discountRatio: number): number {
  if (!Number.isFinite(unitMarketIdr) || unitMarketIdr <= 0) return 0;
  const raw = unitMarketIdr * (1 - discountRatio);
  const step = unitMarketIdr >= 50000 ? 1000 : 500;
  return Math.max(step, Math.round(raw / step) * step);
}

export function evaluateWishlistAlert(
  item: WishlistItem,
  variant: CardVariant,
  rates: ExchangeRates,
  baselines?: PriceBaselineMap
): WishlistAlertStatus {
  const prices = computeVariantPrices(variant, rates, item.edition);
  const unitMarketIdr = prices.primaryIdr ?? 0;
  const targetPriceIdr =
    item.targetPriceIdr !== null && item.targetPriceIdr > 0 ? item.targetPriceIdr : null;

  const isTargetHit =
    targetPriceIdr !== null && unitMarketIdr > 0 && unitMarketIdr <= targetPriceIdr;
  const savingsVsTargetIdr = isTargetHit && targetPriceIdr ? targetPriceIdr - unitMarketIdr : 0;
  const savingsVsTargetPct =
    isTargetHit && targetPriceIdr && targetPriceIdr > 0
      ? (savingsVsTargetIdr / targetPriceIdr) * 100
      : 0;
  const gapAboveTargetIdr =
    targetPriceIdr !== null && unitMarketIdr > 0 && !isTargetHit
      ? unitMarketIdr - targetPriceIdr
      : null;

  // Check if the alternate edition is below the user's target buy price
  let altEditionDeal: { edition: CardEdition; unitIdr: number } | null = null;
  if (targetPriceIdr !== null) {
    const altEd: CardEdition = item.edition === 'JP' ? 'EN' : 'JP';
    const altUnit = altEd === 'JP' ? prices.jpIdr : prices.usIdr;
    if (altUnit !== null && altUnit > 0 && altUnit <= targetPriceIdr) {
      altEditionDeal = { edition: altEd, unitIdr: altUnit };
    }
  }

  const key = makeBaselineKey(item.variantId, item.edition);
  const baselineIdr = baselines?.[key]?.highIdr ?? null;
  const rawDrop = baselineIdr !== null && unitMarketIdr > 0 ? baselineIdr - unitMarketIdr : 0;
  const rawDropPct =
    baselineIdr !== null && baselineIdr > 0 && rawDrop > 0 ? (rawDrop / baselineIdr) * 100 : 0;
  const isPriceDrop = rawDrop >= 1000 && rawDropPct >= 5;

  return {
    unitMarketIdr,
    targetPriceIdr,
    isTargetHit,
    savingsVsTargetIdr,
    savingsVsTargetPct,
    gapAboveTargetIdr,
    altEditionDeal,
    baselineIdr,
    dropIdr: isPriceDrop ? rawDrop : 0,
    dropPct: isPriceDrop ? rawDropPct : 0,
    isPriceDrop,
    isDeal: isTargetHit || isPriceDrop || altEditionDeal !== null,
  };
}

export function collectWishlistDeals(
  wishlist: WishlistItem[],
  variantMap: Map<string, CardVariant>,
  folders: PortfolioFolder[],
  rates: ExchangeRates,
  baselines?: PriceBaselineMap
): WishlistDealEntry[] {
  const folderNameMap = new Map<string, string>();
  for (const f of folders) folderNameMap.set(f.id, f.name);

  const deals: WishlistDealEntry[] = [];
  for (const item of wishlist) {
    const variant = variantMap.get(item.variantId);
    if (!variant) continue;
    const alert = evaluateWishlistAlert(item, variant, rates, baselines);
    if (!alert.isDeal) continue;
    const folderName =
      folderNameMap.get(item.folderId) ||
      folderNameMap.get(DEFAULT_FOLDER_ID) ||
      'Unfoldered';
    deals.push({ item, variant, folderName, alert });
  }

  deals.sort((a, b) => {
    if (a.alert.isTargetHit !== b.alert.isTargetHit) {
      return a.alert.isTargetHit ? -1 : 1;
    }
    const aScore = Math.max(a.alert.savingsVsTargetPct, a.alert.dropPct);
    const bScore = Math.max(b.alert.savingsVsTargetPct, b.alert.dropPct);
    if (bScore !== aScore) return bScore - aScore;
    return b.alert.unitMarketIdr - a.alert.unitMarketIdr;
  });

  return deals;
}
