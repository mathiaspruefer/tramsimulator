import type { WorldBoundsMeters } from '../camera/isometricCameraState';

export interface TileCoord {
  readonly tx: number;
  readonly tz: number;
}

export const DEFAULT_TILE_SIZE_METERS = 500;

export function makeTileKey(tx: number, tz: number): string {
  return `${tx}_${tz}`;
}

/**
 * Maps local world meter coordinates (x, z) into integer tile indices
 * using floor division so negative coordinates map cleanly without overlap at 0.
 */
export function worldToTileCoord(
  xMeters: number,
  zMeters: number,
  tileSizeMeters: number = DEFAULT_TILE_SIZE_METERS,
): TileCoord {
  if (tileSizeMeters <= 0) {
    throw new RangeError('tileSizeMeters must be positive.');
  }
  return {
    tx: Math.floor(xMeters / tileSizeMeters),
    tz: Math.floor(zMeters / tileSizeMeters),
  };
}

/**
 * Returns the exact metric world bounds [minX, maxX] x [minZ, maxZ] of a tile.
 */
export function getTileBoundsMeters(
  tile: TileCoord,
  tileSizeMeters: number = DEFAULT_TILE_SIZE_METERS,
): WorldBoundsMeters {
  if (tileSizeMeters <= 0) {
    throw new RangeError('tileSizeMeters must be positive.');
  }
  const minX = tile.tx * tileSizeMeters;
  const minZ = tile.tz * tileSizeMeters;
  return {
    minX,
    maxX: minX + tileSizeMeters,
    minZ,
    maxZ: minZ + tileSizeMeters,
  };
}

/**
 * Lists all tiles covering a metric bounding box (inclusive of touched edges).
 */
export function getTilesCoveringBounds(
  bounds: WorldBoundsMeters,
  tileSizeMeters: number = DEFAULT_TILE_SIZE_METERS,
): TileCoord[] {
  const minTile = worldToTileCoord(bounds.minX, bounds.minZ, tileSizeMeters);
  const maxTile = worldToTileCoord(bounds.maxX - 1e-6, bounds.maxZ - 1e-6, tileSizeMeters);
  const result: TileCoord[] = [];

  for (let tx = minTile.tx; tx <= maxTile.tx; tx++) {
    for (let tz = minTile.tz; tz <= maxTile.tz; tz++) {
      result.push({ tx, tz });
    }
  }
  return result;
}
