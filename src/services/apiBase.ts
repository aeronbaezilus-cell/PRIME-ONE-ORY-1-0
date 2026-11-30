const LINKED_SERVER_STORAGE_KEY = 'prime_one_linked_server_url';

declare global {
  interface Window {
    __PRIME_ONE_API_BASE__?: string;
    __PRIME_ONE_SHARED_URL__?: string;
  }
}

function sanitizeOrigin(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    return '';
  }
  return '';
}

export function getSavedLinkedServerUrl(): string {
  try {
    return sanitizeOrigin(localStorage.getItem(LINKED_SERVER_STORAGE_KEY));
  } catch {
    return '';
  }
}

export function setSavedLinkedServerUrl(url: string): string {
  const clean = sanitizeOrigin(url);
  try {
    if (clean) {
      localStorage.setItem(LINKED_SERVER_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(LINKED_SERVER_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota / private mode issues
  }
  return clean;
}

export function isLocalFileOrCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.protocol === 'file:' ||
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' && !window.location.port)
  );
}

/**
 * Resolves the API server origin:
 * 1) User-saved custom linked server URL (if running from offline HTML / APK)
 * 2) Pre-embedded server origin injected into exported Prime-One-Player.html
 * 3) Build-time VITE_API_BASE_URL
 * 4) Relative '' when hosted directly on the web server
 */
export function getApiBaseOrigin(): string {
  const saved = getSavedLinkedServerUrl();
  if (saved) return saved;

  if (typeof window !== 'undefined') {
    const injected = sanitizeOrigin(window.__PRIME_ONE_API_BASE__);
    if (injected && isLocalFileOrCapacitor()) {
      return injected;
    }
  }

  const configured = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.VITE_API_BASE_URL?.trim();
  const envClean = sanitizeOrigin(configured);
  if (envClean) return envClean;

  if (typeof window !== 'undefined') {
    const injected = sanitizeOrigin(window.__PRIME_ONE_API_BASE__);
    if (injected) return injected;
  }

  return '';
}

export function getLinkedLiveAppUrl(): string {
  if (typeof window === 'undefined') return '';
  const saved = getSavedLinkedServerUrl();
  if (saved) return saved;
  const injectedShared = sanitizeOrigin(window.__PRIME_ONE_SHARED_URL__);
  if (injectedShared) return injectedShared;
  const injectedBase = sanitizeOrigin(window.__PRIME_ONE_API_BASE__);
  if (injectedBase) return injectedBase;
  if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
    return window.location.origin;
  }
  return '';
}
