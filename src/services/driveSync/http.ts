export const DEFAULT_FETCH_TIMEOUT_MS = 25_000;
export const SYNC_OPERATION_TIMEOUT_MS = 90_000;

export class DriveHttpError extends Error {
  status: number;
  reason?: string;

  constructor(action: string, status: number, reason?: string, detail?: string) {
    const suffix = detail ? ` (${detail})` : reason ? ` (${reason})` : '';
    super(`${action}: HTTP ${status}${suffix}`);
    this.name = 'DriveHttpError';
    this.status = status;
    this.reason = reason;
  }
}

export class AuthExpiredError extends Error {
  constructor(
    message = 'Google Drive session expired — click Reconnect & Sync to continue.'
  ) {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

/**
 * Wrapper around fetch() that aborts stalled sockets after `timeoutMs`
 * so a hung connection can never hold the cross-context sync lock indefinitely.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError' || controller.signal.aborted) {
      throw new Error(`Google Drive request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Races an async operation against a hard deadline, cleaning up the timer on settle.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const RATE_LIMIT_REASONS = new Set([
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'quotaExceeded',
  'sharingRateLimitExceeded',
]);

/**
 * True when Google Drive responded with a rate-limit (429 / 403 usageLimits) or 5xx error
 * that warrants exponential backoff.
 */
export function isRateLimitOrServerError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: number }).status;
  const reason = (err as { reason?: string }).reason;
  if (status === 429) return true;
  if (typeof status === 'number' && status >= 500 && status < 600) return true;
  if (status === 403 && reason && RATE_LIMIT_REASONS.has(reason)) return true;
  return false;
}

/**
 * Computes exponential backoff (2m -> 4m -> 8m -> 16m -> 32m -> 60m cap) with ±20% jitter.
 */
export function computeBackoffDelayMs(
  failureCount: number,
  randomFn: () => number = Math.random
): number {
  const step = Math.max(1, failureCount);
  const baseMinutes = Math.min(Math.pow(2, step), 60);
  const jitter = 0.8 + randomFn() * 0.4;
  return Math.round(baseMinutes * 60_000 * jitter);
}
