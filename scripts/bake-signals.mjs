import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// TTC 37: bake signal positions for every subway, LRT and streetcar route.
// Output public/data/network/signals.json { "<short>": SignalDef[] } where
// SignalDef = { id, s, kind: 'block'|'bar'|'switch'|'traffic', side: 'left'|'right', basis }.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NET = path.join(ROOT, 'public', 'data', 'network');
const routesPath = path.join(NET, 'routes.json');
const infraPath = path.join(NET, 'infra.json');
const outputPath = path.join(NET, 'signals.json');

const BLOCK_SPACING_M = 400;   // ESTIMATE subway block signal spacing where OSM has none
const SUBWAY_SIGNAL_M = 8;     // railway=signal within this of the route
const TRAFFIC_SIGNAL_M = 20;   // highway=traffic_signals within this of the route
const SWITCH_M = 6;            // railway=switch within this of the route
const SWITCH_BEFORE_M = 15;    // ESTIMATE: switch indicator placed this far before the switch
const DUP_M = 10;              // drop duplicates closer than this
const RESERVED_ROW = new Set(['5', '6', '509', '510', '512']); // Line 5 surface, Line 6, 509, 510, 512
const OSM_BASIS = 'OpenStreetMap contributors, ODbL 1.0';

function readJson(p) {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (err) {
    return null;
  }
}

function routeIndex(routesData) {
  if (Array.isArray(routesData)) return routesData;
  if (routesData && Array.isArray(routesData.routes)) return routesData.routes;
  return [];
}

function routeData(entry) {
  const file = entry.file ? path.join(NET, path.basename(entry.file)) : path.join(NET, 'route-' + entry.short + '.json');
  return readJson(file);
}

function dir0(data) {
  if (!data) return null;
  if (Array.isArray(data.directions) && data.directions.length) {
    return data.directions.find((d) => Number(d.dir) === 0) || data.directions[0];
  }
  if (Array.isArray(data.shape)) return { shape: data.shape, stops: data.stops || [] };
  return null;
}

// Polyline with cumulative chainage and projection of a point onto it.
function makeLine(shape) {
  const cum = [0];
  for (let i = 1; i < shape.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(shape[i][0] - shape[i - 1][0], shape[i][1] - shape[i - 1][1]));
  }
  return {
    length: cum[cum.length - 1],
    project(x, z) {
      let best = { d: Infinity, s: 0 };
      for (let i = 1; i < shape.length; i++) {
        const ax = shape[i - 1][0], az = shape[i - 1][1];
        const dx = shape[i][0] - ax, dz = shape[i][1] - az;
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(x - (ax + t * dx), z - (az + t * dz));
        if (d < best.d) best = { d, s: cum[i - 1] + t * Math.sqrt(len2) };
      }
      return best;
    }
  };
}

// Grid of infra ways with geometry, to tell tunnel from surface.
function makeTunnelLookup(ways) {
  const CELL = 50;
  const segs = [];
  const grid = new Map();
  for (const w of ways || []) {
    if (!w || !Array.isArray(w.geometry) || w.geometry.length < 2) continue;
    const t = w.tags || {};
    const tunnel = !!(t.tunnel && t.tunnel !== 'no');
    for (let i = 1; i < w.geometry.length; i++) {
      const a = w.geometry[i - 1], b = w.geometry[i];
      if (!Array.isArray(a) || !Array.isArray(b)) continue;
      const id = segs.length;
      segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], tunnel });
      const x0 = Math.floor(Math.min(a[0], b[0]) / CELL), x1 = Math.floor(Math.max(a[0], b[0]) / CELL);
      const z0 = Math.floor(Math.min(a[1], b[1]) / CELL), z1 = Math.floor(Math.max(a[1], b[1]) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const key = cx + ',' + cz;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(id);
      }
    }
  }
  return (x, z) => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best = 15, tunnel = false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const id of grid.get((cx + i) + ',' + (cz + j)) || []) {
        const s = segs[id];
        const dx = s.bx - s.ax, dz = s.bz - s.az;
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((x - s.ax) * dx + (z - s.az) * dz) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(x - (s.ax + t * dx), z - (s.az + t * dz));
        if (d < best) { best = d; tunnel = s.tunnel; }
      }
    }
    return tunnel;
  };
}

function nodeXY(n, toLocal) {
  if (Number.isFinite(n.x) && Number.isFinite(n.z)) return [n.x, n.z];
  if (Array.isArray(n.xy)) return n.xy;
  if (Number.isFinite(n.lat) && Number.isFinite(n.lon)) return toLocal(n.lat, n.lon);
  return null;
}

function sortAndDedupe(list) {
  list.sort((a, b) => a.s - b.s || a.kind.localeCompare(b.kind));
  const out = [];
  for (const sig of list) {
    const dup = out.find((o) => o.kind === sig.kind && Math.abs(o.s - sig.s) < DUP_M);
    if (!dup) out.push(sig);
  }
  return out.map((sig) => ({ ...sig, s: Math.round(sig.s * 10) / 10 }));
}

function subwayFallback(short, line, stops) {
  const basis = short === '1'
    ? 'ESTIMATE spacing: block every 400 m plus platform ends; Line 1 runs automatic train control, block signals baked for display only'
    : 'ESTIMATE spacing';
  const out = [];
  for (let s = BLOCK_SPACING_M; s < line.length; s += BLOCK_SPACING_M) {
    out.push({ s, kind: 'block', side: 'right', basis });
  }
  for (const st of stops || []) {
    const c = Number(st.chainageM);
    if (!Number.isFinite(c)) continue;
    const half = Number.isFinite(Number(st.platformLengthM)) ? Number(st.platformLengthM) / 2 : 75; // ESTIMATE 150 m subway platform
    for (const s of [c - half, c + half]) {
      if (s >= 0 && s <= line.length) out.push({ s, kind: 'block', side: 'right', basis });
    }
  }
  return out;
}

async function main() {
  const { toLocal } = await import('./lib-geo.mjs');
  const routesData = readJson(routesPath);
  const infra = readJson(infraPath);
  const result = {};

  const entries = routeIndex(routesData).filter((e) => e && ['subway', 'lrt', 'streetcar'].includes(e.mode));
  const infraHasData = !!infra && infra.status !== 'no-data';
  const nodes = infraHasData && Array.isArray(infra.nodes) ? infra.nodes : [];
  const inTunnel = makeTunnelLookup(infraHasData ? infra.ways : []);

  for (const entry of entries) {
    const short = String(entry.short);
    const d0 = dir0(routeData(entry));
    if (!d0 || !Array.isArray(d0.shape) || d0.shape.length < 2) continue;
    const line = makeLine(d0.shape);
    const found = [];

    if (infraHasData && nodes.length) {
      for (const n of nodes) {
        const xy = nodeXY(n, toLocal);
        if (!xy) continue;
        const tags = n.tags || {};
        const pr = line.project(xy[0], xy[1]);
        if (entry.mode === 'subway') {
          if (tags.railway === 'signal' && pr.d <= SUBWAY_SIGNAL_M) {
            found.push({ s: pr.s, kind: 'block', side: 'right', basis: OSM_BASIS + ': railway=signal' });
          }
        } else {
          if (tags.highway === 'traffic_signals' && pr.d <= TRAFFIC_SIGNAL_M) {
            const bar = RESERVED_ROW.has(short);
            found.push({ s: pr.s, kind: bar ? 'bar' : 'traffic', side: 'right', basis: OSM_BASIS + ': highway=traffic_signals' + (bar ? ' on reserved right-of-way' : ' on mixed street running') });
          }
          if (short === '5' && tags.railway === 'signal' && pr.d <= SUBWAY_SIGNAL_M && inTunnel(xy[0], xy[1])) {
            found.push({ s: pr.s, kind: 'block', side: 'right', basis: OSM_BASIS + ': railway=signal in Line 5 tunnel' });
          }
        }
        if (tags.railway === 'switch' && pr.d <= SWITCH_M) {
          found.push({ s: Math.max(0, pr.s - SWITCH_BEFORE_M), kind: 'switch', side: 'right', basis: OSM_BASIS + ': railway=switch, placed 15 m before (ESTIMATE)' });
        }
      }
    }

    let list = found;
    if (entry.mode === 'subway' && !found.some((f) => f.kind === 'block')) {
      list = found.concat(subwayFallback(short, line, d0.stops));
    }
    result[short] = sortAndDedupe(list).map((sig, i) => ({
      id: short + '-' + sig.kind + '-' + i, s: sig.s, kind: sig.kind, side: sig.side, basis: sig.basis
    }));
  }

  mkdirSync(NET, { recursive: true });
  writeFileSync(outputPath, JSON.stringify(result, null, 2));
  const counts = Object.entries(result).map(([k, v]) => k + ':' + v.length).join(' ');
  console.log('bake-signals: wrote ' + path.relative(ROOT, outputPath) + ' (' + (counts || 'no routes') + ')');
  return 0;
}

main().then((code) => process.exit(code)).catch((err) => {
  console.error(err);
  process.exit(1);
});
