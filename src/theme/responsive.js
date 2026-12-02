// Responsive helpers.
//
// The design (flow board / Signalblau) was drawn on a 393 x 852 phone. react-native-size-matters uses its own
// guideline of 350 x 680, so every helper first converts a design pixel into "size-matters pixels"; on a 393 x 852
// phone the result is exactly the design pixel, on smaller / bigger phones it follows the screen.
//
//   s(px)   scale          width based  (paddings, widths, radii, icon sizes)
//   vs(px)  verticalScale  height based (hero heights, map heights, big vertical gaps)
//   ms(px)  moderateScale  eased        (borders, small gaps: grow slowly)
//   rf(px)  RFValue        font sizes   (clamped so text never explodes on tall phones or tablets)
import { scale, verticalScale, moderateScale } from 'react-native-size-matters';
import { RFValue } from 'react-native-responsive-fontsize';

export const DESIGN_W = 393;
export const DESIGN_H = 852;
const W_NORM = 350 / DESIGN_W; // size-matters guideline width / design width
const H_NORM = 680 / DESIGN_H; // size-matters guideline height / design height
const RF_REF_H = 774; // what RFValue sees on the design phone (852 minus the 78 px safe area it assumes)

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const half = (v) => Math.round(v * 2) / 2;

export const s = (px) => half(clamp(scale(px * W_NORM), px * 0.8, px * 1.4));
export const vs = (px) => half(clamp(verticalScale(px * H_NORM), px * 0.8, px * 1.25));
export const ms = (px, factor = 0.5) => half(moderateScale(px * W_NORM, factor));
export const rf = (px) => half(clamp(RFValue(px, RF_REF_H), px * 0.86, px * 1.16));

// borders: they should stay crisp, so they hardly grow
export const bw = (px) => half(moderateScale(px * W_NORM, 0.25));
