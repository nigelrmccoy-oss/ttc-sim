/** Headless ATC tests. Bundles src/game/Atc.ts with esbuild. */
import * as esbuild from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const assert = (name, cond, detail = '') => {
  if (!cond) failed++;
  console[cond ? 'log' : 'error'](`  ${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

async function load(rel) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ttc-sim-'));
  const outfile = path.join(dir, 'm.mjs');
  await esbuild.build({ entryPoints: [path.join(root, rel)], outfile, format: 'esm', platform: 'neutral', bundle: true, logLevel: 'silent' });
  const mod = await import(pathToFileURL(outfile).href);
  await rm(dir, { recursive: true, force: true });
  return mod;
}

const A = await load('src/game/Atc.ts');
console.log('TTC sim ATC tests');

{ // Basic limit under the consist
  const sections = [
    { s0: 0, s1: 1000, limitKmh: 80 },
    { s0: 1000, s1: 2000, limitKmh: 60 },
    { s0: 2000, s1: 3000, limitKmh: 70 }
  ];
  const atc = new A.Atc(sections);
  const state = atc.update(500, 40); // 500 m into first section
  assert('limit is lowest under the consist', state.limitKmh === 80);
  assert('ceiling starts at line speed', state.ceilingKmh > 79 && state.ceilingKmh < 81);
}

{ // Ceiling falls toward a lower limit
  const sections = [
    { s0: 0, s1: 2000, limitKmh: 80 },
    { s0: 2000, s1: 3000, limitKmh: 50 }
  ];
  const atc = new A.Atc(sections);
  const state1 = atc.update(1000, 60); // 1000 m into first section
  const state2 = atc.update(1900, 60); // near the limit change
  assert('ceiling falls toward lower limit', state2.ceilingKmh < state1.ceilingKmh);
}

{ // Warning before penalty
  const sections = [
    { s0: 0, s1: 3000, limitKmh: 80 }
  ];
  const atc = new A.Atc(sections);
  const state1 = atc.update(1000, 75); // 2 km/h above ceiling
  const state2 = atc.update(1000, 83); // 8 km/h above ceiling
  assert('warn before penalty', state1.warn && !state1.penalty);
  assert('penalty latches at +8 km/h', state2.warn && state2.penalty);
}

{ // Penalty latches and releases only at standstill
  const sections = [
    { s0: 0, s1: 3000, limitKmh: 80 }
  ];
  const atc = new A.Atc(sections);
  const state1 = atc.update(1000, 85); // trigger penalty
  assert('penalty latches', state1.penalty);
  const state2 = atc.update(1000, 84); // still moving, penalty stays
  assert('penalty stays while moving', state2.penalty);
  const state3 = atc.update(1000, 0); // at rest but not released
  assert('penalty stays at rest without release', state3.penalty);
  atc.releasePenalty();
  const state4 = atc.update(1000, 0); // at rest with release
  assert('penalty releases at standstill', !state4.penalty);
}

console.log(failed ? `\n${failed} FAILED` : '\nall ATC tests passed');
process.exit(failed ? 1 : 0);
