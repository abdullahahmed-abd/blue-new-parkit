import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { LABELS, netPt, streetById } from '../world/geo';
import GROUND from '../world/ground.json';
import { YOU0, ageMin, fits, spaceKerb } from '../world/data';
import { tier } from '../lib/clock';
import { useT } from '../lib/i18n';
import { Ico } from '../ui/Icon';
import { C } from '../theme/colors';
import { bw, ms, s, vs } from '../theme/responsive';
import { din, F } from '../theme/typography';

export const ZOOMS = [0.75, 1.3, 2.8];
const HALF = { main: 8, minor: 5.5 }; // half the drawn street width, metres: the kerb a space sits on
const clampK = (k) => Math.max(0.7, Math.min(3.4, k));
// the demo lives in this box (metres); the map never wanders far from it
const PAN = { x0: -110, x1: 700, y0: -335, y1: 508 };

/** The real neighbourhood, drawn once in metres and moved as one layer (OpenStreetMap, Signalblau colours). */
const Ground = memo(function Ground({ buildings }) {
  return (
    <>
      <Path d={GROUND.green} fill="#DCE6DC" />
      {buildings ? <Path d={GROUND.building} fill="#D5DCE6" stroke="#C8D1DD" strokeWidth={0.5} strokeLinejoin="round" /> : null}
      <Path d={GROUND.path} fill="none" stroke="#fff" strokeWidth={1.2} opacity={0.6} strokeLinecap="round" />
      <Path d={GROUND.service} fill="none" stroke="#fff" strokeWidth={2.6} opacity={0.85} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={GROUND.rail} fill="none" stroke="#B9C3D1" strokeWidth={2.6} />
      <Path d={GROUND.minor} fill="none" stroke={C.casing} strokeWidth={HALF.minor * 2 + 3} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={GROUND.main} fill="none" stroke={C.casing} strokeWidth={HALF.main * 2 + 3} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={GROUND.minor} fill="none" stroke="#fff" strokeWidth={HALF.minor * 2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={GROUND.main} fill="none" stroke="#fff" strokeWidth={HALF.main * 2} strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
});

// labels: main streets first, then the most straight room; a label needs more room than its text
const LABEL_ORDER = [...LABELS].sort((a, b) => (streetById(a[0]).cls === 'main' ? 0 : 1) - (streetById(b[0]).cls === 'main' ? 0 : 1) || b[4] - a[4]);
const textW = (str) => str.length * 6.6 + 2;

function MapButton({ icon, label, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => ({ width: s(44), height: s(44), backgroundColor: pressed ? C.pressBlue : '#fff', borderWidth: bw(2), borderColor: C.blue, borderRadius: ms(8, 0.4), alignItems: 'center', justifyContent: 'center' })}>
      <Ico n={icon} s={20} c={C.blue} w={icon === 'locate' ? 2.6 : 3} />
    </Pressable>
  );
}

function YouPulse({ x, y }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(a, { toValue: 1, duration: 2000, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [a]);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', left: x - 15, top: y - 15, width: 30, height: 30, borderRadius: 15, backgroundColor: C.blue,
      opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.28, 0] }),
      transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.7] }) }],
    }} />
  );
}

export function KerbMap(p) {
  const t = useT();
  const [size, setSize] = useState({ w: 357, h: typeof p.height === 'number' ? vs(p.height) : 260 });
  const startFocus = p.focus ?? netPt(p.you ?? YOU0);
  const [view, setView] = useState({ cx: startFocus.x, cy: startFocus.y, k: ZOOMS[p.zoom ?? 1] });
  const target = useRef(view);
  const live = useRef(view);
  const [dirty, setDirty] = useState(false);
  const raf = useRef(0);
  const moved = useRef(false);
  const propsRef = useRef(p);
  propsRef.current = p;

  const onLayout = useCallback((e) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((o) => (Math.abs(o.w - width) < 1 && Math.abs(o.h - height) < 1 ? o : { w: Math.max(120, width), h: Math.max(120, height) }));
  }, []);

  const loop = useCallback(() => {
    const a = live.current, b = target.current;
    const e = 0.2;
    const n = { cx: a.cx + (b.cx - a.cx) * e, cy: a.cy + (b.cy - a.cy) * e, k: a.k + (b.k - a.k) * e };
    const done = Math.abs(b.cx - n.cx) < 0.3 && Math.abs(b.cy - n.cy) < 0.3 && Math.abs(b.k - n.k) < 0.003;
    live.current = done ? b : n;
    setView(live.current);
    raf.current = done ? 0 : requestAnimationFrame(loop);
  }, []);
  const go = useCallback((v, instant = false) => {
    target.current = v;
    if (instant) { live.current = v; setView(v); return; }
    if (!raf.current) raf.current = requestAnimationFrame(loop);
  }, [loop]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // where the map wants to look, from the props
  const fitKey = p.fit ? p.fit.map((q) => `${Math.round(q.x)},${Math.round(q.y)}`).join('|') : '';
  const focusKey = p.focus ? `${Math.round(p.focus.x)},${Math.round(p.focus.y)}` : p.you ? `${Math.round(netPt(p.you).x / 12)}` : '';
  const home = useCallback(() => {
    if (p.fit && p.fit.length) {
      // the box of the points and the whole route; at the second pass the badges and the car's label
      const frame = (k0) => {
        const pts = [...p.fit, ...(p.route?.pts ?? [])];
        if (k0) {
          for (const sp of p.spaces ?? []) {
            const kb = spaceKerb(sp), off = HALF[streetById(sp.street).cls] + 1.4 + 21 / k0;
            pts.push({ x: kb.mid.x + kb.n.x * off, y: kb.mid.y + kb.n.y * off });
          }
        }
        if (k0 && p.carAt) { const c = netPt(p.carAt.pos); pts.push({ x: c.x - 32 / k0, y: c.y - 34 / k0 }, { x: c.x + 32 / k0, y: c.y }); }
        const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const bw_ = Math.max(40, x1 - x0), bh = Math.max(40, y1 - y0);
        const padR = p.hideControls ? 40 : 92;
        const k = clampK(Math.min((size.w - 40 - padR) / bw_, (size.h - 96) / bh));
        return { cx: (x0 + x1) / 2 + (padR - 40) / 2 / k, cy: (y0 + y1) / 2 + 4 / k, k };
      };
      return frame(frame(0).k);
    }
    const f = p.focus ?? netPt(p.you ?? YOU0);
    return { cx: f.x, cy: f.y, k: ZOOMS[p.zoom ?? 1] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, focusKey, p.zoom, size.w, size.h]);
  useEffect(() => { go(home()); setDirty(false); }, [home, go]);

  const W = size.w, H = size.h, k = view.k;
  const X = (x) => (x - view.cx) * k + W / 2;
  const Y = (y) => (y - view.cy) * k + H / 2;
  const pt = (q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`;

  // gestures: pan with one finger, pinch with two; a tap stays a tap
  const gesture = useRef({ dx: 0, dy: 0, pinch: 0 });
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (e, g) => propsRef.current.interactive !== false && (Math.hypot(g.dx, g.dy) > 5 || e.nativeEvent.touches.length === 2),
    onMoveShouldSetPanResponderCapture: (e, g) => propsRef.current.interactive !== false && (Math.hypot(g.dx, g.dy) > 5 || e.nativeEvent.touches.length === 2),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { gesture.current = { dx: 0, dy: 0, pinch: 0 }; moved.current = true; },
    onPanResponderMove: (e, g) => {
      const touches = e.nativeEvent.touches;
      if (touches.length >= 2) {
        const d = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
        const prev = gesture.current.pinch;
        gesture.current.pinch = d;
        if (prev > 8) { go({ ...live.current, k: clampK(live.current.k * (d / prev)) }, true); setDirty(true); }
        gesture.current.dx = g.dx; gesture.current.dy = g.dy;
        return;
      }
      gesture.current.pinch = 0;
      const ddx = g.dx - gesture.current.dx, ddy = g.dy - gesture.current.dy;
      gesture.current.dx = g.dx; gesture.current.dy = g.dy;
      const a = live.current;
      const v = {
        ...a,
        cx: Math.max(PAN.x0, Math.min(PAN.x1, a.cx - ddx / a.k)),
        cy: Math.max(PAN.y0, Math.min(PAN.y1, a.cy - ddy / a.k)),
      };
      go(v, true); setDirty(true);
    },
    onPanResponderRelease: () => { setTimeout(() => { moved.current = false; }, 60); },
    onPanResponderTerminate: () => { setTimeout(() => { moved.current = false; }, 60); },
  }), [go]);
  const zoomBy = (f) => { go({ ...target.current, k: clampK(target.current.k * f) }); setDirty(true); };

  const sel = p.selected;
  const scaleM = [25, 50, 100, 200, 400].find((m) => m * k >= 44) ?? 400;
  const chev = [];
  if (p.route) {
    let carry = 18;
    for (const sg of p.route.segs) {
      const L = sg.len * k;
      const ang = (Math.atan2(sg.b.y - sg.a.y, sg.b.x - sg.a.x) * 180) / Math.PI;
      for (let d = carry; d < L; d += 40) {
        const u = d / L;
        chev.push({ x: X(sg.a.x + (sg.b.x - sg.a.x) * u), y: Y(sg.a.y + (sg.b.y - sg.a.y) * u), a: ang });
      }
      carry = (((carry - L) % 40) + 40) % 40 || 40;
      if (carry > 40) carry = 18;
    }
  }
  const youPt = p.you ? netPt(p.you) : null;
  const showBuildings = k >= 0.85;
  const ground = useMemo(() => <Ground buildings={showBuildings} />, [showBuildings]);

  // street labels, placed where there is room (see the web build for the reasoning)
  const labels = [];
  const blocked = [];
  if (youPt) blocked.push({ x: X(youPt.x), y: Y(youPt.y), r: 13 });
  if (p.carAt) { const c = netPt(p.carAt.pos); blocked.push({ x: X(c.x), y: Y(c.y) - 20, r: 32 }); }
  for (const sp of p.spaces ?? []) {
    const kb = spaceKerb(sp), off = HALF[streetById(sp.street).cls] + 1.4;
    blocked.push({ x: X(kb.mid.x + kb.n.x * off) + kb.n.x * 21, y: Y(kb.mid.y + kb.n.y * off) + kb.n.y * 21, r: 18 });
  }
  for (const sp of p.spaces ?? []) {
    const kb = spaceKerb(sp), off = HALF[streetById(sp.street).cls] + 1.4;
    for (const q of [kb.a, kb.mid, kb.b]) blocked.push({ x: X(q.x + kb.n.x * off), y: Y(q.y + kb.n.y * off), r: 4 });
  }
  if (!p.hideControls) blocked.push({ x: W - 28, y: 50, r: 40 });
  if (p.route) {
    for (const sg of p.route.segs) {
      const n = Math.ceil((sg.len * k) / 10);
      for (let i = 0; i <= n; i += 1) blocked.push({ x: X(sg.a.x + ((sg.b.x - sg.a.x) * i) / n), y: Y(sg.a.y + ((sg.b.y - sg.a.y) * i) / n), r: 5 });
    }
  }
  for (let i = 0; i < LABEL_ORDER.length && labels.length < 10; i += 1) {
    const [sid, x, y, a, room] = LABEL_ORDER[i];
    const name = streetById(sid).short.toUpperCase();
    const w = textW(name);
    if (room * k < w + 14) continue;
    const sx = X(x), sy = Y(y), rad = (a * Math.PI) / 180;
    const hx = (w / 2) * Math.abs(Math.cos(rad)) + 6, hy = (w / 2) * Math.abs(Math.sin(rad)) + 6;
    if (sx - hx < 4 || sx + hx > W - 4 || sy - hy < 4 || sy + hy > H - 30) continue;
    const discs = [-0.46, -0.23, 0, 0.23, 0.46].map((f) => ({ x: sx + Math.cos(rad) * w * f, y: sy + Math.sin(rad) * w * f }));
    if (discs.some((d) => blocked.some((q) => Math.hypot(q.x - d.x, q.y - d.y) < q.r + 7))) continue;
    if (labels.some((l) => l.sid === sid && Math.hypot(l.x - sx, l.y - sy) < 220)) continue;
    labels.push({ key: i, x: sx, y: sy, a, name, sid });
    for (const d of discs) blocked.push({ ...d, r: 7 });
  }

  const frameStyle = p.flush
    ? null
    : { borderWidth: bw(3), borderColor: C.blue, borderRadius: ms(10, 0.4) };

  return (
    <View
      {...responder.panHandlers}
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={p.label ?? t('Map of the streets around you', 'Karte der Straßen um dich herum')}
      style={[{ backgroundColor: C.mapBg, overflow: 'hidden' }, frameStyle, p.fill ? { flex: 1, minHeight: 0 } : { height: vs(p.height ?? 260) }, p.style]}
    >
      <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <Rect width={W} height={H} fill={C.mapBg} />
        <G transform={`translate(${(W / 2 - view.cx * k).toFixed(2)} ${(H / 2 - view.cy * k).toFixed(2)}) scale(${k.toFixed(4)})`}>{ground}</G>

        {(p.allSpaces ?? []).filter((sp) => sp.status !== 'free').map((sp) => {
          const kb = spaceKerb(sp), off = HALF[streetById(sp.street).cls] + 1.4;
          return <Line key={'t' + sp.id} x1={X(kb.a.x + kb.n.x * off)} y1={Y(kb.a.y + kb.n.y * off)} x2={X(kb.b.x + kb.n.x * off)} y2={Y(kb.b.y + kb.n.y * off)} stroke={C.casing} strokeWidth={3} opacity={0.9} />;
        })}

        {labels.map((l) => (
          <G key={l.key} transform={`translate(${l.x.toFixed(1)},${l.y.toFixed(1)}) rotate(${l.a})`}>
            <SvgText textAnchor="middle" y={3.2} fontFamily={F.din} fontSize={9.5} letterSpacing={1.5} fill="#fff" stroke="#fff" strokeWidth={3} strokeLinejoin="round">{l.name}</SvgText>
            <SvgText textAnchor="middle" y={3.2} fontFamily={F.din} fontSize={9.5} letterSpacing={1.5} fill="#7A8598">{l.name}</SvgText>
          </G>
        ))}

        {(p.spaces ?? []).map((sp) => {
          const kb = spaceKerb(sp), off = HALF[streetById(sp.street).cls] + 1.4;
          const tt = tier(ageMin(sp, p.now));
          const tight = !fits(p.car, sp);
          const col = tight || tt === 'g3' ? C.greyLt : C.green;
          const x1 = X(kb.a.x + kb.n.x * off), y1 = Y(kb.a.y + kb.n.y * off), x2 = X(kb.b.x + kb.n.x * off), y2 = Y(kb.b.y + kb.n.y * off);
          return (
            <G key={'k' + sp.id}>
              <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth={9} strokeLinecap="butt" />
              <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke={col} strokeWidth={sel === sp.id ? 7 : 5} strokeLinecap="butt" opacity={tt === 'g2' && !tight ? 0.72 : 1} strokeDasharray={tight ? '6 4' : undefined} />
            </G>
          );
        })}

        {p.route && (
          <G>
            <Polyline points={p.route.pts.map(pt).join(' ')} fill="none" stroke="#fff" strokeWidth={12} strokeLinejoin="round" strokeLinecap="round" />
            <Polyline points={p.route.pts.map(pt).join(' ')} fill="none" stroke={C.blue} strokeWidth={8} strokeLinejoin="round" strokeLinecap="round" />
            {chev.map((c, i) => <Path key={i} d="M-3 -4L2 0L-3 4" fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="square" transform={`translate(${c.x},${c.y}) rotate(${c.a})`} />)}
          </G>
        )}

        {(p.spaces ?? []).map((sp) => {
          const kb = spaceKerb(sp), off = HALF[streetById(sp.street).cls] + 1.4;
          const tt = tier(ageMin(sp, p.now));
          const bx = X(kb.mid.x + kb.n.x * off) + kb.n.x * 21, by = Y(kb.mid.y + kb.n.y * off) + kb.n.y * 21;
          if (bx < -30 || bx > W + 30 || by < -30 || by > H + 30) return null;
          const active = sel === sp.id;
          const tight = !fits(p.car, sp);
          return (
            <G key={'b' + sp.id} transform={`translate(${bx},${by})`} onPress={() => { if (!moved.current) p.onSelect?.(sp.id); }}>
              <Circle r={24} fill="rgba(0,0,0,0.001)" />
              <Rect x={-12} y={-12} width={24} height={24} rx={5} fill={tight || tt === 'g3' ? C.greyLt : C.blue} stroke={active ? C.ink : 'none'} strokeWidth={active ? 3 : 0} />
              <Rect x={-9.5} y={-9.5} width={19} height={19} rx={3.5} fill="none" stroke="#fff" strokeWidth={1.8} />
              <SvgText y={5.5} textAnchor="middle" fill="#fff" fontFamily={F.din} fontSize={15}>P</SvgText>
              {tt === 'g1' && !tight ? <Circle cx={11} cy={-11} r={5.5} fill={C.green} stroke="#fff" strokeWidth={2} /> : null}
            </G>
          );
        })}

        {p.carAt && (() => {
          const c = netPt(p.carAt.pos);
          return (
            <G transform={`translate(${X(c.x)},${Y(c.y) - 20})`}>
              <Rect x={-30} y={-14} width={60} height={26} rx={6} fill={C.blue} stroke="#fff" strokeWidth={2.5} />
              <Path d="M-6 12L0 19L6 12z" fill={C.blue} stroke="#fff" strokeWidth={2} />
              <SvgText y={4.6} textAnchor="middle" fill="#fff" fontFamily={F.din} fontSize={13} letterSpacing={1}>{p.carAt.label}</SvgText>
              <Circle cx={0} cy={26} r={5} fill={C.ink} stroke="#fff" strokeWidth={2} />
            </G>
          );
        })()}

        {youPt && (
          <G transform={`translate(${X(youPt.x)},${Y(youPt.y)})`}>
            <Circle r={9} fill={C.blue} stroke="#fff" strokeWidth={3.5} />
          </G>
        )}

        <G transform={`translate(${W - 14},${H - 16})`}>
          <Rect x={-(scaleM * k) - 6} y={-12} width={scaleM * k + 12} height={22} rx={4} fill="rgba(255,255,255,.88)" />
          <Path d={`M${-scaleM * k} -3v6h${scaleM * k}v-6`} fill="none" stroke={C.grey} strokeWidth={1.8} />
          <SvgText x={(-scaleM * k) / 2} y={-4.5} textAnchor="middle" fill={C.grey} fontFamily={F.din} fontSize={8.5} letterSpacing={1}>{`${scaleM} M`}</SvgText>
        </G>
      </Svg>

      {youPt ? <YouPulse x={X(youPt.x)} y={Y(youPt.y)} /> : null}

      {!p.hideControls && (
        <View style={{ position: 'absolute', right: 8, top: 8, gap: 6 }}>
          <MapButton icon="plus" label={t('Zoom in', 'Vergrößern')} onPress={() => zoomBy(1.5)} />
          <MapButton icon="minus" label={t('Zoom out', 'Verkleinern')} onPress={() => zoomBy(1 / 1.5)} />
          {dirty ? <MapButton icon="locate" label={t('Back to my position', 'Zurück zu meiner Position')} onPress={() => { go(home()); setDirty(false); }} /> : null}
        </View>
      )}
      <View pointerEvents="none" style={{ position: 'absolute', left: 8, bottom: 8, backgroundColor: 'rgba(255,255,255,.88)', borderRadius: 4, paddingVertical: 3, paddingHorizontal: 7 }}>
        <Text style={din(8, 0.9, C.grey)}>{t('© OpenStreetMap contributors', '© OpenStreetMap-Mitwirkende')}</Text>
      </View>
    </View>
  );
}
