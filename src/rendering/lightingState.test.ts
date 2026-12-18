import { describe, expect, it } from 'vitest';
import {
  DAY_LIGHTING_PRESET,
  NIGHT_LIGHTING_PRESET,
  createInitialLightingState,
  sampleBlendedLighting,
  stepLightingTransition,
  toggleLightingMode,
} from './lightingState';

describe('lightingState', () => {
  it('toggles between day and night and transitions deterministically', () => {
    const state = createInitialLightingState('day');
    expect(state.targetMode).toBe('day');
    expect(state.nightBlend).toBe(0);

    expect(toggleLightingMode(state)).toBe('night');
    stepLightingTransition(state, 0.1);
    expect(state.nightBlend).toBeGreaterThan(0);
    expect(state.nightBlend).toBeLessThan(1);

    stepLightingTransition(state, 1.0);
    expect(state.nightBlend).toBe(1);

    expect(toggleLightingMode(state)).toBe('day');
    stepLightingTransition(state, 1.0);
    expect(state.nightBlend).toBe(0);
  });

  it('preserves readable night ambient/directional floor and activates night emissive factor', () => {
    const day = sampleBlendedLighting(0);
    const night = sampleBlendedLighting(1);

    expect(day.sunIntensity).toBe(DAY_LIGHTING_PRESET.sunIntensity);
    expect(day.nightEmissiveFactor).toBe(0);

    expect(night.sunIntensity).toBe(NIGHT_LIGHTING_PRESET.sunIntensity);
    expect(night.sunIntensity).toBeGreaterThan(0.3);
    expect(night.ambientIntensity).toBeGreaterThan(0.3);
    expect(night.nightEmissiveFactor).toBe(1);
  });
});
