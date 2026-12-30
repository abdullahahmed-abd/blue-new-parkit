// PS D: \ParkitRN > npx react - native run - android
// npm error code ENOSPC
// npm error syscall write
// npm error errno - 4055
// npm error nospc ENOSPC: no space left on device, write
// npm error nospc There appears to be insufficient space on your system to finish.
// npm error nospc Clear up some disk space and try again.
// npm error A complete log of this run can be found in: C: \Users\HP\AppData\Local\npm - cache\_logs\2026 - 12-02T07_11_32_674Z - debug - 0.log
import { Linking, NativeModules, Platform } from 'react-native';
import { API_BASE_URL, LOGIN_FAILURE_URL, LOGIN_SUCCESS_URL } from '../config/env';
import { generateUuidV4, UUID_V4_REGEX } from '../lib/uuid';
import { ApiError, refreshOrRestoreSingleFlight } from './apiClient';
import {
  authGoogleLinkInit,
  authGuestCreate,
  authGuestRestore,
  authLogout,
} from './parkitApi';
import {
  clearGuestSecret,
  clearTokensOnly,
  ensureFreshInstallIntegrity,
  getSession,
  saveSessionPatch,
  wipeAllSessionData,
} from './secureStorage';

function parseQueryParams(url) {
  const queryStart = url.indexOf('?');
  if (queryStart < 0) return {};
  const queryString = url.slice(queryStart + 1).split('#')[0];
  const params = {};
  for (const part of queryString.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    const key = eqIdx >= 0 ? part.slice(0, eqIdx) : part;
    const rawVal = eqIdx >= 0 ? part.slice(eqIdx + 1) : '';
    try {
      params[decodeURIComponent(key)] = decodeURIComponent(rawVal.replace(/\+/g, ' '));
    } catch {
      params[key] = rawVal;
    }
  }
  return params;
}

/**
 * Opens Google OAuth URL in Chrome Custom Tabs (Android) or system Safari/browser (iOS),
 * never an embedded WebView (Google blocks OAuth inside embedded WebViews).
 */
export async function openAuthUrl(url) {
  if (Platform.OS === 'android' && NativeModules.AuthBrowser?.openUrl) {
    try {
      await NativeModules.AuthBrowser.openUrl(url);
      return;
    } catch {
      // fall through to Linking.openURL
    }
  }
  await Linking.openURL(url);
}

/** Ensures a valid 36-char UUID v4 installationId exists in secure storage. */
export async function ensureInstallationId() {
  const session = await getSession();
  if (session.installationId && UUID_V4_REGEX.test(session.installationId)) {
    return session.installationId;
  }
  const installationId = generateUuidV4();
  await saveSessionPatch({ installationId });
  return installationId;
}

/**
 * Creates a new Guest account or restores an existing Guest session if `guestSecret`
 * is already stored for this installation. Never discards `guestSecret` silently.
 */
export async function loginOrRestoreGuest() {
  const current = await getSession();
  const installationId = await ensureInstallationId();

  if (current.guestSecret) {
    try {
      const restored = await authGuestRestore(installationId, current.guestSecret);
      return saveSessionPatch({
        installationId,
        accessToken: restored.accessToken,
        refreshToken: restored.refreshToken,
        userId: restored.userId,
        accountType: restored.accountType ?? 'GUEST',
      });
    } catch (err) {
      if (err instanceof ApiError && err.error === 'Invalid Guest Credentials') {
        await clearGuestSecret();
        await clearTokensOnly();
      }
      throw err;
    }
  }

  const created = await authGuestCreate(installationId);
  return saveSessionPatch({
    installationId,
    guestSecret: created.guestSecret ?? null,
    accessToken: created.accessToken,
    refreshToken: created.refreshToken,
    userId: created.userId,
    accountType: created.accountType ?? 'GUEST',
  });
}

/** Normal Google Sign-In (`GET /parkit-api/google` without `linkState`). */
export async function startNormalGoogleLogin() {
  await openAuthUrl(`${API_BASE_URL}/google`);
}

/**
 * 2-Step Guest-to-Google Upgrade Flow:
 * Step 1: `POST /auth` (`GOOGLE_LINK_INIT`) -> one-time `linkState` (5 min TTL)
 * Step 2: Open `GET /google?linkState=...` in Chrome Custom Tabs / Safari
 */
export async function startGuestGoogleUpgrade() {
  const session = await getSession();
  if (session.accountType === 'REGISTERED') {
    throw new ApiError({
      status: 400,
      error: 'Invalid Auth Request',
      message: 'This account is already linked with Google.',
    });
  }
  const initRes = await authGoogleLinkInit();
  if (!initRes?.linkState) {
    throw new ApiError({
      status: 500,
      error: 'Invalid Link Response',
      message: 'Backend did not return a linkState.',
    });
  }
  const url = `${API_BASE_URL}/google?linkState=${encodeURIComponent(initRes.linkState)}`;
  await openAuthUrl(url);
  return initRes;
}

/**
 * Parses `parkit://login-success` and `parkit://login-failure` deep links.
 * Returns `{ kind: 'success', session } | { kind: 'failure', errorCode } | null`.
 */
export async function processAuthDeepLink(url) {
  if (!url || typeof url !== 'string') return null;

  if (url.startsWith(LOGIN_SUCCESS_URL)) {
    const params = parseQueryParams(url);
    const { accessToken, refreshToken, userId, accountType } = params;
    if (!accessToken || !refreshToken) {
      return { kind: 'failure', errorCode: 'INVALID_LINK_REQUEST' };
    }
    const normalizedType = accountType === 'REGISTERED' ? 'REGISTERED' : 'GUEST';
    const session = await saveSessionPatch({
      accessToken,
      refreshToken,
      userId: userId || null,
      accountType: normalizedType,
      // Critical rule: when upgraded to REGISTERED, delete guestSecret immediately
      ...(normalizedType === 'REGISTERED' ? { guestSecret: null } : {}),
    });
    return { kind: 'success', session };
  }

  if (url.startsWith(LOGIN_FAILURE_URL)) {
    const params = parseQueryParams(url);
    return {
      kind: 'failure',
      errorCode: params.error || 'INVALID_LINK_REQUEST',
    };
  }

  return null;
}

/**
 * Logs out from backend (best-effort) and immediately wipes local accessToken & refreshToken.
 * If `deleteAccount` is true, wipes the entire session including `guestSecret` and `installationId`.
 */
export async function logoutSession({ deleteAccount = false } = {}) {
  const session = await getSession();
  if (session.accessToken) {
    try {
      await authLogout();
    } catch {
      // Backend logout is best-effort; local tokens must always be cleared immediately.
    }
  }
  if (deleteAccount) {
    return wipeAllSessionData();
  }
  return saveSessionPatch({
    accessToken: null,
    refreshToken: null,
    setupComplete: false,
    ...(session.accountType === 'REGISTERED' ? { userId: null, accountType: null } : {}),
  });
}

/**
 * Runs on app launch:
 * 1) Checks install marker -> if app was deleted & reinstalled, wipes orphaned Keychain data.
 * 2) Restores existing GUEST or REGISTERED session (refreshing/restoring tokens if possible).
 * 3) Returns `{ isFreshInstall, restored, session }`.
 */
export async function bootstrapSession() {
  const isFreshInstall = await ensureFreshInstallIntegrity();
  if (isFreshInstall) {
    return { isFreshInstall: true, restored: false, session: await getSession() };
  }

  const session = await getSession();
  const hasGuestCreds =
    session.accountType === 'GUEST' && Boolean(session.installationId && session.guestSecret);
  const hasRegisteredCreds =
    session.accountType === 'REGISTERED' && Boolean(session.accessToken || session.refreshToken);
  const hasTokens = Boolean(session.accessToken || session.refreshToken);

  if (!hasGuestCreds && !hasRegisteredCreds && !hasTokens) {
    return { isFreshInstall: false, restored: false, session };
  }

  // Try refreshing / restoring tokens silently in background or verifying session
  if (!session.accessToken && (session.refreshToken || hasGuestCreds)) {
    try {
      await refreshOrRestoreSingleFlight();
    } catch {
      // Even if offline at boot, if we have cached session identity we still allow opening map
    }
  }

  const latest = await getSession();
  const restored = Boolean(
    latest.accessToken || latest.refreshToken || (latest.accountType === 'GUEST' && latest.guestSecret),
  );
  return { isFreshInstall: false, restored, session: latest };
}

