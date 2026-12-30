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
import { getCachedStreet } from '../services/reverseGeocode';
import { REROUTE_CONFIG, actions, computeSoftThreshold, streetName, tripInfo, useActs, useNow, usePh, usePhoneId, useStore } from '../world/store';
import { DRIVE_SPEED, OPENINGS, OPENINGS_START, PEAK_AT, ageMin, driveDist, listed, showDist, spacePt, spaceTitle } from '../world/data';
import { ALERT_DURATION_MS, DAY, MIN, dateLabel, hm, hmCeil, mmss, tier } from '../lib/clock';
import { netPt, nextManeuver, pointAlong, route as findRoute, snap, streetById } from '../world/geo';
import { nextLiveManeuver } from '../lib/polyline';
import { buildLiveNavigationVisual } from '../lib/geoCoords';
import { ageWord, byCar, toldLine } from '../lib/text';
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
            <SignRow key={x.id} street={spaceTitle(x)} sub={`${showDist(driveDist(from, x))} M · ${x.quarter ?? quarterOf(x.street)}`} tier={tier(a)}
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
function localAlertTime(value) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return null;
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function alertLocation(ph, t) {
  const session = ph.alertSession;
  if (!session.follow) {
    const place = ph.savedPlaces?.find(item => item.id === ph.selectedSavedPlaceId);
    if (place?.label === 'HOME') return t('Home', 'Zuhause');
    if (place?.label === 'OFFICE') return t('Office', 'Büro');
    if (place) return place.name || t('Saved place', 'Gespeicherter Ort');
    if (ph.selectedRoad?.street) return ph.selectedRoad.street;
    if (ph.selectedRoad?.label) return ph.selectedRoad.label.split(',')[0];
  }
  return getCachedStreet(session.latitude, session.longitude) || t('Around you', 'In deiner Nähe');
}

export function Armed() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const now = useNow();
  const session = ph.alertSession;
  const location = session ? alertLocation(ph, t) : streetName(ph.watch?.street ?? ph.target ?? 'venloer');
  const since = session ? localAlertTime(session.startedAt) : hm(ph.watch?.since ?? now);
  const remaining = session
    ? Date.parse(session.expiresAt) - Date.now()
    : ALERT_DURATION_MS - (now - (ph.watch?.since ?? now));
  const noPush = session && ['denied', 'unavailable'].includes(ph.perms.notif);
  return (
    <Screen
      left={t('Watching', 'Beobachtet')}
      back
      onBack={() => acts.openStopAlertModal()}
      right={<Text numberOfLines={1} style={din(12, 2, C.white, { maxWidth: s(155), opacity: 0.92 })}>{location}</Text>}
      foot={<Btn kind="cancel" icon={<Ico n="close" s={16} c={C.red} w={3.4} />} onPress={() => acts.stopWatching()}>{t('Stop watching', 'Nicht mehr beobachten')}</Btn>}
    >
      <AmberPlaque
        top={t('Alert armed', 'Alarm ist aktiv')}
        line={session
          ? t(`Watching for a free space within ${session.radiusMeters} m. Time left`, `Wir suchen im Umkreis von ${session.radiusMeters} m. Verbleibende Zeit`)
          : t('Watching for a free space on this street. Time left', 'Wir suchen in dieser Straße. Verbleibende Zeit')}
        time={mmss(remaining)}
      />
      {since && <Strip>{t('Watching since', 'Beobachtet seit')} {since}</Strip>}
      <Notice icon="bell">
        {noPush ? t('Push notifications are off. Keep the app open to see new spaces.', 'Push-Mitteilungen sind aus. Lass die App geöffnet, um freie Plätze zu sehen.') : (
          <><B color={C.ink}>{t('You can close the app.', 'Du kannst die App schließen.')}</B> {t('We watch the street so you can stop circling.', 'Wir beobachten die Straße, damit du nicht mehr kreisen musst.')}</>
        )}
      </Notice>
      <View style={{ backgroundColor: C.bg, borderRadius: ms(10, 0.4), padding: s(14), alignItems: 'center' }}>
        <Mascot pose="watching" w={150} label={t('A meerkat on watch', 'Ein Erdmännchen hält Ausschau')} />
      </View>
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
  const d = driveDist(ph.gps ?? ph.pos, sp);
  const told = toldLine(t, ph.ping?.told ?? 0);
  const titleText = sp?.isBackend ? spaceTitle(sp) : streetName(sp.street);
  return (
    <LockFrame time={hm(now)} date={dateLabel(now, lang === 'de')} micro={t('At most three of these for one wait.', 'Höchstens drei davon pro Wartezeit.')}>
      <LockCard right={t('now', 'jetzt')}
        title={t(`A space just freed: ${titleText}`, `Gerade wurde ein Platz frei: ${titleText}`)}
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
  const d = driveDist(ph.gps ?? ph.pos, sp);
  const age = ageMin(sp, now);
  const told = toldLine(t, ph.ping?.told ?? 0);
  const eta = (d / DRIVE_SPEED) * 1000;
  return (
    <Screen left={sp.isBackend ? spaceTitle(sp) : streetById(sp.street).short} right={`${t('Freed', 'Frei seit')} ${hm(sp.freedAt ?? now)}`} back
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => acts.takeMeThere(sp.id)}>{t('Take me there', 'Bring mich hin')} · {t('arrive', 'Ankunft')} {hmCeil(now + eta)}</Btn>
          <TextLink onPress={() => acts.waitForNext()}>{t('Or wait for the next one. We keep watching.', 'Oder auf den nächsten warten. Wir schauen weiter.')}</TextLink>
        </>
      }
    >
      <PSign size="mid" />
      <Text style={[dinC(46, 2, tier(age) === 'g3' ? C.grey : C.green, { lineHeight: rf(46), textTransform: 'uppercase' }), { textAlign: 'center' }]}>{ageWord(t, age)}</Text>
      <Text style={[din(26, 1.5, C.ink, { lineHeight: rf(26) * 1.1 }), { textAlign: 'center' }]}>{spaceTitle(sp)}</Text>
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
const ARROW_SLIGHT_RIGHT = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><g><path d="M36,92 L36,56 Q36,42 48,32 L72,18" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><polygon points="56,6 96,6 76,40" fill="#0A4C9B"/></g></svg>';
const ARROW_SLIGHT_LEFT = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><g transform="translate(110,0) scale(-1,1)"><path d="M36,92 L36,56 Q36,42 48,32 L72,18" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><polygon points="56,6 96,6 76,40" fill="#0A4C9B"/></g></svg>';
const ARROW_SHARP_RIGHT = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><g><path d="M28,92 L28,38 Q28,18 48,28 L72,46" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><polygon points="78,24 98,64 56,62" fill="#0A4C9B"/></g></svg>';
const ARROW_SHARP_LEFT = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><g transform="translate(110,0) scale(-1,1)"><path d="M28,92 L28,38 Q28,18 48,28 L72,46" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><polygon points="78,24 98,64 56,62" fill="#0A4C9B"/></g></svg>';
const ARROW_UTURN = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><g><path d="M34,92 L34,34 A22,22 0 0 1 78,34 L78,56" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><polygon points="58,52 98,52 78,86" fill="#0A4C9B"/></g></svg>';
const ARROW_ROUNDABOUT = '<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg"><g><path d="M55,92 L55,70" fill="none" stroke="#0A4C9B" stroke-width="17" stroke-linecap="round"/><circle cx="55" cy="48" r="20" fill="none" stroke="#0A4C9B" stroke-width="15"/><path d="M72,36 L88,20" fill="none" stroke="#0A4C9B" stroke-width="14" stroke-linecap="round"/><polygon points="72,6 104,6 98,36" fill="#0A4C9B"/></g></svg>';

const ARROW_MAP = {
  straight: ARROW_STRAIGHT,
  right: ARROW_RIGHT,
  left: ARROW_LEFT,
  'slight-right': ARROW_SLIGHT_RIGHT,
  'slight-left': ARROW_SLIGHT_LEFT,
  'sharp-right': ARROW_SHARP_RIGHT,
  'sharp-left': ARROW_SHARP_LEFT,
  uturn: ARROW_UTURN,
  roundabout: ARROW_ROUNDABOUT,
};

function TurnArrow({ kind }) {
  if (kind === 'arrive') return <View style={{ alignSelf: 'center' }}><Ico n="check" s={44} c={C.green} w={3.4} /></View>;
  const xml = ARROW_MAP[kind] ?? ARROW_STRAIGHT;
  return <View style={{ alignSelf: 'center' }}><SvgXml xml={xml} width={s(52)} height={s(45)} /></View>;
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
  const isLive = Boolean(trip.isLiveRoute);
  const isGuest = ph.accountType === 'GUEST' || ph.auth === 'guest';
  const info = tripInfo(trip, now, DRIVE_SPEED, ph.gps);
  const arrived = info.arrived || !!trip.arrivedAt;

  let at = trip.to;
  let rest = trip;
  let kind = 'arrive';
  let dist = showDist(info.rest);
  let intoText = t(`Head to ${spaceTitle(sp)}`, `Weiter nach ${spaceTitle(sp)}`);
  let youPos = trip.lngLats ? (ph.gps ?? ph.pos) : at;
  let heading = typeof ph.gps?.heading === 'number' ? ph.gps.heading : null;

  if (!isLive) {
    at = arrived ? trip.to : snap(pointAlong(info.route, info.travelled).pt);
    rest = trip.lngLats ? { ...findRoute(at, trip.to), lngLats: trip.lngLats } : findRoute(at, trip.to);
    const man = nextManeuver(info.route, info.travelled);
    kind = arrived ? 'arrive' : man.kind === 'arrive' && man.dist > 14 ? 'straight' : man.kind;
    dist = showDist(trip.apiDistance && !arrived ? Math.max(0, trip.apiDistance - info.travelled) : man.kind === 'arrive' ? rest.len : man.dist);
    const street = streetName(man.into);
    intoText =
      kind === 'right' ? t(`Right into ${street}`, `Rechts in die ${street}`)
        : kind === 'left' ? t(`Left into ${street}`, `Links in die ${street}`)
          : t(`Straight on to ${spaceTitle(sp)}`, `Geradeaus bis ${spaceTitle(sp)}`);
    youPos = trip.lngLats ? (ph.gps ?? ph.pos) : at;
  } else {
    const rawPos = ph.gps ?? trip.from;
    const snapLimit = computeSoftThreshold(ph.gps?.accuracy);
    const visual = buildLiveNavigationVisual(trip, rawPos, snapLimit);
    const proj = visual.proj;
    youPos = visual.youPos;
    rest = visual.route;
    const liveMan = arrived
      ? { kind: 'arrive', distToTurn: 0, en: spaceTitle(sp), de: spaceTitle(sp) }
      : nextLiveManeuver(trip, proj, info.rest, spaceTitle(sp));

    kind = arrived ? 'arrive' : liveMan.kind;
    dist = arrived ? 0 : showDist(liveMan.distToTurn);

    if (heading === null) {
      heading = proj?.segmentBearing ?? trip.routeBearing ?? null;
    }

    if (trip.rerouting) {
      intoText = t(
        `Recalculating... (${(trip.rerouteCount ?? 0) + 1})`,
        `Route wird neu berechnet... (${(trip.rerouteCount ?? 0) + 1})`,
      );
    } else if (trip.loadingRoute) {
      intoText = t(`Calculating route to ${spaceTitle(sp)}...`, `Route nach ${spaceTitle(sp)} wird berechnet...`);
    } else {
      intoText = t(liveMan.en, liveMan.de);
    }
  }

  const fitPts = isLive ? undefined : [trip.lngLats ? (ph.gps ?? ph.pos) : netPt(at), spacePt(sp)];
  const age = ageMin(sp, now);
  return (
    <Screen left={t('On the way', 'Unterwegs')} right={arrived ? `${t('Arrived', 'Angekommen')} ${hm(trip.arrivedAt ?? now)}` : `${t('Arrive', 'Ankunft')} ${hmCeil(now + (isLive ? info.etaMs : (trip.apiDuration ? trip.apiDuration * 1000 : info.etaMs)))}`} flush
      foot={
        <>
          <Strip ghost>
            {trip.rerouting
              ? t(`Recalculating route (${(trip.rerouteCount ?? 0) + 1})...`, `Route wird neu berechnet (${(trip.rerouteCount ?? 0) + 1})...`)
              : arrived
                ? t('You reached the destination. Mark parked or report if gone.', 'Ziel erreicht. Parken bestätigen oder melden, falls weg.')
                : t(`Space still marked free · Freed ${age} min ago`, `Platz noch als frei markiert · Frei seit ${age} Min.`)}
          </Strip>
          {isLive && !arrived && (trip.rerouteCount ?? 0) >= REROUTE_CONFIG.MAX_REROUTES_PER_SESSION && !trip.rerouting ? (
            <Btn kind="outline" onPress={() => acts.rerouteNow()}>{t('Recalculate', 'Neu berechnen')}</Btn>
          ) : null}
          {isLive && arrived ? (
            <>
              <Btn icon={<ArrowR />} onPress={() => acts.go('markparked')}>{t('I have arrived · Park here', 'Angekommen · Hier parken')}</Btn>
              <TextLink
                onPress={() => {
                  if (isGuest) {
                    acts.promptGoogleUpgrade(
                      t('Reporting a spot requires a Google account. Please sign in with Google first.', 'Zum Melden eines Parkplatzes bitte zuerst mit Google anmelden.'),
                    );
                    return;
                  }
                  acts.go('rwhy');
                }}
              >
                {t('Space not there? Report', 'Platz nicht da? Melden')}
              </TextLink>
            </>
          ) : null}
          <Btn kind="cancel" icon={<Ico n="close" s={16} c={C.red} w={3.4} />} onPress={() => acts.cancelRoute()}>{t('Cancel route', 'Route abbrechen')}</Btn>
        </>
      }
    >
      <View style={{ paddingHorizontal: s(14), paddingTop: vs(8), gap: ms(6) }}>
        <Plaque style={{ flexDirection: 'row', alignItems: 'center', gap: s(14), paddingVertical: vs(10), paddingHorizontal: s(14) }}>
          <TurnArrow kind={kind} />
          <View style={{ flex: 1, minWidth: 0 }}>
            {arrived ? (
              <>
                <Text style={[dinC(28, 1.5, C.ink, { lineHeight: rf(28) })]}>{t('ARRIVED', 'ANGEKOMMEN')}</Text>
                <Text numberOfLines={2} style={[din(12, 1.4, C.grey), { marginTop: 2 }]}>{spaceTitle(sp)} · {t('look for the green kerb', 'such den grünen Randstein')}</Text>
              </>
            ) : (
              <>
                <Text style={[dinC(40, 1, C.ink, { lineHeight: rf(40) })]}>
                  {dist >= 1000 ? `${(dist / 1000).toFixed(1)} KM` : `${dist} M`}
                </Text>
                <Text numberOfLines={2} style={[din(12.5, 1.4, C.grey), { marginTop: 2 }]}>{intoText}</Text>
                {isLive && !trip.rerouting && !trip.loadingRoute ? (
                  <Text numberOfLines={1} style={[din(9.5, 1.2, C.greyLt), { marginTop: 2 }]}>
                    {t(
                      `${showDist(info.rest)} M TO DESTINATION`,
                      `${showDist(info.rest)} M BIS ZUM ZIEL`,
                    )}
                  </Text>
                ) : null}
              </>
            )}
          </View>
        </Plaque>
        <Ribbon />
      </View>
      <KerbMap fill flush now={now} car={ph.car} you={youPos} heading={heading} followUser={isLive} route={rest} spaces={[sp]} allSpaces={world.spaces} fit={fitPts} zoom={isLive ? 2 : 1} label={t('Route to the space', 'Route zum Platz')} style={{ marginTop: 6 }} />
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
  const origin = ph.gps ?? ph.pos;
  const { rows, now } = useNextBest(id, origin);
  if (!sp) return <Nothing404 back />;
  const arrivedAt = ph.route?.arrivedAt ?? now;
  const nearest = rows[0] ? showDist(driveDist(origin, rows[0])) : 0;
  return (
    <Screen left={sp.isBackend ? spaceTitle(sp) : streetById(sp.street).short} right={`${t('Arrived', 'Angekommen')} ${hm(arrivedAt)}`}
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
  const origin = ph.gps ?? ph.pos;
  const { rows, now } = useNextBest(lostId, origin);
  if (!sp) return <Nothing404 back />;
  const away = showDist(driveDist(origin, sp));
  const best = rows[0];
  const bestD = best ? driveDist(origin, best) : 0;
  return (
    <Screen left={sp.isBackend ? spaceTitle(sp) : streetById(sp.street).short} right={t(`Still ${away} m away`, `Noch ${away} m entfernt`)}
      foot={
        <>
          {best ? (
            <Btn icon={<ArrowR />} onPress={() => acts.takeMeThere(best.id)}>{t(`Take me to ${spaceTitle(best)}`, `Zur ${spaceTitle(best)}`)} · {t('arrive', 'Ankunft')} {hmCeil(now + (bestD / DRIVE_SPEED) * 1000)}</Btn>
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
      <NextRows rows={rows} from={origin} now={now} label={t(`Next best, ${best ? showDist(bestD) : 0} m from where you are now`, `Nächstbester Platz, ${best ? showDist(bestD) : 0} m von deinem Standort`)} />
    </Screen>
  );
}
