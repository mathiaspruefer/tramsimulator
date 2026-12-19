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

export interface FirstPersonStreamHint {
  /** World viewing heading in radians (+Z = 0, +X = +PI/2) */
  readonly headingRad: number;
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
  firstPersonHint?: FirstPersonStreamHint | null,
): TileStreamingPlan {
  const centerTile = worldToTileCoord(cameraTargetX, cameraTargetZ, config.tileSizeMeters);
  const desiredTiles: TileLodAssignment[] = [];
  const desiredKeySet = new Set<string>();

  if (firstPersonHint) {
    // First-Person Cab Mode: load ONLY tiles ahead of and immediately flanking the cab!
    // Tiles behind the driver are skipped & unloaded so FPS & memory stay lean while street-level view stays rich.
    const fx = Math.sin(firstPersonHint.headingRad);
    const fz = Math.cos(firstPersonHint.headingRad);
    const rx = fz;
    const rz = -fx;

    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const tx = centerTile.tx + dx;
        const tz = centerTile.tz + dz;
        const key = makeTileKey(tx, tz);
        if (!availableTiles.has(key)) continue;

        const isSelf = dx === 0 && dz === 0;
        const fwd = dx * fx + dz * fz;
        const lat = Math.abs(dx * rx + dz * rz);

        // Skip tiles behind the cab (fwd < -0.55) and far off to the sides (lat > 1.38)
        if (!isSelf && (fwd < -0.55 || fwd > 2.25 || lat > 1.38)) {
          continue;
        }

        const chebyshevDistance = Math.max(Math.abs(dx), Math.abs(dz));
        // Full LOD 3 on current tile + straight-ahead tiles; LOD 2 on farther flanking tiles
        const lod: TileLodLevel = isSelf || (fwd >= -0.2 && lat <= 0.95 && chebyshevDistance <= 1) ? 3 : 2;
        desiredTiles.push({ key, tx, tz, lod, chebyshevDistance });
        desiredKeySet.add(key);
      }
    }
  } else {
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
        desiredKeySet.add(key);
      }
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
    if (firstPersonHint) {
      // Unload tiles strictly outside the forward cab corridor (with 1-tile rear hysteresis only if right behind)
      const dx = coord.tx - centerTile.tx;
      const dz = coord.tz - centerTile.tz;
      if (!desiredKeySet.has(loadedKey) && Math.max(Math.abs(dx), Math.abs(dz)) >= 1) {
        keysToUnload.push(loadedKey);
      }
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
