import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  HardDrive,
  ImageDown,
  KeyRound,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Signal,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useImageCache } from '../context/ImageCacheContext';
import type {
  AccessConfig,
  AuthUserInfo,
  CloudAccountStatus,
  ExchangeRates,
  LocalAccountMeta,
  MarketStats,
  ValuationMode,
} from '../types';
import { formatBytes } from '../utils/offlineImages';
import { formatIdr, formatRelativeDate } from '../utils/pricing';
import { NumericInput } from './NumericInput';
import { PWAInstallButton } from './PWAControls';
import { RoleBadge } from './RoleBadge';

interface RatesPopoverProps {
  open: boolean;
  onClose: () => void;
  rates: ExchangeRates;
  onChangeRates: (patch: Partial<ExchangeRates>) => void;
  onResetRates: () => void;
  preferredLang: 'jp' | 'en';
  onChangeLang: (lang: 'jp' | 'en') => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  stats: MarketStats | null;
  refreshing: boolean;
  onRefreshMarket: () => void;
  onUpdateForNewCards: () => Promise<{ ok: boolean; message: string }>;
  // Firebase Auth & Capacity Props
  authUser: AuthUserInfo | null;
  accountStatus: CloudAccountStatus;
  authError: string | null;
  signingIn: boolean;
  accessConfig: AccessConfig | null;
  localUnsyncedCount: number;
  importingLocal: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onImportLocalToCloud: () => Promise<void>;
  // Handle Editing (Signed-in & Guest)
  collectorHandle: string;
  onChangeHandle: (newHandle: string) => Promise<{ ok: boolean; error?: string }>;
  // Local Backup & Restore Props
  lastBackupAt: string | null;
  guestSavedCounts: {
    folders: number;
    portfolio: number;
    wishlist: number;
    posts: number;
    total: number;
  };
  onDownloadBackup: () => void;
  onRestoreBackup: (rawText: string) => { ok: boolean; summary?: string; error?: string; restoredAccountId?: string };
  // Portable Local Account (No Google Needed)
  guestOwnerId: string;
  localAccountMeta: LocalAccountMeta;
  onCreateLocalAccount: (
    handle: string,
    options?: { startFresh?: boolean }
  ) => Promise<{ ok: boolean; accountId?: string; error?: string }>;
  // Permanent Self-Deletion (Not Recoverable)
  isBootstrapAdmin: boolean;
  deletingOwnAccount: boolean;
  onDeleteMyAccountPermanently: () => Promise<{ ok: boolean; warning?: string; error?: string }>;
  // Offline Image Cache Helper
  collectionImageUrls: string[];
  allCatalogImageUrls: string[];
}

const JP_PRESETS = [95, 100, 105, 110, 115];
const US_PRESETS = [15000, 15500, 16000, 16500, 17000];

const VALUATION_MODES: Array<{ id: ValuationMode; label: string; desc: string }> = [
  { id: 'jp_first', label: 'JP Priority', desc: 'Use Yuyu-tei IDR first, fallback to TCGplayer' },
  { id: 'us_first', label: 'US Priority', desc: 'Use TCGplayer IDR first, fallback to Yuyu-tei' },
  { id: 'lowest', label: 'Lowest IDR', desc: 'Pick cheaper IDR market when both exist' },
  { id: 'highest', label: 'Highest IDR', desc: 'Pick higher IDR market when both exist' },
];

export function RatesPopover({
  open,
  onClose,
  rates,
  onChangeRates,
  onResetRates,
  preferredLang,
  onChangeLang,
  theme,
  onToggleTheme,
  stats,
  refreshing,
  onRefreshMarket,
  onUpdateForNewCards,
  authUser,
  accountStatus,
  authError,
  signingIn,
  accessConfig,
  localUnsyncedCount,
  importingLocal,
  onSignIn,
  onSignOut,
  onImportLocalToCloud,
  collectorHandle,
  onChangeHandle,
  lastBackupAt,
  guestSavedCounts,
  onDownloadBackup,
  onRestoreBackup,
  guestOwnerId,
  localAccountMeta,
  onCreateLocalAccount,
  isBootstrapAdmin,
  deletingOwnAccount,
  onDeleteMyAccountPermanently,
  collectionImageUrls,
  allCatalogImageUrls,
}: RatesPopoverProps) {
  const [handleDraft, setHandleDraft] = useState<string>(collectorHandle);
  const [savingHandle, setSavingHandle] = useState(false);
  const [handleSavedNote, setHandleSavedNote] = useState(false);
  const [handleError, setHandleError] = useState<string | null>(null);
  const [backupMessage, setBackupMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);
  const [updatingNewCards, setUpdatingNewCards] = useState(false);
  const [newCardsFeedback, setNewCardsFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [showCreateLocalForm, setShowCreateLocalForm] = useState(false);
  const [localAcctHandle, setLocalAcctHandle] = useState('');
  const [localAcctStartFresh, setLocalAcctStartFresh] = useState(false);
  const [creatingLocalAcct, setCreatingLocalAcct] = useState(false);
  const [localAcctFeedback, setLocalAcctFeedback] = useState<{
    ok: boolean;
    text: string;
    justCreated?: boolean;
  } | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteFeedback, setDeleteFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHandleDraft(collectorHandle);
    setHandleError(null);
  }, [collectorHandle]);

  const {
    connectionInfo,
    imageLoadMode,
    imageQuality,
    setImageQualityMode,
    hasBundledImages,
    bundledCount,
    bundledTotalBytes,
    openNetworkModal,
    manualImageLoad,
    setManualImageLoad,
    cachedCount,
    cachedBytes,
    hdCachedCount,
    hdCachedBytes,
    bulkDownloadForOffline,
    cancelBulkDownload,
    bulkProgress,
    clearOfflineCache,
  } = useImageCache();

  if (!open) return null;

  const handleRunNewCardsUpdate = async () => {
    if (updatingNewCards || refreshing) return;
    setUpdatingNewCards(true);
    setNewCardsFeedback(null);
    try {
      const res = await onUpdateForNewCards();
      setNewCardsFeedback({ ok: res.ok, text: res.message });
    } catch {
      setNewCardsFeedback({
        ok: false,
        text: 'Could not check for new cards. Please verify your internet connection.',
      });
    } finally {
      setUpdatingNewCards(false);
    }
  };

  const handleSaveHandle = async () => {
    const trimmed = handleDraft.trim();
    if (!trimmed || trimmed === collectorHandle) return;
    setSavingHandle(true);
    setHandleSavedNote(false);
    setHandleError(null);
    try {
      const res = await onChangeHandle(trimmed);
      if (res.ok) {
        setHandleSavedNote(true);
        setTimeout(() => setHandleSavedNote(false), 2200);
      } else {
        setHandleError(res.error || 'Could not update handle. Please try another name.');
      }
    } finally {
      setSavingHandle(false);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = onRestoreBackup(text);
      if (res.ok) {
        setBackupMessage({ ok: true, text: res.summary || 'Account / backup restored successfully.' });
        if (res.restoredAccountId) {
          setLocalAcctFeedback({
            ok: true,
            text: `Imported Local Account (${res.restoredAccountId.slice(0, 14)}…). Your ID and listing edit access are active.`,
          });
        }
      } else {
        setBackupMessage({ ok: false, text: res.error || 'Could not restore account or backup file.' });
      }
    } catch {
      setBackupMessage({ ok: false, text: 'Failed to read the selected file.' });
    }
  };

  const handleCopyAccountId = async () => {
    try {
      await navigator.clipboard.writeText(guestOwnerId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCreateLocalAccountSubmit = async () => {
    const trimmed = localAcctHandle.trim();
    if (!trimmed) {
      setLocalAcctFeedback({ ok: false, text: 'Enter a collector handle first.' });
      return;
    }
    setCreatingLocalAcct(true);
    setLocalAcctFeedback(null);
    try {
      const res = await onCreateLocalAccount(trimmed, { startFresh: localAcctStartFresh });
      if (res.ok && res.accountId) {
        setShowCreateLocalForm(false);
        setLocalAcctHandle('');
        setLocalAcctStartFresh(false);
        setLocalAcctFeedback({
          ok: true,
          text: `Local Account created (ID: ${res.accountId.slice(0, 14)}…). Download your account file now so you can import it on any browser and edit your listings.`,
          justCreated: true,
        });
      } else {
        setLocalAcctFeedback({
          ok: false,
          text: res.error || 'Could not create Local Account.',
        });
      }
    } finally {
      setCreatingLocalAcct(false);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    setDeleteFeedback(null);
    const res = await onDeleteMyAccountPermanently();
    if (res.ok) {
      setShowDeleteConfirm(false);
      setDeleteConfirmText('');
      setDeleteFeedback({
        ok: true,
        text:
          res.warning ||
          'Your account, local storage, and all database records have been permanently deleted.',
      });
    } else {
      setDeleteFeedback({
        ok: false,
        text: res.error || 'Could not permanently delete account.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Account, Exchange Rates, and Display Preferences"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
              Account, Rates & Preferences
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Cloud portfolio sync, backup, and live IDR rates
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 p-6">
          {/* Cloud Account & Google Sign-In Section */}
          <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 dark:text-white">
                <Cloud className="h-4 w-4 text-sky-500" />
                <span>Cloud Account</span>
              </div>
              {accessConfig && (
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {accessConfig.currentUserCount} / {accessConfig.maxUsers} slots
                </span>
              )}
            </div>

            {authUser && accountStatus === 'active' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {authUser.photoUrl ? (
                      <img
                        src={authUser.photoUrl}
                        alt={authUser.displayName}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white shrink-0">
                        {authUser.displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-950 dark:text-white truncate">
                          {authUser.displayName}
                        </span>
                        <RoleBadge
                          role={authUser.role === 'admin' ? 'admin' : 'user'}
                          size="xs"
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {authUser.email}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>

                {localUnsyncedCount > 0 && (
                  <button
                    type="button"
                    disabled={importingLocal}
                    onClick={onImportLocalToCloud}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <CloudUpload className="h-3.5 w-3.5" />
                    <span>
                      {importingLocal
                        ? 'Uploading local cards...'
                        : `Upload ${localUnsyncedCount} Local Cards to Cloud`}
                    </span>
                  </button>
                )}

              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                  <div className="font-semibold flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5 shrink-0" />
                      <span>Guest Mode Active (No Login Needed)</span>
                    </span>
                    <RoleBadge role="guest" size="xs" />
                  </div>
                  <p className="mt-1 opacity-90 leading-relaxed">
                    Your folders, portfolio, and wishlist are saved locally in this browser, and your WTS/WTB/WTT posts publish live to the community board. Sign in with Google anytime to sync your collection across devices.
                  </p>
                </div>

                {accountStatus === 'capacity_full' && (
                  <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                    The free-tier collector limit ({accessConfig?.maxUsers ?? 50} accounts) is currently full. Existing members can still sign in, or you can continue using Guest Mode with local backups.
                  </p>
                )}

                {accountStatus === 'registration_closed' && (
                  <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                    New account registrations are currently paused by the administrator.
                  </p>
                )}

                {accountStatus === 'needs_admin_init' && (
                  <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                    The site administrator needs to sign in once first to initialize the user limit configuration.
                  </p>
                )}

                {authError && (
                  <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400">
                    {authError}
                  </p>
                )}

                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <p className="leading-relaxed">
                    <strong>Account Notice:</strong> Holick is not responsible for any trades or payments. Accounts inactive for <strong>1 year (365 days)</strong> are permanently deleted.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={signingIn || accountStatus === 'loading'}
                    onClick={onSignIn}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    <span>
                      {signingIn || accountStatus === 'loading'
                        ? 'Signing in...'
                        : 'Sign in with Google'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Stay Guest
                  </button>
                  {(accountStatus === 'capacity_full' ||
                    accountStatus === 'registration_closed' ||
                    accountStatus === 'needs_admin_init' ||
                    accountStatus === 'unverified') && (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Sign Out
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Collector Handle Editor (works for both signed-in accounts and Guest Mode) */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="collector-handle-input"
                  className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                >
                  Collector Handle
                </label>
                {handleSavedNote && (
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Saved
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="collector-handle-input"
                  type="text"
                  maxLength={60}
                  value={handleDraft}
                  onChange={(e) => {
                    setHandleDraft(e.target.value);
                    if (handleError) setHandleError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveHandle();
                    }
                  }}
                  placeholder="Your display name / Discord handle"
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={
                    savingHandle ||
                    !handleDraft.trim() ||
                    handleDraft.trim() === collectorHandle
                  }
                  onClick={() => void handleSaveHandle()}
                  className="rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer shrink-0"
                >
                  {savingHandle ? 'Saving...' : 'Save Handle'}
                </button>
              </div>
              {handleError && (
                <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                  {handleError}
                </p>
              )}
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {authUser
                  ? 'Unique across all registered & admin accounts (case-insensitive) and synced to your posts.'
                  : 'Local/Guest handles are flexible, except handles already claimed by a Signed-In or Admin account are reserved.'}
              </p>
            </div>
          </section>

          {/* Portable Local Account (No Google Needed) */}
          {(!authUser || accountStatus !== 'active') && (
            <section className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/5 dark:bg-sky-500/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 dark:text-white">
                  <KeyRound className="h-4 w-4 text-sky-500" />
                  <span>Portable Local Account</span>
                </div>
                <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                  {localAccountMeta.created ? 'Account Ready' : 'No Google Needed'}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Use Holick without Google Sign-In. Download your portable account file (<code className="font-mono">.json</code>) and import it on any browser to keep the exact same <strong>Account ID</strong>, portfolio, and full permission to edit or close your published Trade Board listings.
              </p>

              {/* Current Local Account ID Bar */}
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/80 px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Active Account ID
                  </div>
                  <div className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {guestOwnerId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyAccountId()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                >
                  {copiedId ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              {/* Create New Local Account Form Toggle */}
              {!showCreateLocalForm ? (
                <button
                  type="button"
                  onClick={() => {
                    setLocalAcctHandle(collectorHandle || '');
                    setLocalAcctFeedback(null);
                    setShowCreateLocalForm(true);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    {localAccountMeta.created
                      ? 'Create New Local Account'
                      : 'Create Account Without Google'}
                  </span>
                </button>
              ) : (
                <div className="space-y-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      New Local Account (No Google)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCreateLocalForm(false)}
                      className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      aria-label="Cancel creating local account"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    maxLength={60}
                    value={localAcctHandle}
                    onChange={(e) => setLocalAcctHandle(e.target.value)}
                    placeholder="Choose collector handle (e.g. SoraFan_ID)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localAcctStartFresh}
                      onChange={(e) => setLocalAcctStartFresh(e.target.checked)}
                      className="h-3.5 w-3.5 accent-sky-600"
                    />
                    <span>Start with an empty portfolio &amp; wishlist</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={creatingLocalAcct || !localAcctHandle.trim()}
                      onClick={() => void handleCreateLocalAccountSubmit()}
                      className="flex-1 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      {creatingLocalAcct ? 'Creating...' : 'Create Account'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCreateLocalForm(false)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Quick Download & Import Account File Buttons */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDownloadBackup();
                    setLocalAcctFeedback({
                      ok: true,
                      text: 'Account file (.json) downloaded with your Account ID, secret key, and collection.',
                    });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import Account</span>
                </button>
              </div>

              {localAcctFeedback && (
                <div
                  className={`rounded-lg border p-2.5 text-[11px] space-y-2 ${
                    localAcctFeedback.ok
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  <p>{localAcctFeedback.text}</p>
                  {localAcctFeedback.justCreated && (
                    <button
                      type="button"
                      onClick={() => {
                        onDownloadBackup();
                        setLocalAcctFeedback({
                          ok: true,
                          text: 'Account file downloaded! Keep this file safe to sign back into your Local Account anytime.',
                        });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      <span>Download Account File Now</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Backup & Restore (with 24h Guest Reminder Info) */}
          <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 dark:text-white">
                <Download className="h-4 w-4 text-emerald-500" />
                <span>Data Backup & Restore</span>
              </div>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                <Clock className="h-3 w-3" />
                <span>24h reminder</span>
              </span>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
              <p>
                Download a <code className="font-mono">.json</code> backup of your portfolio folders, wishlist, rates, and trade posts anytime.
              </p>
              <div className="flex items-center justify-between pt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  Last backup:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {lastBackupAt ? formatRelativeDate(lastBackupAt) : 'Not backed up yet'}
                  </strong>
                </span>
                {(!authUser || accountStatus !== 'active') && guestSavedCounts.total > 0 && (
                  <span>
                    {guestSavedCounts.portfolio} cards · {guestSavedCounts.posts} posts
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onDownloadBackup();
                  setBackupMessage({
                    ok: true,
                    text: 'Backup file downloaded. Next guest reminder in 24 hours.',
                  });
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Backup</span>
              </button>
              <button
                type="button"
                onClick={() => restoreInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Restore (.json)</span>
              </button>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleRestoreFile}
                className="hidden"
              />
            </div>

            {backupMessage && (
              <p
                className={`rounded-lg border p-2 text-[11px] ${
                  backupMessage.ok
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                }`}
              >
                {backupMessage.text}
              </p>
            )}
          </section>

          {/* Mobile App (PWA / APK Ready), HD Resolution & Offline Card Images */}
          <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 dark:text-white">
                <Smartphone className="h-4 w-4 text-sky-500" />
                <span>Card Images &amp; App Data</span>
              </div>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {cachedCount > 0 ? `${cachedCount} cached · ${formatBytes(cachedBytes)}` : 'No extra cache'}
              </span>
            </div>

            <PWAInstallButton />

            {hasBundledImages && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-900 dark:text-emerald-200">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong>
                    {bundledCount > 0
                      ? `${bundledCount.toLocaleString()} compressed images (${formatBytes(bundledTotalBytes)})`
                      : 'Compressed card images'}
                  </strong>{' '}
                  are built inside this APK. They work offline and remain intact even if you clear Android app storage or cache.
                </div>
              </div>
            )}

            {/* Image Resolution Selector */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Card Image Resolution
                </span>
                {hdCachedCount > 0 && (
                  <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400">
                    {hdCachedCount.toLocaleString()} HD installed ({formatBytes(hdCachedBytes)})
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1">
                <button
                  type="button"
                  onClick={() => setImageQualityMode('compressed')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                    imageQuality === 'compressed'
                      ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Minimize2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{hasBundledImages ? 'Compressed (APK)' : 'Compressed'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setImageQualityMode('full')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                    imageQuality === 'full'
                      ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                  <span>High Res (HD)</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {imageQuality === 'compressed'
                  ? hasBundledImages
                    ? 'Using APK built-in compressed images (~7–11 KB/card, zero mobile data).'
                    : 'Using ultra-compressed WebP artwork to save mobile data.'
                  : hasBundledImages
                    ? 'Showing installed or streamed High Resolution (HD) artwork, with built-in compressed fallback if offline.'
                    : 'Showing full-resolution original card artwork.'}
              </p>

              {/* Install Higher Resolution (HD) Pack */}
              {!bulkProgress.active && (
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={collectionImageUrls.length === 0}
                    onClick={async () => {
                      setOfflineNote(null);
                      setImageQualityMode('full');
                      const res = await bulkDownloadForOffline(
                        collectionImageUrls,
                        'HD My Cards',
                        'full'
                      );
                      setOfflineNote(
                        `Installed High Resolution (HD) for ${res.saved.toLocaleString()} collection card${res.saved === 1 ? '' : 's'}${
                          res.failed > 0 ? ` (${res.failed} unavailable)` : ''
                        }.`
                      );
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 px-2.5 py-2 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                  >
                    <ImageDown className="h-3.5 w-3.5 shrink-0" />
                    <span>Install HD: Mine ({collectionImageUrls.length})</span>
                  </button>
                  <button
                    type="button"
                    disabled={allCatalogImageUrls.length === 0}
                    onClick={async () => {
                      setOfflineNote(null);
                      setImageQualityMode('full');
                      const res = await bulkDownloadForOffline(
                        allCatalogImageUrls,
                        'HD Full Catalog',
                        'full'
                      );
                      setOfflineNote(
                        `Installed High Resolution (HD) for ${res.saved.toLocaleString()} catalog card${res.saved === 1 ? '' : 's'}${
                          res.failed > 0 ? ` (${res.failed} unavailable)` : ''
                        }.`
                      );
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-40 px-2.5 py-2 text-[11px] font-semibold text-sky-700 dark:text-sky-300 transition-colors cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    <span>Install HD: All ({allCatalogImageUrls.length})</span>
                  </button>
                </div>
              )}
            </div>

            {/* Update for New Cards (Catalog + Missing Images) */}
            <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 dark:bg-indigo-500/10 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                    <Sparkles className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                    <span>New Cards &amp; Set Updates</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    Fetch newly released Hololive OCG cards and download missing card artwork added after this build.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={updatingNewCards || refreshing || bulkProgress.active}
                onClick={() => void handleRunNewCardsUpdate()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 shrink-0 ${updatingNewCards || refreshing ? 'animate-spin' : ''}`}
                />
                <span>
                  {updatingNewCards || refreshing
                    ? 'Checking & Updating Cards...'
                    : 'Update for New Cards'}
                </span>
              </button>
              {newCardsFeedback && (
                <p
                  className={`rounded-md border px-2.5 py-1.5 text-[11px] leading-snug ${
                    newCardsFeedback.ok
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {newCardsFeedback.text}
                </p>
              )}
            </div>

            {/* Connection & Image Loading Mode */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Signal className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                    <span>Image &amp; Data Mode</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {imageLoadMode === 'none'
                      ? 'No images at all (zero image traffic)'
                      : imageLoadMode === 'download-all'
                        ? `Download all · ${imageQuality === 'compressed' ? 'Compressed WebP' : 'High Res (HD)'}`
                        : `Stream on scroll · ${imageQuality === 'compressed' ? 'Compressed WebP' : 'High Res (HD)'}`}
                  </div>
                  <div className="mt-0.5 text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate">
                    {connectionInfo.label}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openNetworkModal();
                  }}
                  className="rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Change Mode
                </button>
              </div>
            </div>

            <label className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-2.5 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Manual Tap-to-Load Card Images
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Save mobile data by showing an individual Load Image button on each card until tapped (built-in APK &amp; cached images still show instantly).
                </div>
              </div>
              <input
                type="checkbox"
                checked={manualImageLoad}
                onChange={(e) => setManualImageLoad(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-sky-600"
              />
            </label>

            {bulkProgress.active ? (
              <div className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-sky-900 dark:text-sky-200">
                  <span>Saving {bulkProgress.label}...</span>
                  <span className="font-mono tabular-nums">
                    {bulkProgress.completed} / {bulkProgress.total}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-sky-950/20 dark:bg-slate-800">
                  <div
                    className="h-full bg-sky-500 transition-all"
                    style={{
                      width: `${
                        bulkProgress.total > 0
                          ? Math.round((bulkProgress.completed / bulkProgress.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={cancelBulkDownload}
                  className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Cancel Download
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {!hasBundledImages && (
                  <button
                    type="button"
                    disabled={collectionImageUrls.length === 0}
                    onClick={async () => {
                      setOfflineNote(null);
                      const res = await bulkDownloadForOffline(
                        collectionImageUrls,
                        'Portfolio & Wishlist'
                      );
                      setOfflineNote(
                        `Saved ${res.saved} card image${res.saved === 1 ? '' : 's'} for offline viewing${
                          res.failed > 0 ? ` (${res.failed} unavailable)` : ''
                        }.`
                      );
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <ImageDown className="h-3.5 w-3.5 shrink-0" />
                    <span>Save My Cards ({collectionImageUrls.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={cachedCount === 0 && hdCachedCount === 0}
                  onClick={async () => {
                    await clearOfflineCache();
                    setOfflineNote(
                      hasBundledImages
                        ? 'Cleared downloaded HD & extra image cache. Built-in APK compressed images remain intact.'
                        : 'Cleared offline card image cache.'
                    );
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer ${
                    hasBundledImages ? 'w-full' : ''
                  }`}
                  title="Clear downloaded card image cache"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    {hasBundledImages
                      ? 'Clear Downloaded HD / Extra Cache'
                      : 'Clear Cache'}
                  </span>
                </button>
              </div>
            )}

            {offlineNote && (
              <p className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-2 text-[11px] text-sky-800 dark:text-sky-200">
                {offlineNote}
              </p>
            )}

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Installable as a mobile home-screen app (PWA) and preconfigured for Android APK builds with built-in compressed artwork.
            </p>
          </section>

          {/* JP Rate */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between">
              <label
                htmlFor="jp-rate-input"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Japanese Rate (Yuyu-tei JPY → IDR)
              </label>
              <span className="font-mono text-xs tabular-nums text-sky-600 dark:text-sky-400">
                ¥1,000 = {formatIdr(1000 * rates.jpRate)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-500">
                  ×
                </span>
                <NumericInput
                  id="jp-rate-input"
                  min={1}
                  max={10000}
                  step={1}
                  value={rates.jpRate}
                  onChange={(val) => {
                    if (val !== null) onChangeRates({ jpRate: val });
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2.5 pl-7 pr-12 font-mono text-sm tabular-nums text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-500">
                  IDR/¥
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {JP_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeRates({ jpRate: preset })}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                    rates.jpRate === preset
                      ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950 font-semibold'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  ×{preset}
                </button>
              ))}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* US Rate */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between">
              <label
                htmlFor="us-rate-input"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                US Rate (TCGplayer USD → IDR)
              </label>
              <span className="font-mono text-xs tabular-nums text-sky-600 dark:text-sky-400">
                $10 = {formatIdr(10 * rates.usRate)}
              </span>
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-500">
                ×
              </span>
              <NumericInput
                id="us-rate-input"
                min={100}
                max={200000}
                step={100}
                value={rates.usRate}
                onChange={(val) => {
                  if (val !== null) onChangeRates({ usRate: val });
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2.5 pl-7 pr-12 font-mono text-sm tabular-nums text-slate-950 dark:text-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-500">
                IDR/$
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {US_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeRates({ usRate: preset })}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                    rates.usRate === preset
                      ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-slate-950 font-semibold'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  ×{preset.toLocaleString('en-US')}
                </button>
              ))}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Valuation basis */}
          <section className="space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Headline Valuation Basis
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {VALUATION_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeRates({ valuationMode: m.id })}
                  className={`rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    rates.valuationMode === m.id
                      ? 'border-sky-500 bg-sky-50 dark:bg-sky-500/10 text-slate-950 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{m.label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {m.desc}
                  </div>
                </button>
              ))}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Card Artwork Language & Theme */}
          <section className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Card Artwork
              </span>
              <div className="grid grid-cols-2 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1">
                <button
                  type="button"
                  onClick={() => onChangeLang('jp')}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    preferredLang === 'jp'
                      ? 'bg-white dark:bg-slate-700 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  JP Art
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLang('en')}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    preferredLang === 'en'
                      ? 'bg-white dark:bg-slate-700 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  EN Art
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Theme
              </span>
              <button
                type="button"
                onClick={onToggleTheme}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span>Light Mode</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-slate-700" />
                    <span>Dark Mode</span>
                  </>
                )}
              </button>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Live Data Source Info & Refresh */}
          <section className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Price Feed Source</span>
              <span className="font-mono text-slate-800 dark:text-slate-200">
                hocg-deck-convert
              </span>
            </div>
            {stats && (
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Priced Variants</span>
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {stats.pricedJp.toLocaleString()} JP · {stats.pricedUs.toLocaleString()} US
                </span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleRunNewCardsUpdate()}
                disabled={updatingNewCards || refreshing || bulkProgress.active}
                className="flex flex-1 min-w-[140px] items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{updatingNewCards ? 'Updating...' : 'Update for New Cards'}</span>
              </button>
              <button
                type="button"
                onClick={onRefreshMarket}
                disabled={refreshing || updatingNewCards}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'Syncing...' : 'Sync Prices'}</span>
              </button>
              <button
                type="button"
                onClick={onResetRates}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Danger Zone: Permanently Delete Own Account (Irrecoverable) */}
          <section className="space-y-3 rounded-xl border border-rose-500/35 bg-rose-500/5 dark:bg-rose-500/10 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Delete Account Permanently</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Permanently erase your account, all folders, portfolio cards, wishlist items, and published Trade Board listings from both this browser and the database. <strong>This action cannot be undone or recovered.</strong>
            </p>

            {isBootstrapAdmin ? (
              <p className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 p-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                The primary owner admin account is protected and cannot be self-deleted.
              </p>
            ) : !showDeleteConfirm ? (
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmText('');
                  setDeleteFeedback(null);
                  setShowDeleteConfirm(true);
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-600 hover:bg-rose-700 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete My Account &amp; All Data</span>
              </button>
            ) : (
              <div className="space-y-2.5 rounded-lg border border-rose-500/40 bg-white dark:bg-slate-900 p-3">
                <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 leading-relaxed">
                  Warning: No backup or restore archive will be kept. Type{' '}
                  <code className="font-mono font-bold">DELETE</code> below to permanently erase everything.
                </p>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="Type DELETE to confirm"
                  autoComplete="off"
                  className="w-full rounded-lg border border-rose-400/60 dark:border-rose-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-950 dark:text-white focus:border-rose-500 focus:outline-none"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      deletingOwnAccount ||
                      deleteConfirmText.trim().toUpperCase() !== 'DELETE'
                    }
                    onClick={() => void handleConfirmPermanentDelete()}
                    className="flex-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    {deletingOwnAccount ? 'Deleting Everything...' : 'Confirm Permanent Delete'}
                  </button>
                  <button
                    type="button"
                    disabled={deletingOwnAccount}
                    onClick={() => {
                      setShowDeleteConfirm(false);
                      setDeleteConfirmText('');
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {deleteFeedback && (
              <p
                className={`rounded-lg border p-2 text-[11px] ${
                  deleteFeedback.ok
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                }`}
              >
                {deleteFeedback.text}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
