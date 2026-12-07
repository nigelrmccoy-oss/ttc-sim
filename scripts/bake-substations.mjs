/**
 * Bake TTC traction substations from OSM (600 V DC third rail).
 *
 * Input: scripts/raw/osm-substations.json (committed Overpass result)
 * Output: public/data/line1_substations.json
 *         { source, nominalV, sites: [{ s, name, osmId, confidence, basis }] }
 *
 * Usage: node scripts/bake-substations.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toLocal, toLatLon, tileX, tileY, tileLat, tileLon, sampleHrdem, sampleTerrarium } from './lib-geo.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const rawPath = path.join(root, 'scripts/raw/osm-substations.json');
const outPath = path.join(root, 'public/data/line1_substations.json');
const linePath = path.join(root, 'public/data/line1.json');

// Load Line 1 track for projection
const line = JSON.parse(fs.readFileSync(linePath, 'utf8'));
const track = line.track;
const cum = [0];
for (let i = 1; i < track.length; i++) {
  cum.push(cum[i - 1] + Math.hypot(track[i][0] - track[i - 1][0], track[i][1] - track[i - 1][1]));
}
const totalLength = cum[cum.length - 1];

// Project a point to chainage (nearest track point)
function projectToChainage(x, z) {
  let bestDist = Infinity;
  let bestS = 0;

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    const vx = b[0] - a[0];
    const vz = b[1] - a[1];
    const L2 = vx * vx + vz * vz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / L2));
    const qx = a[0] + vx * t;
    const qz = a[1] + vz * t;
    const dist = Math.hypot(x - qx, z - qz);

    if (dist < bestDist) {
      bestDist = dist;
      bestS = cum[i] + Math.sqrt(L2) * t;
    }
  }

  return { s: bestS, offset: bestDist };
}

// Load OSM substations
const osmData = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
const elements = osmData.elements;

// Filter for TTC/traction substations
const ttcSubstations = [];
const confidenceMap = {
  'osm': 'osm',
  'estimate': 'estimate'
};

for (const elem of elements) {
  const tags = elem.tags || {};

  // Check if it's a TTC or traction substation
  const isTTC = tags.operator && (
    tags.operator.includes('TTC') ||
    tags.operator.includes('Toronto Transit Commission')
  );
  const isTraction = tags.substation === 'traction' || tags.power === 'substation' && tags['substation:traction'];

  if (!isTTC && !isTraction) continue;

  // Get coordinates
  let lat, lon;
  if (elem.type === 'node') {
    lat = elem.lat;
    lon = elem.lon;
  } else if (elem.type === 'way' && elem.center) {
    lat = elem.center.lat;
    lon = elem.center.lon;
  } else {
    continue; // Skip relations or malformed elements
  }

  // Convert to local coordinates and project to chainage
  const [x, z] = toLocal(lat, lon);
  const { s, offset } = projectToChainage(x, z);

  // Only keep substations within 400 m of the track
  if (offset > 400) continue;

  ttcSubstations.push({
    s: Math.round(s),
    name: tags.name || `Substation ${elem.id}`,
    osmId: elem.id,
    confidence: 'osm',
    basis: `OSM ${elem.type} ${elem.id}: ${tags.operator || 'traction substation'}`
  });
}

// Sort by chainage
ttcSubstations.sort((a, b) => a.s - b.s);

// Add estimate sites for gaps > 2500 m
const sites = [...ttcSubstations];
let lastS = 0;

for (const site of ttcSubstations) {
  if (site.s - lastS > 2500) {
    // Calculate number of estimate sites needed
    const gap = site.s - lastS;
    const numEstimates = Math.max(1, Math.floor(gap / 2500));

    for (let i = 1; i <= numEstimates; i++) {
      const estS = lastS + (gap * i) / (numEstimates + 1);
      sites.push({
        s: Math.round(estS),
        name: `Estimate Substation ${Math.round(estS / 1000)}km`,
        osmId: null,
        confidence: 'estimate',
        basis: 'ESTIMATE: TTC substations not all mapped in OSM'
      });
    }
  }
  lastS = site.s;
}

// Ensure no gap exceeds 2500 m at the end
if (totalLength - lastS > 2500) {
  const gap = totalLength - lastS;
  const numEstimates = Math.max(1, Math.floor(gap / 2500));

  for (let i = 1; i <= numEstimates; i++) {
    const estS = lastS + (gap * i) / (numEstimates + 1);
    sites.push({
      s: Math.round(estS),
      name: `Estimate Substation ${Math.round(estS / 1000)}km`,
      osmId: null,
      confidence: 'estimate',
      basis: 'ESTIMATE: TTC substations not all mapped in OSM'
    });
  }
}

// Sort final sites by chainage
sites.sort((a, b) => a.s - b.s);

// Verify no gap exceeds 2500 m
let maxGap = 0;
for (let i = 1; i < sites.length; i++) {
  const gap = sites[i].s - sites[i - 1].s;
  if (gap > maxGap) maxGap = gap;
}

if (maxGap > 2500) {
  console.error(`ERROR: Gap of ${maxGap} m exceeds 2500 m limit`);
  process.exit(1);
}

// Count OSM vs estimate sites
const osmCount = sites.filter(s => s.confidence === 'osm').length;
const estimateCount = sites.filter(s => s.confidence === 'estimate').length;

const output = {
  source: 'OpenStreetMap contributors, ODbL',
  nominalV: 600,
  sites: sites.map(s => ({
    s: s.s,
    name: s.name,
    osmId: s.osmId,
    confidence: s.confidence,
    basis: s.basis
  }))
};

fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
console.log(`${osmCount} osm + ${estimateCount} estimate sites`);
