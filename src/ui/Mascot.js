import React, { memo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { MASCOT_XML } from '../assets/mascotXml';
import { s as sc } from '../theme/responsive';

// the viewBox of every pose is -30 -20 1200 1610: a fixed ratio
const RATIO = 1610 / 1200;

/** The meerkat. One per screen, on white or on #F1F3F6 only. `w` is the width in design px. */
function MascotBase({ pose, w = 120, label }) {
  const width = sc(w);
  return (
    <View style={{ alignSelf: 'center' }} accessible={!!label} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label}>
      <SvgXml xml={MASCOT_XML[pose]} width={width} height={width * RATIO} />
    </View>
  );
}
export const Mascot = memo(MascotBase);
