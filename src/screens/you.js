import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Btn, Ico, B, Micro, Notice, PlaceRow, Plaque, RowList, Screen, Seg, SetRow, SignBox, Toggle } from '../ui/components';
import { HistoryCounts, useHistory } from './history';
import { useT } from '../lib/i18n';
import { useActs, usePh, useStore } from '../world/store';
import { C } from '../theme/colors';
import { bw, ms, s } from '../theme/responsive';
import { din } from '../theme/typography';

export function Profile() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const [ask, setAsk] = useState(false);
  const history = useHistory();
  const who =
    ph.auth === 'google' ? { label: t('Google account', 'Google-Konto'), how: t('Signed in with Google', 'Mit Google angemeldet') }
      : ph.auth === 'apple' ? { label: t('Apple account', 'Apple-Konto'), how: t('Signed in with Apple', 'Mit Apple angemeldet') }
        : ph.auth === 'guest' || ph.accountType === 'GUEST' ? { label: t('Guest account', 'Gastkonto'), how: t('Guest session · Sign up with Google to save history', 'Gastsitzung · Mit Google anmelden zum Sichern') }
          : { label: t('No account', 'Kein Konto'), how: t('Parkit works without signing in', 'Parkit funktioniert auch ohne Anmeldung') };
  const isGuest = ph.accountType === 'GUEST' || ph.auth === 'guest';
  const isRegistered = ph.accountType === 'REGISTERED' || (ph.auth === 'google' && ph.accountType !== 'GUEST');
  const placesCount = Array.isArray(ph.savedPlaces) ? ph.savedPlaces.length : 0;
  return (
    <Screen left={t('You', 'Du')} right={history.since} back
      foot={
        ask ? (
          <>
            <Btn kind="cancel" onPress={() => acts.deleteAccount()}>{t('Yes, delete my account', 'Ja, Konto löschen')}</Btn>
            <Btn kind="outline" onPress={() => setAsk(false)}>{t('Keep my account', 'Konto behalten')}</Btn>
          </>
        ) : (
          <>
            <Btn kind="outline" onPress={() => acts.signOut()}>{t('Sign out', 'Abmelden')}</Btn>
            <Btn kind="cancel" onPress={() => setAsk(true)}>{t('Delete my account', 'Mein Konto löschen')}</Btn>
            <Micro>{t('This removes your account and your saved places. It cannot be undone.', 'Das entfernt dein Konto und deine gespeicherten Orte. Es lässt sich nicht rückgängig machen.')}</Micro>
          </>
        )
      }
    >
      <Plaque>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(13) }}>
          <SignBox fill={C.blue} inset={2} ring={2} radius={9} style={{ width: s(44), height: s(44), alignItems: 'center', justifyContent: 'center' }}>
            <Ico n="user" s={24} c="#fff" w={2.6} />
          </SignBox>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={din(17, 0.3, C.ink, { textTransform: 'none' })}>{who.label}</Text>
            <Text style={[din(11, 1.6, C.grey), { marginTop: 3 }]}>{who.how}</Text>
          </View>
        </View>
      </Plaque>
      {ask ? (
        <Notice icon="info" tone={C.red}>
          <B color={C.ink}>{t('Delete your account?', 'Konto löschen?')}</B> {t('Your account and saved places go. You can start again any time.', 'Dein Konto und deine gespeicherten Orte werden entfernt. Du kannst jederzeit neu anfangen.')}
        </Notice>
      ) : null}
      <HistoryCounts history={history} />
      <RowList>
        {ph.parked ? (
          <PlaceRow
            icon="pin"
            name={t('Your parked car', 'Dein geparktes Auto')}
            sub={
              typeof ph.parked.distanceMeters === 'number'
                ? `${ph.parked.distanceMeters} M${ph.parked.walkMinutes ? ` · ${ph.parked.walkMinutes} min` : ''}`
                : t('View location or walk to car', 'Standort oder Fußweg zum Auto')
            }
            onPress={() => {
              acts.fetchParkedCar?.();
              acts.go('yourcar');
            }}
          />
        ) : null}
        <PlaceRow icon="list" name={t('Your history', 'Dein Verlauf')} sub={t('All of them, street by street', 'Alle, Straße für Straße')} onPress={() => acts.go('given')} />
        <PlaceRow
          icon="pin"
          name={t('Your places', 'Deine Orte')}
          sub={t('Home · Office · Other', 'Zuhause · Büro · Sonstiges')}
          fact={isRegistered ? t(`${placesCount}/20`, `${placesCount}/20`) : t('Google only', 'Nur Google')}
          none={!isRegistered || placesCount === 0}
          onPress={() => {
            if (isGuest) {
              acts.promptGoogleUpgrade(
                t('Saved places require a Google account. Please sign in with Google first.', 'Gespeicherte Orte erfordern ein Google-Konto. Bitte melde dich zuerst mit Google an.'),
              );
              return;
            }
            acts.openPlaces('all');
          }}
        />
        <PlaceRow icon="gear" name={t('Settings', 'Einstellungen')} sub={t('Alerts and permissions', 'Hinweise und Berechtigungen')} onPress={() => acts.go('settings')} />
      </RowList>
    </Screen>
  );
}

export function Settings() {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const lang = useStore((st) => st.lang);
  const st = ph.settings;
  useEffect(() => {
    acts.fetchSettings();
  }, [acts]);
  const later = () => acts.toast(t('The full text is being finalised before launch.', 'Der vollständige Text wird vor dem Start fertiggestellt.'));
  const box = { backgroundColor: '#fff', borderWidth: bw(3), borderColor: C.line, borderRadius: ms(10, 0.4), paddingHorizontal: s(16) };
  const statusLabel = ph.settingsBusy
    ? t('Saving...', 'Speichert...')
    : st.alertMe
      ? t('Alerts on', 'Hinweise an')
      : t('Alerts off', 'Hinweise aus');
  return (
    <Screen left={t('Settings', 'Einstellungen')} right={statusLabel} back>
      <View style={[box, { paddingVertical: 4 }]}>
        <SetRow first title={t('Alert me', 'Hinweise')} hint={t('One quiet ping. Nothing else.', 'Ein leiser Hinweis. Sonst nichts.')}>
          <Toggle on={st.alertMe} onChange={(v) => acts.setSetting('alertMe', v)} label={t('Alert me', 'Hinweise')} />
        </SetRow>
        <SetRow title={t('Wake the screen', 'Display aufwecken')} hint={t('The phone lights up as well.', 'Das Handy leuchtet dabei auf.')}>
          <Toggle on={st.wake} onChange={(v) => acts.setSetting('wake', v)} label={t('Wake the screen', 'Display aufwecken')} />
        </SetRow>
        <SetRow title={t('Alerts per wait', 'Hinweise pro Wartezeit')} hint={t('Then we stop for that wait.', 'Danach hören wir für diese Wartezeit auf.')}>
          <Seg label={t('Alerts per wait', 'Hinweise pro Wartezeit')} value={st.alerts} opts={[[1, '1'], [2, '2'], [3, '3']]} onChange={(v) => acts.setSetting('alerts', v)} />
        </SetRow>
        <SetRow title={t('Distance', 'Entfernung')} hint={t('How far out the list looks.', 'Wie weit die Liste schaut.')}>
          <Seg label={t('Distance', 'Entfernung')} value={st.dist} opts={[[200, '200 M'], [400, '400 M'], [800, '800 M']]} onChange={(v) => acts.setSetting('dist', v)} />
        </SetRow>
        <SetRow title={t('Language', 'Sprache')} hint={t('The app and the alerts.', 'Die App und die Hinweise.')}>
          <Seg label={t('Language', 'Sprache')} value={lang} opts={[['de', 'Deutsch'], ['en', 'English']]} onChange={(v) => acts.setLanguage(v)} />
        </SetRow>
      </View>
      <View style={[box, { paddingVertical: 2 }]}>
        <SetRow first chevron title={t('Permissions', 'Berechtigungen')} hint={t('Location, notifications and motion.', 'Standort, Mitteilungen und Bewegung.')} onPress={() => acts.go('perm')} />
        <SetRow chevron title={t('Privacy policy', 'Datenschutz')} hint={t('What we collect, and what you control.', 'Was wir erfassen und was du steuerst.')} onPress={later} />
        <SetRow chevron title={t('Terms', 'Nutzungsbedingungen')} hint={t('What you agree to by using Parkit.', 'Dem stimmst du mit der Nutzung von Parkit zu.')} onPress={later} />
        <SetRow chevron title={t('Demo tools', 'Demo-Werkzeuge')} hint={t('Scenarios, the clock, jump to a screen.', 'Szenarien, Uhr, zu einem Screen springen.')} onPress={() => acts.sheet({ kind: 'demo' })} />
      </View>
      <Micro>{t('Parkit · Prototype · Sample data', 'Parkit · Prototyp · Beispieldaten')}</Micro>
    </Screen>
  );
}
