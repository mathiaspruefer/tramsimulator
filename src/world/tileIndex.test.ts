import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TILE_SIZE_METERS,
  getTileBoundsMeters,
  getTilesCoveringBounds,
  makeTileKey,
  worldToTileCoord,
} from './tileIndex';

describe('tileIndex', () => {
  it('maps positive and negative world meters into non-overlapping 500 m tiles', () => {
    expect(worldToTileCoord(0, 0, DEFAULT_TILE_SIZE_METERS)).toEqual({ tx: 0, tz: 0 });
    expect(worldToTileCoord(499.9, 499.9, DEFAULT_TILE_SIZE_METERS)).toEqual({ tx: 0, tz: 0 });
    expect(worldToTileCoord(500, 0, DEFAULT_TILE_SIZE_METERS)).toEqual({ tx: 1, tz: 0 });
    expect(worldToTileCoord(-0.1, -0.1, DEFAULT_TILE_SIZE_METERS)).toEqual({ tx: -1, tz: -1 });
    expect(worldToTileCoord(-500, -500, DEFAULT_TILE_SIZE_METERS)).toEqual({ tx: -1, tz: -1 });
    expect(makeTileKey(-1, 2)).toBe('-1_2');
  });

  it('computes configurable tile bounds and covering tiles accurately', () => {
    const bounds = getTileBoundsMeters({ tx: -1, tz: 0 }, 250);
    expect(bounds).toEqual({ minX: -250, maxX: 0, minZ: 0, maxZ: 250 });

    const covering = getTilesCoveringBounds({ minX: -500, maxX: 500, minZ: -500, maxZ: 500 }, 500);
    expect(covering).toHaveLength(4);
    expect(covering.map((t) => makeTileKey(t.tx, t.tz))).toEqual(['-1_-1', '-1_0', '0_-1', '0_0']);
  });

  it('rejects non-positive tile sizes', () => {
    expect(() => worldToTileCoord(0, 0, 0)).toThrow(RangeError);
    expect(() => getTileBoundsMeters({ tx: 0, tz: 0 }, -100)).toThrow(RangeError);
  });
});
