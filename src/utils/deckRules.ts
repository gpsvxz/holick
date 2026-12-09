import type { CardEdition, CardVariant } from '../types';
import {
  matchesHolomemBloomFilter,
  matchesSupportSubtypeFilter,
  type SupportSubtypeFilter,
} from './cardFilters';

export interface DeckAuditEntry {
  variant: CardVariant;
  quantity: number;
  edition: CardEdition;
  isWishlisted: boolean;
}

export interface DeckCopyViolation {
  cardNumber: string;
  nameEn: string;
  totalQty: number;
  variantsSummary: string;
}

export interface DeckLegalityCheck {
  id: 'oshi' | 'main' | 'cheer' | 'copy-limit' | 'debut';
  label: string;
  status: 'pass' | 'warn' | 'fail';
  summary: string;
  detail: string;
}

export interface DeckCardInstance {
  instanceId: string;
  variant: CardVariant;
  edition: CardEdition;
  isWishlisted: boolean;
  isDebut: boolean;
}

export interface DeckAuditResult {
  oshiCount: number;
  holomemCount: number;
  supportCount: number;
  mainDeckCount: number;
  cheerCount: number;
  ownedCopies: number;
  wishlistedCopies: number;
  bloomCounts: {
    debut: number;
    first: number;
    second: number;
    buzz: number;
    spot: number;
    other: number;
  };
  supportCounts: {
    fan: number;
    mascot: number;
    event: number;
    tool: number;
    item: number;
    staff: number;
    limited: number;
  };
  colorCounts: Array<{ color: string; count: number }>;
  copyLimitViolations: DeckCopyViolation[];
  checks: DeckLegalityCheck[];
  isTournamentLegal: boolean;
  mainDeckPool: DeckCardInstance[];
}

function allowsUnlimitedCopies(variant: CardVariant): boolean {
  if (variant.cardType === 'cheer' || variant.isCheer) return true;
  return variant.skills.some((s) =>
    /you may include any number|more than 4 copies|unlimited/i.test(s.text || '')
  );
}

export function analyzeDeckLegality(
  entries: DeckAuditEntry[],
  includeWishlist: boolean
): DeckAuditResult {
  const activeEntries = entries.filter((e) => includeWishlist || !e.isWishlisted);

  let oshiCount = 0;
  let holomemCount = 0;
  let supportCount = 0;
  let cheerCount = 0;
  let ownedCopies = 0;
  let wishlistedCopies = 0;

  const bloomCounts = {
    debut: 0,
    first: 0,
    second: 0,
    buzz: 0,
    spot: 0,
    other: 0,
  };

  const supportCounts = {
    fan: 0,
    mascot: 0,
    event: 0,
    tool: 0,
    item: 0,
    staff: 0,
    limited: 0,
  };

  const colorMap = new Map<string, number>();
  const byCardNumber = new Map<
    string,
    {
      nameEn: string;
      totalQty: number;
      unlimited: boolean;
      rarities: Map<string, number>;
    }
  >();

  const mainDeckPool: DeckCardInstance[] = [];

  for (const entry of activeEntries) {
    const qty = Math.max(0, Math.round(entry.quantity || 0));
    if (qty <= 0) continue;

    if (entry.isWishlisted) wishlistedCopies += qty;
    else ownedCopies += qty;

    const { variant } = entry;

    if (variant.cardType === 'oshi') {
      oshiCount += qty;
    } else if (variant.cardType === 'holomem') {
      holomemCount += qty;
      const isDebut = matchesHolomemBloomFilter(variant, 'debut');
      const isBuzz = matchesHolomemBloomFilter(variant, 'buzz');
      const isFirst = matchesHolomemBloomFilter(variant, '1st');
      const isSecond = matchesHolomemBloomFilter(variant, '2nd');
      const isSpot = matchesHolomemBloomFilter(variant, 'spot');

      if (isDebut) bloomCounts.debut += qty;
      else if (isBuzz) bloomCounts.buzz += qty;
      else if (isFirst) bloomCounts.first += qty;
      else if (isSecond) bloomCounts.second += qty;
      else if (isSpot) bloomCounts.spot += qty;
      else bloomCounts.other += qty;

      for (let i = 0; i < qty; i += 1) {
        mainDeckPool.push({
          instanceId: `${variant.id}-${entry.edition}-${entry.isWishlisted ? 'w' : 'o'}-${mainDeckPool.length}`,
          variant,
          edition: entry.edition,
          isWishlisted: entry.isWishlisted,
          isDebut,
        });
      }
    } else if (variant.cardType === 'support') {
      supportCount += qty;
      if (matchesSupportSubtypeFilter(variant, 'fan')) supportCounts.fan += qty;
      if (matchesSupportSubtypeFilter(variant, 'mascot')) supportCounts.mascot += qty;
      if (matchesSupportSubtypeFilter(variant, 'event')) supportCounts.event += qty;
      if (matchesSupportSubtypeFilter(variant, 'tool')) supportCounts.tool += qty;
      if (matchesSupportSubtypeFilter(variant, 'item')) supportCounts.item += qty;
      if (matchesSupportSubtypeFilter(variant, 'staff')) supportCounts.staff += qty;
      if (matchesSupportSubtypeFilter(variant, 'limited')) supportCounts.limited += qty;

      for (let i = 0; i < qty; i += 1) {
        mainDeckPool.push({
          instanceId: `${variant.id}-${entry.edition}-${entry.isWishlisted ? 'w' : 'o'}-${mainDeckPool.length}`,
          variant,
          edition: entry.edition,
          isWishlisted: entry.isWishlisted,
          isDebut: false,
        });
      }
    } else if (variant.cardType === 'cheer') {
      cheerCount += qty;
    }

    if (variant.cardType !== 'oshi') {
      for (const col of variant.colors) {
        colorMap.set(col, (colorMap.get(col) ?? 0) + qty);
      }
    }

    if (variant.cardType !== 'cheer' && !variant.isCheer) {
      const code = variant.cardNumber.trim().toUpperCase();
      const prev = byCardNumber.get(code) || {
        nameEn: variant.nameEn,
        totalQty: 0,
        unlimited: allowsUnlimitedCopies(variant),
        rarities: new Map<string, number>(),
      };
      prev.totalQty += qty;
      prev.unlimited = prev.unlimited || allowsUnlimitedCopies(variant);
      prev.rarities.set(
        variant.rarity,
        (prev.rarities.get(variant.rarity) ?? 0) + qty
      );
      byCardNumber.set(code, prev);
    }
  }

  const copyLimitViolations: DeckCopyViolation[] = [];
  for (const [cardNumber, info] of byCardNumber.entries()) {
    const limit = info.nameEn && info.totalQty > 0 ? 4 : 4;
    if (!info.unlimited && info.totalQty > limit) {
      const variantsSummary = Array.from(info.rarities.entries())
        .map(([r, q]) => `${r} ×${q}`)
        .join(', ');
      copyLimitViolations.push({
        cardNumber,
        nameEn: info.nameEn,
        totalQty: info.totalQty,
        variantsSummary,
      });
    }
  }
  copyLimitViolations.sort((a, b) => b.totalQty - a.totalQty);

  const mainDeckCount = holomemCount + supportCount;

  const checks: DeckLegalityCheck[] = [
    {
      id: 'oshi',
      label: 'Oshi Holomem',
      status: oshiCount === 1 ? 'pass' : 'fail',
      summary: `${oshiCount} / 1`,
      detail:
        oshiCount === 1
          ? 'Exactly 1 Oshi Holomem set.'
          : oshiCount === 0
          ? 'Add 1 Oshi Holomem card.'
          : `Remove ${oshiCount - 1} Oshi — only 1 allowed.`,
    },
    {
      id: 'main',
      label: 'Main Deck (Holomem + Support)',
      status: mainDeckCount === 50 ? 'pass' : 'fail',
      summary: `${mainDeckCount} / 50`,
      detail:
        mainDeckCount === 50
          ? `Valid 50-card Main Deck (${holomemCount} Holomem, ${supportCount} Support).`
          : mainDeckCount < 50
          ? `Need ${50 - mainDeckCount} more Main Deck cards.`
          : `Over by ${mainDeckCount - 50} cards (max 50).`,
    },
    {
      id: 'cheer',
      label: 'Cheer Deck',
      status: cheerCount === 20 ? 'pass' : 'fail',
      summary: `${cheerCount} / 20`,
      detail:
        cheerCount === 20
          ? 'Valid 20-card Cheer Deck.'
          : cheerCount < 20
          ? `Need ${20 - cheerCount} more Cheer cards.`
          : `Over by ${cheerCount - 20} Cheer cards (max 20).`,
    },
    {
      id: 'copy-limit',
      label: '4-Copy Card Number Limit',
      status: copyLimitViolations.length === 0 ? 'pass' : 'fail',
      summary:
        copyLimitViolations.length === 0
          ? 'Compliant'
          : `${copyLimitViolations.length} over limit`,
      detail:
        copyLimitViolations.length === 0
          ? 'All non-Cheer card numbers have 4 or fewer copies across rarities.'
          : 'Hololive OCG limits non-Cheer cards with the same card number to max 4 copies (all rarities combined).',
    },
    {
      id: 'debut',
      label: 'Debut Holomem Consistency',
      status:
        bloomCounts.debut === 0
          ? 'fail'
          : bloomCounts.debut < 8
          ? 'warn'
          : 'pass',
      summary: `${bloomCounts.debut} Debuts`,
      detail:
        bloomCounts.debut === 0
          ? 'No Debut Holomem cards in Main Deck — cannot open Center/Backstage reliably.'
          : bloomCounts.debut < 8
          ? 'Under 8 Debuts may lead to frequent forced mulligans.'
          : 'Healthy Debut opener density for Turn 1 setup.',
    },
  ];

  const isTournamentLegal = checks.every((c) => c.status !== 'fail');

  const colorCounts = Array.from(colorMap.entries())
    .map(([color, count]) => ({ color, count }))
    .sort((a, b) => b.count - a.count);

  return {
    oshiCount,
    holomemCount,
    supportCount,
    mainDeckCount,
    cheerCount,
    ownedCopies,
    wishlistedCopies,
    bloomCounts,
    supportCounts,
    colorCounts,
    copyLimitViolations,
    checks,
    isTournamentLegal,
    mainDeckPool,
  };
}

export function shuffleDeckInstances<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface MulliganSimTargets {
  minDebuts: number;
  minSupports: number;
  requiredSubtype: SupportSubtypeFilter;
  requiredColor: string;
}

export interface MulliganSimResult {
  trialsRun: number;
  combinedPassPct: number;
  debutPassPct: number;
  supportPassPct: number;
  subtypePassPct: number;
  colorPassPct: number;
  forcedMulliganPct: number;
  avgDebuts: number;
}

export function simulateMulliganOdds(
  mainDeckPool: DeckCardInstance[],
  targets: MulliganSimTargets,
  trials = 1000
): MulliganSimResult {
  const n = mainDeckPool.length;
  const handSize = Math.min(7, n);
  if (n === 0 || handSize === 0 || trials <= 0) {
    return {
      trialsRun: 0,
      combinedPassPct: 0,
      debutPassPct: 0,
      supportPassPct: 0,
      subtypePassPct: 0,
      colorPassPct: 0,
      forcedMulliganPct: 0,
      avgDebuts: 0,
    };
  }

  // Precompute per-card boolean flags once before the 1,000-trial loop
  const flags = mainDeckPool.map((c) => ({
    isDebut: c.isDebut,
    isSupport: c.variant.cardType === 'support',
    matchesSubtype:
      targets.requiredSubtype === 'all'
        ? true
        : matchesSupportSubtypeFilter(c.variant, targets.requiredSubtype),
    matchesColor:
      targets.requiredColor === 'all'
        ? true
        : c.variant.colors.includes(targets.requiredColor),
  }));

  const indices = Array.from({ length: n }, (_, i) => i);
  let combinedHits = 0;
  let debutHits = 0;
  let supportHits = 0;
  let subtypeHits = 0;
  let colorHits = 0;
  let zeroDebutHands = 0;
  let totalDebutsDrawn = 0;

  for (let t = 0; t < trials; t += 1) {
    // Partial Fisher-Yates for just `handSize` cards
    for (let i = 0; i < handSize; i += 1) {
      const j = i + Math.floor(Math.random() * (n - i));
      const tmp = indices[i];
      indices[i] = indices[j];
      indices[j] = tmp;
    }

    let debuts = 0;
    let supports = 0;
    let hasSubtype = targets.requiredSubtype === 'all';
    let hasColor = targets.requiredColor === 'all';

    for (let i = 0; i < handSize; i += 1) {
      const f = flags[indices[i]];
      if (f.isDebut) debuts += 1;
      if (f.isSupport) supports += 1;
      if (!hasSubtype && f.matchesSubtype) hasSubtype = true;
      if (!hasColor && f.matchesColor) hasColor = true;
    }

    totalDebutsDrawn += debuts;
    if (debuts === 0) zeroDebutHands += 1;

    const passDebut = debuts >= targets.minDebuts;
    const passSupport = supports >= targets.minSupports;
    const passSubtype = hasSubtype;
    const passColor = hasColor;

    if (passDebut) debutHits += 1;
    if (passSupport) supportHits += 1;
    if (passSubtype) subtypeHits += 1;
    if (passColor) colorHits += 1;
    if (passDebut && passSupport && passSubtype && passColor) {
      combinedHits += 1;
    }
  }

  return {
    trialsRun: trials,
    combinedPassPct: (combinedHits / trials) * 100,
    debutPassPct: (debutHits / trials) * 100,
    supportPassPct: (supportHits / trials) * 100,
    subtypePassPct: (subtypeHits / trials) * 100,
    colorPassPct: (colorHits / trials) * 100,
    forcedMulliganPct: (zeroDebutHands / trials) * 100,
    avgDebuts: totalDebutsDrawn / trials,
  };
}
