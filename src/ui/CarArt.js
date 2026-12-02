import React, { memo } from 'react';
import { SvgXml } from 'react-native-svg';
import { carById } from './cars';
import { s as sc } from '../theme/responsive';

const cache = new Map();
/** A car drawing on the 160 x 64 grid. `h` is the height in design px, the width follows its container. */
function CarArtBase({ id, h = 58, tier = 'card', color = '#000', style }) {
  const key = id + tier + color;
  let xml = cache.get(key);
  if (!xml) {
    const c = carById(id);
    const inner = (tier === 'card' ? c.card : c.small).replace(/currentColor/g, color);
    xml = `<svg viewBox="0 0 160 64" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
    cache.set(key, xml);
  }
  return <SvgXml xml={xml} width="100%" height={sc(h)} preserveAspectRatio="xMidYMid meet" style={style} />;
}
export const CarArt = memo(CarArtBase);
