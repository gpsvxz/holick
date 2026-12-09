import type { CardVariant } from '../types';
import { RARITY_RANK } from './pricing';

export type FoilTier = 'none' | 'silver' | 'holo' | 'gold';

const GOLD_PRISM_RARITIES = new Set(['SEC', 'OUR', 'UR', 'HR']);
const HOLO_RAINBOW_RARITIES = new Set(['OSR', 'SY', 'SR', 'RR']);
const SILVER_FOIL_RARITIES = new Set(['OC', 'R', 'S', 'P']);
const MIN_FOIL_RANK = RARITY_RANK.P ?? 3;

/**
 * Classifies a Hololive OCG card variant into a visual foil tier (rarity P upwards only):
 * - gold: Secret / Oshi Ultra / Ultra / Holo Rare (vivid gold prismatic refraction)
 * - holo: Oshi Super / Special Yell / Super Rare / Double Rare (iridescent holo)
 * - silver: Oshi Common / Rare / Special Parallel / Promo (metallic satin foil sheen)
 * - none: Commons (C) and Uncommons (U) below P
 */
export function getCardFoilTier(
  variant: Pick<CardVariant, 'rarity' | 'artIndex'>
): FoilTier {
  const rarity = variant.rarity.trim().toUpperCase();
  const rank = RARITY_RANK[rarity] ?? 0;
  if (rank < MIN_FOIL_RANK) return 'none';
  if (GOLD_PRISM_RARITIES.has(rarity)) return 'gold';
  if (HOLO_RAINBOW_RARITIES.has(rarity)) return 'holo';
  if (SILVER_FOIL_RARITIES.has(rarity)) return 'silver';
  return 'silver';
}

export function getFoilTierLabel(tier: FoilTier): string {
  switch (tier) {
    case 'gold':
      return 'Gold Prismatic Foil';
    case 'holo':
      return 'Iridescent Holo Foil';
    case 'silver':
      return 'Silver Satin Foil';
    default:
      return 'Standard Non-Foil';
  }
}
