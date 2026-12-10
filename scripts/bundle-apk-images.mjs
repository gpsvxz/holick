#!/usr/bin/env node
/**
 * Downloads all Hololive OCG card artwork from hocg-fan-sim-assets,
 * compresses it with sharp, and writes the bundled-cards/ directory + manifest.json
 * + offline market-seed.json directly into dist/bundled-cards before `npx cap sync android`.
 *
 * Because assets live inside android/app/src/main/assets/public/bundled-cards/,
 * clearing Android App Storage & Cache never deletes them.
 */

import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const ASSETS_BASE = 'https://qrimpuff.github.io/hocg-fan-sim-assets';
const PRICES_BASE = 'https://qrimpuff.github.io/hocg-fan-sim-prices';

function parseArgs(argv) {
  const opts = {
    outDir: 'dist/bundled-cards',
    concurrency: 16,
    maxWidth: 260,
    quality: 50,
    help: false,
  };
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg.startsWith('--out=')) {
      opts.outDir = arg.slice('--out='.length).trim() || opts.outDir;
    } else if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.slice('--concurrency='.length));
      if (Number.isFinite(n) && n >= 1 && n <= 32) opts.concurrency = Math.trunc(n);
    } else if (arg.startsWith('--max-width=')) {
      const n = Number(arg.slice('--max-width='.length));
      if (Number.isFinite(n) && n >= 120 && n <= 800) opts.maxWidth = Math.trunc(n);
    } else if (arg.startsWith('--quality=')) {
      const n = Number(arg.slice('--quality='.length));
      if (Number.isFinite(n) && n >= 15 && n <= 90) opts.quality = Math.trunc(n);
    }
  }
  return opts;
}

function isSafeRelativeAssetPath(relPath) {
  if (!relPath || typeof relPath !== 'string') return false;
  if (relPath.includes('..') || relPath.startsWith('/') || relPath.includes('\\')) return false;
  return /^(img|img_en)\/[A-Za-z0-9_./%-]+$/.test(relPath);
}

async function fetchWithRetry(url, { asJson = false, timeoutMs = 25000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} for ${url}`);
      }
      if (asJson) {
        return await resp.json();
      }
      const ab = await resp.arrayBuffer();
      return Buffer.from(ab);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function compressImageBuffer(rawBuf, relPath, { maxWidth, quality }) {
  const ext = path.extname(relPath).toLowerCase();
  try {
    const pipeline = sharp(rawBuf, { limitInputPixels: 25_000_000 })
      .rotate()
      .resize({ width: maxWidth, withoutEnlargement: true });

    let outBuf;
    if (ext === '.png') {
      outBuf = await pipeline
        .png({ compressionLevel: 9, palette: true, quality: Math.min(80, quality + 20) })
        .toBuffer();
    } else if (ext === '.jpg' || ext === '.jpeg') {
      outBuf = await pipeline
        .jpeg({ quality: Math.min(78, quality + 15), mozjpeg: true })
        .toBuffer();
    } else {
      outBuf = await pipeline
        .webp({
          quality,
          alphaQuality: Math.max(25, quality - 10),
          effort: 5,
          smartSubsample: true,
        })
        .toBuffer();
    }

    return outBuf.length > 0 && outBuf.length < rawBuf.length ? outBuf : rawBuf;
  } catch {
    return rawBuf;
  }
}

function normalizeCardType(raw) {
  if (raw === 'oshi_holomem') return { cardType: 'oshi', cardTypeLabel: 'Oshi Holomem' };
  if (raw === 'holomem') return { cardType: 'holomem', cardTypeLabel: 'Holomem' };
  if (raw === 'cheer') return { cardType: 'cheer', cardTypeLabel: 'Cheer' };
  if (raw && typeof raw === 'object' && 'support' in raw && typeof raw.support === 'string') {
    const sub = raw.support.charAt(0).toUpperCase() + raw.support.slice(1);
    return { cardType: 'support', cardTypeLabel: `Support (${sub})` };
  }
  return { cardType: 'support', cardTypeLabel: 'Support' };
}

function buildSkills(card) {
  const result = [];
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

function buildNormalizedMarketSeed(rawCards, rawProducts, rawPrices) {
  const products = Object.entries(rawProducts || {})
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

  const variants = [];
  let pricedJp = 0;
  let pricedUs = 0;
  let pricedBoth = 0;

  for (const [cardKey, card] of Object.entries(rawCards || {})) {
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

      const yuyuteiKeys = [];
      let bestJpy = null;
      let jpUpdatedAt = null;

      if (Array.isArray(il.yuyutei_sell_paths)) {
        for (const sellPath of il.yuyutei_sell_paths) {
          if (typeof sellPath !== 'string' || !sellPath.startsWith('/')) continue;
          const fullKey = `https://yuyu-tei.jp/sell${sellPath}`;
          yuyuteiKeys.push(fullKey);
          const entry = rawPrices?.[fullKey];
          if (entry && entry[1] && typeof entry[1].y === 'number' && entry[1].y > 0) {
            if (bestJpy === null || entry[1].y < bestJpy) {
              bestJpy = entry[1].y;
              jpUpdatedAt = entry[0];
            }
          }
        }
      }

      const tcgplayerKeys = [];
      let bestUsd = null;
      let usUpdatedAt = null;

      if (Array.isArray(il.tcgplayer_product_ids)) {
        for (const prodId of il.tcgplayer_product_ids) {
          if (typeof prodId !== 'number' || !Number.isFinite(prodId)) continue;
          const fullKey = `https://www.tcgplayer.com/product/${Math.trunc(prodId)}`;
          tcgplayerKeys.push(fullKey);
          const entry = rawPrices?.[fullKey];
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
      totalCards: Object.keys(rawCards || {}).length,
      pricedJp,
      pricedUs,
      pricedBoth,
      fetchedAt: new Date().toISOString(),
    },
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      'Usage: node scripts/bundle-apk-images.mjs [--out=dist/bundled-cards] [--concurrency=16] [--max-width=260] [--quality=50]'
    );
    return;
  }

  const absOut = path.resolve(process.cwd(), opts.outDir);
  fs.mkdirSync(absOut, { recursive: true });

  console.log('[bundle-apk-images] Fetching live hocg_cards.json, hocg_products.json, hocg_prices.json...');
  const [rawCards, rawProducts, rawPrices] = await Promise.all([
    fetchWithRetry(`${ASSETS_BASE}/hocg_cards.json`, { asJson: true, timeoutMs: 35000 }),
    fetchWithRetry(`${ASSETS_BASE}/hocg_products.json`, { asJson: true, timeoutMs: 25000 }),
    fetchWithRetry(`${PRICES_BASE}/hocg_prices.json`, { asJson: true, timeoutMs: 25000 }),
  ]);

  // Collect all unique JP and EN relative image paths
  const relPathSet = new Set();
  for (const card of Object.values(rawCards || {})) {
    const illustrations = Array.isArray(card.illustrations) ? card.illustrations : [];
    for (const il of illustrations) {
      const rawJp = il.img_path?.jp?.trim() || '';
      const rawEn = il.img_path?.en?.trim() || '';
      if (rawJp && !rawJp.startsWith('proxies/')) {
        const rel = `img/${rawJp}`;
        if (isSafeRelativeAssetPath(rel)) relPathSet.add(rel);
      }
      if (rawEn && !rawEn.startsWith('proxies/')) {
        const rel = `img_en/${rawEn}`;
        if (isSafeRelativeAssetPath(rel)) relPathSet.add(rel);
      }
    }
  }

  const allPaths = Array.from(relPathSet).sort();
  console.log(
    `[bundle-apk-images] Found ${allPaths.length} unique card images (maxWidth=${opts.maxWidth}, quality=${opts.quality}).`
  );

  // Write offline market seed JSON so freshly-installed or storage-cleared APKs still open offline
  const marketSeed = buildNormalizedMarketSeed(rawCards, rawProducts, rawPrices);
  fs.writeFileSync(path.join(absOut, 'market-seed.json'), JSON.stringify(marketSeed));
  console.log(
    `[bundle-apk-images] Wrote market-seed.json (${marketSeed.variants.length} variants, ${marketSeed.products.length} sets).`
  );

  let cursor = 0;
  let saved = 0;
  let failed = 0;
  let totalBytes = 0;
  const bundledPaths = [];

  sharp.concurrency(2);
  sharp.cache({ memory: 32, files: 0, items: 64 });

  const worker = async () => {
    while (cursor < allPaths.length) {
      const idx = cursor++;
      const relPath = allPaths[idx];
      const url = `${ASSETS_BASE}/${relPath}`;
      try {
        const rawBuf = await fetchWithRetry(url, { asJson: false, timeoutMs: 20000, retries: 2 });
        if (!rawBuf || rawBuf.length === 0) {
          failed++;
          continue;
        }
        const finalBuf = await compressImageBuffer(rawBuf, relPath, opts);
        const destFile = path.join(absOut, relPath);
        fs.mkdirSync(path.dirname(destFile), { recursive: true });
        fs.writeFileSync(destFile, finalBuf);
        totalBytes += finalBuf.length;
        bundledPaths.push(relPath);
        saved++;
      } catch {
        failed++;
      }

      const done = saved + failed;
      if (done % 150 === 0 || done === allPaths.length) {
        const mb = (totalBytes / (1024 * 1024)).toFixed(1);
        console.log(
          `[bundle-apk-images] Progress: ${done}/${allPaths.length} (${saved} saved, ${failed} failed, ${mb} MB)`
        );
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(opts.concurrency, allPaths.length) }, () => worker()));

  bundledPaths.sort();
  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    count: bundledPaths.length,
    totalBytes,
    paths: bundledPaths,
  };
  fs.writeFileSync(path.join(absOut, 'manifest.json'), JSON.stringify(manifest));

  const mb = (totalBytes / (1024 * 1024)).toFixed(2);
  console.log(
    `[bundle-apk-images] Done: ${bundledPaths.length} compressed images (${mb} MB), ${failed} failed -> ${opts.outDir}`
  );
  if (bundledPaths.length === 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[bundle-apk-images] Fatal error:', err);
  process.exit(1);
});
