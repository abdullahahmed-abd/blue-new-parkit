import { connectPush } from './src/services/push';
import React, { useEffect } from 'react';
import { AppState, Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Root from './src/phone/Root';
import { actions, tick, useStore } from './src/world/store';

export default function App() {
  // Restore persisted guest/registered session on startup (or wipe if reinstalled)
  useEffect(() => {
    actions.bootstrap('A');
  }, []);

  const identity = useStore(({phones:{A:ph}}) => ph.bootstrapped && ph.auth !== 'none'
    ? JSON.stringify([ph.auth,ph.userId,ph.authRevision]) : null);
  useEffect(() => {
    if (!identity) return;
    actions.alerts.sync();
    const push = connectPush(actions.alerts, (enabled, reason) => {
      const ph = useStore.getState().phones.A;
      actions.patch('A',{perms:{...ph.perms,notif:enabled?'on':reason}});
      }, () => actions.navigateAlert('A'));
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') {
        actions.alerts.sync();
        push.refresh();
      }
    });
    return () => {
      listener.remove();
      push.dispose();
      actions.alerts.reset();
    };
  },[identity]);

  // Refresh live GPS cleanly whenever app returns from background
  useEffect(() => {
    let prev = AppState.currentState;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (prev?.match(/inactive|background/) && nextState === 'active') {
        const ph = useStore.getState().phones.A;
        if (ph?.bootstrapped && ph.auth !== 'none') {
          actions.refreshLocation('A');
        }
      }
      prev = nextState;
    });
    return () => sub.remove();
  }, []);

  // Listen for Google OAuth deep-link callbacks (`parkit://login-success` / `parkit://login-failure`)
  useEffect(() => {
    Linking.getInitialURL().then((url) => {
      if (url) actions.handleAuthDeepLink('A', url);
    }).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (url) actions.handleAuthDeepLink('A', url);
    });
    return () => sub.remove();
  }, []);

  // the demo world moves on its own: other drivers free and take spaces
  useEffect(() => {
    const h = setInterval(tick, 500);
    return () => clearInterval(h);
  }, []);
  return (
    <SafeAreaProvider>
      <Root />
    </SafeAreaProvider>
  );
}
