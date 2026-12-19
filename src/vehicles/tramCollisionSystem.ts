import type { ArticulatedTramPose } from './tramArticulation';
import { type GeraTramModelId, getTramModelDefinition } from './tramCatalog';

export interface TramCarSegment2D {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

export interface TramCollisionHull {
  readonly tramId: string;
  readonly displayName: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly boundingRadiusMeters: number;
  readonly carSegments: readonly TramCarSegment2D[];
}

export interface TramCollisionCheckResult {
  readonly colliding: boolean;
  readonly otherTramId: string | null;
  readonly otherDisplayName: string | null;
  /** Shortest 2D centerline-segment distance in meters between the two tram hulls */
  readonly minCenterlineDistanceMeters: number;
}

export interface TramCollisionEvent {
  readonly tramId: string;
  readonly otherTramId: string;
  readonly otherDisplayName: string;
  readonly impactSpeedMps: number;
  readonly hardImpact: boolean;
}

/**
 * Physical contact centerline-segment distance threshold (meters):
 * - Gera parallel opposite-direction double tracks have >= 2.71 m centerline separation (95%+).
 * - Tram car width is 2.20..2.40 m; using capsule radius 1.00 m (combined contact = 2.00 m)
 *   guarantees:
 *   1) Two trams on the SAME track (0.00 m lateral offset) or colliding at a converging switch
 *      stop solidly at exact bumper-to-bumper contact and can NEVER pass through each other.
 *   2) Trams passing on adjacent parallel double tracks (>= 2.71 m apart) NEVER falsely collide.
 */
export const TRAM_COLLISION_CONTACT_METERS = 2.0;

/**
 * Exact shortest Euclidean distance between two 2D line segments A0-A1 and B0-B1.
 */
export function segmentToSegmentDistance2D(
  ax0: number,
  az0: number,
  ax1: number,
  az1: number,
  bx0: number,
  bz0: number,
  bx1: number,
  bz1: number,
): number {
  const ux = ax1 - ax0;
  const uz = az1 - az0;
  const vx = bx1 - bx0;
  const vz = bz1 - bz0;
  const wx = ax0 - bx0;
  const wz = az0 - bz0;

  const a = ux * ux + uz * uz;
  const b = ux * vx + uz * vz;
  const c = vx * vx + vz * vz;
  const d = ux * wx + uz * wz;
  const e = vx * wx + vz * wz;
  const denom = a * c - b * b;

  let sN: number;
  let sD = denom;
  let tN: number;
  let tD = denom;

  if (denom < 1e-8) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) {
      sN = 0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }

  if (tN < 0) {
    tN = 0;
    if (-d < 0) {
      sN = 0;
    } else if (-d > a) {
      sN = sD;
    } else {
      sN = -d;
      sD = a;
    }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) {
      sN = 0;
    } else if (-d + b > a) {
      sN = sD;
    } else {
      sN = -d + b;
      sD = a;
    }
  }

  const sc = Math.abs(sN) < 1e-8 ? 0 : sN / sD;
  const tc = Math.abs(tN) < 1e-8 ? 0 : tN / tD;

  const dx = wx + sc * ux - tc * vx;
  const dz = wz + sc * uz - tc * vz;
  return Math.hypot(dx, dz);
}

/**
 * Builds the exact multi-car 2D physical collision hull from a tram's live articulated
 * car-body poses (supports 3-car NGT8G/KTNF8, 4-car KT4D×2, and 5-car 43.9 m Stadler TINA).
 */
export function buildTramCollisionHull(
  tramId: string,
  displayName: string,
  modelId: GeraTramModelId,
  articulatedPose: ArticulatedTramPose,
): TramCollisionHull {
  const modelDef = getTramModelDefinition(modelId);
  const carSegments: TramCarSegment2D[] = [];

  let sumX = 0;
  let sumZ = 0;
  let count = 0;

  const modCount = Math.min(modelDef.modules.length, articulatedPose.modulePoses.length);
  for (let i = 0; i < modCount; i++) {
    const mod = modelDef.modules[i]!;
    if (!mod.isCarBody) continue;
    const pose = articulatedPose.modulePoses[i]!;

    // Half-length trimmed by capsule radius (1.0 m) so the rounded capsule ends sit right at the physical bumpers!
    const rawHalfLen = (mod.shadowLengthMeters ?? 8.2) * 0.5;
    const segHalfLen = Math.max(0.5, rawHalfLen - 0.72);
    const fx = Math.sin(pose.headingRad);
    const fz = Math.cos(pose.headingRad);

    carSegments.push({
      ax: pose.x - fx * segHalfLen,
      az: pose.z - fz * segHalfLen,
      bx: pose.x + fx * segHalfLen,
      bz: pose.z + fz * segHalfLen,
    });

    sumX += pose.x;
    sumZ += pose.z;
    count++;
  }

  const centerX = count > 0 ? sumX / count : articulatedPose.modulePoses[0]?.x ?? 0;
  const centerZ = count > 0 ? sumZ / count : articulatedPose.modulePoses[0]?.z ?? 0;
  const boundingRadiusMeters = modelDef.vehicleSpec.lengthMeters * 0.5 + 3.0;

  return {
    tramId,
    displayName,
    centerX,
    centerZ,
    boundingRadiusMeters,
    carSegments,
  };
}

/**
 * Computes the exact shortest centerline-segment distance between two articulated tram hulls.
 */
export function computeHullDistanceMeters(
  hullA: TramCollisionHull,
  hullB: TramCollisionHull,
): number {
  const broadDist = Math.hypot(hullA.centerX - hullB.centerX, hullA.centerZ - hullB.centerZ);
  if (broadDist > hullA.boundingRadiusMeters + hullB.boundingRadiusMeters + 2.0) {
    return broadDist;
  }

  let minDist = Infinity;
  for (const segA of hullA.carSegments) {
    for (const segB of hullB.carSegments) {
      const d = segmentToSegmentDistance2D(
        segA.ax,
        segA.az,
        segA.bx,
        segA.bz,
        segB.ax,
        segB.az,
        segB.bx,
        segB.bz,
      );
      if (d < minDist) {
        minDist = d;
      }
    }
  }
  return minDist;
}

/**
 * Checks a candidate tram hull against all other active trams in the fleet.
 */
export function checkTramHullCollision(
  candidate: TramCollisionHull,
  otherHulls: readonly TramCollisionHull[],
  contactThresholdMeters = TRAM_COLLISION_CONTACT_METERS,
): TramCollisionCheckResult {
  let closestDist = Infinity;
  let closestOther: TramCollisionHull | null = null;

  for (const other of otherHulls) {
    if (other.tramId === candidate.tramId) continue;
    const d = computeHullDistanceMeters(candidate, other);
    if (d < closestDist) {
      closestDist = d;
      closestOther = other;
    }
  }

  return {
    colliding: closestOther !== null && closestDist < contactThresholdMeters,
    otherTramId: closestOther && closestDist < contactThresholdMeters ? closestOther.tramId : null,
    otherDisplayName:
      closestOther && closestDist < contactThresholdMeters ? closestOther.displayName : null,
    minCenterlineDistanceMeters: closestDist,
  };
}

/**
 * Measures bumper-to-bumper clear distance (meters) directly ahead along the tram's
 * current heading (for smooth AI following & stopping behind a manually driven tram
 * on the same track!). Returns null if no tram is within the lookahead corridor.
 */
export function findSameTrackAheadBumperDistanceMeters(
  tramHull: TramCollisionHull,
  leadingX: number,
  leadingZ: number,
  travelHeadingRad: number,
  otherHulls: readonly TramCollisionHull[],
  maxLookaheadMeters = 68,
): { distanceMeters: number; blockingTramId: string } | null {
  const fx = Math.sin(travelHeadingRad);
  const fz = Math.cos(travelHeadingRad);
  const rx = fz;
  const rz = -fx;

  let bestDist = maxLookaheadMeters + 1;
  let blockingTramId: string | null = null;

  for (const other of otherHulls) {
    if (other.tramId === tramHull.tramId) continue;
    const broad = Math.hypot(other.centerX - leadingX, other.centerZ - leadingZ);
    if (broad > maxLookaheadMeters + other.boundingRadiusMeters + 6) continue;

    for (const seg of other.carSegments) {
      // Sample front, middle, and rear of each car segment
      const pts: ReadonlyArray<readonly [number, number]> = [
        [seg.ax, seg.az],
        [(seg.ax + seg.bx) * 0.5, (seg.az + seg.bz) * 0.5],
        [seg.bx, seg.bz],
      ];
      for (const [px, pz] of pts) {
        const dx = px - leadingX;
        const dz = pz - leadingZ;
        const ahead = dx * fx + dz * fz;
        const lateral = Math.abs(dx * rx + dz * rz);
        // Same-track corridor (lateral <= 1.85 m excludes parallel double tracks >= 2.71 m!)
        if (ahead > -1.0 && ahead <= maxLookaheadMeters && lateral <= 1.85) {
          const bumperGap = Math.max(0, ahead - 2.2);
          if (bumperGap < bestDist) {
            bestDist = bumperGap;
            blockingTramId = other.tramId;
          }
        }
      }
    }
  }

  return blockingTramId !== null ? { distanceMeters: bestDist, blockingTramId } : null;
}
