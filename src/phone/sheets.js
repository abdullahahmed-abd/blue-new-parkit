import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { ArrowR, Btn, Lbl, Lede, Micro, RowBadge, Seg, Stat, StatRow, TextLink } from '../ui/components';
import { useT } from '../lib/i18n';
import { actions, clockControls, enter, useActs, useNow, usePh, useStore } from '../world/store';
import { DRIVE_SPEED, ageMin, driveDist, fits, showDist, spaceTitle } from '../world/data';
import { hmCeil, tier } from '../lib/clock';
import { carById } from '../ui/cars';
import { SCREENS } from '../flow';
import { C } from '../theme/colors';
import { bw, ms, rf, s, vs } from '../theme/responsive';
import { body, din } from '../theme/typography';

const SheetTitle = ({ children }) => <Text style={din(13, 2.4, C.blue)}>{children}</Text>;

/** The space detail: the list row, opened. */
export function SpaceDetail({ id }) {
  const t = useT();
  const acts = useActs();
  const ph = usePh();
  const now = useNow();
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const sp = useStore((st) => st.world.spaces.find((x) => x.id === id));
  if (!sp) return null;
  const d = driveDist(ph.gps ?? ph.pos, sp);
  const age = ageMin(sp, now);
  const tt = tier(age);
  const eta = (d / DRIVE_SPEED) * 1000;
  const car = carById(ph.car);
  const ok = fits(ph.car, sp);
  const driveMin = Math.max(1, Math.ceil(d / DRIVE_SPEED / 60));
  const userVeh = typeof ph.userVehicleType === 'string' && ph.userVehicleType.trim() ? ph.userVehicleType.trim().toUpperCase() : null;
  const slotVeh = typeof sp.vehicleType === 'string' && sp.vehicleType.trim() ? sp.vehicleType.trim().toUpperCase() : null;
  const isVehMatch = Boolean(userVeh && slotVeh && userVeh === slotVeh);
  const isGuest = ph.accountType === 'GUEST' || ph.auth === 'guest';
  const isMySpot = Boolean(ph.userId && sp.userId && sp.userId === ph.userId);
  const alreadyReported = Array.isArray(ph.reported) && ph.reported.includes(sp.id);
  const trimmedLen = reason.trim().length;
  const canSubmitReport = trimmedLen >= 5 && trimmedLen <= 300 && !submitting;

  const quickReasons = [
    t('Spot is blocked or permanently closed', 'Platz ist blockiert oder gesperrt'),
    t('Space is not there', 'Platz ist nicht vorhanden'),
    t('Someone else is already parked', 'Schon jemand geparkt'),
    t('Parking is not allowed here', 'Parken hier verboten'),
  ];

  const submitReport = async () => {
    if (!canSubmitReport) return;
    setSubmitting(true);
    try {
      await acts.reportSlot(sp.id, reason);
    } finally {
      setSubmitting(false);
    }
  };

  if (reporting) {
    return (
      <>
        <SheetTitle>{t('Report this spot', 'Diesen Platz melden')}</SheetTitle>
        <Lede size={13.5}>
          {t('Tell us why this spot is invalid (5 to 300 characters). Reports are sent directly to Parkit.', 'Sag uns, warum dieser Platz ungültig ist (5 bis 300 Zeichen).')}
        </Lede>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(8) }}>
          {quickReasons.map((qr) => (
            <Chip key={qr} on={reason === qr} onPress={() => setReason(qr)}>{qr}</Chip>
          ))}
        </View>
        <TextInput
          value={reason}
          onChangeText={setReason}
          maxLength={300}
          multiline
          placeholder={t('Describe the issue (5-300 chars)...', 'Grund eingeben (5-300 Zeichen)...')}
          placeholderTextColor={C.greyLt}
          style={[
            body(14, C.ink, { lineHeight: rf(14) * 1.4 }),
            {
              minHeight: vs(84),
              backgroundColor: '#fff',
              borderWidth: bw(2),
              borderColor: C.blue,
              borderRadius: ms(8, 0.4),
              padding: s(12),
              textAlignVertical: 'top',
            },
          ]}
        />
        <Micro>{`${trimmedLen}/300`}</Micro>
        <Btn kind="cancel" disabled={!canSubmitReport} onPress={submitReport}>
          {submitting ? t('Submitting...', 'Wird gesendet...') : t('Submit report', 'Meldung senden')}
        </Btn>
        <TextLink onPress={() => setReporting(false)}>{t('Back', 'Zurück')}</TextLink>
      </>
    );
  }

  return (
    <>
      <SheetTitle>{t('A space near you', 'Ein Platz in deiner Nähe')}</SheetTitle>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(14), paddingVertical: vs(12), paddingHorizontal: s(14), backgroundColor: '#fff', borderWidth: bw(3), borderColor: tt === 'g3' ? C.line : C.blue, borderRadius: ms(10, 0.4) }}>
        <RowBadge dot={tt === 'g1'} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={din(16, 1, C.ink)}>{spaceTitle(sp)}</Text>
          <Text style={[din(11.5, 1.2, C.grey), { marginTop: 3 }]}>{t(sp.landmark[0], sp.landmark[1])}</Text>
        </View>
      </View>
      <StatRow>
        <Stat lbl={t('Freed', 'Frei seit')} num={`${age} MIN`} green={tt !== 'g3'} />
        <Stat lbl={t('Away', 'Entfernt')} num={`${showDist(d)} M`} />
        <Stat lbl={t('Drive', 'Fahrt')} num={`${driveMin} MIN`} />
      </StatRow>
      <Micro>
        {isVehMatch
          ? t(`Matches your ${userVeh}.`, `Passt zu deinem ${userVeh}.`)
          : ok
            ? t(`Fits your car (${car.label}).`, `Passt für dein Auto (${car.label}).`)
            : t(`Too tight for your car (${car.label}).`, `Zu eng für dein Auto (${car.label}).`)}
      </Micro>
      <Btn icon={<ArrowR />} disabled={!ok} onPress={() => acts.takeMeThere(sp.id)}>{t('Take me there', 'Bring mich hin')} · {t('arrive', 'Ankunft')} {hmCeil(now + eta)}</Btn>
      {!isMySpot ? (
        <Btn
          kind="outline"
          disabled={alreadyReported}
          onPress={() => {
            if (isGuest) {
              acts.promptGoogleUpgrade(
                t('Reporting a spot requires a Google account. Please sign in with Google first.', 'Zum Melden eines Parkplatzes bitte zuerst mit Google anmelden.'),
              );
              return;
            }
            setReporting(true);
          }}
        >
          {alreadyReported ? t('Already reported', 'Bereits gemeldet') : t('Report spot', 'Platz melden')}
        </Btn>
      ) : null}
      <TextLink onPress={() => acts.sheet(null)}>{t('Close', 'Schließen')}</TextLink>
    </>
  );
}

const SCN = actions.scenario;
const SCENARIOS = [
  ['A space frees near you', 'Ein Platz wird frei', () => SCN.freeNear('A')],
  ['Every space is taken', 'Alle Plätze sind belegt', () => SCN.noneFree('A')],
  ['Restore the evening', 'Abend wiederherstellen', () => SCN.restoreSpaces('A')],
  ['Someone takes your space', 'Jemand nimmt deinen Platz', () => SCN.takeFromDriver('A')],
  ['You arrive: it is not there', 'Du kommst an: nicht da', () => SCN.notThere('A')],
  ['You stop driving', 'Du hörst auf zu fahren', () => SCN.stopDriving('A')],
  ['You walk away from the car', 'Du gehst vom Auto weg', () => SCN.walkAway('A')],
  ['You drive off', 'Du fährst los', () => SCN.driveOff('A')],
  ['Connection lost', 'Verbindung weg', () => SCN.offline('A', true)],
  ['Connection back', 'Verbindung wieder da', () => SCN.offline('A', false)],
  ['Location denied', 'Standort abgelehnt', () => SCN.locationOff('A')],
  ['A notification arrives', 'Eine Mitteilung kommt', () => SCN.notification('A')],
];

const Chip = ({ children, on, onPress, wide }) => (
  <Pressable onPress={onPress} accessibilityRole="button"
    style={({ pressed }) => [{ minHeight: ms(42), paddingHorizontal: s(12), justifyContent: 'center', backgroundColor: on ? C.blue : pressed ? C.pressBlue : '#fff', borderWidth: bw(2), borderColor: on ? C.blue : C.line, borderRadius: ms(8, 0.4) }, wide && { width: '100%' }]}>
    <Text style={din(12, 1.3, on ? '#fff' : C.ink)}>{children}</Text>
  </Pressable>
);

/** Quiet demo tools: what the real app senses by itself, as buttons. */
export function DemoTools() {
  const t = useT();
  const acts = useActs();
  const lang = useStore((st) => st.lang);
  const speed = useStore((st) => st.world.clock.speed);
  const [jump, setJump] = useState(false);
  const lanes = [t('First run', 'Erster Start'), t('Getting set up', 'Einrichtung'), t('Finding a space', 'Platz finden'), t('Leaving a space', 'Platz freigeben'), t('You', 'Du')];
  return (
    <>
      <SheetTitle>{t('Demo tools', 'Demo-Werkzeuge')}</SheetTitle>
      <Lede size={13.5}>{t('Prototype with sample data. These buttons stand in for what the real app senses by itself.', 'Prototyp mit Beispieldaten. Diese Tasten ersetzen, was die echte App selbst erkennt.')}</Lede>
      <Lbl>{t('Scenarios', 'Szenarien')}</Lbl>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(8) }}>
        {SCENARIOS.map(([en, de, run]) => <Chip key={en} onPress={() => { run(); acts.sheet(null); }}>{t(en, de)}</Chip>)}
      </View>
      <Lbl>{t('Demo clock', 'Demo-Uhr')}</Lbl>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(8) }}>
        {[1, 5, 20].map((v) => <Chip key={v} on={speed === v} onPress={() => clockControls.speed(v)}>{v}x</Chip>)}
        <Chip onPress={() => clockControls.jump(10 * 60000)}>+10 min</Chip>
        <Chip onPress={() => clockControls.jump(60 * 60000)}>+1 h</Chip>
      </View>
      <Lbl>{t('Language', 'Sprache')}</Lbl>
      <Seg label={t('Language', 'Sprache')} value={lang} opts={[['en', 'English'], ['de', 'Deutsch']]} onChange={(v) => clockControls.setLang(v)} />
      <Lbl>{t('Jump to a screen', 'Zu einem Screen springen')}</Lbl>
      <Chip wide on={jump} onPress={() => setJump(!jump)}>{jump ? t('Hide the list', 'Liste ausblenden') : t('Show all 40 screens', 'Alle 40 Screens zeigen')}</Chip>
      {jump ? [1, 2, 3, 4, 5].map((l) => (
        <View key={l} style={{ gap: s(8) }}>
          <Text style={din(11, 1.8, C.blue)}>{lanes[l - 1]}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(8) }}>
            {SCREENS.filter((x) => x.lane === l).map((x) => <Chip key={x.id} onPress={() => { acts.sheet(null); enter('A', x.id); }}>{x.name}</Chip>)}
          </View>
        </View>
      )) : null}
      <Btn kind="outline" onPress={() => { clockControls.reset(); acts.sheet(null); }}>{t('Reset demo', 'Demo zurücksetzen')}</Btn>
    </>
  );
}

/** The FAQ from the first-run's last screen, short. */
export function Faq() {
  const t = useT();
  const acts = useActs();
  const qa = [
    [t('Who sees that I left a space?', 'Wer sieht, dass ich einen Platz verlassen habe?'), t('Drivers searching nearby see that a space opened. They never see who opened it.', 'Fahrer in der Nähe sehen, dass ein Platz frei wurde. Sie sehen nie, von wem.')],
    [t('Do I need an account?', 'Brauche ich ein Konto?'), t('No. Signing in only lets your history follow you to a new phone.', 'Nein. Mit Anmeldung wandert nur deine Bilanz auf ein neues Handy mit.')],
    [t('What if a space is gone when I arrive?', 'Was, wenn der Platz weg ist?'), t('Tell us with one tap. Three reports remove a space for everyone.', 'Sag es uns mit einem Tipp. Drei Meldungen entfernen den Platz für alle.')],
    [t('Why does Parkit want my location?', 'Warum braucht Parkit meinen Standort?'), t('To show spaces near you and to notice when you park or leave. You can switch it off any time.', 'Um Plätze in deiner Nähe zu zeigen und zu bemerken, wann du parkst oder losfährst. Du kannst ihn jederzeit ausschalten.')],
  ];
  return (
    <>
      <SheetTitle>FAQ</SheetTitle>
      {qa.map(([q, a]) => (
        <View key={q} style={{ gap: 4 }}>
          <Text style={din(14, 1.2, C.ink)}>{q}</Text>
          <Text style={body(14, C.grey, { lineHeight: rf(14) * 1.45 })}>{a}</Text>
        </View>
      ))}
      <TextLink onPress={() => acts.sheet(null)}>{t('Close', 'Schließen')}</TextLink>
    </>
  );
}
