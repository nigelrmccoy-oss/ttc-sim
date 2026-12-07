import { samplePower, UN_V, UMIN_V, UMAX_V } from '../src/game/TractionPower.ts';

const sites = [
  { s: 0, name: 'Vaughan' },
  { s: 10000, name: 'Substation A' },
  { s: 20000, name: 'Substation B' }
];

// Test 1: voltage sags with distance from a substation
{
  const p = samplePower({ s: 5000, tractionW: 1000, sites });
  if (p.volts >= UN_V) throw new Error(`Test 1 failed: expected voltage sag near substation, got ${p.volts}V`);
  console.log('✓ Test 1: voltage sags with distance from a substation');
}

// Test 2: no divide-by-zero on top of a site
{
  const p = samplePower({ s: 0, tractionW: 1000, sites });
  if (!Number.isFinite(p.volts)) throw new Error('Test 2 failed: divide-by-zero on substation');
  console.log('✓ Test 2: no divide-by-zero on top of a site');
}

// Test 3: regen limited at UMAX
{
  const p = samplePower({ s: 5000, tractionW: -1000, sites });
  if (p.volts > UMAX_V) throw new Error(`Test 3 failed: regen voltage exceeded UMAX (${p.volts}V > ${UMAX_V}V)`);
  console.log('✓ Test 3: regen limited at UMAX');
}

// Test 4: aux load draws power at standstill
{
  const p = samplePower({ s: 5000, tractionW: 0, sites });
  if (Math.abs(p.lineKw) < 0.1) throw new Error(`Test 4 failed: aux load not drawing power (${p.lineKw}kW)`);
  console.log('✓ Test 4: aux load draws power at standstill');
}

console.log('All power tests passed!');
