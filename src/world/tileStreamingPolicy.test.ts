import { describe, expect, it } from 'vitest';
import { type TileCoord, makeTileKey } from './tileIndex';
import {
  DEFAULT_TILE_STREAMING_CONFIG,
  computeTileStreamingPlan,
  isWithinVisualRange,
} from './tileStreamingPolicy';

describe('tileStreamingPolicy (Progressive 500 m Streaming & 3-Level LOD)', () => {
  const available = new Map<string, TileCoord>();
  for (let tx = -4; tx <= 4; tx++) {
    for (let tz = -4; tz <= 4; tz++) {
      available.set(makeTileKey(tx, tz), { tx, tz });
    }
  }

  it('assigns LOD 3 to inner 3x3 tiles, LOD 2 to outer ring, and sorts closest first', () => {
    const plan = computeTileStreamingPlan(120, 80, available, new Set(), DEFAULT_TILE_STREAMING_CONFIG);

    expect(plan.centerTile).toEqual({ tx: 0, tz: 0 });
    const lod3 = plan.desiredTiles.filter((t) => t.lod === 3);
    const lod2 = plan.desiredTiles.filter((t) => t.lod === 2);

    expect(lod3).toHaveLength(9); // 3x3 inner grid
    expect(lod2).toHaveLength(16); // 5x5 minus 3x3 = 16 outer tiles
    expect(plan.desiredTiles[0]!.key).toBe('0_0');
    expect(plan.desiredTiles[0]!.lod).toBe(3);
  });

  it('marks distant tiles past unloadRadiusTiles for clean GPU disposal while keeping hysteresis ring', () => {
    const currentlyLoaded = new Set<string>(['0_0', '2_0', '3_0', '4_0', '-4_-4']);
    const plan = computeTileStreamingPlan(50, 50, available, currentlyLoaded, DEFAULT_TILE_STREAMING_CONFIG);

    // 3_0 is at chebyshev=3 (within hysteresis unloadRadius=3), 4_0 and -4_-4 must be unloaded
    expect(plan.keysToUnload).toContain('4_0');
    expect(plan.keysToUnload).toContain('-4_-4');
    expect(plan.keysToUnload).not.toContain('3_0');
    expect(plan.keysToUnload).not.toContain('0_0');
  });

  it('culls distant off-screen tram visuals accurately by metric distance', () => {
    expect(isWithinVisualRange(100, 100, 0, 0, 1650)).toBe(true);
    expect(isWithinVisualRange(0, -3500, 0, 0, 1650)).toBe(false);
  });

  it('keeps the immediate 3x3 neighborhood at LOD 3 in First-Person cab mode while unloading distant rear tiles', () => {
    const currentlyLoaded = new Set<string>(['0_0', '0_1', '0_2', '0_-1', '0_-2', '1_-2', '-1_-2']);
    // headingRad = 0 faces North (+Z)
    const plan = computeTileStreamingPlan(
      50,
      50,
      available,
      currentlyLoaded,
      DEFAULT_TILE_STREAMING_CONFIG,
      { headingRad: 0 },
    );
    const desiredKeys = new Set(plan.desiredTiles.map((t) => t.key));

    // Far fewer tiles than the 25-tile isometric 5x5 grid, while keeping all 9 immediate neighbors stable!
    expect(plan.desiredTiles.length).toBeLessThanOrEqual(14);
    expect(plan.desiredTiles.length).toBeGreaterThanOrEqual(9);
    // Current + immediate surrounding + forward horizon included
    expect(desiredKeys.has('0_0')).toBe(true);
    expect(desiredKeys.has('0_1')).toBe(true);
    expect(desiredKeys.has('0_2')).toBe(true);
    expect(desiredKeys.has('0_-1')).toBe(true);
    // Far rear outer tiles (chebyshev >= 2 behind cab) are excluded and queued for unload
    expect(desiredKeys.has('0_-2')).toBe(false);
    expect(plan.keysToUnload).toContain('0_-2');
    expect(plan.keysToUnload).toContain('1_-2');
    expect(plan.keysToUnload).not.toContain('0_0');
    expect(plan.keysToUnload).not.toContain('0_1');
    expect(plan.keysToUnload).not.toContain('0_-1');
  });
});
