import { useEffect, useMemo, useState } from 'react';
import { ImageDown, ImageOff, RefreshCw } from 'lucide-react';
import { useImageCache } from '../context/ImageCacheContext';
import type { CardVariant } from '../types';
import { isStaticHost } from '../utils/marketFallback';
import {
  getBundledCardAssetUrl,
  getCachedCardImageObjectUrl,
  getProxyImageUrl,
} from '../utils/offlineImages';
import { getCardFoilTier } from '../utils/foil';
import { RarityBadge } from './CardBadges';

interface CardImageProps {
  variant: CardVariant;
  preferredLang: 'jp' | 'en';
  className?: string;
  compact?: boolean;
  /** Force immediate load even if manual image load mode is enabled (ignored when image mode is 'none' or gate is active) */
  forceLoad?: boolean;
  /** Render metallic/holographic foil sheen overlay for foil rarities (defaults to true) */
  showFoil?: boolean;
}

interface ImageAttempt {
  canonicalUrl: string;
  srcUrl: string;
  isFallbackVariant: boolean;
  isBundledLocal?: boolean;
}

export function CardImage({
  variant,
  preferredLang,
  className = '',
  compact = false,
  forceLoad = false,
  showFoil = true,
}: CardImageProps) {
  const foilTier = showFoil ? getCardFoilTier(variant) : 'none';
  const foilOverlayClass =
    foilTier === 'none'
      ? ''
      : `foil-layer foil-${foilTier}${compact ? ' foil-compact' : ''}`;
  const {
    imageLoadMode,
    imageQuality,
    isImageGateActive,
    manualImageLoad,
    isUrlBundled,
    cachedUrls,
    sessionLoadedUrls,
    markSessionLoaded,
    saveImageOffline,
  } = useImageCache();

  const preferredVariantUrl = preferredLang === 'en' ? variant.imgEn : variant.imgJp;
  const alternateVariantUrl = preferredLang === 'en' ? variant.imgJp : variant.imgEn;
  const requestedLangLabel = preferredLang === 'en' ? 'EN' : 'JP';
  const alternateLangLabel = preferredLang === 'en' ? 'JP' : 'EN';

  // Ordered fallback chain respecting chosen quality & APK bundled assets:
  // - Compressed mode: prefer APK-bundled compressed asset first (works offline, survives Clear Storage),
  //   then server compressed proxy (if backend exists), then remote CDN for newly released cards.
  // - Full (HD) mode: try remote/proxy HD first (CacheStorage blob checked separately above),
  //   then fallback to APK-bundled compressed asset if offline or remote fails.
  const attempts = useMemo<ImageAttempt[]>(() => {
    const isProxiedAsset = (url: string) =>
      url.startsWith('https://qrimpuff.github.io/hocg-fan-sim-assets/img/') ||
      url.startsWith('https://qrimpuff.github.io/hocg-fan-sim-assets/img_en/');

    const staticMode = isStaticHost() && !import.meta.env.VITE_API_BASE_URL;
    const list: ImageAttempt[] = [];
    const pushForUrl = (url: string, isFallbackVariant: boolean) => {
      const bundledLocal = isUrlBundled(url) ? getBundledCardAssetUrl(url) : null;

      if (imageQuality === 'compressed') {
        if (bundledLocal) {
          list.push({
            canonicalUrl: url,
            srcUrl: bundledLocal,
            isFallbackVariant,
            isBundledLocal: true,
          });
        }
        if (staticMode) {
          list.push({
            canonicalUrl: url,
            srcUrl: url,
            isFallbackVariant,
          });
          return;
        }
        if (isProxiedAsset(url)) {
          list.push({
            canonicalUrl: url,
            srcUrl: getProxyImageUrl(url, 'compressed', compact),
            isFallbackVariant,
          });
          list.push({
            canonicalUrl: url,
            srcUrl: getProxyImageUrl(url, 'full'),
            isFallbackVariant,
          });
        }
        list.push({
          canonicalUrl: url,
          srcUrl: url,
          isFallbackVariant,
        });
      } else {
        if (staticMode) {
          list.push({
            canonicalUrl: url,
            srcUrl: url,
            isFallbackVariant,
          });
        } else {
          list.push({
            canonicalUrl: url,
            srcUrl: url,
            isFallbackVariant,
          });
          if (isProxiedAsset(url)) {
            list.push({
              canonicalUrl: url,
              srcUrl: getProxyImageUrl(url, 'full'),
              isFallbackVariant,
            });
          }
        }
        if (bundledLocal) {
          list.push({
            canonicalUrl: url,
            srcUrl: bundledLocal,
            isFallbackVariant,
            isBundledLocal: true,
          });
        }
      }
    };

    if (preferredVariantUrl) pushForUrl(preferredVariantUrl, false);
    if (alternateVariantUrl) pushForUrl(alternateVariantUrl, true);
    return list;
  }, [preferredVariantUrl, alternateVariantUrl, imageQuality, compact, isUrlBundled]);

  const primaryCanonical = preferredVariantUrl || alternateVariantUrl;
  const hasBundledOffline = Boolean(
    isUrlBundled(preferredVariantUrl) || isUrlBundled(alternateVariantUrl)
  );
  const isCachedOffline = Boolean(
    (preferredVariantUrl && cachedUrls.has(preferredVariantUrl)) ||
      (alternateVariantUrl && cachedUrls.has(alternateVariantUrl))
  );
  const isSessionLoaded = Boolean(
    (preferredVariantUrl && sessionLoadedUrls.has(preferredVariantUrl)) ||
      (alternateVariantUrl && sessionLoadedUrls.has(alternateVariantUrl))
  );

  // Determine whether this card should auto-load an image right now
  const shouldAutoLoad =
    !isImageGateActive &&
    (imageLoadMode === 'none'
      ? isSessionLoaded
      : forceLoad || !manualImageLoad || isCachedOffline || hasBundledOffline || isSessionLoaded);

  const [requested, setRequested] = useState<boolean>(shouldAutoLoad);
  const [attemptIdx, setAttemptIdx] = useState<number>(0);
  const [blobSrc, setBlobSrc] = useState<string | null>(null);
  const [blobIsFallback, setBlobIsFallback] = useState<boolean>(false);
  const [loadingManual, setLoadingManual] = useState(false);

  // Reset attempt chain when card, language, quality, or bundle state changes
  useEffect(() => {
    setAttemptIdx(0);
  }, [variant.id, preferredLang, preferredVariantUrl, alternateVariantUrl, imageQuality, hasBundledOffline]);

  useEffect(() => {
    setRequested(shouldAutoLoad);
  }, [shouldAutoLoad, primaryCanonical]);

  // If this image is stored in offline CacheStorage and allowed to render, read the offline Blob URL directly
  useEffect(() => {
    let active = true;
    let createdObjectUrl: string | null = null;

    if (!isCachedOffline || isImageGateActive || (imageLoadMode === 'none' && !isSessionLoaded)) {
      setBlobSrc(null);
      setBlobIsFallback(false);
      return;
    }

    const lookup = async () => {
      let target: string | null = null;
      let usingFallback = false;
      if (preferredVariantUrl && cachedUrls.has(preferredVariantUrl)) {
        target = preferredVariantUrl;
        usingFallback = false;
      } else if (
        !(preferredVariantUrl && isUrlBundled(preferredVariantUrl)) &&
        alternateVariantUrl &&
        cachedUrls.has(alternateVariantUrl)
      ) {
        target = alternateVariantUrl;
        usingFallback = true;
      }
      if (!target) {
        setBlobSrc(null);
        setBlobIsFallback(false);
        return;
      }

      const objUrl = await getCachedCardImageObjectUrl(target, imageQuality);
      if (!active) {
        if (objUrl) URL.revokeObjectURL(objUrl);
        return;
      }
      if (objUrl) {
        createdObjectUrl = objUrl;
        setBlobSrc(objUrl);
        setBlobIsFallback(usingFallback);
      } else {
        setBlobSrc(null);
        setBlobIsFallback(false);
      }
    };

    lookup();

    return () => {
      active = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [
    isCachedOffline,
    isImageGateActive,
    imageLoadMode,
    isSessionLoaded,
    preferredVariantUrl,
    alternateVariantUrl,
    cachedUrls,
    imageQuality,
    isUrlBundled,
  ]);

  const currentAttempt = attempts[attemptIdx] ?? null;
  const failed = attempts.length === 0 || attemptIdx >= attempts.length;
  const showingFallbackVariant = blobSrc
    ? blobIsFallback
    : Boolean(currentAttempt?.isFallbackVariant);

  const handleLoadIndividual = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const target = preferredVariantUrl || alternateVariantUrl;
    if (!target) return;

    setLoadingManual(true);
    setAttemptIdx(0);
    setRequested(true);
    markSessionLoaded(target);
    const savedPrimary = await saveImageOffline(target);
    if (!savedPrimary && alternateVariantUrl && alternateVariantUrl !== target) {
      markSessionLoaded(alternateVariantUrl);
      await saveImageOffline(alternateVariantUrl);
    }
    setLoadingManual(false);
  };

  const handleError = () => {
    setAttemptIdx((prev) => prev + 1);
  };

  // Gate active (metered or first-visit prompt open) -> zero network image requests
  if (isImageGateActive) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-900/90 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 text-center select-none p-1.5 ${className}`}
      >
        <span className="font-mono text-[10px] tracking-wider opacity-80 truncate max-w-full">
          {variant.cardNumber}
        </span>
        {!compact && (
          <>
            <span className="mt-1 px-1 text-[11px] font-semibold line-clamp-2 leading-snug text-slate-700 dark:text-slate-200">
              {variant.nameEn}
            </span>
            <RarityBadge rarity={variant.rarity} size="xs" className="mt-1" />
            <span className="mt-1.5 text-[10px] text-slate-400 dark:text-slate-500">
              Images paused
            </span>
          </>
        )}
      </div>
    );
  }

  // No-Images Mode or Manual Data-Saver Placeholder with Individual "Load Image" Button
  if (!requested && primaryCanonical) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 text-center select-none p-1.5 ${className}`}
      >
        <span className="font-mono text-[10px] tracking-wider opacity-80 truncate max-w-full">
          {variant.cardNumber}
        </span>
        {!compact && (
          <>
            <span className="mt-1 px-1 text-[11px] font-semibold line-clamp-2 leading-snug text-slate-800 dark:text-slate-100">
              {variant.nameEn}
            </span>
            <RarityBadge rarity={variant.rarity} size="xs" className="mt-1" />
          </>
        )}
        <button
          type="button"
          onClick={handleLoadIndividual}
          disabled={loadingManual}
          title={imageLoadMode === 'none' ? 'Images disabled — tap to load this card only' : 'Load this card image'}
          className={`mt-1.5 inline-flex items-center justify-center gap-1 rounded-md font-semibold transition-colors cursor-pointer ${
            imageLoadMode === 'none'
              ? 'bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
              : 'bg-sky-600 hover:bg-sky-700 text-white'
          } ${
            compact
              ? 'p-1 text-[9px]'
              : 'px-2.5 py-1.5 text-[11px] min-h-[32px]'
          }`}
        >
          {imageLoadMode === 'none' ? (
            <ImageOff className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
          ) : (
            <ImageDown className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
          )}
          {!compact && <span>{loadingManual ? 'Loading...' : 'Load Image'}</span>}
        </button>
      </div>
    );
  }

  // Fallback when all image attempts failed (e.g., offline or upstream unavailable)
  if (failed && !blobSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-200 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 text-center select-none p-1.5 ${className}`}
      >
        <span className="font-mono text-[10px] tracking-wider opacity-75">
          {variant.cardNumber}
        </span>
        {!compact && (
          <>
            <span className="mt-1 px-2 text-xs font-semibold line-clamp-2 leading-snug">
              {variant.nameEn}
            </span>
            <RarityBadge rarity={variant.rarity} size="xs" className="mt-1" />
            {primaryCanonical && (
              <button
                type="button"
                onClick={handleLoadIndividual}
                disabled={loadingManual}
                className="mt-2 inline-flex items-center gap-1 rounded-md border border-slate-400/60 dark:border-slate-600 bg-white/80 dark:bg-slate-900/80 px-2 py-1 text-[10px] font-semibold text-slate-800 dark:text-slate-200 hover:border-sky-500 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${loadingManual ? 'animate-spin' : ''}`} />
                <span>{loadingManual ? 'Loading...' : 'Load Image'}</span>
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  const resolvedSrc = blobSrc || currentAttempt?.srcUrl || undefined;

  // When showing the alternate variant (e.g. EN art requested but only JP exists),
  // wrap the image with a clear "Not available in this variant" overlay.
  if (showingFallbackVariant) {
    return (
      <div
        title={`Not available in ${requestedLangLabel} — showing ${alternateLangLabel} art`}
        className={`relative overflow-hidden bg-slate-200 dark:bg-slate-900 ${className}`}
      >
        <img
          src={resolvedSrc}
          alt={`${variant.nameEn} (${variant.cardNumber} ${variant.rarity} — ${alternateLangLabel} fallback art)`}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={blobSrc ? undefined : handleError}
          className="h-full w-full object-cover"
        />
        {foilOverlayClass && <div aria-hidden="true" className={foilOverlayClass} />}
        {compact ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-1">
            <div className="rounded bg-slate-950/45 backdrop-blur-[1px] border border-white/20 px-1 py-0.5 text-center text-[8px] font-bold leading-tight text-amber-200 tracking-tight drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]">
              Not in {requestedLangLabel}
            </div>
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-2.5">
            <div className="max-w-[92%] rounded-lg bg-slate-950/45 backdrop-blur-[1px] border border-white/25 px-2.5 py-1.5 text-center shadow-xs">
              <div className="text-[10px] font-bold leading-tight text-amber-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
                Not available in this variant
              </div>
              <div className="text-[9px] font-mono text-white/90 leading-tight mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
                Showing {alternateLangLabel} art ({requestedLangLabel} N/A)
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-slate-200 dark:bg-slate-900 ${className}`}>
      <img
        src={resolvedSrc}
        alt={`${variant.nameEn} (${variant.cardNumber} ${variant.rarity})`}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={blobSrc ? undefined : handleError}
        className="h-full w-full object-cover"
      />
      {foilOverlayClass && <div aria-hidden="true" className={foilOverlayClass} />}
    </div>
  );
}
