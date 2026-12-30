import { CLIENT_PLATFORM } from '../config/env';
import { UUID_V4_REGEX } from '../lib/uuid';
import { ApiError, authorizedPost, publicPost } from './apiClient';

/**
 * @typedef {Object} ParkingSlot
 * @property {string} id
 * @property {number} latitude
 * @property {number} longitude
 * @property {string} status
 * @property {string|null} [street]
 * @property {string} [lastFreeAt]
 * @property {number} [usageCount]
 * @property {string} [vehicleType]
 *
 * @typedef {Object} RoadSearchResult
 * @property {number} latitude
 * @property {number} longitude
 * @property {string|null} [street]
 * @property {string|null} [label]
 * @property {string|null} [name]
 * @property {number|string|null} [osmId]
 *
 * @typedef {'OPEN'|'TAKEN'|'EXPIRED'} FreedSpaceStatus
 * @typedef {{status: FreedSpaceStatus, street?: string|null}} GivenTile
 * @typedef {{street?: string|null, count: number}} GivenStreetCount
 * @typedef {Object} GivenSummary
 * @property {string|null} since
 * @property {number} passedOn
 * @property {number} driversHelped
 * @property {GivenTile[]} tiles Newest first, up to 30.
 * @property {GivenStreetCount[]} whereYouGaveThem All streets in server order.
 * @typedef {{givenSummary: GivenSummary}} GetHistoryResponse
 */

export function cleanStreet(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return !name || /^(unknown( street| road)?|unnamed road|n\s*[/.]?\s*a\.?|[-–—]+|null|undefined|live|pinned location|selected road|unbekannte straße|markierter standort|gewählte straße)$/i.test(name)
    ? null : name;
}

/**
 * @param {{signal?: AbortSignal}} [opts]
 * @returns {Promise<GetHistoryResponse>}
 */
export function userGetHistory(opts) {
  return authorizedPost('/user', { userRequestType: 'GET_HISTORY' }, opts);
}

export const ALLOWED_VEHICLE_TYPES = ['MICRO', 'SEDAN', 'PICKUP', 'SUV'];
export const ALLOWED_PLACE_LABELS = ['HOME', 'OFFICE', 'OTHER'];
export const ALLOWED_PARKING_EVENT_TYPES = ['PARK', 'LEAVE'];
export const ALLOWED_ALERTS_PER_WAIT = [1, 2, 3];
export const ALLOWED_SETTING_DISTANCES = [200, 400, 800];
export const ALLOWED_SETTING_LANGUAGES = ['ENGLISH', 'DEUTSCH'];
export const MAX_SAVED_PLACES = 20;
export const MAX_OTHER_PLACE_NAME_LEN = 30;

function validationError(error, message, path) {
  return new ApiError({ status: 400, error, message, path });
}

export function validateCoordinates(latitude, longitude, path = '/parkit-api') {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw validationError(
      'Invalid Coordinates',
      'Latitude must be in [-90, 90] and longitude in [-180, 180].',
      path,
    );
  }
}

export function normalizeVehicleType(vehicleType) {
  const normalized = typeof vehicleType === 'string' ? vehicleType.trim().toUpperCase() : '';
  return ALLOWED_VEHICLE_TYPES.includes(normalized) ? normalized : null;
}

export function validateVehicleType(vehicleType, path = '/parkit-api/user') {
  const normalized = normalizeVehicleType(vehicleType);
  if (!normalized) {
    throw validationError(
      'Invalid Request Type',
      `vehicleType must be one of: ${ALLOWED_VEHICLE_TYPES.join(', ')}`,
      path,
    );
  }
  return normalized;
}

/**
 * Client-side enforcement for `SAVE_PLACE` (backend validation stubs are no-ops).
 */
export function validateSavePlaceInput(
  { label, name, latitude, longitude },
  existingPlaces = [],
) {
  const normLabel = typeof label === 'string' ? label.trim().toUpperCase() : '';
  if (!ALLOWED_PLACE_LABELS.includes(normLabel)) {
    throw validationError(
      'Invalid Request Type',
      `label must be one of: ${ALLOWED_PLACE_LABELS.join(', ')}`,
      '/parkit-api/user',
    );
  }

  validateCoordinates(latitude, longitude, '/parkit-api/user');

  if (existingPlaces.length >= MAX_SAVED_PLACES) {
    throw validationError(
      'Invalid Request Type',
      `You can save at most ${MAX_SAVED_PLACES} places.`,
      '/parkit-api/user',
    );
  }

  const hasExactDupCoords = existingPlaces.some(
    (p) =>
      typeof p.latitude === 'number' &&
      typeof p.longitude === 'number' &&
      p.latitude.toFixed(5) === latitude.toFixed(5) &&
      p.longitude.toFixed(5) === longitude.toFixed(5),
  );
  if (hasExactDupCoords) {
    throw validationError(
      'Invalid Coordinates',
      'A saved place already exists at these coordinates.',
      '/parkit-api/user',
    );
  }

  if (normLabel === 'HOME' || normLabel === 'OFFICE') {
    const alreadyHas = existingPlaces.some((p) => p.label === normLabel);
    if (alreadyHas) {
      throw validationError(
        'Invalid Request Type',
        `You already have a saved ${normLabel} place. Remove it before adding another.`,
        '/parkit-api/user',
      );
    }
    return { label: normLabel, latitude, longitude };
  }

  const trimmedName = typeof name === 'string' ? name.trim() : '';
  if (!trimmedName || trimmedName.length > MAX_OTHER_PLACE_NAME_LEN) {
    throw validationError(
      'Invalid Request Type',
      `Custom place name is required and must be at most ${MAX_OTHER_PLACE_NAME_LEN} characters.`,
      '/parkit-api/user',
    );
  }

  const lower = trimmedName.toLowerCase();
  const dupName = existingPlaces.some(
    (p) => p.label === 'OTHER' && typeof p.name === 'string' && p.name.trim().toLowerCase() === lower,
  );
  if (dupName) {
    throw validationError(
      'Invalid Request Type',
      `You already have a saved place named "${trimmedName}".`,
      '/parkit-api/user',
    );
  }

  return { label: normLabel, name: trimmedName, latitude, longitude };
}

/**
 * 1.1 Create New Guest (`POST /parkit-api/auth`)
 * Returns `{ refreshToken, accessToken, message, userId, accountType, guestSecret }`.
 */
export function authGuestCreate(installationId, platform = CLIENT_PLATFORM) {
  if (!installationId || !UUID_V4_REGEX.test(installationId)) {
    return Promise.reject(
      validationError(
        'Invalid Auth Request',
        'installationId must be a valid 36-character UUID.',
        '/parkit-api/auth',
      ),
    );
  }
  return publicPost('/auth', {
    requestType: 'GUEST_LOGIN',
    installationId,
    platform,
  });
}

/**
 * 1.2 Restore Existing Guest (`POST /parkit-api/auth`)
 * Returns `{ refreshToken, accessToken, message, userId, accountType }`.
 */
export function authGuestRestore(installationId, guestSecret, platform = CLIENT_PLATFORM) {
  if (!installationId || !UUID_V4_REGEX.test(installationId) || !guestSecret) {
    return Promise.reject(
      validationError(
        'Invalid Auth Request',
        'Valid installationId UUID and guestSecret are required.',
        '/parkit-api/auth',
      ),
    );
  }
  return publicPost('/auth', {
    requestType: 'GUEST_LOGIN',
    installationId,
    guestSecret,
    platform,
  });
}

/**
 * 1.3 Refresh Access Token (`POST /parkit-api/auth`)
 */
export function authRefreshToken(refreshToken) {
  if (!refreshToken || typeof refreshToken !== 'string') {
    return Promise.reject(
      validationError('Invalid Refresh Token', 'Refresh token is required.', '/parkit-api/auth'),
    );
  }
  return publicPost('/auth', {
    requestType: 'REFRESH_TOKEN',
    refreshToken,
  });
}

/**
 * 1.4 Upgrade Guest Step 1 (`POST /parkit-api/auth`)
 * Requires GUEST Bearer token. Returns `{ linkState, userId, accountType, message }`.
 */
export function authGoogleLinkInit() {
  return authorizedPost('/auth', {
    requestType: 'GOOGLE_LINK_INIT',
  });
}

/**
 * 1.5 Logout (`POST /parkit-api/auth`)
 */
export function authLogout() {
  return authorizedPost(
    '/auth',
    { requestType: 'LOGOUT' },
    { suppressGuestPrompt: true },
  );
}

/**
 * 2.1 Save / Update Vehicle Type (`POST /parkit-api/user`)
 * `vehicleType`: `'MICRO' | 'SEDAN' | 'PICKUP' | 'SUV'`
 * Do NOT send `userId` — server reads it from JWT.
 */
export async function userUpdateVehicleType(vehicleType) {
  const normalized = validateVehicleType(vehicleType);
  return authorizedPost('/user', {
    userRequestType: 'UPDATE_VEHICLE_TYPE',
    vehicleType: normalized,
  });
}

/**
 * 2.2 Save Place (`POST /parkit-api/user`) — REGISTERED only (GUEST receives 403).
 * Enforces label, coordinate bounds, name length/uniqueness, HOME/OFFICE uniqueness,
 * duplicate coordinates, and max 20 places client-side.
 */
export async function userSavePlace(input, existingPlaces = []) {
  const payload = validateSavePlaceInput(input, existingPlaces);
  return authorizedPost('/user', {
    userRequestType: 'SAVE_PLACE',
    ...payload,
  });
}

/**
 * 2.3 List Saved Places (`POST /parkit-api/user`) — REGISTERED only (GUEST receives 403).
 */
export function userListPlaces(opts) {
  return authorizedPost('/user', { userRequestType: 'LIST_PLACES' }, opts);
}

/**
 * 2.4 Remove Saved Place (`POST /parkit-api/user`) — REGISTERED only (GUEST receives 403).
 */
export function userRemovePlace(placeId) {
  if (typeof placeId !== 'string' || !placeId.trim()) {
    return Promise.reject(
      validationError('Invalid Request Type', 'placeId must be a non-empty string.', '/parkit-api/user'),
    );
  }
  return authorizedPost('/user', {
    userRequestType: 'REMOVE_PLACE',
    placeId: placeId.trim(),
  });
}

/** Validates partial settings update and prevents empty `UPDATE_SETTINGS` payloads. */
export function validateUpdateSettingsInput(patch = {}) {
  if (!patch || typeof patch !== 'object') {
    throw validationError('Invalid Request Type', 'At least one settings field must be provided.', '/parkit-api/user');
  }
  const out = {};
  if (patch.alertMe !== undefined && patch.alertMe !== null) {
    if (typeof patch.alertMe !== 'boolean') {
      throw validationError('Invalid Request Type', 'alertMe must be a boolean.', '/parkit-api/user');
    }
    out.alertMe = patch.alertMe;
  }
  if (patch.wakeScreen !== undefined && patch.wakeScreen !== null) {
    if (typeof patch.wakeScreen !== 'boolean') {
      throw validationError('Invalid Request Type', 'wakeScreen must be a boolean.', '/parkit-api/user');
    }
    out.wakeScreen = patch.wakeScreen;
  }
  if (patch.alertsPerWait !== undefined && patch.alertsPerWait !== null) {
    if (!ALLOWED_ALERTS_PER_WAIT.includes(patch.alertsPerWait)) {
      throw validationError('Invalid Request Type', 'alertsPerWait must be 1, 2, or 3.', '/parkit-api/user');
    }
    out.alertsPerWait = patch.alertsPerWait;
  }
  if (patch.distance !== undefined && patch.distance !== null) {
    if (!ALLOWED_SETTING_DISTANCES.includes(patch.distance)) {
      throw validationError('Invalid Request Type', 'distance must be 200, 400, or 800.', '/parkit-api/user');
    }
    out.distance = patch.distance;
  }
  if (patch.language !== undefined && patch.language !== null) {
    const normLang = typeof patch.language === 'string' ? patch.language.trim().toUpperCase() : '';
    if (!ALLOWED_SETTING_LANGUAGES.includes(normLang)) {
      throw validationError('Invalid Request Type', 'language must be ENGLISH or DEUTSCH.', '/parkit-api/user');
    }
    out.language = normLang;
  }
  if (Object.keys(out).length === 0) {
    throw validationError('Invalid Request Type', 'At least one settings field must be non-null.', '/parkit-api/user');
  }
  return out;
}

/**
 * 2.5 Get User Preferences (`POST /parkit-api/user`) — GUEST & REGISTERED.
 */
export function userGetSettings(opts) {
  return authorizedPost('/user', { userRequestType: 'GET_SETTINGS' }, opts);
}

/**
 * 2.6 Update User Preferences (`POST /parkit-api/user`) — GUEST & REGISTERED.
 * Partial updates supported; rejects empty payloads.
 */
export async function userUpdateSettings(patch, opts) {
  const validated = validateUpdateSettingsInput(patch);
  return authorizedPost(
    '/user',
    {
      userRequestType: 'UPDATE_SETTINGS',
      ...validated,
    },
    opts,
  );
}

/**
 * 2.7 Get Parked Car (`POST /parkit-api/user`) — GUEST & REGISTERED.
 * Either sends BOTH valid `latitude` & `longitude` or omits both (never sends partial coordinates).
 */
export async function userGetCar(coords = null, opts) {
  const hasLat = coords && coords.latitude !== undefined && coords.latitude !== null;
  const hasLon = coords && coords.longitude !== undefined && coords.longitude !== null;
  if (!hasLat && !hasLon) {
    return authorizedPost('/user', { userRequestType: 'GET_CAR' }, opts);
  }
  validateCoordinates(coords.latitude, coords.longitude, '/parkit-api/user');
  return authorizedPost(
    '/user',
    {
      userRequestType: 'GET_CAR',
      latitude: coords.latitude,
      longitude: coords.longitude,
    },
    opts,
  );
}

/**
 * 3.1 Calculate Route (`POST /parkit-api/operate`)
 */
export async function operateRoute(userLat, userLon, spotLat, spotLon) {
  validateCoordinates(userLat, userLon, '/parkit-api/operate');
  validateCoordinates(spotLat, spotLon, '/parkit-api/operate');
  return authorizedPost('/operate', {
    requestType: 'ROUTE',
    userLat,
    userLon,
    spotLat,
    spotLon,
  });
}

/**
 * 3.1b Walking Directions to Saved Parked Car (`POST /parkit-api/operate`) — GUEST & REGISTERED.
 * Does NOT send `spotLat`/`spotLon` — backend resolves destination from user's saved `parkedCar`.
 */
export async function operateWalkToCar(userLat, userLon, opts) {
  validateCoordinates(userLat, userLon, '/parkit-api/operate');
  return authorizedPost(
    '/operate',
    {
      requestType: 'WALK_TO_CAR',
      userLat,
      userLon,
    },
    opts,
  );
}

/**
 * 3.1c Road / Address Search (`POST /parkit-api/operate`) — GUEST & REGISTERED.
 * Enforces trimmed query length >= 4 client-side cleanly without unnecessary requests.
 * @returns {Promise<{roadSearchResults: RoadSearchResult[], message?: string}>}
 */
export async function operateSearchRoad(query, opts) {
  const trimmed = typeof query === 'string' ? query.trim() : '';
  if (trimmed.length < 4) {
    return {
      message: 'Type at least 4 characters to search',
      roadSearchResults: [],
    };
  }
  return authorizedPost(
    '/operate',
    {
      requestType: 'SEARCH_ROAD',
      query: trimmed,
    },
    opts,
  );
}

/**
 * 3.2 Find Nearby Free Parking Slots (`POST /parkit-api/operate`)
 * Uses the user's saved `settings.distance` on the backend (no `radius` field in body).
 * @returns {Promise<{parkingSlotsList: ParkingSlot[], userVehicleType?: string}>}
 */
export async function operateNearbySlots(userLat, userLon, optsOrLegacyRadius, maybeOpts) {
  validateCoordinates(userLat, userLon, '/parkit-api/operate');
  const opts =
    optsOrLegacyRadius && typeof optsOrLegacyRadius === 'object'
      ? optsOrLegacyRadius
      : maybeOpts;
  return authorizedPost(
    '/operate',
    {
      requestType: 'NEARBY_PARKING_SLOTS',
      userLat,
      userLon,
    },
    opts,
  );
}

/**
 * 3.2b Find Nearby Free Parking Slots Around a Saved Place (`POST /parkit-api/operate`)
 * Requires REGISTERED account (GUEST receives 403). Uses backend `UserSettings.distance` (default 400m).
 * @returns {Promise<{parkingSlotsList: ParkingSlot[], userVehicleType?: string}>}
 */
export function operateNearbyFromPlace(placeId, opts) {
  if (typeof placeId !== 'string' || !placeId.trim()) {
    return Promise.reject(
      validationError('Invalid Request Type', 'placeId must be a non-empty string.', '/parkit-api/operate'),
    );
  }
  return authorizedPost(
    '/operate',
    {
      requestType: 'NEARBY_FROM_PLACE',
      placeId: placeId.trim(),
    },
    opts,
  );
}

/**
 * 3.3 Report a Parking Slot (`POST /parkit-api/operate`)
 * Requires REGISTERED account (GUEST receives 403).
 * Do NOT send `reportedByUserId` — server reads it from JWT.
 */
export function operateReportSlot(slotId, reason, opts) {
  const trimmedSlot = typeof slotId === 'string' ? slotId.trim() : '';
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!trimmedSlot || trimmedReason.length < 5 || trimmedReason.length > 300) {
    return Promise.reject(
      validationError(
        'Invalid Request Type',
        'slotId is required and reason must be between 5 and 300 characters.',
        '/parkit-api/operate',
      ),
    );
  }
  return authorizedPost(
    '/operate',
    {
      requestType: 'REPORT_SLOT',
      slotId: trimmedSlot,
      reason: trimmedReason,
    },
    opts,
  );
}

/**
 * 4.1 & 4.2 Parking Events (`POST /parkit-api/parking-event`)
 * @param {number} latitude
 * @param {number} longitude
 * @param {'PARK'|'LEAVE'} eventType
 * @param {{street?: string|null, vehicleType?: string|null, signal?: AbortSignal, suppressGuestPrompt?: boolean}} [options]
 * @returns {Promise<string>} Plain text (202 Accepted).
 */
export function sendParkingEvent(latitude, longitude, eventType, { street, vehicleType, ...opts } = {}) {
  validateCoordinates(latitude, longitude, '/parkit-api/parking-event');
  const normEvent = typeof eventType === 'string' ? eventType.trim().toUpperCase() : '';
  if (!ALLOWED_PARKING_EVENT_TYPES.includes(normEvent)) {
    return Promise.reject(
      validationError(
        'Invalid Request Type',
        `eventType must be one of: ${ALLOWED_PARKING_EVENT_TYPES.join(', ')}`,
        '/parkit-api/parking-event',
      ),
    );
  }
  const road = cleanStreet(street);
  if (!road) {
    console.warn('[Parkit][ParkingEvent] Geocoding/street unresolved; sending street=null', {
      eventType: normEvent,
      latitude,
      longitude,
      rawStreet: street ?? null,
    });
  }
  const vehicle = vehicleType != null
    ? validateVehicleType(vehicleType, '/parkit-api/parking-event')
    : null;
  const payload = {
    eventType: normEvent,
    latitude,
    longitude,
    street: road ?? null,
    ...(vehicle ? { vehicleType: vehicle } : {}),
  };
  console.log('[Parkit][ParkingEvent] Outgoing JSON:', JSON.stringify(payload));
  return authorizedPost(
    '/parking-event',
    payload,
    { ...opts, responseType: 'text' },
  );
}

