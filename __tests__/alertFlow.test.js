import React from 'react';
import { Text } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import Root from '../src/phone/Root';
import { MASCOT_XML } from '../src/assets/mascotXml';
import { Btn, TextLink } from '../src/ui/components';
import { actions, useStore } from '../src/world/store';
import { saveSessionPatch } from '../src/services/secureStorage';

test('registered GPS search sends only coordinates and clears on Account Unavailable', async () => {
  const gps = { latitude: 23, longitude: 77, accuracy: 8 };
  const original = global.fetch;
  try {
    await saveSessionPatch({
      accessToken: 'member-access',
      accountType: 'REGISTERED',
      userId: 'member',
    });
    actions.patch('A', {
      gps,
      auth: 'google',
      accountType: 'REGISTERED',
      selectedRoad: null,
      selectedSavedPlaceId: null,
    });
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            ...gps,
            sessionId: 'active',
            status: 'ACTIVE',
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        text: async () =>
          JSON.stringify({
            error: 'Account Unavailable',
            message: 'Account blocked',
            status: 403,
          }),
      });
    await actions.arm('A');
    const request = global.fetch.mock.calls[0][1];
    expect(request.headers).toMatchObject({
      Authorization: 'Bearer member-access',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(request.body)).toEqual({
      requestType: 'START_SEARCH',
      latitude: 23,
      longitude: 77,
    });
    expect(useStore.getState().phones.A.alertSession.follow).toBe(true);
    expect(useStore.getState().phones.A.nav).toEqual(['home', 'armed']);
    await actions.alerts.sync();
    expect(useStore.getState().phones.A).toMatchObject({
      auth: 'none',
      alertSession: null,
    });
  } finally {
    actions.alerts.reset();
    global.fetch = original;
  }
});

test('guest starts a fixed alert, opens a notification, routes from GPS and parks', async () => {
  jest.useFakeTimers();
  const gps = { latitude: 23.259, longitude: 77.412 };
  const road = { latitude: 23.26, longitude: 77.415 };
  const session = {
    sessionId: 'S1',
    status: 'ACTIVE',
    ...road,
    radiusMeters: 400,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const spot = { id: 'slot1', ...road, status: 'FREE', street:'MG Road' };
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = jest.fn(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers });
    const result =
      body.requestType === 'START_SEARCH'
        ? { ...session, initialAvailableSlots: [spot] }
        : {};
    return {
      ok: true,
      status: url.endsWith('/parking-event') ? 202 : 200,
      text: async () => JSON.stringify(result),
    };
  });
  try {
    await saveSessionPatch({
      accessToken: 'guest-access',
      accountType: 'GUEST',
      userId: 'guest',
      vehicleType: 'SEDAN',
    });
    actions.patch('A', {
      gps,
      auth: 'guest',
      accountType: 'GUEST',
      selectedRoad: road,
    });
    await actions.arm('A');
    expect(calls[0].url).toMatch(/parkit-api\/search-alerts$/);
    expect(calls[0].body).toEqual({ ...road, requestType: 'START_SEARCH' });
    expect(calls[0].headers.Authorization).toBe('Bearer guest-access');
    expect(useStore.getState().phones.A.alertSession.follow).toBe(false);
    expect(useStore.getState().phones.A.nav).toEqual(['home', 'armed']);
    expect(
      useStore.getState().world.spaces.filter(s => s.id === 'slot1'),
    ).toHaveLength(1);
    expect(useStore.getState().world.spaces.find(s => s.id === 'slot1').displayTitle).toBe('MG Road');
    await actions.alerts.receive(
      {
        type: 'PARKING_SLOT_AVAILABLE',
        sessionId: 'S1',
        slotId: 'slot2',
        street: 'Link Road',
        slotVersion: '1',
        latitude: '23.261',
        longitude: '77.416',
        distanceMeters: '150',
      },
      true,
    );
    expect(useStore.getState().phones.A.alertSpot.id).toBe('slot2');
    expect(useStore.getState().phones.A.nav).toEqual(['home']);
    await actions.navigateAlert('A');
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(calls.map(c => c.body)).toContainEqual({
      requestType: 'ROUTE',
      userLat: gps.latitude,
      userLon: gps.longitude,
      spotLat: 23.261,
      spotLon: 77.416,
    });
    await actions.parkHere('A');
    expect(calls.find(c => c.body.eventType === 'PARK').body).toMatchObject({
      street: 'Link Road',
      vehicleType: 'SEDAN',
    });
    expect(calls.at(-1).body).toEqual({
      requestType: 'STOP_SEARCH',
      sessionId: 'S1',
    });
    expect(useStore.getState().phones.A.alertSession).toBeNull();
    expect(useStore.getState().phones.A.alertSpot).toBeNull();
  } finally {
    actions.alerts.reset();
    global.fetch = originalFetch;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test('the alert counts down from 30:00, then Stop watching refreshes live pins on the map', async () => {
  jest.useFakeTimers({ now: new Date(2026, 8, 22, 18, 12) });
  const originalFetch = global.fetch;
  const gps = { latitude: 23.259, longitude: 77.412 };
  const road = { latitude: 23.261, longitude: 77.415 };
  const slot = { ...road, id: 'initial', status: 'FREE', street: 'MG Road' };
  const session = {
    ...road, sessionId: 'watch', status: 'ACTIVE', radiusMeters: 400,
    initialAvailableSlots: [slot],
    startedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 60000).toISOString(),
  };
  const response = data => ({ ok: true, status: 200, text: async () => JSON.stringify(data) });
  let finishRefresh;
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response(session))
    .mockResolvedValueOnce(response({}))
    .mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve; }));
  let tree;
  try {
    await saveSessionPatch({ accessToken: 'guest-access', accountType: 'GUEST', userId: 'guest' });
    useStore.setState({ lang: 'en' });
    actions.patch('A', {
      bootstrapped: true, nav: ['home'], gps, auth: 'guest', accountType: 'GUEST',
      selectedSavedPlaceId: null, selectedRoad: { ...road, street: 'MG Road', label: 'MG Road' },
      perms: { loc: 'on', notif: 'on' }, toast: null, upgradeModal: null,
    });
    await act(async () => { tree = Renderer.create(<Root />); });
    expect(tree.root.findAllByType(TextLink).find(x => x.props.children === 'Alert me when a spot opens')).toBeUndefined();
    await act(async () => { await actions.arm('A'); });
    const labels = () => tree.root.findAllByType(Text).map(x => x.props.children);
    expect(labels()).toEqual(expect.arrayContaining(['Alert armed', 'MG Road', '30:00', 'You can close the app.']));
    expect(labels().flat()).toContain('18:12');
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(labels()).toContain('29:59');
    await act(async () => jest.advanceTimersByTimeAsync(59000));
    expect(labels()).toContain('29:00');
    expect(tree.root.findAllByProps({ xml: MASCOT_XML.watching }).length).toBeGreaterThan(0);
    const stop = tree.root.findAllByType(Btn).find(x => x.props.children === 'Stop watching');
    await act(async () => { await stop.props.onPress(); });
    expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({ requestType: 'STOP_SEARCH', sessionId: 'watch' });
    expect(useStore.getState().phones.A).toMatchObject({ nav: ['home'], alertSession: null });
    expect(JSON.parse(global.fetch.mock.calls[2][1].body)).toEqual({
      requestType: 'NEARBY_PARKING_SLOTS', userLat: road.latitude, userLon: road.longitude,
    });
    expect(tree.root.findAllByProps({ id: 'pin-initial' }).length).toBeGreaterThan(0);
    await act(async () => { finishRefresh(response({ parkingSlotsList: [{ ...slot, id: 'live' }] })); });
    expect(tree.root.findAllByProps({ id: 'pin-live' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ id: 'pin-initial' })).toHaveLength(0);
  } finally {
    if (tree) await act(async () => tree.unmount());
    actions.alerts.reset();
    global.fetch = originalFetch;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test.each(['GPS', 'saved place'])('Stop watching refreshes the live %s map', async source => {
  jest.useFakeTimers();
  const originalFetch = global.fetch;
  const gps = { latitude: 23.26, longitude: 77.41 };
  const place = { id: 'office', latitude: 23.28, longitude: 77.43 };
  const saved = source === 'saved place';
  const target = saved ? place : gps;
  const response = data => ({ ok: true, status: 200, text: async () => JSON.stringify(data) });
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({
      ...target, sessionId: 'map', status: 'ACTIVE', expiresAt: new Date(Date.now() + 1800000).toISOString(),
    }))
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response({ parkingSlotsList: [{ ...target, id: 'live-slot', status: 'FREE' }] }));
  try {
    await saveSessionPatch({ accessToken: 'member-access', accountType: 'REGISTERED', userId: 'member' });
    actions.patch('A', {
      nav: ['home'], auth: 'google', accountType: 'REGISTERED', gps, selectedRoad: null,
      savedPlaces: [place], selectedSavedPlaceId: saved ? place.id : null,
    });
    await actions.arm('A');
    await actions.stopWatching('A');
    await jest.advanceTimersByTimeAsync(0);
    expect(JSON.parse(global.fetch.mock.calls[2][1].body)).toEqual(saved
      ? { requestType: 'NEARBY_FROM_PLACE', placeId: place.id }
      : { requestType: 'NEARBY_PARKING_SLOTS', userLat: gps.latitude, userLon: gps.longitude });
    expect(useStore.getState().phones.A.nav).toEqual(['home']);
    expect(useStore.getState().world.spaces).toMatchObject([{ id: 'live-slot', isBackend: true }]);
  } finally {
    actions.alerts.reset();
    global.fetch = originalFetch;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test('restoring alerts keeps the current screen and expiry dismisses the armed screen', async () => {
  jest.useFakeTimers();
  const originalFetch = global.fetch;
  const gps = { latitude: 23.26, longitude: 77.415 };
  const session = { ...gps, sessionId: 'resume', status: 'ACTIVE', expiresAt: new Date(Date.now() + 60000).toISOString() };
  global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify(session) });
  try {
    await saveSessionPatch({ accessToken: 'guest-access', accountType: 'GUEST', userId: 'guest' });
    actions.patch('A', { nav: ['home', 'profile'], auth: 'guest', gps, selectedRoad: null, selectedSavedPlaceId: null });
    await actions.alerts.sync();
    expect(useStore.getState().phones.A.nav).toEqual(['home', 'profile']);
    actions.patch('A', { nav: ['home', 'nothing'] });
    await actions.arm('A');
    expect(useStore.getState().phones.A.nav).toEqual(['home', 'armed']);
    await jest.advanceTimersByTimeAsync(60000);
    expect(useStore.getState().phones.A).toMatchObject({ nav: ['home'], alertSession: null });
    expect(JSON.parse(global.fetch.mock.calls.at(-1)[1].body).requestType).toBe('NEARBY_PARKING_SLOTS');
  } finally {
    actions.alerts.reset();
    global.fetch = originalFetch;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test('cancelling route while alert is active opens the map and refreshes parking slots', async () => {
  jest.useFakeTimers();
  const originalFetch = global.fetch;
  const gps = { latitude: 23.259, longitude: 77.412 };
  const session = {
    sessionId: 'S-cancel',
    status: 'ACTIVE',
    ...gps,
    radiusMeters: 400,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const spot1 = { id: 'slot-a1', latitude: 23.26, longitude: 77.413, status: 'FREE', street: 'Link Road' };
  const spot2 = { id: 'slot-b2', latitude: 23.2595, longitude: 77.4125, status: 'FREE', street: 'MG Road' };

  global.fetch = jest.fn(async (url, init) => {
    const body = JSON.parse(init.body);
    if (body.requestType === 'START_SEARCH') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ ...session, initialAvailableSlots: [spot1] }) };
    }
    if (body.requestType === 'ROUTE') {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          osrmResponse: {
            code: 'Ok',
            routes: [{ distance: 200, duration: 30, geometry: { type: 'LineString', coordinates: [[gps.longitude, gps.latitude], [spot1.longitude, spot1.latitude]] } }],
          },
        }),
      };
    }
    if (body.requestType === 'NEARBY_PARKING_SLOTS') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ parkingSlotsList: [spot1, spot2] }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({}) };
  });

  let tree;
  try {
    await saveSessionPatch({ accessToken: 'guest-access', accountType: 'GUEST', userId: 'guest' });
    actions.patch('A', {
      bootstrapped: true,
      gps,
      auth: 'guest',
      accountType: 'GUEST',
      nav: ['home', 'list'],
      selectedRoad: null,
      selectedSavedPlaceId: null,
    });
    await actions.arm('A');
    await actions.alerts.receive(
      {
        type: 'PARKING_SLOT_AVAILABLE',
        sessionId: 'S-cancel',
        slotId: spot1.id,
        street: spot1.street,
        slotVersion: '1',
        latitude: String(spot1.latitude),
        longitude: String(spot1.longitude),
      },
      true,
    );
    await actions.navigateAlert('A');
    expect(useStore.getState().phones.A.nav.at(-1)).toBe('ontheway');

    await act(async () => {
      await actions.cancelRoute('A');
    });
    expect(useStore.getState().phones.A.route).toBeNull();
    expect(useStore.getState().phones.A.nav).toEqual(['home']);

    await act(async () => {
      tree = Renderer.create(<Root />);
    });
    const rendered = JSON.stringify(tree.toJSON());
    expect(rendered).toContain('pin-slot-a1');
    expect(rendered).toContain('pin-slot-b2');
  } finally {
    if (tree) await act(async () => { tree.unmount(); });
    actions.alerts.reset();
    global.fetch = originalFetch;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test('reopening the app on home with an active alert opens the armed screen with continuing countdown', async () => {
  jest.useFakeTimers();
  const originalFetch = global.fetch;
  const gps = { latitude: 23.26, longitude: 77.415 };
  const session = {
    ...gps,
    sessionId: 'reopen-active',
    status: 'ACTIVE',
    radiusMeters: 400,
    startedAt: new Date(Date.now() - 12 * 60000).toISOString(),
    expiresAt: new Date(Date.now() + 18 * 60000).toISOString(),
  };
  global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify(session) });
  let tree;
  try {
    await saveSessionPatch({ accessToken: 'guest-access', accountType: 'GUEST', userId: 'guest' });
    actions.patch('A', {
      bootstrapped: true,
      nav: ['home'],
      auth: 'guest',
      gps,
      route: null,
      walk: null,
      sheet: null,
      selectedRoad: null,
      selectedSavedPlaceId: null,
    });
    await actions.alerts.sync();
    expect(useStore.getState().phones.A.nav).toEqual(['home', 'armed']);
    await act(async () => {
      tree = Renderer.create(<Root />);
    });
    expect(JSON.stringify(tree.toJSON())).toContain('Alert armed');
    expect(JSON.stringify(tree.toJSON())).toContain('18:00');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(JSON.stringify(tree.toJSON())).toContain('17:55');
  } finally {
    if (tree) await act(async () => { tree.unmount(); });
    actions.alerts.reset();
    global.fetch = originalFetch;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

test('bootstrap opens armed screen directly without map flash when an alert is active, and Back prompts to stop watching', async () => {
  jest.useFakeTimers();
  const originalFetch = global.fetch;
  const gps = { latitude: 23.26, longitude: 77.415 };
  const session = {
    ...gps,
    sessionId: 'boot-active',
    status: 'ACTIVE',
    radiusMeters: 400,
    startedAt: new Date(Date.now() - 5 * 60000).toISOString(),
    expiresAt: new Date(Date.now() + 25 * 60000).toISOString(),
  };

  global.fetch = jest.fn(async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (body.requestType === 'GET_ACTIVE_SEARCH') {
      return { ok: true, status: 200, text: async () => JSON.stringify(session) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ parkingSlotsList: [] }) };
  });

  let tree;
  try {
    await saveSessionPatch({
      installationId: '550e8400-e29b-41d4-a716-446655440000',
      accessToken: 'guest-access',
      refreshToken: 'guest-refresh',
      accountType: 'GUEST',
      userId: 'guest',
      setupComplete: true,
    });
    actions.patch('A', { bootstrapped: false, nav: ['welcome'], alertSession: null });

    await act(async () => {
      await actions.bootstrap('A');
    });
    expect(useStore.getState().phones.A.bootstrapped).toBe(true);
    expect(useStore.getState().phones.A.nav).toEqual(['home', 'armed']);

    await act(async () => {
      tree = Renderer.create(<Root />);
    });

    // Tapping Back on Armed shows confirmation popup instead of silently navigating away
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Back' }).props.onPress();
    });
    expect(useStore.getState().phones.A.stopAlertModal).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain('Stop watching?');

    // Tapping No keeps alert active on Armed
    const btnWithText = label => tree.root.findAll(
      n => n.props?.accessibilityRole === 'button' &&
        n.findAll(c => Array.isArray(c.children) && c.children.includes(label)).length > 0,
    )[0];
    await act(async () => {
      btnWithText('No, keep watching').props.onPress();
    });
    expect(useStore.getState().phones.A.stopAlertModal).toBe(false);
    expect(useStore.getState().phones.A.nav).toEqual(['home', 'armed']);
    expect(useStore.getState().phones.A.alertSession).not.toBeNull();

    // Tapping Back again -> Yes stops watching, removes timer, and opens clean map screen
    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
      tree.root.findByProps({ accessibilityLabel: 'Back' }).props.onPress();
    });
    expect(useStore.getState().phones.A.stopAlertModal).toBe(true);
    await act(async () => {
      await btnWithText('Yes, stop watching').props.onPress();
    });
    expect(useStore.getState().phones.A.stopAlertModal).toBe(false);
    expect(useStore.getState().phones.A.alertSession).toBeNull();
    expect(useStore.getState().phones.A.nav).toEqual(['home']);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Stop alerts');
  } finally {
    if (tree) await act(async () => { tree.unmount(); });
    actions.alerts.reset();
    global.fetch = originalFetch;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});
