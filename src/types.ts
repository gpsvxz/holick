export type CardCategory = 'oshi' | 'holomem' | 'support' | 'cheer';

export interface CardSkill {
  kind: string;
  cost: string;
  name: string;
  text: string;
}

export interface CardVariant {
  id: string;
  cardNumber: string;
  artIndex: number;
  nameEn: string;
  nameJp: string;
  cardType: CardCategory;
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
  skills: CardSkill[];
  imgJp: string | null;
  imgEn: string | null;
  priceJpy: number | null;
  priceUsd: number | null;
  jpUpdatedAt: string | null;
  usUpdatedAt: string | null;
  yuyuteiKeys: string[];
  tcgplayerKeys: string[];
  isCheer: boolean;
  isCustomImport?: boolean;
}

export interface ProductInfo {
  code: string;
  nameEn: string;
  nameJp: string;
  shortNameEn: string;
  shortNameJp: string;
  releaseDateJp: string | null;
  releaseDateEn: string | null;
  category: string;
}

export interface MarketStats {
  totalVariants: number;
  totalCards: number;
  pricedJp: number;
  pricedUs: number;
  pricedBoth: number;
  fetchedAt: string;
}

export interface MarketResponse {
  variants: CardVariant[];
  products: ProductInfo[];
  stats: MarketStats;
}

export interface HistoryPoint {
  ts: number;
  date: string;
  jpy?: number;
  usd?: number;
}

export interface CardHistoryResponse {
  cardNumber: string;
  seriesByKey: Record<string, HistoryPoint[]>;
}

export type ValuationMode = 'jp_first' | 'us_first' | 'lowest' | 'highest';

export interface ExchangeRates {
  jpRate: number;
  usRate: number;
  valuationMode: ValuationMode;
}

export type CardEdition = 'JP' | 'EN';

export type CardCondition = 'Raw NM' | 'Raw LP' | 'PSA 10' | 'PSA 9' | 'BGS 9.5' | 'CGC 10';

export const DEFAULT_FOLDER_ID = 'unfoldered';
export const SOLD_FOLDER_ID = 'sold';
export const STAPLES_FOLDER_ID = 'support_staples';

export function isDefaultFolderId(folderId: string): boolean {
  return folderId === DEFAULT_FOLDER_ID || folderId === SOLD_FOLDER_ID || folderId === STAPLES_FOLDER_ID;
}

export type PortfolioViewMode = 'grid' | 'binder' | 'compact' | 'list' | 'table';

export type PortfolioCardSortMode = 'number-rarity' | 'manual' | 'value-desc' | 'value-asc' | 'name-asc';

export interface PortfolioFolder {
  id: string;
  ownerId?: string;
  name: string;
  /** true = Pile of Cards mode, false = Deck Mode (Oshi / Holomem / Support / Cheer) */
  isPile: boolean;
  isDefault?: boolean;
  parentId?: string | null;
  sortOrder?: number;
  cardSortMode?: PortfolioCardSortMode;
  excludeFromValuation?: boolean;
  importedFolderIds?: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface PortfolioItem {
  id: string;
  variantId: string;
  edition: CardEdition;
  condition?: CardCondition | string;
  quantity: number;
  buyPriceIdr: number;
  folderId: string;
  binder: string;
  sortOrder?: number;
  addedAt: string;
  notes?: string;
}

export interface WishlistItem {
  id: string;
  variantId: string;
  /** Each wishlist entry belongs to a single folder so the same card can be tracked independently across folders */
  folderId: string;
  edition: CardEdition;
  /** Desired number of copies to acquire (1..50) */
  quantity: number;
  targetPriceIdr: number | null;
  sortOrder?: number;
  addedAt: string;
  notes?: string;
}

export type TradeType = 'WTS' | 'WTB' | 'WTT' | 'GIVEAWAY';

export type PaymentMethod = 'COD' | 'Delivery';

export type ContactMethod = 'Discord' | 'Twitter' | 'WhatsApp' | 'Facebook' | 'Others';

export type ListingOwnerRole = 'admin' | 'user' | 'guest';

export interface TradeListingItem {
  variantId: string;
  quantity: number;
  customUnitIdr?: number | null;
}

export interface TradeListing {
  id: string;
  ownerId?: string;
  ownerRole?: ListingOwnerRole;
  ownerPhotoUrl?: string;
  /** True when listing is cryptographically bound to a portable/local account key hash */
  hasGuestKey?: boolean;
  type: TradeType;
  title: string;
  ownerName: string;
  city: string;
  paymentMethods: PaymentMethod[];
  /** Meetup location when COD is selected */
  codMeetupLocation?: string;
  /** Payment option for COD (e.g. Cash, QRIS, Bank Transfer on meetup) */
  codPaymentOption?: string;
  /** Courier / delivery service when Delivery is selected (e.g. JNE, J&T, Paxel, GoSend) */
  deliveryService?: string;
  /** Payment option for Delivery (e.g. Bank Transfer, QRIS, Tokopedia/Shopee) */
  deliveryPaymentOption?: string;
  /** Mandatory contact channel (Discord, Twitter, WhatsApp, Facebook, Others) */
  contactMethod?: ContactMethod;
  /** Mandatory contact handle, number, or profile link */
  contactValue?: string;
  edition: CardEdition;
  condition: CardCondition;
  priceRatePercent: number;
  /** Snapshot of JP/US rates used when this listing was published so viewer rate changes never alter listing prices */
  lockedJpRate?: number | null;
  lockedUsRate?: number | null;
  items: TradeListingItem[];
  /** Cards the trader wants to trade INTO (used for WTT listings) */
  wantItems?: TradeListingItem[];
  notes: string;
  status?: 'active' | 'closed';
  /** Active listing expiry date (default 1 month / 30 days, adjustable). Auto-closes when reached. */
  listingExpiresAt?: string | null;
  closedAt?: string | null;
  /** Permanent database removal timestamp (3 months / 90 days after closing). */
  expiresAt?: string | null;
  /** Number of collectors who clicked Show Interest on this listing */
  interestCount?: number;
  createdAt: string;
}

export interface RegisteredAccountInfo {
  uid: string;
  displayName: string;
  email: string;
  photoUrl: string;
  role: 'user' | 'admin';
  isBootstrapAdmin: boolean;
  lastActiveAt: string | null;
  createdAt: string;
  folderCount?: number;
  portfolioCount?: number;
  wishlistCount?: number;
  tradeCount?: number;
  estimatedBytes?: number;
}

export interface GuestAccountInfo {
  guestId: string;
  displayName: string;
  source: 'synced' | 'trades_only';
  folderCount: number;
  portfolioCount: number;
  wishlistCount: number;
  tradeCount: number;
  estimatedBytes: number;
  createdAt: string;
  lastActiveAt: string;
}

export interface AdminInviteInfo {
  emailKey: string;
  email: string;
  displayName: string;
  createdByEmail: string;
  createdAt: string;
}

export interface LocalAccountMeta {
  created: boolean;
  accountId: string;
  createdAt: string | null;
}

export interface DeletedAccountArchiveInfo {
  archiveId: string;
  accountType: 'user' | 'guest';
  originalId: string;
  displayName: string;
  email: string;
  photoUrl: string;
  role: 'user' | 'admin' | 'guest';
  folderCount: number;
  portfolioCount: number;
  wishlistCount: number;
  tradeCount: number;
  deletedAt: string;
  deletedByEmail: string;
  reason: string;
  estimatedBytes: number;
}

export interface FirebaseUsageMetrics {
  totalBytes: number;
  freeTierLimitBytes: number;
  usedPercent: number;
  remainingBytes: number;
  totalDocuments: number;
  breakdown: {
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
  };
  averages: {
    bytesPerAccount: number;
    bytesPerCardEntry: number;
    bytesPerTradeListing: number;
  };
  estimates: {
    moreAccountsByStorage: number;
    moreAccountsByCap: number;
    moreCardEntries: number;
    moreTradeListings: number;
  };
  measuredAt: string;
}

export interface DormantSweepSummary {
  checkedCount: number;
  dormantFound: number;
  deletedCount: number;
  ranAt: string;
}

export interface AccessConfig {
  maxUsers: number;
  currentUserCount: number;
  registrationOpen: boolean;
  storageUsedPercent?: number;
  storageUsedBytes?: number;
  storageMeasuredAt?: string | null;
}

export type CloudAccountStatus =
  | 'guest'
  | 'loading'
  | 'active'
  | 'capacity_full'
  | 'registration_closed'
  | 'unverified'
  | 'needs_admin_init';

export interface AuthUserInfo {
  uid: string;
  displayName: string;
  email: string;
  photoUrl: string;
  role: 'user' | 'admin';
}

export type ActiveTab = 'overview' | 'market' | 'portfolio' | 'wishlist' | 'trade' | 'guide' | 'admin';
