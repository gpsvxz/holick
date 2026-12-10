import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  deleteUser,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  FIREBASE_OAUTH_CLIENT_ID,
  FIREBASE_PROJECT_ID,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  toSafeDocId,
} from '../firebase';
import {
  DEFAULT_FOLDER_ID,
  SOLD_FOLDER_ID,
  STAPLES_FOLDER_ID,
  isDefaultFolderId,
  type AccessConfig,
  type AdminInviteInfo,
  type AuthUserInfo,
  type CardCondition,
  type CardEdition,
  type CardVariant,
  type CloudAccountStatus,
  type ContactMethod,
  type DeletedAccountArchiveInfo,
  type DormantSweepSummary,
  type ExchangeRates,
  type FirebaseUsageMetrics,
  type GuestAccountInfo,
  type ListingOwnerRole,
  type LocalAccountMeta,
  type MarketResponse,
  type MarketStats,
  type PaymentMethod,
  type PortfolioCardSortMode,
  type PortfolioFolder,
  type PortfolioItem,
  type ProductInfo,
  type RegisteredAccountInfo,
  type TradeListing,
  type TradeType,
  type WishlistItem,
} from '../types';
import { getDescendantFolderIds } from '../utils/folderTree';
import { isVariantAvailableInEdition } from '../components/CardBadges';
import {
  fetchBundledMarketSeed,
  fetchMarketDirectFallback,
  getApiUrl,
  isStaticHost,
} from '../utils/marketFallback';
import { downloadTextFile, parseExternalCardData } from '../utils/externalCardImport';
import {
  computeFirebaseUsageMetrics,
  downloadJsonFile,
  estimateFirestoreDocBytes,
} from '../utils/firebaseStorageMetrics';
import { computeVariantPrices } from '../utils/pricing';

const STORAGE_KEY = 'holotell_user_state_v1';
const CUSTOM_CARDS_KEY = 'holotell_custom_cards_v1';
const MAX_CUSTOM_CARDS = 5000;
const LAST_BACKUP_KEY = 'holotell_last_backup_v1';
const BACKUP_SNOOZE_KEY = 'holotell_backup_snooze_v1';
const GUEST_OWNER_ID_KEY = 'holotell_guest_owner_id_v1';
const GUEST_ACCOUNT_SECRET_KEY = 'holotell_guest_account_secret_v1';
const GUEST_CLOUD_CREATED_KEY = 'holotell_guest_cloud_created_v1';
const LOCAL_ACCOUNT_META_KEY = 'holotell_local_account_meta_v1';
const LOCAL_SYNC_DECISION_PREFIX = 'holotell_local_sync_decision_v1:';
const GUEST_LISTING_KEYS_KEY = 'holotell_guest_listing_keys_v1';
const INTERESTED_LISTINGS_KEY = 'holotell_interested_listings_v1';
const UNFOLDERED_PILE_MIGRATED_KEY = 'holotell_unfoldered_pile_default_v1';
const BACKUP_REMINDER_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_LISTING_DURATION_DAYS = 30; // Default 1 month active duration
export const CLOSED_LISTING_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // 3 months (90 days)
export const DORMANT_ACCOUNT_MS = 365 * 24 * 60 * 60 * 1000; // 1 year (365 days)
const LAST_ACTIVE_PING_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_USERS = 50;

export interface CollectionSnapshot {
  folders: PortfolioFolder[];
  portfolio: PortfolioItem[];
  wishlist: WishlistItem[];
}

interface PersistedState {
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  theme: 'dark' | 'light';
  collectorHandle: string;
  folders: PortfolioFolder[];
  portfolio: PortfolioItem[];
  wishlist: WishlistItem[];
  tradeListings: TradeListing[];
}

function createDefaultFolder(): PortfolioFolder {
  return {
    id: DEFAULT_FOLDER_ID,
    name: 'Unfoldered',
    isPile: true,
    isDefault: true,
    createdAt: new Date(0).toISOString(),
  };
}

function createSoldFolder(): PortfolioFolder {
  return {
    id: SOLD_FOLDER_ID,
    name: 'Sold',
    isPile: true,
    isDefault: true,
    createdAt: new Date(1).toISOString(),
  };
}

function createStaplesFolder(): PortfolioFolder {
  return {
    id: STAPLES_FOLDER_ID,
    name: 'Support Staples',
    isPile: true,
    isDefault: true,
    createdAt: new Date(2).toISOString(),
    excludeFromValuation: true,
  };
}

function createDefaultFolders(): PortfolioFolder[] {
  return [createDefaultFolder(), createStaplesFolder(), createSoldFolder()];
}

const DEFAULT_PERSISTED: PersistedState = {
  rates: {
    jpRate: 100,
    usRate: 15000,
    valuationMode: 'jp_first',
  },
  preferredLang: 'jp',
  theme: 'dark',
  collectorHandle: '',
  folders: createDefaultFolders(),
  portfolio: [],
  wishlist: [],
  tradeListings: [],
};

function randomAlnum(length: number): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function getOrCreateGuestOwnerId(): string {
  try {
    const existing = window.localStorage.getItem(GUEST_OWNER_ID_KEY);
    if (existing && /^guest_[a-zA-Z0-9_-]{12,58}$/.test(existing)) {
      return existing;
    }
    const created = `guest_${randomAlnum(20)}`;
    window.localStorage.setItem(GUEST_OWNER_ID_KEY, created);
    return created;
  } catch {
    return `guest_${randomAlnum(20)}`;
  }
}

function getOrCreateGuestAccountSecret(): string {
  try {
    const existing = window.localStorage.getItem(GUEST_ACCOUNT_SECRET_KEY);
    if (existing && existing.length >= 16 && existing.length <= 64) {
      return existing;
    }
    const created = randomAlnum(32);
    window.localStorage.setItem(GUEST_ACCOUNT_SECRET_KEY, created);
    return created;
  } catch {
    return randomAlnum(32);
  }
}

function readLocalAccountMeta(currentAccountId: string): LocalAccountMeta {
  try {
    const raw = window.localStorage.getItem(LOCAL_ACCOUNT_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalAccountMeta>;
      if (parsed && typeof parsed === 'object' && parsed.created === true) {
        return {
          created: true,
          accountId: currentAccountId,
          createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : null,
        };
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return {
    created: false,
    accountId: currentAccountId,
    createdAt: null,
  };
}

function saveLocalAccountMeta(meta: LocalAccountMeta): void {
  try {
    window.localStorage.setItem(LOCAL_ACCOUNT_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage errors
  }
}

function readLocalSyncDecision(uid: string): 'uploaded' | 'keep_as_guest' | null {
  try {
    const raw = window.localStorage.getItem(`${LOCAL_SYNC_DECISION_PREFIX}${uid}`);
    if (raw === 'uploaded' || raw === 'keep_as_guest') return raw;
    return null;
  } catch {
    return null;
  }
}

function saveLocalSyncDecision(uid: string, decision: 'uploaded' | 'keep_as_guest'): void {
  try {
    window.localStorage.setItem(`${LOCAL_SYNC_DECISION_PREFIX}${uid}`, decision);
  } catch {
    // Ignore storage errors
  }
}

function readGuestListingKeys(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(GUEST_LISTING_KEYS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.length >= 16 && v.length <= 64) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveGuestListingKey(listingId: string, secret: string): void {
  try {
    const keys = readGuestListingKeys();
    keys[listingId] = secret;
    window.localStorage.setItem(GUEST_LISTING_KEYS_KEY, JSON.stringify(keys));
  } catch {
    // Ignore storage errors
  }
}

function removeGuestListingKey(listingId: string): void {
  try {
    const keys = readGuestListingKeys();
    if (listingId in keys) {
      delete keys[listingId];
      window.localStorage.setItem(GUEST_LISTING_KEYS_KEY, JSON.stringify(keys));
    }
  } catch {
    // Ignore storage errors
  }
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeHandleKey(rawHandle: string): Promise<string> {
  return sha256Hex(rawHandle.trim().toLowerCase());
}

function inferOwnerRole(ownerId: string, rawRole: unknown): ListingOwnerRole {
  if (rawRole === 'admin' || rawRole === 'user' || rawRole === 'guest') {
    return rawRole;
  }
  if (!ownerId || ownerId === 'local_guest' || ownerId.startsWith('guest_')) {
    return 'guest';
  }
  return 'user';
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) {
    return val;
  }
  return new Date().toISOString();
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function sanitizeStr(val: string, maxLen: number, fallback = ''): string {
  const trimmed = (val || '').trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : fallback;
}

const VALID_CONDITIONS = new Set<CardCondition>([
  'Raw NM',
  'Raw LP',
  'PSA 10',
  'PSA 9',
  'BGS 9.5',
  'CGC 10',
]);

function sanitizeCondition(val: unknown): CardCondition {
  return typeof val === 'string' && VALID_CONDITIONS.has(val as CardCondition)
    ? (val as CardCondition)
    : 'Raw NM';
}

function sanitizeEdition(val: unknown): CardEdition {
  return val === 'EN' ? 'EN' : 'JP';
}

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>(['COD', 'Delivery']);
const VALID_CONTACT_METHODS = new Set<ContactMethod>([
  'Discord',
  'Twitter',
  'WhatsApp',
  'Facebook',
  'Others',
]);

function sanitizePaymentMethods(val: unknown): PaymentMethod[] {
  if (!Array.isArray(val)) return ['COD'];
  const unique: PaymentMethod[] = [];
  for (const entry of val) {
    if (
      typeof entry === 'string' &&
      VALID_PAYMENT_METHODS.has(entry as PaymentMethod) &&
      !unique.includes(entry as PaymentMethod)
    ) {
      unique.push(entry as PaymentMethod);
    }
  }
  return unique.length > 0 ? unique.slice(0, 1) : ['COD'];
}

function sanitizeTradeType(val: unknown): TradeType {
  if (val === 'WTB' || val === 'WTT' || val === 'GIVEAWAY') return val;
  return 'WTS';
}

function sanitizeContactMethod(val: unknown): ContactMethod | undefined {
  if (typeof val === 'string' && VALID_CONTACT_METHODS.has(val as ContactMethod)) {
    return val as ContactMethod;
  }
  return undefined;
}

function getClosedExpiryMs(listing: {
  closedAt?: string | null;
  expiresAt?: string | null;
  createdAt?: string;
}): number | null {
  if (listing.expiresAt) {
    const exp = Date.parse(listing.expiresAt);
    if (Number.isFinite(exp)) return exp;
  }
  if (listing.closedAt) {
    const closed = Date.parse(listing.closedAt);
    if (Number.isFinite(closed)) return closed + CLOSED_LISTING_RETENTION_MS;
  }
  if (listing.createdAt) {
    const created = Date.parse(listing.createdAt);
    if (Number.isFinite(created)) return created + CLOSED_LISTING_RETENTION_MS;
  }
  return null;
}

function isClosedListingExpired(listing: {
  closedAt?: string | null;
  expiresAt?: string | null;
  createdAt?: string;
}): boolean {
  const exp = getClosedExpiryMs(listing);
  return exp !== null && Date.now() >= exp;
}

function getActiveListingExpiryMs(listing: {
  listingExpiresAt?: string | null;
  createdAt?: string;
}): number | null {
  if (listing.listingExpiresAt) {
    const exp = Date.parse(listing.listingExpiresAt);
    if (Number.isFinite(exp)) return exp;
  }
  if (listing.createdAt) {
    const created = Date.parse(listing.createdAt);
    if (Number.isFinite(created)) {
      return created + DEFAULT_LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000;
    }
  }
  return null;
}

function isActiveListingExpired(listing: {
  status?: 'active' | 'closed';
  listingExpiresAt?: string | null;
  createdAt?: string;
}): boolean {
  if (listing.status === 'closed') return false;
  const exp = getActiveListingExpiryMs(listing);
  return exp !== null && Date.now() >= exp;
}

function parseTradeListingDoc(
  id: string,
  data: Record<string, unknown>
): TradeListing {
  const ownerId = String(data.ownerId || '');
  const rawRate = Number(data.priceRatePercent);
  return {
    id,
    ownerId,
    ownerRole: inferOwnerRole(ownerId, data.ownerRole),
    ownerPhotoUrl: String(data.ownerPhotoUrl || ''),
    hasGuestKey:
      typeof data.guestKeyHash === 'string' && /^[0-9a-f]{64}$/.test(data.guestKeyHash),
    type: sanitizeTradeType(data.type),
    title: String(data.title || ''),
    ownerName: String(data.ownerName || 'Collector'),
    city: String(data.city || 'Indonesia'),
    paymentMethods: sanitizePaymentMethods(data.paymentMethods),
    codMeetupLocation:
      typeof data.codMeetupLocation === 'string'
        ? data.codMeetupLocation.slice(0, 120)
        : '',
    codPaymentOption:
      typeof data.codPaymentOption === 'string'
        ? data.codPaymentOption.slice(0, 120)
        : '',
    deliveryService:
      typeof data.deliveryService === 'string'
        ? data.deliveryService.slice(0, 120)
        : '',
    deliveryPaymentOption:
      typeof data.deliveryPaymentOption === 'string'
        ? data.deliveryPaymentOption.slice(0, 120)
        : '',
    contactMethod: sanitizeContactMethod(data.contactMethod),
    contactValue:
      typeof data.contactValue === 'string'
        ? data.contactValue.slice(0, 120)
        : '',
    edition: sanitizeEdition(data.edition),
    condition: sanitizeCondition(data.condition),
    priceRatePercent: clamp(Number.isFinite(rawRate) ? rawRate : 100, 0, 1000),
    lockedJpRate:
      typeof data.lockedJpRate === 'number' && Number.isFinite(data.lockedJpRate)
        ? data.lockedJpRate
        : null,
    lockedUsRate:
      typeof data.lockedUsRate === 'number' && Number.isFinite(data.lockedUsRate)
        ? data.lockedUsRate
        : null,
    items: Array.isArray(data.items) ? (data.items as TradeListing['items']) : [],
    wantItems: Array.isArray(data.wantItems)
      ? (data.wantItems as TradeListing['wantItems'])
      : [],
    notes: String(data.notes || ''),
    status: data.status === 'closed' ? 'closed' : 'active',
    listingExpiresAt: data.listingExpiresAt ? tsToIso(data.listingExpiresAt) : null,
    closedAt: data.closedAt ? tsToIso(data.closedAt) : null,
    expiresAt: data.expiresAt ? tsToIso(data.expiresAt) : null,
    interestCount:
      typeof data.interestCount === 'number' && Number.isFinite(data.interestCount)
        ? Math.max(0, Math.round(data.interestCount))
        : 0,
    createdAt: tsToIso(data.createdAt),
  };
}

export function makeWishlistDocId(
  folderId: string,
  variantId: string,
  edition?: CardEdition
): string {
  if (edition) {
    const prefix = toSafeDocId(`wl_${folderId}__${variantId}`).slice(0, 114);
    return toSafeDocId(`${prefix}__${edition}`);
  }
  return toSafeDocId(`wl_${folderId}__${variantId}`);
}

function ensureFoldersAndMigrate(parsed: Partial<PersistedState>): {
  folders: PortfolioFolder[];
  portfolio: PortfolioItem[];
  wishlist: WishlistItem[];
} {
  const rawFolders = Array.isArray(parsed.folders) ? parsed.folders : [];
  const folderMap = new Map<string, PortfolioFolder>();

  const existingDefault = rawFolders.find((f) => f && f.id === DEFAULT_FOLDER_ID);
  folderMap.set(DEFAULT_FOLDER_ID, {
    id: DEFAULT_FOLDER_ID,
    name: 'Unfoldered',
    isPile: typeof existingDefault?.isPile === 'boolean' ? existingDefault.isPile : true,
    isDefault: true,
    createdAt: existingDefault?.createdAt || new Date(0).toISOString(),
  });

  const existingSold = rawFolders.find((f) => f && f.id === SOLD_FOLDER_ID);
  folderMap.set(SOLD_FOLDER_ID, {
    id: SOLD_FOLDER_ID,
    name: 'Sold',
    isPile: typeof existingSold?.isPile === 'boolean' ? existingSold.isPile : true,
    isDefault: true,
    parentId: null,
    sortOrder: typeof existingSold?.sortOrder === 'number' ? existingSold.sortOrder : 9999,
    excludeFromValuation: typeof existingSold?.excludeFromValuation === 'boolean' ? existingSold.excludeFromValuation : true,
    createdAt: existingSold?.createdAt || new Date(1).toISOString(),
  });

  const existingStaples = rawFolders.find((f) => f && f.id === STAPLES_FOLDER_ID);
  folderMap.set(STAPLES_FOLDER_ID, {
    id: STAPLES_FOLDER_ID,
    name: 'Support Staples',
    isPile: typeof existingStaples?.isPile === 'boolean' ? existingStaples.isPile : true,
    isDefault: true,
    parentId: null,
    sortOrder: typeof existingStaples?.sortOrder === 'number' ? existingStaples.sortOrder : 1,
    excludeFromValuation: true,
    createdAt: existingStaples?.createdAt || new Date(2).toISOString(),
  });

  for (const f of rawFolders) {
    if (!f || !f.id || isDefaultFolderId(f.id)) continue;
    folderMap.set(f.id, {
      id: toSafeDocId(String(f.id)),
      name: sanitizeStr(String(f.name || ''), 60, 'Untitled Folder'),
      isPile: Boolean(f.isPile),
      isDefault: false,
      parentId: typeof f.parentId === 'string' && f.parentId ? toSafeDocId(f.parentId) : null,
      sortOrder: typeof f.sortOrder === 'number' ? f.sortOrder : undefined,
      cardSortMode: f.cardSortMode,
      excludeFromValuation: Boolean(f.excludeFromValuation),
      importedFolderIds: Array.isArray(f.importedFolderIds) ? f.importedFolderIds.map(String) : undefined,
      createdAt: f.createdAt || new Date().toISOString(),
    });
  }

  const findOrCreateByName = (name: string): string => {
    const clean = name.trim();
    if (!clean || clean.toLowerCase() === 'unfoldered' || clean.toLowerCase() === 'main binder') {
      return DEFAULT_FOLDER_ID;
    }
    if (clean.toLowerCase() === 'sold') {
      return SOLD_FOLDER_ID;
    }
    for (const f of folderMap.values()) {
      if (f.name.toLowerCase() === clean.toLowerCase()) return f.id;
    }
    const newId = toSafeDocId(`fld_${clean.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${folderMap.size}`);
    folderMap.set(newId, {
      id: newId,
      name: sanitizeStr(clean, 60, 'Folder'),
      isPile: false,
      isDefault: false,
      createdAt: new Date().toISOString(),
    });
    return newId;
  };

  const rawPortfolio = Array.isArray(parsed.portfolio) ? parsed.portfolio : [];
  const portfolio: PortfolioItem[] = rawPortfolio.map((item) => {
    let folderId =
      typeof item.folderId === 'string' && folderMap.has(item.folderId)
        ? item.folderId
        : findOrCreateByName(item.binder || '');
    if (!folderMap.has(folderId)) {
      folderId = DEFAULT_FOLDER_ID;
    }
    const folderName = folderMap.get(folderId)?.name || 'Unfoldered';
    return {
      ...item,
      id: toSafeDocId(String(item.id || `item_${Date.now()}`)),
      quantity: clamp(Math.round(Number(item.quantity) || 1), 1, 999),
      buyPriceIdr: Math.max(0, Math.round(Number(item.buyPriceIdr) || 0)),
      folderId,
      binder: folderName,
      sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : undefined,
      notes: sanitizeStr(item.notes || '', 300),
    };
  });

  const rawWishlist = Array.isArray(parsed.wishlist) ? parsed.wishlist : [];
  const wishlistByKey = new Map<string, WishlistItem>();
  for (const rawItem of rawWishlist as Array<
    Partial<WishlistItem> & { folderIds?: string[] }
  >) {
    if (!rawItem || !rawItem.variantId) continue;
    const qty =
      typeof rawItem.quantity === 'number' && Number.isFinite(rawItem.quantity)
        ? clamp(Math.round(rawItem.quantity), 1, 50)
        : 1;
    const edition: CardEdition = rawItem.edition === 'EN' ? 'EN' : 'JP';
    const targetPriceIdr =
      typeof rawItem.targetPriceIdr === 'number' && Number.isFinite(rawItem.targetPriceIdr)
        ? Math.max(0, Math.round(rawItem.targetPriceIdr))
        : null;
    const addedAt =
      typeof rawItem.addedAt === 'string' && rawItem.addedAt
        ? rawItem.addedAt
        : new Date().toISOString();
    const notes = sanitizeStr(rawItem.notes || '', 300);
    const sortOrder = typeof rawItem.sortOrder === 'number' ? rawItem.sortOrder : undefined;

    // Support both new single-folder `folderId` and legacy multi-folder `folderIds`
    let targetFolderIds: string[] = [];
    if (typeof rawItem.folderId === 'string' && folderMap.has(rawItem.folderId)) {
      targetFolderIds = [rawItem.folderId];
    } else if (Array.isArray(rawItem.folderIds)) {
      targetFolderIds = Array.from(
        new Set(rawItem.folderIds.filter((fid) => folderMap.has(fid)))
      );
    }
    if (targetFolderIds.length === 0) {
      targetFolderIds = [DEFAULT_FOLDER_ID];
    }

    for (const fid of targetFolderIds) {
      const id =
        typeof rawItem.id === 'string' && rawItem.id
          ? toSafeDocId(rawItem.id)
          : makeWishlistDocId(fid, rawItem.variantId, edition);
      const dedupeKey = `${fid}::${rawItem.variantId}::${edition}`;
      const existing = wishlistByKey.get(dedupeKey);
      if (existing) {
        existing.quantity = clamp(existing.quantity + qty, 1, 50);
      } else {
        wishlistByKey.set(dedupeKey, {
          id,
          variantId: rawItem.variantId,
          folderId: fid,
          edition,
          quantity: qty,
          targetPriceIdr,
          sortOrder,
          addedAt,
          notes,
        });
      }
    }
  }
  const wishlist = Array.from(wishlistByKey.values());

  return {
    folders: Array.from(folderMap.values()),
    portfolio,
    wishlist,
  };
}

function readPersistedState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const migrated = ensureFoldersAndMigrate(parsed);
    // One-time migration so existing guest sessions switch Unfoldered to Pile of Cards by default
    try {
      if (!window.localStorage.getItem(UNFOLDERED_PILE_MIGRATED_KEY)) {
        for (const f of migrated.folders) {
          if (f.id === DEFAULT_FOLDER_ID) {
            f.isPile = true;
          }
        }
        window.localStorage.setItem(UNFOLDERED_PILE_MIGRATED_KEY, '1');
      }
    } catch {
      // Ignore storage errors
    }
    return {
      rates: {
        jpRate:
          typeof parsed.rates?.jpRate === 'number' && parsed.rates.jpRate > 0
            ? clamp(parsed.rates.jpRate, 1, 10000)
            : 100,
        usRate:
          typeof parsed.rates?.usRate === 'number' && parsed.rates.usRate > 0
            ? clamp(parsed.rates.usRate, 100, 200000)
            : 15000,
        valuationMode: parsed.rates?.valuationMode || 'jp_first',
      },
      preferredLang: parsed.preferredLang === 'en' ? 'en' : 'jp',
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      collectorHandle:
        typeof parsed.collectorHandle === 'string'
          ? parsed.collectorHandle.trim().slice(0, 60)
          : '',
      folders: migrated.folders,
      portfolio: migrated.portfolio,
      wishlist: migrated.wishlist,
      tradeListings: Array.isArray(parsed.tradeListings)
        ? parsed.tradeListings
            .filter((t) => t && typeof t === 'object' && Array.isArray(t.items))
            .map((t) => {
              const normalized: TradeListing = {
                ...t,
                type: sanitizeTradeType(t.type),
                paymentMethods: sanitizePaymentMethods(t.paymentMethods),
                codMeetupLocation:
                  typeof t.codMeetupLocation === 'string'
                    ? t.codMeetupLocation.slice(0, 120)
                    : '',
                codPaymentOption:
                  typeof t.codPaymentOption === 'string'
                    ? t.codPaymentOption.slice(0, 120)
                    : '',
                deliveryService:
                  typeof t.deliveryService === 'string'
                    ? t.deliveryService.slice(0, 120)
                    : '',
                deliveryPaymentOption:
                  typeof t.deliveryPaymentOption === 'string'
                    ? t.deliveryPaymentOption.slice(0, 120)
                    : '',
                contactMethod: sanitizeContactMethod(t.contactMethod),
                contactValue:
                  typeof t.contactValue === 'string'
                    ? t.contactValue.slice(0, 120)
                    : '',
                status: (t.status === 'closed' ? 'closed' : 'active') as 'active' | 'closed',
                listingExpiresAt: typeof t.listingExpiresAt === 'string' ? t.listingExpiresAt : null,
                closedAt: typeof t.closedAt === 'string' ? t.closedAt : null,
                expiresAt: typeof t.expiresAt === 'string' ? t.expiresAt : null,
              };
              if (normalized.status !== 'closed' && isActiveListingExpired(normalized)) {
                const nowMs = Date.now();
                return {
                  ...normalized,
                  status: 'closed' as const,
                  closedAt: new Date(nowMs).toISOString(),
                  expiresAt: new Date(nowMs + CLOSED_LISTING_RETENTION_MS).toISOString(),
                };
              }
              return normalized;
            })
            .filter((t) => !(t.status === 'closed' && isClosedListingExpired(t)))
        : [],
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

function readCustomVariants(): CardVariant[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_CARDS_KEY);
    if (!raw) return [];
    const parsed = parseExternalCardData(raw);
    return parsed.variants.slice(0, MAX_CUSTOM_CARDS);
  } catch {
    return [];
  }
}

function readInterestedListingIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(INTERESTED_LISTINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 128)
      .slice(0, 500);
  } catch {
    return [];
  }
}

export function useHoloStore() {
  // Local state (used as guest state + instant optimistic UI state)
  const [localState, setLocalState] = useState<PersistedState>(() => readPersistedState());
  const [guestOwnerId, setGuestOwnerId] = useState<string>(() => getOrCreateGuestOwnerId());
  const [localAccountMeta, setLocalAccountMeta] = useState<LocalAccountMeta>(() =>
    readLocalAccountMeta(getOrCreateGuestOwnerId())
  );
  const [interestedListingIds, setInterestedListingIds] = useState<string[]>(() =>
    readInterestedListingIds()
  );
  const [togglingInterestId, setTogglingInterestId] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(INTERESTED_LISTINGS_KEY, JSON.stringify(interestedListingIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [interestedListingIds]);

  // Market catalog state (+ user-imported external card data)
  const [marketVariants, setMarketVariants] = useState<CardVariant[]>([]);
  const [marketProducts, setMarketProducts] = useState<ProductInfo[]>([]);
  const [customVariants, setCustomVariants] = useState<CardVariant[]>(() => readCustomVariants());
  const [stats, setStats] = useState<MarketStats | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Persist imported external cards locally
  useEffect(() => {
    try {
      if (customVariants.length === 0) {
        window.localStorage.removeItem(CUSTOM_CARDS_KEY);
      } else {
        window.localStorage.setItem(CUSTOM_CARDS_KEY, JSON.stringify(customVariants));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [customVariants]);

  const variants = useMemo(() => {
    if (customVariants.length === 0) return marketVariants;
    const map = new Map<string, CardVariant>();
    for (const v of marketVariants) {
      map.set(v.id, v);
    }
    for (const cv of customVariants) {
      map.set(cv.id, { ...cv, isCustomImport: true });
    }
    return Array.from(map.values());
  }, [marketVariants, customVariants]);

  const products = useMemo(() => {
    if (customVariants.length === 0) return marketProducts;
    const existing = new Set(marketProducts.map((p) => p.code));
    const extras: ProductInfo[] = [];
    for (const cv of customVariants) {
      if (cv.setCode && !existing.has(cv.setCode)) {
        existing.add(cv.setCode);
        extras.push({
          code: cv.setCode,
          nameEn: `${cv.setCode} (Imported)`,
          nameJp: cv.setCode,
          shortNameEn: `${cv.setCode} (Imported)`,
          shortNameJp: cv.setCode,
          releaseDateJp: null,
          releaseDateEn: null,
          category: 'imported',
        });
      }
    }
    return extras.length > 0 ? [...marketProducts, ...extras] : marketProducts;
  }, [marketProducts, customVariants]);

  const allVariantIdsRef = useRef<Set<string>>(new Set());
  allVariantIdsRef.current = new Set(variants.map((v) => v.id));

  const importExternalCards = useCallback(
    (incoming: CardVariant[]): { added: number; updated: number } => {
      if (!Array.isArray(incoming) || incoming.length === 0) {
        return { added: 0, updated: 0 };
      }
      const existingIds = allVariantIdsRef.current;
      let added = 0;
      let updated = 0;
      const seenIncoming = new Set<string>();
      for (const card of incoming) {
        if (!card || !card.id || seenIncoming.has(card.id)) continue;
        seenIncoming.add(card.id);
        if (existingIds.has(card.id)) {
          updated++;
        } else {
          added++;
        }
      }

      setCustomVariants((prev) => {
        const map = new Map<string, CardVariant>();
        for (const v of prev) {
          map.set(v.id, v);
        }
        for (const card of incoming) {
          if (!card || !card.id) continue;
          map.set(card.id, { ...card, isCustomImport: true });
        }
        return Array.from(map.values()).slice(0, MAX_CUSTOM_CARDS);
      });

      return { added, updated };
    },
    []
  );

  const removeCustomCard = useCallback((variantId: string) => {
    setCustomVariants((prev) => prev.filter((v) => v.id !== variantId));
  }, []);

  const clearCustomCards = useCallback(() => {
    setCustomVariants([]);
  }, []);

  const exportCustomCardsJson = useCallback(() => {
    const filename = `holick-custom-cards-${new Date().toISOString().slice(0, 10)}.json`;
    downloadTextFile(
      filename,
      JSON.stringify(customVariants, null, 2),
      'application/json;charset=utf-8;'
    );
  }, [customVariants]);

  // Firebase Auth & Cloud state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserInfo | null>(null);
  const [accountStatus, setAccountStatus] = useState<CloudAccountStatus>('guest');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [accessConfig, setAccessConfig] = useState<AccessConfig | null>(null);

  // Cloud-synced collections (when signed in & account active)
  const [cloudFolders, setCloudFolders] = useState<PortfolioFolder[] | null>(null);
  const [cloudPortfolio, setCloudPortfolio] = useState<PortfolioItem[] | null>(null);
  const [cloudWishlist, setCloudWishlist] = useState<WishlistItem[] | null>(null);
  const [cloudTrades, setCloudTrades] = useState<TradeListing[]>([]);
  const [cloudClosedTrades, setCloudClosedTrades] = useState<TradeListing[]>([]);
  const [tradesLoading, setTradesLoading] = useState(true);
  const [importingLocal, setImportingLocal] = useState(false);
  const [dormantSweepLoading, setDormantSweepLoading] = useState(false);
  const [dormantSweepSummary, setDormantSweepSummary] = useState<DormantSweepSummary | null>(null);
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredAccountInfo[]>([]);
  const [guestAccounts, setGuestAccounts] = useState<GuestAccountInfo[]>([]);
  const [deletedAccounts, setDeletedAccounts] = useState<DeletedAccountArchiveInfo[]>([]);
  const [adminInvites, setAdminInvites] = useState<AdminInviteInfo[]>([]);
  const [firebaseUsage, setFirebaseUsage] = useState<FirebaseUsageMetrics | null>(null);
  const [adminDashboardLoading, setAdminDashboardLoading] = useState(false);
  const [usersLoading, setUsersLoading] = useState(false);
  const [updatingAdminUid, setUpdatingAdminUid] = useState<string | null>(null);
  const [deletingOwnAccount, setDeletingOwnAccount] = useState(false);
  const [localSyncDecision, setLocalSyncDecision] = useState<'uploaded' | 'keep_as_guest' | null>(null);
  const lastGuestSyncHashRef = useRef<string>('');
  const purgedClosedIdsRef = useRef<Set<string>>(new Set());
  const autoClosingExpiredIdsRef = useRef<Set<string>>(new Set());
  const autoDormantSweptUidRef = useRef<string | null>(null);
  const ensuredDefaultFoldersUidRef = useRef<string | null>(null);

  // Guest 24-hour local backup reminder state
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(LAST_BACKUP_KEY) || null;
    } catch {
      return null;
    }
  });
  const [backupSnoozedAt, setBackupSnoozedAt] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(BACKUP_SNOOZE_KEY) || null;
    } catch {
      return null;
    }
  });
  const [reminderClock, setReminderClock] = useState<number>(() => Date.now());

  useEffect(() => {
    const tick = () => setReminderClock(Date.now());
    const id = setInterval(tick, 5 * 60 * 1000);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', tick);
    };
  }, []);

  const isCloudActive = accountStatus === 'active' && Boolean(authUser);
  const activeUid = isCloudActive ? authUser!.uid : null;

  // Debounce timer for profile preferences sync (rates / lang / theme)
  const prefsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLocalBackupRef = useRef<PersistedState>(localState);
  pendingLocalBackupRef.current = localState;

  // Per-doc optimistic write coalescing so rapid +/- clicks or price stepping never bounce back from stale snapshots
  const pendingPortfolioWritesRef = useRef<
    Map<
      string,
      {
        patch: Partial<Omit<PortfolioItem, 'id' | 'variantId'>>;
        timer: ReturnType<typeof setTimeout> | null;
        version: number;
      }
    >
  >(new Map());
  const pendingWishlistWritesRef = useRef<
    Map<
      string,
      {
        patch: Partial<Omit<WishlistItem, 'id' | 'variantId'>>;
        timer: ReturnType<typeof setTimeout> | null;
        version: number;
      }
    >
  >(new Map());

  // Persist guest local state when not cloud active (or always keep local backup of prefs)
  useEffect(() => {
    if (isCloudActive) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
    } catch {
      // Ignore storage quota errors
    }
  }, [localState, isCloudActive]);

  // Restore saved local-data sync decision whenever the signed-in user changes
  useEffect(() => {
    if (!activeUid) {
      setLocalSyncDecision(null);
      return;
    }
    setLocalSyncDecision(readLocalSyncDecision(activeUid));
  }, [activeUid]);

  // Sync local guest collection snapshot to /guestAccounts/{guestOwnerId} so admins can manage/download/restore guest data
  const syncGuestAccountSnapshot = useCallback(
    async (stateSnapshot: PersistedState, force = false) => {
      const customFolderCount = stateSnapshot.folders.filter((f) => !isDefaultFolderId(f.id)).length;
      const hasData =
        stateSnapshot.portfolio.length > 0 ||
        stateSnapshot.wishlist.length > 0 ||
        customFolderCount > 0 ||
        stateSnapshot.tradeListings.length > 0;
      if (!hasData) return;

      const cleanFolders = stateSnapshot.folders.slice(0, 50).map((f) => ({
        id: toSafeDocId(f.id),
        name: sanitizeStr(f.name, 60, 'Folder'),
        isPile: Boolean(f.isPile),
        isDefault: Boolean(f.isDefault) || isDefaultFolderId(f.id),
        createdAt: f.createdAt || new Date().toISOString(),
      }));
      const cleanPortfolio = stateSnapshot.portfolio.slice(0, 500).map((p) => ({
        id: toSafeDocId(p.id),
        variantId: sanitizeStr(p.variantId, 80),
        edition: sanitizeEdition(p.edition),
        condition: sanitizeCondition(p.condition),
        quantity: clamp(Math.round(Number(p.quantity) || 1), 1, 999),
        buyPriceIdr: clamp(Math.round(Number(p.buyPriceIdr) || 0), 0, 10000000000),
        folderId: toSafeDocId(p.folderId || DEFAULT_FOLDER_ID),
        binder: sanitizeStr(p.binder || 'Unfoldered', 60, 'Unfoldered'),
        addedAt: p.addedAt || new Date().toISOString(),
        notes: sanitizeStr(p.notes || '', 300),
      }));
      const cleanWishlist = stateSnapshot.wishlist.slice(0, 300).map((w) => ({
        id: toSafeDocId(w.id),
        variantId: sanitizeStr(w.variantId, 80),
        folderId: toSafeDocId(w.folderId || DEFAULT_FOLDER_ID),
        edition: sanitizeEdition(w.edition),
        quantity: clamp(Math.round(Number(w.quantity) || 1), 1, 50),
        targetPriceIdr:
          typeof w.targetPriceIdr === 'number' && Number.isFinite(w.targetPriceIdr)
            ? clamp(Math.round(w.targetPriceIdr), 0, 10000000000)
            : null,
        addedAt: w.addedAt || new Date().toISOString(),
        notes: sanitizeStr(w.notes || '', 300),
      }));

      const displayName = sanitizeStr(stateSnapshot.collectorHandle || '', 60, 'Guest Collector');
      const preferredLang = stateSnapshot.preferredLang === 'en' ? 'en' : 'jp';
      const jpRate = clamp(Math.round(Number(stateSnapshot.rates.jpRate) || 100), 1, 10000);
      const usRate = clamp(Math.round(Number(stateSnapshot.rates.usRate) || 15000), 100, 200000);

      const payloadHash = JSON.stringify({
        displayName,
        preferredLang,
        jpRate,
        usRate,
        cleanFolders,
        cleanPortfolio,
        cleanWishlist,
      });
      if (!force && payloadHash === lastGuestSyncHashRef.current) return;

      const secret = getOrCreateGuestAccountSecret();
      const guestKeyHash = await sha256Hex(secret);
      const guestRef = doc(db, 'guestAccounts', guestOwnerId);
      let alreadyCreated = false;
      try {
        alreadyCreated = window.localStorage.getItem(`${GUEST_CLOUD_CREATED_KEY}:${guestOwnerId}`) === '1';
      } catch {
        alreadyCreated = false;
      }

      const baseFields = {
        displayName,
        preferredLang,
        jpRate,
        usRate,
        folders: cleanFolders,
        portfolio: cleanPortfolio,
        wishlist: cleanWishlist,
      };

      const doCreate = async () => {
        await setDoc(guestRef, {
          guestId: guestOwnerId,
          guestKeyHash,
          ...baseFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastActiveAt: serverTimestamp(),
        });
        try {
          window.localStorage.setItem(`${GUEST_CLOUD_CREATED_KEY}:${guestOwnerId}`, '1');
        } catch {
          // Ignore
        }
      };

      const doUpdate = async () => {
        await updateDoc(guestRef, {
          guestKeyProof: secret,
          ...baseFields,
          updatedAt: serverTimestamp(),
          lastActiveAt: serverTimestamp(),
        });
      };

      try {
        if (alreadyCreated) {
          try {
            await doUpdate();
          } catch {
            await doCreate();
          }
        } else {
          try {
            await doCreate();
          } catch {
            await doUpdate();
            try {
              window.localStorage.setItem(`${GUEST_CLOUD_CREATED_KEY}:${guestOwnerId}`, '1');
            } catch {
              // Ignore
            }
          }
        }
        lastGuestSyncHashRef.current = payloadHash;
      } catch {
        // Non-fatal background sync (e.g. offline mode)
      }
    },
    [guestOwnerId]
  );

  // Debounced background sync for active Guest users who have local collection data
  useEffect(() => {
    if (isCloudActive) return;
    const customFolders = localState.folders.filter((f) => !isDefaultFolderId(f.id)).length;
    if (
      localState.portfolio.length === 0 &&
      localState.wishlist.length === 0 &&
      customFolders === 0 &&
      localState.tradeListings.length === 0
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void syncGuestAccountSnapshot(localState);
    }, 3000);
    return () => clearTimeout(timer);
  }, [isCloudActive, localState, syncGuestAccountSnapshot]);

  // Apply Dark / Light theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (localState.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [localState.theme]);

  // Fetch live hOCG market prices from Express proxy with instant CacheStorage snapshot hydration
  // (stale-while-revalidate), bundled APK seed offline fallback, and direct GitHub Pages fallback
  const fetchMarket = useCallback(async (forceRefresh = false): Promise<MarketResponse | null> => {
    const MARKET_SNAPSHOT_CACHE = 'holotell-market-snapshot-v1';
    const MARKET_SNAPSHOT_KEY = '/api/market-snapshot';
    let hydratedFromCache = false;

    if (forceRefresh) {
      setRefreshing(true);
    } else {
      // Instant boot: try hydrating cached market JSON from CacheStorage before network finishes
      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          const cache = await window.caches.open(MARKET_SNAPSHOT_CACHE);
          const cached = await cache.match(MARKET_SNAPSHOT_KEY);
          if (cached) {
            const parsed = (await cached.json()) as MarketResponse;
            if (Array.isArray(parsed?.variants) && parsed.variants.length > 0) {
              setMarketVariants(parsed.variants);
              setMarketProducts(parsed.products || []);
              setStats(parsed.stats || null);
              setLoading(false);
              hydratedFromCache = true;
            }
          }
        } catch {
          // Ignore snapshot read issues
        }
      }
      if (!hydratedFromCache) {
        // If cache is empty (e.g. after Clear Storage), immediately try APK bundled seed while network sync runs
        const seed = await fetchBundledMarketSeed();
        if (seed && seed.variants.length > 0) {
          setMarketVariants(seed.variants);
          setMarketProducts(seed.products || []);
          setStats(seed.stats || null);
          setLoading(false);
          hydratedFromCache = true;
        } else {
          setLoading(true);
        }
      }
    }
    setError(null);
    try {
      let data: MarketResponse | null = null;
      const staticMode = isStaticHost() && !import.meta.env.VITE_API_BASE_URL;
      if (!staticMode) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        try {
          const resp = await fetch(getApiUrl(`/api/market${forceRefresh ? '?refresh=1' : ''}`), {
            signal: controller.signal,
            cache: forceRefresh ? 'no-store' : 'default',
          });
          const ct = resp.headers.get('content-type') || '';
          if (resp.ok && ct.includes('application/json')) {
            const parsed = (await resp.json()) as MarketResponse;
            if (Array.isArray(parsed?.variants) && parsed.variants.length > 0) {
              data = parsed;
            }
          }
        } catch {
          // Fall through to direct browser fetch fallback
        } finally {
          clearTimeout(timer);
        }
      }

      if (!data) {
        try {
          data = await fetchMarketDirectFallback(forceRefresh);
        } catch (directErr) {
          if (!hydratedFromCache) {
            const seed = await fetchBundledMarketSeed();
            if (seed && seed.variants.length > 0) {
              data = seed;
            } else {
              throw directErr;
            }
          } else {
            throw directErr;
          }
        }
      }

      setMarketVariants(data.variants || []);
      setMarketProducts(data.products || []);
      setStats(data.stats || null);

      // Persist fresh market snapshot in CacheStorage for instant next startup
      if (typeof window !== 'undefined' && 'caches' in window && data.variants?.length > 0) {
        try {
          const cache = await window.caches.open(MARKET_SNAPSHOT_CACHE);
          await cache.put(
            MARKET_SNAPSHOT_KEY,
            new Response(JSON.stringify(data), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          );
        } catch {
          // Non-fatal if storage quota is full
        }
      }
      return data;
    } catch (err) {
      if (!hydratedFromCache) {
        setError(err instanceof Error ? err.message : 'Failed to load Hololive OCG market data.');
      }
      return null;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchMarket(false);
  }, [fetchMarket]);

  // Load public accessConfig (non-PII capacity counter) on boot
  const refreshAccessConfig = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'config', 'access'));
      if (snap.exists()) {
        const d = snap.data();
        setAccessConfig({
          maxUsers: Number(d.maxUsers) || DEFAULT_MAX_USERS,
          currentUserCount: Number(d.currentUserCount) || 0,
          registrationOpen: Boolean(d.registrationOpen),
          storageUsedPercent:
            typeof d.storageUsedPercent === 'number' && Number.isFinite(d.storageUsedPercent)
              ? d.storageUsedPercent
              : undefined,
          storageUsedBytes:
            typeof d.storageUsedBytes === 'number' && Number.isFinite(d.storageUsedBytes)
              ? d.storageUsedBytes
              : undefined,
          storageMeasuredAt: d.storageMeasuredAt ? tsToIso(d.storageMeasuredAt) : null,
        });
      } else {
        setAccessConfig(null);
      }
    } catch {
      // Non-fatal if offline or uninitialized
    }
  }, []);

  useEffect(() => {
    refreshAccessConfig();
  }, [refreshAccessConfig]);

  // Live subscription to active public community WTS/WTB/WTT listings (bounded to 50)
  // Automatically hides expired listings from the active feed and closes them in Firestore when authorized
  const activeUidRef = useRef<string | null>(null);
  activeUidRef.current = activeUid;
  const isAdminRef = useRef<boolean>(false);
  isAdminRef.current = authUser?.role === 'admin';

  useEffect(() => {
    setTradesLoading(true);
    const path = 'tradeListings';
    const q = query(
      collection(db, path),
      where('status', '==', 'active'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const activeList: TradeListing[] = [];
        const nowMs = Date.now();
        for (const d of snap.docs) {
          const parsed = parseTradeListingDoc(d.id, d.data() as Record<string, unknown>);
          if (isActiveListingExpired(parsed)) {
            const canAutoClose =
              isAdminRef.current ||
              (Boolean(activeUidRef.current) && parsed.ownerId === activeUidRef.current);
            if (canAutoClose && !autoClosingExpiredIdsRef.current.has(d.id)) {
              autoClosingExpiredIdsRef.current.add(d.id);
              updateDoc(doc(db, 'tradeListings', d.id), {
                status: 'closed',
                closedAt: serverTimestamp(),
                expiresAt: Timestamp.fromMillis(nowMs + CLOSED_LISTING_RETENTION_MS),
                updatedAt: serverTimestamp(),
              }).catch(() => {
                autoClosingExpiredIdsRef.current.delete(d.id);
              });
            }
          } else {
            activeList.push(parsed);
          }
        }
        activeList.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setCloudTrades(activeList);
        setTradesLoading(false);
      },
      (err) => {
        setTradesLoading(false);
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, []);

  // When an owner or admin signs in, also close any expired active listings they have permission to close
  useEffect(() => {
    if (!authReady || !activeUid) return;
    const checkExpired = async () => {
      try {
        const q =
          authUser?.role === 'admin'
            ? query(collection(db, 'tradeListings'), where('status', '==', 'active'), limit(50))
            : query(
                collection(db, 'tradeListings'),
                where('ownerId', '==', activeUid),
                where('status', '==', 'active'),
                limit(50)
              );
        const snap = await getDocs(q);
        const nowMs = Date.now();
        for (const d of snap.docs) {
          const parsed = parseTradeListingDoc(d.id, d.data() as Record<string, unknown>);
          if (isActiveListingExpired(parsed) && !autoClosingExpiredIdsRef.current.has(d.id)) {
            autoClosingExpiredIdsRef.current.add(d.id);
            updateDoc(doc(db, 'tradeListings', d.id), {
              status: 'closed',
              closedAt: serverTimestamp(),
              expiresAt: Timestamp.fromMillis(nowMs + CLOSED_LISTING_RETENTION_MS),
              updatedAt: serverTimestamp(),
            }).catch(() => {
              autoClosingExpiredIdsRef.current.delete(d.id);
            });
          }
        }
      } catch {
        // Non-fatal background expiry sweep
      }
    };
    checkExpired();
  }, [authReady, activeUid, authUser?.role]);

  // Live subscription to signed-in user's own closed listings (3-month history with automatic Firebase deletion)
  useEffect(() => {
    if (!authReady || !activeUid) {
      setCloudClosedTrades([]);
      return;
    }
    const path = 'tradeListings';
    const q = query(
      collection(db, path),
      where('ownerId', '==', activeUid),
      where('status', '==', 'closed'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const valid: TradeListing[] = [];
        for (const d of snap.docs) {
          const parsed = parseTradeListingDoc(d.id, d.data() as Record<string, unknown>);
          if (isClosedListingExpired(parsed)) {
            // Automatically delete closed listings older than 3 months (90 days) from Firebase
            if (!purgedClosedIdsRef.current.has(d.id)) {
              purgedClosedIdsRef.current.add(d.id);
              deleteDoc(doc(db, 'tradeListings', d.id)).catch(() => {
                purgedClosedIdsRef.current.delete(d.id);
              });
            }
          } else {
            valid.push(parsed);
          }
        }
        valid.sort((a, b) =>
          (b.closedAt || b.createdAt).localeCompare(a.closedAt || a.createdAt)
        );
        setCloudClosedTrades(valid);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [authReady, activeUid]);

  // Firebase Auth listener + atomic user limit registration gate
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      (window.location.search.includes('apiKey=') ||
        window.location.search.includes('authType=') ||
        window.location.hash.includes('access_token='))
    ) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    getRedirectResult(auth).catch((err) => {
      // Quietly ignore storage-partitioned missing-initial-state redirects
      console.warn('Ignored redirect result error:', err);
    });
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      setAuthError(null);

      if (!user) {
        setAuthUser(null);
        setAccountStatus('guest');
        setCloudFolders(null);
        setCloudPortfolio(null);
        setCloudWishlist(null);
        return;
      }

      if (!user.emailVerified || !user.email) {
        setAuthUser(null);
        setAccountStatus('unverified');
        return;
      }

      setAccountStatus('loading');
      const uid = user.uid;
      const isBootstrapAdmin = user.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
      const userRef = doc(db, 'users', uid);
      const accessRef = doc(db, 'config', 'access');
      const adminRef = doc(db, 'admins', uid);
      const defaultFolderRef = doc(db, 'users', uid, 'folders', DEFAULT_FOLDER_ID);
      const soldFolderRef = doc(db, 'users', uid, 'folders', SOLD_FOLDER_ID);

      try {
        const emailKey = await computeHandleKey(user.email);
        const inviteRef = doc(db, 'adminInvites', emailKey);
        const [userSnap, accessSnap, inviteSnap] = await Promise.all([
          getDoc(userRef),
          getDoc(accessRef),
          getDoc(inviteRef).catch(() => null),
        ]);
        const isInvitedAdmin = Boolean(inviteSnap && inviteSnap.exists());

        if (accessSnap.exists()) {
          const ad = accessSnap.data();
          setAccessConfig({
            maxUsers: Number(ad.maxUsers) || DEFAULT_MAX_USERS,
            currentUserCount: Number(ad.currentUserCount) || 0,
            registrationOpen: Boolean(ad.registrationOpen),
          });
        }

        if (userSnap.exists()) {
          const d = userSnap.data();
          // Ensure admin bootstrap doc & accessConfig exist if admin logs in
          if (isBootstrapAdmin && !accessSnap.exists()) {
            const initBatch = writeBatch(db);
            initBatch.set(accessRef, {
              maxUsers: DEFAULT_MAX_USERS,
              currentUserCount: 1,
              registrationOpen: true,
              updatedAt: serverTimestamp(),
            });
            initBatch.set(adminRef, {
              uid,
              email: user.email,
              createdAt: serverTimestamp(),
            });
            await initBatch.commit();
            setAccessConfig({
              maxUsers: DEFAULT_MAX_USERS,
              currentUserCount: 1,
              registrationOpen: true,
            });
          }

          // Refresh lastActiveAt at most once per 24h so active accounts are never flagged as 1-year dormant
          const lastActiveIso = d.lastActiveAt
            ? tsToIso(d.lastActiveAt)
            : d.updatedAt
            ? tsToIso(d.updatedAt)
            : null;
          const lastActiveMs = lastActiveIso ? Date.parse(lastActiveIso) : 0;
          if (!Number.isFinite(lastActiveMs) || Date.now() - lastActiveMs >= LAST_ACTIVE_PING_MS) {
            updateDoc(userRef, {
              lastActiveAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => {
              // Non-fatal activity ping error
            });
          }

          const adminDocSnap = await getDoc(adminRef).catch(() => null);
          let hasAdminRole =
            isBootstrapAdmin ||
            d.role === 'admin' ||
            Boolean(adminDocSnap && adminDocSnap.exists());

          // Auto-promote bootstrap owner admin or claim pre-authorized Admin Invite for existing user
          if (
            (isBootstrapAdmin && (d.role !== 'admin' || !adminDocSnap || !adminDocSnap.exists())) ||
            (isInvitedAdmin && !hasAdminRole)
          ) {
            try {
              const claimBatch = writeBatch(db);
              if (!adminDocSnap || !adminDocSnap.exists()) {
                claimBatch.set(adminRef, {
                  uid,
                  email: user.email,
                  createdAt: serverTimestamp(),
                });
              }
              if (d.role !== 'admin') {
                claimBatch.update(userRef, {
                  role: 'admin',
                  updatedAt: serverTimestamp(),
                });
              }
              const curHandleKey =
                typeof d.handleKey === 'string' && d.handleKey.length === 64
                  ? d.handleKey
                  : await computeHandleKey(String(d.displayName || user.displayName || 'Collector'));
              const hSnap = await getDoc(doc(db, 'handles', curHandleKey)).catch(() => null);
              if (hSnap && hSnap.exists() && hSnap.data().ownerId === uid && hSnap.data().role !== 'admin') {
                claimBatch.update(doc(db, 'handles', curHandleKey), {
                  role: 'admin',
                  updatedAt: serverTimestamp(),
                });
              }
              if (isInvitedAdmin) {
                claimBatch.delete(inviteRef);
              }
              await claimBatch.commit();
              hasAdminRole = true;
            } catch {
              // Non-fatal; will retry on next sign-in if offline
            }
          }

          const resolvedRole: 'admin' | 'user' = hasAdminRole ? 'admin' : 'user';
          const resolvedDisplayName = sanitizeStr(
            String(d.displayName || user.displayName || 'Collector'),
            60,
            'Collector'
          );

          // Backfill /handles/{handleKey} reservation for existing accounts if missing
          try {
            const existingHandleKey = await computeHandleKey(resolvedDisplayName);
            const handleRef = doc(db, 'handles', existingHandleKey);
            const handleSnap = await getDoc(handleRef);
            if (!handleSnap.exists()) {
              const reserveBatch = writeBatch(db);
              reserveBatch.set(handleRef, {
                handleKey: existingHandleKey,
                displayName: resolvedDisplayName,
                ownerId: uid,
                role: resolvedRole,
                updatedAt: serverTimestamp(),
              });
              if (d.handleKey !== existingHandleKey) {
                reserveBatch.update(userRef, {
                  handleKey: existingHandleKey,
                  updatedAt: serverTimestamp(),
                });
              }
              await reserveBatch.commit();
            } else if (
              handleSnap.data().ownerId === uid &&
              handleSnap.data().role !== resolvedRole &&
              resolvedRole === 'admin'
            ) {
              await updateDoc(handleRef, {
                role: resolvedRole,
                updatedAt: serverTimestamp(),
              });
            }
          } catch {
            // Non-fatal background handle reservation backfill
          }

          setAuthUser({
            uid,
            displayName: resolvedDisplayName,
            email: String(d.email || user.email),
            photoUrl: String(d.photoUrl || user.photoURL || ''),
            role: resolvedRole,
          });
          setLocalState((prev) => ({
            ...prev,
            rates: {
              jpRate: clamp(Number(d.jpRate) || 100, 1, 10000),
              usRate: clamp(Number(d.usRate) || 15000, 100, 200000),
              valuationMode:
                d.valuationMode === 'us_first' ||
                d.valuationMode === 'lowest' ||
                d.valuationMode === 'highest'
                  ? d.valuationMode
                  : 'jp_first',
            },
            preferredLang: d.preferredLang === 'en' ? 'en' : 'jp',
            theme: d.theme === 'light' ? 'light' : 'dark',
          }));
          setAccountStatus('active');
          return;
        }

        // Brand-new account: pick an unclaimed unique handle before reserving slot
        const curPrefs = pendingLocalBackupRef.current;
        const rawInviteDisplayName = isInvitedAdmin ? inviteSnap?.data()?.displayName : undefined;
        const inviteName = rawInviteDisplayName ? String(rawInviteDisplayName) : '';
        const baseDisplayName = sanitizeStr(
          inviteName || user.displayName || user.email.split('@')[0],
          52,
          'Collector'
        );
        let displayName = baseDisplayName;
        let handleKey = await computeHandleKey(displayName);
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const hSnap = await getDoc(doc(db, 'handles', handleKey));
          if (!hSnap.exists() || hSnap.data().ownerId === uid) {
            break;
          }
          const suffix =
            attempt < 4 ? `_${attempt + 2}` : `_${uid.slice(0, 4).toLowerCase()}`;
          displayName = sanitizeStr(`${baseDisplayName.slice(0, 52)}${suffix}`, 60, 'Collector');
          handleKey = await computeHandleKey(displayName);
        }
        const handleRef = doc(db, 'handles', handleKey);
        const photoUrl = sanitizeStr(user.photoURL || '', 500);

        if (isBootstrapAdmin || isInvitedAdmin) {
          const batch = writeBatch(db);
          batch.set(adminRef, {
            uid,
            email: user.email,
            createdAt: serverTimestamp(),
          });
          if (!accessSnap.exists()) {
            if (isBootstrapAdmin) {
              batch.set(accessRef, {
                maxUsers: DEFAULT_MAX_USERS,
                currentUserCount: 1,
                registrationOpen: true,
                updatedAt: serverTimestamp(),
              });
            }
          } else {
            const curCount = Number(accessSnap.data().currentUserCount) || 0;
            batch.update(accessRef, {
              currentUserCount: curCount + 1,
              updatedAt: serverTimestamp(),
            });
          }
          batch.set(userRef, {
            uid,
            displayName,
            handleKey,
            email: user.email,
            photoUrl,
            role: 'admin',
            jpRate: curPrefs.rates.jpRate,
            usRate: curPrefs.rates.usRate,
            valuationMode: curPrefs.rates.valuationMode,
            preferredLang: curPrefs.preferredLang,
            theme: curPrefs.theme,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastActiveAt: serverTimestamp(),
          });
          batch.set(handleRef, {
            handleKey,
            displayName,
            ownerId: uid,
            role: 'admin',
            updatedAt: serverTimestamp(),
          });
          batch.set(defaultFolderRef, {
            id: DEFAULT_FOLDER_ID,
            ownerId: uid,
            name: 'Unfoldered',
            isPile: true,
            isDefault: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(soldFolderRef, {
            id: SOLD_FOLDER_ID,
            ownerId: uid,
            name: 'Sold',
            isPile: true,
            isDefault: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (isInvitedAdmin) {
            batch.delete(inviteRef);
          }
          await batch.commit();
          await refreshAccessConfig();
          setAuthUser({
            uid,
            displayName,
            email: user.email,
            photoUrl,
            role: 'admin',
          });
          setAccountStatus('active');
          return;
        }

        // Regular new user: check /config/access and atomically claim slot + unique handle via transaction
        if (!accessSnap.exists()) {
          setAuthUser(null);
          setAccountStatus('needs_admin_init');
          return;
        }

        const cfg = accessSnap.data();
        const maxU = Number(cfg.maxUsers) || DEFAULT_MAX_USERS;
        const curU = Number(cfg.currentUserCount) || 0;
        const isOpen = Boolean(cfg.registrationOpen);

        if (!isOpen) {
          setAuthUser(null);
          setAccountStatus('registration_closed');
          return;
        }
        if (curU >= maxU) {
          setAuthUser(null);
          setAccountStatus('capacity_full');
          return;
        }

        await runTransaction(db, async (tx) => {
          const freshAccess = await tx.get(accessRef);
          if (!freshAccess.exists()) {
            throw new Error('NEEDS_ADMIN_INIT');
          }
          const fData = freshAccess.data();
          if (!fData.registrationOpen) {
            throw new Error('REGISTRATION_CLOSED');
          }
          const latestCount = Number(fData.currentUserCount) || 0;
          const latestMax = Number(fData.maxUsers) || DEFAULT_MAX_USERS;
          if (latestCount >= latestMax) {
            throw new Error('CAPACITY_FULL');
          }

          const freshHandle = await tx.get(handleRef);
          if (freshHandle.exists() && freshHandle.data().ownerId !== uid) {
            throw new Error('Handle was just claimed by another collector. Please try signing in again.');
          }

          tx.update(accessRef, {
            currentUserCount: latestCount + 1,
            updatedAt: serverTimestamp(),
          });
          tx.set(userRef, {
            uid,
            displayName,
            handleKey,
            email: user.email!,
            photoUrl,
            role: 'user',
            jpRate: curPrefs.rates.jpRate,
            usRate: curPrefs.rates.usRate,
            valuationMode: curPrefs.rates.valuationMode,
            preferredLang: curPrefs.preferredLang,
            theme: curPrefs.theme,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastActiveAt: serverTimestamp(),
          });
          tx.set(handleRef, {
            handleKey,
            displayName,
            ownerId: uid,
            role: 'user',
            updatedAt: serverTimestamp(),
          });
          tx.set(defaultFolderRef, {
            id: DEFAULT_FOLDER_ID,
            ownerId: uid,
            name: 'Unfoldered',
            isPile: true,
            isDefault: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(soldFolderRef, {
            id: SOLD_FOLDER_ID,
            ownerId: uid,
            name: 'Sold',
            isPile: true,
            isDefault: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });

        await refreshAccessConfig();
        setAuthUser({
          uid,
          displayName,
          email: user.email,
          photoUrl,
          role: 'user',
        });
        setAccountStatus('active');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === 'CAPACITY_FULL') {
          setAccountStatus('capacity_full');
          return;
        }
        if (msg === 'REGISTRATION_CLOSED') {
          setAccountStatus('registration_closed');
          return;
        }
        if (msg === 'NEEDS_ADMIN_INIT') {
          setAccountStatus('needs_admin_init');
          return;
        }
        setAuthError(msg);
        setAccountStatus('guest');
      }
    });

    return unsub;
  }, [refreshAccessConfig]);

  // Live subscriptions to signed-in user's private cloud collections (folders, portfolio, wishlist)
  useEffect(() => {
    if (!authReady || !activeUid) return;

    const foldersPath = `users/${activeUid}/folders`;
    const portfolioPath = `users/${activeUid}/portfolio`;
    const wishlistPath = `users/${activeUid}/wishlist`;

    const unsubFolders = onSnapshot(
      query(collection(db, foldersPath), where('ownerId', '==', activeUid), limit(100)),
      (snap) => {
        const list: PortfolioFolder[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: activeUid,
            name: String(data.name || 'Untitled Folder'),
            isPile: Boolean(data.isPile),
            isDefault: Boolean(data.isDefault) || isDefaultFolderId(d.id),
            parentId: typeof data.parentId === 'string' && data.parentId ? data.parentId : null,
            sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : undefined,
            cardSortMode: data.cardSortMode,
            excludeFromValuation:
              d.id === STAPLES_FOLDER_ID || d.id === SOLD_FOLDER_ID
                ? true
                : Boolean(data.excludeFromValuation),
            importedFolderIds: Array.isArray(data.importedFolderIds) ? data.importedFolderIds.map(String) : undefined,
            createdAt: tsToIso(data.createdAt),
          };
        });
        const existingDefault = list.find((f) => f.id === DEFAULT_FOLDER_ID);
        const existingSold = list.find((f) => f.id === SOLD_FOLDER_ID);
        const existingStaples = list.find((f) => f.id === STAPLES_FOLDER_ID);

        // Ensure default Unfoldered, Sold & Support Staples folders exist in Firestore once per signed-in session
        if (ensuredDefaultFoldersUidRef.current !== activeUid) {
          ensuredDefaultFoldersUidRef.current = activeUid;
          const batch = writeBatch(db);
          let hasWrites = false;
          if (!existingDefault) {
            batch.set(doc(db, 'users', activeUid, 'folders', DEFAULT_FOLDER_ID), {
              id: DEFAULT_FOLDER_ID,
              ownerId: activeUid,
              name: 'Unfoldered',
              isPile: true,
              isDefault: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            hasWrites = true;
          } else {
            const uidMigKey = `${UNFOLDERED_PILE_MIGRATED_KEY}_${activeUid}`;
            try {
              if (!window.localStorage.getItem(uidMigKey)) {
                window.localStorage.setItem(uidMigKey, '1');
                if (!existingDefault.isPile) {
                  batch.update(doc(db, 'users', activeUid, 'folders', DEFAULT_FOLDER_ID), {
                    isPile: true,
                    updatedAt: serverTimestamp(),
                  });
                  hasWrites = true;
                }
              }
            } catch {
              // Ignore storage errors
            }
          }
          if (!existingSold) {
            batch.set(doc(db, 'users', activeUid, 'folders', SOLD_FOLDER_ID), {
              id: SOLD_FOLDER_ID,
              ownerId: activeUid,
              name: 'Sold',
              isPile: true,
              isDefault: true,
              excludeFromValuation: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            hasWrites = true;
          }
          if (!existingStaples) {
            batch.set(doc(db, 'users', activeUid, 'folders', STAPLES_FOLDER_ID), {
              id: STAPLES_FOLDER_ID,
              ownerId: activeUid,
              name: 'Support Staples',
              isPile: true,
              isDefault: true,
              excludeFromValuation: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            hasWrites = true;
          }
          if (hasWrites) {
            batch.commit().catch(() => {
              ensuredDefaultFoldersUidRef.current = null;
            });
          }
        }

        if (!existingDefault) {
          list.unshift(createDefaultFolder());
        }
        if (!existingStaples) {
          list.push(createStaplesFolder());
        }
        if (!existingSold) {
          list.push(createSoldFolder());
        }
        list.sort((a, b) => {
          if (a.id === DEFAULT_FOLDER_ID) return -1;
          if (b.id === DEFAULT_FOLDER_ID) return 1;
          if (a.id === STAPLES_FOLDER_ID) return -1;
          if (b.id === STAPLES_FOLDER_ID) return 1;
          if (a.id === SOLD_FOLDER_ID) return -1;
          if (b.id === SOLD_FOLDER_ID) return 1;
          const ordA = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
          const ordB = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
          if (ordA !== ordB) return ordA - ordB;
          return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
        });
        setCloudFolders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, foldersPath)
    );

    const unsubPortfolio = onSnapshot(
      query(collection(db, portfolioPath), where('ownerId', '==', activeUid), limit(5000)),
      (snap) => {
        const list: PortfolioItem[] = snap.docs
          .map((d) => {
            const data = d.data();
            const base: PortfolioItem = {
              id: d.id,
              variantId: String(data.variantId || ''),
              edition: (data.edition as CardEdition) || 'JP',
              condition: (data.condition as CardCondition) || 'Raw NM',
              quantity: clamp(Number(data.quantity) || 1, 1, 999),
              buyPriceIdr: Math.max(0, Number(data.buyPriceIdr) || 0),
              folderId: String(data.folderId || DEFAULT_FOLDER_ID),
              binder: String(data.binder || 'Unfoldered'),
              sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : undefined,
              addedAt: tsToIso(data.addedAt),
              notes: String(data.notes || ''),
            };
            const pending = pendingPortfolioWritesRef.current.get(d.id);
            return pending ? { ...base, ...pending.patch } : base;
          })
          .sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.id.localeCompare(b.id));
        setCloudPortfolio(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, portfolioPath)
    );

    const unsubWishlist = onSnapshot(
      query(collection(db, wishlistPath), where('ownerId', '==', activeUid), limit(3000)),
      (snap) => {
        const list: WishlistItem[] = snap.docs
          .map((d) => {
            const data = d.data();
            const legacyFolderId =
              Array.isArray(data.folderIds) && data.folderIds.length > 0
                ? String(data.folderIds[0])
                : DEFAULT_FOLDER_ID;
            const base: WishlistItem = {
              id: d.id,
              variantId: String(data.variantId || ''),
              folderId: String(data.folderId || legacyFolderId || DEFAULT_FOLDER_ID),
              edition: (data.edition as CardEdition) || 'JP',
              quantity: clamp(Number(data.quantity) || 1, 1, 50),
              targetPriceIdr:
                typeof data.targetPriceIdr === 'number' ? data.targetPriceIdr : null,
              sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : undefined,
              addedAt: tsToIso(data.addedAt),
              notes: String(data.notes || ''),
            };
            const pending = pendingWishlistWritesRef.current.get(d.id);
            return pending ? { ...base, ...pending.patch } : base;
          })
          .sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.id.localeCompare(b.id));
        setCloudWishlist(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, wishlistPath)
    );

    return () => {
      unsubFolders();
      unsubPortfolio();
      unsubWishlist();
      for (const entry of pendingPortfolioWritesRef.current.values()) {
        if (entry.timer) clearTimeout(entry.timer);
      }
      pendingPortfolioWritesRef.current.clear();
      for (const entry of pendingWishlistWritesRef.current.values()) {
        if (entry.timer) clearTimeout(entry.timer);
      }
      pendingWishlistWritesRef.current.clear();
    };
  }, [authReady, activeUid]);

  // Active derived collections (Cloud when logged in & active, LocalStorage when guest)
  const folders = isCloudActive ? cloudFolders || createDefaultFolders() : localState.folders;
  const portfolio = isCloudActive ? cloudPortfolio || [] : localState.portfolio;
  const wishlist = isCloudActive ? cloudWishlist || [] : localState.wishlist;

  // Community trade board merges live Firestore active listings with any offline/local active guest drafts
  const tradeListings = useMemo(() => {
    const seen = new Set<string>();
    const merged: TradeListing[] = [];
    // Prefer authoritative Firestore listings first
    for (const item of cloudTrades) {
      if (isActiveListingExpired(item)) continue;
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    for (const item of localState.tradeListings) {
      if (item.status === 'closed' || isActiveListingExpired(item)) continue;
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [cloudTrades, localState.tradeListings]);

  // Auto-close any locally stored active listings once their expiry date passes
  useEffect(() => {
    const expiredLocal = localState.tradeListings.some(
      (item) => item.status !== 'closed' && isActiveListingExpired(item)
    );
    if (!expiredLocal) return;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + CLOSED_LISTING_RETENTION_MS).toISOString();
    setLocalState((prev) => ({
      ...prev,
      tradeListings: prev.tradeListings.map((item) =>
        item.status !== 'closed' && isActiveListingExpired(item)
          ? {
              ...item,
              status: 'closed' as const,
              closedAt: nowIso,
              expiresAt: expiresIso,
            }
          : item
      ),
    }));
  }, [localState.tradeListings]);

  // Owner's Closed Listing History (3-month retention)
  const closedTradeListings = useMemo(() => {
    const seen = new Set<string>();
    const merged: TradeListing[] = [];
    for (const item of localState.tradeListings) {
      if (item.status !== 'closed' || isClosedListingExpired(item)) continue;
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    for (const item of cloudClosedTrades) {
      if (isClosedListingExpired(item)) continue;
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged.sort((a, b) =>
      (b.closedAt || b.createdAt).localeCompare(a.closedAt || a.createdAt)
    );
  }, [cloudClosedTrades, localState.tradeListings]);

  // Detailed breakdown of local browser items available to upload after sign-in
  const localUnsyncedSummary = useMemo(() => {
    const cloudTradeIds = new Set(cloudTrades.map((t) => t.id));
    const customFolders = localState.folders.filter((f) => !isDefaultFolderId(f.id)).length;
    const trades = localState.tradeListings.filter(
      (t) => t.status !== 'closed' && !cloudTradeIds.has(t.id)
    ).length;
    const portfolioCount = localState.portfolio.length;
    const wishlistCount = localState.wishlist.length;
    return {
      portfolio: portfolioCount,
      wishlist: wishlistCount,
      customFolders,
      trades,
      total: portfolioCount + wishlistCount + customFolders + trades,
    };
  }, [
    cloudTrades,
    localState.folders,
    localState.portfolio.length,
    localState.wishlist.length,
    localState.tradeListings,
  ]);

  // Count of local items available to import into cloud after sign-in
  const localUnsyncedCount = useMemo(() => {
    if (!isCloudActive) return 0;
    return localUnsyncedSummary.total;
  }, [isCloudActive, localUnsyncedSummary.total]);

  const shouldPromptLocalSync =
    isCloudActive && localUnsyncedSummary.total > 0 && localSyncDecision === null;

  // Guest Mode backup status & 24-hour reminder evaluation
  const guestSavedCounts = useMemo(() => {
    return {
      folders: Math.max(0, localState.folders.length - 1),
      portfolio: localState.portfolio.length,
      wishlist: localState.wishlist.length,
      posts: localState.tradeListings.length,
      total:
        localState.portfolio.length +
        localState.wishlist.length +
        localState.tradeListings.length +
        Math.max(0, localState.folders.length - 1),
    };
  }, [
    localState.folders.length,
    localState.portfolio.length,
    localState.wishlist.length,
    localState.tradeListings.length,
  ]);

  const shouldShowBackupReminder = useMemo(() => {
    if (isCloudActive || guestSavedCounts.total === 0) return false;
    const snoozeTs = backupSnoozedAt ? Date.parse(backupSnoozedAt) : NaN;
    if (Number.isFinite(snoozeTs) && reminderClock - snoozeTs < BACKUP_REMINDER_INTERVAL_MS) {
      return false;
    }
    const lastTs = lastBackupAt ? Date.parse(lastBackupAt) : NaN;
    if (!Number.isFinite(lastTs)) return true;
    return reminderClock - lastTs >= BACKUP_REMINDER_INTERVAL_MS;
  }, [isCloudActive, guestSavedCounts.total, backupSnoozedAt, lastBackupAt, reminderClock]);

  const snoozeBackupReminder = useCallback(() => {
    const iso = new Date().toISOString();
    setBackupSnoozedAt(iso);
    try {
      window.localStorage.setItem(BACKUP_SNOOZE_KEY, iso);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const exportBackupJson = useCallback(() => {
    const ownTradePosts = isCloudActive
      ? cloudTrades.filter((t) => authUser && t.ownerId === authUser.uid)
      : [
          ...cloudTrades.filter((t) => t.ownerId === guestOwnerId),
          ...localState.tradeListings.filter(
            (lt) => !cloudTrades.some((ct) => ct.id === lt.id)
          ),
        ];

    const payload = {
      app: 'Holick',
      format: isCloudActive ? 'holick-cloud-backup-v1' : 'holick-portable-account-v1',
      version: 2,
      exportedAt: new Date().toISOString(),
      mode: isCloudActive ? 'cloud' : 'local_account',
      ...(!isCloudActive
        ? {
            accountId: guestOwnerId,
            secretKey: getOrCreateGuestAccountSecret(),
            accountCreatedAt: localAccountMeta.createdAt || new Date().toISOString(),
          }
        : {}),
      collectorHandle: authUser?.displayName || localState.collectorHandle || '',
      rates: localState.rates,
      preferredLang: localState.preferredLang,
      theme: localState.theme,
      folders,
      portfolio,
      wishlist,
      tradeListings: ownTradePosts,
      customVariants,
      guestListingKeys: readGuestListingKeys(),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slugHandle = (authUser?.displayName || localState.collectorHandle || 'collector')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
    a.download = isCloudActive
      ? `holick-backup-${new Date().toISOString().slice(0, 10)}.json`
      : `holick-account-${slugHandle || 'local'}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);

    const nowIso = new Date().toISOString();
    setLastBackupAt(nowIso);
    setBackupSnoozedAt(null);
    try {
      window.localStorage.setItem(LAST_BACKUP_KEY, nowIso);
      window.localStorage.removeItem(BACKUP_SNOOZE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, [
    isCloudActive,
    cloudTrades,
    authUser,
    guestOwnerId,
    localAccountMeta.createdAt,
    localState,
    folders,
    portfolio,
    wishlist,
    customVariants,
  ]);

  const importBackupJson = useCallback(
    (rawText: string): { ok: boolean; summary?: string; error?: string; restoredAccountId?: string } => {
      try {
        const parsed = JSON.parse(rawText) as Partial<PersistedState> & {
          app?: string;
          format?: string;
          version?: number;
          accountId?: unknown;
          secretKey?: unknown;
          accountCreatedAt?: unknown;
          customVariants?: unknown;
        };
        if (!parsed || typeof parsed !== 'object') {
          return { ok: false, error: 'Invalid account / backup file format.' };
        }

        // Restore portable local account identity if valid accountId + secretKey are present
        let restoredAccountId: string | undefined;
        const rawAccountId = typeof parsed.accountId === 'string' ? parsed.accountId.trim() : '';
        const rawSecretKey = typeof parsed.secretKey === 'string' ? parsed.secretKey.trim() : '';
        if (
          /^guest_[a-zA-Z0-9_-]{12,58}$/.test(rawAccountId) &&
          rawSecretKey.length >= 16 &&
          rawSecretKey.length <= 64
        ) {
          restoredAccountId = rawAccountId;
          try {
            window.localStorage.setItem(GUEST_OWNER_ID_KEY, rawAccountId);
            window.localStorage.setItem(GUEST_ACCOUNT_SECRET_KEY, rawSecretKey);
          } catch {
            // Ignore storage errors
          }
          const meta: LocalAccountMeta = {
            created: true,
            accountId: rawAccountId,
            createdAt:
              typeof parsed.accountCreatedAt === 'string' && parsed.accountCreatedAt.length > 0
                ? parsed.accountCreatedAt
                : new Date().toISOString(),
          };
          saveLocalAccountMeta(meta);
          setGuestOwnerId(rawAccountId);
          setLocalAccountMeta(meta);
          lastGuestSyncHashRef.current = '';
        }

        const migrated = ensureFoldersAndMigrate({
          folders: Array.isArray(parsed.folders) ? parsed.folders : [],
          portfolio: Array.isArray(parsed.portfolio) ? parsed.portfolio : [],
          wishlist: Array.isArray(parsed.wishlist) ? parsed.wishlist : [],
        });

        const restoredOwnerId = restoredAccountId || 'local_guest';
        const restoredTrades: TradeListing[] = Array.isArray(parsed.tradeListings)
          ? parsed.tradeListings
              .filter((t) => t && typeof t === 'object' && Array.isArray(t.items) && t.items.length > 0)
              .slice(0, 50)
              .map((t, idx): TradeListing => ({
                id: toSafeDocId(String(t.id || `trade_restored_${Date.now()}_${idx}`)),
                ownerId:
                  restoredAccountId && t.ownerId === restoredAccountId
                    ? restoredAccountId
                    : restoredOwnerId,
                ownerRole: 'guest',
                hasGuestKey: Boolean(restoredAccountId),
                type: sanitizeTradeType(t.type),
                title: sanitizeStr(String(t.title || ''), 120, 'Restored Trade Post'),
                ownerName: sanitizeStr(String(t.ownerName || ''), 60, 'Guest Collector'),
                city: sanitizeStr(String(t.city || ''), 60, 'Indonesia'),
                paymentMethods: sanitizePaymentMethods(t.paymentMethods),
                codMeetupLocation: sanitizeStr(String(t.codMeetupLocation || ''), 120),
                codPaymentOption: sanitizeStr(String(t.codPaymentOption || ''), 120),
                deliveryService: sanitizeStr(String(t.deliveryService || ''), 120),
                deliveryPaymentOption: sanitizeStr(String(t.deliveryPaymentOption || ''), 120),
                contactMethod: sanitizeContactMethod(t.contactMethod),
                contactValue: sanitizeStr(String(t.contactValue || ''), 120),
                edition: sanitizeEdition(t.edition),
                condition: sanitizeCondition(t.condition),
                priceRatePercent: clamp(
                  Math.round(
                    typeof t.priceRatePercent === 'number' && Number.isFinite(t.priceRatePercent)
                      ? t.priceRatePercent
                      : 100
                  ),
                  0,
                  1000
                ),
                lockedJpRate:
                  typeof t.lockedJpRate === 'number' && Number.isFinite(t.lockedJpRate)
                    ? t.lockedJpRate
                    : null,
                lockedUsRate:
                  typeof t.lockedUsRate === 'number' && Number.isFinite(t.lockedUsRate)
                    ? t.lockedUsRate
                    : null,
                items: t.items
                  .slice(0, 30)
                  .map((it) => ({
                    variantId: sanitizeStr(String(it.variantId || ''), 80),
                    quantity: clamp(Math.round(Number(it.quantity) || 1), 1, 99),
                    ...(typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
                      ? { customUnitIdr: Math.max(0, Math.round(it.customUnitIdr)) }
                      : {}),
                  }))
                  .filter((it) => it.variantId.length > 0),
                wantItems: Array.isArray(t.wantItems)
                  ? t.wantItems
                      .slice(0, 30)
                      .map((it) => ({
                        variantId: sanitizeStr(String(it.variantId || ''), 80),
                        quantity: clamp(Math.round(Number(it.quantity) || 1), 1, 99),
                        ...(typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
                          ? { customUnitIdr: Math.max(0, Math.round(it.customUnitIdr)) }
                          : {}),
                      }))
                      .filter((it) => it.variantId.length > 0)
                  : [],
                notes: sanitizeStr(String(t.notes || ''), 500),
                status: t.status === 'closed' ? 'closed' : 'active',
                listingExpiresAt: typeof t.listingExpiresAt === 'string' ? t.listingExpiresAt : null,
                closedAt: typeof t.closedAt === 'string' ? t.closedAt : null,
                expiresAt: typeof t.expiresAt === 'string' ? t.expiresAt : null,
                createdAt:
                  typeof t.createdAt === 'string' && t.createdAt.length > 0
                    ? t.createdAt
                    : new Date().toISOString(),
              }))
              .filter((t) => t.items.length > 0 && !(t.status === 'closed' && isClosedListingExpired(t)))
          : [];

        const restoredRates: ExchangeRates = {
          jpRate: clamp(Number(parsed.rates?.jpRate) || DEFAULT_PERSISTED.rates.jpRate, 1, 10000),
          usRate: clamp(Number(parsed.rates?.usRate) || DEFAULT_PERSISTED.rates.usRate, 100, 200000),
          valuationMode:
            parsed.rates?.valuationMode === 'us_first' ||
            parsed.rates?.valuationMode === 'lowest' ||
            parsed.rates?.valuationMode === 'highest'
              ? parsed.rates.valuationMode
              : 'jp_first',
        };

        const nextLocal: PersistedState = {
          rates: restoredRates,
          preferredLang: parsed.preferredLang === 'en' ? 'en' : 'jp',
          theme: parsed.theme === 'light' ? 'light' : 'dark',
          collectorHandle:
            typeof parsed.collectorHandle === 'string'
              ? parsed.collectorHandle.trim().slice(0, 60)
              : localState.collectorHandle,
          folders: migrated.folders,
          portfolio: migrated.portfolio,
          wishlist: migrated.wishlist,
          tradeListings: restoredTrades,
        };

        setLocalState(nextLocal);
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextLocal));
          const maybeKeys = (parsed as { guestListingKeys?: Record<string, unknown> }).guestListingKeys;
          if (maybeKeys && typeof maybeKeys === 'object') {
            const existingKeys = readGuestListingKeys();
            for (const [k, v] of Object.entries(maybeKeys)) {
              if (typeof v === 'string' && v.length >= 16 && v.length <= 64) {
                existingKeys[k] = v;
              }
            }
            window.localStorage.setItem(GUEST_LISTING_KEYS_KEY, JSON.stringify(existingKeys));
          }
          const nowIso = new Date().toISOString();
          window.localStorage.setItem(LAST_BACKUP_KEY, nowIso);
          setLastBackupAt(nowIso);
        } catch {
          // Ignore storage errors
        }

        let restoredCustomCount = 0;
        if (Array.isArray(parsed.customVariants) && parsed.customVariants.length > 0) {
          const parsedCustom = parseExternalCardData(JSON.stringify(parsed.customVariants));
          if (parsedCustom.variants.length > 0) {
            restoredCustomCount = parsedCustom.variants.length;
            setCustomVariants((prev) => {
              const map = new Map<string, CardVariant>();
              for (const v of prev) map.set(v.id, v);
              for (const v of parsedCustom.variants) {
                map.set(v.id, { ...v, isCustomImport: true });
              }
              return Array.from(map.values()).slice(0, MAX_CUSTOM_CARDS);
            });
          }
        }

        const identityNote = restoredAccountId
          ? ` Account ID restored (${restoredAccountId.slice(0, 12)}…) — you can edit & manage your Trade Board listings.`
          : '';
        const summary = `Restored ${migrated.folders.length} folders, ${migrated.portfolio.length} portfolio entries, ${migrated.wishlist.length} wishlist entries, and ${restoredTrades.length} posts${
          restoredCustomCount > 0 ? `, plus ${restoredCustomCount} custom cards` : ''
        }.${identityNote}`;
        return { ok: true, summary, restoredAccountId };
      } catch {
        return { ok: false, error: 'Could not read file. Please select a valid Holick account or backup JSON file.' };
      }
    },
    [localState.collectorHandle]
  );

  // Create a new Portable Local Account without Google Sign-In
  const createLocalAccount = useCallback(
    async (
      rawHandle: string,
      options?: { startFresh?: boolean }
    ): Promise<{ ok: boolean; accountId?: string; error?: string }> => {
      if (isCloudActive && authUser) {
        return {
          ok: false,
          error: 'Sign out of Google first before creating a Local Account.',
        };
      }
      const trimmed = rawHandle.trim().slice(0, 60);
      if (!trimmed) {
        return { ok: false, error: 'Please enter a collector handle for your local account.' };
      }
      try {
        const handleKey = await computeHandleKey(trimmed);
        const hSnap = await getDoc(doc(db, 'handles', handleKey)).catch(() => null);
        if (hSnap && hSnap.exists()) {
          const roleLabel = hSnap.data().role === 'admin' ? 'an Admin' : 'a signed-in Collector';
          return {
            ok: false,
            error: `Handle "${trimmed}" is reserved by ${roleLabel}. Please choose another handle.`,
          };
        }
      } catch {
        // Offline — allow local creation
      }

      const newAccountId = `guest_${randomAlnum(20)}`;
      const newSecret = randomAlnum(32);
      const createdAt = new Date().toISOString();
      const meta: LocalAccountMeta = {
        created: true,
        accountId: newAccountId,
        createdAt,
      };

      try {
        window.localStorage.setItem(GUEST_OWNER_ID_KEY, newAccountId);
        window.localStorage.setItem(GUEST_ACCOUNT_SECRET_KEY, newSecret);
      } catch {
        // Ignore storage errors
      }
      saveLocalAccountMeta(meta);
      setGuestOwnerId(newAccountId);
      setLocalAccountMeta(meta);
      lastGuestSyncHashRef.current = '';

      const nextState: PersistedState = options?.startFresh
        ? {
            ...DEFAULT_PERSISTED,
            rates: localState.rates,
            preferredLang: localState.preferredLang,
            theme: localState.theme,
            collectorHandle: trimmed,
            folders: createDefaultFolders(),
            portfolio: [],
            wishlist: [],
            tradeListings: [],
          }
        : {
            ...localState,
            collectorHandle: trimmed,
          };

      setLocalState(nextState);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
      } catch {
        // Ignore storage errors
      }

      return { ok: true, accountId: newAccountId };
    },
    [isCloudActive, authUser, localState]
  );

  // Permanently delete the current user's own account (both local storage AND Firebase database — NOT recoverable)
  const deleteMyAccountPermanently = useCallback(async (): Promise<{
    ok: boolean;
    warning?: string;
    error?: string;
  }> => {
    setDeletingOwnAccount(true);
    try {
      let authWarning: string | undefined;

      if (isCloudActive && authUser && firebaseUser) {
        if (authUser.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
          return {
            ok: false,
            error: 'The primary owner admin account cannot be self-deleted.',
          };
        }

        const uid = authUser.uid;
        // 1. Delete all trade listings owned by this user (active + closed)
        const userTradesSnap = await getDocs(
          query(collection(db, 'tradeListings'), where('ownerId', '==', uid), limit(500))
        );
        for (let i = 0; i < userTradesSnap.docs.length; i += 350) {
          const chunk = userTradesSnap.docs.slice(i, i + 350);
          const batch = writeBatch(db);
          for (const d of chunk) batch.delete(d.ref);
          await batch.commit();
        }

        // 2. Fetch user's subcollections + profile/handle/admin/access docs
        const [portfolioSnap, wishlistSnap, foldersSnap, userSnap, adminSnap, accessSnap] =
          await Promise.all([
            getDocs(query(collection(db, `users/${uid}/portfolio`), limit(500))),
            getDocs(query(collection(db, `users/${uid}/wishlist`), limit(500))),
            getDocs(query(collection(db, `users/${uid}/folders`), limit(200))),
            getDoc(doc(db, 'users', uid)),
            getDoc(doc(db, 'admins', uid)).catch(() => null),
            getDoc(doc(db, 'config', 'access')).catch(() => null),
          ]);

        // 3. Delete portfolio, wishlist, and non-default folders first
        const preDeleteRefs = [
          ...portfolioSnap.docs.map((d) => d.ref),
          ...wishlistSnap.docs.map((d) => d.ref),
          ...foldersSnap.docs.filter((d) => d.data().isDefault !== true).map((d) => d.ref),
        ];
        for (let i = 0; i < preDeleteRefs.length; i += 350) {
          const chunk = preDeleteRefs.slice(i, i + 350);
          const batch = writeBatch(db);
          for (const ref of chunk) batch.delete(ref);
          await batch.commit();
        }

        // 4. Final atomic batch: delete default folders, /users/{uid}, /handles/{key}, /admins/{uid}, and decrement /config/access
        const finalBatch = writeBatch(db);
        const defaultFolderDocs = foldersSnap.docs.filter((d) => d.data().isDefault === true);
        for (const fd of defaultFolderDocs) {
          finalBatch.delete(fd.ref);
        }

        const profileData = userSnap.exists() ? userSnap.data() : null;
        const handleKey =
          profileData && typeof profileData.handleKey === 'string' && profileData.handleKey.length === 64
            ? profileData.handleKey
            : await computeHandleKey(authUser.displayName);
        if (handleKey) {
          const handleRef = doc(db, 'handles', handleKey);
          const handleSnap = await getDoc(handleRef).catch(() => null);
          if (handleSnap && handleSnap.exists() && handleSnap.data().ownerId === uid) {
            finalBatch.delete(handleRef);
          }
        }

        if (adminSnap && adminSnap.exists()) {
          finalBatch.delete(doc(db, 'admins', uid));
        }

        if (userSnap.exists()) {
          finalBatch.delete(doc(db, 'users', uid));
          if (accessSnap && accessSnap.exists()) {
            const curCount = Number(accessSnap.data().currentUserCount) || 0;
            if (curCount >= 1) {
              finalBatch.update(doc(db, 'config', 'access'), {
                currentUserCount: curCount - 1,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
        await finalBatch.commit();

        // 5. Delete Firebase Authentication account (graceful sign-out fallback if recent login required)
        try {
          await deleteUser(firebaseUser);
        } catch (authErr) {
          const code =
            authErr && typeof authErr === 'object' && 'code' in authErr
              ? String((authErr as { code?: unknown }).code)
              : '';
          if (code === 'auth/requires-recent-login') {
            authWarning =
              'All your database and local data were permanently erased and you were signed out. To remove your Google login record completely, sign in again if needed.';
          }
          await signOut(auth).catch(() => {});
        }
      } else {
        // Portable Local / Guest account permanent delete from Firestore (no archive)
        const currentGuestId = guestOwnerId;
        const secret = getOrCreateGuestAccountSecret();
        const proofRef = doc(db, 'guestAuthProofs', currentGuestId);

        // 1. Delete all published active listings owned by this guest account that carry a guestKeyHash
        const ownedCloudIds = Array.from(
          new Set([
            ...cloudTrades
              .filter((t) => t.ownerId === currentGuestId && t.hasGuestKey)
              .map((t) => t.id),
            ...localState.tradeListings
              .filter((t) => t.ownerId === currentGuestId && t.hasGuestKey)
              .map((t) => t.id),
          ])
        );

        for (let i = 0; i < ownedCloudIds.length; i += 300) {
          const chunk = ownedCloudIds.slice(i, i + 300);
          try {
            const batch = writeBatch(db);
            batch.set(proofRef, {
              guestId: currentGuestId,
              proof: secret,
              issuedAt: serverTimestamp(),
            });
            for (const listingId of chunk) {
              batch.delete(doc(db, 'tradeListings', listingId));
            }
            await batch.commit();
          } catch {
            // Fall back to deleting one by one so a single already-removed listing never blocks the rest
            for (const listingId of chunk) {
              try {
                const singleBatch = writeBatch(db);
                singleBatch.set(proofRef, {
                  guestId: currentGuestId,
                  proof: secret,
                  issuedAt: serverTimestamp(),
                });
                singleBatch.delete(doc(db, 'tradeListings', listingId));
                await singleBatch.commit();
              } catch {
                // Ignore already deleted or un-keyed legacy listings
              }
            }
          }
        }

        // 2. Delete /guestAccounts/{guestId} snapshot from Firestore
        try {
          const acctBatch = writeBatch(db);
          acctBatch.set(proofRef, {
            guestId: currentGuestId,
            proof: secret,
            issuedAt: serverTimestamp(),
          });
          acctBatch.delete(doc(db, 'guestAccounts', currentGuestId));
          await acctBatch.commit();
        } catch {
          // Non-fatal if this guest account was never synced to /guestAccounts
        }

        // 3. Overwrite write-only proof doc with a revoked placeholder so old secret is overwritten
        try {
          await setDoc(proofRef, {
            guestId: currentGuestId,
            proof: 'revoked_account_deleted_0000',
            issuedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal
        }
      }

      // 6. Wipe ALL local browser storage for this app and reset to a fresh empty state
      const oldGuestId = guestOwnerId;
      try {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.removeItem(CUSTOM_CARDS_KEY);
        window.localStorage.removeItem(LAST_BACKUP_KEY);
        window.localStorage.removeItem(BACKUP_SNOOZE_KEY);
        window.localStorage.removeItem(GUEST_OWNER_ID_KEY);
        window.localStorage.removeItem(GUEST_ACCOUNT_SECRET_KEY);
        window.localStorage.removeItem(LOCAL_ACCOUNT_META_KEY);
        window.localStorage.removeItem(GUEST_LISTING_KEYS_KEY);
        window.localStorage.removeItem(INTERESTED_LISTINGS_KEY);
        window.localStorage.removeItem(`${GUEST_CLOUD_CREATED_KEY}:${oldGuestId}`);
        if (authUser?.uid) {
          window.localStorage.removeItem(`${LOCAL_SYNC_DECISION_PREFIX}${authUser.uid}`);
        }
      } catch {
        // Ignore storage errors
      }

      const freshGuestId = getOrCreateGuestOwnerId();
      getOrCreateGuestAccountSecret();
      setGuestOwnerId(freshGuestId);
      setLocalAccountMeta({ created: false, accountId: freshGuestId, createdAt: null });
      setLocalState({
        ...DEFAULT_PERSISTED,
        folders: createDefaultFolders(),
      });
      setCustomVariants([]);
      setInterestedListingIds([]);
      setLastBackupAt(null);
      setBackupSnoozedAt(null);
      setCloudFolders(null);
      setCloudPortfolio(null);
      setCloudWishlist(null);
      setCloudClosedTrades([]);
      lastGuestSyncHashRef.current = '';
      await refreshAccessConfig().catch(() => {});

      return { ok: true, warning: authWarning };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to permanently delete account.';
      return { ok: false, error: msg };
    } finally {
      setDeletingOwnAccount(false);
    }
  }, [
    isCloudActive,
    authUser,
    firebaseUser,
    guestOwnerId,
    cloudTrades,
    localState.tradeListings,
    refreshAccessConfig,
  ]);

  // Helper to debounce-save preferences to /users/{uid}
  const syncProfilePrefsToCloud = useCallback(
    (nextRates: ExchangeRates, nextLang: 'jp' | 'en', nextTheme: 'dark' | 'light') => {
      if (!activeUid) return;
      if (prefsDebounceRef.current) {
        clearTimeout(prefsDebounceRef.current);
      }
      prefsDebounceRef.current = setTimeout(async () => {
        const path = `users/${activeUid}`;
        try {
          await updateDoc(doc(db, 'users', activeUid), {
            jpRate: clamp(nextRates.jpRate, 1, 10000),
            usRate: clamp(nextRates.usRate, 100, 200000),
            valuationMode: nextRates.valuationMode,
            preferredLang: nextLang,
            theme: nextTheme,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }, 1200);
    },
    [activeUid]
  );

  // Auth Actions
  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const isNative =
        typeof window !== 'undefined' &&
        (Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
          window.location.protocol === 'capacitor:' ||
          window.location.protocol === 'ionic:' ||
          (window.location.hostname === 'localhost' && Boolean(window.navigator?.userAgent?.includes('wv'))));

      if (isNative) {
        try {
          const { GoogleAuth } = await import('@codetrix-studio/capacitor-google-auth');
          GoogleAuth.initialize({
            ...(FIREBASE_OAUTH_CLIENT_ID ? { clientId: FIREBASE_OAUTH_CLIENT_ID } : {}),
            scopes: ['profile', 'email'],
            grantOfflineAccess: true,
          });
          const googleUser = await GoogleAuth.signIn();
          const idToken = googleUser?.authentication?.idToken;
          if (idToken) {
            const credential = GoogleAuthProvider.credential(idToken);
            await signInWithCredential(auth, credential);
            return;
          }
        } catch (nativeErr: any) {
          const errMsg = nativeErr instanceof Error ? nativeErr.message : String(nativeErr || '');
          if (
            errMsg.includes('12501') ||
            errMsg.toLowerCase().includes('cancel') ||
            errMsg.toLowerCase().includes('closed')
          ) {
            return;
          }
          if (errMsg.includes('10') || errMsg.toLowerCase().includes('developer error')) {
            setAuthError(
              'Android Google Sign-In requires your app SHA-256 fingerprint in Firebase Console: go to Project Settings → Your Apps → Android (com.holick.app) and paste your SHA-256 fingerprint.'
            );
            return;
          }
          console.warn('Native GoogleAuth fallback to web popup:', nativeErr);
        }
      }

      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const rawMsg = err instanceof Error ? err.message : 'Google Sign-In cancelled.';
      if (code === 'auth/popup-closed-by-user' || rawMsg.includes('popup-closed-by-user')) {
        // User intentionally closed popup; keep UI quiet
      } else if (
        code === 'auth/unauthorized-domain' ||
        rawMsg.includes('unauthorized-domain')
      ) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Google Sign-In is not authorized for "${host}" on Firebase project "${FIREBASE_PROJECT_ID}". To fix this in your Android APK or localhost, go to https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings and add "localhost", "127.0.0.1", and "${host}" under Authorized domains.`
        );
      } else if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        rawMsg.includes('popup-blocked') ||
        rawMsg.includes('operation-not-supported')
      ) {
        setAuthError(
          'Google Sign-In popup was blocked by your browser. Please allow popups for this site and try again.'
        );
      } else {
        setAuthError(rawMsg);
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  // Admin: update /config/access capacity controls
  const updateAccessConfig = useCallback(
    async (patch: Partial<Pick<AccessConfig, 'maxUsers' | 'registrationOpen'>>) => {
      if (!authUser || authUser.role !== 'admin') return;
      const path = 'config/access';
      const nextMax =
        patch.maxUsers !== undefined
          ? clamp(Math.round(patch.maxUsers), 1, 10000)
          : accessConfig?.maxUsers ?? DEFAULT_MAX_USERS;
      const nextOpen =
        patch.registrationOpen !== undefined
          ? patch.registrationOpen
          : accessConfig?.registrationOpen ?? true;
      try {
        await updateDoc(doc(db, 'config', 'access'), {
          maxUsers: nextMax,
          registrationOpen: nextOpen,
          updatedAt: serverTimestamp(),
        });
        setAccessConfig((prev) => ({
          ...prev,
          maxUsers: nextMax,
          currentUserCount: prev?.currentUserCount ?? 1,
          registrationOpen: nextOpen,
        }));
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [authUser, accessConfig]
  );

  // One-click migrate guest localStorage folders/portfolio/wishlist into signed-in Cloud account
  const importLocalDataToCloud = useCallback(async () => {
    if (!activeUid) return;
    setImportingLocal(true);
    try {
      const localFolders = localState.folders;
      const localPort = localState.portfolio;
      const localWish = localState.wishlist;

      // Read authoritative existing cloud docs so we update existing docs (preserving createdAt/addedAt)
      // and only use batch.set() for brand-new document IDs.
      const [existingFoldersSnap, existingPortfolioSnap, existingWishlistSnap] =
        await Promise.all([
          getDocs(
            query(
              collection(db, 'users', activeUid, 'folders'),
              where('ownerId', '==', activeUid),
              limit(200)
            )
          ),
          getDocs(
            query(
              collection(db, 'users', activeUid, 'portfolio'),
              where('ownerId', '==', activeUid),
              limit(500)
            )
          ),
          getDocs(
            query(
              collection(db, 'users', activeUid, 'wishlist'),
              where('ownerId', '==', activeUid),
              limit(400)
            )
          ),
        ]);

      const existingFolderMap = new Map<
        string,
        { name: string; isPile: boolean; isDefault: boolean }
      >();
      for (const d of existingFoldersSnap.docs) {
        const data = d.data();
        existingFolderMap.set(d.id, {
          name: String(data.name || 'Folder'),
          isPile: Boolean(data.isPile),
          isDefault: Boolean(data.isDefault) || isDefaultFolderId(d.id),
        });
      }

      const validFolderIds = new Set<string>(existingFolderMap.keys());
      const folderNamesById = new Map<string, string>();
      for (const [id, info] of existingFolderMap.entries()) {
        folderNamesById.set(id, info.name);
      }

      // 1. Commit folders first so every target folderId is guaranteed to exist before portfolio/wishlist writes
      const folderBatch = writeBatch(db);
      let folderWriteCount = 0;
      const seenLocalFolderIds = new Set<string>();

      // Ensure default Unfoldered, Support Staples, and Sold folders exist in Firestore
      const defaultDefs: Array<{ id: string; name: string; defaultPile: boolean }> = [
        { id: DEFAULT_FOLDER_ID, name: 'Unfoldered', defaultPile: true },
        { id: STAPLES_FOLDER_ID, name: 'Support Staples', defaultPile: true },
        { id: SOLD_FOLDER_ID, name: 'Sold', defaultPile: true },
      ];
      for (const def of defaultDefs) {
        const localDef = localFolders.find((f) => toSafeDocId(f.id) === def.id);
        const existingDef = existingFolderMap.get(def.id);
        const desiredPile = localDef ? Boolean(localDef.isPile) : def.defaultPile;
        if (!existingDef) {
          folderBatch.set(doc(db, 'users', activeUid, 'folders', def.id), {
            id: def.id,
            ownerId: activeUid,
            name: def.name,
            isPile: desiredPile,
            isDefault: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          folderWriteCount += 1;
          validFolderIds.add(def.id);
          folderNamesById.set(def.id, def.name);
        } else if (localDef && desiredPile !== existingDef.isPile) {
          folderBatch.update(doc(db, 'users', activeUid, 'folders', def.id), {
            isPile: desiredPile,
            updatedAt: serverTimestamp(),
          });
          folderWriteCount += 1;
        }
        seenLocalFolderIds.add(def.id);
      }

      for (const f of localFolders) {
        const fid = toSafeDocId(f.id);
        if (seenLocalFolderIds.has(fid)) continue;
        seenLocalFolderIds.add(fid);

        const cleanName = sanitizeStr(f.name, 60, 'Folder');
        const cleanPile = Boolean(f.isPile);
        const existingF = existingFolderMap.get(fid);
        const ref = doc(db, 'users', activeUid, 'folders', fid);

        if (existingF) {
          if (existingF.isDefault) {
            if (cleanPile !== existingF.isPile) {
              folderBatch.update(ref, {
                isPile: cleanPile,
                updatedAt: serverTimestamp(),
              });
              folderWriteCount += 1;
            }
          } else if (existingF.name !== cleanName || existingF.isPile !== cleanPile) {
            folderBatch.update(ref, {
              name: cleanName,
              isPile: cleanPile,
              updatedAt: serverTimestamp(),
            });
            folderWriteCount += 1;
          }
        } else {
          folderBatch.set(ref, {
            id: fid,
            ownerId: activeUid,
            name: cleanName,
            isPile: cleanPile,
            isDefault: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          folderWriteCount += 1;
        }
        validFolderIds.add(fid);
        folderNamesById.set(fid, cleanName);
      }

      if (folderWriteCount > 0) {
        await folderBatch.commit();
      }

      // 2. Build existing portfolio & wishlist lookup maps to safely update vs create
      const existingPortfolioIds = new Set<string>();
      const existingPortfolioByKey = new Map<string, { id: string; quantity: number }>();
      for (const d of existingPortfolioSnap.docs) {
        existingPortfolioIds.add(d.id);
        const data = d.data();
        const key = `${String(data.variantId || '')}|${sanitizeEdition(data.edition)}|${String(data.folderId || DEFAULT_FOLDER_ID)}`;
        existingPortfolioByKey.set(key, {
          id: d.id,
          quantity: clamp(Math.round(Number(data.quantity) || 1), 1, 999),
        });
      }

      const existingWishlistById = new Map<string, { id: string; quantity: number }>();
      const existingWishlistByKey = new Map<string, { id: string; quantity: number }>();
      for (const d of existingWishlistSnap.docs) {
        const data = d.data();
        const entry = {
          id: d.id,
          quantity: clamp(Math.round(Number(data.quantity) || 1), 1, 50),
        };
        existingWishlistById.set(d.id, entry);
        const key = `${String(data.folderId || DEFAULT_FOLDER_ID)}|${String(data.variantId || '')}|${sanitizeEdition(data.edition)}`;
        existingWishlistByKey.set(key, entry);
      }

      const itemBatch = writeBatch(db);
      let itemWriteCount = 0;

      // Aggregate local portfolio entries by (variantId, edition, folderId)
      const aggregatedPortfolio = new Map<
        string,
        {
          rawId: string;
          variantId: string;
          edition: CardEdition;
          condition?: CardCondition;
          quantity: number;
          buyPriceIdr: number;
          folderId: string;
          binder: string;
          notes: string;
        }
      >();

      for (const item of localPort.slice(0, 200)) {
        const variantId = sanitizeStr(item.variantId, 80);
        if (!variantId) continue;
        const edition = sanitizeEdition(item.edition);
        const condition = item.condition ? sanitizeCondition(item.condition) : undefined;
        const rawFid = toSafeDocId(item.folderId || DEFAULT_FOLDER_ID);
        const fid = validFolderIds.has(rawFid) ? rawFid : DEFAULT_FOLDER_ID;
        const qty = clamp(Math.round(Number(item.quantity) || 1), 1, 999);
        const buyPrice = clamp(Math.round(Number(item.buyPriceIdr) || 0), 0, 10000000000);
        const binder = sanitizeStr(
          item.binder || folderNamesById.get(fid) || 'Unfoldered',
          60,
          'Unfoldered'
        );
        const notes = sanitizeStr(item.notes || '', 300);
        const key = `${variantId}|${edition}|${fid}`;
        const prev = aggregatedPortfolio.get(key);
        if (prev) {
          prev.quantity = clamp(prev.quantity + qty, 1, 999);
        } else {
          aggregatedPortfolio.set(key, {
            rawId: toSafeDocId(item.id || `item_${Date.now()}`),
            variantId,
            edition,
            condition,
            quantity: qty,
            buyPriceIdr: buyPrice,
            folderId: fid,
            binder,
            notes,
          });
        }
      }

      let portIdx = 0;
      for (const [key, entry] of aggregatedPortfolio.entries()) {
        portIdx += 1;
        const existingP = existingPortfolioByKey.get(key);
        if (existingP) {
          itemBatch.update(doc(db, 'users', activeUid, 'portfolio', existingP.id), {
            quantity: clamp(existingP.quantity + entry.quantity, 1, 999),
            updatedAt: serverTimestamp(),
          });
          itemWriteCount += 1;
        } else {
          let itemId = entry.rawId;
          if (existingPortfolioIds.has(itemId)) {
            itemId = toSafeDocId(
              `item_${Date.now()}_${portIdx}_${Math.random().toString(36).slice(2, 6)}`
            );
          }
          existingPortfolioIds.add(itemId);
          itemBatch.set(doc(db, 'users', activeUid, 'portfolio', itemId), {
            id: itemId,
            ownerId: activeUid,
            variantId: entry.variantId,
            edition: entry.edition,
            condition: entry.condition,
            quantity: entry.quantity,
            buyPriceIdr: entry.buyPriceIdr,
            folderId: entry.folderId,
            binder: entry.binder,
            notes: entry.notes,
            addedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          itemWriteCount += 1;
        }
      }

      // Aggregate local per-folder wishlist entries by (folderId, variantId)
      const aggregatedWishlist = new Map<
        string,
        {
          variantId: string;
          folderId: string;
          edition: CardEdition;
          quantity: number;
          targetPriceIdr: number | null;
          notes: string;
        }
      >();

      for (const w of localWish.slice(0, 150)) {
        const variantId = sanitizeStr(w.variantId, 80);
        if (!variantId) continue;
        const rawFid = toSafeDocId(w.folderId || DEFAULT_FOLDER_ID);
        const fid = validFolderIds.has(rawFid) ? rawFid : DEFAULT_FOLDER_ID;
        const edition = sanitizeEdition(w.edition);
        const qty = clamp(Math.round(Number(w.quantity) || 1), 1, 50);
        const targetPriceIdr =
          typeof w.targetPriceIdr === 'number' && Number.isFinite(w.targetPriceIdr)
            ? clamp(Math.round(w.targetPriceIdr), 0, 10000000000)
            : null;
        const notes = sanitizeStr(w.notes || '', 300);
        const key = `${fid}|${variantId}|${edition}`;
        const prev = aggregatedWishlist.get(key);
        if (prev) {
          prev.quantity = clamp(prev.quantity + qty, 1, 50);
        } else {
          aggregatedWishlist.set(key, {
            variantId,
            folderId: fid,
            edition,
            quantity: qty,
            targetPriceIdr,
            notes,
          });
        }
      }

      for (const [key, entry] of aggregatedWishlist.entries()) {
        const wid = makeWishlistDocId(entry.folderId, entry.variantId, entry.edition);
        const existingW = existingWishlistByKey.get(key) || existingWishlistById.get(wid);
        if (existingW) {
          itemBatch.update(doc(db, 'users', activeUid, 'wishlist', existingW.id), {
            quantity: clamp(existingW.quantity + entry.quantity, 1, 50),
            edition: entry.edition,
            targetPriceIdr: entry.targetPriceIdr,
            notes: entry.notes,
            updatedAt: serverTimestamp(),
          });
          itemWriteCount += 1;
        } else {
          itemBatch.set(doc(db, 'users', activeUid, 'wishlist', wid), {
            id: wid,
            ownerId: activeUid,
            variantId: entry.variantId,
            folderId: entry.folderId,
            edition: entry.edition,
            quantity: entry.quantity,
            targetPriceIdr: entry.targetPriceIdr,
            notes: entry.notes,
            addedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          itemWriteCount += 1;
        }
      }

      if (itemWriteCount > 0) {
        await itemBatch.commit();
      }

      // 3. Migrate any saved offline/local guest trade posts not already on Firestore
      if (authUser && localState.tradeListings.length > 0) {
        const existingCloudTradeIds = new Set(cloudTrades.map((t) => t.id));
        const tradeBatch = writeBatch(db);
        let tradeCount = 0;
        for (const post of localState.tradeListings.slice(0, 20)) {
          if (existingCloudTradeIds.has(post.id)) continue;
          const safeItems = post.items
            .slice(0, 30)
            .map((it) => {
              const cleanCustom =
                typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
                  ? clamp(Math.round(it.customUnitIdr), 0, 10000000000)
                  : undefined;
              return {
                variantId: sanitizeStr(it.variantId, 80),
                quantity: clamp(Math.round(it.quantity || 1), 1, 99),
                ...(cleanCustom !== undefined ? { customUnitIdr: cleanCustom } : {}),
              };
            })
            .filter((it) => it.variantId.length > 0);
          if (safeItems.length === 0) continue;
          const safeWantItems =
            post.type === 'WTT' && Array.isArray(post.wantItems)
              ? post.wantItems
                  .slice(0, 30)
                  .map((it) => {
                    const cleanCustom =
                      typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
                        ? clamp(Math.round(it.customUnitIdr), 0, 10000000000)
                        : undefined;
                    return {
                      variantId: sanitizeStr(it.variantId, 80),
                      quantity: clamp(Math.round(it.quantity || 1), 1, 99),
                      ...(cleanCustom !== undefined ? { customUnitIdr: cleanCustom } : {}),
                    };
                  })
                  .filter((it) => it.variantId.length > 0)
              : [];
          if (post.status === 'closed' || isActiveListingExpired(post)) continue;
          const safePaymentMethods = sanitizePaymentMethods(post.paymentMethods);
          const safeCityVal = sanitizeStr(post.city, 60, 'Indonesia');
          const safeCodMeetup = safePaymentMethods.includes('COD')
            ? sanitizeStr(post.codMeetupLocation || '', 120, safeCityVal)
            : '';
          const safeCodPay = safePaymentMethods.includes('COD')
            ? sanitizeStr(post.codPaymentOption || '', 120, 'Cash')
            : '';
          const safeDelivSvc = safePaymentMethods.includes('Delivery')
            ? sanitizeStr(post.deliveryService || '', 120, 'JNE')
            : '';
          const safeDelivPay = safePaymentMethods.includes('Delivery')
            ? sanitizeStr(post.deliveryPaymentOption || '', 120, 'Bank Transfer')
            : '';
          const safeContactMethod: ContactMethod =
            sanitizeContactMethod(post.contactMethod) || 'Discord';
          const safeContactValue = sanitizeStr(
            post.contactValue || post.notes || authUser.displayName,
            120,
            authUser.displayName
          );
          const safeRatePct =
            typeof post.priceRatePercent === 'number' && Number.isFinite(post.priceRatePercent)
              ? clamp(Math.round(post.priceRatePercent), 0, 1000)
              : 100;
          const allItemsPricedZero =
            safeItems.every((it) => typeof it.customUnitIdr === 'number' && it.customUnitIdr === 0);
          const safeType: TradeType = allItemsPricedZero ? 'GIVEAWAY' : sanitizeTradeType(post.type);
          const safeLockedJpRate =
            typeof post.lockedJpRate === 'number' && Number.isFinite(post.lockedJpRate)
              ? clamp(Math.round(post.lockedJpRate), 1, 10000)
              : clamp(Math.round(localState.rates.jpRate), 1, 10000);
          const safeLockedUsRate =
            typeof post.lockedUsRate === 'number' && Number.isFinite(post.lockedUsRate)
              ? clamp(Math.round(post.lockedUsRate), 100, 200000)
              : clamp(Math.round(localState.rates.usRate), 100, 200000);
          const fallbackExpMs = Date.now() + DEFAULT_LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000;
          const parsedExpMs = post.listingExpiresAt ? Date.parse(post.listingExpiresAt) : NaN;
          const validExpMs =
            Number.isFinite(parsedExpMs) && parsedExpMs > Date.now() + 60_000
              ? parsedExpMs
              : fallbackExpMs;
          const newId = toSafeDocId(
            `trade_${Date.now()}_${tradeCount}_${Math.random().toString(36).slice(2, 6)}`
          );
          tradeBatch.set(doc(db, 'tradeListings', newId), {
            id: newId,
            ownerId: activeUid,
            ownerName: sanitizeStr(authUser.displayName, 60, 'Collector'),
            ownerRole: authUser.role === 'admin' ? 'admin' : 'user',
            ownerPhotoUrl: sanitizeStr(authUser.photoUrl || '', 500),
            type: safeType,
            title: sanitizeStr(post.title, 120, `${safeType} Hololive OCG Lot`),
            city: sanitizeStr(post.city, 60, 'Indonesia'),
            paymentMethods: safePaymentMethods,
            ...(safeCodMeetup ? { codMeetupLocation: safeCodMeetup } : {}),
            ...(safeCodPay ? { codPaymentOption: safeCodPay } : {}),
            ...(safeDelivSvc ? { deliveryService: safeDelivSvc } : {}),
            ...(safeDelivPay ? { deliveryPaymentOption: safeDelivPay } : {}),
            contactMethod: safeContactMethod,
            contactValue: safeContactValue,
            edition: sanitizeEdition(post.edition),
            condition: sanitizeCondition(post.condition),
            priceRatePercent: safeRatePct,
            lockedJpRate: safeLockedJpRate,
            lockedUsRate: safeLockedUsRate,
            items: safeItems,
            ...(safeType === 'WTT' && safeWantItems.length > 0 ? { wantItems: safeWantItems } : {}),
            notes: sanitizeStr(post.notes || '', 500),
            status: 'active',
            listingExpiresAt: Timestamp.fromMillis(validExpMs),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tradeCount += 1;
        }
        if (tradeCount > 0) {
          await tradeBatch.commit();
        }
      }

      // Clear migrated local cards & posts so prompt doesn't repeat
      setLocalState((prev) => ({
        ...prev,
        folders: createDefaultFolders(),
        portfolio: [],
        wishlist: [],
        tradeListings: [],
      }));
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            ...localState,
            folders: createDefaultFolders(),
            portfolio: [],
            wishlist: [],
            tradeListings: [],
          })
        );
      } catch {
        // Ignore
      }
      if (activeUid) {
        saveLocalSyncDecision(activeUid, 'uploaded');
        setLocalSyncDecision('uploaded');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}`);
    } finally {
      setImportingLocal(false);
    }
  }, [activeUid, authUser, localState, cloudTrades]);

  const declineUploadLocalDataAsGuest = useCallback(() => {
    if (!activeUid) return;
    saveLocalSyncDecision(activeUid, 'keep_as_guest');
    setLocalSyncDecision('keep_as_guest');
    // Treat local data as a separate Guest account and sync its snapshot so admins can inspect/manage it
    void syncGuestAccountSnapshot(localState, true);
  }, [activeUid, localState, syncGuestAccountSnapshot]);

  const variantMap = useMemo(() => {
    const map = new Map<string, CardVariant>();
    for (const v of variants) {
      map.set(v.id, v);
    }
    return map;
  }, [variants]);

  const productMap = useMemo(() => {
    const map = new Map<string, ProductInfo>();
    for (const p of products) {
      map.set(p.code, p);
    }
    return map;
  }, [products]);

  const folderMap = useMemo(() => {
    const map = new Map<string, PortfolioFolder>();
    for (const f of folders) {
      map.set(f.id, f);
    }
    return map;
  }, [folders]);

  const ownedCountsByVariant = useMemo(() => {
    const excludedFolderIds = new Set<string>([SOLD_FOLDER_ID, STAPLES_FOLDER_ID]);
    for (const f of folders) {
      if (f.excludeFromValuation) excludedFolderIds.add(f.id);
    }
    const map = new Map<string, { total: number; jp: number; en: number }>();
    for (const item of portfolio) {
      if (excludedFolderIds.has(item.folderId)) continue;
      const qty = Math.max(0, Math.round(item.quantity || 0));
      if (qty <= 0) continue;
      const cur = map.get(item.variantId) || { total: 0, jp: 0, en: 0 };
      cur.total += qty;
      if (item.edition === 'EN') {
        cur.en += qty;
      } else {
        cur.jp += qty;
      }
      map.set(item.variantId, cur);
    }
    return map;
  }, [portfolio, folders]);

  const wishlistCountsByVariant = useMemo(() => {
    const map = new Map<string, { total: number; jp: number; en: number }>();
    for (const w of wishlist) {
      const qty = Math.max(1, Math.round(w.quantity || 1));
      const cur = map.get(w.variantId) || { total: 0, jp: 0, en: 0 };
      cur.total += qty;
      if (w.edition === 'EN') {
        cur.en += qty;
      } else {
        cur.jp += qty;
      }
      map.set(w.variantId, cur);
    }
    return map;
  }, [wishlist]);

  const ownedVariantIds = useMemo(() => {
    return new Set(ownedCountsByVariant.keys());
  }, [ownedCountsByVariant]);

  const wishlistVariantIds = useMemo(() => {
    return new Set(wishlistCountsByVariant.keys());
  }, [wishlistCountsByVariant]);

  // Preference actions
  const setRates = useCallback(
    (patch: Partial<ExchangeRates>) => {
      setLocalState((prev) => {
        const nextRates: ExchangeRates = {
          jpRate: clamp(patch.jpRate ?? prev.rates.jpRate, 1, 10000),
          usRate: clamp(patch.usRate ?? prev.rates.usRate, 100, 200000),
          valuationMode: patch.valuationMode ?? prev.rates.valuationMode,
        };
        syncProfilePrefsToCloud(nextRates, prev.preferredLang, prev.theme);
        return { ...prev, rates: nextRates };
      });
    },
    [syncProfilePrefsToCloud]
  );

  const resetRates = useCallback(() => {
    setLocalState((prev) => {
      const nextRates: ExchangeRates = {
        jpRate: 100,
        usRate: 15000,
        valuationMode: 'jp_first',
      };
      syncProfilePrefsToCloud(nextRates, prev.preferredLang, prev.theme);
      return { ...prev, rates: nextRates };
    });
  }, [syncProfilePrefsToCloud]);

  const setPreferredLang = useCallback(
    (lang: 'jp' | 'en') => {
      setLocalState((prev) => {
        syncProfilePrefsToCloud(prev.rates, lang, prev.theme);
        return { ...prev, preferredLang: lang };
      });
    },
    [syncProfilePrefsToCloud]
  );

  const toggleTheme = useCallback(() => {
    setLocalState((prev) => {
      const nextTheme = prev.theme === 'dark' ? 'light' : 'dark';
      syncProfilePrefsToCloud(prev.rates, prev.preferredLang, nextTheme);
      return { ...prev, theme: nextTheme };
    });
  }, [syncProfilePrefsToCloud]);

  // Folder CRUD & Reordering
  const createFolder = useCallback(
    (name: string, isPile = false, parentId: string | null = null): string => {
      const cleanName = sanitizeStr(name, 60, 'New Folder');
      const newId = toSafeDocId(`fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const validParentId =
        parentId && parentId !== newId && !isDefaultFolderId(parentId) && folders.some((f) => f.id === parentId)
          ? parentId
          : null;

      const siblings = folders.filter((f) => (f.parentId ?? null) === validParentId);
      const nextSortOrder = siblings.length;

      if (activeUid) {
        const path = `users/${activeUid}/folders/${newId}`;
        setDoc(doc(db, 'users', activeUid, 'folders', newId), {
          id: newId,
          ownerId: activeUid,
          name: cleanName,
          isPile: Boolean(isPile),
          isDefault: false,
          parentId: validParentId,
          sortOrder: nextSortOrder,
          cardSortMode: 'number-rarity',
          excludeFromValuation: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.CREATE, path));
        return newId;
      }

      const newFolder: PortfolioFolder = {
        id: newId,
        name: cleanName,
        isPile: Boolean(isPile),
        isDefault: false,
        parentId: validParentId,
        sortOrder: nextSortOrder,
        cardSortMode: 'number-rarity',
        excludeFromValuation: false,
        createdAt: new Date().toISOString(),
      };
      setLocalState((prev) => ({
        ...prev,
        folders: [...prev.folders, newFolder],
      }));
      return newId;
    },
    [activeUid, folders]
  );

  const updateFolder = useCallback(
    (folderId: string, patch: Partial<Omit<PortfolioFolder, 'id' | 'createdAt'>>) => {
      const existing = folders.find((f) => f.id === folderId);
      if (!existing) return;

      let nextParentId = patch.parentId !== undefined ? patch.parentId : existing.parentId;
      if (nextParentId) {
        if (
          nextParentId === folderId ||
          isDefaultFolderId(folderId) ||
          getDescendantFolderIds(folders, folderId).has(nextParentId)
        ) {
          nextParentId = null;
        }
      }

      const cleanName = patch.name !== undefined ? sanitizeStr(patch.name, 60, existing.name) : existing.name;
      const cleanPile = patch.isPile !== undefined ? Boolean(patch.isPile) : existing.isPile;
      const cleanExclude =
        patch.excludeFromValuation !== undefined
          ? Boolean(patch.excludeFromValuation)
          : Boolean(existing.excludeFromValuation);
      const cleanSortOrder =
        typeof patch.sortOrder === 'number' ? Math.max(0, Math.round(patch.sortOrder)) : existing.sortOrder;
      const cleanCardSortMode = patch.cardSortMode ?? existing.cardSortMode;
      const cleanImported = Array.isArray(patch.importedFolderIds)
        ? patch.importedFolderIds.slice(0, 20)
        : existing.importedFolderIds;

      if (activeUid) {
        const path = `users/${activeUid}/folders/${folderId}`;
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', activeUid, 'folders', folderId), {
          ...(isDefaultFolderId(folderId) ? {} : { name: cleanName, parentId: nextParentId ?? null }),
          isPile: cleanPile,
          excludeFromValuation: cleanExclude,
          ...(cleanSortOrder !== undefined ? { sortOrder: cleanSortOrder } : {}),
          ...(cleanCardSortMode !== undefined ? { cardSortMode: cleanCardSortMode } : {}),
          ...(cleanImported !== undefined ? { importedFolderIds: cleanImported } : {}),
          updatedAt: serverTimestamp(),
        });
        if (cleanName !== existing.name) {
          for (const item of portfolio) {
            if (item.folderId === folderId) {
              batch.update(doc(db, 'users', activeUid, 'portfolio', item.id), {
                binder: cleanName,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
        batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, path));
        return;
      }

      setLocalState((prev) => ({
        ...prev,
        folders: prev.folders.map((f) => {
          if (f.id !== folderId) return f;
          return {
            ...f,
            name: isDefaultFolderId(folderId) ? f.name : cleanName,
            isPile: cleanPile,
            parentId: isDefaultFolderId(folderId) ? null : nextParentId ?? null,
            excludeFromValuation: cleanExclude,
            sortOrder: cleanSortOrder,
            cardSortMode: cleanCardSortMode,
            importedFolderIds: cleanImported,
          };
        }),
        portfolio:
          cleanName !== existing.name
            ? prev.portfolio.map((item) =>
                item.folderId === folderId ? { ...item, binder: cleanName } : item
              )
            : prev.portfolio,
      }));
    },
    [activeUid, folders, portfolio]
  );

  const renameFolder = useCallback(
    (folderId: string, name: string) => {
      updateFolder(folderId, { name });
    },
    [updateFolder]
  );

  const toggleFolderPile = useCallback(
    (folderId: string, nextValue?: boolean) => {
      const existing = folders.find((f) => f.id === folderId);
      if (!existing) return;
      updateFolder(folderId, { isPile: typeof nextValue === 'boolean' ? nextValue : !existing.isPile });
    },
    [folders, updateFolder]
  );

  const reorderFolders = useCallback(
    (orderedSiblingIds: string[]) => {
      if (orderedSiblingIds.length === 0) return;
      const idToOrder = new Map<string, number>();
      orderedSiblingIds.forEach((id, idx) => idToOrder.set(id, idx));

      if (activeUid) {
        const batch = writeBatch(db);
        let writes = 0;
        for (const f of folders) {
          if (idToOrder.has(f.id)) {
            const nextOrder = idToOrder.get(f.id)!;
            if (f.sortOrder !== nextOrder) {
              batch.update(doc(db, 'users', activeUid, 'folders', f.id), {
                sortOrder: nextOrder,
                updatedAt: serverTimestamp(),
              });
              writes++;
            }
          }
        }
        if (writes > 0) {
          batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${activeUid}/folders`));
        }
        return;
      }

      setLocalState((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          idToOrder.has(f.id) ? { ...f, sortOrder: idToOrder.get(f.id)! } : f
        ),
      }));
    },
    [activeUid, folders]
  );

  const reorderPortfolioItems = useCallback(
    (orderedIds: string[], folderId?: string) => {
      if (orderedIds.length === 0) return;
      const idToOrder = new Map<string, number>();
      orderedIds.forEach((id, idx) => idToOrder.set(id, idx));

      if (activeUid) {
        const batch = writeBatch(db);
        let writes = 0;
        for (const p of portfolio) {
          if (idToOrder.has(p.id)) {
            const nextOrder = idToOrder.get(p.id)!;
            if (p.sortOrder !== nextOrder) {
              batch.update(doc(db, 'users', activeUid, 'portfolio', p.id), {
                sortOrder: nextOrder,
                updatedAt: serverTimestamp(),
              });
              writes++;
            }
          }
        }
        if (folderId && !isDefaultFolderId(folderId) && folderId !== 'all') {
          const f = folders.find((fld) => fld.id === folderId);
          if (f && f.cardSortMode !== 'manual') {
            batch.update(doc(db, 'users', activeUid, 'folders', folderId), {
              cardSortMode: 'manual',
              updatedAt: serverTimestamp(),
            });
            writes++;
          }
        }
        if (writes > 0) {
          batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${activeUid}/portfolio`));
        }
        return;
      }

      setLocalState((prev) => ({
        ...prev,
        folders:
          folderId && folderId !== 'all'
            ? prev.folders.map((f) => (f.id === folderId ? { ...f, cardSortMode: 'manual' } : f))
            : prev.folders,
        portfolio: prev.portfolio.map((p) =>
          idToOrder.has(p.id) ? { ...p, sortOrder: idToOrder.get(p.id)! } : p
        ),
      }));
    },
    [activeUid, folders, portfolio]
  );

  const reorderWishlistItems = useCallback(
    (orderedIds: string[]) => {
      if (orderedIds.length === 0) return;
      const idToOrder = new Map<string, number>();
      orderedIds.forEach((id, idx) => idToOrder.set(id, idx));

      if (activeUid) {
        const batch = writeBatch(db);
        let writes = 0;
        for (const w of wishlist) {
          if (idToOrder.has(w.id)) {
            const nextOrder = idToOrder.get(w.id)!;
            if (w.sortOrder !== nextOrder) {
              batch.update(doc(db, 'users', activeUid, 'wishlist', w.id), {
                sortOrder: nextOrder,
                updatedAt: serverTimestamp(),
              });
              writes++;
            }
          }
        }
        if (writes > 0) {
          batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${activeUid}/wishlist`));
        }
        return;
      }

      setLocalState((prev) => ({
        ...prev,
        wishlist: prev.wishlist.map((w) =>
          idToOrder.has(w.id) ? { ...w, sortOrder: idToOrder.get(w.id)! } : w
        ),
      }));
    },
    [activeUid, wishlist]
  );

  const deleteFolder = useCallback(
    (folderId: string) => {
      if (isDefaultFolderId(folderId)) return;
      const targetFolder = folders.find((f) => f.id === folderId);
      if (!targetFolder) return;
      const fallbackParentId = targetFolder.parentId ?? null;
      const fallbackCardFolderId = fallbackParentId || DEFAULT_FOLDER_ID;
      const fallbackBinderName = folders.find((f) => f.id === fallbackCardFolderId)?.name || 'Unfoldered';

      if (activeUid) {
        const path = `users/${activeUid}/folders/${folderId}`;
        const batch = writeBatch(db);

        // Reparent direct child folders
        for (const f of folders) {
          if (f.parentId === folderId) {
            batch.update(doc(db, 'users', activeUid, 'folders', f.id), {
              parentId: fallbackParentId,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Move portfolio items
        for (const item of portfolio) {
          if (item.folderId === folderId) {
            batch.update(doc(db, 'users', activeUid, 'portfolio', item.id), {
              folderId: fallbackCardFolderId,
              binder: fallbackBinderName,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Merge wishlists
        const fallbackWishByVariant = new Map(
          wishlist
            .filter((w) => w.folderId === fallbackCardFolderId)
            .map((w) => [`${w.variantId}|${w.edition}`, w])
        );
        for (const w of wishlist) {
          if (w.folderId !== folderId) continue;
          const existingInFallback = fallbackWishByVariant.get(`${w.variantId}|${w.edition}`);
          if (existingInFallback) {
            const mergedQty = clamp((existingInFallback.quantity || 1) + (w.quantity || 1), 1, 50);
            existingInFallback.quantity = mergedQty;
            batch.update(doc(db, 'users', activeUid, 'wishlist', existingInFallback.id), {
              quantity: mergedQty,
              updatedAt: serverTimestamp(),
            });
            batch.delete(doc(db, 'users', activeUid, 'wishlist', w.id));
          } else {
            const movedId = makeWishlistDocId(fallbackCardFolderId, w.variantId, w.edition);
            batch.set(doc(db, 'users', activeUid, 'wishlist', movedId), {
              id: movedId,
              ownerId: activeUid,
              variantId: sanitizeStr(w.variantId, 80),
              folderId: fallbackCardFolderId,
              edition: w.edition,
              quantity: clamp(Math.round(w.quantity || 1), 1, 50),
              targetPriceIdr:
                typeof w.targetPriceIdr === 'number'
                  ? Math.max(0, Math.round(w.targetPriceIdr))
                  : null,
              notes: sanitizeStr(w.notes || '', 300),
              addedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.delete(doc(db, 'users', activeUid, 'wishlist', w.id));
          }
        }

        batch.delete(doc(db, 'users', activeUid, 'folders', folderId));
        batch.commit().catch((err) => handleFirestoreError(err, OperationType.DELETE, path));
        return;
      }

      setLocalState((prev) => {
        const nextFolders = prev.folders
          .filter((f) => f.id !== folderId)
          .map((f) => (f.parentId === folderId ? { ...f, parentId: fallbackParentId } : f));

        const nextWishlist: WishlistItem[] = [];
        const movedToFallback: WishlistItem[] = [];
        for (const w of prev.wishlist) {
          if (w.folderId === folderId) {
            movedToFallback.push(w);
          } else {
            nextWishlist.push(w);
          }
        }
        for (const w of movedToFallback) {
          const existingIdx = nextWishlist.findIndex(
            (x) =>
              x.folderId === fallbackCardFolderId &&
              x.variantId === w.variantId &&
              x.edition === w.edition
          );
          if (existingIdx >= 0) {
            nextWishlist[existingIdx] = {
              ...nextWishlist[existingIdx],
              quantity: clamp(
                (nextWishlist[existingIdx].quantity || 1) + (w.quantity || 1),
                1,
                50
              ),
            };
          } else {
            nextWishlist.push({
              ...w,
              id: makeWishlistDocId(fallbackCardFolderId, w.variantId, w.edition),
              folderId: fallbackCardFolderId,
            });
          }
        }

        return {
          ...prev,
          folders: nextFolders,
          portfolio: prev.portfolio.map((item) =>
            item.folderId === folderId
              ? { ...item, folderId: fallbackCardFolderId, binder: fallbackBinderName }
              : item
          ),
          wishlist: nextWishlist,
        };
      });
    },
    [activeUid, folders, portfolio, wishlist]
  );

  // Portfolio CRUD
  const addToPortfolio = useCallback(
    (input: {
      variantId: string;
      edition: CardEdition;
      condition?: CardCondition | string;
      quantity: number;
      buyPriceIdr: number;
      folderId?: string;
      binder?: string;
      notes?: string;
    }) => {
      const matchedVariant = variantMap.get(input.variantId);
      let targetEdition = input.edition;
      if (matchedVariant && !isVariantAvailableInEdition(matchedVariant, targetEdition)) {
        const alt: CardEdition = targetEdition === 'JP' ? 'EN' : 'JP';
        if (isVariantAvailableInEdition(matchedVariant, alt)) {
          targetEdition = alt;
        }
      }
      const qtyToAdd = clamp(Math.round(input.quantity || 1), 1, 999);
      const buyIdr = Math.max(0, Math.round(input.buyPriceIdr || 0));

      if (activeUid) {
        let targetFolder = input.folderId
          ? folders.find((f) => f.id === input.folderId)
          : undefined;
        let createNewFolderDoc: PortfolioFolder | null = null;

        if (!targetFolder && input.binder && input.binder.trim()) {
          const clean = sanitizeStr(input.binder, 60);
          targetFolder = folders.find((f) => f.name.toLowerCase() === clean.toLowerCase());
          if (!targetFolder && clean.toLowerCase() !== 'unfoldered') {
            const fid = toSafeDocId(`fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
            createNewFolderDoc = {
              id: fid,
              name: clean,
              isPile: false,
              isDefault: false,
              createdAt: new Date().toISOString(),
            };
            targetFolder = createNewFolderDoc;
          }
        }
        if (!targetFolder) {
          targetFolder = folders.find((f) => f.id === DEFAULT_FOLDER_ID) || createDefaultFolder();
        }

        const existing = portfolio.find(
          (item) =>
            item.variantId === input.variantId &&
            item.edition === targetEdition &&
            item.folderId === targetFolder!.id
        );

        const batch = writeBatch(db);
        if (createNewFolderDoc) {
          batch.set(doc(db, 'users', activeUid, 'folders', createNewFolderDoc.id), {
            id: createNewFolderDoc.id,
            ownerId: activeUid,
            name: createNewFolderDoc.name,
            isPile: false,
            isDefault: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (!folders.some((f) => f.id === targetFolder!.id)) {
          batch.set(doc(db, 'users', activeUid, 'folders', targetFolder!.id), {
            id: targetFolder!.id,
            ownerId: activeUid,
            name: targetFolder!.name,
            isPile: targetFolder!.isPile,
            isDefault: targetFolder!.isDefault,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (existing) {
          const totalQty = clamp(existing.quantity + qtyToAdd, 1, 999);
          const weightedBuy = Math.round(
            (existing.buyPriceIdr * existing.quantity + buyIdr * qtyToAdd) / totalQty
          );
          batch.update(doc(db, 'users', activeUid, 'portfolio', existing.id), {
            quantity: totalQty,
            buyPriceIdr: weightedBuy,
            updatedAt: serverTimestamp(),
          });
        } else {
          const newId = toSafeDocId(`item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
          batch.set(doc(db, 'users', activeUid, 'portfolio', newId), {
            id: newId,
            ownerId: activeUid,
            variantId: sanitizeStr(input.variantId, 80),
            edition: targetEdition,
            quantity: qtyToAdd,
            buyPriceIdr: buyIdr,
            folderId: targetFolder!.id,
            binder: sanitizeStr(targetFolder!.name, 60, 'Unfoldered'),
            notes: sanitizeStr(input.notes || '', 300),
            addedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch
          .commit()
          .catch((err) => handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/portfolio`));
        return;
      }

      setLocalState((prev) => {
        let nextFolders = prev.folders;
        let targetFolderId = input.folderId || DEFAULT_FOLDER_ID;
        let targetFolder = nextFolders.find((f) => f.id === targetFolderId);

        if (!targetFolder && input.binder && input.binder.trim()) {
          const clean = sanitizeStr(input.binder, 60);
          const byName = nextFolders.find((f) => f.name.toLowerCase() === clean.toLowerCase());
          if (byName) {
            targetFolder = byName;
            targetFolderId = byName.id;
          } else if (clean.toLowerCase() !== 'unfoldered') {
            const created: PortfolioFolder = {
              id: toSafeDocId(`fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
              name: clean,
              isPile: false,
              isDefault: false,
              createdAt: new Date().toISOString(),
            };
            nextFolders = [...nextFolders, created];
            targetFolder = created;
            targetFolderId = created.id;
          }
        }

        if (!targetFolder) {
          targetFolderId = DEFAULT_FOLDER_ID;
          targetFolder = nextFolders.find((f) => f.id === DEFAULT_FOLDER_ID) || createDefaultFolder();
        }

        const existingIndex = prev.portfolio.findIndex(
          (item) =>
            item.variantId === input.variantId &&
            item.edition === targetEdition &&
            item.folderId === targetFolderId
        );

        if (existingIndex >= 0) {
          const next = [...prev.portfolio];
          const existing = next[existingIndex];
          const totalQty = clamp(existing.quantity + qtyToAdd, 1, 999);
          const weightedBuy = Math.round(
            (existing.buyPriceIdr * existing.quantity + buyIdr * qtyToAdd) / totalQty
          );
          next[existingIndex] = { ...existing, quantity: totalQty, buyPriceIdr: weightedBuy };
          return { ...prev, folders: nextFolders, portfolio: next };
        }

        const newItem: PortfolioItem = {
          id: toSafeDocId(`item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
          variantId: input.variantId,
          edition: targetEdition,
          quantity: qtyToAdd,
          buyPriceIdr: buyIdr,
          folderId: targetFolderId,
          binder: targetFolder.name,
          addedAt: new Date().toISOString(),
          notes: sanitizeStr(input.notes || '', 300),
        };
        return { ...prev, folders: nextFolders, portfolio: [newItem, ...prev.portfolio] };
      });
    },
    [activeUid, folders, portfolio, variantMap]
  );

  const updatePortfolioItem = useCallback(
    (id: string, patch: Partial<Omit<PortfolioItem, 'id' | 'variantId'>>) => {
      if (activeUid) {
        const current = portfolio.find((i) => i.id === id);
        if (!current) return;
        const prevPending = pendingPortfolioWritesRef.current.get(id);
        const mergedBase: PortfolioItem = prevPending
          ? { ...current, ...prevPending.patch }
          : current;
        const nextQty =
          patch.quantity !== undefined ? Math.round(patch.quantity) : mergedBase.quantity;
        const path = `users/${activeUid}/portfolio/${id}`;

        if (prevPending?.timer) {
          clearTimeout(prevPending.timer);
        }

        if (nextQty <= 0) {
          pendingPortfolioWritesRef.current.delete(id);
          setCloudPortfolio((prev) => (prev ? prev.filter((item) => item.id !== id) : prev));
          deleteDoc(doc(db, 'users', activeUid, 'portfolio', id)).catch((err) =>
            handleFirestoreError(err, OperationType.DELETE, path)
          );
          return;
        }

        const nextFolderId = patch.folderId ?? mergedBase.folderId;
        const folder = folders.find((f) => f.id === nextFolderId);
        const safeFolderId = folder ? folder.id : DEFAULT_FOLDER_ID;
        const safeBinder = sanitizeStr(folder ? folder.name : 'Unfoldered', 60, 'Unfoldered');
        const nextValues: Partial<Omit<PortfolioItem, 'id' | 'variantId'>> = {
          edition: patch.edition ?? mergedBase.edition,
          condition: patch.condition ?? mergedBase.condition,
          quantity: clamp(nextQty, 1, 999),
          buyPriceIdr: clamp(
            Math.round(patch.buyPriceIdr ?? mergedBase.buyPriceIdr),
            0,
            10000000000
          ),
          folderId: safeFolderId,
          binder: safeBinder,
          notes: sanitizeStr(patch.notes ?? mergedBase.notes ?? '', 300),
        };

        // Update UI optimistically right away so rapid +/- or price adjustments never lag or bounce
        setCloudPortfolio((prev) =>
          prev ? prev.map((item) => (item.id === id ? { ...item, ...nextValues } : item)) : prev
        );

        const nextVersion = (prevPending?.version ?? 0) + 1;
        const timer = setTimeout(() => {
          updateDoc(doc(db, 'users', activeUid, 'portfolio', id), {
            ...nextValues,
            updatedAt: serverTimestamp(),
          })
            .then(() => {
              const latest = pendingPortfolioWritesRef.current.get(id);
              if (latest && latest.version === nextVersion) {
                pendingPortfolioWritesRef.current.delete(id);
              }
            })
            .catch((err) => {
              pendingPortfolioWritesRef.current.delete(id);
              handleFirestoreError(err, OperationType.UPDATE, path);
            });
        }, 320);

        pendingPortfolioWritesRef.current.set(id, {
          patch: nextValues,
          timer,
          version: nextVersion,
        });
        return;
      }

      setLocalState((prev) => {
        const nextPortfolio = prev.portfolio
          .map((item) => {
            if (item.id !== id) return item;
            const nextFolderId = patch.folderId ?? item.folderId;
            const folder = prev.folders.find((f) => f.id === nextFolderId);
            return {
              ...item,
              ...patch,
              quantity:
                patch.quantity !== undefined ? Math.round(patch.quantity) : item.quantity,
              folderId: folder ? folder.id : DEFAULT_FOLDER_ID,
              binder: folder ? folder.name : 'Unfoldered',
            };
          })
          .filter((item) => item.quantity > 0);
        return { ...prev, portfolio: nextPortfolio };
      });
    },
    [activeUid, portfolio, folders]
  );

  const removePortfolioItem = useCallback(
    (id: string) => {
      if (activeUid) {
        const path = `users/${activeUid}/portfolio/${id}`;
        deleteDoc(doc(db, 'users', activeUid, 'portfolio', id)).catch((err) =>
          handleFirestoreError(err, OperationType.DELETE, path)
        );
        return;
      }
      setLocalState((prev) => ({
        ...prev,
        portfolio: prev.portfolio.filter((item) => item.id !== id),
      }));
    },
    [activeUid]
  );

  // Market inline quantity editor: sets owned copies (total or scoped to a single edition) cleanly
  // Excludes Sold, Support Staples, and Proxy folders so proxy/template copies are never counted as owned
  const setCardPortfolioQuantity = useCallback(
    (
      variant: CardVariant,
      nextQuantity: number,
      preferredEdition?: CardEdition,
      editionScoped = false
    ) => {
      const excludedFolderIds = new Set<string>([SOLD_FOLDER_ID, STAPLES_FOLDER_ID]);
      for (const f of folders) {
        if (f.excludeFromValuation) excludedFolderIds.add(f.id);
      }
      const target = clamp(Math.floor(Number.isFinite(nextQuantity) ? nextQuantity : 0), 0, 999);
      const matching = portfolio
        .filter(
          (item) =>
            !excludedFolderIds.has(item.folderId) &&
            item.variantId === variant.id &&
            (!editionScoped || !preferredEdition || item.edition === preferredEdition)
        )
        .sort((a, b) => {
          const aUnf = a.folderId === DEFAULT_FOLDER_ID ? 0 : 1;
          const bUnf = b.folderId === DEFAULT_FOLDER_ID ? 0 : 1;
          return aUnf - bUnf;
        });

      const currentTotal = matching.reduce((sum, item) => sum + item.quantity, 0);
      if (target === currentTotal) return;

      if (target === 0) {
        for (const item of matching) {
          removePortfolioItem(item.id);
        }
        return;
      }

      if (matching.length === 0) {
        const ed: CardEdition =
          preferredEdition ??
          (localState.preferredLang === 'en' ? 'EN' : 'JP');
        if (!isVariantAvailableInEdition(variant, ed)) {
          return;
        }
        const p = computeVariantPrices(variant, localState.rates, ed);
        addToPortfolio({
          variantId: variant.id,
          edition: ed,
          condition: 'Raw NM',
          quantity: target,
          buyPriceIdr: p.primaryIdr ?? 0,
          folderId: DEFAULT_FOLDER_ID,
        });
        return;
      }

      if (target > currentTotal) {
        const delta = target - currentTotal;
        const primary = matching[0];
        updatePortfolioItem(primary.id, {
          quantity: clamp(primary.quantity + delta, 1, 999),
        });
        return;
      }

      // target < currentTotal: reduce starting from Unfoldered entries first
      let toRemove = currentTotal - target;
      for (const item of matching) {
        if (toRemove <= 0) break;
        if (item.quantity <= toRemove) {
          toRemove -= item.quantity;
          removePortfolioItem(item.id);
        } else {
          updatePortfolioItem(item.id, {
            quantity: item.quantity - toRemove,
          });
          toRemove = 0;
        }
      }
    },
    [
      portfolio,
      folders,
      localState.preferredLang,
      localState.rates,
      addToPortfolio,
      updatePortfolioItem,
      removePortfolioItem,
    ]
  );

  // Move all or a subset of copies of a portfolio item into another folder (merging duplicates cleanly)
  const movePortfolioItemToFolder = useCallback(
    (itemId: string, targetFolderId: string, moveQuantity?: number) => {
      const targetFolder = folders.find((f) => f.id === targetFolderId);
      if (!targetFolder) return;
      const safeBinder = sanitizeStr(targetFolder.name, 60, 'Unfoldered');

      if (activeUid) {
        const src = portfolio.find((i) => i.id === itemId);
        if (!src || src.folderId === targetFolder.id) return;

        const qtyToMove = clamp(
          Math.round(moveQuantity ?? src.quantity),
          1,
          src.quantity
        );
        const remaining = src.quantity - qtyToMove;
        const destMatch = portfolio.find(
          (i) =>
            i.id !== src.id &&
            i.folderId === targetFolder.id &&
            i.variantId === src.variantId &&
            i.edition === src.edition
        );

        const pendingSrc = pendingPortfolioWritesRef.current.get(itemId);
        if (pendingSrc?.timer) clearTimeout(pendingSrc.timer);
        pendingPortfolioWritesRef.current.delete(itemId);

        const batch = writeBatch(db);
        const srcRef = doc(db, 'users', activeUid, 'portfolio', src.id);

        if (destMatch) {
          const mergedQty = clamp(destMatch.quantity + qtyToMove, 1, 999);
          const weightedBuy = Math.round(
            (destMatch.buyPriceIdr * destMatch.quantity + src.buyPriceIdr * qtyToMove) /
              mergedQty
          );
          batch.update(doc(db, 'users', activeUid, 'portfolio', destMatch.id), {
            quantity: mergedQty,
            buyPriceIdr: weightedBuy,
            updatedAt: serverTimestamp(),
          });
          if (remaining > 0) {
            batch.update(srcRef, {
              quantity: remaining,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.delete(srcRef);
          }
        } else if (remaining > 0) {
          const newId = toSafeDocId(`item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
          batch.update(srcRef, {
            quantity: remaining,
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'users', activeUid, 'portfolio', newId), {
            id: newId,
            ownerId: activeUid,
            variantId: sanitizeStr(src.variantId, 80),
            edition: src.edition,
            quantity: qtyToMove,
            buyPriceIdr: Math.max(0, Math.round(src.buyPriceIdr)),
            folderId: targetFolder.id,
            binder: safeBinder,
            notes: sanitizeStr(src.notes || '', 300),
            addedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(srcRef, {
            folderId: targetFolder.id,
            binder: safeBinder,
            updatedAt: serverTimestamp(),
          });
        }

        batch
          .commit()
          .catch((err) =>
            handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/portfolio/${itemId}`)
          );
        return;
      }

      setLocalState((prev) => {
        const src = prev.portfolio.find((i) => i.id === itemId);
        if (!src || src.folderId === targetFolder.id) return prev;
        const qtyToMove = clamp(
          Math.round(moveQuantity ?? src.quantity),
          1,
          src.quantity
        );
        const remaining = src.quantity - qtyToMove;
        const destIdx = prev.portfolio.findIndex(
          (i) =>
            i.id !== src.id &&
            i.folderId === targetFolder.id &&
            i.variantId === src.variantId &&
            i.edition === src.edition
        );

        const next = [...prev.portfolio];
        if (destIdx >= 0) {
          const dest = next[destIdx];
          const mergedQty = clamp(dest.quantity + qtyToMove, 1, 999);
          const weightedBuy = Math.round(
            (dest.buyPriceIdr * dest.quantity + src.buyPriceIdr * qtyToMove) / mergedQty
          );
          next[destIdx] = { ...dest, quantity: mergedQty, buyPriceIdr: weightedBuy };
          const srcIdx = next.findIndex((i) => i.id === itemId);
          if (srcIdx >= 0) {
            if (remaining > 0) {
              next[srcIdx] = { ...src, quantity: remaining };
            } else {
              next.splice(srcIdx, 1);
            }
          }
          return { ...prev, portfolio: next };
        }

        const srcIdx = next.findIndex((i) => i.id === itemId);
        if (remaining > 0) {
          if (srcIdx >= 0) next[srcIdx] = { ...src, quantity: remaining };
          const splitItem: PortfolioItem = {
            ...src,
            id: toSafeDocId(`item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
            quantity: qtyToMove,
            folderId: targetFolder.id,
            binder: safeBinder,
            addedAt: new Date().toISOString(),
          };
          return { ...prev, portfolio: [splitItem, ...next] };
        }

        if (srcIdx >= 0) {
          next[srcIdx] = {
            ...src,
            folderId: targetFolder.id,
            binder: safeBinder,
          };
        }
        return { ...prev, portfolio: next };
      });
    },
    [activeUid, folders, portfolio]
  );

  // Move multiple selected portfolio entries into a target folder in one batch
  const bulkMovePortfolioItems = useCallback(
    (itemIds: string[], targetFolderId: string): number => {
      if (itemIds.length === 0) return 0;
      const targetFolder = folders.find((f) => f.id === targetFolderId);
      if (!targetFolder) return 0;
      const safeBinder = sanitizeStr(targetFolder.name, 60, 'Unfoldered');
      const idSet = new Set(itemIds);

      if (activeUid) {
        const toMove = portfolio.filter(
          (i) => idSet.has(i.id) && i.folderId !== targetFolder.id
        );
        if (toMove.length === 0) return 0;

        const destByKey = new Map<
          string,
          { id: string; quantity: number; buyPriceIdr: number; isMovedPrimary?: boolean }
        >();
        for (const item of portfolio) {
          if (item.folderId === targetFolder.id) {
            const key = `${item.variantId}|${item.edition}`;
            destByKey.set(key, {
              id: item.id,
              quantity: item.quantity,
              buyPriceIdr: item.buyPriceIdr,
            });
          }
        }

        const batch = writeBatch(db);
        for (const src of toMove) {
          const pendingSrc = pendingPortfolioWritesRef.current.get(src.id);
          if (pendingSrc?.timer) clearTimeout(pendingSrc.timer);
          pendingPortfolioWritesRef.current.delete(src.id);

          const key = `${src.variantId}|${src.edition}`;
          const existingDest = destByKey.get(key);
          const srcRef = doc(db, 'users', activeUid, 'portfolio', src.id);

          if (existingDest) {
            const mergedQty = clamp(existingDest.quantity + src.quantity, 1, 999);
            const weightedBuy = Math.round(
              (existingDest.buyPriceIdr * existingDest.quantity +
                src.buyPriceIdr * src.quantity) /
                mergedQty
            );
            existingDest.quantity = mergedQty;
            existingDest.buyPriceIdr = weightedBuy;
            batch.update(doc(db, 'users', activeUid, 'portfolio', existingDest.id), {
              quantity: mergedQty,
              buyPriceIdr: weightedBuy,
              folderId: targetFolder.id,
              binder: safeBinder,
              updatedAt: serverTimestamp(),
            });
            batch.delete(srcRef);
          } else {
            destByKey.set(key, {
              id: src.id,
              quantity: src.quantity,
              buyPriceIdr: src.buyPriceIdr,
              isMovedPrimary: true,
            });
            batch.update(srcRef, {
              folderId: targetFolder.id,
              binder: safeBinder,
              updatedAt: serverTimestamp(),
            });
          }
        }

        batch
          .commit()
          .catch((err) =>
            handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/portfolio`)
          );
        return toMove.length;
      }

      let movedCount = 0;
      setLocalState((prev) => {
        const next: PortfolioItem[] = [];
        const destByKey = new Map<string, number>();

        for (const item of prev.portfolio) {
          if (idSet.has(item.id) && item.folderId !== targetFolder.id) continue;
          const idx = next.length;
          next.push(item);
          if (item.folderId === targetFolder.id) {
            destByKey.set(`${item.variantId}|${item.edition}`, idx);
          }
        }

        for (const item of prev.portfolio) {
          if (!idSet.has(item.id) || item.folderId === targetFolder.id) continue;
          movedCount += 1;
          const key = `${item.variantId}|${item.edition}`;
          const existingIdx = destByKey.get(key);
          if (existingIdx !== undefined) {
            const dest = next[existingIdx];
            const mergedQty = clamp(dest.quantity + item.quantity, 1, 999);
            const weightedBuy = Math.round(
              (dest.buyPriceIdr * dest.quantity + item.buyPriceIdr * item.quantity) / mergedQty
            );
            next[existingIdx] = { ...dest, quantity: mergedQty, buyPriceIdr: weightedBuy };
          } else {
            destByKey.set(key, next.length);
            next.push({
              ...item,
              folderId: targetFolder.id,
              binder: safeBinder,
            });
          }
        }

        return { ...prev, portfolio: next };
      });
      return portfolio.filter((i) => idSet.has(i.id) && i.folderId !== targetFolder.id).length || movedCount;
    },
    [activeUid, folders, portfolio]
  );

  // Create a brand-new folder and immediately move full/partial copies into it (safe for Firestore exists() rule & React state)
  const createFolderAndMovePortfolioItem = useCallback(
    async (
      itemId: string,
      folderName: string,
      isPile: boolean,
      moveQuantity?: number
    ): Promise<string | null> => {
      const cleanName = sanitizeStr(folderName, 60, 'New Folder');
      const newFolderId = toSafeDocId(
        `fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      );

      if (activeUid) {
        const src = portfolio.find((i) => i.id === itemId);
        if (!src) return null;
        const qtyToMove = clamp(Math.round(moveQuantity ?? src.quantity), 1, src.quantity);
        const remaining = src.quantity - qtyToMove;

        try {
          // Commit folder first so Firestore exists(/folders/{newFolderId}) passes on portfolio write
          await setDoc(doc(db, 'users', activeUid, 'folders', newFolderId), {
            id: newFolderId,
            ownerId: activeUid,
            name: cleanName,
            isPile: Boolean(isPile),
            isDefault: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          const pendingSrc = pendingPortfolioWritesRef.current.get(itemId);
          if (pendingSrc?.timer) clearTimeout(pendingSrc.timer);
          pendingPortfolioWritesRef.current.delete(itemId);

          const batch = writeBatch(db);
          const srcRef = doc(db, 'users', activeUid, 'portfolio', src.id);
          if (remaining > 0) {
            const splitId = toSafeDocId(
              `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
            );
            batch.update(srcRef, {
              quantity: remaining,
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'users', activeUid, 'portfolio', splitId), {
              id: splitId,
              ownerId: activeUid,
              variantId: sanitizeStr(src.variantId, 80),
              edition: src.edition,
              condition: src.condition,
              quantity: qtyToMove,
              buyPriceIdr: Math.max(0, Math.round(src.buyPriceIdr)),
              folderId: newFolderId,
              binder: cleanName,
              notes: sanitizeStr(src.notes || '', 300),
              addedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.update(srcRef, {
              folderId: newFolderId,
              binder: cleanName,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
          return newFolderId;
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/folders/${newFolderId}`);
          return null;
        }
      }

      setLocalState((prev) => {
        const src = prev.portfolio.find((i) => i.id === itemId);
        if (!src) return prev;
        const qtyToMove = clamp(Math.round(moveQuantity ?? src.quantity), 1, src.quantity);
        const remaining = src.quantity - qtyToMove;
        const newFolder: PortfolioFolder = {
          id: newFolderId,
          name: cleanName,
          isPile: Boolean(isPile),
          isDefault: false,
          createdAt: new Date().toISOString(),
        };
        const nextPortfolio = [...prev.portfolio];
        const srcIdx = nextPortfolio.findIndex((i) => i.id === itemId);
        if (remaining > 0) {
          if (srcIdx >= 0) nextPortfolio[srcIdx] = { ...src, quantity: remaining };
          nextPortfolio.unshift({
            ...src,
            id: toSafeDocId(`item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
            quantity: qtyToMove,
            folderId: newFolderId,
            binder: cleanName,
            addedAt: new Date().toISOString(),
          });
        } else if (srcIdx >= 0) {
          nextPortfolio[srcIdx] = {
            ...src,
            folderId: newFolderId,
            binder: cleanName,
          };
        }
        return {
          ...prev,
          folders: [...prev.folders, newFolder],
          portfolio: nextPortfolio,
        };
      });
      return newFolderId;
    },
    [activeUid, portfolio]
  );

  const bulkAddPortfolio = useCallback(
    (
      entries: Array<{
        variantId: string;
        edition: CardEdition;
        condition?: CardCondition;
        quantity: number;
        buyPriceIdr: number;
        folderId?: string;
        binder?: string;
        subfolderName?: string;
        isPileFolder?: boolean;
      }>
    ) => {
      const validEntries = entries
        .map((entry) => {
          const matched = variantMap.get(entry.variantId);
          let targetEd = entry.edition;
          if (matched && !isVariantAvailableInEdition(matched, targetEd)) {
            const alt: CardEdition = targetEd === 'JP' ? 'EN' : 'JP';
            if (isVariantAvailableInEdition(matched, alt)) {
              targetEd = alt;
            }
          }
          return { ...entry, edition: targetEd };
        })
        .filter((entry) => {
          const matched = variantMap.get(entry.variantId);
          return !matched || isVariantAvailableInEdition(matched, entry.edition);
        });
      if (validEntries.length === 0) return;

      const resolveSubfolder = (
        parentFolder: PortfolioFolder,
        rawSubName: string | undefined,
        workingFolders: PortfolioFolder[],
        onNewFolder?: (folder: PortfolioFolder) => void
      ): PortfolioFolder => {
        const cleanSub = rawSubName ? sanitizeStr(rawSubName, 60) : '';
        if (!cleanSub || isDefaultFolderId(parentFolder.id)) return parentFolder;
        const existingSub = workingFolders.find(
          (f) =>
            (f.parentId || null) === parentFolder.id &&
            f.name.toLowerCase() === cleanSub.toLowerCase()
        );
        if (existingSub) return existingSub;
        const subId = toSafeDocId(
          `fld_${Date.now()}_${workingFolders.length}_${Math.random().toString(36).slice(2, 6)}`
        );
        const createdSub: PortfolioFolder = {
          id: subId,
          name: cleanSub,
          isPile: parentFolder.isPile,
          isDefault: false,
          parentId: parentFolder.id,
          createdAt: new Date().toISOString(),
        };
        workingFolders.push(createdSub);
        onNewFolder?.(createdSub);
        return createdSub;
      };

      if (activeUid) {
        const batch = writeBatch(db);
        const workingFolders = [...folders];
        const createdFolderIds = new Set<string>();
        const existingMap = new Map<string, PortfolioItem>();
        for (const p of portfolio) {
          existingMap.set(`${p.variantId}|${p.edition}|${p.folderId}`, p);
        }

        const writeFolderDoc = (folder: PortfolioFolder) => {
          if (createdFolderIds.has(folder.id)) return;
          createdFolderIds.add(folder.id);
          batch.set(doc(db, 'users', activeUid, 'folders', folder.id), {
            id: folder.id,
            ownerId: activeUid,
            name: folder.name,
            isPile: folder.isPile,
            isDefault: false,
            parentId: folder.parentId ?? null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        };

        for (const entry of validEntries.slice(0, 150)) {
          let targetFolder = entry.folderId
            ? workingFolders.find((f) => f.id === entry.folderId)
            : undefined;
          if (!targetFolder && entry.binder && entry.binder.trim()) {
            const clean = sanitizeStr(entry.binder, 60);
            targetFolder = workingFolders.find(
              (f) => !f.parentId && f.name.toLowerCase() === clean.toLowerCase()
            );
            if (!targetFolder && clean.toLowerCase() !== 'unfoldered') {
              const fid = toSafeDocId(`fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
              targetFolder = {
                id: fid,
                name: clean,
                isPile: Boolean(entry.isPileFolder),
                isDefault: false,
                parentId: null,
                createdAt: new Date().toISOString(),
              };
              workingFolders.push(targetFolder);
              writeFolderDoc(targetFolder);
            }
          }
          if (!targetFolder) {
            targetFolder =
              workingFolders.find((f) => f.id === DEFAULT_FOLDER_ID) || createDefaultFolder();
          }

          targetFolder = resolveSubfolder(
            targetFolder,
            entry.subfolderName,
            workingFolders,
            writeFolderDoc
          );

          const key = `${entry.variantId}|${entry.edition}|${targetFolder.id}`;
          const existing = existingMap.get(key);
          const qty = clamp(Math.round(entry.quantity || 1), 1, 999);
          const buyIdr = Math.max(0, Math.round(entry.buyPriceIdr || 0));

          if (existing) {
            const nextQty = clamp(existing.quantity + qty, 1, 999);
            existing.quantity = nextQty;
            batch.update(doc(db, 'users', activeUid, 'portfolio', existing.id), {
              quantity: nextQty,
              updatedAt: serverTimestamp(),
            });
          } else {
            const newId = toSafeDocId(`item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
            const created: PortfolioItem = {
              id: newId,
              variantId: sanitizeStr(entry.variantId, 80),
              edition: entry.edition,
              quantity: qty,
              buyPriceIdr: buyIdr,
              folderId: targetFolder.id,
              binder: sanitizeStr(targetFolder.name, 60, 'Unfoldered'),
              addedAt: new Date().toISOString(),
              notes: '',
            };
            existingMap.set(key, created);
            batch.set(doc(db, 'users', activeUid, 'portfolio', newId), {
              id: newId,
              ownerId: activeUid,
              variantId: created.variantId,
              edition: created.edition,
              quantity: created.quantity,
              buyPriceIdr: created.buyPriceIdr,
              folderId: created.folderId,
              binder: created.binder,
              notes: '',
              addedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }

        batch
          .commit()
          .catch((err) => handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/portfolio`));
        return;
      }

      setLocalState((prev) => {
        const nextFolders = [...prev.folders];
        const next = [...prev.portfolio];

        for (const entry of validEntries) {
          let targetFolder = entry.folderId
            ? nextFolders.find((f) => f.id === entry.folderId)
            : undefined;

          if (!targetFolder && entry.binder && entry.binder.trim()) {
            const clean = sanitizeStr(entry.binder, 60);
            targetFolder = nextFolders.find(
              (f) => !f.parentId && f.name.toLowerCase() === clean.toLowerCase()
            );
            if (!targetFolder && clean.toLowerCase() !== 'unfoldered') {
              targetFolder = {
                id: toSafeDocId(`fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
                name: clean,
                isPile: Boolean(entry.isPileFolder),
                isDefault: false,
                parentId: null,
                createdAt: new Date().toISOString(),
              };
              nextFolders.push(targetFolder);
            }
          }

          if (!targetFolder) {
            targetFolder =
              nextFolders.find((f) => f.id === DEFAULT_FOLDER_ID) || createDefaultFolder();
          }

          targetFolder = resolveSubfolder(targetFolder, entry.subfolderName, nextFolders);

          const idx = next.findIndex(
            (i) =>
              i.variantId === entry.variantId &&
              i.edition === entry.edition &&
              i.folderId === targetFolder!.id
          );
          if (idx >= 0) {
            next[idx] = {
              ...next[idx],
              quantity: clamp(next[idx].quantity + entry.quantity, 1, 999),
            };
          } else {
            next.unshift({
              id: toSafeDocId(`item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
              variantId: entry.variantId,
              edition: entry.edition,
              quantity: clamp(Math.round(entry.quantity || 1), 1, 999),
              buyPriceIdr: Math.max(0, Math.round(entry.buyPriceIdr || 0)),
              folderId: targetFolder.id,
              binder: targetFolder.name,
              addedAt: new Date().toISOString(),
            });
          }
        }
        return { ...prev, folders: nextFolders, portfolio: next };
      });
    },
    [activeUid, folders, portfolio, variantMap]
  );

  // Import cards from a source folder (e.g. Support Staples) into a target deck folder, optionally with duplicate-checked custom quantities
  const importFolderCards = useCallback(
    async (
      sourceFolderId: string,
      targetFolderId: string,
      customEntries?: Array<{
        variantId: string;
        edition: CardEdition;
        quantity: number;
        buyPriceIdr: number;
        notes?: string;
      }>
    ): Promise<number> => {
      if (!sourceFolderId || !targetFolderId || sourceFolderId === targetFolderId) return 0;
      const targetFolder = folders.find((f) => f.id === targetFolderId);
      if (!targetFolder) return 0;
      const sourceCards = customEntries
        ? customEntries.filter((e) => e.quantity > 0)
        : portfolio.filter((item) => item.folderId === sourceFolderId);
      if (sourceCards.length === 0) return 0;

      const safeBinder = sanitizeStr(targetFolder.name, 60, 'Folder');

      if (activeUid) {
        const batch = writeBatch(db);
        const existingInTarget = new Map<string, PortfolioItem>();
        for (const item of portfolio) {
          if (item.folderId === targetFolderId) {
            existingInTarget.set(`${item.variantId}|${item.edition}`, item);
          }
        }

        let addedCount = 0;
        let cardIdx = 0;
        for (const src of sourceCards) {
          cardIdx++;
          const key = `${src.variantId}|${src.edition}`;
          const existing = existingInTarget.get(key);
          if (existing) {
            const mergedQty = clamp(existing.quantity + src.quantity, 1, 999);
            const weightedBuy = Math.round(
              (existing.buyPriceIdr * existing.quantity + src.buyPriceIdr * src.quantity) / mergedQty
            );
            batch.update(doc(db, 'users', activeUid, 'portfolio', existing.id), {
              quantity: mergedQty,
              buyPriceIdr: weightedBuy,
              updatedAt: serverTimestamp(),
            });
            existing.quantity = mergedQty;
          } else {
            const newId = toSafeDocId(`item_${Date.now()}_${cardIdx}_${Math.random().toString(36).slice(2, 6)}`);
            const created: PortfolioItem = {
              id: newId,
              variantId: src.variantId,
              edition: src.edition,
              quantity: src.quantity,
              buyPriceIdr: src.buyPriceIdr,
              folderId: targetFolderId,
              binder: safeBinder,
              addedAt: new Date().toISOString(),
              notes: src.notes || '',
            };
            existingInTarget.set(key, created);
            batch.set(doc(db, 'users', activeUid, 'portfolio', newId), {
              id: newId,
              ownerId: activeUid,
              variantId: created.variantId,
              edition: created.edition,
              quantity: created.quantity,
              buyPriceIdr: created.buyPriceIdr,
              folderId: targetFolderId,
              binder: safeBinder,
              notes: created.notes || '',
              addedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          addedCount += src.quantity;
        }

        const existingImported = targetFolder.importedFolderIds || [];
        if (!existingImported.includes(sourceFolderId)) {
          const nextImported = [...existingImported, sourceFolderId].slice(0, 20);
          batch.update(doc(db, 'users', activeUid, 'folders', targetFolderId), {
            importedFolderIds: nextImported,
            updatedAt: serverTimestamp(),
          });
        }

        await batch
          .commit()
          .catch((err) => handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/portfolio`));
        return addedCount;
      }

      let addedCount = 0;
      setLocalState((prev) => {
        const next = [...prev.portfolio];
        const destByKey = new Map<string, number>();
        for (let i = 0; i < next.length; i++) {
          if (next[i].folderId === targetFolderId) {
            destByKey.set(`${next[i].variantId}|${next[i].edition}`, i);
          }
        }

        for (const src of sourceCards) {
          const key = `${src.variantId}|${src.edition}`;
          const existingIdx = destByKey.get(key);
          if (existingIdx !== undefined) {
            const dest = next[existingIdx];
            const mergedQty = clamp(dest.quantity + src.quantity, 1, 999);
            const weightedBuy = Math.round(
              (dest.buyPriceIdr * dest.quantity + src.buyPriceIdr * src.quantity) / mergedQty
            );
            next[existingIdx] = { ...dest, quantity: mergedQty, buyPriceIdr: weightedBuy };
          } else {
            const newId = toSafeDocId(`item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
            destByKey.set(key, next.length);
            next.push({
              id: newId,
              variantId: src.variantId,
              edition: src.edition,
              quantity: src.quantity,
              buyPriceIdr: src.buyPriceIdr,
              folderId: targetFolderId,
              binder: safeBinder,
              addedAt: new Date().toISOString(),
              notes: src.notes || '',
            });
          }
          addedCount += src.quantity;
        }

        const existingImported = targetFolder.importedFolderIds || [];
        const nextFolders = prev.folders.map((f) => {
          if (f.id !== targetFolderId) return f;
          if (existingImported.includes(sourceFolderId)) return f;
          return {
            ...f,
            importedFolderIds: [...existingImported, sourceFolderId].slice(0, 20),
          };
        });

        return { ...prev, folders: nextFolders, portfolio: next };
      });

      return addedCount;
    },
    [activeUid, folders, portfolio]
  );

  // Per-Folder Wishlist CRUD (each folder has its own independent wishlist & copy count!)
  const toggleWishlist = useCallback(
    (
      variantId: string,
      edition: CardEdition = 'JP',
      folderId: string = DEFAULT_FOLDER_ID,
      quantity = 1,
      targetPriceIdr: number | null = null
    ) => {
      const targetFolderId = folders.some((f) => f.id === folderId)
        ? folderId
        : DEFAULT_FOLDER_ID;
      const existing = wishlist.find(
        (w) =>
          w.variantId === variantId &&
          w.folderId === targetFolderId &&
          w.edition === edition
      );
      if (!existing) {
        const matchedVariant = variantMap.get(variantId);
        if (matchedVariant && !isVariantAvailableInEdition(matchedVariant, edition)) {
          return;
        }
      }
      const safeQty = clamp(Math.round(quantity || 1), 1, 50);

      if (activeUid) {
        const wid = existing?.id || makeWishlistDocId(targetFolderId, variantId, edition);
        const path = `users/${activeUid}/wishlist/${wid}`;
        if (existing) {
          deleteDoc(doc(db, 'users', activeUid, 'wishlist', wid)).catch((err) =>
            handleFirestoreError(err, OperationType.DELETE, path)
          );
        } else {
          setDoc(doc(db, 'users', activeUid, 'wishlist', wid), {
            id: wid,
            ownerId: activeUid,
            variantId: sanitizeStr(variantId, 80),
            folderId: targetFolderId,
            edition,
            quantity: safeQty,
            targetPriceIdr:
              typeof targetPriceIdr === 'number' ? Math.max(0, Math.round(targetPriceIdr)) : null,
            notes: '',
            addedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch((err) => handleFirestoreError(err, OperationType.CREATE, path));
        }
        return;
      }

      setLocalState((prev) => {
        const exists = prev.wishlist.some(
          (w) =>
            w.variantId === variantId &&
            w.folderId === targetFolderId &&
            w.edition === edition
        );
        if (exists) {
          return {
            ...prev,
            wishlist: prev.wishlist.filter(
              (w) =>
                !(
                  w.variantId === variantId &&
                  w.folderId === targetFolderId &&
                  w.edition === edition
                )
            ),
          };
        }
        const item: WishlistItem = {
          id: makeWishlistDocId(targetFolderId, variantId, edition),
          variantId,
          folderId: targetFolderId,
          edition,
          quantity: safeQty,
          targetPriceIdr,
          addedAt: new Date().toISOString(),
        };
        return { ...prev, wishlist: [item, ...prev.wishlist] };
      });
    },
    [activeUid, wishlist, folders, variantMap]
  );

  // Add or increment multiple copies of cards into specific folders (optionally creating a new folder atomically)
  const upsertWishlistCards = useCallback(
    (
      entries: Array<{
        variantId: string;
        edition: CardEdition;
        quantity: number;
        folderId?: string;
        subfolderName?: string;
        targetPriceIdr?: number | null;
      }>,
      newFolder?: { name: string; isPile?: boolean }
    ) => {
      const validEntries = entries.filter((entry) => {
        const matched = variantMap.get(entry.variantId);
        return !matched || isVariantAvailableInEdition(matched, entry.edition);
      });
      if (validEntries.length === 0) return;

      const createdFolderId = newFolder
        ? toSafeDocId(`fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
        : null;
      const createdFolderName = newFolder
        ? sanitizeStr(newFolder.name, 60, 'Imported Deck')
        : '';

      const resolveWishSubfolder = (
        baseFolderId: string,
        rawSubName: string | undefined,
        workingFolders: PortfolioFolder[],
        onNewSub?: (folder: PortfolioFolder) => void
      ): string => {
        const cleanSub = rawSubName ? sanitizeStr(rawSubName, 60) : '';
        if (!cleanSub || isDefaultFolderId(baseFolderId)) return baseFolderId;
        const existingSub = workingFolders.find(
          (f) =>
            (f.parentId || null) === baseFolderId &&
            f.name.toLowerCase() === cleanSub.toLowerCase()
        );
        if (existingSub) return existingSub.id;
        const subId = toSafeDocId(
          `fld_${Date.now()}_${workingFolders.length}_${Math.random().toString(36).slice(2, 6)}`
        );
        const baseFolder = workingFolders.find((f) => f.id === baseFolderId);
        const createdSub: PortfolioFolder = {
          id: subId,
          name: cleanSub,
          isPile: baseFolder ? baseFolder.isPile : false,
          isDefault: false,
          parentId: baseFolderId,
          createdAt: new Date().toISOString(),
        };
        workingFolders.push(createdSub);
        onNewSub?.(createdSub);
        return subId;
      };

      if (activeUid) {
        const batch = writeBatch(db);
        const workingFolders: PortfolioFolder[] = [...folders];
        const createdFolderIds = new Set<string>();
        if (createdFolderId && newFolder) {
          const rootFolder: PortfolioFolder = {
            id: createdFolderId,
            name: createdFolderName,
            isPile: Boolean(newFolder.isPile),
            isDefault: false,
            parentId: null,
            createdAt: new Date().toISOString(),
          };
          workingFolders.push(rootFolder);
          createdFolderIds.add(createdFolderId);
          batch.set(doc(db, 'users', activeUid, 'folders', createdFolderId), {
            id: createdFolderId,
            ownerId: activeUid,
            name: createdFolderName,
            isPile: Boolean(newFolder.isPile),
            isDefault: false,
            parentId: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const writeSubfolderDoc = (sub: PortfolioFolder) => {
          if (createdFolderIds.has(sub.id)) return;
          createdFolderIds.add(sub.id);
          batch.set(doc(db, 'users', activeUid, 'folders', sub.id), {
            id: sub.id,
            ownerId: activeUid,
            name: sub.name,
            isPile: sub.isPile,
            isDefault: false,
            parentId: sub.parentId ?? null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        };

        const existingByKey = new Map(
          wishlist.map((w) => [`${w.folderId}::${w.variantId}::${w.edition}`, { ...w }])
        );

        // Pre-aggregate entries by (folderId, variantId, edition) so each doc is written at most once per batch
        const groupedEntries = new Map<
          string,
          {
            folderId: string;
            variantId: string;
            edition: CardEdition;
            addQty: number;
            targetPriceIdr: number | null;
          }
        >();

        for (const entry of validEntries.slice(0, 100)) {
          const cleanVariantId = sanitizeStr(entry.variantId, 80);
          if (!cleanVariantId) continue;
          const baseFolderId = createdFolderId
            ? createdFolderId
            : entry.folderId && workingFolders.some((f) => f.id === entry.folderId)
            ? entry.folderId
            : DEFAULT_FOLDER_ID;
          const resolvedFolderId = resolveWishSubfolder(
            baseFolderId,
            entry.subfolderName,
            workingFolders,
            writeSubfolderDoc
          );
          const cleanEdition = sanitizeEdition(entry.edition);
          const key = `${resolvedFolderId}::${cleanVariantId}::${cleanEdition}`;
          const addQty = clamp(Math.round(entry.quantity || 1), 1, 50);
          const prev = groupedEntries.get(key);
          if (prev) {
            prev.addQty = clamp(prev.addQty + addQty, 1, 50);
          } else {
            groupedEntries.set(key, {
              folderId: resolvedFolderId,
              variantId: cleanVariantId,
              edition: cleanEdition,
              addQty,
              targetPriceIdr:
                typeof entry.targetPriceIdr === 'number' && Number.isFinite(entry.targetPriceIdr)
                  ? clamp(Math.round(entry.targetPriceIdr), 0, 10000000000)
                  : null,
            });
          }
        }

        for (const [key, entry] of groupedEntries.entries()) {
          const existing = existingByKey.get(key);
          const wid = existing?.id || makeWishlistDocId(entry.folderId, entry.variantId, entry.edition);

          if (existing) {
            const nextQty = clamp((existing.quantity || 1) + entry.addQty, 1, 50);
            batch.update(doc(db, 'users', activeUid, 'wishlist', wid), {
              quantity: nextQty,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(doc(db, 'users', activeUid, 'wishlist', wid), {
              id: wid,
              ownerId: activeUid,
              variantId: entry.variantId,
              folderId: entry.folderId,
              edition: entry.edition,
              quantity: entry.addQty,
              targetPriceIdr: entry.targetPriceIdr,
              notes: '',
              addedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }

        batch
          .commit()
          .catch((err) => handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/wishlist`));
        return;
      }

      setLocalState((prev) => {
        const nextFolders: PortfolioFolder[] = createdFolderId
          ? [
              ...prev.folders,
              {
                id: createdFolderId,
                name: createdFolderName,
                isPile: Boolean(newFolder?.isPile),
                isDefault: false,
                parentId: null,
                createdAt: new Date().toISOString(),
              },
            ]
          : [...prev.folders];
        const nextWishlist = [...prev.wishlist];
        for (const entry of validEntries) {
          const addQty = clamp(Math.round(entry.quantity || 1), 1, 50);
          const baseFolderId = createdFolderId
            ? createdFolderId
            : entry.folderId && nextFolders.some((f) => f.id === entry.folderId)
            ? entry.folderId
            : DEFAULT_FOLDER_ID;
          const resolvedFolderId = resolveWishSubfolder(
            baseFolderId,
            entry.subfolderName,
            nextFolders
          );
          const idx = nextWishlist.findIndex(
            (w) =>
              w.variantId === entry.variantId &&
              w.folderId === resolvedFolderId &&
              w.edition === entry.edition
          );
          if (idx >= 0) {
            const cur = nextWishlist[idx];
            nextWishlist[idx] = {
              ...cur,
              quantity: clamp((cur.quantity || 1) + addQty, 1, 50),
            };
          } else {
            nextWishlist.unshift({
              id: makeWishlistDocId(resolvedFolderId, entry.variantId, entry.edition),
              variantId: entry.variantId,
              folderId: resolvedFolderId,
              edition: entry.edition,
              quantity: addQty,
              targetPriceIdr: entry.targetPriceIdr ?? null,
              addedAt: new Date().toISOString(),
            });
          }
        }
        return { ...prev, folders: nextFolders, wishlist: nextWishlist };
      });
    },
    [activeUid, wishlist, folders, variantMap]
  );

  // Move a wishlist entry from its current folder to another folder (merging quantities if target already has this card)
  const moveWishlistItemToFolder = useCallback(
    (wishlistId: string, targetFolderId: string) => {
      if (!folders.some((f) => f.id === targetFolderId)) return;
      const source = wishlist.find((w) => w.id === wishlistId);
      if (!source || source.folderId === targetFolderId) return;

      const existingTarget = wishlist.find(
        (w) =>
          w.folderId === targetFolderId &&
          w.variantId === source.variantId &&
          w.edition === source.edition
      );

      if (activeUid) {
        const batch = writeBatch(db);
        if (existingTarget) {
          const mergedQty = clamp((existingTarget.quantity || 1) + (source.quantity || 1), 1, 50);
          batch.update(doc(db, 'users', activeUid, 'wishlist', existingTarget.id), {
            quantity: mergedQty,
            updatedAt: serverTimestamp(),
          });
          batch.delete(doc(db, 'users', activeUid, 'wishlist', source.id));
        } else {
          const nextId = makeWishlistDocId(targetFolderId, source.variantId, source.edition);
          batch.set(doc(db, 'users', activeUid, 'wishlist', nextId), {
            id: nextId,
            ownerId: activeUid,
            variantId: sanitizeStr(source.variantId, 80),
            folderId: targetFolderId,
            edition: source.edition,
            quantity: clamp(Math.round(source.quantity || 1), 1, 50),
            targetPriceIdr:
              typeof source.targetPriceIdr === 'number'
                ? Math.max(0, Math.round(source.targetPriceIdr))
                : null,
            notes: sanitizeStr(source.notes || '', 300),
            addedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.delete(doc(db, 'users', activeUid, 'wishlist', source.id));
        }
        batch
          .commit()
          .catch((err) => handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/wishlist`));
        return;
      }

      setLocalState((prev) => {
        const withoutSource = prev.wishlist.filter((w) => w.id !== wishlistId);
        const targetIdx = withoutSource.findIndex(
          (w) =>
            w.folderId === targetFolderId &&
            w.variantId === source.variantId &&
            w.edition === source.edition
        );
        if (targetIdx >= 0) {
          withoutSource[targetIdx] = {
            ...withoutSource[targetIdx],
            quantity: clamp(
              (withoutSource[targetIdx].quantity || 1) + (source.quantity || 1),
              1,
              50
            ),
          };
        } else {
          withoutSource.unshift({
            ...source,
            id: makeWishlistDocId(targetFolderId, source.variantId, source.edition),
            folderId: targetFolderId,
          });
        }
        return { ...prev, wishlist: withoutSource };
      });
    },
    [activeUid, folders, wishlist]
  );

  // Copy/split a wishlisted card into another folder with its own independent quantity
  const duplicateWishlistItemToFolder = useCallback(
    (wishlistId: string, targetFolderId: string, quantity?: number) => {
      if (!folders.some((f) => f.id === targetFolderId)) return;
      const source = wishlist.find((w) => w.id === wishlistId);
      if (!source) return;
      upsertWishlistCards([
        {
          variantId: source.variantId,
          edition: source.edition,
          quantity: clamp(Math.round(quantity ?? source.quantity ?? 1), 1, 50),
          folderId: targetFolderId,
          targetPriceIdr: source.targetPriceIdr,
        },
      ]);
    },
    [folders, wishlist, upsertWishlistCards]
  );

  const updateWishlistItem = useCallback(
    (wishlistId: string, patch: Partial<Omit<WishlistItem, 'id' | 'variantId'>>) => {
      const existing = wishlist.find((w) => w.id === wishlistId);
      if (!existing) return;

      if (patch.folderId && patch.folderId !== existing.folderId) {
        moveWishlistItemToFolder(wishlistId, patch.folderId);
        return;
      }

      const nextQty =
        patch.quantity !== undefined
          ? Math.round(patch.quantity)
          : existing.quantity || 1;

      if (activeUid) {
        const prevPending = pendingWishlistWritesRef.current.get(existing.id);
        const mergedBase: WishlistItem = prevPending
          ? { ...existing, ...prevPending.patch }
          : existing;
        const resolvedQty =
          patch.quantity !== undefined
            ? Math.round(patch.quantity)
            : mergedBase.quantity || 1;
        const path = `users/${activeUid}/wishlist/${existing.id}`;

        if (prevPending?.timer) {
          clearTimeout(prevPending.timer);
        }

        if (resolvedQty <= 0) {
          pendingWishlistWritesRef.current.delete(existing.id);
          setCloudWishlist((prev) =>
            prev ? prev.filter((item) => item.id !== existing.id) : prev
          );
          deleteDoc(doc(db, 'users', activeUid, 'wishlist', existing.id)).catch((err) =>
            handleFirestoreError(err, OperationType.DELETE, path)
          );
          return;
        }

        const nextValues: Partial<Omit<WishlistItem, 'id' | 'variantId'>> = {
          edition: patch.edition ?? mergedBase.edition,
          quantity: clamp(resolvedQty, 1, 50),
          targetPriceIdr:
            patch.targetPriceIdr !== undefined
              ? patch.targetPriceIdr === null
                ? null
                : clamp(Math.round(patch.targetPriceIdr), 0, 10000000000)
              : mergedBase.targetPriceIdr,
          notes: sanitizeStr(patch.notes ?? mergedBase.notes ?? '', 300),
        };

        // Update UI optimistically right away so rapid +/- or target price edits never bounce
        setCloudWishlist((prev) =>
          prev
            ? prev.map((item) => (item.id === existing.id ? { ...item, ...nextValues } : item))
            : prev
        );

        const nextVersion = (prevPending?.version ?? 0) + 1;
        const timer = setTimeout(() => {
          updateDoc(doc(db, 'users', activeUid, 'wishlist', existing.id), {
            ...nextValues,
            updatedAt: serverTimestamp(),
          })
            .then(() => {
              const latest = pendingWishlistWritesRef.current.get(existing.id);
              if (latest && latest.version === nextVersion) {
                pendingWishlistWritesRef.current.delete(existing.id);
              }
            })
            .catch((err) => {
              pendingWishlistWritesRef.current.delete(existing.id);
              handleFirestoreError(err, OperationType.UPDATE, path);
            });
        }, 320);

        pendingWishlistWritesRef.current.set(existing.id, {
          patch: nextValues,
          timer,
          version: nextVersion,
        });
        return;
      }

      setLocalState((prev) => ({
        ...prev,
        wishlist:
          nextQty <= 0
            ? prev.wishlist.filter((w) => w.id !== wishlistId)
            : prev.wishlist.map((w) =>
                w.id === wishlistId
                  ? {
                      ...w,
                      ...patch,
                      quantity: clamp(nextQty, 1, 50),
                    }
                  : w
              ),
      }));
    },
    [activeUid, wishlist, moveWishlistItemToFolder]
  );

  const removeWishlistItem = useCallback(
    (wishlistId: string) => {
      const existing = wishlist.find((w) => w.id === wishlistId);
      if (!existing) return;

      if (activeUid) {
        const pending = pendingWishlistWritesRef.current.get(existing.id);
        if (pending?.timer) clearTimeout(pending.timer);
        pendingWishlistWritesRef.current.delete(existing.id);
        setCloudWishlist((prev) => (prev ? prev.filter((item) => item.id !== existing.id) : prev));
        const path = `users/${activeUid}/wishlist/${existing.id}`;
        deleteDoc(doc(db, 'users', activeUid, 'wishlist', existing.id)).catch((err) =>
          handleFirestoreError(err, OperationType.DELETE, path)
        );
        return;
      }

      setLocalState((prev) => ({
        ...prev,
        wishlist: prev.wishlist.filter((w) => w.id !== wishlistId),
      }));
    },
    [activeUid, wishlist]
  );

  // Market inline quantity editor: sets wishlisted copies (total or scoped to a single edition) cleanly
  const setCardWishlistQuantity = useCallback(
    (
      variant: CardVariant,
      nextQuantity: number,
      preferredEdition?: CardEdition,
      editionScoped = false
    ) => {
      const target = clamp(Math.floor(Number.isFinite(nextQuantity) ? nextQuantity : 0), 0, 50);
      const matching = wishlist
        .filter(
          (w) =>
            w.variantId === variant.id &&
            (!editionScoped || !preferredEdition || w.edition === preferredEdition)
        )
        .sort((a, b) => {
          const aUnf = a.folderId === DEFAULT_FOLDER_ID ? 0 : 1;
          const bUnf = b.folderId === DEFAULT_FOLDER_ID ? 0 : 1;
          return aUnf - bUnf;
        });

      const currentTotal = matching.reduce((sum, w) => sum + Math.max(1, w.quantity || 1), 0);
      if (target === currentTotal) return;

      if (target === 0) {
        for (const w of matching) {
          removeWishlistItem(w.id);
        }
        return;
      }

      if (matching.length === 0) {
        const ed: CardEdition =
          preferredEdition ?? (localState.preferredLang === 'en' ? 'EN' : 'JP');
        if (!isVariantAvailableInEdition(variant, ed)) {
          return;
        }
        const wid = makeWishlistDocId(DEFAULT_FOLDER_ID, variant.id, ed);
        if (activeUid) {
          const batch = writeBatch(db);
          if (!folders.some((f) => f.id === DEFAULT_FOLDER_ID)) {
            const defFolder = createDefaultFolder();
            batch.set(doc(db, 'users', activeUid, 'folders', defFolder.id), {
              id: defFolder.id,
              ownerId: activeUid,
              name: defFolder.name,
              isPile: defFolder.isPile,
              isDefault: defFolder.isDefault,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          batch.set(doc(db, 'users', activeUid, 'wishlist', wid), {
            id: wid,
            ownerId: activeUid,
            variantId: sanitizeStr(variant.id, 80),
            folderId: DEFAULT_FOLDER_ID,
            edition: ed,
            quantity: target,
            targetPriceIdr: null,
            notes: '',
            addedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          // Optimistically add so rapid + taps increment cleanly before snapshot round-trip
          setCloudWishlist((prev) => {
            const nextItem: WishlistItem = {
              id: wid,
              variantId: variant.id,
              folderId: DEFAULT_FOLDER_ID,
              edition: ed,
              quantity: target,
              targetPriceIdr: null,
              addedAt: new Date().toISOString(),
              notes: '',
            };
            if (!prev) return [nextItem];
            if (prev.some((w) => w.id === wid)) {
              return prev.map((w) => (w.id === wid ? { ...w, quantity: target } : w));
            }
            return [nextItem, ...prev];
          });
          batch
            .commit()
            .catch((err) => handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/wishlist/${wid}`));
          return;
        }

        setLocalState((prev) => {
          const existingIdx = prev.wishlist.findIndex((w) => w.id === wid);
          if (existingIdx >= 0) {
            const next = [...prev.wishlist];
            next[existingIdx] = { ...next[existingIdx], quantity: target };
            return { ...prev, wishlist: next };
          }
          const created: WishlistItem = {
            id: wid,
            variantId: variant.id,
            folderId: DEFAULT_FOLDER_ID,
            edition: ed,
            quantity: target,
            targetPriceIdr: null,
            addedAt: new Date().toISOString(),
          };
          return { ...prev, wishlist: [created, ...prev.wishlist] };
        });
        return;
      }

      if (target > currentTotal) {
        const delta = target - currentTotal;
        const primary = matching[0];
        updateWishlistItem(primary.id, {
          quantity: clamp((primary.quantity || 1) + delta, 1, 50),
        });
        return;
      }

      let toRemove = currentTotal - target;
      for (const w of matching) {
        if (toRemove <= 0) break;
        const curQty = Math.max(1, w.quantity || 1);
        if (curQty <= toRemove) {
          toRemove -= curQty;
          removeWishlistItem(w.id);
        } else {
          updateWishlistItem(w.id, { quantity: curQty - toRemove });
          toRemove = 0;
        }
      }
    },
    [
      activeUid,
      folders,
      wishlist,
      localState.preferredLang,
      updateWishlistItem,
      removeWishlistItem,
    ]
  );

  // Move `count` copies from a specific folder's Wishlist entry into that folder's owned Portfolio
  const acquireWishlistCopies = useCallback(
    (
      wishlistItem: WishlistItem,
      variant: CardVariant,
      unitPriceIdr: number,
      count: number
    ) => {
      const qtyToAcquire = clamp(Math.round(count || 1), 1, 50);
      const targetFolderId = folders.some((f) => f.id === wishlistItem.folderId)
        ? wishlistItem.folderId
        : DEFAULT_FOLDER_ID;

      addToPortfolio({
        variantId: variant.id,
        edition: wishlistItem.edition,
        condition: 'Raw NM',
        quantity: qtyToAcquire,
        buyPriceIdr: unitPriceIdr,
        folderId: targetFolderId,
      });

      const remaining = (wishlistItem.quantity || 1) - qtyToAcquire;
      if (remaining <= 0) {
        removeWishlistItem(wishlistItem.id);
      } else {
        updateWishlistItem(wishlistItem.id, { quantity: remaining });
      }
    },
    [folders, addToPortfolio, removeWishlistItem, updateWishlistItem]
  );

  const captureCollectionSnapshot = useCallback((): CollectionSnapshot => {
    return {
      folders: folders.map((f) => ({
        ...f,
        ...(Array.isArray(f.importedFolderIds)
          ? { importedFolderIds: [...f.importedFolderIds] }
          : {}),
      })),
      portfolio: portfolio.map((p) => ({ ...p })),
      wishlist: wishlist.map((w) => ({ ...w })),
    };
  }, [folders, portfolio, wishlist]);

  const restoreCollectionSnapshot = useCallback(
    async (snap: CollectionSnapshot): Promise<boolean> => {
      for (const pending of pendingPortfolioWritesRef.current.values()) {
        if (pending.timer) clearTimeout(pending.timer);
      }
      pendingPortfolioWritesRef.current.clear();
      for (const pending of pendingWishlistWritesRef.current.values()) {
        if (pending.timer) clearTimeout(pending.timer);
      }
      pendingWishlistWritesRef.current.clear();

      if (!activeUid) {
        setLocalState((prev) => ({
          ...prev,
          folders: snap.folders.map((f) => ({ ...f })),
          portfolio: snap.portfolio.map((p) => ({ ...p })),
          wishlist: snap.wishlist.map((w) => ({ ...w })),
        }));
        return true;
      }

      const curFoldersMap = new Map(folders.map((f) => [f.id, f]));
      const curPortfolioMap = new Map(portfolio.map((p) => [p.id, p]));
      const curWishlistMap = new Map(wishlist.map((w) => [w.id, w]));

      const snapFoldersMap = new Map(snap.folders.map((f) => [f.id, f]));
      const snapPortfolioMap = new Map(snap.portfolio.map((p) => [p.id, p]));
      const snapWishlistMap = new Map(snap.wishlist.map((w) => [w.id, w]));

      setCloudFolders(snap.folders);
      setCloudPortfolio(snap.portfolio);
      setCloudWishlist(snap.wishlist);

      try {
        type OpFn = (batch: ReturnType<typeof writeBatch>) => void;
        const commitOps = async (ops: OpFn[]) => {
          for (let i = 0; i < ops.length; i += 360) {
            const batch = writeBatch(db);
            for (const op of ops.slice(i, i + 360)) {
              op(batch);
            }
            await batch.commit();
          }
        };

        // Phase 1: Re-create or update snapshot folders first so folder existence checks pass
        const folderWriteOps: OpFn[] = [];
        for (const sf of snap.folders) {
          const cf = curFoldersMap.get(sf.id);
          const cleanName = sanitizeStr(sf.name, 60, 'Folder');
          if (!cf) {
            folderWriteOps.push((batch) => {
              batch.set(doc(db, 'users', activeUid, 'folders', sf.id), {
                id: sf.id,
                ownerId: activeUid,
                name: cleanName,
                isPile: Boolean(sf.isPile),
                isDefault: Boolean(sf.isDefault),
                parentId: sf.parentId ?? null,
                ...(typeof sf.sortOrder === 'number'
                  ? { sortOrder: Math.max(0, Math.round(sf.sortOrder)) }
                  : {}),
                ...(sf.cardSortMode ? { cardSortMode: sf.cardSortMode } : {}),
                excludeFromValuation: Boolean(sf.excludeFromValuation),
                ...(Array.isArray(sf.importedFolderIds)
                  ? { importedFolderIds: sf.importedFolderIds.slice(0, 20) }
                  : {}),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
          } else if (
            cf.name !== sf.name ||
            cf.isPile !== sf.isPile ||
            (cf.parentId ?? null) !== (sf.parentId ?? null) ||
            cf.sortOrder !== sf.sortOrder ||
            cf.cardSortMode !== sf.cardSortMode ||
            Boolean(cf.excludeFromValuation) !== Boolean(sf.excludeFromValuation) ||
            JSON.stringify(cf.importedFolderIds || []) !== JSON.stringify(sf.importedFolderIds || [])
          ) {
            folderWriteOps.push((batch) => {
              batch.update(doc(db, 'users', activeUid, 'folders', sf.id), {
                ...(isDefaultFolderId(sf.id)
                  ? {}
                  : { name: cleanName, parentId: sf.parentId ?? null }),
                isPile: Boolean(sf.isPile),
                ...(typeof sf.sortOrder === 'number'
                  ? { sortOrder: Math.max(0, Math.round(sf.sortOrder)) }
                  : {}),
                ...(sf.cardSortMode ? { cardSortMode: sf.cardSortMode } : {}),
                excludeFromValuation: Boolean(sf.excludeFromValuation),
                ...(Array.isArray(sf.importedFolderIds)
                  ? { importedFolderIds: sf.importedFolderIds.slice(0, 20) }
                  : {}),
                updatedAt: serverTimestamp(),
              });
            });
          }
        }
        if (folderWriteOps.length > 0) {
          await commitOps(folderWriteOps);
        }

        // Phase 2: Restore portfolio and wishlist items
        const itemOps: OpFn[] = [];
        for (const cp of portfolio) {
          if (!snapPortfolioMap.has(cp.id)) {
            itemOps.push((batch) => {
              batch.delete(doc(db, 'users', activeUid, 'portfolio', cp.id));
            });
          }
        }
        for (const sp of snap.portfolio) {
          const cp = curPortfolioMap.get(sp.id);
          const safeFolderId = snapFoldersMap.has(sp.folderId) ? sp.folderId : DEFAULT_FOLDER_ID;
          const safeBinder = sanitizeStr(
            snapFoldersMap.get(safeFolderId)?.name || sp.binder || 'Unfoldered',
            60,
            'Unfoldered'
          );
          const safeNotes = sanitizeStr(sp.notes || '', 300);
          const safeQty = clamp(Math.round(sp.quantity || 1), 1, 999);
          const safeBuy = clamp(Math.round(sp.buyPriceIdr || 0), 0, 10000000000);
          if (!cp) {
            itemOps.push((batch) => {
              batch.set(doc(db, 'users', activeUid, 'portfolio', sp.id), {
                id: sp.id,
                ownerId: activeUid,
                variantId: sanitizeStr(sp.variantId, 80),
                edition: sanitizeEdition(sp.edition),
                quantity: safeQty,
                buyPriceIdr: safeBuy,
                folderId: safeFolderId,
                binder: safeBinder,
                ...(typeof sp.sortOrder === 'number'
                  ? { sortOrder: clamp(Math.round(sp.sortOrder), 0, 100000) }
                  : {}),
                notes: safeNotes,
                addedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
          } else if (
            cp.edition !== sp.edition ||
            cp.quantity !== safeQty ||
            cp.buyPriceIdr !== safeBuy ||
            cp.folderId !== safeFolderId ||
            cp.binder !== safeBinder ||
            cp.sortOrder !== sp.sortOrder ||
            (cp.notes || '') !== safeNotes
          ) {
            itemOps.push((batch) => {
              batch.update(doc(db, 'users', activeUid, 'portfolio', sp.id), {
                edition: sanitizeEdition(sp.edition),
                quantity: safeQty,
                buyPriceIdr: safeBuy,
                folderId: safeFolderId,
                binder: safeBinder,
                ...(typeof sp.sortOrder === 'number'
                  ? { sortOrder: clamp(Math.round(sp.sortOrder), 0, 100000) }
                  : {}),
                notes: safeNotes,
                updatedAt: serverTimestamp(),
              });
            });
          }
        }

        for (const cw of wishlist) {
          if (!snapWishlistMap.has(cw.id)) {
            itemOps.push((batch) => {
              batch.delete(doc(db, 'users', activeUid, 'wishlist', cw.id));
            });
          }
        }
        for (const sw of snap.wishlist) {
          const cw = curWishlistMap.get(sw.id);
          const safeFolderId = snapFoldersMap.has(sw.folderId) ? sw.folderId : DEFAULT_FOLDER_ID;
          const safeQty = clamp(Math.round(sw.quantity || 1), 1, 50);
          const safeTarget =
            typeof sw.targetPriceIdr === 'number' && Number.isFinite(sw.targetPriceIdr)
              ? clamp(Math.round(sw.targetPriceIdr), 0, 10000000000)
              : null;
          const safeNotes = sanitizeStr(sw.notes || '', 300);
          if (!cw) {
            itemOps.push((batch) => {
              batch.set(doc(db, 'users', activeUid, 'wishlist', sw.id), {
                id: sw.id,
                ownerId: activeUid,
                variantId: sanitizeStr(sw.variantId, 80),
                folderId: safeFolderId,
                edition: sanitizeEdition(sw.edition),
                quantity: safeQty,
                targetPriceIdr: safeTarget,
                notes: safeNotes,
                addedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
          } else if (
            cw.folderId !== safeFolderId ||
            cw.edition !== sw.edition ||
            cw.quantity !== safeQty ||
            (cw.targetPriceIdr ?? null) !== safeTarget ||
            (cw.notes || '') !== safeNotes
          ) {
            itemOps.push((batch) => {
              batch.update(doc(db, 'users', activeUid, 'wishlist', sw.id), {
                folderId: safeFolderId,
                edition: sanitizeEdition(sw.edition),
                quantity: safeQty,
                targetPriceIdr: safeTarget,
                notes: safeNotes,
                updatedAt: serverTimestamp(),
              });
            });
          }
        }

        if (itemOps.length > 0) {
          await commitOps(itemOps);
        }

        // Phase 3: Remove any extra folders created after the snapshot
        const folderDeleteOps: OpFn[] = [];
        for (const cf of folders) {
          if (!snapFoldersMap.has(cf.id) && !isDefaultFolderId(cf.id)) {
            folderDeleteOps.push((batch) => {
              batch.delete(doc(db, 'users', activeUid, 'folders', cf.id));
            });
          }
        }
        if (folderDeleteOps.length > 0) {
          await commitOps(folderDeleteOps);
        }

        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${activeUid}/portfolio`);
        return false;
      }
    },
    [activeUid, folders, portfolio, wishlist]
  );

  // Active collector handle (cloud displayName when signed in, local handle in guest mode)
  const collectorHandle = authUser?.displayName || localState.collectorHandle || '';

  const checkHandleAvailability = useCallback(
    async (
      rawHandle: string,
      ownUid: string | null
    ): Promise<{ available: boolean; handleKey: string; error?: string }> => {
      const clean = sanitizeStr(rawHandle, 60);
      if (!clean) {
        return { available: false, handleKey: '', error: 'Please enter a collector handle.' };
      }
      const handleKey = await computeHandleKey(clean);
      try {
        const snap = await getDoc(doc(db, 'handles', handleKey));
        if (snap.exists()) {
          const data = snap.data();
          if (!ownUid || data.ownerId !== ownUid) {
            const ownerRoleLabel = data.role === 'admin' ? 'Admin' : 'signed-in collector';
            return {
              available: false,
              handleKey,
              error: ownUid
                ? `Handle "${clean}" is already taken by another ${ownerRoleLabel}. Please choose a unique handle.`
                : `Handle "${clean}" belongs to a registered ${ownerRoleLabel}. Guests cannot use a signed-in or admin handle.`,
            };
          }
        }
        return { available: true, handleKey };
      } catch {
        // Offline fallback: allow local draft only, Firestore rules still enforce on cloud writes
        return { available: true, handleKey };
      }
    },
    []
  );

  const updateCollectorHandle = useCallback(
    async (rawHandle: string): Promise<{ ok: boolean; error?: string }> => {
      const clean = sanitizeStr(rawHandle, 60);
      if (!clean) {
        return { ok: false, error: 'Handle cannot be empty.' };
      }

      const check = await checkHandleAvailability(clean, activeUid);
      if (!check.available) {
        return { ok: false, error: check.error || 'That handle is already taken.' };
      }

      if (activeUid && authUser) {
        const userPath = `users/${activeUid}`;
        try {
          const userSnap = await getDoc(doc(db, 'users', activeUid));
          const oldKeyFromDoc =
            userSnap.exists() && typeof userSnap.data().handleKey === 'string'
              ? String(userSnap.data().handleKey)
              : await computeHandleKey(authUser.displayName);

          const batch = writeBatch(db);
          if (oldKeyFromDoc && oldKeyFromDoc !== check.handleKey) {
            const oldHandleSnap = await getDoc(doc(db, 'handles', oldKeyFromDoc));
            if (oldHandleSnap.exists() && oldHandleSnap.data().ownerId === activeUid) {
              batch.delete(doc(db, 'handles', oldKeyFromDoc));
            }
          }

          const newHandleRef = doc(db, 'handles', check.handleKey);
          const existingNewSnap = await getDoc(newHandleRef);
          if (existingNewSnap.exists() && existingNewSnap.data().ownerId === activeUid) {
            batch.update(newHandleRef, {
              displayName: clean,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(newHandleRef, {
              handleKey: check.handleKey,
              displayName: clean,
              ownerId: activeUid,
              role: authUser.role,
              updatedAt: serverTimestamp(),
            });
          }

          batch.update(doc(db, 'users', activeUid), {
            displayName: clean,
            handleKey: check.handleKey,
            updatedAt: serverTimestamp(),
          });

          // Refresh ownerName on this user's active community trade posts
          const myActiveListings = cloudTrades.filter(
            (t) => t.ownerId === activeUid && t.status !== 'closed'
          );
          for (const listing of myActiveListings.slice(0, 25)) {
            batch.update(doc(db, 'tradeListings', listing.id), {
              ownerName: clean,
              updatedAt: serverTimestamp(),
            });
          }

          await batch.commit();
          setAuthUser((prev) => (prev ? { ...prev, displayName: clean } : prev));
          setLocalState((prev) => ({
            ...prev,
            collectorHandle: clean,
          }));
          return { ok: true };
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, userPath);
          return { ok: false, error: 'Could not save handle. It may have just been claimed.' };
        }
      }

      // Guest Mode: guests may share guest handles, but cannot use any signed-in or admin handle
      setLocalState((prev) => ({
        ...prev,
        collectorHandle: clean,
      }));
      return { ok: true };
    },
    [activeUid, authUser, cloudTrades, checkHandleAvailability]
  );

  // Shared Multi-Account + Guest Community Trade Listings CRUD (publishes live to Firestore)
  const addTradeListing = useCallback(
    async (
      listing: Omit<TradeListing, 'id' | 'createdAt' | 'ownerId' | 'ownerPhotoUrl' | 'status'> & {
        durationDays?: number;
      }
    ): Promise<{ id: string | null; error?: string }> => {
      const safeItems = listing.items
        .slice(0, 30)
        .map((it) => ({
          variantId: sanitizeStr(it.variantId, 80),
          quantity: clamp(Math.round(it.quantity || 1), 1, 99),
          ...(typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
            ? { customUnitIdr: clamp(Math.round(it.customUnitIdr), 0, 10000000000) }
            : {}),
        }))
        .filter((it) => it.variantId.length > 0);
      if (safeItems.length === 0) return { id: null, error: 'Please add at least 1 card to the listing.' };

      const safeWantItems =
        listing.type === 'WTT' && Array.isArray(listing.wantItems)
          ? listing.wantItems
              .slice(0, 30)
              .map((it) => ({
                variantId: sanitizeStr(it.variantId, 80),
                quantity: clamp(Math.round(it.quantity || 1), 1, 99),
                ...(typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
                  ? { customUnitIdr: clamp(Math.round(it.customUnitIdr), 0, 10000000000) }
                  : {}),
              }))
              .filter((it) => it.variantId.length > 0)
          : [];

      // Strictly 1 payment option per listing (COD or Delivery only)
      const safePaymentMethods = sanitizePaymentMethods(listing.paymentMethods);
      const selectedMethod = safePaymentMethods[0] || 'COD';
      const hasCod = selectedMethod === 'COD';
      const hasDelivery = selectedMethod === 'Delivery';

      const safeContactMethod = sanitizeContactMethod(listing.contactMethod);
      const safeContactValue = sanitizeStr(listing.contactValue || '', 120);
      if (!safeContactMethod || !safeContactValue) {
        return {
          id: null,
          error:
            'Please choose a contact platform (Discord, Twitter, WhatsApp, Facebook, or Others) and enter your contact info.',
        };
      }

      const safeCodMeetupLocation = hasCod ? sanitizeStr(listing.codMeetupLocation || '', 120) : '';
      const safeCodPaymentOption = hasCod ? sanitizeStr(listing.codPaymentOption || '', 120) : '';
      const safeDeliveryService = hasDelivery ? sanitizeStr(listing.deliveryService || '', 120) : '';
      const safeDeliveryPaymentOption = hasDelivery
        ? sanitizeStr(listing.deliveryPaymentOption || '', 120)
        : '';

      if (hasCod && (!safeCodMeetupLocation || !safeCodPaymentOption)) {
        return {
          id: null,
          error: 'All COD payment fields (Meetup Location and COD Payment Option) are required.',
        };
      }
      if (hasDelivery && (!safeDeliveryService || !safeDeliveryPaymentOption)) {
        return {
          id: null,
          error:
            'All Delivery payment fields (at least 1 Delivery Service and Delivery Payment Option) are required.',
        };
      }

      const allItemsZero =
        safeItems.every((it) => typeof it.customUnitIdr === 'number') &&
        safeItems.reduce((sum, it) => sum + (it.customUnitIdr ?? 0) * it.quantity, 0) === 0;
      const finalType: TradeType = allItemsZero ? 'GIVEAWAY' : sanitizeTradeType(listing.type);
      const finalWantItems = finalType === 'WTT' ? safeWantItems : [];

      const safeTitle = sanitizeStr(
        listing.title,
        120,
        finalType === 'GIVEAWAY'
          ? `Giveaway Hololive OCG ${listing.edition} Lot`
          : `${finalType} Hololive OCG Lot`
      );
      const safeCity = sanitizeStr(listing.city, 60, 'Indonesia');
      const safeNotes = sanitizeStr(listing.notes || '', 500);
      const safeRate = allItemsZero
        ? 0
        : clamp(
            Math.round(
              typeof listing.priceRatePercent === 'number' && Number.isFinite(listing.priceRatePercent)
                ? listing.priceRatePercent
                : 100
            ),
            0,
            1000
          );
      const lockedJpRate = clamp(
        Number(listing.lockedJpRate ?? localState.rates.jpRate) || 100,
        1,
        10000
      );
      const lockedUsRate = clamp(
        Number(listing.lockedUsRate ?? localState.rates.usRate) || 15000,
        100,
        200000
      );

      const safeDurationDays = clamp(
        Math.round(listing.durationDays ?? DEFAULT_LISTING_DURATION_DAYS),
        1,
        365
      );
      const listingExpiresMs = Date.now() + safeDurationDays * 24 * 60 * 60 * 1000;
      const listingExpiresIso = new Date(listingExpiresMs).toISOString();

      const listingId = toSafeDocId(`trade_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);

      if (activeUid && authUser) {
        const safeOwnerName = sanitizeStr(listing.ownerName || '', 60);
        if (!safeOwnerName) {
          return { id: null, error: 'Collector handle is required.' };
        }
        const handleCheck = await checkHandleAvailability(safeOwnerName, activeUid);
        if (!handleCheck.available) {
          return { id: null, error: handleCheck.error };
        }

        const path = `tradeListings/${listingId}`;
        try {
          await setDoc(doc(db, 'tradeListings', listingId), {
            id: listingId,
            ownerId: activeUid,
            ownerRole: authUser.role,
            ownerName: safeOwnerName,
            ownerPhotoUrl: sanitizeStr(authUser.photoUrl || '', 500),
            type: finalType,
            title: safeTitle,
            city: safeCity,
            paymentMethods: safePaymentMethods,
            codMeetupLocation: safeCodMeetupLocation,
            codPaymentOption: safeCodPaymentOption,
            deliveryService: safeDeliveryService,
            deliveryPaymentOption: safeDeliveryPaymentOption,
            contactMethod: safeContactMethod,
            contactValue: safeContactValue,
            edition: listing.edition,
            condition: listing.condition,
            priceRatePercent: safeRate,
            lockedJpRate,
            lockedUsRate,
            items: safeItems,
            ...(finalWantItems.length > 0 ? { wantItems: finalWantItems } : {}),
            notes: safeNotes,
            status: 'active',
            interestCount: 0,
            listingExpiresAt: Timestamp.fromMillis(listingExpiresMs),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return { id: listingId };
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
          return { id: null, error: 'Failed to publish listing.' };
        }
      }

      // Guest Mode: verify handle is provided and does not collide with any Admin or Signed-In collector
      const guestHandle = sanitizeStr(listing.ownerName || '', 60);
      if (!guestHandle) {
        return { id: null, error: 'Collector handle is required.' };
      }
      const guestHandleCheck = await checkHandleAvailability(guestHandle, null);
      if (!guestHandleCheck.available) {
        return { id: null, error: guestHandleCheck.error };
      }

      let publishedOwnerId = guestOwnerId;
      let hasBoundGuestKey = false;
      try {
        const guestKeyHash = await sha256Hex(getOrCreateGuestAccountSecret());
        await setDoc(doc(db, 'tradeListings', listingId), {
          id: listingId,
          ownerId: guestOwnerId,
          ownerRole: 'guest',
          ownerName: guestHandle,
          ownerPhotoUrl: '',
          guestKeyHash,
          type: finalType,
          title: safeTitle,
          city: safeCity,
          paymentMethods: safePaymentMethods,
          codMeetupLocation: safeCodMeetupLocation,
          codPaymentOption: safeCodPaymentOption,
          deliveryService: safeDeliveryService,
          deliveryPaymentOption: safeDeliveryPaymentOption,
          contactMethod: safeContactMethod,
          contactValue: safeContactValue,
          edition: listing.edition,
          condition: listing.condition,
          priceRatePercent: safeRate,
          lockedJpRate,
          lockedUsRate,
          items: safeItems,
          ...(finalWantItems.length > 0 ? { wantItems: finalWantItems } : {}),
          notes: safeNotes,
          status: 'active',
          interestCount: 0,
          listingExpiresAt: Timestamp.fromMillis(listingExpiresMs),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        hasBoundGuestKey = true;
      } catch (err) {
        // Offline or transient Firestore error: keep saved locally so guest never loses their draft
        console.warn('Guest cloud trade publish failed, saved locally:', err);
        publishedOwnerId = 'local_guest';
      }

      const created: TradeListing = {
        id: listingId,
        ownerId: publishedOwnerId,
        ownerRole: 'guest',
        hasGuestKey: hasBoundGuestKey,
        ownerName: guestHandle,
        type: finalType,
        title: safeTitle,
        city: safeCity,
        paymentMethods: safePaymentMethods,
        codMeetupLocation: safeCodMeetupLocation,
        codPaymentOption: safeCodPaymentOption,
        deliveryService: safeDeliveryService,
        deliveryPaymentOption: safeDeliveryPaymentOption,
        contactMethod: safeContactMethod,
        contactValue: safeContactValue,
        edition: listing.edition,
        condition: listing.condition,
        priceRatePercent: safeRate,
        lockedJpRate,
        lockedUsRate,
        items: safeItems,
        wantItems: finalWantItems,
        notes: safeNotes,
        status: 'active',
        interestCount: 0,
        listingExpiresAt: listingExpiresIso,
        closedAt: null,
        expiresAt: null,
        createdAt: new Date().toISOString(),
      };
      setLocalState((prev) => ({
        ...prev,
        collectorHandle:
          prev.collectorHandle || (guestHandle !== 'Guest Collector' ? guestHandle : ''),
        tradeListings: [created, ...prev.tradeListings],
      }));
      return { id: listingId };
    },
    [
      activeUid,
      authUser,
      guestOwnerId,
      localState.collectorHandle,
      localState.rates.jpRate,
      localState.rates.usRate,
      checkHandleAvailability,
    ]
  );

  // Edit an existing active listing — allowed for signed-in creator, portable local account owner (with key proof), or Admin
  const updateTradeListing = useCallback(
    async (
      id: string,
      patch: Omit<TradeListing, 'id' | 'createdAt' | 'ownerId' | 'ownerPhotoUrl' | 'status'> & {
        durationDays?: number;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      const target = cloudTrades.find((l) => l.id === id);
      if (!target) return { ok: false, error: 'Listing not found.' };
      const isAdmin = authUser?.role === 'admin';
      const isSignedInOwner = Boolean(activeUid && target.ownerId === activeUid);
      const isLocalAccountOwner = Boolean(
        !activeUid && target.ownerId === guestOwnerId && target.hasGuestKey
      );
      if (!isAdmin && !isSignedInOwner && !isLocalAccountOwner) {
        return {
          ok: false,
          error: 'Only the listing owner (Google or matching Local Account) or an Admin can edit this listing.',
        };
      }

      const safeItems = patch.items
        .slice(0, 30)
        .map((it) => ({
          variantId: sanitizeStr(it.variantId, 80),
          quantity: clamp(Math.round(it.quantity || 1), 1, 99),
          ...(typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
            ? { customUnitIdr: clamp(Math.round(it.customUnitIdr), 0, 10000000000) }
            : {}),
        }))
        .filter((it) => it.variantId.length > 0);
      if (safeItems.length === 0) return { ok: false, error: 'Please include at least 1 card.' };

      const safeWantItems =
        patch.type === 'WTT' && Array.isArray(patch.wantItems)
          ? patch.wantItems
              .slice(0, 30)
              .map((it) => ({
                variantId: sanitizeStr(it.variantId, 80),
                quantity: clamp(Math.round(it.quantity || 1), 1, 99),
                ...(typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
                  ? { customUnitIdr: clamp(Math.round(it.customUnitIdr), 0, 10000000000) }
                  : {}),
              }))
              .filter((it) => it.variantId.length > 0)
          : [];

      // Strictly 1 payment option per listing (COD or Delivery only)
      const safePaymentMethods = sanitizePaymentMethods(patch.paymentMethods);
      const selectedMethod = safePaymentMethods[0] || 'COD';
      const hasCod = selectedMethod === 'COD';
      const hasDelivery = selectedMethod === 'Delivery';

      const safeContactMethod = sanitizeContactMethod(patch.contactMethod);
      const safeContactValue = sanitizeStr(patch.contactValue || '', 120);
      if (!safeContactMethod || !safeContactValue) {
        return {
          ok: false,
          error:
            'Please choose a contact platform (Discord, Twitter, WhatsApp, Facebook, or Others) and enter your contact info.',
        };
      }

      const safeCodMeetupLocation = hasCod ? sanitizeStr(patch.codMeetupLocation || '', 120) : '';
      const safeCodPaymentOption = hasCod ? sanitizeStr(patch.codPaymentOption || '', 120) : '';
      const safeDeliveryService = hasDelivery ? sanitizeStr(patch.deliveryService || '', 120) : '';
      const safeDeliveryPaymentOption = hasDelivery
        ? sanitizeStr(patch.deliveryPaymentOption || '', 120)
        : '';

      if (hasCod && (!safeCodMeetupLocation || !safeCodPaymentOption)) {
        return {
          ok: false,
          error: 'All COD payment fields (Meetup Location and COD Payment Option) are required.',
        };
      }
      if (hasDelivery && (!safeDeliveryService || !safeDeliveryPaymentOption)) {
        return {
          ok: false,
          error:
            'All Delivery payment fields (at least 1 Delivery Service and Delivery Payment Option) are required.',
        };
      }

      const allItemsZero =
        safeItems.every((it) => typeof it.customUnitIdr === 'number') &&
        safeItems.reduce((sum, it) => sum + (it.customUnitIdr ?? 0) * it.quantity, 0) === 0;
      const finalType: TradeType = allItemsZero ? 'GIVEAWAY' : sanitizeTradeType(patch.type);
      const finalWantItems = finalType === 'WTT' ? safeWantItems : [];

      const safeTitle = sanitizeStr(
        patch.title,
        120,
        finalType === 'GIVEAWAY'
          ? `Giveaway Hololive OCG ${patch.edition} Lot`
          : `${finalType} Hololive OCG Lot`
      );
      const safeOwnerName = sanitizeStr(patch.ownerName || '', 60);
      if (!safeOwnerName) {
        return { ok: false, error: 'Collector handle is required.' };
      }

      // Prevent non-admin creators from switching listing ownerName to another user's claimed handle
      if (!isAdmin && safeOwnerName.toLowerCase() !== target.ownerName.toLowerCase()) {
        const handleCheck = await checkHandleAvailability(
          safeOwnerName,
          isSignedInOwner ? activeUid : null
        );
        if (!handleCheck.available) {
          return { ok: false, error: handleCheck.error };
        }
      }

      const safeCity = sanitizeStr(patch.city, 60, 'Indonesia');
      const safeNotes = sanitizeStr(patch.notes || '', 500);
      const safeRate = allItemsZero
        ? 0
        : clamp(
            Math.round(
              typeof patch.priceRatePercent === 'number' && Number.isFinite(patch.priceRatePercent)
                ? patch.priceRatePercent
                : 100
            ),
            0,
            1000
          );
      const lockedJpRate = clamp(
        Number(patch.lockedJpRate ?? target.lockedJpRate ?? localState.rates.jpRate) || 100,
        1,
        10000
      );
      const lockedUsRate = clamp(
        Number(patch.lockedUsRate ?? target.lockedUsRate ?? localState.rates.usRate) || 15000,
        100,
        200000
      );

      const safeDurationDays = clamp(
        Math.round(patch.durationDays ?? DEFAULT_LISTING_DURATION_DAYS),
        1,
        365
      );
      const listingExpiresMs = Date.now() + safeDurationDays * 24 * 60 * 60 * 1000;
      const listingExpiresIso = new Date(listingExpiresMs).toISOString();

      const updateFields = {
        type: finalType,
        ownerName: safeOwnerName,
        title: safeTitle,
        city: safeCity,
        paymentMethods: safePaymentMethods,
        codMeetupLocation: safeCodMeetupLocation,
        codPaymentOption: safeCodPaymentOption,
        deliveryService: safeDeliveryService,
        deliveryPaymentOption: safeDeliveryPaymentOption,
        contactMethod: safeContactMethod,
        contactValue: safeContactValue,
        edition: patch.edition,
        condition: patch.condition,
        priceRatePercent: safeRate,
        lockedJpRate,
        lockedUsRate,
        items: safeItems,
        wantItems: finalWantItems,
        notes: safeNotes,
        listingExpiresAt: Timestamp.fromMillis(listingExpiresMs),
        updatedAt: serverTimestamp(),
      };

      const path = `tradeListings/${id}`;
      try {
        if (isLocalAccountOwner && !isAdmin) {
          const batch = writeBatch(db);
          batch.set(doc(db, 'guestAuthProofs', guestOwnerId), {
            guestId: guestOwnerId,
            proof: getOrCreateGuestAccountSecret(),
            issuedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'tradeListings', id), updateFields);
          await batch.commit();
        } else {
          await updateDoc(doc(db, 'tradeListings', id), updateFields);
        }

        // Keep local mirror in sync for portable local accounts
        setLocalState((prev) => ({
          ...prev,
          tradeListings: prev.tradeListings.map((l) =>
            l.id === id
              ? {
                  ...l,
                  type: finalType,
                  ownerName: safeOwnerName,
                  title: safeTitle,
                  city: safeCity,
                  paymentMethods: safePaymentMethods,
                  codMeetupLocation: safeCodMeetupLocation,
                  codPaymentOption: safeCodPaymentOption,
                  deliveryService: safeDeliveryService,
                  deliveryPaymentOption: safeDeliveryPaymentOption,
                  contactMethod: safeContactMethod,
                  contactValue: safeContactValue,
                  edition: patch.edition,
                  condition: patch.condition,
                  priceRatePercent: safeRate,
                  lockedJpRate,
                  lockedUsRate,
                  items: safeItems,
                  wantItems: finalWantItems,
                  notes: safeNotes,
                  listingExpiresAt: listingExpiresIso,
                }
              : l
          ),
        }));
        return { ok: true };
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
        return {
          ok: false,
          error: isLocalAccountOwner
            ? 'Could not verify your Local Account key for this listing. Make sure you imported the original account file.'
            : 'Failed to update trade listing.',
        };
      }
    },
    [
      activeUid,
      authUser,
      guestOwnerId,
      cloudTrades,
      localState.rates.jpRate,
      localState.rates.usRate,
      checkHandleAvailability,
    ]
  );

  const closeTradeListing = useCallback(
    async (id: string) => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const expiresMs = nowMs + CLOSED_LISTING_RETENTION_MS;
      const expiresIso = new Date(expiresMs).toISOString();

      const cloudTarget = cloudTrades.find((l) => l.id === id);
      const isSignedInOrAdmin = Boolean(
        cloudTarget &&
          activeUid &&
          (cloudTarget.ownerId === activeUid || authUser?.role === 'admin')
      );
      const isLocalAccountOwner = Boolean(
        cloudTarget &&
          !activeUid &&
          cloudTarget.ownerId === guestOwnerId &&
          cloudTarget.hasGuestKey
      );

      if (cloudTarget) {
        if (!isSignedInOrAdmin && !isLocalAccountOwner) {
          return;
        }
        const path = `tradeListings/${id}`;
        const closePayload = {
          status: 'closed',
          closedAt: serverTimestamp(),
          expiresAt: Timestamp.fromMillis(expiresMs),
          updatedAt: serverTimestamp(),
        };
        try {
          if (isLocalAccountOwner && !isSignedInOrAdmin) {
            const batch = writeBatch(db);
            batch.set(doc(db, 'guestAuthProofs', guestOwnerId), {
              guestId: guestOwnerId,
              proof: getOrCreateGuestAccountSecret(),
              issuedAt: serverTimestamp(),
            });
            batch.update(doc(db, 'tradeListings', id), closePayload);
            await batch.commit();
          } else {
            await updateDoc(doc(db, 'tradeListings', id), closePayload);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
          return;
        }
      }

      // Mirror closed state locally for offline drafts or authorized owners
      const localTarget = localState.tradeListings.find((l) => l.id === id);
      if (localTarget && (!cloudTarget || isSignedInOrAdmin || isLocalAccountOwner)) {
        setLocalState((prev) => ({
          ...prev,
          tradeListings: prev.tradeListings.map((l) =>
            l.id === id
              ? {
                  ...l,
                  status: 'closed' as const,
                  closedAt: nowIso,
                  expiresAt: expiresIso,
                }
              : l
          ),
        }));
      }
    },
    [activeUid, authUser?.role, guestOwnerId, cloudTrades, localState.tradeListings]
  );

  const toggleListingInterest = useCallback(
    async (
      listing: TradeListing
    ): Promise<{ ok: boolean; interested?: boolean; error?: string }> => {
      if (listing.status === 'closed') {
        return { ok: false, error: 'Closed listings cannot receive interest.' };
      }
      const actorId = firebaseUser?.emailVerified ? firebaseUser.uid : guestOwnerId;
      if (
        listing.ownerId === actorId ||
        listing.ownerId === 'local_guest' ||
        (authUser && listing.ownerId === authUser.uid)
      ) {
        return { ok: false, error: 'You cannot mark interest on your own listing.' };
      }

      const isCloudListing = cloudTrades.some((l) => l.id === listing.id);
      if (!isCloudListing) {
        return { ok: false, error: 'Listing is not synced to the community board yet.' };
      }

      setTogglingInterestId(listing.id);
      const listingRef = doc(db, 'tradeListings', listing.id);
      const interestRef = doc(db, 'tradeListings', listing.id, 'interests', actorId);
      const path = `tradeListings/${listing.id}/interests/${actorId}`;
      try {
        const nowInterested = await runTransaction(db, async (tx) => {
          const [listingSnap, interestSnap] = await Promise.all([
            tx.get(listingRef),
            tx.get(interestRef),
          ]);
          if (!listingSnap.exists() || listingSnap.data().status !== 'active') {
            throw new Error('This listing is no longer active.');
          }
          const rawCount = listingSnap.data().interestCount;
          const currentCount =
            typeof rawCount === 'number' && Number.isFinite(rawCount)
              ? Math.max(0, Math.round(rawCount))
              : 0;

          if (interestSnap.exists()) {
            tx.delete(interestRef);
            tx.update(listingRef, {
              interestCount: Math.max(0, currentCount - 1),
              lastInterestActorId: actorId,
              updatedAt: serverTimestamp(),
            });
            return false;
          } else {
            tx.set(interestRef, {
              actorId,
              listingId: listing.id,
              createdAt: serverTimestamp(),
            });
            tx.update(listingRef, {
              interestCount: currentCount + 1,
              lastInterestActorId: actorId,
              updatedAt: serverTimestamp(),
            });
            return true;
          }
        });

        setInterestedListingIds((prev) => {
          if (nowInterested) {
            return prev.includes(listing.id) ? prev : [...prev, listing.id];
          }
          return prev.filter((id) => id !== listing.id);
        });
        return { ok: true, interested: nowInterested };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not update interest.';
        if (msg.includes('no longer active')) {
          return { ok: false, error: msg };
        }
        handleFirestoreError(err, OperationType.WRITE, path);
        return { ok: false, error: 'Could not update interest right now.' };
      } finally {
        setTogglingInterestId((cur) => (cur === listing.id ? null : cur));
      }
    },
    [firebaseUser, authUser, guestOwnerId, cloudTrades]
  );

  const removeTradeListing = useCallback(
    async (id: string) => {
      const cloudTarget =
        cloudTrades.find((l) => l.id === id) || cloudClosedTrades.find((l) => l.id === id);
      const isSignedInOrAdmin = Boolean(
        cloudTarget &&
          activeUid &&
          (cloudTarget.ownerId === activeUid || authUser?.role === 'admin')
      );
      const isLocalAccountOwner = Boolean(
        cloudTarget &&
          !activeUid &&
          cloudTarget.ownerId === guestOwnerId &&
          cloudTarget.hasGuestKey
      );

      if (cloudTarget) {
        if (!isSignedInOrAdmin && !isLocalAccountOwner) {
          return;
        }
        const path = `tradeListings/${id}`;
        try {
          if (isLocalAccountOwner && !isSignedInOrAdmin) {
            const batch = writeBatch(db);
            batch.set(doc(db, 'guestAuthProofs', guestOwnerId), {
              guestId: guestOwnerId,
              proof: getOrCreateGuestAccountSecret(),
              issuedAt: serverTimestamp(),
            });
            batch.delete(doc(db, 'tradeListings', id));
            await batch.commit();
          } else {
            await deleteDoc(doc(db, 'tradeListings', id));
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
          return;
        }
      }

      // Remove local draft/mirror copy when offline-only or authorized above
      const localTarget = localState.tradeListings.find((l) => l.id === id);
      if (
        localTarget &&
        (!cloudTarget || localTarget.ownerId === 'local_guest' || isSignedInOrAdmin || isLocalAccountOwner)
      ) {
        removeGuestListingKey(id);
        setLocalState((prev) => ({
          ...prev,
          tradeListings: prev.tradeListings.filter((l) => l.id !== id),
        }));
      }
    },
    [activeUid, authUser?.role, guestOwnerId, cloudTrades, cloudClosedTrades, localState.tradeListings]
  );

  // Admin: list registered accounts & active admin markers for Multi-Admin Management
  const loadRegisteredUsers = useCallback(async () => {
    if (!authUser || authUser.role !== 'admin') return;
    setUsersLoading(true);
    try {
      const [usersSnap, adminsSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(200))),
        getDocs(query(collection(db, 'admins'), limit(100))),
      ]);
      const adminUidSet = new Set(adminsSnap.docs.map((d) => d.id));
      const accounts: RegisteredAccountInfo[] = usersSnap.docs.map((d) => {
        const data = d.data();
        const email = String(data.email || '');
        const isBootstrapAdmin =
          email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
        const isAdminRole =
          isBootstrapAdmin || data.role === 'admin' || adminUidSet.has(d.id);
        return {
          uid: d.id,
          displayName: String(data.displayName || 'Collector'),
          email,
          photoUrl: String(data.photoUrl || ''),
          role: isAdminRole ? 'admin' : 'user',
          isBootstrapAdmin,
          createdAt: tsToIso(data.createdAt),
          lastActiveAt: data.lastActiveAt
            ? tsToIso(data.lastActiveAt)
            : tsToIso(data.updatedAt || data.createdAt),
        };
      });
      accounts.sort((a, b) => {
        if (a.isBootstrapAdmin !== b.isBootstrapAdmin) return a.isBootstrapAdmin ? -1 : 1;
        if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
        return a.displayName.localeCompare(b.displayName);
      });
      setRegisteredUsers(accounts);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    } finally {
      setUsersLoading(false);
    }
  }, [authUser]);

  // Admin: promote a registered user to Admin or revoke a promoted Admin
  const setUserAdminRole = useCallback(
    async (target: RegisteredAccountInfo, makeAdmin: boolean): Promise<boolean> => {
      if (!authUser || authUser.role !== 'admin') return false;
      if (target.isBootstrapAdmin) return false;
      if (!makeAdmin && target.uid === authUser.uid) return false;

      setUpdatingAdminUid(target.uid);
      const adminRef = doc(db, 'admins', target.uid);
      const userRef = doc(db, 'users', target.uid);
      try {
        const [adminSnap, userSnap] = await Promise.all([
          getDoc(adminRef),
          getDoc(userRef),
        ]);
        const nextRole: 'admin' | 'user' = makeAdmin ? 'admin' : 'user';
        const batch = writeBatch(db);
        if (makeAdmin) {
          if (!adminSnap.exists()) {
            batch.set(adminRef, {
              uid: target.uid,
              email: target.email,
              createdAt: serverTimestamp(),
            });
          }
          batch.update(userRef, {
            role: 'admin',
            updatedAt: serverTimestamp(),
          });
        } else {
          if (adminSnap.exists()) {
            batch.delete(adminRef);
          }
          batch.update(userRef, {
            role: 'user',
            updatedAt: serverTimestamp(),
          });
        }

        // Sync role on user's reserved /handles doc if it exists
        const handleKey =
          userSnap.exists() && typeof userSnap.data().handleKey === 'string'
            ? String(userSnap.data().handleKey)
            : await computeHandleKey(target.displayName);
        if (handleKey) {
          const handleRef = doc(db, 'handles', handleKey);
          const handleSnap = await getDoc(handleRef);
          if (handleSnap.exists() && handleSnap.data().ownerId === target.uid) {
            batch.update(handleRef, {
              role: nextRole,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Sync ownerRole badge on this user's active trade listings
        const targetListings = cloudTrades.filter(
          (l) => l.ownerId === target.uid && l.status !== 'closed'
        );
        for (const l of targetListings.slice(0, 25)) {
          batch.update(doc(db, 'tradeListings', l.id), {
            ownerRole: nextRole,
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        setRegisteredUsers((prev) =>
          prev.map((u) =>
            u.uid === target.uid ? { ...u, role: nextRole } : u
          )
        );
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `admins/${target.uid}`);
        return false;
      } finally {
        setUpdatingAdminUid(null);
      }
    },
    [authUser, cloudTrades]
  );

  // Admin: delete non-admin Firebase accounts dormant for >= 1 year (365 days) and free their capacity slots
  const runDormantAccountCleanup = useCallback(async (): Promise<DormantSweepSummary | null> => {
    if (!authUser || authUser.role !== 'admin') return null;
    setDormantSweepLoading(true);
    try {
      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      const nowMs = Date.now();
      const dormantUsers: Array<{ uid: string; handleKey?: string; displayName?: string }> = [];

      for (const userDoc of usersSnap.docs) {
        const data = userDoc.data();
        if (data.role === 'admin' || userDoc.id === authUser.uid) continue;
        const lastIso = data.lastActiveAt
          ? tsToIso(data.lastActiveAt)
          : data.updatedAt
          ? tsToIso(data.updatedAt)
          : data.createdAt
          ? tsToIso(data.createdAt)
          : null;
        const lastMs = lastIso ? Date.parse(lastIso) : NaN;
        if (Number.isFinite(lastMs) && nowMs - lastMs >= DORMANT_ACCOUNT_MS) {
          dormantUsers.push({
            uid: userDoc.id,
            handleKey: typeof data.handleKey === 'string' ? data.handleKey : undefined,
            displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
          });
        }
      }

      let deletedCount = 0;
      for (const dormant of dormantUsers) {
        const targetUid = dormant.uid;
        try {
          for (const sub of ['portfolio', 'wishlist', 'folders'] as const) {
            const subSnap = await getDocs(
              query(collection(db, `users/${targetUid}/${sub}`), limit(500))
            );
            if (!subSnap.empty) {
              const delBatch = writeBatch(db);
              let batchCount = 0;
              for (const sd of subSnap.docs) {
                delBatch.delete(sd.ref);
                batchCount += 1;
              }
              if (batchCount > 0) {
                await delBatch.commit();
              }
            }
          }
          // Also remove any trade listings owned by this dormant user
          const userTradesSnap = await getDocs(
            query(
              collection(db, 'tradeListings'),
              where('ownerId', '==', targetUid),
              limit(50)
            )
          );
          if (!userTradesSnap.empty) {
            const tradeDelBatch = writeBatch(db);
            for (const td of userTradesSnap.docs) {
              tradeDelBatch.delete(td.ref);
            }
            await tradeDelBatch.commit();
          }

          // Release the dormant user's reserved collector handle
          const keyToRelease =
            dormant.handleKey ||
            (dormant.displayName ? await computeHandleKey(dormant.displayName) : null);
          if (keyToRelease) {
            const hSnap = await getDoc(doc(db, 'handles', keyToRelease));
            if (hSnap.exists() && hSnap.data().ownerId === targetUid) {
              await deleteDoc(doc(db, 'handles', keyToRelease));
            }
          }

          await deleteDoc(doc(db, 'users', targetUid));
          deletedCount += 1;
        } catch (err) {
          console.warn(`Skipped dormant account cleanup for ${targetUid}:`, err);
        }
      }

      if (deletedCount > 0) {
        const remainingCount = Math.max(1, usersSnap.size - deletedCount);
        await updateDoc(doc(db, 'config', 'access'), {
          currentUserCount: remainingCount,
          updatedAt: serverTimestamp(),
        });
        await refreshAccessConfig();
      }

      const summary: DormantSweepSummary = {
        checkedCount: usersSnap.size,
        dormantFound: dormantUsers.length,
        deletedCount,
        ranAt: new Date().toISOString(),
      };
      setDormantSweepSummary(summary);
      return summary;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
      return null;
    } finally {
      setDormantSweepLoading(false);
    }
  }, [authUser, refreshAccessConfig]);

  // Admin: comprehensive dashboard loader (Firebase storage metrics + users + guests + deleted archives)
  const loadAdminDashboardData = useCallback(async () => {
    if (!authUser || authUser.role !== 'admin') return;
    setAdminDashboardLoading(true);
    setUsersLoading(true);
    try {
      const [
        usersSnap,
        adminsSnap,
        adminInvitesSnap,
        guestsSnap,
        deletedSnap,
        tradesSnap,
        handlesSnap,
        accessSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(300))),
        getDocs(query(collection(db, 'admins'), limit(100))),
        getDocs(query(collection(db, 'adminInvites'), limit(100))).catch(() => null),
        getDocs(query(collection(db, 'guestAccounts'), limit(300))),
        getDocs(query(collection(db, 'deletedAccounts'), limit(300))),
        getDocs(query(collection(db, 'tradeListings'), limit(500))),
        getDocs(query(collection(db, 'handles'), limit(500))),
        getDoc(doc(db, 'config', 'access')),
      ]);

      const adminUidSet = new Set(adminsSnap.docs.map((d) => d.id));

      // Aggregate trade listings by ownerId
      let tradesBytes = 0;
      const tradesByOwner = new Map<
        string,
        { count: number; bytes: number; latestIso: string; ownerName: string }
      >();
      for (const td of tradesSnap.docs) {
        const data = td.data();
        const bytes = estimateFirestoreDocBytes(`tradeListings/${td.id}`, data);
        tradesBytes += bytes;
        const ownerId = String(data.ownerId || '');
        if (!ownerId) continue;
        const createdIso = tsToIso(data.updatedAt || data.createdAt);
        const prev = tradesByOwner.get(ownerId);
        if (prev) {
          prev.count += 1;
          prev.bytes += bytes;
          if (createdIso > prev.latestIso) prev.latestIso = createdIso;
          if (!prev.ownerName && data.ownerName) prev.ownerName = String(data.ownerName);
        } else {
          tradesByOwner.set(ownerId, {
            count: 1,
            bytes,
            latestIso: createdIso,
            ownerName: String(data.ownerName || 'Collector'),
          });
        }
      }

      // Measure registered users + their subcollections
      let usersBytes = 0;
      let collectionsBytes = 0;
      let collectionsDocs = 0;
      let cardEntryCount = 0;
      let cardEntryBytes = 0;

      const userAccounts = await Promise.all(
        usersSnap.docs.map(async (userDoc): Promise<RegisteredAccountInfo> => {
          const data = userDoc.data();
          const uid = userDoc.id;
          const profileBytes = estimateFirestoreDocBytes(`users/${uid}`, data);
          usersBytes += profileBytes;

          let folderCount = 0;
          let portfolioCount = 0;
          let wishlistCount = 0;
          let userSubBytes = 0;

          try {
            const [fSnap, pSnap, wSnap] = await Promise.all([
              getDocs(query(collection(db, `users/${uid}/folders`), limit(100))),
              getDocs(query(collection(db, `users/${uid}/portfolio`), limit(500))),
              getDocs(query(collection(db, `users/${uid}/wishlist`), limit(400))),
            ]);
            folderCount = fSnap.size;
            portfolioCount = pSnap.size;
            wishlistCount = wSnap.size;

            for (const d of fSnap.docs) {
              const b = estimateFirestoreDocBytes(`users/${uid}/folders/${d.id}`, d.data());
              userSubBytes += b;
              collectionsBytes += b;
              collectionsDocs += 1;
            }
            for (const d of pSnap.docs) {
              const b = estimateFirestoreDocBytes(`users/${uid}/portfolio/${d.id}`, d.data());
              userSubBytes += b;
              collectionsBytes += b;
              collectionsDocs += 1;
              cardEntryCount += 1;
              cardEntryBytes += b;
            }
            for (const d of wSnap.docs) {
              const b = estimateFirestoreDocBytes(`users/${uid}/wishlist/${d.id}`, d.data());
              userSubBytes += b;
              collectionsBytes += b;
              collectionsDocs += 1;
              cardEntryCount += 1;
              cardEntryBytes += b;
            }
          } catch {
            // Continue measuring remaining accounts
          }

          const tradeInfo = tradesByOwner.get(uid);
          const email = String(data.email || '');
          const isBootstrapAdmin =
            email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
          const isAdminRole =
            isBootstrapAdmin || data.role === 'admin' || adminUidSet.has(uid);

          return {
            uid,
            displayName: String(data.displayName || 'Collector'),
            email,
            photoUrl: String(data.photoUrl || ''),
            role: isAdminRole ? 'admin' : 'user',
            isBootstrapAdmin,
            createdAt: tsToIso(data.createdAt),
            lastActiveAt: data.lastActiveAt
              ? tsToIso(data.lastActiveAt)
              : tsToIso(data.updatedAt || data.createdAt),
            folderCount,
            portfolioCount,
            wishlistCount,
            tradeCount: tradeInfo?.count ?? 0,
            estimatedBytes: profileBytes + userSubBytes + (tradeInfo?.bytes ?? 0),
          };
        })
      );

      userAccounts.sort((a, b) => {
        if (a.isBootstrapAdmin !== b.isBootstrapAdmin) return a.isBootstrapAdmin ? -1 : 1;
        if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
        return a.displayName.localeCompare(b.displayName);
      });

      // Measure guest accounts (synced snapshots + trade-board-only guests)
      let guestsBytes = 0;
      const guestMap = new Map<string, GuestAccountInfo>();

      for (const gd of guestsSnap.docs) {
        const data = gd.data();
        const bytes = estimateFirestoreDocBytes(`guestAccounts/${gd.id}`, data);
        guestsBytes += bytes;
        const fArr = Array.isArray(data.folders) ? data.folders : [];
        const pArr = Array.isArray(data.portfolio) ? data.portfolio : [];
        const wArr = Array.isArray(data.wishlist) ? data.wishlist : [];
        const tradeInfo = tradesByOwner.get(gd.id);
        guestMap.set(gd.id, {
          guestId: gd.id,
          displayName: String(data.displayName || tradeInfo?.ownerName || 'Guest Collector'),
          source: 'synced',
          folderCount: fArr.length,
          portfolioCount: pArr.length,
          wishlistCount: wArr.length,
          tradeCount: tradeInfo?.count ?? 0,
          estimatedBytes: bytes + (tradeInfo?.bytes ?? 0),
          createdAt: tsToIso(data.createdAt),
          lastActiveAt: tsToIso(data.lastActiveAt || data.updatedAt || data.createdAt),
        });
      }

      for (const [ownerId, tradeInfo] of tradesByOwner.entries()) {
        if (!ownerId.startsWith('guest_') || guestMap.has(ownerId)) continue;
        guestMap.set(ownerId, {
          guestId: ownerId,
          displayName: tradeInfo.ownerName || 'Guest Collector',
          source: 'trades_only',
          folderCount: 0,
          portfolioCount: 0,
          wishlistCount: 0,
          tradeCount: tradeInfo.count,
          estimatedBytes: tradeInfo.bytes,
          createdAt: tradeInfo.latestIso,
          lastActiveAt: tradeInfo.latestIso,
        });
      }

      const guestList = Array.from(guestMap.values()).sort((a, b) =>
        b.lastActiveAt.localeCompare(a.lastActiveAt)
      );

      // Measure deleted account archives
      let archivesBytes = 0;
      const deletedList: DeletedAccountArchiveInfo[] = deletedSnap.docs.map((ad) => {
        const data = ad.data();
        const bytes = estimateFirestoreDocBytes(`deletedAccounts/${ad.id}`, data);
        archivesBytes += bytes;
        return {
          archiveId: ad.id,
          accountType: data.accountType === 'guest' ? 'guest' : 'user',
          originalId: String(data.originalId || ''),
          displayName: String(data.displayName || 'Archived Account'),
          email: String(data.email || ''),
          photoUrl: String(data.photoUrl || ''),
          role:
            data.role === 'admin' || data.role === 'guest' || data.role === 'user'
              ? data.role
              : 'user',
          folderCount: Array.isArray(data.folders) ? data.folders.length : 0,
          portfolioCount: Array.isArray(data.portfolio) ? data.portfolio.length : 0,
          wishlistCount: Array.isArray(data.wishlist) ? data.wishlist.length : 0,
          tradeCount: Array.isArray(data.tradeListings) ? data.tradeListings.length : 0,
          deletedAt: tsToIso(data.deletedAt),
          deletedByEmail: String(data.deletedByEmail || ''),
          reason: String(data.reason || ''),
          estimatedBytes: bytes,
        };
      });
      deletedList.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

      // System docs (/admins, /adminInvites, /handles, /config/access)
      let systemBytes = 0;
      let systemDocs = 0;
      for (const d of adminsSnap.docs) {
        systemBytes += estimateFirestoreDocBytes(`admins/${d.id}`, d.data());
        systemDocs += 1;
      }
      const inviteList: AdminInviteInfo[] = [];
      if (adminInvitesSnap) {
        for (const d of adminInvitesSnap.docs) {
          const idata = d.data();
          systemBytes += estimateFirestoreDocBytes(`adminInvites/${d.id}`, idata);
          systemDocs += 1;
          inviteList.push({
            emailKey: d.id,
            email: String(idata.email || ''),
            displayName: String(idata.displayName || ''),
            createdByEmail: String(idata.createdByEmail || ''),
            createdAt: tsToIso(idata.createdAt),
          });
        }
      }
      inviteList.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      for (const d of handlesSnap.docs) {
        systemBytes += estimateFirestoreDocBytes(`handles/${d.id}`, d.data());
        systemDocs += 1;
      }
      let maxUsersVal = accessConfig?.maxUsers ?? DEFAULT_MAX_USERS;
      let currentUserCountVal = accessConfig?.currentUserCount ?? usersSnap.size;
      if (accessSnap.exists()) {
        const aData = accessSnap.data();
        systemBytes += estimateFirestoreDocBytes('config/access', aData);
        systemDocs += 1;
        maxUsersVal = Number(aData.maxUsers) || maxUsersVal;
        currentUserCountVal = Number(aData.currentUserCount) ?? currentUserCountVal;
      }

      const usage = computeFirebaseUsageMetrics({
        usersBytes,
        usersDocs: usersSnap.size,
        collectionsBytes,
        collectionsDocs,
        guestsBytes,
        guestsDocs: guestsSnap.size,
        tradesBytes,
        tradesDocs: tradesSnap.size,
        archivesBytes,
        archivesDocs: deletedSnap.size,
        systemBytes,
        systemDocs,
        cardEntryCount,
        cardEntryBytes,
        maxUsers: maxUsersVal,
        currentUserCount: currentUserCountVal,
      });

      setRegisteredUsers(userAccounts);
      setGuestAccounts(guestList);
      setDeletedAccounts(deletedList);
      setAdminInvites(inviteList);
      setFirebaseUsage(usage);

      // Sync latest measured storage usage to /config/access so all users receive the 95% full alert
      if (accessSnap.exists()) {
        const roundedPct = Math.min(100, Math.max(0, Math.round(usage.usedPercent * 100) / 100));
        const clampedBytes = Math.min(2_000_000_000, Math.max(0, Math.round(usage.totalBytes)));
        updateDoc(doc(db, 'config', 'access'), {
          storageUsedPercent: roundedPct,
          storageUsedBytes: clampedBytes,
          storageMeasuredAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
          .then(() => {
            setAccessConfig((prev) =>
              prev
                ? {
                    ...prev,
                    storageUsedPercent: roundedPct,
                    storageUsedBytes: clampedBytes,
                    storageMeasuredAt: usage.measuredAt,
                  }
                : prev
            );
          })
          .catch(() => {
            // Non-fatal if rules not yet deployed or offline
          });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    } finally {
      setAdminDashboardLoading(false);
      setUsersLoading(false);
    }
  }, [authUser, accessConfig?.maxUsers, accessConfig?.currentUserCount]);

  // Admin: create a new Admin by Google email (promotes immediately if already registered, or creates a pre-authorized invite)
  const createAdminByEmail = useCallback(
    async (
      rawEmail: string,
      rawDisplayName = ''
    ): Promise<{ ok: boolean; mode?: 'promoted' | 'invited'; message?: string; error?: string }> => {
      if (!authUser || authUser.role !== 'admin') {
        return { ok: false, error: 'Admin permission required.' };
      }
      const normalizedEmail = rawEmail.trim().toLowerCase();
      if (
        !normalizedEmail ||
        normalizedEmail.length < 3 ||
        normalizedEmail.length > 120 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
      ) {
        return { ok: false, error: 'Please enter a valid Google email address.' };
      }

      const safeName = sanitizeStr(rawDisplayName, 80);

      // Check if an account with this email already exists in /users
      const existingUser = registeredUsers.find(
        (u) => u.email.trim().toLowerCase() === normalizedEmail
      );
      if (existingUser) {
        if (existingUser.role === 'admin') {
          return { ok: false, error: `${existingUser.email} is already an Admin.` };
        }
        const promoted = await setUserAdminRole(existingUser, true);
        if (!promoted) {
          return { ok: false, error: 'Could not promote existing account to Admin.' };
        }
        await loadAdminDashboardData();
        return {
          ok: true,
          mode: 'promoted',
          message: `Promoted existing account ${existingUser.displayName} (${existingUser.email}) to Admin.`,
        };
      }

      // Create pre-authorized /adminInvites/{emailKey}
      const emailKey = await computeHandleKey(normalizedEmail);
      const inviteRef = doc(db, 'adminInvites', emailKey);
      try {
        const existingInvite = await getDoc(inviteRef);
        if (existingInvite.exists()) {
          return { ok: false, error: `An admin invite for ${normalizedEmail} already exists.` };
        }
        await setDoc(inviteRef, {
          emailKey,
          email: normalizedEmail,
          displayName: safeName,
          createdByUid: authUser.uid,
          createdByEmail: authUser.email,
          createdAt: serverTimestamp(),
        });
        await loadAdminDashboardData();
        return {
          ok: true,
          mode: 'invited',
          message: `Created Admin invite for ${normalizedEmail}. They will automatically become an Admin as soon as they sign in with Google.`,
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `adminInvites/${emailKey}`);
        return { ok: false, error: 'Failed to create Admin invite.' };
      }
    },
    [authUser, registeredUsers, setUserAdminRole, loadAdminDashboardData]
  );

  // Admin: revoke a pending pre-authorized Admin invite
  const revokeAdminInvite = useCallback(
    async (emailKey: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || authUser.role !== 'admin') {
        return { ok: false, error: 'Admin permission required.' };
      }
      try {
        await deleteDoc(doc(db, 'adminInvites', emailKey));
        setAdminInvites((prev) => prev.filter((inv) => inv.emailKey !== emailKey));
        return { ok: true };
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `adminInvites/${emailKey}`);
        return { ok: false, error: 'Failed to revoke admin invite.' };
      }
    },
    [authUser]
  );

  // Serialize Firestore Timestamps to ISO strings for JSON downloads and archive payloads
  const serializeFirestoreData = (value: unknown): unknown => {
    if (value instanceof Timestamp) return value.toDate().toISOString();
    if (Array.isArray(value)) return value.map((v) => serializeFirestoreData(v));
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v === undefined) continue;
        out[k] = serializeFirestoreData(v);
      }
      return out;
    }
    return value;
  };

  // Admin: delete a registered account or guest account with full restorable archive
  const deleteAccountWithArchive = useCallback(
    async (
      accountType: 'user' | 'guest',
      id: string,
      reason = 'Deleted by admin'
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || authUser.role !== 'admin') {
        return { ok: false, error: 'Admin access required.' };
      }

      const archiveId = toSafeDocId(`arch_${accountType}_${Date.now()}_${randomAlnum(6)}`);
      const safeReason = sanitizeStr(reason, 200, 'Deleted by admin');

      try {
        if (accountType === 'user') {
          if (id === authUser.uid) {
            return { ok: false, error: 'You cannot delete your own active Admin account.' };
          }
          const userRef = doc(db, 'users', id);
          const userSnap = await getDoc(userRef);
          if (!userSnap.exists()) {
            return { ok: false, error: 'User account not found.' };
          }
          const userData = userSnap.data();
          const email = String(userData.email || '');
          if (email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
            return { ok: false, error: 'Primary Owner Admin account cannot be deleted.' };
          }

          const [foldersSnap, portfolioSnap, wishlistSnap, tradesSnap] = await Promise.all([
            getDocs(query(collection(db, `users/${id}/folders`), limit(100))),
            getDocs(query(collection(db, `users/${id}/portfolio`), limit(600))),
            getDocs(query(collection(db, `users/${id}/wishlist`), limit(400))),
            getDocs(query(collection(db, 'tradeListings'), where('ownerId', '==', id), limit(60))),
          ]);

          const foldersData = foldersSnap.docs.map((d) =>
            serializeFirestoreData({ id: d.id, ...d.data() })
          ) as Record<string, unknown>[];
          const portfolioData = portfolioSnap.docs.map((d) =>
            serializeFirestoreData({ id: d.id, ...d.data() })
          ) as Record<string, unknown>[];
          const wishlistData = wishlistSnap.docs.map((d) =>
            serializeFirestoreData({ id: d.id, ...d.data() })
          ) as Record<string, unknown>[];
          const tradesData = tradesSnap.docs.map((d) =>
            serializeFirestoreData({ id: d.id, ...d.data() })
          ) as Record<string, unknown>[];

          // 1. Write restorable archive document first
          await setDoc(doc(db, 'deletedAccounts', archiveId), {
            archiveId,
            accountType: 'user',
            originalId: id,
            displayName: sanitizeStr(String(userData.displayName || 'Collector'), 80, 'Collector'),
            email: sanitizeStr(email, 120),
            photoUrl: sanitizeStr(String(userData.photoUrl || ''), 500),
            role: userData.role === 'admin' ? 'admin' : 'user',
            profileData: serializeFirestoreData(userData) as Record<string, unknown>,
            folders: foldersData.slice(0, 100),
            portfolio: portfolioData.slice(0, 600),
            wishlist: wishlistData.slice(0, 400),
            tradeListings: tradesData.slice(0, 60),
            deletedAt: serverTimestamp(),
            deletedByUid: authUser.uid,
            deletedByEmail: sanitizeStr(authUser.email, 120),
            reason: safeReason,
          });

          // 2. Delete live subcollections in safe chunks
          for (const snap of [portfolioSnap, wishlistSnap, foldersSnap]) {
            const docs = snap.docs;
            for (let i = 0; i < docs.length; i += 400) {
              const batch = writeBatch(db);
              for (const sd of docs.slice(i, i + 400)) {
                batch.delete(sd.ref);
              }
              await batch.commit();
            }
          }

          // 3. Delete live trade listings
          if (!tradesSnap.empty) {
            const tradeBatch = writeBatch(db);
            for (const td of tradesSnap.docs) {
              tradeBatch.delete(td.ref);
            }
            await tradeBatch.commit();
          }

          // 4. Release collector handle and admin marker if present
          const keyToRelease =
            typeof userData.handleKey === 'string' && userData.handleKey.length === 64
              ? userData.handleKey
              : userData.displayName
              ? await computeHandleKey(String(userData.displayName))
              : null;
          if (keyToRelease) {
            const hSnap = await getDoc(doc(db, 'handles', keyToRelease));
            if (hSnap.exists() && hSnap.data().ownerId === id) {
              await deleteDoc(doc(db, 'handles', keyToRelease));
            }
          }
          const adminSnap = await getDoc(doc(db, 'admins', id));
          if (adminSnap.exists()) {
            await deleteDoc(doc(db, 'admins', id));
          }

          // 5. Delete live user document and update capacity counter
          await deleteDoc(userRef);
          const remainingUsersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
          await updateDoc(doc(db, 'config', 'access'), {
            currentUserCount: Math.max(0, remainingUsersSnap.size),
            updatedAt: serverTimestamp(),
          });
          await refreshAccessConfig();
        } else {
          // Guest account deletion with archive
          const guestRef = doc(db, 'guestAccounts', id);
          const [guestSnap, tradesSnap] = await Promise.all([
            getDoc(guestRef),
            getDocs(query(collection(db, 'tradeListings'), where('ownerId', '==', id), limit(60))),
          ]);

          if (!guestSnap.exists() && tradesSnap.empty) {
            return { ok: false, error: 'Guest account data not found.' };
          }

          const gData = guestSnap.exists() ? guestSnap.data() : {};
          const tradesData = tradesSnap.docs.map((d) =>
            serializeFirestoreData({ id: d.id, ...d.data() })
          ) as Record<string, unknown>[];
          const displayName = sanitizeStr(
            String(
              gData.displayName ||
                (tradesSnap.docs[0]?.data().ownerName as string | undefined) ||
                'Guest Collector'
            ),
            80,
            'Guest Collector'
          );

          await setDoc(doc(db, 'deletedAccounts', archiveId), {
            archiveId,
            accountType: 'guest',
            originalId: id,
            displayName,
            email: '',
            photoUrl: '',
            role: 'guest',
            profileData: guestSnap.exists()
              ? (serializeFirestoreData(gData) as Record<string, unknown>)
              : { guestId: id, displayName, source: 'trades_only' },
            folders: Array.isArray(gData.folders)
              ? (serializeFirestoreData(gData.folders.slice(0, 100)) as Record<string, unknown>[])
              : [],
            portfolio: Array.isArray(gData.portfolio)
              ? (serializeFirestoreData(gData.portfolio.slice(0, 600)) as Record<string, unknown>[])
              : [],
            wishlist: Array.isArray(gData.wishlist)
              ? (serializeFirestoreData(gData.wishlist.slice(0, 400)) as Record<string, unknown>[])
              : [],
            tradeListings: tradesData.slice(0, 60),
            deletedAt: serverTimestamp(),
            deletedByUid: authUser.uid,
            deletedByEmail: sanitizeStr(authUser.email, 120),
            reason: safeReason,
          });

          if (!tradesSnap.empty) {
            const tradeBatch = writeBatch(db);
            for (const td of tradesSnap.docs) {
              tradeBatch.delete(td.ref);
            }
            await tradeBatch.commit();
          }
          if (guestSnap.exists()) {
            await deleteDoc(guestRef);
          }
        }

        await loadAdminDashboardData();
        return { ok: true };
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `${accountType}:${id}`);
        return { ok: false, error: 'Failed to delete and archive account.' };
      }
    },
    [authUser, refreshAccessConfig, loadAdminDashboardData]
  );

  // Admin: restore a previously deleted registered account or guest account from /deletedAccounts/{archiveId}
  const restoreDeletedAccount = useCallback(
    async (archiveId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || authUser.role !== 'admin') {
        return { ok: false, error: 'Admin access required.' };
      }
      try {
        const archiveRef = doc(db, 'deletedAccounts', archiveId);
        const archiveSnap = await getDoc(archiveRef);
        if (!archiveSnap.exists()) {
          return { ok: false, error: 'Deleted account archive not found.' };
        }
        const arch = archiveSnap.data();
        const accountType = arch.accountType === 'guest' ? 'guest' : 'user';
        const originalId = String(arch.originalId || '');
        if (!originalId) {
          return { ok: false, error: 'Invalid archive originalId.' };
        }

        const profileData = (arch.profileData && typeof arch.profileData === 'object'
          ? arch.profileData
          : {}) as Record<string, unknown>;
        const foldersArr = Array.isArray(arch.folders)
          ? (arch.folders as Record<string, unknown>[])
          : [];
        const portfolioArr = Array.isArray(arch.portfolio)
          ? (arch.portfolio as Record<string, unknown>[])
          : [];
        const wishlistArr = Array.isArray(arch.wishlist)
          ? (arch.wishlist as Record<string, unknown>[])
          : [];
        const tradesArr = Array.isArray(arch.tradeListings)
          ? (arch.tradeListings as Record<string, unknown>[])
          : [];

        if (accountType === 'user') {
          const displayName = sanitizeStr(String(arch.displayName || profileData.displayName || 'Collector'), 80, 'Collector');
          const email = sanitizeStr(String(arch.email || profileData.email || 'restored@user.local'), 120, 'restored@user.local');
          const photoUrl = sanitizeStr(String(arch.photoUrl || profileData.photoUrl || ''), 500);
          const role: 'admin' | 'user' = arch.role === 'admin' ? 'admin' : 'user';
          const jpRate = clamp(Math.round(Number(profileData.jpRate) || 100), 1, 10000);
          const usRate = clamp(Math.round(Number(profileData.usRate) || 15000), 100, 200000);
          const valModeRaw = String(profileData.valuationMode || 'jp_first');
          const valuationMode =
            valModeRaw === 'us_first' || valModeRaw === 'lowest' || valModeRaw === 'highest'
              ? valModeRaw
              : 'jp_first';
          const preferredLang = profileData.preferredLang === 'en' ? 'en' : 'jp';
          const theme = profileData.theme === 'light' ? 'light' : 'dark';
          const handleKey = await computeHandleKey(displayName);

          // 1. Restore user profile
          await setDoc(doc(db, 'users', originalId), {
            uid: originalId,
            displayName,
            handleKey,
            email,
            photoUrl,
            role,
            jpRate,
            usRate,
            valuationMode,
            preferredLang,
            theme,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastActiveAt: serverTimestamp(),
          });

          // 2. Re-reserve collector handle if available
          const hRef = doc(db, 'handles', handleKey);
          const hSnap = await getDoc(hRef);
          if (!hSnap.exists()) {
            await setDoc(hRef, {
              handleKey,
              displayName: sanitizeStr(displayName, 60, 'Collector'),
              ownerId: originalId,
              role,
              updatedAt: serverTimestamp(),
            });
          }

          // Restore admin marker if previously admin
          if (role === 'admin') {
            const adminRef = doc(db, 'admins', originalId);
            const adminSnap = await getDoc(adminRef);
            if (!adminSnap.exists()) {
              await setDoc(adminRef, {
                uid: originalId,
                email,
                createdAt: serverTimestamp(),
              });
            }
          }

          // 3. Restore folders first so every folderId exists before portfolio/wishlist writes
          const validFolderIds = new Set<string>();
          const folderBatch = writeBatch(db);
          const ensureDefaults = [
            { id: DEFAULT_FOLDER_ID, name: 'Unfoldered', isPile: true },
            { id: SOLD_FOLDER_ID, name: 'Sold', isPile: true },
          ];
          for (const f of foldersArr.slice(0, 100)) {
            const fid = toSafeDocId(String(f.id || ''));
            if (!fid || validFolderIds.has(fid)) continue;
            validFolderIds.add(fid);
            folderBatch.set(doc(db, 'users', originalId, 'folders', fid), {
              id: fid,
              ownerId: originalId,
              name: sanitizeStr(String(f.name || 'Folder'), 60, 'Folder'),
              isPile: Boolean(f.isPile),
              isDefault: Boolean(f.isDefault) || isDefaultFolderId(fid),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          for (const def of ensureDefaults) {
            if (!validFolderIds.has(def.id)) {
              validFolderIds.add(def.id);
              folderBatch.set(doc(db, 'users', originalId, 'folders', def.id), {
                id: def.id,
                ownerId: originalId,
                name: def.name,
                isPile: def.isPile,
                isDefault: true,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
          await folderBatch.commit();

          // 4. Restore portfolio & wishlist in chunks
          for (let i = 0; i < portfolioArr.length; i += 350) {
            const batch = writeBatch(db);
            let count = 0;
            for (const p of portfolioArr.slice(i, i + 350)) {
              const itemId = toSafeDocId(String(p.id || `item_${Date.now()}_${count}`));
              const variantId = sanitizeStr(String(p.variantId || ''), 80);
              if (!variantId) continue;
              const rawFid = toSafeDocId(String(p.folderId || DEFAULT_FOLDER_ID));
              const fid = validFolderIds.has(rawFid) ? rawFid : DEFAULT_FOLDER_ID;
              batch.set(doc(db, 'users', originalId, 'portfolio', itemId), {
                id: itemId,
                ownerId: originalId,
                variantId,
                edition: sanitizeEdition(p.edition),
                condition: sanitizeCondition(p.condition),
                quantity: clamp(Math.round(Number(p.quantity) || 1), 1, 999),
                buyPriceIdr: clamp(Math.round(Number(p.buyPriceIdr) || 0), 0, 10000000000),
                folderId: fid,
                binder: sanitizeStr(String(p.binder || 'Unfoldered'), 60, 'Unfoldered'),
                notes: sanitizeStr(String(p.notes || ''), 300),
                addedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              count += 1;
            }
            if (count > 0) await batch.commit();
          }

          for (let i = 0; i < wishlistArr.length; i += 350) {
            const batch = writeBatch(db);
            let count = 0;
            for (const w of wishlistArr.slice(i, i + 350)) {
              const wid = toSafeDocId(String(w.id || `wish_${Date.now()}_${count}`));
              const variantId = sanitizeStr(String(w.variantId || ''), 80);
              if (!variantId) continue;
              const rawFid = toSafeDocId(String(w.folderId || DEFAULT_FOLDER_ID));
              const fid = validFolderIds.has(rawFid) ? rawFid : DEFAULT_FOLDER_ID;
              const targetPrice =
                typeof w.targetPriceIdr === 'number' && Number.isFinite(w.targetPriceIdr)
                  ? clamp(Math.round(w.targetPriceIdr), 0, 10000000000)
                  : null;
              batch.set(doc(db, 'users', originalId, 'wishlist', wid), {
                id: wid,
                ownerId: originalId,
                variantId,
                folderId: fid,
                edition: sanitizeEdition(w.edition),
                quantity: clamp(Math.round(Number(w.quantity) || 1), 1, 50),
                targetPriceIdr: targetPrice,
                notes: sanitizeStr(String(w.notes || ''), 300),
                addedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              count += 1;
            }
            if (count > 0) await batch.commit();
          }

          // Update capacity counter
          const allUsersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
          await updateDoc(doc(db, 'config', 'access'), {
            currentUserCount: allUsersSnap.size,
            updatedAt: serverTimestamp(),
          });
          await refreshAccessConfig();
        } else {
          // Restore Guest account snapshot
          const hasSnapshot =
            typeof profileData.guestKeyHash === 'string' ||
            foldersArr.length > 0 ||
            portfolioArr.length > 0 ||
            wishlistArr.length > 0;
          if (hasSnapshot && /^guest_[a-zA-Z0-9_-]{12,58}$/.test(originalId)) {
            const guestKeyHash =
              typeof profileData.guestKeyHash === 'string' && /^[0-9a-f]{64}$/.test(profileData.guestKeyHash)
                ? profileData.guestKeyHash
                : await sha256Hex(randomAlnum(32));
            await setDoc(doc(db, 'guestAccounts', originalId), {
              guestId: originalId,
              guestKeyHash,
              displayName: sanitizeStr(String(arch.displayName || 'Guest Collector'), 60, 'Guest Collector'),
              preferredLang: profileData.preferredLang === 'en' ? 'en' : 'jp',
              jpRate: clamp(Math.round(Number(profileData.jpRate) || 100), 1, 10000),
              usRate: clamp(Math.round(Number(profileData.usRate) || 15000), 100, 200000),
              folders: foldersArr.slice(0, 50),
              portfolio: portfolioArr.slice(0, 500),
              wishlist: wishlistArr.slice(0, 300),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
            });
          }
        }

        // Restore archived trade listings (both user and guest)
        if (tradesArr.length > 0) {
          const tradeBatch = writeBatch(db);
          let restoredTrades = 0;
          for (const t of tradesArr.slice(0, 60)) {
            const listingId = toSafeDocId(String(t.id || `trade_rest_${Date.now()}_${restoredTrades}`));
            const rawItems = Array.isArray(t.items) ? (t.items as Record<string, unknown>[]) : [];
            const safeItems = rawItems
              .slice(0, 30)
              .map((it) => {
                const customVal =
                  typeof it.customUnitIdr === 'number' && Number.isFinite(it.customUnitIdr)
                    ? clamp(Math.round(it.customUnitIdr), 0, 10000000000)
                    : undefined;
                return {
                  variantId: sanitizeStr(String(it.variantId || ''), 80),
                  quantity: clamp(Math.round(Number(it.quantity) || 1), 1, 99),
                  ...(customVal !== undefined ? { customUnitIdr: customVal } : {}),
                };
              })
              .filter((it) => it.variantId.length > 0);
            if (safeItems.length === 0) continue;

            const safeType = sanitizeTradeType(t.type);
            const rawWantItems = Array.isArray(t.wantItems) ? (t.wantItems as Record<string, unknown>[]) : [];
            const safeWantItems =
              safeType === 'WTT'
                ? rawWantItems
                    .slice(0, 30)
                    .map((it) => ({
                      variantId: sanitizeStr(String(it.variantId || ''), 80),
                      quantity: clamp(Math.round(Number(it.quantity) || 1), 1, 99),
                    }))
                    .filter((it) => it.variantId.length > 0)
                : [];
            const parsedExp = typeof t.listingExpiresAt === 'string' ? Date.parse(t.listingExpiresAt) : NaN;
            const safeExpTs = Timestamp.fromMillis(
              Number.isFinite(parsedExp) && parsedExp > Date.now()
                ? parsedExp
                : Date.now() + DEFAULT_LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000
            );
            const safeStatus: 'active' | 'closed' = t.status === 'closed' ? 'closed' : 'active';
            const safePayment = sanitizePaymentMethods(t.paymentMethods);
            const safeContact = sanitizeContactMethod(t.contactMethod) || 'Discord';

            const payload: Record<string, unknown> = {
              id: listingId,
              ownerId: originalId,
              ownerRole:
                accountType === 'guest'
                  ? 'guest'
                  : arch.role === 'admin'
                  ? 'admin'
                  : 'user',
              ownerName: sanitizeStr(String(t.ownerName || arch.displayName || 'Collector'), 60, 'Collector'),
              ownerPhotoUrl: sanitizeStr(String(t.ownerPhotoUrl || arch.photoUrl || ''), 500),
              type: safeType,
              title: sanitizeStr(String(t.title || `${safeType} Lot`), 120, `${safeType} Lot`),
              city: sanitizeStr(String(t.city || 'Indonesia'), 60, 'Indonesia'),
              paymentMethods: safePayment,
              contactMethod: safeContact,
              contactValue: sanitizeStr(String(t.contactValue || arch.displayName || 'Contact'), 120, 'Contact'),
              edition: sanitizeEdition(t.edition),
              condition: sanitizeCondition(t.condition),
              priceRatePercent: clamp(Math.round(Number(t.priceRatePercent) || 100), 0, 1000),
              items: safeItems,
              notes: sanitizeStr(String(t.notes || ''), 500),
              status: safeStatus,
              listingExpiresAt: safeExpTs,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (typeof t.codMeetupLocation === 'string' && t.codMeetupLocation) {
              payload.codMeetupLocation = sanitizeStr(t.codMeetupLocation, 120);
            }
            if (typeof t.codPaymentOption === 'string' && t.codPaymentOption) {
              payload.codPaymentOption = sanitizeStr(t.codPaymentOption, 120);
            }
            if (typeof t.deliveryService === 'string' && t.deliveryService) {
              payload.deliveryService = sanitizeStr(t.deliveryService, 120);
            }
            if (typeof t.deliveryPaymentOption === 'string' && t.deliveryPaymentOption) {
              payload.deliveryPaymentOption = sanitizeStr(t.deliveryPaymentOption, 120);
            }
            if (typeof t.lockedJpRate === 'number' && Number.isFinite(t.lockedJpRate)) {
              payload.lockedJpRate = clamp(Math.round(t.lockedJpRate), 1, 10000);
            }
            if (typeof t.lockedUsRate === 'number' && Number.isFinite(t.lockedUsRate)) {
              payload.lockedUsRate = clamp(Math.round(t.lockedUsRate), 100, 200000);
            }
            if (safeWantItems.length > 0) {
              payload.wantItems = safeWantItems;
            }
            tradeBatch.set(doc(db, 'tradeListings', listingId), payload);
            restoredTrades += 1;
          }
          if (restoredTrades > 0) {
            await tradeBatch.commit();
          }
        }

        // Remove archive entry once successfully restored
        await deleteDoc(archiveRef);
        await loadAdminDashboardData();
        return { ok: true };
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `deletedAccounts/${archiveId}`);
        return { ok: false, error: 'Failed to restore account from archive.' };
      }
    },
    [authUser, refreshAccessConfig, loadAdminDashboardData]
  );

  // Admin: permanently purge an archive doc to reclaim Firebase storage
  const purgeDeletedArchive = useCallback(
    async (archiveId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || authUser.role !== 'admin') {
        return { ok: false, error: 'Admin access required.' };
      }
      try {
        await deleteDoc(doc(db, 'deletedAccounts', archiveId));
        await loadAdminDashboardData();
        return { ok: true };
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `deletedAccounts/${archiveId}`);
        return { ok: false, error: 'Failed to purge archive.' };
      }
    },
    [authUser, loadAdminDashboardData]
  );

  // Admin: download single account (registered user, guest, or deleted archive) as JSON
  const exportAccountData = useCallback(
    async (
      accountType: 'user' | 'guest' | 'deleted',
      id: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || authUser.role !== 'admin') {
        return { ok: false, error: 'Admin access required.' };
      }
      try {
        const dateTag = new Date().toISOString().slice(0, 10);
        if (accountType === 'user') {
          const [uSnap, fSnap, pSnap, wSnap, tSnap] = await Promise.all([
            getDoc(doc(db, 'users', id)),
            getDocs(query(collection(db, `users/${id}/folders`), limit(100))),
            getDocs(query(collection(db, `users/${id}/portfolio`), limit(600))),
            getDocs(query(collection(db, `users/${id}/wishlist`), limit(400))),
            getDocs(query(collection(db, 'tradeListings'), where('ownerId', '==', id), limit(60))),
          ]);
          if (!uSnap.exists()) return { ok: false, error: 'Account not found.' };
          const payload = {
            exportedAt: new Date().toISOString(),
            accountType: 'user',
            uid: id,
            profile: serializeFirestoreData(uSnap.data()),
            folders: fSnap.docs.map((d) => serializeFirestoreData({ id: d.id, ...d.data() })),
            portfolio: pSnap.docs.map((d) => serializeFirestoreData({ id: d.id, ...d.data() })),
            wishlist: wSnap.docs.map((d) => serializeFirestoreData({ id: d.id, ...d.data() })),
            tradeListings: tSnap.docs.map((d) => serializeFirestoreData({ id: d.id, ...d.data() })),
          };
          downloadJsonFile(`holick-user-${toSafeDocId(id)}-${dateTag}.json`, payload);
          return { ok: true };
        }

        if (accountType === 'guest') {
          const [gSnap, tSnap] = await Promise.all([
            getDoc(doc(db, 'guestAccounts', id)),
            getDocs(query(collection(db, 'tradeListings'), where('ownerId', '==', id), limit(60))),
          ]);
          const payload = {
            exportedAt: new Date().toISOString(),
            accountType: 'guest',
            guestId: id,
            snapshot: gSnap.exists() ? serializeFirestoreData(gSnap.data()) : null,
            tradeListings: tSnap.docs.map((d) => serializeFirestoreData({ id: d.id, ...d.data() })),
          };
          downloadJsonFile(`holick-guest-${toSafeDocId(id)}-${dateTag}.json`, payload);
          return { ok: true };
        }

        const aSnap = await getDoc(doc(db, 'deletedAccounts', id));
        if (!aSnap.exists()) return { ok: false, error: 'Archived account not found.' };
        const payload = {
          exportedAt: new Date().toISOString(),
          accountType: 'deleted_archive',
          archive: serializeFirestoreData({ id: aSnap.id, ...aSnap.data() }),
        };
        downloadJsonFile(`holick-archive-${toSafeDocId(id)}-${dateTag}.json`, payload);
        return { ok: true };
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `${accountType}/${id}`);
        return { ok: false, error: 'Could not export account data.' };
      }
    },
    [authUser]
  );

  // Admin: download complete platform snapshot (all users + collections + guests + deleted archives + trades)
  const exportAllAccountsData = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!authUser || authUser.role !== 'admin') {
      return { ok: false, error: 'Admin access required.' };
    }
    try {
      const [usersSnap, guestsSnap, deletedSnap, tradesSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(300))),
        getDocs(query(collection(db, 'guestAccounts'), limit(300))),
        getDocs(query(collection(db, 'deletedAccounts'), limit(300))),
        getDocs(query(collection(db, 'tradeListings'), limit(500))),
      ]);

      const usersFull = await Promise.all(
        usersSnap.docs.map(async (uDoc) => {
          const uid = uDoc.id;
          const [fSnap, pSnap, wSnap] = await Promise.all([
            getDocs(query(collection(db, `users/${uid}/folders`), limit(100))),
            getDocs(query(collection(db, `users/${uid}/portfolio`), limit(600))),
            getDocs(query(collection(db, `users/${uid}/wishlist`), limit(400))),
          ]);
          return {
            uid,
            profile: serializeFirestoreData(uDoc.data()),
            folders: fSnap.docs.map((d) => serializeFirestoreData({ id: d.id, ...d.data() })),
            portfolio: pSnap.docs.map((d) => serializeFirestoreData({ id: d.id, ...d.data() })),
            wishlist: wSnap.docs.map((d) => serializeFirestoreData({ id: d.id, ...d.data() })),
          };
        })
      );

      const payload = {
        exportedAt: new Date().toISOString(),
        exportedBy: authUser.email,
        firebaseUsage,
        registeredAccounts: usersFull,
        guestAccounts: guestsSnap.docs.map((d) =>
          serializeFirestoreData({ id: d.id, ...d.data() })
        ),
        deletedArchives: deletedSnap.docs.map((d) =>
          serializeFirestoreData({ id: d.id, ...d.data() })
        ),
        tradeListings: tradesSnap.docs.map((d) =>
          serializeFirestoreData({ id: d.id, ...d.data() })
        ),
      };

      const dateTag = new Date().toISOString().slice(0, 10);
      downloadJsonFile(`holick-admin-full-export-${dateTag}.json`, payload);
      return { ok: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
      return { ok: false, error: 'Could not export all accounts data.' };
    }
  }, [authUser, firebaseUsage]);

  // Run 1-year dormant account cleanup automatically once when an Admin signs in
  useEffect(() => {
    if (!isCloudActive || !authUser || authUser.role !== 'admin') return;
    if (autoDormantSweptUidRef.current === authUser.uid) return;
    autoDormantSweptUidRef.current = authUser.uid;
    runDormantAccountCleanup().catch(() => {
      // Non-fatal background sweep
    });
  }, [isCloudActive, authUser, runDormantAccountCleanup]);

  return {
    variants,
    customVariants,
    products,
    stats,
    loading,
    refreshing,
    error,
    refreshMarket: () => fetchMarket(true),
    importExternalCards,
    removeCustomCard,
    clearCustomCards,
    exportCustomCardsJson,
    variantMap,
    productMap,
    folderMap,
    ownedVariantIds,
    wishlistVariantIds,
    ownedCountsByVariant,
    wishlistCountsByVariant,
    // Auth & Cloud status
    authReady,
    firebaseUser,
    authUser,
    accountStatus,
    authError,
    signingIn,
    isCloudActive,
    accessConfig,
    localUnsyncedCount,
    localUnsyncedSummary,
    localSyncDecision,
    shouldPromptLocalSync,
    importingLocal,
    tradesLoading,
    signInWithGoogle,
    clearAuthError,
    signOutUser,
    updateAccessConfig,
    importLocalDataToCloud,
    declineUploadLocalDataAsGuest,
    // Admin Dashboard, Firebase Storage Metrics, Dormant Cleanup & Multi-Admin Management
    dormantSweepLoading,
    dormantSweepSummary,
    runDormantAccountCleanup,
    registeredUsers,
    guestAccounts,
    deletedAccounts,
    adminInvites,
    firebaseUsage,
    adminDashboardLoading,
    usersLoading,
    updatingAdminUid,
    loadRegisteredUsers,
    loadAdminDashboardData,
    setUserAdminRole,
    createAdminByEmail,
    revokeAdminInvite,
    deleteAccountWithArchive,
    restoreDeletedAccount,
    purgeDeletedArchive,
    exportAccountData,
    exportAllAccountsData,
    // Portable Local Account & Permanent Self-Delete
    localAccountMeta,
    createLocalAccount,
    deletingOwnAccount,
    deleteMyAccountPermanently,
    // Guest Backup & 24h Reminder
    lastBackupAt,
    guestSavedCounts,
    shouldShowBackupReminder,
    snoozeBackupReminder,
    exportBackupJson,
    importBackupJson,
    // App State
    guestOwnerId,
    collectorHandle,
    updateCollectorHandle,
    rates: localState.rates,
    preferredLang: localState.preferredLang,
    theme: localState.theme,
    folders,
    portfolio,
    wishlist,
    tradeListings,
    closedTradeListings,
    // Mutations
    setRates,
    resetRates,
    setPreferredLang,
    toggleTheme,
    createFolder,
    updateFolder,
    renameFolder,
    toggleFolderPile,
    deleteFolder,
    reorderFolders,
    reorderPortfolioItems,
    reorderWishlistItems,
    importFolderCards,
    addToPortfolio,
    updatePortfolioItem,
    removePortfolioItem,
    setCardPortfolioQuantity,
    movePortfolioItemToFolder,
    bulkMovePortfolioItems,
    createFolderAndMovePortfolioItem,
    bulkAddPortfolio,
    toggleWishlist,
    upsertWishlistCards,
    updateWishlistItem,
    removeWishlistItem,
    setCardWishlistQuantity,
    moveWishlistItemToFolder,
    duplicateWishlistItemToFolder,
    acquireWishlistCopies,
    addTradeListing,
    updateTradeListing,
    closeTradeListing,
    removeTradeListing,
    interestedListingIds,
    togglingInterestId,
    toggleListingInterest,
    captureCollectionSnapshot,
    restoreCollectionSnapshot,
  };
}
