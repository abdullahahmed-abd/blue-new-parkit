import { createAlerts } from "../services/searchAlerts";
import { create } from "zustand";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { ALERT_DURATION_MS, DAY, HOUR, MIN, START, at, demoNow } from "../lib/clock";
import { atNo, dist, houseNear, netPt, pointAlong, route as findRoute, snap, streetById } from "./geo";
import {
  DRIVE_SPEED,
  WALK_SPEED,
  YOU0,
  PLACES,
  PEAK_AT,
  STREET_ANCHOR,
  makeSearchers,
  makeSpaces,
  spacePos,
  driveDist,
  listed,
  ageMin,
  fits
} from "./data";
import {
  haversineMeters,
  isNearEhrenfeld,
  latLonToXy,
  posToLatLon,
  projectPointOntoRoute,
  remainingRouteMeters,
  routeCoordsDistanceMeters,
} from "../lib/geoCoords";
import { DEFAULT_REGION } from "../config/env";
import { normalizeRouteResponse } from "../lib/polyline";
import { getCachedStreet, resolveAreaName } from "../services/reverseGeocode";
import { ApiError, registerApiCallbacks } from "../services/apiClient";
import {
  bootstrapSession,
  loginOrRestoreGuest,
  logoutSession,
  processAuthDeepLink,
  startGuestGoogleUpgrade,
  startNormalGoogleLogin
} from "../services/authService";
import {
  getCurrentCoordinates,
  hasLocationPermission,
  watchDeviceCoordinates,
} from "../services/locationService";
import {
  cleanStreet,
  normalizeVehicleType,
  operateNearbyFromPlace,
  operateNearbySlots,
  operateReportSlot,
  operateRoute,
  operateSearchRoad,
  operateWalkToCar,
  sendParkingEvent,
  userGetCar,
  userGetSettings,
  userListPlaces,
  userRemovePlace,
  userSavePlace,
  userUpdateSettings,
  userUpdateVehicleType,
  validateVehicleType
} from "../services/parkitApi";
import { addReportedSlotId, getSession, saveParkedStreet, saveSessionPatch } from "../services/secureStorage";

const makeClock = (demoMs = START, speed = 1) => ({ baseDemo: demoMs, baseReal: Date.now(), speed });
const FAR_FROM_CAR = atNo("stamm", "87").pos;
const DEFAULT_LIVE_POS = { latitude: DEFAULT_REGION.latitude, longitude: DEFAULT_REGION.longitude };
const REROUTE_CONFIG = {
  // Adaptive soft off-route threshold bounds: clamp(max(20, accuracy * 1.5), 20, 35)
  SOFT_THRESHOLD_MIN_M: 20,
  SOFT_THRESHOLD_MAX_M: 35,
  SOFT_THRESHOLD_ACCURACY_MULT: 1.5,

  // Layer A (confirmed off-route deviation)
  CONFIRM_CONSECUTIVE_FIXES: 2,
  CONFIRM_PENDING_MS: 2000,
  DEVIATION_DISTANCE_CAP_M: 25,

  // Layer B (hard deviation — instant trigger bypassing debounce & initial settle)
  HARD_DEVIATION_M: 50,
  HARD_MAX_ACCURACY_M: 25,
  HARD_MAX_COOLDOWN_MS: 1500,

  // Wrong-way / backtracking thresholds
  WRONG_WAY_SOFT_M: 25,
  WRONG_WAY_HARD_M: 40,
  WRONG_WAY_CONFIRM_FIXES: 2,
  WRONG_WAY_DISTANCE_CAP_M: 25,

  // GPS filtering, signal-loss guard, speed guard & initial settle
  MAX_ACCURACY_FOR_REROUTE_M: 40,
  SETTLE_MAX_ACCURACY_M: 30,
  INITIAL_SETTLE_MS: 3000,
  GPS_SIGNAL_LOSS_GAP_MS: 5000,
  STATIONARY_SPEED_MPS: 1,
  STATIONARY_MOVE_M: 4,

  // Destination arrival radius (stop rerouting within 30m)
  MIN_DISTANCE_TO_DEST_M: 30,

  // Cooldown, backoff & session limits
  INITIAL_COOLDOWN_MS: 2000,
  COOLDOWN_MULTIPLIER: 1.25,
  MAX_COOLDOWN_MS: 6000,
  STATIONARY_COOLDOWN_MS: 8000,
  FAILURE_COOLDOWN_MS: 1500,
  MAX_REROUTES_PER_SESSION: 25,
  SESSION_RESET_MS: 5 * 60 * 1000,
  STUCK_INITIAL_OVERRIDE_MS: 3000,
  STUCK_INITIAL_MOVE_M: 15,
  ROUTE_MAX_RETRIES: 2,
};

function computeSoftThreshold(accuracy) {
  const acc = typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy >= 0
    ? accuracy
    : REROUTE_CONFIG.SOFT_THRESHOLD_MIN_M;
  const raw = Math.max(
    REROUTE_CONFIG.SOFT_THRESHOLD_MIN_M,
    acc * REROUTE_CONFIG.SOFT_THRESHOLD_ACCURACY_MULT
  );
  return Math.max(
    REROUTE_CONFIG.SOFT_THRESHOLD_MIN_M,
    Math.min(REROUTE_CONFIG.SOFT_THRESHOLD_MAX_M, raw)
  );
}
const L = (en, de) => (useStore.getState().lang === "de" ? de : en);
let stopGpsWatch = null;
function stopLocationTracking() {
  stopGpsWatch?.();
  stopGpsWatch = null;
}
let lastSlotsFetchCoords = null;
let lastPersistedGps = null;
let nearbyReqSeq = 0;
let nearbyAbortCtrl = null;
let roadSearchSeq = 0;
let roadSearchAbortCtrl = null;
let routeReqSeq = 0;
let getCarReqSeq = 0;
let walkReqSeq = 0;

function beginRoadSearchRequest() {
  roadSearchSeq += 1;
  if (roadSearchAbortCtrl) {
    try {
      roadSearchAbortCtrl.abort();
    } catch {
      // ignore abort error
    }
  }
  roadSearchAbortCtrl = typeof AbortController === "function" ? new AbortController() : null;
  return { seq: roadSearchSeq, signal: roadSearchAbortCtrl?.signal };
}

function cancelRoadSearchRequest() {
  roadSearchSeq += 1;
  if (roadSearchAbortCtrl) {
    try {
      roadSearchAbortCtrl.abort();
    } catch {
      // ignore abort error
    }
    roadSearchAbortCtrl = null;
  }
}

function beginNearbyRequest() {
  nearbyReqSeq += 1;
  if (nearbyAbortCtrl) {
    try {
      nearbyAbortCtrl.abort();
    } catch {
      // ignore abort error
    }
  }
  nearbyAbortCtrl = typeof AbortController === "function" ? new AbortController() : null;
  return { seq: nearbyReqSeq, signal: nearbyAbortCtrl?.signal };
}

function applyBackendSettings(p, sObj) {
  if (!sObj || typeof sObj !== "object") return;
  const hasSettingsKeys =
    typeof sObj.alertMe === "boolean" ||
    typeof sObj.wakeScreen === "boolean" ||
    [1, 2, 3].includes(sObj.alertsPerWait) ||
    [200, 400, 800].includes(sObj.distance);
  if (hasSettingsKeys) {
    setPh(p, (q) => ({
      settings: {
        alertMe: typeof sObj.alertMe === "boolean" ? sObj.alertMe : q.settings.alertMe,
        wake: typeof sObj.wakeScreen === "boolean" ? sObj.wakeScreen : q.settings.wake,
        alerts: [1, 2, 3].includes(sObj.alertsPerWait) ? sObj.alertsPerWait : q.settings.alerts,
        dist: [200, 400, 800].includes(sObj.distance) ? sObj.distance : q.settings.dist
      }
    }));
  }
  if (sObj.language === "DEUTSCH") {
    useStore.setState({ lang: "de" });
  } else if (sObj.language === "ENGLISH") {
    useStore.setState({ lang: "en" });
  }
}

function fetchAndApplyLiveRoute(p, spaceId, fromLL, toLL, { isReroute = false, retryCount = 0, seq = null } = {}) {
  const mySeq = seq ?? ++routeReqSeq;
  return getSession().then((session) => {
    if (mySeq !== routeReqSeq) return;
    if (!session.accessToken && !session.refreshToken && !(session.accountType === "GUEST" && session.guestSecret)) {
      setPh(p, (q) => (q.route && q.route.spaceId === spaceId ? { route: { ...q.route, loadingRoute: false, rerouting: false } } : {}));
      return;
    }
    return operateRoute(fromLL.latitude, fromLL.longitude, toLL.latitude, toLL.longitude)
      .then((res) => {
        if (mySeq !== routeReqSeq) return;
        const norm = normalizeRouteResponse(res);
        if (!norm || norm.coordinates.length < 2) {
          setPh(p, (q) => (q.route && q.route.spaceId === spaceId ? { route: { ...q.route, loadingRoute: false, rerouting: false } } : {}));
          return;
        }
        const latestGps = useStore.getState().phones[p]?.gps;
        const curLL = latestGps ? posToLatLon(latestGps) : fromLL;
        const proj = projectPointOntoRoute(curLL, norm.coordinates);
        const straightRem = haversineMeters(curLL.latitude, curLL.longitude, toLL.latitude, toLL.longitude);
        setPh(p, (q) => {
          if (!q.route || q.route.spaceId !== spaceId) return {};
          const prevCount = q.route.rerouteCount ?? 0;
          const prevCooldown = q.route.rerouteCooldownMs ?? REROUTE_CONFIG.INITIAL_COOLDOWN_MS;
          const nextCount = isReroute ? prevCount + 1 : prevCount;
          const nextCooldown = isReroute
            ? Math.min(REROUTE_CONFIG.MAX_COOLDOWN_MS, Math.round(prevCooldown * REROUTE_CONFIG.COOLDOWN_MULTIPLIER))
            : prevCooldown;
          const nextRem = proj ? Math.max(proj.remainingMeters, straightRem) : norm.distance;
          return {
            route: {
              ...q.route,
              from: { latitude: fromLL.latitude, longitude: fromLL.longitude },
              lngLats: norm.coordinates,
              apiDistance: norm.distance,
              apiDuration: norm.duration,
              steps: norm.steps ?? [],
              isFallback: norm.isFallback,
              remainingMeters: nextRem,
              minRemainingMeters: nextRem,
              pendingDeviation: null,
              pendingWrongWay: null,
              crossTrackMeters: proj ? proj.crossTrackMeters : 0,
              snappedCoord: proj ? proj.snappedCoord : null,
              routeBearing: proj ? proj.segmentBearing : q.route.routeBearing,
              loadingRoute: false,
              rerouting: false,
              rerouteCount: nextCount,
              rerouteCooldownMs: nextCooldown,
              lastRerouteAt: isReroute ? Date.now() : (q.route.lastRerouteAt ?? 0)
            }
          };
        });
      })
      .catch((err) => {
        if (mySeq !== routeReqSeq) return;
        const shouldRetry =
          (err instanceof ApiError && err.status >= 500) ||
          err?.name === 'AbortError' ||
          /network/i.test(err?.message || '');
        const activeRoute = useStore.getState().phones[p]?.route;
        if (shouldRetry && retryCount < REROUTE_CONFIG.ROUTE_MAX_RETRIES && activeRoute && activeRoute.spaceId === spaceId) {
          const delayMs = 1500 * (retryCount + 1);
          return new Promise((resolve) => {
            setTimeout(() => {
              if (mySeq !== routeReqSeq) {
                resolve();
                return;
              }
              resolve(fetchAndApplyLiveRoute(p, spaceId, fromLL, toLL, { isReroute, retryCount: retryCount + 1, seq: mySeq }));
            }, delayMs);
          });
        }
        if (err.status === 500 && activeRoute?.spaceId === spaceId) actions.toast(p,L("Route unavailable. Try directions again.","Route nicht verfuegbar. Bitte erneut versuchen."));
        setPh(p, (q) =>
          q.route && q.route.spaceId === spaceId
            ? {
              route: {
                ...q.route,
                loadingRoute: false,
                rerouting: false,
                ...(isReroute ? { rerouteCooldownMs: REROUTE_CONFIG.FAILURE_COOLDOWN_MS, lastRerouteAt: Date.now() } : {})
              }
            }
            : {}
        );
      });
  });
}

async function fetchAndApplyLiveWalkRoute(p, fromLL, { isReroute = false, retryCount = 0, seq = null } = {}) {
  const mySeq = seq ?? ++walkReqSeq;
  try {
    const res = await operateWalkToCar(fromLL.latitude, fromLL.longitude);
    if (mySeq !== walkReqSeq) return false;
    const norm = normalizeRouteResponse(res);
    const curPh = useStore.getState().phones[p];
    const latestGps = curPh?.gps ?? fromLL;
    const pkLL = curPh?.walk?.to ? posToLatLon(curPh.walk.to) : (curPh?.parked?.pos ? posToLatLon(curPh.parked.pos) : fromLL);
    const straightFallbackDist = haversineMeters(fromLL.latitude, fromLL.longitude, pkLL.latitude, pkLL.longitude);
    const syncedParked = res?.parkedCar
      ? mapBackendParkedCar(
          res.parkedCar,
          norm?.distance ?? straightFallbackDist,
          norm?.duration ? Math.max(1, Math.round(norm.duration / 60)) : curPh?.parked?.walkMinutes,
          curPh?.parked
        )
      : curPh?.parked;
    const targetLL = syncedParked ? posToLatLon(syncedParked.pos) : pkLL;
    const straightCoords = [[fromLL.longitude, fromLL.latitude], [targetLL.longitude, targetLL.latitude]];
    const nextCoords = norm && norm.coordinates.length >= 2 ? norm.coordinates : straightCoords;
    const curLL = posToLatLon(latestGps);
    const proj = projectPointOntoRoute(curLL, nextCoords);
    const straightRem = haversineMeters(curLL.latitude, curLL.longitude, targetLL.latitude, targetLL.longitude);
    const nextRem = proj ? Math.max(proj.remainingMeters, straightRem) : (norm?.distance ?? straightRem);

    setPh(p, (q) => {
      if (!q.walk) return {};
      const prevCount = q.walk.rerouteCount ?? 0;
      const prevCooldown = q.walk.rerouteCooldownMs ?? REROUTE_CONFIG.INITIAL_COOLDOWN_MS;
      const nextCount = isReroute ? prevCount + 1 : prevCount;
      const nextCooldown = isReroute
        ? Math.min(REROUTE_CONFIG.MAX_COOLDOWN_MS, Math.round(prevCooldown * REROUTE_CONFIG.COOLDOWN_MULTIPLIER))
        : prevCooldown;
      return {
        ...(syncedParked ? { parked: syncedParked } : {}),
        walk: {
          ...q.walk,
          from: latestGps,
          to: targetLL,
          lngLats: nextCoords,
          apiDistance: norm && norm.distance > 0 ? norm.distance : straightFallbackDist,
          apiDuration: norm && norm.duration > 0 ? norm.duration : straightFallbackDist / WALK_SPEED,
          isFallback: Boolean(norm?.isFallback),
          fallbackMessage: norm?.isFallback ? norm.message : null,
          remainingMeters: nextRem,
          minRemainingMeters: nextRem,
          pendingDeviation: null,
          pendingWrongWay: null,
          crossTrackMeters: proj ? proj.crossTrackMeters : 0,
          snappedCoord: proj ? proj.snappedCoord : null,
          routeBearing: proj ? proj.segmentBearing : q.walk.routeBearing,
          loadingWalk: false,
          rerouting: false,
          walkError: null,
          rerouteCount: nextCount,
          rerouteCooldownMs: nextCooldown,
          lastRerouteAt: isReroute ? Date.now() : (q.walk.lastRerouteAt ?? 0),
        },
      };
    });
    return true;
  } catch (err) {
    if (mySeq !== walkReqSeq) return false;
    if (err instanceof ApiError && err.status === 404 && err.error === "Car Not Found") {
      setPh(p, () => ({
        parked: null,
        walk: null,
        carTooFarError: null,
        nav: ["home"],
        dir: -1,
      }));
      actions.toast(p, L("No active parked car found.", "Kein geparktes Auto gefunden."));
      return false;
    }
    const shouldRetry =
      (err instanceof ApiError && err.status >= 500) ||
      err?.name === "AbortError" ||
      /network/i.test(err?.message || "");
    const activeWalk = useStore.getState().phones[p]?.walk;
    if (isReroute && shouldRetry && retryCount < REROUTE_CONFIG.ROUTE_MAX_RETRIES && activeWalk?.isLiveRoute) {
      const delayMs = 1500 * (retryCount + 1);
      return new Promise((resolve) => {
        setTimeout(() => {
          if (mySeq !== walkReqSeq) {
            resolve(false);
            return;
          }
          resolve(fetchAndApplyLiveWalkRoute(p, fromLL, { isReroute, retryCount: retryCount + 1, seq: mySeq }));
        }, delayMs);
      });
    }
    const errMsg = err instanceof ApiError && err.error === "Invalid Coordinates"
      ? L("Valid GPS location required for walking directions.", "Gültiges GPS-Signal für den Fußweg erforderlich.")
      : L("Could not calculate walking route. Please try again.", "Fußweg konnte nicht berechnet werden. Bitte erneut versuchen.");
    setPh(p, (q) => ({
      walk: q.walk
        ? {
            ...q.walk,
            loadingWalk: false,
            rerouting: false,
            ...(isReroute
              ? { rerouteCooldownMs: REROUTE_CONFIG.FAILURE_COOLDOWN_MS, lastRerouteAt: Date.now() }
              : { walkError: errMsg }),
          }
        : q.walk,
    }));
    if (!isReroute) actions.toast(p, errMsg);
    return false;
  }
}

function evaluateLiveTripFix(r, coords, { arriveDistanceM = REROUTE_CONFIG.MIN_DISTANCE_TO_DEST_M, disableReroute = false } = {}) {
  const nowReal = typeof coords.timestamp === "number" && Number.isFinite(coords.timestamp)
    ? Date.now()
    : Date.now();
  const acc = typeof coords.accuracy === "number" && Number.isFinite(coords.accuracy) && coords.accuracy >= 0
    ? coords.accuracy
    : null;
  const toLL = posToLatLon(r.to);
  const straightRem = haversineMeters(coords.latitude, coords.longitude, toLL.latitude, toLL.longitude);
  const proj = projectPointOntoRoute(coords, r.lngLats);
  const rem = proj ? Math.max(proj.remainingMeters, straightRem) : straightRem;
  const cross = proj ? proj.crossTrackMeters : straightRem;
  const shouldArrive = straightRem <= arriveDistanceM && !r.arrivedAt;

  let effSpeed = typeof coords.speed === "number" && Number.isFinite(coords.speed) && coords.speed >= 0
    ? coords.speed
    : null;
  if (effSpeed === null && r.lastNavFixCoord && r.lastNavFixAt && nowReal > r.lastNavFixAt) {
    const dtSec = (nowReal - r.lastNavFixAt) / 1000;
    if (dtSec > 0) {
      effSpeed = haversineMeters(
        r.lastNavFixCoord.latitude,
        r.lastNavFixCoord.longitude,
        coords.latitude,
        coords.longitude
      ) / dtSec;
    }
  }

  const fixCoord = { latitude: coords.latitude, longitude: coords.longitude };
  const hadSignalLoss = Boolean(r.lastNavFixAt && nowReal - r.lastNavFixAt > REROUTE_CONFIG.GPS_SIGNAL_LOSS_GAP_MS);
  const isLowAccuracyFix = acc !== null && acc > REROUTE_CONFIG.MAX_ACCURACY_FOR_REROUTE_M;

  if (hadSignalLoss || isLowAccuracyFix) {
    return {
      shouldReroute: false,
      toLL,
      patch: {
        remainingMeters: rem,
        crossTrackMeters: cross,
        snappedCoord: proj ? proj.snappedCoord : null,
        routeBearing: proj ? proj.segmentBearing : r.routeBearing,
        lastNavFixAt: nowReal,
        lastNavFixCoord: fixCoord,
        ...(shouldArrive ? { arrivedAt: nowOf() } : {})
      }
    };
  }

  const isStationaryDrift = effSpeed !== null &&
    effSpeed < REROUTE_CONFIG.STATIONARY_SPEED_MPS &&
    cross < REROUTE_CONFIG.HARD_DEVIATION_M;

  if (isStationaryDrift) {
    return {
      shouldReroute: false,
      toLL,
      patch: {
        remainingMeters: rem,
        crossTrackMeters: cross,
        snappedCoord: proj ? proj.snappedCoord : null,
        routeBearing: proj ? proj.segmentBearing : r.routeBearing,
        lastNavFixAt: nowReal,
        lastNavFixCoord: fixCoord,
        ...(shouldArrive ? { arrivedAt: nowOf() } : {})
      }
    };
  }

  const softThreshold = computeSoftThreshold(acc);
  let nextPendingDev = null;
  let softDistCap = false;
  let softTimedOut = false;
  let softCountConfirmed = false;

  if (cross > softThreshold) {
    nextPendingDev = r.pendingDeviation
      ? { ...r.pendingDeviation, count: r.pendingDeviation.count + 1 }
      : { startCoord: fixCoord, startAt: nowReal, count: 1 };
    const movedDev = haversineMeters(
      coords.latitude,
      coords.longitude,
      nextPendingDev.startCoord.latitude,
      nextPendingDev.startCoord.longitude
    );
    const elapsedDev = nowReal - nextPendingDev.startAt;
    softDistCap = movedDev > REROUTE_CONFIG.DEVIATION_DISTANCE_CAP_M;
    softTimedOut = elapsedDev >= REROUTE_CONFIG.CONFIRM_PENDING_MS;
    softCountConfirmed = nextPendingDev.count >= REROUTE_CONFIG.CONFIRM_CONSECUTIVE_FIXES;
  }

  const hardAccOk = acc === null || acc <= REROUTE_CONFIG.HARD_MAX_ACCURACY_M;
  const isHardDeviation = cross > REROUTE_CONFIG.HARD_DEVIATION_M && hardAccOk;

  const prevMinRem = typeof r.minRemainingMeters === "number" ? r.minRemainingMeters : rem;
  const wrongWayExcess = rem - prevMinRem;
  const nextMinRem = Math.min(prevMinRem, rem);
  const isHardWrongWay = wrongWayExcess > REROUTE_CONFIG.WRONG_WAY_HARD_M;
  let nextPendingWW = null;
  let isSoftWrongWayConfirmed = false;

  if (wrongWayExcess > REROUTE_CONFIG.WRONG_WAY_SOFT_M) {
    nextPendingWW = r.pendingWrongWay
      ? { ...r.pendingWrongWay, count: r.pendingWrongWay.count + 1 }
      : { startCoord: fixCoord, count: 1 };
    const movedWW = haversineMeters(
      coords.latitude,
      coords.longitude,
      nextPendingWW.startCoord.latitude,
      nextPendingWW.startCoord.longitude
    );
    isSoftWrongWayConfirmed =
      nextPendingWW.count >= REROUTE_CONFIG.WRONG_WAY_CONFIRM_FIXES ||
      movedWW > REROUTE_CONFIG.WRONG_WAY_DISTANCE_CAP_M;
  }

  const isTimeSettled = nowReal - (r.startedRealAt ?? nowReal) >= REROUTE_CONFIG.INITIAL_SETTLE_MS;
  const isAccSettled = acc === null || acc <= REROUTE_CONFIG.SETTLE_MAX_ACCURACY_M;
  const isSettled = isTimeSettled && isAccSettled;

  let rerouteReason = null;
  if (isHardDeviation) {
    rerouteReason = "hard";
  } else if (isSettled) {
    if (softDistCap) rerouteReason = "distance-cap";
    else if (softTimedOut) rerouteReason = "time";
    else if (softCountConfirmed) rerouteReason = "soft-confirmed";
    else if (isHardWrongWay || isSoftWrongWayConfirmed) rerouteReason = "wrong-way";
  }

  let rerouteCount = r.rerouteCount ?? 0;
  let rerouteCooldownMs = r.rerouteCooldownMs ?? REROUTE_CONFIG.INITIAL_COOLDOWN_MS;
  if (
    rerouteCount >= REROUTE_CONFIG.MAX_REROUTES_PER_SESSION &&
    r.lastRerouteAt &&
    nowReal - r.lastRerouteAt >= REROUTE_CONFIG.SESSION_RESET_MS
  ) {
    rerouteCount = 0;
    rerouteCooldownMs = REROUTE_CONFIG.INITIAL_COOLDOWN_MS;
  }

  const lastFromLL = r.from ? posToLatLon(r.from) : null;
  const movedSinceLastRoute = lastFromLL
    ? haversineMeters(coords.latitude, coords.longitude, lastFromLL.latitude, lastFromLL.longitude)
    : Infinity;
  let effectiveCooldown = rerouteCount > 0 && movedSinceLastRoute < REROUTE_CONFIG.STATIONARY_MOVE_M
    ? Math.max(rerouteCooldownMs, REROUTE_CONFIG.STATIONARY_COOLDOWN_MS)
    : rerouteCooldownMs;
  if (rerouteReason === "hard") {
    effectiveCooldown = Math.min(effectiveCooldown, REROUTE_CONFIG.HARD_MAX_COOLDOWN_MS);
  }
  const cooldownElapsed = rerouteCount === 0 || (nowReal - (r.lastRerouteAt ?? 0) >= effectiveCooldown);
  const isLoading = Boolean(r.loadingRoute || r.loadingWalk);
  const initialStuckOverride = isLoading &&
    movedSinceLastRoute > REROUTE_CONFIG.STUCK_INITIAL_MOVE_M &&
    nowReal - (r.startedRealAt ?? nowReal) >= REROUTE_CONFIG.STUCK_INITIAL_OVERRIDE_MS;

  const canReroute =
    !disableReroute &&
    proj &&
    (!isLoading || initialStuckOverride) &&
    !r.rerouting &&
    rerouteCount < REROUTE_CONFIG.MAX_REROUTES_PER_SESSION &&
    Boolean(rerouteReason) &&
    straightRem > arriveDistanceM &&
    cooldownElapsed;

  if (canReroute) {
    return {
      shouldReroute: true,
      rerouteReason,
      cross,
      acc,
      effSpeed,
      rerouteCount,
      toLL,
      patch: {
        remainingMeters: rem,
        minRemainingMeters: nextMinRem,
        crossTrackMeters: cross,
        snappedCoord: proj ? proj.snappedCoord : null,
        routeBearing: proj ? proj.segmentBearing : r.routeBearing,
        lastNavFixAt: nowReal,
        lastNavFixCoord: fixCoord,
        pendingDeviation: null,
        pendingWrongWay: null,
        loadingRoute: false,
        loadingWalk: false,
        rerouting: true,
        rerouteCount,
        rerouteCooldownMs,
        lastRerouteAt: nowReal,
        ...(shouldArrive ? { arrivedAt: nowOf() } : {})
      }
    };
  }

  return {
    shouldReroute: false,
    toLL,
    patch: {
      remainingMeters: rem,
      minRemainingMeters: nextMinRem,
      crossTrackMeters: cross,
      snappedCoord: proj ? proj.snappedCoord : null,
      routeBearing: proj ? proj.segmentBearing : r.routeBearing,
      lastNavFixAt: nowReal,
      lastNavFixCoord: fixCoord,
      pendingDeviation: nextPendingDev,
      pendingWrongWay: nextPendingWW,
      rerouteCount,
      rerouteCooldownMs,
      ...(shouldArrive ? { arrivedAt: nowOf() } : {})
    }
  };
}

function handleLiveNavigationGps(p, coords) {
  const ph = useStore.getState().phones[p];
  if (!ph?.route || !ph.route.isLiveRoute) return;
  const r = ph.route;
  const ev = evaluateLiveTripFix(r, coords, { arriveDistanceM: REROUTE_CONFIG.MIN_DISTANCE_TO_DEST_M });
  if (ev.shouldReroute) {
    console.log("[Parkit][Reroute]", {
      reason: ev.rerouteReason,
      cross: Number(ev.cross.toFixed(1)),
      accuracy: ev.acc,
      speed: ev.effSpeed !== null ? Number(ev.effSpeed.toFixed(2)) : null,
      rerouteCount: ev.rerouteCount
    });
    setPh(p, (q) => (q.route && q.route.spaceId === r.spaceId ? { route: { ...q.route, ...ev.patch } } : {}));
    fetchAndApplyLiveRoute(p, r.spaceId, coords, ev.toLL, { isReroute: true });
    return;
  }
  setPh(p, (q) => (q.route && q.route.spaceId === r.spaceId ? { route: { ...q.route, ...ev.patch } } : {}));
}

function handleLiveWalkGps(p, coords) {
  const ph = useStore.getState().phones[p];
  if (!ph?.walk || !ph.walk.isLiveRoute) return;
  const w = ph.walk;
  const ev = evaluateLiveTripFix(w, coords, {
    arriveDistanceM: 50,
    disableReroute: Boolean(w.isFallback),
  });
  if (ev.shouldReroute) {
    console.log("[Parkit][WalkReroute]", {
      reason: ev.rerouteReason,
      cross: Number(ev.cross.toFixed(1)),
      accuracy: ev.acc,
      speed: ev.effSpeed !== null ? Number(ev.effSpeed.toFixed(2)) : null,
      rerouteCount: ev.rerouteCount
    });
    setPh(p, (q) => (q.walk ? { walk: { ...q.walk, ...ev.patch } } : {}));
    fetchAndApplyLiveWalkRoute(p, coords, { isReroute: true });
    return;
  }
  setPh(p, (q) => (q.walk ? { walk: { ...q.walk, ...ev.patch } } : {}));
}

function makeWorld(demoMs = START, variant = "default", speed = 1) {
  return { clock: makeClock(demoMs, speed), spaces: makeSpaces(demoMs, variant), searchers: makeSearchers(), events: [], seq: 1 };
}

const defaultPhone = () => ({
  nav: ["welcome"],
  dir: 1,
  sheet: null,
  toast: null,
  auth: "none",
  accountType: null,
  userId: null,
  authBusy: false,
  bootstrapped: false,
  upgradeModal: null,
  stopAlertModal: false,
  gps: null,
  ...vehicleSelection(null),
  perms: { loc: "unset", notif: "unset", motion: "unset" },
  settings: { alertMe: true, wake: true, alerts: 3, dist: 400 },
  settingsBusy: false,
  pos: DEFAULT_LIVE_POS,
  origin: "here",
  target: null,
  watch: null,
  ping: null,
  route: null,
  walk: null,
  parked: null,
  parkedCarLoading: false,
  parkBusy: false,
  leaveBusy: false,
  carTooFarError: null,
  stats: { passed: 11, helped: 8 },
  gave: { venloer: 7, wahlen: 3, philipp: 1 },
  pick: null,
  released: null,
  offline: false,
  offlineAt: null,
  reported: [],
  savedPlaces: [],
  savedPlacesLoading: false,
  deletingPlaceId: null,
  selectedSavedPlaceId: null,
  pinnedPlaceIds: null,
  placesTab: "all",
  nearbyPlaceResult: null,
  nearbyPlaceLoading: false,
  roadSearchQuery: "",
  roadSearchResults: [],
  roadSearchMessage: null,
  roadSearchError: null,
  searchingRoads: false,
  selectedRoad: null,
  loadingSlots: false,
  lost: null,
  intro: false
});

const initial = () => ({
  lang: "en",
  world: makeWorld(),
  phones: { A: defaultPhone(), B: { ...defaultPhone(), nav: ["home"] } },
  savedAt: Date.now()
});

const KEY = "parkit-demo-v1";
const useStore = create()(initial);
const nowOf = (s = useStore.getState()) => demoNow(s.world.clock);

function useNow(period = 1e3) {
  const clock = useStore((s) => s.world.clock);
  const [, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((n) => n + 1), period);
    return () => clearInterval(t);
  }, [period]);
  return demoNow(clock);
}

const PhoneCtx = createContext("A");
const PhoneProvider = PhoneCtx.Provider;
const usePhoneId = () => useContext(PhoneCtx);
const usePh = () => {
  const id = usePhoneId();
  return useStore((s) => s.phones[id]);
};
const useWorld = () => useStore((s) => s.world);
const top = (ph) => ph.nav[ph.nav.length - 1];

function setPh(p, f) {
  useStore.setState((s) => ({ phones: { ...s.phones, [p]: { ...s.phones[p], ...f(s.phones[p], s) } } }));
}
function setWorld(f) {
  useStore.setState((s) => ({ world: { ...s.world, ...f(s.world) } }));
}

const other = (p) => (p === "A" ? "B" : "A");

function hasValidCoords(c) {
  return Boolean(
    c &&
    typeof c.latitude === "number" &&
    typeof c.longitude === "number" &&
    Number.isFinite(c.latitude) &&
    Number.isFinite(c.longitude) &&
    c.latitude >= -90 &&
    c.latitude <= 90 &&
    c.longitude >= -180 &&
    c.longitude <= 180
  );
}

// A road search can return spaces on several nearby streets. Only reuse
// the selected road for a point at the selected location.
function samePoint(a, b) {
  return hasValidCoords(a) && hasValidCoords(b) &&
    haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude) <= 12;
}

function streetAt(coords, record) {
  return samePoint(coords, record) ? cleanStreet(record.street) : null;
}

async function resolveEventStreet(coords, { slot, spaces, selectedRoad, route, parkedStreet }) {
  // Map slots use .street for an internal graph ID, never for the API.
  const known = cleanStreet(parkedStreet) ||
    (samePoint(coords, slot) && cleanStreet(slot.streetName)) ||
    (samePoint(coords, route?.to) && cleanStreet(route?.streetName)) ||
    (!route?.to && cleanStreet(route?.streetName));
  if (known) return known;
  // A direct PARK or LEAVE might not have a route or a slot ID.
  const matchingSlot = spaces.find(
    (sp) => sp.isBackend && cleanStreet(sp.streetName) && samePoint(coords, sp),
  );
  const road = cleanStreet(matchingSlot?.streetName) || streetAt(coords, selectedRoad);
  if (road) return road;
  const { latitude, longitude } = coords;
  await resolveAreaName(latitude, longitude, { requireRoad: true });
  const resolved = cleanStreet(getCachedStreet(latitude, longitude));
  if (!resolved) {
    console.warn('[Parkit][ParkingEvent] Street could not be resolved for coordinates; sending null', {
      latitude,
      longitude,
    });
  }
  return resolved;
}

function mapBackendParkedCar(parkedCar, distanceMeters = null, walkMinutes = null, prevParked = null, savedStreet = null) {
  if (!parkedCar || !hasValidCoords(parkedCar)) return null;
  if (!samePoint(prevParked?.pos, parkedCar)) prevParked = null;
  const parsedAt = parkedCar.parkedAt ? Date.parse(parkedCar.parkedAt) : NaN;
  const atMs = Number.isFinite(parsedAt) ? parsedAt : (prevParked?.at ?? Date.now());
  const streetName = cleanStreet(parkedCar.street) || cleanStreet(parkedCar.streetName) ||
    cleanStreet(prevParked?.streetName) || streetAt(parkedCar, savedStreet) ||
    cleanStreet(getCachedStreet(parkedCar.latitude, parkedCar.longitude));
  const houseNumber = parkedCar.houseNumber !== undefined && parkedCar.houseNumber !== null && String(parkedCar.houseNumber).trim()
    ? String(parkedCar.houseNumber).trim()
    : null;
  const displayTitle = streetName
    ? `${streetName}${houseNumber ? ` ${houseNumber}` : ""}`
    : L("Pinned location", "Markierter Standort");
  return {
    at: atMs,
    parkedAtIso: parkedCar.parkedAt ?? prevParked?.parkedAtIso ?? null,
    vehicleType: normalizeVehicleType(parkedCar.vehicleType) ?? prevParked?.vehicleType ?? null,
    spaceId: prevParked?.spaceId ?? null,
    pos: {
      latitude: parkedCar.latitude,
      longitude: parkedCar.longitude,
      street: prevParked?.street ?? "live",
    },
    street: prevParked?.street ?? "live",
    no: houseNumber ?? prevParked?.no ?? null,
    streetName,
    houseNumber,
    displayTitle,
    quarter: DEFAULT_REGION.name,
    distanceMeters: typeof distanceMeters === "number" && Number.isFinite(distanceMeters) ? Math.round(distanceMeters) : null,
    walkMinutes: typeof walkMinutes === "number" && Number.isFinite(walkMinutes) ? walkMinutes : null,
    isBackendCar: true,
    localSavedRealAt: prevParked?.localSavedRealAt ?? null,
  };
}

function mapBackendSlot(slot, now, reportedIds = []) {
  const freedReal = slot.lastFreeAt
    ? Date.parse(slot.lastFreeAt) || Date.now()
    : (Date.parse(slot.createdAt || "") || Date.now());
  const xy = latLonToXy(slot.latitude, slot.longitude);
  const nearLocal = Math.abs(xy.x) < 1500 && Math.abs(xy.y) < 1500;
  const snapped = nearLocal ? snap(xy) : { latitude: slot.latitude, longitude: slot.longitude, street: "live" };
  const areaLabel = slot.city || slot.area || DEFAULT_REGION.name;
  // The map uses 'street' for a graph ID. Keep the backend name separately.
  const streetName = cleanStreet(slot.street) || cleanStreet(slot.streetName);
  const customTitle = cleanStreet(slot.name) || cleanStreet(slot.address);
  const vehicleTag = slot.vehicleType ? ` · ${slot.vehicleType}` : "";
  const isReported = Boolean(
    slot.status === "FLAGGED" ||
    slot.reported === true ||
    slot.isReported === true ||
    (typeof slot.reportCount === "number" && slot.reportCount > 0) ||
    (slot.reportCount == null && slot.reported == null && slot.isReported == null && reportedIds.includes(slot.id))
  );
  return {
    id: slot.id,
    userId: slot.userId,
    latitude: slot.latitude,
    longitude: slot.longitude,
    pos: nearLocal ? snapped : { latitude: slot.latitude, longitude: slot.longitude, street: snapped.street },
    street: snapped.street || "live",
    no: null,
    quarter: nearLocal ? streetById(snapped.street).quarter : areaLabel,
    streetName,
    displayTitle: streetName || (nearLocal
      ? `${streetById(snapped.street).short}`
      : (customTitle || L("Parking spot", "Parkplatz"))),
    side: 1,
    kerbLen: 34,
    slot: null, // backend does not enforce vehicle length yet
    vehicleType: slot.vehicleType ?? null,
    lastOccupiedAt: slot.lastOccupiedAt ?? null,
    lastFreeAt: slot.lastFreeAt ?? null,
    usageCount: slot.usageCount ?? 0,
    freedAt: now,
    freedAtRealMs: freedReal,
    status: slot.status === "FREE" || slot.status === "FLAGGED" ? "free" : "taken",
    isReported,
    landmark: [
      isReported
        ? `Reported slot${vehicleTag}`
        : `${slot.usageCount ? `Used ${slot.usageCount} ${slot.usageCount === 1 ? "time" : "times"}` : "Free parking spot"}${vehicleTag}`,
      isReported
        ? `Gemeldeter Platz${vehicleTag}`
        : `${slot.usageCount ? `${slot.usageCount}-mal genutzt` : "Freier Parkplatz"}${vehicleTag}`
    ],
    isBackend: true
  };
}

function vehicleSelection(value, previous) {
  const userVehicleType = normalizeVehicleType(value);
  // A nearby response can omit the type. Keep the current driver's confirmed choice.
  return {
    userVehicleType,
    car: userVehicleType?.toLowerCase() ?? previous?.car ?? "sedan",
    carChosen: Boolean(userVehicleType || previous?.carChosen)
  };
}

function driverVehicleType(ph, session) {
  // The UI preselects a sedan before setup. A slot's type belongs to its previous driver.
  return normalizeVehicleType(ph.userVehicleType) ??
    (ph.carChosen ? normalizeVehicleType(ph.car) : null) ??
    normalizeVehicleType(session.vehicleType);
}

function errorMessageForUser(err) {
  if (err instanceof ApiError) {
    if (err.status === 429) {
      return L("Too many attempts. Please wait a moment and try again.", "Zu viele Versuche. Bitte warte kurz und versuche es erneut.");
    }
    if (err.error === "Account Unavailable") {
      return L("This account is unavailable or blocked.", "Dieses Konto ist nicht verfügbar oder gesperrt.");
    }
    return err.message;
  }
  return L("Could not reach Parkit server. Check your connection.", "Parkit-Server nicht erreichbar. Prüfe deine Verbindung.");
}

// Register centralized API callbacks for 401 refresh, 403 Guest Restricted, and Account Unavailable
registerApiCallbacks({
  onTokensUpdated: (session) => {
    setPh("A", (ph) => ({
      userId: session.userId ?? ph.userId,
      accountType: session.accountType ?? ph.accountType,
      auth: session.accountType === "REGISTERED" ? "google" : session.accountType === "GUEST" ? "guest" : ph.auth
    }));
  },
  onGuestAccessRestricted: () => {
    setPh("A", () => ({
      upgradeModal: {
        reason: "restricted",
        message: L(
          "Continue with Google to report spots. Your vehicle and session stay saved.",
          "Melde dich mit Google an, um einen Platz zu melden."
        )
      }
    }));
  },
  onAccountUnavailable: (err) => {
    alerts.reset();
    stopLocationTracking();
    setPh("A", () => ({
      auth: "none",
      accountType: null,
      userId: null,
      upgradeModal: {
        reason: "blocked",
        message: err?.message || L("Your account is blocked or deleted.", "Dein Konto ist gesperrt oder gelöscht.")
      },
      nav: ["signin"],
      dir: -1
    }));
  },
  onSessionExpired: () => {
    alerts.reset();
    stopLocationTracking();
    setPh("A", () => ({
      auth: "none",
      accountType: null,
      userId: null,
      nav: ["signin"],
      dir: -1,
      toast: { msg: L("Session expired. Please sign in again.", "Sitzung abgelaufen. Bitte melde dich erneut an."), at: Date.now() }
    }));
  }
});

function tripInfo(t, now, speed = DRIVE_SPEED, gpsOverride = null) {
  if (t.isLiveRoute) {
    const toLL = posToLatLon(t.to);
    const hasCoords = Array.isArray(t.lngLats) && t.lngLats.length >= 2;
    const totalLen = Math.max(
      t.apiDistance || (hasCoords ? routeCoordsDistanceMeters(t.lngLats) : haversineMeters(posToLatLon(t.from).latitude, posToLatLon(t.from).longitude, toLL.latitude, toLL.longitude)),
      1
    );
    const curLL = gpsOverride ?? posToLatLon(t.from);
    const straightRem = haversineMeters(curLL.latitude, curLL.longitude, toLL.latitude, toLL.longitude);
    const proj = gpsOverride && hasCoords ? projectPointOntoRoute(gpsOverride, t.lngLats) : null;
    const rest = gpsOverride
      ? (proj ? Math.max(proj.remainingMeters, straightRem) : (hasCoords ? Math.max(remainingRouteMeters(gpsOverride, t.lngLats), straightRem) : straightRem))
      : totalLen;
    const travelled = Math.max(0, totalLen - rest);
    const arrived = Boolean(t.arrivedAt) || (Boolean(gpsOverride) && straightRem <= 30);
    const etaMs = t.apiDuration && totalLen > 0
      ? (t.apiDuration * 1000) * (rest / totalLen)
      : (rest / speed) * 1e3;
    return {
      route: { pts: [], segs: [], len: totalLen },
      len: totalLen,
      travelled,
      rest,
      arrived,
      etaMs
    };
  }
  const r = t.lngLats && t.lngLats.length >= 2
    ? (() => {
      const pts = t.lngLats.map(([lon, lat]) => latLonToXy(lat, lon));
      const segs = [];
      let len = 0;
      for (let i = 1; i < pts.length; i += 1) {
        const l = dist(pts[i - 1], pts[i]);
        segs.push({ a: pts[i - 1], b: pts[i], street: t.street || "venloer", len: l });
        len += l;
      }
      return { pts, segs, len: Math.max(len, 1) };
    })()
    : findRoute(t.from, t.to, speed === WALK_SPEED ? "walk" : "drive");
  const travelled = Math.min(r.len, Math.max(0, ((now - t.startedAt) / 1e3) * speed));
  return { route: r, len: r.len, travelled, rest: r.len - travelled, arrived: travelled >= r.len - 0.5, etaMs: ((r.len - travelled) / speed) * 1e3 };
}

function occupiedNear(ph, spaces) {
  const cur = ph.gps ?? ph.pos;
  const isLive = Boolean(ph.gps || !isNearEhrenfeld(cur));
  if (isLive) {
    const hereLL = posToLatLon(cur);
    return spaces
      .filter((x) => x.status === "taken")
      .map((x) => {
        const ll = posToLatLon(spacePos(x));
        return { x, d: haversineMeters(hereLL.latitude, hereLL.longitude, ll.latitude, ll.longitude) };
      })
      .filter((item) => item.d <= 5000)
      .sort((a, b) => a.d - b.d)
      .map((item) => item.x);
  }
  const here = netPt(ph.pos);
  return spaces.filter((x) => x.status === "taken").sort((a, b) => dist(netPt(spacePos(a)), here) - dist(netPt(spacePos(b)), here));
}
function leavingSpace(ph, spaces) {
  const own = ph.parked?.spaceId ? spaces.find((x) => x.id === ph.parked.spaceId) : void 0;
  if (own) return own;
  const marked = ph.pick ? spaces.find((x) => x.id === ph.pick) : void 0;
  return marked ?? occupiedNear(ph, spaces)[0];
}
const nearbyTold = (w, p, exclude, phones) => {
  const target = spacePos(p);
  const ds = [];
  for (const d of w.searchers) if (d.watching) {
    const m = findRoute(d.pos, target).len;
    if (m <= 400) ds.push(m);
  }
  for (const id of ["A", "B"]) {
    const ph = phones[id];
    if (id !== exclude && ph.watch && ph.settings.alertMe) ds.push(findRoute(ph.pos, target).len);
  }
  return { told: ds.length, nearest: ds.length ? Math.min(...ds) : 0 };
};
function freeSpaceNow(spaceId, by, opts = {}) {
  const s = useStore.getState();
  const now = nowOf(s);
  const sp = s.world.spaces.find((x) => x.id === spaceId);
  if (!sp) return { told: 0, nearest: 0 };
  const exclude = by === "ambient" ? null : by;
  const { told, nearest } = nearbyTold(s.world, sp, exclude, s.phones);
  const watchers = ["A", "B"].filter((id) => id !== exclude && s.phones[id].watch && s.phones[id].settings.alertMe && s.phones[id].watch.pings < s.phones[id].settings.alerts && fits(s.phones[id].car, sp));
  setWorld((w) => ({ spaces: w.spaces.map((x) => (x.id === spaceId ? { ...x, status: "free", freedAt: now, freedAtRealMs: Date.now() } : x)) }));
  for (const id of watchers) {
    const near = findRoute(s.phones[id].pos, spacePos(sp)).len <= 400 ? 1 : 0;
    setPh(id, (ph) => ({
      ping: { spaceId, at: now, told: Math.max(0, told - near) },
      watch: ph.watch ? { ...ph.watch, pings: ph.watch.pings + 1 } : ph.watch,
      nav: top(ph) === "notif" ? ph.nav : [...ph.nav, "notif"],
      dir: 1,
      sheet: null
    }));
  }
  if (opts.ambientTaker !== false && watchers.length === 0) {
    const d = s.world.searchers.filter((x) => x.watching).map((x) => findRoute(x.pos, spacePos(sp)).len).sort((a, b) => a - b)[0] ?? 250;
    scheduleEv("take", spaceId, now + (d / DRIVE_SPEED) * 1e3 + 6e3, "ambient");
  }
  return { told, nearest };
}
function scheduleEv(kind, spaceId, atMs, by) {
  setWorld((w) => ({ events: [...w.events, { id: w.seq, at: atMs, kind, spaceId, by }], seq: w.seq + 1 }));
}
function takeSpace(spaceId, by) {
  const s = useStore.getState();
  const sp = s.world.spaces.find((x) => x.id === spaceId);
  if (!sp || sp.status !== "free") return;
  setWorld((w) => ({ spaces: w.spaces.map((x) => (x.id === spaceId ? { ...x, status: "taken" } : x)) }));
  for (const id of ["A", "B"]) {
    const ph = useStore.getState().phones[id];
    if (ph.released && ph.released.spaceId === spaceId && !ph.released.taken) {
      setPh(id, (q) => ({ stats: { ...q.stats, helped: q.stats.helped + 1 }, released: q.released ? { ...q.released, taken: true } : q.released }));
    }
    if (id !== by && ph.route && ph.route.spaceId === spaceId && !ph.route.arrivedAt) {
      const when = nowOf(s);
      const info = tripInfo(ph.route, when);
      const here = snap(pointAlong(info.route, info.travelled).pt);
      setPh(id, (q) => ({ route: null, pos: here, lost: { spaceId, at: when }, nav: [...q.nav.filter((n) => n !== "ontheway"), "taken"], dir: 1, sheet: null }));
    }
    if (id !== by && ph.ping && ph.ping.spaceId === spaceId && top(ph) === "notif") {
      setPh(id, (q) => ({ ping: null, nav: q.nav.slice(0, -1), dir: -1 }));
    }
    if (id !== by && ph.ping && ph.ping.spaceId === spaceId && top(ph) === "freed") {
      setPh(id, (q) => ({ ping: null, nav: q.nav.filter((n) => n !== "notif" && n !== "freed"), dir: -1, sheet: null, toast: { msg: L("That space has just been taken. We keep watching.", "Der Platz ist gerade vergeben worden. Wir schauen weiter."), at: Date.now() } }));
    }
  }
}
const STOP_AFTER = 2e4;
function tick() {
  const s = useStore.getState();
  const now = nowOf(s);
  const due = s.world.events.filter((e) => !e.done && e.at <= now);
  if (due.length) {
    setWorld((w) => ({ events: w.events.map((e) => (due.includes(e) ? { ...e, done: true } : e)) }));
    for (const e of due) {
      if (e.kind === "take") takeSpace(e.spaceId, e.by);
      else freeSpaceNow(e.spaceId, e.by);
    }
  }
  for (const id of ["A", "B"]) {
    const ph = useStore.getState().phones[id];
    if (ph.watch && !ph.alertSession && top(ph) === "armed" && now - ph.watch.since >= ALERT_DURATION_MS) {
      actions.stopWatching(id);
      continue;
    }
    if (ph.route) {
      const info = tripInfo(ph.route, now, DRIVE_SPEED, ph.gps);
      if (info.arrived && !ph.route.arrivedAt) {
        const sp = useStore.getState().world.spaces.find((x) => x.id === ph.route.spaceId);
        setPh(id, (q) => ({
          route: q.route ? { ...q.route, arrivedAt: now } : null,
          pos: q.route?.isLiveRoute ? (q.gps ?? q.pos) : ph.route.to
        }));
        if (sp && sp.status === "gone") setPh(id, (q) => ({ nav: [...q.nav.filter((n) => n !== "ontheway"), "notthere"], dir: 1 }));
      } else if (!ph.route.isLiveRoute && ph.route.arrivedAt && now - ph.route.arrivedAt >= STOP_AFTER && top(ph) === "ontheway") {
        setPh(id, (q) => ({ nav: [...q.nav, "markparked"], dir: 1 }));
      }
    }
    if (ph.walk) {
      const info = tripInfo(ph.walk, now, WALK_SPEED);
      if (info.arrived && !ph.walk.arrivedAt) {
        setPh(id, (q) => ({ walk: q.walk ? { ...q.walk, arrivedAt: now } : null, pos: ph.walk.to }));
      } else if (ph.walk.arrivedAt && now - ph.walk.arrivedAt >= 2500 && top(ph) === "walk") {
        setPh(id, (q) => ({ walk: null, nav: [...q.nav.slice(0, -1), "confirm"], dir: 1 }));
      }
    }
  }
}

function getEffectiveLatLon(ph) {
  if (ph.gps && typeof ph.gps.latitude === "number" && typeof ph.gps.longitude === "number") {
    return ph.gps;
  }
  return posToLatLon(ph.pos);
}


function combineSlots(base, extra) {
  const byId = new Map(base.map(x => [x.id,x]));
  for (const x of extra) {
    const streetName = x.streetName || byId.get(x.id)?.streetName;
    byId.set(x.id, streetName ? { ...x, streetName, displayTitle: streetName } : x);
  }
  return [...byId.values()];
}

function refreshMapSlots(p) {
  const ph = useStore.getState().phones[p];
  if (ph.selectedSavedPlaceId) return actions.selectSavedPlace(p, ph.selectedSavedPlaceId);
  const fallbackCoords =
    ph.selectedRoad ??
    (!hasValidCoords(ph.gps) && hasValidCoords(ph.alertSession) ? ph.alertSession : null);
  return actions.fetchNearbySlots(p, fallbackCoords, { force: true });
}

const alerts = createAlerts({
  fail: err => actions.toast("A", errorMessageForUser(err), {tone:"error"}),
  publish(session, slots, event) {
    const ph = useStore.getState().phones.A;
    if (!session && !ph.alertSession) return;
    const changed = session?.sessionId !== ph.alertSession?.sessionId;
    const returnToMap = !session && top(ph) === "armed";
    const pins = slots.map(slot => ({ ...mapBackendSlot(slot, nowOf(), ph.reported), alertPin: true }));
    setWorld(w => ({
      // Keep the last live pins visible until the map refresh replaces them.
      spaces: returnToMap
        ? w.spaces.filter(x => x.isBackend).map(x => x.alertPin ? { ...x, alertPin: false } : x)
        : combineSlots(w.spaces.filter(x => !x.alertPin || ph.route?.spaceId === x.id), pins)
    }));
    setPh("A", q => {
      const openRestoredArmed = Boolean(
        event?.restored &&
        q.nav.length === 1 &&
        top(q) === "home" &&
        !q.route &&
        !q.walk &&
        !q.sheet
      );
      return {
        alertSession: session,
        ...(changed ? { alertSpot: null, ...(q.toast?.alertId ? { toast: null } : {}) } : {}),
        ...(!session ? { stopAlertModal: false } : {}),
        // User-initiated START_SEARCH or cold-start restore on home opens the 30-min Alert Armed screen.
        ...(event?.armed || openRestoredArmed ? { nav: ["home", "armed"], dir: 1, sheet: null, route: null } : {}),
        ...(!session && q.nav.includes("armed") ? {
          nav: returnToMap ? ["home"] : q.nav.filter(screen => screen !== "armed"),
          dir: -1,
        } : {}),
        ...(event?.home ? { nav: ["home"], sheet: null, route: null } : {}),
        ...(event?.spot ? { alertSpot: event.spot, toast: {
          alertId: event.spot.id, at: Date.now(),
          title: L("Parking available", "Parkplatz frei"),
          msg: L("Tap for directions", "Tippen zum Navigieren") +
            (Number.isFinite(event.spot.distanceMeters) ? " - " + event.spot.distanceMeters + " m" : "")
        } } : {})
      };
    });
    if (returnToMap) refreshMapSlots("A");
  }
});

const actions = {
  alerts,
  async navigateAlert(p) {
    const current = () => useStore.getState().phones[p];
    const spot = current().alertSpot;
    if (!spot) return;
    if (!hasValidCoords(current().gps)) {
      await actions.refreshLocation(p);
      if (current().alertSpot?.id !== spot.id) return;
      if (!hasValidCoords(current().gps)) {
        actions.toast(p, L("Enable GPS and try directions again.", "GPS aktivieren und erneut versuchen."));
        return;
      }
    }
    actions.takeMeThere(p, spot.id);
  },
  // ---------------- Backend Lifecycle & Auth ----------------
  async bootstrap(p) {
    try {
      const { restored, session } = await bootstrapSession();
      if (!restored) {
        setPh(p, () => ({ bootstrapped: true }));
        return;
      }

      // Open the map immediately using cached last `pos` as temporary center, but keep `gps: null`
      // until a fresh live GPS fix arrives so stale coordinates never masquerade as live GPS.
      const isReg = session.accountType === "REGISTERED";
      const cachedGps = hasValidCoords(session.lastGps) ? session.lastGps : null;
      const savedPinned = Array.isArray(session.pinnedPlaceIds) ? session.pinnedPlaceIds : null;
      lastPersistedGps = cachedGps;

      setPh(p, () => ({
        auth: isReg ? "google" : "guest",
        accountType: session.accountType ?? "GUEST",
        userId: session.userId ?? null,
        ...vehicleSelection(session.vehicleType),
        reported: Array.isArray(session.reportedSlotIds) ? session.reportedSlotIds : [],
        pinnedPlaceIds: savedPinned,
        intro: true,
        ...(cachedGps ? { pos: cachedGps } : {}),
      }));

      // Resolve any active 30-min alert before dismissing the splash P icon so the map never flashes first.
      if (p === "A") {
        let alertCheckTimer = null;
        try {
          await Promise.race([
            actions.alerts.sync(),
            new Promise((resolve) => {
              alertCheckTimer = setTimeout(resolve, 2500);
            }),
          ]);
        } finally {
          if (alertCheckTimer) clearTimeout(alertCheckTimer);
        }
      }

      const hasActiveAlert = Boolean(useStore.getState().phones[p]?.alertSession);
      setPh(p, () => ({
        bootstrapped: true,
        nav: hasActiveAlert ? ["home", "armed"] : ["home"],
        dir: 1
      }));

      actions.fetchSettings(p);
      actions.fetchNearbySlots(p, cachedGps);
      actions.fetchParkedCar(p, cachedGps);
      if (isReg) actions.fetchSavedPlaces(p);

      // Fetch live GPS & start continuous tracking immediately in background
      const granted = await hasLocationPermission();
      if (granted) {
        setPh(p, (q) => ({ perms: { ...q.perms, loc: "on" } }));
        actions.startLocationTracking(p);
      }
    } catch {
      setPh(p, () => ({ bootstrapped: true }));
    }
  },

  async continueAsGuest(p) {
    setPh(p, () => ({ authBusy: true }));
    try {
      const session = await loginOrRestoreGuest();
      setPh(p, () => ({
        auth: "guest",
        accountType: session.accountType ?? "GUEST",
        userId: session.userId ?? null,
        ...vehicleSelection(session.vehicleType),
        authBusy: false
      }));
      actions.fetchSettings(p);
      actions.fetchParkedCar(p);
      actions.go(p, "cartype");
    } catch (err) {
      setPh(p, () => ({ authBusy: false }));
      actions.toast(p, errorMessageForUser(err));
    }
  },

  async continueWithGoogle(p, opts = {}) {
    const ph = useStore.getState().phones[p];
    const isGuestUpgrade = opts.upgrade === true || ph.accountType === "GUEST" || ph.auth === "guest";
    setPh(p, () => ({ authBusy: true }));
    try {
      if (isGuestUpgrade && !opts.forceNormalLogin) {
        await startGuestGoogleUpgrade();
      } else {
        await startNormalGoogleLogin();
      }
      setPh(p, () => ({ authBusy: false }));
    } catch (err) {
      setPh(p, () => ({ authBusy: false }));
      actions.toast(p, errorMessageForUser(err));
    }
  },

  async handleAuthDeepLink(p, url) {
    const result = await processAuthDeepLink(url);
    if (!result) return;

    if (result.kind === "success") {
      const { session } = result;
      const ph = useStore.getState().phones[p];
      const cur = top(ph);
      const inSetup = ["welcome", "signin", "ob1", "ob2", "ob3", "ob4", "ob5", "ob6", "ob7", "ob8", "ob9"].includes(cur);
      const sameUser = ph.userId && ph.userId === session.userId;
      const vehicle = vehicleSelection(sameUser ? driverVehicleType(ph, session) : session.vehicleType);
      const nextScreen = inSetup ? (vehicle.carChosen ? "home" : "cartype") : cur;
      await saveSessionPatch({ setupComplete: nextScreen === "home" || !inSetup });
      setPh(p, (q) => ({
        auth: session.accountType === "REGISTERED" ? "google" : "guest",
        accountType: session.accountType,
        userId: session.userId,
        ...vehicle,
        ...(!sameUser ? { parked: null } : {}),
        authBusy: false,
        authRevision:(q.authRevision || 0)+1,
        upgradeModal: null,
        nav: inSetup ? [...q.nav, nextScreen] : q.nav,
        dir: 1,
        toast: {
          msg: L("Signed in with Google.", "Mit Google angemeldet."),
          at: Date.now()
        }
      }));
      actions.fetchSettings(p);
      actions.fetchNearbySlots(p);
      actions.fetchParkedCar(p);
      actions.startLocationTracking(p);
      if (session.accountType === "REGISTERED") actions.fetchSavedPlaces(p);
      return;
    }

    // Failure deep-link codes
    setPh(p, () => ({ authBusy: false }));
    switch (result.errorCode) {
      case "LINK_STATE_INVALID":
        actions.toast(p, L("Upgrade link expired or already used. Please try again.", "Der Upgrade-Link ist abgelaufen. Bitte versuche es erneut."));
        break;
      case "GOOGLE_ACCOUNT_ALREADY_LINKED":
        setPh(p, () => ({
          upgradeModal: {
            reason: "conflict",
            message: L(
              "This Google account is already linked to another ParkIt account. Sign in to that account instead?",
              "Dieses Google-Konto ist bereits mit einem anderen ParkIt-Konto verknüpft. Stattdessen dort anmelden?"
            )
          }
        }));
        break;
      case "ACCOUNT_BLOCKED":
        await logoutSession({ deleteAccount: true });
        setPh(p, () => ({
          auth: "none",
          accountType: null,
          userId: null,
          upgradeModal: {
            reason: "blocked",
            message: L("This account is blocked or deleted.", "Dieses Konto ist gesperrt oder gelöscht.")
          },
          nav: ["signin"],
          dir: -1
        }));
        break;
      default:
        actions.toast(p, L("Google sign-in could not be completed. Please try again.", "Google-Anmeldung fehlgeschlagen. Bitte versuche es erneut."));
        break;
    }
  },

  async saveCarType(p, car, fromSettings) {
    setPh(p, () => ({ authBusy: true }));
    try {
      const vehicleType = validateVehicleType(car);
      const session = await getSession();
      if (session.accessToken || session.refreshToken || (session.accountType === "GUEST" && session.guestSecret)) {
        await userUpdateVehicleType(vehicleType);
      }
      await saveSessionPatch({ vehicleType });
      setPh(p, () => ({ ...vehicleSelection(vehicleType), authBusy: false }));
    } catch (err) {
      setPh(p, () => ({ authBusy: false }));
      actions.toast(p, errorMessageForUser(err));
      return;
    }
    const { nav } = useStore.getState().phones[p];
    if (fromSettings || nav[nav.length - 2] === "markparked") actions.back(p);
    else actions.go(p, "perm");
  },

  async completePermissions(p, permsPatch, fromSettings) {
    setPh(p, q => ({ perms: {...permsPatch,notif:q.perms.notif} }));
    await saveSessionPatch({ setupComplete: true });
    if (permsPatch.loc === "on") {
      const coords = await getCurrentCoordinates(4000);
      if (coords) {
        setPh(p, () => ({ gps: coords }));
        actions.fetchNearbySlots(p, coords);
      } else {
        actions.fetchNearbySlots(p);
      }
      actions.startLocationTracking(p);
    } else {
      actions.fetchNearbySlots(p);
    }
    if (fromSettings) actions.back(p);
    else actions.reset(p, "home");
  },

  async startLocationTracking(p) {
    const granted = await hasLocationPermission();
    const ph = useStore.getState().phones[p];
    if (!granted && ph.perms.loc !== "on") return;

    if (!stopGpsWatch) {
      stopGpsWatch = watchDeviceCoordinates((coords) => {
        actions.onGpsFix(p, coords);
      });
    }

    if (!useStore.getState().phones[p]?.gps) {
      const coords = await getCurrentCoordinates();
      if (coords) {
        actions.onGpsFix(p, coords);
      }
    }
  },

  onGpsFix(p, coords) {
    if (!coords || typeof coords.latitude !== "number" || typeof coords.longitude !== "number") return;
    setPh(p, (q) => {
      let parkedPatch = null;
      let clearTooFar = false;
      if (q.parked) {
        const pkLL = posToLatLon(q.parked.pos);
        const liveDist = Math.round(
          haversineMeters(coords.latitude, coords.longitude, pkLL.latitude, pkLL.longitude)
        );
        const liveWalkMin = liveDist <= 50 ? 1 : Math.max(1, Math.round(liveDist / WALK_SPEED / 60));
        parkedPatch = {
          ...q.parked,
          distanceMeters: liveDist,
          walkMinutes: liveWalkMin,
        };
        if (liveDist <= 50 && q.carTooFarError) {
          clearTooFar = true;
        }
      }
      return {
        gps: coords,
        perms: q.perms.loc === "on" ? q.perms : { ...q.perms, loc: "on" },
        ...(parkedPatch ? { parked: parkedPatch } : {}),
        ...(clearTooFar ? { carTooFarError: null } : {}),
      };
    });
    if (p === "A" && hasValidCoords(coords)) alerts.move(coords);
    handleLiveNavigationGps(p, coords);
    handleLiveWalkGps(p, coords);
    if (
      !lastPersistedGps ||
      haversineMeters(
        coords.latitude,
        coords.longitude,
        lastPersistedGps.latitude,
        lastPersistedGps.longitude
      ) > 50
    ) {
      lastPersistedGps = { latitude: coords.latitude, longitude: coords.longitude };
      saveSessionPatch({ lastGps: lastPersistedGps }).catch(() => {});
    }
    const curPh = useStore.getState().phones[p];
    if (curPh?.route?.isLiveRoute || curPh?.walk?.isLiveRoute || curPh?.selectedSavedPlaceId || curPh?.selectedRoad) return;
    const movedSinceFetch = !lastSlotsFetchCoords
      || haversineMeters(
        coords.latitude,
        coords.longitude,
        lastSlotsFetchCoords.latitude,
        lastSlotsFetchCoords.longitude
      ) > 250;
    if (movedSinceFetch) {
      actions.fetchNearbySlots(p, coords);
    }
  },

  async refreshLocation(p) {
    const granted = await hasLocationPermission();
    if (!granted && useStore.getState().phones[p].perms.loc !== "on") {
      actions.fetchNearbySlots(p);
      return;
    }
    const coords = await getCurrentCoordinates();
    if (coords) {
      actions.onGpsFix(p, coords);
    } else {
      actions.fetchNearbySlots(p);
    }
    actions.startLocationTracking(p);
  },

  async fetchSettings(p) {
    const session = await getSession();
    if (!session.accessToken && !session.refreshToken && !(session.accountType === "GUEST" && session.guestSecret)) return null;
    try {
      const res = await userGetSettings({ suppressGuestPrompt: true });
      if (res?.settings) {
        applyBackendSettings(p, res.settings);
      }
      return res?.settings ?? null;
    } catch {
      return null;
    }
  },

  async fetchParkedCar(p, coordsOverride = null, { preserveRecentLocalPark = true } = {}) {
    const session = await getSession();
    if (!session.accessToken && !session.refreshToken && !(session.accountType === "GUEST" && session.guestSecret)) {
      return null;
    }
    const reqSeq = ++getCarReqSeq;
    const ph0 = useStore.getState().phones[p];
    const gpsCoords = hasValidCoords(coordsOverride)
      ? coordsOverride
      : (hasValidCoords(ph0?.gps) ? ph0.gps : null);

    setPh(p, () => ({ parkedCarLoading: true }));
    try {
      const res = await userGetCar(gpsCoords, { suppressGuestPrompt: true });
      if (reqSeq !== getCarReqSeq) return null;
      const curPh = useStore.getState().phones[p];
      if (!res?.parkedCar) {
        const recentLocalPark =
          preserveRecentLocalPark &&
          curPh?.parked?.localSavedRealAt &&
          Date.now() - curPh.parked.localSavedRealAt < 8000;
        setPh(p, () => ({
          parkedCarLoading: false,
          ...(recentLocalPark ? {} : { parked: null, walk: null, carTooFarError: null }),
        }));
        return null;
      }
      const nextParked = mapBackendParkedCar(
        res.parkedCar,
        res.distanceMeters,
        res.walkMinutes,
        curPh?.parked,
        session.parkedStreet
      );
      setPh(p, (q) => ({
        parkedCarLoading: false,
        parked: nextParked ?? q.parked,
        ...(typeof res.distanceMeters === "number" && res.distanceMeters <= 50 ? { carTooFarError: null } : {}),
      }));
      return nextParked;
    } catch {
      if (reqSeq === getCarReqSeq) {
        setPh(p, () => ({ parkedCarLoading: false }));
      }
      return null;
    }
  },

  async fetchNearbySlots(p, coordsOverride = null, { force = false } = {}) {
    const session = await getSession();
    if (!session.accessToken && !session.refreshToken && !(session.accountType === "GUEST" && session.guestSecret)) return false;
    const ph = useStore.getState().phones[p];
    if (!force && ph.selectedSavedPlaceId) return false;
    const coords = coordsOverride ?? getEffectiveLatLon(ph);
    if (!hasValidCoords(coords)) {
      actions.toast(p, L("Valid GPS coordinates are required to load nearby slots.", "Gültige Koordinaten erforderlich."));
      return false;
    }
    lastSlotsFetchCoords = coords;
    const { seq, signal } = beginNearbyRequest();
    setPh(p, () => ({ loadingSlots: true }));
    try {
      const res = await operateNearbySlots(
        coords.latitude,
        coords.longitude,
        { signal }
      );
      if (seq !== nearbyReqSeq) return false;
      const list = Array.isArray(res?.parkingSlotsList) ? res.parkingSlotsList : [];
      const now = nowOf();
      const repIds = useStore.getState().phones[p]?.reported ?? [];
      const mapped = list.map((slot) => mapBackendSlot(slot, now, repIds));
      setWorld(w => ({ spaces: combineSlots(w.spaces.filter(x => x.alertPin || x.id === useStore.getState().phones[p].route?.spaceId), mapped) }));
      setPh(p, (q) => ({
        offline: false,
        loadingSlots: false,
        ...vehicleSelection(res?.userVehicleType, q)
      }));
      return true;
    } catch (err) {
      if (err?.name === "AbortError" || seq !== nearbyReqSeq) return false;
      setPh(p, () => ({ loadingSlots: false }));
      if (err instanceof ApiError && err.status === 429) {
        actions.toast(p, errorMessageForUser(err));
      } else if (err instanceof ApiError && err.status === 400) {
        actions.toast(p, errorMessageForUser(err));
      }
      // If server unreachable, keep existing spaces so map remains usable offline
      return false;
    }
  },

  clearRoadSearch(p) {
    cancelRoadSearchRequest();
    setPh(p, () => ({
      roadSearchQuery: "",
      roadSearchResults: [],
      roadSearchMessage: null,
      roadSearchError: null,
      searchingRoads: false,
    }));
  },

  async searchRoad(p, rawQuery) {
    const queryStr = typeof rawQuery === "string" ? rawQuery : "";
    const trimmed = queryStr.trim();
    if (trimmed.length < 4) {
      cancelRoadSearchRequest();
      setPh(p, () => ({
        roadSearchQuery: queryStr,
        roadSearchResults: [],
        roadSearchMessage: trimmed.length > 0 ? L("Type at least 4 characters to search", "Mindestens 4 Zeichen eingeben") : null,
        roadSearchError: null,
        searchingRoads: false,
      }));
      return [];
    }

    const session = await getSession();
    if (!session.accessToken && !session.refreshToken && !(session.accountType === "GUEST" && session.guestSecret)) {
      setPh(p, () => ({
        roadSearchQuery: queryStr,
        roadSearchResults: [],
        roadSearchMessage: null,
        searchingRoads: false,
      }));
      return [];
    }

    const { seq, signal } = beginRoadSearchRequest();
    setPh(p, () => ({
      roadSearchQuery: queryStr,
      searchingRoads: true,
      roadSearchError: null,
    }));

    try {
      const res = await operateSearchRoad(trimmed, { signal });
      if (seq !== roadSearchSeq) return [];
      const results = Array.isArray(res?.roadSearchResults) ? res.roadSearchResults.slice(0, 5) : [];
      const msg = typeof res?.message === "string" ? res.message : null;
      setPh(p, () => ({
        roadSearchResults: results,
        roadSearchMessage: msg,
        roadSearchError: null,
        searchingRoads: false,
      }));
      if (results.length === 0 && msg && /temporarily unavailable/i.test(msg)) {
        actions.toast(
          p,
          L("Address search is temporarily unavailable.", "Die Adresssuche ist vorübergehend nicht verfügbar."),
          { title: L("Search unavailable", "Suche nicht verfügbar"), tone: "error" }
        );
      }
      return results;
    } catch (err) {
      if (err?.name === "AbortError" || seq !== roadSearchSeq) return [];
      const msg = errorMessageForUser(err);
      setPh(p, () => ({
        searchingRoads: false,
        roadSearchResults: [],
        roadSearchMessage: msg,
        roadSearchError: msg,
      }));
      actions.toast(p, msg);
      return [];
    }
  },

  async selectRoadResult(p, item) {
    if (!item || typeof item !== "object") return false;
    if (!hasValidCoords(item)) {
      actions.toast(
        p,
        L("Invalid coordinates for this road. Please pick another result.", "Ungültige Koordinaten für diese Straße."),
        { title: L("Invalid Coordinates", "Ungültige Koordinaten"), tone: "error" }
      );
      return false;
    }

    const roadLabel =
      (typeof item.label === "string" && item.label.trim()) ||
      (typeof item.name === "string" && item.name.trim()) ||
      (typeof item.street === "string" && item.street.trim()) ||
      L("Selected road", "Gewählte Straße");
    const roadKey =
      item.osmId !== undefined && item.osmId !== null
        ? String(item.osmId)
        : `${item.latitude.toFixed(5)},${item.longitude.toFixed(5)}`;

    const ph0 = useStore.getState().phones[p];
    if (ph0.loadingSlots && ph0.selectedRoad?.key === roadKey) {
      return false;
    }

    cancelRoadSearchRequest();
    setPh(p, (q) => {
      const homeIdx = q.nav.lastIndexOf("home");
      return {
        selectedSavedPlaceId: null,
        nearbyPlaceResult: null,
        nearbyPlaceLoading: false,
        selectedRoad: {
          key: roadKey,
          label: roadLabel,
          street: cleanStreet(item.street),
          latitude: item.latitude,
          longitude: item.longitude,
          osmId: item.osmId ?? null,
        },
        roadSearchQuery: roadLabel,
        roadSearchResults: [],
        roadSearchMessage: null,
        roadSearchError: null,
        searchingRoads: false,
        origin: "road",
        target: null,
        sheet: null,
        nav: homeIdx >= 0 ? q.nav.slice(0, homeIdx + 1) : ["home"],
        dir: -1,
      };
    });

    return actions.fetchNearbySlots(
      p,
      { latitude: item.latitude, longitude: item.longitude },
      { force: true }
    );
  },

  clearRoadSelection(p) {
    setPh(p, () => ({
      selectedRoad: null,
      loadingSlots: false,
      origin: "here",
      target: null,
    }));
    actions.fetchNearbySlots(p, null, { force: true });
  },

  async fetchSavedPlaces(p) {
    const session = await getSession();
    if (session.accountType !== "REGISTERED") {
      setPh(p, () => ({ savedPlaces: [], savedPlacesLoading: false, selectedSavedPlaceId: null, nearbyPlaceResult: null }));
      return [];
    }
    setPh(p, () => ({ savedPlacesLoading: true }));
    try {
      const res = await userListPlaces({ suppressGuestPrompt: true });
      const places = Array.isArray(res?.places) ? res.places : [];
      setPh(p, () => ({ savedPlaces: places, savedPlacesLoading: false }));
      return places;
    } catch (err) {
      setPh(p, () => ({ savedPlacesLoading: false }));
      if (err instanceof ApiError && err.status === 429) {
        actions.toast(p, errorMessageForUser(err));
      }
      return useStore.getState().phones[p].savedPlaces;
    }
  },

  async saveSavedPlace(p, input) {
    const ph = useStore.getState().phones[p];
    const session = await getSession();
    if (session.accountType !== "REGISTERED" && ph.auth !== "google") {
      setPh(p, () => ({
        upgradeModal: {
          reason: "restricted",
          message: L(
            "Saved places require a registered account. Continue with Google to unlock them.",
            "Gespeicherte Orte erfordern ein Konto. Melde dich mit Google an, um sie freizuschalten."
          )
        }
      }));
      return false;
    }
    setPh(p, () => ({ savedPlacesLoading: true }));
    try {
      await userSavePlace(input, ph.savedPlaces);
      const nextPlaces = await actions.fetchSavedPlaces(p);
      const savedName = input.label === "HOME"
        ? L("Home", "Zuhause")
        : input.label === "OFFICE"
          ? L("Office", "Büro")
          : (input.name?.trim() || L("Saved place", "Gespeicherter Ort"));
      setPh(p, () => ({ placesTab: "all" }));
      actions.toast(p, L(`${savedName} saved to your places.`, `${savedName} in deinen Orten gespeichert.`), {
        title: L("Place saved", "Ort gespeichert"),
        tone: "success",
      });
      return true;
    } catch (err) {
      setPh(p, () => ({ savedPlacesLoading: false }));
      if (err instanceof ApiError && err.status === 403 && err.error === "Guest Access Restricted") {
        return false;
      }
      actions.toast(p, errorMessageForUser(err));
      return false;
    }
  },

  async removeSavedPlace(p, placeId) {
    const ph0 = useStore.getState().phones[p];
    if (!placeId || ph0.deletingPlaceId === placeId) return false;
    const wasSelected = ph0.selectedSavedPlaceId === placeId || ph0.origin === placeId;
    setPh(p, () => ({ deletingPlaceId: placeId, savedPlacesLoading: true }));
    try {
      await userRemovePlace(placeId);
      setPh(p, (q) => {
        const nextPinned = Array.isArray(q.pinnedPlaceIds)
          ? q.pinnedPlaceIds.filter((id) => id !== placeId)
          : q.pinnedPlaceIds;
        if (Array.isArray(q.pinnedPlaceIds)) {
          saveSessionPatch({ pinnedPlaceIds: nextPinned }).catch(() => {});
        }
        return {
          savedPlaces: q.savedPlaces.filter((x) => x.id !== placeId),
          pinnedPlaceIds: nextPinned,
          savedPlacesLoading: false,
          deletingPlaceId: null,
          ...(q.selectedSavedPlaceId === placeId || q.origin === placeId
            ? { selectedSavedPlaceId: null, nearbyPlaceResult: null, nearbyPlaceLoading: false, origin: "here" }
            : {})
        };
      });
      if (wasSelected) {
        actions.fetchNearbySlots(p, null, { force: true });
      }
      actions.toast(p, L("Place removed.", "Ort entfernt."), {
        title: L("Place removed", "Ort entfernt"),
        tone: "info",
      });
      return true;
    } catch (err) {
      setPh(p, () => ({ savedPlacesLoading: false, deletingPlaceId: null }));
      if (err instanceof ApiError && err.status === 404 && err.error === "Saved Place Not Found") {
        setPh(p, (q) => ({
          savedPlaces: q.savedPlaces.filter((x) => x.id !== placeId),
          ...(q.selectedSavedPlaceId === placeId || q.origin === placeId
            ? { selectedSavedPlaceId: null, nearbyPlaceResult: null, nearbyPlaceLoading: false, origin: "here" }
            : {})
        }));
        await actions.fetchSavedPlaces(p);
        if (wasSelected) {
          actions.fetchNearbySlots(p, null, { force: true });
        }
        actions.toast(p, L("Saved place not found. List synced.", "Gespeicherter Ort nicht gefunden. Liste aktualisiert."));
        return false;
      }
      if (err instanceof ApiError && err.status === 403 && err.error === "Guest Access Restricted") {
        return false;
      }
      actions.toast(p, errorMessageForUser(err));
      return false;
    }
  },

  /**
   * Selects a Saved Place on the map or list, animates map there, draws search radius,
   * and fetches slots via `NEARBY_FROM_PLACE` with race-condition cancellation.
   */
  async selectSavedPlace(p, placeId, { navigateHome = false } = {}) {
    const ph0 = useStore.getState().phones[p];
    const session = await getSession();
    if (session.accountType !== "REGISTERED" && ph0.auth !== "google") {
      setPh(p, () => ({
        upgradeModal: {
          reason: "restricted",
          message: L(
            "Saved places require a registered account. Continue with Google to unlock them.",
            "Gespeicherte Orte erfordern ein Konto. Melde dich mit Google an, um sie freizuschalten."
          )
        }
      }));
      return false;
    }

    const place = ph0.savedPlaces.find((x) => x.id === placeId);
    if (!place) {
      await actions.fetchSavedPlaces(p);
      return false;
    }

    const { seq, signal } = beginNearbyRequest();
    setPh(p, (q) => {
      const homeIdx = q.nav.lastIndexOf("home");
      return {
        selectedSavedPlaceId: place.id,
        selectedRoad: null,
        loadingSlots: false,
        origin: place.id,
        target: null,
        nearbyPlaceLoading: true,
        nearbyPlaceResult: null,
        sheet: null,
        ...(navigateHome
          ? {
            nav: homeIdx >= 0 ? q.nav.slice(0, homeIdx + 1) : ["home"],
            dir: -1
          }
          : {})
      };
    });

    try {
      const res = await operateNearbyFromPlace(place.id, { signal });
      if (seq !== nearbyReqSeq) return false;
      const list = Array.isArray(res?.parkingSlotsList) ? res.parkingSlotsList : [];
      const now = nowOf();
      const repIds = useStore.getState().phones[p]?.reported ?? [];
      const mapped = list.map((slot) => mapBackendSlot(slot, now, repIds));
      const activeDist = useStore.getState().phones[p]?.settings?.dist || 400;
      setWorld(w => ({ spaces: combineSlots(w.spaces.filter(x => x.alertPin || x.id === useStore.getState().phones[p].route?.spaceId), mapped) }));
      setPh(p, (q) => ({
        offline: false,
        nearbyPlaceLoading: false,
        ...vehicleSelection(res?.userVehicleType, q),
        nearbyPlaceResult: {
          placeId: place.id,
          distance: activeDist,
          count: mapped.length,
          message: res?.message || (mapped.length === 0 ? L("No free parking near this place", "Kein freier Platz in der Nähe") : "")
        }
      }));
      return true;
    } catch (err) {
      if (err?.name === "AbortError" || seq !== nearbyReqSeq) return false;
      setPh(p, () => ({ nearbyPlaceLoading: false }));
      if (err instanceof ApiError && err.status === 404 && err.error === "Saved Place Not Found") {
        setPh(p, (q) => ({
          savedPlaces: q.savedPlaces.filter((x) => x.id !== place.id),
          selectedSavedPlaceId: null,
          nearbyPlaceResult: null,
          origin: "here"
        }));
        await actions.fetchSavedPlaces(p);
        actions.fetchNearbySlots(p, null, { force: true });
        actions.toast(p, L("That saved place was removed.", "Dieser gespeicherte Ort wurde entfernt."));
        return false;
      }
      if (err instanceof ApiError && err.status === 403 && err.error === "Guest Access Restricted") {
        setPh(p, () => ({ selectedSavedPlaceId: null, origin: "here" }));
        return false;
      }
      actions.toast(p, errorMessageForUser(err));
      return false;
    }
  },

  clearSavedPlaceSelection(p) {
    setPh(p, () => ({
      selectedSavedPlaceId: null,
      nearbyPlaceResult: null,
      nearbyPlaceLoading: false,
      selectedRoad: null,
      loadingSlots: false,
      origin: "here",
      target: null
    }));
    actions.fetchNearbySlots(p, null, { force: true });
  },

  openPlaces(p, tab = "all") {
    const mode = tab === "add" ? "add" : "all";
    setPh(p, (ph) => ({
      placesTab: mode,
      sheet: null,
      ...(top(ph) === "places" ? {} : { nav: [...ph.nav, "places"], dir: 1 }),
    }));
  },
  togglePinPlaceHome(p, placeId) {
    if (!placeId) return;
    const ph = useStore.getState().phones[p];
    const places = Array.isArray(ph.savedPlaces) ? ph.savedPlaces : [];
    const targetPlace = places.find((pl) => pl.id === placeId);
    const defaultIds = places
      .filter((pl) => pl.label === "HOME" || pl.label === "OFFICE")
      .map((pl) => pl.id);
    const current = Array.isArray(ph.pinnedPlaceIds) ? ph.pinnedPlaceIds : defaultIds;
    const alreadyPinned = current.includes(placeId);
    const nextPinned = alreadyPinned
      ? current.filter((id) => id !== placeId)
      : [...current, placeId];
    setPh(p, () => ({ pinnedPlaceIds: nextPinned }));
    saveSessionPatch({ pinnedPlaceIds: nextPinned }).catch(() => {});
    const label = targetPlace
      ? (targetPlace.label === "HOME"
        ? L("Home", "Zuhause")
        : targetPlace.label === "OFFICE"
          ? L("Office", "Büro")
          : targetPlace.name || L("Place", "Ort"))
      : L("Place", "Ort");
    actions.toast(
      p,
      alreadyPinned
        ? L(`${label} removed from Home screen.`, `${label} vom Startbildschirm entfernt.`)
        : L(`${label} added to Home screen.`, `${label} zum Startbildschirm hinzugefügt.`),
      {
        title: alreadyPinned ? L("Unpinned", "Entfernt") : L("Added to Home", "Auf Startbildschirm"),
        tone: "success",
      }
    );
  },

  // ---------------- Existing Navigation & World Actions ----------------
  go(p, id) {
    setPh(p, (ph) => (top(ph) === id ? {} : { nav: [...ph.nav, id], dir: 1, sheet: null }));
  },
  replace(p, id) {
    setPh(p, (ph) => ({ nav: [...ph.nav.slice(0, -1), id], dir: 1, sheet: null }));
  },
  reset(p, id) {
    setPh(p, () => ({ nav: [id], dir: -1, sheet: null }));
  },
  back(p) {
    setPh(p, (ph) => (ph.nav.length > 1 ? { nav: ph.nav.slice(0, -1), dir: -1, sheet: null } : {}));
  },
  /** Pop back to a screen if it is in the stack, otherwise push it. */
  backTo(p, id) {
    setPh(p, (ph) => {
      const i = ph.nav.lastIndexOf(id);
      return i >= 0 ? { nav: ph.nav.slice(0, i + 1), dir: -1, sheet: null } : { nav: [...ph.nav, id], dir: 1, sheet: null };
    });
  },
  sheet(p, sheet) {
    setPh(p, () => ({ sheet }));
  },
  toast(p, msg, opts = {}) {
    const lower = String(msg || "").toLowerCase();
    const autoTone =
      opts?.tone ??
      (/saved|removed|submitted|signed in|unlocked|added|completed|success|gespeichert|entfernt|angemeldet|gesendet/.test(lower)
        ? "success"
        : /error|fail|could not|invalid|unavailable|blocked|too many|denied|missing|too far|fehler|fehlgeschlagen|gesperrt|abgelaufen/.test(lower)
          ? "error"
          : "info");
    setPh(p, () => ({
      toast: {
        msg,
        title: opts?.title ?? null,
        tone: autoTone,
        at: Date.now(),
      },
    }));
  },
  promptGoogleUpgrade(p, message) {
    setPh(p, () => ({
      sheet: null,
      upgradeModal: {
        reason: "restricted",
        message:
          message ||
          L(
            "Please sign in with Google first to use this feature.",
            "Bitte melde dich zuerst mit Google an, um diese Funktion zu nutzen."
          )
      }
    }));
  },
  patch(p, patch) {
    setPh(p, () => patch);
  },
  setPerm(p, k, v) {
    setPh(p, (ph) => ({ perms: { ...ph.perms, [k]: v } }));
  },
  async setSetting(p, k, v) {
    const fieldMap = {
      alertMe: "alertMe",
      wake: "wakeScreen",
      alerts: "alertsPerWait",
      dist: "distance",
    };
    const apiKey = fieldMap[k];
    setPh(p, (ph) => ({ settings: { ...ph.settings, [k]: v } }));
    const session = await getSession();
    const isAuth = Boolean(session.accessToken || session.refreshToken || (session.accountType === "GUEST" && session.guestSecret));
    if (apiKey && isAuth) {
      setPh(p, () => ({ settingsBusy: true }));
      try {
        const res = await userUpdateSettings({ [apiKey]: v }, { suppressGuestPrompt: true });
        if (res?.settings) {
          applyBackendSettings(p, res.settings);
        }
      } catch (err) {
        actions.toast(p, errorMessageForUser(err));
      } finally {
        setPh(p, () => ({ settingsBusy: false }));
      }
    }
    if (k === "dist") refreshMapSlots(p);
  },
  async setLanguage(p, langCode) {
    const norm = langCode === "de" || String(langCode).toUpperCase() === "DEUTSCH" ? "de" : "en";
    const apiLanguage = norm === "de" ? "DEUTSCH" : "ENGLISH";
    useStore.setState({ lang: norm });
    const session = await getSession();
    const isAuth = Boolean(session.accessToken || session.refreshToken || (session.accountType === "GUEST" && session.guestSecret));
    if (isAuth) {
      setPh(p, () => ({ settingsBusy: true }));
      try {
        const res = await userUpdateSettings({ language: apiLanguage }, { suppressGuestPrompt: true });
        if (res?.settings) {
          applyBackendSettings(p, res.settings);
        }
      } catch (err) {
        actions.toast(p, errorMessageForUser(err));
      } finally {
        setPh(p, () => ({ settingsBusy: false }));
      }
    }
  },
  /** Begin a search from here, a saved place or a street. */
  search(p, origin, target = null) {
    setPh(p, (ph) => ({ origin, target, nav: [...ph.nav, "searching"], dir: 1, sheet: null }));
    if (origin === "here") {
      actions.fetchNearbySlots(p);
    }
  },
  /** The searching screen has its answer. */
  resolveSearch(p) {
    const s = useStore.getState();
    const ph = s.phones[p];
    if (top(ph) !== "searching") return;
    if (ph.offline) {
      setPh(p, (q) => ({ nav: [...q.nav.slice(0, -1), "offline"], dir: 1 }));
      return;
    }
    if (ph.target === "subbelrather") {
      setPh(p, (q) => ({ nav: [...q.nav.slice(0, -1), "unknown"], dir: 1 }));
      return;
    }
    setPh(p, (q) => ({ nav: [...q.nav.slice(0, -1), "list"], dir: 1 }));
  },
  /** Where the driver is looking from: here, a saved place, or a searched street. */
  originPos(p) {
    const ph = useStore.getState().phones[p];
    if (ph.origin === "road" && hasValidCoords(ph.selectedRoad)) {
      return { latitude: ph.selectedRoad.latitude, longitude: ph.selectedRoad.longitude };
    }
    if (ph.origin === "street" && ph.target && STREET_ANCHOR[ph.target]) return STREET_ANCHOR[ph.target];
    if (Array.isArray(ph.savedPlaces) && ph.savedPlaces.length > 0) {
      const byId = ph.savedPlaces.find((x) => x.id === ph.origin);
      if (byId) return { latitude: byId.latitude, longitude: byId.longitude };
      const upper = String(ph.origin || "").toUpperCase();
      const byLabel = ph.savedPlaces.find((x) => x.label === upper);
      if (byLabel) return { latitude: byLabel.latitude, longitude: byLabel.longitude };
    }
    const pl = PLACES.find((x) => x.id === ph.origin);
    if (pl) return pl.pos;
    if (ph.origin === "here" && ph.gps) return ph.gps;
    return ph.pos;
  },
  arm(p) {
    const ph = useStore.getState().phones[p];
    if (p === "A" && ph.auth !== "none") {
      const selected = ph.savedPlaces?.find(x => x.id === ph.selectedSavedPlaceId) ?? ph.selectedRoad;
      const target = selected || ph.gps;
      if (!hasValidCoords(target)) return actions.toast(p,L("Select a location or enable GPS.","Ort auswaehlen oder GPS aktivieren."));
      return alerts.sync(target,!selected);
    }
    const now = nowOf();
    setPh(p, (ph) => ({ watch: { since: now, street: ph.target ?? "venloer", pings: 0 }, nav: [...ph.nav, "armed"], dir: 1, sheet: null }));
  },
  stopWatching(p) {
    const current = useStore.getState().phones[p];
    if (p === "A" && current.alertSession) {
      const stopping = alerts.stop();
      if (top(current) === "home") refreshMapSlots(p);
      return stopping;
    }
    setPh(p, (ph) => ({ watch: null, ping: null, stopAlertModal: false, nav: ph.nav.includes("home") ? ph.nav.slice(0, ph.nav.lastIndexOf("home") + 1) : ["home"], dir: -1 }));
  },
  openStopAlertModal(p) {
    setPh(p, () => ({ stopAlertModal: true }));
  },
  closeStopAlertModal(p) {
    setPh(p, () => ({ stopAlertModal: false }));
  },
  skipPing(p) {
    setPh(p, (ph) => ({ ping: null, nav: ph.nav.slice(0, -1), dir: -1 }));
  },
  acceptPing(p) {
    setPh(p, (ph) => ({ nav: [...ph.nav, "freed"], dir: 1 }));
  },
  takeMeThere(p, spaceId) {
    const s = useStore.getState();
    const sp = s.world.spaces.find((x) => x.id === spaceId);
    if (!sp) return;
    const now = nowOf(s);
    const ph0 = s.phones[p];
    const fromPos = ph0.gps ?? ph0.pos;
    const toPos = spacePos(sp);
    const fromLL = posToLatLon(fromPos);
    const toLL = posToLatLon(toPos);
    const isLiveRoute = Boolean(sp.isBackend || ph0.gps || !isNearEhrenfeld(fromPos) || !isNearEhrenfeld(toPos));
    const straightCoords = [[fromLL.longitude, fromLL.latitude], [toLL.longitude, toLL.latitude]];
    const straightDist = haversineMeters(fromLL.latitude, fromLL.longitude, toLL.latitude, toLL.longitude);

    setPh(p, (ph) => ({
      route: {
        spaceId,
        from: fromPos,
        to: toPos,
        street: sp.street,
        streetName: sp.streetName,
        startedAt: now,
        startedRealAt: Date.now(),
        arrivedAt: null,
        isLiveRoute,
        loadingRoute: isLiveRoute,
        rerouting: false,
        rerouteCount: 0,
        rerouteCooldownMs: REROUTE_CONFIG.INITIAL_COOLDOWN_MS,
        lastRerouteAt: 0,
        pendingDeviation: null,
        pendingWrongWay: null,
        lastNavFixAt: null,
        lastNavFixCoord: null,
        ...(isLiveRoute ? { lngLats: straightCoords, apiDistance: straightDist, minRemainingMeters: straightDist } : {})
      },
      nav: [...ph.nav.filter((n) => n !== "freed" && n !== "notif"), "ontheway"],
      dir: 1,
      sheet: null,
      ping: null
    }));

    if (isLiveRoute) {
      actions.startLocationTracking(p);
    }

    // Fetch live OSRM / Haversine-fallback route from backend when authenticated
    fetchAndApplyLiveRoute(p, spaceId, fromLL, toLL, { isReroute: false });
  },
  rerouteNow(p) {
    const ph = useStore.getState().phones[p];
    if (!ph?.route || !ph.route.isLiveRoute) return;
    const fromLL = posToLatLon(ph.gps ?? ph.route.from);
    const toLL = posToLatLon(ph.route.to);
    const acc = typeof ph.gps?.accuracy === "number" ? ph.gps.accuracy : null;
    const speed = typeof ph.gps?.speed === "number" ? ph.gps.speed : null;
    console.log("[Parkit][Reroute]", {
      reason: "manual",
      cross: typeof ph.route.crossTrackMeters === "number" ? Number(ph.route.crossTrackMeters.toFixed(1)) : null,
      accuracy: acc,
      speed: speed !== null ? Number(speed.toFixed(2)) : null,
      rerouteCount: 0
    });
    setPh(p, (q) =>
      q.route
        ? {
          route: {
            ...q.route,
            loadingRoute: false,
            rerouting: true,
            rerouteCount: 0,
            rerouteCooldownMs: REROUTE_CONFIG.INITIAL_COOLDOWN_MS,
            pendingDeviation: null,
            pendingWrongWay: null,
            lastRerouteAt: Date.now()
          }
        }
        : {}
    );
    fetchAndApplyLiveRoute(p, ph.route.spaceId, fromLL, toLL, { isReroute: true });
  },
  cancelRoute(p) {
    routeReqSeq += 1;
    const cur = useStore.getState().phones[p];
    const isAuth = Boolean(cur && cur.auth !== "none");
    setPh(p, (ph) => {
      const i = ph.alertSession ? -1 : ph.nav.lastIndexOf("list");
      return { route: null, ping: null, nav: i >= 0 ? ph.nav.slice(0, i + 1) : ["home"], dir: -1 };
    });
    if (isAuth) {
      refreshMapSlots(p);
    }
  },
  /** Arrived and the space is there: ask whether you have parked. */
  async parkHere(p) {
    const s = useStore.getState();
    const ph = s.phones[p];
    if (ph.parkBusy) return;
    const session = await getSession();
    const isLiveAuth = Boolean(session.accessToken || session.refreshToken || (session.accountType === "GUEST" && session.guestSecret));

    const spaceId = ph.route?.spaceId ?? null;
    const sp = spaceId ? s.world.spaces.find((x) => x.id === spaceId) : void 0;
    const pos = ph.route?.to ?? ph.gps ?? ph.pos;
    const posLL = posToLatLon(pos);
    const vehicleType = driverVehicleType(ph, session);
    let streetName = null;
    if (isLiveAuth) {
      if (!vehicleType) {
        actions.go(p, "cartype");
        return;
      }
      setPh(p, () => ({ parkBusy: true }));
      try {
        streetName = await resolveEventStreet(posLL, {
          slot: sp, spaces: s.world.spaces, selectedRoad: ph.selectedRoad, route: ph.route,
        });
        await sendParkingEvent(posLL.latitude, posLL.longitude, "PARK", { street: streetName, vehicleType });
        // GET_CAR can return a null street even after PARK was accepted.
        await saveParkedStreet(session.userId, streetName ? { ...posLL, street: streetName } : null);
        await alerts.stop(true);
        setTimeout(() => {
          actions.fetchNearbySlots(p);
          actions.fetchParkedCar(p, null, { preserveRecentLocalPark: true });
        }, 1500);
      } catch (err) {
        setPh(p, () => ({ parkBusy: false }));
        if (err instanceof ApiError && err.status === 403 && err.error === "Guest Access Restricted") {
          return; // upgradeModal is opened by apiClient callback
        }
        if (err instanceof ApiError && err.error === "Parking Slot Not Found" && ph.route?.spaceId) {
          const staleId = ph.route.spaceId;
          setWorld((w) => ({ spaces: w.spaces.filter((x) => x.id !== staleId) }));
        }
        actions.toast(p, errorMessageForUser(err));
        return;
      }
    }

    const now = nowOf(s);
    const sn = sp ? { street: sp.street, no: sp.no } : { street: pos.street || "live", no: Number(houseNear(pos)) || null };
    if (spaceId) takeSpace(spaceId, p);
    if (sp?.alertPin) setWorld(w => ({ spaces: w.spaces.filter(x => x.id !== spaceId) }));
    setPh(p, () => ({
      parkBusy: false,
      carTooFarError: null,
      parked: {
        at: now,
        localSavedRealAt: Date.now(),
        spaceId,
        pos,
        street: sn.street,
        no: sn.no,
        streetName,
        vehicleType,
        houseNumber: null,
        displayTitle: sp?.displayTitle ?? (sp?.isBackend || !isNearEhrenfeld(pos) ? L("Pinned location", "Markierter Standort") : null),
        quarter: sp?.quarter ?? (!isNearEhrenfeld(pos) ? DEFAULT_REGION.name : null),
        isBackendCar: Boolean(isLiveAuth || sp?.isBackend || !isNearEhrenfeld(pos)),
      },
      pos,
      route: null,
      watch: null,
      nav: ["home", "parked"],
      dir: 1
    }));
  },
  notYet(p) {
    setPh(p, (ph) => ({ route: ph.route ? { ...ph.route, arrivedAt: nowOf() } : null, nav: ph.nav.slice(0, -1), dir: -1, toast: { msg: L("We will ask again when you stop.", "Wir fragen noch einmal, wenn du anhältst."), at: Date.now() } }));
  },
  /** Report any backend/map spot directly from SpaceDetail sheet (`REPORT_SLOT`). */
  async reportSlot(p, slotId, reason) {
    const ph0 = useStore.getState().phones[p];
    const trimmed = typeof reason === "string" ? reason.trim() : "";
    if (trimmed.length < 5 || trimmed.length > 300) {
      actions.toast(p, L("Please enter a reason between 5 and 300 characters.", "Bitte gib einen Grund mit 5 bis 300 Zeichen ein."));
      return false;
    }
    if (ph0.reported.includes(slotId)) {
      actions.toast(p, L("You have already reported this space.", "Du hast diesen Platz bereits gemeldet."));
      return false;
    }

    const session = await getSession();
    const isLiveAuth = Boolean(session.accessToken || session.refreshToken || (session.accountType === "GUEST" && session.guestSecret));
    if (isLiveAuth && session.accountType !== "REGISTERED") {
      actions.promptGoogleUpgrade(
        p,
        L(
          "Reporting a spot requires a Google account. Please sign in with Google first.",
          "Zum Melden eines Parkplatzes bitte zuerst mit Google anmelden."
        )
      );
      return false;
    }
    let backendRemoved = false;

    if (isLiveAuth && slotId) {
      try {
        const res = await operateReportSlot(slotId, trimmed);
        await addReportedSlotId(slotId);
        backendRemoved = res?.slotStatus === "REMOVED";
      } catch (err) {
        if (err instanceof ApiError && err.status === 403 && err.error === "Guest Access Restricted") {
          return false; // upgradeModal opened by apiClient callback
        }
        if (err instanceof ApiError && err.error === "Duplicate Report") {
          await addReportedSlotId(slotId);
          setPh(p, (ph) => ({ reported: ph.reported.includes(slotId) ? ph.reported : [...ph.reported, slotId], sheet: null }));
          actions.toast(p, L("You have already reported this space.", "Du hast diesen Platz bereits gemeldet."));
          return false;
        }
        if (err instanceof ApiError && err.status === 404 && err.error === "Parking Slot Not Found") {
          setWorld((w) => ({ spaces: w.spaces.filter((x) => x.id !== slotId) }));
          setPh(p, () => ({ sheet: null, toast: { msg: L("That spot is no longer listed.", "Dieser Platz ist nicht mehr gelistet."), at: Date.now() } }));
          return false;
        }
        actions.toast(p, errorMessageForUser(err));
        return false;
      }
    }

    if (backendRemoved) {
      setWorld((w) => ({ spaces: w.spaces.filter((x) => x.id !== slotId) }));
    } else {
      setWorld((w) => ({
        spaces: w.spaces.map((x) => (x.id === slotId ? { ...x, isReported: true } : x)),
      }));
    }
    setPh(p, (ph) => ({
      reported: ph.reported.includes(slotId) ? ph.reported : [...ph.reported, slotId],
      sheet: null,
      toast: {
        msg: backendRemoved
          ? L("Space removed after multiple reports.", "Der Platz wurde nach mehreren Meldungen entfernt.")
          : L("Your report has been submitted.", "Deine Meldung wurde gesendet."),
        at: Date.now()
      }
    }));
    if (isLiveAuth) {
      actions.fetchNearbySlots(p);
    }
    return true;
  },
  /** The one-tap reason after a space was not there. Real kerb stays on the map; a dead space leaves the list. */
  async reportReason(p, why) {
    const ph0 = useStore.getState().phones[p];
    const spaceId = ph0.route?.spaceId ?? ph0.lost?.spaceId ?? null;
    const session = await getSession();
    const isLiveAuth = Boolean(session.accessToken || session.refreshToken || (session.accountType === "GUEST" && session.guestSecret));
    if (isLiveAuth && session.accountType !== "REGISTERED") {
      actions.promptGoogleUpgrade(
        p,
        L(
          "Reporting a spot requires a Google account. Please sign in with Google first.",
          "Zum Melden eines Parkplatzes bitte zuerst mit Google anmelden."
        )
      );
      return false;
    }
    let backendRemoved = false;

    if (isLiveAuth && spaceId) {
      if (ph0.reported.includes(spaceId)) {
        actions.toast(p, L("You have already reported this space.", "Du hast diesen Platz bereits gemeldet."));
        return;
      }
      const reasonLabels = {
        notthere: "Space was not there on arrival",
        first: "Someone else got there first",
        banned: "Parking not allowed here",
        tight: "Space is too tight"
      };
      try {
        const res = await operateReportSlot(spaceId, reasonLabels[why] || why);
        await addReportedSlotId(spaceId);
        backendRemoved = res?.slotStatus === "REMOVED";
      } catch (err) {
        if (err instanceof ApiError && err.status === 403 && err.error === "Guest Access Restricted") {
          return; // upgradeModal opened by callback
        }
        if (err instanceof ApiError && err.error === "Duplicate Report") {
          await addReportedSlotId(spaceId);
          setPh(p, (ph) => ({ reported: ph.reported.includes(spaceId) ? ph.reported : [...ph.reported, spaceId] }));
          actions.toast(p, L("You have already reported this space.", "Du hast diesen Platz bereits gemeldet."));
          return;
        }
        if (err instanceof ApiError && err.status === 404 && err.error === "Parking Slot Not Found") {
          setWorld((w) => ({ spaces: w.spaces.filter((x) => x.id !== spaceId) }));
          setPh(p, (ph) => {
            const i = ph.nav.lastIndexOf("list");
            return { route: null, nav: i >= 0 ? ph.nav.slice(0, i + 1) : ["home"], dir: -1, toast: { msg: L("That spot is no longer listed.", "Dieser Platz ist nicht mehr gelistet."), at: Date.now() } };
          });
          return;
        }
        actions.toast(p, errorMessageForUser(err));
        return;
      }
    }

    if (spaceId) {
      if (backendRemoved) {
        setWorld((w) => ({ spaces: w.spaces.filter((x) => x.id !== spaceId) }));
      } else {
        const status = why === "notthere" || why === "banned" ? "gone" : "taken";
        setWorld((w) => ({ spaces: w.spaces.map((x) => (x.id === spaceId ? { ...x, status } : x)) }));
      }
    }
    const msg = backendRemoved
      ? L("Space removed after multiple reports.", "Der Platz wurde nach mehreren Meldungen entfernt.")
      : why === "first"
        ? L("Thank you. Nothing is removed.", "Danke. Es wird nichts entfernt.")
        : why === "tight"
          ? L("Thank you. We will remember the size.", "Danke. Wir merken uns die Größe.")
          : L("Thank you. The space is marked as gone.", "Danke. Der Platz ist als weg markiert.");
    setPh(p, (ph) => {
      const i = ph.nav.lastIndexOf("list");
      return { reported: spaceId && !ph.reported.includes(spaceId) ? [...ph.reported, spaceId] : ph.reported, route: null, nav: i >= 0 ? ph.nav.slice(0, i + 1) : ["home"], dir: -1, toast: { msg, at: Date.now() } };
    });
  },
  /** Not this one: leave the ping and keep watching. */
  waitForNext(p) {
    setPh(p, (ph) => ({ ping: null, sheet: null, nav: ph.nav.filter((n) => n !== "notif" && n !== "freed"), dir: -1 }));
  },
  /** I am leaving: from the car, or when the car is not saved. */
  async confirmLeaving(p) {
    const s = useStore.getState();
    const ph = s.phones[p];
    if (ph.leaveBusy) return false;
    const session = await getSession();
    const isLiveAuth = Boolean(session.accessToken || session.refreshToken || (session.accountType === "GUEST" && session.guestSecret));

    const sp = leavingSpace(ph, s.world.spaces);
    let streetName = null;
    if (isLiveAuth) {
      let leaveLL = hasValidCoords(ph.gps) ? ph.gps : null;
      if (ph.parked && !leaveLL) {
        const granted = await hasLocationPermission();
        if (granted) {
          const fresh = await getCurrentCoordinates(4000);
          if (hasValidCoords(fresh)) {
            setPh(p, (q) => ({ gps: fresh, perms: { ...q.perms, loc: "on" } }));
            leaveLL = fresh;
          }
        }
      }
      if (ph.parked && !leaveLL) {
        actions.toast(
          p,
          L(
            "Location is required to confirm you are within 50 m of your car.",
            "Standort erforderlich, um 50 m Abstand zum Auto zu prüfen."
          )
        );
        return false;
      }
      if (!leaveLL) {
        leaveLL = posToLatLon(sp ? spacePos(sp) : ph.pos);
      }

      setPh(p, () => ({ leaveBusy: true, carTooFarError: null }));
      try {
        const carPoint = ph.parked?.pos ? posToLatLon(ph.parked.pos) : leaveLL;
        // The API needs live GPS for its distance check, but the street belongs to the car.
        const parkedStreet = cleanStreet(ph.parked?.streetName) || streetAt(carPoint, session.parkedStreet);
        streetName = await resolveEventStreet(carPoint, {
          slot: sp, spaces: s.world.spaces, selectedRoad: ph.selectedRoad, parkedStreet,
        });
        const vehicleType = normalizeVehicleType(ph.parked?.vehicleType) ?? driverVehicleType(ph, session);
        await sendParkingEvent(leaveLL.latitude, leaveLL.longitude, "LEAVE", { street: streetName, vehicleType });
        await saveParkedStreet(session.userId, null);
        setTimeout(() => actions.fetchNearbySlots(p), 1500);
      } catch (err) {
        setPh(p, () => ({ leaveBusy: false }));
        if (err instanceof ApiError && err.status === 403 && err.error === "Guest Access Restricted") {
          return false; // upgradeModal opened by callback
        }
        if (
          err instanceof ApiError &&
          (err.error === "Car Too Far" || (err.status === 400 && /50\s*m|too far/i.test(err.message)))
        ) {
          setPh(p, () => ({
            carTooFarError: L(
              "You are still too far from your car to leave. Walk closer (within 50 m) or open the route to your car.",
              "Du bist noch zu weit von deinem Auto entfernt. Geh näher heran (unter 50 m) oder öffne die Route zum Auto."
            )
          }));
          return false;
        }
        actions.toast(p, errorMessageForUser(err));
        return false;
      }
    }

    const now = nowOf(s);
    if (isLiveAuth) {
      setPh(p, (q) => ({
        parked: null, walk: null, pick: null, leaveBusy: false, carTooFarError: null,
        released: { at: now, acceptedAt: Date.now(), streetName },
        nav: [...q.nav, "released"], dir: 1
      }));
      return true;
    }
    const spaceId = sp ? sp.id : null;
    const res = sp && !sp.isBackend ? freeSpaceNow(sp.id, p) : { told: 3, nearest: 140 };
    if (sp && sp.isBackend) {
      setWorld((w) => ({ spaces: w.spaces.map((x) => (x.id === sp.id ? { ...x, status: "free", freedAt: now, freedAtRealMs: Date.now() } : x)) }));
    }
    setPh(p, (q) => ({
      parked: null,
      walk: null,
      pick: null,
      leaveBusy: false,
      carTooFarError: null,
      stats: { ...q.stats, passed: q.stats.passed + 1 },
      gave: { ...q.gave, [sp?.street ?? q.pos.street ?? "venloer"]: (q.gave[sp?.street ?? q.pos.street ?? "venloer"] ?? 0) + 1 },
      released: { spaceId, at: now, told: res.told, nearest: res.nearest, street: sp?.street ?? q.pos.street ?? "venloer", no: sp?.no ?? (Number(houseNear(q.pos)) || null), taken: false },
      nav: [...q.nav, "released"],
      dir: 1
    }));
    return true;
  },
  async startWalk(p) {
    const s = useStore.getState();
    const ph = s.phones[p];
    if (!ph.parked) return false;

    const session = await getSession();
    const isLiveAuth = Boolean(session.accessToken || session.refreshToken || (session.accountType === "GUEST" && session.guestSecret));

    if (!isLiveAuth) {
      setPh(p, (q) => ({
        carTooFarError: null,
        walk: { spaceId: q.parked.spaceId, from: q.pos, to: q.parked.pos, startedAt: nowOf(s), arrivedAt: null, isLiveRoute: false },
        nav: top(q) === "walk" ? q.nav : [...q.nav, "walk"],
        dir: 1
      }));
      return true;
    }

    let fromLL = hasValidCoords(ph.gps) ? ph.gps : null;
    if (!fromLL) {
      const granted = await hasLocationPermission();
      if (granted) {
        const fresh = await getCurrentCoordinates(4000);
        if (hasValidCoords(fresh)) {
          setPh(p, (q) => ({ gps: fresh, perms: { ...q.perms, loc: "on" } }));
          fromLL = fresh;
        }
      }
    }
    if (!fromLL) {
      actions.toast(
        p,
        L(
          "Enable GPS location to get walking directions to your car.",
          "Aktiviere GPS für die Fußgängerroute zu deinem Auto."
        )
      );
      return false;
    }

    const mySeq = ++walkReqSeq;
    const pkLL = posToLatLon(ph.parked.pos);
    const straightDist = haversineMeters(fromLL.latitude, fromLL.longitude, pkLL.latitude, pkLL.longitude);
    const straightCoords = [[fromLL.longitude, fromLL.latitude], [pkLL.longitude, pkLL.latitude]];

    setPh(p, (q) => ({
      carTooFarError: null,
      walk: {
        spaceId: q.parked?.spaceId ?? null,
        from: fromLL,
        to: pkLL,
        startedAt: nowOf(useStore.getState()),
        startedRealAt: Date.now(),
        arrivedAt: null,
        isLiveRoute: true,
        loadingWalk: true,
        rerouting: false,
        rerouteCount: 0,
        rerouteCooldownMs: REROUTE_CONFIG.INITIAL_COOLDOWN_MS,
        lastRerouteAt: 0,
        pendingDeviation: null,
        pendingWrongWay: null,
        lastNavFixAt: null,
        lastNavFixCoord: null,
        walkError: null,
        isFallback: false,
        fallbackMessage: null,
        lngLats: straightCoords,
        apiDistance: straightDist,
        apiDuration: straightDist / WALK_SPEED,
        minRemainingMeters: straightDist,
      },
      nav: top(q) === "walk" ? q.nav : [...q.nav, "walk"],
      dir: 1,
    }));

    actions.startLocationTracking(p);
    return fetchAndApplyLiveWalkRoute(p, fromLL, { isReroute: false, seq: mySeq });
  },
  walkRerouteNow(p) {
    const ph = useStore.getState().phones[p];
    if (!ph?.walk || !ph.walk.isLiveRoute) return;
    const fromLL = posToLatLon(ph.gps ?? ph.walk.from);
    const acc = typeof ph.gps?.accuracy === "number" ? ph.gps.accuracy : null;
    const speed = typeof ph.gps?.speed === "number" ? ph.gps.speed : null;
    console.log("[Parkit][WalkReroute]", {
      reason: "manual",
      cross: typeof ph.walk.crossTrackMeters === "number" ? Number(ph.walk.crossTrackMeters.toFixed(1)) : null,
      accuracy: acc,
      speed: speed !== null ? Number(speed.toFixed(2)) : null,
      rerouteCount: 0
    });
    setPh(p, (q) =>
      q.walk
        ? {
          walk: {
            ...q.walk,
            loadingWalk: false,
            rerouting: true,
            rerouteCount: 0,
            rerouteCooldownMs: REROUTE_CONFIG.INITIAL_COOLDOWN_MS,
            pendingDeviation: null,
            pendingWrongWay: null,
            lastRerouteAt: Date.now()
          }
        }
        : {}
    );
    fetchAndApplyLiveWalkRoute(p, fromLL, { isReroute: true });
  },
  stopWalk(p) {
    walkReqSeq += 1;
    setPh(p, (ph) => ({ walk: null, nav: ph.nav.slice(0, -1), dir: -1 }));
  },
  /** Without a saved car: the driver marks the kerb they are leaving, then confirms. */
  pickLeaving(p, spaceId) {
    setPh(p, (ph) => ({ pick: spaceId, nav: [...ph.nav, "confirm"], dir: 1 }));
  },
  async signOut(p) {
    await alerts.stop(true);
    stopLocationTracking();
    beginNearbyRequest();
    cancelRoadSearchRequest();
    getCarReqSeq += 1;
    walkReqSeq += 1;
    lastSlotsFetchCoords = null;
    lastPersistedGps = null;
    await logoutSession({ deleteAccount: false });
    setPh(p, () => ({
      auth: "none",
      accountType: null,
      userId: null,
      savedPlaces: [],
      selectedSavedPlaceId: null,
      nearbyPlaceResult: null,
      nearbyPlaceLoading: false,
      roadSearchQuery: "",
      roadSearchResults: [],
      roadSearchMessage: null,
      roadSearchError: null,
      searchingRoads: false,
      selectedRoad: null,
      loadingSlots: false,
      deletingPlaceId: null,
      ...vehicleSelection(null),
      parked: null,
      released: null,
      walk: null,
      parkedCarLoading: false,
      parkBusy: false,
      leaveBusy: false,
      carTooFarError: null,
      nav: ["welcome"],
      dir: -1,
      watch: null,
      upgradeModal: null
    }));
  },
  async deleteAccount(p) {
    await alerts.stop(true);
    stopLocationTracking();
    beginNearbyRequest();
    cancelRoadSearchRequest();
    getCarReqSeq += 1;
    walkReqSeq += 1;
    lastSlotsFetchCoords = null;
    lastPersistedGps = null;
    await logoutSession({ deleteAccount: true });
    setPh(p, () => ({ ...defaultPhone(), bootstrapped: true, nav: ["welcome"], dir: -1 }));
  },

  // ---- scenario buttons (what the real app senses by itself)
  scenario: {
    /** A space frees near the driver. */
    freeNear(p) {
      const s = useStore.getState();
      const ph = s.phones[p];
      const own = ph.parked?.spaceId;
      const cand = s.world.spaces.filter((x) => x.status === "taken" && x.id !== own && x.id !== s.phones[other(p)].parked?.spaceId && fits(ph.car, x)).map((x) => ({ x, d: driveDist(ph.pos, x) })).sort((a, b) => a.d - b.d)[0];
      if (!cand) {
        actions.toast(p, L("Every known space is already free.", "Alle bekannten Plätze sind schon frei."));
        return;
      }
      freeSpaceNow(cand.x.id, "ambient", { ambientTaker: false });
      actions.toast(p, L(`A space freed on ${streetName(cand.x.street)} ${cand.x.no}.`, `Ein Platz wurde frei: ${streetName(cand.x.street)} ${cand.x.no}.`));
    },
    noneFree(p) {
      setWorld((w) => ({ spaces: w.spaces.map((x) => (x.status === "free" ? { ...x, status: "taken", freedAt: null } : x)), events: [] }));
      actions.toast(p, L("Every space is taken.", "Alle Plätze sind belegt."));
    },
    restoreSpaces(p) {
      const now = nowOf();
      setWorld(() => ({ spaces: makeSpaces(now, "default"), events: [] }));
      actions.toast(p, L("The evening's first spaces are back.", "Die ersten Plätze des Abends sind wieder da."));
    },
    takeFromDriver(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.route) {
        actions.toast(p, L("Take a space first, then try this.", "Nimm zuerst einen Platz, dann probiere das."));
        return;
      }
      if (ph.route.spaceId) takeSpace(ph.route.spaceId, "ambient");
    },
    notThere(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.route) {
        actions.toast(p, L("Take a space first, then try this.", "Nimm zuerst einen Platz, dann probiere das."));
        return;
      }
      const id = ph.route.spaceId;
      if (id) setWorld((w) => ({ spaces: w.spaces.map((x) => (x.id === id ? { ...x, status: "gone" } : x)) }));
      setPh(p, (q) => ({ pos: q.route?.to ?? q.pos, route: q.route ? { ...q.route, arrivedAt: q.route.arrivedAt ?? nowOf() } : null, nav: [...q.nav.filter((n) => n !== "ontheway"), "notthere"], dir: 1 }));
    },
    stopDriving(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.route) {
        actions.toast(p, L("Take a space first, then try this.", "Nimm zuerst einen Platz, dann probiere das."));
        return;
      }
      setPh(p, (q) => ({ route: q.route ? { ...q.route, arrivedAt: nowOf() - STOP_AFTER } : null, pos: q.route?.to ?? q.pos, nav: [...q.nav, "markparked"], dir: 1 }));
    },
    driveOff(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.parked) {
        actions.toast(p, L("Park first, then try this.", "Parke zuerst, dann probiere das."));
        return;
      }
      setPh(p, (q) => ({ nav: [...q.nav, "leaveprompt"], dir: 1 }));
    },
    walkAway(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.parked) {
        actions.toast(p, L("Park first, then try this.", "Parke zuerst, dann probiere das."));
        return;
      }
      setPh(p, (q) => ({ pos: FAR_FROM_CAR, nav: q.nav.includes("yourcar") ? q.nav : [...q.nav, "yourcar"], dir: 1 }));
    },
    offline(p, on) {
      setPh(p, (ph) => ({ offline: on, offlineAt: on ? nowOf() : null, nav: on && ["home", "list", "nothing"].includes(top(ph)) ? [...ph.nav, "offline"] : !on && top(ph) === "offline" ? ph.nav.slice(0, -1) : ph.nav, dir: on ? 1 : -1 }));
    },
    locationOff(p) {
      setPh(p, (ph) => ({ perms: { ...ph.perms, loc: "denied" }, nav: [...ph.nav, "locdenied"], dir: 1 }));
    },
    notification(p) {
      const s = useStore.getState();
      const now = nowOf(s);
      const sp = s.world.spaces.find((x) => x.status === "free") ?? s.world.spaces[0];
      setWorld((w) => ({ spaces: w.spaces.map((x) => (x.id === sp.id ? { ...x, status: "free", freedAt: now } : x)) }));
      setPh(p, (ph) => ({ ping: { spaceId: sp.id, at: now, told: 2 }, nav: top(ph) === "notif" ? ph.nav : [...ph.nav, "notif"], dir: 1 }));
    }
  }
};

const TAP_GAP = 400;
const lastTap = /* @__PURE__ */ new Map();
function bind(obj, p) {
  const out = {};
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (typeof v === "function") {
      out[k] = (...a) => {
        let key = p + ":" + k;
        try {
          key += ":" + JSON.stringify(a);
        } catch {
        }
        const t = Date.now();
        if (t - (lastTap.get(key) ?? 0) < TAP_GAP) return void 0;
        lastTap.set(key, t);
        return v(p, ...a);
      };
    } else if (v && typeof v === "object") out[k] = bind(v, p);
  }
  return out;
}
function useActs() {
  const id = usePhoneId();
  return useMemo(() => bind(actions, id), [id]);
}
const streetName = (id) => streetById(id).short;
const clockControls = {
  speed(v) {
    setWorld((w) => ({ clock: makeClock(demoNow(w.clock), v) }));
  },
  jump(ms) {
    setWorld((w) => ({ clock: makeClock(demoNow(w.clock) + ms, w.clock.speed) }));
  },
  setLang(l) {
    useStore.setState({ lang: l });
  },
  reset() {
    useStore.setState((s) => ({ ...initial(), lang: s.lang }));
  }
};

const FULL_PERMS = { loc: "on", notif: "on", motion: "on" };
const nextMorning = at(8, 2, 1);
const GAVE12 = { venloer: 8, wahlen: 3, philipp: 1 };
const FIRST_RUN = ["ob1", "ob2", "ob3", "ob4", "ob5", "ob6", "ob7", "ob8", "ob9"];
function enter(p, id) {
  const live = (patch, nav, opts = {}) => {
    const demo = opts.demo ?? START;
    const world = makeWorld(demo, opts.variant ?? "default", useStore.getState().world.clock.speed);
    if (opts.spaces) world.spaces = opts.spaces(world.spaces, demo);
    if (opts.events) {
      world.events = opts.events;
      world.seq = opts.events.length + 1;
    }
    const base = { ...defaultPhone(), bootstrapped: true, pos: YOU0, auth: "google", carChosen: true, perms: FULL_PERMS, intro: true, ...patch, nav, dir: 1 };
    useStore.setState((s) => ({ world, phones: { ...s.phones, [p]: base } }));
  };
  const freshSign = (sp, now) => sp.map((x) => (x.id === "sp1" ? { ...x, status: "free", freedAt: now - 4e3 } : x));
  const t1918 = at(19, 18) + 1e4;
  const parkedPatch = (since) => {
    const sp = makeSpaces(START, "default").find((x) => x.id === "sp1");
    return { parked: { at: since, spaceId: "sp1", pos: spacePos(sp), street: sp.street, no: sp.no }, pos: spacePos(sp) };
  };
  const evening = at(18, 31);
  const releasedEvents = (n) => [{ id: 1, at: n + 25e3, kind: "take", spaceId: "sp1", by: "ambient" }];
  const ownSpace = (sp) => sp.map((x) => (x.id === "sp1" ? { ...x, status: "taken", freedAt: null } : x));
  const watching = (now) => ({ watch: { since: now, street: "venloer", pings: 0 } });
  const withRoute = (now, since) => {
    const sp = makeSpaces(START, "default").find((x) => x.id === "sp1");
    return { route: { spaceId: "sp1", from: YOU0, to: spacePos(sp), startedAt: now - since, arrivedAt: null } };
  };
  switch (id) {
    case "welcome":
    case "ob1":
    case "ob2":
    case "ob3":
    case "ob4":
    case "ob5":
    case "ob6":
    case "ob7":
    case "ob8":
    case "ob9": {
      const k = FIRST_RUN.indexOf(id);
      live({ auth: "none", carChosen: false, perms: { loc: "unset", notif: "unset", motion: "unset" }, intro: false }, k < 0 ? [id] : ["welcome", ...FIRST_RUN.slice(0, k + 1)]);
      break;
    }
    case "signin":
      live({ auth: "none", carChosen: false, perms: { loc: "unset", notif: "unset", motion: "unset" } }, ["welcome", ...FIRST_RUN, "signin"]);
      break;
    case "cartype":
      live({ carChosen: false, perms: { loc: "unset", notif: "unset", motion: "unset" } }, ["welcome", ...FIRST_RUN, "signin", "cartype"]);
      break;
    case "perm":
      live({ perms: { loc: "unset", notif: "unset", motion: "unset" } }, ["welcome", ...FIRST_RUN, "signin", "cartype", "perm"]);
      break;
    case "locdenied":
      live({ perms: { loc: "denied", notif: "on", motion: "on" } }, ["perm", "locdenied"]);
      break;
    case "home":
      live({}, ["home"]);
      break;
    case "searching":
      live({}, ["home", "searching"]);
      break;
    case "list":
      live({}, ["home", "list"]);
      break;
    case "unknown":
      live({ origin: "street", target: "subbelrather" }, ["home", "search", "unknown"]);
      break;
    case "search":
      live({}, ["home", "search"]);
      break;
    case "places":
      live({}, ["home", "places"]);
      break;
    case "offline":
      live({ offline: true, offlineAt: START - 8 * MIN }, ["home", "offline"]);
      break;
    case "nothing":
      live({}, ["home", "list", "nothing"], { variant: "nothing" });
      break;
    case "armed": {
      const n = START;
      live(watching(n), ["home", "list", "nothing", "armed"], { variant: "nothing" });
      break;
    }
    case "notif":
    case "freed": {
      const n = t1918;
      live({ ...watching(n), ping: { spaceId: "sp1", at: n - 4e3, told: 2 } }, id === "notif" ? ["home", "nothing", "armed", "notif"] : ["home", "nothing", "armed", "notif", "freed"], { demo: n, variant: "nothing", spaces: freshSign });
      break;
    }
    case "ontheway":
      live(withRoute(START, 12e3), ["home", "list", "ontheway"]);
      break;
    case "notthere":
    case "rwhy": {
      const sp = makeSpaces(START, "default").find((x) => x.id === "sp1");
      live(
        { route: { spaceId: "sp1", from: YOU0, to: spacePos(sp), startedAt: START - 8e4, arrivedAt: START - 5e3 }, pos: spacePos(sp) },
        id === "notthere" ? ["home", "list", "ontheway", "notthere"] : ["home", "list", "ontheway", "notthere", "rwhy"],
        { spaces: (s) => s.map((x) => (x.id === "sp1" ? { ...x, status: "gone" } : x)) }
      );
      break;
    }
    case "taken":
      live({ route: null, pos: atNo("koerner", "3").pos, lost: { spaceId: "sp1", at: START - 4e4 } }, ["home", "list", "ontheway", "taken"], { spaces: (s) => s.map((x) => (x.id === "sp1" ? { ...x, status: "taken" } : x)) });
      break;
    case "markparked": {
      const sp = makeSpaces(START, "default").find((x) => x.id === "sp1");
      live({ route: { spaceId: "sp1", from: YOU0, to: spacePos(sp), startedAt: START - 12e4, arrivedAt: START - 68e3 }, pos: spacePos(sp) }, ["home", "list", "ontheway", "markparked"]);
      break;
    }
    case "parked":
      live(parkedPatch(START + MIN), ["home", "list", "ontheway", "markparked", "parked"], { demo: START + 2 * MIN, spaces: ownSpace });
      break;
    case "yourcar":
      live({ ...parkedPatch(evening), pos: FAR_FROM_CAR }, ["home", "parked", "yourcar"], { demo: at(21, 44), spaces: ownSpace });
      break;
    case "walk": {
      const base = parkedPatch(evening);
      const n = at(21, 39);
      live({ ...base, pos: FAR_FROM_CAR, walk: { spaceId: "sp1", from: FAR_FROM_CAR, to: base.parked.pos, startedAt: n - 2e4, arrivedAt: null } }, ["home", "parked", "yourcar", "walk"], { demo: n, spaces: ownSpace });
      break;
    }
    case "leaveunknown":
      live({ pos: atNo("wahlen", "41").pos }, ["home", "leaveunknown"], { demo: at(21, 45) });
      break;
    case "leaveprompt":
      live(parkedPatch(evening), ["home", "parked", "leaveprompt"], { demo: nextMorning, spaces: ownSpace });
      break;
    case "confirm":
      live(parkedPatch(evening), ["home", "parked", "yourcar", "confirm"], { demo: at(21, 45), spaces: ownSpace });
      break;
    case "released": {
      const n = at(21, 46);
      const w = makeWorld(n), sp1 = w.spaces.find((x) => x.id === "sp1");
      const { told, nearest } = nearbyTold(w, sp1, "A", { A: defaultPhone(), B: defaultPhone() });
      live(
        { stats: { passed: 12, helped: 8 }, gave: GAVE12, released: { spaceId: "sp1", at: n, told, nearest, street: sp1.street, no: sp1.no, taken: false } },
        ["home", "confirm", "released"],
        { demo: n, spaces: (sp, now) => sp.map((x) => (x.id === "sp1" ? { ...x, status: "free", freedAt: now } : x)), events: releasedEvents(n) }
      );
      break;
    }
    case "given":
      live({ stats: { passed: 12, helped: 9 }, gave: GAVE12, released: null }, ["home", "released", "given"], { demo: at(21, 47) });
      break;
    case "profile":
      live({ stats: { passed: 12, helped: 9 }, gave: GAVE12 }, ["home", "profile"], { demo: at(21, 47) });
      break;
    case "settings":
      live({ stats: { passed: 12, helped: 9 }, gave: GAVE12 }, ["home", "profile", "settings"], { demo: at(21, 47) });
      break;
  }
}
function enterHandover() {
  const now = at(19, 12);
  const world = makeWorld(now, "handover", useStore.getState().world.clock.speed);
  const sp1 = world.spaces.find((x) => x.id === "sp1");
  const a = {
    ...defaultPhone(),
    auth: "google",
    carChosen: true,
    perms: FULL_PERMS,
    intro: true,
    parked: { at: at(15, 2), spaceId: "sp1", pos: spacePos(sp1), street: sp1.street, no: sp1.no },
    pos: spacePos(sp1),
    nav: ["home", "parked", "leaveprompt", "confirm"],
    dir: 1,
    stats: { passed: 11, helped: 8 }
  };
  const b = {
    ...defaultPhone(),
    auth: "google",
    carChosen: true,
    perms: FULL_PERMS,
    intro: true,
    car: "sedan",
    watch: { since: now - 58 * MIN, street: "venloer", pings: 0 },
    pos: YOU0,
    nav: ["home", "list", "nothing", "armed"],
    dir: 1,
    stats: { passed: 4, helped: 3 }
  };
  useStore.setState({ world, phones: { A: a, B: b } });
}
const usualTime = (now) => {
  const day = Math.floor(now / DAY) * DAY;
  return day + (PEAK_AT % DAY) + (now > day + (PEAK_AT % DAY) ? DAY : 0);
};
export {
  FAR_FROM_CAR,
  KEY,
  PhoneProvider,
  REROUTE_CONFIG,
  actions,
  ageMin,
  clockControls,
  computeSoftThreshold,
  defaultPhone,
  enter,
  enterHandover,
  freeSpaceNow,
  leavingSpace,
  listed,
  makeWorld,
  nowOf,
  occupiedNear,
  snap,
  streetName,
  tick,
  top,
  tripInfo,
  useActs,
  useNow,
  usePh,
  usePhoneId,
  useStore,
  useWorld,
  usualTime
};
