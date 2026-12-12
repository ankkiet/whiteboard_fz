import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCalibrationFromSamples,
  computePollingRateHz,
  getTabletTelemetry,
  isHighFrequencyInput,
  isStylusEraserAction,
  mapStylusPressure,
  normalizeTabletSettings,
  recordTabletPointerSample,
  resetTabletTelemetry,
  shouldAcceptPenLiftPoint,
} from './tabletInput';

test('isStylusEraserAction detects pen eraser button and bitmask while ignoring normal nib and mouse', () => {
  assert.equal(isStylusEraserAction({ pointerType: 'pen', button: 5, buttons: 0 }), true);
  assert.equal(isStylusEraserAction({ pointerType: 'pen', button: 0, buttons: 32 }), true);
  assert.equal(isStylusEraserAction({ pointerType: 'pen', button: 0, buttons: 1 }), false);
  assert.equal(isStylusEraserAction({ pointerType: 'mouse', button: 5, buttons: 32 }), false);
  assert.equal(isStylusEraserAction({ pointerType: 'touch', button: 5, buttons: 32 }), false);
});

test('mapStylusPressure respects sensitivity curves, flat mode, and user calibration', () => {
  const light = 0.08;
  const normalVal = mapStylusPressure(light, 'normal');
  const expectedLegacy = 0.22 + 0.78 * Math.pow(light, 0.72);
  assert.ok(Math.abs(normalVal - expectedLegacy) < 1e-9);

  const softVal = mapStylusPressure(light, 'soft');
  const firmVal = mapStylusPressure(light, 'firm');
  assert.ok(softVal > normalVal, 'soft curve should boost light touch');
  assert.ok(firmVal < normalVal, 'firm curve should keep light touch thinner');

  assert.equal(mapStylusPressure(0.1, 'flat'), 0.55);
  assert.equal(mapStylusPressure(0.95, 'flat'), 0.55);

  // Calibration remaps [0.2 .. 0.8] -> [0 .. 1] before applying curve
  const cal = { min: 0.2, max: 0.8 };
  assert.ok(Math.abs(mapStylusPressure(0.2, 'normal', cal) - 0.22) < 1e-9);
  assert.ok(Math.abs(mapStylusPressure(0.8, 'normal', cal) - 1.0) < 1e-9);
});

test('shouldAcceptPenLiftPoint rejects lift-off hooks and low-pressure jumps', () => {
  const lastPoint: [number, number, number] = [100, 100, 0.5];

  // Reverse hook while lifting pen (moving backward against stroke direction (+1, 0))
  assert.equal(
    shouldAcceptPenLiftPoint({
      lastPoint,
      endWorld: { x: 90, y: 100 },
      zoom: 1,
      pointerType: 'pen',
      rawPressure: 0.15,
      prevDir: { x: 1, y: 0 },
    }),
    false
  );

  // Low-pressure long lift-off jump
  assert.equal(
    shouldAcceptPenLiftPoint({
      lastPoint,
      endWorld: { x: 130, y: 100 },
      zoom: 1,
      pointerType: 'pen',
      rawPressure: 0.01,
      prevDir: { x: 1, y: 0 },
    }),
    false
  );

  // Valid forward pen endpoint
  assert.equal(
    shouldAcceptPenLiftPoint({
      lastPoint,
      endWorld: { x: 108, y: 101 },
      zoom: 1,
      pointerType: 'pen',
      rawPressure: 0.35,
      prevDir: { x: 1, y: 0 },
    }),
    true
  );

  // Mouse endpoint is not blocked by reverse-hook pen filter
  assert.equal(
    shouldAcceptPenLiftPoint({
      lastPoint,
      endWorld: { x: 90, y: 100 },
      zoom: 1,
      pointerType: 'mouse',
      rawPressure: 0.5,
      prevDir: { x: 1, y: 0 },
    }),
    true
  );
});

test('computePollingRateHz and telemetry detect 60Hz mouse vs 240Hz drawing tablet', () => {
  const mouseHz = computePollingRateHz([16.6, 16.7, 16.5, 16.8]);
  assert.ok(mouseHz >= 58 && mouseHz <= 62);
  assert.equal(isHighFrequencyInput(mouseHz), false);

  const tabletHz = computePollingRateHz([4.1, 4.2, 4.1, 4.2, 4.3]);
  assert.ok(tabletHz >= 220 && tabletHz <= 250);
  assert.equal(isHighFrequencyInput(tabletHz), true);

  resetTabletTelemetry();
  for (let i = 0; i < 6; i++) {
    recordTabletPointerSample({
      pointerType: 'pen',
      pressure: 0.25 + i * 0.1,
      tiltX: 12,
      tiltY: -8,
      timestampMs: 1000 + i * 4,
    });
  }
  const snap = getTabletTelemetry();
  assert.equal(snap.pointerType, 'pen');
  assert.equal(snap.hasRealPressure, true);
  assert.equal(snap.hasTilt, true);
  assert.ok(snap.estimatedHz >= 200);
});

test('computeCalibrationFromSamples and normalizeTabletSettings validate ranges safely', () => {
  assert.equal(computeCalibrationFromSamples([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]), null);
  assert.equal(computeCalibrationFromSamples([0.2, 0.4, 0.8]), null);

  const cal = computeCalibrationFromSamples([0.08, 0.12, 0.22, 0.38, 0.52, 0.68, 0.78, 0.88]);
  assert.ok(cal !== null);
  assert.ok(cal.min >= 0.08 && cal.min <= 0.15);
  assert.ok(cal.max >= 0.75 && cal.max <= 0.88);

  const invalid = normalizeTabletSettings({
    stabilizerLevel: 'bogus',
    pressureSensitivity: 'firm',
    pressureCalibration: { min: 0.6, max: 0.65 },
  });
  assert.equal(invalid.stabilizerLevel, 'medium');
  assert.equal(invalid.pressureSensitivity, 'firm');
  assert.equal(invalid.pressureCalibration, null);
});
