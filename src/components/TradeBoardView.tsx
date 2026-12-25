import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Gift,
  Heart,
  History,
  Link2,
  Lock,
  LogIn,
  MapPin,
  MessageCircle,
  PackageCheck,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Truck,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  SOLD_FOLDER_ID,
  STAPLES_FOLDER_ID,
  type AuthUserInfo,
  type CardEdition,
  type CardVariant,
  type ContactMethod,
  type ExchangeRates,
  type ListingOwnerRole,
  type PaymentMethod,
  type PortfolioFolder,
  type PortfolioItem,
  type TradeListing,
  type TradeListingItem,
  type TradeType,
  type WishlistItem,
} from '../types';
import { DEFAULT_LISTING_DURATION_DAYS } from '../store/useHoloStore';
import { fuzzySearchVariants } from '../utils/fuzzySearch';
import {
  computeVariantPrices,
  formatIdrInCurrency,
  formatIdrWithPrefs,
  formatRelativeDate,
} from '../utils/pricing';
import { useCurrency } from '../context/CurrencyContext';
import { EditionBadge, RarityBadge } from './CardBadges';
import { CardImage } from './CardImage';
import { CurrencySelector } from './CurrencySelector';
import { NumericInput } from './NumericInput';
import { RoleBadge } from './RoleBadge';

const PAYMENT_OPTIONS: PaymentMethod[] = ['COD', 'Delivery'];
const CONTACT_OPTIONS: Array<{ id: ContactMethod; placeholder: string }> = [
  { id: 'Discord', placeholder: 'e.g. @username or username#1234' },
  { id: 'Twitter', placeholder: 'e.g. @handle or x.com/handle' },
  { id: 'WhatsApp', placeholder: 'e.g. +62 812-3456-7890' },
  { id: 'Facebook', placeholder: 'e.g. Profile name or fb.com/username' },
  { id: 'Others', placeholder: 'e.g. Platform & handle/link (Instagram, Telegram, Email, etc.)' },
];
const DURATION_PRESETS = [
  { days: 7, label: '7d' },
  { days: 14, label: '14d' },
  { days: 30, label: '1 Month (30d)' },
  { days: 90, label: '90d' },
  { days: 365, label: '1 Year (365d)' },
];
const COD_PAYMENT_PRESETS = ['Cash', 'QRIS', 'Bank Transfer'];
const DELIVERY_SERVICE_PRESETS = ['JNE', 'J&T', 'Paxel', 'GoSend/Grab', 'SiCepat', 'AnterAja'];
const DELIVERY_PAYMENT_PRESETS = ['Bank Transfer', 'QRIS', 'Tokopedia/Shopee'];

function parseDeliveryServices(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of raw.split(',')) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(clean);
    }
  }
  return list;
}

function serializeDeliveryServices(selected: string[], pendingCustom = ''): string {
  const combined = [...selected, ...parseDeliveryServices(pendingCustom)];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of combined) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(clean);
    }
  }
  return unique.join(', ').slice(0, 120);
}

function formatShortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function buildListingShareUrl(listingId: string): string {
  if (typeof window === 'undefined') {
    return `?tab=trade&listing=${encodeURIComponent(listingId)}`;
  }
  return `${window.location.origin}${window.location.pathname}?tab=trade&listing=${encodeURIComponent(
    listingId
  )}`;
}

function formatPaymentSummary(listing: {
  paymentMethods?: PaymentMethod[];
  codMeetupLocation?: string;
  codPaymentOption?: string;
  deliveryService?: string;
  deliveryPaymentOption?: string;
}): string {
  const methods =
    Array.isArray(listing.paymentMethods) && listing.paymentMethods.length > 0
      ? listing.paymentMethods.filter((m) => m === 'COD' || m === 'Delivery')
      : [];
  const normalized: PaymentMethod[] = methods.length > 0 ? [methods[0]] : ['COD'];
  return normalized
    .map((m) => {
      if (m === 'COD') {
        const parts = [
          listing.codMeetupLocation?.trim() ? `Meetup: ${listing.codMeetupLocation.trim()}` : '',
          listing.codPaymentOption?.trim() ? `Pay: ${listing.codPaymentOption.trim()}` : '',
        ].filter(Boolean);
        return parts.length > 0 ? `COD (${parts.join(', ')})` : 'COD';
      }
      if (m === 'Delivery') {
        const parts = [
          listing.deliveryService?.trim() ? `Via: ${listing.deliveryService.trim()}` : '',
          listing.deliveryPaymentOption?.trim() ? `Pay: ${listing.deliveryPaymentOption.trim()}` : '',
        ].filter(Boolean);
        return parts.length > 0 ? `Delivery (${parts.join(', ')})` : 'Delivery';
      }
      return m;
    })
    .join(' | ');
}

function resolveListingOwnerRole(
  listing: TradeListing,
  authUser: AuthUserInfo | null
): ListingOwnerRole {
  if (authUser && listing.ownerId === authUser.uid) {
    return authUser.role === 'admin' ? 'admin' : 'user';
  }
  if (
    listing.ownerRole === 'admin' ||
    listing.ownerRole === 'user' ||
    listing.ownerRole === 'guest'
  ) {
    return listing.ownerRole;
  }
  if (
    !listing.ownerId ||
    listing.ownerId === 'local_guest' ||
    listing.ownerId.startsWith('guest_')
  ) {
    return 'guest';
  }
  return 'user';
}

function getActiveExpiryInfo(listing: TradeListing): {
  expiresAtMs: number;
  daysLeft: number;
  dateLabel: string;
} | null {
  const createdMs = Date.parse(listing.createdAt);
  const expMs = listing.listingExpiresAt
    ? Date.parse(listing.listingExpiresAt)
    : Number.isFinite(createdMs)
    ? createdMs + DEFAULT_LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000
    : NaN;
  if (!Number.isFinite(expMs)) return null;
  const daysLeft = Math.max(0, Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000)));
  return {
    expiresAtMs: expMs,
    daysLeft,
    dateLabel: formatShortDate(expMs),
  };
}

function getClosedDeletionInfo(listing: TradeListing): {
  deletesAtMs: number;
  daysLeft: number;
  dateLabel: string;
} | null {
  const expMs = listing.expiresAt
    ? Date.parse(listing.expiresAt)
    : listing.closedAt
    ? Date.parse(listing.closedAt) + 90 * 24 * 60 * 60 * 1000
    : NaN;
  if (!Number.isFinite(expMs)) return null;
  const daysLeft = Math.max(0, Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000)));
  return {
    deletesAtMs: expMs,
    daysLeft,
    dateLabel: formatShortDate(expMs),
  };
}

type ListingMutationPayload = Omit<
  TradeListing,
  'id' | 'createdAt' | 'ownerId' | 'ownerPhotoUrl' | 'status' | 'closedAt' | 'expiresAt'
> & {
  durationDays?: number;
};

interface TradeBoardViewProps {
  listings: TradeListing[];
  closedListings: TradeListing[];
  tradesLoading: boolean;
  authUser: AuthUserInfo | null;
  guestOwnerId: string;
  collectorHandle: string;
  isCloudActive: boolean;
  variants: CardVariant[];
  variantMap: Map<string, CardVariant>;
  portfolio: PortfolioItem[];
  folders?: PortfolioFolder[];
  wishlist: WishlistItem[];
  rates: ExchangeRates;
  preferredLang: 'jp' | 'en';
  highlightedListingId?: string | null;
  onClearHighlight?: () => void;
  onSignIn: () => void;
  onChangeHandle: (newHandle: string) => Promise<{ ok: boolean; error?: string }>;
  onDownloadBackup: () => void;
  onAddListing: (
    listing: ListingMutationPayload
  ) => Promise<{ id: string | null; error?: string }>;
  onUpdateListing: (
    id: string,
    patch: ListingMutationPayload
  ) => Promise<{ ok: boolean; error?: string }>;
  onCloseListing: (id: string) => Promise<void>;
  onRemoveListing: (id: string) => Promise<void>;
  interestedListingIds?: string[];
  togglingInterestId?: string | null;
  onToggleInterest?: (
    listing: TradeListing
  ) => Promise<{ ok: boolean; interested?: boolean; error?: string }>;
  onSelectCard: (variant: CardVariant) => void;
}

const DROPDOWN_PAGE_SIZE = 25;

export function TradeBoardView({
  listings,
  closedListings,
  tradesLoading,
  authUser,
  guestOwnerId,
  collectorHandle,
  isCloudActive,
  variants,
  variantMap,
  portfolio,
  folders = [],
  wishlist,
  rates,
  preferredLang,
  highlightedListingId = null,
  onClearHighlight,
  onSignIn,
  onChangeHandle,
  onDownloadBackup,
  onAddListing,
  onUpdateListing,
  onCloseListing,
  onRemoveListing,
  interestedListingIds = [],
  togglingInterestId = null,
  onToggleInterest,
  onSelectCard,
}: TradeBoardViewProps) {
  const { prefs: currencyPrefs, actionEdition } = useCurrency();
  const [accountScope, setAccountScope] = useState<'ALL' | 'MINE' | 'OTHERS' | 'CLOSED'>('ALL');
  const [filterType, setFilterType] = useState<'ALL' | TradeType>('ALL');
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | PaymentMethod>('ALL');
  const [editionFilter, setEditionFilter] = useState<'ALL' | CardEdition>('ALL');
  const effectiveEditionFilter: 'ALL' | CardEdition =
    actionEdition === 'mix' ? editionFilter : actionEdition;
  const [matchFilter, setMatchFilter] = useState<'ALL' | 'WISHLIST_HITS' | 'BUYER_HITS'>('ALL');
  const [surplusExpanded, setSurplusExpanded] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const composerRef = useRef<HTMLFormElement | null>(null);

  // Inline handle editor state
  const [editingHandle, setEditingHandle] = useState(false);
  const [handleDraft, setHandleDraft] = useState(collectorHandle);
  const [savingHandle, setSavingHandle] = useState(false);
  const [inlineHandleError, setInlineHandleError] = useState<string | null>(null);

  // Composer form state
  const [tradeType, setTradeType] = useState<'WTS' | 'WTB' | 'WTT'>('WTS');
  const [title, setTitle] = useState('');
  const [ownerName, setOwnerName] = useState(collectorHandle || '');
  const [city, setCity] = useState('Jakarta');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('COD');
  const [codMeetupLocation, setCodMeetupLocation] = useState('');
  const [codPaymentOption, setCodPaymentOption] = useState('');
  const [deliveryServices, setDeliveryServices] = useState<string[]>([]);
  const [customDeliveryService, setCustomDeliveryService] = useState('');
  const [deliveryPaymentOption, setDeliveryPaymentOption] = useState('');
  const [contactMethod, setContactMethod] = useState<ContactMethod>('Discord');
  const [contactValue, setContactValue] = useState('');
  const [durationDays, setDurationDays] = useState(DEFAULT_LISTING_DURATION_DAYS);
  const [edition, setEdition] = useState<CardEdition>('JP');
  const [priceRatePercent, setPriceRatePercent] = useState(100);
  const [notes, setNotes] = useState('');
  const [draftItems, setDraftItems] = useState<TradeListingItem[]>([]);
  const [cardSearch, setCardSearch] = useState('');
  const [cardDropdownOpen, setCardDropdownOpen] = useState(false);
  const [cardDropdownLimit, setCardDropdownLimit] = useState(DROPDOWN_PAGE_SIZE);
  const [draftWantItems, setDraftWantItems] = useState<TradeListingItem[]>([]);
  const [wantSearch, setWantSearch] = useState('');
  const [wantDropdownOpen, setWantDropdownOpen] = useState(false);
  const [wantDropdownLimit, setWantDropdownLimit] = useState(DROPDOWN_PAGE_SIZE);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [submittedAttempt, setSubmittedAttempt] = useState(false);
  const [pendingZeroPricePayload, setPendingZeroPricePayload] =
    useState<ListingMutationPayload | null>(null);

  const currentAccountRole: ListingOwnerRole = authUser
    ? authUser.role === 'admin'
      ? 'admin'
      : 'user'
    : 'guest';

  useEffect(() => {
    setHandleDraft(collectorHandle);
    setInlineHandleError(null);
    if (collectorHandle && !editingListingId) {
      setOwnerName(collectorHandle);
    }
  }, [collectorHandle, editingListingId]);

  // Deep-link handling (?tab=trade&listing=<id>)
  const highlightedInActive = useMemo(
    () => Boolean(highlightedListingId && listings.some((l) => l.id === highlightedListingId)),
    [highlightedListingId, listings]
  );
  const highlightedInClosed = useMemo(
    () => Boolean(highlightedListingId && closedListings.some((l) => l.id === highlightedListingId)),
    [highlightedListingId, closedListings]
  );

  useEffect(() => {
    if (!highlightedListingId || tradesLoading) return;
    if (highlightedInActive) {
      setAccountScope('ALL');
      setFilterType('ALL');
      setEditionFilter('ALL');
      setPaymentFilter('ALL');
    } else if (highlightedInClosed) {
      setAccountScope('CLOSED');
      setFilterType('ALL');
      setEditionFilter('ALL');
      setPaymentFilter('ALL');
    } else {
      return;
    }
    const timer = setTimeout(() => {
      const el = document.getElementById(`listing-${highlightedListingId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [highlightedListingId, tradesLoading, highlightedInActive, highlightedInClosed]);

  useEffect(() => {
    setCardDropdownLimit(DROPDOWN_PAGE_SIZE);
  }, [cardSearch]);

  useEffect(() => {
    setWantDropdownLimit(DROPDOWN_PAGE_SIZE);
  }, [wantSearch]);

  const handleSaveInlineHandle = async () => {
    const trimmed = handleDraft.trim();
    if (!trimmed) return;
    setSavingHandle(true);
    setInlineHandleError(null);
    try {
      const res = await onChangeHandle(trimmed);
      if (res.ok) {
        setOwnerName(trimmed);
        setEditingHandle(false);
      } else {
        setInlineHandleError(
          res.error || 'Could not update collector handle. Please pick another name.'
        );
      }
    } finally {
      setSavingHandle(false);
    }
  };

  const excludedPortfolioFolderIds = useMemo(() => {
    const set = new Set<string>([SOLD_FOLDER_ID, STAPLES_FOLDER_ID]);
    for (const f of folders) {
      if (f.excludeFromValuation) set.add(f.id);
    }
    return set;
  }, [folders]);

  const ownedQtyByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of portfolio) {
      if (excludedPortfolioFolderIds.has(p.folderId)) continue;
      map.set(p.variantId, (map.get(p.variantId) || 0) + Math.max(1, p.quantity || 1));
    }
    return map;
  }, [portfolio, excludedPortfolioFolderIds]);

  const wishlistQtyByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of wishlist) {
      map.set(w.variantId, (map.get(w.variantId) || 0) + Math.max(1, w.quantity || 1));
    }
    return map;
  }, [wishlist]);

  const wishlistQtyByCardNumber = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of wishlist) {
      const v = variantMap.get(w.variantId);
      if (!v) continue;
      const code = v.cardNumber.trim().toUpperCase();
      map.set(code, (map.get(code) || 0) + Math.max(1, w.quantity || 1));
    }
    return map;
  }, [wishlist, variantMap]);

  // Identify Surplus copies (> 4 per cardNumber, excluding Cheer, Sold, Support Staples, and Proxy folders)
  const surplusEntries = useMemo(() => {
    const byCode = new Map<
      string,
      {
        totalQty: number;
        items: Array<{ variant: CardVariant; edition: CardEdition; qty: number }>;
      }
    >();
    for (const p of portfolio) {
      if (excludedPortfolioFolderIds.has(p.folderId)) continue;
      const v = variantMap.get(p.variantId);
      if (!v || v.cardType === 'cheer' || v.isCheer) continue;
      const code = v.cardNumber.trim().toUpperCase();
      const qty = Math.max(1, p.quantity || 1);
      const bucket = byCode.get(code) || { totalQty: 0, items: [] };
      bucket.totalQty += qty;
      const existing = bucket.items.find(
        (it) => it.variant.id === v.id && it.edition === p.edition
      );
      if (existing) existing.qty += qty;
      else bucket.items.push({ variant: v, edition: p.edition, qty });
      byCode.set(code, bucket);
    }

    const result: Array<{
      variant: CardVariant;
      edition: CardEdition;
      ownedQty: number;
      surplusQty: number;
      marketUnitIdr: number;
    }> = [];

    for (const bucket of byCode.values()) {
      if (bucket.totalQty <= 4) continue;
      let surplusLeft = bucket.totalQty - 4;
      // Prefer listing lower/duplicate quantities first, keeping 4 playset copies
      const sorted = [...bucket.items].sort((a, b) => b.qty - a.qty);
      for (const entry of sorted) {
        if (surplusLeft <= 0) break;
        const take = Math.min(entry.qty, surplusLeft);
        if (take > 0) {
          const price = computeVariantPrices(entry.variant, rates, entry.edition);
          result.push({
            variant: entry.variant,
            edition: entry.edition,
            ownedQty: bucket.totalQty,
            surplusQty: take,
            marketUnitIdr: Math.max(0, Math.round(price.primaryIdr ?? 0)),
          });
          surplusLeft -= take;
        }
      }
    }
    return result.sort((a, b) => b.marketUnitIdr * b.surplusQty - a.marketUnitIdr * a.surplusQty);
  }, [portfolio, variantMap, rates, excludedPortfolioFolderIds]);

  const surplusByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of surplusEntries) {
      map.set(s.variant.id, (map.get(s.variant.id) || 0) + s.surplusQty);
    }
    return map;
  }, [surplusEntries]);

  // Cross-reference active community listings against Collector Wishlist Needs & Owned/Surplus Cards
  const listingMatchMap = useMemo(() => {
    const map = new Map<
      string,
      {
        wishlistHits: Array<{
          variant: CardVariant;
          wantedQty: number;
          offeredQty: number;
          exactVariant: boolean;
        }>;
        ownedHits: Array<{
          variant: CardVariant;
          ownedQty: number;
          surplusQty: number;
          wantedQty: number;
        }>;
      }
    >();

    for (const l of listings) {
      const wishlistHits: Array<{
        variant: CardVariant;
        wantedQty: number;
        offeredQty: number;
        exactVariant: boolean;
      }> = [];
      const ownedHits: Array<{
        variant: CardVariant;
        ownedQty: number;
        surplusQty: number;
        wantedQty: number;
      }> = [];

      // Offers the collector might need (WTS, GIVEAWAY, or offering side of WTT)
      if (l.type === 'WTS' || l.type === 'GIVEAWAY' || l.type === 'WTT') {
        for (const it of l.items) {
          const v = variantMap.get(it.variantId);
          if (!v) continue;
          const exactWish = wishlistQtyByVariant.get(it.variantId) || 0;
          const codeWish = wishlistQtyByCardNumber.get(v.cardNumber.trim().toUpperCase()) || 0;
          const wantedQty = exactWish > 0 ? exactWish : codeWish;
          if (wantedQty > 0) {
            wishlistHits.push({
              variant: v,
              wantedQty,
              offeredQty: it.quantity,
              exactVariant: exactWish > 0,
            });
          }
        }
      }

      // Wants the collector might be able to supply (WTB items, or WTT wantItems)
      const buyerTargets =
        l.type === 'WTB'
          ? l.items
          : l.type === 'WTT' && Array.isArray(l.wantItems)
          ? l.wantItems
          : [];
      for (const it of buyerTargets) {
        const v = variantMap.get(it.variantId);
        if (!v) continue;
        const ownedQty = ownedQtyByVariant.get(it.variantId) || 0;
        if (ownedQty > 0) {
          ownedHits.push({
            variant: v,
            ownedQty,
            surplusQty: surplusByVariant.get(it.variantId) || 0,
            wantedQty: it.quantity,
          });
        }
      }

      map.set(l.id, { wishlistHits, ownedHits });
    }
    return map;
  }, [
    listings,
    variantMap,
    wishlistQtyByVariant,
    wishlistQtyByCardNumber,
    ownedQtyByVariant,
    surplusByVariant,
  ]);

  const smartMatchStats = useMemo(() => {
    let wishlistListingCount = 0;
    let buyerListingCount = 0;
    for (const l of listings) {
      const isMine =
        l.ownerId === 'local_guest' ||
        l.ownerId === guestOwnerId ||
        Boolean(authUser && l.ownerId === authUser.uid);
      if (isMine) continue;
      const m = listingMatchMap.get(l.id);
      if (!m) continue;
      if (m.wishlistHits.length > 0) wishlistListingCount += 1;
      if (m.ownedHits.length > 0) buyerListingCount += 1;
    }
    return {
      wishlistListingCount,
      buyerListingCount,
      surplusCopiesTotal: surplusEntries.reduce((s, r) => s + r.surplusQty, 0),
    };
  }, [listings, listingMatchMap, surplusEntries, authUser, guestOwnerId]);

  const allSearchMatches = useMemo(() => {
    if (!cardDropdownOpen && !cardSearch.trim()) return [];
    const base = fuzzySearchVariants(variants, cardSearch);
    if (tradeType === 'WTS' || tradeType === 'WTT') {
      if (ownedQtyByVariant.size === 0) return base;
      const owned: CardVariant[] = [];
      const rest: CardVariant[] = [];
      for (const v of base) {
        if (ownedQtyByVariant.has(v.id)) owned.push(v);
        else rest.push(v);
      }
      return [...owned, ...rest];
    }
    if (tradeType === 'WTB') {
      if (wishlistQtyByVariant.size === 0) return base;
      const wished: CardVariant[] = [];
      const rest: CardVariant[] = [];
      for (const v of base) {
        if (wishlistQtyByVariant.has(v.id)) wished.push(v);
        else rest.push(v);
      }
      return [...wished, ...rest];
    }
    return base;
  }, [variants, cardSearch, cardDropdownOpen, tradeType, ownedQtyByVariant, wishlistQtyByVariant]);

  const searchResults = useMemo(
    () => allSearchMatches.slice(0, cardDropdownLimit),
    [allSearchMatches, cardDropdownLimit]
  );

  const allWantSearchMatches = useMemo(() => {
    if (!wantDropdownOpen && !wantSearch.trim()) return [];
    const base = fuzzySearchVariants(variants, wantSearch);
    if (wishlistQtyByVariant.size === 0) return base;
    const wished: CardVariant[] = [];
    const rest: CardVariant[] = [];
    for (const v of base) {
      if (wishlistQtyByVariant.has(v.id)) wished.push(v);
      else rest.push(v);
    }
    return [...wished, ...rest];
  }, [variants, wantSearch, wantDropdownOpen, wishlistQtyByVariant]);

  const wantSearchResults = useMemo(
    () => allWantSearchMatches.slice(0, wantDropdownLimit),
    [allWantSearchMatches, wantDropdownLimit]
  );

  const draftQtyByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of draftItems) map.set(it.variantId, it.quantity);
    return map;
  }, [draftItems]);

  const wantQtyByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of draftWantItems) map.set(it.variantId, it.quantity);
    return map;
  }, [draftWantItems]);

  const getMarketUnitIdr = (
    variantId: string,
    ed: CardEdition,
    rateOverride?: ExchangeRates
  ): number => {
    const v = variantMap.get(variantId);
    if (!v) return 0;
    const p = computeVariantPrices(v, rateOverride ?? rates, ed);
    return Math.max(0, Math.round(p.primaryIdr ?? 0));
  };

  const getDraftItemUnitIdr = (
    item: TradeListingItem,
    ed: CardEdition,
    pct: number
  ): number => {
    if (typeof item.customUnitIdr === 'number' && Number.isFinite(item.customUnitIdr)) {
      return Math.max(0, Math.round(item.customUnitIdr));
    }
    return Math.max(0, Math.round((getMarketUnitIdr(item.variantId, ed) * pct) / 100));
  };

  const computeAutoPercentFromItems = (
    items: TradeListingItem[],
    ed: CardEdition,
    fallbackPct: number
  ): number => {
    if (items.length === 0) return fallbackPct;
    let marketTotal = 0;
    let customTotal = 0;
    for (const it of items) {
      const qty = Math.max(1, it.quantity);
      const marketUnit = getMarketUnitIdr(it.variantId, ed);
      const unit = getDraftItemUnitIdr(it, ed, fallbackPct);
      marketTotal += marketUnit * qty;
      customTotal += unit * qty;
    }
    if (marketTotal <= 0) {
      return customTotal === 0 ? 0 : fallbackPct;
    }
    return Math.min(1000, Math.max(0, Math.round((customTotal / marketTotal) * 100)));
  };

  const getListingItemUnitIdr = (
    item: TradeListingItem,
    listing: {
      edition: CardEdition;
      priceRatePercent: number;
      lockedJpRate?: number | null;
      lockedUsRate?: number | null;
    }
  ): number => {
    // Locked per-item IDR takes precedence so changing viewer exchange rates NEVER alters listing prices.
    if (typeof item.customUnitIdr === 'number' && Number.isFinite(item.customUnitIdr)) {
      return Math.max(0, Math.round(item.customUnitIdr));
    }
    // Legacy listings without customUnitIdr use locked rates snapshot if available, else current rates.
    const basisRates: ExchangeRates =
      listing.lockedJpRate || listing.lockedUsRate
        ? {
            ...rates,
            jpRate: listing.lockedJpRate ?? rates.jpRate,
            usRate: listing.lockedUsRate ?? rates.usRate,
          }
        : rates;
    const marketUnit = getMarketUnitIdr(item.variantId, listing.edition, basisRates);
    const pct = Number.isFinite(listing.priceRatePercent) ? listing.priceRatePercent : 100;
    return Math.max(0, Math.round((marketUnit * pct) / 100));
  };

  const computeListingTotal = (listing: {
    items: TradeListingItem[];
    edition: CardEdition;
    priceRatePercent: number;
    lockedJpRate?: number | null;
    lockedUsRate?: number | null;
  }) => {
    let totalIdr = 0;
    let totalQty = 0;
    for (const item of listing.items) {
      const unit = getListingItemUnitIdr(item, listing);
      totalIdr += unit * item.quantity;
      totalQty += item.quantity;
    }
    return { totalIdr, totalQty };
  };

  const handlePercentRateChange = (nextPct: number) => {
    const clampedPct = Math.min(1000, Math.max(0, Math.round(nextPct)));
    setPriceRatePercent(clampedPct);
    setDraftItems((prev) =>
      prev.map((it) => ({
        ...it,
        customUnitIdr: Math.max(
          0,
          Math.round((getMarketUnitIdr(it.variantId, edition) * clampedPct) / 100)
        ),
      }))
    );
    setDraftWantItems((prev) =>
      prev.map((it) => ({
        ...it,
        customUnitIdr: Math.max(
          0,
          Math.round((getMarketUnitIdr(it.variantId, edition) * clampedPct) / 100)
        ),
      }))
    );
  };

  const handleEditionChange = (nextEdition: CardEdition) => {
    setEdition(nextEdition);
    setDraftItems((prev) =>
      prev.map((it) => ({
        ...it,
        customUnitIdr: Math.max(
          0,
          Math.round((getMarketUnitIdr(it.variantId, nextEdition) * priceRatePercent) / 100)
        ),
      }))
    );
    setDraftWantItems((prev) =>
      prev.map((it) => ({
        ...it,
        customUnitIdr: Math.max(
          0,
          Math.round((getMarketUnitIdr(it.variantId, nextEdition) * priceRatePercent) / 100)
        ),
      }))
    );
  };

  const handleItemCustomPriceChange = (variantId: string, nextUnitIdr: number) => {
    const cleanUnit = Math.min(10000000000, Math.max(0, Math.round(nextUnitIdr)));
    setDraftItems((prev) => {
      const next = prev.map((it) =>
        it.variantId === variantId ? { ...it, customUnitIdr: cleanUnit } : it
      );
      setPriceRatePercent((cur) => computeAutoPercentFromItems(next, edition, cur));
      return next;
    });
  };

  const handleWantItemCustomPriceChange = (variantId: string, nextUnitIdr: number) => {
    const cleanUnit = Math.min(10000000000, Math.max(0, Math.round(nextUnitIdr)));
    setDraftWantItems((prev) =>
      prev.map((it) =>
        it.variantId === variantId ? { ...it, customUnitIdr: cleanUnit } : it
      )
    );
  };

  const handleRevertItemPriceToDefault = (variantId: string) => {
    const defaultUnit = getMarketUnitIdr(variantId, edition);
    setDraftItems((prev) => {
      const next = prev.map((it) =>
        it.variantId === variantId ? { ...it, customUnitIdr: defaultUnit } : it
      );
      setPriceRatePercent((cur) => computeAutoPercentFromItems(next, edition, cur));
      return next;
    });
  };

  const handleRevertWantItemPriceToDefault = (variantId: string) => {
    const defaultUnit = getMarketUnitIdr(variantId, edition);
    setDraftWantItems((prev) =>
      prev.map((it) =>
        it.variantId === variantId ? { ...it, customUnitIdr: defaultUnit } : it
      )
    );
  };

  const handleRevertAllPricesToDefault = () => {
    setPriceRatePercent(100);
    setDraftItems((prev) =>
      prev.map((it) => ({
        ...it,
        customUnitIdr: getMarketUnitIdr(it.variantId, edition),
      }))
    );
    setDraftWantItems((prev) =>
      prev.map((it) => ({
        ...it,
        customUnitIdr: getMarketUnitIdr(it.variantId, edition),
      }))
    );
  };

  const handleCustomLotTotalChange = (targetTotalIdr: number) => {
    if (draftItems.length === 0) return;
    const cleanTarget = Math.min(100000000000, Math.max(0, Math.round(targetTotalIdr)));
    if (cleanTarget === 0) {
      const zeroed = draftItems.map((it) => ({ ...it, customUnitIdr: 0 }));
      setDraftItems(zeroed);
      setPriceRatePercent(0);
      return;
    }

    // Weight distribution: use current custom subtotals, else market subtotals, else equal per copy
    const currentWeights = draftItems.map(
      (it) => getDraftItemUnitIdr(it, edition, priceRatePercent) * Math.max(1, it.quantity)
    );
    const currentSum = currentWeights.reduce((a, b) => a + b, 0);
    const marketWeights = draftItems.map(
      (it) => getMarketUnitIdr(it.variantId, edition) * Math.max(1, it.quantity)
    );
    const marketSum = marketWeights.reduce((a, b) => a + b, 0);
    const qtyWeights = draftItems.map((it) => Math.max(1, it.quantity));
    const qtySum = qtyWeights.reduce((a, b) => a + b, 0);

    const weights =
      currentSum > 0 ? currentWeights : marketSum > 0 ? marketWeights : qtyWeights;
    const weightSum = currentSum > 0 ? currentSum : marketSum > 0 ? marketSum : qtySum;

    const next = draftItems.map((it, idx) => {
      const share = (cleanTarget * weights[idx]) / Math.max(1, weightSum);
      const unit = Math.min(10000000000, Math.max(0, Math.round(share / Math.max(1, it.quantity))));
      return { ...it, customUnitIdr: unit };
    });

    // Absorb tiny integer rounding drift on a single-quantity line when available
    const singleQtyIdx = next.findIndex((it) => it.quantity === 1);
    if (singleQtyIdx >= 0) {
      const allocated = next.reduce((s, it) => s + (it.customUnitIdr ?? 0) * it.quantity, 0);
      const drift = cleanTarget - allocated;
      if (drift !== 0) {
        const adjusted = (next[singleQtyIdx].customUnitIdr ?? 0) + drift;
        if (adjusted >= 0 && adjusted <= 10000000000) {
          next[singleQtyIdx] = { ...next[singleQtyIdx], customUnitIdr: adjusted };
        }
      }
    }

    setDraftItems(next);
    setPriceRatePercent((cur) => computeAutoPercentFromItems(next, edition, cur));
  };

  const isOwnedByCurrentUser = (listing: TradeListing) =>
    listing.ownerId === 'local_guest' ||
    listing.ownerId === guestOwnerId ||
    Boolean(authUser && listing.ownerId === authUser.uid);

  const filteredListings = useMemo(() => {
    const source = accountScope === 'CLOSED' ? closedListings : listings;
    return source.filter((l) => {
      const isMine =
        l.ownerId === 'local_guest' ||
        l.ownerId === guestOwnerId ||
        Boolean(authUser && l.ownerId === authUser.uid);
      if (accountScope !== 'CLOSED') {
        if (accountScope === 'MINE' && !isMine) return false;
        if (accountScope === 'OTHERS' && isMine) return false;
      }
      if (filterType !== 'ALL' && l.type !== filterType) return false;
      if (paymentFilter !== 'ALL') {
        const methods = l.paymentMethods?.length ? l.paymentMethods : (['COD'] as PaymentMethod[]);
        if (!methods.includes(paymentFilter)) return false;
      }
      if (effectiveEditionFilter !== 'ALL' && l.edition !== effectiveEditionFilter) return false;
      if (accountScope !== 'CLOSED' && matchFilter !== 'ALL') {
        if (isMine) return false;
        const m = listingMatchMap.get(l.id);
        if (matchFilter === 'WISHLIST_HITS' && (!m || m.wishlistHits.length === 0)) {
          return false;
        }
        if (matchFilter === 'BUYER_HITS' && (!m || m.ownedHits.length === 0)) {
          return false;
        }
      }
      return true;
    });
  }, [
    listings,
    closedListings,
    accountScope,
    authUser,
    guestOwnerId,
    filterType,
    paymentFilter,
    effectiveEditionFilter,
    matchFilter,
    listingMatchMap,
  ]);

  const addDraftCard = (variantId: string) => {
    setDraftItems((prev) => {
      if (prev.length >= 30 && !prev.some((i) => i.variantId === variantId)) {
        return prev;
      }
      const idx = prev.findIndex((i) => i.variantId === variantId);
      let next: TradeListingItem[];
      if (idx >= 0) {
        next = [...prev];
        next[idx] = { ...next[idx], quantity: Math.min(99, next[idx].quantity + 1) };
      } else {
        const initialUnit = Math.max(
          0,
          Math.round((getMarketUnitIdr(variantId, edition) * priceRatePercent) / 100)
        );
        next = [...prev, { variantId, quantity: 1, customUnitIdr: initialUnit }];
      }
      setPriceRatePercent((cur) => computeAutoPercentFromItems(next, edition, cur));
      return next;
    });
  };

  const addWantCard = (variantId: string) => {
    setDraftWantItems((prev) => {
      if (prev.length >= 30 && !prev.some((i) => i.variantId === variantId)) {
        return prev;
      }
      const idx = prev.findIndex((i) => i.variantId === variantId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: Math.min(99, next[idx].quantity + 1) };
        return next;
      }
      const initialUnit = Math.max(
        0,
        Math.round((getMarketUnitIdr(variantId, edition) * priceRatePercent) / 100)
      );
      return [...prev, { variantId, quantity: 1, customUnitIdr: initialUnit }];
    });
  };

  const loadFromPortfolio = () => {
    const activeOwned = portfolio.filter((p) => !excludedPortfolioFolderIds.has(p.folderId));
    const next: TradeListingItem[] = activeOwned.slice(0, 15).map((p) => ({
      variantId: p.variantId,
      quantity: Math.min(99, p.quantity),
      customUnitIdr: Math.max(
        0,
        Math.round((getMarketUnitIdr(p.variantId, edition) * priceRatePercent) / 100)
      ),
    }));
    setDraftItems(next);
    setPriceRatePercent((cur) => computeAutoPercentFromItems(next, edition, cur));
  };

  const openSurplusWtsDraft = (subset = surplusEntries) => {
    if (subset.length === 0) return;
    const primaryEdition = subset[0].edition;
    const next: TradeListingItem[] = subset.slice(0, 30).map((s) => ({
      variantId: s.variant.id,
      quantity: Math.min(99, s.surplusQty),
      customUnitIdr: Math.max(
        0,
        Math.round((getMarketUnitIdr(s.variant.id, primaryEdition) * 100) / 100)
      ),
    }));
    resetComposerForm();
    setTradeType('WTS');
    setEdition(primaryEdition);
    setTitle(
      `WTS Surplus Hololive OCG Singles (${next.reduce((sum, it) => sum + it.quantity, 0)} extra copies)`
    );
    setDraftItems(next);
    setPriceRatePercent(100);
    setComposerOpen(true);
    setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const loadFromWishlist = () => {
    const byVariant = new Map<string, number>();
    for (const w of wishlist) {
      byVariant.set(
        w.variantId,
        Math.min(99, (byVariant.get(w.variantId) || 0) + (w.quantity || 1))
      );
    }
    const next: TradeListingItem[] = Array.from(byVariant.entries())
      .slice(0, 15)
      .map(([variantId, quantity]) => ({
        variantId,
        quantity,
        customUnitIdr: Math.max(
          0,
          Math.round((getMarketUnitIdr(variantId, edition) * priceRatePercent) / 100)
        ),
      }));
    setTradeType('WTB');
    setDraftItems(next);
    setPriceRatePercent((cur) => computeAutoPercentFromItems(next, edition, cur));
  };

  const loadWantFromWishlist = () => {
    const byVariant = new Map<string, number>();
    for (const w of wishlist) {
      byVariant.set(
        w.variantId,
        Math.min(99, (byVariant.get(w.variantId) || 0) + (w.quantity || 1))
      );
    }
    const next: TradeListingItem[] = Array.from(byVariant.entries())
      .slice(0, 15)
      .map(([variantId, quantity]) => ({
        variantId,
        quantity,
        customUnitIdr: Math.max(
          0,
          Math.round((getMarketUnitIdr(variantId, edition) * priceRatePercent) / 100)
        ),
      }));
    setDraftWantItems(next);
  };

  const resetComposerForm = () => {
    setEditingListingId(null);
    setTradeType('WTS');
    setTitle('');
    setOwnerName(collectorHandle || '');
    setCity('Jakarta');
    setPaymentMethod('COD');
    setCodMeetupLocation('');
    setCodPaymentOption('');
    setDeliveryServices([]);
    setCustomDeliveryService('');
    setDeliveryPaymentOption('');
    setContactMethod('Discord');
    setContactValue('');
    setDurationDays(DEFAULT_LISTING_DURATION_DAYS);
    setEdition('JP');
    setPriceRatePercent(100);
    setNotes('');
    setDraftItems([]);
    setDraftWantItems([]);
    setCardSearch('');
    setWantSearch('');
    setCardDropdownOpen(false);
    setWantDropdownOpen(false);
    setComposerError(null);
    setSubmittedAttempt(false);
    setPendingZeroPricePayload(null);
  };

  const startEditingListing = (listing: TradeListing) => {
    const activeExpiry = getActiveExpiryInfo(listing);
    const remainingDays = activeExpiry
      ? Math.min(365, Math.max(1, activeExpiry.daysLeft || DEFAULT_LISTING_DURATION_DAYS))
      : DEFAULT_LISTING_DURATION_DAYS;
    const safePct =
      typeof listing.priceRatePercent === 'number' && Number.isFinite(listing.priceRatePercent)
        ? listing.priceRatePercent
        : 100;
    const singleMethod: PaymentMethod =
      listing.paymentMethods &&
      listing.paymentMethods.length > 0 &&
      (listing.paymentMethods[0] === 'COD' || listing.paymentMethods[0] === 'Delivery')
        ? listing.paymentMethods[0]
        : 'COD';
    const editableType: 'WTS' | 'WTB' | 'WTT' =
      listing.type === 'WTB' || listing.type === 'WTT' ? listing.type : 'WTS';

    setEditingListingId(listing.id);
    setTradeType(editableType);
    setTitle(listing.title);
    setOwnerName(listing.ownerName);
    setCity(listing.city);
    setPaymentMethod(singleMethod);
    setCodMeetupLocation(listing.codMeetupLocation || '');
    setCodPaymentOption(listing.codPaymentOption || '');
    setDeliveryServices(parseDeliveryServices(listing.deliveryService));
    setCustomDeliveryService('');
    setDeliveryPaymentOption(listing.deliveryPaymentOption || '');
    setContactMethod(listing.contactMethod || 'Discord');
    setContactValue(listing.contactValue || '');
    setDurationDays(remainingDays);
    setEdition(listing.edition);
    setPriceRatePercent(safePct);
    setNotes(listing.notes || '');
    setDraftItems(
      listing.items.map((it) => ({
        ...it,
        customUnitIdr: getListingItemUnitIdr(it, listing),
      }))
    );
    setDraftWantItems(
      Array.isArray(listing.wantItems)
        ? listing.wantItems.map((it) => ({
            ...it,
            customUnitIdr: getListingItemUnitIdr(it, listing),
          }))
        : []
    );
    setCardSearch('');
    setWantSearch('');
    setComposerError(null);
    setSubmittedAttempt(false);
    setPendingZeroPricePayload(null);
    setComposerOpen(true);
    setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const executePublishPayload = async (payload: ListingMutationPayload) => {
    setComposerError(null);
    setPublishing(true);
    try {
      if (editingListingId) {
        const res = await onUpdateListing(editingListingId, payload);
        if (res.ok) {
          resetComposerForm();
          setComposerOpen(false);
        } else {
          setComposerError(res.error || 'Could not save listing changes.');
        }
      } else {
        const res = await onAddListing(payload);
        if (res.id) {
          resetComposerForm();
          setComposerOpen(false);
        } else {
          setComposerError(res.error || 'Could not publish listing. Please check your details.');
        }
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleSubmitListing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedAttempt(true);
    setComposerError(null);

    const missingFields: string[] = [];
    if (!ownerName.trim()) missingFields.push('Collector Handle');
    if (edition !== 'JP' && edition !== 'EN') missingFields.push('Card Edition');
    if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 365) {
      missingFields.push('Listing Expiry (1–365 days)');
    }
    const serializedDelivery = serializeDeliveryServices(
      deliveryServices,
      customDeliveryService
    );
    if (paymentMethod !== 'COD' && paymentMethod !== 'Delivery') {
      missingFields.push('Payment Option');
    } else if (paymentMethod === 'COD') {
      if (!codMeetupLocation.trim()) missingFields.push('Meetup Location');
      if (!codPaymentOption.trim()) missingFields.push('COD Payment Option');
    } else if (paymentMethod === 'Delivery') {
      if (!serializedDelivery) missingFields.push('Delivery Service');
      if (!deliveryPaymentOption.trim()) missingFields.push('Delivery Payment Option');
    }
    if (!contactMethod || !contactValue.trim()) {
      missingFields.push('How to Contact (platform & handle/number)');
    }
    if (draftItems.length === 0) {
      missingFields.push('At least 1 card in the lot');
    }

    if (missingFields.length > 0) {
      setComposerError(`Please complete all required fields: ${missingFields.join(', ')}.`);
      return;
    }

    const finalizedItems: TradeListingItem[] = draftItems.map((it) => ({
      variantId: it.variantId,
      quantity: Math.min(99, Math.max(1, Math.round(it.quantity || 1))),
      customUnitIdr: getDraftItemUnitIdr(it, edition, priceRatePercent),
    }));

    const lotTotalIdr = finalizedItems.reduce(
      (sum, it) => sum + (it.customUnitIdr ?? 0) * it.quantity,
      0
    );
    const effectiveType: TradeType = lotTotalIdr === 0 ? 'GIVEAWAY' : tradeType;

    const finalizedWantItems: TradeListingItem[] =
      effectiveType === 'WTT'
        ? draftWantItems.map((it) => ({
            variantId: it.variantId,
            quantity: Math.min(99, Math.max(1, Math.round(it.quantity || 1))),
            customUnitIdr: getDraftItemUnitIdr(it, edition, priceRatePercent),
          }))
        : [];

    const payload: ListingMutationPayload = {
      type: effectiveType,
      title:
        title.trim() ||
        `${effectiveType === 'GIVEAWAY' ? 'Giveaway' : effectiveType} Hololive OCG ${edition} Lot (${finalizedItems.length} cards)`,
      ownerName: ownerName.trim(),
      city: city.trim() || 'Indonesia',
      paymentMethods: [paymentMethod],
      codMeetupLocation: paymentMethod === 'COD' ? codMeetupLocation.trim() : '',
      codPaymentOption: paymentMethod === 'COD' ? codPaymentOption.trim() : '',
      deliveryService:
        paymentMethod === 'Delivery'
          ? serializeDeliveryServices(deliveryServices, customDeliveryService)
          : '',
      deliveryPaymentOption: paymentMethod === 'Delivery' ? deliveryPaymentOption.trim() : '',
      contactMethod,
      contactValue: contactValue.trim(),
      edition,
      condition: 'Raw NM',
      priceRatePercent:
        effectiveType === 'GIVEAWAY'
          ? 0
          : Math.min(1000, Math.max(0, Math.round(priceRatePercent))),
      lockedJpRate: rates.jpRate,
      lockedUsRate: rates.usRate,
      items: finalizedItems,
      wantItems: finalizedWantItems,
      notes: notes.trim(),
      durationDays,
    };

    const hasZeroPricedCard = finalizedItems.some((it) => (it.customUnitIdr ?? 0) === 0);
    if (lotTotalIdr === 0 || hasZeroPricedCard) {
      setPendingZeroPricePayload(payload);
      return;
    }

    await executePublishPayload(payload);
  };

  const copyFormattedPost = async (listing: TradeListing) => {
    const { totalIdr, totalQty } = computeListingTotal(listing);
    const isGiveaway = listing.type === 'GIVEAWAY';
    const hasWants = listing.type === 'WTT' && Array.isArray(listing.wantItems) && listing.wantItems.length > 0;
    const wantTotals = hasWants
      ? computeListingTotal({
          items: listing.wantItems!,
          edition: listing.edition,
          priceRatePercent: listing.priceRatePercent,
          lockedJpRate: listing.lockedJpRate,
          lockedUsRate: listing.lockedUsRate,
        })
      : null;

    const displayJpRate = listing.lockedJpRate ?? rates.jpRate;
    const displayUsRate = listing.lockedUsRate ?? rates.usRate;
    const effectiveListingRates = { jpRate: displayJpRate, usRate: displayUsRate };

    const formatItemLine = (item: TradeListingItem) => {
      const v = variantMap.get(item.variantId);
      if (!v) return '';
      const unit = getListingItemUnitIdr(item, listing);
      return `- ${item.quantity}x ${v.nameEn} (${v.cardNumber} ${v.rarity}) — ${
        isGiveaway && unit === 0
          ? 'FREE (Rp 0)'
          : formatIdrInCurrency(unit, currencyPrefs.primary, effectiveListingRates)
      }`;
    };

    const shareUrl = buildListingShareUrl(listing.id);
    const isDeliveryListing = Boolean(listing.paymentMethods?.includes('Delivery'));
    const typeLabel = isGiveaway ? 'GIVEAWAY' : listing.type;
    const lines = [
      `[${typeLabel}] ${listing.title}`,
      `Trader: ${listing.ownerName} | Edition: ${listing.edition} | City: ${listing.city}`,
      ...(listing.contactMethod && listing.contactValue
        ? [`Contact: ${listing.contactMethod} — ${listing.contactValue}`]
        : []),
      `Payment: ${formatPaymentSummary(listing)}`,
      ...(isDeliveryListing
        ? ['Note: Listing price does not include delivery service price.']
        : []),
      ...(isGiveaway
        ? ['Price: FREE Giveaway (Rp 0)']
        : [
            `Locked Price Basis: JP x${displayJpRate} / US x${displayUsRate.toLocaleString('id-ID')} (${
              listing.priceRatePercent
            }% market)`,
          ]),
      '',
      ...(hasWants ? ['HAVE (Offering):'] : []),
      ...listing.items.map(formatItemLine),
      ...(hasWants && wantTotals
        ? [
            `Offering Total (${totalQty} cards): ${formatIdrInCurrency(
              totalIdr,
              currencyPrefs.primary,
              effectiveListingRates
            )}`,
            '',
            'WANT (Trade Into):',
            ...listing.wantItems!.map(formatItemLine),
            `Looking For Total (${wantTotals.totalQty} cards): ${formatIdrInCurrency(
              wantTotals.totalIdr,
              currencyPrefs.primary,
              effectiveListingRates
            )}`,
          ]
        : [
            '',
            isGiveaway
              ? `Total (${totalQty} cards): FREE Giveaway (Rp 0)`
              : `Total (${totalQty} cards): ${formatIdrInCurrency(
                  totalIdr,
                  currencyPrefs.primary,
                  effectiveListingRates
                )}`,
          ]),
      listing.notes ? `Notes: ${listing.notes}` : '',
      `Link: ${shareUrl}`,
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(listing.id);
      setTimeout(() => setCopiedId((cur) => (cur === listing.id ? null : cur)), 2000);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  const draftTotals = computeListingTotal({
    items: draftItems,
    edition,
    priceRatePercent,
  });
  const isGiveawayDraft = draftItems.length > 0 && draftTotals.totalIdr === 0;
  const hasAnyModifiedPrice = useMemo(() => {
    if (draftItems.length === 0) return false;
    return (
      priceRatePercent !== 100 ||
      draftItems.some(
        (it) =>
          getDraftItemUnitIdr(it, edition, priceRatePercent) !==
          getMarketUnitIdr(it.variantId, edition)
      )
    );
  }, [draftItems, edition, priceRatePercent, rates, variantMap]);

  const draftMarketTotal = useMemo(() => {
    let total = 0;
    for (const it of draftItems) {
      total += getMarketUnitIdr(it.variantId, edition) * Math.max(1, it.quantity);
    }
    return total;
  }, [draftItems, edition, rates, variantMap]);

  const draftWantTotals = computeListingTotal({
    items: draftWantItems,
    edition,
    priceRatePercent,
  });

  const activeContactMeta =
    CONTACT_OPTIONS.find((c) => c.id === contactMethod) ?? CONTACT_OPTIONS[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
            Community WTS / WTB / WTT / Giveaway Board
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live trade lots and giveaways with auto-calculated IDR pricing, WTT swaps, and public posting for both accounts and Guest Mode
          </p>
          {/* Quick Collector Handle Bar */}
          <div className="space-y-1 pt-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {editingHandle ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={60}
                    value={handleDraft}
                    onChange={(e) => {
                      setHandleDraft(e.target.value);
                      if (inlineHandleError) setInlineHandleError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSaveInlineHandle();
                      }
                      if (e.key === 'Escape') {
                        setHandleDraft(collectorHandle);
                        setInlineHandleError(null);
                        setEditingHandle(false);
                      }
                    }}
                    placeholder="Enter collector handle..."
                    autoFocus
                    className="w-48 rounded-lg border border-sky-500 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-950 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingHandle || !handleDraft.trim()}
                    onClick={() => void handleSaveInlineHandle()}
                    className="rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                  >
                    {savingHandle ? 'Saving...' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHandleDraft(collectorHandle);
                      setInlineHandleError(null);
                      setEditingHandle(false);
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="inline-flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400">
                  <User className="h-3.5 w-3.5 text-sky-500" />
                  <span>
                    Posting as:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {collectorHandle || 'Guest Collector'}
                    </strong>
                  </span>
                  <RoleBadge role={currentAccountRole} size="xs" />
                  <button
                    type="button"
                    onClick={() => {
                      setHandleDraft(collectorHandle);
                      setInlineHandleError(null);
                      setEditingHandle(true);
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Change Handle</span>
                  </button>
                </div>
              )}
            </div>
            {inlineHandleError && (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                {inlineHandleError}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <CurrencySelector variant="inline" align="right" />
          {!isCloudActive && (
            <>
              <button
                type="button"
                onClick={onDownloadBackup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Backup Data</span>
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5 text-sky-500" />
                <span>Sign in</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              if (composerOpen) {
                resetComposerForm();
                setComposerOpen(false);
              } else {
                resetComposerForm();
                setComposerOpen(true);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer"
          >
            {composerOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <span>
              {composerOpen
                ? editingListingId
                  ? 'Cancel Edit'
                  : 'Close Builder'
                : 'New WTS / WTB / WTT'}
            </span>
          </button>
        </div>
      </div>

      {/* Deep-linked listing status notice */}
      {highlightedListingId && !tradesLoading && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            highlightedInActive || highlightedInClosed
              ? 'border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 shrink-0" />
            <span>
              {highlightedInActive
                ? 'Viewing shared trade listing highlighted below.'
                : highlightedInClosed
                ? 'Viewing shared listing in your Closed History.'
                : 'The shared trade listing is no longer active (it may have expired, been closed, or removed).'}
            </span>
          </div>
          {onClearHighlight && (
            <button
              type="button"
              onClick={onClearHighlight}
              className="rounded-md px-2 py-1 font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Listing Builder (Create or Edit) */}
      {composerOpen && (
        <form
          ref={composerRef}
          onSubmit={handleSubmitListing}
          noValidate
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  {editingListingId ? 'Edit Trade Listing' : 'Publish Public Trade Lot'}
                </h2>
                {isGiveawayDraft && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-fuchsia-500/40 bg-fuchsia-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-fuchsia-700 dark:text-fuchsia-300">
                    <Gift className="h-3 w-3" />
                    <span>GIVEAWAY (Rp 0)</span>
                  </span>
                )}
              </div>
              {editingListingId ? (
                <p className="text-[11px] text-sky-600 dark:text-sky-400 mt-0.5">
                  Editing live listing. Saving updates will refresh the listing on the community board.
                </p>
              ) : !isCloudActive ? (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                  Guest Mode posts publish live immediately. Only Admins can edit or delete guest posts—sign in with Google if you want to edit or close your listings later.
                </p>
              ) : null}
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Fields marked with <span className="font-bold text-rose-500">*</span> are required.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 p-1">
              {(['WTS', 'WTB', 'WTT'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTradeType(t)}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    tradeType === t && !isGiveawayDraft
                      ? 'bg-sky-600 text-white'
                      : tradeType === t && isGiveawayDraft
                      ? 'bg-fuchsia-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Listing Title
              </label>
              <input
                type="text"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. WTS hBP01 OSR & SR Binder Clean NM"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Collector Handle <span className="text-rose-500">*</span>
                </label>
                {ownerName.trim() && ownerName.trim() !== collectorHandle && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await onChangeHandle(ownerName.trim());
                      if (!res.ok) {
                        setComposerError(res.error || 'Could not update collector handle.');
                      } else {
                        setComposerError(null);
                      }
                    }}
                    className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Save default
                  </button>
                )}
              </div>
              <input
                type="text"
                required
                maxLength={60}
                value={ownerName}
                onChange={(e) => {
                  setOwnerName(e.target.value);
                  if (composerError) setComposerError(null);
                }}
                placeholder="Your collector handle"
                className={`w-full rounded-lg border bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none ${
                  submittedAttempt && !ownerName.trim()
                    ? 'border-rose-500 ring-1 ring-rose-500/40'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                City / Location
              </label>
              <input
                type="text"
                maxLength={60}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Jakarta / BSD / Surabaya"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Card Edition <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={edition}
                onChange={(e) => handleEditionChange(e.target.value as CardEdition)}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white"
              >
                <option value="JP">Japanese (JP)</option>
                <option value="EN">English (EN)</option>
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Pricing (% of Market)
                </label>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  0%–1000% · auto-updates on custom price
                </span>
              </div>
              <NumericInput
                min={0}
                max={1000}
                step={5}
                fallbackValue={0}
                value={priceRatePercent}
                onChange={(val) => {
                  if (val !== null) handlePercentRateChange(val);
                }}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-xs tabular-nums text-slate-950 dark:text-white"
              />
            </div>
          </div>

          {/* Listing Expiry / Active Duration (default 1 month / 30 days, adjustable) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <CalendarClock className="h-3.5 w-3.5 text-sky-500" />
                <span>
                  Listing Expiry (Auto-Close Duration) <span className="text-rose-500">*</span>
                </span>
              </label>
              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                Auto-closes on{' '}
                <strong className="text-slate-950 dark:text-white">
                  {formatShortDate(Date.now() + durationDays * 24 * 60 * 60 * 1000)}
                </strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {DURATION_PRESETS.map((preset) => (
                <button
                  key={preset.days}
                  type="button"
                  onClick={() => setDurationDays(preset.days)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    durationDays === preset.days
                      ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <div className="flex items-center gap-1.5 sm:ml-auto">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Custom days (max 365):
                </span>
                <NumericInput
                  min={1}
                  max={365}
                  step={1}
                  fallbackValue={DEFAULT_LISTING_DURATION_DAYS}
                  value={durationDays}
                  onChange={(val) => {
                    if (val !== null) setDurationDays(val);
                  }}
                  className="w-20 min-h-[34px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-center font-mono text-xs tabular-nums text-slate-950 dark:text-white"
                />
              </div>
            </div>
            <p className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                When the expiry date is reached, this listing automatically closes. Closed listings remain archived for 3 months (90 days), then are permanently removed from the database.
              </span>
            </p>
          </div>

          {/* Payment Option (Single Select per Listing): COD or Delivery */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Payment / Meetup Option (Select 1 per listing) <span className="text-rose-500">*</span>
              </label>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                1 option per listing
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="Payment or Meetup Option"
              className="flex flex-wrap items-center gap-2"
            >
              {PAYMENT_OPTIONS.map((opt) => {
                const selected = paymentMethod === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setPaymentMethod(opt)}
                    className={`inline-flex items-center gap-2 min-h-[40px] rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                        selected
                          ? 'border-sky-600 bg-sky-600'
                          : 'border-slate-400 dark:border-slate-600'
                      }`}
                    >
                      {selected ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                    </span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>

            {paymentMethod === 'COD' && (
              <div className="rounded-lg border border-sky-400/50 dark:border-sky-800/80 bg-sky-50/40 dark:bg-sky-950/20 p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300">
                  <MapPin className="h-3.5 w-3.5" />
                  <span>COD Details</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Meetup Location <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={codMeetupLocation}
                      onChange={(e) => {
                        setCodMeetupLocation(e.target.value);
                        if (composerError) setComposerError(null);
                      }}
                      placeholder="local card shop (eg. MMKB), events (eg. Comifuro 24)"
                      className={`w-full min-h-[38px] rounded-lg border bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none ${
                        submittedAttempt && !codMeetupLocation.trim()
                          ? 'border-rose-500 ring-1 ring-rose-500/40'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      COD Payment Option <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={codPaymentOption}
                      onChange={(e) => {
                        setCodPaymentOption(e.target.value);
                        if (composerError) setComposerError(null);
                      }}
                      placeholder="e.g. Cash, QRIS, Bank Transfer on spot..."
                      className={`w-full min-h-[38px] rounded-lg border bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none ${
                        submittedAttempt && !codPaymentOption.trim()
                          ? 'border-rose-500 ring-1 ring-rose-500/40'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {COD_PAYMENT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setCodPaymentOption(preset);
                            if (composerError) setComposerError(null);
                          }}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-300 cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {paymentMethod === 'Delivery' && (
              <div className="rounded-lg border border-emerald-400/50 dark:border-emerald-800/80 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  <Truck className="h-3.5 w-3.5" />
                  <span>Delivery Details</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Delivery Services (Select multiple &amp; add custom){' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      {deliveryServices.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setDeliveryServices([])}
                          className="text-[10px] font-semibold text-slate-500 hover:text-rose-500 cursor-pointer"
                        >
                          Clear ({deliveryServices.length})
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {DELIVERY_SERVICE_PRESETS.map((preset) => {
                        const isSelected = deliveryServices.some(
                          (s) => s.toLowerCase() === preset.toLowerCase()
                        );
                        return (
                          <button
                            key={preset}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setDeliveryServices((prev) => {
                                const exists = prev.some(
                                  (s) => s.toLowerCase() === preset.toLowerCase()
                                );
                                if (exists) {
                                  return prev.filter(
                                    (s) => s.toLowerCase() !== preset.toLowerCase()
                                  );
                                }
                                return [...prev, preset];
                              });
                            }}
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-300'
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3 shrink-0" />}
                            <span>{preset}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Custom delivery services added by user */}
                    {deliveryServices.some(
                      (s) =>
                        !DELIVERY_SERVICE_PRESETS.some(
                          (p) => p.toLowerCase() === s.toLowerCase()
                        )
                    ) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {deliveryServices
                          .filter(
                            (s) =>
                              !DELIVERY_SERVICE_PRESETS.some(
                                (p) => p.toLowerCase() === s.toLowerCase()
                              )
                          )
                          .map((custom) => (
                            <span
                              key={custom}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/60 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200"
                            >
                              <span>{custom}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${custom}`}
                                onClick={() =>
                                  setDeliveryServices((prev) =>
                                    prev.filter((s) => s.toLowerCase() !== custom.toLowerCase())
                                  )
                                }
                                className="text-emerald-700 dark:text-emerald-300 hover:text-rose-500 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                      </div>
                    )}

                    {/* Add custom courier input */}
                    <div className="mt-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={60}
                        value={customDeliveryService}
                        onChange={(e) => setCustomDeliveryService(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const added = parseDeliveryServices(customDeliveryService);
                            if (added.length > 0) {
                              setDeliveryServices((prev) => {
                                const merged = [...prev];
                                for (const item of added) {
                                  if (
                                    !merged.some(
                                      (s) => s.toLowerCase() === item.toLowerCase()
                                    )
                                  ) {
                                    merged.push(item);
                                  }
                                }
                                return merged;
                              });
                              setCustomDeliveryService('');
                            }
                          }
                        }}
                        placeholder="Add custom courier (e.g. TIKI, Ninja Xpress, Shopee Express)..."
                        className={`flex-1 min-h-[36px] rounded-lg border bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-950 dark:text-white focus:border-emerald-500 focus:outline-none ${
                          submittedAttempt &&
                          !serializeDeliveryServices(deliveryServices, customDeliveryService)
                            ? 'border-rose-500 ring-1 ring-rose-500/40'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      />
                      <button
                        type="button"
                        disabled={!customDeliveryService.trim()}
                        onClick={() => {
                          const added = parseDeliveryServices(customDeliveryService);
                          if (added.length === 0) return;
                          setDeliveryServices((prev) => {
                            const merged = [...prev];
                            for (const item of added) {
                              if (
                                !merged.some(
                                  (s) => s.toLowerCase() === item.toLowerCase()
                                )
                              ) {
                                merged.push(item);
                              }
                            }
                            return merged;
                          });
                          setCustomDeliveryService('');
                        }}
                        className="inline-flex items-center gap-1 min-h-[36px] rounded-lg border border-emerald-500/60 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Delivery Payment Option <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={deliveryPaymentOption}
                      onChange={(e) => {
                        setDeliveryPaymentOption(e.target.value);
                        if (composerError) setComposerError(null);
                      }}
                      placeholder="e.g. Bank Transfer BCA, QRIS, Tokopedia/Shopee..."
                      className={`w-full min-h-[38px] rounded-lg border bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-950 dark:text-white focus:border-emerald-500 focus:outline-none ${
                        submittedAttempt && !deliveryPaymentOption.trim()
                          ? 'border-rose-500 ring-1 ring-rose-500/40'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {DELIVERY_PAYMENT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setDeliveryPaymentOption(preset);
                            if (composerError) setComposerError(null);
                          }}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-300 cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <p className="flex items-start gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>Warning: Listing price does not include delivery service price.</span>
                </p>
              </div>
            )}
          </div>

          {/* How to Contact (Mandatory: Discord, Twitter, WhatsApp, Facebook, Others) */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <MessageCircle className="h-3.5 w-3.5 text-sky-500" />
                <span>
                  How to Contact <span className="text-rose-500">*</span>
                </span>
              </label>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                Select platform & enter your handle / number
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="Contact Platform"
              className="flex flex-wrap items-center gap-2"
            >
              {CONTACT_OPTIONS.map((opt) => {
                const selected = contactMethod === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setContactMethod(opt.id);
                      if (composerError) setComposerError(null);
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                    }`}
                  >
                    {opt.id}
                  </button>
                );
              })}
            </div>
            <div>
              <input
                type="text"
                required
                maxLength={120}
                value={contactValue}
                onChange={(e) => {
                  setContactValue(e.target.value);
                  if (composerError) setComposerError(null);
                }}
                placeholder={`${activeContactMeta.id}: ${activeContactMeta.placeholder}`}
                className={`w-full min-h-[40px] rounded-lg border bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none ${
                  submittedAttempt && !contactValue.trim()
                    ? 'border-rose-500 ring-1 ring-rose-500/40'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              />
            </div>
          </div>

          {/* Card Selector */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {tradeType === 'WTT' && !isGiveawayDraft
                  ? `Have / Offering to Trade (${draftItems.length}/30 selected)`
                  : `Add Cards to Lot (${draftItems.length}/30 selected)`}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <div className="flex flex-wrap items-center gap-3">
                {draftItems.length > 0 && (
                  <button
                    type="button"
                    disabled={!hasAnyModifiedPrice}
                    onClick={handleRevertAllPricesToDefault}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer disabled:cursor-default"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Revert All Prices to Default</span>
                  </button>
                )}
                {portfolio.length > 0 && (
                  <button
                    type="button"
                    onClick={loadFromPortfolio}
                    className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Load from Portfolio
                  </button>
                )}
                {wishlist.length > 0 && tradeType !== 'WTT' && (
                  <button
                    type="button"
                    onClick={loadFromWishlist}
                    className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    Load WTB from Wishlist
                  </button>
                )}
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={cardSearch}
                onFocus={() => setCardDropdownOpen(true)}
                onChange={(e) => {
                  setCardSearch(e.target.value);
                  setCardDropdownOpen(true);
                }}
                placeholder="Fuzzy search cards (e.g. susei our, pekora sr, hbp01001, miko)..."
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2 pl-9 pr-9 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
              />
              {(cardSearch || cardDropdownOpen) && (
                <button
                  type="button"
                  onClick={() => {
                    if (cardSearch) {
                      setCardSearch('');
                    } else {
                      setCardDropdownOpen(false);
                    }
                  }}
                  aria-label={cardSearch ? 'Clear card search' : 'Close card dropdown'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {(cardDropdownOpen || cardSearch.trim().length > 0) && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden shadow-md">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {cardSearch.trim()
                      ? `Showing ${searchResults.length} of ${allSearchMatches.length} fuzzy matches`
                      : `Showing ${searchResults.length} of ${allSearchMatches.length} cards`}
                    {(tradeType === 'WTS' || tradeType === 'WTT') && ownedQtyByVariant.size > 0
                      ? ' · Your Portfolio cards shown first'
                      : tradeType === 'WTB' && wishlistQtyByVariant.size > 0
                      ? ' · Your Wishlist cards shown first'
                      : !cardSearch.trim()
                      ? ' — type to fuzzy search'
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCardDropdownOpen(false)}
                    className="font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
                  >
                    Done
                  </button>
                </div>

                {searchResults.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No cards matched &ldquo;{cardSearch}&rdquo;. Try shorter keywords, set code (hBP01), or rarity (OUR, SEC, SR).
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 sm:max-h-96 overflow-y-auto">
                    {searchResults.map((v) => {
                      const p = computeVariantPrices(v, rates, edition);
                      const inLotQty = draftQtyByVariant.get(v.id) || 0;
                      const ownedQty = ownedQtyByVariant.get(v.id) || 0;
                      const wishedQty = wishlistQtyByVariant.get(v.id) || 0;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => addDraftCard(v.id)}
                          className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <CardImage
                              variant={v}
                              preferredLang={preferredLang}
                              compact
                              className="h-10 w-7 rounded-xs shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-900 dark:text-white truncate">
                                  {v.nameEn}
                                </span>
                                {(tradeType === 'WTS' || tradeType === 'WTT') && ownedQty > 0 && (
                                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-700 dark:text-sky-300 shrink-0">
                                    Owned ×{ownedQty}
                                  </span>
                                )}
                                {tradeType === 'WTB' && wishedQty > 0 && (
                                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-300 shrink-0">
                                    Wishlist ×{wishedQty}
                                  </span>
                                )}
                                {inLotQty > 0 && (
                                  <span className="font-mono text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                                    ×{inLotQty} in lot
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500">
                                <span>{v.cardNumber}</span>
                                <RarityBadge rarity={v.rarity} size="xs" />
                                <span>{v.setCode}</span>
                                {v.nameJp && v.nameJp !== v.nameEn && (
                                  <span className="truncate">· {v.nameJp}</span>
                                )}
                              </div>
                            </div>
                          </div>
                          {(() => {
                            const fmt = formatIdrWithPrefs(p.primaryIdr, currencyPrefs, rates);
                            return (
                              <div className="text-right font-mono tabular-nums shrink-0 ml-2">
                                <div className="text-sky-600 dark:text-sky-400 font-semibold">
                                  {fmt.primaryText}
                                </div>
                                {fmt.secondaryTexts.length > 0 && (
                                  <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                    {fmt.secondaryTexts.map((s) => s.text).join(' · ')}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </button>
                      );
                    })}

                    {allSearchMatches.length > searchResults.length && (
                      <button
                        type="button"
                        onClick={() => setCardDropdownLimit((n) => n + DROPDOWN_PAGE_SIZE)}
                        className="w-full py-2.5 text-center text-xs font-semibold text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
                      >
                        Show More (+
                        {Math.min(DROPDOWN_PAGE_SIZE, allSearchMatches.length - searchResults.length)} of{' '}
                        {allSearchMatches.length - searchResults.length} remaining)
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {draftItems.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {draftItems.map((item) => {
                  const v = variantMap.get(item.variantId);
                  if (!v) return null;
                  const marketUnit = getMarketUnitIdr(item.variantId, edition);
                  const unit = getDraftItemUnitIdr(item, edition, priceRatePercent);
                  return (
                    <div
                      key={item.variantId}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {v.nameEn}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {v.cardNumber}
                          </span>
                          <RarityBadge rarity={v.rarity} size="xs" />
                        </div>
                        <div className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          Market: {formatIdrInCurrency(marketUnit, currencyPrefs.primary, rates)} / ea
                        </div>
                      </div>
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] text-slate-400">Qty</span>
                          <NumericInput
                            min={1}
                            max={99}
                            step={1}
                            value={item.quantity}
                            aria-label={`Quantity for ${v.nameEn}`}
                            onChange={(qty) => {
                              if (qty === null) return;
                              setDraftItems((prev) => {
                                const next = prev.map((x) =>
                                  x.variantId === item.variantId ? { ...x, quantity: qty } : x
                                );
                                setPriceRatePercent((cur) =>
                                  computeAutoPercentFromItems(next, edition, cur)
                                );
                                return next;
                              });
                            }}
                            className="w-12 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-1.5 py-1 text-center font-mono tabular-nums"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="font-mono text-[10px] text-slate-400">Rp</span>
                          <NumericInput
                            min={0}
                            max={10000000000}
                            step={1000}
                            fallbackValue={0}
                            value={unit}
                            aria-label={`Custom unit price in IDR for ${v.nameEn}`}
                            onChange={(val) => {
                              if (val !== null) handleItemCustomPriceChange(item.variantId, val);
                            }}
                            className={`w-28 rounded border px-2 py-1 text-right font-mono tabular-nums ${
                              unit === 0
                                ? 'border-amber-500/70 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white'
                            }`}
                          />
                          <button
                            type="button"
                            disabled={unit === marketUnit}
                            onClick={() => handleRevertItemPriceToDefault(item.variantId)}
                            title={`Revert to default market price (${formatIdrInCurrency(marketUnit, currencyPrefs.primary, rates)})`}
                            aria-label={`Revert ${v.nameEn} price to default`}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-300 disabled:opacity-35 disabled:hover:border-slate-200 dark:disabled:hover:border-slate-700 cursor-pointer disabled:cursor-default"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span className="hidden sm:inline">Default</span>
                          </button>
                        </div>
                        {(() => {
                          const fmt = formatIdrWithPrefs(unit * item.quantity, currencyPrefs, rates);
                          return (
                            <div className="font-mono tabular-nums text-right w-28 shrink-0">
                              <div className="text-slate-900 dark:text-slate-100 font-semibold">
                                {fmt.primaryText}
                              </div>
                              {fmt.secondaryTexts.length > 0 && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  {fmt.secondaryTexts.map((s) => s.text).join(' · ')}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() =>
                            setDraftItems((prev) => {
                              const next = prev.filter((x) => x.variantId !== item.variantId);
                              if (next.length > 0) {
                                setPriceRatePercent((cur) =>
                                  computeAutoPercentFromItems(next, edition, cur)
                                );
                              }
                              return next;
                            })
                          }
                          className="text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {tradeType === 'WTT' && !isGiveawayDraft && (
            <div className="space-y-2.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/15 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <ArrowLeftRight className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  <label className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Trade Into / Looking For ({draftWantItems.length}/30)
                  </label>
                </div>
                <div className="flex items-center gap-3">
                  {wishlist.length > 0 && (
                    <button
                      type="button"
                      onClick={loadWantFromWishlist}
                      className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Load from Wishlist
                    </button>
                  )}
                  {draftWantItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setDraftWantItems([])}
                      className="text-xs font-semibold text-slate-500 hover:text-rose-500 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                Pick the specific card(s) you want to trade into, or leave empty if you are open to offers.
              </p>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={wantSearch}
                  onFocus={() => setWantDropdownOpen(true)}
                  onChange={(e) => {
                    setWantSearch(e.target.value);
                    setWantDropdownOpen(true);
                  }}
                  placeholder="Fuzzy search target cards to trade into (e.g. susei our, pekora sec)..."
                  className="w-full min-h-[40px] rounded-lg border border-amber-300/80 dark:border-amber-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-9 text-xs text-slate-950 dark:text-white focus:border-amber-500 focus:outline-none"
                />
                {(wantSearch || wantDropdownOpen) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (wantSearch) {
                        setWantSearch('');
                      } else {
                        setWantDropdownOpen(false);
                      }
                    }}
                    aria-label={wantSearch ? 'Clear target search' : 'Close target dropdown'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {(wantDropdownOpen || wantSearch.trim().length > 0) && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/80 bg-white dark:bg-slate-950 overflow-hidden shadow-md">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-amber-50/70 dark:bg-slate-900/80 px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {wantSearch.trim()
                        ? `Showing ${wantSearchResults.length} of ${allWantSearchMatches.length} fuzzy matches`
                        : `Showing ${wantSearchResults.length} of ${allWantSearchMatches.length} target cards`}
                      {wishlistQtyByVariant.size > 0 ? ' · Your Wishlist cards shown first' : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setWantDropdownOpen(false)}
                      className="font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
                    >
                      Done
                    </button>
                  </div>

                  {wantSearchResults.length === 0 ? (
                    <div className="px-3 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                      No target cards matched &ldquo;{wantSearch}&rdquo;.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 sm:max-h-96 overflow-y-auto">
                      {wantSearchResults.map((v) => {
                        const p = computeVariantPrices(v, rates, edition);
                        const wantQty = wantQtyByVariant.get(v.id) || 0;
                        const wishedQty = wishlistQtyByVariant.get(v.id) || 0;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => addWantCard(v.id)}
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CardImage
                                variant={v}
                                preferredLang={preferredLang}
                                compact
                                className="h-10 w-7 rounded-xs shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-900 dark:text-white truncate">
                                    {v.nameEn}
                                  </span>
                                  {wishedQty > 0 && (
                                    <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-300 shrink-0">
                                      Wishlist ×{wishedQty}
                                    </span>
                                  )}
                                  {wantQty > 0 && (
                                    <span className="font-mono text-[10px] font-bold text-amber-600 dark:text-amber-400 shrink-0">
                                      ×{wantQty} wanted
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 truncate">
                                  {v.cardNumber} · {v.rarity} · {v.setCode}
                                </div>
                              </div>
                            </div>
                            {(() => {
                              const fmt = formatIdrWithPrefs(p.primaryIdr, currencyPrefs, rates);
                              return (
                                <div className="text-right font-mono tabular-nums shrink-0 ml-2">
                                  <div className="text-amber-600 dark:text-amber-400 font-semibold">
                                    {fmt.primaryText}
                                  </div>
                                  {fmt.secondaryTexts.length > 0 && (
                                    <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                      {fmt.secondaryTexts.map((s) => s.text).join(' · ')}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </button>
                        );
                      })}

                      {allWantSearchMatches.length > wantSearchResults.length && (
                        <button
                          type="button"
                          onClick={() => setWantDropdownLimit((n) => n + DROPDOWN_PAGE_SIZE)}
                          className="w-full py-2.5 text-center text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                        >
                          Show More (+
                          {Math.min(
                            DROPDOWN_PAGE_SIZE,
                            allWantSearchMatches.length - wantSearchResults.length
                          )}{' '}
                          of {allWantSearchMatches.length - wantSearchResults.length} remaining)
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {draftWantItems.length > 0 && (
                <div className="divide-y divide-amber-100 dark:divide-amber-900/40 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-950/70">
                  {draftWantItems.map((item) => {
                    const v = variantMap.get(item.variantId);
                    if (!v) return null;
                    const marketUnit = getMarketUnitIdr(item.variantId, edition);
                    const unit = getDraftItemUnitIdr(item, edition, priceRatePercent);
                    return (
                      <div
                        key={item.variantId}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {v.nameEn}
                          </span>
                          <span className="ml-2 font-mono text-slate-500">
                            {v.cardNumber} · {v.rarity}
                          </span>
                        </div>
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                          <NumericInput
                            min={1}
                            max={99}
                            step={1}
                            value={item.quantity}
                            aria-label={`Target quantity for ${v.nameEn}`}
                            onChange={(qty) => {
                              if (qty === null) return;
                              setDraftWantItems((prev) =>
                                prev.map((x) =>
                                  x.variantId === item.variantId ? { ...x, quantity: qty } : x
                                )
                              );
                            }}
                            className="w-12 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-1.5 py-1 text-center font-mono tabular-nums"
                          />
                          <div className="flex items-center gap-1">
                            <span className="font-mono text-[10px] text-slate-400">Rp</span>
                            <NumericInput
                              min={0}
                              max={10000000000}
                              step={1000}
                              fallbackValue={0}
                              value={unit}
                              aria-label={`Custom target unit price in IDR for ${v.nameEn}`}
                              onChange={(val) => {
                                if (val !== null) {
                                  handleWantItemCustomPriceChange(item.variantId, val);
                                }
                              }}
                              className="w-28 rounded border border-amber-200 dark:border-amber-800 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-right font-mono tabular-nums text-slate-950 dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={unit === marketUnit}
                              onClick={() => handleRevertWantItemPriceToDefault(item.variantId)}
                              title={`Revert to default market price (${formatIdrInCurrency(marketUnit, currencyPrefs.primary, rates)})`}
                              aria-label={`Revert ${v.nameEn} target price to default`}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-300 disabled:opacity-35 cursor-pointer disabled:cursor-default"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span className="hidden sm:inline">Default</span>
                            </button>
                          </div>
                          {(() => {
                            const fmt = formatIdrWithPrefs(unit * item.quantity, currencyPrefs, rates);
                            return (
                              <div className="font-mono tabular-nums text-right w-28 shrink-0">
                                <div className="text-amber-700 dark:text-amber-300 font-semibold">
                                  {fmt.primaryText}
                                </div>
                                {fmt.secondaryTexts.length > 0 && (
                                  <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                    {fmt.secondaryTexts.map((s) => s.text).join(' · ')}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() =>
                              setDraftWantItems((prev) =>
                                prev.filter((x) => x.variantId !== item.variantId)
                              )
                            }
                            className="text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Additional Trade Notes (Optional)
            </label>
            <input
              type="text"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Sleeved & toploaded, open to bundle offers, meetup evenings only..."
              className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          {composerError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{composerError}</span>
            </div>
          )}

          {isGiveawayDraft && (
            <div className="flex items-start gap-2 rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/10 px-3 py-2.5 text-xs text-fuchsia-800 dark:text-fuchsia-200">
              <Gift className="h-4 w-4 shrink-0 mt-0.5 text-fuchsia-600 dark:text-fuchsia-400" />
              <span>
                Lot total is <strong>Rp 0</strong> — this listing will automatically be published as a{' '}
                <strong>Giveaway</strong>.
              </span>
            </div>
          )}

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="space-y-1.5 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {isGiveawayDraft
                    ? 'Giveaway Total'
                    : tradeType === 'WTT'
                    ? 'Offering'
                    : 'Custom Lot Total'}{' '}
                  ({draftTotals.totalQty} cards @{' '}
                  <strong className={isGiveawayDraft ? 'text-fuchsia-600 dark:text-fuchsia-400' : 'text-sky-600 dark:text-sky-400'}>
                    {isGiveawayDraft ? 'FREE / 0%' : `${priceRatePercent}%`}
                  </strong>
                  ):
                </span>
                {draftItems.length > 0 ? (
                  <div className="inline-flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1">
                      <span className="text-[11px] text-slate-400">Rp</span>
                      <NumericInput
                        min={0}
                        max={100000000000}
                        step={1000}
                        fallbackValue={0}
                        value={draftTotals.totalIdr}
                        aria-label="Custom lot total price in IDR"
                        onChange={(val) => {
                          if (val !== null) handleCustomLotTotalChange(val);
                        }}
                        className={`w-36 rounded-lg border px-2.5 py-1 text-right font-mono text-sm font-bold tabular-nums ${
                          draftTotals.totalIdr === 0
                            ? 'border-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-950/40 text-fuchsia-800 dark:text-fuchsia-200'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white'
                        }`}
                      />
                    </div>
                    {currencyPrefs.primary !== 'idr' && (
                      <span className="text-sm font-bold text-slate-950 dark:text-white">
                        ≈ {formatIdrInCurrency(draftTotals.totalIdr, currencyPrefs.primary, rates)}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-sm font-bold text-slate-950 dark:text-white">
                    {formatIdrInCurrency(draftTotals.totalIdr, currencyPrefs.primary, rates)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-sans text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Lock className="h-3 w-3 text-sky-500" />
                  <span>
                    Published prices stay locked in IDR even when viewers change JP/US rates.
                  </span>
                </span>
                {draftMarketTotal > 0 && (
                  <span className="font-mono text-[10px]">
                    (Market baseline: {formatIdrInCurrency(draftMarketTotal, currencyPrefs.primary, rates)})
                  </span>
                )}
              </div>
              {tradeType === 'WTT' && !isGiveawayDraft && draftWantItems.length > 0 && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                  Trade Into ({draftWantTotals.totalQty} cards):{' '}
                  <span className="font-bold">
                    {formatIdrInCurrency(draftWantTotals.totalIdr, currencyPrefs.primary, rates)}
                  </span>
                  {' · '}
                  <span>
                    Diff:{' '}
                    {draftTotals.totalIdr - draftWantTotals.totalIdr >= 0 ? '+' : '-'}
                    {formatIdrInCurrency(
                      Math.abs(draftTotals.totalIdr - draftWantTotals.totalIdr),
                      currencyPrefs.primary,
                      rates
                    )}
                  </span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  resetComposerForm();
                  setComposerOpen(false);
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={publishing}
                className={`rounded-lg disabled:opacity-40 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  isGiveawayDraft
                    ? 'bg-fuchsia-600 hover:bg-fuchsia-700'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                {publishing
                  ? editingListingId
                    ? 'Saving Changes...'
                    : 'Publishing...'
                  : editingListingId
                  ? isGiveawayDraft
                    ? 'Save as Giveaway'
                    : 'Save Changes'
                  : isGiveawayDraft
                  ? 'Publish Giveaway'
                  : 'Publish to Community Board'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Feed Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3">
        <div className="flex items-center overflow-x-auto rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-xs max-w-full">
          {(
            [
              { id: 'ALL', label: 'All Posts' },
              { id: 'OTHERS', label: 'Other Collectors' },
              { id: 'MINE', label: 'My Active' },
              { id: 'CLOSED', label: `Closed History (${closedListings.length})` },
            ] as const
          ).map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => setAccountScope(sc.id)}
              className={`rounded-md px-2.5 py-1.5 font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                accountScope === sc.id
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {sc.label}
            </button>
          ))}
        </div>

        <div className="flex items-center overflow-x-auto rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-xs max-w-full">
          {(['ALL', 'WTS', 'WTB', 'WTT', 'GIVEAWAY'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`rounded-md px-2.5 py-1.5 font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filterType === t
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {t === 'ALL' ? 'All Types' : t === 'GIVEAWAY' ? 'Giveaway' : t}
            </button>
          ))}
        </div>

        <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-xs">
          {(['ALL', 'JP', 'EN'] as const).map((ed) => (
            <button
              key={ed}
              type="button"
              disabled={actionEdition !== 'mix'}
              title={
                actionEdition !== 'mix'
                  ? `Locked to ${actionEdition} Mode`
                  : undefined
              }
              onClick={() => setEditionFilter(ed)}
              className={`rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${
                effectiveEditionFilter === ed
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {ed === 'ALL' ? 'JP + EN' : ed}
            </button>
          ))}
        </div>

        <div className="flex items-center overflow-x-auto rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-xs sm:ml-auto max-w-full">
          {(['ALL', 'COD', 'Delivery'] as const).map((pm) => (
            <button
              key={pm}
              type="button"
              onClick={() => setPaymentFilter(pm)}
              className={`rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                paymentFilter === pm
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {pm === 'ALL' ? 'All Payment' : pm}
            </button>
          ))}
        </div>

        {/* Smart Trade Match Filter */}
        {accountScope !== 'CLOSED' && (
          <div className="flex items-center overflow-x-auto rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-xs max-w-full">
            <button
              type="button"
              onClick={() => setMatchFilter('ALL')}
              className={`rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                matchFilter === 'ALL'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              All Matches
            </button>
            <button
              type="button"
              onClick={() => setMatchFilter('WISHLIST_HITS')}
              className={`rounded-md px-2.5 py-1.5 font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                matchFilter === 'WISHLIST_HITS'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              Needs Match ({smartMatchStats.wishlistListingCount})
            </button>
            <button
              type="button"
              onClick={() => setMatchFilter('BUYER_HITS')}
              className={`rounded-md px-2.5 py-1.5 font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                matchFilter === 'BUYER_HITS'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              I Can Supply ({smartMatchStats.buyerListingCount})
            </button>
          </div>
        )}
      </div>

      {/* Smart Trade Matcher Summary & Surplus (>4 Copies) Quick Drawer */}
      {accountScope !== 'CLOSED' &&
        (smartMatchStats.wishlistListingCount > 0 ||
          smartMatchStats.buyerListingCount > 0 ||
          surplusEntries.length > 0) && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 font-display font-bold text-slate-950 dark:text-white">
                  <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                  <span>Smart Trade Matcher</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setMatchFilter((cur) =>
                      cur === 'WISHLIST_HITS' ? 'ALL' : 'WISHLIST_HITS'
                    )
                  }
                  className="font-mono text-[11px] tabular-nums text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  {smartMatchStats.wishlistListingCount} posts offer your Wishlist
                </button>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setMatchFilter((cur) => (cur === 'BUYER_HITS' ? 'ALL' : 'BUYER_HITS'))
                  }
                  className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  {smartMatchStats.buyerListingCount} buyers want cards you own
                </button>
                {surplusEntries.length > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => setSurplusExpanded((v) => !v)}
                      className="font-mono text-[11px] tabular-nums text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      {smartMatchStats.surplusCopiesTotal} surplus copies (&gt;4 playset)
                    </button>
                  </>
                )}
              </div>

              {surplusEntries.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSurplusExpanded((v) => !v)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {surplusExpanded ? 'Hide Surplus' : `View Surplus (${surplusEntries.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => openSurplusWtsDraft(surplusEntries)}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <PackageCheck className="h-3.5 w-3.5" />
                    <span>Draft WTS from Surplus</span>
                  </button>
                </div>
              )}
            </div>

            {surplusExpanded && surplusEntries.length > 0 && (
              <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    Extra non-Cheer copies beyond a 4-card playset (excludes Sold &amp; Support Staples):
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                    Est. Surplus Value:{' '}
                    {(() => {
                      const totalSurplusIdr = surplusEntries.reduce(
                        (s, r) => s + r.marketUnitIdr * r.surplusQty,
                        0
                      );
                      const fmt = formatIdrWithPrefs(totalSurplusIdr, currencyPrefs, rates);
                      return [fmt.primaryText, ...fmt.secondaryTexts.map((s) => s.text)].join(' · ');
                    })()}
                  </span>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {surplusEntries.slice(0, 12).map((s) => (
                    <button
                      key={`${s.variant.id}-${s.edition}`}
                      type="button"
                      onClick={() => openSurplusWtsDraft([s])}
                      title={`Owned ×${s.ownedQty} (${s.surplusQty} surplus) — click to draft WTS`}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-2.5 py-1.5 text-left text-xs hover:border-sky-500 transition-colors shrink-0 cursor-pointer"
                    >
                      <CardImage
                        variant={s.variant}
                        preferredLang={s.edition === 'EN' ? 'en' : preferredLang}
                        compact
                        className="h-9 w-6 rounded-[2px] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="max-w-[130px] truncate font-semibold text-slate-900 dark:text-white text-[11px]">
                          {s.variant.nameEn}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                          {s.variant.rarity} · +{s.surplusQty} extra ·{' '}
                          {formatIdrInCurrency(s.marketUnitIdr, currencyPrefs.primary, rates)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

      {/* Closed History 3-Month Retention Banner */}
      {accountScope === 'CLOSED' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60 px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-sky-500 shrink-0" />
            <span>
              Your marked-closed listings are archived here for{' '}
              <strong className="text-slate-900 dark:text-white">3 months (90 days)</strong>, then automatically deleted from Firebase to keep storage clean.
            </span>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-500">
            {closedListings.length} archived
          </span>
        </div>
      )}

      {/* Trade Listings Feed */}
      {tradesLoading && accountScope !== 'CLOSED' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse"
            />
          ))}
        </div>
      ) : filteredListings.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] py-14 px-6 text-center max-w-xl mx-auto">
          <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
            {accountScope === 'CLOSED'
              ? 'No closed listings in your 3-month history'
              : 'No matching WTS / WTB / WTT listings yet'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            {accountScope === 'CLOSED'
              ? 'When you click "Mark Closed" on one of your trade posts, it moves here for 90 days before automatic deletion.'
              : 'Publish a sell, buy, or trade lot from your portfolio or wishlist so other collectors can see your listing live—works with Google Sign-In or Guest Mode.'}
          </p>
          {accountScope !== 'CLOSED' && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Create Trade Post</span>
              </button>
              {!isCloudActive && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Sign in with Google</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredListings.map((listing) => {
            const { totalIdr, totalQty } = computeListingTotal(listing);
            const previewVariants = listing.items
              .slice(0, 4)
              .map((i) => variantMap.get(i.variantId))
              .filter((v): v is CardVariant => Boolean(v));
            const extraCount = Math.max(0, listing.items.length - previewVariants.length);
            const wantItems =
              listing.type === 'WTT' && Array.isArray(listing.wantItems)
                ? listing.wantItems
                : [];
            const wantTotals =
              wantItems.length > 0
                ? computeListingTotal({
                    items: wantItems,
                    edition: listing.edition,
                    priceRatePercent: listing.priceRatePercent,
                    lockedJpRate: listing.lockedJpRate,
                    lockedUsRate: listing.lockedUsRate,
                  })
                : null;
            const isLocalOffline = listing.ownerId === 'local_guest';
            const isPublicGuest = Boolean(listing.ownerId?.startsWith('guest_'));
            const listingRole = resolveListingOwnerRole(listing, authUser);
            const isMine = isOwnedByCurrentUser(listing);
            const isSignedInCreator = Boolean(authUser && listing.ownerId === authUser.uid);
            const isLocalAccountOwner = Boolean(
              !authUser && listing.ownerId === guestOwnerId && listing.hasGuestKey
            );
            const isAdmin = authUser?.role === 'admin';
            const canEdit =
              listing.status !== 'closed' && (isSignedInCreator || isLocalAccountOwner || isAdmin);
            const canClose =
              listing.status !== 'closed' && (isSignedInCreator || isLocalAccountOwner || isAdmin);
            const canDelete =
              isSignedInCreator || isLocalAccountOwner || isAdmin || isLocalOffline;
            const isHighlighted = highlightedListingId === listing.id;
            const activeExpiry = listing.status !== 'closed' ? getActiveExpiryInfo(listing) : null;
            const closedDeletion =
              listing.status === 'closed' ? getClosedDeletionInfo(listing) : null;
            const hasStructuredPaymentDetails = Boolean(
              listing.codMeetupLocation?.trim() ||
                listing.codPaymentOption?.trim() ||
                listing.deliveryService?.trim() ||
                listing.deliveryPaymentOption?.trim()
            );

            return (
              <article
                key={listing.id}
                id={`listing-${listing.id}`}
                className={`rounded-xl border bg-white dark:bg-[#111827] p-4 flex flex-col justify-between gap-4 transition-all ${
                  isHighlighted
                    ? 'border-sky-500 ring-2 ring-sky-500/40 shadow-lg shadow-sky-500/10'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start gap-4">
                    {/* Stacked Cardtell-style preview fan */}
                    <div className="flex items-center shrink-0 pt-0.5">
                      {previewVariants.map((v, idx) => (
                        <button
                          key={`${listing.id}-${v.id}-${idx}`}
                          type="button"
                          onClick={() => onSelectCard(v)}
                          style={{ marginLeft: idx === 0 ? 0 : -28, zIndex: 20 - idx }}
                          className="relative h-20 w-14 rounded-sm overflow-hidden border border-slate-300 dark:border-slate-700 shadow-sm hover:-translate-y-1 transition-transform cursor-pointer"
                        >
                          <CardImage
                            variant={v}
                            preferredLang={listing.edition === 'EN' ? 'en' : 'jp'}
                            compact
                            className="h-full w-full"
                          />
                        </button>
                      ))}
                      {extraCount > 0 && (
                        <span
                          style={{ marginLeft: -16, zIndex: 5 }}
                          className="relative flex h-20 w-10 items-center justify-end pr-1.5 rounded-sm border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 font-mono text-xs font-semibold text-slate-600 dark:text-slate-300"
                        >
                          +{extraCount}
                        </span>
                      )}
                    </div>

                    {/* Listing Metadata */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white line-clamp-1">
                          {listing.title}
                        </h3>
                        {listing.type === 'GIVEAWAY' ? (
                          <span className="inline-flex items-center gap-1 rounded bg-fuchsia-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-fuchsia-700 dark:text-fuchsia-300 shrink-0">
                            <Gift className="h-3 w-3" />
                            <span>GIVEAWAY</span>
                          </span>
                        ) : (
                          <span
                            className={`font-mono text-xs font-bold shrink-0 ${
                              listing.type === 'WTS'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : listing.type === 'WTB'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {listing.type}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <EditionBadge edition={listing.edition} size="xs" variant="solid" />
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {listing.city}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                          <Wallet className="h-3 w-3 text-sky-500 shrink-0" />
                          <span>
                            {(listing.paymentMethods?.length
                              ? listing.paymentMethods
                              : (['COD'] as PaymentMethod[])
                            ).join(', ')}
                          </span>
                        </span>
                      </div>

                      {/* Contact Platform & Handle */}
                      {listing.contactMethod && listing.contactValue?.trim() && (
                        <div className="inline-flex flex-wrap items-center gap-1.5 rounded-md bg-sky-500/10 px-2 py-1 text-[11px] text-sky-800 dark:text-sky-200">
                          <MessageCircle className="h-3 w-3 text-sky-600 dark:text-sky-400 shrink-0" />
                          <span className="font-semibold">{listing.contactMethod}:</span>
                          <span className="font-mono break-all">{listing.contactValue.trim()}</span>
                        </div>
                      )}

                      {/* Structured COD / Delivery details */}
                      {(hasStructuredPaymentDetails ||
                        Boolean(listing.paymentMethods?.includes('Delivery'))) && (
                        <div className="space-y-1 rounded-lg bg-slate-50 dark:bg-slate-900/70 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {(listing.codMeetupLocation?.trim() || listing.codPaymentOption?.trim()) && (
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className="font-semibold text-sky-700 dark:text-sky-400">
                                COD:
                              </span>
                              {listing.codMeetupLocation?.trim() && (
                                <span>Meetup {listing.codMeetupLocation.trim()}</span>
                              )}
                              {listing.codMeetupLocation?.trim() && listing.codPaymentOption?.trim() && (
                                <span aria-hidden="true">·</span>
                              )}
                              {listing.codPaymentOption?.trim() && (
                                <span>Pay via {listing.codPaymentOption.trim()}</span>
                              )}
                            </div>
                          )}
                          {(listing.deliveryService?.trim() ||
                            listing.deliveryPaymentOption?.trim()) && (
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                Delivery:
                              </span>
                              {listing.deliveryService?.trim() && (
                                <span>{listing.deliveryService.trim()}</span>
                              )}
                              {listing.deliveryService?.trim() &&
                                listing.deliveryPaymentOption?.trim() && (
                                  <span aria-hidden="true">·</span>
                                )}
                              {listing.deliveryPaymentOption?.trim() && (
                                <span>Pay via {listing.deliveryPaymentOption.trim()}</span>
                              )}
                            </div>
                          )}
                          {listing.paymentMethods?.includes('Delivery') && (
                            <div className="flex items-center gap-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              <span>Listing price does not include delivery service price.</span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Active listing expiry countdown & auto-close warning */}
                      {activeExpiry && (
                        <div
                          className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono ${
                            activeExpiry.daysLeft <= 3
                              ? 'text-amber-700 dark:text-amber-300 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <CalendarClock className="h-3 w-3 shrink-0" />
                          <span>
                            Auto-closes {activeExpiry.dateLabel} ({activeExpiry.daysLeft}d left)
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans text-[10px]">
                            Removed from DB 90d after closing
                          </span>
                        </div>
                      )}

                      {/* Closed listing database deletion warning */}
                      {listing.status === 'closed' && (
                        <div
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex items-start gap-1.5 ${
                            closedDeletion && closedDeletion.daysLeft <= 14
                              ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <div className="font-semibold">
                              Closed {listing.closedAt ? formatRelativeDate(listing.closedAt) : ''}
                            </div>
                            {closedDeletion && (
                              <div className="font-mono text-[10px]">
                                Warning: Permanently removed from database on{' '}
                                <strong>{closedDeletion.dateLabel}</strong> (
                                {closedDeletion.daysLeft}d left)
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {listing.notes && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                          {listing.notes}
                        </p>
                      )}

                      <div className="flex items-center justify-between pt-1 gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-xs text-slate-500 dark:text-slate-400">
                          {listing.ownerPhotoUrl ? (
                            <img
                              src={listing.ownerPhotoUrl}
                              alt={listing.ownerName}
                              referrerPolicy="no-referrer"
                              className="h-5 w-5 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                              {listing.ownerName.slice(0, 1).toUpperCase()}
                            </span>
                          )}
                          <span className="truncate max-w-[140px] font-medium text-slate-700 dark:text-slate-300">
                            {listing.ownerName}
                          </span>
                          <RoleBadge role={listingRole} size="xs" />
                          {isMine ? (
                            <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400">
                              (You)
                            </span>
                          ) : null}
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0">{formatRelativeDate(listing.createdAt)}</span>
                        </div>

                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {listing.type === 'GIVEAWAY'
                              ? `${totalQty} cards · FREE`
                              : `${listing.type === 'WTT' ? 'Offering · ' : ''}${totalQty} cards @ ${
                                  listing.priceRatePercent
                                }%`}
                          </div>
                          {(() => {
                            const effectiveListingRates = {
                              jpRate: listing.lockedJpRate || rates.jpRate,
                              usRate: listing.lockedUsRate || rates.usRate,
                            };
                            const totalFmt = formatIdrWithPrefs(
                              totalIdr,
                              currencyPrefs,
                              effectiveListingRates
                            );
                            return (
                              <>
                                <div
                                  className={`text-sm font-bold flex items-center justify-end gap-1 ${
                                    listing.type === 'GIVEAWAY'
                                      ? 'text-fuchsia-600 dark:text-fuchsia-400'
                                      : 'text-slate-950 dark:text-white'
                                  }`}
                                >
                                  {listing.type === 'GIVEAWAY' ? (
                                    <>
                                      <Gift className="h-3.5 w-3.5" />
                                      <span>FREE (Rp 0)</span>
                                    </>
                                  ) : (
                                    <>
                                      {listing.items.some((it) => typeof it.customUnitIdr === 'number') && (
                                        <span
                                          title="Price locked at publish time — unaffected by rate changes"
                                          className="text-sky-500"
                                        >
                                          <Lock className="h-3 w-3" />
                                        </span>
                                      )}
                                      <span>{totalFmt.primaryText}</span>
                                    </>
                                  )}
                                </div>
                                {listing.type !== 'GIVEAWAY' && totalFmt.secondaryTexts.length > 0 && (
                                  <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                    {totalFmt.secondaryTexts.map((s) => s.text).join(' · ')}
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* WTT Trade-Into Target Cards Display */}
                  {wantItems.length > 0 && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.04] dark:bg-amber-500/[0.07] p-2.5 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                          <ArrowLeftRight className="h-3 w-3" />
                          <span>Looking to Trade Into</span>
                        </span>
                        {wantTotals && (
                          <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                            {wantTotals.totalQty} cards ·{' '}
                            {formatIdrInCurrency(wantTotals.totalIdr, currencyPrefs.primary, {
                              jpRate: listing.lockedJpRate || rates.jpRate,
                              usRate: listing.lockedUsRate || rates.usRate,
                            })}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {wantItems.map((wi) => {
                          const wv = variantMap.get(wi.variantId);
                          if (!wv) return null;
                          return (
                            <button
                              key={`${listing.id}-want-${wi.variantId}`}
                              type="button"
                              onClick={() => onSelectCard(wv)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-white dark:bg-slate-900 px-2 py-1 text-left text-[11px] hover:border-amber-500 transition-colors cursor-pointer"
                            >
                              <CardImage
                                variant={wv}
                                preferredLang={listing.edition === 'EN' ? 'en' : 'jp'}
                                compact
                                className="h-6 w-4 rounded-[2px] shrink-0"
                              />
                              <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                                {wi.quantity}×
                              </span>
                              <span className="font-medium text-slate-900 dark:text-slate-100 max-w-[140px] truncate">
                                {wv.nameEn}
                              </span>
                              <RarityBadge rarity={wv.rarity} size="xs" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {/* Smart Wishlist / Owned Surplus Match Highlight */}
                  {(() => {
                    if (isMine || listing.status === 'closed') return null;
                    const match = listingMatchMap.get(listing.id);
                    if (!match || (match.wishlistHits.length === 0 && match.ownedHits.length === 0)) {
                      return null;
                    }
                    return (
                      <div className="space-y-1.5 rounded-lg border border-sky-500/30 bg-sky-500/[0.05] dark:bg-sky-500/[0.08] px-3 py-2 text-[11px]">
                        {match.wishlistHits.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-rose-700 dark:text-rose-300">
                            <span className="font-semibold">
                              Matches your Wishlist ({match.wishlistHits.length}):
                            </span>
                            <span className="font-mono text-slate-700 dark:text-slate-200">
                              {match.wishlistHits
                                .slice(0, 3)
                                .map(
                                  (h) =>
                                    `${h.variant.nameEn} (${h.variant.rarity} · need ×${h.wantedQty})`
                                )
                                .join(', ')}
                              {match.wishlistHits.length > 3
                                ? ` +${match.wishlistHits.length - 3} more`
                                : ''}
                            </span>
                          </div>
                        )}
                        {match.ownedHits.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-emerald-700 dark:text-emerald-300">
                            <span className="font-semibold">
                              You can supply ({match.ownedHits.length}):
                            </span>
                            <span className="font-mono text-slate-700 dark:text-slate-200">
                              {match.ownedHits
                                .slice(0, 3)
                                .map(
                                  (h) =>
                                    `${h.variant.nameEn} (own ×${h.ownedQty}${
                                      h.surplusQty > 0 ? `, +${h.surplusQty} surplus` : ''
                                    })`
                                )
                                .join(', ')}
                              {match.ownedHits.length > 3
                                ? ` +${match.ownedHits.length - 3} more`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {(() => {
                      const interestCount = listing.interestCount ?? 0;
                      const isInterested = interestedListingIds.includes(listing.id);
                      const isBusy = togglingInterestId === listing.id;
                      const canToggle =
                        Boolean(onToggleInterest) &&
                        !isMine &&
                        !isLocalOffline &&
                        listing.status !== 'closed';
                      if (canToggle) {
                        return (
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-pressed={isInterested}
                            onClick={() => void onToggleInterest!(listing)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                              isInterested
                                ? 'border-rose-500/60 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-300'
                            }`}
                          >
                            <Heart
                              className={`h-3.5 w-3.5 ${isInterested ? 'fill-current' : ''}`}
                            />
                            <span>{isInterested ? 'Interested' : 'Show Interest'}</span>
                            <span className="rounded bg-black/5 dark:bg-white/10 px-1.5 py-0.25 font-mono text-[11px] tabular-nums">
                              {interestCount}
                            </span>
                          </button>
                        );
                      }
                      return (
                        <span
                          title="Number of collectors interested in this listing"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300"
                        >
                          <Users className="h-3.5 w-3.5 text-rose-500" />
                          <span className="font-mono tabular-nums">{interestCount}</span>
                          <span>interested</span>
                        </span>
                      );
                    })()}

                    <button
                      type="button"
                      onClick={() => copyFormattedPost(listing)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      {copiedId === listing.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                          <span className="text-emerald-500">Copied Post + Link</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>
                            Copy {listing.type === 'GIVEAWAY' ? 'Giveaway' : listing.type} Post + Link
                          </span>
                        </>
                      )}
                    </button>
                  </div>

                  {canEdit || canClose || canDelete ? (
                    <div className="flex items-center gap-3">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => startEditingListing(listing)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                      {canClose && (
                        <button
                          type="button"
                          onClick={() => onCloseListing(listing.id)}
                          className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Mark Closed</span>
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          aria-label="Delete listing"
                          onClick={() => onRemoveListing(listing.id)}
                          className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  ) : isPublicGuest && isMine ? (
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      Legacy guest post · Admin only can edit/delete
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Zero-Price / Giveaway Pre-Publish Warning Modal */}
      {pendingZeroPricePayload && (() => {
        const zeroCards = pendingZeroPricePayload.items.filter(
          (it) => (it.customUnitIdr ?? 0) === 0
        ).length;
        const lotTotal = pendingZeroPricePayload.items.reduce(
          (sum, it) => sum + (it.customUnitIdr ?? 0) * it.quantity,
          0
        );
        const isGiveawayConfirm = lotTotal === 0 || pendingZeroPricePayload.type === 'GIVEAWAY';
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="zero-price-warning-title"
            onClick={() => setPendingZeroPricePayload(null)}
          >
            <div
              className={`w-full max-w-md rounded-xl border bg-white dark:bg-[#0F172A] p-5 shadow-2xl space-y-4 ${
                isGiveawayConfirm ? 'border-fuchsia-500/50' : 'border-amber-500/50'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    isGiveawayConfirm
                      ? 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {isGiveawayConfirm ? (
                    <Gift className="h-5 w-5" />
                  ) : (
                    <AlertTriangle className="h-5 w-5" />
                  )}
                </div>
                <div className="space-y-1">
                  <h3
                    id="zero-price-warning-title"
                    className="font-display text-base font-bold text-slate-950 dark:text-white"
                  >
                    {isGiveawayConfirm
                      ? 'Confirm Giveaway Listing (Rp 0)'
                      : 'Confirm Rp 0 Card Price'}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {isGiveawayConfirm
                      ? `Your listing total is Rp 0. Because the price is 0, this post will be published as a public GIVEAWAY (FREE) on the community board.`
                      : `${zeroCards} card${zeroCards === 1 ? '' : 's'} in this ${pendingZeroPricePayload.type} listing ${zeroCards === 1 ? 'is' : 'are'} currently priced at Rp 0 (total lot: ${formatIdrInCurrency(lotTotal, currencyPrefs.primary, rates)}).`}
                  </p>
                </div>
              </div>

              <p
                className={`rounded-lg border px-3 py-2 text-[11px] ${
                  isGiveawayConfirm
                    ? 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-900 dark:text-fuchsia-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                }`}
              >
                {isGiveawayConfirm
                  ? 'Please confirm you want to give these cards away for free before publishing.'
                  : 'Please double-check before publishing—this listing will be visible immediately on the public community board with Rp 0 card pricing.'}
              </p>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingZeroPricePayload(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Go Back & Adjust Price
                </button>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => {
                    const toPublish = pendingZeroPricePayload;
                    setPendingZeroPricePayload(null);
                    void executePublishPayload(toPublish);
                  }}
                  className={`rounded-lg disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer ${
                    isGiveawayConfirm
                      ? 'bg-fuchsia-600 hover:bg-fuchsia-700'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  {publishing
                    ? 'Publishing...'
                    : isGiveawayConfirm
                    ? 'Yes, Publish as Giveaway'
                    : 'Yes, Publish at Rp 0'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
