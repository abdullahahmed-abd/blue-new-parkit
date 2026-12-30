import { Platform } from 'react-native';

/**
 * Backend API configuration.
 *
 * Configurable via `process.env.PARKIT_API_BASE_URL` or `globalThis.__PARKIT_API_BASE_URL__`.
 * Defaults to the HTTPS ngrok tunnel (or set `http://localhost:8080/parkit-api` when using `adb reverse tcp:8080 tcp:8080`).
 *
 * IMPORTANT (Local Dev + Google Upgrade Cookie):
 * The backend sets `Secure=true` on the `PARKIT_LINK_STATE` cookie during `/google?linkState=...`.
 * Never use plain HTTP on a raw LAN IP, because browsers drop Secure cookies on non-localhost HTTP origins.
 */
const configuredBaseUrl =
  (typeof global !== 'undefined' && global.__PARKIT_API_BASE_URL__) ||
  (typeof process !== 'undefined' && process.env?.PARKIT_API_BASE_URL) ||
  'https://parkit.sundukpay.com/parkit-api';

export const API_BASE_URL = String(configuredBaseUrl).replace(/\/+$/, '');

export const REQUEST_TIMEOUT_MS = 15000;

export const DEEP_LINK_SCHEME = 'parkit';
export const LOGIN_SUCCESS_URL = 'parkit://login-success';
export const LOGIN_FAILURE_URL = 'parkit://login-failure';

export const APP_INSTALL_MARKER_KEY = '@parkit/installed_v1';

export const CLIENT_PLATFORM = Platform.OS === 'ios' ? 'IOS' : 'ANDROID';

/**
 * Default live map & slot-discovery region (Bhopal, Madhya Pradesh, India)
 * used before a device GPS fix arrives or if GPS is unavailable.
 */
export const DEFAULT_REGION = {
  name: 'Bhopal',
  state: 'MP',
  country: 'India',
  latitude: 23.2599,
  longitude: 77.4126,
};

/** Radius (metres) used when querying nearby parking slots from the backend. */
export const NEARBY_SLOTS_RADIUS_M = 5000;


