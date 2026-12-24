import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CAMERA_CONFIG,
  clampTargetToBounds,
  computeCameraEyePosition,
  createInitialCameraState,
  getCameraGroundBasis,
  orbitCameraByScreenDrag,
  panCameraByInput,
  panCameraByScreenDrag,
  resetCameraState,
  rotateCameraClockwise,
  rotateCameraCounterClockwise,
  setFollowTarget,
  shortestAngleDeltaDegrees,
  stepCameraSmoothing,
  stepZoomIn,
  stepZoomOut,
} from './isometricCameraState';

describe('isometricCameraState', () => {
  it('rotates through all four fixed orientations 0 -> 90 -> 180 -> 270 -> 0 cleanly', () => {
    const state = createInitialCameraState();
    expect(state.orientationDeg).toBe(0);

    expect(rotateCameraClockwise(state)).toBe(90);
    expect(rotateCameraClockwise(state)).toBe(180);
    expect(rotateCameraClockwise(state)).toBe(270);
    expect(rotateCameraClockwise(state)).toBe(0);

    expect(rotateCameraCounterClockwise(state)).toBe(270);
    expect(rotateCameraCounterClockwise(state)).toBe(180);
    expect(rotateCameraCounterClockwise(state)).toBe(90);
    expect(rotateCameraCounterClockwise(state)).toBe(0);
  });

  it('computes shortest angular delta across 0/360 wraparound', () => {
    expect(shortestAngleDeltaDegrees(0, 270)).toBe(-90);
    expect(shortestAngleDeltaDegrees(270, 0)).toBe(90);
    expect(shortestAngleDeltaDegrees(90, 180)).toBe(90);
    expect(shortestAngleDeltaDegrees(180, 90)).toBe(-90);
  });

  it('steps through all five discrete zoom presets and clamps at ends', () => {
    const state = createInitialCameraState();
    expect(state.zoomIndex).toBe(3); // District (65 m)

    expect(stepZoomOut(state).id).toBe('overview');
    expect(stepZoomOut(state).id).toBe('city');
    expect(stepZoomOut(state).id).toBe('region');
    expect(stepZoomOut(state).id).toBe('region'); // clamped

    expect(stepZoomIn(state).id).toBe('city');
    expect(stepZoomIn(state).id).toBe('overview');
    expect(stepZoomIn(state).id).toBe('district');
    expect(stepZoomIn(state).id).toBe('street');
    expect(stepZoomIn(state).id).toBe('street'); // clamped
  });

  it('produces orthogonal ground basis vectors for every orientation', () => {
    for (const yaw of [0, 90, 180, 270] as const) {
      const { forward, right } = getCameraGroundBasis(yaw);
      const fwdLen = Math.hypot(forward.x, forward.z);
      const rightLen = Math.hypot(right.x, right.z);
      const dot = forward.x * right.x + forward.z * right.z;

      expect(fwdLen).toBeCloseTo(1, 6);
      expect(rightLen).toBeCloseTo(1, 6);
      expect(dot).toBeCloseTo(0, 6);
    }
  });

  it('clamps keyboard and mouse drag panning strictly within configured city bounds', () => {
    const state = createInitialCameraState();
    panCameraByInput(state, 1, 1, 100);
    expect(state.targetX).toBeLessThanOrEqual(DEFAULT_CAMERA_CONFIG.bounds.maxX);
    expect(state.targetZ).toBeLessThanOrEqual(DEFAULT_CAMERA_CONFIG.bounds.maxZ);

    panCameraByScreenDrag(state, 100000, -100000, 1080);
    expect(state.targetX).toBeGreaterThanOrEqual(DEFAULT_CAMERA_CONFIG.bounds.minX);
    expect(state.targetZ).toBeGreaterThanOrEqual(DEFAULT_CAMERA_CONFIG.bounds.minZ);

    const clamped = clampTargetToBounds(999, -999, DEFAULT_CAMERA_CONFIG.bounds);
    expect(clamped).toEqual({ x: 250, z: -250 });
  });

  it('smoothly converges yaw, zoom, and target position deterministically', () => {
    const state = createInitialCameraState();
    rotateCameraCounterClockwise(state); // 0 -> 270
    stepZoomIn(state); // district (65) -> street (24)
    setFollowTarget(state, { x: 80, z: -40 });

    for (let i = 0; i < 60; i++) {
      stepCameraSmoothing(state, 1 / 60);
    }

    expect(state.currentYawDeg).toBe(270);
    expect(state.currentHalfHeightMeters).toBeCloseTo(24, 1);
    expect(state.currentX).toBeCloseTo(80, 1);
    expect(state.currentZ).toBeCloseTo(-40, 1);

    resetCameraState(state);
    expect(state.targetX).toBe(0);
    expect(state.targetZ).toBe(0);
    expect(state.orientationDeg).toBe(0);
    expect(state.zoomIndex).toBe(3);
    expect(state.followTarget).toBeNull();
  });

  it('positions camera eye at ~45 degree downward tilt facing the target', () => {
    const state = createInitialCameraState();
    const eye = computeCameraEyePosition(state, DEFAULT_CAMERA_CONFIG);

    const horizDist = Math.hypot(eye.x - state.currentX, eye.z - state.currentZ);
    const tiltRad = Math.atan2(eye.y, horizDist);
    const tiltDeg = (tiltRad * 180) / Math.PI;

    expect(tiltDeg).toBeCloseTo(45, 5);
    expect(eye.y).toBeGreaterThan(0);
  });

  it('orbits yaw continuously and clamps tilt like Google Maps 3D Ctrl+Mouse drag', () => {
    const state = createInitialCameraState();

    // Drag right (dx > 0) and up (dy < 0) -> orbits yaw and pitches toward horizon
    orbitCameraByScreenDrag(state, 100, -80, DEFAULT_CAMERA_CONFIG);
    expect(state.targetYawDeg).toBeCloseTo(325, 3);
    expect(state.targetTiltDeg).toBeCloseTo(25, 3);
    expect(state.orientationDeg).toBe(0);

    // Extreme vertical drags clamp cleanly within [18, 85] degrees
    orbitCameraByScreenDrag(state, 0, -5000, DEFAULT_CAMERA_CONFIG);
    expect(state.targetTiltDeg).toBe(18);
    orbitCameraByScreenDrag(state, 0, 5000, DEFAULT_CAMERA_CONFIG);
    expect(state.targetTiltDeg).toBe(85);

    // Smooth convergence moves currentYawDeg and currentTiltDeg to targets
    for (let i = 0; i < 60; i++) {
      stepCameraSmoothing(state, 1 / 60, DEFAULT_CAMERA_CONFIG);
    }
    expect(state.currentYawDeg).toBeCloseTo(325, 1);
    expect(state.currentTiltDeg).toBeCloseTo(85, 1);

    const eye = computeCameraEyePosition(state, DEFAULT_CAMERA_CONFIG);
    const horizDist = Math.hypot(eye.x - state.currentX, eye.z - state.currentZ);
    const tiltDeg = (Math.atan2(eye.y, horizDist) * 180) / Math.PI;
    expect(tiltDeg).toBeCloseTo(85, 1);

    // Reset restores both yaw and default 45-degree tilt
    resetCameraState(state, DEFAULT_CAMERA_CONFIG);
    expect(state.targetYawDeg).toBe(0);
    expect(state.targetTiltDeg).toBe(45);
  });
});
