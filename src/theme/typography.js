import { C } from './colors';
import { rf, ms } from './responsive';

// Font files live in assets/fonts (linked with `npx react-native-asset`). The names are the PostScript names,
// which are the same on iOS and Android.
//   --din    (DIN Alternate look-alike)  -> Barlow Bold
//   --din-c  (DIN Condensed look-alike)  -> Barlow Condensed Bold
//   --body   (Helvetica Neue look-alike) -> Inter
export const F = {
  din: 'Barlow-Bold',
  dinC: 'BarlowCondensed-Bold',
  body: 'Inter-Regular',
  bodyMedium: 'Inter-Medium',
  bodySemi: 'Inter-SemiBold',
  bodyBold: 'Inter-Bold',
};

const base = { includeFontPadding: false };

/** DIN caps: size and tracking in design px. */
export const din = (size, spacing = 0, color = C.ink, extra) => ({
  ...base,
  fontFamily: F.din,
  fontSize: rf(size),
  letterSpacing: ms(spacing, 0.3),
  textTransform: 'uppercase',
  color,
  ...extra,
});

/** DIN condensed numerals / headlines. */
export const dinC = (size, spacing = 0, color = C.ink, extra) => ({
  ...base,
  fontFamily: F.dinC,
  fontSize: rf(size),
  letterSpacing: ms(spacing, 0.3),
  color,
  ...extra,
});

/** Body copy. */
export const body = (size, color = C.ink, extra) => ({
  ...base,
  fontFamily: F.body,
  fontSize: rf(size),
  color,
  ...extra,
});
