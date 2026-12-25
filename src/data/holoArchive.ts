import seedData from './holoArchiveData.json';
import type { CardEdition, CardVariant } from '../types';
import { isVariantAvailableInEdition } from '../components/CardBadges';

export type HoloArchiveColor = 'white' | 'green' | 'red' | 'blue' | 'purple' | 'yellow';

export interface HoloArchiveCardEntry {
  cardNumber: string;
  quantity: number;
  rarity?: string;
}

export interface HoloArchiveStats {
  early?: string;
  late?: string;
  difficulty?: string;
  consistency?: string;
}

export interface HoloArchiveRecipe {
  id: string;
  color: HoloArchiveColor;
  deck: string;
  deckNote?: string;
  variant: string;
  set: string;
  stats: HoloArchiveStats;
  summary: string;
  code: string;
  sourceUrl: string;
  deckLogTitle?: string;
  edition: CardEdition;
  oshi: HoloArchiveCardEntry[];
  mainDeck: HoloArchiveCardEntry[];
  cheerDeck: HoloArchiveCardEntry[];
  totalCards: number;
}

export interface HoloArchiveDataset {
  source: string;
  updatedAt: string;
  docs: Record<HoloArchiveColor, string>;
  recipes: HoloArchiveRecipe[];
  liveSynced?: boolean;
  failedCodes?: string[];
}

export interface HoloArchiveLegacyRecipe {
  id: string;
  color: HoloArchiveColor;
  deck: string;
  deckNote?: string;
  set: string;
  stats: HoloArchiveStats;
  summary: string;
  imageUrl: string;
  docUrl: string;
  deckLogCode?: string;
  deckLogUrl?: string;
}

export interface HoloArchiveLegacyDataset {
  source: string;
  updatedAt: string;
  recipes: HoloArchiveLegacyRecipe[];
}

export const HOLOARCHIVE_COLOR_META: Record<
  HoloArchiveColor,
  { label: string; dotClass: string; badgeClass: string; borderClass: string }
> = {
  white: {
    label: 'White',
    dotClass: 'bg-slate-200 ring-1 ring-slate-400 dark:bg-slate-100 dark:ring-slate-500',
    badgeClass:
      'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
    borderClass: 'border-l-slate-400 dark:border-l-slate-300',
  },
  green: {
    label: 'Green',
    dotClass: 'bg-emerald-500',
    badgeClass:
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    borderClass: 'border-l-emerald-500',
  },
  red: {
    label: 'Red',
    dotClass: 'bg-rose-500',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
    borderClass: 'border-l-rose-500',
  },
  blue: {
    label: 'Blue',
    dotClass: 'bg-sky-500',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
    borderClass: 'border-l-sky-500',
  },
  purple: {
    label: 'Purple',
    dotClass: 'bg-purple-500',
    badgeClass:
      'border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300',
    borderClass: 'border-l-purple-500',
  },
  yellow: {
    label: 'Yellow',
    dotClass: 'bg-amber-400',
    badgeClass:
      'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300',
    borderClass: 'border-l-amber-400',
  },
};

export const HOLOARCHIVE_COLOR_ORDER: HoloArchiveColor[] = [
  'white',
  'green',
  'red',
  'blue',
  'purple',
  'yellow',
];

export const BUNDLED_HOLOARCHIVE_DATA: HoloArchiveDataset = seedData as HoloArchiveDataset;

export function getHoloArchiveDocUrl(docId: string): string {
  return `https://docs.google.com/document/d/${docId}/edit?usp=sharing`;
}

export function formatRecipeDeckListText(
  recipe: HoloArchiveRecipe,
  includeTitleComment = true
): string {
  const formatEntry = (c: HoloArchiveCardEntry) =>
    c.rarity ? `${c.quantity} ${c.cardNumber} ${c.rarity}` : `${c.quantity} ${c.cardNumber}`;

  const lines: string[] = [];
  if (includeTitleComment) {
    const label = [recipe.deck, recipe.set].filter(Boolean).join(' — ');
    lines.push(`# ${label} (HoloArchive · ${recipe.code})`);
  }
  if (recipe.oshi.length > 0) {
    lines.push('# Oshi', ...recipe.oshi.map(formatEntry));
  }
  if (recipe.mainDeck.length > 0) {
    lines.push('# Main Deck', ...recipe.mainDeck.map(formatEntry));
  }
  if (recipe.cheerDeck.length > 0) {
    lines.push('# Cheer Deck', ...recipe.cheerDeck.map(formatEntry));
  }
  return lines.join('\n');
}

export function pickBestRecipeVariant(
  candidates: CardVariant[],
  rarity: string | undefined,
  preferredEdition: CardEdition
): CardVariant | null {
  if (candidates.length === 0) return null;
  const normRarity = rarity ? (rarity.toUpperCase() === 'PR' ? 'P' : rarity.toUpperCase()) : '';
  const avail = candidates.filter((c) => isVariantAvailableInEdition(c, preferredEdition));
  if (normRarity && avail.length > 0) {
    const exact = avail.find((c) => c.rarity.toUpperCase() === normRarity);
    if (exact) return exact;
  }
  if (normRarity) {
    const exactAny = candidates.find((c) => c.rarity.toUpperCase() === normRarity);
    if (exactAny) return exactAny;
  }
  // Prefer base art (artIndex 0) if available in edition
  if (avail.length > 0) {
    const base = avail.find((c) => c.artIndex === 0);
    return base || avail[0];
  }
  const baseAny = candidates.find((c) => c.artIndex === 0);
  return baseAny || candidates[0];
}
