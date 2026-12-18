import {
  type TrackDirection,
  type TrackGraph,
  type TrackPose,
  sampleSegmentPose,
} from '../track/trackGraph';

export type TramOperatingMode = 'automatic' | 'manual' | 'stopped' | 'disabled';
export type TramDoorState = 'closed' | 'opening' | 'open' | 'closing';
export type TramSignalState =
  | 'clear'
  | 'stop_approaching'
  | 'signal_red'
  | 'door_interlock'
  | 'emergency_brake'
  | 'terminus_stop';

export interface ManualDriveInput {
  /** 0..1 manual traction lever */
  readonly throttle: number;
  /** 0..1 service brake lever */
  readonly serviceBrake: number;
  /** Latched emergency brake */
  readonly emergencyBrake: boolean;
}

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
  activeDoorSide: 'right' | 'left' | 'both' | null;
  signalState: TramSignalState;
  emergencyBrakeActive: boolean;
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
    activeDoorSide: null,
    signalState: 'clear',
    emergencyBrakeActive: false,
    passengerCount: 18,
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
 * Computes cumulative distance in meters from the start of routeSegmentIds[0]
 * to the tram's current rail position.
 */
export function computeRouteDistanceMeters(tram: TramVehicleState, graph: TrackGraph): number {
  let dist = 0;
  for (let i = 0; i < tram.routeSegmentIndex; i++) {
    const seg = graph.getSegment(tram.routeSegmentIds[i]!);
    if (seg) {
      dist += seg.lengthMeters;
    }
  }
  return dist + tram.distanceAlongSegmentMeters;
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
 * Safely toggles forward/reverse travel direction only when fully stopped and doors closed.
 */
export function tryToggleTramDirection(tram: TramVehicleState): boolean {
  if (tram.speedMps > 0.05 || tram.doorState !== 'closed') {
    return false;
  }
  tram.direction = tram.direction === 'forward' ? 'backward' : 'forward';
  return true;
}

/**
 * Advances tram kinematics along the directed track graph using elapsed simulation time.
 * Supports both automatic speed tracking and manual throttle/service/emergency braking,
 * forward/reverse rail-locked movement, speed-limit compliance, and door interlocks.
 */
export function stepTramKinematics(
  tram: TramVehicleState,
  graph: TrackGraph,
  simDeltaSeconds: number,
  manualInput?: ManualDriveInput,
  blockedAheadMeters: number | null = null,
  trackGradeRatio = 0,
): TrackPose {
  const currentSeg = graph.getSegment(tram.segmentId);
  if (!currentSeg) {
    throw new Error(`Tram ${tram.id} references missing TrackSegment ${tram.segmentId}`);
  }

  const speedLimitMps = Math.min(tram.spec.maxSpeedMps, currentSeg.maxSpeedMps);
  // Real slope gravitational resistance along direction of travel (clamped so trams safely conquer Gera hills)
  const gradeAccelMps2 = Math.max(-0.5, Math.min(0.5, -9.81 * trackGradeRatio * 0.5));

  if (simDeltaSeconds > 0 && tram.operatingMode !== 'disabled') {
    const doorsBlocked = tram.doorState !== 'closed';
    const emergencyActive =
      tram.emergencyBrakeActive || (tram.operatingMode === 'manual' && Boolean(manualInput?.emergencyBrake));

    if (emergencyActive) {
      tram.emergencyBrakeActive = true;
      tram.signalState = 'emergency_brake';
      tram.speedMps = Math.max(0, tram.speedMps - tram.spec.emergencyBrakeMps2 * simDeltaSeconds);
    } else if (doorsBlocked) {
      tram.signalState = 'door_interlock';
      tram.speedMps = Math.max(0, tram.speedMps - tram.spec.serviceBrakeMps2 * simDeltaSeconds);
    } else if (tram.operatingMode === 'manual') {
      const throttle = Math.max(0, Math.min(1, manualInput?.throttle ?? 0));
      const serviceBrake = Math.max(0, Math.min(1, manualInput?.serviceBrake ?? 0));
      const blockStopGuard =
        blockedAheadMeters !== null &&
        blockedAheadMeters <= computeStoppingDistanceMeters(tram.speedMps, tram.spec.serviceBrakeMps2) + 6;
      tram.signalState = blockedAheadMeters !== null ? 'signal_red' : 'clear';

      if (blockStopGuard) {
        // Automatic train protection stops manual tram safely before an occupied exclusive block
        tram.speedMps = Math.max(0, tram.speedMps - tram.spec.serviceBrakeMps2 * simDeltaSeconds);
      } else if (serviceBrake > 0) {
        tram.speedMps = Math.max(
          0,
          tram.speedMps - tram.spec.serviceBrakeMps2 * serviceBrake * simDeltaSeconds,
        );
      } else if (throttle > 0) {
        if (tram.speedMps < speedLimitMps) {
          const effAccel = Math.max(0.25, tram.spec.accelerationMps2 * throttle + gradeAccelMps2);
          tram.speedMps = Math.min(
            speedLimitMps,
            tram.speedMps + effAccel * simDeltaSeconds,
          );
        } else {
          // Gently enforce track speed limit if entering a slower zone
          tram.speedMps = Math.max(
            speedLimitMps,
            tram.speedMps - tram.spec.serviceBrakeMps2 * simDeltaSeconds,
          );
        }
      } else {
        // Gentle rolling resistance + terrain slope coasting
        const coastNetAccel =
          tram.speedMps > speedLimitMps ? -tram.spec.serviceBrakeMps2 : -0.12 + gradeAccelMps2;
        tram.speedMps = Math.max(
          0,
          Math.min(speedLimitMps, tram.speedMps + coastNetAccel * simDeltaSeconds),
        );
      }
    } else {
      // Automatic or stopped mode
      let effectiveTargetSpeed = Math.min(tram.targetSpeedMps, speedLimitMps);
      if (tram.operatingMode === 'stopped') {
        effectiveTargetSpeed = 0;
      }

      if (blockedAheadMeters !== null) {
        const safeStopDist = computeStoppingDistanceMeters(
          tram.speedMps,
          tram.spec.serviceBrakeMps2,
        );
        if (blockedAheadMeters <= safeStopDist + 8) {
          effectiveTargetSpeed = 0;
          tram.signalState = 'signal_red';
        }
      }

      if (!tram.loopRoute && tram.direction === 'forward') {
        const remainingToEnd = computeRemainingRouteDistanceMeters(tram, graph);
        const safeStopDist = computeStoppingDistanceMeters(
          tram.speedMps,
          tram.spec.serviceBrakeMps2,
        );
        if (remainingToEnd <= safeStopDist + 1.5) {
          effectiveTargetSpeed = 0;
          tram.signalState = 'terminus_stop';
        }
      }

      if (tram.speedMps < effectiveTargetSpeed) {
        const effAccel = Math.max(0.45, tram.spec.accelerationMps2 + gradeAccelMps2);
        tram.speedMps = Math.min(
          effectiveTargetSpeed,
          tram.speedMps + effAccel * simDeltaSeconds,
        );
      } else if (tram.speedMps > effectiveTargetSpeed) {
        tram.speedMps = Math.max(
          effectiveTargetSpeed,
          tram.speedMps - tram.spec.serviceBrakeMps2 * simDeltaSeconds,
        );
      }
    }

    // Advance along active segment strictly locked to rail centerline
    let advanceMeters = tram.speedMps * simDeltaSeconds;
    let activeSeg = currentSeg;

    if (tram.direction === 'forward') {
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
          } else if (tram.loopRoute && tram.operatingMode === 'automatic') {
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
            tram.signalState = 'terminus_stop';
            advanceMeters = 0;
          }
        }
      }
    } else {
      // Reverse rail-locked movement along previous route segments
      while (advanceMeters > 0) {
        if (advanceMeters <= tram.distanceAlongSegmentMeters) {
          tram.distanceAlongSegmentMeters -= advanceMeters;
          advanceMeters = 0;
        } else {
          advanceMeters -= tram.distanceAlongSegmentMeters;
          const prevRouteIdx = tram.routeSegmentIndex - 1;
          if (prevRouteIdx >= 0) {
            const prevSegId = tram.routeSegmentIds[prevRouteIdx]!;
            const prevSeg = graph.getSegment(prevSegId);
            if (!prevSeg) {
              tram.distanceAlongSegmentMeters = 0;
              tram.speedMps = 0;
              break;
            }
            tram.routeSegmentIndex = prevRouteIdx;
            tram.segmentId = prevSegId;
            tram.distanceAlongSegmentMeters = prevSeg.lengthMeters;
            activeSeg = prevSeg;
          } else {
            tram.distanceAlongSegmentMeters = 0;
            tram.speedMps = 0;
            tram.signalState = 'terminus_stop';
            advanceMeters = 0;
          }
        }
      }
    }
  }

  const finalSeg = graph.getSegment(tram.segmentId) ?? currentSeg;
  return sampleSegmentPose(finalSeg, tram.distanceAlongSegmentMeters, 'forward');
}
