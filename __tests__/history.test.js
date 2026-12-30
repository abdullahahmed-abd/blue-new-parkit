import React from 'react';
import { RefreshControl, Text } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { Given } from '../src/screens/parking';
import { Profile } from '../src/screens/you';
import { sendParkingEvent, userGetHistory } from '../src/services/parkitApi';
import { resolveAreaName } from '../src/services/reverseGeocode';
import { getSession, saveSessionPatch, wipeAllSessionData } from '../src/services/secureStorage';
import { actions, useStore } from '../src/world/store';

const originalFetch = global.fetch;
const gps = { latitude: 23.259933, longitude: 77.412615 };
const empty = { since: null, passedOn: 0, driversHelped: 0, tiles: [], whereYouGaveThem: [] };
const accepted = 'Parking event accepted for processing';
const response = (data, status = 200) => ({
  ok: status < 400,
  status,
  text: async () => (typeof data === 'string' ? data : JSON.stringify(data)),
});
const bodyAt = index => JSON.parse(global.fetch.mock.calls[index][1].body);
let tree;
async function mount(Component) {
  await act(async () => {
    tree = Renderer.create(<Component />);
  });
}
const labels = () => tree.root.findAllByType(Text).map(node => String(node.props.children));

beforeEach(async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn();
  await wipeAllSessionData();
  const account = { userId: 'User-history', accountType: 'GUEST' };
  await saveSessionPatch({
    ...account,
    accessToken: 'token',
    refreshToken: 'refresh',
    guestSecret: 'guest',
  });
  useStore.setState({ lang: 'en' });
  useStore.setState(state => ({ world: { ...state.world, spaces: [] } }));
  actions.patch('A', {
    ...account,
    auth: 'guest',
    car: 'suv',
    carChosen: true,
    userVehicleType: null,
    nav: ['home', 'given'],
    gps,
    parked: null,
    route: null,
    released: null,
    selectedRoad: null,
  });
});

afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.clearAllTimers();
  jest.useRealTimers();
  global.fetch = originalFetch;
});

test.each(['PARK', 'LEAVE'])('%s sends only a real, trimmed street when available', async eventType => {
  global.fetch.mockResolvedValue(response(accepted, 202));
  for (const street of [
    undefined,
    null,
    '',
    '   ',
    ' Unknown ',
    'Unknown street',
    'Unknown road',
    'Unnamed road',
    'N / A',
    '—',
    'N/A',
    '  MG Road ',
  ]) {
    expect(await sendParkingEvent(gps.latitude, gps.longitude, eventType, {
      street, vehicleType: ' suv ',
    })).toBe(accepted);
    expect(bodyAt(global.fetch.mock.calls.length - 1)).toEqual({
      ...gps,
      eventType,
      vehicleType: 'SUV',
      street: street === '  MG Road ' ? 'MG Road' : null,
    });
  }
});

test.each(['PARK', 'LEAVE'])('%s accepts the documented street-only payload', async eventType => {
  global.fetch.mockResolvedValueOnce(response(accepted, 202));
  await sendParkingEvent(gps.latitude, gps.longitude, eventType, { street: ' MG Road ' });
  const [url, request] = global.fetch.mock.calls[0];
  expect(url).toMatch(/\/parkit-api\/parking-event$/);
  expect(request).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer token' } });
  expect(bodyAt(0)).toEqual({ ...gps, street: 'MG Road', eventType });
});

test('the parked street survives loss of screen state and null GET_CAR until LEAVE succeeds', async () => {
  const road = { ...gps, street: ' MG Road ', label: 'MG Road, Bhopal' };
  const nearby = { ...gps, latitude: gps.latitude + 0.0003 };
  global.fetch
    .mockResolvedValueOnce(response({ parkingSlotsList: [] }))
    .mockResolvedValueOnce(response(accepted, 202))
    .mockResolvedValueOnce(response({ parkedCar: { ...gps, street: null } }))
    .mockResolvedValueOnce(response({ error: 'Car Too Far' }, 400))
    .mockResolvedValueOnce(response(accepted, 202));
  await actions.selectRoadResult('A', road);
  expect(bodyAt(0)).not.toHaveProperty('street');
  await actions.parkHere('A');
  expect((await getSession()).parkedStreet).toEqual({ ...gps, street: 'MG Road' });
  actions.patch('A', { parked: null, selectedRoad: null, gps: nearby });
  const restored = await actions.fetchParkedCar('A');
  expect(restored.streetName).toBe('MG Road');
  expect(await actions.confirmLeaving('A')).toBe(false);
  expect((await getSession()).parkedStreet.street).toBe('MG Road');
  expect(await actions.confirmLeaving('A')).toBe(true);
  expect(bodyAt(4)).toEqual({ ...nearby, eventType: 'LEAVE', street: 'MG Road', vehicleType: 'SUV' });
  expect((await getSession()).parkedStreet).toBeNull();
});

test('an unrelated parked location or account never supplies a street to another event', async () => {
  await saveSessionPatch({ parkedStreet: { ...gps, latitude: 23.31, street: 'Other Road' } });
  global.fetch
    .mockResolvedValueOnce(response({ parkedCar: { ...gps } }))
    .mockResolvedValueOnce(response(accepted, 202));
  const parked = await actions.fetchParkedCar('A');
  expect(parked.streetName).toBeNull();
  await actions.confirmLeaving('A');
  expect(bodyAt(1).street).toBeNull();
  await saveSessionPatch({ parkedStreet: { ...gps, street: 'Test Road' } });
  await saveSessionPatch({ userId: 'another-user' });
  expect((await getSession()).parkedStreet).toBeNull();
});

test('PARK uses the driver’s type and the slot street, and GET_CAR preserves both for LEAVE', async () => {
  const slot = { ...gps, id: 'SLOT-1', status: 'FREE', street: 'MG Road', vehicleType: 'MICRO' };
  global.fetch
    .mockResolvedValueOnce(response({ parkingSlotsList: [slot], userVehicleType: null }))
    .mockResolvedValueOnce(response(accepted, 202))
    .mockResolvedValueOnce(response({ parkedCar: { ...gps, street: null } }))
    .mockResolvedValueOnce(response(accepted, 202));
  await actions.fetchNearbySlots('A', gps);
  expect(useStore.getState().world.spaces[0].displayTitle).toBe('MG Road');
  actions.patch('A', { route: { spaceId: slot.id, to: gps } });
  await actions.parkHere('A');
  expect(bodyAt(1)).toEqual({ ...gps, street: 'MG Road', eventType: 'PARK', vehicleType: 'SUV' });
  actions.patch('A', { car: 'pickup', userVehicleType: 'PICKUP' });
  await actions.fetchParkedCar('A');
  await actions.confirmLeaving('A');
  expect(bodyAt(3)).toEqual({ ...gps, street: 'MG Road', eventType: 'LEAVE', vehicleType: 'SUV' });
});

test('an incomplete setup asks for the vehicle before PARK and returns to the same confirmation', async () => {
  const nav = ['home', 'ontheway', 'markparked'];
  actions.patch('A', { nav, car: 'sedan', carChosen: false, route: { to: gps } });
  await actions.parkHere('A');
  expect(global.fetch).not.toHaveBeenCalled();
  expect(useStore.getState().phones.A.nav).toEqual([...nav, 'cartype']);
  global.fetch
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response(accepted, 202));
  await actions.saveCarType('A', 'pickup', false);
  expect(bodyAt(0)).toEqual({ userRequestType: 'UPDATE_VEHICLE_TYPE', vehicleType: 'PICKUP' });
  expect(useStore.getState().phones.A.nav).toEqual(nav);
  expect((await getSession()).vehicleType).toBe('PICKUP');
  await actions.parkHere('A');
  expect(bodyAt(1)).toEqual({ ...gps, street: null, eventType: 'PARK', vehicleType: 'PICKUP' });
});

test('a valid profile vehicle overrides a stale session type when parking', async () => {
  await saveSessionPatch({ vehicleType: 'SUV' });
  global.fetch
    .mockResolvedValueOnce(response({ parkingSlotsList: [], userVehicleType: 'MICRO' }))
    .mockResolvedValueOnce(response(accepted, 202));
  await actions.fetchNearbySlots('A', gps);
  await actions.parkHere('A');
  expect(bodyAt(1).vehicleType).toBe('MICRO');
});

test('a selected road supplies the street only at the selected point', async () => {
  const road = { ...gps, street: '  Church Road ', label: 'Church Road, Bhopal' };
  global.fetch
    .mockResolvedValueOnce(response({ parkingSlotsList: [] }))
    .mockResolvedValueOnce(response(accepted, 202))
    .mockResolvedValueOnce(response(accepted, 202));
  await actions.selectRoadResult('A', road);
  await actions.parkHere('A');
  expect(bodyAt(1)).toEqual({ ...gps, eventType: 'PARK', street: 'Church Road', vehicleType: 'SUV' });
  const elsewhere = { ...gps, latitude: 23.27 };
  actions.patch('A', { parked: null, gps: elsewhere });
  await actions.confirmLeaving('A');
  expect(bodyAt(2)).toEqual({ ...elsewhere, street: null, eventType: 'LEAVE', vehicleType: 'SUV' });
});

test('a direct LEAVE reuses a named free slot at the exact GPS point without a route', async () => {
  global.fetch
    .mockResolvedValueOnce(response({ parkingSlotsList: [
      { ...gps, latitude: gps.latitude + 0.00025, id: 'other', street: 'Other Road', status: 'FREE' },
      { ...gps, id: 'here', street: ' Market Street ', status: 'FREE' },
    ] }))
    .mockResolvedValueOnce(response(accepted, 202));
  await actions.fetchNearbySlots('A', gps);
  expect(await actions.confirmLeaving('A')).toBe(true);
  expect(bodyAt(1)).toMatchObject({ ...gps, eventType: 'LEAVE', street: 'Market Street' });
});

test('the name of a business in a search result is not a street', async () => {
  global.fetch
    .mockResolvedValueOnce(response({ parkingSlotsList: [] }))
    .mockResolvedValueOnce(response(accepted, 202));
  await actions.selectRoadResult('A', { ...gps, street: null, name: 'Cafe', label: 'Cafe, Bhopal' });
  await actions.parkHere('A');
  expect(bodyAt(1).street).toBeNull();
});

test('cached geocoder road excludes the city and takes precedence over an unrelated search', async () => {
  const point = { latitude: 23.266, longitude: 77.411 };
  global.fetch
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ address: { road: 'Link Road', city: 'Bhopal' } }),
    })
    .mockResolvedValueOnce(response(accepted, 202));
  await resolveAreaName(point.latitude, point.longitude, { allowInTests: true });
  actions.patch('A', { gps: point, selectedRoad: { ...gps, street: 'MG Road' } });
  await actions.parkHere('A');
  expect(bodyAt(1)).toEqual({ ...point, eventType: 'PARK', street: 'Link Road', vehicleType: 'SUV' });
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('guest history uses authenticated POST, shows zeros and hides the absent date', async () => {
  global.fetch.mockResolvedValueOnce(response({ givenSummary: empty }));
  await mount(Given);
  expect(global.fetch.mock.calls[0][0]).toMatch(/\/parkit-api\/user$/);
  expect(global.fetch.mock.calls[0][1]).toMatchObject({
    method: 'POST',
    headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
  });
  expect(bodyAt(0)).toEqual({ userRequestType: 'GET_HISTORY' });
  expect(labels().filter(x => x === '0')).toHaveLength(2);
  expect(labels()).toContain('Leave a spot to start passing spaces on!');
  expect(labels().join(' ')).not.toMatch(/Since|Where you gave them/);
});

test('lifetime totals, recent outcomes and merged street counts without placeholders', async () => {
  actions.patch('A', { accountType: 'REGISTERED', auth: 'google' });
  await saveSessionPatch({ accountType: 'REGISTERED' });
  const givenSummary = {
    since: '2026-12-15T08:30:00Z',
    passedOn: 82,
    driversHelped: 37,
    tiles: Array.from({ length: 30 }, (_, i) => ({
      status: ['OPEN', 'TAKEN', 'EXPIRED'][i % 3],
      street: i === 2 ? null : 'MG Road',
    })),
    whereYouGaveThem: [
      { street: 'MG Road', count: 30 },
      { street: 'Link Road', count: 12 },
      { street: 'mg road', count: 5 },
      { street: 'Park Lane', count: 4 },
      { street: null, count: 31 },
    ],
  };
  global.fetch.mockResolvedValueOnce(response({ givenSummary }));
  await mount(Given);
  expect(labels()).toEqual(expect.arrayContaining(['82', '37', 'Since December']));
  expect(labels()).toContain('Latest 30');
  expect(labels().filter(label => label === 'P')).toHaveLength(30);
  expect(tree.root.findAllByProps({ accessibilityLabel: 'MG Road, Waiting for a driver' }).length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Reached nobody' }).length).toBeGreaterThan(0);
  expect(labels()).toContain('10 taken by someone · 10 reached nobody · 10 waiting');
  const start = labels().indexOf('Where you gave them') + 1;
  expect(labels().slice(start, start + 6)).toEqual([
    'MG Road', '35', 'Link Road', '12', 'Park Lane', '4',
  ]);
  expect(labels()).not.toContain('Unknown street');
  await act(async () => {
    useStore.setState({ lang: 'de' });
  });
  expect(labels()).toContain('Deine Straßen');
});

test('the profile also displays lifetime totals from GET_HISTORY', async () => {
  global.fetch.mockResolvedValueOnce(
    response({ givenSummary: { ...empty, passedOn: 94, driversHelped: 51 } }),
  );
  await mount(Profile);
  expect(labels()).toEqual(expect.arrayContaining(['94', '51']));
  expect(labels().join(' ')).not.toMatch(/Since March|reached nobody/);
});

test('a recent LEAVE delays the first request and pull-to-refresh picks up the new entry', async () => {
  actions.patch('A', { released: { acceptedAt: Date.now() } });
  global.fetch.mockResolvedValueOnce(response({ givenSummary: empty })).mockResolvedValueOnce(
    response({
      givenSummary: {
        ...empty,
        passedOn: 1,
        tiles: [{ status: 'OPEN', street: null }],
        whereYouGaveThem: [{ street: null, count: 1 }],
      },
    }),
  );
  await mount(Given);
  expect(global.fetch).not.toHaveBeenCalled();
  await act(async () => jest.advanceTimersByTimeAsync(1500));
  expect(labels()).toContain('Leave a spot to start passing spaces on!');
  await act(async () => tree.root.findByType(RefreshControl).props.onRefresh());
  expect(labels()).toContain('0 taken by someone · 0 reached nobody · 1 waiting');
  expect(labels()).toContain('No street names were saved for these spaces.');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('a failed refresh keeps the last counts and offers a retry', async () => {
  global.fetch
    .mockResolvedValueOnce(response({ givenSummary: { ...empty, passedOn: 82, driversHelped: 37 } }))
    .mockResolvedValueOnce(response({ error: 'Unavailable' }, 503))
    .mockResolvedValueOnce(response({ givenSummary: { ...empty, passedOn: 83, driversHelped: 38 } }));
  await mount(Given);
  await act(async () => tree.root.findByType(RefreshControl).props.onRefresh());
  expect(labels()).toEqual(expect.arrayContaining(['82', '37', 'Try again']));
  const retry = tree.root.findAll(n => n.props.onPress && n.props.children === 'Try again')[0];
  await act(async () => retry.props.onPress());
  expect(labels()).toEqual(expect.arrayContaining(['83', '38']));
  expect(labels()).not.toContain('Try again');
});

test('history refreshes a rejected access token and retries once', async () => {
  global.fetch
    .mockResolvedValueOnce(response({ error: 'Authentication Required' }, 401))
    .mockResolvedValueOnce(response({ accessToken: 'new', refreshToken: 'rotated' }))
    .mockResolvedValueOnce(response({ givenSummary: empty }));
  await expect(userGetHistory()).resolves.toEqual({ givenSummary: empty });
  expect(bodyAt(1)).toEqual({ requestType: 'REFRESH_TOKEN', refreshToken: 'refresh' });
  expect(bodyAt(2)).toEqual(bodyAt(0));
  expect(global.fetch.mock.calls[2][1].headers.Authorization).toBe('Bearer new');
});

test.each([
  [403, 'Account Unavailable'],
  [404, 'USER NOT FOUND'],
])('history %i clears auth and returns to sign-in', async (status, error) => {
  global.fetch.mockResolvedValueOnce(response({ error }, status));
  await expect(userGetHistory()).rejects.toMatchObject({ status });
  expect(await getSession()).toMatchObject({
    accessToken: null,
    refreshToken: null,
    guestSecret: null,
    userId: null,
  });
  expect(useStore.getState().phones.A).toMatchObject({ auth: 'none', nav: ['signin'] });
});

test('a backend zero report count overrides a stale saved report', async () => {
  actions.patch('A', { reported: ['old'] });
  global.fetch.mockResolvedValueOnce(response({ parkingSlotsList: [
    { ...gps, id: 'old', status: 'FREE', reportCount: 0 },
  ] }));
  await actions.fetchNearbySlots('A', gps);
  expect(useStore.getState().world.spaces[0].isReported).toBe(false);
});

test.each(['PARK', 'LEAVE'])('%s resolves a street on a cold cache before posting the event', async eventType => {
  const geo = require('../src/services/reverseGeocode');
  const resolveForTest = geo.resolveAreaName;
  const lookup = jest.spyOn(geo, 'resolveAreaName').mockImplementation((lat, lon, opts) =>
    resolveForTest(lat, lon, { ...opts, allowInTests: true }),
  );
  global.fetch.mockResolvedValueOnce({
    ok: true, json: async () => ({ address: { road: ' Lake Road ', city: 'Bhopal' } }),
  }).mockResolvedValueOnce(response(accepted, 202));
  actions.patch('A', { gps: { ...gps, latitude: eventType === 'PARK' ? 23.288 : 23.289 } });
  try {
    if (eventType === 'PARK') await actions.parkHere('A');
    else await actions.confirmLeaving('A');
    expect(bodyAt(1)).toMatchObject({ eventType, street: 'Lake Road' });
  } finally {
    lookup.mockRestore();
  }
});

test.each(['PARK', 'LEAVE'])('%s falls back to Photon reverse when Nominatim omits road', async eventType => {
  const geo = require('../src/services/reverseGeocode');
  const resolveForTest = geo.resolveAreaName;
  const lookup = jest.spyOn(geo, 'resolveAreaName').mockImplementation((lat, lon, opts) =>
    resolveForTest(lat, lon, { ...opts, allowInTests: true }),
  );
  global.fetch
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        category: 'highway',
        name: '',
        address: { residential: 'Chowki Talaiya', suburb: 'Ibrahimpura', city: 'Bhopal' },
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        features: [{ properties: { street: '  Neem Road  ', locality: 'Ibrahimpura', city: 'Bhopal' } }],
      }),
    })
    .mockResolvedValueOnce(response(accepted, 202));
  actions.patch('A', {
    gps: { latitude: eventType === 'PARK' ? 23.2549041 : 23.2551041, longitude: 77.3995672 },
  });
  try {
    if (eventType === 'PARK') await actions.parkHere('A');
    else await actions.confirmLeaving('A');
    expect(bodyAt(2)).toMatchObject({ eventType, street: 'Neem Road' });
  } finally {
    lookup.mockRestore();
  }
});

test('logs warning and sends street: null when geocoding fails completely', async () => {
  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const geo = require('../src/services/reverseGeocode');
  const resolveForTest = geo.resolveAreaName;
  const lookup = jest.spyOn(geo, 'resolveAreaName').mockImplementation((lat, lon, opts) =>
    resolveForTest(lat, lon, { ...opts, allowInTests: true }),
  );
  global.fetch
    .mockResolvedValueOnce({ ok: false, status: 429 })
    .mockResolvedValueOnce({ ok: false, status: 503 })
    .mockResolvedValueOnce(response(accepted, 202));
  actions.patch('A', { gps: { latitude: 23.291, longitude: 77.419 } });
  try {
    await actions.confirmLeaving('A');
    expect(bodyAt(2)).toMatchObject({ eventType: 'LEAVE', street: null });
    expect(warnSpy).toHaveBeenCalled();
  } finally {
    lookup.mockRestore();
    warnSpy.mockRestore();
  }
});
