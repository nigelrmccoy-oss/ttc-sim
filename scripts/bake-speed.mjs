/**
 * Bake civil speed limits for Line 1 Yonge-University.
 *
 * Input: public/data/line1.json (track polyline, stations with chainage)
 * Output: public/data/line1_speed.json
 *   { source, rules: {…}, sections: [{ s0, s1, limitKmh, reason, basis }] }
 *
 * Rules (all ESTIMATE unless basis says otherwise):
 * - Line max 80 km/h
 * - Curve limit floor(3.6*sqrt(0.9*R)/5)*5, minimum 25. R from three points 30 m apart, padded ±50 m.
 * - 35 km/h over last 300 m before terminals, 15 km/h over last 60 m.
 *
 * Usage: node scripts/bake-speed.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const linePath = path.join(root, 'public/data/line1.json');
const outPath = path.join(root, 'public/data/line1_speed.json');

const line = JSON.parse(fs.readFileSync(linePath, 'utf8'));
const pts = line.track;
const stations = line.stations;
const length = line.lengthM;

// Helper: distance between two points
function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// Helper: find segment index for chainage s
function segAt(s) {
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid;
  }
  return lo;
}

// Helper: position at chainage s
function poseAt(s) {
  const i = segAt(s);
  const a = pts[i], b = pts[i + 1];
  const L = cum[i + 1] - cum[i] || 1e-9;
  const t = (s - cum[i]) / L;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// Compute cumulative distances
const cum = [0];
for (let i = 1; i < pts.length; i++) {
  cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]));
}

// Identify curves with radius R, padded ±50 m
function identifyCurves() {
  const curves = [];
  const MIN_RADIUS_M = 25 / (3.6 * Math.sqrt(0.9)) ** 2; // from curve limit formula

  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const ab = dist(a, b), bc = dist(b, c);
    if (ab < 25 || bc < 25) continue;

    // Find three points ~30 m apart
    let p0 = a, p1 = b, p2 = c;
    if (ab > 30 && ab < 40) {
      // Interpolate p1 between a and b
      const t = 30 / ab;
      p1 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    } else if (bc > 30 && bc < 40) {
      // Interpolate p2 between b and c
      const t = 30 / bc;
      p2 = [b[0] + (c[0] - b[0]) * t, b[1] + (c[1] - b[1]) * t];
    }

    // Calculate radius using three points formula
    const d1 = dist(p0, p1), d2 = dist(p1, p2);
    const dx1 = p1[0] - p0[0], dy1 = p1[1] - p0[1];
    const dx2 = p2[0] - p1[0], dy2 = p2[1] - p1[1];
    const cross = dx1 * dy2 - dy1 * dx2;
    if (Math.abs(cross) < 0.1) continue; // straight

    const R = (d1 * d2 * Math.sqrt(dx1 * dx1 + dy1 * dy1 + dx2 * dx2 + dy2 * dy2)) / (2 * Math.abs(cross));
    if (R < MIN_RADIUS_M) {
      // Find chainage range for this curve, padded ±50 m
      const sStart = cum[i] - 50;
      const sEnd = cum[i + 1] + 50;
      curves.push({ s0: Math.max(0, sStart), s1: Math.min(length, sEnd), R });
    }
  }

  return curves;
}

// Generate speed limit sections
function generateSections() {
  const curves = identifyCurves();
  const sections = [];

  // Add terminal approach limits
  const terminals = ['Vaughan Metropolitan Centre', 'Finch'];
  for (const t of terminals) {
    const station = stations.find(s => s.name === t);
    if (!station) continue;

    const s = station.chainageM;
    sections.push({
      s0: Math.max(0, s - 360),
      s1: Math.max(0, s - 60),
      limitKmh: 35,
      reason: 'terminal approach',
      basis: 'ESTIMATE: 35 km/h over last 300 m before terminals'
    });

    sections.push({
      s0: Math.max(0, s - 60),
      s1: s,
      limitKmh: 15,
      reason: 'terminal approach',
      basis: 'ESTIMATE: 15 km/h over last 60 m before terminals'
    });
  }

  // Add curve limits
  for (const { s0, s1, R } of curves) {
    const limit = Math.max(25, Math.floor(3.6 * Math.sqrt(0.9 * R) / 5) * 5);
    sections.push({
      s0,
      s1,
      limitKmh: limit,
      reason: 'curve',
      basis: `ESTIMATE: curve radius ${R.toFixed(0)} m, limit floor(3.6*sqrt(0.9*R)/5)*5`
    });
  }

  // Merge equal neighbours and fold short sections
  const merged = [];
  for (const sec of sections) {
    if (merged.length === 0) {
      merged.push(sec);
      continue;
    }

    const last = merged[merged.length - 1];
    if (last.limitKmh === sec.limitKmh && last.s1 >= sec.s0 - 1) {
      // Merge with previous section
      last.s1 = Math.max(last.s1, sec.s1);
    } else if (sec.s1 - sec.s0 < 100) {
      // Fold into lower neighbour
      const prev = merged[merged.length - 1];
      const next = sections.find(s => s.s0 >= sec.s1);
      if (next && next.limitKmh < sec.limitKmh) {
        next.s0 = Math.min(next.s0, sec.s0);
      } else if (prev.limitKmh < sec.limitKmh) {
        prev.s1 = Math.max(prev.s1, sec.s1);
      } else {
        merged.push(sec);
      }
    } else {
      merged.push(sec);
    }
  }

  // Ensure coverage from 0 to length
  let lastS = 0;
  for (const sec of merged) {
    if (sec.s0 > lastS) {
      merged.splice(merged.indexOf(sec), 0, {
        s0: lastS,
        s1: sec.s0,
        limitKmh: 80,
        reason: 'default',
        basis: 'ESTIMATE: line maximum speed'
      });
    }
    lastS = sec.s1;
  }

  if (lastS < length) {
    merged.push({
      s0: lastS,
      s1: length,
      limitKmh: 80,
      reason: 'default',
      basis: 'ESTIMATE: line maximum speed'
    });
  }

  return merged;
}

// Self-check
function selfCheck(sections) {
  let prevEnd = 0;
  for (const sec of sections) {
    if (sec.s0 > prevEnd) {
      console.error(`Gap in coverage: ${prevEnd} to ${sec.s0}`);
      process.exit(1);
    }
    prevEnd = sec.s1;

    if (sec.limitKmh < 15 || sec.limitKmh > 80) {
      console.error(`Invalid speed limit: ${sec.limitKmh} km/h at ${sec.s0}-${sec.s1}`);
      process.exit(1);
    }
  }

  if (prevEnd < length) {
    console.error(`Coverage ends at ${prevEnd}, line length is ${length}`);
    process.exit(1);
  }
}

const sections = generateSections();
selfCheck(sections);

const out = {
  source: {
    data: 'OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)',
    basis: 'ESTIMATE rules based on typical subway speed limits and geometry analysis'
  },
  rules: {
    lineMaxKmh: 80,
    curveFormula: 'floor(3.6*sqrt(0.9*R)/5)*5',
    curveMinKmh: 25,
    terminalApproach300mKmh: 35,
    terminalApproach60mKmh: 15
  },
  sections
};

fs.writeFileSync(outPath, JSON.stringify(out));
console.log(`Speed limits: ${sections.length} sections, coverage ${sections[0].s0.toFixed(1)} to ${sections[sections.length - 1].s1.toFixed(1)} m`);
