const MIN = 6e4;
const ALERT_DURATION_MS = 30 * MIN;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = 18 * HOUR + 12 * MIN;
function demoNow(c, realNow = Date.now()) {
  return c.baseDemo + (realNow - c.baseReal) * c.speed;
}
const pad = (n) => String(n).padStart(2, "0");
function hm(ms) {
  const m = Math.floor((ms % DAY + DAY) % DAY / MIN);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}
function hmCeil(ms) {
  return hm(Math.ceil(ms / MIN) * MIN);
}
function mmss(ms) {
  const s = Math.max(0, Math.ceil(ms / 1e3));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}
const WEEKDAYS_EN = ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Monday"];
const WEEKDAYS_DE = ["Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag", "Montag"];
function dayIndex(ms) {
  return Math.floor(ms / DAY);
}
function dateLabel(ms, de) {
  const d = dayIndex(ms);
  const day = 22 + d;
  return de ? `${WEEKDAYS_DE[(d % 7 + 7) % 7]}, ${day}. September` : `${WEEKDAYS_EN[(d % 7 + 7) % 7]} ${day} September`;
}
function minsAgo(now, then) {
  return Math.max(0, Math.floor((now - then) / MIN));
}
function tier(ageMin) {
  return ageMin <= 5 ? "g1" : ageMin <= 15 ? "g2" : "g3";
}
function dur(ms, de) {
  const m = Math.max(0, Math.floor(ms / MIN));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return `${h} ${de ? "Std." : "h"} ${r} min`;
}
function at(h, m, dayOffset = 0) {
  return dayOffset * DAY + h * HOUR + m * MIN;
}
export {
  ALERT_DURATION_MS,
  DAY,
  HOUR,
  MIN,
  START,
  WEEKDAYS_DE,
  WEEKDAYS_EN,
  at,
  dateLabel,
  dayIndex,
  demoNow,
  dur,
  hm,
  hmCeil,
  minsAgo,
  mmss,
  tier
};
