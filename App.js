import React, { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Root from './src/phone/Root';
import { tick } from './src/world/store';

export default function App() {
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
