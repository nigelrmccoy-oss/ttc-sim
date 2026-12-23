import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

// TTC 33: tunnel / open / bridge sections per subway and LRT route.
// Elevation is not baked here ('ground' only).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NET = path.join(ROOT, 'public/data/network');
const infraPath = path.join(NET, 'infra.json');
const routesPath = path.join(NET, 'routes.json');
const outputPath = path.join(NET, 'profiles.json');

const STEP_M = 10;          // sample spacing
const MAX_WAY_DIST_M = 15;  // nearest rail way must be within this
const SMOOTH_GAP_M = 40;    // runs shorter than this are merged into their neighbours
const RAIL = new Set(['subway', 'light_rail', 'tram', 'rail']);

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (err) {
    return null;
  }
}

function estimateProfiles() {
  const profiles = {};
  for (const short of ['2', '4', '5', '6']) {
    profiles[short] = {
      stepM: STEP_M,
      sections: [{ s0: 0, s1: null, kind: 'open' }],
      basis: 'ESTIMATE no OSM data'
    };
  }
  return profiles;
}

// routes.json is the TTC 30 index { routes: [{ short, mode, file }] }; accept a bare array too.
function routeIndex(routesData) {
  if (Array.isArray(routesData)) return routesData;
  if (routesData && Array.isArray(routesData.routes)) return routesData.routes;
  return [];
}

// Direction 0 shape [[x, z], ...] in local metres from route-<short>.json.
function routeShape(entry) {
  const file = entry.file ? path.join(NET, path.basename(entry.file)) : path.join(NET, 'route-' + entry.short + '.json');
  const data = readJson(file);
  if (!data) return null;
  if (Array.isArray(data.directions) && data.directions.length) {
    const d0 = data.directions.find((d) => Number(d.dir) === 0) || data.directions[0];
    if (Array.isArray(d0.shape) && d0.shape.length > 1) return d0.shape;
  }
  if (Array.isArray(data.shape) && data.shape.length > 1) return data.shape;
  if (Array.isArray(data.track) && data.track.length > 1) return data.track;
  return null;
}

function wayKind(tags) {
  const t = tags || {};
  if (t.bridge && t.bridge !== 'no') return 'bridge';
  if (t.tunnel && t.tunnel !== 'no') return 'tunnel';
  return 'open';
}

// Spatial hash of rail-way segments (cell 50 m) for nearest-segment queries.
function buildWayIndex(ways) {
  const CELL = 50;
  const segs = [];
  const grid = new Map();
  for (const w of ways) {
    if (!w || !Array.isArray(w.geometry) || w.geometry.length < 2) continue;
    const tags = w.tags || {};
    if (tags.railway && !RAIL.has(tags.railway)) continue;
    const kind = wayKind(tags);
    for (let i = 1; i < w.geometry.length; i++) {
      const a = w.geometry[i - 1], b = w.geometry[i];
      if (!Array.isArray(a) || !Array.isArray(b)) continue;
      const seg = { ax: a[0], az: a[1], bx: b[0], bz: b[1], kind };
      const id = segs.length;
      segs.push(seg);
      const x0 = Math.floor(Math.min(seg.ax, seg.bx) / CELL), x1 = Math.floor(Math.max(seg.ax, seg.bx) / CELL);
      const z0 = Math.floor(Math.min(seg.az, seg.bz) / CELL), z1 = Math.floor(Math.max(seg.az, seg.bz) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const key = cx + ',' + cz;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(id);
      }
    }
  }
  const distToSeg = (x, z, s) => {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz;
    let t = len2 > 0 ? ((x - s.ax) * dx + (z - s.az) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - (s.ax + t * dx), z - (s.az + t * dz));
  };
  return {
    size: segs.length,
    nearestKind(x, z) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      let best = Infinity, kind = null;
      const seen = new Set();
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const id of grid.get((cx + i) + ',' + (cz + j)) || []) {
          if (seen.has(id)) continue;
          seen.add(id);
          const d = distToSeg(x, z, segs[id]);
          if (d < best) { best = d; kind = segs[id].kind; }
        }
      }
      return best <= MAX_WAY_DIST_M ? kind : null;
    }
  };
}

// Points along the polyline every STEP_M, each with its chainage.
function sampleShape(shape) {
  const cum = [0];
  for (let i = 1; i < shape.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(shape[i][0] - shape[i - 1][0], shape[i][1] - shape[i - 1][1]));
  }
  const L = cum[cum.length - 1];
  const out = [];
  let seg = 1;
  for (let s = 0; s <= L + 1e-6; s += STEP_M) {
    const ss = Math.min(s, L);
    while (seg < shape.length - 1 && cum[seg] < ss) seg++;
    const a = shape[seg - 1], b = shape[seg];
    const len = cum[seg] - cum[seg - 1];
    const t = len > 0 ? (ss - cum[seg - 1]) / len : 0;
    out.push({ s: ss, x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t });
  }
  return { samples: out, length: L };
}

// Classify samples, smooth runs shorter than SMOOTH_GAP_M, merge equal neighbours.
function classify(shape, index) {
  const { samples, length } = sampleShape(shape);
  const kinds = samples.map((p) => index.nearestKind(p.x, p.z));
  // Fill unmatched samples from the nearest matched neighbour.
  if (kinds.every((k) => k == null)) return null;
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] != null) continue;
    let l = i - 1, r = i + 1;
    while (l >= 0 && kinds[l] == null) l--;
    while (r < kinds.length && kinds[r] == null) r++;
    kinds[i] = l >= 0 && (r >= kinds.length || i - l <= r - i) ? kinds[l] : kinds[r];
  }
  // Runs of equal kind.
  let runs = [];
  for (let i = 0; i < kinds.length; i++) {
    const last = runs[runs.length - 1];
    if (last && last.kind === kinds[i]) last.n++;
    else runs.push({ kind: kinds[i], n: 1 });
  }
  // Smooth short runs: absorb into the longer neighbour (previous on ties).
  let changed = true;
  while (changed && runs.length > 1) {
    changed = false;
    for (let i = 0; i < runs.length; i++) {
      if (runs[i].n * STEP_M >= SMOOTH_GAP_M) continue;
      const prev = runs[i - 1], next = runs[i + 1];
      const take = prev && (!next || prev.n >= next.n) ? prev : next;
      if (!take) continue;
      take.n += runs[i].n;
      runs.splice(i, 1);
      // Re-merge neighbours that now share a kind.
      const merged = [];
      for (const r of runs) {
        const last = merged[merged.length - 1];
        if (last && last.kind === r.kind) last.n += r.n; else merged.push(r);
      }
      runs = merged;
      changed = true;
      break;
    }
  }
  const sections = [];
  let s0 = 0, count = 0;
  for (let i = 0; i < runs.length; i++) {
    count += runs[i].n;
    const s1 = i === runs.length - 1 ? length : Math.min(length, count * STEP_M - STEP_M / 2);
    sections.push({ s0: Math.round(s0 * 10) / 10, s1: Math.round(s1 * 10) / 10, kind: runs[i].kind });
    s0 = s1;
  }
  return sections;
}

async function main() {
  const infraData = readJson(infraPath);
  const routesData = readJson(routesPath);

  let profiles = null;
  if (infraData && infraData.status !== 'no-data' && routesData) {
    const index = buildWayIndex(Array.isArray(infraData.ways) ? infraData.ways : []);
    if (index.size > 0) {
      const out = {};
      for (const entry of routeIndex(routesData)) {
        if (!entry || (entry.mode !== 'subway' && entry.mode !== 'lrt')) continue;
        const shape = routeShape(entry);
        if (!shape) continue;
        const sections = classify(shape, index);
        if (!sections) continue;
        out[String(entry.short)] = {
          stepM: STEP_M,
          sections,
          basis: 'OpenStreetMap contributors, ODbL 1.0: nearest rail way within 15 m, sampled every 10 m; gaps under 40 m smoothed'
        };
      }
      if (Object.keys(out).length) profiles = out;
    }
    if (!profiles) console.log('bake-route-profile: infra has data but no rail geometry or route shapes; writing ESTIMATE fallback');
  }

  if (!profiles) profiles = estimateProfiles();
  await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.promises.writeFile(outputPath, JSON.stringify(profiles, null, 2));
  for (const [short, p] of Object.entries(profiles)) {
    const kinds = {};
    for (const s of p.sections) kinds[s.kind] = (kinds[s.kind] || 0) + 1;
    console.log('route ' + short + ': ' + p.sections.length + ' sections ' + JSON.stringify(kinds));
  }
  return 0;
}

main().then(code => process.exit(code)).catch(err => {
  console.error(err);
  process.exit(1);
});
