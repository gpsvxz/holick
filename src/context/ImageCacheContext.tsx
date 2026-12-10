import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  cacheCardImage,
  clearOfflineImageCacheStorage,
  downloadCardImageFile,
  fetchBundledImageManifest,
  getBundledCardRelativePath,
  inspectOfflineImageCache,
  isAllowedCardImageUrl,
  isApkBundledBuild,
} from '../utils/offlineImages';
import {
  detectConnectionInfo,
  getNavigatorConnection,
  readImagePrefsCookie,
  shouldPromptForImagePrefs,
  writeImagePrefsCookie,
  type ConnectionInfo,
  type ImageLoadMode,
  type ImageQualityMode,
} from '../utils/networkPrefs';

const MANUAL_IMAGE_LOAD_KEY = 'holotell_manual_image_load_v1';

export interface BulkDownloadProgress {
  active: boolean;
  label: string;
  completed: number;
  total: number;
  failed: number;
  quality: ImageQualityMode;
}

interface ImageCacheContextValue {
  /** Detected browser network status (metered / unmetered / unknown) */
  connectionInfo: ConnectionInfo;
  /** Active image loading mode: download-all, stream, or none */
  imageLoadMode: ImageLoadMode;
  /** Active image quality: full scale (HD) or compressed */
  imageQuality: ImageQualityMode;
  /** Quick switch between built-in compressed and HD resolution */
  setImageQualityMode: (quality: ImageQualityMode) => void;
  /** Whether a saved preference cookie exists */
  hasSavedCookie: boolean;
  /** True while metered or first-visit cookie-less gate is active — pauses ALL image loading until chosen */
  isImageGateActive: boolean;
  /** Controls visibility of the NetworkImageModal */
  networkModalOpen: boolean;
  openNetworkModal: () => void;
  closeNetworkModal: () => void;
  applyImagePreferences: (mode: ImageLoadMode, quality: ImageQualityMode) => void;
  /** When true, card grids show a placeholder + "Load Image" button to load individual images on demand */
  manualImageLoad: boolean;
  setManualImageLoad: (enabled: boolean) => void;
  /** APK built-in compressed asset bundle state (survives Clear Storage & Clear Cache) */
  hasBundledImages: boolean;
  bundledCount: number;
  bundledTotalBytes: number;
  bundledGeneratedAt: string | null;
  isUrlBundled: (url: string | null | undefined) => boolean;
  /** Set of canonical image URLs stored in offline CacheStorage for active quality */
  cachedUrls: Set<string>;
  cachedCount: number;
  cachedBytes: number;
  /** Cached full-resolution (HD) stats regardless of active mode */
  hdCachedCount: number;
  hdCachedBytes: number;
  /** Set of URLs manually loaded in this session (for manual / none mode) */
  sessionLoadedUrls: Set<string>;
  markSessionLoaded: (url: string) => void;
  /** Save a single image URL to offline CacheStorage */
  saveImageOffline: (url: string, overrideQuality?: ImageQualityMode) => Promise<boolean>;
  /** Download a single image file to device storage (and also cache it offline) */
  downloadImageToDevice: (url: string, filenameBase: string) => Promise<boolean>;
  /** Bulk download an array of image URLs into offline CacheStorage */
  bulkDownloadForOffline: (
    urls: string[],
    label?: string,
    overrideQuality?: ImageQualityMode
  ) => Promise<{ saved: number; failed: number }>;
  /** Downloads only URLs not already bundled (when compressed) or cached in CacheStorage */
  syncMissingCardImages: (
    urls: string[],
    label?: string,
    overrideQuality?: ImageQualityMode
  ) => Promise<{ saved: number; failed: number; alreadyHad: number }>;
  cancelBulkDownload: () => void;
  bulkProgress: BulkDownloadProgress;
  clearOfflineCache: () => Promise<void>;
  refreshCacheStats: (overrideQuality?: ImageQualityMode) => Promise<void>;
}

const ImageCacheContext = createContext<ImageCacheContextValue | null>(null);

export function ImageCacheProvider({ children }: { children: ReactNode }) {
  const apkBuiltWithImages = isApkBundledBuild();
  const initialConn = detectConnectionInfo();
  const initialCookie = readImagePrefsCookie();
  const initialGate =
    apkBuiltWithImages && initialCookie === null
      ? false
      : shouldPromptForImagePrefs(initialConn, initialCookie);

  const [connectionInfo, setConnectionInfo] = useState<ConnectionInfo>(initialConn);
  const [hasSavedCookie, setHasSavedCookie] = useState<boolean>(initialCookie !== null);
  const [imageLoadMode, setImageLoadMode] = useState<ImageLoadMode>(() => {
    if (initialCookie) return initialCookie.mode;
    return 'stream';
  });
  const [imageQuality, setImageQuality] = useState<ImageQualityMode>(() => {
    if (initialCookie) return initialCookie.quality;
    if (apkBuiltWithImages) return 'compressed';
    return initialConn.status === 'unmetered' ? 'full' : 'compressed';
  });
  const [isImageGateActive, setIsImageGateActive] = useState<boolean>(initialGate);
  const [networkModalOpen, setNetworkModalOpen] = useState<boolean>(initialGate);

  const [bundledPaths, setBundledPaths] = useState<Set<string>>(() => new Set());
  const [bundledTotalBytes, setBundledTotalBytes] = useState<number>(0);
  const [bundledGeneratedAt, setBundledGeneratedAt] = useState<string | null>(null);
  const bundledPathsRef = useRef<Set<string>>(bundledPaths);

  const [manualImageLoad, setManualImageLoadState] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(MANUAL_IMAGE_LOAD_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [cachedUrls, setCachedUrls] = useState<Set<string>>(() => new Set());
  const [cachedBytes, setCachedBytes] = useState<number>(0);
  const [hdCachedCount, setHdCachedCount] = useState<number>(0);
  const [hdCachedBytes, setHdCachedBytes] = useState<number>(0);
  const [sessionLoadedUrls, setSessionLoadedUrls] = useState<Set<string>>(() => new Set());
  const [bulkProgress, setBulkProgress] = useState<BulkDownloadProgress>({
    active: false,
    label: '',
    completed: 0,
    total: 0,
    failed: 0,
    quality: imageQuality,
  });

  const abortRef = useRef<AbortController | null>(null);

  // Detect APK-bundled compressed card images manifest on startup
  useEffect(() => {
    let cancelled = false;
    fetchBundledImageManifest().then((manifest) => {
      if (cancelled || !manifest) return;
      const set = new Set(manifest.paths);
      bundledPathsRef.current = set;
      setBundledPaths(set);
      setBundledTotalBytes(manifest.totalBytes);
      setBundledGeneratedAt(manifest.generatedAt || null);

      // If running with built-in APK assets and user hasn't picked custom settings yet
      // (for example right after Android Clear Storage / Clear Cache), default seamlessly to
      // built-in compressed images with zero blocking modal.
      if (!readImagePrefsCookie()) {
        setImageQuality('compressed');
        setImageLoadMode('stream');
        setIsImageGateActive(false);
        setNetworkModalOpen(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Listen for runtime connection changes (e.g., user walks off Wi-Fi onto cellular mobile data)
  useEffect(() => {
    const conn = getNavigatorConnection();
    if (!conn || typeof conn.addEventListener !== 'function') return;

    const handleChange = () => {
      const nextConn = detectConnectionInfo();
      setConnectionInfo(nextConn);
      const saved = readImagePrefsCookie();
      const hasBundled = apkBuiltWithImages || bundledPathsRef.current.size > 0;
      if (hasBundled && (!saved || saved.quality === 'compressed')) {
        // Built-in compressed assets live inside the APK binary and spend zero mobile data
        return;
      }
      if (nextConn.status === 'metered' && (!saved || !saved.meteredConfirmed)) {
        abortRef.current?.abort();
        setIsImageGateActive(true);
        setNetworkModalOpen(true);
      }
    };

    conn.addEventListener('change', handleChange);
    return () => {
      conn.removeEventListener?.('change', handleChange);
    };
  }, [apkBuiltWithImages]);

  const refreshCacheStats = useCallback(
    async (overrideQuality?: ImageQualityMode) => {
      const targetQuality = overrideQuality ?? imageQuality;
      const [activeInfo, hdInfo] = await Promise.all([
        inspectOfflineImageCache(targetQuality),
        targetQuality === 'full' ? Promise.resolve(null) : inspectOfflineImageCache('full'),
      ]);
      setCachedUrls(activeInfo.urls);
      setCachedBytes(activeInfo.totalBytes);
      const effectiveHd = hdInfo ?? activeInfo;
      setHdCachedCount(effectiveHd.urls.size);
      setHdCachedBytes(effectiveHd.totalBytes);
    },
    [imageQuality]
  );

  useEffect(() => {
    refreshCacheStats(imageQuality);
  }, [imageQuality, refreshCacheStats]);

  const openNetworkModal = useCallback(() => {
    setConnectionInfo(detectConnectionInfo());
    setNetworkModalOpen(true);
  }, []);

  const closeNetworkModal = useCallback(() => {
    if (isImageGateActive) return;
    setNetworkModalOpen(false);
  }, [isImageGateActive]);

  const applyImagePreferences = useCallback(
    (mode: ImageLoadMode, quality: ImageQualityMode) => {
      const latestConn = detectConnectionInfo();
      const existingCookie = readImagePrefsCookie();
      const meteredConfirmed =
        latestConn.status === 'metered' || Boolean(existingCookie?.meteredConfirmed);

      writeImagePrefsCookie({
        mode,
        quality,
        meteredConfirmed,
      });

      setConnectionInfo(latestConn);
      setImageLoadMode(mode);
      setImageQuality(quality);
      setHasSavedCookie(true);
      setIsImageGateActive(false);
      setNetworkModalOpen(false);

      if (mode === 'none') {
        abortRef.current?.abort();
        abortRef.current = null;
        setBulkProgress((prev) => ({ ...prev, active: false }));
      }
    },
    []
  );

  const setImageQualityMode = useCallback(
    (quality: ImageQualityMode) => {
      const nextMode: ImageLoadMode = imageLoadMode === 'none' ? 'stream' : imageLoadMode;
      applyImagePreferences(nextMode, quality);
    },
    [applyImagePreferences, imageLoadMode]
  );

  const setManualImageLoad = useCallback((enabled: boolean) => {
    setManualImageLoadState(enabled);
    try {
      window.localStorage.setItem(MANUAL_IMAGE_LOAD_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const isUrlBundled = useCallback(
    (url: string | null | undefined): boolean => {
      if (!url || bundledPaths.size === 0) return false;
      const rel = getBundledCardRelativePath(url);
      return rel !== null && bundledPaths.has(rel);
    },
    [bundledPaths]
  );

  const markSessionLoaded = useCallback((url: string) => {
    setSessionLoadedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  const saveImageOffline = useCallback(
    async (url: string, overrideQuality?: ImageQualityMode): Promise<boolean> => {
      if (!isAllowedCardImageUrl(url)) return false;
      const q = overrideQuality ?? imageQuality;
      const ok = await cacheCardImage(url, q);
      if (ok) {
        markSessionLoaded(url);
        await refreshCacheStats(q);
      }
      return ok;
    },
    [imageQuality, markSessionLoaded, refreshCacheStats]
  );

  const downloadImageToDevice = useCallback(
    async (url: string, filenameBase: string): Promise<boolean> => {
      const ok = await downloadCardImageFile(url, filenameBase, imageQuality);
      if (ok) {
        markSessionLoaded(url);
        await refreshCacheStats(imageQuality);
      }
      return ok;
    },
    [imageQuality, markSessionLoaded, refreshCacheStats]
  );

  const cancelBulkDownload = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBulkProgress((prev) => ({ ...prev, active: false }));
  }, []);

  const runBulkCacheLoop = useCallback(
    async (
      unique: string[],
      label: string,
      targetQuality: ImageQualityMode
    ): Promise<{ saved: number; failed: number }> => {
      if (unique.length === 0) {
        return { saved: 0, failed: 0 };
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setBulkProgress({
        active: true,
        label,
        completed: 0,
        total: unique.length,
        failed: 0,
        quality: targetQuality,
      });

      let completed = 0;
      let saved = 0;
      let failed = 0;
      const CONCURRENCY = targetQuality === 'compressed' ? 6 : 4;
      let cursor = 0;

      const worker = async () => {
        while (cursor < unique.length && !controller.signal.aborted) {
          const idx = cursor++;
          const url = unique[idx];
          const ok = await cacheCardImage(url, targetQuality, controller.signal);
          if (controller.signal.aborted) break;
          completed += 1;
          if (ok) {
            saved += 1;
          } else {
            failed += 1;
          }
          if (completed === unique.length || completed % 3 === 0) {
            setBulkProgress({
              active: true,
              label,
              completed,
              total: unique.length,
              failed,
              quality: targetQuality,
            });
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, unique.length) }, () => worker())
      );

      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setBulkProgress((prev) => ({ ...prev, active: false }));
      await refreshCacheStats(targetQuality);
      return { saved, failed };
    },
    [refreshCacheStats]
  );

  const bulkDownloadForOffline = useCallback(
    async (
      rawUrls: string[],
      label = 'Card Images',
      overrideQuality?: ImageQualityMode
    ): Promise<{ saved: number; failed: number }> => {
      const targetQuality = overrideQuality ?? imageQuality;
      const filtered = Array.from(new Set(rawUrls.filter(isAllowedCardImageUrl)));
      const unique =
        targetQuality === 'compressed' && bundledPathsRef.current.size > 0
          ? filtered.filter((u) => {
              const rel = getBundledCardRelativePath(u);
              return !(rel && bundledPathsRef.current.has(rel));
            })
          : filtered;
      return runBulkCacheLoop(unique, label, targetQuality);
    },
    [imageQuality, runBulkCacheLoop]
  );

  const syncMissingCardImages = useCallback(
    async (
      rawUrls: string[],
      label = 'New Card Images',
      overrideQuality?: ImageQualityMode
    ): Promise<{ saved: number; failed: number; alreadyHad: number }> => {
      const targetQuality = overrideQuality ?? imageQuality;
      const unique = Array.from(new Set(rawUrls.filter(isAllowedCardImageUrl)));
      if (unique.length === 0) {
        return { saved: 0, failed: 0, alreadyHad: 0 };
      }

      const existing = await inspectOfflineImageCache(targetQuality);
      const missing = unique.filter((url) => {
        if (existing.urls.has(url)) return false;
        if (targetQuality === 'compressed') {
          const rel = getBundledCardRelativePath(url);
          if (rel && bundledPathsRef.current.has(rel)) return false;
        }
        return true;
      });

      const alreadyHad = unique.length - missing.length;
      if (missing.length === 0) {
        return { saved: 0, failed: 0, alreadyHad };
      }

      const res = await runBulkCacheLoop(missing, label, targetQuality);
      return { ...res, alreadyHad };
    },
    [imageQuality, runBulkCacheLoop]
  );

  const clearOfflineCache = useCallback(async () => {
    abortRef.current?.abort();
    abortRef.current = null;
    await clearOfflineImageCacheStorage();
    setCachedUrls(new Set());
    setCachedBytes(0);
    setHdCachedCount(0);
    setHdCachedBytes(0);
  }, []);

  const hasBundledImages = useMemo(
    () => apkBuiltWithImages || bundledPaths.size > 0,
    [apkBuiltWithImages, bundledPaths.size]
  );

  return (
    <ImageCacheContext.Provider
      value={{
        connectionInfo,
        imageLoadMode,
        imageQuality,
        setImageQualityMode,
        hasSavedCookie,
        isImageGateActive,
        networkModalOpen,
        openNetworkModal,
        closeNetworkModal,
        applyImagePreferences,
        manualImageLoad,
        setManualImageLoad,
        hasBundledImages,
        bundledCount: bundledPaths.size,
        bundledTotalBytes,
        bundledGeneratedAt,
        isUrlBundled,
        cachedUrls,
        cachedCount: cachedUrls.size,
        cachedBytes,
        hdCachedCount,
        hdCachedBytes,
        sessionLoadedUrls,
        markSessionLoaded,
        saveImageOffline,
        downloadImageToDevice,
        bulkDownloadForOffline,
        syncMissingCardImages,
        cancelBulkDownload,
        bulkProgress,
        clearOfflineCache,
        refreshCacheStats,
      }}
    >
      {children}
    </ImageCacheContext.Provider>
  );
}

export function useImageCache() {
  const ctx = useContext(ImageCacheContext);
  if (!ctx) {
    throw new Error('useImageCache must be used inside ImageCacheProvider');
  }
  return ctx;
}
