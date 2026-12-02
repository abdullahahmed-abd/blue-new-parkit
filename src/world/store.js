import { create } from "zustand";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { DAY, HOUR, MIN, START, at, demoNow } from "../lib/clock";
import { atNo, dist, houseNear, netPt, pointAlong, route as findRoute, snap, streetById } from "./geo";
import {
  DRIVE_SPEED,
  WALK_SPEED,
  YOU0,
  PLACES,
  PEAK_AT,
  STREET_ANCHOR,
  makeSearchers,
  makeSpaces,
  spacePos,
  driveDist,
  listed,
  ageMin,
  fits
} from "./data";
const makeClock = (demoMs = START, speed = 1) => ({ baseDemo: demoMs, baseReal: Date.now(), speed });
const FAR_FROM_CAR = atNo("stamm", "87").pos;
const L = (en, de) => useStore.getState().lang === "de" ? de : en;
function makeWorld(demoMs = START, variant = "default", speed = 1) {
  return { clock: makeClock(demoMs, speed), spaces: makeSpaces(demoMs, variant), searchers: makeSearchers(), events: [], seq: 1 };
}
const defaultPhone = () => ({
  nav: ["welcome"],
  dir: 1,
  sheet: null,
  toast: null,
  auth: "none",
  car: "sedan",
  carChosen: false,
  perms: { loc: "unset", notif: "unset", motion: "unset" },
  settings: { alertMe: true, wake: true, alerts: 3, dist: 400 },
  pos: YOU0,
  origin: "here",
  target: null,
  watch: null,
  ping: null,
  route: null,
  walk: null,
  parked: null,
  stats: { passed: 11, helped: 8 },
  gave: { venloer: 7, wahlen: 3, philipp: 1 },
  pick: null,
  released: null,
  offline: false,
  offlineAt: null,
  reported: [],
  lost: null,
  intro: false
});
const initial = () => ({ lang: "en", world: makeWorld(), phones: { A: defaultPhone(), B: { ...defaultPhone(), nav: ["home"] } }, savedAt: Date.now() });
const KEY = "parkit-demo-v1";
const useStore = create()(initial);
const nowOf = (s = useStore.getState()) => demoNow(s.world.clock);
function useNow(period = 1e3) {
  const clock = useStore((s) => s.world.clock);
  const [, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((n) => n + 1), period);
    return () => clearInterval(t);
  }, [period]);
  return demoNow(clock);
}
const PhoneCtx = createContext("A");
const PhoneProvider = PhoneCtx.Provider;
const usePhoneId = () => useContext(PhoneCtx);
const usePh = () => {
  const id = usePhoneId();
  return useStore((s) => s.phones[id]);
};
const useWorld = () => useStore((s) => s.world);
const top = (ph) => ph.nav[ph.nav.length - 1];
function setPh(p, f) {
  useStore.setState((s) => ({ phones: { ...s.phones, [p]: { ...s.phones[p], ...f(s.phones[p], s) } } }));
}
function setWorld(f) {
  useStore.setState((s) => ({ world: { ...s.world, ...f(s.world) } }));
}
const other = (p) => p === "A" ? "B" : "A";
function tripInfo(t, now, speed = DRIVE_SPEED) {
  const r = findRoute(t.from, t.to, speed === WALK_SPEED ? "walk" : "drive");
  const travelled = Math.min(r.len, Math.max(0, (now - t.startedAt) / 1e3 * speed));
  return { route: r, len: r.len, travelled, rest: r.len - travelled, arrived: travelled >= r.len - 0.5, etaMs: (r.len - travelled) / speed * 1e3 };
}
function occupiedNear(ph, spaces) {
  const here = netPt(ph.pos);
  return spaces.filter((x) => x.status === "taken").sort((a, b) => dist(netPt(spacePos(a)), here) - dist(netPt(spacePos(b)), here));
}
function leavingSpace(ph, spaces) {
  const own = ph.parked?.spaceId ? spaces.find((x) => x.id === ph.parked.spaceId) : void 0;
  if (own) return own;
  const marked = ph.pick ? spaces.find((x) => x.id === ph.pick) : void 0;
  return marked ?? occupiedNear(ph, spaces)[0];
}
const nearbyTold = (w, p, exclude, phones) => {
  const target = spacePos(p);
  const ds = [];
  for (const d of w.searchers) if (d.watching) {
    const m = findRoute(d.pos, target).len;
    if (m <= 400) ds.push(m);
  }
  for (const id of ["A", "B"]) {
    const ph = phones[id];
    if (id !== exclude && ph.watch && ph.settings.alertMe) ds.push(findRoute(ph.pos, target).len);
  }
  return { told: ds.length, nearest: ds.length ? Math.min(...ds) : 0 };
};
function freeSpaceNow(spaceId, by, opts = {}) {
  const s = useStore.getState();
  const now = nowOf(s);
  const sp = s.world.spaces.find((x) => x.id === spaceId);
  if (!sp) return { told: 0, nearest: 0 };
  const exclude = by === "ambient" ? null : by;
  const { told, nearest } = nearbyTold(s.world, sp, exclude, s.phones);
  const watchers = ["A", "B"].filter((id) => id !== exclude && s.phones[id].watch && s.phones[id].settings.alertMe && s.phones[id].watch.pings < s.phones[id].settings.alerts && fits(s.phones[id].car, sp));
  setWorld((w) => ({ spaces: w.spaces.map((x) => x.id === spaceId ? { ...x, status: "free", freedAt: now } : x) }));
  for (const id of watchers) {
    const near = findRoute(s.phones[id].pos, spacePos(sp)).len <= 400 ? 1 : 0;
    setPh(id, (ph) => ({
      ping: { spaceId, at: now, told: Math.max(0, told - near) },
      watch: ph.watch ? { ...ph.watch, pings: ph.watch.pings + 1 } : ph.watch,
      nav: top(ph) === "notif" ? ph.nav : [...ph.nav, "notif"],
      dir: 1,
      sheet: null
    }));
  }
  if (opts.ambientTaker !== false && watchers.length === 0) {
    const d = s.world.searchers.filter((x) => x.watching).map((x) => findRoute(x.pos, spacePos(sp)).len).sort((a, b) => a - b)[0] ?? 250;
    scheduleEv("take", spaceId, now + d / DRIVE_SPEED * 1e3 + 6e3, "ambient");
  }
  return { told, nearest };
}
function scheduleEv(kind, spaceId, atMs, by) {
  setWorld((w) => ({ events: [...w.events, { id: w.seq, at: atMs, kind, spaceId, by }], seq: w.seq + 1 }));
}
function takeSpace(spaceId, by) {
  const s = useStore.getState();
  const sp = s.world.spaces.find((x) => x.id === spaceId);
  if (!sp || sp.status !== "free") return;
  setWorld((w) => ({ spaces: w.spaces.map((x) => x.id === spaceId ? { ...x, status: "taken" } : x) }));
  for (const id of ["A", "B"]) {
    const ph = useStore.getState().phones[id];
    if (ph.released && ph.released.spaceId === spaceId && !ph.released.taken) {
      setPh(id, (q) => ({ stats: { ...q.stats, helped: q.stats.helped + 1 }, released: q.released ? { ...q.released, taken: true } : q.released }));
    }
    if (id !== by && ph.route && ph.route.spaceId === spaceId && !ph.route.arrivedAt) {
      const when = nowOf(s);
      const info = tripInfo(ph.route, when);
      const here = snap(pointAlong(info.route, info.travelled).pt);
      setPh(id, (q) => ({ route: null, pos: here, lost: { spaceId, at: when }, nav: [...q.nav.filter((n) => n !== "ontheway"), "taken"], dir: 1, sheet: null }));
    }
    if (id !== by && ph.ping && ph.ping.spaceId === spaceId && top(ph) === "notif") {
      setPh(id, (q) => ({ ping: null, nav: q.nav.slice(0, -1), dir: -1 }));
    }
    if (id !== by && ph.ping && ph.ping.spaceId === spaceId && top(ph) === "freed") {
      setPh(id, (q) => ({ ping: null, nav: q.nav.filter((n) => n !== "notif" && n !== "freed"), dir: -1, sheet: null, toast: { msg: L("That space has just been taken. We keep watching.", "Der Platz ist gerade vergeben worden. Wir schauen weiter."), at: Date.now() } }));
    }
  }
}
const STOP_AFTER = 2e4;
function tick() {
  const s = useStore.getState();
  const now = nowOf(s);
  const due = s.world.events.filter((e) => !e.done && e.at <= now);
  if (due.length) {
    setWorld((w) => ({ events: w.events.map((e) => due.includes(e) ? { ...e, done: true } : e) }));
    for (const e of due) {
      if (e.kind === "take") takeSpace(e.spaceId, e.by);
      else freeSpaceNow(e.spaceId, e.by);
    }
  }
  for (const id of ["A", "B"]) {
    const ph = useStore.getState().phones[id];
    if (ph.route) {
      const info = tripInfo(ph.route, now);
      if (info.arrived && !ph.route.arrivedAt) {
        const sp = useStore.getState().world.spaces.find((x) => x.id === ph.route.spaceId);
        setPh(id, (q) => ({ route: q.route ? { ...q.route, arrivedAt: now } : null, pos: ph.route.to }));
        if (sp && sp.status === "gone") setPh(id, (q) => ({ nav: [...q.nav.filter((n) => n !== "ontheway"), "notthere"], dir: 1 }));
      } else if (ph.route.arrivedAt && now - ph.route.arrivedAt >= STOP_AFTER && top(ph) === "ontheway") {
        setPh(id, (q) => ({ nav: [...q.nav, "markparked"], dir: 1 }));
      }
    }
    if (ph.walk) {
      const info = tripInfo(ph.walk, now, WALK_SPEED);
      if (info.arrived && !ph.walk.arrivedAt) {
        setPh(id, (q) => ({ walk: q.walk ? { ...q.walk, arrivedAt: now } : null, pos: ph.walk.to }));
      } else if (ph.walk.arrivedAt && now - ph.walk.arrivedAt >= 2500 && top(ph) === "walk") {
        setPh(id, (q) => ({ walk: null, nav: [...q.nav.slice(0, -1), "confirm"], dir: 1 }));
      }
    }
  }
}
const actions = {
  go(p, id) {
    setPh(p, (ph) => top(ph) === id ? {} : { nav: [...ph.nav, id], dir: 1, sheet: null });
  },
  replace(p, id) {
    setPh(p, (ph) => ({ nav: [...ph.nav.slice(0, -1), id], dir: 1, sheet: null }));
  },
  reset(p, id) {
    setPh(p, () => ({ nav: [id], dir: -1, sheet: null }));
  },
  back(p) {
    setPh(p, (ph) => ph.nav.length > 1 ? { nav: ph.nav.slice(0, -1), dir: -1, sheet: null } : {});
  },
  /** Pop back to a screen if it is in the stack, otherwise push it. */
  backTo(p, id) {
    setPh(p, (ph) => {
      const i = ph.nav.lastIndexOf(id);
      return i >= 0 ? { nav: ph.nav.slice(0, i + 1), dir: -1, sheet: null } : { nav: [...ph.nav, id], dir: 1, sheet: null };
    });
  },
  sheet(p, sheet) {
    setPh(p, () => ({ sheet }));
  },
  toast(p, msg) {
    setPh(p, () => ({ toast: { msg, at: Date.now() } }));
  },
  patch(p, patch) {
    setPh(p, () => patch);
  },
  setPerm(p, k, v) {
    setPh(p, (ph) => ({ perms: { ...ph.perms, [k]: v } }));
  },
  setSetting(p, k, v) {
    setPh(p, (ph) => ({ settings: { ...ph.settings, [k]: v } }));
  },
  /** Begin a search from here, a saved place or a street. */
  search(p, origin, target = null) {
    setPh(p, (ph) => ({ origin, target, nav: [...ph.nav, "searching"], dir: 1, sheet: null }));
  },
  /** The searching screen has its answer. */
  resolveSearch(p) {
    const s = useStore.getState();
    const ph = s.phones[p];
    if (top(ph) !== "searching") return;
    if (ph.offline) {
      setPh(p, (q) => ({ nav: [...q.nav.slice(0, -1), "offline"], dir: 1 }));
      return;
    }
    if (ph.target === "subbelrather") {
      setPh(p, (q) => ({ nav: [...q.nav.slice(0, -1), "unknown"], dir: 1 }));
      return;
    }
    setPh(p, (q) => ({ nav: [...q.nav.slice(0, -1), "list"], dir: 1 }));
  },
  /** Where the driver is looking from: here, a saved place, or a searched street. */
  originPos(p) {
    const ph = useStore.getState().phones[p];
    if (ph.origin === "street" && ph.target && STREET_ANCHOR[ph.target]) return STREET_ANCHOR[ph.target];
    const pl = PLACES.find((x) => x.id === ph.origin);
    return pl ? pl.pos : ph.pos;
  },
  arm(p) {
    const now = nowOf();
    setPh(p, (ph) => ({ watch: { since: now, street: ph.target ?? "venloer", pings: 0 }, nav: [...ph.nav, "armed"], dir: 1, sheet: null }));
  },
  stopWatching(p) {
    setPh(p, (ph) => ({ watch: null, ping: null, nav: ph.nav.includes("home") ? ph.nav.slice(0, ph.nav.lastIndexOf("home") + 1) : ["home"], dir: -1 }));
  },
  skipPing(p) {
    setPh(p, (ph) => ({ ping: null, nav: ph.nav.slice(0, -1), dir: -1 }));
  },
  acceptPing(p) {
    setPh(p, (ph) => ({ nav: [...ph.nav, "freed"], dir: 1 }));
  },
  takeMeThere(p, spaceId) {
    const s = useStore.getState();
    const sp = s.world.spaces.find((x) => x.id === spaceId);
    if (!sp) return;
    const now = nowOf(s);
    setPh(p, (ph) => ({
      route: { spaceId, from: ph.pos, to: spacePos(sp), startedAt: now, arrivedAt: null },
      nav: [...ph.nav.filter((n) => n !== "freed" && n !== "notif"), "ontheway"],
      dir: 1,
      sheet: null,
      ping: null
    }));
  },
  cancelRoute(p) {
    setPh(p, (ph) => {
      const i = ph.nav.lastIndexOf("list");
      return { route: null, ping: null, nav: i >= 0 ? ph.nav.slice(0, i + 1) : ["home"], dir: -1 };
    });
  },
  /** Arrived and the space is there: ask whether you have parked. */
  parkHere(p) {
    const s = useStore.getState();
    const ph = s.phones[p];
    const now = nowOf(s);
    const spaceId = ph.route?.spaceId ?? null;
    const sp = spaceId ? s.world.spaces.find((x) => x.id === spaceId) : void 0;
    const pos = ph.route?.to ?? ph.pos;
    const sn = sp ? { street: sp.street, no: sp.no } : { street: pos.street, no: Number(houseNear(pos)) || null };
    if (spaceId) takeSpace(spaceId, p);
    setPh(p, (q) => ({ parked: { at: now, spaceId, pos, street: sn.street, no: sn.no }, pos, route: null, watch: null, nav: ["home", "parked"], dir: 1 }));
  },
  notYet(p) {
    setPh(p, (ph) => ({ route: ph.route ? { ...ph.route, arrivedAt: nowOf() } : null, nav: ph.nav.slice(0, -1), dir: -1, toast: { msg: L("We will ask again when you stop.", "Wir fragen noch einmal, wenn du anh\xE4ltst."), at: Date.now() } }));
  },
  /** The one-tap reason after a space was not there. Real kerb stays on the map; a dead space leaves the list. */
  reportReason(p, why) {
    const ph0 = useStore.getState().phones[p];
    const spaceId = ph0.route?.spaceId ?? ph0.lost?.spaceId ?? null;
    if (spaceId) {
      const status = why === "notthere" || why === "banned" ? "gone" : "taken";
      setWorld((w) => ({ spaces: w.spaces.map((x) => x.id === spaceId ? { ...x, status } : x) }));
    }
    const msg = why === "first" ? L("Thank you. Nothing is removed.", "Danke. Es wird nichts entfernt.") : why === "tight" ? L("Thank you. We will remember the size.", "Danke. Wir merken uns die Gr\xF6\xDFe.") : L("Thank you. The space is marked as gone.", "Danke. Der Platz ist als weg markiert.");
    setPh(p, (ph) => {
      const i = ph.nav.lastIndexOf("list");
      return { reported: spaceId ? [...ph.reported, spaceId] : ph.reported, route: null, nav: i >= 0 ? ph.nav.slice(0, i + 1) : ["home"], dir: -1, toast: { msg, at: Date.now() } };
    });
  },
  /** Not this one: leave the ping and keep watching. */
  waitForNext(p) {
    setPh(p, (ph) => ({ ping: null, sheet: null, nav: ph.nav.filter((n) => n !== "notif" && n !== "freed"), dir: -1 }));
  },
  /** I am leaving: from the car, or when the car is not saved. */
  confirmLeaving(p) {
    const s = useStore.getState();
    const ph = s.phones[p];
    const now = nowOf(s);
    const sp = leavingSpace(ph, s.world.spaces);
    const spaceId = sp ? sp.id : null;
    const res = sp ? freeSpaceNow(sp.id, p) : { told: 3, nearest: 140 };
    setPh(p, (q) => ({
      parked: null,
      walk: null,
      pick: null,
      stats: { ...q.stats, passed: q.stats.passed + 1 },
      gave: { ...q.gave, [sp?.street ?? q.pos.street]: (q.gave[sp?.street ?? q.pos.street] ?? 0) + 1 },
      released: { spaceId, at: now, told: res.told, nearest: res.nearest, street: sp?.street ?? q.pos.street, no: sp?.no ?? (Number(houseNear(q.pos)) || null), taken: false },
      nav: [...q.nav, "released"],
      dir: 1
    }));
  },
  startWalk(p) {
    const s = useStore.getState();
    const ph = s.phones[p];
    if (!ph.parked) return;
    setPh(p, () => ({ walk: { spaceId: ph.parked.spaceId, from: ph.pos, to: ph.parked.pos, startedAt: nowOf(s), arrivedAt: null }, nav: [...ph.nav, "walk"], dir: 1 }));
  },
  stopWalk(p) {
    setPh(p, (ph) => ({ walk: null, nav: ph.nav.slice(0, -1), dir: -1 }));
  },
  /** Without a saved car: the driver marks the kerb they are leaving, then confirms. */
  pickLeaving(p, spaceId) {
    setPh(p, (ph) => ({ pick: spaceId, nav: [...ph.nav, "confirm"], dir: 1 }));
  },
  signOut(p) {
    setPh(p, () => ({ auth: "none", nav: ["welcome"], dir: -1, watch: null }));
  },
  deleteAccount(p) {
    setPh(p, () => ({ ...defaultPhone(), nav: ["welcome"], dir: -1 }));
  },
  // ---- scenario buttons (what the real app senses by itself)
  scenario: {
    /** A space frees near the driver. */
    freeNear(p) {
      const s = useStore.getState();
      const ph = s.phones[p];
      const own = ph.parked?.spaceId;
      const cand = s.world.spaces.filter((x) => x.status === "taken" && x.id !== own && x.id !== s.phones[other(p)].parked?.spaceId && fits(ph.car, x)).map((x) => ({ x, d: driveDist(ph.pos, x) })).sort((a, b) => a.d - b.d)[0];
      if (!cand) {
        actions.toast(p, L("Every known space is already free.", "Alle bekannten Pl\xE4tze sind schon frei."));
        return;
      }
      freeSpaceNow(cand.x.id, "ambient", { ambientTaker: false });
      actions.toast(p, L(`A space freed on ${streetName(cand.x.street)} ${cand.x.no}.`, `Ein Platz wurde frei: ${streetName(cand.x.street)} ${cand.x.no}.`));
    },
    noneFree(p) {
      setWorld((w) => ({ spaces: w.spaces.map((x) => x.status === "free" ? { ...x, status: "taken", freedAt: null } : x), events: [] }));
      actions.toast(p, L("Every space is taken.", "Alle Pl\xE4tze sind belegt."));
    },
    restoreSpaces(p) {
      const now = nowOf();
      setWorld(() => ({ spaces: makeSpaces(now, "default"), events: [] }));
      actions.toast(p, L("The evening's first spaces are back.", "Die ersten Pl\xE4tze des Abends sind wieder da."));
    },
    takeFromDriver(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.route) {
        actions.toast(p, L("Take a space first, then try this.", "Nimm zuerst einen Platz, dann probiere das."));
        return;
      }
      if (ph.route.spaceId) takeSpace(ph.route.spaceId, "ambient");
    },
    notThere(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.route) {
        actions.toast(p, L("Take a space first, then try this.", "Nimm zuerst einen Platz, dann probiere das."));
        return;
      }
      const id = ph.route.spaceId;
      if (id) setWorld((w) => ({ spaces: w.spaces.map((x) => x.id === id ? { ...x, status: "gone" } : x) }));
      setPh(p, (q) => ({ pos: q.route?.to ?? q.pos, route: q.route ? { ...q.route, arrivedAt: q.route.arrivedAt ?? nowOf() } : null, nav: [...q.nav.filter((n) => n !== "ontheway"), "notthere"], dir: 1 }));
    },
    stopDriving(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.route) {
        actions.toast(p, L("Take a space first, then try this.", "Nimm zuerst einen Platz, dann probiere das."));
        return;
      }
      setPh(p, (q) => ({ route: q.route ? { ...q.route, arrivedAt: nowOf() - STOP_AFTER } : null, pos: q.route?.to ?? q.pos, nav: [...q.nav, "markparked"], dir: 1 }));
    },
    driveOff(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.parked) {
        actions.toast(p, L("Park first, then try this.", "Parke zuerst, dann probiere das."));
        return;
      }
      setPh(p, (q) => ({ nav: [...q.nav, "leaveprompt"], dir: 1 }));
    },
    walkAway(p) {
      const ph = useStore.getState().phones[p];
      if (!ph.parked) {
        actions.toast(p, L("Park first, then try this.", "Parke zuerst, dann probiere das."));
        return;
      }
      setPh(p, (q) => ({ pos: FAR_FROM_CAR, nav: q.nav.includes("yourcar") ? q.nav : [...q.nav, "yourcar"], dir: 1 }));
    },
    offline(p, on) {
      setPh(p, (ph) => ({ offline: on, offlineAt: on ? nowOf() : null, nav: on && ["home", "list", "nothing"].includes(top(ph)) ? [...ph.nav, "offline"] : !on && top(ph) === "offline" ? ph.nav.slice(0, -1) : ph.nav, dir: on ? 1 : -1 }));
    },
    locationOff(p) {
      setPh(p, (ph) => ({ perms: { ...ph.perms, loc: "denied" }, nav: [...ph.nav, "locdenied"], dir: 1 }));
    },
    notification(p) {
      const s = useStore.getState();
      const now = nowOf(s);
      const sp = s.world.spaces.find((x) => x.status === "free") ?? s.world.spaces[0];
      setWorld((w) => ({ spaces: w.spaces.map((x) => x.id === sp.id ? { ...x, status: "free", freedAt: now } : x) }));
      setPh(p, (ph) => ({ ping: { spaceId: sp.id, at: now, told: 2 }, nav: top(ph) === "notif" ? ph.nav : [...ph.nav, "notif"], dir: 1 }));
    }
  }
};
const TAP_GAP = 400;
const lastTap = /* @__PURE__ */ new Map();
function bind(obj, p) {
  const out = {};
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (typeof v === "function") {
      out[k] = (...a) => {
        let key = p + ":" + k;
        try {
          key += ":" + JSON.stringify(a);
        } catch {
        }
        const t = Date.now();
        if (t - (lastTap.get(key) ?? 0) < TAP_GAP) return void 0;
        lastTap.set(key, t);
        return v(p, ...a);
      };
    } else if (v && typeof v === "object") out[k] = bind(v, p);
  }
  return out;
}
function useActs() {
  const id = usePhoneId();
  return useMemo(() => bind(actions, id), [id]);
}
const streetName = (id) => streetById(id).short;
const clockControls = {
  speed(v) {
    setWorld((w) => ({ clock: makeClock(demoNow(w.clock), v) }));
  },
  jump(ms) {
    setWorld((w) => ({ clock: makeClock(demoNow(w.clock) + ms, w.clock.speed) }));
  },
  setLang(l) {
    useStore.setState({ lang: l });
  },
  reset() {
    useStore.setState((s) => ({ ...initial(), lang: s.lang }));
  }
};
const FULL_PERMS = { loc: "on", notif: "on", motion: "on" };
const nextMorning = at(8, 2, 1);
const GAVE12 = { venloer: 8, wahlen: 3, philipp: 1 };
const FIRST_RUN = ["ob1", "ob2", "ob3", "ob4", "ob5", "ob6", "ob7", "ob8", "ob9"];
function enter(p, id) {
  const live = (patch, nav, opts = {}) => {
    const demo = opts.demo ?? START;
    const world = makeWorld(demo, opts.variant ?? "default", useStore.getState().world.clock.speed);
    if (opts.spaces) world.spaces = opts.spaces(world.spaces, demo);
    if (opts.events) {
      world.events = opts.events;
      world.seq = opts.events.length + 1;
    }
    const base = { ...defaultPhone(), auth: "google", carChosen: true, perms: FULL_PERMS, intro: true, ...patch, nav, dir: 1 };
    useStore.setState((s) => ({ world, phones: { ...s.phones, [p]: base } }));
  };
  const freshSign = (sp, now) => sp.map((x) => x.id === "sp1" ? { ...x, status: "free", freedAt: now - 4e3 } : x);
  const t1918 = at(19, 18) + 1e4;
  const parkedPatch = (since) => {
    const sp = makeSpaces(START, "default").find((x) => x.id === "sp1");
    return { parked: { at: since, spaceId: "sp1", pos: spacePos(sp), street: sp.street, no: sp.no }, pos: spacePos(sp) };
  };
  const evening = at(18, 31);
  const releasedEvents = (n) => [{ id: 1, at: n + 25e3, kind: "take", spaceId: "sp1", by: "ambient" }];
  const ownSpace = (sp) => sp.map((x) => x.id === "sp1" ? { ...x, status: "taken", freedAt: null } : x);
  const watching = (now) => ({ watch: { since: now - 66 * MIN, street: "venloer", pings: 0 } });
  const withRoute = (now, since) => {
    const sp = makeSpaces(START, "default").find((x) => x.id === "sp1");
    return { route: { spaceId: "sp1", from: YOU0, to: spacePos(sp), startedAt: now - since, arrivedAt: null } };
  };
  switch (id) {
    case "welcome":
    case "ob1":
    case "ob2":
    case "ob3":
    case "ob4":
    case "ob5":
    case "ob6":
    case "ob7":
    case "ob8":
    case "ob9": {
      const k = FIRST_RUN.indexOf(id);
      live({ auth: "none", carChosen: false, perms: { loc: "unset", notif: "unset", motion: "unset" }, intro: false }, k < 0 ? [id] : ["welcome", ...FIRST_RUN.slice(0, k + 1)]);
      break;
    }
    case "signin":
      live({ auth: "none", carChosen: false, perms: { loc: "unset", notif: "unset", motion: "unset" } }, ["welcome", ...FIRST_RUN, "signin"]);
      break;
    case "cartype":
      live({ carChosen: false, perms: { loc: "unset", notif: "unset", motion: "unset" } }, ["welcome", ...FIRST_RUN, "signin", "cartype"]);
      break;
    case "perm":
      live({ perms: { loc: "unset", notif: "unset", motion: "unset" } }, ["welcome", ...FIRST_RUN, "signin", "cartype", "perm"]);
      break;
    case "locdenied":
      live({ perms: { loc: "denied", notif: "on", motion: "on" } }, ["perm", "locdenied"]);
      break;
    case "home":
      live({}, ["home"]);
      break;
    case "searching":
      live({}, ["home", "searching"]);
      break;
    case "list":
      live({}, ["home", "list"]);
      break;
    case "unknown":
      live({ origin: "street", target: "subbelrather" }, ["home", "search", "unknown"]);
      break;
    case "search":
      live({}, ["home", "search"]);
      break;
    case "places":
      live({}, ["home", "places"]);
      break;
    case "offline":
      live({ offline: true, offlineAt: START - 8 * MIN }, ["home", "offline"]);
      break;
    case "nothing":
      live({}, ["home", "list", "nothing"], { variant: "nothing" });
      break;
    case "armed": {
      const n = START;
      live(watching(n), ["home", "list", "nothing", "armed"], { variant: "nothing" });
      break;
    }
    case "notif":
    case "freed": {
      const n = t1918;
      live({ ...watching(n), ping: { spaceId: "sp1", at: n - 4e3, told: 2 } }, id === "notif" ? ["home", "nothing", "armed", "notif"] : ["home", "nothing", "armed", "notif", "freed"], { demo: n, variant: "nothing", spaces: freshSign });
      break;
    }
    case "ontheway":
      live(withRoute(START, 12e3), ["home", "list", "ontheway"]);
      break;
    case "notthere":
    case "rwhy": {
      const sp = makeSpaces(START, "default").find((x) => x.id === "sp1");
      live(
        { route: { spaceId: "sp1", from: YOU0, to: spacePos(sp), startedAt: START - 8e4, arrivedAt: START - 5e3 }, pos: spacePos(sp) },
        id === "notthere" ? ["home", "list", "ontheway", "notthere"] : ["home", "list", "ontheway", "notthere", "rwhy"],
        { spaces: (s) => s.map((x) => x.id === "sp1" ? { ...x, status: "gone" } : x) }
      );
      break;
    }
    case "taken":
      live({ route: null, pos: atNo("koerner", "3").pos, lost: { spaceId: "sp1", at: START - 4e4 } }, ["home", "list", "ontheway", "taken"], { spaces: (s) => s.map((x) => x.id === "sp1" ? { ...x, status: "taken" } : x) });
      break;
    case "markparked": {
      const sp = makeSpaces(START, "default").find((x) => x.id === "sp1");
      live({ route: { spaceId: "sp1", from: YOU0, to: spacePos(sp), startedAt: START - 12e4, arrivedAt: START - 68e3 }, pos: spacePos(sp) }, ["home", "list", "ontheway", "markparked"]);
      break;
    }
    case "parked":
      live(parkedPatch(START + MIN), ["home", "list", "ontheway", "markparked", "parked"], { demo: START + 2 * MIN, spaces: ownSpace });
      break;
    case "yourcar":
      live({ ...parkedPatch(evening), pos: FAR_FROM_CAR }, ["home", "parked", "yourcar"], { demo: at(21, 44), spaces: ownSpace });
      break;
    case "walk": {
      const base = parkedPatch(evening);
      const n = at(21, 39);
      live({ ...base, pos: FAR_FROM_CAR, walk: { spaceId: "sp1", from: FAR_FROM_CAR, to: base.parked.pos, startedAt: n - 2e4, arrivedAt: null } }, ["home", "parked", "yourcar", "walk"], { demo: n, spaces: ownSpace });
      break;
    }
    case "leaveunknown":
      live({ pos: atNo("wahlen", "41").pos }, ["home", "leaveunknown"], { demo: at(21, 45) });
      break;
    case "leaveprompt":
      live(parkedPatch(evening), ["home", "parked", "leaveprompt"], { demo: nextMorning, spaces: ownSpace });
      break;
    case "confirm":
      live(parkedPatch(evening), ["home", "parked", "yourcar", "confirm"], { demo: at(21, 45), spaces: ownSpace });
      break;
    case "released": {
      const n = at(21, 46);
      const w = makeWorld(n), sp1 = w.spaces.find((x) => x.id === "sp1");
      const { told, nearest } = nearbyTold(w, sp1, "A", { A: defaultPhone(), B: defaultPhone() });
      live(
        { stats: { passed: 12, helped: 8 }, gave: GAVE12, released: { spaceId: "sp1", at: n, told, nearest, street: sp1.street, no: sp1.no, taken: false } },
        ["home", "confirm", "released"],
        { demo: n, spaces: (sp, now) => sp.map((x) => x.id === "sp1" ? { ...x, status: "free", freedAt: now } : x), events: releasedEvents(n) }
      );
      break;
    }
    case "given":
      live({ stats: { passed: 12, helped: 9 }, gave: GAVE12, released: null }, ["home", "released", "given"], { demo: at(21, 47) });
      break;
    case "profile":
      live({ stats: { passed: 12, helped: 9 }, gave: GAVE12 }, ["home", "profile"], { demo: at(21, 47) });
      break;
    case "settings":
      live({ stats: { passed: 12, helped: 9 }, gave: GAVE12 }, ["home", "profile", "settings"], { demo: at(21, 47) });
      break;
  }
}
function enterHandover() {
  const now = at(19, 12);
  const world = makeWorld(now, "handover", useStore.getState().world.clock.speed);
  const sp1 = world.spaces.find((x) => x.id === "sp1");
  const a = {
    ...defaultPhone(),
    auth: "google",
    carChosen: true,
    perms: FULL_PERMS,
    intro: true,
    parked: { at: at(15, 2), spaceId: "sp1", pos: spacePos(sp1), street: sp1.street, no: sp1.no },
    pos: spacePos(sp1),
    nav: ["home", "parked", "leaveprompt", "confirm"],
    dir: 1,
    stats: { passed: 11, helped: 8 }
  };
  const b = {
    ...defaultPhone(),
    auth: "google",
    carChosen: true,
    perms: FULL_PERMS,
    intro: true,
    car: "sedan",
    watch: { since: now - 58 * MIN, street: "venloer", pings: 0 },
    pos: YOU0,
    nav: ["home", "list", "nothing", "armed"],
    dir: 1,
    stats: { passed: 4, helped: 3 }
  };
  useStore.setState({ world, phones: { A: a, B: b } });
}
const usualTime = (now) => {
  const day = Math.floor(now / DAY) * DAY;
  return day + PEAK_AT % DAY + (now > day + PEAK_AT % DAY ? DAY : 0);
};
export {
  FAR_FROM_CAR,
  KEY,
  PhoneProvider,
  actions,
  ageMin,
  clockControls,
  defaultPhone,
  enter,
  enterHandover,
  freeSpaceNow,
  leavingSpace,
  listed,
  makeWorld,
  nowOf,
  occupiedNear,
  snap,
  streetName,
  tick,
  top,
  tripInfo,
  useActs,
  useNow,
  usePh,
  usePhoneId,
  useStore,
  useWorld,
  usualTime
};
