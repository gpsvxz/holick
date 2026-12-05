import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  Download,
  Mail,
  Shield,
  X,
} from 'lucide-react';
import { ADMIN_BOOTSTRAP_EMAIL } from '../firebase';
import { formatBytes, SPARK_STORAGE_LIMIT_BYTES } from '../utils/firebaseStorageMetrics';

const ADMIN_CONTACT_EMAIL = ADMIN_BOOTSTRAP_EMAIL;

interface StorageWarningModalProps {
  open: boolean;
  usedPercent: number;
  usedBytes: number;
  isAdmin: boolean;
  onDismiss: () => void;
  onOpenAdminDashboard?: () => void;
  onDownloadBackup: () => void;
}

export function StorageWarningModal({
  open,
  usedPercent,
  usedBytes,
  isAdmin,
  onDismiss,
  onOpenAdminDashboard,
  onDownloadBackup,
}: StorageWarningModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const pctDisplay = Math.min(100, usedPercent).toFixed(usedPercent >= 99.9 ? 2 : 1);
  const usedDisplay = formatBytes(usedBytes);
  const limitDisplay = formatBytes(SPARK_STORAGE_LIMIT_BYTES);

  const alertMessage = `[Holick Alert] Firebase Firestore storage is ${pctDisplay}% full (${usedDisplay} / ${limitDisplay}). Please review the Admin Dashboard to archive/clean up storage or upgrade capacity.`;

  const mailtoHref = `mailto:${ADMIN_CONTACT_EMAIL}?subject=${encodeURIComponent(
    `[Holick] Firebase Storage ${pctDisplay}% Full — Admin Action Needed`
  )}&body=${encodeURIComponent(alertMessage)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(alertMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="storage-warning-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-rose-500/50 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-rose-500/10 border-b border-rose-500/25 px-5 py-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500 text-white shadow-sm">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                <Database className="h-3.5 w-3.5 shrink-0" />
                <span>Critical Storage Warning</span>
              </div>
              <h2
                id="storage-warning-title"
                className="mt-0.5 font-display text-base sm:text-lg font-extrabold text-slate-950 dark:text-white leading-snug"
              >
                Firebase Storage is {pctDisplay}% Full
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss storage warning"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Storage Progress Bar */}
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="font-bold text-rose-700 dark:text-rose-300">
                {usedDisplay} / {limitDisplay}
              </span>
              <span className="font-extrabold text-rose-600 dark:text-rose-400">
                {pctDisplay}% used
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-rose-500 transition-all"
                style={{ width: `${Math.min(100, Math.max(95, usedPercent))}%` }}
              />
            </div>
          </div>

          {isAdmin ? (
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              Holick&apos;s Firebase Firestore free-tier storage has reached{' '}
              <strong className="font-mono text-rose-600 dark:text-rose-400">{pctDisplay}%</strong>.
              Open the Admin Dashboard to download a full backup, purge old deleted archives, or run dormant account cleanup before cloud writes are interrupted.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <p>
                Holick&apos;s cloud database has reached{' '}
                <strong className="font-mono text-rose-600 dark:text-rose-400">{pctDisplay}%</strong>{' '}
                of its free-tier Firebase storage limit. New cloud saves, sign-ins, or community trade posts may fail until space is freed.
              </p>
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-amber-950 dark:text-amber-200 space-y-1">
                <p className="font-bold text-xs">Please notify the Holick Admin</p>
                <p className="text-[11px] leading-relaxed">
                  Let the administrator know at{' '}
                  <span className="font-mono font-semibold">{ADMIN_CONTACT_EMAIL}</span> or copy the alert message below and send it via Discord/email. You should also save a local backup of your collection.
                </p>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col gap-2 pt-1">
            {isAdmin && onOpenAdminDashboard ? (
              <button
                type="button"
                onClick={() => {
                  onDismiss();
                  onOpenAdminDashboard();
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors cursor-pointer"
              >
                <Shield className="h-4 w-4" />
                <span>Open Admin Dashboard Now</span>
              </button>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={mailtoHref}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors"
                >
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span>Notify Admin (Email)</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      <span>Alert Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                      <span>Copy Alert Message</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={onDownloadBackup}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>Download Local Backup</span>
              </button>
              <button
                type="button"
                onClick={onDismiss}
                className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
