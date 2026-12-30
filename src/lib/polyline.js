import { bearingDegrees, haversineMeters, routeCoordsDistanceMeters } from './geoCoords';

/**
 * Decodes an OSRM encoded polyline string into GeoJSON `[longitude, latitude]` pairs.
 * Supports both precision 5 (standard OSRM / Google) and precision 6.
 */
export function decodePolyline(encoded, precision = 5) {
  if (!encoded || typeof encoded !== 'string') return [];
  const factor = Math.pow(10, precision);
  const coordinates = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    result = 0;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coordinates.push([lng / factor, lat / factor]);
  }

  return coordinates;
}

/**
 * Normalizes both backend `ROUTE` response shapes into a single route object:
 * 1) Normal OSRM: `{ osrmResponse: { code: "Ok", routes: [{ distance, duration, geometry }] } }`
 * 2) Circuit-breaker fallback: `{ distance, duration, message, osrmResponse: { type: "LineString", coordinates: [[lon, lat], ...] } }`
 *
 * Returns `{ coordinates: [lon, lat][], distance: number, duration: number, isFallback: boolean, message?: string }`.
 */
export function normalizeRouteResponse(data) {
  if (!data || typeof data !== 'object') return null;

  const osrm = data.osrmResponse || data;
  // Shape 1: Normal OSRM (wrapped in `osrmResponse` or direct `{ code: "Ok", routes: [...] }`)
  if (osrm && Array.isArray(osrm.routes) && osrm.routes.length > 0) {
    const primary = osrm.routes[0];
    let coordinates = [];
    if (typeof primary.geometry === 'string') {
      coordinates = decodePolyline(primary.geometry, 5);
    } else if (primary.geometry && Array.isArray(primary.geometry.coordinates)) {
      coordinates = primary.geometry.coordinates;
    }
    const steps = Array.isArray(primary.legs)
      ? primary.legs.flatMap((leg) => (Array.isArray(leg?.steps) ? leg.steps : []))
      : [];
    return {
      coordinates,
      distance:
        typeof data.distance === 'number'
          ? data.distance
          : typeof primary.distance === 'number'
            ? primary.distance
            : 0,
      duration:
        typeof data.duration === 'number'
          ? data.duration
          : typeof primary.duration === 'number'
            ? primary.duration
            : 0,
      steps,
      isFallback: false,
      message: data.message,
      parkedCar: data.parkedCar ?? null,
    };
  }

  // Shape 2: Resilience4j Haversine Fallback (GeoJSON LineString)
  if (osrm && osrm.type === 'LineString' && Array.isArray(osrm.coordinates)) {
    return {
      coordinates: osrm.coordinates,
      distance: typeof data.distance === 'number' ? data.distance : 0,
      duration: typeof data.duration === 'number' ? data.duration : 0,
      steps: [],
      isFallback: true,
      message: data.message,
      parkedCar: data.parkedCar ?? null,
    };
  }

  return null;
}

function mapOsrmArrowKind(type = '', modifier = '') {
  const t = String(type || '').toLowerCase();
  const m = String(modifier || '').toLowerCase();
  if (t === 'arrive') return 'arrive';
  if (t === 'roundabout' || t === 'rotary' || t === 'exit roundabout' || t === 'exit rotary') {
    return 'roundabout';
  }
  if (m === 'uturn') return 'uturn';
  if (m === 'sharp left') return 'sharp-left';
  if (m === 'slight left') return 'slight-left';
  if (m === 'left') return 'left';
  if (m === 'sharp right') return 'sharp-right';
  if (m === 'slight right') return 'slight-right';
  if (m === 'right') return 'right';
  if (t === 'fork') return m.includes('left') ? 'slight-left' : 'slight-right';
  return 'straight';
}

function formatOsrmInstruction(step, kind, destLabel) {
  const type = String(step?.maneuver?.type || '').toLowerCase();
  const modifier = String(step?.maneuver?.modifier || '').toLowerCase();
  const name = typeof step?.name === 'string' && step.name.trim() ? step.name.trim() : '';
  const ontoEn = name ? ` onto ${name}` : '';
  const ontoDe = name ? ` in ${name}` : '';

  if (type === 'arrive' || kind === 'arrive') {
    return {
      en: destLabel ? `Arrive at ${destLabel}` : 'Arrive at destination',
      de: destLabel ? `Ziel ${destLabel}` : 'Ziel erreicht',
    };
  }
  if (kind === 'roundabout') {
    const exitNo = step?.maneuver?.exit;
    const exitEn = exitNo ? `Take exit ${exitNo}` : 'Enter roundabout';
    const exitDe = exitNo ? `${exitNo}. Ausfahrt nehmen` : 'In den Kreisverkehr';
    return { en: `${exitEn}${ontoEn}`, de: `${exitDe}${ontoDe}` };
  }
  switch (kind) {
    case 'uturn':
      return { en: `Make a U-turn${ontoEn}`, de: `Wenden${ontoDe}` };
    case 'sharp-left':
      return { en: `Sharp left${ontoEn}`, de: `Scharf links${ontoDe}` };
    case 'slight-left':
      return {
        en: `${modifier.includes('slight') || type === 'fork' ? 'Keep left' : 'Bear left'}${ontoEn}`,
        de: `Links halten${ontoDe}`,
      };
    case 'left':
      return { en: `Turn left${ontoEn}`, de: `Links abbiegen${ontoDe}` };
    case 'sharp-right':
      return { en: `Sharp right${ontoEn}`, de: `Scharf rechts${ontoDe}` };
    case 'slight-right':
      return {
        en: `${modifier.includes('slight') || type === 'fork' ? 'Keep right' : 'Bear right'}${ontoEn}`,
        de: `Rechts halten${ontoDe}`,
      };
    case 'right':
      return { en: `Turn right${ontoEn}`, de: `Rechts abbiegen${ontoDe}` };
    default:
      return {
        en: name ? `Continue on ${name}` : destLabel ? `Head to ${destLabel}` : 'Continue straight',
        de: name ? `Weiter auf ${name}` : destLabel ? `Weiter nach ${destLabel}` : 'Geradeaus weiter',
      };
  }
}

function inferBendFromRemainingCoords(remainingCoords) {
  if (!Array.isArray(remainingCoords) || remainingCoords.length < 3) {
    return { kind: 'straight', distToTurn: null };
  }
  const [lon0, lat0] = remainingCoords[0];
  const [lon1, lat1] = remainingCoords[1];
  const baseBearing = bearingDegrees(lat0, lon0, lat1, lon1);
  let accum = haversineMeters(lat0, lon0, lat1, lon1);

  for (let i = 1; i < remainingCoords.length - 1 && accum < 250; i += 1) {
    const [aLon, aLat] = remainingCoords[i];
    const [bLon, bLat] = remainingCoords[i + 1];
    const nextBearing = bearingDegrees(aLat, aLon, bLat, bLon);
    let delta = ((nextBearing - baseBearing + 540) % 360) - 180;
    if (Math.abs(delta) >= 28) {
      const kind =
        delta > 135 || delta < -135
          ? 'uturn'
          : delta >= 60
            ? 'right'
            : delta >= 28
              ? 'slight-right'
              : delta <= -60
                ? 'left'
                : 'slight-left';
      return { kind, distToTurn: Math.max(0, Math.round(accum)) };
    }
    accum += haversineMeters(aLat, aLon, bLat, bLon);
  }
  return { kind: 'straight', distToTurn: null };
}

/**
 * Computes the next turn-by-turn arrow kind, distance to turn (metres), and instruction copy
 * from OSRM `steps` (with polyline geometry bend fallback if `steps` are absent).
 */
export function nextLiveManeuver(trip, proj, totalRemainingMeters, destLabel = '') {
  const polyTotal = Array.isArray(trip?.lngLats) && trip.lngLats.length >= 2
    ? routeCoordsDistanceMeters(trip.lngLats)
    : Math.max(trip?.apiDistance || 0, totalRemainingMeters || 0);
  const effectiveTotal = Math.max(polyTotal, totalRemainingMeters || 0, 1);
  const rem = Math.max(0, typeof proj?.remainingMeters === 'number' ? proj.remainingMeters : (totalRemainingMeters || 0));
  const travelled = Math.max(0, effectiveTotal - rem);

  const steps = Array.isArray(trip?.steps) ? trip.steps : [];
  if (steps.length >= 2) {
    const stepSum = steps.reduce((acc, s) => acc + (typeof s?.distance === 'number' ? Math.max(0, s.distance) : 0), 0);
    const scale = stepSum > 1 ? effectiveTotal / stepSum : 1;

    let cumDist = 0;
    const stepPoints = steps.map((step, idx) => {
      const atMeters = cumDist * scale;
      cumDist += typeof step?.distance === 'number' ? Math.max(0, step.distance) : 0;
      return { step, idx, atMeters };
    });

    // Next upcoming maneuver point (`idx >= 1`) that has not yet been passed (> 8m behind)
    let nextItem = stepPoints.find((item) => item.idx >= 1 && item.atMeters - travelled >= -8);
    if (!nextItem) {
      nextItem = stepPoints[stepPoints.length - 1];
    }

    const rawDist = Math.max(0, nextItem.atMeters - travelled);
    const stepType = String(nextItem.step?.maneuver?.type || '').toLowerCase();
    let kind = mapOsrmArrowKind(nextItem.step?.maneuver?.type, nextItem.step?.maneuver?.modifier);

    // If the next maneuver is final arrival (> 20m away), guide driver straight along the current road name
    if (stepType === 'arrive' && rawDist > 20) {
      const prevStep = stepPoints[Math.max(0, nextItem.idx - 1)]?.step;
      const road = typeof prevStep?.name === 'string' && prevStep.name.trim() ? prevStep.name.trim() : '';
      return {
        kind: 'straight',
        distToTurn: rawDist,
        en: road ? `Continue on ${road}` : destLabel ? `Head to ${destLabel}` : 'Continue to destination',
        de: road ? `Weiter auf ${road}` : destLabel ? `Weiter nach ${destLabel}` : 'Weiter bis zum Ziel',
      };
    }

    const instr = formatOsrmInstruction(nextItem.step, kind, destLabel);
    return {
      kind,
      distToTurn: rawDist,
      en: instr.en,
      de: instr.de,
    };
  }

  // Fallback when route comes from straight fallback or has no `steps`
  const bend = inferBendFromRemainingCoords(proj?.remainingCoords);
  if (bend.kind !== 'straight' && bend.distToTurn !== null) {
    const instr = formatOsrmInstruction({ name: '' }, bend.kind, destLabel);
    return {
      kind: bend.kind,
      distToTurn: bend.distToTurn,
      en: instr.en,
      de: instr.de,
    };
  }
  return {
    kind: 'straight',
    distToTurn: rem,
    en: destLabel ? `Head to ${destLabel}` : 'Continue straight',
    de: destLabel ? `Weiter nach ${destLabel}` : 'Geradeaus weiter',
  };
}

