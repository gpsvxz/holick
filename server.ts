import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import sharp from 'sharp';
import { fileURLToPath } from 'url';
import zlib from 'zlib';

sharp.concurrency(2);
sharp.cache({ memory: 32, files: 0, items: 64 });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ASSETS_BASE = 'https://qrimpuff.github.io/hocg-fan-sim-assets';
const PRICES_BASE = 'https://qrimpuff.github.io/hocg-fan-sim-prices';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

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
  url?: RawLocalized;
}

type RawPriceEntry = [string, { y?: number; d?: number }];

export interface NormalizedVariant {
  id: string;
  cardNumber: string;
  artIndex: number;
  nameEn: string;
  nameJp: string;
  cardType: 'oshi' | 'holomem' | 'support' | 'cheer';
  cardTypeLabel: string;
  colors: string[];
  rarity: string;
  illustrator: string;
  setCode: string;
  setsJp: string[];
  setsEn: string[];
  promoSource: string;
  hp: number | null;
  life: number | null;
  bloomLevel: string | null;
  tags: string[];
  skills: Array<{
    kind: string;
    cost: string;
    name: string;
    text: string;
  }>;
  imgJp: string | null;
  imgEn: string | null;
  priceJpy: number | null;
  priceUsd: number | null;
  jpUpdatedAt: string | null;
  usUpdatedAt: string | null;
  yuyuteiKeys: string[];
  tcgplayerKeys: string[];
  isCheer: boolean;
}

export interface NormalizedProduct {
  code: string;
  nameEn: string;
  nameJp: string;
  shortNameEn: string;
  shortNameJp: string;
  releaseDateJp: string | null;
  releaseDateEn: string | null;
  category: string;
}

interface MarketCachePayload {
  variants: NormalizedVariant[];
  products: NormalizedProduct[];
  stats: {
    totalVariants: number;
    totalCards: number;
    pricedJp: number;
    pricedUs: number;
    pricedBoth: number;
    fetchedAt: string;
  };
}

interface MarketCacheEntry {
  data: MarketCachePayload;
  rawBuf: Buffer;
  gzipBuf: Buffer;
  brBuf: Buffer;
  etag: string;
  expiresAt: number;
  lastRefreshAt: number;
}

let marketCache: MarketCacheEntry | null = null;
const historyCache = new Map<string, { data: unknown; expiresAt: number }>();

const MARKET_TTL_MS = 15 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 60 * 1000;
const HISTORY_TTL_MS = 30 * 60 * 1000;

function sendCompressedJson(
  req: express.Request,
  res: express.Response,
  payload: unknown
) {
  const rawBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const ae = String(req.headers['accept-encoding'] || '');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding');
  if (rawBuf.length >= 1024 && ae.includes('br')) {
    const br = zlib.brotliCompressSync(rawBuf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
    });
    res.setHeader('Content-Encoding', 'br');
    res.send(br);
    return;
  }
  if (rawBuf.length >= 1024 && ae.includes('gzip')) {
    const gz = zlib.gzipSync(rawBuf, { level: 6 });
    res.setHeader('Content-Encoding', 'gzip');
    res.send(gz);
    return;
  }
  res.send(rawBuf);
}

function normalizeCardType(raw: RawCard['card_type']): {
  cardType: 'oshi' | 'holomem' | 'support' | 'cheer';
  cardTypeLabel: string;
} {
  if (raw === 'oshi_holomem') {
    return { cardType: 'oshi', cardTypeLabel: 'Oshi Holomem' };
  }
  if (raw === 'holomem') {
    return { cardType: 'holomem', cardTypeLabel: 'Holomem' };
  }
  if (raw === 'cheer') {
    return { cardType: 'cheer', cardTypeLabel: 'Cheer' };
  }
  if (raw && typeof raw === 'object' && 'support' in raw && typeof raw.support === 'string') {
    const sub = raw.support.charAt(0).toUpperCase() + raw.support.slice(1);
    return { cardType: 'support', cardTypeLabel: `Support (${sub})` };
  }
  return { cardType: 'support', cardTypeLabel: 'Support' };
}

function buildSkills(card: RawCard): NormalizedVariant['skills'] {
  const result: NormalizedVariant['skills'] = [];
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

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 25000, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'HoloTell/1.0',
        },
      });
      if (!resp.ok) {
        throw new Error(`Upstream HTTP ${resp.status} for ${url}`);
      }
      return (await resp.json()) as T;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Failed to fetch ${url}`);
}

async function loadMarketData(forceRefresh = false): Promise<MarketCacheEntry> {
  const now = Date.now();
  if (marketCache) {
    if (!forceRefresh && now < marketCache.expiresAt) {
      return marketCache;
    }
    if (forceRefresh && now - marketCache.lastRefreshAt < REFRESH_COOLDOWN_MS) {
      return marketCache;
    }
  }

  let rawCards: Record<string, RawCard>;
  let rawProducts: Record<string, RawProduct>;
  let rawPrices: Record<string, RawPriceEntry>;
  try {
    [rawCards, rawProducts, rawPrices] = await Promise.all([
      fetchJsonWithTimeout<Record<string, RawCard>>(`${ASSETS_BASE}/hocg_cards.json`),
      fetchJsonWithTimeout<Record<string, RawProduct>>(`${ASSETS_BASE}/hocg_products.json`),
      fetchJsonWithTimeout<Record<string, RawPriceEntry>>(`${PRICES_BASE}/hocg_prices.json`),
    ]);
  } catch (err) {
    if (marketCache) {
      console.warn('Upstream refresh failed, serving stale market cache:', err instanceof Error ? err.message : err);
      return marketCache;
    }
    throw err;
  }

  const products: NormalizedProduct[] = Object.entries(rawProducts)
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

  const variants: NormalizedVariant[] = [];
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
      const primarySet =
        setsJp[0] || setsEn[0] || cardKey.split('-')[0] || 'hPR';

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

      // Official JP artwork lives under /img/; official EN artwork lives under /img_en/.
      // Fan-translated proxy paths (proxies/...) are excluded so unavailable variants clearly show fallback art + overlay.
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

  const payload: MarketCachePayload = {
    variants,
    products,
    stats: {
      totalVariants: variants.length,
      totalCards: Object.keys(rawCards).length,
      pricedJp,
      pricedUs,
      pricedBoth,
      fetchedAt: new Date(now).toISOString(),
    },
  };

  const rawBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzipBuf = zlib.gzipSync(rawBuf, { level: 6 });
  const brBuf = zlib.brotliCompressSync(rawBuf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
  });
  const etag = `"${crypto.createHash('sha1').update(rawBuf).digest('hex').slice(0, 16)}"`;

  marketCache = {
    data: payload,
    rawBuf,
    gzipBuf,
    brBuf,
    etag,
    expiresAt: now + MARKET_TTL_MS,
    lastRefreshAt: now,
  };

  return marketCache;
}

const CARD_NUMBER_PATTERN = /^[A-Za-z0-9_-]{3,28}$/;

async function fetchCardHistory(cardNumber: string, isCheer: boolean) {
  if (!CARD_NUMBER_PATTERN.test(cardNumber)) {
    throw new Error('Invalid card number format');
  }
  const setPrefix = cardNumber.split('-')[0];
  if (!setPrefix || !/^[A-Za-z0-9_]{2,16}$/.test(setPrefix)) {
    throw new Error('Invalid set prefix');
  }

  const upstreamUrl = isCheer
    ? `${PRICES_BASE}/hY/${setPrefix}_history.json`
    : `${PRICES_BASE}/${setPrefix}/${cardNumber}_history.json`;

  const now = Date.now();
  const cached = historyCache.get(upstreamUrl);
  if (cached && now < cached.expiresAt) {
    return cached.data;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(upstreamUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (resp.status === 404) {
      const empty = {};
      historyCache.set(upstreamUrl, { data: empty, expiresAt: now + HISTORY_TTL_MS });
      return empty;
    }
    if (!resp.ok) {
      throw new Error(`History upstream returned ${resp.status}`);
    }
    const raw = (await resp.json()) as Record<string, RawPriceEntry[]>;
    const normalized: Record<string, Array<{ ts: number; date: string; jpy?: number; usd?: number }>> = {};

    for (const [serviceUrl, points] of Object.entries(raw)) {
      if (!Array.isArray(points)) continue;
      normalized[serviceUrl] = points
        .map(([iso, val]) => {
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
        .filter((p): p is NonNullable<typeof p> => p !== null)
        .sort((a, b) => a.ts - b.ts);
    }

    if (historyCache.size >= 500) {
      const oldestKey = historyCache.keys().next().value;
      if (oldestKey) historyCache.delete(oldestKey);
    }
    historyCache.set(upstreamUrl, { data: normalized, expiresAt: now + HISTORY_TTL_MS });
    return normalized;
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, cached: Boolean(marketCache) });
  });

  app.get('/api/market', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === '1';
      const entry = await loadMarketData(forceRefresh);
      res.setHeader('ETag', entry.etag);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
      if (!forceRefresh && req.headers['if-none-match'] === entry.etag) {
        res.status(304).end();
        return;
      }
      const ae = String(req.headers['accept-encoding'] || '');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (ae.includes('br')) {
        res.setHeader('Content-Encoding', 'br');
        res.send(entry.brBuf);
        return;
      }
      if (ae.includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        res.send(entry.gzipBuf);
        return;
      }
      res.send(entry.rawBuf);
    } catch (err) {
      console.error('Failed to load market data:', err);
      res.status(502).json({
        error: 'Unable to fetch Hololive OCG market data right now. Please retry shortly.',
      });
    }
  });

  app.get('/api/history/:cardNumber', async (req, res) => {
    try {
      const cardNumber = String(req.params.cardNumber || '').trim();
      const isCheer = req.query.isCheer === '1';
      if (!CARD_NUMBER_PATTERN.test(cardNumber)) {
        res.status(400).json({ error: 'Invalid card number.' });
        return;
      }
      const data = await fetchCardHistory(cardNumber, isCheer);
      res.setHeader('Cache-Control', 'public, max-age=900');
      sendCompressedJson(req, res, { cardNumber, seriesByKey: data });
    } catch (err) {
      console.error('Failed to fetch price history:', err);
      res.status(502).json({ error: 'Price history temporarily unavailable.' });
    }
  });

  // Live Starter Decks sync from Qrimpuff/hocg-deck-convert (cached 1 hour)
  interface RemoteStarterDeck {
    id: string;
    display: string;
    name: string;
    edition: 'JP' | 'EN';
    oshi: string;
    oshiOptions?: string[];
    mainDeck: Array<[string, number]>;
    cheerDeck: Array<[string, number]>;
  }
  let starterDecksCache: { data: RemoteStarterDeck[]; expiresAt: number } | null = null;

  app.get('/api/starter-decks', async (_req, res) => {
    const now = Date.now();
    if (starterDecksCache && now < starterDecksCache.expiresAt) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json({ decks: starterDecksCache.data });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const upstream = await fetch(
        'https://raw.githubusercontent.com/Qrimpuff/hocg-deck-convert/main/src/sources/starter_decks.rs',
        { signal: controller.signal, headers: { 'User-Agent': 'HoloTell/1.0' } }
      );
      if (!upstream.ok) {
        throw new Error(`Upstream HTTP ${upstream.status}`);
      }
      const src = await upstream.text();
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
      if (decks.length > 0) {
        starterDecksCache = { data: decks, expiresAt: now + 60 * 60 * 1000 };
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json({ decks });
    } catch {
      res.status(502).json({ error: 'Unable to sync starter decks right now.' });
    } finally {
      clearTimeout(timer);
    }
  });

  // Strictly allowlisted Bushiroad Deck Log (JP & EN) importer proxy (cached 10 minutes)
  interface DeckLogCardRow {
    cardNumber: string;
    quantity: number;
    rarity?: string;
    section: 'oshi' | 'main' | 'cheer';
  }
  interface DeckLogNormalized {
    code: string;
    title: string;
    edition: 'JP' | 'EN';
    gameTitleId: number | null;
    sourceUrl: string;
    oshi: DeckLogCardRow[];
    mainDeck: DeckLogCardRow[];
    cheerDeck: DeckLogCardRow[];
    lines: string[];
    totalCards: number;
  }

  type DeckLogTarget = 'jp' | 'en' | 'en-ja';

  const deckLogCache = new Map<string, { data: DeckLogNormalized; expiresAt: number }>();
  const DECK_LOG_TTL_MS = 10 * 60 * 1000;
  const DECK_LOG_CODE_PATTERN = /^[A-Za-z0-9]{4,16}$/;
  const DECK_LOG_TARGET_CONFIG: Record<
    DeckLogTarget,
    { origin: string; apiPathPrefix: string; refererPrefix: string }
  > = {
    jp: {
      origin: 'https://decklog.bushiroad.com',
      apiPathPrefix: '/system/app/api/view',
      refererPrefix: '/view',
    },
    en: {
      origin: 'https://decklog-en.bushiroad.com',
      apiPathPrefix: '/system/app/api/view',
      refererPrefix: '/view',
    },
    'en-ja': {
      origin: 'https://decklog-en.bushiroad.com',
      apiPathPrefix: '/system/app-ja/api/view',
      refererPrefix: '/ja/view',
    },
  };
  const DECK_LOG_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

  interface RawDeckLogCard {
    card_number?: unknown;
    card_no?: unknown;
    num?: unknown;
    rare?: unknown;
    rarity?: unknown;
  }
  interface RawDeckLogResponse {
    deck_id?: unknown;
    title?: unknown;
    game_title_id?: unknown;
    p_list?: unknown;
    list?: unknown;
    sub_list?: unknown;
  }

  function extractGameTitleId(rawDeck: RawDeckLogResponse): number | null {
    if (typeof rawDeck.game_title_id === 'number' && Number.isFinite(rawDeck.game_title_id)) {
      return Math.trunc(rawDeck.game_title_id);
    }
    if (typeof rawDeck.game_title_id === 'string' && /^\d+$/.test(rawDeck.game_title_id.trim())) {
      return Number(rawDeck.game_title_id.trim());
    }
    return null;
  }

  function deckHasCards(rawDeck: RawDeckLogResponse): boolean {
    return (
      (Array.isArray(rawDeck.p_list) && rawDeck.p_list.length > 0) ||
      (Array.isArray(rawDeck.list) && rawDeck.list.length > 0) ||
      (Array.isArray(rawDeck.sub_list) && rawDeck.sub_list.length > 0)
    );
  }

  function parseDeckLogInput(
    rawInput: string,
    rawRegion: string
  ): { code: string; targetsToTry: DeckLogTarget[]; isJaOnEn: boolean } | { error: string } {
    const trimmed = rawInput.trim();
    if (!trimmed || trimmed.length > 400) {
      return { error: 'Enter a valid Bushiroad Deck Log URL or deck code.' };
    }

    const regionPref =
      rawRegion === 'jp' || rawRegion === 'en' ? rawRegion : 'auto';

    // Extract embedded Deck Log URL if pasted with surrounding text or missing https://
    const embeddedUrlMatch = trimmed.match(
      /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*bushiroad\.com\/[^\s<>"'`)\]]*/i
    );

    if (embeddedUrlMatch || trimmed.includes('decklog') || trimmed.includes('/')) {
      const candidateStr = embeddedUrlMatch ? embeddedUrlMatch[0] : trimmed;
      const normalizedUrlStr = /^https?:\/\//i.test(candidateStr)
        ? candidateStr.replace(/^http:\/\//i, 'https://')
        : `https://${candidateStr}`;
      let parsed: URL;
      try {
        parsed = new URL(normalizedUrlStr);
      } catch {
        return { error: 'Invalid Deck Log URL format.' };
      }
      if (parsed.protocol !== 'https:') {
        return { error: 'Deck Log URL must use https://.' };
      }
      const host = parsed.hostname.toLowerCase();
      if (host !== 'decklog.bushiroad.com' && host !== 'decklog-en.bushiroad.com') {
        return {
          error: 'Only decklog.bushiroad.com and decklog-en.bushiroad.com links are supported.',
        };
      }
      const pathMatch = parsed.pathname.match(
        /^\/(?:(ja|en)\/)?(?:view|detail)\/([A-Za-z0-9]{4,16})\/?$/i
      );
      if (!pathMatch) {
        return {
          error: 'Deck Log URL must point to a /view/<CODE> deck page.',
        };
      }
      const langSegment = (pathMatch[1] || '').toLowerCase();
      const isJaOnEn = langSegment === 'ja' && host === 'decklog-en.bushiroad.com';
      const code = pathMatch[2].toUpperCase();
      const targetsToTry: DeckLogTarget[] =
        host === 'decklog-en.bushiroad.com'
          ? isJaOnEn
            ? ['en-ja', 'en']
            : ['en', 'en-ja']
          : ['jp'];
      return {
        code,
        targetsToTry,
        isJaOnEn,
      };
    }

    const bareCode = trimmed.replace(/^#/, '').toUpperCase();
    if (!DECK_LOG_CODE_PATTERN.test(bareCode)) {
      return {
        error: 'Deck code must be 4–16 letters/numbers (e.g., 5ABCD) or a full Deck Log URL.',
      };
    }

    const targetsToTry: DeckLogTarget[] =
      regionPref === 'jp'
        ? ['jp', 'en-ja']
        : regionPref === 'en'
        ? ['en', 'en-ja']
        : ['jp', 'en', 'en-ja'];

    return { code: bareCode, targetsToTry, isJaOnEn: false };
  }

  async function fetchDeckLogFromTarget(
    target: DeckLogTarget,
    code: string
  ): Promise<{ rawDeck: RawDeckLogResponse; actualTarget: DeckLogTarget } | null> {
    const cfg = DECK_LOG_TARGET_CONFIG[target];
    const apiUrl = `${cfg.origin}${cfg.apiPathPrefix}/${encodeURIComponent(code)}`;
    const refererUrl = `${cfg.origin}${cfg.refererPrefix}/${encodeURIComponent(code)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const resp = await fetch(apiUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'User-Agent': DECK_LOG_USER_AGENT,
          Accept: 'application/json, text/plain, */*',
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Origin: cfg.origin,
          Referer: refererUrl,
        },
        body: '{}',
      });
      if (!resp.ok) {
        return null;
      }
      const text = await resp.text();
      if (!text || text.trim().startsWith('<')) {
        return null;
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return null;
      }
      if (!json || typeof json !== 'object' || Array.isArray(json)) {
        return null;
      }
      const obj = json as RawDeckLogResponse;
      if (deckHasCards(obj)) {
        return { rawDeck: obj, actualTarget: target };
      }
      // decklog-en /system/app/api/view returns metadata with game_title_id=108 but omits card arrays;
      // the full deck payload lives under /system/app-ja/api/view.
      const gid = extractGameTitleId(obj);
      if (target === 'en' && gid === 108) {
        return await fetchDeckLogFromTarget('en-ja', code);
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function sanitizeDeckLogCards(
    rawList: unknown,
    section: 'oshi' | 'main' | 'cheer'
  ): DeckLogCardRow[] {
    if (!Array.isArray(rawList)) return [];
    const rows: DeckLogCardRow[] = [];
    for (const entry of rawList.slice(0, 120)) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as RawDeckLogCard;
      const rawCardNumber =
        typeof item.card_number === 'string'
          ? item.card_number.trim()
          : typeof item.card_no === 'string'
          ? item.card_no.trim()
          : '';
      if (!rawCardNumber || rawCardNumber.length > 32) continue;
      const numVal = Number(item.num);
      const quantity = Number.isFinite(numVal)
        ? Math.max(1, Math.min(50, Math.round(numVal)))
        : 1;
      const rawRarity =
        typeof item.rare === 'string'
          ? item.rare.trim().toUpperCase()
          : typeof item.rarity === 'string'
          ? item.rarity.trim().toUpperCase()
          : '';
      const safeRarity =
        rawRarity && /^[A-Z0-9+]{1,8}$/.test(rawRarity) ? rawRarity : undefined;
      rows.push({
        cardNumber: rawCardNumber,
        quantity,
        ...(safeRarity ? { rarity: safeRarity } : {}),
        section,
      });
    }
    return rows;
  }

  app.get('/api/decklog', async (req, res) => {
    try {
      const rawInput = typeof req.query.input === 'string' ? req.query.input : '';
      const rawRegion = typeof req.query.region === 'string' ? req.query.region.toLowerCase() : 'auto';
      const parsed = parseDeckLogInput(rawInput, rawRegion);
      if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const { code, targetsToTry, isJaOnEn } = parsed;
      const cacheKey = `${targetsToTry.join(',')}:${isJaOnEn ? 'ja' : ''}:${code}`;
      const now = Date.now();
      const cached = deckLogCache.get(cacheKey);
      if (cached && now < cached.expiresAt) {
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.json(cached.data);
        return;
      }

      let matchedTarget: DeckLogTarget | null = null;
      let rawDeck: RawDeckLogResponse | null = null;
      let sawNonHocgGame = false;
      const visitedTargets = new Set<DeckLogTarget>();

      for (const target of targetsToTry) {
        if (visitedTargets.has(target)) continue;
        visitedTargets.add(target);
        try {
          const result = await fetchDeckLogFromTarget(target, code);
          if (!result) continue;
          visitedTargets.add(result.actualTarget);

          const candidateOshi = sanitizeDeckLogCards(result.rawDeck.p_list, 'oshi');
          const candidateMain = sanitizeDeckLogCards(result.rawDeck.list, 'main');
          const candidateCheer = sanitizeDeckLogCards(result.rawDeck.sub_list, 'cheer');
          const candidateRows = [...candidateOshi, ...candidateMain, ...candidateCheer];
          const gid = extractGameTitleId(result.rawDeck);
          // Hololive OCG game_title_id values: 9 (JP), 8 (EN), 108 (JP cards on EN Deck Log)
          const isHocgGameId = gid === 8 || gid === 9 || gid === 108;
          const hasHocgCardPrefix = candidateRows.some((r) =>
            /^h[A-Za-z0-9]+-/i.test(r.cardNumber)
          );

          if (gid !== null && !isHocgGameId && !hasHocgCardPrefix) {
            // Same deck code can belong to another Bushiroad game on JP Deck Log while existing as HOCG on EN Deck Log
            sawNonHocgGame = true;
            continue;
          }

          matchedTarget = result.actualTarget;
          rawDeck = result.rawDeck;
          break;
        } catch {
          // Try next endpoint if available
        }
      }

      if (!rawDeck || !matchedTarget) {
        if (sawNonHocgGame) {
          res.status(422).json({
            error: 'This Deck Log code belongs to another Bushiroad game, not Hololive OCG.',
          });
          return;
        }
        res.status(404).json({
          error:
            'Deck not found on Bushiroad Deck Log. Double-check the deck code or switch between JP and EN Deck Log.',
        });
        return;
      }

      const oshi = sanitizeDeckLogCards(rawDeck.p_list, 'oshi');
      const mainDeck = sanitizeDeckLogCards(rawDeck.list, 'main');
      const cheerDeck = sanitizeDeckLogCards(rawDeck.sub_list, 'cheer');
      const allRows = [...oshi, ...mainDeck, ...cheerDeck].slice(0, 200);
      const gameTitleId = extractGameTitleId(rawDeck);

      const edition: 'JP' | 'EN' =
        gameTitleId === 8
          ? 'EN'
          : gameTitleId === 9 || gameTitleId === 108 || matchedTarget === 'en-ja' || isJaOnEn
          ? 'JP'
          : matchedTarget === 'en'
          ? 'EN'
          : 'JP';

      const safeTitle =
        typeof rawDeck.title === 'string' && rawDeck.title.trim()
          ? rawDeck.title.trim().slice(0, 100)
          : `Deck Log ${code}`;

      const sourceUrl =
        matchedTarget === 'en-ja' || (matchedTarget === 'en' && (gameTitleId === 108 || isJaOnEn))
          ? `https://decklog-en.bushiroad.com/ja/view/${code}`
          : matchedTarget === 'en'
          ? `https://decklog-en.bushiroad.com/view/${code}`
          : `https://decklog.bushiroad.com/view/${code}`;

      const formatRow = (r: DeckLogCardRow) =>
        r.rarity ? `${r.quantity} ${r.cardNumber} ${r.rarity}` : `${r.quantity} ${r.cardNumber}`;

      const lines: string[] = [];
      if (oshi.length > 0) {
        lines.push('# Oshi', ...oshi.map(formatRow));
      }
      if (mainDeck.length > 0) {
        lines.push('# Main Deck', ...mainDeck.map(formatRow));
      }
      if (cheerDeck.length > 0) {
        lines.push('# Cheer Deck', ...cheerDeck.map(formatRow));
      }

      const totalCards = allRows.reduce((sum, r) => sum + r.quantity, 0);
      const normalized: DeckLogNormalized = {
        code,
        title: safeTitle,
        edition,
        gameTitleId,
        sourceUrl,
        oshi,
        mainDeck,
        cheerDeck,
        lines,
        totalCards,
      };

      if (deckLogCache.size >= 200) {
        const oldestKey = deckLogCache.keys().next().value;
        if (oldestKey) deckLogCache.delete(oldestKey);
      }
      deckLogCache.set(cacheKey, { data: normalized, expiresAt: now + DECK_LOG_TTL_MS });

      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(normalized);
    } catch (err) {
      console.error('Failed to fetch Bushiroad Deck Log:', err);
      res.status(502).json({
        error: 'Unable to reach Bushiroad Deck Log right now. Please try again shortly.',
      });
    }
  });

  // Live HoloArchive Google Docs scraper + Bushiroad Deck Log resolver (cached 30 min)
  type HoloArchiveColor = 'white' | 'green' | 'red' | 'blue' | 'purple' | 'yellow';
  const HOLOARCHIVE_DOCS: Record<HoloArchiveColor, string> = {
    white: '1jU2ylyRSEje-zAIggsCQg6wxE8Nf9eQ3QdxyYMFvyNk',
    green: '17ujgtoUaj0klaZ64h0axiWo3ljUWjQ-p5D_x-wfYl-A',
    red: '1uXCqIqNBotlLhZ94aGoqLeKTK3BBnUvcc4K43oRWGFo',
    blue: '1U2waQtIuD38vgjR-1NiDkuP2fqyFj3ti3tPy0EYja4k',
    purple: '1DB5Asfkb5laCbYRMPGAgjmrV9Kf6yKp-sQqD-9WJGbg',
    yellow: '1bb40IWIkIZeHfVeOxg2VtLW2ocr6b3faRkv8qzV1N3U',
  };
  const DOC_ID_PATTERN = /^[A-Za-z0-9_-]{20,80}$/;

  interface HoloArchiveParsedMeta {
    color: HoloArchiveColor;
    deck: string;
    deckNote: string;
    variant: string;
    set: string;
    stats: {
      early?: string;
      late?: string;
      difficulty?: string;
      consistency?: string;
    };
    summary: string;
    code: string;
    url: string;
  }

  interface HoloArchivePayload {
    source: string;
    updatedAt: string;
    docs: Record<HoloArchiveColor, string>;
    recipes: Array<{
      id: string;
      color: HoloArchiveColor;
      deck: string;
      deckNote?: string;
      variant: string;
      set: string;
      stats: HoloArchiveParsedMeta['stats'];
      summary: string;
      code: string;
      sourceUrl: string;
      deckLogTitle?: string;
      edition: 'JP' | 'EN';
      oshi: Array<{ cardNumber: string; quantity: number; rarity?: string }>;
      mainDeck: Array<{ cardNumber: string; quantity: number; rarity?: string }>;
      cheerDeck: Array<{ cardNumber: string; quantity: number; rarity?: string }>;
      totalCards: number;
    }>;
    liveSynced: boolean;
    failedCodes: string[];
  }

  let holoArchiveCache: {
    data: HoloArchivePayload;
    expiresAt: number;
    lastRefreshAt: number;
  } | null = null;
  const HOLOARCHIVE_TTL_MS = 30 * 60 * 1000;
  const HOLOARCHIVE_COOLDOWN_MS = 30 * 1000;

  function decodeHtmlEntities(input: string): string {
    return input
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
      })
      .replace(/&#(\d+);/g, (_m, dec) => {
        const cp = parseInt(dec, 10);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
      })
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ');
  }

  function extractRealDeckLogUrlFromHref(rawHref: string): string | null {
    let href = decodeHtmlEntities(rawHref).trim();
    if (href.includes('google.com/url?')) {
      try {
        const u = new URL(href);
        const q = u.searchParams.get('q');
        if (q) href = q;
      } catch {
        // Keep raw href
      }
    }
    const m = href.match(
      /^https:\/\/decklog(?:-en)?\.bushiroad\.com\/(?:(?:ja|en)\/)?view\/([A-Za-z0-9]{4,16})/i
    );
    return m ? m[0] : null;
  }

  function parseHoloArchiveMobileHtml(
    color: HoloArchiveColor,
    rawHtml: string
  ): HoloArchiveParsedMeta[] {
    const bodyIdx = rawHtml.indexOf('<body');
    const body = bodyIdx >= 0 ? rawHtml.slice(bodyIdx) : rawHtml;

    type EventItem =
      | { kind: 'br' }
      | { kind: 'text'; fontSize: number; href: string | null; text: string };

    const items: EventItem[] = [];
    const fontStack: number[] = [11];
    const linkStack: Array<string | null> = [null];
    const tagRegex = /<(\/?)([a-zA-Z0-9]+)\b([^>]*)>|([^<]+)/g;
    let m: RegExpExecArray | null;

    while ((m = tagRegex.exec(body)) !== null) {
      if (m[4] !== undefined) {
        const decoded = decodeHtmlEntities(m[4]);
        if (decoded) {
          items.push({
            kind: 'text',
            fontSize: fontStack[fontStack.length - 1],
            href: linkStack[linkStack.length - 1],
            text: decoded,
          });
        }
        continue;
      }

      const isClose = m[1] === '/';
      const tag = (m[2] || '').toLowerCase();
      const attrs = m[3] || '';

      if (tag === 'p' || tag === 'div' || tag === 'br' || tag === 'li' || tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
        items.push({ kind: 'br' });
      }
      if (tag === 'span') {
        if (isClose) {
          if (fontStack.length > 1) fontStack.pop();
        } else {
          const fsMatch = attrs.match(/font-size:\s*(\d+(?:\.\d+)?)pt/i);
          fontStack.push(fsMatch ? Number(fsMatch[1]) : fontStack[fontStack.length - 1]);
        }
      }
      if (tag === 'a') {
        if (isClose) {
          if (linkStack.length > 1) linkStack.pop();
        } else {
          const hrefMatch = attrs.match(/href\s*=\s*"([^"]+)"/i) || attrs.match(/href\s*=\s*'([^']+)'/i);
          linkStack.push(hrefMatch ? hrefMatch[1] : null);
        }
      }
    }

    const lines: Array<Array<{ fontSize: number; href: string | null; text: string }>> = [];
    let curLine: Array<{ fontSize: number; href: string | null; text: string }> = [];
    for (const ev of items) {
      if (ev.kind === 'br') {
        if (curLine.length > 0) {
          lines.push(curLine);
          curLine = [];
        }
      } else {
        curLine.push({ fontSize: ev.fontSize, href: ev.href, text: ev.text });
      }
    }
    if (curLine.length > 0) lines.push(curLine);

    let curDeck: string | null = null;
    let curDeckNote = '';
    let curDeckDesc = '';
    let curVariant: string | null = null;
    let curVariantDesc = '';
    let curSet = '';
    let curStats: HoloArchiveParsedMeta['stats'] = {};
    const results: HoloArchiveParsedMeta[] = [];

    for (const line of lines) {
      const fullTxt = line
        .map((t) => t.text)
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      if (!fullTxt) continue;
      const maxFs = line.reduce((acc, t) => (t.text.trim() ? Math.max(acc, t.fontSize) : acc), 0);

      if (/^(JP|EN)\s+Tier\s+List/i.test(fullTxt)) {
        break;
      }

      const foundUrls: string[] = [];
      for (const seg of line) {
        if (seg.href) {
          const dlUrl = extractRealDeckLogUrlFromHref(seg.href);
          if (dlUrl && !foundUrls.includes(dlUrl)) {
            foundUrls.push(dlUrl);
          }
        }
      }
      if (foundUrls.length > 0) {
        for (const u of foundUrls) {
          const code = u.replace(/\/+$/, '').split('/').pop()!.toUpperCase();
          results.push({
            color,
            deck: curDeck || 'Unknown Deck',
            deckNote: curDeckNote,
            variant: curVariant || curDeck || 'Standard',
            set: curSet,
            stats: { ...curStats },
            summary: (curVariantDesc || curDeckDesc).slice(0, 360),
            code,
            url: u,
          });
        }
        continue;
      }

      if (
        maxFs >= 32 &&
        fullTxt.length < 80 &&
        !fullTxt.toLowerCase().startsWith('holoarchive') &&
        !fullTxt.toLowerCase().includes('coloured decks')
      ) {
        if (fullTxt.startsWith('(') && fullTxt.endsWith(')')) {
          curDeckNote = fullTxt.slice(1, -1).trim();
        } else {
          curDeck = fullTxt;
          curDeckNote = '';
          curDeckDesc = '';
          curVariant = null;
          curVariantDesc = '';
          curSet = '';
          curStats = {};
        }
        continue;
      }

      if (
        maxFs >= 23 &&
        maxFs < 32 &&
        fullTxt.length < 90 &&
        !/^(Early|Late|Difficulty|Consistency)\b/i.test(fullTxt)
      ) {
        curVariant = fullTxt;
        curVariantDesc = '';
        curStats = {};
        continue;
      }

      const setMatch = fullTxt.match(
        /^(Set\s+\d+(?:\s*[-–]\s*\d+)?(?:\s*\([^)]+\))?|Extra\s+Booster\s+\d+|Start\s+Deck[^:\n]*)$/i
      );
      if (setMatch) {
        curSet = setMatch[1].trim();
        continue;
      }

      let isStat = false;
      const statPairs: Array<[keyof HoloArchiveParsedMeta['stats'], string]> = [
        ['early', 'Early Strength:'],
        ['late', 'Late Strength:'],
        ['difficulty', 'Difficulty:'],
        ['consistency', 'Consistency:'],
      ];
      for (const [key, prefix] of statPairs) {
        if (fullTxt.startsWith(prefix)) {
          curStats[key] = fullTxt.slice(prefix.length).trim();
          isStat = true;
          break;
        }
      }
      if (!isStat && curDeck && fullTxt.length > 35) {
        if (curVariant && !curVariantDesc) {
          curVariantDesc = fullTxt;
        } else if (!curVariant && !curDeckDesc) {
          curDeckDesc = fullTxt;
        }
      }
    }

    return results;
  }

  async function resolveHoloArchiveDeck(meta: HoloArchiveParsedMeta) {
    const isJaOnEn = /decklog-en\.bushiroad\.com\/ja\//i.test(meta.url);
    const isEn = /decklog-en\.bushiroad\.com\/view\//i.test(meta.url);
    const targets: DeckLogTarget[] = isJaOnEn
      ? ['en-ja', 'jp', 'en']
      : isEn
      ? ['en', 'en-ja']
      : ['jp', 'en-ja'];

    for (const target of targets) {
      try {
        const fetched = await fetchDeckLogFromTarget(target, meta.code);
        if (!fetched) continue;
        const oshi = sanitizeDeckLogCards(fetched.rawDeck.p_list, 'oshi').map((r) => ({
          cardNumber: r.cardNumber,
          quantity: r.quantity,
          ...(r.rarity ? { rarity: r.rarity } : {}),
        }));
        const mainDeck = sanitizeDeckLogCards(fetched.rawDeck.list, 'main').map((r) => ({
          cardNumber: r.cardNumber,
          quantity: r.quantity,
          ...(r.rarity ? { rarity: r.rarity } : {}),
        }));
        const cheerDeck = sanitizeDeckLogCards(fetched.rawDeck.sub_list, 'cheer').map((r) => ({
          cardNumber: r.cardNumber,
          quantity: r.quantity,
          ...(r.rarity ? { rarity: r.rarity } : {}),
        }));
        const gid = extractGameTitleId(fetched.rawDeck);
        const totalCards = [...oshi, ...mainDeck, ...cheerDeck].reduce(
          (sum, c) => sum + c.quantity,
          0
        );
        return {
          ok: true as const,
          recipe: {
            id: `${meta.color}_${meta.code}`,
            color: meta.color,
            deck: meta.deck,
            ...(meta.deckNote ? { deckNote: meta.deckNote } : {}),
            variant: meta.variant,
            set: meta.set,
            stats: meta.stats,
            summary: meta.summary,
            code: meta.code,
            sourceUrl: meta.url,
            deckLogTitle:
              typeof fetched.rawDeck.title === 'string'
                ? fetched.rawDeck.title.trim().slice(0, 100)
                : '',
            edition: (gid === 8 ? 'EN' : 'JP') as 'JP' | 'EN',
            oshi,
            mainDeck,
            cheerDeck,
            totalCards,
          },
        };
      } catch {
        // Try next target
      }
    }
    return { ok: false as const, code: meta.code };
  }

  async function mapWithConcurrency<T, R>(
    items: T[],
    limit: number,
    worker: (item: T) => Promise<R>
  ): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let idx = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (idx < items.length) {
        const current = idx++;
        out[current] = await worker(items[current]);
      }
    });
    await Promise.all(runners);
    return out;
  }

  app.get('/api/holoarchive', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const now = Date.now();
    if (holoArchiveCache) {
      if (!forceRefresh && now < holoArchiveCache.expiresAt) {
        res.setHeader('Cache-Control', 'public, max-age=600');
        sendCompressedJson(req, res, holoArchiveCache.data);
        return;
      }
      if (forceRefresh && now - holoArchiveCache.lastRefreshAt < HOLOARCHIVE_COOLDOWN_MS) {
        res.setHeader('Cache-Control', 'no-store');
        sendCompressedJson(req, res, holoArchiveCache.data);
        return;
      }
    }

    try {
      const colors = Object.keys(HOLOARCHIVE_DOCS) as HoloArchiveColor[];
      const docMetas = await mapWithConcurrency(colors, 3, async (color) => {
        const docId = HOLOARCHIVE_DOCS[color];
        if (!DOC_ID_PATTERN.test(docId)) return [];
        const docUrl = `https://docs.google.com/document/d/${docId}/mobilebasic`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 25000);
        try {
          const resp = await fetch(docUrl, {
            signal: controller.signal,
            headers: { 'User-Agent': DECK_LOG_USER_AGENT },
          });
          if (!resp.ok) {
            throw new Error(`Google Doc HTTP ${resp.status} for ${color}`);
          }
          const html = await resp.text();
          return parseHoloArchiveMobileHtml(color, html);
        } finally {
          clearTimeout(timer);
        }
      });

      const allMetas = docMetas.flat();
      if (allMetas.length === 0) {
        throw new Error('No HoloArchive deck recipes parsed from source documents.');
      }

      const resolved = await mapWithConcurrency(allMetas, 6, resolveHoloArchiveDeck);
      const recipes: HoloArchivePayload['recipes'] = [];
      const failedCodes: string[] = [];
      for (const item of resolved) {
        if (item.ok) recipes.push(item.recipe);
        else failedCodes.push(item.code);
      }

      const payload: HoloArchivePayload = {
        source: 'HoloArchive by Chocolat',
        updatedAt: new Date().toISOString(),
        docs: { ...HOLOARCHIVE_DOCS },
        recipes,
        liveSynced: true,
        failedCodes,
      };

      holoArchiveCache = {
        data: payload,
        expiresAt: Date.now() + HOLOARCHIVE_TTL_MS,
        lastRefreshAt: Date.now(),
      };

      res.setHeader('Cache-Control', forceRefresh ? 'no-store' : 'public, max-age=600');
      sendCompressedJson(req, res, payload);
    } catch (err) {
      console.error('Failed to refresh HoloArchive decks:', err);
      if (holoArchiveCache) {
        sendCompressedJson(req, res, holoArchiveCache.data);
        return;
      }
      res.status(502).json({
        error: 'Could not reach HoloArchive Google Docs right now. Using cached data instead.',
      });
    }
  });

  // Legacy/older GDoc deck recipes (all sets including Set 1-9 image decklists)
  interface HoloArchiveLegacyItem {
    id: string;
    color: HoloArchiveColor;
    deck: string;
    deckNote?: string;
    set: string;
    stats: HoloArchiveParsedMeta['stats'];
    summary: string;
    imageUrl: string;
    docUrl: string;
    deckLogCode?: string;
    deckLogUrl?: string;
  }

  let holoArchiveLegacyCache: {
    data: { source: string; updatedAt: string; recipes: HoloArchiveLegacyItem[] };
    expiresAt: number;
    lastRefreshAt: number;
  } | null = null;

  function parseHoloArchiveLegacyImages(
    color: HoloArchiveColor,
    docId: string,
    rawHtml: string
  ): HoloArchiveLegacyItem[] {
    const bodyIdx = rawHtml.indexOf('<body');
    const body = bodyIdx >= 0 ? rawHtml.slice(bodyIdx) : rawHtml;
    const docUrl = `https://docs.google.com/document/d/${docId}/edit?usp=sharing`;

    type Ev =
      | { kind: 'br' }
      | { kind: 'text'; fontSize: number; href: string | null; text: string }
      | { kind: 'bigimg'; src: string };

    const events: Ev[] = [];
    const fontStack: number[] = [11];
    const widthStack: number[] = [0];
    const heightStack: number[] = [0];
    const linkStack: Array<string | null> = [null];
    const tagRegex = /<(\/?)([a-zA-Z0-9]+)\b([^>]*)>|([^<]+)/g;
    let m: RegExpExecArray | null;

    while ((m = tagRegex.exec(body)) !== null) {
      if (m[4] !== undefined) {
        const decoded = decodeHtmlEntities(m[4]);
        if (decoded) {
          events.push({
            kind: 'text',
            fontSize: fontStack[fontStack.length - 1],
            href: linkStack[linkStack.length - 1],
            text: decoded,
          });
        }
        continue;
      }

      const isClose = m[1] === '/';
      const tag = (m[2] || '').toLowerCase();
      const attrs = m[3] || '';

      if (
        tag === 'p' ||
        tag === 'div' ||
        tag === 'br' ||
        tag === 'li' ||
        tag === 'h1' ||
        tag === 'h2' ||
        tag === 'h3' ||
        tag === 'h4'
      ) {
        events.push({ kind: 'br' });
      }
      if (tag === 'span') {
        if (isClose) {
          if (fontStack.length > 1) fontStack.pop();
          if (widthStack.length > 1) widthStack.pop();
          if (heightStack.length > 1) heightStack.pop();
        } else {
          const fsMatch = attrs.match(/font-size:\s*(\d+(?:\.\d+)?)pt/i);
          const wMatch = attrs.match(/width:\s*(\d+(?:\.\d+)?)px/i);
          const hMatch = attrs.match(/height:\s*(\d+(?:\.\d+)?)px/i);
          fontStack.push(fsMatch ? Number(fsMatch[1]) : fontStack[fontStack.length - 1]);
          widthStack.push(wMatch ? Number(wMatch[1]) : widthStack[widthStack.length - 1]);
          heightStack.push(hMatch ? Number(hMatch[1]) : heightStack[heightStack.length - 1]);
        }
      }
      if (tag === 'a') {
        if (isClose) {
          if (linkStack.length > 1) linkStack.pop();
        } else {
          const hrefMatch =
            attrs.match(/href\s*=\s*"([^"]+)"/i) || attrs.match(/href\s*=\s*'([^']+)'/i);
          linkStack.push(hrefMatch ? hrefMatch[1] : null);
        }
      }
      if (tag === 'img' && !isClose) {
        const srcMatch =
          attrs.match(/src\s*=\s*"([^"]+)"/i) || attrs.match(/src\s*=\s*'([^']+)'/i);
        const src = srcMatch ? decodeHtmlEntities(srcMatch[1]).trim() : '';
        const w = widthStack[widthStack.length - 1];
        const h = heightStack[heightStack.length - 1];
        if (
          src.startsWith('https://docs.google.com/docs-images-rt/') &&
          w >= 550 &&
          h >= 550
        ) {
          events.push({ kind: 'bigimg', src });
        }
      }
    }

    let curDeck = '';
    let curDeckNote = '';
    let curDeckDesc = '';
    let curVariantDesc = '';
    let curSet = '';
    let curStats: HoloArchiveParsedMeta['stats'] = {};
    let curDeckLogUrl: string | undefined;
    let curDeckLogCode: string | undefined;
    let lineBuf: Array<{ fontSize: number; href: string | null; text: string }> = [];
    const results: HoloArchiveLegacyItem[] = [];
    let stopParsing = false;

    const flushLine = () => {
      if (lineBuf.length === 0 || stopParsing) return;
      const segs = lineBuf;
      lineBuf = [];
      const fullTxt = segs
        .map((s) => s.text)
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      if (!fullTxt) return;
      const maxFs = segs.reduce((acc, s) => (s.text.trim() ? Math.max(acc, s.fontSize) : acc), 0);

      if (/^(JP|EN)\s+Tier\s+List/i.test(fullTxt)) {
        stopParsing = true;
        return;
      }

      for (const seg of segs) {
        if (seg.href) {
          const dl = extractRealDeckLogUrlFromHref(seg.href);
          if (dl) {
            curDeckLogUrl = dl;
            curDeckLogCode = dl.replace(/\/+$/, '').split('/').pop()!.toUpperCase();
            return;
          }
        }
      }

      if (
        maxFs >= 32 &&
        fullTxt.length < 80 &&
        !fullTxt.toLowerCase().startsWith('holoarchive') &&
        !fullTxt.toLowerCase().includes('coloured decks')
      ) {
        if (fullTxt.startsWith('(') && fullTxt.endsWith(')')) {
          curDeckNote = fullTxt.slice(1, -1).trim();
        } else {
          curDeck = fullTxt;
          curDeckNote = '';
          curDeckDesc = '';
          curVariantDesc = '';
          curSet = '';
          curStats = {};
          curDeckLogUrl = undefined;
          curDeckLogCode = undefined;
        }
        return;
      }

      if (
        maxFs >= 23 &&
        maxFs < 32 &&
        fullTxt.length < 90 &&
        !/^(Early|Late|Difficulty|Consistency)\b/i.test(fullTxt)
      ) {
        curDeck = fullTxt;
        curVariantDesc = '';
        curStats = {};
        curDeckLogUrl = undefined;
        curDeckLogCode = undefined;
        return;
      }

      const setMatch = fullTxt.match(
        /^(Set\s+\d+(?:\s*[-–]\s*\d+)?(?:\s*\([^)]+\))?|Extra\s+Booster\s+\d+|Start\s+Deck[^:\n]*)$/i
      );
      if (setMatch) {
        curSet = setMatch[1].trim();
        curDeckLogUrl = undefined;
        curDeckLogCode = undefined;
        return;
      }

      let isStat = false;
      const statPairs: Array<[keyof HoloArchiveParsedMeta['stats'], string]> = [
        ['early', 'Early Strength:'],
        ['late', 'Late Strength:'],
        ['difficulty', 'Difficulty:'],
        ['consistency', 'Consistency:'],
      ];
      for (const [key, prefix] of statPairs) {
        if (fullTxt.startsWith(prefix)) {
          curStats[key] = fullTxt.slice(prefix.length).trim();
          isStat = true;
          break;
        }
      }
      if (!isStat && curDeck && fullTxt.length > 35) {
        if (!curDeckDesc) curDeckDesc = fullTxt;
        else if (!curVariantDesc) curVariantDesc = fullTxt;
      }
    };

    for (const ev of events) {
      if (stopParsing) break;
      if (ev.kind === 'bigimg') {
        flushLine();
        if (
          curDeck &&
          curSet &&
          !curDeck.toLowerCase().includes('introduction') &&
          !curDeck.toLowerCase().startsWith('holoarchive')
        ) {
          results.push({
            id: `${color}_legacy_${results.length}`,
            color,
            deck: curDeck,
            ...(curDeckNote ? { deckNote: curDeckNote } : {}),
            set: curSet,
            stats: { ...curStats },
            summary: (curVariantDesc || curDeckDesc).slice(0, 320),
            imageUrl: ev.src,
            docUrl,
            ...(curDeckLogCode ? { deckLogCode: curDeckLogCode } : {}),
            ...(curDeckLogUrl ? { deckLogUrl: curDeckLogUrl } : {}),
          });
          // Reset decklog link so it doesn't leak to next set image
          curDeckLogCode = undefined;
          curDeckLogUrl = undefined;
        }
      } else if (ev.kind === 'br') {
        flushLine();
      } else {
        lineBuf.push({ fontSize: ev.fontSize, href: ev.href, text: ev.text });
      }
    }
    flushLine();

    return results;
  }

  app.get('/api/holoarchive/older', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const now = Date.now();
    if (holoArchiveLegacyCache) {
      if (!forceRefresh && now < holoArchiveLegacyCache.expiresAt) {
        res.setHeader('Cache-Control', 'public, max-age=600');
        sendCompressedJson(req, res, holoArchiveLegacyCache.data);
        return;
      }
      if (forceRefresh && now - holoArchiveLegacyCache.lastRefreshAt < HOLOARCHIVE_COOLDOWN_MS) {
        res.setHeader('Cache-Control', 'no-store');
        sendCompressedJson(req, res, holoArchiveLegacyCache.data);
        return;
      }
    }

    try {
      const colors = Object.keys(HOLOARCHIVE_DOCS) as HoloArchiveColor[];
      const docLists = await mapWithConcurrency(colors, 3, async (color) => {
        const docId = HOLOARCHIVE_DOCS[color];
        if (!DOC_ID_PATTERN.test(docId)) return [];
        const docUrl = `https://docs.google.com/document/d/${docId}/mobilebasic`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 25000);
        try {
          const resp = await fetch(docUrl, {
            signal: controller.signal,
            headers: { 'User-Agent': DECK_LOG_USER_AGENT },
          });
          if (!resp.ok) {
            throw new Error(`Google Doc HTTP ${resp.status} for ${color}`);
          }
          const html = await resp.text();
          return parseHoloArchiveLegacyImages(color, docId, html);
        } finally {
          clearTimeout(timer);
        }
      });

      const payload = {
        source: 'HoloArchive by Chocolat',
        updatedAt: new Date().toISOString(),
        recipes: docLists.flat(),
      };

      holoArchiveLegacyCache = {
        data: payload,
        expiresAt: Date.now() + HOLOARCHIVE_TTL_MS,
        lastRefreshAt: Date.now(),
      };

      res.setHeader('Cache-Control', forceRefresh ? 'no-store' : 'public, max-age=600');
      sendCompressedJson(req, res, payload);
    } catch (err) {
      console.error('Failed to load older HoloArchive recipes:', err);
      if (holoArchiveLegacyCache) {
        sendCompressedJson(req, res, holoArchiveLegacyCache.data);
        return;
      }
      res.status(502).json({
        error: 'Could not load older HoloArchive decklist images right now.',
      });
    }
  });

  // Strictly allowlisted Google Docs decklist image proxy (bypasses CORP: same-site)
  const legacyImgCache = new Map<string, { buf: Buffer; contentType: string }>();
  app.get('/api/holoarchive-image', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const isCompact = req.query.compact === '1';

    if (
      !rawUrl.startsWith('https://docs.google.com/docs-images-rt/') ||
      rawUrl.length > 500 ||
      !/^https:\/\/docs\.google\.com\/docs-images-rt\/[A-Za-z0-9_=?&.%-]+$/.test(rawUrl)
    ) {
      res.status(400).json({ error: 'Invalid HoloArchive image URL.' });
      return;
    }

    const cacheKey = `${isCompact ? 'c' : 'f'}:${rawUrl}`;
    const hit = legacyImgCache.get(cacheKey);
    if (hit) {
      res.setHeader('Content-Type', hit.contentType);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(hit.buf);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const upstream = await fetch(rawUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': DECK_LOG_USER_AGENT },
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Image unavailable.' });
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/png';
      if (!contentType.startsWith('image/')) {
        res.status(415).json({ error: 'Upstream response is not an image.' });
        return;
      }
      const rawBuf = Buffer.from(await upstream.arrayBuffer());
      if (rawBuf.length === 0 || rawBuf.length > 10 * 1024 * 1024) {
        res.status(413).json({ error: 'Image size out of bounds.' });
        return;
      }

      let outBuf = rawBuf;
      let outType = contentType;
      if (isCompact) {
        try {
          const webp = await sharp(rawBuf, { limitInputPixels: 25_000_000 })
            .resize({ width: 420, withoutEnlargement: true })
            .webp({ quality: 62, effort: 3 })
            .toBuffer();
          if (webp.length < rawBuf.length) {
            outBuf = webp;
            outType = 'image/webp';
          }
        } catch {
          // Serve original image if resize fails
        }
      }

      if (legacyImgCache.size >= 250) {
        const oldest = legacyImgCache.keys().next().value;
        if (oldest) legacyImgCache.delete(oldest);
      }
      legacyImgCache.set(cacheKey, { buf: outBuf, contentType: outType });

      res.setHeader('Content-Type', outType);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(outBuf);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Failed to load HoloArchive image.' });
      }
    } finally {
      clearTimeout(timer);
    }
  });

  // Strictly allowlisted card image proxy for offline CacheStorage, ultra-compression & downloads
  const ALLOWED_IMAGE_PREFIXES = [`${ASSETS_BASE}/img/`, `${ASSETS_BASE}/img_en/`];
  const MAX_UPSTREAM_IMAGE_BYTES = 10 * 1024 * 1024;
  const compressedImageCache = new Map<string, { buf: Buffer; contentType: string }>();
  const rawImageCache = new Map<string, { buf: Buffer; contentType: string }>();
  const inFlightRawFetches = new Map<
    string,
    Promise<{ ok: true; buf: Buffer; contentType: string } | { ok: false; status: number; error: string }>
  >();

  // Concurrency queue for upstream image fetches to avoid saturating GitHub Pages and hitting 15s AbortError
  const MAX_CONCURRENT_IMAGE_FETCHES = 8;
  let activeImageFetches = 0;
  const imageFetchWaiters: Array<() => void> = [];

  function acquireImageFetchSlot(): Promise<void> {
    if (activeImageFetches < MAX_CONCURRENT_IMAGE_FETCHES) {
      activeImageFetches += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      imageFetchWaiters.push(() => {
        activeImageFetches += 1;
        resolve();
      });
    });
  }

  function releaseImageFetchSlot() {
    activeImageFetches = Math.max(0, activeImageFetches - 1);
    const next = imageFetchWaiters.shift();
    if (next) next();
  }

  function isAbortLikeError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const name = (err as { name?: string }).name;
    return name === 'AbortError' || name === 'TimeoutError';
  }

  async function fetchUpstreamCardImage(
    rawUrl: string
  ): Promise<{ ok: true; buf: Buffer; contentType: string } | { ok: false; status: number; error: string }> {
    const cachedRaw = rawImageCache.get(rawUrl);
    if (cachedRaw) {
      return { ok: true, buf: cachedRaw.buf, contentType: cachedRaw.contentType };
    }

    const existing = inFlightRawFetches.get(rawUrl);
    if (existing) {
      return existing;
    }

    const task = (async (): Promise<
      { ok: true; buf: Buffer; contentType: string } | { ok: false; status: number; error: string }
    > => {
      await acquireImageFetchSlot();
      try {
        const cachedAfterWait = rawImageCache.get(rawUrl);
        if (cachedAfterWait) {
          return { ok: true, buf: cachedAfterWait.buf, contentType: cachedAfterWait.contentType };
        }

        let lastWasTimeout = false;
        for (let attempt = 0; attempt < 2; attempt++) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 20000);
          try {
            const upstream = await fetch(rawUrl, {
              signal: controller.signal,
              headers: { 'User-Agent': 'HoloTell/1.0' },
            });
            if (!upstream.ok) {
              return { ok: false, status: upstream.status, error: 'Upstream image unavailable.' };
            }
            const contentType = upstream.headers.get('content-type') || 'image/webp';
            if (!contentType.startsWith('image/')) {
              return { ok: false, status: 415, error: 'Upstream response is not an image.' };
            }
            const rawBuf = Buffer.from(await upstream.arrayBuffer());
            if (rawBuf.length === 0 || rawBuf.length > MAX_UPSTREAM_IMAGE_BYTES) {
              return { ok: false, status: 413, error: 'Image size out of allowed bounds.' };
            }
            if (rawImageCache.size >= 300) {
              const oldestRaw = rawImageCache.keys().next().value;
              if (oldestRaw) rawImageCache.delete(oldestRaw);
            }
            rawImageCache.set(rawUrl, { buf: rawBuf, contentType });
            return { ok: true, buf: rawBuf, contentType };
          } catch (err) {
            if (isAbortLikeError(err)) {
              lastWasTimeout = true;
              if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 250));
                continue;
              }
              return { ok: false, status: 504, error: 'Upstream image request timed out.' };
            }
            if (attempt === 0) {
              await new Promise((r) => setTimeout(r, 250));
              continue;
            }
            throw err;
          } finally {
            clearTimeout(timer);
          }
        }
        return {
          ok: false,
          status: lastWasTimeout ? 504 : 502,
          error: 'Unable to fetch card image right now.',
        };
      } finally {
        releaseImageFetchSlot();
      }
    })();

    inFlightRawFetches.set(rawUrl, task);
    try {
      return await task;
    } finally {
      inFlightRawFetches.delete(rawUrl);
    }
  }

  app.get('/api/card-image', async (req, res) => {
    let clientClosed = false;
    req.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      const rawQuality = typeof req.query.quality === 'string' ? req.query.quality.trim().toLowerCase() : 'full';
      const isCompressed = rawQuality === 'compressed';
      const isCompact = req.query.compact === '1';

      if (
        !ALLOWED_IMAGE_PREFIXES.some((prefix) => rawUrl.startsWith(prefix)) ||
        rawUrl.length > 320 ||
        rawUrl.includes('..') ||
        !/^https:\/\/qrimpuff\.github\.io\/hocg-fan-sim-assets\/(img|img_en)\/[A-Za-z0-9_./%-]+$/.test(rawUrl)
      ) {
        res.status(400).json({ error: 'Invalid card image URL.' });
        return;
      }

      const memKey = isCompressed ? `${isCompact ? 'c' : 'n'}:${rawUrl}` : '';
      if (isCompressed && memKey) {
        const hit = compressedImageCache.get(memKey);
        if (hit) {
          res.setHeader('Content-Type', hit.contentType);
          res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
          res.setHeader('X-Image-Optimized', 'compressed-cache');
          res.send(hit.buf);
          return;
        }
      }

      const result = await fetchUpstreamCardImage(rawUrl);
      if (clientClosed || res.writableEnded) {
        return;
      }

      if (!result.ok) {
        if (!res.headersSent) {
          res.status(result.status).json({ error: result.error });
        }
        return;
      }

      const { buf: rawBuf, contentType } = result;

      if (isCompressed) {
        try {
          // Maximum compression: downscale to compact card width + aggressive WebP encoding
          const targetWidth = isCompact ? 110 : 210;
          const compressed = await sharp(rawBuf, { limitInputPixels: 25_000_000 })
            .resize({ width: targetWidth, withoutEnlargement: true })
            .webp({
              quality: isCompact ? 20 : 26,
              alphaQuality: 20,
              effort: 6,
              smartSubsample: true,
            })
            .toBuffer();

          const bestBuf = compressed.length < rawBuf.length ? compressed : rawBuf;
          const bestType = compressed.length < rawBuf.length ? 'image/webp' : contentType;

          if (compressedImageCache.size >= 600) {
            const oldest = compressedImageCache.keys().next().value;
            if (oldest) compressedImageCache.delete(oldest);
          }
          compressedImageCache.set(memKey, { buf: bestBuf, contentType: bestType });

          if (!clientClosed && !res.writableEnded) {
            res.setHeader('Content-Type', bestType);
            res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
            res.setHeader('X-Image-Optimized', 'compressed');
            res.send(bestBuf);
          }
          return;
        } catch {
          // Fallback to original image if sharp cannot decode a specific format
        }
      }

      if (!clientClosed && !res.writableEnded) {
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
        res.send(rawBuf);
      }
    } catch (err) {
      if (clientClosed || res.writableEnded) {
        return;
      }
      if (isAbortLikeError(err)) {
        if (!res.headersSent) {
          res.status(504).json({ error: 'Upstream image request timed out.' });
        }
        return;
      }
      console.error('Failed to proxy card image:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Unable to fetch card image right now.' });
      }
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing. Run npm run build.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`HoloTell server listening on http://localhost:${PORT}`);
    // Pre-warm the market cache on startup without blocking requests
    loadMarketData(false).catch((err) => {
      console.warn('Initial market cache warm-up deferred:', err instanceof Error ? err.message : err);
    });
  });
}

startServer();
