import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { SvgXml } from 'react-native-svg';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { body, din, dinC, F } from '../theme/typography';
import { Ico } from './Icon';
import { SignBox } from './SignBox';
import { useT } from '../lib/i18n';
import { useActs } from '../world/store';

export { SignBox };
export { Ico, AppleGlyph } from './Icon';
export { CarArt } from './CarArt';
export { Mascot } from './Mascot';

// ------------------------------------------------------------------ text helpers
/** Bold run inside body copy (the web design's <b>). */
export const B = ({ children, color, style }) => <Text style={[{ fontFamily: F.bodySemi }, color ? { color } : null, style]}>{children}</Text>;

/** A string with \n line breaks, as one Text-compatible string. */
export const Lines = ({ children }) => <>{String(children)}</>;

// ------------------------------------------------------------------ screen skeleton
export function Gantry({ left, right, back, onBack }) {
  const t = useT();
  const acts = useActs();
  return (
    <View style={{ backgroundColor: C.blue, minHeight: ms(56), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: s(20), paddingBottom: bw(3), gap: s(12) }}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0 }}>
        {back && (
          <Pressable onPress={onBack ?? (() => acts.back())} accessibilityRole="button" accessibilityLabel={t('Back', 'Zurück')} hitSlop={6}
            style={{ width: s(44), height: s(44), marginLeft: -s(14), marginRight: s(2), alignItems: 'center', justifyContent: 'center' }}>
            <Ico n="back" s={20} c="#fff" w={3} />
          </Pressable>
        )}
        <Text numberOfLines={1} style={[din(16, 2, '#fff'), { flexShrink: 1 }]}>{left}</Text>
      </View>
      {right !== undefined && (
        typeof right === 'string' || typeof right === 'number'
          ? <Text numberOfLines={1} style={[din(12, 2, '#fff'), { opacity: 0.92, textAlign: 'right' }]}>{right}</Text>
          : <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(8) }}>{right}</View>
      )}
      {/* the white line along the bottom edge of the gantry */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: bw(3), backgroundColor: '#fff' }} />
    </View>
  );
}

/** One screen: safe area, gantry, scrolling content, an optional pinned foot. */
export function Screen({ left, right, back, onBack, foot, children, pad0, noGantry, flush, refreshControl }) {
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.screen }}>
      {!noGantry && <Gantry left={left} right={right} back={back} onBack={onBack} />}
      <View style={{ flex: 1, minHeight: 0 }}>
        {flush ? (
          <View style={{ flex: 1, overflow: 'hidden' }}>{children}</View>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1, paddingHorizontal: s(18), paddingTop: pad0 ? 0 : vs(16), paddingBottom: foot ? vs(24) : vs(30) + insets.bottom, gap: ms(14) }}
            showsVerticalScrollIndicator={false}
            refreshControl={refreshControl}
            bounces={Boolean(refreshControl)}
            overScrollMode="never"
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        )}
        {foot ? (
          <View style={{ paddingHorizontal: s(18), paddingTop: vs(10), paddingBottom: insets.bottom + vs(16), gap: ms(10), backgroundColor: C.screen }}>{foot}</View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

// ------------------------------------------------------------------ buttons and lines
export function Btn({ kind = 'blue', icon, children, onPress, disabled, style, label }) {
  const common = { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(12), paddingHorizontal: s(18), width: '100%' };
  if (kind === 'blue') {
    return (
      <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}>
        {({ pressed }) => (
          <SignBox fill={disabled ? C.greyLt : pressed ? C.blueDeep : C.blue} inset={3} ring={2} radius={10}
            style={[common, { minHeight: ms(62) }, pressed && { transform: [{ scale: 0.985 }] }, style]}>
            <Text style={[din(17, 2, '#fff'), { textAlign: 'center', flexShrink: 1 }]}>{children}</Text>
            {icon}
          </SignBox>
        )}
      </Pressable>
    );
  }
  if (kind === 'outline') {
    return (
      <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
        style={({ pressed }) => [
          common,
          {
            minHeight: ms(60),
            backgroundColor: disabled ? C.bg : pressed ? C.pressBlue : '#fff',
            borderWidth: bw(3),
            borderColor: disabled ? C.line : C.blue,
            borderRadius: ms(10, 0.4),
          },
          !disabled && pressed && { transform: [{ scale: 0.985 }] },
          style,
        ]}>
        {typeof children === 'string'
          ? <Text style={[body(16.5, disabled ? C.greyLt : C.blue, { fontFamily: F.bodyMedium, textAlign: 'center', flexShrink: 1 })]}>{children}</Text>
          : children}
      </Pressable>
    );
  }
  // cancel
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [common, { gap: s(10), minHeight: ms(56), backgroundColor: pressed ? C.pressRed : '#fff', borderWidth: bw(3), borderColor: C.red, borderRadius: ms(10, 0.4) }, pressed && { transform: [{ scale: 0.985 }] }, style]}>
      <Text style={[din(15, 2, C.red), { textAlign: 'center', flexShrink: 1 }]}>{children}</Text>
      {icon}
    </Pressable>
  );
}

/** The inline content of an outline button: text in blue, optionally with a glyph before it. */
export const BtnText = ({ children, glyph }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    {glyph}
    <Text style={body(16.5, C.blue, { fontFamily: F.bodyMedium })}>{children}</Text>
  </View>
);

export const ArrowR = ({ s: size = 22 }) => <Ico n="arrow" s={size} c="#fff" w={3} />;

export function TextLink({ children, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" style={{ minHeight: ms(44), width: '100%', alignItems: 'center', justifyContent: 'center', padding: s(8) }}>
      <Text style={[body(14, C.blue), { textDecorationLine: 'underline', textAlign: 'center' }]}>{children}</Text>
    </Pressable>
  );
}

export const Micro = ({ children, style }) => (
  <Text style={[body(12.5, C.greyLt, { textAlign: 'center', letterSpacing: 0.3, lineHeight: rf(12.5) * 1.4 }), style]}>{children}</Text>
);

/** A small underlined link inside a Micro line. */
export const MicroLink = ({ children, onPress }) => (
  <Text onPress={onPress} style={{ textDecorationLine: 'underline' }} suppressHighlighting accessibilityRole="link">{children}</Text>
);

export const Lede = ({ children, size = 16, center, style }) => (
  <Text style={[body(size, C.grey, { lineHeight: rf(size) * 1.5 }), center && { textAlign: 'center' }, style]}>{children}</Text>
);

export const Title = ({ children, size = 39, style }) => (
  <Text style={[dinC(size, 1, C.ink, { textTransform: 'uppercase', textAlign: 'center', lineHeight: rf(size) * 1.06 }), style]}>{children}</Text>
);

export const Lbl = ({ children, style }) => <Text style={[din(11, 2, C.grey), style]}>{children}</Text>;
export const Caps = ({ children, size = 12, spacing = 1.6, color = C.ink, style }) => <Text style={[din(size, spacing, color), style]}>{children}</Text>;

export const Human = ({ children }) => (
  <Text style={body(15.5, C.ink, { lineHeight: rf(15.5) * 1.55, textAlign: 'center' })}>{children}</Text>
);

// ------------------------------------------------------------------ plaques
export const Plaque = ({ children, quiet, style }) => (
  <View style={[{ backgroundColor: '#fff', borderWidth: bw(3), borderColor: quiet ? C.line : C.blue, borderRadius: ms(10, 0.4), paddingVertical: vs(16), paddingHorizontal: s(18) }, style]}>{children}</View>
);

export const Strip = ({ children, ghost }) => (
  <View style={[{ borderRadius: ms(8, 0.4), paddingVertical: vs(8), paddingHorizontal: s(14), alignItems: 'center' },
    ghost ? { backgroundColor: '#fff', borderWidth: bw(2), borderColor: C.line } : { backgroundColor: C.blue }]}>
    <Text style={[din(11, 1.8, ghost ? C.grey : '#fff'), { textAlign: 'center', lineHeight: rf(11) * 1.35 }]}>{children}</Text>
  </View>
);

export function Notice({ children, icon = 'info', tone = C.blue }) {
  return (
    <View style={{ flexDirection: 'row', gap: s(12), alignItems: 'flex-start', backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.line, borderRadius: ms(10, 0.4), paddingVertical: vs(13), paddingHorizontal: s(15) }}>
      <Ico n={icon} s={22} c={tone} style={{ marginTop: 1 }} />
      <Text style={[body(13.5, C.grey, { lineHeight: rf(13.5) * 1.45 }), { flex: 1 }]}>{children}</Text>
    </View>
  );
}

export const GonePlaque = ({ top, line }) => (
  <View style={{ backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.red, borderRadius: ms(10, 0.4), paddingVertical: vs(16), paddingHorizontal: s(18), alignItems: 'center' }}>
    <Text style={[din(15, 2.5, C.red), { textAlign: 'center' }]}>{top}</Text>
    <Text style={[body(14, C.grey, { lineHeight: rf(14) * 1.45, textAlign: 'center' }), { marginTop: 8 }]}>{line}</Text>
  </View>
);

export const AmberPlaque = ({ top, line, time }) => (
  <View style={{ backgroundColor: C.amber, borderWidth: bw(3), borderColor: C.ink, borderRadius: ms(10, 0.4), paddingTop: vs(18), paddingBottom: vs(20), paddingHorizontal: s(18), alignItems: 'center' }}>
    <Text style={[din(15, 2.5, C.ink), { textAlign: 'center' }]}>{top}</Text>
    <View style={{ height: bw(2.5), backgroundColor: C.ink, marginVertical: vs(12), marginHorizontal: s(26), borderRadius: 2, alignSelf: 'stretch' }} />
    <Text style={[body(14.5, C.ink, { lineHeight: rf(14.5) * 1.45, textAlign: 'center' })]}>{line}</Text>
    <Text style={[dinC(64, 1, C.ink, { lineHeight: rf(64) }), { marginTop: 6 }]}>{time}</Text>
  </View>
);

export const ExitPlaque = ({ top, street, sub }) => (
  <SignBox fill={C.green} inset={4} ring={4} radius={12} style={{ paddingTop: vs(26), paddingBottom: vs(24), paddingHorizontal: s(20), alignItems: 'center' }}>
    <Text style={[dinC(46, 2, '#fff', { lineHeight: rf(46), textTransform: 'uppercase' }), { textAlign: 'center' }]}>{top}</Text>
    <View style={{ height: bw(3), backgroundColor: '#fff', opacity: 0.9, marginVertical: vs(16), marginHorizontal: s(34), borderRadius: 2, alignSelf: 'stretch' }} />
    <Text style={[din(20, 2, '#fff'), { textAlign: 'center' }]}>{street}</Text>
    {sub ? <Text style={[din(12.5, 2.4, '#fff', { lineHeight: rf(12.5) * 1.35 }), { textAlign: 'center', marginTop: 10, opacity: 0.92 }]}>{sub}</Text> : null}
  </SignBox>
);

export const ConfirmRow = ({ icon = 'check', children }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(12), backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.green, borderRadius: ms(10, 0.4), paddingVertical: vs(12), paddingHorizontal: s(15) }}>
    <Ico n={icon} s={24} c={C.green} w={3.2} />
    <Text style={[body(14.5, C.ink, { lineHeight: rf(14.5) * 1.4 }), { flex: 1 }]}>{children}</Text>
  </View>
);

// ------------------------------------------------------------------ P signs
const P_SIZES = {
  big: { box: 168, r: 28, font: 104, inset: 5, ring: 5 },
  mid: { box: 76, r: 14, font: 46, inset: 4, ring: 4 },
};
export function PSign({ size = 'mid', green, ghost, children = 'P', box }) {
  const d = P_SIZES[size];
  const dim = s(box ?? d.box);
  const common = { width: dim, height: dim, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' };
  const letter = (color) => <Text style={din(d.font, 0, color, { textTransform: 'none', lineHeight: rf(d.font) * 1.05, textAlign: 'center' })}>{children}</Text>;
  if (ghost) {
    return (
      <View style={[common, { backgroundColor: '#fff', borderWidth: bw(4), borderColor: C.line, borderRadius: ms(d.r) }]}>{letter(C.line)}</View>
    );
  }
  return (
    <SignBox fill={green ? C.green : C.blue} inset={d.inset} ring={d.ring} radius={d.r} style={common}>{letter('#fff')}</SignBox>
  );
}

/** The small P badge in a location plaque (34 px). */
export const MiniP = () => (
  <SignBox fill={C.blue} inset={2} ring={2} radius={7} style={{ width: s(34), height: s(34), alignItems: 'center', justifyContent: 'center' }}>
    <Text style={din(20, 0, '#fff', { textTransform: 'none', lineHeight: rf(20) * 1.05 })}>P</Text>
  </SignBox>
);

/** A pulsing opacity (the green "fresh" dot). */
function usePulse(on) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!on) { v.setValue(1); return undefined; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 0.35, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(v, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [on, v]);
  return v;
}

export function RowBadge({ dot, pulse }) {
  const op = usePulse(!!pulse);
  const size = s(46);
  return (
    <View style={{ width: size, height: size }}>
      <SignBox fill={C.blue} inset={2} ring={2} radius={9} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={din(26, 0, '#fff', { textTransform: 'none', lineHeight: rf(26) * 1.05 })}>P</Text>
      </SignBox>
      {dot ? <Animated.View style={{ position: 'absolute', top: -s(6), right: -s(6), width: s(15), height: s(15), borderRadius: s(8), backgroundColor: C.green, borderWidth: bw(2.5), borderColor: '#fff', opacity: op }} /> : null}
    </View>
  );
}

const TIER_COLOR = { g1: C.green, g2: C.green, g3: C.grey };
export function SignRow({ street, sub, tier, num, lbl, dot, pulse, onPress, tight, stale, hideArrow, plain }) {
  const inner = (
    <>
      <RowBadge dot={dot} pulse={pulse} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={din(16, 1, C.ink, { lineHeight: rf(16) * 1.14 })}>{street}</Text>
        <Text style={[din(11.5, 1.2, C.grey), { marginTop: 3 }]} numberOfLines={1}>{sub}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', paddingRight: 2 }}>
        <Text style={din(10, 2, C.greyLt)}>{lbl}</Text>
        {num !== undefined && num !== null ? (
          <Text style={[dinC(34, 0.5, TIER_COLOR[tier] ?? C.ink, { lineHeight: rf(34) }), { marginTop: 2, opacity: tier === 'g2' ? 0.72 : 1 }]}>{num}</Text>
        ) : null}
      </View>
      {!hideArrow && onPress ? <Ico n="chevron" s={18} c={C.greyLt} w={3} /> : null}
    </>
  );
  const base = { flexDirection: 'row', alignItems: 'center', gap: s(14), paddingVertical: vs(12), paddingHorizontal: s(14), width: '100%', borderWidth: bw(3), borderRadius: ms(10, 0.4), borderColor: stale || tight ? C.line : C.blue, backgroundColor: tight ? C.bg : '#fff' };
  if (!onPress) return <View style={base}>{inner}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [base, pressed && { backgroundColor: C.pressRow, transform: [{ scale: 0.99 }] }]}>
      {inner}
    </Pressable>
  );
}

// ------------------------------------------------------------------ stats and counts
export function Stat({ lbl, num, sub, green }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.blue, borderRadius: ms(10, 0.4), paddingTop: vs(10), paddingBottom: vs(12), paddingHorizontal: s(8), alignItems: 'center', minWidth: 0 }}>
      <Text style={[din(10, 1.8, C.grey), { textAlign: 'center' }]}>{lbl}</Text>
      <Text style={[dinC(34, 0, green ? C.green : C.ink, { lineHeight: rf(34) * 1.05 }), { marginTop: 4 }]}>{num}</Text>
      {sub ? <Text style={[din(9.5, 1.2, C.greyLt), { marginTop: 3, textAlign: 'center' }]}>{sub}</Text> : null}
    </View>
  );
}
export const StatRow = ({ children }) => <View style={{ flexDirection: 'row', gap: s(10) }}>{children}</View>;

export function CountSign({ tone, num, label }) {
  return (
    <SignBox fill={tone === 'green' ? C.green : C.blue} inset={3} ring={3} radius={10}
      style={{ flex: 1, alignItems: 'center', paddingTop: vs(18), paddingBottom: vs(16), paddingHorizontal: s(10), minWidth: 0 }}>
      {num}
      <Text style={[din(11, 2, '#fff'), { marginTop: 8, opacity: 0.94, textAlign: 'center' }]}>{label}</Text>
    </SignBox>
  );
}
export const CountRow = ({ children }) => <View style={{ flexDirection: 'row', gap: s(12) }}>{children}</View>;

/** Counts up to a number once, calmly. */
export function CountUp({ to, from = 0, style }) {
  const [v, setV] = useState(from);
  useEffect(() => {
    let raf = 0;
    const t0 = Date.now();
    const dur = 900;
    const step = () => {
      const u = Math.min(1, (Date.now() - t0) / dur);
      const e = 1 - Math.pow(1 - u, 3);
      setV(Math.round(from + (to - from) * e));
      if (u < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, from]);
  return <Text style={style}>{v}</Text>;
}

// ------------------------------------------------------------------ big P (the one-tap button)
export function MegaP({ green, caption, onPress, fit, disabled }) {
  const fill = disabled ? C.greyLt : green ? C.green : C.blue;
  const inner = (
    <>
      <Text style={din(180, 0, '#fff', { textTransform: 'none', lineHeight: rf(180) * 1.02, textAlign: 'center' })}>P</Text>
      <Text style={[din(19, 4, '#fff'), { marginTop: 6, paddingHorizontal: s(14), textAlign: 'center' }]}>{caption}</Text>
    </>
  );
  const box = [{ alignItems: 'center', justifyContent: 'center', width: '100%' }, fit ? { flex: 1, minHeight: vs(220), maxHeight: vs(400) } : { height: vs(400) }];
  if (!onPress) return <SignBox fill={fill} inset={5} ring={6} radius={30} style={box}>{inner}</SignBox>;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={[fit ? { flex: 1, minHeight: vs(220), maxHeight: vs(400) } : null]}>
      {({ pressed }) => (
        <SignBox fill={fill} inset={5} ring={6} radius={30} style={[{ alignItems: 'center', justifyContent: 'center', width: '100%', flex: fit ? 1 : undefined, height: fit ? undefined : vs(400) }, !disabled && pressed && { transform: [{ scale: 0.985 }] }]}>
          {inner}
        </SignBox>
      )}
    </Pressable>
  );
}

// ------------------------------------------------------------------ the chevron ribbon
const RIBBON_XML = (() => {
  let p = '';
  for (let i = 0; i < 24; i += 1) p += `<path d="M${i * 28 + 8} 7l8 8-8 8" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="square" opacity="0.9"/>`;
  return `<svg viewBox="0 0 700 30" xmlns="http://www.w3.org/2000/svg">${p}</svg>`;
})();

export function Ribbon() {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(x, { toValue: -28, duration: 900, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [x]);
  const h = vs(30);
  return (
    <View style={{ height: h, backgroundColor: C.blue, borderRadius: ms(8, 0.4), overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={{ transform: [{ translateX: x }], width: (700 * h) / 30, height: h }}>
        <SvgXml xml={RIBBON_XML} width={(700 * h) / 30} height={h} />
      </Animated.View>
    </View>
  );
}

// ------------------------------------------------------------------ pulsing ring behind the big P
export function PulseRing({ size, radius }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(a, { toValue: 1, duration: 2000, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [a]);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', width: size, height: size, borderRadius: radius, borderWidth: bw(3), borderColor: C.blue,
      opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0] }),
      transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.7] }) }],
    }} />
  );
}

// ------------------------------------------------------------------ segmented controls
export function Seg({ value, opts, onChange, label, style }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[{ flexDirection: 'row', gap: s(7) }, style]}>
      {opts.map(([v, text]) => {
        const on = value === v;
        const inner = <Text style={din(12, 1.4, on ? '#fff' : C.grey, { textAlign: 'center' })}>{text}</Text>;
        const box = { minWidth: s(44), minHeight: s(44), paddingHorizontal: s(10), alignItems: 'center', justifyContent: 'center' };
        return (
          <Pressable key={String(v)} onPress={() => onChange(v)} accessibilityRole="radio" accessibilityState={{ checked: on }}>
            {({ pressed }) => on ? (
              <SignBox fill={C.blue} inset={2} ring={2} radius={8} style={[box, pressed && { transform: [{ scale: 0.96 }] }]}>{inner}</SignBox>
            ) : (
              <View style={[box, { backgroundColor: '#fff', borderWidth: bw(2), borderColor: C.line, borderRadius: ms(8, 0.4) }, pressed && { transform: [{ scale: 0.96 }] }]}>{inner}</View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Toggle({ on, onChange, label }) {
  const t = useT();
  return <Seg label={label} value={on} opts={[[true, t('On', 'An')], [false, t('Off', 'Aus')]]} onChange={onChange} />;
}

// ------------------------------------------------------------------ the weekday evening chart
export function OpeningsChart({ data, nowIdx, peakIdx, nowLabel, peakLabel }) {
  const W = 330, H = 118, base = 96, bw_ = 13;
  const gap = (W - 8 - data.length * bw_) / (data.length - 1);
  const max = Math.max(...data);
  const x = (i) => 4 + i * (bw_ + gap);
  const nowX = Math.max(2, x(nowIdx) + bw_ / 2 - 22);
  return (
    <View style={{ width: '100%', aspectRatio: W / H }} accessible accessibilityLabel={`${nowLabel}, ${peakLabel}`}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
        {data.map((v, i) => {
          const h = Math.max(3, (v / max) * 62);
          const peak = i === peakIdx;
          return <Rect key={i} x={x(i)} y={base - h} width={bw_} height={h} rx={2} fill={peak ? C.amber : C.barMuted} stroke={peak ? C.ink : 'none'} strokeWidth={peak ? 2 : 0} />;
        })}
        <Line x1={4} x2={W - 4} y1={base + 1} y2={base + 1} stroke={C.line} strokeWidth={2} />
        <Line x1={x(nowIdx) + bw_ / 2} x2={x(nowIdx) + bw_ / 2} y1={10} y2={base + 1} stroke={C.blue} strokeWidth={3} />
        <Rect x={nowX} y={0} width={44} height={16} rx={3} fill={C.blue} />
        <SvgText x={nowX + 22} y={12} textAnchor="middle" fill="#fff" fontFamily={F.din} fontSize={10} letterSpacing={1.2}>{nowLabel}</SvgText>
        <SvgText x={Math.min(W - 24, Math.max(24, x(peakIdx) + bw_ / 2))} y={base + 17} textAnchor="middle" fill={C.ink} fontFamily={F.din} fontSize={11} letterSpacing={1.2}>{peakLabel}</SvgText>
      </Svg>
    </View>
  );
}

// ------------------------------------------------------------------ rows used in lists
export function PlaceRow({ icon, name, sub, fact, factStrong, none, quiet, onPress, disabled, chevron = true }) {
  const base = { flexDirection: 'row', alignItems: 'center', gap: s(14), paddingVertical: vs(13), paddingHorizontal: s(14), width: '100%', backgroundColor: '#fff', borderWidth: bw(3), borderColor: quiet ? C.line : C.blue, borderRadius: ms(10, 0.4) };
  const inner = (
    <>
      <SignBox fill={quiet ? C.greyLt : C.blue} inset={2} ring={2} radius={9} style={{ width: s(44), height: s(44), alignItems: 'center', justifyContent: 'center' }}>
        <Ico n={icon} s={22} c="#fff" w={2.6} />
      </SignBox>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={din(17, 1.2, C.ink)} numberOfLines={2}>{name}</Text>
        <Text style={[din(11.5, 1.5, C.grey, { lineHeight: rf(11.5) * 1.35 }), { marginTop: 3 }]}>{sub}</Text>
      </View>
      {fact ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[din(11, 1.6, none ? C.greyLt : C.green), { textAlign: 'right' }]}>{fact}</Text>
          {factStrong !== undefined ? <Text style={dinC(28, 0, C.green, { lineHeight: rf(28) })}>{factStrong}</Text> : null}
        </View>
      ) : null}
      {chevron ? <Ico n="chevron" s={18} c={C.greyLt} w={3} /> : null}
    </>
  );
  if (!onPress) return <View style={base}>{inner}</View>;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [base, pressed && { backgroundColor: C.pressRow, transform: [{ scale: 0.99 }] }]}>
      {inner}
    </Pressable>
  );
}

export function ReasonRow({ title, desc, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: s(12), minHeight: ms(62), backgroundColor: pressed ? C.pressRow : '#fff', borderWidth: bw(3), borderColor: C.blue, borderRadius: ms(10, 0.4), paddingVertical: vs(13), paddingHorizontal: s(15) }, pressed && { transform: [{ scale: 0.99 }] }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={din(15, 1.4, C.ink)}>{title}</Text>
        <Text style={[body(13, C.grey, { lineHeight: rf(13) * 1.4 }), { marginTop: 3 }]}>{desc}</Text>
      </View>
      <Ico n="chevron" s={18} c={C.greyLt} w={3} />
    </Pressable>
  );
}

/** Settings row: title + hint on the left, a control on the right. */
export function SetRow({ title, hint, children, first, onPress, chevron }) {
  const inner = (
    <>
      <View style={{ flex: 1, flexBasis: s(104), minWidth: s(104) }}>
        <Text style={din(13, 1.6, C.ink)}>{title}</Text>
        <Text style={[body(12, C.grey, { lineHeight: rf(12) * 1.4 }), { marginTop: 3 }]}>{hint}</Text>
      </View>
      {chevron ? <Ico n="chevron" s={18} c={C.greyLt} w={3} /> : children}
    </>
  );
  const base = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: s(12), paddingVertical: vs(12), borderTopWidth: first ? 0 : bw(2), borderTopColor: C.line, width: '100%' };
  if (onPress) return <Pressable onPress={onPress} style={[base, { flexWrap: 'nowrap' }]} accessibilityRole="button">{inner}</Pressable>;
  return <View style={base}>{inner}</View>;
}

/** Page dots of the first run. */
export const Dots = ({ n, of = 9 }) => (
  <View style={{ flexDirection: 'row', gap: s(8), justifyContent: 'center', alignItems: 'center' }} accessibilityLabel={`${n} / ${of}`}>
    {Array.from({ length: of }, (_, i) => (
      <View key={i} style={{ height: s(9), width: i === n - 1 ? s(26) : s(9), borderRadius: s(5), backgroundColor: i === n - 1 ? C.blue : C.line }} />
    ))}
  </View>
);

export const Tbl = ({ children }) => (
  <View style={{ backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.line, borderRadius: ms(10, 0.4), overflow: 'hidden' }}>{children}</View>
);
export const TblRow = ({ first, children, onPress }) => {
  const st = { flexDirection: 'row', alignItems: 'center', gap: s(12), paddingVertical: vs(12), paddingHorizontal: s(14), borderTopWidth: first ? 0 : bw(2), borderTopColor: C.line };
  return onPress ? <Pressable onPress={onPress} style={st}>{children}</Pressable> : <View style={st}>{children}</View>;
};

export const RowList = ({ children }) => <View style={{ gap: ms(10) }}>{children}</View>;
