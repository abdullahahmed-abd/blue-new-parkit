import { DRIVE_SPEED } from '../world/data';

const NUM_EN = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const NUM_DE = ['Kein', 'Ein', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun'];
export const wordEn = (n) => (n >= 0 && n < 10 ? NUM_EN[n] : String(n));
export const wordDe = (n) => (n >= 0 && n < 10 ? NUM_DE[n] : String(n));

/** "Two other drivers were told as well." from a count; empty when nobody else was told. */
export function toldLine(t, n) {
  if (n <= 0) return '';
  if (n === 1) return t('One other driver was told as well.', 'Ein weiterer Fahrer wurde auch benachrichtigt.');
  return t(`${wordEn(n)} other drivers were told as well.`, `${wordDe(n)} weitere Fahrer wurden auch benachrichtigt.`);
}

/** "Six drivers are searching nearby right now." */
export function searchingLine(t, n) {
  if (n <= 0) return t('Nobody is searching nearby right now.', 'Gerade sucht niemand in der Nähe.');
  if (n === 1) return t('One driver is searching nearby right now.', 'Ein Fahrer sucht gerade in der Nähe.');
  return t(`${wordEn(n)} drivers are searching nearby right now.`, `${wordDe(n)} Fahrer suchen gerade in der Nähe.`);
}

/** Whole drive minutes from a distance in metres, never under one. */
export const driveMinutes = (metres) => Math.max(1, Math.round(metres / DRIVE_SPEED / 60));

/** "about a minute by car". */
export function byCar(t, metres) {
  const m = driveMinutes(metres);
  return m === 1 ? t('about a minute by car', 'etwa eine Minute mit dem Auto') : t(`about ${m} minutes by car`, `etwa ${m} Minuten mit dem Auto`);
}

/** Ordinal for "the 12th space": English suffix, German dot. */
export function ordinal(t, n) {
  const mod100 = n % 100;
  const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return t(`${n}${suffix}`, `${n}.`);
}

/** Street and number: "Venloer Str. 285". */
export const addr = (street, no) => (no ? `${street} ${no}` : street);

/** The newest-first age word: JUST NOW under a minute, then "N MIN". */
export const ageWord = (t, min) => (min < 1 ? t('JUST NOW', 'GERADE EBEN') : `${min} MIN`);
