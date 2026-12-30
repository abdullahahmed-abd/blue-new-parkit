var _a, _b, _c, _d;
import W from "./ehrenfeld.json";
const QUARTERS = W.quarters.map((q) => q.replace("/", "-"));
const quarterName = (i) => QUARTERS[i] ?? "K\xF6ln";
const ADDR = W.addr.map(([street, no, x, y, q]) => ({ street, no, p: { x, y }, q }));
function majorityQuarter(id, fallback) {
  const n = {};
  for (const a of ADDR) if (a.street === id && a.q >= 0) n[a.q] = (n[a.q] ?? 0) + 1;
  const best = Object.entries(n).sort((x, y) => y[1] - x[1])[0];
  return best ? Number(best[0]) : fallback;
}
const NODES = Object.fromEntries(Object.entries(W.nodes).map(([k, [x, y]]) => [k, { x, y }]));
const EDGES = W.edges.map(([a, b, street, oneway, q, flat], i) => {
  const pts = [];
  for (let k = 0; k < flat.length; k += 2) pts.push({ x: flat[k], y: flat[k + 1] });
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + dist(pts[k - 1], pts[k]));
  return { i, a, b, len: cum[cum.length - 1], street, oneway, q, pts, cum };
});
const edgeQuarter = {};
for (const e of EDGES) if (e.street && e.q >= 0 && !(e.street in edgeQuarter)) edgeQuarter[e.street] = e.q;
const STREETS = W.streets.map((s) => ({
  id: s.id,
  short: s.short,
  long: s.name,
  cls: s.cls === "main" ? "main" : "minor",
  quarter: quarterName(majorityQuarter(s.id, edgeQuarter[s.id] ?? -1))
}));
const STREET_BY = new Map(STREETS.map((s) => [s.id, s]));
const streetById = (id) => STREET_BY.get(id) ?? { id, short: "Stra\xDFe", long: "Stra\xDFe", quarter: "K\xF6ln", cls: "minor" };
function dist(p, q) {
  return Math.hypot(p.x - q.x, p.y - q.y);
}
const lerp = (p, q, u) => ({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u });
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function along(e, m) {
  const d = clamp(m, 0, e.len);
  let k = 1;
  while (k < e.cum.length - 1 && e.cum[k] < d) k++;
  const A = e.pts[k - 1], B = e.pts[k], L = e.cum[k] - e.cum[k - 1] || 1e-9;
  return { p: lerp(A, B, (d - e.cum[k - 1]) / L), dir: { x: (B.x - A.x) / L, y: (B.y - A.y) / L } };
}
const ORIGIN_LAT_G = W.origin?.[0] ?? 50.95;
const ORIGIN_LON_G = W.origin?.[1] ?? 6.9175;
const M_LAT_G = 111320;
const M_LON_G = M_LAT_G * Math.cos((ORIGIN_LAT_G * Math.PI) / 180);
const netPt = (p) => {
  if (!p) return { x: 0, y: 0 };
  if (typeof p.x === "number" && typeof p.y === "number") return p;
  if (typeof p.latitude === "number" && typeof p.longitude === "number") {
    return { x: (p.longitude - ORIGIN_LON_G) * M_LON_G, y: (ORIGIN_LAT_G - p.latitude) * M_LAT_G };
  }
  const edge = EDGES[p.e];
  if (!edge) return { x: 0, y: 0 };
  return along(edge, (p.u ?? 0) * edge.len).p;
};
const quarterAt = (p) => quarterName(EDGES[p?.e]?.q ?? 1);
function slice(e, m0, m1) {
  const lo = Math.min(m0, m1), hi = Math.max(m0, m1);
  const out = [along(e, lo).p];
  for (let k = 1; k < e.pts.length - 1; k++) if (e.cum[k] > lo && e.cum[k] < hi) out.push(e.pts[k]);
  out.push(along(e, hi).p);
  return m0 <= m1 ? out : out.reverse();
}
function snap(p, street) {
  let best = { e: 0, u: 0, street: EDGES[0].street };
  let bd = Infinity;
  for (const e of EDGES) {
    if (street && e.street !== street) continue;
    for (let k = 1; k < e.pts.length; k++) {
      const A = e.pts[k - 1], B = e.pts[k];
      const dx = B.x - A.x, dy = B.y - A.y;
      const t = clamp(((p.x - A.x) * dx + (p.y - A.y) * dy) / (dx * dx + dy * dy || 1e-9), 0, 1);
      const d = dist(p, lerp(A, B, t));
      if (d < bd) {
        bd = d;
        best = { e: e.i, u: (e.cum[k - 1] + t * (e.cum[k] - e.cum[k - 1])) / (e.len || 1e-9), street: e.street };
      }
    }
  }
  return best;
}
function atNo(street, no) {
  const a = ADDR.find((x) => x.street === street && x.no === no);
  if (!a) throw new Error(`no house ${street} ${no} in the map data`);
  const pos = snap(a.p, street);
  const { p, dir } = along(EDGES[pos.e], pos.u * EDGES[pos.e].len);
  const cross = dir.x * (a.p.y - p.y) - dir.y * (a.p.x - p.x);
  return { pos, side: cross >= 0 ? 1 : -1, q: a.q };
}
function houseNear(pos) {
  const p = netPt(pos);
  let best = null, bd = 60;
  for (const a of ADDR) if (a.street === pos.street && /^\d+$/.test(a.no)) {
    const d = dist(a.p, p);
    if (d < bd) {
      bd = d;
      best = a;
    }
  }
  return best ? best.no : null;
}
function onStreet(street, no, metres = 0) {
  const { pos } = atNo(street, no);
  const e = EDGES[pos.e];
  return { e: e.i, u: clamp((pos.u * e.len + metres) / e.len, 0, 1), street };
}
const ADJ = { drive: {}, walk: {} };
for (const e of EDGES) {
  for (const mode of ["drive", "walk"]) {
    const fwd = mode === "walk" || e.oneway !== -1, back = mode === "walk" || e.oneway !== 1;
    if (fwd) ((_a = ADJ[mode])[_b = e.a] ?? (_a[_b] = [])).push({ to: e.b, e: e.i, len: e.len });
    if (back) ((_c = ADJ[mode])[_d = e.b] ?? (_c[_d] = [])).push({ to: e.a, e: e.i, len: e.len });
  }
}
const TREES = /* @__PURE__ */ new Map();
function tree(src, mode) {
  const key = mode + src;
  const hit = TREES.get(key);
  if (hit) return hit;
  const d = /* @__PURE__ */ new Map([[src, 0]]), prev = /* @__PURE__ */ new Map();
  const heap = [[0, src]];
  const push = (x) => {
    heap.push(x);
    let i = heap.length - 1;
    while (i > 0) {
      const j = i - 1 >> 1;
      if (heap[j][0] <= heap[i][0]) break;
      [heap[i], heap[j]] = [heap[j], heap[i]];
      i = j;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (; ; ) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [du, u] = pop();
    if (du > (d.get(u) ?? Infinity)) continue;
    for (const arc of ADJ[mode][u] ?? []) {
      const nd = du + arc.len;
      if (nd < (d.get(arc.to) ?? Infinity)) {
        d.set(arc.to, nd);
        prev.set(arc.to, { ...arc, from: u });
        push([nd, arc.to]);
      }
    }
  }
  const t = { d, prev };
  TREES.set(key, t);
  return t;
}
function mk(parts) {
  const pts = [], segs = [];
  let len = 0;
  for (const part of parts) {
    for (let k = 0; k < part.pts.length; k++) {
      const q = part.pts[k];
      const last = pts[pts.length - 1];
      if (last && dist(last, q) < 0.01) continue;
      if (last) {
        const l = dist(last, q);
        segs.push({ a: last, b: q, street: part.street, len: l });
        len += l;
      }
      pts.push(q);
    }
  }
  if (pts.length === 1) pts.push(pts[0]);
  return { pts, segs, len };
}
const ROUTES = /* @__PURE__ */ new Map();
function route(from, to, mode = "drive") {
  if (!from || !to || typeof from.e !== "number" || typeof to.e !== "number" || typeof from.u !== "number" || typeof to.u !== "number") {
    const a = netPt(from), b = netPt(to);
    const len = dist(a, b);
    return { pts: [a, b], segs: [{ a, b, street: to?.street ?? from?.street ?? "venloer", len }], len };
  }
  const key = `${mode}|${from.e}|${from.u.toFixed(4)}|${to.e}|${to.u.toFixed(4)}`;
  const hit = ROUTES.get(key);
  if (hit) return hit;
  const r = findRoute(from, to, mode) ?? findRoute(from, to, "walk");
  if (ROUTES.size > 4e3) ROUTES.clear();
  ROUTES.set(key, r);
  return r;
}
function findRoute(from, to, mode) {
  const eF = from && typeof from.e === "number" ? EDGES[from.e] : null;
  const eT = to && typeof to.e === "number" ? EDGES[to.e] : null;
  if (!eF || !eT) {
    const pA = netPt(from), pB = netPt(to);
    return mk([{ pts: [pA, pB], street: from?.street ?? to?.street ?? "venloer" }]);
  }
  const mF = from.u * eF.len, mT = to.u * eT.len;
  const canFwd = (e) => mode === "walk" || e.oneway !== -1;
  const canBack = (e) => mode === "walk" || e.oneway !== 1;
  if (from.e === to.e && (mT >= mF ? canFwd(eF) : canBack(eF))) return mk([{ pts: slice(eF, mF, mT), street: eF.street }]);
  const exits = [];
  if (canBack(eF)) exits.push([eF.a, mF]);
  if (canFwd(eF)) exits.push([eF.b, eF.len - mF]);
  const entries = [];
  if (canFwd(eT)) entries.push([eT.a, mT]);
  if (canBack(eT)) entries.push([eT.b, eT.len - mT]);
  let best = null;
  for (const [s, ds] of exits) {
    const tr2 = tree(s, mode);
    for (const [t, dt] of entries) {
      const mid = tr2.d.get(t);
      if (mid === void 0) continue;
      const total = ds + mid + dt;
      if (!best || total < best.total) best = { s, t, total };
    }
  }
  if (!best) return null;
  const tr = tree(best.s, mode);
  const arcs = [];
  for (let c = best.t; c !== best.s; ) {
    const a = tr.prev.get(c);
    arcs.unshift(a);
    c = a.from;
  }
  const parts = [{ pts: slice(eF, mF, best.s === eF.a ? 0 : eF.len), street: eF.street }];
  for (const arc of arcs) {
    const e = EDGES[arc.e];
    parts.push({ pts: arc.from === e.a ? e.pts : [...e.pts].reverse(), street: e.street });
  }
  parts.push({ pts: slice(eT, best.t === eT.a ? 0 : eT.len, mT), street: eT.street });
  return mk(parts);
}
function pointAlong(r, d) {
  let acc = 0;
  for (let i = 0; i < r.segs.length; i++) {
    const s = r.segs[i];
    if (d <= acc + s.len || i === r.segs.length - 1) {
      const u = clamp((d - acc) / s.len, 0, 1);
      return { pt: lerp(s.a, s.b, u), dir: { x: (s.b.x - s.a.x) / s.len, y: (s.b.y - s.a.y) / s.len }, seg: i, rest: r.len - Math.min(d, r.len) };
    }
    acc += s.len;
  }
  return { pt: r.pts[0], dir: { x: 1, y: 0 }, seg: 0, rest: r.len };
}
function nextManeuver(r, d) {
  let acc = 0;
  for (let i = 0; i < r.segs.length; i++) {
    const s = r.segs[i];
    acc += s.len;
    if (acc <= d + 0.5) continue;
    const n = r.segs[i + 1];
    if (!n) return { kind: "arrive", dist: Math.max(0, r.len - d), into: s.street };
    const cross = (s.b.x - s.a.x) * (n.b.y - n.a.y) - (s.b.y - s.a.y) * (n.b.x - n.a.x);
    const dot = (s.b.x - s.a.x) * (n.b.x - n.a.x) + (s.b.y - s.a.y) * (n.b.y - n.a.y);
    const ang = Math.atan2(cross, dot) * 180 / Math.PI;
    if (n.street === s.street && Math.abs(ang) < 50) continue;
    if (Math.abs(ang) < 25 && (n.street === s.street || !n.street)) continue;
    return { kind: Math.abs(ang) < 25 ? "straight" : ang > 0 ? "right" : "left", dist: acc - d, into: n.street || s.street };
  }
  return { kind: "arrive", dist: 0, into: r.segs[r.segs.length - 1]?.street ?? "venloer" };
}
function kerbAt(pos, len, side) {
  const e = pos && typeof pos.e === "number" ? EDGES[pos.e] : null;
  if (!e) {
    const p = netPt(pos);
    return { a: p, b: p, mid: p, n: { x: 0, y: side || 1 }, dir: { x: 1, y: 0 } };
  }
  const c = clamp(pos.u * e.len, Math.min(len / 2, e.len / 2), Math.max(e.len - len / 2, e.len / 2));
  const p0 = along(e, c - len / 2).p, p1 = along(e, c + len / 2).p;
  const L = dist(p0, p1) || 1e-9;
  const dir = { x: (p1.x - p0.x) / L, y: (p1.y - p0.y) / L };
  return { a: p0, b: p1, mid: lerp(p0, p1, 0.5), n: { x: -dir.y * side, y: dir.x * side }, dir };
}
const BOUNDS = { x0: W.bounds[0], y0: W.bounds[1], x1: W.bounds[2], y1: W.bounds[3] };
const DRAW = W.draw;
const LABELS = W.labels;
const MAP_CREDIT = W.credit;
const metersToPx = (m, scale) => m * scale;
const round10 = (m) => Math.round(m / 10) * 10;
const roundTo5 = (m) => Math.round(m / 5) * 5;
export {
  ADDR,
  BOUNDS,
  DRAW,
  EDGES,
  LABELS,
  MAP_CREDIT,
  NODES,
  STREETS,
  atNo,
  clamp,
  dist,
  houseNear,
  kerbAt,
  lerp,
  metersToPx,
  netPt,
  nextManeuver,
  onStreet,
  pointAlong,
  quarterAt,
  quarterName,
  round10,
  roundTo5,
  route,
  snap,
  streetById
};
