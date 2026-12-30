import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_REGION } from '../config/env';
import { cleanStreet } from './parkitApi';
import { isNearEhrenfeld, latLonToXy } from '../lib/geoCoords';
import { snap, streetById } from '../world/geo';

const STORAGE_PREFIX = '@parkit/geo_area_v3:';
const GEO_TIMEOUT_MS = 5000;
const memoryCache = new Map();
const inflightRequests = new Map();

function coordKey(lat, lon) {
  return `${Number(lat).toFixed(4)},${Number(lon).toFixed(4)}`;
}

function isValidCoord(lat, lon) {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

/** Clean human-readable fallback before async reverse-geocoding finishes or when offline. */
export function formatAreaFallback(lat, lon) {
  if (!isValidCoord(lat, lon)) {
    return `${DEFAULT_REGION.name}, ${DEFAULT_REGION.state}`;
  }
  if (isNearEhrenfeld({ latitude: lat, longitude: lon })) {
    const xy = latLonToXy(lat, lon);
    const snapped = snap(xy);
    const st = streetById(snapped.street);
    return `${st.short}, ${st.quarter}`;
  }
  return coordKey(lat, lon);
}

function addressRoad(address, json = null) {
  return (
    cleanStreet(address?.road) ||
    cleanStreet(address?.street) ||
    cleanStreet(address?.pedestrian) ||
    cleanStreet(address?.footway) ||
    cleanStreet(address?.path) ||
    cleanStreet(address?.cycleway) ||
    cleanStreet(address?.trunk) ||
    cleanStreet(address?.primary) ||
    cleanStreet(address?.secondary) ||
    cleanStreet(address?.tertiary) ||
    cleanStreet(address?.service) ||
    cleanStreet(address?.track) ||
    cleanStreet(json?.category === 'highway' ? json?.name : null)
  );
}

function photonRoad(photonJson) {
  const features = Array.isArray(photonJson?.features) ? photonJson.features : [];
  for (const f of features) {
    const props = f?.properties;
    if (!props || typeof props !== 'object') continue;
    const road =
      cleanStreet(props.street) ||
      ((props.osm_key === 'highway' || props.type === 'street') ? cleanStreet(props.name) : null);
    if (road) return road;
  }
  return null;
}

function photonAreaLabel(photonJson, lat, lon) {
  const features = Array.isArray(photonJson?.features) ? photonJson.features : [];
  for (const f of features) {
    const props = f?.properties;
    if (!props || typeof props !== 'object') continue;
    const road = photonRoad({ features: [f] });
    const locality = road || props.locality || props.district;
    const city = props.city || props.county || props.state;
    if (locality && city && String(locality).toLowerCase() !== String(city).toLowerCase()) {
      return `${locality}, ${city}`;
    }
    if (locality) return locality;
    if (city) return city;
  }
  return formatAreaFallback(lat, lon);
}

async function fetchPhotonReverse(lat, lon, signal) {
  const url = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(
    lat,
  )}&lon=${encodeURIComponent(lon)}&limit=5`;
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res || !res.ok) {
      console.warn('[Parkit][ReverseGeocode] Photon reverse failed', {
        lat,
        lon,
        status: res?.status ?? null,
      });
      return null;
    }
    return await res.json();
  } catch (err) {
    console.warn('[Parkit][ReverseGeocode] Photon reverse error', {
      lat,
      lon,
      message: err?.message ?? String(err),
    });
    return null;
  }
}

function extractAreaLabel(data, lat, lon) {
  const addr = data?.address;
  if (!addr || typeof addr !== 'object') {
    const display = typeof data?.display_name === 'string' ? data.display_name : '';
    const firstTwo = display
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2);
    return firstTwo.length > 0 ? firstTwo.join(', ') : formatAreaFallback(lat, lon);
  }

  const locality =
    addressRoad(addr) ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.residential ||
    addr.suburb ||
    addr.city_district ||
    addr.village ||
    addr.town ||
    addr.hamlet ||
    null;

  const city =
    addr.city ||
    addr.town ||
    addr.state_district ||
    addr.county ||
    addr.state;

  if (locality && city && locality.toLowerCase() !== String(city).toLowerCase()) {
    return `${locality}, ${city}`;
  }
  if (locality) return locality;
  if (city) return city;
  return formatAreaFallback(lat, lon);
}

export function getCachedAreaName(lat, lon) {
  if (!isValidCoord(lat, lon)) return formatAreaFallback(lat, lon);
  const key = coordKey(lat, lon);
  return memoryCache.get(key)?.label ?? null;
}

// Only explicit road names qualify for parking events. The display label
// can also be a district, a city or a pair of coordinates.
export function getCachedStreet(lat, lon) {
  if (!isValidCoord(lat, lon)) return null;
  return cleanStreet(memoryCache.get(coordKey(lat, lon))?.road);
}

/**
 * Resolves a human-readable area name (e.g. "MP Nagar, Bhopal") for `(lat, lon)`.
 * Uses in-memory + AsyncStorage cache and Nominatim OSM reverse geocoding.
 * Skips network calls automatically inside Jest unless `{ allowInTests: true }`.
 */
export async function resolveAreaName(lat, lon, { allowInTests = false, requireRoad = false } = {}) {
  if (!isValidCoord(lat, lon)) {
    return formatAreaFallback(lat, lon);
  }
  const key = coordKey(lat, lon);
  if (memoryCache.has(key) && (!requireRoad || cleanStreet(memoryCache.get(key).road))) {
    return memoryCache.get(key).label;
  }

  try {
    const stored = await AsyncStorage.getItem(`${STORAGE_PREFIX}${key}`);
    const entry = stored && JSON.parse(stored);
    if (entry?.label && typeof entry.label === 'string' && (!requireRoad || cleanStreet(entry.road))) {
      memoryCache.set(key, entry);
      return entry.label;
    }
  } catch {
    // ignore storage read error
  }

  const inJest = typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);
  if ((inJest && !allowInTests) || typeof fetch !== 'function') {
    return formatAreaFallback(lat, lon);
  }

  if (inflightRequests.has(key)) {
    return inflightRequests.get(key);
  }

  const req = (async () => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), GEO_TIMEOUT_MS) : null;
    try {
      const fallback = formatAreaFallback(lat, lon);
      let label = fallback;
      let road = null;

      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
          lat,
        )}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1`;
        const res = await fetch(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'ParkitRN/1.0 (https://parkit.sundukpay.com)',
          },
          signal: controller?.signal,
        });
        if (!res || !res.ok) {
          console.warn('[Parkit][ReverseGeocode] Nominatim reverse failed', {
            lat,
            lon,
            status: res?.status ?? null,
          });
        } else {
          const json = await res.json();
          label = extractAreaLabel(json, lat, lon);
          road = addressRoad(json?.address, json);
        }
      } catch (err) {
        console.warn('[Parkit][ReverseGeocode] Nominatim reverse error', {
          lat,
          lon,
          message: err?.message ?? String(err),
        });
      }

      if (!road && (requireRoad || label === fallback)) {
        const photonJson = await fetchPhotonReverse(lat, lon, controller?.signal);
        if (photonJson) {
          const pRoad = photonRoad(photonJson);
          if (pRoad) {
            road = pRoad;
          }
          if (label === fallback) {
            label = photonAreaLabel(photonJson, lat, lon);
          }
        }
      }

      if (!road && requireRoad) {
        console.warn('[Parkit][ReverseGeocode] No road name found for coordinates', { lat, lon });
      }
      if (!road && label === fallback) return label;
      const entry = { label, road };
      memoryCache.set(key, entry);
      try {
        await AsyncStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
      } catch {
        // ignore cache write failure
      }
      return label;
    } catch (err) {
      console.warn('[Parkit][ReverseGeocode] Reverse geocoding failed', {
        lat,
        lon,
        message: err?.message ?? String(err),
      });
      return formatAreaFallback(lat, lon);
    } finally {
      if (timer) clearTimeout(timer);
      inflightRequests.delete(key);
    }
  })();

  inflightRequests.set(key, req);
  return req;
}

/** React hook returning a resolved area name immediately with background Nominatim refinement. */
export function useAreaName(lat, lon) {
  const valid = isValidCoord(lat, lon);
  const key = valid ? coordKey(lat, lon) : 'invalid';
  const [area, setArea] = useState(() =>
    (valid ? getCachedAreaName(lat, lon) : null) ?? formatAreaFallback(lat, lon),
  );

  useEffect(() => {
    if (!valid) {
      setArea(formatAreaFallback(lat, lon));
      return undefined;
    }
    const cached = getCachedAreaName(lat, lon);
    if (cached) {
      setArea(cached);
      return undefined;
    }
    setArea(formatAreaFallback(lat, lon));
    let cancelled = false;
    resolveAreaName(lat, lon).then((resolved) => {
      if (!cancelled && resolved) {
        setArea(resolved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [key, valid, lat, lon]);

  return area;
}

