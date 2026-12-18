import {
  type TrackDirection,
  type TrackGraph,
  type TrackPose,
  sampleSegmentPose,
} from '../track/trackGraph';

export type TramOperatingMode = 'automatic' | 'manual' | 'stopped' | 'disabled';
export type TramDoorState = 'closed' | 'opening' | 'open' | 'closing';

export interface TramVehicleSpec {
  readonly id: string;
  readonly modelName: string;
  readonly lengthMeters: number;
  readonly maxSpeedMps: number;
  readonly accelerationMps2: number;
  readonly serviceBrakeMps2: number;
  readonly emergencyBrakeMps2: number;
  readonly passengerCapacity: number;
}

export interface TramVehicleState {
  readonly id: string;
  readonly spec: TramVehicleSpec;
  readonly routeSegmentIds: readonly string[];
  routeSegmentIndex: number;
  segmentId: string;
  distanceAlongSegmentMeters: number;
  direction: TrackDirection;
  speedMps: number;
  targetSpeedMps: number;
  operatingMode: TramOperatingMode;
  doorState: TramDoorState;
  passengerCount: number;
  loopRoute: boolean;
}

/**
 * [Placeholder] Representative metre-gauge European articulated tram kinematics.
 */
export const DEFAULT_PLACEHOLDER_TRAM_SPEC: TramVehicleSpec = {
  id: 'gera_placeholder_gt6_like',
  modelName: 'Gera Placeholder Articulated Tram',
  lengthMeters: 22.8,
  maxSpeedMps: 13.89, // 50 km/h
  accelerationMps2: 1.15,
  serviceBrakeMps2: 1.4,
  emergencyBrakeMps2: 2.8,
  passengerCapacity: 145,
};

export function createTramStateOnRoute(
  id: string,
  routeSegmentIds: readonly string[],
  spec: TramVehicleSpec = DEFAULT_PLACEHOLDER_TRAM_SPEC,
  loopRoute = true,
): TramVehicleState {
  if (routeSegmentIds.length === 0) {
    throw new Error('Cannot spawn tram on an empty route.');
  }

  return {
    id,
    spec,
    routeSegmentIds,
    routeSegmentIndex: 0,
    segmentId: routeSegmentIds[0]!,
    distanceAlongSegmentMeters: 0,
    direction: 'forward',
    speedMps: 0,
    targetSpeedMps: spec.maxSpeedMps,
    operatingMode: 'automatic',
    doorState: 'closed',
    passengerCount: 0,
    loopRoute,
  };
}

/**
 * Computes safe stopping distance in meters from current speed using service or emergency braking.
 */
export function computeStoppingDistanceMeters(speedMps: number, decelerationMps2: number): number {
  if (speedMps <= 0) {
    return 0;
  }
  if (decelerationMps2 <= 0) {
    throw new RangeError('decelerationMps2 must be positive.');
  }
  return (speedMps * speedMps) / (2 * decelerationMps2);
}

/**
 * Computes remaining distance in meters from current tram position to the end of the route.
 */
export function computeRemainingRouteDistanceMeters(
  tram: TramVehicleState,
  graph: TrackGraph,
): number {
  const currentSeg = graph.getSegment(tram.segmentId);
  if (!currentSeg) {
    return 0;
  }
  let remaining = Math.max(0, currentSeg.lengthMeters - tram.distanceAlongSegmentMeters);
  for (let i = tram.routeSegmentIndex + 1; i < tram.routeSegmentIds.length; i++) {
    const seg = graph.getSegment(tram.routeSegmentIds[i]!);
    if (seg) {
      remaining += seg.lengthMeters;
    }
  }
  return remaining;
}

/**
 * Advances tram kinematics along the directed track graph using elapsed simulation time.
 * Keeps position strictly locked to segment distance (zero off-rail drift).
 */
export function stepTramKinematics(
  tram: TramVehicleState,
  graph: TrackGraph,
  simDeltaSeconds: number,
): TrackPose {
  const currentSeg = graph.getSegment(tram.segmentId);
  if (!currentSeg) {
    throw new Error(`Tram ${tram.id} references missing TrackSegment ${tram.segmentId}`);
  }

  if (simDeltaSeconds > 0 && tram.operatingMode !== 'disabled') {
    // Respect both vehicle max speed and active segment speed limit
    let effectiveTargetSpeed = Math.min(
      tram.targetSpeedMps,
      tram.spec.maxSpeedMps,
      currentSeg.maxSpeedMps,
    );

    // Door interlock: tram cannot move while doors are not closed
    if (tram.doorState !== 'closed' || tram.operatingMode === 'stopped') {
      effectiveTargetSpeed = 0;
    }

    // Look ahead to upcoming segment speed limit or non-looping route terminus
    if (!tram.loopRoute) {
      const remainingToEnd = computeRemainingRouteDistanceMeters(tram, graph);
      const safeStopDist = computeStoppingDistanceMeters(
        tram.speedMps,
        tram.spec.serviceBrakeMps2,
      );
      if (remainingToEnd <= safeStopDist + 1.5) {
        effectiveTargetSpeed = 0;
      }
    }

    // Smooth acceleration / service braking toward effectiveTargetSpeed
    if (tram.speedMps < effectiveTargetSpeed) {
      tram.speedMps = Math.min(
        effectiveTargetSpeed,
        tram.speedMps + tram.spec.accelerationMps2 * simDeltaSeconds,
      );
    } else if (tram.speedMps > effectiveTargetSpeed) {
      tram.speedMps = Math.max(
        effectiveTargetSpeed,
        tram.speedMps - tram.spec.serviceBrakeMps2 * simDeltaSeconds,
      );
    }

    // Advance distance along current segment and hand off across segment boundaries
    let advanceMeters = tram.speedMps * simDeltaSeconds;
    let activeSeg = currentSeg;

    while (advanceMeters > 0) {
      const remainingOnSeg = activeSeg.lengthMeters - tram.distanceAlongSegmentMeters;
      if (advanceMeters < remainingOnSeg) {
        tram.distanceAlongSegmentMeters += advanceMeters;
        advanceMeters = 0;
      } else {
        advanceMeters -= remainingOnSeg;
        const nextRouteIdx = tram.routeSegmentIndex + 1;
        if (nextRouteIdx < tram.routeSegmentIds.length) {
          const nextSegId = tram.routeSegmentIds[nextRouteIdx]!;
          const nextSeg = graph.getSegment(nextSegId);
          if (!nextSeg) {
            tram.distanceAlongSegmentMeters = activeSeg.lengthMeters;
            tram.speedMps = 0;
            break;
          }
          tram.routeSegmentIndex = nextRouteIdx;
          tram.segmentId = nextSegId;
          tram.distanceAlongSegmentMeters = 0;
          activeSeg = nextSeg;
        } else if (tram.loopRoute) {
          // Prototype M3 continuous corridor patrol loop: restart cleanly at start of route
          const firstSegId = tram.routeSegmentIds[0]!;
          const firstSeg = graph.getSegment(firstSegId);
          if (!firstSeg) {
            tram.speedMps = 0;
            break;
          }
          tram.routeSegmentIndex = 0;
          tram.segmentId = firstSegId;
          tram.distanceAlongSegmentMeters = 0;
          activeSeg = firstSeg;
        } else {
          tram.distanceAlongSegmentMeters = activeSeg.lengthMeters;
          tram.speedMps = 0;
          advanceMeters = 0;
        }
      }
    }
  }

  const finalSeg = graph.getSegment(tram.segmentId) ?? currentSeg;
  return sampleSegmentPose(finalSeg, tram.distanceAlongSegmentMeters, tram.direction);
}
