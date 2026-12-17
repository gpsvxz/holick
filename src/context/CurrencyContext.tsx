import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  getOrderedVisibleCurrencies,
  type CurrencyCode,
  type CurrencyDisplayPrefs,
} from '../utils/pricing';

const CURRENCY_PREFS_STORAGE_KEY = 'holotell_currency_prefs_v1';
const LEGACY_WISHLIST_CURRENCY_KEY = 'holotell_wishlist_currency_v1';

const DEFAULT_PREFS: CurrencyDisplayPrefs = {
  primary: 'idr',
  visible: {
    idr: true,
    jpy: true,
    usd: true,
  },
};

function isCurrencyCode(val: unknown): val is CurrencyCode {
  return val === 'idr' || val === 'jpy' || val === 'usd';
}

function readInitialPrefs(): CurrencyDisplayPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(CURRENCY_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CurrencyDisplayPrefs> | null;
      if (parsed && parsed.visible) {
        const visible: Record<CurrencyCode, boolean> = {
          idr: Boolean(parsed.visible.idr),
          jpy: Boolean(parsed.visible.jpy),
          usd: Boolean(parsed.visible.usd),
        };
        if (!visible.idr && !visible.jpy && !visible.usd) {
          visible.idr = true;
        }
        let primary: CurrencyCode = isCurrencyCode(parsed.primary) ? parsed.primary : 'idr';
        if (!visible[primary]) {
          primary = visible.idr ? 'idr' : visible.jpy ? 'jpy' : 'usd';
        }
        return { primary, visible };
      }
    }

    const legacy = window.localStorage.getItem(LEGACY_WISHLIST_CURRENCY_KEY);
    if (isCurrencyCode(legacy)) {
      return {
        primary: legacy,
        visible: { idr: true, jpy: true, usd: true },
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_PREFS;
}

interface CurrencyContextValue {
  prefs: CurrencyDisplayPrefs;
  orderedCurrencies: CurrencyCode[];
  setPrimaryCurrency: (code: CurrencyCode) => void;
  toggleCurrencyVisibility: (code: CurrencyCode) => void;
  selectOnlyCurrency: (code: CurrencyCode) => void;
  showAllCurrencies: () => void;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<CurrencyDisplayPrefs>(() => readInitialPrefs());

  useEffect(() => {
    try {
      window.localStorage.setItem(CURRENCY_PREFS_STORAGE_KEY, JSON.stringify(prefs));
      window.localStorage.setItem(LEGACY_WISHLIST_CURRENCY_KEY, prefs.primary);
    } catch {
      // Ignore storage write errors
    }
  }, [prefs]);

  const setPrimaryCurrency = useCallback((code: CurrencyCode) => {
    setPrefs((prev) => ({
      primary: code,
      visible: {
        ...prev.visible,
        [code]: true,
      },
    }));
  }, []);

  const toggleCurrencyVisibility = useCallback((code: CurrencyCode) => {
    setPrefs((prev) => {
      const currentlyOn = prev.visible[code];
      const activeCount = (['idr', 'jpy', 'usd'] as CurrencyCode[]).filter(
        (c) => prev.visible[c]
      ).length;

      // Never allow turning off the last remaining currency
      if (currentlyOn && activeCount <= 1) {
        return prev;
      }

      const nextVisible = {
        ...prev.visible,
        [code]: !currentlyOn,
      };

      let nextPrimary = prev.primary;
      if (!nextVisible[nextPrimary]) {
        const order: CurrencyCode[] = ['idr', 'jpy', 'usd'];
        nextPrimary = order.find((c) => nextVisible[c]) || 'idr';
      }

      return {
        primary: nextPrimary,
        visible: nextVisible,
      };
    });
  }, []);

  const selectOnlyCurrency = useCallback((code: CurrencyCode) => {
    setPrefs({
      primary: code,
      visible: {
        idr: code === 'idr',
        jpy: code === 'jpy',
        usd: code === 'usd',
      },
    });
  }, []);

  const showAllCurrencies = useCallback(() => {
    setPrefs((prev) => ({
      primary: prev.primary,
      visible: {
        idr: true,
        jpy: true,
        usd: true,
      },
    }));
  }, []);

  const orderedCurrencies = useMemo(() => getOrderedVisibleCurrencies(prefs), [prefs]);

  const value = useMemo<CurrencyContextValue>(
    () => ({
      prefs,
      orderedCurrencies,
      setPrimaryCurrency,
      toggleCurrencyVisibility,
      selectOnlyCurrency,
      showAllCurrencies,
    }),
    [
      prefs,
      orderedCurrencies,
      setPrimaryCurrency,
      toggleCurrencyVisibility,
      selectOnlyCurrency,
      showAllCurrencies,
    ]
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return ctx;
}
