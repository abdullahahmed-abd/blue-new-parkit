import React from 'react';
import { Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import {
  AmberPlaque, ArrowR, B, Btn, GonePlaque, Ico, Lede, Micro, Notice, OpeningsChart, PSign, Plaque, ReasonRow, Ribbon, RowList, Screen, SignRow, Strip, TextLink,
} from '../ui/components';
import { Mascot } from '../ui/Mascot';
import { LockCard, LockFrame } from '../ui/Lock';
import { KerbMap } from '../map/KerbMap';
import { useLang, useT } from '../lib/i18n';
import { actions, streetName, tripInfo, useActs, useNow, usePh, usePhoneId, useStore } from '../world/store';
import { DRIVE_SPEED, OPENINGS, OPENINGS_START, PEAK_AT, ageMin, driveDist, listed, showDist, spacePos, spacePt } from '../world/data';
import { DAY, MIN, dateLabel, hm, hmCeil, tier } from '../lib/clock';
import { netPt, nextManeuver, pointAlong, route as findRoute, snap, streetById } from '../world/geo';
import { addr, ageWord, byCar, toldLine } from '../lib/text';
import { C } from '../theme/colors';
import { ms, rf, s, vs } from '../theme/responsive';
import { body, din, dinC } from '../theme/typography';

const quarterOf = (id) => streetById(id).quarter;

/** Used when a screen is opened without the state it needs. */
function Nothing404({ back }) {
  const t = useT();
  const acts = useActs();
  return (
    <Screen left={t('Nothing here yet', 'Hier ist noch nichts')} back={back}
      foot={<Btn onPress={() => acts.reset('home')} icon={<ArrowR />}>{t('Find a space', 'Parkplatz finden')}</Btn>}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: ms(16) }}>
        <PSign size="big" ghost />
        <Lede center size={15}>{t('This screen needs a space to show. Start a search and it will be here.', 'Dieser Screen braucht einen Platz. Starte eine Suche, dann ist er da.')}</Lede>
      </View>
    </Screen>
  );
}
export { Nothing404 };

function useNextBest(exclude, from) {
  const ph = usePh();
  const spaces = useStore((st) => st.world.spaces);
  const now = useNow();
  const rows = listed(spaces, now, ph.car, from, ph.settings.dist).filter((x) => x.id !== exclude).slice(0, 2);
  return { rows, now, car: ph.car };
}

function NextRows({ rows, from, now, label }) {
  const t = useT();
  const acts = useActs();
  if (!rows.length) return <Micro>{t('Nothing else is listed right now.', 'Gerade ist sonst nichts gelistet.')}</Micro>;
  return (
    <>
      <Strip ghost>{label}</Strip>
      <RowList>
        {rows.map((x) => {
          const a = ageMin(x, now);
          return (
            <SignRow key={x.id} street={addr(streetName(x.street), x.no)} sub={`${showDist(driveDist(from, x))} M · ${quarterOf(x.street)}`} tier={tier(a)}
              lbl={t('Freed', 'Frei seit')} num={`${a} MIN`} dot={tier(a) === 'g1'} onPress={() => acts.sheet({ kind: 'detail', id: x.id })} />
          );
        })}
      </RowList>
    </>
  );
}

// ------------------------------------------------------------------ 07 nothing free right now
export function Nothing() {
  const t = useT();
  const acts = useActs();
  const id = usePhoneId();
  const ph = usePh();
  const now = useNow();
  const world = useStore((st) => st.world);
  const street = ph.target ?? 'venloer';
  const st = streetById(street);
  const free = listed(world.spaces, now, ph.car, actions.originPos(id), ph.settings.dist).filter((x) => x.street === street).length;
  const tod = ((now % DAY) + DAY) % DAY;
  const nowIdx = Math.max(0, Math.min(OPENINGS.length - 1, Math.floor((tod - OPENINGS_START) / (10 * MIN))));
  const peakIdx = Math.floor((PEAK_AT - OPENINGS_START) / (10 * MIN));
  const searching = world.searchers.length;
  return (
    <Screen left={st.short} right={`${free} ${t('free', 'frei')}`} back
      foot={
        <>
          <Btn icon={<Ico n="bell" s={21} c="#fff" w={2.6} />} onPress={() => acts.arm()}>{t('Alert me when a space frees', 'Bei freiem Platz melden')}</Btn>
          <Micro>{t('We watch the street so you can stop circling.', 'Wir beobachten die Straße, damit du nicht mehr kreisen musst.')}</Micro>
        </>
      }
    >
      <AmberPlaque top={t('Nothing free right now', 'Gerade nichts frei')} line={t(`${st.long} usually opens up around`, `Auf der ${st.long} wird meist etwas frei gegen`)} time={hm(PEAK_AT)} />
      <Plaque>
        <Text style={[din(11, 2, C.grey), { marginBottom: 8 }]}>{t('Typical openings · Weekdays · ', 'Typische Lücken · Werktags · ')}{st.short}</Text>
        <OpeningsChart data={OPENINGS} nowIdx={nowIdx} peakIdx={peakIdx} nowLabel={t('NOW', 'JETZT')} peakLabel={hm(PEAK_AT)} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 2, marginTop: 2 }}>
          {['18', '19', '20', '21'].map((h) => <Text key={h} style={din(10, 1.4, C.greyLt)}>{h}</Text>)}
        </View>
        <Text style={[body(11.5, C.greyLt, { lineHeight: rf(11.5) * 1.4 }), { marginTop: 8 }]}>{t('From driver reports on this street, weekday evenings. Sample data in this prototype.', 'Aus den Meldungen von Fahrern in dieser Straße an Werktagabenden. Beispieldaten in diesem Prototyp.')}</Text>
      </Plaque>
      <Strip ghost>{t(`You are not alone: ${searching} drivers searching nearby`, `Du bist nicht allein: ${searching} Fahrer suchen hier`)}</Strip>
    </Screen>
  );
}

// ------------------------------------------------------------------ 08 alert armed
export function Armed() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const now = useNow();
  const street = ph.watch?.street ?? ph.target ?? 'venloer';
  const st = streetById(street);
  const since = ph.watch?.since ?? now;
  return (
    <Screen left={t('Watching', 'Beobachtet')} right={st.short}
      foot={<Btn kind="cancel" icon={<Ico n="close" s={16} c={C.red} w={3.4} />} onPress={() => acts.stopWatching()}>{t('Stop watching', 'Nicht mehr beobachten')}</Btn>}
    >
      <AmberPlaque top={t('Alert armed', 'Alarm ist aktiv')} line={t('We will ping you the moment a space frees on this street. Expect it around', 'Wir melden uns, sobald in dieser Straße ein Platz frei wird. Meist gegen')} time={hm(PEAK_AT)} />
      <Strip>{t('Watching since', 'Beobachtet seit')} {hm(since)}</Strip>
      <Notice icon="bell"><B color={C.ink}>{t('You can close the app.', 'Du kannst die App schließen.')}</B> {t('We watch the street so you can stop circling.', 'Wir beobachten die Straße, damit du nicht mehr kreisen musst.')}</Notice>
      <View style={{ backgroundColor: C.bg, borderRadius: ms(10, 0.4), padding: s(14), alignItems: 'center' }}><Mascot pose="watching" w={150} /></View>
    </Screen>
  );
}

// ------------------------------------------------------------------ the ping, on a locked phone
export function Notif() {
  const t = useT();
  const acts = useActs();
  const lang = useLang();
  const ph = usePh();
  const now = useNow();
  const world = useStore((st) => st.world);
  const sp = world.spaces.find((x) => x.id === ph.ping?.spaceId) ?? world.spaces.find((x) => x.status === 'free') ?? world.spaces[0];
  const d = driveDist(ph.pos, sp);
  const told = toldLine(t, ph.ping?.told ?? 0);
  return (
    <LockFrame time={hm(now)} date={dateLabel(now, lang === 'de')} micro={t('At most three of these for one wait.', 'Höchstens drei davon pro Wartezeit.')}>
      <LockCard right={t('now', 'jetzt')}
        title={t(`A space just freed on ${streetName(sp.street)}`, `Gerade wurde ein Platz frei: ${streetName(sp.street)}`)}
        text={t(`${showDist(d)} m away, ${byCar(t, d)}.`, `${showDist(d)} m entfernt, ${byCar(t, d)}.`) + (told ? ' ' + told : '')}
        goLabel={t('Take me there', 'Bring mich hin')} noLabel={t('Skip this one', 'Überspringen')}
        onGo={() => acts.acceptPing()} onNo={() => acts.skipPing()} />
    </LockFrame>
  );
}

// ------------------------------------------------------------------ 09 a space just freed
export function Freed() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const now = useNow();
  const world = useStore((st) => st.world);
  const sp = world.spaces.find((x) => x.id === ph.ping?.spaceId) ?? world.spaces.find((x) => x.status === 'free');
  if (!sp) return <Nothing404 back />;
  const d = driveDist(ph.pos, sp);
  const age = ageMin(sp, now);
  const told = toldLine(t, ph.ping?.told ?? 0);
  const eta = (d / DRIVE_SPEED) * 1000;
  return (
    <Screen left={streetById(sp.street).short} right={`${t('Freed', 'Frei seit')} ${hm(sp.freedAt ?? now)}`} back
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => acts.takeMeThere(sp.id)}>{t('Take me there', 'Bring mich hin')} · {t('arrive', 'Ankunft')} {hmCeil(now + eta)}</Btn>
          <TextLink onPress={() => acts.waitForNext()}>{t('Or wait for the next one. We keep watching.', 'Oder auf den nächsten warten. Wir schauen weiter.')}</TextLink>
        </>
      }
    >
      <PSign size="mid" />
      <Text style={[dinC(46, 2, tier(age) === 'g3' ? C.grey : C.green, { lineHeight: rf(46), textTransform: 'uppercase' }), { textAlign: 'center' }]}>{ageWord(t, age)}</Text>
      <Text style={[din(26, 1.5, C.ink, { lineHeight: rf(26) * 1.1 }), { textAlign: 'center' }]}>{addr(streetName(sp.street), sp.no)}</Text>
      <Lede center size={15} style={{ marginTop: -6 }}>{showDist(d)} m {t('away', 'entfernt')} · {byCar(t, d)}</Lede>
      <Notice icon="info">
        <B color={C.ink}>{t('First come, first served.', 'Wer zuerst kommt, parkt zuerst.')}</B>{' '}
        {told ? told + ' ' : ''}
        {t('It is open kerb, so somebody may reach it before you.', 'Es ist offener Straßenrand, vielleicht ist jemand vor dir da.')}
      </Notice>
      <View style={{ backgroundColor: C.bg, borderRadius: ms(10, 0.4), padding: s(14), alignItems: 'center' }}><Mascot pose="calling" w={132} /></View>
    </Screen>
  );
}

// ------------------------------------------------------------------ 11 on the way
const ARROW_STRAIGHT = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><path d="M55,92 L55,40" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><polygon points="29,42 55,4 81,42" fill="#0A4C9B"/></svg>';
const ARROW_RIGHT = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><g><path d="M26,92 L26,44 Q26,26 44,26 L64,26" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><polygon points="60,6 98,26 60,46" fill="#0A4C9B"/></g></svg>';
const ARROW_LEFT = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><g transform="translate(110,0) scale(-1,1)"><path d="M26,92 L26,44 Q26,26 44,26 L64,26" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><polygon points="60,6 98,26 60,46" fill="#0A4C9B"/></g></svg>';

function TurnArrow({ kind }) {
  if (kind === 'arrive') return <View style={{ alignSelf: 'center' }}><Ico n="check" s={76} c={C.green} w={3.4} /></View>;
  const xml = kind === 'straight' ? ARROW_STRAIGHT : kind === 'left' ? ARROW_LEFT : ARROW_RIGHT;
  return <View style={{ alignSelf: 'center' }}><SvgXml xml={xml} width={s(100)} height={s(87)} /></View>;
}

export function OnTheWay() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const now = useNow(500);
  const world = useStore((st) => st.world);
  const trip = ph.route;
  const sp = trip ? world.spaces.find((x) => x.id === trip.spaceId) : undefined;
  if (!trip || !sp) return <Nothing404 back />;
  const info = tripInfo(trip, now);
  const arrived = info.arrived || !!trip.arrivedAt;
  const at = arrived ? trip.to : snap(pointAlong(info.route, info.travelled).pt);
  const rest = findRoute(at, trip.to);
  const man = nextManeuver(info.route, info.travelled);
  const kind = arrived ? 'arrive' : man.kind === 'arrive' && man.dist > 14 ? 'straight' : man.kind;
  const dist = showDist(man.kind === 'arrive' ? rest.len : man.dist);
  const street = streetName(man.into);
  const intoText =
    kind === 'right' ? t(`Right into ${street}`, `Rechts in die ${street}`)
    : kind === 'left' ? t(`Left into ${street}`, `Links in die ${street}`)
    : t(`Straight on to ${addr(streetName(sp.street), sp.no)}`, `Geradeaus bis ${addr(streetName(sp.street), sp.no)}`);
  const age = ageMin(sp, now);
  return (
    <Screen left={t('On the way', 'Unterwegs')} right={arrived ? `${t('Arrived', 'Angekommen')} ${hm(trip.arrivedAt ?? now)}` : `${t('Arrive', 'Ankunft')} ${hmCeil(now + info.etaMs)}`} flush
      foot={
        <>
          <Strip ghost>{arrived ? t('When you stop, we ask if you have parked', 'Wenn du anhältst, fragen wir, ob du geparkt hast') : t(`Space still marked free · Freed ${age} min ago`, `Platz noch als frei markiert · Frei seit ${age} Min.`)}</Strip>
          <Btn kind="cancel" icon={<Ico n="close" s={16} c={C.red} w={3.4} />} onPress={() => acts.cancelRoute()}>{t('Cancel route', 'Route abbrechen')}</Btn>
        </>
      }
    >
      <View style={{ paddingHorizontal: s(18), paddingTop: vs(14), gap: ms(12) }}>
        <Plaque style={{ alignItems: 'center', paddingTop: vs(26), paddingBottom: vs(22) }}>
          <TurnArrow kind={kind} />
          {arrived ? (
            <>
              <Text style={[dinC(44, 2, C.ink, { lineHeight: rf(44) }), { marginTop: 10, textAlign: 'center' }]}>{t('ARRIVED', 'ANGEKOMMEN')}</Text>
              <Text style={[din(14, 2, C.grey), { marginTop: 10, textAlign: 'center' }]}>{addr(streetName(sp.street), sp.no)} · {t('look for the green kerb', 'such den grünen Randstein')}</Text>
            </>
          ) : (
            <>
              <Text style={[dinC(84, 1, C.ink, { lineHeight: rf(84) }), { marginTop: 10 }]}>{dist} M</Text>
              <Text style={[din(14, 2, C.grey), { marginTop: 10, textAlign: 'center' }]}>{intoText}</Text>
            </>
          )}
        </Plaque>
        <Ribbon />
      </View>
      <KerbMap fill flush now={now} car={ph.car} you={at} route={rest} spaces={[sp]} allSpaces={world.spaces} fit={[netPt(at), spacePt(sp)]} label={t('Route to the space', 'Route zum Platz')} style={{ marginTop: 12 }} />
    </Screen>
  );
}

// ------------------------------------------------------------------ 12 it was not there
export function NotThere() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const world = useStore((st) => st.world);
  const id = ph.route?.spaceId ?? ph.lost?.spaceId ?? 'sp1';
  const sp = world.spaces.find((x) => x.id === id);
  const { rows, now } = useNextBest(id, ph.pos);
  if (!sp) return <Nothing404 back />;
  const arrivedAt = ph.route?.arrivedAt ?? now;
  const nearest = rows[0] ? showDist(driveDist(ph.pos, rows[0])) : 0;
  return (
    <Screen left={streetById(sp.street).short} right={`${t('Arrived', 'Angekommen')} ${hm(arrivedAt)}`}
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => acts.go('rwhy')}>{t('Report · not there', 'Melden · nicht da')}</Btn>
          <Micro>{t('One tap. Other drivers do not see who reported.', 'Ein Tipp. Andere Fahrer sehen nicht, wer gemeldet hat.')}</Micro>
        </>
      }
    >
      <GonePlaque top={t('Space gone', 'Platz weg')} line={t(`Reported free at ${hm(sp.freedAt ?? arrivedAt)}. Not there at ${hm(arrivedAt)}.`, `Um ${hm(sp.freedAt ?? arrivedAt)} als frei gemeldet. Um ${hm(arrivedAt)} nicht da.`)} />
      <Notice icon="info">{t('Reports remove dead spaces. Enough drivers reporting and it is gone for everyone.', 'Meldungen entfernen tote Plätze. Melden genug Fahrer, ist er für alle weg.')}</Notice>
      <NextRows rows={rows} from={ph.pos} now={now} label={t(`Next best, ${nearest} m from here`, `Nächstbester Platz, ${nearest} m von hier`)} />
    </Screen>
  );
}

// ------------------------------------------------------------------ what happened (one tap, no free text)
export function ReportWhy() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const world = useStore((st) => st.world);
  const now = useNow();
  const id = ph.route?.spaceId ?? ph.lost?.spaceId ?? 'sp1';
  const sp = world.spaces.find((x) => x.id === id);
  const arrivedAt = ph.route?.arrivedAt ?? now;
  const reasons = [
    ['notthere', 'It was not there', 'No space at the kerb when you arrived.', 'Es war nicht da', 'Am Straßenrand war bei deiner Ankunft kein Platz.'],
    ['first', 'Someone else got there first', 'The space was real. Nothing is removed.', 'Jemand war schneller', 'Der Platz war echt. Es wird nichts entfernt.'],
    ['banned', 'Parking is not allowed here', 'A crossing or a driveway. Never a space.', 'Hier darf man nicht parken', 'Eine Kreuzung oder Einfahrt. Nie ein Platz.'],
    ['tight', 'The space is too tight', 'Real kerb, too short for your car.', 'Der Platz ist zu eng', 'Echter Straßenrand, zu kurz für dein Auto.'],
  ];
  return (
    <Screen left={t('What happened', 'Was ist passiert')} right={sp ? streetById(sp.street).short : ''} back
      foot={<Btn kind="cancel" onPress={() => acts.back()}>{t('Cancel', 'Abbrechen')}</Btn>}
    >
      <Strip ghost>{t(`Reported free ${hm(sp?.freedAt ?? arrivedAt)} · you arrived ${hm(arrivedAt)}`, `Als frei gemeldet ${hm(sp?.freedAt ?? arrivedAt)} · du kamst ${hm(arrivedAt)}`)}</Strip>
      <RowList>
        {reasons.map(([why, en, enD, de, deD]) => <ReasonRow key={why} title={t(en, de)} desc={t(enD, deD)} onPress={() => acts.reportReason(why)} />)}
      </RowList>
      <Micro>{t('One tap. Other drivers do not see who reported.', 'Ein Tipp. Andere Fahrer sehen nicht, wer gemeldet hat.')}</Micro>
      <Notice icon="info">
        <B color={C.ink}>{t('Three drivers remove a space.', 'Drei Fahrer entfernen einen Platz.')}</B>{' '}
        {t('One report does not, and someone else getting there first is not a report against the kerb.', 'Eine Meldung reicht nicht, und dass jemand schneller war, ist keine Meldung gegen den Straßenrand.')}
      </Notice>
    </Screen>
  );
}

// ------------------------------------------------------------------ taken while you drove
export function Taken() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const world = useStore((st) => st.world);
  const lostId = ph.lost?.spaceId ?? 'sp1';
  const sp = world.spaces.find((x) => x.id === lostId);
  const { rows, now } = useNextBest(lostId, ph.pos);
  if (!sp) return <Nothing404 back />;
  const away = showDist(findRoute(ph.pos, spacePos(sp)).len);
  const best = rows[0];
  const bestD = best ? driveDist(ph.pos, best) : 0;
  return (
    <Screen left={streetById(sp.street).short} right={t(`Still ${away} m away`, `Noch ${away} m entfernt`)}
      foot={
        <>
          {best ? (
            <Btn icon={<ArrowR />} onPress={() => acts.takeMeThere(best.id)}>{t(`Take me to ${streetName(best.street)}`, `Zur ${streetName(best.street)}`)} · {t('arrive', 'Ankunft')} {hmCeil(now + (bestD / DRIVE_SPEED) * 1000)}</Btn>
          ) : (
            <Btn icon={<ArrowR />} onPress={() => acts.go('nothing')}>{t('See when it usually opens up', 'Wann es meist frei wird')}</Btn>
          )}
          <Btn kind="outline" onPress={() => acts.backTo('list')}>{t('Show me everything nearby', 'Alles in der Nähe zeigen')}</Btn>
          <Micro>{t('Nothing to report. This happens on open kerb.', 'Nichts zu melden. Das passiert am offenen Straßenrand.')}</Micro>
        </>
      }
    >
      <GonePlaque top={t('Taken while you drove', 'Vergeben, während du fuhrst')} line={t(`Somebody parked there at ${hm(ph.lost?.at ?? now)}. You were still ${away} m away.`, `Um ${hm(ph.lost?.at ?? now)} hat dort jemand geparkt. Du warst noch ${away} m entfernt.`)} />
      <Notice icon="info">{t('We stopped the route rather than send you the rest of the way to nothing.', 'Wir haben die Route beendet, statt dich umsonst weiterfahren zu lassen.')}</Notice>
      <NextRows rows={rows} from={ph.pos} now={now} label={t(`Next best, ${best ? showDist(bestD) : 0} m from where you are now`, `Nächstbester Platz, ${best ? showDist(bestD) : 0} m von deinem Standort`)} />
    </Screen>
  );
}
