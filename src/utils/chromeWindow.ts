/**
 * Returns the host normal browser window ID of the current extension tab or toolbar popup
 * (falling back to the last-focused normal browser window).
 */
export async function getHostWindowId(): Promise<number | null> {
  try {
    const tab = await chrome.tabs?.getCurrent?.().catch(() => null);
    if (tab?.windowId) return tab.windowId;

    const win = await chrome.windows?.getCurrent?.().catch(() => null);
    if (win?.id && (!win.type || win.type === 'normal')) {
      return win.id;
    }

    const lastNormal = await chrome.windows
      ?.getLastFocused?.({ windowTypes: ['normal'] })
      .catch(() => null);
    if (lastNormal?.id) return lastNormal.id;

    return win?.id ?? null;
  } catch {
    return null;
  }
}
