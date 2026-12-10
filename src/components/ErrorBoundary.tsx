import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID } from '../firebase';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    isQuotaError: false,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'An unexpected error occurred.';
    let parsedMessage = raw;
    try {
      const json = JSON.parse(raw);
      if (json && typeof json.error === 'string') {
        parsedMessage = json.error;
      }
    } catch {
      // Not a JSON-wrapped Firestore error
    }
    const isQuotaError =
      parsedMessage.includes('Quota exceeded') ||
      parsedMessage.includes('Free daily');
    return {
      hasError: true,
      message: parsedMessage,
      isQuotaError,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Holick ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] p-6 text-slate-900 dark:text-slate-100">
          <div className="w-full max-w-lg rounded-xl border border-rose-500/30 bg-white dark:bg-[#111827] p-6 space-y-4">
            <h1 className="font-display text-lg font-bold text-slate-950 dark:text-white">
              {this.state.isQuotaError
                ? 'Daily Free-Tier Database Quota Reached'
                : 'Something went wrong'}
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
              {this.state.isQuotaError
                ? 'The Firestore free-tier daily quota has been reached. Quotas reset daily at midnight Pacific Time.'
                : this.state.message}
            </p>
            {this.state.isQuotaError && (
              <a
                href={upgradeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
              >
                View Database Usage in Firebase Console
              </a>
            )}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  window.location.href = window.location.origin + window.location.pathname;
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reload Holick</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
