import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { ArrowR, Btn, CarArt, Dots, Lede, Micro, PSign, Screen, Seg, SignBox, SignRow, TextLink, Title } from '../ui/components';
import { useT } from '../lib/i18n';
import { useActs, usePh, useStore } from '../world/store';
import { CARS } from '../ui/cars';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { din, dinC } from '../theme/typography';

const ORDER = ['ob1', 'ob2', 'ob3', 'ob4', 'ob5', 'ob6', 'ob7', 'ob8', 'ob9'];

function StatSign({ top, num, unit, small, sub }) {
  return (
    <SignBox fill={C.blue} inset={4} ring={4} radius={14}
      style={[{ alignItems: 'center', paddingTop: vs(small ? 20 : 26), paddingBottom: vs(small ? 18 : 24), paddingHorizontal: s(small ? 10 : 22) }, small ? { flex: 1 } : { width: '100%' }]}>
      {top ? <Text style={[din(small ? 15 : 13, small ? 2 : 2.2, '#fff', { lineHeight: rf(small ? 15 : 13) * 1.35 }), { textAlign: 'center' }]}>{top}</Text> : null}
      <Text style={[dinC(small ? 84 : 132, 1, '#fff', { lineHeight: rf(small ? 84 : 132) }), { marginTop: 6 }]}>{num}</Text>
      <Text style={[din(small ? 11 : 18, small ? 2 : 3, '#fff'), { marginTop: 2, textAlign: 'center' }]}>{unit}</Text>
      {sub ? (
        <Text style={[dinC(34, 1, '#fff', { lineHeight: rf(34) }), { marginTop: 14, paddingTop: 12, borderTopWidth: bw(3), borderTopColor: 'rgba(255,255,255,.85)', alignSelf: 'stretch', textAlign: 'center' }]}>{sub}</Text>
      ) : null}
    </SignBox>
  );
}

function Onboard({ n, hero, headline, body, src, short }) {
  const t = useT();
  const acts = useActs();
  const last = n === 9;
  const next = () => acts.go(ORDER[n] ?? 'signin');
  return (
    <Screen
      left="Parkit"
      right={t(`${n} of 9`, `${n} von 9`)}
      back={n > 1}
      foot={
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }} />
            <Dots n={n} />
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              {!last ? (
                <Pressable onPress={() => acts.go('signin')} style={{ minHeight: ms(44), paddingHorizontal: 4, justifyContent: 'center' }} accessibilityRole="button">
                  <Text style={din(11.5, 2.2, C.grey)}>{t('Skip', 'Überspringen')}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          <Btn icon={last ? undefined : <ArrowR />} onPress={last ? () => acts.go('signin') : next}>{last ? t('Get started', 'Los geht\'s') : t('Next', 'Weiter')}</Btn>
          {last ? <Btn kind="outline" onPress={() => acts.sheet({ kind: 'faq' })}>{t('Questions? Read the FAQ', 'Fragen? Lies die FAQ')}</Btn> : null}
          <Micro>{src}</Micro>
        </>
      }
    >
      <View style={{ height: vs(short ? 268 : 268), alignItems: 'center', justifyContent: 'center' }}>{hero}</View>
      <View style={{ alignItems: 'center' }}>
        <Title>{headline}</Title>
        <Lede center size={16} style={{ marginTop: 13 }}>{body}</Lede>
      </View>
    </Screen>
  );
}

const INRIX = (t) => t('INRIX Parking Study · 18,000 drivers · 2017', 'INRIX-Parkstudie · 18.000 Fahrer · 2017');

export function Ob1() {
  const t = useT();
  return <Onboard n={1} hero={<PSign size="big" />}
    headline={t('Parking by the people,\nof the people,\nfor the people.', 'Parken von Fahrern,\nmit Fahrern,\nfür Fahrer.')}
    body={t('Drivers on your street already tell each other where a space just opened. Parkit is that, with a longer reach.', 'Autofahrer in deiner Straße sagen sich längst, wo gerade ein Platz frei wird. Parkit ist genau das, mit größerer Reichweite.')}
    src={t('A minute, then you are in.', 'Eine Minute, dann bist du drin.')} />;
}
export function Ob2() {
  const t = useT();
  return <Onboard n={2} hero={<StatSign top={t('Every year, looking for a space', 'Jedes Jahr auf Parkplatzsuche')} num="41" unit={t('hours', 'Stunden')} />}
    headline={t('That is a working week,\nin your car,\ngoing nowhere.', 'Das ist eine Arbeitswoche,\nim Auto,\nohne anzukommen.')}
    body={t('The average German driver spends forty one hours a year looking for somewhere to park. Not driving. Looking.', 'Der durchschnittliche deutsche Autofahrer sucht 41 Stunden im Jahr nach einem Parkplatz. Nicht fahren. Suchen.')}
    src={INRIX(t)} />;
}
export function Ob3() {
  const t = useT();
  return <Onboard n={3} hero={<StatSign top={t('What the looking costs you', 'Was die Suche dich kostet')} num="896" unit={t('euros a year', 'Euro im Jahr')} />}
    headline={t('And it is not\nfree time.', 'Und diese Zeit\nist nicht gratis.')}
    body={t('Wasted fuel, wasted hours and the emissions that come with them. That is per driver, every year, before a single parking ticket.', 'Verschwendeter Sprit, verlorene Stunden und die Abgase, die dazugehören. Pro Fahrer und Jahr, noch vor dem ersten Strafzettel.')}
    src={INRIX(t)} />;
}
export function Ob4() {
  const t = useT();
  const lang = useStore((st) => st.lang);
  const eur = (n) => (lang === 'de' ? `${n.replace(',', '.')} €` : `€${n}`);
  return <Onboard n={4} hero={
    <View style={{ flexDirection: 'row', gap: s(12), width: '100%' }}>
      <StatSign small top="Köln" num="60" unit={t('hours a year', 'Std. im Jahr')} sub={eur('1,302')} />
      <StatSign small top="Düsseldorf" num="61" unit={t('hours a year', 'Std. im Jahr')} sub={eur('1,337')} />
    </View>}
    headline={t('And here,\nit is worse\nthan average.', 'Und hier ist es\nschlimmer als\nim Schnitt.')}
    body={t('Frankfurt is the worst in Germany at sixty five hours. Essen, Berlin, Düsseldorf and Köln follow it.', 'Frankfurt ist mit 65 Stunden Spitzenreiter. Essen, Berlin, Düsseldorf und Köln folgen.')}
    src={INRIX(t)} />;
}
export function Ob5() {
  const t = useT();
  const ids = [0, 1, 2, 3, 2, 1, 0, 2, 1, 3];
  return <Onboard n={5} hero={
    <View style={{ width: '100%' }}>
      <Text style={[din(13, 2.4, C.blue), { textAlign: 'center', marginBottom: vs(18) }]}>{t('Three to four in every ten', 'Drei bis vier von zehn')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: vs(20), paddingHorizontal: 2 }}>
        {ids.map((c, i) => (
          <View key={i} style={{ width: '17.6%', opacity: i === 3 ? 0.5 : 1 }}>
            <CarArt id={CARS[c].id} h={26} color={i <= 3 ? C.blue : C.line} />
          </View>
        ))}
      </View>
    </View>}
    headline={t('The traffic is not\nin your way.\nIt is looking, like you.', 'Der Verkehr steht\ndir nicht im Weg.\nEr sucht, wie du.')}
    body={t('Three to four cars in every ten in a German city centre are not going anywhere. They are circling for a space, the same as you are.', 'Drei bis vier von zehn Autos in einer deutschen Innenstadt sind nirgendwohin unterwegs. Sie kreisen auf der Suche nach einem Platz, genau wie du.')}
    src={t('ADAC · share of inner city traffic · no year established', 'ADAC · Anteil am Innenstadtverkehr · Jahr nicht ermittelt')} />;
}
export function Ob6() {
  const t = useT();
  return <Onboard n={6} hero={<StatSign top={t('Have abandoned a trip over parking', 'Haben wegen Parkens eine Fahrt aufgegeben')} num="27" unit={t('per cent', 'Prozent')} />}
    headline={t('And some people\nsimply\ndo not go.', 'Und manche\nfahren gar nicht\nerst los.')}
    body={t('More than one driver in four has given up on a journey because of parking. Two in three have avoided somewhere entirely.', 'Mehr als jeder vierte Fahrer hat eine Fahrt wegen der Parkplatzsuche abgebrochen. Zwei von drei meiden bestimmte Orte ganz.')}
    src={INRIX(t)} />;
}
export function Ob7() {
  const t = useT();
  return <Onboard n={7} hero={
    <SignBox fill={C.green} inset={4} ring={5} radius={26} style={{ width: s(210), height: s(210), alignItems: 'center', justifyContent: 'center' }}>
      <Text style={din(116, 0, '#fff', { textTransform: 'none', lineHeight: rf(116) * 1.02 })}>P</Text>
      <Text style={din(14, 3, '#fff')}>{t('I am leaving', 'Ich fahre los')}</Text>
    </SignBox>}
    headline={t('One tap as you\nget in the car.', 'Ein Tipp,\nwenn du\neinsteigst.')}
    body={t('The space goes live to drivers circling nearby. Thirty seconds early is worth several minutes late.', 'Der Platz geht live an Fahrer, die in der Nähe kreisen. Dreißig Sekunden zu früh sind besser als ein paar Minuten zu spät.')}
    src={t('Tap as you get in, not after you drive off.', 'Tippe beim Einsteigen, nicht erst nach der Abfahrt.')} />;
}
export function Ob8() {
  const t = useT();
  return <Onboard n={8} hero={
    <View style={{ width: '100%', gap: ms(10) }}>
      <SignRow street="Venloer Str. 285" sub="140 M · Ehrenfeld" tier="g1" lbl={t('Freed', 'Frei seit')} num="2 MIN" dot />
      <SignRow street="Wahlenstr. 18" sub="240 M · Ehrenfeld" tier="g2" lbl={t('Freed', 'Frei seit')} num="8 MIN" dot />
      <SignRow street="Philippstr. 24" sub="380 M · Ehrenfeld" tier="g3" lbl={t('Freed', 'Frei seit')} num="21 MIN" stale />
    </View>}
    headline={t('Spaces freed\nminutes ago.', 'Plätze, die vor\nMinuten frei\nwurden.')}
    body={t('A space freed two minutes ago is worth driving to. Twenty one minutes ago sits at the bottom, and older ones drop off the list.', 'Ein Platz, der vor zwei Minuten frei wurde, lohnt die Fahrt. Der von vor 21 Minuten steht unten, ältere fallen aus der Liste.')}
    src={t('Freshest first, and one tap sets the route.', 'Das Frischeste zuerst, ein Tipp startet die Route.')} />;
}
export function Ob9() {
  const t = useT();
  const sign = (a, b) => (
    <SignBox fill={C.blue} inset={4} ring={4} radius={12} style={{ flex: 1, height: vs(132), alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
      <Text style={[din(14, 2.2, '#fff', { lineHeight: rf(14) * 1.4 }), { textAlign: 'center' }]}>{a + '\n' + b}</Text>
    </SignBox>
  );
  return <Onboard n={9} short hero={
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: s(12), width: '100%' }}>
      {sign(t('Moment of', 'Moment des'), t('parking', 'Parkens'))}
      <View style={{ alignItems: 'center' }}>
        <Text style={din(10, 2, C.grey)}>{t('One tap', 'Ein Tipp')}</Text>
        <View style={{ width: s(44), marginVertical: 8, borderTopWidth: bw(3), borderTopColor: C.line, borderStyle: 'dashed' }} />
        <Text style={din(10, 2, C.grey)}>{t('each', 'je')}</Text>
      </View>
      {sign(t('Moment of', 'Moment des'), t('leaving', 'Losfahrens'))}
    </View>}
    headline={t('Two moments.\nOne tap each.', 'Zwei Momente.\nJe ein Tipp.')}
    body={t('Parkit uses your location to show spaces near you and to notice when you park or leave. It then asks with one tap. You can switch each permission off and delete your account at any time.', 'Parkit nutzt deinen Standort, um Plätze in deiner Nähe zu zeigen und zu bemerken, wann du parkst oder losfährst. Dann fragt es dich mit einem Tipp. Jede Berechtigung kannst du ausschalten, dein Konto jederzeit löschen.')}
    src={t('Nothing to fill in. You can look around first.', 'Nichts auszufüllen. Du kannst dich erst umsehen.')} />;
}

export function Welcome() {
  const t = useT();
  const acts = useActs();
  const lang = useStore((st) => st.lang);
  const ph = usePh();
  return (
    <Screen left="Parkit" right="Köln"
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => acts.go('ob1')}>{t('Get started', 'Los geht\'s')}</Btn>
          {ph.auth === 'none'
            ? <TextLink onPress={() => acts.go('signin')}>{t('I already use Parkit', 'Ich nutze Parkit schon')}</TextLink>
            : <TextLink onPress={() => acts.go('home')}>{t('Open the app', 'App öffnen')}</TextLink>}
          <Seg label={t('Language', 'Sprache')} value={lang} opts={[['en', 'English'], ['de', 'Deutsch']]} onChange={(v) => useStore.setState({ lang: v })} style={{ justifyContent: 'center' }} />
          <Micro>{t('Nothing to fill in. You can look around first.', 'Nichts auszufüllen. Du kannst dich erst umsehen.')}</Micro>
        </>
      }
    >
      <View style={{ height: vs(250), alignItems: 'center', justifyContent: 'center' }}><PSign size="big" /></View>
      <View style={{ alignItems: 'center' }}>
        <Title>{t('The kerb,\nas it really is', 'Der Bordstein,\nwie er wirklich ist')}</Title>
        <Lede center size={16} style={{ marginTop: 13 }}>{t('Drivers on your street tell each other where a space just opened. Parkit is that, with a longer reach.', 'Fahrer in deiner Straße sagen sich, wo gerade ein Platz frei wurde. Parkit ist genau das, mit größerer Reichweite.')}</Lede>
      </View>
    </Screen>
  );
}
