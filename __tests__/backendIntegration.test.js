import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import Root from '../src/phone/Root';
import { generateUuidV4, UUID_V4_REGEX } from '../src/lib/uuid';
import { decodePolyline, nextLiveManeuver, normalizeRouteResponse } from '../src/lib/polyline';
import {
  xyToLatLon,
  latLonToXy,
  haversineMeters,
  spaceKerbGeoJSONFeature,
  prepareRouteSampler,
  sampleRouteArrowsGeoJSON,
  projectPointOntoRoute,
  radiusCircleGeoJSON,
  spreadOverlappingPlaces,
} from '../src/lib/geoCoords';
import { ensureFreshInstallIntegrity, getSession, saveSessionPatch } from '../src/services/secureStorage';
import { authorizedPost, isRefreshJwt } from '../src/services/apiClient';
import {
  operateNearbyFromPlace,
  operateNearbySlots,
  operateReportSlot,
  operateRoute,
  operateSearchRoad,
  operateWalkToCar,
  sendParkingEvent,
  userGetCar,
  userSavePlace,
  userUpdateVehicleType,
  validateSavePlaceInput,
  validateUpdateSettingsInput,
} from '../src/services/parkitApi';
import { REROUTE_CONFIG, actions, computeSoftThreshold, listed, top, useStore } from '../src/world/store';
import { resolveAreaName } from '../src/services/reverseGeocode';
import { C } from '../src/theme/colors';

jest.useFakeTimers();

beforeEach(async () => {
  jest.clearAllTimers();
  AsyncStorage.__store.clear();
  Keychain.__vault.clear();
  global.fetch = jest.fn();
  await saveSessionPatch({
    installationId: null,
    guestSecret: null,
    accessToken: null,
    refreshToken: null,
    userId: null,
    accountType: null,
    vehicleType: null,
    setupComplete: false,
    reportedSlotIds: [],
  });
  await actions.deleteAccount('A');
});

test('generates valid 36-char RFC 4122 UUID v4', () => {
  const id = generateUuidV4();
  expect(id).toHaveLength(36);
  expect(UUID_V4_REGEX.test(id)).toBe(true);
});

test('decodes OSRM polyline and normalizes both normal & fallback ROUTE responses', () => {
  const normal = normalizeRouteResponse({
    osrmResponse: {
      code: 'Ok',
      routes: [{ distance: 12450.3, duration: 1080.5, geometry: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }],
    },
  });
  expect(normal.isFallback).toBe(false);
  expect(normal.distance).toBe(12450.3);
  expect(normal.coordinates.length).toBe(3);

  const fallback = normalizeRouteResponse({
    distance: 9954.12,
    duration: 895.87,
    message: 'OSRM service unavailable. Fallback routing applied.',
    osrmResponse: {
      type: 'LineString',
      coordinates: [[77.4126, 23.2599], [77.5, 23.3]],
    },
  });
  expect(fallback.isFallback).toBe(true);
  expect(fallback.coordinates).toEqual([[77.4126, 23.2599], [77.5, 23.3]]);
  expect(decodePolyline('')).toEqual([]);
});

test('round-trips local Ehrenfeld metres and WGS84 lat/lon accurately', () => {
  const ll = xyToLatLon({ x: 200, y: -150 });
  const xy = latLonToXy(ll.latitude, ll.longitude);
  expect(xy.x).toBeCloseTo(200, 3);
  expect(xy.y).toBeCloseTo(-150, 3);
  expect(haversineMeters(50.95, 6.9175, 50.95, 6.9175)).toBe(0);
});

test('wipes orphaned guest credentials in Keychain when app is reinstalled after deletion', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    guestSecret: 'secret-123',
    accountType: 'GUEST',
  });
  AsyncStorage.__store.clear();
  const wiped = await ensureFreshInstallIntegrity();
  expect(wiped).toBe(true);
  const creds = await Keychain.getGenericPassword({ service: 'com.parkitrn.session' });
  expect(creds).toBe(false);
});

test('single-flight token refresh handles concurrent 401s with only one REFRESH_TOKEN call and rotates tokens', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    guestSecret: 'g-sec',
    accessToken: 'expired-access',
    refreshToken: 'old-refresh',
    accountType: 'GUEST',
    userId: 'User-1',
  });

  let refreshCalls = 0;
  global.fetch.mockImplementation(async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.requestType === 'REFRESH_TOKEN') {
      refreshCalls += 1;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          accessToken: 'new-access',
          refreshToken: 'new-refresh',
          userId: 'User-1',
          accountType: 'GUEST',
        }),
      };
    }
    if (opts.headers.Authorization === 'Bearer expired-access') {
      return {
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ error: 'Invalid or expired token' }),
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ parkingSlotsList: [] }),
    };
  });

  const [r1, r2] = await Promise.all([
    authorizedPost('/operate', { requestType: 'NEARBY_PARKING_SLOTS', userLat: 50.95, userLon: 6.91, radius: 1000 }),
    authorizedPost('/operate', { requestType: 'NEARBY_PARKING_SLOTS', userLat: 50.95, userLon: 6.91, radius: 1000 }),
  ]);

  expect(refreshCalls).toBe(1);
  expect(r1.parkingSlotsList).toEqual([]);
  expect(r2.parkingSlotsList).toEqual([]);
  const s = await getSession();
  expect(s.accessToken).toBe('new-access');
  expect(s.refreshToken).toBe('new-refresh');
});

test('reopening app as guest opens map screen directly with Google sign-up button, and upgrading deletes guestSecret', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    guestSecret: 'raw-guest-secret',
    accessToken: 'guest-access',
    refreshToken: 'guest-refresh',
    userId: 'User-guest-1',
    accountType: 'GUEST',
    vehicleType: 'SEDAN',
    setupComplete: true,
  });

  global.fetch.mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ parkingSlotsList: [] }),
  });

  await act(async () => {
    await actions.bootstrap('A');
  });

  expect(top(useStore.getState().phones.A)).toBe('home');
  expect(useStore.getState().phones.A.accountType).toBe('GUEST');

  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const textBefore = JSON.stringify(tree.toJSON());
  expect(textBefore).toContain('Sign up with Google');
  expect(textBefore).toContain('For a better experience');

  await act(async () => {
    await actions.handleAuthDeepLink(
      'A',
      'parkit://login-success?accessToken=reg-acc&refreshToken=reg-ref&userId=User-guest-1&accountType=REGISTERED',
    );
  });

  const session = await getSession();
  expect(session.accountType).toBe('REGISTERED');
  expect(session.guestSecret).toBeNull();
  expect(session.vehicleType).toBe('SEDAN');

  const textAfter = JSON.stringify(tree.toJSON());
  expect(textAfter).not.toContain('For a better experience');
  await act(async () => { tree.unmount(); });
});

test('signing into a different account clears the previous driver’s parking vehicle', async () => {
  await saveSessionPatch({ userId: 'first', accountType: 'GUEST', vehicleType: 'SUV' });
  actions.patch('A', {
    userId: 'first', carChosen: true, car: 'suv', userVehicleType: 'SUV',
    parked: { vehicleType: 'SUV' }, nav: ['signin'],
  });
  global.fetch.mockResolvedValue({ ok: true, status: 200, text: async () => '{}' });
  await actions.handleAuthDeepLink(
    'A',
    'parkit://login-success?accessToken=reg-acc&refreshToken=reg-ref&userId=second&accountType=REGISTERED',
  );
  expect((await getSession()).vehicleType).toBeNull();
  expect(useStore.getState().phones.A).toMatchObject({
    userId: 'second', carChosen: false, userVehicleType: null, parked: null,
  });
  expect(top(useStore.getState().phones.A)).toBe('cartype');
});

test('handles 202 plain-text parking event and 403 Guest Access Restricted + GOOGLE_ACCOUNT_ALREADY_LINKED conflict', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    guestSecret: 'raw-sec',
    accessToken: 'guest-tok',
    refreshToken: 'guest-ref',
    userId: 'User-g',
    accountType: 'GUEST',
    vehicleType: 'MICRO',
  });

  global.fetch.mockResolvedValueOnce({
    ok: false,
    status: 403,
    text: async () => JSON.stringify({
      status: 403,
      error: 'Guest Access Restricted',
      message: 'Parking events require a registered account.',
    }),
  });

  await act(async () => {
    await actions.parkHere('A');
  });
  expect(useStore.getState().phones.A.upgradeModal?.reason).toBe('restricted');
  expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toMatchObject({
    eventType: 'PARK', vehicleType: 'MICRO',
  });

  await act(async () => {
    await actions.handleAuthDeepLink('A', 'parkit://login-failure?error=GOOGLE_ACCOUNT_ALREADY_LINKED');
  });
  expect(useStore.getState().phones.A.upgradeModal?.reason).toBe('conflict');

  await saveSessionPatch({ accountType: 'REGISTERED', guestSecret: null, accessToken: 'reg-tok' });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 202,
    text: async () => 'Parking event accepted for processing',
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ parkingSlotsList: [] }),
  });

  await act(async () => {
    await actions.parkHere('A');
  });
  expect(useStore.getState().phones.A.parked).toBeTruthy();
  expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toMatchObject({
    eventType: 'PARK', vehicleType: 'MICRO',
  });
});

test('fetches Bhopal backend slots and computes live OSRM navigation route', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-bhopal',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  // Default fallback region is Bhopal before GPS fix
  const defPos = useStore.getState().phones.A.pos;
  expect(defPos.latitude).toBeCloseTo(23.2599, 4);
  expect(defPos.longitude).toBeCloseTo(77.4126, 4);

  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      parkingSlotsList: [
        {
          id: 'slot-bhopal-1',
          userId: 'User-other',
          latitude: 23.2332,
          longitude: 77.4343,
          status: 'FREE',
          usageCount: 2,
        },
      ],
    }),
  });

  await act(async () => {
    await actions.fetchNearbySlots('A', { latitude: 23.2599, longitude: 77.4126 });
  });

  const spaces = useStore.getState().world.spaces;
  expect(spaces).toHaveLength(1);
  expect(spaces[0].id).toBe('slot-bhopal-1');
  expect(spaces[0].quarter).toBe('Bhopal');
  const kerbFeature = spaceKerbGeoJSONFeature(spaces[0]);
  expect(kerbFeature.geometry.type).toBe('LineString');
  expect(kerbFeature.geometry.coordinates).toHaveLength(2);

  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      osrmResponse: {
        code: 'Ok',
        routes: [{
          distance: 3850,
          duration: 420,
          geometry: {
            type: 'LineString',
            coordinates: [[77.4126, 23.2599], [77.425, 23.245], [77.4343, 23.2332]],
          },
        }],
      },
    }),
  });

  await act(async () => {
    actions.patch('A', { gps: { latitude: 23.2599, longitude: 77.4126 } });
    actions.takeMeThere('A', 'slot-bhopal-1');
    await Promise.resolve();
    await Promise.resolve();
  });

  const route = useStore.getState().phones.A.route;
  expect(route.isLiveRoute).toBe(true);
  expect(route.apiDistance).toBe(3850);
  expect(route.lngLats).toEqual([[77.4126, 23.2599], [77.425, 23.245], [77.4343, 23.2332]]);
  expect(top(useStore.getState().phones.A)).toBe('ontheway');
});

test('never sends REFRESH JWT in Authorization header and clears guestSecret on Invalid Guest Credentials', async () => {
  const b64 = (obj) => {
    const json = JSON.stringify(obj);
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let out = '';
    for (let i = 0; i < json.length; i += 3) {
      const a = json.charCodeAt(i);
      const b = i + 1 < json.length ? json.charCodeAt(i + 1) : 0;
      const c = i + 2 < json.length ? json.charCodeAt(i + 2) : 0;
      const n = a * 65536 + b * 256 + c;
      out += chars[Math.floor(n / 262144) % 64]
        + chars[Math.floor(n / 4096) % 64]
        + (i + 1 < json.length ? chars[Math.floor(n / 64) % 64] : '=')
        + (i + 2 < json.length ? chars[n % 64] : '=');
    }
    return out.replace(/\+/g, '-').replace(/\//g, '_').replace(/[=]+$/, '');
  };
  const fakeRefreshJwt = `${b64({ alg: 'HS256' })}.${b64({ type: 'REFRESH', sub: 'User-1' })}.sig`;
  expect(isRefreshJwt(fakeRefreshJwt)).toBe(true);

  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    guestSecret: 'bad-guest-secret',
    accessToken: fakeRefreshJwt,
    refreshToken: null,
    accountType: 'GUEST',
    userId: 'User-1',
  });

  global.fetch.mockResolvedValueOnce({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({
      status: 401,
      error: 'Invalid Guest Credentials',
      message: 'Guest credentials invalid or already upgraded.',
    }),
  });

  await expect(
    authorizedPost('/operate', { requestType: 'NEARBY_PARKING_SLOTS', userLat: 23.25, userLon: 77.41 }),
  ).rejects.toThrow();

  // Must NOT send the REFRESH JWT directly to /operate
  expect(global.fetch).toHaveBeenCalledTimes(1);
  const firstCallBody = JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(firstCallBody.requestType).toBe('GUEST_LOGIN');

  const session = await getSession();
  expect(session.guestSecret).toBeNull();
  expect(session.accessToken).toBeNull();
});

test('enforces client-side validations for SAVE_PLACE, vehicleType, coordinates, and report/event inputs', async () => {
  await expect(userUpdateVehicleType('TRUCK')).rejects.toMatchObject({ error: 'Invalid Request Type' });
  await expect(operateNearbySlots(95, 77.4)).rejects.toMatchObject({ error: 'Invalid Coordinates' });
  await expect(operateRoute(23.2, 77.4, 23.3, 185)).rejects.toMatchObject({ error: 'Invalid Coordinates' });
  await expect(operateReportSlot('', 'reason')).rejects.toMatchObject({ error: 'Invalid Request Type' });
  await expect(sendParkingEvent(23.2, 77.4, 'INVALID')).rejects.toMatchObject({ error: 'Invalid Request Type' });

  const existing = [
    { id: 'PLACE-1', label: 'HOME', name: null, latitude: 23.2599, longitude: 77.4126 },
    { id: 'PLACE-2', label: 'OTHER', name: 'Gym', latitude: 23.2615, longitude: 77.4142 },
  ];
  expect(() => validateSavePlaceInput({ label: 'HOME', latitude: 23.27, longitude: 77.42 }, existing)).toThrow();
  expect(() => validateSavePlaceInput({ label: 'OTHER', name: '  gym ', latitude: 23.27, longitude: 77.42 }, existing)).toThrow();
  expect(() => validateSavePlaceInput({ label: 'OTHER', name: 'A'.repeat(31), latitude: 23.27, longitude: 77.42 }, existing)).toThrow();
  expect(() => validateSavePlaceInput({ label: 'OFFICE', latitude: 23.2599, longitude: 77.4126 }, existing)).toThrow();
  expect(validateSavePlaceInput({ label: 'OFFICE', name: 'Ignored', latitude: 23.27, longitude: 77.42 }, existing)).toEqual({
    label: 'OFFICE',
    latitude: 23.27,
    longitude: 77.42,
  });

  const twenty = Array.from({ length: 20 }, (_, i) => ({
    id: `P-${i}`,
    label: 'OTHER',
    name: `Place ${i}`,
    latitude: 23.1 + i * 0.01,
    longitude: 77.1 + i * 0.01,
  }));
  await expect(
    userSavePlace({ label: 'OTHER', name: 'Place 21', latitude: 23.5, longitude: 77.5 }, twenty),
  ).rejects.toThrow();
});

test('manages SAVE_PLACE, LIST_PLACES, REMOVE_PLACE, and preserves backend slot ordering', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-reg',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  // Preserve backend array order (vehicleType-matching slot first even if farther)
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Nearby parking found',
      parkingSlotsList: [
        { id: 'slot-sedan-far', userId: 'u1', latitude: 23.29, longitude: 77.45, status: 'FREE', usageCount: 1, vehicleType: 'SEDAN', lastFreeAt: null },
        { id: 'slot-micro-near', userId: 'u2', latitude: 23.26, longitude: 77.413, status: 'FREE', usageCount: 2, vehicleType: null, lastFreeAt: null },
      ],
    }),
  });
  await act(async () => {
    await actions.fetchNearbySlots('A', { latitude: 23.2599, longitude: 77.4126 });
  });
  const ordered = listed(useStore.getState().world.spaces, Date.now(), 'sedan', { latitude: 23.2599, longitude: 77.4126 }, 400);
  expect(ordered.map((x) => x.id)).toEqual(['slot-sedan-far', 'slot-micro-near']);

  // Save + list + remove place (404 re-sync)
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ message: 'Place saved successfully' }),
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Saved places retrieved successfully',
      places: [{ id: 'PLACE-1', label: 'HOME', name: null, latitude: 23.2599, longitude: 77.4126, createdAt: '2026-12-08T12:00:00' }],
    }),
  });
  await act(async () => {
    const ok = await actions.saveSavedPlace('A', { label: 'HOME', latitude: 23.2599, longitude: 77.4126 });
    expect(ok).toBe(true);
  });
  expect(useStore.getState().phones.A.savedPlaces).toHaveLength(1);

  global.fetch.mockResolvedValueOnce({
    ok: false,
    status: 404,
    text: async () => JSON.stringify({ status: 404, error: 'Saved Place Not Found', message: 'Not found' }),
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ message: 'Saved places retrieved successfully', places: [] }),
  });
  await act(async () => {
    await actions.removeSavedPlace('A', 'PLACE-1');
  });
  expect(useStore.getState().phones.A.savedPlaces).toEqual([]);
});

test('samples flowing arrow markers along route polyline with forward bearing and phase motion', () => {
  const sampler = prepareRouteSampler([
    [77.4126, 23.2599],
    [77.4126, 23.2649], // ~556m due North
    [77.4176, 23.2649], // ~511m due East
  ]);
  expect(sampler).not.toBeNull();

  const frame0 = sampleRouteArrowsGeoJSON(sampler, 0, 100);
  const frameHalf = sampleRouteArrowsGeoJSON(sampler, 0.5, 100);
  expect(frame0.features.length).toBeGreaterThan(5);
  expect(frame0.features[0].properties.bearing).toBeCloseTo(0, 0);
  const lastIdx = frameHalf.features.length - 1;
  expect(frameHalf.features[lastIdx].properties.bearing).toBeCloseTo(90, 0);
  expect(frameHalf.features[0].geometry.coordinates[1]).toBeGreaterThan(
    frame0.features[0].geometry.coordinates[1],
  );
});

test('projects live GPS onto route (trimming behind pointer) and triggers backend rerouting when off-route', async () => {
  const poly = [
    [77.4126, 23.2599],
    [77.4126, 23.2649],
    [77.4176, 23.2649],
  ];
  const onRoute = projectPointOntoRoute({ latitude: 23.2624, longitude: 77.41265 }, poly);
  expect(onRoute).not.toBeNull();
  expect(onRoute.crossTrackMeters).toBeLessThan(10);
  expect(onRoute.remainingCoords[0][1]).toBeCloseTo(23.2624, 4);
  expect(onRoute.remainingCoords).toHaveLength(3);

  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-nav',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  useStore.setState((s) => ({
    world: {
      ...s.world,
      spaces: [
        {
          id: 'slot-reroute',
          latitude: 23.2649,
          longitude: 77.4176,
          pos: { latitude: 23.2649, longitude: 77.4176, street: 'live' },
          street: 'live',
          status: 'free',
          isBackend: true,
        },
      ],
    },
  }));

  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      osrmResponse: {
        code: 'Ok',
        routes: [{
          distance: 1060,
          duration: 120,
          geometry: { type: 'LineString', coordinates: poly },
        }],
      },
    }),
  });

  await act(async () => {
    actions.patch('A', { gps: { latitude: 23.2599, longitude: 77.4126 } });
    actions.takeMeThere('A', 'slot-reroute');
    for (let i = 0; i < 16; i += 1) {
      await Promise.resolve();
    }
  });

  // Advance past 3s initial settle; ~15m drift stays below softThreshold (20m) and does NOT reroute
  jest.advanceTimersByTime(3100);
  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.2615, longitude: 77.41274, accuracy: 10, speed: 6, heading: 0 });
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve();
    }
  });
  expect(useStore.getState().phones.A.route.rerouteCount).toBe(0);

  // Layer A: 1st off-route fix (~25.6m East > 20m softThreshold) sets pendingDeviation; 2nd consecutive fix confirms reroute #1
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      code: 'Ok',
      routes: [{
        distance: 890,
        duration: 95,
        geometry: {
          type: 'LineString',
          coordinates: [
            [77.4129, 23.262],
            [77.4176, 23.2649],
          ],
        },
      }],
    }),
  });

  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.262, longitude: 77.41285, accuracy: 10, speed: 7, heading: 45 });
  });
  expect(useStore.getState().phones.A.route.rerouteCount).toBe(0);
  expect(useStore.getState().phones.A.route.pendingDeviation?.count).toBe(1);

  jest.advanceTimersByTime(900);
  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.2621, longitude: 77.4129, accuracy: 10, speed: 7, heading: 45 });
    for (let i = 0; i < 16; i += 1) {
      await Promise.resolve();
    }
  });

  let route = useStore.getState().phones.A.route;
  expect(route.rerouting).toBe(false);
  expect(route.rerouteCount).toBe(1);
  expect(route.rerouteCooldownMs).toBe(2500);
  expect(route.apiDistance).toBe(890);
  expect(route.lngLats).toEqual([
    [77.4129, 23.262],
    [77.4176, 23.2649],
  ]);

  // Moving >50m off-route (Layer B hard deviation, accuracy <= 25m) after 1600ms (Layer B cap 1500ms) triggers reroute #2
  jest.advanceTimersByTime(1600);
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      code: 'Ok',
      routes: [{
        distance: 760,
        duration: 80,
        geometry: {
          type: 'LineString',
          coordinates: [
            [77.414, 23.262],
            [77.4176, 23.2649],
          ],
        },
      }],
    }),
  });

  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.262, longitude: 77.414, accuracy: 15, speed: 8, heading: 45 });
    for (let i = 0; i < 16; i += 1) {
      await Promise.resolve();
    }
  });
  route = useStore.getState().phones.A.route;
  expect(route.rerouteCount).toBe(2);
  expect(route.rerouteCooldownMs).toBe(3125);
  expect(route.apiDistance).toBe(760);
  expect(route.lngLats).toEqual([
    [77.414, 23.262],
    [77.4176, 23.2649],
  ]);

  // Arrival button MUST remain hidden until within 30m of destination
  let navTree;
  await act(async () => {
    navTree = ReactTestRenderer.create(<Root />);
  });
  expect(JSON.stringify(navTree.toJSON())).not.toContain('I have arrived');

  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.26485, longitude: 77.41755, heading: 45 });
  });
  expect(JSON.stringify(navTree.toJSON())).toContain('I have arrived');
  await act(async () => { navTree.unmount(); });
});

test('submits REPORT_SLOT directly to backend from SpaceDetail action and refreshes slots', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-reporter',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  useStore.setState((s) => ({
    world: {
      ...s.world,
      spaces: [
        {
          id: 'slot-bad-1',
          userId: 'User-other',
          latitude: 23.26,
          longitude: 77.413,
          pos: { latitude: 23.26, longitude: 77.413, street: 'live' },
          street: 'live',
          status: 'free',
          isBackend: true,
        },
      ],
    },
  }));

  // Rejects < 5 char reason
  await act(async () => {
    const ok = await actions.reportSlot('A', 'slot-bad-1', 'bad');
    expect(ok).toBe(false);
  });

  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ message: 'Slot flagged', slotStatus: 'FLAGGED' }),
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ parkingSlotsList: [] }),
  });

  await act(async () => {
    const ok = await actions.reportSlot('A', 'slot-bad-1', 'Spot is blocked or permanently closed');
    expect(ok).toBe(true);
  });

  const reportCallBody = JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(reportCallBody).toEqual({
    requestType: 'REPORT_SLOT',
    slotId: 'slot-bad-1',
    reason: 'Spot is blocked or permanently closed',
  });
  expect(useStore.getState().phones.A.reported).toContain('slot-bad-1');
  expect(useStore.getState().phones.A.toast?.msg).toBe('Your report has been submitted.');
});

test('completePermissions acquires live GPS before navigating to home map without crashing', async () => {
  await saveSessionPatch({
    installationId: generateUuidV4(),
    guestSecret: 'raw-sec-perm',
    accessToken: 'guest-acc-perm',
    refreshToken: 'guest-ref-perm',
    userId: 'User-perm-1',
    accountType: 'GUEST',
  });
  global.fetch.mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ parkingSlotsList: [] }),
  });

  await act(async () => {
    await actions.completePermissions('A', { loc: 'on', notif: 'on', motion: 'on' }, false);
  });

  const ph = useStore.getState().phones.A;
  expect(top(ph)).toBe('home');
  expect(ph.gps).toMatchObject({ latitude: 50.95, longitude: 6.9175 });

  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const markers = tree.root.findAll((node) => node.props?.id === 'you-marker');
  expect(markers.length).toBeGreaterThan(0);
  expect(markers[0].props.lngLat).toEqual([6.9175, 50.95]);
  await act(async () => { tree.unmount(); });
});

test('syncs GET_SETTINGS / UPDATE_SETTINGS, validates fields, and updates saved-place radius live', async () => {
  expect(() => validateUpdateSettingsInput({})).toThrow();
  expect(() => validateUpdateSettingsInput({ alertMe: null })).toThrow();
  expect(() => validateUpdateSettingsInput({ alertsPerWait: 5 })).toThrow();
  expect(() => validateUpdateSettingsInput({ distance: 500 })).toThrow();
  expect(() => validateUpdateSettingsInput({ language: 'FRENCH' })).toThrow();
  await expect(operateNearbyFromPlace('')).rejects.toMatchObject({ error: 'Invalid Request Type' });

  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-pref-1',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  // 1) Fetch initial backend preferences (including DEUTSCH -> switches i18n immediately)
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Settings retrieved successfully',
      settings: { alertMe: false, wakeScreen: false, alertsPerWait: 2, distance: 200, language: 'DEUTSCH' },
    }),
  });
  await act(async () => {
    await actions.fetchSettings('A');
  });
  expect(useStore.getState().lang).toBe('de');
  expect(useStore.getState().phones.A.settings).toEqual({ alertMe: false, wake: false, alerts: 2, dist: 200 });

  // 2) Switch language to ENGLISH via partial UPDATE_SETTINGS
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Settings updated successfully',
      settings: { alertMe: false, wakeScreen: false, alertsPerWait: 2, distance: 200, language: 'ENGLISH' },
    }),
  });
  await act(async () => {
    await actions.setLanguage('A', 'en');
  });
  expect(useStore.getState().lang).toBe('en');
  expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({
    userRequestType: 'UPDATE_SETTINGS',
    language: 'ENGLISH',
  });

  // 3) Changing dist while a saved place is selected updates settings AND re-queries NEARBY_FROM_PLACE
  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        auth: 'google',
        accountType: 'REGISTERED',
        savedPlaces: [{ id: 'PLACE-H', label: 'HOME', name: null, latitude: 23.2599, longitude: 77.4126 }],
        selectedSavedPlaceId: 'PLACE-H',
      },
    },
  }));
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Settings updated successfully',
      settings: { alertMe: false, wakeScreen: false, alertsPerWait: 2, distance: 800, language: 'ENGLISH' },
    }),
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Nearby parking found',
      parkingSlotsList: [{ id: 'SLOT-800', userId: 'u2', latitude: 23.262, longitude: 77.415, status: 'FREE', usageCount: 1, vehicleType: null }],
      userVehicleType: null,
    }),
  });
  await act(async () => {
    await actions.setSetting('A', 'dist', 800);
  });
  expect(useStore.getState().phones.A.settings.dist).toBe(800);
  expect(useStore.getState().phones.A.nearbyPlaceResult).toMatchObject({ placeId: 'PLACE-H', distance: 800, count: 1 });
  expect(useStore.getState().world.spaces.map((x) => x.id)).toEqual(['SLOT-800']);
});

test('handles NEARBY_FROM_PLACE, radius polygon, overlapping markers, rapid taps, empty state, and deleting active place', async () => {
  const circle = radiusCircleGeoJSON(77.4126, 23.2599, 400);
  expect(circle.features).toHaveLength(1);
  expect(circle.features[0].geometry.type).toBe('Polygon');
  expect(circle.features[0].geometry.coordinates[0]).toHaveLength(65);

  const spread = spreadOverlappingPlaces([
    { id: 'P1', label: 'HOME', name: null, latitude: 23.2599, longitude: 77.4126 },
    { id: 'P2', label: 'OTHER', name: 'Gym', latitude: 23.25992, longitude: 77.41262 },
  ]);
  expect(spread).toHaveLength(2);
  expect(spread[0].displayLngLat).not.toEqual(spread[1].displayLngLat);

  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-sp-1',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        auth: 'google',
        accountType: 'REGISTERED',
        nav: ['home'],
        savedPlaces: [
          { id: 'PLACE-HOME', label: 'HOME', name: null, latitude: 23.259933, longitude: 77.412615 },
          { id: 'PLACE-OFF', label: 'OFFICE', name: null, latitude: 23.27, longitude: 77.43 },
        ],
      },
    },
  }));

  // Rapid marker tap race: PLACE-HOME slow response must NOT overwrite PLACE-OFF
  let resolveHome;
  global.fetch.mockImplementationOnce(() => new Promise((resolve) => {
    resolveHome = () => resolve({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        message: 'Nearby parking found',
        parkingSlotsList: [{ id: 'SLOT-STALE-HOME', userId: 'u1', latitude: 23.26, longitude: 77.41, status: 'FREE', usageCount: 1, vehicleType: 'SEDAN' }],
        userVehicleType: 'SEDAN',
      }),
    });
  }));
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'No free parking near this place',
      parkingSlotsList: [],
      userVehicleType: null,
    }),
  });

  const p1 = actions.selectSavedPlace('A', 'PLACE-HOME');
  const p2 = actions.selectSavedPlace('A', 'PLACE-OFF');
  await act(async () => {
    await p2;
    resolveHome?.();
    await p1;
  });

  expect(useStore.getState().phones.A.selectedSavedPlaceId).toBe('PLACE-OFF');
  expect(useStore.getState().world.spaces).toEqual([]);
  expect(useStore.getState().phones.A.userVehicleType).toBeNull();

  // Render Home map in empty saved-place state -> shows radius banner + Clear CTA without crashing on userVehicleType: null
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const homeJson = JSON.stringify(tree.toJSON());
  expect(homeJson).toContain('No free parking within 400m');
  expect(homeJson).toContain('Back to my location');
  await act(async () => { tree.unmount(); });

  // Deleting currently selected PLACE-OFF clears selection & restores live GPS NEARBY_PARKING_SLOTS
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ message: 'Place removed successfully' }),
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Nearby parking found',
      parkingSlotsList: [{ id: 'SLOT-GPS-LIVE', userId: 'u3', latitude: 23.2599, longitude: 77.4126, status: 'FREE', usageCount: 1, vehicleType: 'SEDAN' }],
      userVehicleType: 'SEDAN',
    }),
  });
  await act(async () => {
    await actions.removeSavedPlace('A', 'PLACE-OFF');
  });
  expect(useStore.getState().phones.A.selectedSavedPlaceId).toBeNull();
  expect(useStore.getState().phones.A.origin).toBe('here');
  expect(useStore.getState().world.spaces.map((x) => x.id)).toEqual(['SLOT-GPS-LIVE']);
});

test('backend FREE slots with old lastFreeAt or usageCount stay blue and never show Reported unless flagged', async () => {
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-pin-1',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  const twoHoursAgoIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Nearby parking found',
      parkingSlotsList: [
        {
          id: 'SLOT-UNREPORTED-OLD',
          userId: 'User-other',
          latitude: 23.2599,
          longitude: 77.4126,
          status: 'FREE',
          usageCount: 1,
          lastFreeAt: twoHoursAgoIso,
          vehicleType: null,
        },
      ],
      userVehicleType: 'SEDAN',
    }),
  });

  await act(async () => {
    await actions.fetchNearbySlots('A', { latitude: 23.2599, longitude: 77.4126 });
  });

  const spBefore = useStore.getState().world.spaces.find((x) => x.id === 'SLOT-UNREPORTED-OLD');
  expect(spBefore.isReported).toBe(false);
  expect(spBefore.landmark[0]).toBe('Used 1 time');
  expect(spBefore.landmark[0]).not.toContain('Reported');

  useStore.setState((s) => ({
    phones: { ...s.phones, A: { ...s.phones.A, nav: ['home'] } },
  }));
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const pinBefore = tree.root.findAll((node) => node.props?.id === 'pin-SLOT-UNREPORTED-OLD')[0];
  expect(pinBefore.props.children.props.reported).toBe(false);
  expect(JSON.stringify(tree.toJSON())).toContain(`"backgroundColor":"${C.blue}"`);
  expect(JSON.stringify(tree.toJSON())).not.toContain(`"backgroundColor":"${C.greyLt}"`);

  // After actually reporting the slot, the P pin turns gray
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ message: 'Slot flagged', slotStatus: 'FLAGGED' }),
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Nearby parking found',
      parkingSlotsList: [
        {
          id: 'SLOT-UNREPORTED-OLD',
          userId: 'User-other',
          latitude: 23.2599,
          longitude: 77.4126,
          status: 'FLAGGED',
          usageCount: 1,
          lastFreeAt: twoHoursAgoIso,
          vehicleType: null,
        },
      ],
    }),
  });
  await act(async () => {
    await actions.reportSlot('A', 'SLOT-UNREPORTED-OLD', 'Blocked by construction');
  });

  const pinAfter = tree.root.findAll((node) => node.props?.id === 'pin-SLOT-UNREPORTED-OLD')[0];
  expect(pinAfter.props.children.props.reported).toBe(true);
  expect(JSON.stringify(tree.toJSON())).toContain(`"backgroundColor":"${C.greyLt}"`);
  await act(async () => { tree.unmount(); });
});

test('extracts OSRM turn-by-turn directions, distances to next turn, and renders matching turn arrows in OnTheWay', async () => {
  const poly = [
    [77.4126, 23.2599],
    [77.4126, 23.2617], // ~200m North
    [77.4156, 23.2617], // ~307m East
    [77.4156, 23.2630], // ~144m North
  ];
  const steps = [
    { distance: 200, duration: 20, name: 'Link Road', maneuver: { type: 'depart', modifier: 'straight', location: [77.4126, 23.2599] } },
    { distance: 307, duration: 30, name: 'Neem Road', maneuver: { type: 'turn', modifier: 'right', location: [77.4126, 23.2617] } },
    { distance: 144, duration: 15, name: 'Station Road', maneuver: { type: 'turn', modifier: 'left', location: [77.4156, 23.2617] } },
    { distance: 0, duration: 0, name: 'Station Road', maneuver: { type: 'arrive', location: [77.4156, 23.2630] } },
  ];

  // Start of route -> next turn is Right onto Neem Road in ~200m
  const projStart = projectPointOntoRoute({ latitude: 23.2599, longitude: 77.4126 }, poly);
  const man1 = nextLiveManeuver({ lngLats: poly, apiDistance: 651, steps }, projStart, projStart.remainingMeters, 'Spot #1');
  expect(man1.kind).toBe('right');
  expect(man1.distToTurn).toBeGreaterThan(180);
  expect(man1.en).toBe('Turn right onto Neem Road');

  // After turning right onto Neem Road -> next turn is Left onto Station Road
  const projMid = projectPointOntoRoute({ latitude: 23.2617, longitude: 77.4136 }, poly);
  const man2 = nextLiveManeuver({ lngLats: poly, apiDistance: 651, steps }, projMid, projMid.remainingMeters, 'Spot #1');
  expect(man2.kind).toBe('left');
  expect(man2.en).toBe('Turn left onto Station Road');

  // Without explicit steps, bend inference still detects right turn ahead on polyline
  const bendMan = nextLiveManeuver({ lngLats: poly, apiDistance: 651, steps: [] }, projStart, projStart.remainingMeters, 'Spot #1');
  expect(bendMan.kind).toBe('right');

  // Render OnTheWay live screen with OSRM steps -> displays real instruction & turn distance
  useStore.setState((s) => ({
    world: {
      ...s.world,
      spaces: [
        {
          id: 'slot-turn-1',
          latitude: 23.2630,
          longitude: 77.4156,
          pos: { latitude: 23.2630, longitude: 77.4156, street: 'live' },
          street: 'live',
          status: 'free',
          isBackend: true,
        },
      ],
    },
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        nav: ['home', 'ontheway'],
        gps: { latitude: 23.2599, longitude: 77.4126, heading: 0 },
        route: {
          spaceId: 'slot-turn-1',
          from: { latitude: 23.2599, longitude: 77.4126 },
          to: { latitude: 23.2630, longitude: 77.4156 },
          startedAt: Date.now(),
          arrivedAt: null,
          isLiveRoute: true,
          loadingRoute: false,
          rerouting: false,
          lngLats: poly,
          apiDistance: 651,
          apiDuration: 65,
          steps,
        },
      },
    },
  }));

  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('Turn right onto Neem Road');
  expect(json).toContain('200');
  await act(async () => { tree.unmount(); });
});

test('enables 360-degree map rotation/pitch, detects wrong-way rerouting, and opens Google popup for guest features', async () => {
  // 1) Map supports 360 touchRotate, touchPitch, and compass on Home and Navigation
  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        auth: 'guest',
        accountType: 'GUEST',
        nav: ['home'],
        gps: { latitude: 23.2599, longitude: 77.4126, heading: 90 },
      },
    },
  }));
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const mapEl = tree.root.findAll((node) => node.props?.mapStyle && typeof node.props.touchRotate === 'boolean')[0];
  expect(mapEl.props.touchRotate).toBe(true);
  expect(mapEl.props.touchPitch).toBe(true);
  expect(mapEl.props.compass).toBe(true);

  const hasChildText = (node, text) =>
    node.findAll((c) => Array.isArray(c.children) && c.children.includes(text)).length > 0;

  // 2) Guest clicking Home / Office / Add new opens Google Sign-in popup immediately
  const homeBtn = tree.root.findAll(
    (node) => node.props?.accessibilityRole === 'button' && hasChildText(node, 'Home'),
  )[0];
  await act(async () => {
    homeBtn.props.onPress();
  });
  expect(useStore.getState().phones.A.upgradeModal?.reason).toBe('restricted');
  expect(JSON.stringify(tree.toJSON())).toContain('Sign in with Google');

  // Guest tapping Report spot in SpaceDetail opens Google popup immediately without typing a reason
  await act(async () => {
    actions.patch('A', { upgradeModal: null });
    useStore.setState((s) => ({
      world: {
        ...s.world,
        spaces: [{
          id: 'slot-guest-test',
          userId: 'User-other',
          latitude: 23.26,
          longitude: 77.413,
          pos: { latitude: 23.26, longitude: 77.413, street: 'live' },
          street: 'live',
          status: 'free',
          landmark: ['Free parking spot', 'Freier Parkplatz'],
          isBackend: true,
        }],
      },
    }));
    actions.sheet('A', { kind: 'detail', id: 'slot-guest-test' });
  });
  const reportBtn = tree.root.findAll(
    (node) => node.props?.accessibilityRole === 'button' && hasChildText(node, 'Report spot'),
  )[0];
  await act(async () => {
    reportBtn.props.onPress();
  });
  expect(useStore.getState().phones.A.upgradeModal?.reason).toBe('restricted');
  expect(useStore.getState().phones.A.sheet).toBeNull();
  await act(async () => { tree.unmount(); });

  // 3) Wrong-way driving along the same road (>15m backtrack) triggers immediate ROUTE reroute
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-ww',
    accountType: 'REGISTERED',
    setupComplete: true,
  });
  const northRoad = [[77.4126, 23.2599], [77.4126, 23.2649]];
  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        nav: ['home', 'ontheway'],
        gps: { latitude: 23.262, longitude: 77.4126, accuracy: 10, speed: 5 },
        route: {
          spaceId: 'slot-guest-test',
          from: { latitude: 23.2599, longitude: 77.4126 },
          to: { latitude: 23.2649, longitude: 77.4126 },
          startedAt: Date.now(),
          startedRealAt: Date.now() - 4000,
          arrivedAt: null,
          isLiveRoute: true,
          loadingRoute: false,
          rerouting: false,
          rerouteCount: 0,
          rerouteCooldownMs: REROUTE_CONFIG.INITIAL_COOLDOWN_MS,
          lastRerouteAt: 0,
          lngLats: northRoad,
          minRemainingMeters: 320,
        },
      },
    },
  }));
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      code: 'Ok',
      routes: [{ distance: 400, duration: 40, geometry: { type: 'LineString', coordinates: northRoad } }],
    }),
  });
  // Drive South (>40m further away along same line -> crossTrack ~0m, rem > 320 + 40 -> instant wrong-way reroute)
  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.2615, longitude: 77.4126, accuracy: 10, speed: 6, heading: 180 });
    for (let i = 0; i < 16; i += 1) {
      await Promise.resolve();
    }
  });
  expect(useStore.getState().phones.A.route.rerouteCount).toBe(1);
});

test('production reroute guards: accuracy filter, stationary guard, 5s signal loss, Layer B during settle, and session cap Recalculate', async () => {
  expect(computeSoftThreshold(10)).toBe(20);
  expect(computeSoftThreshold(20)).toBe(30);
  expect(computeSoftThreshold(30)).toBe(35);

  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-prod-nav',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  const road = [[77.4126, 23.2599], [77.4126, 23.2649]];
  useStore.setState((s) => ({
    world: {
      ...s.world,
      spaces: [{
        id: 'slot-prod-1',
        latitude: 23.2649,
        longitude: 77.4126,
        pos: { latitude: 23.2649, longitude: 77.4126, street: 'live' },
        street: 'live',
        status: 'free',
        isBackend: true,
      }],
    },
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        nav: ['home', 'ontheway'],
        gps: { latitude: 23.261, longitude: 77.4126, accuracy: 10, speed: 5 },
        route: {
          spaceId: 'slot-prod-1',
          from: { latitude: 23.2599, longitude: 77.4126 },
          to: { latitude: 23.2649, longitude: 77.4126 },
          startedAt: Date.now(),
          startedRealAt: Date.now(),
          arrivedAt: null,
          isLiveRoute: true,
          loadingRoute: false,
          rerouting: false,
          rerouteCount: 0,
          rerouteCooldownMs: REROUTE_CONFIG.INITIAL_COOLDOWN_MS,
          lastRerouteAt: 0,
          lngLats: road,
          minRemainingMeters: 430,
        },
      },
    },
  }));

  // 1) Within first 3s settle: accuracy > 40m ignored, stationary < 1 m/s ignored
  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.261, longitude: 77.4133, accuracy: 55, speed: 6 });
    actions.onGpsFix('A', { latitude: 23.261, longitude: 77.4130, accuracy: 12, speed: 0.4 });
  });
  expect(useStore.getState().phones.A.route.rerouteCount).toBe(0);

  // 2) Signal gap > 5s preserves state without false reroute on first recovery fix
  jest.advanceTimersByTime(6000);
  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.261, longitude: 77.41295, accuracy: 12, speed: 6 });
  });
  expect(useStore.getState().phones.A.route.rerouteCount).toBe(0);

  // 3) Layer B (cross > 50m, accuracy <= 25m) fires immediately even if fresh start
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      code: 'Ok',
      routes: [{ distance: 380, duration: 35, geometry: { type: 'LineString', coordinates: [[77.4133, 23.261], [77.4126, 23.2649]] } }],
    }),
  });
  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.261, longitude: 77.4133, accuracy: 15, speed: 8 });
    for (let i = 0; i < 16; i += 1) {
      await Promise.resolve();
    }
  });
  expect(useStore.getState().phones.A.route.rerouteCount).toBe(1);

  // 4) Hitting MAX_REROUTES_PER_SESSION (25) shows Recalculate button and tapping it resets counter
  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        route: { ...s.phones.A.route, rerouteCount: REROUTE_CONFIG.MAX_REROUTES_PER_SESSION },
      },
    },
  }));
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const recalcBtn = tree.root.findAll(
    (node) => node.props?.accessibilityRole === 'button' && node.findAll((c) => Array.isArray(c.children) && c.children.includes('Recalculate')).length > 0,
  )[0];
  expect(recalcBtn).toBeTruthy();

  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      code: 'Ok',
      routes: [{ distance: 360, duration: 30, geometry: { type: 'LineString', coordinates: [[77.4133, 23.261], [77.4126, 23.2649]] } }],
    }),
  });
  await act(async () => {
    recalcBtn.props.onPress();
    for (let i = 0; i < 16; i += 1) {
      await Promise.resolve();
    }
  });
  expect(useStore.getState().phones.A.route.rerouteCount).toBe(1);
  await act(async () => { tree.unmount(); });
});

test('GET_CAR: sends valid coords or omits both, handles null street/houseNumber, and enforces 50m leave guard', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-car',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  // Never allow partial coordinates
  await expect(userGetCar({ latitude: 23.2599 })).rejects.toMatchObject({ error: 'Invalid Coordinates' });
  await expect(userGetCar({ longitude: 77.4126 })).rejects.toMatchObject({ error: 'Invalid Coordinates' });

  // 1) GET_CAR without GPS -> omits latitude & longitude completely
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Parked car retrieved successfully',
      parkedCar: {
        latitude: 23.259933,
        longitude: 77.412615,
        parkedAt: '2026-12-17T09:30:00Z',
        street: null,
        houseNumber: null,
      },
    }),
  });
  await act(async () => {
    await actions.fetchParkedCar('A');
  });
  const noGpsReq = JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(noGpsReq).toEqual({ userRequestType: 'GET_CAR' });
  expect(noGpsReq.latitude).toBeUndefined();
  expect(noGpsReq.longitude).toBeUndefined();

  // Navigate to YourCar without GPS: hides walk-back badge, shows GPS prompt, disables Leave spot, never renders "null"
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Parked car retrieved successfully',
      parkedCar: {
        latitude: 23.259933,
        longitude: 77.412615,
        parkedAt: '2026-12-17T09:30:00Z',
        street: null,
        houseNumber: null,
      },
    }),
  });
  useStore.setState((s) => ({
    phones: { ...s.phones, A: { ...s.phones.A, gps: null, nav: ['home', 'yourcar'] } },
  }));
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
  const noGpsText = JSON.stringify(tree.toJSON());
  expect(noGpsText).toContain('Pinned location');
  expect(noGpsText).not.toContain('null, null');
  expect(noGpsText).toContain('Enable GPS for distance');
  expect(noGpsText).not.toContain('Walk back');
  await act(async () => { tree.unmount(); });

  // 2) GET_CAR with GPS > 50m away -> surfaces Walk to Car CTA and disables Leave spot
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Parked car retrieved successfully',
      parkedCar: {
        latitude: 23.259933,
        longitude: 77.412615,
        parkedAt: '2026-12-17T09:30:00Z',
        street: null,
        houseNumber: null,
      },
      distanceMeters: 271,
      walkMinutes: 4,
    }),
  });
  await act(async () => {
    await actions.fetchParkedCar('A', { latitude: 23.258, longitude: 77.411 });
  });
  const farReq = JSON.parse(global.fetch.mock.calls[2][1].body);
  expect(farReq).toEqual({ userRequestType: 'GET_CAR', latitude: 23.258, longitude: 77.411 });
  jest.advanceTimersByTime(500);
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Parked car retrieved successfully',
      parkedCar: {
        latitude: 23.259933,
        longitude: 77.412615,
        parkedAt: '2026-12-17T09:30:00Z',
        street: null,
        houseNumber: null,
      },
      distanceMeters: 271,
      walkMinutes: 4,
    }),
  });
  useStore.setState((s) => ({
    phones: { ...s.phones, A: { ...s.phones.A, gps: { latitude: 23.258, longitude: 77.411 }, nav: ['home', 'yourcar'] } },
  }));
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
  const farText = JSON.stringify(tree.toJSON());
  expect(farText).toContain('Walk to Car');
  expect(farText).toContain('too far from your car');
  const leaveBtnsFar = tree.root.findAll(
    (node) => node.props?.accessibilityRole === 'button' && node.findAll((c) => Array.isArray(c.children) && c.children.includes('Leave spot')).length > 0,
  );
  expect(leaveBtnsFar[0].props.disabled).toBe(true);
  await act(async () => { tree.unmount(); });

  // 3) No car saved clears local parked state
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ message: 'No car saved' }),
  });
  await act(async () => {
    await actions.fetchParkedCar('A');
  });
  expect(useStore.getState().phones.A.parked).toBeNull();
});

test('WALK_TO_CAR: uses 5 km/h duration, renders dashed fallback line + banner, handles 404/500, and auto-enables Leave <= 50m', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-walk',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  // Ensure operateWalkToCar omits spotLat / spotLon
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Walking route found',
      distance: 416.7,
      duration: 300,
      parkedCar: { latitude: 23.259933, longitude: 77.412615, street: 'DB Mall Rd', houseNumber: '12' },
      osrmResponse: {
        code: 'Ok',
        routes: [{
          distance: 416.7,
          duration: 60, // driving duration should be overridden by top-level 5 km/h duration (300s)
          geometry: { type: 'LineString', coordinates: [[77.411, 23.258], [77.412, 23.259], [77.412615, 23.259933]] },
        }],
        waypoints: [],
      },
    }),
  });
  const osrmRes = await operateWalkToCar(23.258, 77.411);
  const walkBody = JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(walkBody).toEqual({ requestType: 'WALK_TO_CAR', userLat: 23.258, userLon: 77.411 });
  expect(walkBody.spotLat).toBeUndefined();
  expect(walkBody.spotLon).toBeUndefined();
  const normWalk = normalizeRouteResponse(osrmRes);
  expect(normWalk.duration).toBe(300);
  expect(normWalk.isFallback).toBe(false);

  // Set up parked car + far GPS, startWalk -> Circuit Breaker GeoJSON LineString fallback
  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        auth: 'google',
        accountType: 'REGISTERED',
        gps: { latitude: 23.258, longitude: 77.411 },
        parked: {
          at: Date.now() - 600000,
          pos: { latitude: 23.259933, longitude: 77.412615, street: 'live' },
          street: 'live',
          streetName: null,
          houseNumber: null,
          isBackendCar: true,
        },
        nav: ['home', 'yourcar'],
      },
    },
  }));

  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Walking route unavailable, showing straight line',
      distance: 271.2,
      duration: 195.3,
      parkedCar: { latitude: 23.259933, longitude: 77.412615, street: null, houseNumber: null },
      osrmResponse: {
        type: 'LineString',
        coordinates: [[77.411, 23.258], [77.412615, 23.259933]],
      },
    }),
  });
  await act(async () => {
    await actions.startWalk('A');
  });
  expect(top(useStore.getState().phones.A)).toBe('walk');
  expect(useStore.getState().phones.A.walk.isFallback).toBe(true);

  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const walkJson = JSON.stringify(tree.toJSON());
  expect(walkJson).toContain('Walking route unavailable, showing straight line.');
  expect(walkJson).toContain('Walk closer');
  // Dashed straight line rendered on map
  expect(walkJson).toContain('route-line-dashed');

  // Move GPS within <= 50m -> "Leave spot" automatically becomes enabled!
  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.2598, longitude: 77.4125, accuracy: 8, speed: 1.2 });
  });
  const nearWalkJson = JSON.stringify(tree.toJSON());
  expect(nearWalkJson).toContain('Leave spot');
  const leaveBtn = tree.root.findAll(
    (node) => node.props?.accessibilityRole === 'button' && node.findAll((c) => Array.isArray(c.children) && c.children.includes('Leave spot')).length > 0,
  )[0];
  expect(leaveBtn.props.disabled).toBe(false);
  await act(async () => { tree.unmount(); });

  // 500 Routing Engine Error shows retry banner
  global.fetch.mockResolvedValueOnce({
    ok: false,
    status: 500,
    text: async () => JSON.stringify({ status: 500, error: 'Routing Engine Error', message: 'Boom' }),
  });
  await act(async () => {
    await actions.startWalk('A');
  });
  expect(useStore.getState().phones.A.walk.walkError).toContain('Could not calculate walking route');

  // 404 Car Not Found clears local parked state and returns home
  global.fetch.mockResolvedValueOnce({
    ok: false,
    status: 404,
    text: async () => JSON.stringify({ status: 404, error: 'Car Not Found', message: 'No car saved' }),
  });
  await act(async () => {
    await actions.startWalk('A');
  });
  expect(useStore.getState().phones.A.parked).toBeNull();
  expect(useStore.getState().phones.A.walk).toBeNull();
  expect(top(useStore.getState().phones.A)).toBe('home');
});

test('WALK_TO_CAR trims route behind snapped blue dot and auto-reroutes on deviation', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-walk-nav',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        auth: 'google',
        accountType: 'REGISTERED',
        gps: { latitude: 23.2580, longitude: 77.4110, accuracy: 8, speed: 1.4 },
        parked: {
          at: Date.now() - 600000,
          pos: { latitude: 23.2610, longitude: 77.4110, street: 'live' },
          street: 'live',
          isBackendCar: true,
        },
        nav: ['home', 'yourcar'],
      },
    },
  }));

  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Walking route found',
      distance: 334,
      duration: 240,
      osrmResponse: {
        code: 'Ok',
        routes: [{
          distance: 334,
          duration: 240,
          geometry: {
            type: 'LineString',
            coordinates: [
              [77.4110, 23.2580],
              [77.4110, 23.2595],
              [77.4110, 23.2610],
            ],
          },
        }],
      },
    }),
  });

  await act(async () => {
    await actions.startWalk('A');
  });

  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });

  // Walk halfway north along the route (slightly east within snap threshold)
  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.2595, longitude: 77.41105, accuracy: 8, speed: 1.4 });
  });
  const routeSrc = tree.root.findByProps({ id: 'active-route-src' });
  const routeCoords = routeSrc.props.data.features[0].geometry.coordinates;
  expect(routeCoords[0][1]).toBeCloseTo(23.2595, 4);
  expect(routeCoords[0][0]).toBeCloseTo(77.4110, 4);
  const youMarker = tree.root.findByProps({ id: 'you-marker' });
  expect(youMarker.props.lngLat[0]).toBeCloseTo(77.4110, 4);
  expect(youMarker.props.lngLat[1]).toBeCloseTo(23.2595, 4);
  await act(async () => { tree.unmount(); });

  // Deviate > 50m east with good accuracy -> auto-reroute triggers WALK_TO_CAR
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Walking route found',
      distance: 280,
      duration: 200,
      osrmResponse: {
        code: 'Ok',
        routes: [{
          distance: 280,
          duration: 200,
          geometry: {
            type: 'LineString',
            coordinates: [
              [77.4119, 23.2595],
              [77.4110, 23.2610],
            ],
          },
        }],
      },
    }),
  });

  await act(async () => {
    actions.onGpsFix('A', { latitude: 23.2595, longitude: 77.4119, accuracy: 10, speed: 1.5 });
  });
  expect(global.fetch).toHaveBeenCalledTimes(2);
  const rerouteReq = JSON.parse(global.fetch.mock.calls[1][1].body);
  expect(rerouteReq).toEqual({ requestType: 'WALK_TO_CAR', userLat: 23.2595, userLon: 77.4119 });
  expect(useStore.getState().phones.A.walk.rerouteCount).toBe(1);
  expect(useStore.getState().phones.A.walk.lngLats[0]).toEqual([77.4119, 23.2595]);
});

test('PARK/LEAVE: LEAVE sends current GPS, handles 400 Car Too Far soft notice + Route to Car, clears parked on 202, and omits radius on NEARBY_PARKING_SLOTS', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-tok',
    refreshToken: 'reg-ref',
    userId: 'User-leave',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  // 1) NEARBY_PARKING_SLOTS omits `radius`
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ parkingSlotsList: [] }),
  });
  await operateNearbySlots(23.2599, 77.4126, 999); // legacy arg ignored
  const nearbyBody = JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(nearbyBody).toEqual({ requestType: 'NEARBY_PARKING_SLOTS', userLat: 23.2599, userLon: 77.4126 });
  expect(nearbyBody.radius).toBeUndefined();

  // 2) UPDATE_SETTINGS changing distance re-fetches NEARBY_PARKING_SLOTS automatically
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Settings updated successfully',
      settings: { alertMe: true, wakeScreen: true, alertsPerWait: 3, distance: 800, language: 'ENGLISH' },
    }),
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ parkingSlotsList: [] }),
  });
  await act(async () => {
    await actions.setSetting('A', 'dist', 800);
  });
  expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toMatchObject({ userRequestType: 'UPDATE_SETTINGS', distance: 800 });
  expect(JSON.parse(global.fetch.mock.calls[2][1].body)).toMatchObject({ requestType: 'NEARBY_PARKING_SLOTS' });

  // 3) LEAVE sends user GPS (not car coords) & handles 400 Car Too Far soft notice
  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        auth: 'google',
        accountType: 'REGISTERED',
        gps: { latitude: 23.258, longitude: 77.411 },
        parked: {
          at: Date.now() - 600000,
          pos: { latitude: 23.259933, longitude: 77.412615, street: 'live' },
          street: 'live',
          isBackendCar: true,
        },
        nav: ['home', 'yourcar', 'confirm'],
      },
    },
  }));

  global.fetch.mockResolvedValueOnce({
    ok: false,
    status: 400,
    text: async () => JSON.stringify({
      status: 400,
      error: 'Car Too Far',
      message: 'You must be within 50 m of your car to leave',
      path: '/parkit-api/parking-event',
    }),
  });
  await act(async () => {
    await actions.confirmLeaving('A');
  });
  const leaveBody = JSON.parse(global.fetch.mock.calls[3][1].body);
  expect(leaveBody).toEqual({ latitude: 23.258, longitude: 77.411, street: null, eventType: 'LEAVE' });
  expect(useStore.getState().phones.A.carTooFarError).toContain('within 50 m');
  expect(useStore.getState().phones.A.parked).toBeTruthy();

  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  expect(JSON.stringify(tree.toJSON())).toContain('Route to Car');
  await act(async () => { tree.unmount(); });

  // 4) Move within 50m -> LEAVE succeeds with 202 plain text and clears parked car immediately
  useStore.setState((s) => ({
    phones: { ...s.phones, A: { ...s.phones.A, gps: { latitude: 23.2599, longitude: 77.4126 } } },
  }));
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 202,
    text: async () => 'Parking event accepted for processing',
  });
  await act(async () => {
    await actions.confirmLeaving('A');
  });
  expect(useStore.getState().phones.A.parked).toBeNull();
  expect(useStore.getState().phones.A.carTooFarError).toBeNull();
  expect(top(useStore.getState().phones.A)).toBe('released');
});

test('cold-start restores directly to map on cached GPS via Keychain/AsyncStorage backup and survives transient refresh failures', async () => {
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-acc',
    refreshToken: 'reg-ref',
    userId: 'User-persist-1',
    accountType: 'REGISTERED',
    setupComplete: true,
    lastGps: { latitude: 23.2312, longitude: 77.4326 },
  });

  // Simulate Android Keychain losing creds while AsyncStorage backup preserves session
  await Keychain.resetGenericPassword({ service: 'com.parkitrn.session' });

  // bootstrap() will inspect memory or storage; clear module memory cache by calling wipe? No, verify Keychain.getGenericPassword isn't required when backup exists, and bootstrap immediately opens 'home' with lastGps!
  global.fetch.mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ parkingSlotsList: [], places: [] }),
  });

  await act(async () => {
    await actions.bootstrap('A');
  });

  const phBoot = useStore.getState().phones.A;
  expect(phBoot.bootstrapped).toBe(true);
  expect(top(phBoot)).toBe('home');
  expect(phBoot.pos?.latitude).toBeCloseTo(23.2312, 4);
  expect(phBoot.gps?.latitude).toBeCloseTo(50.95, 4); // fresh live fix overrides cached `pos` cleanly

  // Transient non-JSON 502 proxy response on REFRESH_TOKEN must NOT wipe tokens or log user out to signin
  global.fetch.mockReset();
  global.fetch.mockResolvedValueOnce({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ error: 'Invalid or expired token' }),
  });
  global.fetch.mockResolvedValueOnce({
    ok: false,
    status: 403,
    text: async () => '<html>Gateway Warning</html>',
  });

  await expect(authorizedPost('/operate', { requestType: 'NEARBY_PARKING_SLOTS', userLat: 23.23, userLon: 77.43 })).rejects.toThrow();
  const sAfter = await getSession();
  expect(sAfter.refreshToken).toBe('reg-ref');
  expect(top(useStore.getState().phones.A)).toBe('home');
});

test('Home layout order, View All pin-to-Home toggle, themed save popup, and area names instead of lat/lon', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    accessToken: 'reg-acc',
    refreshToken: 'reg-ref',
    userId: 'User-places-ui',
    accountType: 'REGISTERED',
    setupComplete: true,
  });

  // Reverse geocoding resolves readable area name for Bhopal coordinates
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({
      address: { suburb: 'MP Nagar', city: 'Bhopal', state: 'Madhya Pradesh' },
    }),
  });
  const area = await resolveAreaName(23.2332, 77.4343, { allowInTests: true });
  expect(area).toBe('MP Nagar, Bhopal');

  // Home and Office can share a suburb while having distinct local addresses.
  for (const [lat, lon, detail, expected] of [
    [23.2511, 77.4101, { road: 'Home Road' }, 'Home Road, Bhopal'],
    [23.2612, 77.4202, { neighbourhood: 'Office Park' }, 'Office Park, Bhopal'],
  ]) {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ address: { ...detail, suburb: 'Ibrahimpura', city: 'Bhopal' } }),
    });
    expect(await resolveAreaName(lat, lon, { allowInTests: true })).toBe(expected);
    expect(global.fetch.mock.calls.at(-1)[0]).toContain(`lat=${lat}&lon=${lon}&zoom=18`);
  }

  // Seed Home, Office, and custom Gym places
  useStore.setState((s) => ({
    phones: {
      ...s.phones,
      A: {
        ...s.phones.A,
        bootstrapped: true,
        auth: 'google',
        accountType: 'REGISTERED',
        gps: { latitude: 23.2332, longitude: 77.4343 },
        savedPlaces: [
          { id: 'P-OFF', label: 'OFFICE', name: null, latitude: 23.24, longitude: 77.44 },
          { id: 'P-HOME', label: 'HOME', name: null, latitude: 23.25, longitude: 77.41 },
          { id: 'P-GYM', label: 'OTHER', name: 'Gym', latitude: 23.2332, longitude: 77.4343 },
        ],
        nav: ['home'],
      },
    },
  }));

  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  const fullHomeStr = JSON.stringify(tree.toJSON());
  const homeFootStr = fullHomeStr.slice(fullHomeStr.indexOf('Find a space'));
  const idxSearch = homeFootStr.indexOf('Search');
  const idxAddNew = homeFootStr.indexOf('Add new');
  const idxHere = homeFootStr.indexOf('Here');
  const idxOffice = homeFootStr.indexOf('Office');
  const idxHome = homeFootStr.indexOf('Home');
  const idxViewAll = homeFootStr.indexOf('View all (3)');
  expect(idxSearch).toBeGreaterThan(-1);
  expect(idxAddNew).toBeGreaterThan(idxSearch);
  expect(idxHere).toBeGreaterThan(idxAddNew);
  expect(idxOffice).toBeGreaterThan(idxHere);
  expect(idxHome).toBeGreaterThan(idxOffice);
  expect(idxViewAll).toBeGreaterThan(idxHome);
  await act(async () => { tree.unmount(); });

  // Open View All, verify area name renders instead of raw coords, and pin Gym to Home screen
  await act(async () => {
    actions.openPlaces('A', 'all');
  });
  expect(top(useStore.getState().phones.A)).toBe('places');
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      places: [
        { id: 'P-OFF', label: 'OFFICE', name: null, latitude: 23.24, longitude: 77.44 },
        { id: 'P-HOME', label: 'HOME', name: null, latitude: 23.25, longitude: 77.41 },
        { id: 'P-GYM', label: 'OTHER', name: 'Gym', latitude: 23.2332, longitude: 77.4343 },
      ],
    }),
  });
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
  const placesStr = JSON.stringify(tree.toJSON());
  expect(placesStr).toContain('MP Nagar, Bhopal');
  expect(placesStr).not.toContain('23.2332, 77.4343');
  await act(async () => { tree.unmount(); });

  // Pin Gym to Home screen & return Home -> Gym now appears in Home shortcuts
  await act(async () => {
    actions.togglePinPlaceHome('A', 'P-GYM');
    actions.back('A');
  });
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  expect(JSON.stringify(tree.toJSON())).toContain('Gym');
  expect(useStore.getState().phones.A.toast?.tone).toBe('success');
  await act(async () => { tree.unmount(); });
});

test('SEARCH_ROAD: enforces min 4 trimmed chars, debounces & protects races, handles fallback, and loads NEARBY_PARKING_SLOTS on select', async () => {
  await AsyncStorage.setItem('@parkit/installed_v1', '1');
  await saveSessionPatch({
    installationId: generateUuidV4(),
    guestSecret: 'raw-guest-sec',
    accessToken: 'guest-acc',
    refreshToken: 'guest-ref',
    userId: 'User-guest-road',
    accountType: 'GUEST',
    setupComplete: true,
  });

  // 1) < 4 trimmed characters must NOT call backend
  const shortRes = await operateSearchRoad('  abc ');
  expect(shortRes).toEqual({
    message: 'Type at least 4 characters to search',
    roadSearchResults: [],
  });
  expect(global.fetch).not.toHaveBeenCalled();

  await act(async () => {
    await actions.searchRoad('A', '   ale  ');
  });
  expect(global.fetch).not.toHaveBeenCalled();
  expect(useStore.getState().phones.A.roadSearchResults).toEqual([]);
  expect(useStore.getState().phones.A.roadSearchMessage).toContain('4 characters');

  // 2) Stale-response race protection: first slow SEARCH_ROAD must NOT overwrite newer SEARCH_ROAD
  let resolveSlow;
  global.fetch.mockImplementationOnce(() => new Promise((resolve) => {
    resolveSlow = () => resolve({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        message: 'Roads and addresses found',
        roadSearchResults: [{ label: 'Old Stale Street', latitude: 52.5, longitude: 13.4 }],
      }),
    });
  }));
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Roads and addresses found',
      roadSearchResults: [
        {
          label: 'Alexanderplatz, Mitte, Berlin, 10178, Germany',
          name: 'Alexanderplatz',
          latitude: 52.521918,
          longitude: 13.413215,
          osmId: 123456789,
          // street, houseNumber, postcode intentionally omitted (`@JsonInclude(NON_NULL)`)
        },
        {
          label: 'Invalid Coords Entry',
          latitude: 199, // invalid latitude should be rejected client-side
          longitude: 13.4,
        },
      ],
    }),
  });

  const slowPromise = actions.searchRoad('A', 'Alexa');
  const fastPromise = actions.searchRoad('A', 'Alexanderplatz');
  await act(async () => {
    await fastPromise;
    resolveSlow?.();
    await slowPromise;
  });

  expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({
    requestType: 'SEARCH_ROAD',
    query: 'Alexanderplatz',
  });
  expect(useStore.getState().phones.A.roadSearchResults).toHaveLength(2);
  expect(useStore.getState().phones.A.roadSearchResults[0].label).toContain('Alexanderplatz');

  // 3) Selecting invalid coordinate item shows error toast without calling NEARBY_PARKING_SLOTS
  const callsBeforeInvalid = global.fetch.mock.calls.length;
  await act(async () => {
    await actions.selectRoadResult('A', useStore.getState().phones.A.roadSearchResults[1]);
  });
  expect(global.fetch.mock.calls.length).toBe(callsBeforeInvalid);
  expect(useStore.getState().phones.A.toast?.tone).toBe('error');

  // 4) Selecting valid suggestion closes dropdown, returns to Home centered on road, calls NEARBY_PARKING_SLOTS without radius, preserves slot order, and blocks double-click
  let resolveNearby;
  global.fetch.mockImplementationOnce(() => new Promise((resolve) => {
    resolveNearby = () => resolve({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        message: 'Nearby parking found',
        parkingSlotsList: [
          { id: 'SLOT-MATCH', userId: 'u1', latitude: 52.5221, longitude: 13.4135, status: 'FREE', usageCount: 3, vehicleType: 'SEDAN' },
          { id: 'SLOT-OTHER', userId: 'u2', latitude: 52.5220, longitude: 13.4133, status: 'FREE', usageCount: 1, vehicleType: 'MICRO' },
        ],
        userVehicleType: 'SEDAN',
      }),
    });
  }));

  useStore.setState((s) => ({
    phones: { ...s.phones, A: { ...s.phones.A, bootstrapped: true, nav: ['home', 'search'] } },
  }));

  const pTap1 = actions.selectRoadResult('A', useStore.getState().phones.A.roadSearchResults[0]);
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  const callsAfterTap1 = global.fetch.mock.calls.length;
  const pTap2 = actions.selectRoadResult('A', useStore.getState().phones.A.roadSearchResults[0]); // duplicate tap while loadingSlots === true
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  expect(global.fetch.mock.calls.length).toBe(callsAfterTap1);

  await act(async () => {
    resolveNearby?.();
    await pTap1;
    await pTap2;
  });

  const nearbyBody = JSON.parse(global.fetch.mock.calls[callsAfterTap1 - 1][1].body);
  expect(nearbyBody).toEqual({
    requestType: 'NEARBY_PARKING_SLOTS',
    userLat: 52.521918,
    userLon: 13.413215,
  });
  expect(nearbyBody.radius).toBeUndefined();
  expect(top(useStore.getState().phones.A)).toBe('home');
  expect(useStore.getState().phones.A.selectedRoad?.label).toBe('Alexanderplatz, Mitte, Berlin, 10178, Germany');
  expect(useStore.getState().phones.A.roadSearchResults).toEqual([]);
  expect(useStore.getState().phones.A.loadingSlots).toBe(false);
  // Backend priority ordering preserved (SLOT-MATCH before SLOT-OTHER)
  expect(useStore.getState().world.spaces.map((s) => s.id)).toEqual(['SLOT-MATCH', 'SLOT-OTHER']);

  // 5) Render Home map & verify empty-slot fallback prompt when 0 slots exist
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(<Root />);
  });
  expect(JSON.stringify(tree.toJSON())).toContain('selected-road-marker');
  expect(JSON.stringify(tree.toJSON())).toContain('2 spots found');

  // Re-fetch empty list -> renders helpful empty prompt + Settings action
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ parkingSlotsList: [] }),
  });
  await act(async () => {
    await actions.fetchNearbySlots('A', { latitude: 52.521918, longitude: 13.413215 }, { force: true });
  });
  expect(JSON.stringify(tree.toJSON())).toContain('No free parking slots found near Alexanderplatz');
  await act(async () => { tree.unmount(); });

  // 6) Geocoder unavailable fallback ("Address search is temporarily unavailable")
  global.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      message: 'Address search is temporarily unavailable',
      roadSearchResults: [],
    }),
  });
  await act(async () => {
    await actions.searchRoad('A', 'Friedrichstrasse');
  });
  expect(useStore.getState().phones.A.roadSearchResults).toEqual([]);
  expect(useStore.getState().phones.A.toast?.tone).toBe('error');
});


