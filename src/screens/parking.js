import React, { useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import {
  ArrowR, B, Btn, ConfirmRow, CountRow, CountSign, CountUp, ExitPlaque, Human, Lede, MegaP, MiniP, Micro, Notice, PSign, Plaque, Screen, SignBox, Stat, StatRow, Strip, TextLink,
} from '../ui/components';
import { KerbMap } from '../map/KerbMap';
import { LockCard, LockFrame } from '../ui/Lock';
import { useLang, useT } from '../lib/i18n';
import { leavingSpace, occupiedNear, streetName, tripInfo, useActs, useNow, usePh, usePhoneId, useStore } from '../world/store';
import { WALK_SPEED, showDist, spacePos } from '../world/data';
import { MIN, dateLabel, dayIndex, dur, hm } from '../lib/clock';
import { netPt, pointAlong, route as findRoute, snap, streetById } from '../world/geo';
import { addr, ordinal, searchingLine, wordDe, wordEn } from '../lib/text';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { din, dinC } from '../theme/typography';

/** A screen that needs a saved car, opened without one. */
function NoCar({ back }) {
  const t = useT();
  const acts = useActs();
  return (
    <Screen left={t('No car saved', 'Kein Auto')} back={back}
      foot={<Btn icon={<ArrowR />} onPress={() => acts.go('leaveunknown')}>{t('I am leaving a space', 'Ich fahre gleich los')}</Btn>}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: ms(16) }}>
        <PSign size="big" ghost />
        <Lede center size={15}>{t('You have not marked a car as parked. You can still tell us you are leaving a space.', 'Du hast kein Auto als geparkt markiert. Du kannst trotzdem melden, dass du einen Platz verlässt.')}</Lede>
      </View>
    </Screen>
  );
}

const searchingStrip = (t, n) =>
  n === 0 ? t('Nobody is searching nearby right now', 'Gerade sucht niemand in der Nähe')
  : n === 1 ? t('One driver is searching nearby', 'Ein Fahrer sucht in der Nähe')
  : t(`${n} drivers are searching nearby`, `${n} Fahrer suchen in der Nähe`);

/** Mini P + street + quarter, as in the web design's loc-plaque. */
const LocPlaque = ({ street, sub }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(13) }}>
    <MiniP />
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={din(19, 1.5, C.ink)}>{street}</Text>
      <Text style={[din(11, 1.6, C.grey), { marginTop: 3 }]}>{sub}</Text>
    </View>
  </View>
);

const CarInfo = ({ children }) => <View style={{ paddingHorizontal: s(18), paddingTop: vs(14), paddingBottom: vs(6), gap: ms(12) }}>{children}</View>;

// ------------------------------------------------------------------ 13 mark as parked
export function MarkParked() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const sp = useStore((st) => st.world.spaces.find((x) => x.id === ph.route?.spaceId));
  const st = streetById(sp ? sp.street : ph.pos.street);
  return (
    <Screen left={t('Confirm', 'Bestätigen')} right={st.short}
      foot={
        <>
          <Btn kind="outline" onPress={() => acts.notYet()}>{t('Not yet, still driving', 'Noch nicht, ich fahre noch')}</Btn>
          <Micro>{t('One tap. Nothing else to fill in.', 'Ein Tipp. Mehr musst du nicht ausfüllen.')}</Micro>
        </>
      }
    >
      <Strip ghost>{t('You stopped at the kerb', 'Du hast am Straßenrand angehalten')}</Strip>
      <Plaque><LocPlaque street={addr(st.short, sp?.no ?? null)} sub={st.quarter} /></Plaque>
      <MegaP fit caption={t('I parked here', 'Hier geparkt')} onPress={() => acts.parkHere()} />
    </Screen>
  );
}

// ------------------------------------------------------------------ 04 your car is parked (one component, two entries)
function CarCard() {
  const t = useT();
  const lang = useLang();
  const acts = useActs();
  const ph = usePh();
  const now = useNow();
  const world = useStore((st) => st.world);
  const pk = ph.parked;
  if (!pk) return <NoCar />;
  const away = findRoute(ph.pos, pk.pos).len;
  const near = away < 50;
  const mins = Math.max(1, Math.round(away / WALK_SPEED / 60));
  const ago = now - pk.at;
  const st = streetById(pk.street);
  const drivers = world.searchers.length;
  return (
    <Screen left={t('Your car', 'Dein Auto')} right={`${t('Since', 'Seit')} ${hm(pk.at)}`} flush
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => (near ? acts.go('confirm') : acts.startWalk())}>{t('I am leaving', 'Ich fahre los')}</Btn>
          <Btn kind="outline" onPress={() => acts.backTo('home')}>{t('Find a space', 'Parkplatz finden')}</Btn>
          <Micro>{t('Tap as you get in, not after you drive off.', 'Tippe beim Einsteigen, nicht erst nach der Abfahrt.')}</Micro>
        </>
      }
    >
      <KerbMap fill flush now={now} car={ph.car} you={near ? null : ph.pos} carAt={{ pos: pk.pos, label: t('CAR', 'AUTO') }} allSpaces={world.spaces}
        fit={near ? undefined : [netPt(ph.pos), netPt(pk.pos)]} focus={near ? netPt(pk.pos) : undefined} zoom={2} label={t('Map with your car', 'Karte mit deinem Auto')} />
      <CarInfo>
        <Plaque>
          <LocPlaque street={addr(st.short, pk.no)} sub={st.quarter} />
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, borderTopWidth: bw(2), borderTopColor: C.line, marginTop: 12, paddingTop: 10 }}>
            <Text style={din(10.5, 1.8, C.greyLt)}>{t('Parked', 'Geparkt')}</Text>
            <Text style={dinC(26, 0.5, C.ink, { lineHeight: rf(26) })}>{ago < MIN ? t('Just now', 'Gerade eben') : dur(ago, lang === 'de')}</Text>
          </View>
        </Plaque>
        <StatRow>
          <Stat lbl={t('Walk back', 'Weg zurück')} num={near ? '<1' : String(mins)} sub={near || mins === 1 ? t('minute', 'Minute') : t('minutes', 'Minuten')} />
          <Stat lbl={t('Circling near you', 'Suchen in deiner Nähe')} num={String(drivers)} sub={drivers === 1 ? t('driver', 'Fahrer') : t('drivers', 'Fahrer')} />
        </StatRow>
      </CarInfo>
    </Screen>
  );
}
export const Parked = CarCard;
export const YourCar = CarCard;

// ------------------------------------------------------------------ walk back
export function Walk() {
  const t = useT();
  const lang = useLang();
  const acts = useActs();
  const ph = usePh();
  const now = useNow(500);
  const world = useStore((st) => st.world);
  const trip = ph.walk;
  const pk = ph.parked;
  if (!trip || !pk) return <NoCar />;
  const info = tripInfo(trip, now, WALK_SPEED);
  const here = info.arrived ? trip.to : snap(pointAlong(info.route, info.travelled).pt);
  const rest = findRoute(here, trip.to);
  const mins = Math.max(1, Math.round(rest.len / WALK_SPEED / 60));
  const st = streetById(pk.street);
  const drivers = world.searchers.length;
  return (
    <Screen left={t('Walk back', 'Zurück zum Auto')} right={info.arrived ? t('At your car', 'Am Auto') : `${mins} min`} flush
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => acts.go('confirm')}>{t('I am leaving', 'Ich fahre los')}</Btn>
          <Btn kind="outline" onPress={() => acts.stopWalk()}>{t('Stop directions', 'Wegführung beenden')}</Btn>
          <Micro>{t('Shown because you asked to walk back, and not before.', 'Nur sichtbar, weil du den Weg zurück wolltest, vorher nicht.')}</Micro>
        </>
      }
    >
      <KerbMap fill flush now={now} car={ph.car} you={here} route={rest} carAt={{ pos: trip.to, label: t('CAR', 'AUTO') }} allSpaces={world.spaces}
        fit={[netPt(here), netPt(trip.to)]} label={t('Walking route to your car', 'Fußweg zu deinem Auto')} />
      <CarInfo>
        <Plaque>
          <LocPlaque street={addr(st.short, pk.no)} sub={`${st.quarter} · ${t('your car', 'dein Auto')}`} />
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, borderTopWidth: bw(2), borderTopColor: C.line, marginTop: 12, paddingTop: 10 }}>
            <Text style={din(10.5, 1.8, C.greyLt)}>{t('Parked', 'Geparkt')}</Text>
            <Text style={dinC(26, 0.5, C.ink, { lineHeight: rf(26) })}>{dur(now - pk.at, lang === 'de')}</Text>
          </View>
        </Plaque>
        <StatRow>
          <Stat lbl={t('On foot', 'Zu Fuß')} num={String(mins)} sub={mins === 1 ? t('minute', 'Minute') : t('minutes', 'Minuten')} />
          <Stat lbl={t('Circling near you', 'Suchen in deiner Nähe')} num={String(drivers)} sub={drivers === 1 ? t('driver', 'Fahrer') : t('drivers', 'Fahrer')} />
        </StatRow>
      </CarInfo>
    </Screen>
  );
}

// ------------------------------------------------------------------ leaving, we never knew you parked
export function LeaveUnknown() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const now = useNow();
  const world = useStore((st) => st.world);
  const [i, setI] = useState(0);
  const cands = occupiedNear(ph, world.spaces).slice(0, 3);
  if (!cands.length) return <NoCar back />;
  const sp = cands[i % cands.length];
  const st = streetById(sp.street);
  return (
    <Screen left={t('Leaving from', 'Abfahrt von')} right={t('No car saved', 'Kein Auto')} flush back
      foot={<Btn icon={<ArrowR />} onPress={() => acts.pickLeaving(sp.id)}>{t('This is the space', 'Das ist der Platz')}</Btn>}
    >
      <KerbMap fill flush now={now} car={ph.car} you={ph.pos} carAt={{ pos: spacePos(sp), label: t('HERE', 'HIER') }} allSpaces={world.spaces}
        focus={netPt(spacePos(sp))} zoom={2} label={t('The kerb you are leaving', 'Der Platz, den du verlässt')} />
      <CarInfo>
        <Plaque><LocPlaque street={addr(st.short, sp.no)} sub={`${st.quarter} · ${t('where you are now', 'dein Standort')}`} /></Plaque>
        {cands.length > 1 ? <TextLink onPress={() => setI(i + 1)}>{t('Not quite right? Move the marker', 'Nicht ganz richtig? Marker verschieben')}</TextLink> : null}
        <Notice icon="info">
          <B color={C.ink}>{t('You never told us you parked here, and that is fine.', 'Du hast uns nie gesagt, dass du hier geparkt hast, und das ist in Ordnung.')}</B>{' '}
          {t('The space still counts.', 'Der Platz zählt trotzdem.')}
        </Notice>
      </CarInfo>
    </Screen>
  );
}

// ------------------------------------------------------------------ the leaving prompt, on a locked phone
export function LeavePrompt() {
  const t = useT();
  const lang = useLang();
  const acts = useActs();
  const ph = usePh();
  const now = useNow();
  const world = useStore((st) => st.world);
  const pk = ph.parked;
  const st = streetById(pk ? pk.street : ph.pos.street);
  const days = pk ? dayIndex(now) - dayIndex(pk.at) : 0;
  const since = pk ? (days <= 0 ? t(hm(pk.at), `${hm(pk.at)} Uhr`) : days === 1 ? t(`${hm(pk.at)} yesterday`, `gestern ${hm(pk.at)} Uhr`) : t(`${hm(pk.at)} on ${dateLabel(pk.at, false)}`, `${hm(pk.at)} Uhr am ${dateLabel(pk.at, true)}`)) : '';
  return (
    <LockFrame time={hm(now)} date={dateLabel(now, lang === 'de')} micro={t('Silent, and it stays until you drive off.', 'Lautlos, und sie bleibt, bis du losfährst.')}>
      <LockCard right={t('ongoing', 'laufend')}
        title={t(`Your car is on ${addr(st.short, pk?.no ?? null)}`, `Dein Auto steht in der ${addr(st.long, pk?.no ?? null)}`)}
        text={`${t(`Parked since ${since}.`, `Geparkt seit ${since}.`)} ${searchingLine(t, world.searchers.length)}`}
        goLabel={t('I am leaving', 'Ich fahre los')} noLabel={t('Not yet', 'Noch nicht')}
        onGo={() => acts.go('confirm')} onNo={() => acts.back()} />
    </LockFrame>
  );
}

// ------------------------------------------------------------------ 16 confirm you are leaving
export function Confirm() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const world = useStore((st) => st.world);
  const sp = leavingSpace(ph, world.spaces);
  const st = streetById(sp ? sp.street : ph.pos.street);
  return (
    <Screen left={t('I am leaving', 'Ich fahre los')} right={addr(st.short, sp?.no ?? null)}
      foot={
        <>
          <Btn kind="outline" onPress={() => acts.back()}>{t('Not yet, still here', 'Noch nicht, ich bin noch da')}</Btn>
          <Micro>{t('Tap as you get in, not after you drive off.', 'Tippe beim Einsteigen, nicht erst nach der Abfahrt.')}</Micro>
        </>
      }
    >
      <Strip ghost>{searchingStrip(t, world.searchers.length)}</Strip>
      <MegaP green fit caption={t('Free this space', 'Platz freigeben')} onPress={() => acts.confirmLeaving()} />
    </Screen>
  );
}

// ------------------------------------------------------------------ 17 space released
export function ReleasedScreen() {
  const t = useT();
  const acts = useActs();
  const id = usePhoneId();
  const ph = usePh();
  const now = useNow();
  const otherId = id === 'A' ? 'B' : 'A';
  const other = useStore((st) => st.phones[otherId]);
  const r = ph.released;
  if (!r) return <NoCar />;
  const st = streetById(r.street);
  const chaser = other.route && other.route.spaceId === r.spaceId && !other.route.arrivedAt ? other.route : null;
  const arrives = chaser ? now + tripInfo(chaser, now).etaMs : 0;
  const told = r.told;
  const passed = ph.stats.passed;
  return (
    <Screen left={t('Released', 'Freigegeben')} right={hm(r.at)} foot={<Btn kind="outline" onPress={() => acts.go('given')}>{t('Done', 'Fertig')}</Btn>}>
      <ExitPlaque top={t('Space released', 'Platz freigegeben')} street={addr(st.short, r.no)} sub={t(`Now the freshest space in ${st.quarter}`, `Jetzt der frischeste Platz in ${st.quarter}`)} />
      <ConfirmRow>
        {told > 0 ? (
          <>
            <B color={C.green}>{told === 1 ? t('One driver', 'Ein Fahrer') : t(`${told} drivers`, `${told} Fahrer`)}</B>{' '}
            {told === 1 ? t('has just been told.', 'wurde gerade benachrichtigt.') : t('have just been told.', 'wurden gerade benachrichtigt.')}{' '}
            {t(`The nearest is ${showDist(r.nearest)} m away.`, `Der nächste ist ${showDist(r.nearest)} m entfernt.`)}
          </>
        ) : t('Nobody was close enough to be told. The space is listed for the next driver who looks.', 'Niemand war nah genug für eine Meldung. Der Platz steht für den nächsten Fahrer in der Liste.')}
      </ConfirmRow>
      {chaser ? (
        <ConfirmRow icon="arrow"><B color={C.green}>{t('A driver is on the way.', 'Ein Fahrer ist unterwegs.')}</B> {t('Arriving about', 'Ankunft gegen')} {hm(Math.ceil(arrives / MIN) * MIN)}.</ConfirmRow>
      ) : null}
      {r.taken ? (
        <ConfirmRow><B color={C.green}>{t('Somebody parked there.', 'Dort hat jemand geparkt.')}</B> {t('Your space ended a search.', 'Dein Platz hat eine Suche beendet.')}</ConfirmRow>
      ) : null}
      <View style={{ flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Human>
          {told > 0 ? t('You just ended someone\'s search.', 'Du hast gerade jemandes Suche beendet.') : t('Your space is the freshest on the map now.', 'Dein Platz ist jetzt der frischeste auf der Karte.')}
          {'\n'}
          {t('That is the ', 'Das ist der ')}<B color={C.blue}>{ordinal(t, passed)}</B>{t(' space you have passed on.', ' Platz, den du weitergegeben hast.')}
        </Human>
      </View>
    </Screen>
  );
}

// ------------------------------------------------------------------ 18 what you have given
export function Given() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const { width } = useWindowDimensions();
  const { passed, helped } = ph.stats;
  const missed = Math.max(0, passed - helped);
  const tiles = Math.min(passed, 30);
  const rows = Object.entries(ph.gave).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const missedWord = missed === 1 ? t('One reached nobody.', 'Einer hat niemanden erreicht.') : t(`${wordEn(missed)} reached nobody.`, `${wordDe(missed)} haben niemanden erreicht.`);
  const gap = s(10);
  const inner = width - s(18) * 2 - bw(3) * 2 - s(16) * 2;
  const cell = Math.floor((inner - gap * 5) / 6);
  return (
    <Screen left={t('Your streets', 'Deine Straßen')} right={t('Since March', 'Seit März')} back
      foot={<Btn kind="outline" onPress={() => acts.reset('home')}>{t('Back to the map', 'Zurück zur Karte')}</Btn>}
    >
      <CountRow>
        <CountSign tone="blue" num={<CountUp to={passed} style={dinC(64, 0, '#fff', { lineHeight: rf(64) })} />} label={t('Passed on', 'Weitergegeben')} />
        <CountSign tone="green" num={<CountUp to={helped} style={dinC(64, 0, '#fff', { lineHeight: rf(64) })} />} label={t('Drivers helped', 'Fahrern geholfen')} />
      </CountRow>
      <Plaque quiet style={{ paddingHorizontal: s(16), paddingVertical: vs(14) }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
          {Array.from({ length: tiles }, (_, i) => (
            <View key={i} style={{ width: cell, height: cell, opacity: i < helped ? 1 : 0.42 }}>
              <SignBox fill={C.blue} inset={2} ring={2} radius={8} style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={din(20, 0, '#fff', { textTransform: 'none', lineHeight: rf(20) * 1.05 })}>P</Text>
              </SignBox>
              {i < helped ? <View style={{ position: 'absolute', top: -5, right: -5, width: 13, height: 13, borderRadius: 7, backgroundColor: C.green, borderWidth: 2, borderColor: '#fff' }} /> : null}
            </View>
          ))}
        </View>
        <Text style={[din(11, 1.8, C.grey, { lineHeight: rf(11) * 1.4 }), { textAlign: 'center', marginTop: 12 }]}>{t(`${helped} taken by someone · ${missed} reached nobody`, `${helped} von anderen genommen · ${missed} ohne Abnehmer`)}</Text>
      </Plaque>
      {missed > 0 ? (
        <Notice icon="info"><B color={C.ink}>{missedWord}</B> {t('Nobody was nearby at that minute. It happens, and it is not wasted.', 'Zu der Minute war niemand in der Nähe. Das passiert und ist nicht umsonst.')}</Notice>
      ) : null}
      {rows.length > 0 ? (
        <Plaque quiet style={{ paddingVertical: vs(12), paddingHorizontal: s(15) }}>
          <Text style={[din(10, 2, C.greyLt), { marginBottom: 6 }]}>{t('Where you gave them', 'Wo du sie weitergegeben hast')}</Text>
          {rows.map(([street, n], i) => (
            <View key={street} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 6, borderBottomWidth: i === rows.length - 1 ? 0 : 1, borderBottomColor: C.line }}>
              <Text style={din(13, 1, C.ink)}>{streetName(street)}</Text>
              <Text style={dinC(20, 0, C.blue)}>{n}</Text>
            </View>
          ))}
        </Plaque>
      ) : null}
      <Human>{t('Ehrenfeld works a little better\nbecause of you.', 'Ehrenfeld funktioniert dank dir\nein bisschen besser.')}</Human>
    </Screen>
  );
}
