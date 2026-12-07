import { type GoogleUserProfile, STORAGE_KEY_TOKEN } from './types';
import {
  clearSyncAccountMeta,
  getCloudSyncSettings,
  getGoogleProfile,
  setGoogleProfile,
  updateCloudSyncSettings,
} from './storage';
import { setSyncStatus } from './status';
import { withSignInLock } from './lock';
import {
  DRIVE_SYNC_ALARM,
  DRIVE_SYNC_SOON_ALARM,
  ensureDriveSyncAlarm,
} from './alarm';
import { AuthExpiredError, fetchWithTimeout, withTimeout } from './http';
import { syncNow } from './sync';

export const WEB_OAUTH_CLIENT_ID =
  '406048483721-mpfdo15c5v7ras28kovgurkcoiqbq1l4.apps.googleusercontent.com';

const NATIVE_NON_INTERACTIVE_TIMEOUT_MS = 10_000;
const NATIVE_INTERACTIVE_TIMEOUT_MS = 60_000;
const WEB_NON_INTERACTIVE_TIMEOUT_MS = 20_000;
const WEB_INTERACTIVE_TIMEOUT_MS = 120_000;

interface CachedOAuthToken {
  token: string;
  expiresAt: number;
}

type ExtendedWebAuthFlowOptions = chrome.identity.WebAuthFlowOptions & {
  abortOnLoadForNonInteractive?: boolean;
  timeoutMsForNonInteractive?: number;
};

const INTERACTION_ERROR_CODES = new Set([
  'interaction_required',
  'login_required',
  'consent_required',
  'account_selection_required',
  'access_denied',
]);

async function getCachedWebAuthToken(): Promise<string | null> {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY_TOKEN);
    const raw = stored?.[STORAGE_KEY_TOKEN];
    if (!raw) return null;
    if (
      typeof raw === 'object' &&
      typeof (raw as CachedOAuthToken).token === 'string' &&
      typeof (raw as CachedOAuthToken).expiresAt === 'number'
    ) {
      if ((raw as CachedOAuthToken).expiresAt > Date.now()) {
        return (raw as CachedOAuthToken).token;
      }
    }
    await chrome.storage.local.remove([STORAGE_KEY_TOKEN]);
  } catch {}
  return null;
}

export async function invalidateAuthToken(token?: string): Promise<void> {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY_TOKEN);
    const raw = stored?.[STORAGE_KEY_TOKEN];
    const storedToken =
      typeof raw === 'object' && raw !== null ? (raw as CachedOAuthToken).token : undefined;
    const tokenToRemove = token || storedToken;
    if (tokenToRemove && chrome?.identity?.removeCachedAuthToken) {
      await new Promise<void>((resolve) => {
        chrome.identity.removeCachedAuthToken({ token: tokenToRemove }, () => resolve());
      });
    }
  } catch (e) {
    console.warn('[SpaceTabs] Failed to remove cached auth token:', e);
  }
  try {
    await chrome.storage.local.remove([STORAGE_KEY_TOKEN]);
  } catch {}
}

/**
 * Detects whether the current environment is strictly official Google Chrome (which supports native GAIA getAuthToken)
 * or an alternative/privacy Chromium browser (Brave, Vivaldi, Helium, Edge, Opera, Arc) which uses WebAuthFlow.
 */
async function isOfficialGoogleChrome(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined') return false;

    if ((navigator as any)?.brave && typeof (navigator as any).brave.isBrave === 'function') {
      const isBrave = await (navigator as any).brave.isBrave();
      if (isBrave) return false;
    }

    if (
      (typeof window !== 'undefined' && (window as any).vivaldi) ||
      navigator.userAgent?.includes('Vivaldi')
    ) {
      return false;
    }

    const ua = navigator.userAgent || '';
    if (
      ua.includes('Edg/') ||
      ua.includes('OPR/') ||
      (typeof window !== 'undefined' && (window as any).opr)
    ) {
      return false;
    }

    const brands = (navigator as any)?.userAgentData?.brands;
    if (Array.isArray(brands)) {
      return brands.some((b: any) => b.brand === 'Google Chrome');
    }

    if ('vendor' in navigator && navigator.vendor) {
      return navigator.vendor === 'Google Inc.';
    }
    return ua.includes('Chrome/');
  } catch {
    return false;
  }
}

async function requestNativeChromeToken(interactive: boolean): Promise<string> {
  const nativeTokenPromise = new Promise<string>((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (res) => {
      const token = typeof res === 'string' ? res : (res as any)?.token;
      if (chrome.runtime.lastError || !token) {
        return reject(
          new Error(chrome.runtime.lastError?.message || 'No token returned from getAuthToken')
        );
      }
      resolve(token);
    });
  });

  return withTimeout(
    nativeTokenPromise,
    interactive ? NATIVE_INTERACTIVE_TIMEOUT_MS : NATIVE_NON_INTERACTIVE_TIMEOUT_MS,
    'Chrome identity getAuthToken'
  );
}

function isUnpackedClientIdMismatch(message: string): boolean {
  return /bad client id|invalid.*client|client_id|custom.*scheme/i.test(message);
}

function isInteractionRequiredMessage(message: string): boolean {
  return /not granted|revoked|interaction required|sign[- ]?in|authorization page could not be loaded|user did not approve/i.test(
    message
  );
}

/**
 * Builds the OAuth2 implicit URL. Non-interactive background renewals include
 * `prompt=none` and `login_hint` so Brave / Edge / Vivaldi / Arc can refresh silently.
 */
export function buildWebOAuthUrl(
  clientId: string,
  redirectUri: string,
  interactive: boolean,
  loginHintEmail?: string
): string {
  const scopes = encodeURIComponent(
    'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email'
  );
  let authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(
    clientId
  )}&response_type=token&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scopes}`;

  if (!interactive) {
    authUrl += '&prompt=none';
    if (loginHintEmail && loginHintEmail.includes('@')) {
      authUrl += `&login_hint=${encodeURIComponent(loginHintEmail.trim())}`;
    }
  }
  return authUrl;
}

/**
 * Universal Chrome Identity & WebAuthFlow token retriever.
 */
export async function getAuthToken(interactive = true): Promise<string> {
  const settings = await getCloudSyncSettings();
  const customClientId = settings.customClientId?.trim();

  if (customClientId) {
    return getWebFlowTokenWithSilentFirst(customClientId, interactive);
  }

  const isChrome = await isOfficialGoogleChrome();
  if (isChrome && typeof chrome?.identity?.getAuthToken === 'function') {
    try {
      if (interactive) {
        try {
          return await requestNativeChromeToken(false);
        } catch {
          return await requestNativeChromeToken(true);
        }
      }
      return await requestNativeChromeToken(false);
    } catch (err: any) {
      const msg = String(err?.message || '');
      // Only fall back to WEB_OAUTH_CLIENT_ID on unpacked extension builds whose ID
      // does not match the Chrome Web Store manifest oauth2 client_id.
      if (!isUnpackedClientIdMismatch(msg)) {
        if (!interactive && isInteractionRequiredMessage(msg)) {
          throw new AuthExpiredError();
        }
        throw err;
      }
    }
  }

  return getWebFlowTokenWithSilentFirst(WEB_OAUTH_CLIENT_ID, interactive);
}

async function getWebFlowTokenWithSilentFirst(
  clientId: string,
  interactive: boolean
): Promise<string> {
  const cached = await getCachedWebAuthToken();
  if (cached) return cached;

  if (interactive) {
    try {
      return await launchCustomOAuthFlow(clientId, false);
    } catch {
      return launchCustomOAuthFlow(clientId, true);
    }
  }

  return launchCustomOAuthFlow(clientId, false);
}

/**
 * Runs an authenticated Drive operation with automatic token invalidation and single-retry on HTTP 401.
 */
export async function runWithAuthRetry<T>(
  operation: (token: string) => Promise<T>,
  interactive = false
): Promise<T> {
  let token = await getAuthToken(interactive);
  try {
    return await operation(token);
  } catch (err: any) {
    if (err?.status === 401 || (typeof err?.message === 'string' && err.message.includes('401'))) {
      console.warn('[SpaceTabs] 401 Unauthorized encountered. Invalidating token and retrying...');
      await invalidateAuthToken(token);
      token = await getAuthToken(interactive);
      return await operation(token);
    }
    throw err;
  }
}

/**
 * WebAuthFlow for Brave / Edge / Vivaldi / Opera / Arc and custom client IDs.
 */
async function launchCustomOAuthFlow(clientId: string, interactive: boolean): Promise<string> {
  const redirectUri = chrome.identity.getRedirectURL();
  const profile = interactive ? null : await getGoogleProfile();
  const authUrl = buildWebOAuthUrl(clientId, redirectUri, interactive, profile?.email);

  const flowOptions: ExtendedWebAuthFlowOptions = interactive
    ? { url: authUrl, interactive: true }
    : {
        url: authUrl,
        interactive: false,
        abortOnLoadForNonInteractive: false,
        timeoutMsForNonInteractive: 15_000,
      };

  const flowPromise = new Promise<string>((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(flowOptions, (redirectUrl) => {
      if (chrome.runtime.lastError) {
        const msg = chrome.runtime.lastError.message || 'OAuth WebFlow error';
        if (!interactive && isInteractionRequiredMessage(msg)) {
          return reject(new AuthExpiredError());
        }
        return reject(new Error(msg));
      }
      if (!redirectUrl) {
        return reject(
          !interactive
            ? new AuthExpiredError()
            : new Error('OAuth flow was cancelled or returned empty URL')
        );
      }
      try {
        const url = new URL(redirectUrl);
        const hashParams = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : url.hash);
        const oauthError = hashParams.get('error') || url.searchParams.get('error');
        if (oauthError) {
          if (!interactive && INTERACTION_ERROR_CODES.has(oauthError)) {
            return reject(new AuthExpiredError());
          }
          return reject(new Error(`Google OAuth error: ${oauthError}`));
        }

        const token = hashParams.get('access_token');
        const expiresInRaw = Number(hashParams.get('expires_in') || '3600');
        const expiresInSec =
          Number.isFinite(expiresInRaw) && expiresInRaw > 0 ? expiresInRaw : 3600;
        if (token) {
          const cachedPayload: CachedOAuthToken = {
            token,
            expiresAt: Date.now() + Math.max(60, expiresInSec - 60) * 1000,
          };
          chrome.storage.local
            .set({ [STORAGE_KEY_TOKEN]: cachedPayload })
            .catch(() => {})
            .finally(() => resolve(token));
        } else {
          reject(
            !interactive
              ? new AuthExpiredError()
              : new Error('No access_token found in OAuth redirect callback')
          );
        }
      } catch (err: any) {
        reject(new Error(`Failed to parse OAuth redirect URL: ${err.message}`));
      }
    });
  });

  try {
    return await withTimeout(
      flowPromise,
      interactive ? WEB_INTERACTIVE_TIMEOUT_MS : WEB_NON_INTERACTIVE_TIMEOUT_MS,
      'Google OAuth flow'
    );
  } catch (err: any) {
    if (!interactive && !(err instanceof AuthExpiredError) && /timed out/i.test(err?.message || '')) {
      throw new AuthExpiredError();
    }
    throw err;
  }
}

/**
 * Signs in with Google account, stores profile, configures periodic sync, and performs initial sync.
 */
export async function signInWithGoogle(
  interactive = true
): Promise<{ success: boolean; profile?: GoogleUserProfile; error?: string }> {
  return withSignInLock(async () => {
    try {
      await setSyncStatus('syncing');
      const token = await getAuthToken(interactive);

      let profile: GoogleUserProfile = {
        id: 'google_user',
        email: 'Google Account',
        name: 'Google User',
        connectedAt: Date.now(),
      };

      try {
        const response = await fetchWithTimeout(
          'https://www.googleapis.com/oauth2/v2/userinfo',
          { headers: { Authorization: `Bearer ${token}` } },
          15_000
        );
        if (response.ok) {
          const data = await response.json();
          profile = {
            id: data.id || profile.id,
            email: data.email || profile.email,
            name: data.name || data.email?.split('@')[0] || profile.name,
            picture: data.picture,
            connectedAt: Date.now(),
          };
        }
      } catch (e) {
        console.warn('Could not fetch userinfo, using fallback profile info:', e);
      }

      await setGoogleProfile(profile);
      const updatedSettings = await updateCloudSyncSettings({ enabled: true });
      await ensureDriveSyncAlarm({
        force: true,
        intervalMinutes: updatedSettings.syncIntervalMinutes,
      });

      await syncNow({ interactive: false, trigger: 'signin' }).catch((e) =>
        console.warn('Initial Drive sync error:', e)
      );

      return { success: true, profile };
    } catch (err: any) {
      const errorMsg = err?.message || 'Google sign-in failed';
      await setSyncStatus('error', errorMsg);
      return { success: false, error: errorMsg };
    }
  });
}

/**
 * Signs out and disconnects Google Drive sync, clearing all account-bound metadata.
 */
export async function signOutGoogle(): Promise<void> {
  await invalidateAuthToken();
  await setGoogleProfile(null);
  await updateCloudSyncSettings({ enabled: false });
  await clearSyncAccountMeta();

  if (chrome?.alarms) {
    await chrome.alarms.clear(DRIVE_SYNC_ALARM).catch(() => {});
    await chrome.alarms.clear(DRIVE_SYNC_SOON_ALARM).catch(() => {});
  }
}
