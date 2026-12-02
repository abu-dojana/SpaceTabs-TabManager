import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChromeMock } from './setupChromeMock';
import {
  buildWebOAuthUrl,
  getAuthToken,
  signOutGoogle,
  WEB_OAUTH_CLIENT_ID,
} from '@/services/driveSync/auth';
import { AuthExpiredError } from '@/services/driveSync/http';
import {
  getGoogleProfile,
  getSyncMeta,
  setGoogleProfile,
  updateCloudSyncSettings,
  updateSyncMeta,
} from '@/services/driveSync/storage';
import { DRIVE_SYNC_ALARM, DRIVE_SYNC_SOON_ALARM } from '@/services/driveSync/alarm';
import { STORAGE_KEY_TOKEN } from '@/services/driveSync/types';

describe('driveSync auth', () => {
  let env: ReturnType<typeof installChromeMock>;

  beforeEach(() => {
    env = installChromeMock();
    // Simulate Brave environment by default
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        onLine: true,
        userAgent: 'Mozilla/5.0 Chrome/130.0.0.0',
        brave: { isBrave: async () => true },
      },
      configurable: true,
    });
  });

  it('builds non-interactive Web OAuth URL with prompt=none and login_hint, and interactive without', () => {
    const silentUrl = buildWebOAuthUrl(
      WEB_OAUTH_CLIENT_ID,
      'https://testext.chromiumapp.org/',
      false,
      'user@example.com'
    );
    expect(silentUrl).toContain('prompt=none');
    expect(silentUrl).toContain('login_hint=user%40example.com');

    const interactiveUrl = buildWebOAuthUrl(
      WEB_OAUTH_CLIENT_ID,
      'https://testext.chromiumapp.org/',
      true,
      'user@example.com'
    );
    expect(interactiveUrl).not.toContain('prompt=none');
    expect(interactiveUrl).not.toContain('login_hint=');
  });

  it('renews expired token silently in Brave with abortOnLoadForNonInteractive=false', async () => {
    await setGoogleProfile({
      id: 'u1',
      email: 'tahmid@example.com',
      name: 'Tahmid',
      connectedAt: 1000,
    });
    await env.chromeMock.storage.local.set({
      [STORAGE_KEY_TOKEN]: { token: 'expired-tok', expiresAt: Date.now() - 5000 },
    });

    const spy = vi.fn((opts: any, cb: (url?: string) => void) => {
      expect(opts.interactive).toBe(false);
      expect(opts.abortOnLoadForNonInteractive).toBe(false);
      expect(opts.timeoutMsForNonInteractive).toBe(15_000);
      expect(opts.url).toContain('prompt=none');
      expect(opts.url).toContain('login_hint=tahmid%40example.com');
      cb('https://testext.chromiumapp.org/#access_token=fresh-brave-token&expires_in=3600');
    });
    env.chromeMock.identity.launchWebAuthFlow = spy;

    const token = await getAuthToken(false);
    expect(token).toBe('fresh-brave-token');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('throws AuthExpiredError when silent renewal returns interaction_required, and interactive mode falls back to popup', async () => {
    await setGoogleProfile({
      id: 'u1',
      email: 'tahmid@example.com',
      name: 'Tahmid',
      connectedAt: 1000,
    });

    env.chromeMock.identity.launchWebAuthFlow = (opts: any, cb: (url?: string) => void) => {
      if (!opts.interactive) {
        cb('https://testext.chromiumapp.org/#error=interaction_required');
      } else {
        cb('https://testext.chromiumapp.org/#access_token=popup-recovered-token&expires_in=3600');
      }
    };

    await expect(getAuthToken(false)).rejects.toBeInstanceOf(AuthExpiredError);

    // Manual Sync Now (interactive = true) tries silent first, then recovers via interactive popup!
    const recovered = await getAuthToken(true);
    expect(recovered).toBe('popup-recovered-token');
  });

  it('does NOT fall back to WEB_OAUTH_CLIENT_ID on Official Google Chrome network/grant errors', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        onLine: true,
        userAgent: 'Mozilla/5.0 Chrome/130.0.0.0',
        userAgentData: { brands: [{ brand: 'Google Chrome', version: '130' }] },
      },
      configurable: true,
    });

    const webFlowSpy = vi.fn();
    env.chromeMock.identity.launchWebAuthFlow = webFlowSpy;
    env.chromeMock.identity.getAuthToken = (_opts: any, cb: (t?: string) => void) => {
      env.chromeMock.runtime.lastError = { message: 'OAuth2 not granted or revoked.' };
      cb(undefined);
      env.chromeMock.runtime.lastError = undefined;
    };

    await expect(getAuthToken(false)).rejects.toBeInstanceOf(AuthExpiredError);
    expect(webFlowSpy).not.toHaveBeenCalled();
  });

  it('clears all account-bound sync metadata and alarms on signOutGoogle', async () => {
    await setGoogleProfile({ id: 'u1', email: 'a@b.com', name: 'A', connectedAt: 1 });
    await updateCloudSyncSettings({ enabled: true });
    await updateSyncMeta({
      lastSyncTime: 12345,
      folderId: 'alice-folder',
      fileId: 'alice-file',
      folderUrl: 'https://drive.google.com/drive/folders/alice-folder',
      remoteMd5: 'd41d8cd98f00b204e9800998ecf8427e',
      lastUploadedHash: 'abc',
      authExpired: true,
      failureCount: 3,
      nextAttemptAt: Date.now() + 60_000,
    });
    await env.chromeMock.alarms.create(DRIVE_SYNC_ALARM, { periodInMinutes: 5 });
    await env.chromeMock.alarms.create(DRIVE_SYNC_SOON_ALARM, { when: Date.now() + 30_000 });

    await signOutGoogle();

    expect(await getGoogleProfile()).toBeNull();
    const meta = await getSyncMeta();
    expect(meta.folderId).toBeUndefined();
    expect(meta.fileId).toBeUndefined();
    expect(meta.remoteMd5).toBeUndefined();
    expect(meta.lastUploadedHash).toBeUndefined();
    expect(meta.nextAttemptAt).toBeUndefined();
    expect(env.alarms.has(DRIVE_SYNC_ALARM)).toBe(false);
    expect(env.alarms.has(DRIVE_SYNC_SOON_ALARM)).toBe(false);
  });
});
