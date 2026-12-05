import { CloudUpload, FolderKanban, Heart, Layers, Loader2, UserRound, X } from 'lucide-react';
import type { AuthUserInfo } from '../types';

interface LoginLocalDataModalProps {
  open: boolean;
  authUser: AuthUserInfo | null;
  portfolioCount: number;
  wishlistCount: number;
  customFolderCount: number;
  localTradeCount: number;
  importing: boolean;
  onUploadLocalData: () => Promise<void> | void;
  onKeepAsGuest: () => void;
}

export function LoginLocalDataModal({
  open,
  authUser,
  portfolioCount,
  wishlistCount,
  customFolderCount,
  localTradeCount,
  importing,
  onUploadLocalData,
  onKeepAsGuest,
}: LoginLocalDataModalProps) {
  if (!open || !authUser) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-local-data-title"
    >
      <div className="relative w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <CloudUpload className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="login-local-data-title"
                className="text-base font-bold text-slate-900 dark:text-white leading-tight"
              >
                Local Browser Data Found
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                Signed in as <span className="font-semibold text-slate-800 dark:text-slate-200">{authUser.displayName}</span>
              </p>
            </div>
          </div>
          {!importing && (
            <button
              type="button"
              onClick={onKeepAsGuest}
              aria-label="Keep separate as guest"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            This browser already has saved collection data from before you signed in. Do you want to upload it into your cloud account, or keep it separate as another user&apos;s <span className="font-semibold text-slate-900 dark:text-white">Guest</span> data?
          </p>

          {/* Summary counts */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Layers className="h-3.5 w-3.5 text-emerald-500" />
                <span>Portfolio</span>
              </div>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                {portfolioCount.toLocaleString()}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Heart className="h-3.5 w-3.5 text-rose-500" />
                <span>Wishlist</span>
              </div>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                {wishlistCount.toLocaleString()}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <FolderKanban className="h-3.5 w-3.5 text-sky-500" />
                <span>Folders</span>
              </div>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                {customFolderCount.toLocaleString()}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <UserRound className="h-3.5 w-3.5 text-amber-500" />
                <span>Local Posts</span>
              </div>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                {localTradeCount.toLocaleString()}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Upload to My Account:</strong> merges these cards, wishlists, and folders into your signed-in cloud account and clears the migrated browser copy.
            </p>
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Keep Separate as Guest:</strong> leaves your signed-in account untouched and keeps the local browser data separate under a Guest profile.
            </p>
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-5 py-3.5">
          <button
            type="button"
            disabled={importing}
            onClick={onKeepAsGuest}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <UserRound className="h-4 w-4" />
            <span>Keep Separate as Guest</span>
          </button>

          <button
            type="button"
            disabled={importing}
            onClick={onUploadLocalData}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {importing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Uploading...</span>
              </>
            ) : (
              <>
                <CloudUpload className="h-4 w-4" />
                <span>Upload to My Account</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
