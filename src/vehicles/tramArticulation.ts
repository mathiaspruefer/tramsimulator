import {
  type TrackGraph,
  type TrackPose,
  sampleSmoothSegmentPose,
} from '../track/trackGraph';
import { type ElevationGrid, createFlatElevationGrid } from '../world/elevationGrid';
import {
  type GeraTramModelDefinition,
  GERA_TRAM_MODELS,
} from './tramCatalog';
import type { TramDoorState, TramVehicleState } from './tramKinematics';

export interface ArticulatedSectionPose {
  readonly x: number;
  readonly z: number;
  readonly localY: number;
  readonly headingRad: number;
  readonly pitchRad: number;
}

export interface ArticulatedTramPose {
  /** Ordered 3D poses corresponding 1:1 with modelDef.modules[] */
  readonly modulePoses: readonly ArticulatedSectionPose[];
}

/**
 * Walks forward (+offset) or backward (-offset) in meters along a tram's ordered
 * route segments from its current rail position, returning an exact rail-locked TrackPose.
 * Handles multi-segment bends, junction switches, and looping routes seamlessly.
 */
export function samplePoseAtRouteOffset(
  tram: TramVehicleState,
  graph: TrackGraph,
  offsetMeters: number,
): TrackPose {
  const segIds = tram.routeSegmentIds;
  const count = segIds.length;
  let routeIdx = tram.routeSegmentIndex;
  let seg = graph.getSegment(segIds[routeIdx] ?? tram.segmentId);
  if (!seg) {
    return { x: 0, z: 0, headingRad: 0 };
  }

  let dist = tram.distanceAlongSegmentMeters + offsetMeters;
  let guard = count + 12;

  while (dist > seg.lengthMeters && guard-- > 0) {
    const overshoot = dist - seg.lengthMeters;
    const nextIdx = routeIdx + 1;
    if (nextIdx < count) {
      routeIdx = nextIdx;
      const nextSeg = graph.getSegment(segIds[routeIdx]!);
      if (!nextSeg) {
        dist = seg.lengthMeters;
        break;
      }
      seg = nextSeg;
      dist = overshoot;
    } else if (tram.loopRoute && count > 1) {
      routeIdx = 0;
      const firstSeg = graph.getSegment(segIds[0]!);
      if (!firstSeg) {
        dist = seg.lengthMeters;
        break;
      }
      seg = firstSeg;
      dist = overshoot;
    } else {
      dist = seg.lengthMeters;
      break;
    }
  }

  while (dist < 0 && guard-- > 0) {
    const undershoot = -dist;
    const prevIdx = routeIdx - 1;
    if (prevIdx >= 0) {
      routeIdx = prevIdx;
      const prevSeg = graph.getSegment(segIds[routeIdx]!);
      if (!prevSeg) {
        dist = 0;
        break;
      }
      seg = prevSeg;
      dist = Math.max(0, seg.lengthMeters - undershoot);
    } else if (tram.loopRoute && count > 1) {
      routeIdx = count - 1;
      const lastSeg = graph.getSegment(segIds[routeIdx]!);
      if (!lastSeg) {
        dist = 0;
        break;
      }
      seg = lastSeg;
      dist = Math.max(0, seg.lengthMeters - undershoot);
    } else {
      dist = 0;
      break;
    }
  }

  const clampedDist = Math.max(0, Math.min(seg.lengthMeters, dist));
  return sampleSmoothSegmentPose(seg, clampedDist, 'forward');
}

function wrapAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function sampleSectionOnTerrain(
  pose: TrackPose,
  elevationGrid: ElevationGrid,
  wheelbaseHalfMeters: number,
  flipOrientation = false,
): ArticulatedSectionPose {
  const headingRad = flipOrientation ? wrapAngleRad(pose.headingRad + Math.PI) : pose.headingRad;
  const slope = elevationGrid.sampleSlopeAlongHeading(
    pose.x,
    pose.z,
    headingRad,
    wheelbaseHalfMeters,
  );
  return {
    x: pose.x,
    z: pose.z,
    localY: slope.localYMeters,
    headingRad,
    pitchRad: slope.pitchRad,
  };
}

/**
 * Computes the physically realistic two-bogie chord pose for an articulated tram section:
 * sampling the front bogie at (+halfSpan) and rear bogie at (-halfSpan) eliminates instant
 * heading jumps at polygonal OSM track vertices and makes curves glide smoothly!
 */
export function sampleSmoothedBogieChordPose(
  tram: TramVehicleState,
  graph: TrackGraph,
  centerOffsetMeters: number,
  halfSpanMeters: number,
): TrackPose {
  const span = Math.max(1.2, halfSpanMeters);
  const front = samplePoseAtRouteOffset(tram, graph, centerOffsetMeters + span);
  const rear = samplePoseAtRouteOffset(tram, graph, centerOffsetMeters - span);
  const dx = front.x - rear.x;
  const dz = front.z - rear.z;
  const chordLen = Math.hypot(dx, dz);
  if (chordLen < 0.25) {
    return samplePoseAtRouteOffset(tram, graph, centerOffsetMeters);
  }
  return {
    x: 0.5 * (front.x + rear.x),
    z: 0.5 * (front.z + rear.z),
    headingRad: Math.atan2(dx, dz),
  };
}

/**
 * Computes exact 3D rail-locked poses for EVERY articulated car body, bellows joint,
 * and coupler in the given Gera tram model (supporting 3-car NGT8G/KTNF8, 4-car KT4D
 * Doppeltraktion, and 5-car 43.9 m Stadler TINA seamlessly).
 */
export function sampleArticulatedTramPose(
  tram: TramVehicleState,
  graph: TrackGraph,
  elevationGrid: ElevationGrid = createFlatElevationGrid(),
  modelDef: GeraTramModelDefinition = GERA_TRAM_MODELS.ngt8g,
): ArticulatedTramPose {
  const modulePoses = modelDef.modules.map((mod) => {
    const chordHalfSpan = Math.max(2.4, mod.wheelbaseHalfMeters);
    const trackPose = sampleSmoothedBogieChordPose(tram, graph, mod.offsetMeters, chordHalfSpan);
    return sampleSectionOnTerrain(
      trackPose,
      elevationGrid,
      mod.wheelbaseHalfMeters,
      mod.flipOrientation,
    );
  });

  return { modulePoses };
}

/**
 * Smoothly advances animated passenger door opening progress in [0..1].
 */
export function stepDoorOpenProgress(
  currentProgress: number,
  doorState: TramDoorState,
  realDeltaSeconds: number,
): number {
  const target = doorState === 'open' || doorState === 'opening' ? 1 : 0;
  const speedPerSecond = 1.4; // ~0.7 s smooth electric plug-sliding door cycle
  if (currentProgress < target) {
    return Math.min(target, currentProgress + speedPerSecond * realDeltaSeconds);
  }
  if (currentProgress > target) {
    return Math.max(target, currentProgress - speedPerSecond * realDeltaSeconds);
  }
  return currentProgress;
}
