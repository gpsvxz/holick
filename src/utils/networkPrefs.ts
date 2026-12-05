export type ImageLoadMode = 'download-all' | 'stream' | 'none';
export type ImageQualityMode = 'full' | 'compressed';
export type ConnectionStatus = 'metered' | 'unmetered' | 'unknown';

export interface ConnectionInfo {
  status: ConnectionStatus;
  label: string;
  detail: string;
  saveData: boolean;
  effectiveType?: string;
  type?: string;
}

export interface ImagePreferenceCookie {
  mode: ImageLoadMode;
  quality: ImageQualityMode;
  meteredConfirmed: boolean;
}

export const IMAGE_PREFS_COOKIE_NAME = 'holotell_img_prefs';

const VALID_MODES = new Set<ImageLoadMode>(['download-all', 'stream', 'none']);
const VALID_QUALITIES = new Set<ImageQualityMode>(['full', 'compressed']);

interface NetworkInformationLike {
  type?: string;
  effectiveType?: string;
  saveData?: boolean;
  downlink?: number;
  addEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

export function getNavigatorConnection(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

export function detectConnectionInfo(): ConnectionInfo {
  const conn = getNavigatorConnection();
  if (!conn) {
    return {
      status: 'unknown',
      label: 'Connection Type Unknown',
      detail: 'Your browser does not report whether you are on Wi-Fi or mobile data.',
      saveData: false,
    };
  }

  const rawType = typeof conn.type === 'string' ? conn.type.toLowerCase() : undefined;
  const effectiveType = typeof conn.effectiveType === 'string' ? conn.effectiveType.toLowerCase() : undefined;
  const saveData = Boolean(conn.saveData);

  const isCellularType = rawType === 'cellular' || rawType === 'bluetooth' || rawType === 'wimax';
  const isSlowEffective =
    effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g';

  if (saveData || isCellularType || isSlowEffective) {
    const reasons: string[] = [];
    if (isCellularType) reasons.push('Mobile Data');
    if (saveData) reasons.push('Data Saver On');
    if (isSlowEffective && effectiveType) reasons.push(effectiveType.toUpperCase());
    return {
      status: 'metered',
      label: reasons.length > 0 ? `Metered Connection (${reasons.join(' · ')})` : 'Mobile Data / Metered Connection',
      detail: 'Card images are paused until you choose how to load them so your data plan is protected.',
      saveData,
      effectiveType,
      type: rawType,
    };
  }

  if (rawType === 'wifi' || rawType === 'ethernet') {
    return {
      status: 'unmetered',
      label: rawType === 'ethernet' ? 'Wired / Ethernet' : 'Wi-Fi (Unmetered)',
      detail: 'Fast unmetered connection detected. You can still compress or disable images anytime.',
      saveData: false,
      effectiveType,
      type: rawType,
    };
  }

  return {
    status: 'unknown',
    label: effectiveType ? `Connection Type Unknown (${effectiveType.toUpperCase()})` : 'Connection Type Unknown',
    detail: 'Your browser cannot tell if you are on Wi-Fi or mobile data. Pick your preferred image loading mode.',
    saveData: false,
    effectiveType,
    type: rawType,
  };
}

export function readImagePrefsCookie(): ImagePreferenceCookie | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key !== IMAGE_PREFS_COOKIE_NAME) continue;
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      const decoded = decodeURIComponent(rawVal);
      const segments = decoded.split(':');
      if (segments.length < 2) return null;
      const mode = segments[0] as ImageLoadMode;
      const quality = segments[1] as ImageQualityMode;
      const meteredConfirmed = segments[2] === '1';
      if (!VALID_MODES.has(mode) || !VALID_QUALITIES.has(quality)) {
        return null;
      }
      return { mode, quality, meteredConfirmed };
    } catch {
      return null;
    }
  }
  return null;
}

export function writeImagePrefsCookie(prefs: ImagePreferenceCookie): void {
  if (typeof document === 'undefined') return;
  if (!VALID_MODES.has(prefs.mode) || !VALID_QUALITIES.has(prefs.quality)) return;
  const serialized = `${prefs.mode}:${prefs.quality}:${prefs.meteredConfirmed ? '1' : '0'}`;
  const isSecure = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const secureFlag = isSecure ? '; Secure' : '';
  document.cookie = `${IMAGE_PREFS_COOKIE_NAME}=${encodeURIComponent(serialized)}; Max-Age=31536000; Path=/; SameSite=Lax${secureFlag}`;
}

export function clearImagePrefsCookie(): void {
  if (typeof document === 'undefined') return;
  const isSecure = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const secureFlag = isSecure ? '; Secure' : '';
  document.cookie = `${IMAGE_PREFS_COOKIE_NAME}=; Max-Age=0; Path=/; SameSite=Lax${secureFlag}`;
}

/**
 * Returns true if we MUST pause card image loading and show the Welcome + Data Saver popup:
 * 1. Very first visit when no preference cookie exists yet (on any connection type).
 * 2. User is on mobile data / metered connection and has not explicitly confirmed metered preferences.
 */
export function shouldPromptForImagePrefs(
  conn: ConnectionInfo,
  cookiePrefs: ImagePreferenceCookie | null
): boolean {
  if (cookiePrefs === null) {
    return true;
  }
  if (conn.status === 'metered') {
    return !cookiePrefs.meteredConfirmed;
  }
  return false;
}
