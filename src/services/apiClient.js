import { API_BASE_URL, CLIENT_PLATFORM, REQUEST_TIMEOUT_MS } from '../config/env';
import {
  clearGuestSecret,
  clearTokensOnly,
  getSession,
  saveSessionPatch,
  wipeAllSessionData,
} from './secureStorage';

function decodeBase64Url(segment) {
  try {
    const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    if (typeof global !== 'undefined' && typeof global.atob === 'function') {
      return global.atob(b64 + pad);
    }
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    const str = b64 + pad;
    let out = '';
    for (let i = 0; i < str.length; i += 4) {
      const e1 = chars.indexOf(str[i]);
      const e2 = chars.indexOf(str[i + 1]);
      const e3 = chars.indexOf(str[i + 2]);
      const e4 = chars.indexOf(str[i + 3]);
      if (e1 < 0 || e2 < 0) return null;
      const n = e1 * 262144 + e2 * 4096 + (e3 === 64 ? 0 : e3) * 64 + (e4 === 64 ? 0 : e4);
      out += String.fromCharCode(Math.floor(n / 65536) % 256);
      if (e3 !== 64 && e3 >= 0) out += String.fromCharCode(Math.floor(n / 256) % 256);
      if (e4 !== 64 && e4 >= 0) out += String.fromCharCode(n % 256);
    }
    return out;
  } catch {
    return null;
  }
}

/** Never send a REFRESH JWT in the Authorization header. */
export function isRefreshJwt(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const decoded = decodeBase64Url(parts[1]);
  if (!decoded) return false;
  try {
    const payload = JSON.parse(decoded);
    return payload?.type === 'REFRESH';
  } catch {
    return false;
  }
}

export class ApiError extends Error {
  constructor({ status, error, message, path, data }) {
    super(message || error || `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.error = error || 'Request Failed';
    this.message = message || error || `HTTP ${status}`;
    this.path = path;
    this.data = data;
  }
}

let refreshPromise = null;
let sessionCallbacks = {
  onTokensUpdated: null,
  onGuestAccessRestricted: null,
  onAccountUnavailable: null,
  onSessionExpired: null,
};

export function registerApiCallbacks(callbacks) {
  sessionCallbacks = { ...sessionCallbacks, ...callbacks };
}

async function fetchWithTimeout(url, options = {}) {
  const { signal: externalSignal, ...fetchOpts } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else if (typeof externalSignal.addEventListener === 'function') {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  try {
    return await fetch(url, {
      ...fetchOpts,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    if (externalSignal && typeof externalSignal.removeEventListener === 'function') {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function parseErrorResponse(res) {
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return new ApiError({
    status: res.status,
    error: json?.error || (res.status === 429 ? 'Too Many Requests' : res.statusText || 'Error'),
    message: json?.message || json?.error || text || `Request failed with status ${res.status}`,
    path: json?.path,
    data: json,
  });
}

async function rawJsonPost(path, body, accessToken, opts = {}) {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : {};
}

async function rawTextPost(path, body, accessToken, opts = {}) {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return res.text();
}

function isDefinitiveTokenRejection(err) {
  if (!(err instanceof ApiError) || !err.data) return false;
  if (err.status === 401) return true;
  return (
    err.status === 403 &&
    (err.error === 'Invalid Refresh Token' || err.error === 'Invalid Token Type')
  );
}

/**
 * Single-flight refresh queue.
 * Refresh tokens rotate on every use and invalidate the previous token in Redis,
 * so concurrent 401s MUST share one in-flight `REFRESH_TOKEN` call.
 *
 * If refresh fails with a confirmed backend token rejection and the user is a GUEST
 * with stored `installationId` + `guestSecret`, automatically falls back to `GUEST_LOGIN` restore.
 * Transient network/proxy errors never wipe a valid session.
 */
export async function refreshOrRestoreSingleFlight() {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const session = await getSession();
    let terminalAuthFailure = null;

    // 1) Try REFRESH_TOKEN if we have one
    if (session.refreshToken) {
      try {
        const res = await rawJsonPost('/auth', {
          requestType: 'REFRESH_TOKEN',
          refreshToken: session.refreshToken,
        });
        const updated = await saveSessionPatch({
          accessToken: res.accessToken,
          refreshToken: res.refreshToken,
          userId: res.userId ?? session.userId,
          accountType: res.accountType ?? session.accountType,
          ...(res.accountType === 'REGISTERED' ? { guestSecret: null } : {}),
        });
        sessionCallbacks.onTokensUpdated?.(updated);
        return updated.accessToken;
      } catch (err) {
        if (err instanceof ApiError && err.error === 'Account Unavailable') {
          await wipeAllSessionData();
          sessionCallbacks.onAccountUnavailable?.(err);
          throw err;
        }
        // Only fall back / clear on confirmed JSON token rejection — never on transient network/5xx/proxy errors
        if (!isDefinitiveTokenRejection(err)) {
          throw err;
        }
        terminalAuthFailure = err;
      }
    }

    // 2) Fallback: Restore GUEST session using installationId + guestSecret
    if (session.accountType === 'GUEST' && session.installationId && session.guestSecret) {
      try {
        const restored = await rawJsonPost('/auth', {
          requestType: 'GUEST_LOGIN',
          installationId: session.installationId,
          guestSecret: session.guestSecret,
          platform: CLIENT_PLATFORM,
        });
        const updated = await saveSessionPatch({
          accessToken: restored.accessToken,
          refreshToken: restored.refreshToken,
          userId: restored.userId ?? session.userId,
          accountType: restored.accountType ?? 'GUEST',
        });
        sessionCallbacks.onTokensUpdated?.(updated);
        return updated.accessToken;
      } catch (restoreErr) {
        if (restoreErr instanceof ApiError && restoreErr.error === 'Account Unavailable') {
          await wipeAllSessionData();
          sessionCallbacks.onAccountUnavailable?.(restoreErr);
          throw restoreErr;
        }
        if (restoreErr instanceof ApiError && restoreErr.error === 'Invalid Guest Credentials') {
          await clearGuestSecret();
          await clearTokensOnly();
          sessionCallbacks.onSessionExpired?.(restoreErr);
          throw restoreErr;
        }
        if (!isDefinitiveTokenRejection(restoreErr)) {
          throw restoreErr;
        }
        await clearTokensOnly();
        sessionCallbacks.onSessionExpired?.(restoreErr);
        throw restoreErr;
      }
    }

    // Only expire session & redirect to sign-in when server confirmed refresh/session invalidation (or missing creds)
    if (terminalAuthFailure || (!session.refreshToken && !session.accessToken)) {
      await clearTokensOnly();
      const expiredErr = terminalAuthFailure ?? new ApiError({
        status: 401,
        error: 'Session Expired',
        message: 'Please sign in again to continue.',
      });
      sessionCallbacks.onSessionExpired?.(expiredErr);
      throw expiredErr;
    }

    throw new ApiError({
      status: 503,
      error: 'Network Error',
      message: 'Temporary connection issue.',
    });
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

async function handleTerminalAuthError(err, suppressGuestPrompt) {
  if (err.status === 403 && [err.error, err.message].includes('Account Unavailable')) {
    await wipeAllSessionData();
    sessionCallbacks.onAccountUnavailable?.(err);
    throw err;
  }

  if (
    err.status === 403 &&
    (err.error === 'Invalid Refresh Token' || err.error === 'Invalid Token Type')
  ) {
    await clearTokensOnly();
    sessionCallbacks.onSessionExpired?.(err);
    throw err;
  }

  if (err.status === 404 && [err.error, err.message].includes('USER NOT FOUND')) {
    // Guest credentials would otherwise restore the deleted user on startup.
    await wipeAllSessionData();
    sessionCallbacks.onSessionExpired?.(err);
    throw err;
  }

  if (err.status === 404 && err.error === 'Email Not Found') {
    await clearTokensOnly();
    sessionCallbacks.onSessionExpired?.(err);
    throw err;
  }

  if (err.status === 403 && err.error === 'Guest Access Restricted') {
    if (!suppressGuestPrompt) {
      sessionCallbacks.onGuestAccessRestricted?.(err);
    }
    throw err;
  }
}

/**
 * Executes an authenticated request (`json` or `text` response) with automatic
 * 401 single-flight token refresh & replay, plus centralized 403/404/429 handling.
 */
export async function authorizedPost(
  path,
  body,
  { responseType = 'json', suppressGuestPrompt = false, signal = undefined } = {},
) {
  const session = await getSession();
  let token = session.accessToken;

  if (!token || isRefreshJwt(token)) {
    token = await refreshOrRestoreSingleFlight();
  }

  const execute = (tok) =>
    responseType === 'text'
      ? rawTextPost(path, body, tok, { signal })
      : rawJsonPost(path, body, tok, { signal });

  try {
    return await execute(token);
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;

    if (err.status === 401) {
      if (err.error === 'Invalid Guest Credentials') {
        await clearGuestSecret();
        await clearTokensOnly();
        sessionCallbacks.onSessionExpired?.(err);
        throw err;
      }
      const newToken = await refreshOrRestoreSingleFlight();
      try {
        return await execute(newToken);
      } catch (replayErr) {
        if (replayErr instanceof ApiError) {
          if (replayErr.status === 401 && replayErr.data) {
            await clearTokensOnly();
            sessionCallbacks.onSessionExpired?.(replayErr);
            throw replayErr;
          }
          await handleTerminalAuthError(replayErr, suppressGuestPrompt);
        }
        throw replayErr;
      }
    }

    await handleTerminalAuthError(err, suppressGuestPrompt);

    throw err;
  }
}

export async function publicPost(path, body) {
  return rawJsonPost(path, body, null);
}

