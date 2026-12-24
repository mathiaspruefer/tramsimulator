/**
 * Fast 2D spatial grid corridor filter that determines whether a world point (x, z)
 * lies within a clearance distance of any tram or railway track polyline segment.
 * Used to guarantee zero trees or props are ever placed on or overhanging any tracks.
 */

interface TrackSeg2D {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly clearanceSq: number;
  readonly clearance: number;
}

const CELL_SIZE_METERS = 50;

function pointToSegmentDistanceSq(
  px: number,
  pz: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): number {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-8) {
    const ox = px - x0;
    const oz = pz - z0;
    return ox * ox + oz * oz;
  }
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq));
  const projX = x0 + dx * t;
  const projZ = z0 + dz * t;
  const ox = px - projX;
  const oz = pz - projZ;
  return ox * ox + oz * oz;
}

export class TrackCorridorClearanceIndex {
  private readonly cells = new Map<string, TrackSeg2D[]>();
  private segmentCount = 0;

  public addFlatPolyline(flatPoints: readonly number[], clearanceMeters: number, scale = 1): void {
    const count = Math.floor(flatPoints.length / 2);
    if (count < 2 || clearanceMeters <= 0) return;

    const clearanceSq = clearanceMeters * clearanceMeters;
    for (let i = 0; i < count - 1; i++) {
      const x0 = flatPoints[i * 2]! * scale;
      const z0 = flatPoints[i * 2 + 1]! * scale;
      const x1 = flatPoints[(i + 1) * 2]! * scale;
      const z1 = flatPoints[(i + 1) * 2 + 1]! * scale;
      const seg: TrackSeg2D = {
        x0,
        z0,
        x1,
        z1,
        minX: Math.min(x0, x1) - clearanceMeters,
        maxX: Math.max(x0, x1) + clearanceMeters,
        minZ: Math.min(z0, z1) - clearanceMeters,
        maxZ: Math.max(z0, z1) + clearanceMeters,
        clearanceSq,
        clearance: clearanceMeters,
      };
      this.segmentCount++;

      const cMinX = Math.floor(seg.minX / CELL_SIZE_METERS);
      const cMaxX = Math.floor(seg.maxX / CELL_SIZE_METERS);
      const cMinZ = Math.floor(seg.minZ / CELL_SIZE_METERS);
      const cMaxZ = Math.floor(seg.maxZ / CELL_SIZE_METERS);

      for (let cx = cMinX; cx <= cMaxX; cx++) {
        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
          const key = `${cx}_${cz}`;
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = [];
            this.cells.set(key, bucket);
          }
          bucket.push(seg);
        }
      }
    }
  }

  public getSegmentCount(): number {
    return this.segmentCount;
  }

  public isPointBlocked(x: number, z: number, extraMarginMeters = 0): boolean {
    const cx = Math.floor(x / CELL_SIZE_METERS);
    const cz = Math.floor(z / CELL_SIZE_METERS);
    const bucket = this.cells.get(`${cx}_${cz}`);
    if (!bucket) return false;

    for (let i = 0; i < bucket.length; i++) {
      const seg = bucket[i]!;
      if (
        x < seg.minX - extraMarginMeters ||
        x > seg.maxX + extraMarginMeters ||
        z < seg.minZ - extraMarginMeters ||
        z > seg.maxZ + extraMarginMeters
      ) {
        continue;
      }
      const limit = seg.clearance + extraMarginMeters;
      if (pointToSegmentDistanceSq(x, z, seg.x0, seg.z0, seg.x1, seg.z1) <= limit * limit) {
        return true;
      }
    }
    return false;
  }
}

/**
 * Fast 2D spatial grid proximity index that checks whether a world point (x, z)
 * lies within `maxDistanceMeters` (e.g. 100 m) of any tram track segment.
 * Used to restrict geographically accurate trees and corridor details to the
 * 100 m track corridor in Babylon mode, saving memory and GPU instance budgets.
 */
export class TrackProximityIndex {
  private readonly cellSizeMeters: number;
  private readonly maxDistanceMeters: number;
  private readonly maxDistanceSq: number;
  private readonly cells = new Map<string, TrackSeg2D[]>();

  public constructor(maxDistanceMeters = 100) {
    this.maxDistanceMeters = maxDistanceMeters;
    this.maxDistanceSq = maxDistanceMeters * maxDistanceMeters;
    this.cellSizeMeters = Math.max(50, maxDistanceMeters);
  }

  public getMaxDistanceMeters(): number {
    return this.maxDistanceMeters;
  }

  public addFlatPolyline(flatPoints: readonly number[], scale = 1): void {
    const count = Math.floor(flatPoints.length / 2);
    if (count < 2) return;
    const pad = this.maxDistanceMeters;

    for (let i = 0; i < count - 1; i++) {
      const x0 = flatPoints[i * 2]! * scale;
      const z0 = flatPoints[i * 2 + 1]! * scale;
      const x1 = flatPoints[(i + 1) * 2]! * scale;
      const z1 = flatPoints[(i + 1) * 2 + 1]! * scale;
      const seg: TrackSeg2D = {
        x0,
        z0,
        x1,
        z1,
        minX: Math.min(x0, x1) - pad,
        maxX: Math.max(x0, x1) + pad,
        minZ: Math.min(z0, z1) - pad,
        maxZ: Math.max(z0, z1) + pad,
        clearanceSq: this.maxDistanceSq,
        clearance: pad,
      };

      const cMinX = Math.floor(seg.minX / this.cellSizeMeters);
      const cMaxX = Math.floor(seg.maxX / this.cellSizeMeters);
      const cMinZ = Math.floor(seg.minZ / this.cellSizeMeters);
      const cMaxZ = Math.floor(seg.maxZ / this.cellSizeMeters);

      for (let cx = cMinX; cx <= cMaxX; cx++) {
        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
          const key = `${cx}_${cz}`;
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = [];
            this.cells.set(key, bucket);
          }
          bucket.push(seg);
        }
      }
    }
  }

  public isWithinCorridor(x: number, z: number): boolean {
    const cx = Math.floor(x / this.cellSizeMeters);
    const cz = Math.floor(z / this.cellSizeMeters);
    const bucket = this.cells.get(`${cx}_${cz}`);
    if (!bucket) return false;

    for (let i = 0; i < bucket.length; i++) {
      const seg = bucket[i]!;
      if (x < seg.minX || x > seg.maxX || z < seg.minZ || z > seg.maxZ) {
        continue;
      }
      if (pointToSegmentDistanceSq(x, z, seg.x0, seg.z0, seg.x1, seg.z1) <= this.maxDistanceSq) {
        return true;
      }
    }
    return false;
  }
}
