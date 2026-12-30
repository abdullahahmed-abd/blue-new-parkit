import { DEFAULT_REGION } from '../config/env';
import W from '../world/ehrenfeld.json';
import { EDGES, kerbAt, netPt, streetById } from '../world/geo';

export const ORIGIN_LAT = W.origin?.[0] ?? 50.95;
export const ORIGIN_LON = W.origin?.[1] ?? 6.9175;

const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LON = METERS_PER_DEG_LAT * Math.cos((ORIGIN_LAT * Math.PI) / 180);

/** Converts local Ehrenfeld metre point `{ x, y }` (y down = south) to `[longitude, latitude]`. */
export function xyToLngLat(pt) {
  return [
    ORIGIN_LON + pt.x / METERS_PER_DEG_LON,
    ORIGIN_LAT - pt.y / METERS_PER_DEG_LAT,
  ];
}

/** Converts local Ehrenfeld metre point `{ x, y }` to `{ latitude, longitude }`. */
export function xyToLatLon(pt) {
  return {
    latitude: ORIGIN_LAT - pt.y / METERS_PER_DEG_LAT,
    longitude: ORIGIN_LON + pt.x / METERS_PER_DEG_LON,
  };
}

/** Converts a graph position `{ e, u, street }` or `{ lat, lon }` to `[longitude, latitude]`. */
export function posToLngLat(pos) {
  if (!pos) return [ORIGIN_LON, ORIGIN_LAT];
  if (typeof pos.longitude === 'number' && typeof pos.latitude === 'number') {
    return [pos.longitude, pos.latitude];
  }
  if (typeof pos.lon === 'number' && typeof pos.lat === 'number') {
    return [pos.lon, pos.lat];
  }
  if (typeof pos.x === 'number' && typeof pos.y === 'number') {
    return xyToLngLat(pos);
  }
  if (typeof pos.e === 'number') {
    return xyToLngLat(netPt(pos));
  }
  return [ORIGIN_LON, ORIGIN_LAT];
}

/** Converts a graph position or lat/lon object to `{ latitude, longitude }`. */
export function posToLatLon(pos) {
  const [longitude, latitude] = posToLngLat(pos);
  return { latitude, longitude };
}

/** Converts WGS84 `(latitude, longitude)` into local Ehrenfeld metre `{ x, y }`. */
export function latLonToXy(latitude, longitude) {
  return {
    x: (longitude - ORIGIN_LON) * METERS_PER_DEG_LON,
    y: (ORIGIN_LAT - latitude) * METERS_PER_DEG_LAT,
  };
}

/** Haversine distance in metres between two `(lat, lon)` points. */
export function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** True if a position or coordinates object lies near the local Ehrenfeld demo area (~5 km). */
export function isNearEhrenfeld(pos) {
  if (!pos) return false;
  const ll = posToLatLon(pos);
  return haversineMeters(ll.latitude, ll.longitude, ORIGIN_LAT, ORIGIN_LON) < 5000;
}

/** Total geodesic length in metres of a `[longitude, latitude][]` GeoJSON route. */
export function routeCoordsDistanceMeters(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    const [lon1, lat1] = coords[i - 1];
    const [lon2, lat2] = coords[i];
    total += haversineMeters(lat1, lon1, lat2, lon2);
  }
  return total;
}

/**
 * Estimates remaining route distance (metres) from `currentLatLon` along `coords`,
 * by finding the closest vertex on the OSRM polyline and summing forward segments.
 */
export function remainingRouteMeters(currentLatLon, coords) {
  if (!currentLatLon || !Array.isArray(coords) || coords.length < 2) return 0;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < coords.length; i += 1) {
    const [lon, lat] = coords[i];
    const d = haversineMeters(currentLatLon.latitude, currentLatLon.longitude, lat, lon);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  let rem = bestDist;
  for (let i = bestIdx + 1; i < coords.length; i += 1) {
    const [lon1, lat1] = coords[i - 1];
    const [lon2, lat2] = coords[i];
    rem += haversineMeters(lat1, lon1, lat2, lon2);
  }
  return rem;
}

/** Forward compass bearing in degrees [0, 360) from `(lat1, lon1)` to `(lat2, lon2)`. */
export function bearingDegrees(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Precomputes cumulative geodesic segments for fast animated arrow sampling. */
export function prepareRouteSampler(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const segments = [];
  let totalMeters = 0;
  let latSum = 0;
  for (let i = 1; i < coords.length; i += 1) {
    const [lon1, lat1] = coords[i - 1];
    const [lon2, lat2] = coords[i];
    const len = haversineMeters(lat1, lon1, lat2, lon2);
    latSum += lat1;
    if (len < 0.05) continue;
    segments.push({
      lon1,
      lat1,
      lon2,
      lat2,
      cumStart: totalMeters,
      len,
      bearing: bearingDegrees(lat1, lon1, lat2, lon2),
    });
    totalMeters += len;
  }
  if (!segments.length || totalMeters < 1) return null;
  const centerLat = latSum / (coords.length - 1);
  return { segments, totalMeters, centerLat };
}

/**
 * Samples evenly spaced arrow Point features along a route sampler at `phase` in `[0, 1)`.
 * Each feature carries `{ bearing }` so MapLibre rotates the chevron along the road.
 */
export function sampleRouteArrowsGeoJSON(sampler, phase, spacingMeters, maxArrows = 55) {
  if (!sampler || !sampler.segments.length || sampler.totalMeters < 2) {
    return { type: 'FeatureCollection', features: [] };
  }
  const minSpacing = sampler.totalMeters / Math.max(1, maxArrows);
  const step = Math.max(spacingMeters || 25, minSpacing, 6);
  const normPhase = ((phase % 1) + 1) % 1;
  const features = [];
  const { segments, totalMeters } = sampler;
  let segIdx = 0;

  for (let d = normPhase * step; d < totalMeters && features.length < maxArrows; d += step) {
    while (segIdx < segments.length - 1 && d > segments[segIdx].cumStart + segments[segIdx].len) {
      segIdx += 1;
    }
    const seg = segments[segIdx];
    const u = Math.max(0, Math.min(1, (d - seg.cumStart) / seg.len));
    const lon = seg.lon1 + (seg.lon2 - seg.lon1) * u;
    const lat = seg.lat1 + (seg.lat2 - seg.lat1) * u;
    features.push({
      type: 'Feature',
      id: `arrow-${features.length}`,
      properties: { bearing: seg.bearing },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    });
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Projects `currentLatLon` (`{ latitude, longitude }`) orthogonally onto the closest segment
 * of `coords` (`[lon, lat][]`), returning:
 * - `snappedCoord`: `[lon, lat]` on the route polyline
 * - `crossTrackMeters`: perpendicular distance in metres from `currentLatLon` to the route
 * - `segmentBearing`: compass bearing of that segment in `[0, 360)`
 * - `remainingCoords`: trimmed `[lon, lat][]` starting at `snappedCoord` to the destination
 * - `remainingMeters`: geodesic length in metres of `remainingCoords`
 */
export function projectPointOntoRoute(currentLatLon, coords) {
  if (!currentLatLon || !Array.isArray(coords) || coords.length < 2) return null;
  const lat0 = currentLatLon.latitude;
  const lon0 = currentLatLon.longitude;
  const cosLat = Math.cos((lat0 * Math.PI) / 180) || 1;
  const mPerDegLon = METERS_PER_DEG_LAT * cosLat;

  let bestIdx = 0;
  let bestDistSq = Infinity;
  let bestProj = coords[0];

  for (let i = 0; i < coords.length - 1; i += 1) {
    const [lonA, latA] = coords[i];
    const [lonB, latB] = coords[i + 1];
    const ax = (lonA - lon0) * mPerDegLon;
    const ay = (latA - lat0) * METERS_PER_DEG_LAT;
    const bx = (lonB - lon0) * mPerDegLon;
    const by = (latB - lat0) * METERS_PER_DEG_LAT;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq)) : 0;
    const px = ax + t * dx;
    const py = ay + t * dy;
    const distSq = px * px + py * py;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestProj = [lonA + t * (lonB - lonA), latA + t * (latB - latA)];
      bestIdx = i;
    }
  }

  const crossTrackMeters = Math.sqrt(bestDistSq);
  const [lonA, latA] = coords[bestIdx];
  const [lonB, latB] = coords[bestIdx + 1];
  const segmentBearing = bearingDegrees(latA, lonA, latB, lonB);

  const remainingCoords = [bestProj];
  for (let i = bestIdx + 1; i < coords.length; i += 1) {
    const pt = coords[i];
    const prev = remainingCoords[remainingCoords.length - 1];
    if (haversineMeters(prev[1], prev[0], pt[1], pt[0]) > 0.5 || i === coords.length - 1) {
      remainingCoords.push(pt);
    }
  }
  if (remainingCoords.length < 2) {
    remainingCoords.push(coords[coords.length - 1]);
  }
  const remainingMeters = routeCoordsDistanceMeters(remainingCoords);

  return {
    snappedCoord: bestProj,
    crossTrackMeters,
    segmentBearing,
    remainingCoords,
    remainingMeters,
  };
}

/**
 * Snaps `rawPos` onto `trip.lngLats` when within `snapLimitMeters` and trims the passed
 * portion of the route polyline behind the live pointer so route and blue dot move together.
 */
export function buildLiveNavigationVisual(trip, rawPos, snapLimitMeters) {
  const rawLL = posToLatLon(rawPos);
  const proj = projectPointOntoRoute(rawLL, trip?.lngLats);
  if (proj && proj.crossTrackMeters <= snapLimitMeters) {
    return {
      proj,
      youPos: { latitude: proj.snappedCoord[1], longitude: proj.snappedCoord[0] },
      route: { ...trip, lngLats: proj.remainingCoords },
    };
  }
  if (proj) {
    return {
      proj,
      youPos: rawPos,
      route: {
        ...trip,
        lngLats: [[rawLL.longitude, rawLL.latitude], ...proj.remainingCoords],
      },
    };
  }
  return { proj: null, youPos: rawPos, route: trip };
}

/** Resolves a space's `[longitude, latitude]`, supporting both backend slots and demo seed spaces. */
export function spaceLngLat(sp) {
  if (!sp) return [DEFAULT_REGION.longitude, DEFAULT_REGION.latitude];
  if (typeof sp.longitude === 'number' && typeof sp.latitude === 'number') {
    return [sp.longitude, sp.latitude];
  }
  return posToLngLat(sp.pos);
}

/** Returns a GeoJSON FeatureCollection of all Ehrenfeld street segments for offline/vector basemap rendering. */
let cachedStreetsGeoJSON = null;
export function getLocalStreetsGeoJSON() {
  if (cachedStreetsGeoJSON) return cachedStreetsGeoJSON;
  const features = EDGES.map((edge) => {
    const st = edge.street ? streetById(edge.street) : null;
    return {
      type: 'Feature',
      id: `edge-${edge.i}`,
      properties: {
        cls: st?.cls ?? 'minor',
        name: st?.short ?? '',
      },
      geometry: {
        type: 'LineString',
        coordinates: edge.pts.map(xyToLngLat),
      },
    };
  });
  cachedStreetsGeoJSON = { type: 'FeatureCollection', features };
  return cachedStreetsGeoJSON;
}

const HALF_STREET_M = { main: 8, minor: 5.5 };

/** Builds a GeoJSON LineString segment for a kerb parking spot (for both demo and backend slots). */
export function spaceKerbGeoJSONFeature(sp, props = {}) {
  if (
    typeof sp.latitude === 'number' &&
    typeof sp.longitude === 'number' &&
    (!sp.pos || typeof sp.pos.e !== 'number')
  ) {
    // Backend slot with exact GPS point: draw a short ~6m kerb tick aligned East-West around the point
    const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos((sp.latitude * Math.PI) / 180);
    const dLon = 3 / (metersPerDegLon || METERS_PER_DEG_LON);
    return {
      type: 'Feature',
      id: sp.id,
      properties: { id: sp.id, ...props },
      geometry: {
        type: 'LineString',
        coordinates: [
          [sp.longitude - dLon, sp.latitude],
          [sp.longitude + dLon, sp.latitude],
        ],
      },
    };
  }
  const kb = kerbAt(sp.pos, sp.kerbLen ?? 34, sp.side ?? 1);
  const off = HALF_STREET_M[streetById(sp.street).cls] + 1.4;
  return {
    type: 'Feature',
    id: sp.id,
    properties: { id: sp.id, ...props },
    geometry: {
      type: 'LineString',
      coordinates: [
        xyToLngLat({ x: kb.a.x + kb.n.x * off, y: kb.a.y + kb.n.y * off }),
        xyToLngLat({ x: kb.b.x + kb.n.x * off, y: kb.b.y + kb.n.y * off }),
      ],
    },
  };
}

/**
 * Generates a geodesic GeoJSON Polygon Feature representing a circular search radius
 * around `(lon, lat)` in metres.
 */
export function radiusCircleGeoJSON(lon, lat, radiusMeters = 400, steps = 64) {
  if (
    typeof lon !== 'number' ||
    typeof lat !== 'number' ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(radiusMeters) ||
    radiusMeters <= 0
  ) {
    return { type: 'FeatureCollection', features: [] };
  }
  const cosLat = Math.cos((lat * Math.PI) / 180) || 1;
  const mPerDegLon = METERS_PER_DEG_LAT * cosLat;
  const ring = [];
  for (let i = 0; i <= steps; i += 1) {
    const theta = (2 * Math.PI * i) / steps;
    const dx = Math.cos(theta) * radiusMeters;
    const dy = Math.sin(theta) * radiusMeters;
    ring.push([lon + dx / mPerDegLon, lat + dy / METERS_PER_DEG_LAT]);
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'saved-place-radius',
        properties: { radius: radiusMeters },
        geometry: { type: 'Polygon', coordinates: [ring] },
      },
    ],
  };
}

/**
 * Computes display `[lon, lat]` coordinates for Saved Places so closely clustered markers
 * (e.g. ~5m apart) fan out slightly and remain individually clickable on the map.
 */
export function spreadOverlappingPlaces(places = [], thresholdMeters = 25, spreadMeters = 14) {
  if (!Array.isArray(places) || places.length === 0) return [];
  const valid = places.filter(
    (p) => p && typeof p.latitude === 'number' && typeof p.longitude === 'number',
  );
  const visited = new Set();
  const result = [];

  for (let i = 0; i < valid.length; i += 1) {
    if (visited.has(i)) continue;
    const cluster = [i];
    visited.add(i);
    for (let j = i + 1; j < valid.length; j += 1) {
      if (visited.has(j)) continue;
      const d = haversineMeters(
        valid[i].latitude,
        valid[i].longitude,
        valid[j].latitude,
        valid[j].longitude,
      );
      if (d < thresholdMeters) {
        cluster.push(j);
        visited.add(j);
      }
    }

    if (cluster.length === 1) {
      const pl = valid[cluster[0]];
      result.push({ ...pl, displayLngLat: [pl.longitude, pl.latitude] });
    } else {
      const avgLat = cluster.reduce((s, idx) => s + valid[idx].latitude, 0) / cluster.length;
      const avgLon = cluster.reduce((s, idx) => s + valid[idx].longitude, 0) / cluster.length;
      const cosLat = Math.cos((avgLat * Math.PI) / 180) || 1;
      const mPerDegLon = METERS_PER_DEG_LAT * cosLat;
      cluster.forEach((idx, k) => {
        const pl = valid[idx];
        const angle = (2 * Math.PI * k) / cluster.length;
        const offsetLon = avgLon + (Math.cos(angle) * spreadMeters) / mPerDegLon;
        const offsetLat = avgLat + (Math.sin(angle) * spreadMeters) / METERS_PER_DEG_LAT;
        result.push({ ...pl, displayLngLat: [offsetLon, offsetLat] });
      });
    }
  }
  return result;
}


