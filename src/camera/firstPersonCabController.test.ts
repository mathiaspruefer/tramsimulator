import { describe, expect, it } from 'vitest';
import {
  FP_DEFAULT_PITCH_RAD,
  FP_MAX_PITCH_RAD,
  FP_MIN_PITCH_RAD,
  applyFirstPersonLookDrag,
  createInitialFirstPersonLookState,
  recenterFirstPersonLook,
  stepFirstPersonLookSmoothing,
} from './firstPersonCabController';

describe('FirstPersonCabController look state', () => {
  it('supports non-inverted grab-drag, full 360-degree look-back into passenger salon, and shortest-path recenter', () => {
    const look = createInitialFirstPersonLookState();
    expect(look.currentYawRad).toBe(0);
    expect(look.currentPitchRad).toBe(FP_DEFAULT_PITCH_RAD);

    // Grab-dragging right pulls view right (camera yaw turns left / negative); dragging down tilts pitch up
    applyFirstPersonLookDrag(look, 200, 200);
    expect(look.targetYawRad).toBeLessThan(0);
    expect(look.targetPitchRad).toBeGreaterThan(FP_DEFAULT_PITCH_RAD);

    // Drag far left -> allows spinning all the way past 180° (PI rad) to look back into the passenger car!
    applyFirstPersonLookDrag(look, -1200, -2000);
    expect(look.targetYawRad).toBeGreaterThan(Math.PI);
    expect(look.targetPitchRad).toBeCloseTo(FP_MIN_PITCH_RAD, 5);

    // Pitch still clamps safely upward
    applyFirstPersonLookDrag(look, 0, 5000);
    expect(look.targetPitchRad).toBeCloseTo(FP_MAX_PITCH_RAD, 5);

    for (let i = 0; i < 60; i++) {
      stepFirstPersonLookSmoothing(look, 1 / 60);
    }
    expect(look.currentYawRad).toBeGreaterThan(Math.PI);

    // Recenter wraps cleanly into (-PI, PI] and smoothly returns straight ahead
    recenterFirstPersonLook(look);
    expect(Math.abs(look.currentYawRad)).toBeLessThanOrEqual(Math.PI);
    for (let i = 0; i < 60; i++) {
      stepFirstPersonLookSmoothing(look, 1 / 60);
    }
    expect(look.currentYawRad).toBeCloseTo(0, 2);
    expect(look.currentPitchRad).toBeCloseTo(FP_DEFAULT_PITCH_RAD, 2);
  });
});
