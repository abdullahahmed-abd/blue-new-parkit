import {
  connectPush,
  parkingCopy,
  registerBackgroundPush,
} from '../src/services/push';

test('parking card uses live distance, street and confirmed recipient count', () => {
  expect(
    parkingCopy(
      { streetName: 'Venloer Str.', otherDrivers: '2' },
      { distanceMeters: 140 },
    ),
  ).toEqual({
    title: 'A space just freed on Venloer Str.',
    body: '140 m away, about a minute by car. Two other drivers were told as well.',
  });
  expect(parkingCopy({}, {}).body).toBe('Tap for directions.');
});
import { authorizedPost } from '../src/services/apiClient';
import * as firebase from '@react-native-firebase/messaging';
import { CLIENT_PLATFORM } from '../src/config/env';

test('registration retries temporary failures and cancels pending retries on logout', async () => {
  jest.useFakeTimers();
  firebase.getInitialNotification.mockResolvedValueOnce(null);
  authorizedPost
    .mockRejectedValueOnce({ status: 503 })
    .mockResolvedValueOnce({});
  const status = jest.fn();
  const connection = connectPush({}, status);
  try {
    await jest.advanceTimersByTimeAsync(0);
    expect(status).toHaveBeenCalledWith(false, 'unavailable');
    await jest.advanceTimersByTimeAsync(5000);
    expect(status).toHaveBeenLastCalledWith(true);
    authorizedPost.mockRejectedValueOnce({ status: 429 });
    await connection.refresh();
    const attempts = authorizedPost.mock.calls.length;
    connection.dispose();
    await jest.advanceTimersByTimeAsync(10000);
    expect(authorizedPost).toHaveBeenCalledTimes(attempts);
  } finally {
    jest.useRealTimers();
    jest.clearAllMocks();
  }
});

jest.mock('../src/services/apiClient', () => ({ authorizedPost: jest.fn() }));
jest.mock('../src/services/authService', () => ({
  ensureInstallationId: async () => '550e8400-e29b-41d4-a716-446655440000',
}));
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: () => ({}),
  setBackgroundMessageHandler: jest.fn(),
  requestPermission: async () => 1,
  getToken: async () => 'first',
  onTokenRefresh: jest.fn(() => jest.fn()),
  onMessage: jest.fn(() => jest.fn()),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
  getInitialNotification: jest.fn(),
}));

test('register on connection and rotation, handle cold, warm and foreground messages and unsubscribe', async () => {
  const alerts = { sync: jest.fn(), receive: jest.fn() };
  const data = { type: 'PARKING_SLOT_AVAILABLE' };
  firebase.getInitialNotification.mockResolvedValueOnce({ data });
  const status = jest.fn();
  registerBackgroundPush(alerts);
  await firebase.setBackgroundMessageHandler.mock.calls[0][1]({ data });
  expect(alerts.receive).toHaveBeenCalledWith(data, false);
  const connection = connectPush(alerts, status);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(alerts.receive).toHaveBeenCalledWith(data, true);
  expect(authorizedPost).toHaveBeenCalledWith('/user', {
    userRequestType: 'REGISTER_DEVICE_TOKEN',
    installationId: '550e8400-e29b-41d4-a716-446655440000',
    platform: CLIENT_PLATFORM,
    fcmToken: 'first',
  });
  await firebase.onTokenRefresh.mock.calls[0][1]('rotated');
  expect(authorizedPost).toHaveBeenLastCalledWith(
    '/user',
    expect.objectContaining({ fcmToken: 'rotated' }),
  );
  firebase.onMessage.mock.calls[0][1]({ data });
  expect(alerts.receive).toHaveBeenLastCalledWith(data, false);
  await firebase.onNotificationOpenedApp.mock.calls[0][1]({ data });
  expect(alerts.receive).toHaveBeenLastCalledWith(data, true);
  connection.dispose();
  for (const hook of [
    firebase.onMessage,
    firebase.onNotificationOpenedApp,
    firebase.onTokenRefresh,
  ])
    expect(hook.mock.results[0].value).toHaveBeenCalled();
});
