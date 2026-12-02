import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import {
  AmberPlaque, ArrowR, B, Btn, Caps, Ico, Lbl, Lede, Micro, MicroLink, Notice, PlaceRow, PSign, PulseRing, Plaque, Ribbon, RowBadge, RowList, Screen,
  SignRow, Strip, Tbl, TblRow, TextLink, Title,
} from '../ui/components';
import { KerbMap } from '../map/KerbMap';
import { useT } from '../lib/i18n';
import { actions, streetName, useActs, useNow, usePh, useStore, usePhoneId } from '../world/store';
import { ADDRESSES, PLACES, STREET_ANCHOR, ageMin, driveDist, fits, listed, showDist, spacePt, tightOnes } from '../world/data';
import { MIN, hm, tier } from '../lib/clock';
import { STREETS, dist, houseNear, netPt, snap, streetById } from '../world/geo';
import { addr } from '../lib/text';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { din, dinC } from '../theme/typography';

const quarterOf = (id) => streetById(id).quarter;

function useListed() {
  const ph = usePh();
  const spaces = useStore((st) => st.world.spaces);
  const now = useNow();
  const from = actions.originPos(usePhoneId());
  const rows = listed(spaces, now, ph.car, from, ph.settings.dist);
  const tight = tightOnes(spaces, now, ph.car);
  return { ph, spaces, now, from, rows, tight };
}

// ------------------------------------------------------------------ home
function PlaceBtn({ icon, text, on, quiet, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }}
      style={({ pressed }) => [{ flex: 1, minWidth: 0, minHeight: ms(56), alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 2, borderRadius: ms(8, 0.4), borderWidth: bw(2), borderColor: on ? C.blue : quiet ? C.line : C.blue, backgroundColor: on ? C.blue : '#fff' }, pressed && { transform: [{ scale: 0.97 }] }]}>
      {on ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: bw(2), borderColor: '#fff', borderRadius: ms(6, 0.4) }} /> : null}
      <Ico n={icon} s={20} c={on ? '#fff' : quiet ? C.grey : C.blue} w={2.6} />
      <Text numberOfLines={1} style={din(9, 0.6, on ? '#fff' : quiet ? C.grey : C.blue)}>{text}</Text>
    </Pressable>
  );
}

export function Home() {
  const t = useT();
  const acts = useActs();
  const { ph, spaces, now } = useListed();
  const label = ph.origin === 'here' ? t('Right here', 'Genau hier') : ph.origin === 'street' ? t('Searched street', 'Gesuchte Straße') : t(PLACES.find((p) => p.id === ph.origin).label[0], PLACES.find((p) => p.id === ph.origin).label[1]);
  const leave = () => {
    if (!ph.parked) { acts.go('leaveunknown'); return; }
    acts.go(dist(netPt(ph.pos), netPt(ph.parked.pos)) < 50 ? 'confirm' : 'yourcar');
  };
  const find = () => { if (ph.offline) acts.go('offline'); else acts.search(ph.origin === 'street' ? 'here' : ph.origin); };
  return (
    <Screen
      left="Ehrenfeld"
      right={(
        <>
          <Text style={[din(12, 2, '#fff'), { opacity: 0.92 }]}>{label}</Text>
          <Pressable onPress={() => acts.go('profile')} accessibilityRole="button" accessibilityLabel={t('You', 'Du')} style={{ width: s(44), height: s(44), marginVertical: -8, marginRight: -12, alignItems: 'center', justifyContent: 'center' }}>
            <Ico n="user" s={22} c="#fff" w={2.6} />
          </Pressable>
        </>
      )}
      flush
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={find}>{t('Find a space', 'Parkplatz finden')}</Btn>
          <View style={{ flexDirection: 'row', gap: s(7) }}>
            <PlaceBtn icon="locate" text={t('Here', 'Hier')} on={ph.origin === 'here'} onPress={() => acts.patch({ origin: 'here', target: null })} />
            <PlaceBtn icon="home" text={t('Home', 'Zuhause')} on={ph.origin === 'home'} onPress={() => acts.patch({ origin: 'home', target: null })} />
            <PlaceBtn icon="briefcase" text={t('Office', 'Büro')} on={ph.origin === 'office'} onPress={() => acts.patch({ origin: 'office', target: null })} />
            <PlaceBtn icon="search" text={t('Search', 'Suche')} quiet onPress={() => acts.go('search')} />
            <PlaceBtn icon="plus" text={t('Add new', 'Neu')} quiet onPress={() => acts.go('places')} />
          </View>
          <Btn kind="outline" onPress={leave}>{t('I am leaving a space', 'Ich fahre gleich los')}</Btn>
          <Micro>
            {t('Leaving one? Tell us even if you never marked it.', 'Du fährst los? Sag es uns, auch wenn du nie geparkt hast.') + '\n'}
            <MicroLink onPress={() => acts.sheet({ kind: 'demo' })}>{t('Prototype · sample data', 'Prototyp · Beispieldaten')}</MicroLink>
          </Micro>
        </>
      }
    >
      <KerbMap fill flush now={now} car={ph.car} you={ph.pos} allSpaces={spaces} zoom={1} label={t('Map of your surroundings', 'Karte deiner Umgebung')} />
    </Screen>
  );
}

// ------------------------------------------------------------------ searching
export function Searching() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  useEffect(() => {
    const h = setTimeout(() => acts.resolveSearch(), 1800);
    return () => clearTimeout(h);
  }, [acts]);
  const street = ph.target ? streetName(ph.target) : null;
  return (
    <Screen left={t('Looking', 'Suche läuft')} right={street ?? t('Around you', 'Um dich herum')}
      foot={
        <>
          <Btn kind="outline" onPress={() => acts.back()}>{t('Cancel', 'Abbrechen')}</Btn>
          <Micro>{t('Usually under two seconds.', 'Meist unter zwei Sekunden.')}</Micro>
        </>
      }
    >
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: ms(16) }}>
        <View style={{ width: s(168), height: s(168), alignItems: 'center', justifyContent: 'center' }}>
          <PulseRing size={s(168)} radius={ms(28)} />
          <PSign size="big" />
        </View>
        <Title style={{ marginTop: 10 }}>{street ? t(`Looking at\n${street}.`, `Ich schaue mir\n${street} an.`) : t('Looking at\nfour streets.', 'Ich schaue mir\nvier Straßen an.')}</Title>
        <Lede center size={15}>{t('Checking what drivers have reported around you recently.', 'Ich prüfe, was Fahrer in deiner Umgebung zuletzt gemeldet haben.')}</Lede>
        <View style={{ width: '100%', marginTop: 6 }}><Ribbon /></View>
      </View>
    </Screen>
  );
}

// ------------------------------------------------------------------ the list
export function SpacesList() {
  const t = useT();
  const acts = useActs();
  const { ph, spaces, now, from, rows, tight } = useListed();
  const [sel, setSel] = useState(null);
  const newest = rows.length && tier(ageMin(rows[0], now)) === 'g1' ? rows[0].id : null;
  const pick = (id) => { setSel(id); acts.sheet({ kind: 'detail', id }); };
  const focus = sel ? spacePt(spaces.find((x) => x.id === sel) ?? rows[0] ?? spaces[0]) : undefined;
  const fitPts = useMemo(() => [netPt(from), ...rows.map(spacePt)], [from, rows]);
  const label = (sp) => `${streetName(sp.street)} ${sp.no}`;
  return (
    <Screen left={t('Spaces near you', 'In deiner Nähe')} right={rows.length ? `${rows.length} ${rows.length === 1 ? t('space', 'Platz') : t('spaces', 'Plätze')}` : t('None yet', 'Noch keine')} back pad0
      foot={rows.length === 0 ? <Btn onPress={() => acts.go('nothing')} icon={<ArrowR />}>{t('See when this street opens up', 'Wann hier meist etwas frei wird')}</Btn> : undefined}
    >
      <KerbMap now={now} car={ph.car} you={from} spaces={rows} allSpaces={spaces} fit={sel ? undefined : fitPts} focus={focus} zoom={1} selected={sel} onSelect={pick} height={236} style={{ marginHorizontal: -s(18) }} flush />
      <View style={{ height: 0 }} />
      {rows.length > 0 ? (
        <RowList>
          {rows.map((sp) => {
            const a = ageMin(sp, now), tt = tier(a);
            return <SignRow key={sp.id} street={label(sp)} sub={`${showDist(driveDist(from, sp))} M · ${quarterOf(sp.street)}`} tier={tt} lbl={t('Freed', 'Frei seit')} num={`${a} MIN`} dot={tt === 'g1'} pulse={sp.id === newest} stale={tt === 'g3'} onPress={() => pick(sp.id)} />;
          })}
          {tight.map((sp) => <SignRow key={sp.id} street={label(sp)} sub={t('Too tight for your car', 'Zu eng für dein Auto')} tier="g3" lbl={t('Freed', 'Frei seit')} num={`${ageMin(sp, now)} MIN`} tight />)}
        </RowList>
      ) : (
        <Plaque quiet style={{ alignItems: 'center' }}>
          <Caps size={14} spacing={1.6} color={C.grey}>{t('Nothing reported here', 'Hier nichts gemeldet')}</Caps>
          <Lede center size={14} style={{ marginTop: 8 }}>{t('No driver has passed on a space around here recently.', 'Zuletzt hat hier kein Fahrer einen Platz weitergegeben.')}</Lede>
        </Plaque>
      )}
      <Strip ghost>{t('Every space reported by a driver · Nothing imported', 'Jeder Platz von einem Fahrer gemeldet · Nichts importiert')}</Strip>
      {rows.length > 0 ? <TextLink onPress={() => acts.go('nothing')}>{t('None of these? See when it opens up', 'Nichts dabei? Wann hier frei wird')}</TextLink> : null}
    </Screen>
  );
}

// ------------------------------------------------------------------ street unknown
export function StreetUnknown() {
  const t = useT();
  const acts = useActs();
  const { now, spaces } = useListed();
  const target = usePh().target;
  const best = spaces.filter((x) => x.status === 'free').sort((a, b) => ageMin(a, now) - ageMin(b, now))[0];
  const away = best && target && STREET_ANCHOR[target] ? showDist(driveDist(STREET_ANCHOR[target], best)) : null;
  return (
    <Screen left={target ? streetName(target) : t('This street', 'Diese Straße')} right={t('Unknown', 'Unbekannt')} back
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => acts.go('confirm')}>{t('I am leaving a space here', 'Ich fahre hier gleich los')}</Btn>
          <Btn kind="outline" onPress={() => acts.backTo('list')}>{t('Show me streets we know', 'Bekannte Straßen zeigen')}</Btn>
          <Micro>{t('One report is all it takes to put a street on the map.', 'Eine Meldung reicht, um eine Straße auf die Karte zu bringen.')}</Micro>
        </>
      }
    >
      <View style={{ paddingTop: 6 }}><PSign size="big" ghost box={150} /></View>
      <Title>{t('Nobody has reported\nthis street yet.', 'Auf dieser Straße\nhat noch niemand\ngemeldet.')}</Title>
      <Lede center size={15}>{t('Parkit only knows a street once a driver tells it something. On this one, nobody has. We would rather say that than guess.', 'Parkit kennt eine Straße erst, wenn ein Fahrer etwas meldet. Hier hat das noch keiner. Das sagen wir lieber, als zu raten.')}</Lede>
      <Strip ghost>{away ? t(`Nearest street we do know · ${away} m`, `Nächste Straße, die wir kennen · ${away} m`) : t('Nearest street we do know', 'Nächste Straße, die wir kennen')}</Strip>
      {best ? <SignRow street={streetName(best.street)} sub={`${away ?? showDist(0)} M · ${best.quarter}`} tier={tier(ageMin(best, now))} lbl={t('Freed', 'Frei seit')} num={`${ageMin(best, now)} MIN`} dot onPress={() => acts.backTo('list')} /> : null}
    </Screen>
  );
}

// ------------------------------------------------------------------ address search
export function AddressSearch() {
  const t = useT();
  const acts = useActs();
  const { ph, spaces, now } = useListed();
  const [q, setQ] = useState('');
  const free = (id) => spaces.filter((x) => x.street === id && x.status === 'free' && ageMin(x, now) <= 45 && fits(ph.car, x)).length;
  const distTo = (id) => showDist(dist(netPt(ph.pos), netPt(STREET_ANCHOR[id] ?? snap(netPt(ph.pos), id))));
  const known = (id) => spaces.some((x) => x.street === id);
  const all = STREETS.map((x) => x.id);
  const matches = q.trim() ? all.filter((id) => streetName(id).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12) : ADDRESSES.map((a) => a.street);
  const go = (id) => acts.search('street', id);
  const locOff = ph.perms.loc === 'denied';
  return (
    <Screen left={t('Search', 'Suche')} right={t('Köln only', 'Nur Köln')} back>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(10), backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.blue, borderRadius: ms(10, 0.4), paddingHorizontal: s(14), minHeight: ms(56) }}>
        <Ico n="search" s={20} c={C.blue} w={2.8} />
        <TextInput value={q} onChangeText={setQ} placeholder={t('Street in Köln', 'Straße in Köln')} placeholderTextColor={C.greyLt}
          accessibilityLabel={t('Search a street in Köln', 'Straße in Köln suchen')} autoCorrect={false} autoCapitalize="none"
          style={[din(15, 1.3, C.ink, { textTransform: 'none' }), { flex: 1, minHeight: ms(50), padding: 0 }]} />
      </View>
      <PlaceRow icon="locate" name={t('Use my current location', 'Meinen Standort nutzen')} sub={locOff ? t('Location is off', 'Standort ist aus') : addr(streetName(ph.pos.street), Number(houseNear(ph.pos)) || null)} quiet={locOff} disabled={locOff} onPress={() => acts.search('here')} />
      <Strip ghost>{q.trim() ? t('Streets that match', 'Passende Straßen') : t('Streets near you', 'Straßen in deiner Nähe')}</Strip>
      <RowList>
        {matches.length === 0 ? <Micro>{t('No street with that name in Köln.', 'Keine Straße mit diesem Namen in Köln.')}</Micro> : null}
        {matches.map((id) => {
          const n = free(id), has = known(id);
          return (
            <Pressable key={id} onPress={() => go(id)} accessibilityRole="button"
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: s(14), paddingVertical: vs(12), paddingHorizontal: s(14), backgroundColor: '#fff', borderWidth: bw(3), borderColor: has ? C.blue : C.line, borderRadius: ms(10, 0.4) }, pressed && { backgroundColor: C.pressRow }]}>
              <RowBadge dot={n > 0} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={din(16, 1, C.ink, { lineHeight: rf(16) * 1.14 })}>{streetName(id)}</Text>
                <Text style={[din(11.5, 1.2, C.grey), { marginTop: 3 }]}>{distTo(id)} M · {quarterOf(id)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {has ? (
                  <>
                    <Text style={din(10, 2, C.greyLt)}>{t('Free now', 'Jetzt frei')}</Text>
                    <Text style={[dinC(34, 0.5, n > 0 ? C.green : C.grey, { lineHeight: rf(34) }), { marginTop: 2 }]}>{n}</Text>
                  </>
                ) : (
                  <Text style={[din(10, 2, C.greyLt, { lineHeight: rf(10) * 1.4 }), { textAlign: 'right' }]}>{t('No reports', 'Noch keine') + '\n' + t('yet', 'Meldung')}</Text>
                )}
              </View>
              <Ico n="chevron" s={18} c={C.greyLt} w={3} />
            </Pressable>
          );
        })}
      </RowList>
      <Micro>{t('Counted from drivers who left recently.', 'Gezählt von Fahrern, die zuletzt losgefahren sind.') + '\n' + t('A free count is a driver who pressed a button. No report, no number.', 'Eine freie Zahl ist ein Fahrer, der eine Taste gedrückt hat. Keine Meldung, keine Zahl.')}</Micro>
      {!q.trim() ? (
        <>
          <Lbl>{t('Recent searches', 'Letzte Suchen')}</Lbl>
          <Tbl>
            {['wahlen', 'philipp'].map((id, i) => (
              <TblRow key={id} first={i === 0} onPress={() => go(id)}>
                <Text style={[din(14, 1.2, C.ink), { flex: 1 }]}>{streetName(id)}</Text>
                <Text style={din(11, 1.6, C.grey)}>{quarterOf(id)}</Text>
              </TblRow>
            ))}
          </Tbl>
        </>
      ) : null}
    </Screen>
  );
}

// ------------------------------------------------------------------ saved places
export function SavedPlaces() {
  const t = useT();
  const acts = useActs();
  const { ph, spaces, now } = useListed();
  const guest = ph.auth === 'guest' || ph.auth === 'none';
  const rows = PLACES.map((p) => {
    const f = spaces.filter((x) => x.status === 'free' && ageMin(x, now) <= 45 && fits(ph.car, x) && driveDist(p.pos, x) <= ph.settings.dist);
    return { p, free: f.length };
  });
  const lastOn = (id) => {
    const l = spaces.filter((x) => x.street === id && x.freedAt !== null).sort((a, b) => (b.freedAt ?? 0) - (a.freedAt ?? 0))[0];
    return l?.freedAt ?? null;
  };
  const lastRows = ['venloer', 'wahlen', 'philipp'].map((id) => ({ id, at: lastOn(id) }));
  return (
    <Screen left={t('Your places', 'Deine Orte')} right={`${PLACES.length} ${t('saved', 'gespeichert')}`} back>
      <Strip ghost>{t('Counts updated', 'Zahlen aktualisiert')} {hm(now)}</Strip>
      <RowList>
        {rows.map(({ p, free: n }) => (
          <PlaceRow key={p.id} icon={p.id === 'home' ? 'home' : p.id === 'office' ? 'briefcase' : 'gym'} name={t(p.label[0], p.label[1])} sub={`${streetName(p.street)} ${p.no}`}
            fact={n ? t('Free now', 'Jetzt frei') : t('None', 'Keiner') + '\n' + t('free', 'frei')} factStrong={n ? n : undefined} none={!n} chevron={false} onPress={() => acts.search(p.id)} />
        ))}
      </RowList>
      <Micro>{t('Every count comes from a driver who reported leaving.', 'Jede Zahl stammt von einem Fahrer, der das Losfahren gemeldet hat.')}</Micro>
      <Lbl>{t('Last space freed', 'Zuletzt frei geworden')}</Lbl>
      <Tbl>
        {lastRows.map(({ id, at: ts }, i) => (
          <TblRow key={id} first={i === 0}>
            <Text style={[din(14, 1.2, C.ink), { flex: 1 }]}>{streetName(id)}</Text>
            <Text style={dinC(28, 0, C.blue, { lineHeight: rf(28) })}>{ts ? hm(ts) : '-'}</Text>
          </TblRow>
        ))}
      </Tbl>
      <Notice icon="user">{guest ? t('Saved places stay on this phone until you sign in.', 'Gespeicherte Orte bleiben auf diesem Handy, bis du dich anmeldest.') : t('Saved places belong to a signed in driver. That is how they follow you to a new phone.', 'Gespeicherte Orte gehören zu einem angemeldeten Fahrer. So wandern sie auf ein neues Handy mit.')}</Notice>
      <Btn kind="outline" onPress={() => acts.go('search')}>{t('Search an address', 'Adresse suchen')}</Btn>
    </Screen>
  );
}

// ------------------------------------------------------------------ offline
export function Offline() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const now = useNow();
  const spaces = useStore((st) => st.world.spaces);
  const lastSeen = ph.offlineAt ?? now - 8 * MIN;
  const from = actions.originPos(usePhoneId());
  const known = spaces.filter((x) => x.freedAt !== null && x.freedAt <= lastSeen && x.status !== 'gone' && fits(ph.car, x) && lastSeen - (x.freedAt ?? 0) <= 45 * MIN).sort((a, b) => (b.freedAt ?? 0) - (a.freedAt ?? 0));
  const mins = Math.max(1, Math.floor((now - lastSeen) / MIN));
  return (
    <Screen left={t('Offline', 'Offline')} right={`${t('Last seen', 'Zuletzt')} ${hm(lastSeen)}`} back
      foot={
        <>
          <Btn icon={<ArrowR />} onPress={() => { acts.scenario.offline(false); acts.backTo('list'); }}>{t('Try again', 'Erneut versuchen')}</Btn>
          <Micro>{t('Nothing you mark now is lost. It sends when you are back.', 'Nichts, was du jetzt markierst, geht verloren. Es wird gesendet, sobald du wieder online bist.')}</Micro>
        </>
      }
    >
      <AmberPlaque top={t('No connection', 'Keine Verbindung')} line={t(`This is what we knew ${mins} ${mins === 1 ? 'minute' : 'minutes'} ago. Spaces move faster than that.`, `So war es vor ${mins} ${mins === 1 ? 'Minute' : 'Minuten'}. Plätze verschwinden schneller.`)} time={hm(lastSeen)} />
      <RowList>
        {known.length === 0 ? <Micro>{t('Nothing was listed when the connection dropped.', 'Als die Verbindung abbrach, war nichts gelistet.')}</Micro> : null}
        {known.slice(0, 3).map((x) => <SignRow key={x.id} street={`${streetName(x.street)} ${x.no}`} sub={`${showDist(driveDist(from, x))} M · ${quarterOf(x.street)}`} tier="g3" lbl={t('Was freed', 'War frei seit')} num={`${ageMin(x, now)} MIN`} stale />)}
      </RowList>
      <Notice icon="info"><B color={C.ink}>{t('We are not hiding this list from you.', 'Wir verstecken dir diese Liste nicht.')}</B> {t('We are telling you how old it is, so you can decide whether it is still worth the drive.', 'Wir sagen dir, wie alt sie ist, damit du entscheiden kannst, ob sich die Fahrt noch lohnt.')}</Notice>
    </Screen>
  );
}
