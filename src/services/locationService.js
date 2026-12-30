import { PermissionsAndroid, Platform } from 'react-native';
import Geolocation from '@react-native-community/geolocation';

/** Checks whether location permission is already granted without prompting. */
export async function hasLocationPermission() {
  if (Platform.OS === 'android') {
    try {
      const fine = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      if (fine) return true;
      return await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
      );
    } catch {
      return false;
    }
  }
  return true;
}

/** Requests location runtime permissions. */
export async function requestDevicePermissions() {
  if (Platform.OS === 'android') {
    const fineGranted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );
    let locOk = fineGranted === PermissionsAndroid.RESULTS.GRANTED;
    if (!locOk) {
      locOk = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
      );
    }

    return { locOk };
  }

  return new Promise((resolve) => {
    try {
      Geolocation.requestAuthorization(
        () => resolve({ locOk: true }),
        () => resolve({ locOk: false }),
      );
    } catch {
      resolve({ locOk: false });
    }
  });
}

const GPS_WATCH_CONFIG = {
  HIGH_DISTANCE_FILTER_M: 3,
  HIGH_INTERVAL_MS: 1000,
  HIGH_FASTEST_INTERVAL_MS: 500,
  COARSE_DISTANCE_FILTER_M: 8,
  COARSE_INTERVAL_MS: 2500,
  COARSE_FASTEST_INTERVAL_MS: 1200,
};

function normalizeCoords(coords, timestamp) {
  if (!coords || typeof coords.latitude !== 'number' || typeof coords.longitude !== 'number') {
    return null;
  }
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy) && coords.accuracy >= 0
      ? coords.accuracy
      : null,
    heading: typeof coords.heading === 'number' && Number.isFinite(coords.heading) && coords.heading >= 0
      ? coords.heading
      : null,
    speed: typeof coords.speed === 'number' && Number.isFinite(coords.speed) && coords.speed >= 0
      ? coords.speed
      : null,
    timestamp: typeof timestamp === 'number' && Number.isFinite(timestamp)
      ? timestamp
      : Date.now(),
  };
}

function getPositionOnce(options) {
  return new Promise((resolve) => {
    try {
      Geolocation.getCurrentPosition(
        (pos) => resolve(normalizeCoords(pos?.coords, pos?.timestamp)),
        () => resolve(null),
        options,
      );
    } catch {
      resolve(null);
    }
  });
}

/**
 * Gets current GPS position `{ latitude, longitude, heading, speed }`, trying high accuracy first
 * and falling back to coarse/network location if GPS times out indoors.
 */
export async function getCurrentCoordinates(timeoutMs = 8000) {
  const high = await getPositionOnce({
    enableHighAccuracy: true,
    timeout: timeoutMs,
    maximumAge: 5000,
  });
  if (high) return high;

  return getPositionOnce({
    enableHighAccuracy: false,
    timeout: 6000,
    maximumAge: 15000,
  });
}

/**
 * Watches live device GPS coordinates (`{ latitude, longitude, heading, speed }`)
 * with smooth navigation cadence and returns an unsubscribe function.
 * Falls back to network/coarse watch if high-accuracy GPS errors out, without letting
 * stale coarse fixes overwrite active high-accuracy GPS.
 */
export function watchDeviceCoordinates(onCoords, onError) {
  if (typeof Geolocation.watchPosition !== 'function') {
    return () => {};
  }
  let highWatchId = null;
  let fallbackWatchId = null;
  let active = true;
  let lastHighFixAt = 0;

  const startWatch = (highAccuracy, onErr) => {
    try {
      return Geolocation.watchPosition(
        (pos) => {
          if (!active) return;
          const norm = normalizeCoords(pos?.coords, pos?.timestamp);
          if (!norm) return;
          const now = Date.now();
          if (highAccuracy) {
            if (norm.accuracy === null || norm.accuracy <= 100) {
              lastHighFixAt = now;
            }
          } else if (
            lastHighFixAt > 0 &&
            now - lastHighFixAt < 12000 &&
            typeof norm.accuracy === 'number' &&
            norm.accuracy > 150
          ) {
            return;
          }
          onCoords?.(norm);
        },
        (err) => {
          if (!active) return;
          onErr?.(err);
        },
        {
          enableHighAccuracy: highAccuracy,
          distanceFilter: highAccuracy ? GPS_WATCH_CONFIG.HIGH_DISTANCE_FILTER_M : GPS_WATCH_CONFIG.COARSE_DISTANCE_FILTER_M,
          interval: highAccuracy ? GPS_WATCH_CONFIG.HIGH_INTERVAL_MS : GPS_WATCH_CONFIG.COARSE_INTERVAL_MS,
          fastestInterval: highAccuracy ? GPS_WATCH_CONFIG.HIGH_FASTEST_INTERVAL_MS : GPS_WATCH_CONFIG.COARSE_FASTEST_INTERVAL_MS,
        },
      );
    } catch {
      return null;
    }
  };

  highWatchId = startWatch(true, (err) => {
    if (fallbackWatchId === null) {
      fallbackWatchId = startWatch(false, onError);
    }
    onError?.(err);
  });

  return () => {
    active = false;
    if (typeof Geolocation.clearWatch === 'function') {
      for (const id of [highWatchId, fallbackWatchId]) {
        if (id !== null) {
          try {
            Geolocation.clearWatch(id);
          } catch {
            // ignore cleanup error
          }
        }
      }
    }
  };
}

