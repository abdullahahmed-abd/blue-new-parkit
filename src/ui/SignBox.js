import React from 'react';
import { View } from 'react-native';
import { bw, ms } from '../theme/responsive';

/**
 * The Signalblau "sign": a filled block with a white ring inside it.
 * CSS: box-shadow: inset 0 0 0 {inset}px fill, inset 0 0 0 {inset+ring}px white.
 * React Native has no inset shadows, so the ring is a bordered, absolutely placed child.
 */
export function SignBox({ fill, inset = 3, ring = 2, radius = 10, ringColor = '#FFFFFF', style, children, ...rest }) {
  const r = ms(radius, 0.4);
  const i = bw(inset);
  return (
    <View {...rest} style={[{ backgroundColor: fill, borderRadius: r }, style]}>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: i, left: i, right: i, bottom: i, borderRadius: Math.max(0, r - i), borderWidth: bw(ring), borderColor: ringColor }}
      />
      {children}
    </View>
  );
}
