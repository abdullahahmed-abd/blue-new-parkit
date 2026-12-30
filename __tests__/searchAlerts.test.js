import { createAlerts, parseSpot } from '../src/services/searchAlerts';
import { authorizedPost } from '../src/services/apiClient';

jest.mock('../src/services/apiClient', () => ({ authorizedPost: jest.fn() }));

const origin = { latitude: 23, longitude: 77 };
const next = { ...origin, latitude: 23.001 };
const session = {
  ...origin,
  status: 'ACTIVE',
  sessionId: 's',
  radiusMeters: 400,
  expiresAt: new Date(60000).toISOString(),
};
const slot = { ...origin, status: 'FREE', id: 'a' };
const data = {
  sessionId: 's',
  slotId: 'b',
  type: 'PARKING_SLOT_AVAILABLE',
  latitude: '23',
  longitude: '77',
  distanceMeters: '150',
  slotVersion: '5',
};
const publish = jest.fn();
const fail = jest.fn();
let alerts;
beforeEach(() => {
  jest.useFakeTimers({ now: 1000 });
  jest.resetAllMocks();
  alerts = createAlerts({ publish, fail });
  authorizedPost.mockResolvedValueOnce({
    ...session,
    initialAvailableSlots: [slot],
  });
});
afterEach(() => {
  alerts.reset();
  jest.useRealTimers();
});

test('only movement after both gates updates a following search, retaining expiry and merging pins', async () => {
  await alerts.sync(origin, true);
  expect(authorizedPost).toHaveBeenCalledWith('/search-alerts', {
    requestType: 'START_SEARCH',
    ...origin,
  });
  await alerts.move(next);
  jest.advanceTimersByTime(6000);
  await alerts.move(origin);
  expect(authorizedPost).toHaveBeenCalledTimes(1);
  authorizedPost.mockResolvedValueOnce({
    ...session,
    ...next,
    expiresAt: 'ignored',
    newlyAvailableSlots: [slot, { ...slot, id: 'c' }],
  });
  await alerts.move(next);
  expect(authorizedPost).toHaveBeenLastCalledWith('/search-alerts', {
    requestType: 'UPDATE_LOCATION',
    sessionId: 's',
    clientTimestamp: 7000,
    ...next,
  });
  expect(publish.mock.calls.at(-1)[0]).toMatchObject({
    ...next,
    expiresAt: session.expiresAt,
  });
  expect(publish.mock.calls.at(-1)[1].map(x => x.id)).toEqual(['a', 'c']);
  jest.advanceTimersByTime(53000);
  await alerts.stop();
  expect(authorizedPost).toHaveBeenCalledTimes(3);
  expect(authorizedPost).toHaveBeenLastCalledWith('/search-alerts', {
    requestType: 'STOP_SEARCH',
    sessionId: 's',
  });
});

test('restore, filter invalid pushes, deduplicate banners, retain tap navigation and clear on 404', async () => {
  await alerts.sync();
  expect(authorizedPost).toHaveBeenCalledWith('/search-alerts', {
    requestType: 'GET_ACTIVE_SEARCH',
  });
  expect(parseSpot({ ...data, latitude: '91' })).toBeNull();
  alerts.receive({ ...data, sessionId: 'wrong' }, true);
  alerts.receive(data, false);
  alerts.receive(data, false);
  expect(publish.mock.calls.filter(c => c[2]?.spot)).toHaveLength(1);
  alerts.receive(data, true);
  expect(publish.mock.calls.at(-1)[2]).toMatchObject({
    home: true,
    spot: {
      id: 'b',
      latitude: 23,
      longitude: 77,
      distanceMeters: 150,
      slotVersion: 5,
    },
  });
  jest.advanceTimersByTime(7000);
  await alerts.move(next);
  expect(authorizedPost).toHaveBeenCalledTimes(1);
  authorizedPost.mockRejectedValueOnce({ status: 404 });
  await alerts.sync();
  expect(publish).toHaveBeenLastCalledWith(null, []);
  expect(fail).not.toHaveBeenCalled();
});

test('REST alert slots keep valid streets when a later version omits the name', async () => {
  authorizedPost.mockReset().mockResolvedValueOnce({
    ...session,
    initialAvailableSlots: [{ ...slot, street: ' MG Road ', slotVersion: 1 }],
  });
  await alerts.sync(origin, true);
  expect(publish.mock.calls.at(-1)[1][0].street).toBe('MG Road');
  jest.advanceTimersByTime(6000);
  authorizedPost.mockResolvedValueOnce({
    ...session,
    ...next,
    newlyAvailableSlots: [
      { ...slot, street: null, slotVersion: 2 },
      { ...slot, id: 'b', street: ' Link Road ' },
    ],
  });
  await alerts.move(next);
  expect(publish.mock.calls.at(-1)[1].map(s => s.street)).toEqual(['MG Road', 'Link Road']);
});

test('back off after 429, ignore stale responses and late updates after logout', async () => {
  await alerts.sync(origin, true);
  jest.advanceTimersByTime(6000);
  authorizedPost.mockRejectedValueOnce({ status: 429 });
  await alerts.move(next);
  jest.advanceTimersByTime(3000);
  await alerts.move(origin);
  expect(authorizedPost).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(3000);
  authorizedPost.mockResolvedValueOnce({ ...session, staleIgnored: true });
  // A rate-limited fix never became the server's search centre.
  await alerts.move(origin);
  expect(authorizedPost).toHaveBeenCalledTimes(2);
  await alerts.move(next);
  expect(authorizedPost).toHaveBeenCalledTimes(3);
  expect(publish).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(6000);
  authorizedPost.mockResolvedValueOnce({ ...session, ...next });
  const pending = alerts.move(next);
  alerts.reset();
  await pending;
  expect(publish).toHaveBeenLastCalledWith(null, []);
});

test('a new slot version can alert again, older versions cannot hijack a tap', async () => {
  await alerts.sync();
  publish.mockClear();
  await alerts.receive(data, false);
  await alerts.receive(data, false);
  await alerts.receive({ ...data, slotVersion: '6', latitude: '24' }, false);
  await alerts.receive(data, true);
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish.mock.calls.at(-1)[2].spot.latitude).toBe(24);
  expect(parseSpot({ ...data, slotVersion: '6invalid' })).toBeNull();
  expect(parseSpot({ ...data, freedAt: 'bad' })).toBeNull();
});

test('a duplicate push can fill a missing street without sending a second banner', async () => {
  await alerts.sync();
  await alerts.receive(data, false);
  await alerts.receive({ ...data, street: ' MG Road ' }, false);
  expect(publish.mock.calls.filter(call => call[2]?.spot)).toHaveLength(1);
  expect(publish.mock.calls.at(-1)[1].find(s => s.id === 'b').street).toBe('MG Road');
});

test('a REST result and matching push produce one banner, with a working tap', async () => {
  await alerts.sync(origin, true);
  jest.advanceTimersByTime(6000);
  const freedAt = new Date(6000).toISOString();
  authorizedPost.mockResolvedValueOnce({
    ...session,
    ...next,
    newlyAvailableSlots: [
      { ...slot, id: 'b', lastFreeAt: freedAt, vehicleType: 'SUV' },
    ],
  });
  await alerts.move(next);
  await alerts.receive({ ...data, freedAt }, false);
  expect(publish.mock.calls.filter(c => c[2]?.spot)).toHaveLength(1);
  await alerts.receive({ ...data, freedAt }, true);
  expect(publish.mock.calls.at(-1)[2]).toMatchObject({
    home: true,
    spot: { vehicleType: 'SUV', slotVersion: 5 },
  });
});

test('stop while starting waits for the server id and leaves no active session', async () => {
  const start = alerts.sync(origin, true);
  const stop = alerts.stop(true);
  await Promise.all([start, stop]);
  expect(authorizedPost).toHaveBeenLastCalledWith('/search-alerts', {
    requestType: 'STOP_SEARCH',
    sessionId: 's',
  });
  expect(publish).toHaveBeenLastCalledWith(null, []);
});

test('inactive location response clears the session even without coordinates', async () => {
  await alerts.sync(origin, true);
  jest.advanceTimersByTime(6000);
  authorizedPost.mockRejectedValueOnce({
    status: 400,
    message: 'Search session is not active',
  });
  await alerts.move(next);
  expect(publish).toHaveBeenLastCalledWith(null, []);
  expect(fail).not.toHaveBeenCalled();
});

test('a longer server search is stopped at 30 minutes even after a resume', async () => {
  const longer = { ...session, expiresAt: new Date(Date.now() + 3600000).toISOString() };
  authorizedPost.mockReset().mockResolvedValue(longer);
  await alerts.sync(origin, true);
  const deadline = Date.now() + 30 * 60000;
  expect(Date.parse(publish.mock.calls.at(-1)[0].expiresAt)).toBe(deadline);
  await jest.advanceTimersByTimeAsync(10 * 60000);
  await alerts.sync();
  expect(Date.parse(publish.mock.calls.at(-1)[0].expiresAt)).toBe(deadline);
  await jest.advanceTimersByTimeAsync(20 * 60000);
  expect(authorizedPost).toHaveBeenLastCalledWith('/search-alerts', {
    requestType: 'STOP_SEARCH', sessionId: 's',
  });
  expect(publish).toHaveBeenLastCalledWith(null, []);
});

test('optional null slots, expired restore and late notifications are safe', async () => {
  await alerts.sync();
  authorizedPost.mockResolvedValueOnce({
    ...session,
    initialAvailableSlots: null,
  });
  await alerts.sync();
  expect(fail).not.toHaveBeenCalled();
  authorizedPost.mockResolvedValueOnce({
    ...session,
    expiresAt: new Date(999).toISOString(),
  });
  await alerts.sync();
  await alerts.receive(data, true);
  expect(publish).toHaveBeenLastCalledWith(null, []);
});
