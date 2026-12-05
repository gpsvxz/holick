import type { CardVariant } from '../types';

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[’'`]/g, '')
    .trim();
}

function compactText(input: string): string {
  return normalizeText(input).replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, '');
}

/**
 * Fast bounded Levenshtein distance (exits early if distance exceeds maxDist).
 */
function boundedLevenshtein(a: string, b: string, maxDist: number): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lenB];
}

/**
 * Checks if `needle` characters appear in order inside `haystack`, returning a score (0 if no match).
 */
function subsequenceScore(needle: string, haystack: string): number {
  if (needle.length < 2 || haystack.length < needle.length) return 0;
  let ni = 0;
  let consecutive = 0;
  let maxConsecutive = 0;
  let firstMatchIdx = -1;

  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack.charCodeAt(hi) === needle.charCodeAt(ni)) {
      if (firstMatchIdx === -1) firstMatchIdx = hi;
      ni++;
      consecutive++;
      if (consecutive > maxConsecutive) maxConsecutive = consecutive;
    } else {
      consecutive = 0;
    }
  }

  if (ni !== needle.length) return 0;
  // Require reasonable tightness so random scattered letters across long text don't match
  const compactnessBonus = maxConsecutive >= 2 ? 12 : 0;
  const startBonus = firstMatchIdx === 0 ? 10 : 0;
  return 18 + compactnessBonus + startBonus;
}

interface SearchableCard {
  variant: CardVariant;
  nameEn: string;
  nameEnCompact: string;
  nameJp: string;
  cardNumber: string;
  cardNumberCompact: string;
  rarity: string;
  setCode: string;
  cardType: string;
  tags: string;
  words: string[];
  priceRank: number;
}

const searchIndexCache = new WeakMap<CardVariant[], SearchableCard[]>();

function getSearchIndex(variants: CardVariant[]): SearchableCard[] {
  const cached = searchIndexCache.get(variants);
  if (cached) return cached;

  const indexed: SearchableCard[] = variants.map((v) => {
    const nameEn = normalizeText(v.nameEn);
    const nameJp = normalizeText(v.nameJp);
    const cardNumber = normalizeText(v.cardNumber);
    const rarity = normalizeText(v.rarity);
    const setCode = normalizeText(v.setCode);
    const cardType = normalizeText(`${v.cardType} ${v.cardTypeLabel}`);
    const tags = normalizeText(`${v.tags.join(' ')} ${v.colors.join(' ')} ${v.bloomLevel || ''}`);

    const rawWords = `${nameEn} ${nameJp} ${cardNumber} ${rarity} ${setCode} ${cardType} ${tags}`
      .split(/[\s\-_/().,:#]+/)
      .filter((w) => w.length > 0);

    return {
      variant: v,
      nameEn,
      nameEnCompact: compactText(v.nameEn),
      nameJp,
      cardNumber,
      cardNumberCompact: compactText(v.cardNumber),
      rarity,
      setCode,
      cardType,
      tags,
      words: Array.from(new Set(rawWords)),
      priceRank: (v.priceJpy ?? 0) * 100 + (v.priceUsd ?? 0) * 15000,
    };
  });

  searchIndexCache.set(variants, indexed);
  return indexed;
}

function scoreToken(card: SearchableCard, token: string, tokenCompact: string): number {
  if (!token) return 0;

  // 1. Exact card number / rarity / set / word matches
  if (card.cardNumber === token || (tokenCompact && card.cardNumberCompact === tokenCompact)) {
    return 150;
  }
  if (card.rarity === token) return 125;
  if (card.setCode === token) return 115;
  if (card.cardNumber.startsWith(token) || (tokenCompact && card.cardNumberCompact.startsWith(tokenCompact))) {
    return 110;
  }

  let best = 0;

  // 2. Direct substring matches
  if (card.nameEn.includes(token)) {
    best = Math.max(best, card.nameEn.startsWith(token) ? 105 : 85);
  }
  if (card.nameJp.includes(token)) {
    best = Math.max(best, 90);
  }
  if (card.cardNumber.includes(token) || (tokenCompact && card.cardNumberCompact.includes(tokenCompact))) {
    best = Math.max(best, 82);
  }
  if (card.setCode.includes(token)) {
    best = Math.max(best, 72);
  }
  if (card.cardType.includes(token) || card.tags.includes(token)) {
    best = Math.max(best, 62);
  }

  // 3. Word-level prefix and typo-tolerant Levenshtein matches
  const maxEditDist = token.length >= 6 ? 2 : token.length >= 3 ? 1 : 0;
  for (const w of card.words) {
    if (w === token) {
      best = Math.max(best, 100);
      break;
    }
    if (w.startsWith(token)) {
      best = Math.max(best, 88);
      continue;
    }
    if (maxEditDist > 0 && Math.abs(w.length - token.length) <= maxEditDist) {
      const dist = boundedLevenshtein(token, w, maxEditDist);
      if (dist <= maxEditDist) {
        best = Math.max(best, dist === 1 ? 58 : 42);
      }
    } else if (maxEditDist > 0 && w.length > token.length) {
      // Allow typo on word prefix (e.g. "pekro" -> "pekora")
      const prefixSlice = w.slice(0, token.length);
      const dist = boundedLevenshtein(token, prefixSlice, 1);
      if (dist === 1 && token.length >= 4) {
        best = Math.max(best, 48);
      }
    }
  }

  if (best > 0) return best;

  // 4. Ordered subsequence match for shorthand queries (e.g. "pkr", "hsuisei", "bp01001")
  if (tokenCompact.length >= 3) {
    const subName = subsequenceScore(tokenCompact, card.nameEnCompact);
    const subNum = subsequenceScore(tokenCompact, card.cardNumberCompact);
    best = Math.max(subName, subNum);
  }

  return best;
}

/**
 * Multi-token, typo-tolerant fuzzy search over Hololive OCG CardVariants.
 * Returns all matching variants sorted by relevance score then market value.
 */
export function fuzzySearchVariants(
  variants: CardVariant[],
  rawQuery: string
): CardVariant[] {
  const index = getSearchIndex(variants);
  const normalized = normalizeText(rawQuery);
  if (!normalized) {
    return [...index]
      .sort((a, b) => b.priceRank - a.priceRank || a.cardNumber.localeCompare(b.cardNumber))
      .map((item) => item.variant);
  }

  const tokens = normalized
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 6);
  if (tokens.length === 0) return [];

  const tokenCompacts = tokens.map(compactText);
  const fullCompact = compactText(normalized);

  const scored: Array<{ card: SearchableCard; score: number }> = [];

  for (const card of index) {
    let totalScore = 0;
    let matchedAll = true;

    for (let i = 0; i < tokens.length; i++) {
      const s = scoreToken(card, tokens[i], tokenCompacts[i]);
      if (s <= 0) {
        matchedAll = false;
        break;
      }
      totalScore += s;
    }

    if (!matchedAll) continue;

    // Bonus when full query matches continuously
    if (card.nameEn.includes(normalized) || card.cardNumber.includes(normalized)) {
      totalScore += 30;
    } else if (fullCompact.length >= 4 && card.cardNumberCompact.includes(fullCompact)) {
      totalScore += 25;
    }

    scored.push({ card, score: totalScore });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.card.priceRank - a.card.priceRank ||
      a.card.cardNumber.localeCompare(b.card.cardNumber)
  );

  return scored.map((entry) => entry.card.variant);
}
