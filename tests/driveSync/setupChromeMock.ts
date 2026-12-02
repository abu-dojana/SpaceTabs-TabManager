import 'fake-indexeddb/auto';

type StorageAreaMap = Record<string, any>;
type StorageChangeListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
) => void;

export interface MockAlarmRecord {
  name: string;
  scheduledTime: number;
  periodInMinutes?: number;
}

export function installChromeMock() {
  const localStore: StorageAreaMap = {};
  const sessionStore: StorageAreaMap = {};
  const storageListeners = new Set<StorageChangeListener>();
  const alarms = new Map<string, MockAlarmRecord>();

  const makeArea = (store: StorageAreaMap, areaName: 'local' | 'session') => ({
    async get(keys?: string | string[] | Record<string, any> | null) {
      if (!keys) return { ...store };
      if (typeof keys === 'string') {
        return keys in store ? { [keys]: structuredClone(store[keys]) } : {};
      }
      if (Array.isArray(keys)) {
        const out: StorageAreaMap = {};
        for (const k of keys) {
          if (k in store) out[k] = structuredClone(store[k]);
        }
        return out;
      }
      const out: StorageAreaMap = { ...keys };
      for (const k of Object.keys(keys)) {
        if (k in store) out[k] = structuredClone(store[k]);
      }
      return out;
    },
    async set(items: StorageAreaMap) {
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [k, v] of Object.entries(items)) {
        const oldValue = k in store ? structuredClone(store[k]) : undefined;
        const newValue = structuredClone(v);
        store[k] = newValue;
        changes[k] = { oldValue, newValue };
      }
      for (const listener of storageListeners) {
        listener(changes, areaName);
      }
    },
    async remove(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const k of list) {
        if (k in store) {
          changes[k] = { oldValue: structuredClone(store[k]), newValue: undefined };
          delete store[k];
        }
      }
      if (Object.keys(changes).length > 0) {
        for (const listener of storageListeners) {
          listener(changes, areaName);
        }
      }
    },
    async clear() {
      for (const k of Object.keys(store)) delete store[k];
    },
  });

  const chromeMock: any = {
    runtime: {
      lastError: undefined as { message?: string } | undefined,
      getURL: (p: string) => `chrome-extension://testext${p.startsWith('/') ? p : '/' + p}`,
    },
    storage: {
      local: makeArea(localStore, 'local'),
      session: makeArea(sessionStore, 'session'),
      onChanged: {
        addListener: (fn: StorageChangeListener) => storageListeners.add(fn),
        removeListener: (fn: StorageChangeListener) => storageListeners.delete(fn),
      },
    },
    alarms: {
      create: async (name: string, info: chrome.alarms.AlarmCreateInfo) => {
        const scheduledTime =
          info.when ??
          Date.now() + (info.delayInMinutes ?? info.periodInMinutes ?? 1) * 60_000;
        alarms.set(name, {
          name,
          scheduledTime,
          periodInMinutes: info.periodInMinutes,
        });
      },
      get: async (name: string) => alarms.get(name) ?? undefined,
      clear: async (name: string) => alarms.delete(name),
    },
    identity: {
      getRedirectURL: () => 'https://testext.chromiumapp.org/',
      getAuthToken: (_details: { interactive?: boolean }, cb: (token?: string) => void) => {
        cb('mock-chrome-token');
      },
      removeCachedAuthToken: (_details: { token: string }, cb: () => void) => cb(),
      launchWebAuthFlow: (
        _opts: chrome.identity.WebAuthFlowOptions,
        cb: (redirectUrl?: string) => void
      ) => {
        cb('https://testext.chromiumapp.org/#access_token=mock-web-token&expires_in=3600');
      },
    },
    windows: {
      getAll: async () => [],
      get: async () => ({ id: 1, type: 'normal' }),
    },
    tabs: {
      query: async () => [],
    },
  };

  (globalThis as any).chrome = chromeMock;
  return { chromeMock, localStore, sessionStore, alarms };
}
