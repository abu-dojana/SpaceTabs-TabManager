const params = new URLSearchParams(window.location.search);
const hashIdx = window.location.href.indexOf('#');
const hashUrl = hashIdx !== -1 ? window.location.href.slice(hashIdx + 1) : '';
const realUrl = hashUrl || params.get('url');
const title = params.get('title');
const favIconParam = params.get('fav') || params.get('favIconUrl');

if (title) {
  document.title = title;
  const titleEl = document.getElementById('tab-title');
  if (titleEl) titleEl.textContent = title;
} else if (realUrl) {
  document.title = realUrl;
  const titleEl = document.getElementById('tab-title');
  if (titleEl) titleEl.textContent = realUrl;
}

if (realUrl) {
  const urlEl = document.getElementById('tab-url');
  if (urlEl) urlEl.textContent = realUrl;
}

function setDocumentFavicon(href: string) {
  document.querySelectorAll('link[rel*="icon"]').forEach((el) => el.remove());
  const link = document.createElement('link');
  link.id = 'suspended-favicon';
  link.rel = 'icon';
  link.href = href;
  document.head.appendChild(link);
}

function renderDimmedFavicon(src: string, opacity = 0.7): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 32;
        canvas.height = 32;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('No 2D context'));
        ctx.globalAlpha = opacity;
        ctx.drawImage(img, 0, 0, 32, 32);
        resolve(canvas.toDataURL('image/png'));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Failed to load favicon'));
    img.src = src;
  });
}

// Render a slightly dimmed (70% opacity) copy of the suspended website's favicon via Chrome's
// built-in same-origin _favicon cache, with stored favIconUrl fallback (never the SpaceTabs logo).
if (realUrl) {
  try {
    const chromeFaviconUrl = chrome.runtime.getURL(
      `/_favicon/?pageUrl=${encodeURIComponent(realUrl)}&size=32`
    );
    const hasHttpFav = Boolean(
      favIconParam &&
        (favIconParam.startsWith('http://') || favIconParam.startsWith('https://'))
    );

    renderDimmedFavicon(chromeFaviconUrl, 0.7)
      .then((dimmedDataUrl) => {
        setDocumentFavicon(dimmedDataUrl);
      })
      .catch(() => {
        if (hasHttpFav && favIconParam) {
          setDocumentFavicon(favIconParam);
        }
      });
  } catch {
    // Ignore if running outside extension context
  }
}

// Track when this page was initialized
const initTime = Date.now();
let isRestoring = false;

function isSafeRestoreUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return lower.startsWith('http://') || lower.startsWith('https://');
}

function restore() {
  if (isRestoring || !realUrl || !isSafeRestoreUrl(realUrl)) return;
  isRestoring = true;
  window.location.replace(realUrl.trim());
}

function checkVisibleAndRestore() {
  if (document.visibilityState !== 'visible') return;
  const elapsed = Date.now() - initTime;
  if (elapsed > 800) {
    restore();
  } else {
    setTimeout(() => {
      if (document.visibilityState === 'visible') {
        restore();
      }
    }, 850 - elapsed);
  }
}

// 1. Explicit user click anywhere on the page restores immediately
window.addEventListener('click', restore);

// 2. If already visible on load (e.g. opened from history or active tab), restore after grace period
checkVisibleAndRestore();

// 3. Tab visibility change: restore when the user actively selects this tab
document.addEventListener('visibilitychange', checkVisibleAndRestore);

// 4. Tab focus event: restore when focused and visible
window.addEventListener('focus', checkVisibleAndRestore);

// 4. Support Alt+Shift+W on suspended tabs even if Chrome's command binding is unassigned
window.addEventListener('keydown', (e) => {
  if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyW') {
    e.preventDefault();
    try {
      chrome.runtime.sendMessage({ type: 'FOCUS_DASHBOARD' });
    } catch {
      // Ignore if outside extension runtime
    }
  }
});
