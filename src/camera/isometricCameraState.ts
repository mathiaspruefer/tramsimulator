export type CameraOrientationDeg = 0 | 90 | 180 | 270;

export type ZoomPresetId = 'region' | 'city' | 'overview' | 'district' | 'street';

export interface ZoomPreset {
  readonly id: ZoomPresetId;
  readonly label: string;
  readonly halfHeightMeters: number;
  readonly panSpeedMetersPerSecond: number;
}

export interface WorldBoundsMeters {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface Vec3Meters {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Vec2Meters {
  readonly x: number;
  readonly z: number;
}

export interface IsometricCameraConfig {
  readonly tiltDegrees: number;
  readonly minTiltDegrees?: number;
  readonly maxTiltDegrees?: number;
  readonly orbitYawDegreesPerPixel?: number;
  readonly orbitTiltDegreesPerPixel?: number;
  /**
   * Base diagonal azimuth offset (45 deg gives classic Desperados/Commandos
   * isometric corners showing two facades + roof at 0/90/180/270 yaw steps).
   */
  readonly baseAzimuthOffsetDegrees: number;
  readonly orbitDistanceMeters: number;
  readonly zoomPresets: readonly ZoomPreset[];
  readonly bounds: WorldBoundsMeters;
  readonly smoothingRatePerSecond: number;
}

export interface IsometricCameraState {
  targetX: number;
  targetZ: number;
  currentX: number;
  currentZ: number;
  orientationDeg: CameraOrientationDeg;
  targetYawDeg: number;
  currentYawDeg: number;
  targetTiltDeg: number;
  currentTiltDeg: number;
  zoomIndex: number;
  currentHalfHeightMeters: number;
  followTarget: Vec2Meters | null;
}

export const CAMERA_ORIENTATIONS: readonly CameraOrientationDeg[] = [0, 90, 180, 270];

export const DEFAULT_ZOOM_PRESETS: readonly ZoomPreset[] = [
  {
    id: 'region',
    label: 'Gesamtnetz',
    halfHeightMeters: 1150,
    panSpeedMetersPerSecond: 1100,
  },
  {
    id: 'city',
    label: 'Stadtgebiet',
    halfHeightMeters: 460,
    panSpeedMetersPerSecond: 460,
  },
  {
    id: 'overview',
    label: 'Stadtübersicht',
    halfHeightMeters: 160,
    panSpeedMetersPerSecond: 180,
  },
  {
    id: 'district',
    label: 'Stadtteil',
    halfHeightMeters: 65,
    panSpeedMetersPerSecond: 90,
  },
  {
    id: 'street',
    label: 'Straßendetail',
    halfHeightMeters: 24,
    panSpeedMetersPerSecond: 40,
  },
];

export const DEFAULT_CAMERA_CONFIG: IsometricCameraConfig = {
  tiltDegrees: 45,
  minTiltDegrees: 18,
  maxTiltDegrees: 85,
  orbitYawDegreesPerPixel: 0.35,
  orbitTiltDegreesPerPixel: 0.25,
  baseAzimuthOffsetDegrees: 45,
  orbitDistanceMeters: 2400,
  zoomPresets: DEFAULT_ZOOM_PRESETS,
  bounds: {
    minX: -250,
    maxX: 250,
    minZ: -250,
    maxZ: 250,
  },
  smoothingRatePerSecond: 12,
};

export function createInitialCameraState(
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): IsometricCameraState {
  const initialZoomIndex = Math.min(3, Math.max(0, config.zoomPresets.length - 2)); // Stadtteil (65 m) default
  const initialPreset = getZoomPreset(config, initialZoomIndex);
  const clamped = clampTargetToBounds(0, 0, config.bounds);

  return {
    targetX: clamped.x,
    targetZ: clamped.z,
    currentX: clamped.x,
    currentZ: clamped.z,
    orientationDeg: 0,
    targetYawDeg: 0,
    currentYawDeg: 0,
    targetTiltDeg: config.tiltDegrees,
    currentTiltDeg: config.tiltDegrees,
    zoomIndex: initialZoomIndex,
    currentHalfHeightMeters: initialPreset.halfHeightMeters,
    followTarget: null,
  };
}

export function getZoomPreset(config: IsometricCameraConfig, zoomIndex: number): ZoomPreset {
  const clampedIndex = Math.max(0, Math.min(config.zoomPresets.length - 1, Math.round(zoomIndex)));
  return config.zoomPresets[clampedIndex] ?? config.zoomPresets[0]!;
}

export function clampTargetToBounds(
  x: number,
  z: number,
  bounds: WorldBoundsMeters,
): Vec2Meters {
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, x)),
    z: Math.max(bounds.minZ, Math.min(bounds.maxZ, z)),
  };
}

export function rotateOrientationClockwise(current: CameraOrientationDeg): CameraOrientationDeg {
  const next = ((current + 90) % 360) as CameraOrientationDeg;
  return next;
}

export function rotateOrientationCounterClockwise(
  current: CameraOrientationDeg,
): CameraOrientationDeg {
  const next = ((current + 270) % 360) as CameraOrientationDeg;
  return next;
}

/**
 * Computes signed shortest angular delta in degrees in the range (-180, 180].
 */
export function shortestAngleDeltaDegrees(fromDeg: number, toDeg: number): number {
  let delta = ((toDeg - fromDeg + 180) % 360 + 360) % 360 - 180;
  if (delta === -180) {
    delta = 180;
  }
  return delta;
}

export function normalizeDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function snapToNearestOrientationDeg(yawDeg: number): CameraOrientationDeg {
  const snapped = (Math.round(normalizeDegrees(yawDeg) / 90) * 90) % 360;
  return snapped as CameraOrientationDeg;
}

export function setCameraOrientation(
  state: IsometricCameraState,
  orientationDeg: CameraOrientationDeg,
): void {
  state.orientationDeg = orientationDeg;
  state.targetYawDeg = orientationDeg;
}

export function rotateCameraClockwise(state: IsometricCameraState): CameraOrientationDeg {
  state.orientationDeg = rotateOrientationClockwise(state.orientationDeg);
  state.targetYawDeg = state.orientationDeg;
  return state.orientationDeg;
}

export function rotateCameraCounterClockwise(state: IsometricCameraState): CameraOrientationDeg {
  state.orientationDeg = rotateOrientationCounterClockwise(state.orientationDeg);
  state.targetYawDeg = state.orientationDeg;
  return state.orientationDeg;
}

/**
 * Free 3D orbit (Google Maps 3D Ctrl+Drag style):
 * - Horizontal drag orbits camera yaw continuously around the ground target.
 * - Vertical drag adjusts elevation tilt (dragging up pitches toward horizon/3D skyline,
 *   dragging down pitches toward top-down bird's-eye view).
 */
export function orbitCameraByScreenDrag(
  state: IsometricCameraState,
  deltaScreenXPx: number,
  deltaScreenYPx: number,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): void {
  if (deltaScreenXPx === 0 && deltaScreenYPx === 0) {
    return;
  }

  const yawRate = config.orbitYawDegreesPerPixel ?? 0.35;
  const tiltRate = config.orbitTiltDegreesPerPixel ?? 0.25;
  const minTilt = config.minTiltDegrees ?? 18;
  const maxTilt = config.maxTiltDegrees ?? 85;

  state.targetYawDeg = normalizeDegrees(state.targetYawDeg - deltaScreenXPx * yawRate);
  state.orientationDeg = snapToNearestOrientationDeg(state.targetYawDeg);
  state.targetTiltDeg = Math.max(
    minTilt,
    Math.min(maxTilt, state.targetTiltDeg + deltaScreenYPx * tiltRate),
  );
}

export function setZoomPresetIndex(
  state: IsometricCameraState,
  zoomIndex: number,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): ZoomPreset {
  const clampedIndex = Math.max(0, Math.min(config.zoomPresets.length - 1, Math.round(zoomIndex)));
  state.zoomIndex = clampedIndex;
  return getZoomPreset(config, clampedIndex);
}

export function stepZoomIn(
  state: IsometricCameraState,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): ZoomPreset {
  return setZoomPresetIndex(state, state.zoomIndex + 1, config);
}

export function stepZoomOut(
  state: IsometricCameraState,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): ZoomPreset {
  return setZoomPresetIndex(state, state.zoomIndex - 1, config);
}

/**
 * Returns horizontal screen-aligned forward (screen-UP) and right (screen-RIGHT)
 * unit vectors on the XZ ground plane for the given camera yaw and azimuth offset.
 */
export function getCameraGroundBasis(
  yawDegrees: number,
  baseAzimuthOffsetDegrees: number = DEFAULT_CAMERA_CONFIG.baseAzimuthOffsetDegrees,
): { readonly forward: Vec2Meters; readonly right: Vec2Meters } {
  const azimuthRad = ((yawDegrees + baseAzimuthOffsetDegrees) * Math.PI) / 180;
  const sinA = Math.sin(azimuthRad);
  const cosA = Math.cos(azimuthRad);

  return {
    forward: { x: sinA, z: cosA },
    right: { x: cosA, z: -sinA },
  };
}

/**
 * Pans camera target on the XZ ground plane in screen-aligned coordinates
 * (rightInput in [-1, 1], upInput in [-1, 1]) and clamps to world bounds.
 * Manual panning automatically clears any active follow target.
 */
export function panCameraByInput(
  state: IsometricCameraState,
  rightInput: number,
  upInput: number,
  deltaSeconds: number,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): void {
  if (deltaSeconds <= 0 || (rightInput === 0 && upInput === 0)) {
    return;
  }

  state.followTarget = null;

  const inputLength = Math.hypot(rightInput, upInput);
  const normRight = inputLength > 1 ? rightInput / inputLength : rightInput;
  const normUp = inputLength > 1 ? upInput / inputLength : upInput;

  const preset = getZoomPreset(config, state.zoomIndex);
  const distanceMeters = preset.panSpeedMetersPerSecond * deltaSeconds;
  const { forward, right } = getCameraGroundBasis(
    state.currentYawDeg,
    config.baseAzimuthOffsetDegrees,
  );

  const nextX = state.targetX + (right.x * normRight + forward.x * normUp) * distanceMeters;
  const nextZ = state.targetZ + (right.z * normRight + forward.z * normUp) * distanceMeters;
  const clamped = clampTargetToBounds(nextX, nextZ, config.bounds);

  state.targetX = clamped.x;
  state.targetZ = clamped.z;
}

/**
 * Pans camera target from mouse drag deltas in screen pixels so the ground
 * tracks 1:1 under the pointer regardless of yaw or zoom level.
 */
export function panCameraByScreenDrag(
  state: IsometricCameraState,
  deltaScreenXPx: number,
  deltaScreenYPx: number,
  viewportHeightPx: number,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): void {
  if (viewportHeightPx <= 0 || (deltaScreenXPx === 0 && deltaScreenYPx === 0)) {
    return;
  }

  state.followTarget = null;

  const metersPerPixel = (2 * state.currentHalfHeightMeters) / viewportHeightPx;
  const tiltRad = (state.currentTiltDeg * Math.PI) / 180;
  const sinTilt = Math.max(0.1, Math.sin(tiltRad));

  const rightMeters = -deltaScreenXPx * metersPerPixel;
  const forwardMeters = (deltaScreenYPx * metersPerPixel) / sinTilt;

  const { forward, right } = getCameraGroundBasis(
    state.currentYawDeg,
    config.baseAzimuthOffsetDegrees,
  );

  const nextX = state.targetX + right.x * rightMeters + forward.x * forwardMeters;
  const nextZ = state.targetZ + right.z * rightMeters + forward.z * forwardMeters;
  const clamped = clampTargetToBounds(nextX, nextZ, config.bounds);

  state.targetX = clamped.x;
  state.targetZ = clamped.z;
}

export function setFollowTarget(
  state: IsometricCameraState,
  target: Vec2Meters | null,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): void {
  if (!target) {
    state.followTarget = null;
    return;
  }
  const clamped = clampTargetToBounds(target.x, target.z, config.bounds);
  state.followTarget = clamped;
  state.targetX = clamped.x;
  state.targetZ = clamped.z;
}

export function resetCameraState(
  state: IsometricCameraState,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): void {
  const clamped = clampTargetToBounds(0, 0, config.bounds);
  state.followTarget = null;
  state.targetX = clamped.x;
  state.targetZ = clamped.z;
  state.orientationDeg = 0;
  state.targetYawDeg = 0;
  state.targetTiltDeg = config.tiltDegrees;
  state.zoomIndex = Math.min(3, Math.max(0, config.zoomPresets.length - 2));
}

/**
 * Deterministically advances smooth camera interpolation (position, yaw, tilt, zoom)
 * using frame-rate-independent exponential damping.
 */
export function stepCameraSmoothing(
  state: IsometricCameraState,
  deltaSeconds: number,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): void {
  if (deltaSeconds <= 0) {
    return;
  }

  if (state.followTarget) {
    const clampedFollow = clampTargetToBounds(
      state.followTarget.x,
      state.followTarget.z,
      config.bounds,
    );
    state.targetX = clampedFollow.x;
    state.targetZ = clampedFollow.z;
  }

  const alpha = 1 - Math.exp(-config.smoothingRatePerSecond * deltaSeconds);

  state.currentX += (state.targetX - state.currentX) * alpha;
  state.currentZ += (state.targetZ - state.currentZ) * alpha;

  const yawDelta = shortestAngleDeltaDegrees(state.currentYawDeg, state.targetYawDeg);
  if (Math.abs(yawDelta) < 0.05) {
    state.currentYawDeg = state.targetYawDeg;
  } else {
    state.currentYawDeg = normalizeDegrees(state.currentYawDeg + yawDelta * alpha);
  }

  const tiltDelta = state.targetTiltDeg - state.currentTiltDeg;
  if (Math.abs(tiltDelta) < 0.05) {
    state.currentTiltDeg = state.targetTiltDeg;
  } else {
    state.currentTiltDeg += tiltDelta * alpha;
  }

  const targetHalfHeight = getZoomPreset(config, state.zoomIndex).halfHeightMeters;
  if (Math.abs(targetHalfHeight - state.currentHalfHeightMeters) < 0.05) {
    state.currentHalfHeightMeters = targetHalfHeight;
  } else {
    state.currentHalfHeightMeters += (targetHalfHeight - state.currentHalfHeightMeters) * alpha;
  }
}

/**
 * Computes the 3D world-space eye position of the orthographic isometric camera
 * looking down at (currentX, 0, currentZ) with the current tilt and azimuth.
 */
export function computeCameraEyePosition(
  state: IsometricCameraState,
  config: IsometricCameraConfig = DEFAULT_CAMERA_CONFIG,
): Vec3Meters {
  const tiltRad = (state.currentTiltDeg * Math.PI) / 180;
  const horizontalDist = config.orbitDistanceMeters * Math.cos(tiltRad);
  const verticalHeight = config.orbitDistanceMeters * Math.sin(tiltRad);
  const { forward } = getCameraGroundBasis(state.currentYawDeg, config.baseAzimuthOffsetDegrees);

  return {
    x: state.currentX - forward.x * horizontalDist,
    y: verticalHeight,
    z: state.currentZ - forward.z * horizontalDist,
  };
}
