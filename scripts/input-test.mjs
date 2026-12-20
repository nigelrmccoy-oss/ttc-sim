import * as esbuild from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function load(rel) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ttc-sim-'));
  const outfile = path.join(dir, 'm.mjs');
  await esbuild.build({ entryPoints: [path.join(root, rel)], outfile, format: 'esm', platform: 'neutral', bundle: true, logLevel: 'silent' });
  const mod = await import(pathToFileURL(outfile).href);
  await rm(dir, { recursive: true, force: true });
  return mod;
}

const { mapPad, LEVER_RATE_PER_S } = await load('src/game/Input.ts');

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function testTriggerDeadZone() {
  // Test trigger dead zone (0.06 inner, 0.97 outer)
  // Below inner dead zone
  let buttons = [0, 0, 0, 0, 0, 0, 0.04, 0.04]; // LT=6, RT=7 both below dead zone
  let axes = [0, 0];
  let prev = [0, 0, 0, 0, 0, 0, 0, 0];

  let result = mapPad(buttons, axes, prev);
  assert(result.lever === undefined, 'Triggers below inner dead zone should not override lever');

  // At outer dead zone (should return ±1)
  buttons = [0, 0, 0, 0, 0, 0, 0.97, 0]; // LT=6 at outer dead zone
  result = mapPad(buttons, axes, prev);
  assert(result.lever === -1, 'LT at outer dead zone should return -1');

  buttons = [0, 0, 0, 0, 0, 0, 0, 0.97]; // RT=7 at outer dead zone
  result = mapPad(buttons, axes, prev);
  assert(result.lever === 1, 'RT at outer dead zone should return 1');
}

function testStickDeadZone() {
  // Test stick dead zone (0.18 inner, power 1.6 curve)
  const buttons = [0, 0, 0, 0, 0, 0, 0, 0];
  let axes = [0, 0];
  const prev = [0, 0, 0, 0, 0, 0, 0, 0];

  // Within dead zone
  axes = [0, 0.1]; // Stick Y axis within dead zone
  let result = mapPad(buttons, axes, prev);
  assert(result.notch === 0, 'Stick within inner dead zone should not notch');

  // Test monotonic response curve
  const testValues = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
  let lastNotch = -Infinity;
  for (const val of testValues) {
    axes = [0, val];
    result = mapPad(buttons, axes, prev);
    assert(result.notch > lastNotch, `Stick response should be monotonic at ${val}`);
    assert(result.notch >= 0 && result.notch <= 1, `Stick notch should be in [0, 1] at ${val}`);
    lastNotch = result.notch;
  }

  // Test negative values
  lastNotch = Infinity;
  for (const val of testValues) {
    axes = [0, -val];
    result = mapPad(buttons, axes, prev);
    assert(result.notch < lastNotch, `Stick response should be monotonic at ${-val}`);
    assert(result.notch >= -1 && result.notch <= 0, `Stick notch should be in [-1, 0] at ${-val}`);
    lastNotch = result.notch;
  }
}

function testEmergencyToggle() {
  // Test B button toggles emergency once per press
  let buttons = [0, 0.5, 0, 0, 0, 0, 0, 0]; // B=1 pressed
  let axes = [0, 0];
  let prev = [0, 0, 0, 0, 0, 0, 0, 0];

  let result = mapPad(buttons, axes, prev);
  assert(result.emergencyToggle === true, 'First press should toggle emergency');

  // Same frame, should not toggle again
  result = mapPad(buttons, axes, buttons);
  assert(result.emergencyToggle === false, 'Same frame should not toggle again');

  // Release and press again
  buttons = [0, 0.5, 0, 0, 0, 0, 0, 0];
  prev = [0, 0, 0, 0, 0, 0, 0, 0];
  result = mapPad(buttons, axes, prev);
  assert(result.emergencyToggle === true, 'Second press should toggle again');
}

function testDPadNotchClamp() {
  // Test D-pad notch clamping to [-1, 1]
  let buttons = [0, 0, 0, 0, 0, 0, 0, 0];
  let axes = [0, 0];
  let prev = [0, 0, 0, 0, 0, 0, 0, 0];

  // Start at 0.9
  let result = mapPad(buttons, axes, prev);
  assert(result.notch === 0, 'Initial notch should be 0');

  // Add 0.1 five times (should clamp at 1)
  for (let i = 0; i < 5; i++) {
    buttons = [0, 0, 0, 0, 0, 0, 0, 0];
    buttons[12] = 1; // D-pad up
    result = mapPad(buttons, axes, prev);
    assert(result.notch >= -1 && result.notch <= 1, 'Notch should be clamped to [-1, 1]');
  }

  // Subtract 0.1 five times (should clamp at -1)
  for (let i = 0; i < 5; i++) {
    buttons = [0, 0, 0, 0, 0, 0, 0, 0];
    buttons[13] = 1; // D-pad down
    result = mapPad(buttons, axes, prev);
    assert(result.notch >= -1 && result.notch <= 1, 'Notch should be clamped to [-1, 1]');
  }
}

function runTests() {
  try {
    testTriggerDeadZone();
    console.log('✓ Trigger dead zone test passed');
    testStickDeadZone();
    console.log('✓ Stick dead zone test passed');
    testEmergencyToggle();
    console.log('✓ Emergency toggle test passed');
    testDPadNotchClamp();
    console.log('✓ D-pad notch clamp test passed');
    console.log('\nAll input tests passed!');
  } catch (error) {
    console.error('Test failed:', error.message);
    process.exit(1);
  }
}

runTests();
