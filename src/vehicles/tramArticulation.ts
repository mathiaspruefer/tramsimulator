import {
  type TrackGraph,
  type TrackPose,
  sampleSegmentPose,
} from '../track/trackGraph';
import { type ElevationGrid, createFlatElevationGrid } from '../world/elevationGrid';
import type { TramDoorState, TramVehicleState } from './tramKinematics';

export interface ArticulatedSectionPose {
  readonly x: number;
  readonly z: number;
  readonly localY: number;
  readonly headingRad: number;
  readonly pitchRad: number;
}

export interface ArticulatedTramPose {
  readonly frontCar: ArticulatedSectionPose;
  readonly frontBellows: ArticulatedSectionPose;
  readonly centerCar: ArticulatedSectionPose;
  readonly rearBellows: ArticulatedSectionPose;
  readonly rearCar: ArticulatedSectionPose;
}

export const ARTICULATED_END_CAR_OFFSET_METERS = 7.95;
export const ARTICULATED_BELLOWS_OFFSET_METERS = 3.95;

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
  let guard = count + 8;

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
  return sampleSegmentPose(seg, clampedDist, 'forward');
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
 * Computes exact 3D rail-locked poses for all 3 articulated tram cars and 2 flexible
 * bellows joints so the tram bends naturally around curved Gera junctions and hinges
 * smoothly over terrain slopes.
 */
export function sampleArticulatedTramPose(
  tram: TramVehicleState,
  graph: TrackGraph,
  elevationGrid: ElevationGrid = createFlatElevationGrid(),
): ArticulatedTramPose {
  const frontTrack = samplePoseAtRouteOffset(tram, graph, ARTICULATED_END_CAR_OFFSET_METERS);
  const frontBellowsTrack = samplePoseAtRouteOffset(tram, graph, ARTICULATED_BELLOWS_OFFSET_METERS);
  const centerTrack = samplePoseAtRouteOffset(tram, graph, 0);
  const rearBellowsTrack = samplePoseAtRouteOffset(tram, graph, -ARTICULATED_BELLOWS_OFFSET_METERS);
  const rearTrack = samplePoseAtRouteOffset(tram, graph, -ARTICULATED_END_CAR_OFFSET_METERS);

  return {
    frontCar: sampleSectionOnTerrain(frontTrack, elevationGrid, 3.4, false),
    frontBellows: sampleSectionOnTerrain(frontBellowsTrack, elevationGrid, 1.0, false),
    centerCar: sampleSectionOnTerrain(centerTrack, elevationGrid, 3.0, false),
    rearBellows: sampleSectionOnTerrain(rearBellowsTrack, elevationGrid, 1.0, false),
    // Rear cab end-car points opposite (+PI) so its aerodynamic cab faces the trailing end
    rearCar: sampleSectionOnTerrain(rearTrack, elevationGrid, 3.4, true),
  };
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
