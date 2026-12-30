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
