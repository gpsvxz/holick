import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock, LogIn, ShieldAlert, X } from 'lucide-react';
import { mountGoogleSignInButton } from '../utils/googleAuth';

interface SignInNoticeModalProps {
  open: boolean;
  signingIn: boolean;
  onClose: () => void;
  onConfirmSignIn: () => void;
}

export function SignInNoticeModal({
  open,
  signingIn,
  onClose,
  onConfirmSignIn,
}: SignInNoticeModalProps) {
  const [acknowledged, setAcknowledged] = useState(false);
  const gBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setAcknowledged(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !acknowledged || !gBtnRef.current) return;
    const cleanup = mountGoogleSignInButton(
      gBtnRef.current,
      () => {
        onClose();
      },
      (err) => {
        console.warn('In-app Google Sign-In error:', err);
      }
    );
    return cleanup;
  }, [open, acknowledged, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signin-notice-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="signin-notice-title"
                className="font-display text-base font-bold text-slate-950 dark:text-white"
              >
                Before Creating or Signing In
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Please read these important platform notices
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notice"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 px-5 py-4 text-xs text-slate-700 dark:text-slate-300">
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-rose-800 dark:text-rose-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>Platform Not Responsible for Transactions</span>
            </div>
            <p className="leading-relaxed text-rose-900/90 dark:text-rose-200/90">
              Holick is a price tracker and community listing board only. This website is{' '}
              <strong>not responsible</strong> for any trades, payments, shipping, COD meetups,
              scams, or disputes occurring on or off this platform. Always verify buyers/sellers
              independently before transacting.
            </p>
          </div>

          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-200">
              <Clock className="h-4 w-4 shrink-0" />
              <span>1-Year Dormant Account Deletion</span>
            </div>
            <p className="leading-relaxed text-amber-900/90 dark:text-amber-200/90">
              Accounts left inactive for <strong>1 year (365 days)</strong> are permanently deleted
              from the database—along with saved folders, portfolio, wishlist, and trade posts—to
              free up collector slots. Export a local JSON backup anytime if you want a permanent
              offline copy.
            </p>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-sky-600"
            />
            <span className="leading-relaxed text-slate-800 dark:text-slate-200 font-medium">
              I understand that Holick is not responsible for any transactions and that dormant
              accounts inactive for 1 year will be deleted.
            </span>
          </label>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-center"
          >
            Cancel
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {acknowledged && <div ref={gBtnRef} className="flex justify-center" />}
            <button
              type="button"
              disabled={!acknowledged || signingIn}
              onClick={onConfirmSignIn}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{signingIn ? 'Signing in...' : 'Sign In with Google'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
