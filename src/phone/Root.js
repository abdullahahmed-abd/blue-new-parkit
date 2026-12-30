import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Modal, Pressable, ScrollView, StatusBar, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SCREEN_COMPONENTS } from '../screens';
import { DemoTools, Faq, SpaceDetail } from './sheets';
import { Btn, BtnText, Ico, PSign, SignBox } from '../ui/components';
import { useT } from '../lib/i18n';
import { actions, top, useStore } from '../world/store';
import { C } from '../theme/colors';
import { bw, ms, s, vs, rf } from '../theme/responsive';
import { body, din } from '../theme/typography';

const LOCK = new Set(['notif', 'leaveprompt']);

/** The phone: the current screen, a bottom sheet, a toast, and the Android back button. */
export default function Root() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const ph = useStore((st) => st.phones.A);
  const screenId = top(ph);
  const Cmp = SCREEN_COMPONENTS[screenId];
  const lock = LOCK.has(screenId);
  const modal = ph.upgradeModal;
  const stopAlertModal = Boolean(ph.stopAlertModal);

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

  // toast popup (ParkIt themed card)
  const toastAt = ph.toast?.at;
  const [toastOn, setToastOn] = useState(false);
  useEffect(() => {
    if (!toastAt) return undefined;
    setToastOn(true);
    const h = setTimeout(() => setToastOn(false), 5000);
    return () => clearTimeout(h);
  }, [toastAt]);

  // Android hardware back: close the sheet, then pop the stack, then leave the app
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const cur = useStore.getState().phones.A;
      if (cur.stopAlertModal) { actions.closeStopAlertModal('A'); return true; }
      if (cur.sheet) { actions.sheet('A', null); return true; }
      if (top(cur) === 'armed') { actions.openStopAlertModal('A'); return true; }
      if (cur.nav.length > 1) { actions.back('A'); return true; }
      return false;
    });
    return () => sub.remove();
  }, []);

  if (!ph.bootstrapped) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.screen, alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />
        <PSign size="big" />
      </SafeAreaView>
    );
  }

  const toastTone = ph.toast?.tone === 'success' ? 'success' : ph.toast?.tone === 'error' ? 'error' : 'info';
  const toastColor = toastTone === 'success' ? C.green : toastTone === 'error' ? C.red : C.blue;
  const toastIcon = toastTone === 'success' ? 'check' : toastTone === 'error' ? 'close' : 'info';
  const toastTitle = ph.toast?.title || (
    toastTone === 'success'
      ? t('Done', 'Erledigt')
      : toastTone === 'error'
        ? t('Attention', 'Hinweis')
        : t('Parkit', 'Parkit')
  );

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
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: insets.top + vs(10),
            left: s(14),
            right: s(14),
            zIndex: 60,
          }}
        >
          <Pressable
            onPress={() => { setToastOn(false); if (ph.toast.alertId) actions.navigateAlert("A"); }}
            accessibilityRole="alert"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: s(12),
              backgroundColor: '#fff',
              borderWidth: bw(3),
              borderColor: toastColor,
              borderRadius: ms(12, 0.4),
              paddingVertical: vs(11),
              paddingHorizontal: s(13),
              elevation: 10,
              shadowColor: '#000',
              shadowOpacity: 0.2,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 4 },
            }}
          >
            <SignBox
              fill={toastColor}
              inset={2}
              ring={2}
              radius={8}
              style={{ width: s(34), height: s(34), alignItems: 'center', justifyContent: 'center' }}
            >
              <Ico n={toastIcon} s={18} c="#fff" w={3} />
            </SignBox>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={din(12, 1.4, toastColor)}>{toastTitle}</Text>
              <Text style={body(13.5, C.ink, { lineHeight: rf(13.5) * 1.35 })}>{ph.toast.msg}</Text>
            </View>
            <View
              style={{
                paddingVertical: vs(4),
                paddingHorizontal: s(8),
                borderRadius: ms(6, 0.4),
                backgroundColor: toastTone === 'error' ? C.pressRed : C.pressBlue,
              }}
            >
              <Text style={din(10.5, 1, toastColor)}>{ph.toast.alertId ? t('GO','LOS') : 'OK'}</Text>
            </View>
          </Pressable>
        </View>
      ) : null}

      {stopAlertModal ? (
        <Modal transparent animationType="fade" visible onRequestClose={() => actions.closeStopAlertModal('A')} statusBarTranslucent>
          <View style={{ flex: 1, backgroundColor: C.dim, alignItems: 'center', justifyContent: 'center', padding: s(20) }}>
            <View style={{ width: '100%', maxWidth: 360, backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.blue, borderRadius: ms(14, 0.4), padding: s(20), gap: ms(14) }}>
              <SignBox fill={C.amber} inset={3} ring={2} radius={12} style={{ width: s(60), height: s(60), alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }}>
                <Ico n="bell" s={28} c={C.ink} w={2.6} />
              </SignBox>
              <Text style={[din(17, 1.4, C.ink), { textAlign: 'center' }]}>
                {t('Stop watching?', 'Beobachten beenden?')}
              </Text>
              <Text style={[body(14, C.grey, { lineHeight: rf(14) * 1.45, textAlign: 'center' })]}>
                {t(
                  'Do you want to stop the 30-minute parking alert and return to the map?',
                  'Möchtest du den 30-Minuten-Parkalarm beenden und zur Karte zurückkehren?',
                )}
              </Text>
              <Btn
                kind="cancel"
                onPress={() => {
                  actions.closeStopAlertModal('A');
                  actions.stopWatching('A');
                }}
              >
                {t('Yes, stop watching', 'Ja, beenden')}
              </Btn>
              <Btn kind="outline" onPress={() => actions.closeStopAlertModal('A')}>
                {t('No, keep watching', 'Nein, weiter suchen')}
              </Btn>
            </View>
          </View>
        </Modal>
      ) : null}

      {modal ? (
        <Modal transparent animationType="fade" visible onRequestClose={() => actions.patch('A', { upgradeModal: null })} statusBarTranslucent>
          <View style={{ flex: 1, backgroundColor: C.dim, alignItems: 'center', justifyContent: 'center', padding: s(20) }}>
            <View style={{ width: '100%', maxWidth: 360, backgroundColor: '#fff', borderWidth: bw(3), borderColor: modal.reason === 'blocked' ? C.red : C.blue, borderRadius: ms(14, 0.4), padding: s(20), gap: ms(14) }}>
              <PSign size="mid" />
              <Text style={[din(17, 1.4, C.ink), { textAlign: 'center' }]}>
                {modal.reason === 'conflict'
                  ? t('Google account already linked', 'Google-Konto bereits verknüpft')
                  : modal.reason === 'blocked'
                    ? t('Account unavailable', 'Konto nicht verfügbar')
                    : t('Sign in with Google', 'Mit Google anmelden')}
              </Text>
              <Text style={[body(14, C.grey, { lineHeight: rf(14) * 1.45, textAlign: 'center' })]}>
                {modal.message}
              </Text>
              {modal.reason === 'conflict' ? (
                <>
                  <Btn onPress={() => { actions.patch('A', { upgradeModal: null }); actions.continueWithGoogle('A', { forceNormalLogin: true }); }}>
                    {t('Sign in to that account', 'Mit diesem Konto anmelden')}
                  </Btn>
                  <Btn kind="outline" onPress={() => actions.patch('A', { upgradeModal: null })}>
                    {t('Keep guest session', 'Als Gast bleiben')}
                  </Btn>
                </>
              ) : modal.reason === 'blocked' ? (
                <Btn onPress={() => actions.patch('A', { upgradeModal: null })}>{t('OK', 'OK')}</Btn>
              ) : (
                <>
                  <Btn kind="outline" disabled={ph.authBusy} onPress={() => actions.continueWithGoogle('A', { upgrade: true })}>
                    <BtnText glyph={(
                      <View style={{ width: s(24), height: s(24), borderRadius: s(12), borderWidth: bw(2), borderColor: C.blue, alignItems: 'center', justifyContent: 'center', marginRight: 9 }}>
                        <Text style={din(14, 0, C.blue, { textTransform: 'none' })}>G</Text>
                      </View>
                    )}>{t('Sign in with Google', 'Mit Google anmelden')}</BtnText>
                  </Btn>
                  <Btn kind="cancel" onPress={() => actions.patch('A', { upgradeModal: null })}>
                    {t('Not now', 'Jetzt nicht')}
                  </Btn>
                </>
              )}
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}
