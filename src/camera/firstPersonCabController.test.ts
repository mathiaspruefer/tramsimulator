import { describe, expect, it } from 'vitest';
import {
  FP_DEFAULT_PITCH_RAD,
  FP_MAX_PITCH_RAD,
  FP_MAX_YAW_RAD,
  FP_MIN_PITCH_RAD,
  applyFirstPersonLookDrag,
  createInitialFirstPersonLookState,
  recenterFirstPersonLook,
  stepFirstPersonLookSmoothing,
} from './firstPersonCabController';

describe('FirstPersonCabController look state', () => {
  it('allows smooth free-look around the driver booth and clamps yaw/pitch cleanly', () => {
    const look = createInitialFirstPersonLookState();
    expect(look.currentYawRad).toBe(0);
    expect(look.currentPitchRad).toBe(FP_DEFAULT_PITCH_RAD);

    // Drag far right & far up -> clamped safely to realistic driver neck range
    applyFirstPersonLookDrag(look, 2000, -2000);
    expect(look.targetYawRad).toBeCloseTo(FP_MAX_YAW_RAD, 5);
    expect(look.targetPitchRad).toBeCloseTo(FP_MAX_PITCH_RAD, 5);

    // Drag far left & far down
    applyFirstPersonLookDrag(look, -4000, 4000);
    expect(look.targetYawRad).toBeCloseTo(-FP_MAX_YAW_RAD, 5);
    expect(look.targetPitchRad).toBeCloseTo(FP_MIN_PITCH_RAD, 5);

    for (let i = 0; i < 40; i++) {
      stepFirstPersonLookSmoothing(look, 1 / 60);
    }
    expect(look.currentYawRad).toBeLessThan(-1.5);

    // Recenter brings driver view cleanly straight ahead
    recenterFirstPersonLook(look);
    for (let i = 0; i < 60; i++) {
      stepFirstPersonLookSmoothing(look, 1 / 60);
    }
    expect(look.currentYawRad).toBeCloseTo(0, 2);
    expect(look.currentPitchRad).toBeCloseTo(FP_DEFAULT_PITCH_RAD, 2);
  });
});
