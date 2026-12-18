import { type TrackGraph, sampleSegmentPose } from '../track/trackGraph';
import { type ElevationGrid, createFlatElevationGrid } from '../world/elevationGrid';

/**
 * Exact overhead contact wire height above terrain localY:
 * RAIL_HEAD_HEIGHT_METERS (0.30 m) + M11 tram diamond pantograph collector (4.78 m) = 5.08 m.
 */
export const CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS = 5.08;
export const CATENARY_MAST_LATERAL_OFFSET_METERS = 2.35;
export const CATENARY_MAST_HEIGHT_METERS = 6.2;

export interface CatenaryMastPlacement {
  /** World X of the vertical steel mast base */
  readonly mastX: number;
  /** World Z of the vertical steel mast base */
  readonly mastZ: number;
  /** Terrain localY at mast base */
  readonly groundY: number;
  /** World X of the cantilever arm midpoint reaching toward track centerline */
  readonly armMidX: number;
  /** World Z of the cantilever arm midpoint reaching toward track centerline */
  readonly armMidZ: number;
  /** Height of cantilever arm above localY=0 (groundY + 5.38 m) */
  readonly armY: number;
  /** Track heading rad (arm points perpendicular to heading) */
  readonly trackHeadingRad: number;
}

/**
 * Deterministically computes spatially deduplicated overhead catenary support mast
 * placements along all unique physical track blocks in Gera, clearing stop platforms
 * and avoiding cluttered pole stacking at multi-track junctions.
 */
export function computeCatenaryMastPlacements(
  graph: TrackGraph,
  elevationGrid: ElevationGrid = createFlatElevationGrid(),
  spacingMeters = 44,
  minMastSeparationMeters = 18,
  stopClearanceMeters = 12,
): CatenaryMastPlacement[] {
  const placements: CatenaryMastPlacement[] = [];
  const stops = graph.getAllStops();
  const seenBlocks = new Set<string>();

  // Coarse spatial hash (20 m cells) for O(1) mast deduplication across 400+ segments
  const cellSize = 20;
  const mastGrid = new Map<string, Array<{ x: number; z: number }>>();

  const isTooCloseToExistingMast = (x: number, z: number): boolean => {
    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = mastGrid.get(`${cx + dx}_${cz + dz}`);
        if (!list) continue;
        for (const p of list) {
          if (Math.hypot(p.x - x, p.z - z) < minMastSeparationMeters) {
            return true;
          }
        }
      }
    }
    return false;
  };

  const recordMast = (x: number, z: number): void => {
    const key = `${Math.floor(x / cellSize)}_${Math.floor(z / cellSize)}`;
    let list = mastGrid.get(key);
    if (!list) {
      list = [];
      mastGrid.set(key, list);
    }
    list.push({ x, z });
  };

  const isNearStopPlatform = (x: number, z: number): boolean => {
    for (const s of stops) {
      if (Math.hypot(s.x - x, s.z - z) < stopClearanceMeters) {
        return true;
      }
    }
    return false;
  };

  for (const seg of graph.getAllSegments()) {
    if (seenBlocks.has(seg.blockId)) continue;
    seenBlocks.add(seg.blockId);

    if (seg.lengthMeters < 14) continue;
    const count = Math.max(1, Math.floor(seg.lengthMeters / spacingMeters));
    const step = seg.lengthMeters / (count + 1);

    for (let i = 1; i <= count; i++) {
      const dist = step * i;
      const pose = sampleSegmentPose(seg, dist, 'forward');

      // Place mast on right exterior side of track (+cos(h), -sin(h))
      const rx = Math.cos(pose.headingRad);
      const rz = -Math.sin(pose.headingRad);

      const mastX = pose.x + rx * CATENARY_MAST_LATERAL_OFFSET_METERS;
      const mastZ = pose.z + rz * CATENARY_MAST_LATERAL_OFFSET_METERS;

      if (isNearStopPlatform(mastX, mastZ) || isTooCloseToExistingMast(mastX, mastZ)) {
        continue;
      }

      const groundY = elevationGrid.sampleLocalY(mastX, mastZ);
      const trackY = elevationGrid.sampleLocalY(pose.x, pose.z);
      const armMidX = (mastX + pose.x) * 0.5;
      const armMidZ = (mastZ + pose.z) * 0.5;

      placements.push({
        mastX,
        mastZ,
        groundY,
        armMidX,
        armMidZ,
        armY: trackY + CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS + 0.24,
        trackHeadingRad: pose.headingRad,
      });
      recordMast(mastX, mastZ);
    }
  }

  return placements;
}
