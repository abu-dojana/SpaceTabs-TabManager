/**
 * URL Utilities for Tab Manager
 */

export function isSystemOrExtensionUrl(url?: string): boolean {
  if (!url) return false;
  // Suspended placeholder tabs represent real tabs
  if (url.includes('/suspended.html')) return false;

  const lower = url.toLowerCase();

  // Filter out the extension's own dashboard/popup pages so they never list as space tabs
  if (lower.includes('/dashboard.html') || lower.includes('/popup.html')) return true;

  // Filter out DevTools inspector tabs/windows
  if (lower.startsWith('devtools://')) return true;

  // Internal tabs (chrome://extensions, chrome://newtab, about:blank, etc.) are now allowed
  return false;
}

/**
 * Checks whether a URL represents an empty or blank initial tab page.
 */
export function isBlankOrNewTabUrl(url?: string): boolean {
  if (!url) return true;
  const real = decodeRealUrl(url);
  const lower = real.trim().toLowerCase();
  return (
    lower.startsWith('chrome://newtab') ||
    lower.startsWith('chrome://new-tab-page') ||
    lower.startsWith('edge://newtab') ||
    lower.startsWith('brave://newtab') ||
    lower.startsWith('about:blank') ||
    lower === ''
  );
}

/**
 * Checks whether a URL is a standard web URL that can be suspended and restored via window.location.replace().
 * Only http:// and https:// URLs can be safely loaded into suspended.html placeholders and restored.
 * Non-HTTP schemes (file://, chrome://, about:, edge://, brave://, chrome-extension://, view-source:)
 * must be opened directly to avoid tabs becoming stuck on the placeholder.
 */
export function isSuspendableUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.trim().toLowerCase();
  return lower.startsWith('http://') || lower.startsWith('https://');
}

export function decodeRealUrl(url?: string): string {
  if (!url) return '';
  if (url.includes('/suspended.html')) {
    const hashIdx = url.indexOf('#');
    if (hashIdx !== -1 && hashIdx + 1 < url.length) {
      const hashTarget = url.slice(hashIdx + 1);
      if (hashTarget.startsWith('http://') || hashTarget.startsWith('https://')) {
        return hashTarget;
      }
    }
    try {
      const parsed = new URL(url);
      const target = parsed.searchParams.get('url');
      if (target) return target;
    } catch {
      // Fallback to raw URL
    }
  }
  return url;
}

/**
 * Checks whether a tab title is a real human-readable page title rather than
 * a temporary loading placeholder or raw URL assigned by Chromium before <title> loads.
 */
export function isMeaningfulTitle(title?: string, realUrl?: string): boolean {
  if (!title) return false;
  const trimmed = title.trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (
    lower === 'new tab' ||
    lower === 'loading...' ||
    lower === 'suspended tab' ||
    lower === 'untitled' ||
    lower === 'about:blank' ||
    lower.includes('/suspended.html')
  ) {
    return false;
  }

  if (realUrl) {
    const normalize = (s: string) =>
      s
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/\/+$/, '');
    if (normalize(trimmed) === normalize(decodeRealUrl(realUrl))) {
      return false;
    }
  }

  return true;
}

/**
 * Checks whether a favicon URL is a genuine site icon rather than an empty string
 * or an internal extension icon.
 */
export function isValidWebFavicon(favIconUrl?: string): boolean {
  if (!favIconUrl) return false;
  const trimmed = favIconUrl.trim().toLowerCase();
  if (!trimmed) return false;
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

export function extractDomain(url?: string): string {
  if (!url) return 'other';
  try {
    const real = decodeRealUrl(url);
    if (
      real.startsWith('chrome://') ||
      real.startsWith('edge://') ||
      real.startsWith('brave://')
    ) {
      const match = real.match(/^[a-z]+:\/\/([a-z0-9_-]+)/i);
      return match ? match[1] : 'chrome';
    }
    if (real.startsWith('about:')) {
      return 'newtab';
    }
    const parsed = new URL(real);
    return parsed.hostname.replace(/^www\./, '') || 'other';
  } catch {
    return 'other';
  }
}

/**
 * Formats a clean, compact domain label for display on tab rows
 * (e.g. "arxiv.org", "drive.google.com", "localhost:3000", "chrome://extensions").
 */
export function formatTabDomain(url?: string): string {
  if (!url) return '';
  try {
    const real = decodeRealUrl(url).trim();
    if (!real || real.toLowerCase().startsWith('about:')) return '';
    if (/^(chrome|edge|brave):\/\//i.test(real)) {
      const match = real.match(/^([a-z]+:\/\/[a-z0-9_-]+)/i);
      return match ? match[1].toLowerCase() : '';
    }
    if (real.toLowerCase().startsWith('file:')) {
      return 'local file';
    }
    const parsed = new URL(real);
    const host = parsed.host.replace(/^www\./i, '');
    return host || '';
  } catch {
    return '';
  }
}
