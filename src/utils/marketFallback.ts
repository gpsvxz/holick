import type { CardCategory, CardSkill, CardVariant, MarketResponse, ProductInfo } from '../types';

const ASSETS_BASE = 'https://qrimpuff.github.io/hocg-fan-sim-assets';
const PRICES_BASE = 'https://qrimpuff.github.io/hocg-fan-sim-prices';

interface RawLocalized {
  jp?: string;
  en?: string;
}

interface RawIllustration {
  card_number: string;
  rarity?: string;
  illustrator?: string;
  products?: { jp?: string[]; en?: string[] };
  promo_sources?: { jp?: string[]; en?: string[] };
  img_path?: RawLocalized;
  yuyutei_sell_paths?: string[] | null;
  tcgplayer_product_ids?: number[] | null;
  delta_art_index?: number;
}

interface RawCard {
  card_number: string;
  name?: RawLocalized;
  card_type?: string | { support?: string };
  colors?: string[];
  hp?: number;
  life?: number;
  bloom_level?: string;
  tags?: RawLocalized[];
  oshi_skills?: Array<{
    kind?: string;
    holo_power?: number;
    name?: RawLocalized;
    text?: RawLocalized;
  }>;
  arts?: Array<{
    cheers?: string[];
    name?: RawLocalized;
    power?: string;
    text?: RawLocalized;
  }>;
  extra?: RawLocalized;
  effect?: RawLocalized;
  ability?: {
    kind?: string;
    name?: RawLocalized;
    text?: RawLocalized;
  };
  illustrations?: RawIllustration[];
}

interface RawProduct {
  name?: RawLocalized;
  short_name?: RawLocalized;
  release_date?: RawLocalized;
  category?: string;
}

type RawPriceEntry = [string, { y?: number; d?: number }];

function normalizeCardType(raw: RawCard['card_type']): {
  cardType: CardCategory;
  cardTypeLabel: string;
} {
  if (raw === 'oshi_holomem') return { cardType: 'oshi', cardTypeLabel: 'Oshi Holomem' };
  if (raw === 'holomem') return { cardType: 'holomem', cardTypeLabel: 'Holomem' };
  if (raw === 'cheer') return { cardType: 'cheer', cardTypeLabel: 'Cheer' };
  if (raw && typeof raw === 'object' && 'support' in raw && typeof raw.support === 'string') {
    const sub = raw.support.charAt(0).toUpperCase() + raw.support.slice(1);
    return { cardType: 'support', cardTypeLabel: `Support (${sub})` };
  }
  return { cardType: 'support', cardTypeLabel: 'Support' };
}

function buildSkills(card: RawCard): CardSkill[] {
  const result: CardSkill[] = [];
  if (Array.isArray(card.oshi_skills)) {
    for (const s of card.oshi_skills) {
      result.push({
        kind: s.kind === 'special' ? 'SP Oshi Skill' : 'Oshi Skill',
        cost: typeof s.holo_power === 'number' ? `Holo Power ${s.holo_power}` : '',
        name: s.name?.en || s.name?.jp || 'Skill',
        text: s.text?.en || s.text?.jp || '',
      });
    }
  }
  if (card.ability) {
    result.push({
      kind: card.ability.kind ? card.ability.kind.replace(/_/g, ' ') : 'Ability',
      cost: '',
      name: card.ability.name?.en || card.ability.name?.jp || 'Ability',
      text: card.ability.text?.en || card.ability.text?.jp || '',
    });
  }
  if (Array.isArray(card.arts)) {
    for (const a of card.arts) {
      result.push({
        kind: 'Arts',
        cost: a.power ? `Power ${a.power}` : '',
        name: a.name?.en || a.name?.jp || 'Arts',
        text: a.text?.en || a.text?.jp || '',
      });
    }
  }
  if (card.effect && (card.effect.en || card.effect.jp)) {
    result.push({
      kind: 'Effect',
      cost: '',
      name: 'Card Effect',
      text: card.effect.en || card.effect.jp || '',
    });
  }
  if (card.extra && (card.extra.en || card.extra.jp)) {
    result.push({
      kind: 'Extra',
      cost: '',
      name: 'Rule Note',
      text: card.extra.en || card.extra.jp || '',
    });
  }
  return result;
}

async function fetchJsonDirect<T>(
  url: string,
  timeoutMs = 25000,
  cacheMode: RequestCache = 'default'
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      mode: 'cors',
      cache: cacheMode,
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return (await resp.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads the pre-packaged offline market catalog bundled inside the APK (if present),
 * so freshly installed or cleared-storage APKs can still load cards and prices offline.
 */
export async function fetchBundledMarketSeed(): Promise<MarketResponse | null> {
  if (typeof window === 'undefined') return null;
  try {
    const base = import.meta.env.BASE_URL || '/';
    const url = `${base.endsWith('/') ? base : `${base}/`}bundled-cards/market-seed.json`;
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json') && !ct.includes('octet-stream') && ct !== '') {
      // Allow empty content-type from Capacitor asset loader, reject HTML SPA fallbacks
      if (ct.includes('text/html')) return null;
    }
    const parsed = (await resp.json()) as MarketResponse;
    if (Array.isArray(parsed?.variants) && parsed.variants.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Direct client-side fallback when /api/market is temporarily unreachable.
 * Fetches the public CORS-enabled JSON feeds directly from GitHub Pages.
 */
export async function fetchMarketDirectFallback(forceRefresh = false): Promise<MarketResponse> {
  const cacheMode: RequestCache = forceRefresh ? 'no-store' : 'default';
  const [rawCards, rawProducts, rawPrices] = await Promise.all([
    fetchJsonDirect<Record<string, RawCard>>(`${ASSETS_BASE}/hocg_cards.json`, 25000, cacheMode),
    fetchJsonDirect<Record<string, RawProduct>>(`${ASSETS_BASE}/hocg_products.json`, 25000, cacheMode),
    fetchJsonDirect<Record<string, RawPriceEntry>>(`${PRICES_BASE}/hocg_prices.json`, 25000, cacheMode),
  ]);

  const products: ProductInfo[] = Object.entries(rawProducts)
    .map(([code, prod]) => ({
      code,
      nameEn: prod.name?.en || prod.name?.jp || code,
      nameJp: prod.name?.jp || prod.name?.en || code,
      shortNameEn: prod.short_name?.en || prod.name?.en || code,
      shortNameJp: prod.short_name?.jp || prod.name?.jp || code,
      releaseDateJp: prod.release_date?.jp || null,
      releaseDateEn: prod.release_date?.en || null,
      category: prod.category || 'other',
    }))
    .sort((a, b) => {
      const dateA = a.releaseDateJp || a.releaseDateEn || '0000-00-00';
      const dateB = b.releaseDateJp || b.releaseDateEn || '0000-00-00';
      return dateB.localeCompare(dateA);
    });

  const variants: CardVariant[] = [];
  let pricedJp = 0;
  let pricedUs = 0;
  let pricedBoth = 0;

  for (const [cardKey, card] of Object.entries(rawCards)) {
    const { cardType, cardTypeLabel } = normalizeCardType(card.card_type);
    const isCheer = cardType === 'cheer' || cardKey.startsWith('hY');
    const nameEn = card.name?.en || card.name?.jp || cardKey;
    const nameJp = card.name?.jp || card.name?.en || cardKey;
    const colors = Array.isArray(card.colors) && card.colors.length > 0 ? card.colors : ['colorless'];
    const tags = Array.isArray(card.tags)
      ? card.tags.map((t) => t.en || t.jp || '').filter(Boolean)
      : [];
    const skills = buildSkills(card);
    const illustrations = Array.isArray(card.illustrations) ? card.illustrations : [];

    illustrations.forEach((il, idx) => {
      const rarity = (il.rarity || 'C').toUpperCase();
      const artIndex = typeof il.delta_art_index === 'number' ? il.delta_art_index : idx;
      const id = `${cardKey}__${rarity}__${idx}`;
      const setsJp = il.products?.jp || [];
      const setsEn = il.products?.en || [];
      const primarySet = setsJp[0] || setsEn[0] || cardKey.split('-')[0] || 'hPR';

      const yuyuteiKeys: string[] = [];
      let bestJpy: number | null = null;
      let jpUpdatedAt: string | null = null;

      if (Array.isArray(il.yuyutei_sell_paths)) {
        for (const sellPath of il.yuyutei_sell_paths) {
          if (typeof sellPath !== 'string' || !sellPath.startsWith('/')) continue;
          const fullKey = `https://yuyu-tei.jp/sell${sellPath}`;
          yuyuteiKeys.push(fullKey);
          const entry = rawPrices[fullKey];
          if (entry && entry[1] && typeof entry[1].y === 'number' && entry[1].y > 0) {
            if (bestJpy === null || entry[1].y < bestJpy) {
              bestJpy = entry[1].y;
              jpUpdatedAt = entry[0];
            }
          }
        }
      }

      const tcgplayerKeys: string[] = [];
      let bestUsd: number | null = null;
      let usUpdatedAt: string | null = null;

      if (Array.isArray(il.tcgplayer_product_ids)) {
        for (const prodId of il.tcgplayer_product_ids) {
          if (typeof prodId !== 'number' || !Number.isFinite(prodId)) continue;
          const fullKey = `https://www.tcgplayer.com/product/${Math.trunc(prodId)}`;
          tcgplayerKeys.push(fullKey);
          const entry = rawPrices[fullKey];
          if (entry && entry[1] && typeof entry[1].d === 'number' && entry[1].d > 0) {
            const usd = Math.round(entry[1].d) / 100;
            if (bestUsd === null || usd < bestUsd) {
              bestUsd = usd;
              usUpdatedAt = entry[0];
            }
          }
        }
      }

      if (bestJpy !== null) pricedJp++;
      if (bestUsd !== null) pricedUs++;
      if (bestJpy !== null && bestUsd !== null) pricedBoth++;

      const rawImgJp = il.img_path?.jp?.trim() || '';
      const rawImgEn = il.img_path?.en?.trim() || '';
      const imgJp =
        rawImgJp && !rawImgJp.startsWith('proxies/')
          ? `${ASSETS_BASE}/img/${rawImgJp}`
          : null;
      const imgEn =
        rawImgEn && !rawImgEn.startsWith('proxies/')
          ? `${ASSETS_BASE}/img_en/${rawImgEn}`
          : null;

      variants.push({
        id,
        cardNumber: cardKey,
        artIndex,
        nameEn,
        nameJp,
        cardType,
        cardTypeLabel,
        colors,
        rarity,
        illustrator: il.illustrator || '',
        setCode: primarySet,
        setsJp,
        setsEn,
        promoSource: il.promo_sources?.en?.[0] || il.promo_sources?.jp?.[0] || '',
        hp: typeof card.hp === 'number' ? card.hp : null,
        life: typeof card.life === 'number' ? card.life : null,
        bloomLevel: card.bloom_level || null,
        tags,
        skills,
        imgJp,
        imgEn,
        priceJpy: bestJpy,
        priceUsd: bestUsd,
        jpUpdatedAt,
        usUpdatedAt,
        yuyuteiKeys,
        tcgplayerKeys,
        isCheer,
      });
    });
  }

  return {
    variants,
    products,
    stats: {
      totalVariants: variants.length,
      totalCards: Object.keys(rawCards).length,
      pricedJp,
      pricedUs,
      pricedBoth,
      fetchedAt: new Date().toISOString(),
    },
  };
}

export function isStaticHost(): boolean {
  if (import.meta.env.VITE_STATIC_SITE === 'true') return true;
  if (typeof window !== 'undefined') {
    const h = window.location.hostname.toLowerCase();
    const p = window.location.protocol.toLowerCase();
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (h.endsWith('.github.io') || p === 'capacitor:' || p === 'file:' || Boolean(cap?.isNativePlatform?.())) {
      return true;
    }
  }
  return false;
}

export function getApiUrl(path: string): string {
  const base = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  return base ? `${base}${path}` : path;
}

export interface NormalizedHistoryPoint {
  ts: number;
  date: string;
  jpy?: number;
  usd?: number;
}

const CARD_NUMBER_PATTERN = /^[A-Za-z0-9_-]{3,28}$/;

export async function fetchCardHistoryDirectFallback(
  cardNumber: string,
  isCheer: boolean
): Promise<{ cardNumber: string; seriesByKey: Record<string, NormalizedHistoryPoint[]> }> {
  if (!CARD_NUMBER_PATTERN.test(cardNumber)) {
    return { cardNumber, seriesByKey: {} };
  }
  const setPrefix = cardNumber.split('-')[0];
  if (!setPrefix || !/^[A-Za-z0-9_]{2,16}$/.test(setPrefix)) {
    return { cardNumber, seriesByKey: {} };
  }

  const upstreamUrl = isCheer
    ? `${PRICES_BASE}/hY/${setPrefix}_history.json`
    : `${PRICES_BASE}/${setPrefix}/${cardNumber}_history.json`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(upstreamUrl, { signal: controller.signal, mode: 'cors' });
    if (resp.status === 404 || !resp.ok) {
      return { cardNumber, seriesByKey: {} };
    }
    const raw = (await resp.json()) as Record<string, RawPriceEntry[]>;
    const normalized: Record<string, NormalizedHistoryPoint[]> = {};

    for (const [serviceUrl, points] of Object.entries(raw)) {
      if (!Array.isArray(points)) continue;
      normalized[serviceUrl] = points
        .map(([iso, val]): NormalizedHistoryPoint | null => {
          const ts = Date.parse(iso);
          if (!Number.isFinite(ts) || !val) return null;
          const date = new Date(ts).toISOString().slice(0, 10);
          if (typeof val.y === 'number') {
            return { ts, date, jpy: val.y };
          }
          if (typeof val.d === 'number') {
            return { ts, date, usd: Math.round(val.d) / 100 };
          }
          return null;
        })
        .filter((p): p is NormalizedHistoryPoint => p !== null)
        .sort((a, b) => a.ts - b.ts);
    }

    return { cardNumber, seriesByKey: normalized };
  } catch {
    return { cardNumber, seriesByKey: {} };
  } finally {
    clearTimeout(timer);
  }
}

export interface RemoteStarterDeck {
  id: string;
  display: string;
  name: string;
  edition: 'JP' | 'EN';
  oshi: string;
  oshiOptions?: string[];
  mainDeck: Array<[string, number]>;
  cheerDeck: Array<[string, number]>;
}

export async function fetchStarterDecksDirectFallback(): Promise<RemoteStarterDeck[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const resp = await fetch(
      'https://raw.githubusercontent.com/Qrimpuff/hocg-deck-convert/main/src/sources/starter_decks.rs',
      { signal: controller.signal, mode: 'cors' }
    );
    if (!resp.ok) return [];
    const src = await resp.text();
    const blocks = src.split('DeckEntry {').slice(1);
    const decks: RemoteStarterDeck[] = [];
    for (const block of blocks) {
      const id = (block.match(/deck_id:\s*"([^"]+)"/) || [])[1];
      const display = (block.match(/display:\s*"([^"]+)"/) || [])[1];
      const name = (block.match(/name:\s*Some\("([^"]+)"/) || [])[1] || display;
      const oshi = (block.match(/oshi:\s*Some\(card\("([^"]+)"/) || [])[1];
      if (!id || !display || !oshi) continue;
      const oshiOptsBlock = (block.match(/oshi_options:\s*Some\(vec!\[([\s\S]*?)\]\)/) || [])[1];
      const oshiOptions = oshiOptsBlock
        ? Array.from(oshiOptsBlock.matchAll(/card\("([^"]+)"/g)).map((m) => m[1])
        : undefined;
      const mainBlock = (block.match(/main_deck:\s*vec!\[([\s\S]*?)\]/) || [])[1] || '';
      const cheerBlock = (block.match(/cheer_deck:\s*vec!\[([\s\S]*?)\]/) || [])[1] || '';
      const mainDeck: Array<[string, number]> = Array.from(
        mainBlock.matchAll(/card\("([^"]+)",\s*\([^)]+\),\s*(\d+)/g)
      ).map((m) => [m[1], Number(m[2])]);
      const cheerDeck: Array<[string, number]> = Array.from(
        cheerBlock.matchAll(/card\("([^"]+)",\s*\([^)]+\),\s*(\d+)/g)
      ).map((m) => [m[1], Number(m[2])]);
      decks.push({
        id,
        display,
        name,
        edition: /\(EN\)/i.test(display) || /\bEN$/i.test(id) ? 'EN' : 'JP',
        oshi,
        ...(oshiOptions && oshiOptions.length > 1 ? { oshiOptions } : {}),
        mainDeck,
        cheerDeck,
      });
    }
    return decks;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
