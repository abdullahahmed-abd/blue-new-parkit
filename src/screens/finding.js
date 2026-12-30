import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import {
  AmberPlaque, ArrowR, B, Btn, Caps, Ico, Lbl, Lede, Micro, MicroLink, Notice, PlaceRow, PSign, PulseRing, Plaque, Ribbon, RowBadge, RowList, Screen,
  Seg, SignBox, SignRow, Strip, Tbl, TblRow, TextLink, Title,
} from '../ui/components';
import { MAX_OTHER_PLACE_NAME_LEN, MAX_SAVED_PLACES } from '../services/parkitApi';
import { useAreaName } from '../services/reverseGeocode';
import { KerbMap } from '../map/KerbMap';
import { DEFAULT_REGION } from '../config/env';
import { haversineMeters, isNearEhrenfeld, posToLatLon } from '../lib/geoCoords';
import { useT } from '../lib/i18n';
import { actions, streetName, useActs, useNow, usePh, useStore, usePhoneId } from '../world/store';
import { ADDRESSES, PLACES, STREET_ANCHOR, ageMin, driveDist, fits, listed, showDist, spacePt, spaceTitle, tightOnes } from '../world/data';
import { MIN, hm, tier } from '../lib/clock';
import { STREETS, dist, houseNear, netPt, snap, streetById } from '../world/geo';
import { addr } from '../lib/text';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { body, din, dinC } from '../theme/typography';

const quarterOf = (id) => streetById(id).quarter;

function Chip({ on, onPress, children }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!on }}
      style={{
        paddingVertical: vs(6),
        paddingHorizontal: s(10),
        borderRadius: ms(8, 0.4),
        borderWidth: bw(2),
        borderColor: on ? C.blue : C.line,
        backgroundColor: on ? C.blue : '#fff',
      }}
    >
      <Text style={din(10.5, 0.8, on ? '#fff' : C.ink)}>{children}</Text>
    </Pressable>
  );
}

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
function PlaceBtn({ icon, text, on, quiet, onPress, fixedWidth }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }}
      style={({ pressed }) => [
        {
          ...(fixedWidth ? { width: fixedWidth } : { flex: 1, minWidth: 0 }),
          minHeight: ms(52),
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3,
          paddingHorizontal: 4,
          borderRadius: ms(8, 0.4),
          borderWidth: bw(2),
          borderColor: on ? C.blue : quiet ? C.line : C.blue,
          backgroundColor: on ? C.blue : '#fff',
        },
        pressed && { transform: [{ scale: 0.97 }] },
      ]}>
      {on ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: bw(2), borderColor: '#fff', borderRadius: ms(6, 0.4) }} /> : null}
      <Ico n={icon} s={19} c={on ? '#fff' : quiet ? C.grey : C.blue} w={2.6} />
      <Text numberOfLines={1} style={din(9, 0.6, on ? '#fff' : quiet ? C.grey : C.blue)}>{text}</Text>
    </Pressable>
  );
}

export function Home() {
  const t = useT();
  const acts = useActs();
  const { ph, spaces, now } = useListed();
  const isGuest = ph.auth === 'guest' || ph.accountType === 'GUEST';
  const isRegistered = ph.accountType === 'REGISTERED' || (ph.auth === 'google' && ph.accountType !== 'GUEST');
  const activePos = ph.gps ?? ph.pos;
  const areaTitle = isNearEhrenfeld(activePos) ? 'Ehrenfeld' : DEFAULT_REGION.name;

  useEffect(() => {
    acts.startLocationTracking();
    if (isRegistered) {
      acts.fetchSavedPlaces();
    }
  }, [acts, isRegistered]);

  const backendPlaces = useMemo(
    () => (isRegistered && Array.isArray(ph.savedPlaces) ? ph.savedPlaces : []),
    [isRegistered, ph.savedPlaces],
  );
  const activeSavedPlace = useMemo(
    () => backendPlaces.find((pl) => pl.id === ph.selectedSavedPlaceId) ?? null,
    [backendPlaces, ph.selectedSavedPlaceId],
  );
  const homePlace = useMemo(
    () => backendPlaces.find((pl) => pl.label === 'HOME') ?? null,
    [backendPlaces],
  );
  const officePlace = useMemo(
    () => backendPlaces.find((pl) => pl.label === 'OFFICE') ?? null,
    [backendPlaces],
  );

  const placeDisplayTitle = (pl) =>
    pl.label === 'HOME'
      ? t('Home', 'Zuhause')
      : pl.label === 'OFFICE'
        ? t('Office', 'Büro')
        : pl.name || t('Saved place', 'Gespeicherter Ort');

  const activeRoad = !activeSavedPlace ? (ph.selectedRoad ?? null) : null;
  const demoOrigin = PLACES.find((p) => p.id === ph.origin);
  const label = activeSavedPlace
    ? placeDisplayTitle(activeSavedPlace)
    : activeRoad
      ? activeRoad.label
      : ph.origin === 'here'
        ? t('Right here', 'Genau hier')
        : ph.origin === 'street'
          ? t('Searched street', 'Gesuchte Straße')
          : demoOrigin
            ? t(demoOrigin.label[0], demoOrigin.label[1])
            : t('Right here', 'Genau hier');

  const leave = () => {
    if (!ph.parked) { acts.go('leaveunknown'); return; }
    acts.fetchParkedCar?.();
    if (!ph.gps) {
      acts.go('yourcar');
      return;
    }
    const a = posToLatLon(ph.gps);
    const b = posToLatLon(ph.parked.pos);
    acts.go(haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude) <= 50 ? 'confirm' : 'yourcar');
  };
  const find = () => { if (ph.offline) acts.go('offline'); else acts.search(ph.origin === 'street' ? 'here' : ph.origin); };
  const freeSpaces = useMemo(() => spaces.filter((sp) => sp.status === 'free'), [spaces]);
  const alert = ph.alertSession;
  const seconds = alert ? Math.max(0, Math.ceil((Date.parse(alert.expiresAt)-Date.now())/1000)) : 0;
  const countdown = Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
  const activeRadius = ph.settings?.dist || 400;

  const onHomeBtn = () => {
    if (isGuest) {
      acts.promptGoogleUpgrade(
        t('Saved places require a Google account. Please sign in with Google first.', 'Gespeicherte Orte erfordern ein Google-Konto. Bitte melde dich zuerst mit Google an.'),
      );
      return;
    }
    if (isRegistered && ph.accountType === 'REGISTERED') {
      if (homePlace) {
        acts.selectSavedPlace(homePlace.id);
      } else {
        acts.toast(t('Save Home first in Your places.', 'Speichere zuerst Zuhause unter Deine Orte.'));
        acts.go('places');
      }
      return;
    }
    acts.patch({ origin: 'home', target: null });
  };

  const onOfficeBtn = () => {
    if (isGuest) {
      acts.promptGoogleUpgrade(
        t('Saved places require a Google account. Please sign in with Google first.', 'Gespeicherte Orte erfordern ein Google-Konto. Bitte melde dich zuerst mit Google an.'),
      );
      return;
    }
    if (isRegistered && ph.accountType === 'REGISTERED') {
      if (officePlace) {
        acts.selectSavedPlace(officePlace.id);
      } else {
        acts.toast(t('Save Office first in Your places.', 'Speichere zuerst Büro unter Deine Orte.'));
        acts.go('places');
      }
      return;
    }
    acts.patch({ origin: 'office', target: null });
  };

  const onPlacesBtn = (tab = 'all') => {
    if (isGuest) {
      acts.promptGoogleUpgrade(
        t('Saved places require a Google account. Please sign in with Google first.', 'Gespeicherte Orte erfordern ein Google-Konto. Bitte melde dich zuerst mit Google an.'),
      );
      return;
    }
    acts.openPlaces(tab);
  };

  // Resolve user-selected Home screen shortcuts (defaults to Office & Home when not customized yet)
  const homePinnedList = useMemo(() => {
    if (isRegistered && ph.accountType === 'REGISTERED') {
      if (Array.isArray(ph.pinnedPlaceIds)) {
        return ph.pinnedPlaceIds
          .map((id) => backendPlaces.find((pl) => pl.id === id))
          .filter(Boolean);
      }
      const defaults = [officePlace, homePlace].filter(Boolean);
      if (defaults.length > 0) return defaults;
      return backendPlaces.slice(0, 2);
    }
    return [];
  }, [isRegistered, ph.accountType, ph.pinnedPlaceIds, backendPlaces, officePlace, homePlace]);

  const showPlaceholderShortcuts = !isRegistered || ph.accountType !== 'REGISTERED' || (ph.pinnedPlaceIds === null && homePinnedList.length === 0);
  const pinnedRowCount = (showPlaceholderShortcuts ? 2 : homePinnedList.length) + 1;
  const scrollPinnedRow = pinnedRowCount > 3;

  const renderPinnedButtons = () => {
    const tileW = scrollPinnedRow ? s(100) : undefined;
    const pinnedButtons = showPlaceholderShortcuts
      ? [
          <PlaceBtn
            key="shortcut-office"
            fixedWidth={tileW}
            icon="briefcase"
            text={t('Office', 'Büro')}
            on={Boolean(activeSavedPlace && activeSavedPlace.label === 'OFFICE') || (!activeSavedPlace && ph.origin === 'office')}
            onPress={onOfficeBtn}
          />,
          <PlaceBtn
            key="shortcut-home"
            fixedWidth={tileW}
            icon="home"
            text={t('Home', 'Zuhause')}
            on={Boolean(activeSavedPlace && activeSavedPlace.label === 'HOME') || (!activeSavedPlace && ph.origin === 'home')}
            onPress={onHomeBtn}
          />,
        ]
      : homePinnedList.map((pl) => {
          const ico = pl.label === 'HOME' ? 'home' : pl.label === 'OFFICE' ? 'briefcase' : 'pin';
          const btnTitle = placeDisplayTitle(pl);
          return (
            <PlaceBtn
              key={`home-pin-${pl.id}`}
              fixedWidth={tileW}
              icon={ico}
              text={btnTitle}
              on={Boolean(activeSavedPlace && activeSavedPlace.id === pl.id)}
              onPress={() => acts.selectSavedPlace(pl.id)}
            />
          );
        });

    return [
      ...pinnedButtons,
      <PlaceBtn
        key="view-all-places"
        fixedWidth={tileW}
        icon="list"
        text={isRegistered && backendPlaces.length > 0 ? t(`View all (${backendPlaces.length})`, `Alle (${backendPlaces.length})`) : t('View all', 'Alle Orte')}
        quiet
        onPress={() => onPlacesBtn('all')}
      />,
    ];
  };

  return (
    <Screen
      left={areaTitle}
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
          {ph.alertSpot ? <Btn onPress={() => acts.navigateAlert()}>{t('Navigate to open spot','Zum freien Platz')}</Btn> : null}
          <View style={{flexDirection:'row',justifyContent:'space-around',alignItems:'center'}}>
            {alert ? <TextLink onPress={() => actions.alerts.stop()}>{t('Stop alerts','Stopp') + ' ' + countdown + ' / ' + alert.radiusMeters + ' m'}</TextLink> : null}
            <TextLink onPress={() => acts.arm()}>{alert ? (activeRoad || activeSavedPlace ? t('Watch selection','Auswahl beobachten') : t('Follow me','Mir folgen')) : t('Alert me when a spot opens','Bei freiem Platz melden')}</TextLink>
          </View>
          {alert && ph.perms.notif === 'unavailable' ? (
            <Micro>{t('Push unavailable. Reopen the app to retry.', 'Push nicht verfügbar. App erneut öffnen.')}</Micro>
          ) : null}
          {alert && ph.perms.notif === 'denied' ? (
            <TextLink onPress={() => Linking.openSettings().catch(() => acts.toast(t('Open notification settings on your phone.', 'Öffne die Mitteilungseinstellungen.')))}>
              {t('Push unavailable · Check settings', 'Push nicht verfügbar · Einstellungen prüfen')}
            </TextLink>
          ) : null}
          <Btn icon={<ArrowR />} onPress={find}>{t('Find a space', 'Parkplatz finden')}</Btn>
          <View style={{ gap: s(7) }}>
            <View style={{ flexDirection: 'row', gap: s(7) }}>
              <PlaceBtn icon="search" text={t('Search', 'Suche')} quiet onPress={() => acts.go('search')} />
              <PlaceBtn icon="plus" text={t('Add new', 'Neu')} quiet onPress={() => onPlacesBtn('add')} />
              <PlaceBtn icon="locate" text={t('Here', 'Hier')} on={!activeSavedPlace && !activeRoad && ph.origin === 'here'} onPress={() => { acts.clearSavedPlaceSelection(); acts.refreshLocation(); }} />
            </View>
            {scrollPinnedRow ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: 'row', gap: s(7) }}>
                {renderPinnedButtons()}
              </ScrollView>
            ) : (
              <View style={{ flexDirection: 'row', gap: s(7) }}>
                {renderPinnedButtons()}
              </View>
            )}
          </View>
          <Btn kind="outline" onPress={leave}>{t('I am leaving a space', 'Ich fahre gleich los')}</Btn>
          <Micro>
            {t('Leaving one? Tell us even if you never marked it.', 'Du fährst los? Sag es uns, auch wenn du nie geparkt hast.') + '\n'}
            <MicroLink onPress={() => acts.sheet({ kind: 'demo' })}>{t('Prototype · sample data', 'Prototyp · Beispieldaten')}</MicroLink>
          </Micro>
        </>
      }
    >
      <View style={{ flex: 1, minHeight: 0 }}>
        <KerbMap
          fill
          flush
          now={now}
          car={ph.car}
          you={activePos}
          carAt={ph.parked ? { pos: ph.parked.pos, label: t('CAR', 'AUTO') } : undefined}
          spaces={freeSpaces}
          allSpaces={spaces}
          reportedIds={ph.reported}
          savedPlaces={backendPlaces}
          selectedPlace={activeSavedPlace}
          selectedRoad={activeRoad}
          alertSession={alert}
          alertSpot={ph.alertSpot}
          placeRadiusMeters={alert?.radiusMeters ?? activeRadius}
          focus={
            activeSavedPlace
              ? { latitude: activeSavedPlace.latitude, longitude: activeSavedPlace.longitude }
              : activeRoad
                ? { latitude: activeRoad.latitude, longitude: activeRoad.longitude }
                : undefined
          }
          userVehicleType={ph.userVehicleType}
          zoom={1}
          controlsTopOffset={isGuest && (activeSavedPlace || activeRoad) ? vs(144) : isGuest ? vs(58) : (activeSavedPlace || activeRoad) ? vs(86) : 0}
          onSelect={(id) => acts.sheet({ kind: 'detail', id })}
          onSelectPlace={(placeId) => acts.selectSavedPlace(placeId)}
          onLocate={() => {
            if (activeSavedPlace) acts.clearSavedPlaceSelection();
            else if (activeRoad) acts.clearRoadSelection();
            else acts.refreshLocation();
          }}
          label={t('Map of your surroundings', 'Karte deiner Umgebung')}
        />
        {activeRoad && !activeSavedPlace ? (
          <View
            style={{
              position: 'absolute',
              top: 8,
              left: 8,
              right: 8,
              zIndex: 22,
              backgroundColor: '#fff',
              borderWidth: bw(2.5),
              borderColor: C.blue,
              borderRadius: ms(10, 0.4),
              paddingVertical: vs(8),
              paddingHorizontal: s(12),
              gap: vs(4),
              elevation: 5,
              shadowColor: '#000',
              shadowOpacity: 0.16,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8) }}>
              <Pressable
                onPress={() => acts.go('search')}
                accessibilityRole="button"
                style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: s(6) }}
              >
                <Ico n="search" s={15} c={C.blue} w={2.6} />
                <Text numberOfLines={1} style={din(12, 1, C.ink)}>
                  {activeRoad.label} · {activeRadius} M
                </Text>
              </Pressable>
              <Pressable
                onPress={() => acts.clearRoadSelection()}
                accessibilityRole="button"
                accessibilityLabel={t('Back to my location', 'Zurück zu meinem Standort')}
                style={{
                  backgroundColor: C.pressBlue,
                  borderWidth: bw(1.5),
                  borderColor: C.blue,
                  borderRadius: ms(6, 0.4),
                  paddingVertical: vs(3),
                  paddingHorizontal: s(8),
                }}
              >
                <Text style={din(9.5, 0.8, C.blue)}>{t('Back to my location', 'Mein Standort')}</Text>
              </Pressable>
            </View>
            {ph.loadingSlots ? (
              <Text style={body(11.5, C.grey)}>
                {t(`Finding free spots within ${activeRadius}m...`, `Suche freie Plätze im Umkreis von ${activeRadius}m...`)}
              </Text>
            ) : freeSpaces.length === 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8) }}>
                <Text style={[body(11.5, C.grey), { flex: 1 }]}>
                  {t(
                    `No free parking slots found near ${activeRoad.label} (${activeRadius}m)`,
                    `Keine freien Parkplätze nahe ${activeRoad.label} (${activeRadius}m)`,
                  )}
                </Text>
                <Pressable onPress={() => acts.go('settings')} accessibilityRole="button">
                  <Text style={din(10, 0.8, C.blue)}>{t('Settings', 'Einst.')}</Text>
                </Pressable>
              </View>
            ) : (
              <Text style={body(11.5, C.green)}>
                {t(
                  `${freeSpaces.length} ${freeSpaces.length === 1 ? 'spot' : 'spots'} found${ph.userVehicleType ? ` · ${ph.userVehicleType} highlighted` : ''}`,
                  `${freeSpaces.length} ${freeSpaces.length === 1 ? 'Platz' : 'Plätze'} gefunden${ph.userVehicleType ? ` · ${ph.userVehicleType} hervorgehoben` : ''}`,
                )}
              </Text>
            )}
          </View>
        ) : null}
        {activeSavedPlace ? (
          <View
            style={{
              position: 'absolute',
              top: 8,
              left: 8,
              right: 8,
              zIndex: 22,
              backgroundColor: '#fff',
              borderWidth: bw(2.5),
              borderColor: C.blue,
              borderRadius: ms(10, 0.4),
              paddingVertical: vs(8),
              paddingHorizontal: s(12),
              gap: vs(4),
              elevation: 5,
              shadowColor: '#000',
              shadowOpacity: 0.16,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8) }}>
              <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: s(6) }}>
                <Ico n={activeSavedPlace.label === 'HOME' ? 'home' : activeSavedPlace.label === 'OFFICE' ? 'briefcase' : 'pin'} s={15} c={C.blue} w={2.6} />
                <Text numberOfLines={1} style={din(12, 1, C.ink)}>
                  {placeDisplayTitle(activeSavedPlace)} · {activeRadius} M
                </Text>
              </View>
              <Pressable
                onPress={() => acts.clearSavedPlaceSelection()}
                accessibilityRole="button"
                accessibilityLabel={t('Back to my location', 'Zurück zu meinem Standort')}
                style={{
                  backgroundColor: C.pressBlue,
                  borderWidth: bw(1.5),
                  borderColor: C.blue,
                  borderRadius: ms(6, 0.4),
                  paddingVertical: vs(3),
                  paddingHorizontal: s(8),
                }}
              >
                <Text style={din(9.5, 0.8, C.blue)}>{t('Back to my location', 'Mein Standort')}</Text>
              </Pressable>
            </View>
            {ph.nearbyPlaceLoading ? (
              <Text style={body(11.5, C.grey)}>
                {t(`Looking within ${activeRadius}m...`, `Suche im Umkreis von ${activeRadius}m...`)}
              </Text>
            ) : freeSpaces.length === 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8) }}>
                <Text style={[body(11.5, C.grey), { flex: 1 }]}>
                  {t(`No free parking within ${activeRadius}m — try increasing distance in Settings`, `Kein freier Platz in ${activeRadius}m — Entfernung in Einstellungen erhöhen`)}
                </Text>
                <Pressable onPress={() => acts.go('settings')} accessibilityRole="button">
                  <Text style={din(10, 0.8, C.blue)}>{t('Settings', 'Einst.')}</Text>
                </Pressable>
              </View>
            ) : (
              <Text style={body(11.5, C.green)}>
                {t(
                  `${freeSpaces.length} ${freeSpaces.length === 1 ? 'spot' : 'spots'} found${ph.userVehicleType ? ` · ${ph.userVehicleType} highlighted` : ''}`,
                  `${freeSpaces.length} ${freeSpaces.length === 1 ? 'Platz' : 'Plätze'} gefunden${ph.userVehicleType ? ` · ${ph.userVehicleType} hervorgehoben` : ''}`,
                )}
              </Text>
            )}
          </View>
        ) : null}
        {ph.parked ? (
          <Pressable
            onPress={() => {
              acts.fetchParkedCar?.();
              acts.go('yourcar');
            }}
            accessibilityRole="button"
            accessibilityLabel={t('Your parked car', 'Dein geparktes Auto')}
            style={({ pressed }) => ({
              position: 'absolute',
              left: 8,
              bottom: 34,
              zIndex: 18,
              flexDirection: 'row',
              alignItems: 'center',
              gap: s(6),
              backgroundColor: pressed ? C.pressBlue : '#fff',
              borderWidth: bw(2),
              borderColor: C.blue,
              borderRadius: ms(8, 0.4),
              paddingVertical: vs(5),
              paddingHorizontal: s(10),
              elevation: 4,
              shadowColor: '#000',
              shadowOpacity: 0.14,
              shadowRadius: 4,
              shadowOffset: { width: 0, height: 2 },
            })}
          >
            <Ico n="pin" s={14} c={C.blue} w={2.8} />
            <Text style={din(10.5, 0.8, C.blue)}>
              {typeof ph.parked.distanceMeters === 'number'
                ? `${t('CAR', 'AUTO')} · ${ph.parked.distanceMeters} M`
                : t('YOUR CAR', 'DEIN AUTO')}
            </Text>
          </Pressable>
        ) : null}
        {isGuest ? (
          <Pressable
            onPress={() => acts.continueWithGoogle({ upgrade: true })}
            disabled={ph.authBusy}
            accessibilityRole="button"
            accessibilityLabel={t('Sign up with Google for a better experience', 'Mit Google anmelden für ein besseres Erlebnis')}
            style={({ pressed }) => ({
              position: 'absolute',
              top: activeSavedPlace || activeRoad ? vs(90) : 8,
              right: 8,
              zIndex: 20,
              maxWidth: s(230),
              flexDirection: 'row',
              alignItems: 'center',
              gap: s(8),
              backgroundColor: pressed ? C.pressBlue : '#fff',
              borderWidth: bw(2),
              borderColor: C.blue,
              borderRadius: ms(10, 0.4),
              paddingVertical: vs(6),
              paddingHorizontal: s(10),
              elevation: 4,
              shadowColor: '#000',
              shadowOpacity: 0.14,
              shadowRadius: 5,
              shadowOffset: { width: 0, height: 2 },
            })}
          >
            <View style={{ width: s(24), height: s(24), borderRadius: s(12), borderWidth: bw(2), borderColor: C.blue, alignItems: 'center', justifyContent: 'center', backgroundColor: C.pressBlue }}>
              <Text style={din(13, 0, C.blue, { textTransform: 'none' })}>G</Text>
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} style={din(10.5, 0.8, C.blue)}>{t('Sign up with Google', 'Google-Anmeldung')}</Text>
              <Text numberOfLines={1} style={body(10.5, C.grey)}>{t('For a better experience', 'Für besseres Erlebnis')}</Text>
            </View>
          </Pressable>
        ) : null}
      </View>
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
  const { ph, spaces, now, from, rows: available, tight } = useListed();
  const [sel, setSel] = useState(null);
  const rows = available.map(sp => ({
    sp,
    age: ageMin(sp, now),
    distance: driveDist(from, sp),
    reported: Boolean(sp.isReported ?? ph.reported?.includes(sp.id)),
  })).sort((a, b) => a.age - b.age || a.distance - b.distance);
  const newest = rows.find(row => !row.reported && tier(row.age) === 'g1')?.sp.id;
  const pick = (id) => { setSel(id); acts.sheet({ kind: 'detail', id }); };
  const selected = available.find(sp => sp.id === sel);
  const focus = selected ? spacePt(selected) : undefined;
  const fitPts = [from, ...available.map(spacePt)];
  return (
    <Screen left={t('Spaces near you', 'In deiner Nähe')} right={rows.length ? `${rows.length} ${rows.length === 1 ? t('space', 'Platz') : t('spaces', 'Plätze')}` : t('None yet', 'Noch keine')} back pad0
      foot={rows.length === 0 ? <Btn onPress={() => acts.go('nothing')} icon={<ArrowR />}>{t('See when this street opens up', 'Wann hier meist etwas frei wird')}</Btn> : undefined}
    >
      <KerbMap
        now={now}
        car={ph.car}
        you={from}
        spaces={available}
        allSpaces={spaces}
        reportedIds={ph.reported}
        fit={selected ? undefined : fitPts}
        focus={focus}
        zoom={1}
        selected={selected?.id}
        onSelect={pick}
        height={236}
        style={{ marginHorizontal: -s(18) }}
        flush
      />
      {rows.length > 0 ? (
        <RowList>
          {rows.map(({ sp, age, distance, reported }) => {
            const freshness = reported ? 'g3' : sp.isBackend && tier(age) === 'g3' ? 'g2' : tier(age);
            return (
              <SignRow
                key={sp.id}
                street={spaceTitle(sp)}
                sub={`${showDist(distance)} M \u00b7 ${sp.quarter ?? quarterOf(sp.street)}`}
                tier={freshness}
                lbl={t('Freed', 'Frei seit')}
                num={`${age} MIN`}
                dot={freshness === 'g1'}
                pulse={sp.id === newest}
                stale={freshness === 'g3'}
                onPress={() => pick(sp.id)}
              />
            );
          })}
          {tight.map((sp) => <SignRow key={sp.id} street={spaceTitle(sp)} sub={t('Too tight for your car', 'Zu eng für dein Auto')} tier="g3" lbl={t('Freed', 'Frei seit')} num={`${ageMin(sp, now)} MIN`} tight />)}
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

// ------------------------------------------------------------------ address / road search
export function AddressSearch() {
  const t = useT();
  const acts = useActs();
  const phoneId = usePhoneId();
  const { ph, spaces, now } = useListed();
  const isLiveAuth = ph.auth !== 'none' || Boolean(ph.accountType);
  const [q, setQ] = useState(() => ph.roadSearchQuery || '');

  useEffect(() => {
    if (!isLiveAuth) return undefined;
    const trimmed = q.trim();
    if (trimmed.length < 4) {
      actions.searchRoad(phoneId, q);
      return undefined;
    }
    const timer = setTimeout(() => {
      actions.searchRoad(phoneId, q);
    }, 350);
    return () => clearTimeout(timer);
  }, [q, isLiveAuth, phoneId]);

  const free = (id) => spaces.filter((x) => x.street === id && x.status === 'free' && ageMin(x, now) <= 45 && fits(ph.car, x)).length;
  const distTo = (id) => showDist(dist(netPt(ph.pos), netPt(STREET_ANCHOR[id] ?? snap(netPt(ph.pos), id))));
  const known = (id) => spaces.some((x) => x.street === id);
  const all = STREETS.map((x) => x.id);
  const matches = q.trim() ? all.filter((id) => streetName(id).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12) : ADDRESSES.map((a) => a.street);
  const go = (id) => acts.search('street', id);
  const locOff = ph.perms.loc === 'denied';
  const currentArea = useAreaName(ph.gps?.latitude, ph.gps?.longitude);
  const waitingForGps = !ph.gps && !isNearEhrenfeld(ph.pos);
  useEffect(() => {
    if (waitingForGps && !locOff) actions.refreshLocation(phoneId);
  }, [waitingForGps, locOff, phoneId]);
  const trimmedQ = q.trim();
  const liveResults = Array.isArray(ph.roadSearchResults) ? ph.roadSearchResults.slice(0, 5) : [];
  const unavailableFallback =
    typeof ph.roadSearchMessage === 'string' && /temporarily unavailable/i.test(ph.roadSearchMessage);

  const onSelectRoad = (item) => {
    const label =
      (typeof item?.label === 'string' && item.label.trim()) ||
      (typeof item?.name === 'string' && item.name.trim()) ||
      (typeof item?.street === 'string' && item.street.trim()) ||
      '';
    if (label) setQ(label);
    acts.selectRoadResult(item);
  };

  return (
    <Screen left={t('Search', 'Suche')} right={isLiveAuth ? t('Roads', 'Straßen') : t('Köln only', 'Nur Köln')} back>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(10), backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.blue, borderRadius: ms(10, 0.4), paddingHorizontal: s(14), minHeight: ms(56) }}>
        <Ico n="search" s={20} c={C.blue} w={2.8} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={t('Search road or address (min 4 chars)', 'Straße oder Adresse suchen (min. 4 Zeichen)')}
          placeholderTextColor={C.greyLt}
          accessibilityLabel={t('Search a road or address', 'Straße oder Adresse suchen')}
          autoCorrect={false}
          autoCapitalize="none"
          style={[din(15, 1.3, C.ink, { textTransform: 'none' }), { flex: 1, minHeight: ms(50), padding: 0 }]}
        />
        {q.length > 0 ? (
          <Pressable
            onPress={() => {
              setQ('');
              acts.clearRoadSearch();
            }}
            accessibilityRole="button"
            accessibilityLabel={t('Clear search', 'Suche löschen')}
            style={{ padding: s(4) }}
          >
            <Ico n="close" s={16} c={C.grey} w={2.8} />
          </Pressable>
        ) : null}
      </View>

      {trimmedQ.length > 0 && trimmedQ.length < 4 ? (
        <Micro>{t('Type at least 4 characters to search', 'Mindestens 4 Zeichen eingeben')}</Micro>
      ) : null}

      {isLiveAuth && trimmedQ.length >= 4 ? (
        <View style={{ gap: vs(8) }}>
          {ph.searchingRoads ? (
            <Plaque quiet style={{ alignItems: 'center', paddingVertical: vs(14) }}>
              <Text style={din(12, 1.2, C.blue)}>{t('Searching roads...', 'Suche Straßen...')}</Text>
            </Plaque>
          ) : liveResults.length > 0 ? (
            <View style={{
              backgroundColor: '#fff',
              borderWidth: bw(2.5),
              borderColor: C.blue,
              borderRadius: ms(10, 0.4),
              overflow: 'hidden',
            }}>
              {liveResults.map((item, idx) => {
                const primaryLabel =
                  (typeof item?.label === 'string' && item.label.trim()) ||
                  (typeof item?.name === 'string' && item.name.trim()) ||
                  (typeof item?.street === 'string' && item.street.trim()) ||
                  t('Unnamed road', 'Unbekannte Straße');
                const subParts = [item?.district || item?.city, item?.state, item?.country]
                  .filter((p) => typeof p === 'string' && p.trim() && !primaryLabel.toLowerCase().includes(p.trim().toLowerCase()));
                return (
                  <Pressable
                    key={`${item?.osmId ?? idx}-${item?.latitude}-${item?.longitude}`}
                    disabled={Boolean(ph.loadingSlots)}
                    onPress={() => onSelectRoad(item)}
                    accessibilityRole="button"
                    accessibilityLabel={primaryLabel}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: s(12),
                      paddingVertical: vs(12),
                      paddingHorizontal: s(14),
                      borderTopWidth: idx > 0 ? bw(1.5) : 0,
                      borderTopColor: C.line,
                      backgroundColor: pressed ? C.pressBlue : '#fff',
                      opacity: ph.loadingSlots ? 0.6 : 1,
                    })}
                  >
                    <Ico n="pin" s={18} c={C.blue} w={2.6} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={2} style={din(13.5, 0.8, C.ink, { textTransform: 'none', lineHeight: rf(13.5) * 1.25 })}>
                        {primaryLabel}
                      </Text>
                      {subParts.length > 0 ? (
                        <Text numberOfLines={1} style={[body(11.5, C.grey), { marginTop: 2 }]}>
                          {subParts.join(', ')}
                        </Text>
                      ) : null}
                    </View>
                    <Ico n="chevron" s={16} c={C.greyLt} w={2.8} />
                  </Pressable>
                );
              })}
            </View>
          ) : unavailableFallback ? (
            <Notice icon="info" tone={C.amber}>
              {t('Address search is temporarily unavailable. Please try again shortly.', 'Die Adresssuche ist vorübergehend nicht verfügbar. Bitte versuche es gleich erneut.')}
            </Notice>
          ) : (
            <Plaque quiet style={{ alignItems: 'center' }}>
              <Caps size={13} spacing={1.4} color={C.grey}>{t('No roads or addresses found', 'Keine Straßen oder Adressen gefunden')}</Caps>
              <Text style={[body(12.5, C.grey), { marginTop: 4, textAlign: 'center' }]}>
                {ph.roadSearchMessage || t('Try another road name or landmark.', 'Versuche einen anderen Straßennamen.')}
              </Text>
            </Plaque>
          )}
        </View>
      ) : null}

      <PlaceRow
        icon="locate"
        name={t('Use my current location', 'Meinen Standort nutzen')}
        sub={
          locOff
            ? t('Location is off', 'Standort ist aus')
            : isNearEhrenfeld(ph.gps ?? ph.pos)
              ? addr(streetName(ph.pos.street), Number(houseNear(ph.pos)) || null)
              : waitingForGps ? t('Waiting for GPS', 'Warte auf GPS') : currentArea
        }
        quiet={locOff}
        disabled={locOff || waitingForGps}
        onPress={() => {
          acts.clearSavedPlaceSelection();
          acts.search('here');
        }}
      />
      {!isLiveAuth ? (
        <>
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
        </>
      ) : null}
    </Screen>
  );
}

// ------------------------------------------------------------------ saved places
function SavedPlaceItem({ pl, isPinned, isSelected, isDeleting, deletingAny, onSelect, onToggleHome, onRemove, t }) {
  const areaName = useAreaName(pl.latitude, pl.longitude);
  const title = pl.label === 'HOME' ? t('Home', 'Zuhause') : pl.label === 'OFFICE' ? t('Office', 'Büro') : (pl.name || t('Saved place', 'Gespeicherter Ort'));
  const ico = pl.label === 'HOME' ? 'home' : pl.label === 'OFFICE' ? 'briefcase' : 'pin';

  return (
    <View style={{
      backgroundColor: '#fff',
      borderWidth: bw(isSelected ? 3 : 2.5),
      borderColor: isSelected ? C.blue : C.line,
      borderRadius: ms(10, 0.4),
      padding: s(12),
      gap: vs(8),
    }}>
      <Pressable
        onPress={onSelect}
        accessibilityRole="button"
        accessibilityLabel={title}
        style={{ flexDirection: 'row', alignItems: 'center', gap: s(11) }}
      >
        <SignBox
          fill={isSelected ? C.blue : C.pressBlue}
          inset={2}
          ring={2}
          radius={8}
          style={{ width: s(38), height: s(38), alignItems: 'center', justifyContent: 'center' }}
        >
          <Ico n={ico} s={19} c={isSelected ? '#fff' : C.blue} w={2.6} />
        </SignBox>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={din(15, 1, C.ink)}>{title}</Text>
          <Text numberOfLines={1} style={[body(12.5, C.grey), { marginTop: 2 }]}>{areaName}</Text>
        </View>
        <Ico n="chevron" s={16} c={C.greyLt} w={3} />
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s(8), borderTopWidth: bw(1.5), borderTopColor: C.line, paddingTop: vs(7) }}>
        <Pressable
          onPress={onToggleHome}
          accessibilityRole="button"
          accessibilityState={{ selected: isPinned }}
          accessibilityLabel={isPinned ? t('Remove from Home screen', 'Vom Startbildschirm entfernen') : t('Add to Home screen', 'Zum Startbildschirm hinzufügen')}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: s(5),
            paddingVertical: vs(4),
            paddingHorizontal: s(10),
            borderRadius: ms(6, 0.4),
            borderWidth: bw(1.8),
            borderColor: C.blue,
            backgroundColor: isPinned ? C.blue : '#fff',
          }}
        >
          <Ico n={isPinned ? 'check' : 'plus'} s={13} c={isPinned ? '#fff' : C.blue} w={2.8} />
          <Text style={din(10, 0.8, isPinned ? '#fff' : C.blue)}>
            {isPinned ? t('On Home screen', 'Auf Startbildschirm') : t('Add to Home', 'Auf Startbildschirm')}
          </Text>
        </Pressable>
        <Pressable
          disabled={deletingAny}
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={t('Remove place', 'Ort entfernen')}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: s(4),
            paddingVertical: vs(4),
            paddingHorizontal: s(9),
            borderRadius: ms(6, 0.4),
            borderWidth: bw(1.8),
            borderColor: C.line,
            backgroundColor: '#fff',
            opacity: deletingAny ? 0.45 : 1,
          }}
        >
          {isDeleting ? (
            <Text style={din(10, 0.6, C.grey)}>...</Text>
          ) : (
            <>
              <Ico n="close" s={13} c={C.red} w={3} />
              <Text style={din(10, 0.6, C.red)}>{t('Delete', 'Löschen')}</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

export function SavedPlaces() {
  const t = useT();
  const acts = useActs();
  const { ph } = useListed();
  const isRegistered = ph.accountType === 'REGISTERED' || (ph.auth === 'google' && ph.accountType !== 'GUEST');
  const guest = !isRegistered;
  const activeLL = posToLatLon(ph.gps ?? ph.pos);
  const tab = ph.placesTab === 'add' ? 'add' : 'all';
  const [label, setLabel] = useState('HOME');
  const [otherName, setOtherName] = useState('');
  const [coordMode, setCoordMode] = useState('gps'); // 'gps' | 'pin' | 'manual'
  const [pickedCoord, setPickedCoord] = useState(null);
  const [latText, setLatText] = useState('');
  const [lonText, setLonText] = useState('');
  const phoneId = usePhoneId();
  useEffect(() => {
    if (tab === 'add' && coordMode === 'gps' && ph.perms.loc !== 'denied') {
      actions.refreshLocation(phoneId);
    }
  }, [tab, coordMode, ph.perms.loc, phoneId]);

  useEffect(() => {
    if (isRegistered) {
      acts.fetchSavedPlaces();
    }
  }, [acts, isRegistered]);

  const backendPlaces = useMemo(
    () => (Array.isArray(ph.savedPlaces) ? ph.savedPlaces : []),
    [ph.savedPlaces],
  );
  const defaultPinnedIds = useMemo(
    () => backendPlaces.filter((pl) => pl.label === 'HOME' || pl.label === 'OFFICE').map((pl) => pl.id),
    [backendPlaces],
  );
  const activePinnedSet = useMemo(
    () => new Set(Array.isArray(ph.pinnedPlaceIds) ? ph.pinnedPlaceIds : defaultPinnedIds),
    [ph.pinnedPlaceIds, defaultPinnedIds],
  );

  const atCapacity = backendPlaces.length >= MAX_SAVED_PLACES;
  const existingSameLabel =
    label === 'HOME' || label === 'OFFICE'
      ? backendPlaces.find((pl) => pl.label === label) ?? null
      : null;

  const targetCoords = useMemo(() => {
    if (coordMode === 'pin' && pickedCoord) {
      return { latitude: pickedCoord.latitude, longitude: pickedCoord.longitude, valid: true };
    }
    if (coordMode === 'manual') {
      const lat = Number(latText);
      const lon = Number(lonText);
      const valid =
        latText.trim() !== '' &&
        lonText.trim() !== '' &&
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        lat >= -90 &&
        lat <= 90 &&
        lon >= -180 &&
        lon <= 180;
      return { latitude: lat, longitude: lon, valid };
    }
    const valid = coordMode === 'gps' && Boolean(ph.gps) && ph.perms.loc !== 'denied';
    return { latitude: ph.gps?.latitude, longitude: ph.gps?.longitude, valid };
  }, [coordMode, pickedCoord, latText, lonText, ph.gps, ph.perms.loc]);

  const targetAreaName = useAreaName(
    targetCoords.valid ? targetCoords.latitude : undefined,
    targetCoords.valid ? targetCoords.longitude : undefined,
  );

  const trimmedOther = otherName.trim();
  const otherDup =
    label === 'OTHER' &&
    trimmedOther.length > 0 &&
    backendPlaces.some(
      (pl) => pl.label === 'OTHER' && typeof pl.name === 'string' && pl.name.trim().toLowerCase() === trimmedOther.toLowerCase(),
    );
  const dupCoord =
    targetCoords.valid &&
    backendPlaces.some(
      (pl) =>
        typeof pl.latitude === 'number' &&
        typeof pl.longitude === 'number' &&
        pl.latitude.toFixed(5) === targetCoords.latitude.toFixed(5) &&
        pl.longitude.toFixed(5) === targetCoords.longitude.toFixed(5),
    );

  let formError = null;
  if (atCapacity) {
    formError = t(`Maximum ${MAX_SAVED_PLACES} saved places allowed.`, `Maximal ${MAX_SAVED_PLACES} gespeicherte Orte erlaubt.`);
  } else if (!targetCoords.valid && coordMode === 'gps') {
    formError = t('GPS unavailable. Wait or pick a point on the map.', 'GPS fehlt. Warten oder einen Punkt auf der Karte wählen.');
  } else if (!targetCoords.valid) {
    formError = coordMode === 'pin'
      ? t('Tap on the map to pick a location.', 'Tippe auf die Karte, um einen Ort zu wählen.')
      : t('Enter valid coordinates: latitude [-90, 90], longitude [-180, 180].', 'Gültige Koordinaten eingeben: Breitengrad [-90, 90], Längengrad [-180, 180].');
  } else if (label === 'OTHER') {
    if (!trimmedOther) {
      formError = t('Enter a custom place name (e.g. Gym).', 'Bitte gib einen Namen ein (z. B. Studio).');
    } else if (trimmedOther.length > MAX_OTHER_PLACE_NAME_LEN) {
      formError = t(`Place name must be at most ${MAX_OTHER_PLACE_NAME_LEN} characters.`, `Name darf maximal ${MAX_OTHER_PLACE_NAME_LEN} Zeichen haben.`);
    } else if (otherDup) {
      formError = t(`You already have "${trimmedOther}".`, `"${trimmedOther}" ist bereits gespeichert.`);
    }
  } else if (dupCoord && !existingSameLabel) {
    formError = t('A saved place already exists at these coordinates.', 'An diesen Koordinaten ist bereits ein Ort gespeichert.');
  }

  const canSaveNew =
    !guest &&
    !atCapacity &&
    !existingSameLabel &&
    !formError &&
    !ph.savedPlacesLoading &&
    !ph.deletingPlaceId &&
    targetCoords.valid;

  const onSaveCurrent = async () => {
    if (!canSaveNew) return;
    const ok = await acts.saveSavedPlace({
      label,
      ...(label === 'OTHER' ? { name: trimmedOther } : {}),
      latitude: targetCoords.latitude,
      longitude: targetCoords.longitude,
    });
    if (ok && label === 'OTHER') {
      setOtherName('');
    }
    if (ok && coordMode === 'pin') {
      setPickedCoord(null);
    }
  };

  const onReplaceExisting = async () => {
    if (!existingSameLabel || !targetCoords.valid || ph.savedPlacesLoading || ph.deletingPlaceId) return;
    const removed = await acts.removeSavedPlace(existingSameLabel.id);
    if (!removed) return;
    await acts.saveSavedPlace({
      label,
      latitude: targetCoords.latitude,
      longitude: targetCoords.longitude,
    });
  };

  return (
    <Screen left={t('Your places', 'Deine Orte')} right={isRegistered ? `${backendPlaces.length}/${MAX_SAVED_PLACES} ${t('saved', 'gespeichert')}` : t('Google only', 'Nur Google')} back>
      {isRegistered ? (
        <>
          <Seg
            label={t('Places mode', 'Ansicht')}
            value={tab}
            opts={[
              ['all', t(`View all (${backendPlaces.length})`, `Alle (${backendPlaces.length})`)],
              ['add', t('Add new', 'Neu hinzufügen')],
            ]}
            onChange={(v) => acts.patch({ placesTab: v })}
          />
          {tab === 'all' ? (
            <RowList>
              {backendPlaces.length === 0 ? (
                <Plaque quiet style={{ alignItems: 'center', gap: vs(10) }}>
                  <Caps size={13} spacing={1.4} color={C.ink}>{t('No saved places yet', 'Noch keine gespeicherten Orte')}</Caps>
                  <Lede center size={13}>{t('Quickly save Home, Office, or another frequent spot to check nearby parking.', 'Speichere Zuhause, Büro oder einen anderen Ort für die Parkplatzsuche.')}</Lede>
                  <View style={{ flexDirection: 'row', gap: s(8), flexWrap: 'wrap', justifyContent: 'center' }}>
                    <Chip on={false} onPress={() => { setLabel('HOME'); acts.patch({ placesTab: 'add' }); }}>{t('Add Home', 'Zuhause')}</Chip>
                    <Chip on={false} onPress={() => { setLabel('OFFICE'); acts.patch({ placesTab: 'add' }); }}>{t('Add Office', 'Büro')}</Chip>
                    <Chip on={false} onPress={() => { setLabel('OTHER'); acts.patch({ placesTab: 'add' }); }}>{t('Add Other', 'Sonstiges')}</Chip>
                  </View>
                </Plaque>
              ) : (
                <>
                  <Micro>{t('Tap any place to check parking on map, or pin favourites to your Home screen.', 'Tippe auf einen Ort für Parkplätze oder pinne Favoriten auf den Startbildschirm.')}</Micro>
                  {backendPlaces.map((pl) => (
                    <SavedPlaceItem
                      key={pl.id}
                      pl={pl}
                      isPinned={activePinnedSet.has(pl.id)}
                      isSelected={ph.selectedSavedPlaceId === pl.id}
                      isDeleting={ph.deletingPlaceId === pl.id}
                      deletingAny={Boolean(ph.deletingPlaceId)}
                      onSelect={() => acts.selectSavedPlace(pl.id, { navigateHome: true })}
                      onToggleHome={() => acts.togglePinPlaceHome(pl.id)}
                      onRemove={() => acts.removeSavedPlace(pl.id)}
                      t={t}
                    />
                  ))}
                  {!atCapacity ? (
                    <Btn kind="outline" onPress={() => acts.patch({ placesTab: 'add' })}>{t('Add new place', 'Neuen Ort speichern')}</Btn>
                  ) : null}
                </>
              )}
            </RowList>
          ) : (
            <Plaque style={{ gap: vs(10) }}>
              <Lbl>{t('Add a saved place', 'Ort speichern')}</Lbl>
              <View style={{ flexDirection: 'row', gap: s(8) }}>
                {[['HOME', t('Home', 'Zuhause')], ['OFFICE', t('Office', 'Büro')], ['OTHER', t('Other', 'Sonstiges')]].map(([val, lbl]) => (
                  <Pressable
                    key={val}
                    onPress={() => setLabel(val)}
                    style={{
                      flex: 1,
                      paddingVertical: vs(8),
                      alignItems: 'center',
                      borderRadius: ms(8, 0.4),
                      borderWidth: bw(2),
                      borderColor: label === val ? C.blue : C.line,
                      backgroundColor: label === val ? C.blue : '#fff',
                    }}
                  >
                    <Text style={din(11, 1.2, label === val ? '#fff' : C.ink)}>{lbl}</Text>
                  </Pressable>
                ))}
              </View>

              <View style={{ flexDirection: 'row', gap: s(6) }}>
                {[
                  ['gps', t('Current GPS', 'GPS')],
                  ['pin', t('Pin on map', 'Karte')],
                  ['manual', t('Coordinates', 'Koordinaten')],
                ].map(([mKey, mLbl]) => (
                  <Chip key={mKey} on={coordMode === mKey} onPress={() => setCoordMode(mKey)}>{mLbl}</Chip>
                ))}
              </View>

              {coordMode === 'pin' ? (
                <View style={{ gap: vs(6) }}>
                  <KerbMap
                    height={170}
                    zoom={1}
                    you={activeLL}
                    pickedCoord={pickedCoord}
                    savedPlaces={backendPlaces}
                    onMapPress={(c) => setPickedCoord(c)}
                    label={t('Tap map to choose location', 'Tippe auf die Karte, um einen Ort zu wählen')}
                  />
                  <Micro>
                    {pickedCoord
                      ? `${t('Selected area', 'Ausgewählter Bereich')}: ${targetAreaName}`
                      : t('Tap anywhere on the map to drop a pin.', 'Tippe auf die Karte, um eine Markierung zu setzen.')}
                  </Micro>
                </View>
              ) : null}

              {coordMode === 'manual' ? (
                <View style={{ flexDirection: 'row', gap: s(8) }}>
                  <TextInput
                    value={latText}
                    onChangeText={setLatText}
                    keyboardType="numeric"
                    placeholder={t('Latitude', 'Breitengrad')}
                    placeholderTextColor={C.greyLt}
                    style={[din(13, 0.6, C.ink, { textTransform: 'none' }), { flex: 1, borderWidth: bw(2), borderColor: C.line, borderRadius: ms(8, 0.4), paddingHorizontal: s(10), paddingVertical: vs(7), backgroundColor: '#fff' }]}
                  />
                  <TextInput
                    value={lonText}
                    onChangeText={setLonText}
                    keyboardType="numeric"
                    placeholder={t('Longitude', 'Längengrad')}
                    placeholderTextColor={C.greyLt}
                    style={[din(13, 0.6, C.ink, { textTransform: 'none' }), { flex: 1, borderWidth: bw(2), borderColor: C.line, borderRadius: ms(8, 0.4), paddingHorizontal: s(10), paddingVertical: vs(7), backgroundColor: '#fff' }]}
                  />
                </View>
              ) : null}

              {label === 'OTHER' ? (
                <TextInput
                  value={otherName}
                  onChangeText={setOtherName}
                  maxLength={MAX_OTHER_PLACE_NAME_LEN}
                  placeholder={t('Place name (max 30 chars)', 'Name (max. 30 Zeichen)')}
                  placeholderTextColor={C.greyLt}
                  style={[din(14, 1, C.ink, { textTransform: 'none' }), { borderWidth: bw(2), borderColor: C.line, borderRadius: ms(8, 0.4), paddingHorizontal: s(12), paddingVertical: vs(8), backgroundColor: '#fff' }]}
                />
              ) : null}

              {existingSameLabel ? (
                <View style={{ gap: vs(8) }}>
                  <Notice icon="info" tone={C.amber}>
                    {t(
                      `${label === 'HOME' ? 'Home' : 'Office'} is already saved. Delete the existing one to replace it.`,
                      `${label === 'HOME' ? 'Zuhause' : 'Büro'} ist bereits gespeichert. Entferne den vorhandenen Ort, um ihn zu ersetzen.`,
                    )}
                  </Notice>
                  <Btn
                    kind="outline"
                    disabled={!targetCoords.valid || ph.savedPlacesLoading || Boolean(ph.deletingPlaceId)}
                    onPress={onReplaceExisting}
                  >
                    {t('Remove existing & save new', 'Vorhandenen ersetzen')}
                  </Btn>
                </View>
              ) : (
                <>
                  {formError ? <Text style={body(12, C.red)}>{formError}</Text> : null}
                  <Btn disabled={!canSaveNew} onPress={onSaveCurrent}>
                    {ph.savedPlacesLoading
                      ? t('Saving...', 'Wird gespeichert...')
                      : targetCoords.valid
                        ? `${t('Save this spot', 'Diesen Ort speichern')} · ${targetAreaName}`
                        : t('Save this spot', 'Diesen Ort speichern')}
                  </Btn>
                </>
              )}
            </Plaque>
          )}
        </>
      ) : (
        <Notice icon="lock">
          <B color={C.ink}>{t('Continue with Google to unlock Saved Places', 'Mit Google anmelden für Gespeicherte Orte')}</B>{' '}
          {t('Save Home, Office, and custom spots and view nearby free parking around each one.', 'Speichere Zuhause, Büro und eigene Orte und finde dort freie Parkplätze.')}
        </Notice>
      )}
      {guest ? (
        <Btn onPress={() => acts.continueWithGoogle({ upgrade: true })}>
          {t('Continue with Google to unlock Saved Places', 'Mit Google anmelden · Orte freischalten')}
        </Btn>
      ) : null}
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
