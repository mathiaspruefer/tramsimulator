import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RUNTIME_CONFIG,
  computeOrthographicBounds,
  selectRenderBackend,
} from './engineConfig';

describe('engineConfig (M0 Foundation)', () => {
  it('enforces WebGL 2 baseline, 1920x1080 target, 500m default tiles, and EPSG:25832', () => {
    expect(DEFAULT_RUNTIME_CONFIG.baselineBackend).toBe('webgl2');
    expect(DEFAULT_RUNTIME_CONFIG.targetViewportWidthPx).toBe(1920);
    expect(DEFAULT_RUNTIME_CONFIG.targetViewportHeightPx).toBe(1080);
    expect(DEFAULT_RUNTIME_CONFIG.defaultTileSizeMeters).toBe(500);
    expect(DEFAULT_RUNTIME_CONFIG.sourceCrsEpsg).toBe('EPSG:25832');
  });

  it('defaults to WebGL 2 unless optional WebGPU is both enabled and supported', () => {
    expect(selectRenderBackend(true, false)).toBe('webgl2');
    expect(selectRenderBackend(false, true)).toBe('webgl2');
    expect(selectRenderBackend(false, false)).toBe('webgl2');
    expect(selectRenderBackend(true, true)).toBe('webgpu');
  });

  it('computes symmetric 16:9 orthographic bounds accurately in meters', () => {
    const bounds = computeOrthographicBounds(1920, 1080, 45);
    expect(bounds.top).toBe(45);
    expect(bounds.bottom).toBe(-45);
    expect(bounds.right).toBeCloseTo(80, 6);
    expect(bounds.left).toBeCloseTo(-80, 6);
  });

  it('rejects non-positive viewport dimensions or orthographic extents', () => {
    expect(() => computeOrthographicBounds(0, 1080, 45)).toThrow(RangeError);
    expect(() => computeOrthographicBounds(1920, -1, 45)).toThrow(RangeError);
    expect(() => computeOrthographicBounds(1920, 1080, 0)).toThrow(RangeError);
  });
});
