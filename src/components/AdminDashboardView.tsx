import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Clock,
  Database,
  Download,
  HardDrive,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldPlus,
  Trash2,
  UserCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import type {
  AccessConfig,
  AdminInviteInfo,
  AuthUserInfo,
  DeletedAccountArchiveInfo,
  DormantSweepSummary,
  FirebaseUsageMetrics,
  GuestAccountInfo,
  RegisteredAccountInfo,
} from '../types';
import { formatBytes } from '../utils/firebaseStorageMetrics';

type AdminSectionTab = 'registered' | 'guests' | 'deleted';

type PendingConfirm =
  | { kind: 'delete_user'; account: RegisteredAccountInfo }
  | { kind: 'delete_guest'; guest: GuestAccountInfo }
  | { kind: 'restore'; archive: DeletedAccountArchiveInfo }
  | { kind: 'purge'; archive: DeletedAccountArchiveInfo }
  | null;

interface AdminDashboardViewProps {
  authUser: AuthUserInfo | null;
  accessConfig: AccessConfig | null;
  registeredUsers: RegisteredAccountInfo[];
  guestAccounts: GuestAccountInfo[];
  deletedAccounts: DeletedAccountArchiveInfo[];
  adminInvites: AdminInviteInfo[];
  firebaseUsage: FirebaseUsageMetrics | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onUpdateAccessConfig: (maxUsers: number, registrationOpen: boolean) => Promise<void>;
  onSetUserAdminRole: (targetUid: string, makeAdmin: boolean) => Promise<{ ok: boolean; error?: string }>;
  onCreateAdminByEmail: (
    email: string,
    displayName?: string
  ) => Promise<{ ok: boolean; mode?: 'promoted' | 'invited'; message?: string; error?: string }>;
  onRevokeAdminInvite: (emailKey: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteAccountWithArchive: (
    accountType: 'user' | 'guest',
    id: string,
    reason?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onRestoreDeletedAccount: (archiveId: string) => Promise<{ ok: boolean; error?: string }>;
  onPurgeDeletedArchive: (archiveId: string) => Promise<{ ok: boolean; error?: string }>;
  onExportAccountData: (
    accountType: 'user' | 'guest' | 'deleted',
    id: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onExportAllAccountsData: () => Promise<{ ok: boolean; error?: string }>;
  onDeleteDormantAccounts: () => Promise<DormantSweepSummary>;
  dormantSweepRunning: boolean;
  lastDormantSweep: DormantSweepSummary | null;
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatCompactEstimate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString();
}

export function AdminDashboardView({
  authUser,
  accessConfig,
  registeredUsers,
  guestAccounts,
  deletedAccounts,
  adminInvites,
  firebaseUsage,
  loading,
  onRefresh,
  onUpdateAccessConfig,
  onSetUserAdminRole,
  onCreateAdminByEmail,
  onRevokeAdminInvite,
  onDeleteAccountWithArchive,
  onRestoreDeletedAccount,
  onPurgeDeletedArchive,
  onExportAccountData,
  onExportAllAccountsData,
  onDeleteDormantAccounts,
  dormantSweepRunning,
  lastDormantSweep,
}: AdminDashboardViewProps) {
  const [sectionTab, setSectionTab] = useState<AdminSectionTab>('registered');
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [exportingAll, setExportingAll] = useState(false);

  const [maxUsersDraft, setMaxUsersDraft] = useState(String(accessConfig?.maxUsers ?? 50));
  const [regOpenDraft, setRegOpenDraft] = useState(accessConfig?.registrationOpen ?? true);
  const [savingCap, setSavingCap] = useState(false);

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [creatingAdmin, setCreatingAdmin] = useState(false);

  useEffect(() => {
    void onRefresh();
  }, [onRefresh]);

  useEffect(() => {
    if (accessConfig) {
      setMaxUsersDraft(String(accessConfig.maxUsers));
      setRegOpenDraft(accessConfig.registrationOpen);
    }
  }, [accessConfig]);

  const queryLower = searchQuery.trim().toLowerCase();

  const filteredRegistered = useMemo(() => {
    if (!queryLower) return registeredUsers;
    return registeredUsers.filter(
      (u) =>
        u.displayName.toLowerCase().includes(queryLower) ||
        u.email.toLowerCase().includes(queryLower) ||
        u.uid.toLowerCase().includes(queryLower) ||
        u.role.toLowerCase().includes(queryLower)
    );
  }, [registeredUsers, queryLower]);

  const filteredGuests = useMemo(() => {
    if (!queryLower) return guestAccounts;
    return guestAccounts.filter(
      (g) =>
        g.displayName.toLowerCase().includes(queryLower) ||
        g.guestId.toLowerCase().includes(queryLower) ||
        g.source.toLowerCase().includes(queryLower)
    );
  }, [guestAccounts, queryLower]);

  const filteredDeleted = useMemo(() => {
    if (!queryLower) return deletedAccounts;
    return deletedAccounts.filter(
      (a) =>
        a.displayName.toLowerCase().includes(queryLower) ||
        a.email.toLowerCase().includes(queryLower) ||
        a.originalId.toLowerCase().includes(queryLower) ||
        a.accountType.toLowerCase().includes(queryLower)
    );
  }, [deletedAccounts, queryLower]);

  const handleSaveCap = async () => {
    const parsed = parseInt(maxUsersDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10000) {
      setStatusMessage({ type: 'err', text: 'Max users must be between 1 and 10,000.' });
      return;
    }
    setSavingCap(true);
    setStatusMessage(null);
    try {
      await onUpdateAccessConfig(parsed, regOpenDraft);
      setStatusMessage({ type: 'ok', text: `Updated account limit to ${parsed.toLocaleString()} (${regOpenDraft ? 'Open' : 'Closed'}).` });
    } catch {
      setStatusMessage({ type: 'err', text: 'Failed to update access configuration.' });
    } finally {
      setSavingCap(false);
    }
  };

  const handleToggleAdmin = async (account: RegisteredAccountInfo) => {
    const makeAdmin = account.role !== 'admin';
    setBusyKey(`role:${account.uid}`);
    setStatusMessage(null);
    const res = await onSetUserAdminRole(account.uid, makeAdmin);
    setBusyKey(null);
    if (res.ok) {
      setStatusMessage({
        type: 'ok',
        text: `${account.displayName} ${makeAdmin ? 'promoted to Admin' : 'changed to Registered User'}.`,
      });
    } else {
      setStatusMessage({ type: 'err', text: res.error || 'Could not update role.' });
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newAdminEmail.trim();
    if (!email) {
      setStatusMessage({ type: 'err', text: 'Please enter a Google email address.' });
      return;
    }
    setCreatingAdmin(true);
    setStatusMessage(null);
    try {
      const res = await onCreateAdminByEmail(email, newAdminName.trim());
      if (res.ok) {
        setNewAdminEmail('');
        setNewAdminName('');
        setStatusMessage({
          type: 'ok',
          text: res.message || `Admin access granted for ${email}.`,
        });
      } else {
        setStatusMessage({
          type: 'err',
          text: res.error || 'Could not create Admin.',
        });
      }
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleRevokeInvite = async (invite: AdminInviteInfo) => {
    setBusyKey(`invite:${invite.emailKey}`);
    setStatusMessage(null);
    const res = await onRevokeAdminInvite(invite.emailKey);
    setBusyKey(null);
    if (res.ok) {
      setStatusMessage({
        type: 'ok',
        text: `Revoked pending Admin invite for ${invite.email}.`,
      });
    } else {
      setStatusMessage({
        type: 'err',
        text: res.error || 'Could not revoke Admin invite.',
      });
    }
  };

  const handleDownloadOne = async (accountType: 'user' | 'guest' | 'deleted', id: string) => {
    setBusyKey(`export:${accountType}:${id}`);
    setStatusMessage(null);
    const res = await onExportAccountData(accountType, id);
    setBusyKey(null);
    if (res.ok) {
      setStatusMessage({ type: 'ok', text: 'Account JSON data downloaded.' });
    } else {
      setStatusMessage({ type: 'err', text: res.error || 'Could not download account data.' });
    }
  };

  const handleDownloadAll = async () => {
    setExportingAll(true);
    setStatusMessage(null);
    const res = await onExportAllAccountsData();
    setExportingAll(false);
    if (res.ok) {
      setStatusMessage({ type: 'ok', text: 'Full database backup (registered, guests, deleted archives, and trades) downloaded.' });
    } else {
      setStatusMessage({ type: 'err', text: res.error || 'Could not export all accounts data.' });
    }
  };

  const handleExecuteConfirm = async () => {
    if (!pendingConfirm) return;
    setStatusMessage(null);

    if (pendingConfirm.kind === 'delete_user') {
      const uid = pendingConfirm.account.uid;
      const name = pendingConfirm.account.displayName;
      setBusyKey(`confirm:${uid}`);
      const res = await onDeleteAccountWithArchive('user', uid, deleteReason.trim() || 'Deleted by admin');
      setBusyKey(null);
      setPendingConfirm(null);
      setDeleteReason('');
      if (res.ok) {
        setStatusMessage({ type: 'ok', text: `Deleted "${name}" and saved a restorable archive.` });
      } else {
        setStatusMessage({ type: 'err', text: res.error || 'Failed to delete account.' });
      }
      return;
    }

    if (pendingConfirm.kind === 'delete_guest') {
      const guestId = pendingConfirm.guest.guestId;
      const name = pendingConfirm.guest.displayName;
      setBusyKey(`confirm:${guestId}`);
      const res = await onDeleteAccountWithArchive('guest', guestId, deleteReason.trim() || 'Deleted by admin');
      setBusyKey(null);
      setPendingConfirm(null);
      setDeleteReason('');
      if (res.ok) {
        setStatusMessage({ type: 'ok', text: `Deleted guest "${name}" and saved a restorable archive.` });
      } else {
        setStatusMessage({ type: 'err', text: res.error || 'Failed to delete guest account.' });
      }
      return;
    }

    if (pendingConfirm.kind === 'restore') {
      const { archiveId, displayName } = pendingConfirm.archive;
      setBusyKey(`confirm:${archiveId}`);
      const res = await onRestoreDeletedAccount(archiveId);
      setBusyKey(null);
      setPendingConfirm(null);
      if (res.ok) {
        setStatusMessage({ type: 'ok', text: `Restored "${displayName}" back to live accounts.` });
      } else {
        setStatusMessage({ type: 'err', text: res.error || 'Failed to restore account.' });
      }
      return;
    }

    if (pendingConfirm.kind === 'purge') {
      const { archiveId, displayName } = pendingConfirm.archive;
      setBusyKey(`confirm:${archiveId}`);
      const res = await onPurgeDeletedArchive(archiveId);
      setBusyKey(null);
      setPendingConfirm(null);
      if (res.ok) {
        setStatusMessage({ type: 'ok', text: `Permanently purged archive for "${displayName}".` });
      } else {
        setStatusMessage({ type: 'err', text: res.error || 'Failed to purge archive.' });
      }
    }
  };

  if (!authUser || authUser.role !== 'admin') {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" />
        <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-white">Admin Access Required</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Only verified Admin accounts can view Firebase storage usage and manage accounts.
        </p>
      </div>
    );
  }

  const usedPercent = firebaseUsage?.usedPercent ?? 0;
  const barWidth = Math.max(usedPercent > 0 ? 1.5 : 0, Math.min(100, usedPercent));
  const barColor =
    usedPercent >= 85 ? 'bg-rose-500' : usedPercent >= 65 ? 'bg-amber-500' : 'bg-sky-500';

  const breakdownItems = firebaseUsage
    ? [
        { label: 'Users', bytes: firebaseUsage.breakdown.usersBytes, docs: firebaseUsage.breakdown.usersDocs, dot: 'bg-sky-500' },
        { label: 'Collections', bytes: firebaseUsage.breakdown.collectionsBytes, docs: firebaseUsage.breakdown.collectionsDocs, dot: 'bg-emerald-500' },
        { label: 'Guests', bytes: firebaseUsage.breakdown.guestsBytes, docs: firebaseUsage.breakdown.guestsDocs, dot: 'bg-amber-500' },
        { label: 'Trades', bytes: firebaseUsage.breakdown.tradesBytes, docs: firebaseUsage.breakdown.tradesDocs, dot: 'bg-violet-500' },
        { label: 'Archives', bytes: firebaseUsage.breakdown.archivesBytes, docs: firebaseUsage.breakdown.archivesDocs, dot: 'bg-rose-500' },
        { label: 'System', bytes: firebaseUsage.breakdown.systemBytes, docs: firebaseUsage.breakdown.systemDocs, dot: 'bg-slate-400' },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-amber-500" />
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Admin Dashboard
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Monitor Firebase storage capacity, inspect registered &amp; guest accounts, download backups, and delete or restore accounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => void onDeleteDormantAccounts()}
            disabled={dormantSweepRunning}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {dormantSweepRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Clock className="h-3.5 w-3.5 text-amber-500" />
            )}
            <span>Sweep 1yr Dormant</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadAll()}
            disabled={exportingAll}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {exportingAll ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>Download All Data (.json)</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {statusMessage && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            statusMessage.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-300'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-0.5 hover:opacity-75 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {lastDormantSweep && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-4 py-2 text-xs text-slate-600 dark:text-slate-300">
          Last dormant sweep ({formatDateShort(lastDormantSweep.ranAt)}): checked{' '}
          <span className="font-mono font-bold tabular-nums">{lastDormantSweep.checkedCount}</span> accounts, found{' '}
          <span className="font-mono font-bold tabular-nums">{lastDormantSweep.dormantFound}</span> inactive &gt; 1 year, deleted{' '}
          <span className="font-mono font-bold tabular-nums">{lastDormantSweep.deletedCount}</span>.
        </div>
      )}

      {/* Firebase Storage & Capacity Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Database className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Firebase Firestore Storage &amp; Remaining Capacity
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Measured across live documents + index overhead against the 1.00 GiB Spark free tier
              </p>
            </div>
          </div>

          {firebaseUsage && (
            <div className="text-right font-mono text-xs tabular-nums">
              <span className="font-bold text-slate-900 dark:text-white">
                {formatBytes(firebaseUsage.totalBytes)}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {' '}
                / {formatBytes(firebaseUsage.freeTierLimitBytes)} ({usedPercent.toFixed(usedPercent < 0.1 ? 4 : 2)}%)
              </span>
            </div>
          )}
        </div>

        {/* Storage Progress Bar */}
        <div className="space-y-1.5">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{ width: `${barWidth}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>
              Used: <strong className="text-slate-800 dark:text-slate-200">{formatBytes(firebaseUsage?.totalBytes ?? 0)}</strong>
            </span>
            <span>
              Remaining:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">
                {formatBytes(firebaseUsage?.remainingBytes ?? 1024 * 1024 * 1024)}
              </strong>
            </span>
          </div>
        </div>

        {/* >=95% Critical Storage Warning */}
        {usedPercent >= 95 && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
            <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">
                Critical Storage Alert ({usedPercent.toFixed(1)}% Full) — Users Are Being Prompted to Notify Admin
              </p>
              <p className="text-[11px] leading-relaxed opacity-90">
                Firestore usage has reached 95% or more of the 1.00 GiB Spark free tier. Download a full JSON backup, sweep 1-year dormant accounts, or permanently purge old Deleted Archives below to free space.
              </p>
            </div>
          </div>
        )}

        {/* 4 Capacity KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Est. More Accounts</span>
              <Users className="h-3.5 w-3.5 text-sky-500" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {firebaseUsage ? formatCompactEstimate(firebaseUsage.estimates.moreAccountsByStorage) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              ~{formatBytes(firebaseUsage?.averages.bytesPerAccount ?? 2048)}/acct · Slot cap:{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {firebaseUsage?.estimates.moreAccountsByCap ?? 0} left
              </strong>
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Est. More Card Entries</span>
              <HardDrive className="h-3.5 w-3.5 text-emerald-500" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {firebaseUsage ? formatCompactEstimate(firebaseUsage.estimates.moreCardEntries) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              ~{formatBytes(firebaseUsage?.averages.bytesPerCardEntry ?? 480)}/card entry
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Est. More Trade Posts</span>
              <Archive className="h-3.5 w-3.5 text-violet-500" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {firebaseUsage ? formatCompactEstimate(firebaseUsage.estimates.moreTradeListings) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              ~{formatBytes(firebaseUsage?.averages.bytesPerTradeListing ?? 1400)}/listing
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>Total Stored Docs</span>
              <Database className="h-3.5 w-3.5 text-amber-500" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
              {firebaseUsage ? firebaseUsage.totalDocuments.toLocaleString() : '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {registeredUsers.length} users · {guestAccounts.length} guests · {deletedAccounts.length} archived
            </p>
          </div>
        </div>

        {/* Breakdown Strip + Registration Cap Controls */}
        <div className="flex flex-col gap-3 border-t border-slate-200 dark:border-slate-800 pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
            {breakdownItems.map((item) => (
              <div key={item.label} className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className={`h-2 w-2 rounded-full ${item.dot}`} />
                <span className="font-semibold">{item.label}:</span>
                <span className="font-mono tabular-nums">{formatBytes(item.bytes)}</span>
                <span className="text-slate-400 font-mono tabular-nums">({item.docs})</span>
              </div>
            ))}
          </div>

          {accessConfig && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Account Slot Cap ({accessConfig.currentUserCount}/{accessConfig.maxUsers}):
              </span>
              <input
                type="number"
                min={1}
                max={10000}
                value={maxUsersDraft}
                onChange={(e) => setMaxUsersDraft(e.target.value)}
                aria-label="Maximum registered accounts"
                className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => setRegOpenDraft((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  regOpenDraft
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                }`}
              >
                Signups: {regOpenDraft ? 'Open' : 'Closed'}
              </button>
              <button
                type="button"
                disabled={savingCap}
                onClick={() => void handleSaveCap()}
                className="rounded-lg bg-slate-900 dark:bg-white px-2.5 py-1 text-[11px] font-semibold text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {savingCap ? 'Saving...' : 'Save Cap'}
              </button>
            </div>
          )}
        </div>

        {/* Firebase Free-Tier Capacity & 1-Year Dormant Policy Reference */}
        <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3.5 text-[11px] text-slate-700 dark:text-slate-300 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-sky-700 dark:text-sky-300">
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>Firebase Free-Tier Max Account Capacity &amp; Dormant Cleanup Policy</span>
          </div>
          <ul className="grid grid-cols-1 md:grid-cols-3 gap-2 leading-relaxed text-[11px] pt-0.5">
            <li>
              <strong className="text-slate-900 dark:text-white">Recommended Active Cap:</strong>{' '}
              <span className="font-mono font-semibold">200–500</span> accounts (~50–150 daily active) to stay inside Spark daily quotas (50k reads / 20k writes/day).
            </li>
            <li>
              <strong className="text-slate-900 dark:text-white">Storage Ceiling (1 GiB):</strong>{' '}
              <span className="font-mono font-semibold">~5,000–10,000</span> light collector accounts (rule max <span className="font-mono">10,000</span>; popup triggers at <span className="font-mono">≥95%</span>).
            </li>
            <li>
              <strong className="text-slate-900 dark:text-white">1-Year Dormant Auto-Cleanup:</strong>{' '}
              Non-admin accounts inactive for 365+ days can be swept to free slots and storage.
            </li>
          </ul>
        </div>
      </section>

      {/* Create Admin Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <ShieldPlus className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Create Admin Account
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Add a Google email to promote an existing member immediately or pre-authorize a new Admin before their first sign-in.
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {registeredUsers.filter((u) => u.role === 'admin').length} active · {adminInvites.length} pending
          </span>
        </div>

        <form onSubmit={(e) => void handleCreateAdmin(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="email"
            required
            maxLength={120}
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
            placeholder="Google email address (e.g. moderator@gmail.com)"
            aria-label="New admin Google email"
            className="sm:col-span-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
          />
          <input
            type="text"
            maxLength={80}
            value={newAdminName}
            onChange={(e) => setNewAdminName(e.target.value)}
            placeholder="Optional display name / label"
            aria-label="New admin display name"
            className="sm:col-span-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={creatingAdmin || !newAdminEmail.trim()}
            className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            {creatingAdmin ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldPlus className="h-3.5 w-3.5" />
            )}
            <span>{creatingAdmin ? 'Creating...' : 'Create Admin'}</span>
          </button>
        </form>

        {adminInvites.length > 0 && (
          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Pending Pre-Authorized Admins (Activates on First Google Sign-In)
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40">
              {adminInvites.map((invite) => {
                const revoking = busyKey === `invite:${invite.emailKey}`;
                return (
                  <div
                    key={invite.emailKey}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {invite.email}
                        </span>
                        {invite.displayName && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            ({invite.displayName})
                          </span>
                        )}
                        <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          Pending Sign-In
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Invited by {invite.createdByEmail || 'Admin'} · {formatDateShort(invite.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={revoking}
                      onClick={() => void handleRevokeInvite(invite)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{revoking ? 'Revoking...' : 'Revoke'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Account Management Section */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        {/* Tabs + Search Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setSectionTab('registered')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                sectionTab === 'registered'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
              <span>Registered</span>
              <span className="font-mono text-[11px] opacity-75">({registeredUsers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSectionTab('guests')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                sectionTab === 'guests'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <UserRound className="h-3.5 w-3.5 text-amber-500" />
              <span>Guests</span>
              <span className="font-mono text-[11px] opacity-75">({guestAccounts.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSectionTab('deleted')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                sectionTab === 'deleted'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5 text-rose-500" />
              <span>Deleted / Restore</span>
              <span className="font-mono text-[11px] opacity-75">({deletedAccounts.length})</span>
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, or ID..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Loading State */}
        {loading && registeredUsers.length === 0 && guestAccounts.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
            <span>Measuring Firebase storage and loading accounts...</span>
          </div>
        ) : sectionTab === 'registered' ? (
          /* REGISTERED ACCOUNTS TABLE */
          filteredRegistered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No registered accounts match your search.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 pl-5 pr-3">Account</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3 text-right">Holdings</th>
                    <th className="py-2.5 px-3 text-right">Storage</th>
                    <th className="py-2.5 px-3">Last Active</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredRegistered.map((account) => {
                    const isSelf = account.uid === authUser.uid;
                    const isProtected = account.isBootstrapAdmin || isSelf;
                    const roleBusy = busyKey === `role:${account.uid}`;
                    const exportBusy = busyKey === `export:user:${account.uid}`;

                    return (
                      <tr
                        key={account.uid}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40 transition-colors"
                      >
                        <td className="py-3 pl-5 pr-3">
                          <div className="flex items-center gap-2.5 min-w-[200px]">
                            {account.photoUrl ? (
                              <img
                                src={account.photoUrl}
                                alt=""
                                className="h-8 w-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                                {account.displayName.slice(0, 1).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white truncate">
                                {account.displayName}
                                {isSelf && (
                                  <span className="ml-1.5 text-[10px] font-medium text-sky-600 dark:text-sky-400">
                                    (You)
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {account.email}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {account.role === 'admin' ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                              <ShieldCheck className="h-3 w-3" />
                              <span>{account.isBootstrapAdmin ? 'Owner Admin' : 'Admin'}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              Signed In
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <span>{account.portfolioCount ?? 0} cards</span>
                          <span className="mx-1 text-slate-400">·</span>
                          <span>{account.wishlistCount ?? 0} wish</span>
                          <span className="mx-1 text-slate-400">·</span>
                          <span>{account.tradeCount ?? 0} posts</span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {formatBytes(account.estimatedBytes ?? 0)}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDateShort(account.lastActiveAt || account.createdAt)}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {!isProtected && (
                              <button
                                type="button"
                                disabled={roleBusy}
                                onClick={() => void handleToggleAdmin(account)}
                                className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                {roleBusy
                                  ? '...'
                                  : account.role === 'admin'
                                  ? 'Revoke Admin'
                                  : 'Make Admin'}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={exportBusy}
                              onClick={() => void handleDownloadOne('user', account.uid)}
                              title="Download account JSON"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              {exportBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Download className="h-3 w-3" />
                              )}
                              <span>JSON</span>
                            </button>
                            {!isProtected && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteReason('');
                                  setPendingConfirm({ kind: 'delete_user', account });
                                }}
                                title="Delete account (restorable archive)"
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : sectionTab === 'guests' ? (
          /* GUEST ACCOUNTS TABLE */
          filteredGuests.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No guest accounts recorded yet. Guest data appears here when guests save collections or publish trade posts.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 pl-5 pr-3">Guest Profile</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3 text-right">Data</th>
                    <th className="py-2.5 px-3 text-right">Storage</th>
                    <th className="py-2.5 px-3">Last Active</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredGuests.map((guest) => {
                    const exportBusy = busyKey === `export:guest:${guest.guestId}`;
                    return (
                      <tr
                        key={guest.guestId}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40 transition-colors"
                      >
                        <td className="py-3 pl-5 pr-3">
                          <div className="min-w-[200px]">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {guest.displayName}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {guest.guestId}
                            </p>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            {guest.source === 'synced' ? 'Guest Snapshot' : 'Trade Board Guest'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <span>{guest.portfolioCount} cards</span>
                          <span className="mx-1 text-slate-400">·</span>
                          <span>{guest.wishlistCount} wish</span>
                          <span className="mx-1 text-slate-400">·</span>
                          <span>{guest.tradeCount} posts</span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {formatBytes(guest.estimatedBytes)}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDateShort(guest.lastActiveAt || guest.createdAt)}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={exportBusy}
                              onClick={() => void handleDownloadOne('guest', guest.guestId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              {exportBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Download className="h-3 w-3" />
                              )}
                              <span>JSON</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteReason('');
                                setPendingConfirm({ kind: 'delete_guest', guest });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : /* DELETED / RESTORABLE ARCHIVES TABLE */
        filteredDeleted.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No deleted accounts in the restore archive. Deleted registered and guest accounts appear here so you can restore or download them later.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pl-5 pr-3">Archived Account</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3 text-right">Archived Data</th>
                  <th className="py-2.5 px-3">Deleted</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredDeleted.map((archive) => {
                  const exportBusy = busyKey === `export:deleted:${archive.archiveId}`;
                  return (
                    <tr
                      key={archive.archiveId}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40 transition-colors"
                    >
                      <td className="py-3 pl-5 pr-3">
                        <div className="min-w-[200px]">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                            {archive.displayName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {archive.email || archive.originalId}
                          </p>
                          {archive.reason && (
                            <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                              Reason: {archive.reason}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            archive.accountType === 'user'
                              ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {archive.accountType === 'user' ? 'Registered User' : 'Guest'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <span>{archive.portfolioCount} cards</span>
                        <span className="mx-1 text-slate-400">·</span>
                        <span>{archive.wishlistCount} wish</span>
                        <span className="mx-1 text-slate-400">·</span>
                        <span>{archive.tradeCount} posts</span>
                        <span className="mx-1 text-slate-400">·</span>
                        <span>{formatBytes(archive.estimatedBytes)}</span>
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <p>{formatDateShort(archive.deletedAt)}</p>
                        {archive.deletedByEmail && (
                          <p className="text-[10px] text-slate-400 truncate max-w-[140px]">
                            by {archive.deletedByEmail}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={exportBusy}
                            onClick={() => void handleDownloadOne('deleted', archive.archiveId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {exportBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Download className="h-3 w-3" />
                            )}
                            <span>JSON</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingConfirm({ kind: 'restore', archive })}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Restore</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingConfirm({ kind: 'purge', archive })}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Purge</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Inline Confirmation Modal */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
            <div className="flex items-start gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  pendingConfirm.kind === 'restore'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                }`}
              >
                {pendingConfirm.kind === 'restore' ? (
                  <RotateCcw className="h-4.5 w-4.5" />
                ) : (
                  <AlertTriangle className="h-4.5 w-4.5" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {pendingConfirm.kind === 'delete_user' &&
                    `Delete Account "${pendingConfirm.account.displayName}"?`}
                  {pendingConfirm.kind === 'delete_guest' &&
                    `Delete Guest "${pendingConfirm.guest.displayName}"?`}
                  {pendingConfirm.kind === 'restore' &&
                    `Restore "${pendingConfirm.archive.displayName}"?`}
                  {pendingConfirm.kind === 'purge' &&
                    `Permanently Purge "${pendingConfirm.archive.displayName}"?`}
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {pendingConfirm.kind === 'delete_user' &&
                    'Their profile, folders, portfolio, wishlist, and trade posts will be removed from live collections and saved into Deleted / Restore so you can restore or download them later.'}
                  {pendingConfirm.kind === 'delete_guest' &&
                    'This guest snapshot and any guest trade posts will be removed from live collections and saved into Deleted / Restore.'}
                  {pendingConfirm.kind === 'restore' &&
                    'This will restore the archived profile, folders, portfolio, wishlist, and trade listings back to live Firestore collections.'}
                  {pendingConfirm.kind === 'purge' &&
                    'This permanently deletes the archived snapshot from Firebase to reclaim storage. It cannot be undone.'}
                </p>
              </div>
            </div>

            {(pendingConfirm.kind === 'delete_user' || pendingConfirm.kind === 'delete_guest') && (
              <div className="px-5 py-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Reason (optional)
                </label>
                <input
                  type="text"
                  maxLength={180}
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="e.g. Duplicate account, spam, user request"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-5 py-3">
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => setPendingConfirm(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void handleExecuteConfirm()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer ${
                  pendingConfirm.kind === 'restore'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {busyKey !== null && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {pendingConfirm.kind === 'restore'
                    ? 'Restore Account'
                    : pendingConfirm.kind === 'purge'
                    ? 'Purge Permanently'
                    : 'Delete & Archive'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
