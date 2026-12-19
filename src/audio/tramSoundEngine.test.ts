import { describe, expect, it } from 'vitest';
import { computeTramSoundParams } from './tramSoundEngine';

describe('computeTramSoundParams', () => {
  it('silences continuous tram audio cleanly when simulation is paused', () => {
    const p = computeTramSoundParams({
      speedMps: 10,
      accelMps2: 1.1,
      yawRateRadPerSec: 0.4,
      modelId: 'stadler_tina',
      emergencyBrakeActive: false,
      doorsNotClosed: false,
      isDriverMode: true,
      simSpeedMultiplier: 0,
      distanceDeltaMeters: 0,
    });
    expect(p.masterActive).toBe(false);
    expect(p.motorGain).toBe(0);
    expect(p.railRumbleGain).toBe(0);
    expect(p.idleHumGain).toBe(0);
  });

  it('produces rising IGBT whine on acceleration and distinct lower Tatra chopper pitch', () => {
    const slowTina = computeTramSoundParams({
      speedMps: 2.5,
      accelMps2: 1.1,
      yawRateRadPerSec: 0,
      modelId: 'stadler_tina',
      emergencyBrakeActive: false,
      doorsNotClosed: false,
      isDriverMode: true,
      simSpeedMultiplier: 1,
      distanceDeltaMeters: 0.04,
    });
    const fastTina = computeTramSoundParams({
      speedMps: 11.0,
      accelMps2: 1.1,
      yawRateRadPerSec: 0,
      modelId: 'stadler_tina',
      emergencyBrakeActive: false,
      doorsNotClosed: false,
      isDriverMode: true,
      simSpeedMultiplier: 1,
      distanceDeltaMeters: 0.18,
    });
    const fastTatra = computeTramSoundParams({
      speedMps: 11.0,
      accelMps2: 1.1,
      yawRateRadPerSec: 0,
      modelId: 'tatra_kt4d_double',
      emergencyBrakeActive: false,
      doorsNotClosed: false,
      isDriverMode: true,
      simSpeedMultiplier: 1,
      distanceDeltaMeters: 0.18,
    });

    expect(fastTina.motorFreqHz).toBeGreaterThan(slowTina.motorFreqHz);
    expect(fastTina.railRumbleGain).toBeGreaterThan(slowTina.railRumbleGain);
    expect(fastTatra.motorFreqHz).toBeLessThan(fastTina.motorFreqHz);
  });

  it('activates regenerative braking accent, flange squeal on tight curves, and emergency scrape', () => {
    const braking = computeTramSoundParams({
      speedMps: 8.0,
      accelMps2: -1.25,
      yawRateRadPerSec: 0.45,
      modelId: 'ngt8g',
      emergencyBrakeActive: true,
      doorsNotClosed: false,
      isDriverMode: true,
      simSpeedMultiplier: 1,
      distanceDeltaMeters: 0.13,
    });

    expect(braking.regenBrakeFactor).toBeGreaterThan(0.5);
    expect(braking.flangeSquealGain).toBeGreaterThan(0);
    expect(braking.emergencyScrapeGain).toBeGreaterThan(0.05);
  });
});
