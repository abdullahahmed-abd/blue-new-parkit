import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { APP_INSTALL_MARKER_KEY } from '../config/env';

const KEYCHAIN_SERVICE = 'com.parkitrn.session';
const KEYCHAIN_USERNAME = 'parkit_auth';
const SESSION_BACKUP_KEY = '@parkit/session_backup_v1';

const EMPTY_SESSION = {
  installationId: null,
  guestSecret: null,
  accessToken: null,
  refreshToken: null,
  userId: null,
  accountType: null, // 'GUEST' | 'REGISTERED' | null
  vehicleType: null, // 'MICRO' | 'SEDAN' | 'PICKUP' | 'SUV' | null
  parkedStreet: null, // { latitude, longitude, street } for the current PARK only
  setupComplete: false,
  reportedSlotIds: [],
  lastGps: null,
  pinnedPlaceIds: null,
};

let memoryCache = null;

async function readKeychainRaw() {
  let keychainSession = null;
  try {
    const creds = await Keychain.getGenericPassword({ service: KEYCHAIN_SERVICE });
    if (creds && creds.password) {
      keychainSession = { ...EMPTY_SESSION, ...JSON.parse(creds.password) };
    }
  } catch {
    keychainSession = null;
  }

  let backupSession = null;
  try {
    const rawBackup = await AsyncStorage.getItem(SESSION_BACKUP_KEY);
    if (rawBackup) {
      backupSession = { ...EMPTY_SESSION, ...JSON.parse(rawBackup) };
    }
  } catch {
    backupSession = null;
  }

  // Prefer Keychain when populated; fall back to AsyncStorage backup if Android Keystore fails/drops on restart
  if (keychainSession && (keychainSession.accessToken || keychainSession.refreshToken || keychainSession.guestSecret || keychainSession.userId)) {
    return keychainSession;
  }
  if (backupSession && (backupSession.accessToken || backupSession.refreshToken || backupSession.guestSecret || backupSession.userId)) {
    return backupSession;
  }
  return keychainSession ?? backupSession ?? { ...EMPTY_SESSION };
}

async function writeKeychainRaw(session) {
  const payload = { ...EMPTY_SESSION, ...session };
  memoryCache = payload;
  const serialized = JSON.stringify(payload);
  try {
    await Keychain.setGenericPassword(KEYCHAIN_USERNAME, serialized, {
      service: KEYCHAIN_SERVICE,
      accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  } catch {
    // fallback still persists via AsyncStorage backup below
  }
  try {
    await AsyncStorage.setItem(SESSION_BACKUP_KEY, serialized);
    if (payload.accessToken || payload.refreshToken || payload.guestSecret) {
      await AsyncStorage.setItem(APP_INSTALL_MARKER_KEY, '1');
    }
  } catch {
    // ignore storage write error
  }
  return payload;
}

/**
 * Ensures guest & auth credentials in Keychain/Keystore are wiped when the user
 * deletes/uninstalls the app (AsyncStorage is always cleared by OS on uninstall,
 * whereas iOS Keychain can persist across reinstalls).
 */
export async function ensureFreshInstallIntegrity() {
  try {
    const [marker, backup] = await Promise.all([
      AsyncStorage.getItem(APP_INSTALL_MARKER_KEY),
      AsyncStorage.getItem(SESSION_BACKUP_KEY),
    ]);
    if (!marker && !backup) {
      await Keychain.resetGenericPassword({ service: KEYCHAIN_SERVICE });
      memoryCache = { ...EMPTY_SESSION };
      await AsyncStorage.setItem(APP_INSTALL_MARKER_KEY, '1');
      return true; // fresh install or reinstalled after deletion
    }
    if (!marker && backup) {
      await AsyncStorage.setItem(APP_INSTALL_MARKER_KEY, '1');
    }
    return false;
  } catch {
    return false;
  }
}

export async function getSession() {
  if (memoryCache) return memoryCache;
  memoryCache = await readKeychainRaw();
  return memoryCache;
}

export async function saveSessionPatch(patch) {
  const current = await getSession();
  const changedUser = patch.userId !== undefined && patch.userId !== current.userId;
  return writeKeychainRaw({
    ...current,
    ...(changedUser ? { vehicleType: null, parkedStreet: null } : {}),
    ...patch,
  });
}

export async function saveParkedStreet(userId, parkedStreet) {
  const current = await getSession();
  if (current.userId !== userId || (!parkedStreet && !current.parkedStreet)) return;
  await writeKeychainRaw({ ...current, parkedStreet });
}

export async function clearGuestSecret() {
  return saveSessionPatch({ guestSecret: null });
}

export async function clearTokensOnly() {
  return saveSessionPatch({
    accessToken: null,
    refreshToken: null,
  });
}

export async function addReportedSlotId(slotId) {
  if (!slotId) return;
  const current = await getSession();
  const list = Array.isArray(current.reportedSlotIds) ? current.reportedSlotIds : [];
  if (!list.includes(slotId)) {
    await saveSessionPatch({ reportedSlotIds: [...list, slotId] });
  }
}

export async function wipeAllSessionData() {
  memoryCache = { ...EMPTY_SESSION };
  try {
    await Keychain.resetGenericPassword({ service: KEYCHAIN_SERVICE });
  } catch {
    // fallback overwrite if reset fails
    await writeKeychainRaw({ ...EMPTY_SESSION });
  }
  try {
    await AsyncStorage.removeItem(SESSION_BACKUP_KEY);
  } catch {
    // ignore storage removal error
  }
  return { ...EMPTY_SESSION };
}

