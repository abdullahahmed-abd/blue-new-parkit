import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import {
  ArrowR, B, Btn, ConfirmRow, ExitPlaque, Human, Lede, MegaP, MiniP, Micro, Notice, PSign, Plaque, Screen, Stat, StatRow, Strip, TextLink,
} from '../ui/components';
import { KerbMap } from '../map/KerbMap';
import { LockCard, LockFrame } from '../ui/Lock';
import { useLang, useT } from '../lib/i18n';
import { REROUTE_CONFIG, computeSoftThreshold, leavingSpace, occupiedNear, tripInfo, useActs, useNow, usePh, usePhoneId, useStore } from '../world/store';
import { WALK_SPEED, showDist, spacePos, spaceTitle } from '../world/data';
import { DEFAULT_REGION } from '../config/env';
import { useAreaName } from '../services/reverseGeocode';
import { buildLiveNavigationVisual, haversineMeters, isNearEhrenfeld, posToLatLon } from '../lib/geoCoords';
import { MIN, dateLabel, dayIndex, dur, hm } from '../lib/clock';
import { netPt, pointAlong, route as findRoute, snap, streetById } from '../world/geo';
import { addr, ordinal, searchingLine } from '../lib/text';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { din, dinC } from '../theme/typography';

function parkedDisplayAddress(pk, t, areaName) {
  const st = streetById(pk.street);
  if (pk.streetName) {
    return {
      title: `${pk.streetName}${pk.houseNumber ? ` ${pk.houseNumber}` : ''}`,
      sub: areaName || pk.quarter || DEFAULT_REGION.name,
    };
  }
  if (!pk.isBackendCar && isNearEhrenfeld(pk.pos)) {
    return {
      title: pk.displayTitle ?? addr(st.short, pk.no),
      sub: pk.quarter ?? st.quarter,
    };
  }
  return {
    title: t('Pinned location', 'Markierter Standort'),
    sub: areaName || pk.quarter || `${DEFAULT_REGION.name}, ${DEFAULT_REGION.state}`,
  };
}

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
  const title = sp ? spaceTitle(sp) : addr(st.short, null);
  const sub = sp?.quarter ?? st.quarter;
  return (
    <Screen left={t('Confirm', 'Bestätigen')} right={sp?.isBackend ? spaceTitle(sp) : st.short}
      foot={
        <>
          <Btn kind="outline" onPress={() => acts.notYet()}>{t('Not yet, still driving', 'Noch nicht, ich fahre noch')}</Btn>
          <Micro>{t('One tap. Nothing else to fill in.', 'Ein Tipp. Mehr musst du nicht ausfüllen.')}</Micro>
        </>
      }
    >
      <Strip ghost>{t('You stopped at the kerb', 'Du hast am Straßenrand angehalten')}</Strip>
      <Plaque><LocPlaque street={title} sub={sub} /></Plaque>
      <MegaP fit disabled={Boolean(ph.parkBusy)} caption={ph.parkBusy ? t('Saving...', 'Wird gespeichert...') : t('I parked here', 'Hier geparkt')} onPress={() => acts.parkHere()} />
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
  const pkHookLL = pk ? posToLatLon(pk.pos) : null;
  const areaName = useAreaName(pkHookLL?.latitude, pkHookLL?.longitude);

  useEffect(() => {
    if (pk?.isBackendCar) {
      acts.fetchParkedCar();
    }
  }, [acts, pk?.isBackendCar]);

  if (!pk) return <NoCar />;
  const isLive = Boolean(ph.gps || pk.isBackendCar || pk.pos?.latitude || !isNearEhrenfeld(pk.pos));
  const pkLL = posToLatLon(pk.pos);
  const liveDist = ph.gps
    ? Math.round(haversineMeters(ph.gps.latitude, ph.gps.longitude, pkLL.latitude, pkLL.longitude))
    : typeof pk.distanceMeters === 'number'
      ? Math.round(pk.distanceMeters)
      : null;
  const hasGpsDistance = isLive ? liveDist !== null : true;
  const away = isLive ? (liveDist ?? 0) : findRoute(ph.pos, pk.pos).len;
  const canLeave = hasGpsDistance && away <= 50;
  const mins = ph.gps
    ? Math.max(1, Math.round(away / WALK_SPEED / 60))
    : typeof pk.walkMinutes === 'number'
      ? pk.walkMinutes
      : Math.max(1, Math.round(away / WALK_SPEED / 60));
  const ago = now - pk.at;
  const { title, sub } = parkedDisplayAddress(pk, t, areaName);
  const drivers = world.searchers.length;
  const curPos = ph.gps ?? ph.pos;

  return (
    <Screen left={t('Your car', 'Dein Auto')} right={`${t('Since', 'Seit')} ${hm(pk.at)}`} flush
      foot={
        !hasGpsDistance ? (
          <>
            <Btn icon={<ArrowR />} onPress={async () => { await acts.refreshLocation(); acts.fetchParkedCar(); }}>
              {t('Enable GPS for distance', 'GPS für Entfernung aktivieren')}
            </Btn>
            <Btn kind="outline" disabled onPress={() => {}}>{t('Leave spot', 'Platz freigeben')}</Btn>
            <TextLink onPress={() => acts.backTo('home')}>{t('Find a space', 'Parkplatz finden')}</TextLink>
          </>
        ) : !canLeave ? (
          <>
            <Btn icon={<ArrowR />} onPress={() => acts.startWalk()}>{t('Walk to Car', 'Zum Auto gehen')}</Btn>
            <Btn kind="outline" disabled onPress={() => {}}>{t('Leave spot', 'Platz freigeben')}</Btn>
            <TextLink onPress={() => acts.backTo('home')}>{t('Find a space', 'Parkplatz finden')}</TextLink>
          </>
        ) : (
          <>
            <Btn icon={<ArrowR />} onPress={() => acts.go('confirm')}>{t('Leave spot', 'Platz freigeben')}</Btn>
            <Btn kind="outline" onPress={() => acts.backTo('home')}>{t('Find a space', 'Parkplatz finden')}</Btn>
            <Micro>{t('Tap as you get in, not after you drive off.', 'Tippe beim Einsteigen, nicht erst nach der Abfahrt.')}</Micro>
          </>
        )
      }
    >
      <KerbMap fill flush now={now} car={ph.car} you={hasGpsDistance && !canLeave ? curPos : null} carAt={{ pos: pk.pos, label: t('CAR', 'AUTO') }} allSpaces={world.spaces}
        fit={hasGpsDistance && !canLeave ? [curPos, pk.pos] : undefined} focus={!hasGpsDistance || canLeave ? pk.pos : undefined} zoom={2} label={t('Map with your car', 'Karte mit deinem Auto')} />
      <CarInfo>
        <Plaque>
          <LocPlaque street={title} sub={sub} />
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, borderTopWidth: bw(2), borderTopColor: C.line, marginTop: 12, paddingTop: 10 }}>
            <Text style={din(10.5, 1.8, C.greyLt)}>{t('Parked', 'Geparkt')}</Text>
            <Text style={dinC(26, 0.5, C.ink, { lineHeight: rf(26) })}>{ago < MIN ? t('Just now', 'Gerade eben') : dur(ago, lang === 'de')}</Text>
          </View>
        </Plaque>
        {!hasGpsDistance ? (
          <Notice icon="info">
            {t('Location unavailable. Enable GPS to check your distance and get a walking route to your car.', 'Standort nicht verfügbar. Aktiviere GPS für Entfernung und Fußweg zum Auto.')}
          </Notice>
        ) : !canLeave ? (
          <Notice icon="info" tone={C.amber}>
            {t(
              `You are currently too far from your car (${Math.round(away)} m away). You can't leave this spot from here—get a route to your car first.`,
              `Du bist noch zu weit von deinem Auto entfernt (${Math.round(away)} m). Geh zuerst näher heran oder hol dir die Route.`
            )}
          </Notice>
        ) : null}
        {hasGpsDistance ? (
          <StatRow>
            <Stat lbl={t('Walk back', 'Weg zurück')} num={canLeave ? '<1' : String(mins)} sub={`${Math.round(away)} M · ${canLeave || mins === 1 ? t('min', 'Min') : t('mins', 'Min')}`} />
            <Stat lbl={t('Circling near you', 'Suchen in deiner Nähe')} num={String(drivers)} sub={drivers === 1 ? t('driver', 'Fahrer') : t('drivers', 'Fahrer')} />
          </StatRow>
        ) : null}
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
  const pkHookLL = pk ? posToLatLon(pk.pos) : null;
  const areaName = useAreaName(pkHookLL?.latitude, pkHookLL?.longitude);
  if (!trip || !pk) return <NoCar />;
  const isLive = Boolean(trip.isLiveRoute);
  const pkLL = posToLatLon(pk.pos);
  const here = isLive
    ? (ph.gps ?? trip.from)
    : (() => {
        const info = tripInfo(trip, now, WALK_SPEED);
        return info.arrived ? trip.to : snap(pointAlong(info.route, info.travelled).pt);
      })();
  const hereLL = posToLatLon(here);
  const straightDist = isLive
    ? haversineMeters(hereLL.latitude, hereLL.longitude, pkLL.latitude, pkLL.longitude)
    : 0;
  const snapLimit = computeSoftThreshold(ph.gps?.accuracy);
  const visual = isLive ? buildLiveNavigationVisual(trip, here, snapLimit) : null;
  const proj = visual?.proj ?? null;
  const youPos = isLive ? visual.youPos : here;
  const demoRest = isLive ? null : findRoute(here, trip.to);
  const remMeters = isLive
    ? (proj ? Math.max(proj.remainingMeters, straightDist) : (trip.apiDistance ?? straightDist))
    : demoRest.len;
  const totalMeters = isLive ? Math.max(trip.apiDistance ?? remMeters, 1) : Math.max(demoRest.len, 1);
  const mins = isLive && trip.apiDuration && totalMeters > 0
    ? Math.max(1, Math.round((trip.apiDuration * (remMeters / totalMeters)) / 60))
    : Math.max(1, Math.round(remMeters / WALK_SPEED / 60));
  const arrived = isLive ? Boolean(ph.gps && straightDist <= 50) : remMeters <= 50;
  const canLeave = isLive ? arrived : true;
  const { title, sub } = parkedDisplayAddress(pk, t, areaName);
  const drivers = world.searchers.length;
  const heading = isLive
    ? (typeof ph.gps?.heading === 'number' ? ph.gps.heading : (proj?.segmentBearing ?? trip.routeBearing ?? null))
    : null;
  const mapRoute = isLive
    ? { ...(visual?.route ?? trip), isFallback: Boolean(trip.isFallback) }
    : demoRest;
  const mapFit = isLive
    ? undefined
    : [netPt(here), netPt(trip.to)];

  return (
    <Screen left={t('Walk back', 'Zurück zum Auto')} right={trip.rerouting ? t(`Recalculating... (${(trip.rerouteCount ?? 0) + 1})`, `Neu berechnen... (${(trip.rerouteCount ?? 0) + 1})`) : trip.loadingWalk ? t('Loading...', 'Lädt...') : arrived ? t('At your car', 'Am Auto') : `${mins} min`} flush
      foot={
        <>
          {trip.walkError ? (
            <Btn kind="outline" onPress={() => acts.startWalk()}>{t('Retry route', 'Route erneut laden')}</Btn>
          ) : isLive && !arrived && (trip.rerouteCount ?? 0) >= REROUTE_CONFIG.MAX_REROUTES_PER_SESSION && !trip.rerouting ? (
            <Btn kind="outline" onPress={() => acts.walkRerouteNow()}>{t('Recalculate', 'Neu berechnen')}</Btn>
          ) : null}
          <Btn icon={<ArrowR />} disabled={!canLeave} onPress={() => acts.go('confirm')}>
            {canLeave
              ? t('Leave spot', 'Platz freigeben')
              : t(`Walk closer (${Math.round(straightDist)} m left)`, `Noch ${Math.round(straightDist)} m bis 50 m`)}
          </Btn>
          <Btn kind="outline" onPress={() => acts.stopWalk()}>{t('Stop directions', 'Wegführung beenden')}</Btn>
          <Micro>{t('Shown because you asked to walk back, and not before.', 'Nur sichtbar, weil du den Weg zurück wolltest, vorher nicht.')}</Micro>
        </>
      }
    >
      <KerbMap fill flush now={now} car={ph.car} you={youPos} heading={heading} followUser={isLive} route={mapRoute} carAt={{ pos: trip.to, label: t('CAR', 'AUTO') }} allSpaces={world.spaces}
        fit={mapFit} zoom={isLive ? 2 : 1} label={t('Walking route to your car', 'Fußweg zu deinem Auto')} />
      <CarInfo>
        <Plaque>
          <LocPlaque street={title} sub={`${sub} · ${t('your car', 'dein Auto')}`} />
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, borderTopWidth: bw(2), borderTopColor: C.line, marginTop: 12, paddingTop: 10 }}>
            <Text style={din(10.5, 1.8, C.greyLt)}>{t('Parked', 'Geparkt')}</Text>
            <Text style={dinC(26, 0.5, C.ink, { lineHeight: rf(26) })}>{dur(now - pk.at, lang === 'de')}</Text>
          </View>
        </Plaque>
        {trip.walkError ? (
          <Notice icon="info" tone={C.amber}>{trip.walkError}</Notice>
        ) : trip.isFallback ? (
          <Notice icon="info">
            {t('Walking route unavailable, showing straight line.', 'Fußweg nicht verfügbar, zeige Luftlinie.')}
          </Notice>
        ) : null}
        <StatRow>
          <Stat lbl={t('On foot', 'Zu Fuß')} num={String(mins)} sub={`${Math.round(remMeters)} M · ${mins === 1 ? t('min', 'Min') : t('mins', 'Min')}`} />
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
  const sp = cands.length ? cands[i % cands.length] : null;
  const curPos = ph.gps ?? ph.pos;
  const isLive = Boolean(ph.gps || !isNearEhrenfeld(curPos));
  const st = streetById(sp ? sp.street : ph.pos.street);
  const markerPos = sp ? spacePos(sp) : curPos;
  const placeTitle = sp ? spaceTitle(sp) : (isLive ? DEFAULT_REGION.name : addr(st.short, null));
  const placeSub = sp?.quarter ?? (isLive ? t('where you are now', 'dein Standort') : `${st.quarter} · ${t('where you are now', 'dein Standort')}`);
  return (
    <Screen left={t('Leaving from', 'Abfahrt von')} right={t('No car saved', 'Kein Auto')} flush back
      foot={<Btn icon={<ArrowR />} onPress={() => acts.pickLeaving(sp ? sp.id : null)}>{t('This is the space', 'Das ist der Platz')}</Btn>}
    >
      <KerbMap fill flush now={now} car={ph.car} you={curPos} carAt={{ pos: markerPos, label: t('HERE', 'HIER') }} allSpaces={world.spaces}
        focus={markerPos} zoom={2} label={t('The kerb you are leaving', 'Der Platz, den du verlässt')} />
      <CarInfo>
        <Plaque><LocPlaque street={placeTitle} sub={placeSub} /></Plaque>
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
  const whereShort = pk?.isBackendCar ? parkedDisplayAddress(pk, t).title : addr(st.short, pk?.no ?? null);
  const whereLong = pk?.isBackendCar ? parkedDisplayAddress(pk, t).title : addr(st.long, pk?.no ?? null);
  return (
    <LockFrame time={hm(now)} date={dateLabel(now, lang === 'de')} micro={t('Silent, and it stays until you drive off.', 'Lautlos, und sie bleibt, bis du losfährst.')}>
      <LockCard right={t('ongoing', 'laufend')}
        title={t(`Your car is on ${whereShort}`, `Dein Auto steht in der ${whereLong}`)}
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
  const rightLbl = ph.parked
    ? parkedDisplayAddress(ph.parked, t).title
    : (sp?.isBackend ? spaceTitle(sp) : addr(st.short, sp?.no ?? null));
  return (
    <Screen left={t('I am leaving', 'Ich fahre los')} right={rightLbl}
      foot={
        <>
          {ph.carTooFarError ? (
            <Btn icon={<ArrowR />} onPress={() => acts.startWalk()}>{t('Route to Car', 'Route zum Auto')}</Btn>
          ) : null}
          <Btn kind="outline" disabled={Boolean(ph.leaveBusy)} onPress={() => acts.back()}>{t('Not yet, still here', 'Noch nicht, ich bin noch da')}</Btn>
          <Micro>{t('Tap as you get in, not after you drive off.', 'Tippe beim Einsteigen, nicht erst nach der Abfahrt.')}</Micro>
        </>
      }
    >
      <Strip ghost>{searchingStrip(t, world.searchers.length)}</Strip>
      {ph.carTooFarError ? (
        <Notice icon="info" tone={C.amber}>{ph.carTooFarError}</Notice>
      ) : null}
      <MegaP green fit disabled={Boolean(ph.leaveBusy)} caption={ph.leaveBusy ? t('Freeing...', 'Wird freigegeben...') : t('Free this space', 'Platz freigeben')} onPress={() => acts.confirmLeaving()} />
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
  if (r.acceptedAt) {
    return (
      <Screen left={t('Released', 'Freigegeben')} right={hm(r.at)}
        foot={<Btn kind="outline" onPress={() => acts.go('given')}>{t('View history', 'Verlauf ansehen')}</Btn>}>
        <ExitPlaque top={t('Space released', 'Platz freigegeben')} street={r.streetName || t('Pinned location', 'Markierter Standort')} />
        <ConfirmRow>{t('Thanks for passing it on. It may take a moment to appear in your history.', 'Danke fürs Weitergeben. Der Eintrag erscheint in Kürze in deinem Verlauf.')}</ConfirmRow>
      </Screen>
    );
  }
  const st = streetById(r.street);
  const isLiveRelease = r.street === 'live';
  const relStreet = isLiveRelease ? t('Pinned location', 'Markierter Standort') : addr(st.short, r.no);
  const relQuarter = isLiveRelease ? DEFAULT_REGION.name : st.quarter;
  const chaser = other.route && other.route.spaceId === r.spaceId && !other.route.arrivedAt ? other.route : null;
  const arrives = chaser ? now + tripInfo(chaser, now).etaMs : 0;
  const told = r.told;
  const passed = ph.stats.passed;
  return (
    <Screen left={t('Released', 'Freigegeben')} right={hm(r.at)} foot={<Btn kind="outline" onPress={() => acts.go('given')}>{t('Done', 'Fertig')}</Btn>}>
      <ExitPlaque top={t('Space released', 'Platz freigegeben')} street={relStreet} sub={t(`Now the freshest space in ${relQuarter}`, `Jetzt der frischeste Platz in ${relQuarter}`)} />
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

export { Given } from './history';
