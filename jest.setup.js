jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('react-native-get-random-values', () => ({}));

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map();
  return {
    __store: store,
    getItem: jest.fn(async (k) => (store.has(k) ? store.get(k) : null)),
    setItem: jest.fn(async (k, v) => {
      store.set(k, String(v));
    }),
    removeItem: jest.fn(async (k) => {
      store.delete(k);
    }),
    clear: jest.fn(async () => {
      store.clear();
    }),
  };
});

jest.mock('react-native-keychain', () => {
  const vault = new Map();
  return {
    ACCESSIBLE: { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AfterFirstUnlockThisDeviceOnly' },
    __vault: vault,
    getGenericPassword: jest.fn(async (opts = {}) => {
      const svc = opts.service || 'default';
      return vault.has(svc) ? { username: 'parkit_auth', password: vault.get(svc) } : false;
    }),
    setGenericPassword: jest.fn(async (_user, password, opts = {}) => {
      const svc = opts.service || 'default';
      vault.set(svc, password);
      return true;
    }),
    resetGenericPassword: jest.fn(async (opts = {}) => {
      const svc = opts.service || 'default';
      vault.delete(svc);
      return true;
    }),
  };
});

jest.mock('@react-native-community/geolocation', () => ({
  getCurrentPosition: jest.fn((success) =>
    success({ coords: { latitude: 50.95, longitude: 6.9175 } }),
  ),
  requestAuthorization: jest.fn((success) => success && success()),
}));

jest.mock('@maplibre/maplibre-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MockComp = ({ children, ...props }) => React.createElement(View, props, children);
  const Camera = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({
      jumpTo: jest.fn(),
      easeTo: jest.fn(),
      flyTo: jest.fn(),
      fitBounds: jest.fn(),
      zoomTo: jest.fn(),
      setStop: jest.fn(async () => {}),
    }));
    return React.createElement(View, props, props.children);
  });
  return {
    Map: MockComp,
    Camera,
    GeoJSONSource: MockComp,
    Images: MockComp,
    Layer: MockComp,
    Marker: MockComp,
    ViewAnnotation: MockComp,
    Callout: MockComp,
    UserLocation: MockComp,
    NativeUserLocation: MockComp,
  };
});
