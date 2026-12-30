import { CARS, carById } from "../ui/cars";
import { MIN, START, at } from "../lib/clock";
import { atNo, kerbAt, netPt, quarterName, route, round10, streetById } from "./geo";
import { haversineMeters, posToLatLon } from "../lib/geoCoords";
const DRIVE_SPEED = 2.7;
const WALK_SPEED = 1.3;
const FRESH_MAX = 45;
const SLACK = 0.6;
const SEEDS = [
  ["sp1", "venloer", 285, 36, 5.6, 2, ["outside the bakery", "vor der B\xE4ckerei"]],
  // 137 m
  ["sp2", "wahlen", 18, 34, 5.5, 8, ["by the post box", "am Briefkasten"]],
  // 237 m
  ["sp3", "philipp", 24, 40, 6.2, 21, ["next to the school gate", "neben dem Schultor"]],
  // 380 m
  ["sp4", "koerner", 9, 30, 4.4, 3, ["between two driveways", "zwischen zwei Einfahrten"]],
  // 38 m, too tight for most cars
  ["sp5", "stamm", 27, 36, 5.8, 52, ["opposite the laundrette", "gegen\xFCber dem Waschsalon"]],
  // 322 m, too old to list
  ["sp6", "venloer", 300, 36, 5.6, null, ["by the bus stop", "an der Bushaltestelle"]],
  ["sp7", "venloer", 240, 36, 5.4, null, ["by the florist", "beim Blumenladen"]],
  ["sp8", "klara", 20, 36, 5.7, null, ["by the pharmacy", "bei der Apotheke"]],
  ["sp9", "simrock", 18, 34, 5.6, null, ["by the corner shop", "am Kiosk"]],
  ["sp10", "simrock", 9, 34, 5.5, null, ["by the bike shop", "beim Fahrradladen"]],
  ["sp11", "koerner", 5, 34, 5.5, null, ["by the library", "bei der B\xFCcherei"]],
  ["sp12", "stamm", 12, 34, 5.5, null, ["by the playground", "am Spielplatz"]],
  ["sp13", "philipp", 50, 34, 5.4, null, ["by the bakery van", "beim B\xE4ckerwagen"]],
  ["sp14", "venloer", 329, 40, 6, null, ["by the market hall", "an der Markthalle"]],
  ["sp15", "wahlen", 41, 36, 5.6, null, ["by the tram stop", "an der Tramhaltestelle"]]
];
const PLACED = SEEDS.map(([, street, no]) => atNo(street, String(no)));
function makeSpaces(now, variant) {
  return SEEDS.map(([id, street, no, kerbLen, slot, ago, landmark], i) => {
    const free = variant === "default" && ago !== null;
    const { pos, side, q } = PLACED[i];
    return { id, street, pos, side, quarter: quarterName(q), kerbLen, slot, no, freedAt: free ? now - ago * MIN : null, status: free ? "free" : "taken", landmark };
  });
}
function makeSearchers() {
  return [
    { id: "d1", pos: atNo("venloer", "300").pos, car: "sedan", watching: true },
    { id: "d2", pos: atNo("koerner", "45").pos, car: "micro", watching: true },
    { id: "d3", pos: atNo("venloer", "220").pos, car: "suv", watching: true },
    { id: "d4", pos: atNo("venloer", "351").pos, car: "sedan", watching: true },
    { id: "d5", pos: atNo("wahlen", "32").pos, car: "pickup", watching: false },
    { id: "d6", pos: atNo("stamm", "45").pos, car: "sedan", watching: false }
  ];
}
const YOU0 = atNo("koerner", "20").pos;
const NOON_PARKED_AT = at(14, 59);
const fits = (car, sp) => {
  if (!sp) return true;
  if (sp.isBackend && typeof sp.slot !== "number") return true;
  return sp.slot >= carById(car).lengthM + SLACK;
};
const spacePos = (sp) => (sp?.isBackend ? { latitude: sp.latitude, longitude: sp.longitude } : sp.pos);
const spaceKerb = (sp) => kerbAt(sp.pos, sp.kerbLen, sp.side);
const spacePt = (sp) => (sp?.isBackend ? { latitude: sp.latitude, longitude: sp.longitude } : netPt(spacePos(sp)));
const driveDist = (from, sp) => {
  if (sp?.isBackend || (from && typeof from.latitude === "number")) {
    const a = posToLatLon(from);
    const b = posToLatLon(sp);
    return haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude);
  }
  return route(from, spacePos(sp)).len;
};
const showDist = (m) => Math.max(10, round10(m));
const ageMin = (sp, now) => {
  if (!sp) return 999;
  if (sp.isBackend) {
    return sp.freedAtRealMs == null ? 0 : Math.max(0, Math.floor((Date.now() - sp.freedAtRealMs) / MIN));
  }
  return sp.freedAt === null ? 999 : Math.max(0, Math.floor((now - sp.freedAt) / MIN));
};
const spaceTitle = (sp) => {
  if (!sp) return "";
  if (sp.displayTitle) return sp.displayTitle;
  const name = streetById(sp.street).short;
  return sp.no ? `${name} ${sp.no}` : name;
};
function listed(spaces, now, car, from, maxDist, includeTight = false) {
  const free = spaces.filter(
    (s) => s.status === "free" && (s.isBackend || ageMin(s, now) <= FRESH_MAX) && (includeTight || fits(car, s))
  );
  // Preserve backend vehicleType-prioritized ordering when backend slots are present
  if (free.some((s) => s.isBackend)) {
    return free.filter((s) => s.isBackend || maxDist === null || driveDist(from, s) <= maxDist);
  }
  return free
    .map((s) => ({ s, d: driveDist(from, s) }))
    .filter((x) => maxDist === null || x.d <= maxDist)
    .sort((x, y) => ageMin(x.s, now) - ageMin(y.s, now) || x.d - y.d)
    .map((x) => x.s);
}
const tightOnes = (spaces, now, car) => spaces.filter((s) => s.status === "free" && !s.isBackend && ageMin(s, now) <= FRESH_MAX && !fits(car, s));
const PLACES = [
  { id: "home", label: ["Home", "Zuhause"], street: "koerner", no: 12, pos: atNo("koerner", "12").pos },
  { id: "office", label: ["Office", "B\xFCro"], street: "stamm", no: 31, pos: atNo("stamm", "31").pos },
  { id: "gym", label: ["Gym", "Studio"], street: "gutenberg", no: 12, pos: atNo("gutenberg", "12").pos }
];
const ADDRESSES = [
  { street: "venloer", no: 285, reports: true },
  { street: "stamm", no: 27, reports: true },
  { street: "subbelrather", no: 159, reports: false }
];
const STREET_ANCHOR = {
  venloer: atNo("venloer", "285").pos,
  koerner: atNo("koerner", "12").pos,
  stamm: atNo("stamm", "31").pos,
  wahlen: atNo("wahlen", "18").pos,
  philipp: atNo("philipp", "24").pos,
  klara: atNo("klara", "20").pos,
  simrock: atNo("simrock", "18").pos,
  subbelrather: atNo("subbelrather", "159").pos
};
const OPENINGS = [1, 1, 2, 1, 2, 3, 4, 6, 9, 5, 4, 3, 3, 2, 2, 1, 1, 1];
const OPENINGS_START = at(18, 0);
const PEAK_AT = at(19, 20);
const GIVEN_BY = [["venloer", 8], ["wahlen", 3], ["philipp", 1]];
const CAR_IDS = CARS.map((c) => c.id);
export {
  ADDRESSES,
  CAR_IDS,
  DRIVE_SPEED,
  FRESH_MAX,
  GIVEN_BY,
  NOON_PARKED_AT,
  OPENINGS,
  OPENINGS_START,
  PEAK_AT,
  PLACES,
  SLACK,
  START,
  STREET_ANCHOR,
  WALK_SPEED,
  YOU0,
  ageMin,
  driveDist,
  fits,
  listed,
  makeSearchers,
  makeSpaces,
  showDist,
  spaceKerb,
  spacePos,
  spacePt,
  spaceTitle,
  tightOnes
};
