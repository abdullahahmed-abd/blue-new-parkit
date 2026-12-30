import {
  AppState,
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
  Settings,
} from 'react-native';
import { parseSpot } from './searchAlerts';
import { cleanStreet } from './parkitApi';
import { byCar, toldLine } from '../lib/text';
import { ensureInstallationId } from './authService';
import { authorizedPost } from './apiClient';
import { CLIENT_PLATFORM } from '../config/env';

export function parkingCopy(data, spot) {
  const english = en => en;
  const street = cleanStreet(data.street) || cleanStreet(data.streetName);
  const distance = spot.distanceMeters;
  const count = Number(data.otherDrivers);
  const detail =
    distance == null
      ? 'Tap for directions.'
      : `${Math.round(distance)} m away, ${byCar(english, distance)}.`;
  const told = Number.isSafeInteger(count) ? toldLine(english, count) : '';
  return {
    title:
      data.title ||
      (street
        ? `A space just freed on ${street}`
        : 'A space just freed nearby'),
    body: data.body || [detail, told].filter(Boolean).join(' '),
  };
}

async function deliver(alerts, message, background) {
  const { data } = message;
  const accepted = await alerts.receive(data, false);
  // Firebase already posts visible messages when the app is in the background.
  if (
    Platform.OS !== 'android' ||
    (background ? message.notification : !accepted)
  )
    return;
  const spot = parseSpot(data);
  if (!spot) return;
  const { title, body } = parkingCopy(data, spot);
  await NativeModules.ParkingNotifications?.show(data, title, body);
}

export function registerBackgroundPush(alerts) {
  try {
    const api = require('@react-native-firebase/messaging');
    api.setBackgroundMessageHandler(api.getMessaging(), async message => {
      await deliver(alerts, message, true);
    });
  } catch {
    // Local builds may omit Firebase. connectPush reports this in the UI.
  }
}

export function connectPush(alerts, status, navigate) {
  let alive = true;
  let retry;
  let failures = 0;
  const listeners = [];
  let refresh = () => {};
  try {
    const api = require('@react-native-firebase/messaging');
    const messaging = api.getMessaging();
    let permission;
    async function allowed() {
      if (Platform.OS === 'ios')
        return (await api.requestPermission(messaging)) > 0;
      if (Platform.Version < 33) return true;
      const name = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
      if (await PermissionsAndroid.check(name)) return true;
      if (!permission) permission = PermissionsAndroid.request(name);
      return (await permission) === PermissionsAndroid.RESULTS.GRANTED;
    }

    let sequence = 0;
    refresh = async token => {
      clearTimeout(retry);
      const current = ++sequence;
      try {
        const enabled = await allowed();
        if (!alive || current !== sequence) return;
        if (!enabled) {
          status(false, 'denied');
          return;
        }
        const fcmToken = token || (await api.getToken(messaging));
        const installationId = await ensureInstallationId();
        if (!alive || current !== sequence) return;
        if (!fcmToken?.trim()) throw new Error('FCM token unavailable');
        await authorizedPost('/user', {
          userRequestType: 'REGISTER_DEVICE_TOKEN',
          platform: CLIENT_PLATFORM,
          installationId,
          fcmToken,
        });
        if (alive && current === sequence) {
          failures = 0;
          status(true);
        }
      } catch (err) {
        if (!alive || current !== sequence) return;
        status(false, 'unavailable');
        if (
          (!err?.status || err.status === 429 || err.status >= 500) &&
          failures < 3
        ) {
          retry = setTimeout(() => refresh(), 5000 * 2 ** failures++);
        }
      }
    };
    const opened = async (message, directions = false) => {
      if (!alive || message?.data?.type !== 'PARKING_SLOT_AVAILABLE') return;
      await alerts.sync();
      if (
        alive &&
        (await alerts.receive(message.data, true)) &&
        alive &&
        directions
      )
        await navigate?.();
    };
    if (Platform.OS === 'android' && NativeModules.ParkingNotifications) {
      const consume = () =>
        NativeModules.ParkingNotifications.consume()
          .then(raw => raw && opened(JSON.parse(raw), true))
          .catch(() => {});
      const event = DeviceEventEmitter.addListener('parkingAction', consume);
      const state = AppState.addEventListener('change', value => {
        if (value === 'active') consume();
      });
      listeners.push(
        () => event.remove(),
        () => state.remove(),
      );
      consume();
    } else if (Platform.OS === 'ios' && navigate) {
      const consume = () => {
        const data = Settings.get('parkingAction');
        if (!data) return;
        Settings.set({ parkingAction: null });
        opened({ data }, true).catch(() => {});
      };
      const watch = Settings.watchKeys('parkingAction', consume);
      listeners.push(() => Settings.clearWatch(watch));
      consume();
    }
    listeners.push(api.onTokenRefresh(messaging, refresh));
    listeners.push(
      api.onMessage(messaging, message => deliver(alerts, message, false)),
    );
    listeners.push(api.onNotificationOpenedApp(messaging, opened));
    api
      .getInitialNotification(messaging)
      .then(opened)
      .catch(() => {});
    refresh();
  } catch {
    status(false, 'unavailable');
  }
  return {
    refresh,
    dispose() {
      alive = false;
      clearTimeout(retry);
      listeners.forEach(remove => remove());
    },
  };
}
