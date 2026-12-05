import type { CardCategory, CardSkill, CardVariant } from '../types';

const ASSETS_BASE = 'https://qrimpuff.github.io/hocg-fan-sim-assets';
const MAX_IMPORT_VARIANTS = 5000;

export interface ExternalCardParseResult {
  variants: CardVariant[];
  warnings: string[];
  detectedFormat: string;
}

function safeStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 600) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function parseOptionalNumber(raw: unknown, min = 0, max = 100000000): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned =
    typeof raw === 'string' ? raw.replace(/[¥$,\s]/g, '').trim() : raw;
  if (cleaned === '') return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function normalizeCategory(raw: unknown, cardNumber: string): {
  cardType: CardCategory;
  cardTypeLabel: string;
} {
  if (typeof raw === 'object' && raw !== null && 'support' in raw) {
    const subRaw = String((raw as { support?: unknown }).support || '');
    const sub = subRaw ? subRaw.charAt(0).toUpperCase() + subRaw.slice(1) : '';
    return {
      cardType: 'support',
      cardTypeLabel: sub ? `Support (${sub})` : 'Support',
    };
  }
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'oshi' || s === 'oshi_holomem' || s.includes('oshi')) {
    return { cardType: 'oshi', cardTypeLabel: 'Oshi Holomem' };
  }
  if (s === 'cheer' || cardNumber.toUpperCase().startsWith('HY')) {
    return { cardType: 'cheer', cardTypeLabel: 'Cheer' };
  }
  if (s.includes('support') || s === 'item' || s === 'event' || s === 'staff' || s === 'tool' || s === 'mascot' || s === 'fan') {
    return {
      cardType: 'support',
      cardTypeLabel: s === 'support' ? 'Support' : `Support (${s.charAt(0).toUpperCase() + s.slice(1)})`,
    };
  }
  return { cardType: 'holomem', cardTypeLabel: 'Holomem' };
}

function normalizeColors(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const clean = raw
      .map((c) => String(c || '').trim().toLowerCase())
      .filter(Boolean);
    return clean.length > 0 ? clean.slice(0, 4) : ['colorless'];
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parts = raw
      .split(/[,/|;]+/)
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean);
    return parts.length > 0 ? parts.slice(0, 4) : ['colorless'];
  }
  return ['colorless'];
}

function normalizeStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 20);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[,;|]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

function buildGenericVariant(
  rec: Record<string, unknown>,
  fallbackIdx: number
): CardVariant | null {
  const cardNumber = safeStr(
    rec.cardNumber ?? rec.card_number ?? rec.code ?? rec.cardCode ?? rec.number,
    36
  );
  const nameEn = safeStr(
    rec.nameEn ?? rec.name_en ?? rec.name ?? rec.cardName ?? rec.title,
    120,
    cardNumber
  );
  if (!cardNumber && !nameEn) return null;

  const finalCode = cardNumber || `CUSTOM-${fallbackIdx + 1}`;
  const nameJp = safeStr(rec.nameJp ?? rec.name_jp ?? rec.jpName, 120, nameEn);
  const rarity = safeStr(rec.rarity, 16, 'C').toUpperCase();
  const artIndex = Math.max(
    0,
    Math.min(99, Math.round(parseOptionalNumber(rec.artIndex ?? rec.art_index, 0, 99) ?? 0))
  );
  const id = safeStr(rec.id, 80) || `${finalCode}__${rarity}__${artIndex}`;
  const setCode =
    safeStr(rec.setCode ?? rec.set_code ?? rec.set ?? rec.product, 32) ||
    finalCode.split('-')[0] ||
    'CUSTOM';
  const setsJp = normalizeStringArray(rec.setsJp ?? rec.sets_jp);
  const setsEn = normalizeStringArray(rec.setsEn ?? rec.sets_en);
  const { cardType, cardTypeLabel } = normalizeCategory(
    rec.cardType ?? rec.card_type ?? rec.type ?? rec.category,
    finalCode
  );
  const colors = normalizeColors(rec.colors ?? rec.color);
  const priceJpy = parseOptionalNumber(
    rec.priceJpy ?? rec.price_jpy ?? rec.jpy ?? rec.yuyuteiJpy,
    0,
    100000000
  );
  const priceUsd = parseOptionalNumber(
    rec.priceUsd ?? rec.price_usd ?? rec.usd ?? rec.tcgplayerUsd,
    0,
    1000000
  );
  const imgJp = sanitizeImageUrl(rec.imgJp ?? rec.img_jp ?? rec.imageJp ?? rec.image ?? rec.img);
  const imgEn = sanitizeImageUrl(rec.imgEn ?? rec.img_en ?? rec.imageEn);
  const hp = parseOptionalNumber(rec.hp, 0, 9999);
  const life = parseOptionalNumber(rec.life, 0, 99);
  const bloomLevel = safeStr(rec.bloomLevel ?? rec.bloom_level ?? rec.bloom, 24) || null;
  const illustrator = safeStr(rec.illustrator ?? rec.artist, 80);
  const promoSource = safeStr(rec.promoSource ?? rec.promo_source ?? rec.source, 120);
  const tags = normalizeStringArray(rec.tags);
  const skills: CardSkill[] = Array.isArray(rec.skills)
    ? rec.skills
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .slice(0, 8)
        .map((s) => ({
          kind: safeStr(s.kind, 32, 'Effect'),
          cost: safeStr(s.cost, 32),
          name: safeStr(s.name, 80, 'Skill'),
          text: safeStr(s.text, 600),
        }))
    : [];

  const nowIso = new Date().toISOString();
  return {
    id,
    cardNumber: finalCode,
    artIndex,
    nameEn,
    nameJp,
    cardType,
    cardTypeLabel: safeStr(rec.cardTypeLabel ?? rec.card_type_label, 40, cardTypeLabel),
    colors,
    rarity,
    illustrator,
    setCode,
    setsJp: setsJp.length > 0 ? setsJp : [setCode],
    setsEn,
    promoSource,
    hp,
    life,
    bloomLevel,
    tags,
    skills,
    imgJp,
    imgEn,
    priceJpy,
    priceUsd,
    jpUpdatedAt: priceJpy !== null ? safeStr(rec.jpUpdatedAt, 40, nowIso) : null,
    usUpdatedAt: priceUsd !== null ? safeStr(rec.usUpdatedAt, 40, nowIso) : null,
    yuyuteiKeys: normalizeStringArray(rec.yuyuteiKeys),
    tcgplayerKeys: normalizeStringArray(rec.tcgplayerKeys),
    isCheer: cardType === 'cheer' || finalCode.toUpperCase().startsWith('HY'),
    isCustomImport: true,
  };
}

/**
 * Parses Qrimpuff's hocg_cards.json map format:
 * { "hBP01-001": { name: { en, jp }, card_type, colors, illustrations: [...] } }
 */
function parseHocgCardsMap(obj: Record<string, unknown>): CardVariant[] {
  const out: CardVariant[] = [];
  for (const [cardKey, rawCard] of Object.entries(obj)) {
    if (!rawCard || typeof rawCard !== 'object' || Array.isArray(rawCard)) continue;
    const card = rawCard as Record<string, unknown>;
    const illustrations = Array.isArray(card.illustrations) ? card.illustrations : [];
    if (illustrations.length === 0) continue;

    const nameObj = (card.name && typeof card.name === 'object'
      ? card.name
      : {}) as { en?: string; jp?: string };
    const nameEn = safeStr(nameObj.en || nameObj.jp, 120, cardKey);
    const nameJp = safeStr(nameObj.jp || nameObj.en, 120, nameEn);
    const { cardType, cardTypeLabel } = normalizeCategory(card.card_type, cardKey);
    const colors = normalizeColors(card.colors);
    const tags = Array.isArray(card.tags)
      ? card.tags
          .map((t) =>
            typeof t === 'string'
              ? t.trim()
              : t && typeof t === 'object'
              ? safeStr((t as { en?: string; jp?: string }).en || (t as { jp?: string }).jp, 40)
              : ''
          )
          .filter(Boolean)
      : [];

    illustrations.forEach((rawIl, idx) => {
      if (!rawIl || typeof rawIl !== 'object') return;
      const il = rawIl as Record<string, unknown>;
      const rarity = safeStr(il.rarity, 16, 'C').toUpperCase();
      const artIndex =
        typeof il.delta_art_index === 'number' && Number.isFinite(il.delta_art_index)
          ? Math.max(0, Math.round(il.delta_art_index))
          : idx;
      const products = (il.products && typeof il.products === 'object'
        ? il.products
        : {}) as { jp?: unknown; en?: unknown };
      const setsJp = normalizeStringArray(products.jp);
      const setsEn = normalizeStringArray(products.en);
      const primarySet = setsJp[0] || setsEn[0] || cardKey.split('-')[0] || 'CUSTOM';
      const imgPath = (il.img_path && typeof il.img_path === 'object'
        ? il.img_path
        : {}) as { jp?: string; en?: string };

      const resolveImg = (val: string | undefined, folder: 'img' | 'img_en') => {
        if (!val || typeof val !== 'string') return null;
        const trimmed = val.trim();
        if (!trimmed || trimmed.startsWith('proxies/')) return null;
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
          return sanitizeImageUrl(trimmed);
        }
        return `${ASSETS_BASE}/${folder}/${trimmed}`;
      };

      const promoSources = (il.promo_sources && typeof il.promo_sources === 'object'
        ? il.promo_sources
        : {}) as { jp?: string[]; en?: string[] };

      out.push({
        id: `${cardKey}__${rarity}__${idx}`,
        cardNumber: cardKey,
        artIndex,
        nameEn,
        nameJp,
        cardType,
        cardTypeLabel,
        colors,
        rarity,
        illustrator: safeStr(il.illustrator, 80),
        setCode: primarySet,
        setsJp: setsJp.length > 0 ? setsJp : [primarySet],
        setsEn,
        promoSource: safeStr(promoSources.en?.[0] || promoSources.jp?.[0], 120),
        hp: parseOptionalNumber(card.hp, 0, 9999),
        life: parseOptionalNumber(card.life, 0, 99),
        bloomLevel: safeStr(card.bloom_level, 24) || null,
        tags,
        skills: [],
        imgJp: resolveImg(imgPath.jp, 'img'),
        imgEn: resolveImg(imgPath.en, 'img_en'),
        priceJpy: parseOptionalNumber(il.price_jpy ?? il.priceJpy, 0, 100000000),
        priceUsd: parseOptionalNumber(il.price_usd ?? il.priceUsd, 0, 1000000),
        jpUpdatedAt: null,
        usUpdatedAt: null,
        yuyuteiKeys: [],
        tcgplayerKeys: [],
        isCheer: cardType === 'cheer' || cardKey.toUpperCase().startsWith('HY'),
        isCustomImport: true,
      });
    });

    if (out.length >= MAX_IMPORT_VARIANTS) break;
  }
  return out;
}

/**
 * RFC-4180 compliant CSV/TSV parser supporting quoted fields & escaped quotes.
 */
function parseDelimitedTable(raw: string): string[][] {
  const firstLine = raw.split(/\r?\n/, 1)[0] || '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

const CSV_HEADER_ALIASES: Record<string, string> = {
  cardnumber: 'cardNumber',
  card_number: 'cardNumber',
  'card number': 'cardNumber',
  code: 'cardNumber',
  number: 'cardNumber',
  cardcode: 'cardNumber',
  name: 'nameEn',
  nameen: 'nameEn',
  name_en: 'nameEn',
  'name en': 'nameEn',
  'english name': 'nameEn',
  cardname: 'nameEn',
  'card name': 'nameEn',
  namejp: 'nameJp',
  name_jp: 'nameJp',
  'name jp': 'nameJp',
  'japanese name': 'nameJp',
  rarity: 'rarity',
  set: 'setCode',
  setcode: 'setCode',
  set_code: 'setCode',
  'set code': 'setCode',
  product: 'setCode',
  type: 'cardType',
  cardtype: 'cardType',
  card_type: 'cardType',
  'card type': 'cardType',
  category: 'cardType',
  color: 'colors',
  colors: 'colors',
  jpy: 'priceJpy',
  pricejpy: 'priceJpy',
  price_jpy: 'priceJpy',
  'price jpy': 'priceJpy',
  'jp price': 'priceJpy',
  yuyutei: 'priceJpy',
  usd: 'priceUsd',
  priceusd: 'priceUsd',
  price_usd: 'priceUsd',
  'price usd': 'priceUsd',
  'us price': 'priceUsd',
  tcgplayer: 'priceUsd',
  img: 'imgJp',
  image: 'imgJp',
  imgjp: 'imgJp',
  img_jp: 'imgJp',
  'image jp': 'imgJp',
  'image url': 'imgJp',
  imgen: 'imgEn',
  img_en: 'imgEn',
  'image en': 'imgEn',
  illustrator: 'illustrator',
  artist: 'illustrator',
  hp: 'hp',
  life: 'life',
  bloom: 'bloomLevel',
  bloomlevel: 'bloomLevel',
  bloom_level: 'bloomLevel',
  tags: 'tags',
  id: 'id',
};

export function parseExternalCardData(rawText: string): ExternalCardParseResult {
  const trimmed = rawText.trim();
  const warnings: string[] = [];
  if (!trimmed) {
    return { variants: [], warnings: ['Paste or upload JSON or CSV card data first.'], detectedFormat: 'empty' };
  }

  // 1. JSON formats (HoloTell export, generic card array, or hocg_cards.json map)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;

      // Array of card objects
      if (Array.isArray(parsed)) {
        const variants = parsed
          .slice(0, MAX_IMPORT_VARIANTS)
          .map((item, idx) =>
            item && typeof item === 'object' && !Array.isArray(item)
              ? buildGenericVariant(item as Record<string, unknown>, idx)
              : null
          )
          .filter((v): v is CardVariant => v !== null);
        if (parsed.length > MAX_IMPORT_VARIANTS) {
          warnings.push(`Imported the first ${MAX_IMPORT_VARIANTS.toLocaleString()} cards.`);
        }
        return { variants, warnings, detectedFormat: 'JSON Card Array' };
      }

      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;

        // Wrapped { variants: [...] } or { cards: [...] }
        const arrayPayload = Array.isArray(obj.variants)
          ? obj.variants
          : Array.isArray(obj.cards)
          ? obj.cards
          : null;
        if (arrayPayload) {
          const variants = arrayPayload
            .slice(0, MAX_IMPORT_VARIANTS)
            .map((item, idx) =>
              item && typeof item === 'object' && !Array.isArray(item)
                ? buildGenericVariant(item as Record<string, unknown>, idx)
                : null
            )
            .filter((v): v is CardVariant => v !== null);
          return { variants, warnings, detectedFormat: 'HoloTell / JSON Variants Payload' };
        }

        // Single card object
        if (typeof obj.cardNumber === 'string' || typeof obj.card_number === 'string' || typeof obj.nameEn === 'string') {
          const single = buildGenericVariant(obj, 0);
          return {
            variants: single ? [single] : [],
            warnings,
            detectedFormat: 'Single Card JSON',
          };
        }

        // hocg_cards.json keyed map
        const hocgVariants = parseHocgCardsMap(obj);
        if (hocgVariants.length > 0) {
          return {
            variants: hocgVariants,
            warnings,
            detectedFormat: 'hocg_cards.json Database Format',
          };
        }
      }

      return {
        variants: [],
        warnings: ['Valid JSON was found, but no recognizable card records were detected.'],
        detectedFormat: 'Unknown JSON',
      };
    } catch (err) {
      return {
        variants: [],
        warnings: [
          `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse JSON.'}`,
        ],
        detectedFormat: 'Invalid JSON',
      };
    }
  }

  // 2. CSV / TSV spreadsheet format
  const table = parseDelimitedTable(trimmed);
  if (table.length < 2) {
    return {
      variants: [],
      warnings: [
        'Expected JSON or a CSV/TSV table with a header row (e.g. cardNumber,nameEn,rarity,setCode,priceJpy,priceUsd).',
      ],
      detectedFormat: 'Unrecognized Text',
    };
  }

  const headerKeys = table[0].map((h) => {
    const clean = h.replace(/^\uFEFF/, '').trim().toLowerCase();
    return CSV_HEADER_ALIASES[clean] || clean;
  });

  const hasKeyColumn = headerKeys.some((k) => k === 'cardNumber' || k === 'nameEn');
  if (!hasKeyColumn) {
    return {
      variants: [],
      warnings: [
        'CSV header must include at least a "cardNumber" (or "code") or "nameEn" (or "name") column.',
      ],
      detectedFormat: 'Invalid CSV Headers',
    };
  }

  const variants: CardVariant[] = [];
  let skipped = 0;
  for (let i = 1; i < table.length && variants.length < MAX_IMPORT_VARIANTS; i++) {
    const row = table[i];
    const rec: Record<string, unknown> = {};
    headerKeys.forEach((key, colIdx) => {
      if (colIdx < row.length && row[colIdx] !== '') {
        rec[key] = row[colIdx];
      }
    });
    const built = buildGenericVariant(rec, i - 1);
    if (built) {
      variants.push(built);
    } else {
      skipped++;
    }
  }

  if (skipped > 0) {
    warnings.push(`Skipped ${skipped} incomplete row${skipped === 1 ? '' : 's'}.`);
  }

  return {
    variants,
    warnings,
    detectedFormat: 'CSV / Spreadsheet Table',
  };
}

export const SAMPLE_EXTERNAL_JSON = JSON.stringify(
  [
    {
      cardNumber: 'hPR-999',
      nameEn: 'Hoshimachi Suisei (Event Promo)',
      nameJp: '星街すいせい',
      rarity: 'PR',
      setCode: 'hPR',
      cardType: 'holomem',
      colors: ['blue'],
      priceJpy: 4800,
      priceUsd: 35,
      imgJp: 'https://qrimpuff.github.io/hocg-fan-sim-assets/img/hBP01/hBP01-007_OSR.webp',
      illustrator: 'Community Promo',
      tags: ['#Gen 0', '#Song'],
    },
  ],
  null,
  2
);

export const SAMPLE_EXTERNAL_CSV = [
  'cardNumber,nameEn,nameJp,rarity,setCode,cardType,colors,priceJpy,priceUsd,imgJp,imgEn,illustrator',
  'hPR-999,"Hoshimachi Suisei (Event Promo)",星街すいせい,PR,hPR,holomem,blue,4800,35,https://qrimpuff.github.io/hocg-fan-sim-assets/img/hBP01/hBP01-007_OSR.webp,,"Community Promo"',
].join('\n');

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
