import { type TileCoord, makeTileKey, worldToTileCoord } from './tileIndex';

export type TileLodLevel = 1 | 2 | 3;

export interface TileLodAssignment {
  readonly key: string;
  readonly tx: number;
  readonly tz: number;
  readonly lod: TileLodLevel;
  readonly chebyshevDistance: number;
}

export interface TileStreamingConfig {
  readonly tileSizeMeters: number;
  /** Chebyshev tile distance for full detail LOD 3 (default 1 => 3x3 = 1.5 km x 1.5 km) */
  readonly lod3RadiusTiles: number;
  /** Chebyshev tile distance for medium LOD 2 (default 2 => 5x5 = 2.5 km x 2.5 km) */
  readonly lod2RadiusTiles: number;
  /** Unload hysteresis radius (default 3 => disposes loaded tiles once > 3 tiles from camera) */
  readonly unloadRadiusTiles: number;
  /** Distance threshold in meters for toggling 3D tram visuals on/off */
  readonly tramVisualCullDistanceMeters: number;
}

export interface TileStreamingPlan {
  readonly centerTile: TileCoord;
  readonly desiredTiles: readonly TileLodAssignment[];
  readonly keysToUnload: readonly string[];
}

export const DEFAULT_TILE_STREAMING_CONFIG: TileStreamingConfig = {
  tileSizeMeters: 500,
  lod3RadiusTiles: 1,
  lod2RadiusTiles: 2,
  unloadRadiusTiles: 3,
  tramVisualCullDistanceMeters: 1650,
};

/**
 * Pure deterministic tile streaming & 3-level LOD planner.
 * Selects nearby tiles from the available city manifest for LOD 3 (full detail)
 * and LOD 2 (medium simplified volumes), while marking out-of-range tiles for clean GPU disposal.
 */
export function computeTileStreamingPlan(
  cameraTargetX: number,
  cameraTargetZ: number,
  availableTiles: ReadonlyMap<string, TileCoord>,
  currentlyLoadedKeys: ReadonlySet<string>,
  config: TileStreamingConfig = DEFAULT_TILE_STREAMING_CONFIG,
): TileStreamingPlan {
  const centerTile = worldToTileCoord(cameraTargetX, cameraTargetZ, config.tileSizeMeters);
  const desiredTiles: TileLodAssignment[] = [];

  for (let dx = -config.lod2RadiusTiles; dx <= config.lod2RadiusTiles; dx++) {
    for (let dz = -config.lod2RadiusTiles; dz <= config.lod2RadiusTiles; dz++) {
      const tx = centerTile.tx + dx;
      const tz = centerTile.tz + dz;
      const key = makeTileKey(tx, tz);
      if (!availableTiles.has(key)) {
        continue;
      }
      const chebyshevDistance = Math.max(Math.abs(dx), Math.abs(dz));
      const lod: TileLodLevel = chebyshevDistance <= config.lod3RadiusTiles ? 3 : 2;
      desiredTiles.push({ key, tx, tz, lod, chebyshevDistance });
    }
  }

  // Sort closest tiles first so near LOD 3 tiles always fetch/build before outer LOD 2 tiles
  desiredTiles.sort((a, b) => a.chebyshevDistance - b.chebyshevDistance);

  const keysToUnload: string[] = [];
  for (const loadedKey of currentlyLoadedKeys) {
    const coord = availableTiles.get(loadedKey);
    if (!coord) {
      keysToUnload.push(loadedKey);
      continue;
    }
    const chebyshev = Math.max(
      Math.abs(coord.tx - centerTile.tx),
      Math.abs(coord.tz - centerTile.tz),
    );
    if (chebyshev > config.unloadRadiusTiles) {
      keysToUnload.push(loadedKey);
    }
  }

  return {
    centerTile,
    desiredTiles,
    keysToUnload,
  };
}

/**
 * Determines whether a tram's 3D visual should remain active given camera proximity.
 * Off-screen trams keep simulating in pure TypeScript even when visuals are culled.
 */
export function isWithinVisualRange(
  entityX: number,
  entityZ: number,
  cameraTargetX: number,
  cameraTargetZ: number,
  maxDistanceMeters: number = DEFAULT_TILE_STREAMING_CONFIG.tramVisualCullDistanceMeters,
): boolean {
  return Math.hypot(entityX - cameraTargetX, entityZ - cameraTargetZ) <= maxDistanceMeters;
}
