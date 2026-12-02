import { type DriveDataExport } from '@/db/schema';

const IGNORED_KEYS = new Set(['exportedAt', 'updatedAt', 'chromeTabId', 'windowId']);

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record)
    .filter((k) => !IGNORED_KEYS.has(k) && record[k] !== undefined)
    .sort();
  const normalized: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    normalized[key] = canonicalizeValue(record[key]);
  }
  return normalized;
}

function sortById<T extends { id: string }>(items: T[] | undefined): unknown[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return [...items]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(canonicalizeValue);
}

/**
 * Computes a compact SHA-256 fingerprint of syncable workspace content while ignoring
 * `updatedAt`, `exportedAt`, `chromeTabId`, and `windowId`.
 *
 * Why needed: Tab focus switches and space switches bump `tab.updatedAt` locally for Quick Recall.
 * Hashing only syncable content lets SpaceTabs skip Drive uploads (and preserve Drive's 100-revision
 * history) when no actual workspace content changed, and skip re-uploads after pure remote pulls.
 */
export async function computeExportHash(payload: DriveDataExport): Promise<string> {
  const canonicalPayload = {
    spaces: sortById(payload.spaces),
    tabs: sortById(payload.tabs),
    tabGroups: sortById(payload.tabGroups),
    resourceSections: sortById(payload.resourceSections),
    resourceItems: sortById(payload.resourceItems),
    notes: sortById(payload.notes),
    tasks: sortById(payload.tasks),
    deletedIds: sortById(payload.deletedIds),
  };

  const json = JSON.stringify(canonicalPayload);
  const bytes = new TextEncoder().encode(json);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
