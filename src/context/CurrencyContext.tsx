import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  getOrderedVisibleCurrencies,
  type CurrencyCode,
  type CurrencyDisplayPrefs,
} from '../utils/pricing';

const CURRENCY_PREFS_STORAGE_KEY = 'holotell_currency_prefs_v1';
const LEGACY_WISHLIST_CURRENCY_KEY = 'holotell_wishlist_currency_v1';
const ACTION_EDITION_STORAGE_KEY = 'holotell_action_edition_v1';

export type ActionEditionMode = 'mix' | 'JP' | 'EN';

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

const MODE_CURRENCY_OVERRIDE_KEY = 'holotell_mode_currency_override_v1';

interface CurrencyContextValue {
  prefs: CurrencyDisplayPrefs;
  savedPrefs: CurrencyDisplayPrefs;
  orderedCurrencies: CurrencyCode[];
  setPrimaryCurrency: (code: CurrencyCode) => void;
  toggleCurrencyVisibility: (code: CurrencyCode) => void;
  selectOnlyCurrency: (code: CurrencyCode) => void;
  showAllCurrencies: () => void;
  actionEdition: ActionEditionMode;
  setActionEdition: (mode: ActionEditionMode) => void;
}

const JP_DEFAULT_PREFS: CurrencyDisplayPrefs = {
  primary: 'jpy',
  visible: { idr: true, jpy: true, usd: false },
};

const EN_DEFAULT_PREFS: CurrencyDisplayPrefs = {
  primary: 'usd',
  visible: { idr: true, jpy: false, usd: true },
};

function readModeOverride(): CurrencyDisplayPrefs | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MODE_CURRENCY_OVERRIDE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CurrencyDisplayPrefs> | null;
    if (!parsed || !parsed.visible) return null;
    const visible: Record<CurrencyCode, boolean> = {
      idr: Boolean(parsed.visible.idr),
      jpy: Boolean(parsed.visible.jpy),
      usd: Boolean(parsed.visible.usd),
    };
    if (!visible.idr && !visible.jpy && !visible.usd) return null;
    let primary: CurrencyCode = isCurrencyCode(parsed.primary) ? parsed.primary : 'idr';
    if (!visible[primary]) {
      primary = visible.idr ? 'idr' : visible.jpy ? 'jpy' : 'usd';
    }
    return { primary, visible };
  } catch {
    return null;
  }
}

function applyToggleVisibility(prev: CurrencyDisplayPrefs, code: CurrencyCode): CurrencyDisplayPrefs {
  const currentlyOn = prev.visible[code];
  const activeCount = (['idr', 'jpy', 'usd'] as CurrencyCode[]).filter(
    (c) => prev.visible[c]
  ).length;
  if (currentlyOn && activeCount <= 1) return prev;
  const nextVisible = { ...prev.visible, [code]: !currentlyOn };
  let nextPrimary = prev.primary;
  if (!nextVisible[nextPrimary]) {
    const order: CurrencyCode[] = ['idr', 'jpy', 'usd'];
    nextPrimary = order.find((c) => nextVisible[c]) || 'idr';
  }
  return { primary: nextPrimary, visible: nextVisible };
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [savedPrefs, setSavedPrefs] = useState<CurrencyDisplayPrefs>(() => readInitialPrefs());
  const [actionEdition, setActionEditionState] = useState<ActionEditionMode>(() => {
    if (typeof window === 'undefined') return 'mix';
    const saved = window.localStorage.getItem(ACTION_EDITION_STORAGE_KEY);
    if (saved === 'JP' || saved === 'EN' || saved === 'mix') return saved;
    return 'mix';
  });
  const [modeOverride, setModeOverride] = useState<CurrencyDisplayPrefs | null>(() =>
    readModeOverride()
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(CURRENCY_PREFS_STORAGE_KEY, JSON.stringify(savedPrefs));
      window.localStorage.setItem(LEGACY_WISHLIST_CURRENCY_KEY, savedPrefs.primary);
    } catch {
      // Ignore storage write errors
    }
  }, [savedPrefs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTION_EDITION_STORAGE_KEY, actionEdition);
    } catch {
      // Ignore storage write errors
    }
  }, [actionEdition]);

  useEffect(() => {
    try {
      if (modeOverride && actionEdition !== 'mix') {
        window.localStorage.setItem(MODE_CURRENCY_OVERRIDE_KEY, JSON.stringify(modeOverride));
      } else {
        window.localStorage.removeItem(MODE_CURRENCY_OVERRIDE_KEY);
      }
    } catch {
      // Ignore storage write errors
    }
  }, [modeOverride, actionEdition]);

  const updateActivePrefs = useCallback(
    (updater: (prev: CurrencyDisplayPrefs) => CurrencyDisplayPrefs) => {
      if (actionEdition === 'mix') {
        setSavedPrefs(updater);
      } else {
        const fallback = actionEdition === 'JP' ? JP_DEFAULT_PREFS : EN_DEFAULT_PREFS;
        setModeOverride((prev) => updater(prev ?? fallback));
      }
    },
    [actionEdition]
  );

  const setPrimaryCurrency = useCallback(
    (code: CurrencyCode) => {
      updateActivePrefs((prev) => ({
        primary: code,
        visible: { ...prev.visible, [code]: true },
      }));
    },
    [updateActivePrefs]
  );

  const toggleCurrencyVisibility = useCallback(
    (code: CurrencyCode) => {
      updateActivePrefs((prev) => applyToggleVisibility(prev, code));
    },
    [updateActivePrefs]
  );

  const selectOnlyCurrency = useCallback(
    (code: CurrencyCode) => {
      updateActivePrefs(() => ({
        primary: code,
        visible: {
          idr: code === 'idr',
          jpy: code === 'jpy',
          usd: code === 'usd',
        },
      }));
    },
    [updateActivePrefs]
  );

  const showAllCurrencies = useCallback(() => {
    updateActivePrefs((prev) => ({
      primary: prev.primary,
      visible: { idr: true, jpy: true, usd: true },
    }));
  }, [updateActivePrefs]);

  const setActionEdition = useCallback((mode: ActionEditionMode) => {
    setActionEditionState(mode);
    setModeOverride(null);
  }, []);

  const prefs =
    actionEdition === 'JP'
      ? (modeOverride ?? JP_DEFAULT_PREFS)
      : actionEdition === 'EN'
        ? (modeOverride ?? EN_DEFAULT_PREFS)
        : savedPrefs;

  const orderedCurrencies = useMemo(() => getOrderedVisibleCurrencies(prefs), [prefs]);

  const value = useMemo<CurrencyContextValue>(
    () => ({
      prefs,
      savedPrefs,
      orderedCurrencies,
      setPrimaryCurrency,
      toggleCurrencyVisibility,
      selectOnlyCurrency,
      showAllCurrencies,
      actionEdition,
      setActionEdition,
    }),
    [
      prefs,
      savedPrefs,
      orderedCurrencies,
      setPrimaryCurrency,
      toggleCurrencyVisibility,
      selectOnlyCurrency,
      showAllCurrencies,
      actionEdition,
      setActionEdition,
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
