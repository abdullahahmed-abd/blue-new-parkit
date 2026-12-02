import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Pressable, ScrollView, StatusBar, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SCREEN_COMPONENTS } from '../screens';
import { DemoTools, Faq, SpaceDetail } from './sheets';
import { actions, top, useStore } from '../world/store';
import { C } from '../theme/colors';
import { bw, s, vs, rf } from '../theme/responsive';
import { body } from '../theme/typography';

const LOCK = new Set(['notif', 'leaveprompt']);

/** The phone: the current screen, a bottom sheet, a toast, and the Android back button. */
export default function Root() {
  const insets = useSafeAreaInsets();
  const ph = useStore((st) => st.phones.A);
  const screenId = top(ph);
  const Cmp = SCREEN_COMPONENTS[screenId];
  const lock = LOCK.has(screenId);

  // screen transition: fade and a 22 px slide in the direction of travel
  const anim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 170, easing: Easing.bezier(0.2, 0.7, 0.2, 1), useNativeDriver: true }).start();
  }, [screenId, anim]);

  // sheet: rises 24 px and fades in, once
  const sheet = ph.sheet;
  const sheetAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (sheet) {
      sheetAnim.setValue(0);
      Animated.timing(sheetAnim, { toValue: 1, duration: 240, easing: Easing.bezier(0.2, 0.7, 0.2, 1), useNativeDriver: true }).start();
    }
  }, [sheet, sheetAnim]);

  // toast
  const toastAt = ph.toast?.at;
  const [toastOn, setToastOn] = useState(false);
  useEffect(() => {
    if (!toastAt) return undefined;
    setToastOn(true);
    const h = setTimeout(() => setToastOn(false), 2800);
    return () => clearTimeout(h);
  }, [toastAt]);

  // Android hardware back: close the sheet, then pop the stack, then leave the app
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const cur = useStore.getState().phones.A;
      if (cur.sheet) { actions.sheet('A', null); return true; }
      if (cur.nav.length > 1) { actions.back('A'); return true; }
      return false;
    });
    return () => sub.remove();
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: lock ? '#0d1623' : C.screen }}>
      <StatusBar barStyle={lock ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
      <Animated.View style={{ flex: 1, opacity: anim, transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [ph.dir * 22, 0] }) }] }}>
        <Cmp />
      </Animated.View>

      {sheet ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 30 }}>
          <Pressable style={{ flex: 1, backgroundColor: C.dim }} onPress={() => actions.sheet('A', null)} accessibilityLabel="Close" />
          <Animated.View style={{
            maxHeight: '88%', backgroundColor: C.screen, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: bw(3), borderTopColor: C.blue,
            opacity: sheetAnim, transform: [{ translateY: sheetAnim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
          }}>
            <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: C.line, marginTop: 9, alignSelf: 'center' }} />
            <ScrollView contentContainerStyle={{ paddingTop: vs(14), paddingHorizontal: s(18), paddingBottom: insets.bottom + vs(30), gap: 14 }} showsVerticalScrollIndicator={false}>
              {sheet.kind === 'detail' ? <SpaceDetail id={sheet.id} /> : null}
              {sheet.kind === 'demo' ? <DemoTools /> : null}
              {sheet.kind === 'faq' ? <Faq /> : null}
            </ScrollView>
          </Animated.View>
        </View>
      ) : null}

      {toastOn && ph.toast ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: s(18), right: s(18), bottom: insets.bottom + 30, zIndex: 40, backgroundColor: C.ink, borderRadius: 10, paddingVertical: 13, paddingHorizontal: 16 }}>
          <Text style={body(14, '#fff', { lineHeight: rf(14) * 1.4 })}>{ph.toast.msg}</Text>
        </View>
      ) : null}
    </View>
  );
}
