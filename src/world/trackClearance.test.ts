import { describe, expect, it } from 'vitest';
import { TrackCorridorClearanceIndex } from './trackClearance';

describe('TrackCorridorClearanceIndex', () => {
  it('blocks points inside the track clearance envelope and allows distant trees', () => {
    const idx = new TrackCorridorClearanceIndex();
    // 100 m north-south track along x = 20, z = 0..100 with 8 m clearance
    idx.addFlatPolyline([20, 0, 20, 100], 8.0);

    // Directly on track or overhanging foliage
    expect(idx.isPointBlocked(20, 50)).toBe(true);
    expect(idx.isPointBlocked(26.5, 42)).toBe(true);
    expect(idx.isPointBlocked(14.0, 99)).toBe(true);

    // Safely outside track envelope
    expect(idx.isPointBlocked(32, 50)).toBe(false);
    expect(idx.isPointBlocked(20, 115)).toBe(false);
    expect(idx.isPointBlocked(-100, -100)).toBe(false);
  });

  it('supports quantized polyline coordinates with scale factor', () => {
    const idx = new TrackCorridorClearanceIndex();
    // Quantized by 0.1 m -> (100, 0) to (200, 0)
    idx.addFlatPolyline([1000, 0, 2000, 0], 9.0, 0.1);
    expect(idx.isPointBlocked(150, 4)).toBe(true);
    expect(idx.isPointBlocked(150, 12)).toBe(false);
  });
});
