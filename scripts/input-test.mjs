import { mapPad, LEVER_RATE_PER_S } from './src/game/Input.ts';

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function testTriggerDeadZone() {
  // Test trigger dead zone (0.05)
  const buttons = [0, 0, 0, 0, 0, 0, 0.04, 0.04]; // LT=6, RT=7 both below dead zone
  const axes = [0, 0];
  const prev = [0, 0, 0, 0, 0, 0, 0, 0];

  const result = mapPad(buttons, axes, prev);
  assert(result.lever === undefined, 'Triggers below dead zone should not override lever');
}

function testStickDeadZone() {
  // Test stick dead zone (0.2)
  const buttons = [0, 0, 0, 0, 0, 0, 0, 0];
  const axes = [0, 0.1]; // Stick Y axis within dead zone
  const prev = [0, 0, 0, 0, 0, 0, 0, 0];

  const result = mapPad(buttons, axes, prev);
  assert(result.notch === 0, 'Stick within dead zone should not notch');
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
