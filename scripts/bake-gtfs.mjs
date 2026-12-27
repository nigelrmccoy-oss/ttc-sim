// TTC 30: bake every TTC route from the local GTFS feed.
// Source: City of Toronto Open Data, "TTC Routes and Schedules", Open Government Licence - Toronto.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { toLocal } from './lib-geo.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GTFS = process.env.TTC_GTFS_DIR || '/mnt/240G/ai/data/ttc-gtfs';
const OUT = path.join(ROOT, 'public/data/network');
const ATTRIBUTION = 'City of Toronto Open Data, "TTC Routes and Schedules" (Open Government Licence - Toronto)';

if (!fs.existsSync(path.join(GTFS, 'routes.txt'))) {
  const have = fs.existsSync(path.join(OUT, 'routes.json'));
  console.log('bake-gtfs: GTFS folder missing; ' + (have ? 'keeping existing routes.json' : 'no routes.json'));
  process.exit(have ? 0 : 1);
}

function parseCsvLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur.replace(/\r$/, ''));
  return out;
}
function readCsv(file) {
  const lines = fs.readFileSync(path.join(GTFS, file), 'utf8').replace(/^\uFEFF/, '').split('\n').filter((l) => l.trim());
  const head = parseCsvLine(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((l) => { const v = parseCsvLine(l); const o = {}; head.forEach((h, i) => { o[h] = v[i] ?? ''; }); return o; });
}
async function streamCsv(file, onRow) {
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(GTFS, file)), crlfDelay: Infinity });
  let head = null;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const v = parseCsvLine(line);
    if (!head) { head = v.map((h) => h.trim().replace(/^\uFEFF/, '')); continue; }
    const o = {}; head.forEach((h, i) => { o[h] = v[i] ?? ''; });
    onRow(o);
  }
}

const routes = readCsv('routes.txt');
const trips = readCsv('trips.txt');
const shapes = readCsv('shapes.txt');
const stops = readCsv('stops.txt');
const calendar = readCsv('calendar.txt');

function modeOf(r) {
  const t = Number(r.route_type), s = r.route_short_name;
  if (t === 1) return 'subway';
  if (t === 0) return s === '5' || s === '6' ? 'lrt' : 'streetcar';
  if (t === 3) return 'bus';
  return null;
}
const routeById = new Map();
for (const r of routes) { const m = modeOf(r); if (m) routeById.set(r.route_id, { ...r, mode: m }); }

const weekday = new Set(calendar.filter((c) => c.monday === '1' || c.tuesday === '1' || c.wednesday === '1' || c.thursday === '1' || c.friday === '1').map((c) => c.service_id));

const tripInfo = new Map();
const shapeCount = new Map();
for (const t of trips) {
  if (!routeById.has(t.route_id)) continue;
  const dir = Number(t.direction_id || 0) || 0;
  tripInfo.set(t.trip_id, { route: t.route_id, dir, shape: t.shape_id, service: t.service_id, headsign: t.trip_headsign });
  const k = t.route_id + '|' + dir;
  if (!shapeCount.has(k)) shapeCount.set(k, new Map());
  const m = shapeCount.get(k);
  m.set(t.shape_id, (m.get(t.shape_id) ?? 0) + 1);
}
const mainShape = new Map();
for (const [k, m] of shapeCount) mainShape.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);

const repTrip = new Map();
for (const [id, t] of tripInfo) {
  const k = t.route + '|' + t.dir;
  if (mainShape.get(k) !== t.shape) continue;
  const cur = repTrip.get(k);
  if (!cur || (!weekday.has(tripInfo.get(cur).service) && weekday.has(t.service))) repTrip.set(k, id);
}
const repIds = new Map([...repTrip.entries()].map(([k, id]) => [id, k]));

const shapePts = new Map();
const needed = new Set(mainShape.values());
for (const p of shapes) {
  if (!needed.has(p.shape_id)) continue;
  if (!shapePts.has(p.shape_id)) shapePts.set(p.shape_id, []);
  shapePts.get(p.shape_id).push([Number(p.shape_pt_sequence), Number(p.shape_pt_lat), Number(p.shape_pt_lon)]);
}
for (const arr of shapePts.values()) arr.sort((a, b) => a[0] - b[0]);

const stopById = new Map(stops.map((s) => [s.stop_id, s]));
const tripStops = new Map();
const firstStopDeps = new Map();
await streamCsv('stop_times.txt', (st) => {
  const t = tripInfo.get(st.trip_id);
  if (!t) return;
  const seq = Number(st.stop_sequence);
  if (repIds.has(st.trip_id)) {
    if (!tripStops.has(st.trip_id)) tripStops.set(st.trip_id, []);
    tripStops.get(st.trip_id).push({ seq, stop: st.stop_id });
  }
  if (seq === 1 && weekday.has(t.service)) {
    const hm = st.departure_time || st.arrival_time;
    if (hm >= '07:00:00' && hm < '09:00:00') {
      const k = t.route + '|' + t.dir;
      firstStopDeps.set(k, (firstStopDeps.get(k) ?? 0) + 1);
    }
  }
});
const weekdayServices = new Map();
for (const t of tripInfo.values()) {
  if (!weekday.has(t.service)) continue;
  const k = t.route + '|' + t.dir;
  if (!weekdayServices.has(k)) weekdayServices.set(k, new Set());
  weekdayServices.get(k).add(t.service);
}

function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [ax, az] = pts[a], [bx, bz] = pts[b];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    for (let i = a + 1; i < b; i++) {
      const [px, pz] = pts[i];
      let d;
      if (L2 === 0) d = Math.hypot(px - ax, pz - az);
      else { const u = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)); d = Math.hypot(px - (ax + u * dx), pz - (az + u * dz)); }
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const r1 = (v) => Math.round(v * 10) / 10;

function chainageOf(shape, x, z) {
  let best = Infinity, bestS = 0, acc = 0;
  for (let i = 0; i < shape.length - 1; i++) {
    const [ax, az] = shape[i], [bx, bz] = shape[i + 1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
    const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const d = Math.hypot(x - (ax + u * dx), z - (az + u * dz));
    if (d < best) { best = d; bestS = acc + u * L; }
    acc += L;
  }
  return bestS;
}

fs.mkdirSync(OUT, { recursive: true });
const index = [];
const counts = {};
const byShort = new Map();
for (const r of routeById.values()) if (!byShort.has(r.route_short_name)) byShort.set(r.route_short_name, r);

for (const [short, r] of byShort) {
  const dirs = [];
  for (const dir of [0, 1]) {
    const k = r.route_id + '|' + dir;
    const sid = mainShape.get(k);
    if (!sid || !shapePts.has(sid)) continue;
    let shape = shapePts.get(sid).map(([, lat, lon]) => toLocal(lat, lon));
    shape = simplify(shape, 2).map(([x, z]) => [r1(x), r1(z)]);
    if (shape.length < 2) continue;
    let lengthM = 0;
    for (let i = 1; i < shape.length; i++) lengthM += Math.hypot(shape[i][0] - shape[i - 1][0], shape[i][1] - shape[i - 1][1]);
    const tid = repTrip.get(k);
    const stList = (tripStops.get(tid) ?? []).sort((a, b) => a.seq - b.seq);
    let prevS = -1;
    const stopOut = [];
    for (const s of stList) {
      const st = stopById.get(s.stop);
      if (!st) continue;
      const lat = Number(st.stop_lat), lon = Number(st.stop_lon);
      const [x, z] = toLocal(lat, lon);
      let cs = chainageOf(shape, x, z);
      if (cs < prevS) cs = prevS;
      prevS = cs;
      stopOut.push({ name: st.stop_name, lat, lon, chainageM: r1(cs) });
    }
    const nSvc = weekdayServices.get(k)?.size ?? 0;
    const deps = firstStopDeps.get(k) ?? 0;
    const headwayMin = deps > 0 && nSvc > 0 ? Math.round((120 * nSvc / deps) * 10) / 10 : null;
    dirs.push({ dir, headsign: tid ? tripInfo.get(tid).headsign : '', lengthM: r1(lengthM), shape, stops: stopOut, headwayMin });
  }
  if (!dirs.length) continue;
  const file = 'route-' + short + '.json';
  const night = /^3\d\d$/.test(short);
  fs.writeFileSync(path.join(OUT, file), JSON.stringify({
    id: r.route_id, short, long: r.route_long_name, mode: r.mode, night,
    colour: r.route_color ? '#' + r.route_color : null,
    directions: dirs, headwayMin: dirs[0].headwayMin, attribution: ATTRIBUTION,
  }));
  index.push({ short, long: r.route_long_name, mode: r.mode, night, colour: r.route_color ? '#' + r.route_color : null, file });
  counts[r.mode] = (counts[r.mode] ?? 0) + 1;
}
const order = { subway: 0, lrt: 1, streetcar: 2, bus: 3 };
index.sort((a, b) => order[a.mode] - order[b.mode] || Number(a.short) - Number(b.short) || a.short.localeCompare(b.short));
fs.writeFileSync(path.join(OUT, 'routes.json'), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), attribution: ATTRIBUTION, routes: index }));
console.log('bake-gtfs: ' + Object.entries(counts).map(([m, n]) => m + ' ' + n).join(', '));
