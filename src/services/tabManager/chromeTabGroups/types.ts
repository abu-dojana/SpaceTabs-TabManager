export const CHROME_TAB_GROUP_ID_NONE = -1;

export type ChromeTabGroupColor =
  | 'grey'
  | 'blue'
  | 'red'
  | 'yellow'
  | 'green'
  | 'pink'
  | 'purple'
  | 'cyan'
  | 'orange';

export interface ChromeGroupMappingEntry {
  windowId: number;
  spaceGroupId: string;
  chromeGroupId: number;
}

export const CHROME_COLOR_TO_HEX: Record<ChromeTabGroupColor, string> = {
  grey: '#64748b',
  blue: '#2563eb',
  red: '#f43f5e',
  yellow: '#f59e0b',
  green: '#10b981',
  pink: '#ec4899',
  purple: '#8b5cf6',
  cyan: '#06b6d4',
  orange: '#f97316',
};

const EXACT_HEX_TO_CHROME_COLOR: Record<string, ChromeTabGroupColor> = {
  '#64748b': 'grey',
  '#2563eb': 'blue',
  '#6366f1': 'purple', // Royal Indigo maps cleanly to Chrome's purple without losing local hex
  '#8b5cf6': 'purple',
  '#10b981': 'green',
  '#ec4899': 'pink',
  '#f43f5e': 'red',
  '#f59e0b': 'yellow',
  '#06b6d4': 'cyan',
  '#f97316': 'orange',
};

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return null;
}

/**
 * Maps a SpaceTabs hex color to the closest native Chrome Tab Group color enum.
 */
export function hexToChromeGroupColor(hex: string): ChromeTabGroupColor {
  const normalized = (hex || '').trim().toLowerCase();
  if (normalized in EXACT_HEX_TO_CHROME_COLOR) {
    return EXACT_HEX_TO_CHROME_COLOR[normalized];
  }

  const rgb = parseHexRgb(normalized);
  if (!rgb) return 'grey';

  let bestColor: ChromeTabGroupColor = 'grey';
  let bestDist = Infinity;

  for (const [chromeColor, presetHex] of Object.entries(CHROME_COLOR_TO_HEX) as [
    ChromeTabGroupColor,
    string,
  ][]) {
    const targetRgb = parseHexRgb(presetHex);
    if (!targetRgb) continue;
    const dr = rgb[0] - targetRgb[0];
    const dg = rgb[1] - targetRgb[1];
    const db = rgb[2] - targetRgb[2];
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      bestColor = chromeColor;
    }
  }

  return bestColor;
}

/**
 * Maps a native Chrome Tab Group color enum to a SpaceTabs accent preset hex.
 */
export function chromeGroupColorToHex(color?: string): string {
  if (color && color in CHROME_COLOR_TO_HEX) {
    return CHROME_COLOR_TO_HEX[color as ChromeTabGroupColor];
  }
  return CHROME_COLOR_TO_HEX.grey;
}

/**
 * Returns true if the local SpaceTabs hex already maps to the incoming Chrome group color.
 * Prevents inbound sync from overwriting closely-mapped presets (e.g. Royal Indigo #6366f1 -> #8b5cf6).
 */
export function isSameChromeGroupColor(localHex: string, chromeColor?: string): boolean {
  if (!chromeColor) return false;
  return hexToChromeGroupColor(localHex) === chromeColor;
}

export function asNonEmptyTabIds(ids: number[]): [number, ...number[]] | null {
  const valid = ids.filter((id) => typeof id === 'number' && Number.isFinite(id) && id > 0);
  if (valid.length === 0) return null;
  return [valid[0], ...valid.slice(1)];
}
