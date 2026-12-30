import { authorizedPost } from './apiClient';
import { cleanStreet, validateCoordinates } from './parkitApi';
import { haversineMeters } from '../lib/geoCoords';
import { ALERT_DURATION_MS } from '../lib/clock';

/**
 * @typedef {import('./parkitApi').ParkingSlot} ParkingSlot
 * @typedef {Object} SearchAlertResponse
 * @property {string} [sessionId]
 * @property {string} [status]
 * @property {number} [latitude]
 * @property {number} [longitude]
 * @property {string} [startedAt]
 * @property {string} [expiresAt]
 * @property {number} [radiusMeters]
 * @property {boolean} [staleIgnored]
 * @property {ParkingSlot[]} [initialAvailableSlots]
 * @property {ParkingSlot[]} [newlyAvailableSlots]
 */

/** @returns {Promise<SearchAlertResponse>} */
const post = (requestType, fields) =>
  authorizedPost('/search-alerts', { requestType, ...fields });

function point({ latitude, longitude }) {
  validateCoordinates(latitude, longitude, '/parkit-api/search-alerts');
  return { latitude, longitude };
}

export function parseSpot(data) {
  if (
    data?.type !== 'PARKING_SLOT_AVAILABLE' ||
    typeof data.sessionId !== 'string' ||
    !data.sessionId.trim() ||
    typeof data.slotId !== 'string' ||
    !data.slotId.trim() ||
    typeof data.latitude !== 'string' ||
    typeof data.longitude !== 'string' ||
    !data.latitude.trim() ||
    !data.longitude.trim() ||
    (data.freedAt != null && !Number.isFinite(Date.parse(data.freedAt))) ||
    (data.slotVersion != null &&
      (!/^\d+$/.test(data.slotVersion) ||
        !Number.isSafeInteger(Number(data.slotVersion))))
  )
    return null;
  try {
    const coordinates = point({
      latitude: Number(data.latitude),
      longitude: Number(data.longitude),
    });
    const distance = Number(data.distanceMeters);
    const street = cleanStreet(data.street) || cleanStreet(data.streetName);
    return {
      ...coordinates,
      ...(street ? {street} : {}),
      id: data.slotId,
      status: 'FREE',
      ...(data.freedAt ? { lastFreeAt: data.freedAt } : {}),
      ...(data.distanceMeters?.trim?.() &&
      Number.isFinite(distance) &&
      distance >= 0
        ? { distanceMeters: distance }
        : {}),
      ...(data.slotVersion != null
        ? { slotVersion: Number(data.slotVersion) }
        : {}),
    };
  } catch {
    return null;
  }
}

export function createAlerts({ publish, fail }) {
  let session = null;
  let revision = 0;
  let changing = false;
  let recovery;
  let starting;
  let expiryTimer;
  let lastTimestamp = 0;
  let gate;
  const slots = new Map();

  function reset() {
    revision++;
    recovery = null;
    starting = null;
    changing = false;
    clearTimeout(expiryTimer);
    session = null;
    slots.clear();
    publish(null, []);
  }

  function merge(items = []) {
    if (!Array.isArray(items)) return null;
    let firstNew = null;
    for (const item of items) {
      if (!item?.id || item.status !== 'FREE') continue;
      try {
        point(item);
      } catch {
        continue;
      }
      const previous = slots.get(item.id);
      if (Date.parse(previous?.lastFreeAt) > Date.parse(item.lastFreeAt))
        continue;
      const street = cleanStreet(item.street) || cleanStreet(item.streetName);
      if (previous?.slotVersion >= item.slotVersion) {
        // A push and a REST response can describe the same version with different detail.
        if (previous.slotVersion === item.slotVersion && street && !previous.street) {
          slots.set(item.id, { ...previous, street });
        }
        continue;
      }
      const merged = { ...previous, ...item, street: street || previous?.street || null };
      slots.set(item.id, merged);
      if (
        !firstNew &&
        (!previous ||
          Date.parse(item.lastFreeAt) > Date.parse(previous.lastFreeAt))
      ) {
        firstNew = merged;
      }
    }
    return firstNew;
  }

  async function stop(force = false) {
    if (starting || recovery) await (starting || recovery);
    const id = session?.sessionId;
    if (!id) {
      if (!changing) reset();
      return;
    }
    reset();
    const current = revision;
    changing = true;
    try {
      await post('STOP_SEARCH', { sessionId: id });
    } catch (err) {
      if (current === revision && !inactive(err)) {
        fail(err);
        if (!force) {
          changing = false;
          await sync();
        }
      }
    } finally {
      if (current === revision) changing = false;
    }
  }

  function inactive(err) {
    return (
      err.status === 404 ||
      err.error === 'Search Session Access Denied' ||
      (err.status === 400 &&
        /expired|stopped|inactive|not active/i.test(err.message))
    );
  }

  function sync(target, follow = false) {
    if (target) {
      if (starting || changing) return starting;
      recovery = null;
      const request = reconcile(target, follow).finally(() => {
        if (starting === request) starting = null;
      });
      starting = request;
      return request;
    }
    if (starting) return starting;
    if (!recovery) {
      const request = reconcile().finally(() => {
        if (recovery === request) recovery = null;
      });
      recovery = request;
    }
    return recovery;
  }

  async function reconcile(target, follow = false) {
    if (changing) return;
    const current = ++revision;
    changing = Boolean(target);
    try {
      const result = target
        ? await post('START_SEARCH', point(target))
        : await post('GET_ACTIVE_SEARCH');
      if (current !== revision) return;
      if (
        !result?.sessionId ||
        result.status !== 'ACTIVE' ||
        !Number.isFinite(Date.parse(result.expiresAt))
      ) {
        reset();
        return;
      }
      const same = session?.sessionId === result.sessionId;
      const center = point(result);
      if (!same) slots.clear();
      // Restoring a session must not restart its 30-minute countdown.
      const previous = same && !target ? session : null;
      const now = Date.now();
      const start = Date.parse(result.startedAt ?? previous?.startedAt);
      const startedMs = Number.isFinite(start) ? Math.min(start, now) : now;
      const expiresMs = Math.min(
        Date.parse(result.expiresAt),
        startedMs + ALERT_DURATION_MS,
        previous ? Date.parse(previous.expiresAt) : Infinity,
      );
      session = {
        ...center,
        sessionId: result.sessionId,
        status: result.status,
        startedAt: new Date(startedMs).toISOString(),
        radiusMeters: result.radiusMeters ?? 400,
        expiresAt: new Date(expiresMs).toISOString(),
        follow: same && !target ? session.follow : follow,
      };
      gate = { origin: session, after: Date.now() + 6000 };
      clearTimeout(expiryTimer);
      const remaining = expiresMs - Date.now();
      if (remaining <= 0) return reset();
      expiryTimer = setTimeout(() => stop(true), remaining);
      merge(result.initialAvailableSlots);
      publish(
        session,
        [...slots.values()],
        target ? { armed: true } : (!same ? { restored: true } : null),
      );
    } catch (err) {
      if (current !== revision) return;
      if (!target && inactive(err)) reset();
      else fail(err);
    } finally {
      if (current === revision) changing = false;
    }
  }

  async function move(coords) {
    const now = Date.now();
    if (
      !session?.follow ||
      changing ||
      gate.busy ||
      now < gate.after ||
      now >= Date.parse(session.expiresAt) ||
      coords.accuracy > 40
    )
      return;
    const previous = gate.origin;
    if (
      haversineMeters(
        previous.latitude,
        previous.longitude,
        coords.latitude,
        coords.longitude,
      ) < 40
    )
      return;
    const current = gate;
    current.busy = true;
    current.after = now + 6000;
    try {
      const fix = point(coords);
      lastTimestamp = Math.max(now, lastTimestamp + 1);
      const result = await post('UPDATE_LOCATION', {
        ...fix,
        sessionId: session.sessionId,
        clientTimestamp: lastTimestamp,
      });
      if (
        !session ||
        gate !== current ||
        result?.sessionId !== session.sessionId
      )
        return;
      if (result.status === 'STOPPED' || result.status === 'EXPIRED') {
        reset();
        return;
      }
      if (result.staleIgnored || result.status !== 'ACTIVE') return;
      session = {
        ...session,
        ...point(result),
        radiusMeters: result.radiusMeters ?? session.radiusMeters,
      };
      current.origin = session;
      const spot = merge(result.newlyAvailableSlots);
      publish(session, [...slots.values()], spot ? { spot } : null);
    } catch (err) {
      if (!session || gate !== current) return;
      if (inactive(err)) reset();
      else if (err.status === 429) current.after = Date.now() + 6000;
      else fail(err);
    } finally {
      current.busy = false;
    }
  }

  async function receive(data, opened) {
    if (starting || recovery) await (starting || recovery);
    const spot = parseSpot(data);
    if (
      !spot ||
      !session ||
      session.sessionId !== data.sessionId ||
      Date.now() >= Date.parse(session.expiresAt)
    )
      return;
    const previous = slots.get(spot.id);
    const oldTime = Date.parse(previous?.lastFreeAt);
    const newTime = Date.parse(spot.lastFreeAt);
    if (previous?.slotVersion > spot.slotVersion || oldTime > newTime) return;
    const newer =
      !previous ||
      (previous.slotVersion != null && spot.slotVersion != null
        ? spot.slotVersion > previous.slotVersion
        : newTime > oldTime);
    // A REST pin can arrive first. Remember its FCM version without a second banner.
    merge([spot]);
    if (
      !opened &&
      (!newer || (Number.isFinite(oldTime) && newTime === oldTime))
    ) {
      if (slots.get(spot.id)?.street !== previous?.street) publish(session, [...slots.values()]);
      return;
    }
    publish(session, [...slots.values()], {
      home: opened,
      spot: slots.get(spot.id),
    });
    return true;
  }

  return { sync, stop, reset, move, receive };
}
