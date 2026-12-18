export type LightingMode = 'day' | 'night';

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface LightingPreset {
  readonly mode: LightingMode;
  readonly label: string;
  readonly clearColor: RgbColor;
  readonly sunDirection: Vec3;
  readonly sunColor: RgbColor;
  readonly sunIntensity: number;
  readonly ambientSkyColor: RgbColor;
  readonly ambientGroundColor: RgbColor;
  readonly ambientIntensity: number;
  readonly fogColor: RgbColor;
  readonly fogDensity: number;
  /** 0 in daytime, 1 at night — drives window glow, streetlamps, and future tram lights. */
  readonly nightEmissiveFactor: number;
}

export interface LightingState {
  targetMode: LightingMode;
  /** Normalized blend: 0 = full day, 1 = full night. */
  nightBlend: number;
  transitionSpeedPerSecond: number;
}

/**
 * Warm, slightly muted daylight inspired by classic isometric European strategy games.
 */
export const DAY_LIGHTING_PRESET: LightingPreset = {
  mode: 'day',
  label: 'Daylight',
  clearColor: { r: 0.56, g: 0.67, b: 0.77 },
  sunDirection: { x: -0.55, y: -0.78, z: -0.3 },
  sunColor: { r: 1.0, g: 0.94, b: 0.84 },
  sunIntensity: 1.25,
  ambientSkyColor: { r: 0.82, g: 0.88, b: 0.95 },
  ambientGroundColor: { r: 0.42, g: 0.38, b: 0.33 },
  ambientIntensity: 0.62,
  fogColor: { r: 0.68, g: 0.74, b: 0.79 },
  fogDensity: 0.00025,
  nightEmissiveFactor: 0,
};

/**
 * Readable cool-indigo night palette so streets, tracks, and silhouettes stay crisp.
 */
export const NIGHT_LIGHTING_PRESET: LightingPreset = {
  mode: 'night',
  label: 'Night',
  clearColor: { r: 0.06, g: 0.08, b: 0.14 },
  sunDirection: { x: 0.45, y: -0.82, z: 0.35 },
  sunColor: { r: 0.54, g: 0.66, b: 0.88 },
  sunIntensity: 0.48,
  ambientSkyColor: { r: 0.24, g: 0.31, b: 0.46 },
  ambientGroundColor: { r: 0.12, g: 0.13, b: 0.18 },
  ambientIntensity: 0.48,
  fogColor: { r: 0.07, g: 0.1, b: 0.16 },
  fogDensity: 0.00045,
  nightEmissiveFactor: 1,
};

export function createInitialLightingState(initialMode: LightingMode = 'day'): LightingState {
  return {
    targetMode: initialMode,
    nightBlend: initialMode === 'night' ? 1 : 0,
    transitionSpeedPerSecond: 3.5,
  };
}

export function toggleLightingMode(state: LightingState): LightingMode {
  state.targetMode = state.targetMode === 'day' ? 'night' : 'day';
  return state.targetMode;
}

export function setLightingMode(state: LightingState, mode: LightingMode): void {
  state.targetMode = mode;
}

export function stepLightingTransition(state: LightingState, deltaSeconds: number): void {
  if (deltaSeconds <= 0) {
    return;
  }

  const targetBlend = state.targetMode === 'night' ? 1 : 0;
  const maxStep = state.transitionSpeedPerSecond * deltaSeconds;
  const diff = targetBlend - state.nightBlend;

  if (Math.abs(diff) <= maxStep) {
    state.nightBlend = targetBlend;
  } else {
    state.nightBlend += Math.sign(diff) * maxStep;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(a: RgbColor, b: RgbColor, t: number): RgbColor {
  return {
    r: lerp(a.r, b.r, t),
    g: lerp(a.g, b.g, t),
    b: lerp(a.b, b.b, t),
  };
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
  };
}

export function sampleBlendedLighting(nightBlend: number): LightingPreset {
  const t = Math.max(0, Math.min(1, nightBlend));
  return {
    mode: t >= 0.5 ? 'night' : 'day',
    label: t >= 0.5 ? NIGHT_LIGHTING_PRESET.label : DAY_LIGHTING_PRESET.label,
    clearColor: lerpColor(DAY_LIGHTING_PRESET.clearColor, NIGHT_LIGHTING_PRESET.clearColor, t),
    sunDirection: lerpVec3(DAY_LIGHTING_PRESET.sunDirection, NIGHT_LIGHTING_PRESET.sunDirection, t),
    sunColor: lerpColor(DAY_LIGHTING_PRESET.sunColor, NIGHT_LIGHTING_PRESET.sunColor, t),
    sunIntensity: lerp(DAY_LIGHTING_PRESET.sunIntensity, NIGHT_LIGHTING_PRESET.sunIntensity, t),
    ambientSkyColor: lerpColor(
      DAY_LIGHTING_PRESET.ambientSkyColor,
      NIGHT_LIGHTING_PRESET.ambientSkyColor,
      t,
    ),
    ambientGroundColor: lerpColor(
      DAY_LIGHTING_PRESET.ambientGroundColor,
      NIGHT_LIGHTING_PRESET.ambientGroundColor,
      t,
    ),
    ambientIntensity: lerp(
      DAY_LIGHTING_PRESET.ambientIntensity,
      NIGHT_LIGHTING_PRESET.ambientIntensity,
      t,
    ),
    fogColor: lerpColor(DAY_LIGHTING_PRESET.fogColor, NIGHT_LIGHTING_PRESET.fogColor, t),
    fogDensity: lerp(DAY_LIGHTING_PRESET.fogDensity, NIGHT_LIGHTING_PRESET.fogDensity, t),
    nightEmissiveFactor: lerp(
      DAY_LIGHTING_PRESET.nightEmissiveFactor,
      NIGHT_LIGHTING_PRESET.nightEmissiveFactor,
      t,
    ),
  };
}
