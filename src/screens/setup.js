import React, { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { AppleGlyph, ArrowR, B, Btn, BtnText, CarArt, Ico, Lede, Micro, Notice, PSign, Screen, SignBox, Title } from '../ui/components';
import { Mascot as MascotArt } from '../ui/Mascot';
import { useT } from '../lib/i18n';
import { useActs, usePh } from '../world/store';
import { CARS } from '../ui/cars';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { body, din, F } from '../theme/typography';

export function SignIn() {
  const t = useT();
  const acts = useActs();
  const pick = (auth) => { acts.patch({ auth }); acts.go('cartype'); };
  return (
    <Screen left={t('Sign in', 'Anmelden')} right={t('Optional', 'Optional')} back
      foot={
        <>
          <Btn kind="outline" onPress={() => pick('apple')}><BtnText glyph={<AppleGlyph s={22} c={C.blue} style={{ marginRight: 9 }} />}>{t('Continue with Apple', 'Weiter mit Apple')}</BtnText></Btn>
          <Btn kind="outline" onPress={() => pick('google')}>
            <BtnText glyph={(
              <View style={{ width: s(24), height: s(24), borderRadius: s(12), borderWidth: bw(2), borderColor: C.blue, alignItems: 'center', justifyContent: 'center', marginRight: 9 }}>
                <Text style={din(14, 0, C.blue, { textTransform: 'none' })}>G</Text>
              </View>
            )}>{t('Continue with Google', 'Weiter mit Google')}</BtnText>
          </Btn>
          <Btn kind="outline" onPress={() => pick('guest')}>{t('Continue without an account', 'Ohne Konto fortfahren')}</Btn>
        </>
      }
    >
      <View style={{ paddingTop: 8 }}><PSign size="mid" /></View>
      <View style={{ alignItems: 'center' }}>
        <Text style={[body(22, C.ink, { fontFamily: F.din, lineHeight: rf(22) * 1.15, letterSpacing: 0.4 }), { textAlign: 'center' }]}>{t('Keep your history?', 'Deine Bilanz behalten?')}</Text>
        <Lede center size={15} style={{ marginTop: 10 }}>{t('Only so the spaces you have passed on follow you to a new phone. The app works exactly the same either way.', 'Nur damit die Plätze, die du weitergegeben hast, auf ein neues Handy mitkommen. Die App funktioniert in beiden Fällen genau gleich.')}</Lede>
      </View>
      <Notice icon="shield">{t('Other drivers see that a space opened, not who opened it.', 'Andere Fahrer sehen, dass ein Platz frei wurde, nicht von wem.')}</Notice>
    </Screen>
  );
}

export function CarType() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const [car, setCar] = useState(ph.car);
  const names = {
    micro: ['Micro', 'Micro', 'City car', 'Kleinwagen'],
    sedan: ['Sedan', 'Limousine', 'Saloon or estate', 'Limousine oder Kombi'],
    pickup: ['Pickup', 'Pickup', 'Pickup or large van', 'Pickup oder großer Transporter'],
    suv: ['SUV', 'SUV', 'SUV or crossover', 'SUV oder Crossover'],
  };
  const fromSettings = ph.nav.includes('profile') || ph.nav.includes('settings');
  return (
    <Screen left={t('Your car', 'Dein Auto')} right={t('Setup', 'Einrichtung')} back
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => { acts.patch({ car, carChosen: true }); if (fromSettings) acts.back(); else acts.go('perm'); }}>{t('Continue', 'Weiter')}</Btn>
          <Micro>{t('You can change this later in settings.', 'Du kannst das später in den Einstellungen ändern.')}</Micro>
        </>
      }
    >
      <View>
        <Title size={34}>{t('What do you drive?', 'Was fährst du?')}</Title>
        <Lede center size={14.5} style={{ marginTop: 10 }}>{t('Not the model. Just the shape, so a space that is too tight for you never reaches you.', 'Nicht das Modell. Nur die Form, damit dich kein Platz erreicht, der für dich zu eng ist.')}</Lede>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(12) }} accessibilityRole="radiogroup">
        {CARS.map((c) => {
          const on = car === c.id;
          return (
            <Pressable key={c.id} onPress={() => setCar(c.id)} accessibilityRole="radio" accessibilityState={{ checked: on }}
              style={({ pressed }) => [{ width: '47.8%', minHeight: vs(132), backgroundColor: '#fff', borderWidth: bw(3), borderColor: on ? C.blue : C.line, borderRadius: ms(10, 0.4), paddingTop: vs(12), paddingBottom: vs(10), paddingHorizontal: s(12), gap: 6 }, pressed && { transform: [{ scale: 0.985 }] }]}>
              {on ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: bw(2), borderColor: C.blue, borderRadius: ms(7, 0.4) }} /> : null}
              <CarArt id={c.id} h={52} color={on ? C.blue : C.greyLt} />
              <Text style={din(16, 1.6, C.ink)}>{t(names[c.id][0], names[c.id][1])}</Text>
              <Text style={body(12.5, C.grey, { lineHeight: rf(12.5) * 1.3 })}>{t(names[c.id][2], names[c.id][3])}</Text>
            </Pressable>
          );
        })}
      </View>
      <Notice icon="check" tone={C.green}>
        <B color={C.ink}>{t('It works from the first space.', 'Es funktioniert ab dem ersten Platz.')}</B>{' '}
        {t('A space keeps the shape of whoever left it, so we know how big it is the moment it frees, without waiting for anyone to report.', 'Ein Platz behält die Form dessen, der ihn verlassen hat. So wissen wir, wie groß er ist, sobald er frei wird, ohne auf eine Meldung zu warten.')}
      </Notice>
    </Screen>
  );
}

function SystemAsk({ title, body: text, allow, deny, onAllow, onDeny }) {
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onDeny} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(18,22,28,.45)', alignItems: 'center', justifyContent: 'center', padding: s(28) }}>
        <View style={{ width: '100%', maxWidth: 300, backgroundColor: 'rgba(246,247,249,.98)', borderRadius: 16, overflow: 'hidden', elevation: 12 }}>
          <Text style={[body(17, C.ink, { fontFamily: F.bodySemi, lineHeight: rf(17) * 1.3 }), { textAlign: 'center', paddingTop: 18, paddingHorizontal: 18, paddingBottom: 4 }]}>{title}</Text>
          <Text style={[body(13, C.grey, { lineHeight: rf(13) * 1.4 }), { textAlign: 'center', paddingHorizontal: 18, paddingBottom: 16 }]}>{text}</Text>
          {[[deny, onDeny, false], [allow, onAllow, true]].map(([label, fn, strong]) => (
            <Pressable key={label} onPress={fn} style={({ pressed }) => ({ minHeight: 46, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderTopColor: C.line, backgroundColor: pressed ? '#E8ECF2' : 'transparent' })}>
              <Text style={body(17, C.blue, { fontFamily: strong ? F.bodySemi : F.body })}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  );
}

export function Permissions() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const [ask, setAsk] = useState(false);
  const fromSettings = ph.nav.includes('settings');
  const rows = [
    { ico: 'pin', t: t('Location', 'Standort'), tag: t('Required', 'Erforderlich'), opt: false, sub: t('So the map can show spaces near you, and Parkit can notice when you park or leave.', 'Damit die Karte Plätze in deiner Nähe zeigt und Parkit bemerken kann, wann du parkst oder losfährst.'), on: ph.perms.loc === 'on' },
    { ico: 'bell', t: t('Notifications', 'Mitteilungen'), tag: t('Required', 'Erforderlich'), opt: false, sub: t('So we can ping you the moment a space frees, with the app closed.', 'Damit wir dich anpingen können, sobald ein Platz frei wird, auch bei geschlossener App.'), on: ph.perms.notif === 'on' },
    { ico: 'motion', t: t('Motion and fitness', 'Bewegung und Fitness'), tag: t('Optional', 'Optional'), opt: true, sub: t('So the phone can tell when you stop driving and start walking, and we ask if you parked.', 'Damit das Handy merkt, wann du aufhörst zu fahren und zu Fuß gehst, und wir dich fragen, ob du geparkt hast.'), on: ph.perms.motion === 'on' },
  ];
  const allow = () => { acts.patch({ perms: { loc: 'on', notif: 'on', motion: 'on' } }); setAsk(false); if (fromSettings) acts.back(); else acts.reset('home'); };
  const deny = () => { acts.patch({ perms: { loc: 'denied', notif: 'unset', motion: 'unset' } }); setAsk(false); acts.go('locdenied'); };
  return (
    <Screen left={t('What we need', 'Was wir brauchen')} right={t('2 required', '2 nötig')} back
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => setAsk(true)}>{t('Continue', 'Weiter')}</Btn>
          <Btn kind="outline" onPress={deny}>{t('Not now', 'Jetzt nicht')}</Btn>
          <Micro>{t('Without location the map cannot show spaces near you.', 'Ohne Standort kann die Karte keine Plätze in deiner Nähe zeigen.')}</Micro>
        </>
      }
    >
      <View style={{ backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.blue, borderRadius: ms(10, 0.4), paddingVertical: 4, paddingHorizontal: s(16) }}>
        {rows.map((r, i) => (
          <View key={r.ico} style={{ flexDirection: 'row', gap: s(14), alignItems: 'flex-start', paddingVertical: vs(14), borderTopWidth: i ? bw(2) : 0, borderTopColor: C.line }}>
            <SignBox fill={C.blue} inset={2} ring={2} radius={9} style={{ width: s(44), height: s(44), alignItems: 'center', justifyContent: 'center' }}>
              <Ico n={r.ico} s={22} c="#fff" w={2.6} />
            </SignBox>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={din(15, 1.4, C.ink)}>{r.t}</Text>
              <Text style={[body(13.5, C.grey, { lineHeight: rf(13.5) * 1.45 }), { marginTop: 3 }]}>{r.sub}</Text>
              <View style={{ alignSelf: 'flex-start', marginTop: 6, borderWidth: bw(2), borderColor: r.opt && !r.on ? C.line : C.blue, borderRadius: 6, paddingVertical: 2, paddingHorizontal: 7 }}>
                <Text style={din(10, 1.8, r.opt && !r.on ? C.grey : C.blue)}>{r.on ? t('Allowed', 'Erlaubt') : r.tag}</Text>
              </View>
            </View>
          </View>
        ))}
      </View>
      <Notice icon="shield">
        <B color={C.ink}>{t('You choose what Parkit may use.', 'Du entscheidest, was Parkit nutzen darf.')}</B>{' '}
        {t('Each one can be switched off in your phone\'s settings at any time, and every question Parkit asks is one tap.', 'Jede Berechtigung kannst du jederzeit in den Einstellungen deines Handys ausschalten, und jede Frage von Parkit ist ein Tipp.')}
      </Notice>
      {ask ? <SystemAsk
        title={t('Allow Parkit to use your location?', '„Parkit“ erlauben, deinen Standort zu verwenden?')}
        body={t('Parkit shows spaces near you and notices when you park or leave.', 'Parkit zeigt Plätze in deiner Nähe und bemerkt, wann du parkst oder losfährst.')}
        allow={t('Allow', 'Erlauben')} deny={t('Don\'t allow', 'Nicht erlauben')} onAllow={allow} onDeny={deny} /> : null}
    </Screen>
  );
}

export function LocationDenied() {
  const t = useT();
  const acts = useActs();
  return (
    <Screen left={t('Location is off', 'Standort ist aus')} right={t('Needed', 'Nötig')} back
      foot={
        <>
          <Btn onPress={() => { acts.patch({ perms: { loc: 'on', notif: 'on', motion: 'on' } }); acts.reset('home'); }}>{t('Turn location on', 'Standort einschalten')}</Btn>
          <Btn kind="outline" onPress={() => acts.go('search')}>{t('Search an address instead', 'Stattdessen Adresse suchen')}</Btn>
          <Micro>{t('You can change this in your phone\'s settings at any time.', 'Du kannst das jederzeit in den Einstellungen deines Handys ändern.')}</Micro>
        </>
      }
    >
      <View style={{ backgroundColor: C.bg, borderRadius: ms(10, 0.4), padding: s(14), alignItems: 'center' }}>
        <MascotArt pose="waiting" w={130} label={t('A waiting meerkat', 'Ein wartendes Erdmännchen')} />
      </View>
      <Title>{t('We cannot see\nwhat is near you.', 'Wir sehen nicht,\nwas in deiner Nähe ist.')}</Title>
      <Lede center size={15}>{t('Without location the map cannot show spaces around you, and we cannot mark the spot when you park or leave.', 'Ohne Standort kann die Karte keine Plätze um dich zeigen, und wir können die Stelle nicht markieren, wenn du parkst oder losfährst.')}</Lede>
      <Notice icon="search" tone={C.blue}>
        <B color={C.ink}>{t('Searching an address still works.', 'Die Adresssuche funktioniert weiterhin.')}</B>{' '}
        {t('Type a street and we will show you what has been reported there.', 'Gib eine Straße ein, und wir zeigen dir, was dort gemeldet wurde.')}
      </Notice>
    </Screen>
  );
}
