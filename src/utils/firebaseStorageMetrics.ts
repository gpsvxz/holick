import { Timestamp } from 'firebase/firestore';
import type { FirebaseUsageMetrics } from '../types';

/** Firebase Spark free tier includes 1 GiB (1,073,741,824 bytes) of Cloud Firestore storage. */
export const SPARK_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024;

/** Conservative multiplier for default single-field automatic index overhead in Firestore. */
const FIRESTORE_INDEX_OVERHEAD_MULTIPLIER = 1.35;

/** Realistic minimum averages used when estimating future capacity on fresh/small databases. */
const MIN_AVG_ACCOUNT_BYTES = 2048;
const MIN_AVG_CARD_ENTRY_BYTES = 480;
const MIN_AVG_TRADE_LISTING_BYTES = 1400;

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function utf8ByteLength(str: string): number {
  if (textEncoder) {
    return textEncoder.encode(str).length;
  }
  return str.length * 2;
}

/**
 * Estimates the exact Firestore document field byte size according to official Firestore storage sizing rules:
 * - String: UTF-8 bytes + 1
 * - Number / Timestamp / GeoPoint: 8 bytes (16 for GeoPoint)
 * - Boolean / Null: 1 byte
 * - Map: sum of (key UTF-8 + 1 + value bytes)
 * - Array: sum of element bytes
 */
function estimateValueBytes(value: unknown, depth = 0): number {
  if (depth > 10 || value === null || value === undefined) return 1;
  if (typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return utf8ByteLength(value) + 1;
  if (value instanceof Timestamp || value instanceof Date) return 8;
  if (Array.isArray(value)) {
    let total = 0;
    for (let i = 0; i < value.length; i++) {
      total += estimateValueBytes(value[i], depth + 1);
    }
    return total;
  }
  if (typeof value === 'object') {
    let total = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      total += utf8ByteLength(k) + 1 + estimateValueBytes(v, depth + 1);
    }
    return total;
  }
  return 8;
}

/**
 * Estimates billed Firestore storage bytes for a single document (name + fields + default index overhead).
 */
export function estimateFirestoreDocBytes(
  docPath: string,
  data: Record<string, unknown>
): number {
  // Document name size: each path segment (UTF-8 + 1) + 16 bytes + 32 bytes doc overhead
  const segments = docPath.split('/').filter(Boolean);
  let nameBytes = 16;
  for (const seg of segments) {
    nameBytes += utf8ByteLength(seg) + 1;
  }
  const rawDocBytes = 32 + nameBytes + estimateValueBytes(data);
  return Math.round(rawDocBytes * FIRESTORE_INDEX_OVERHEAD_MULTIPLIER);
}

export interface ComputeUsageParams {
  usersBytes: number;
  usersDocs: number;
  collectionsBytes: number;
  collectionsDocs: number;
  guestsBytes: number;
  guestsDocs: number;
  tradesBytes: number;
  tradesDocs: number;
  archivesBytes: number;
  archivesDocs: number;
  systemBytes: number;
  systemDocs: number;
  cardEntryCount: number;
  cardEntryBytes: number;
  maxUsers: number;
  currentUserCount: number;
}

export function computeFirebaseUsageMetrics(params: ComputeUsageParams): FirebaseUsageMetrics {
  const totalBytes =
    params.usersBytes +
    params.collectionsBytes +
    params.guestsBytes +
    params.tradesBytes +
    params.archivesBytes +
    params.systemBytes;

  const totalDocuments =
    params.usersDocs +
    params.collectionsDocs +
    params.guestsDocs +
    params.tradesDocs +
    params.archivesDocs +
    params.systemDocs;

  const remainingBytes = Math.max(0, SPARK_STORAGE_LIMIT_BYTES - totalBytes);
  const usedPercent = Math.min(100, (totalBytes / SPARK_STORAGE_LIMIT_BYTES) * 100);

  const totalAccountsTracked = Math.max(1, params.usersDocs + params.guestsDocs);
  const measuredAvgAccount = Math.round(
    (params.usersBytes + params.collectionsBytes + params.guestsBytes) / totalAccountsTracked
  );
  const bytesPerAccount = Math.max(MIN_AVG_ACCOUNT_BYTES, measuredAvgAccount);

  const measuredAvgCard =
    params.cardEntryCount > 0 ? Math.round(params.cardEntryBytes / params.cardEntryCount) : 0;
  const bytesPerCardEntry = Math.max(MIN_AVG_CARD_ENTRY_BYTES, measuredAvgCard);

  const measuredAvgTrade =
    params.tradesDocs > 0 ? Math.round(params.tradesBytes / params.tradesDocs) : 0;
  const bytesPerTradeListing = Math.max(MIN_AVG_TRADE_LISTING_BYTES, measuredAvgTrade);

  const moreAccountsByStorage = Math.floor(remainingBytes / bytesPerAccount);
  const moreAccountsByCap = Math.max(0, params.maxUsers - params.currentUserCount);
  const moreCardEntries = Math.floor(remainingBytes / bytesPerCardEntry);
  const moreTradeListings = Math.floor(remainingBytes / bytesPerTradeListing);

  return {
    totalBytes,
    freeTierLimitBytes: SPARK_STORAGE_LIMIT_BYTES,
    usedPercent,
    remainingBytes,
    totalDocuments,
    breakdown: {
      usersBytes: params.usersBytes,
      usersDocs: params.usersDocs,
      collectionsBytes: params.collectionsBytes,
      collectionsDocs: params.collectionsDocs,
      guestsBytes: params.guestsBytes,
      guestsDocs: params.guestsDocs,
      tradesBytes: params.tradesBytes,
      tradesDocs: params.tradesDocs,
      archivesBytes: params.archivesBytes,
      archivesDocs: params.archivesDocs,
      systemBytes: params.systemBytes,
      systemDocs: params.systemDocs,
    },
    averages: {
      bytesPerAccount,
      bytesPerCardEntry,
      bytesPerTradeListing,
    },
    estimates: {
      moreAccountsByStorage,
      moreAccountsByCap,
      moreCardEntries,
      moreTradeListings,
    },
    measuredAt: new Date().toISOString(),
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GiB`;
}

export function downloadJsonFile(filename: string, payload: unknown): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
