import React, { memo } from 'react';
import { SvgXml } from 'react-native-svg';
import { s as sc } from '../theme/responsive';

// 24 grid, bold, square ends: the road-sign hand (same paths as the web design)
const P = {
  arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  pin: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  locate: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.8" fill="CUR"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  bell: '<path d="M6 17v-6a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21h4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.5l3.5 2"/>',
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  briefcase: '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>',
  gym: '<path d="M3 9v6M6 7v10M18 7v10M21 9v6M6 12h12"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v6M12 7.5v.4"/>',
  wifiOff: '<path d="M3 9a14 14 0 0 1 18 0M6 12.5a9.5 9.5 0 0 1 12 0M9.2 16a4.7 4.7 0 0 1 5.6 0"/><circle cx="12" cy="19" r="1" fill="CUR"/><path d="M4 4l16 16"/>',
  walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M13 8l-2.5 5 3 3 .5 5M10.5 13l-3 1.5M13 8l3 3 3 .5M13.5 16l-3.5 5"/>',
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-4 3.5-6 7-6s6.2 2 7 6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  list: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/>',
  motion: '<path d="M3 13h4l2-5 4 10 2-5h6"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  out: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',
  lock: '<rect x="5" y="11" width="14" height="9"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  flag: '<path d="M6 21V4M6 5h12l-2.5 4L18 13H6"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  turnR: '<path d="M6 20v-8a4 4 0 0 1 4-4h8M13 3l5 5-5 5"/>',
  turnL: '<path d="M18 20v-8a4 4 0 0 0-4-4H6M11 3L6 8l5 5"/>',
  straight: '<path d="M12 21V5M6 11l6-6 6 6"/>',
  speaker: '<path d="M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
};

const cache = new Map();
const xmlFor = (n, c, w) => {
  const key = n + '|' + c + '|' + w;
  let x = cache.get(key);
  if (!x) {
    x = `<svg viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="square" stroke-linejoin="miter">${(P[n] || '').replace(/CUR/g, c)}</svg>`;
    cache.set(key, x);
  }
  return x;
};

/** Ico: n = icon name, s = size in design px (scaled), c = colour, w = stroke width in the 24 grid. */
function IcoBase({ n, s = 22, c = '#000', w = 2.6, style }) {
  const size = sc(s);
  return <SvgXml xml={xmlFor(n, c, w)} width={size} height={size} style={style} />;
}
export const Ico = memo(IcoBase);

const APPLE =
  '<svg viewBox="0 0 24 24" fill="CUR"><path d="M16.4 12.7c0-2.2 1.8-3.2 1.9-3.3-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.6.8-3.3.8s-1.7-.8-2.8-.8c-1.4 0-2.8.8-3.5 2.1-1.5 2.6-.4 6.5 1.1 8.6.7 1 1.6 2.2 2.7 2.1 1.1 0 1.5-.7 2.8-.7s1.7.7 2.8.7c1.2 0 1.9-1 2.6-2.1.8-1.2 1.2-2.3 1.2-2.4-.1 0-2.3-.9-2.3-3.3zM14.3 6.3c.6-.7 1-1.7.9-2.6-.9 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.5 1 .1 1.9-.5 2.5-1.2z"/></svg>';
export function AppleGlyph({ s = 22, c = '#0A4C9B', style }) {
  const size = sc(s);
  return <SvgXml xml={APPLE.replace('CUR', c)} width={size} height={size} style={style} />;
}
