import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop, SvgXml } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ico } from './Icon';
import { SignBox } from './SignBox';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { body, din, F } from '../theme/typography';

const ICONS = (c) => `<svg viewBox="0 0 66 12" xmlns="http://www.w3.org/2000/svg">
<g fill="${c}"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></g>
<g transform="translate(25 0)" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"><path d="M1.5 4.2a9.5 9.5 0 0 1 13 0M3.8 6.8a6.2 6.2 0 0 1 8.4 0M6.2 9.3a2.8 2.8 0 0 1 3.6 0"/></g>
<g transform="translate(43 0)"><rect x="0.5" y="0.5" width="21" height="11" rx="3" fill="none" stroke="${c}" opacity=".45"/><rect x="2" y="2" width="16" height="8" rx="1.8" fill="${c}"/><rect x="22.5" y="4" width="1.8" height="4" rx=".9" fill="${c}" opacity=".45"/></g></svg>`;

/** Signal, wifi and battery, drawn small (lock screens only; the app screens use the real system bar). */
export const StatusIcons = ({ color = '#fff' }) => <SvgXml xml={ICONS(color)} width={s(66)} height={s(12)} />;

/** A dark lock screen: gradient, clock, and a notification card at the bottom. */
export function LockFrame({ time, date, children, micro }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Svg style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="lk" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#1b2a44" />
            <Stop offset="1" stopColor="#0d1623" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#lk)" />
      </Svg>
      <View style={{ alignSelf: 'stretch', paddingTop: insets.top + 6, paddingHorizontal: s(26), height: insets.top + 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={din(16, 0.5, '#fff', { textTransform: 'none' })}>{time}</Text>
        <StatusIcons />
      </View>
      <View style={{ marginTop: 18, opacity: 0.9 }}><Ico n="lock" s={22} c="#fff" w={2.4} /></View>
      <Text style={[body(17, '#fff'), { opacity: 0.88, marginTop: 8 }]}>{date}</Text>
      <Text style={[din(92, -1, '#fff', { textTransform: 'none', lineHeight: rf(92) }), { marginTop: -2 }]}>{time}</Text>
      <View style={{ flex: 1 }} />
      {children}
      <Text style={[body(12.5, 'rgba(255,255,255,.72)', { textAlign: 'center', letterSpacing: 0.3 }), { marginTop: 14, marginHorizontal: 20, marginBottom: insets.bottom + 30 }]}>{micro}</Text>
    </View>
  );
}

/** The notification card. */
export function LockCard({ right, title, text, goLabel, noLabel, onGo, onNo }) {
  return (
    <View style={{ width: '92%', backgroundColor: 'rgba(255,255,255,.94)', borderRadius: 16, borderWidth: bw(3), borderColor: C.blue, paddingVertical: vs(14), paddingHorizontal: s(15) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <SignBox fill={C.blue} inset={1.5} ring={1.5} radius={6} style={{ width: s(24), height: s(24), alignItems: 'center', justifyContent: 'center' }}>
          <Text style={din(14, 0, '#fff', { textTransform: 'none', lineHeight: rf(14) * 1.05 })}>P</Text>
        </SignBox>
        <Text style={din(11, 1.8, C.grey)}>Parkit</Text>
        <Text style={[din(11, 1.8, C.grey), { marginLeft: 'auto' }]}>{right}</Text>
      </View>
      <Text style={[body(17, C.ink, { fontFamily: F.bodyBold, lineHeight: rf(17) * 1.25 }), { marginTop: 9 }]}>{title}</Text>
      <Text style={[body(15, C.grey, { lineHeight: rf(15) * 1.35 }), { marginTop: 3 }]}>{text}</Text>
      <View style={{ flexDirection: 'row', gap: 9, marginTop: 13 }}>
        <Pressable onPress={onGo} style={{ flex: 1 }} accessibilityRole="button">
          <SignBox fill={C.blue} inset={2} ring={2} radius={10} style={{ minHeight: ms(48), alignItems: 'center', justifyContent: 'center' }}>
            <Text style={din(13, 1.6, '#fff')}>{goLabel}</Text>
          </SignBox>
        </Pressable>
        <Pressable onPress={onNo} style={{ flex: 1, minHeight: ms(48), alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: bw(2), borderColor: C.blue, borderRadius: ms(10, 0.4) }} accessibilityRole="button">
          <Text style={din(13, 1.6, C.blue)}>{noLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
