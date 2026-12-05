import { getApiUrl, isStaticHost } from './marketFallback';
import type { ImageQualityMode } from './networkPrefs';

export const CARD_IMAGE_CACHE_FULL = 'holotell-offline-card-images-full-v3';
export const CARD_IMAGE_CACHE_COMPRESSED = 'holotell-offline-card-images-compressed-v3';
const LEGACY_CARD_IMAGE_CACHE = 'holotell-offline-card-images-v2';

export function getCardImageCacheName(quality: ImageQualityMode = 'full'): string {
  return quality === 'compressed' ? CARD_IMAGE_CACHE_COMPRESSED : CARD_IMAGE_CACHE_FULL;
}

const ALLOWED_IMAGE_PREFIXES = [
  'https://qrimpuff.github.io/hocg-fan-sim-assets/img/',
  'https://qrimpuff.github.io/hocg-fan-sim-assets/img_en/',
];

export function isAllowedCardImageUrl(url: string | null | undefined): url is string {
  return (
    typeof url === 'string' &&
    ALLOWED_IMAGE_PREFIXES.some((prefix) => url.startsWith(prefix))
  );
}

export function getProxyImageUrl(
  url: string,
  quality: ImageQualityMode = 'full',
  compact = false
): string {
  const params = new URLSearchParams({ url });
  if (quality === 'compressed') {
    params.set('quality', 'compressed');
    if (compact) {
      params.set('compact', '1');
    }
  }
  return getApiUrl(`/api/card-image?${params.toString()}`);
}

export function hasCacheStorage(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

/**
 * Fetch an image blob respecting selected quality.
 * - compressed: tries /api/card-image?quality=compressed when a backend is available, falling back to direct CORS fetch on static hosts (e.g. GitHub Pages).
 * - full: tries direct CORS fetch first, falling back to /api/card-image proxy when a backend is available.
 */
async function fetchImageResponse(
  url: string,
  quality: ImageQualityMode = 'full',
  signal?: AbortSignal
): Promise<Response | null> {
  if (!isAllowedCardImageUrl(url)) return null;
  const staticMode = isStaticHost() && !import.meta.env.VITE_API_BASE_URL;

  if (quality === 'compressed' && !staticMode) {
    try {
      const compressedResp = await fetch(getProxyImageUrl(url, 'compressed'), { signal });
      if (compressedResp.ok) return compressedResp;
    } catch {
      // Fall through to direct CORS fetch if backend proxy is unavailable
    }
  }

  try {
    const direct = await fetch(url, { mode: 'cors', signal });
    if (direct.ok) return direct;
  } catch {
    // Fall through to proxy if not static
  }

  if (!staticMode) {
    try {
      const proxied = await fetch(getProxyImageUrl(url, 'full'), { signal });
      if (proxied.ok) return proxied;
    } catch {
      // Network unavailable or aborted
    }
  }
  return null;
}

/**
 * Store a single card image URL inside the quality-specific CacheStorage under its canonical URL key.
 */
export async function cacheCardImage(
  url: string,
  quality: ImageQualityMode = 'full',
  signal?: AbortSignal
): Promise<boolean> {
  if (!hasCacheStorage() || !isAllowedCardImageUrl(url)) return false;
  try {
    const cache = await window.caches.open(getCardImageCacheName(quality));
    const existing = await cache.match(url);
    if (existing) return true;

    const resp = await fetchImageResponse(url, quality, signal);
    if (!resp) return false;
    const blob = await resp.blob();
    if (blob.size === 0) return false;
    const contentType = resp.headers.get('content-type') || blob.type || 'image/webp';
    const storable = new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(blob.size),
      },
    });
    await cache.put(url, storable);
    return true;
  } catch {
    return false;
  }
}

/**
 * Read a cached card image as an Object URL (works 100% offline).
 * Checks the active quality cache first, then falls back to any already-cached variant to avoid extra network traffic.
 */
export async function getCachedCardImageObjectUrl(
  url: string,
  quality: ImageQualityMode = 'full'
): Promise<string | null> {
  if (!hasCacheStorage() || !isAllowedCardImageUrl(url)) return null;
  const cacheOrder =
    quality === 'compressed'
      ? [CARD_IMAGE_CACHE_COMPRESSED, CARD_IMAGE_CACHE_FULL, LEGACY_CARD_IMAGE_CACHE]
      : [CARD_IMAGE_CACHE_FULL, LEGACY_CARD_IMAGE_CACHE, CARD_IMAGE_CACHE_COMPRESSED];

  for (const name of cacheOrder) {
    try {
      const cache = await window.caches.open(name);
      const match = await cache.match(url);
      if (!match) continue;
      const blob = await match.blob();
      if (blob.size === 0) continue;
      return URL.createObjectURL(blob);
    } catch {
      // Try next cache bucket
    }
  }
  return null;
}

/**
 * Trigger a browser file download of a single card image to the user's device.
 */
export async function downloadCardImageFile(
  url: string,
  filenameBase: string,
  quality: ImageQualityMode = 'full'
): Promise<boolean> {
  if (!isAllowedCardImageUrl(url)) return false;
  try {
    let blob: Blob | null = null;
    const cacheName = getCardImageCacheName(quality);
    if (hasCacheStorage()) {
      const cache = await window.caches.open(cacheName);
      const cached = await cache.match(url);
      if (cached) {
        blob = await cached.blob();
      }
    }
    if (!blob) {
      const resp = await fetchImageResponse(url, quality);
      if (!resp) return false;
      blob = await resp.blob();
      if (hasCacheStorage() && blob.size > 0) {
        const cache = await window.caches.open(cacheName);
        await cache.put(
          url,
          new Response(blob, {
            status: 200,
            headers: {
              'Content-Type': blob.type || 'image/webp',
              'Content-Length': String(blob.size),
            },
          })
        );
      }
    }
    if (!blob || blob.size === 0) return false;
    const ext = blob.type.includes('png')
      ? 'png'
      : blob.type.includes('jpeg') || blob.type.includes('jpg')
      ? 'jpg'
      : 'webp';
    const safeName = filenameBase.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 64) || 'holotell_card';
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = `${safeName}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
    return true;
  } catch {
    return false;
  }
}

/**
 * List cached card image URLs and compute approximate total size in bytes across active quality + legacy caches.
 */
export async function inspectOfflineImageCache(
  quality: ImageQualityMode = 'full'
): Promise<{
  urls: Set<string>;
  totalBytes: number;
}> {
  if (!hasCacheStorage()) {
    return { urls: new Set(), totalBytes: 0 };
  }
  const cacheNames =
    quality === 'compressed'
      ? [CARD_IMAGE_CACHE_COMPRESSED]
      : [CARD_IMAGE_CACHE_FULL, LEGACY_CARD_IMAGE_CACHE];
  const fallbackSizeBytes = quality === 'compressed' ? 10 * 1024 : 85 * 1024;
  const urls = new Set<string>();
  let totalBytes = 0;

  for (const name of cacheNames) {
    try {
      const cache = await window.caches.open(name);
      const requests = await cache.keys();
      for (const req of requests) {
        if (urls.has(req.url)) continue;
        urls.add(req.url);
        const res = await cache.match(req);
        if (res) {
          const lenHeader = res.headers.get('content-length');
          if (lenHeader && Number.isFinite(Number(lenHeader))) {
            totalBytes += Number(lenHeader);
          } else {
            totalBytes += fallbackSizeBytes;
          }
        }
      }
    } catch {
      // Ignore storage errors
    }
  }
  return { urls, totalBytes };
}

export async function clearOfflineImageCacheStorage(): Promise<void> {
  if (!hasCacheStorage()) return;
  try {
    await Promise.all([
      window.caches.delete(CARD_IMAGE_CACHE_FULL),
      window.caches.delete(CARD_IMAGE_CACHE_COMPRESSED),
      window.caches.delete(LEGACY_CARD_IMAGE_CACHE),
    ]);
  } catch {
    // Ignore storage errors
  }
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
