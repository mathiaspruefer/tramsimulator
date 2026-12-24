import type { PrototypeRouteSpec, TrackGraph } from '../track/trackGraph';
import {
  type TramVehicleState,
  computeRouteDistanceMeters,
  computeStoppingDistanceMeters,
} from '../vehicles/tramKinematics';

export type DwellPhase = 'en_route' | 'doors_opening' | 'boarding' | 'doors_closing';

export interface ScheduledPrototypeStop {
  readonly stopId: string;
  readonly name: string;
  readonly segmentId: string;
  readonly distanceAlongSegmentMeters: number;
  readonly routeDistanceMeters: number;
  readonly platformSide: 'right' | 'left' | 'both';
  readonly platformLengthMeters?: number;
  readonly x: number;
  readonly z: number;
  /** Clearly labeled prototype schedule arrival time in seconds since midnight */
  readonly plannedArrivalSeconds: number;
  /** Clearly labeled prototype schedule departure time in seconds since midnight */
  readonly plannedDepartureSeconds: number;
  served: boolean;
}

export interface PrototypeTripState {
  readonly tripId: string;
  readonly lineNumber: string;
  readonly routeName: string;
  readonly isPrototypeSchedule: true;
  readonly stops: ScheduledPrototypeStop[];
  nextStopIndex: number;
  dwellPhase: DwellPhase;
  phaseTimerSeconds: number;
  lastPassengerDelta: number;
  currentDelaySeconds: number;
  completedTripsCount: number;
  readonly loopTrip: boolean;
}

export interface TripStatusSnapshot {
  readonly lineNumber: string;
  readonly routeName: string;
  readonly nextStopName: string;
  readonly distanceToNextStopMeters: number;
  readonly dwellPhase: DwellPhase;
  readonly delaySeconds: number;
  readonly isAtPlatform: boolean;
  readonly atStopName: string | null;
  readonly stops: readonly ScheduledPrototypeStop[];
  readonly nextStopIndex: number;
}

const DOOR_TRANSITION_SECONDS = 1.2;
const STOP_DWELL_SECONDS = 5.5;
const AUTO_APPROACH_DECEL_MPS2 = 1.05;
const AUTO_STOP_TOLERANCE_METERS = 2.5;
const MANUAL_PLATFORM_TOLERANCE_METERS = 15.0;

/**
 * Builds a clearly labeled [Prototype Schedule] trip along a verified central Gera route.
 * Not an official GVB timetable — travel intervals are estimated from metric distance and dwell.
 */
export function createPrototypeTrip(
  tripId: string,
  route: PrototypeRouteSpec,
  graph: TrackGraph,
  startTimeOfDaySeconds: number,
  loopTrip = true,
): PrototypeTripState {
  const segStartDistance = new Map<string, number>();
  let cumulative = 0;
  for (const segId of route.segmentIds) {
    segStartDistance.set(segId, cumulative);
    cumulative += graph.getSegment(segId)?.lengthMeters ?? 0;
  }

  const stops: ScheduledPrototypeStop[] = [];
  let prevRouteDist = 0;
  let scheduledClock = startTimeOfDaySeconds;

  for (const stopId of route.stopIds) {
    const stop = graph.getStop(stopId);
    if (!stop) continue;
    const baseDist = segStartDistance.get(stop.segmentId);
    if (baseDist === undefined) continue;

    const routeDist = baseDist + stop.distanceAlongSegmentMeters;
    const travelDist = Math.max(0, routeDist - prevRouteDist);
    // Prototype average commercial speed ~6.2 m/s (~22 km/h) between stops
    const travelSec = stops.length === 0 ? 10 : Math.max(25, Math.round(travelDist / 6.2));
    scheduledClock += travelSec;
    const plannedArrivalSeconds = scheduledClock;
    const plannedDepartureSeconds = plannedArrivalSeconds + Math.round(STOP_DWELL_SECONDS + 2 * DOOR_TRANSITION_SECONDS);
    scheduledClock = plannedDepartureSeconds;
    prevRouteDist = routeDist;

    stops.push({
      stopId: stop.id,
      name: stop.name,
      segmentId: stop.segmentId,
      distanceAlongSegmentMeters: stop.distanceAlongSegmentMeters,
      routeDistanceMeters: routeDist,
      platformSide: stop.platformSide,
      platformLengthMeters: stop.platformLengthMeters,
      x: stop.x,
      z: stop.z,
      plannedArrivalSeconds,
      plannedDepartureSeconds,
      served: false,
    });
  }

  return {
    tripId,
    lineNumber: route.lineNumber,
    routeName: route.name,
    isPrototypeSchedule: true,
    stops,
    nextStopIndex: 0,
    dwellPhase: 'en_route',
    phaseTimerSeconds: 0,
    lastPassengerDelta: 0,
    currentDelaySeconds: 0,
    completedTripsCount: 0,
    loopTrip,
  };
}

function exchangePassengersAtStop(
  tram: TramVehicleState,
  stopIndex: number,
  demandMultiplier = 1.0,
): number {
  const alighting = Math.min(
    tram.passengerCount,
    Math.round((4 + ((stopIndex * 5 + 3) % 11)) * Math.max(0.5, demandMultiplier * 0.85)),
  );
  const boarding = Math.round((6 + ((stopIndex * 7 + 5) % 14)) * demandMultiplier);
  const nextCount = Math.max(
    0,
    Math.min(tram.spec.passengerCapacity, tram.passengerCount - alighting + boarding),
  );
  const delta = nextCount - tram.passengerCount;
  tram.passengerCount = nextCount;
  return delta;
}

/**
 * Updates automatic stop approach, door cycling, passenger boarding/alighting,
 * and schedule adherence — or tracks manual stop servicing in Driver Mode.
 */
export function updatePrototypeTrip(
  trip: PrototypeTripState,
  tram: TramVehicleState,
  graph: TrackGraph,
  simTimeOfDaySeconds: number,
  simDeltaSeconds: number,
  demandMultiplier = 1.0,
  holdDoorsForPassengers = false,
): void {
  if (trip.stops.length === 0) {
    return;
  }

  const tramRouteDist = computeRouteDistanceMeters(tram, graph);
  const targetStop = trip.stops[trip.nextStopIndex];

  if (!targetStop) {
    return;
  }

  const distToStop = targetStop.routeDistanceMeters - tramRouteDist;

  // --- Manual Driver Mode: track stop servicing when player opens doors at a platform ---
  if (tram.operatingMode === 'manual') {
    trip.dwellPhase = tram.doorState === 'open' ? 'boarding' : 'en_route';
    trip.currentDelaySeconds = Math.round(simTimeOfDaySeconds - targetStop.plannedArrivalSeconds);

    const platformTolerance = Math.max(
      MANUAL_PLATFORM_TOLERANCE_METERS,
      (targetStop.platformLengthMeters ?? 36) * 0.5,
    );
    if (
      !targetStop.served &&
      tram.doorState === 'open' &&
      tram.speedMps <= 0.1 &&
      Math.abs(distToStop) <= platformTolerance
    ) {
      targetStop.served = true;
      trip.lastPassengerDelta = exchangePassengersAtStop(tram, trip.nextStopIndex, demandMultiplier);
      if (trip.nextStopIndex < trip.stops.length - 1) {
        trip.nextStopIndex++;
      } else {
        trip.completedTripsCount++;
      }
    }
    return;
  }

  // --- Automatic Mode: smooth braking approach, stop within tolerance, dwell, depart ---
  if (tram.operatingMode !== 'automatic') {
    return;
  }

  if (trip.dwellPhase === 'en_route') {
    // If the tram has already passed the current target stop cleanly (e.g., after manual handoff), advance
    if (distToStop < -AUTO_STOP_TOLERANCE_METERS && tram.speedMps > 0.2) {
      if (trip.nextStopIndex < trip.stops.length - 1) {
        trip.nextStopIndex++;
        return;
      }
    }

    const stoppingDist = computeStoppingDistanceMeters(tram.speedMps, AUTO_APPROACH_DECEL_MPS2);

    if (Math.abs(distToStop) <= AUTO_STOP_TOLERANCE_METERS && tram.speedMps <= 0.25) {
      // Arrived within stop tolerance: halt and begin door opening cycle
      tram.speedMps = 0;
      tram.targetSpeedMps = 0;
      tram.doorState = 'opening';
      tram.activeDoorSide = targetStop.platformSide;
      tram.signalState = 'door_interlock';
      trip.dwellPhase = 'doors_opening';
      trip.phaseTimerSeconds = DOOR_TRANSITION_SECONDS;
      trip.currentDelaySeconds = Math.round(simTimeOfDaySeconds - targetStop.plannedArrivalSeconds);
    } else if (distToStop <= Math.max(stoppingDist + 10, 22) && distToStop > 0) {
      // Smooth braking approach curve
      const approachSpeed = Math.sqrt(Math.max(0, 2 * AUTO_APPROACH_DECEL_MPS2 * Math.max(0, distToStop - 0.5)));
      tram.targetSpeedMps = Math.min(tram.spec.maxSpeedMps, approachSpeed);
      tram.signalState = 'stop_approaching';
    } else {
      tram.targetSpeedMps = tram.spec.maxSpeedMps;
      tram.signalState = 'clear';
    }
    return;
  }

  // Active dwell state machine (doors_opening -> boarding -> doors_closing)
  tram.targetSpeedMps = 0;
  tram.speedMps = 0;
  trip.phaseTimerSeconds -= simDeltaSeconds;

  if (trip.dwellPhase === 'doors_opening' && trip.phaseTimerSeconds <= 0) {
    tram.doorState = 'open';
    trip.dwellPhase = 'boarding';
    trip.phaseTimerSeconds = STOP_DWELL_SECONDS;
    if (!targetStop.served) {
      targetStop.served = true;
      trip.lastPassengerDelta = exchangePassengersAtStop(tram, trip.nextStopIndex, demandMultiplier);
    }
  } else if (
    trip.dwellPhase === 'boarding' &&
    trip.phaseTimerSeconds <= 0 &&
    (!holdDoorsForPassengers || trip.phaseTimerSeconds <= -6.5)
  ) {
    tram.doorState = 'closing';
    trip.dwellPhase = 'doors_closing';
    trip.phaseTimerSeconds = DOOR_TRANSITION_SECONDS;
  } else if (trip.dwellPhase === 'doors_closing' && trip.phaseTimerSeconds <= 0) {
    tram.doorState = 'closed';
    tram.activeDoorSide = null;
    tram.signalState = 'clear';
    trip.dwellPhase = 'en_route';
    trip.currentDelaySeconds = Math.round(simTimeOfDaySeconds - targetStop.plannedDepartureSeconds);

    if (trip.nextStopIndex < trip.stops.length - 1) {
      trip.nextStopIndex++;
      tram.targetSpeedMps = tram.spec.maxSpeedMps;
    } else {
      trip.completedTripsCount++;
      if (trip.loopTrip) {
        // Restart prototype corridor trip cleanly at the first segment
        tram.routeSegmentIndex = 0;
        tram.segmentId = tram.routeSegmentIds[0]!;
        tram.distanceAlongSegmentMeters = 0;
        tram.speedMps = 0;
        tram.targetSpeedMps = tram.spec.maxSpeedMps;
        for (const s of trip.stops) {
          s.served = false;
        }
        trip.nextStopIndex = 0;
      } else {
        tram.operatingMode = 'stopped';
        tram.targetSpeedMps = 0;
        tram.signalState = 'terminus_stop';
      }
    }
  }
}

export function getTripStatusSnapshot(
  trip: PrototypeTripState,
  tram: TramVehicleState,
  graph: TrackGraph,
): TripStatusSnapshot {
  const tramDist = computeRouteDistanceMeters(tram, graph);
  const nextStop = trip.stops[trip.nextStopIndex] ?? trip.stops[trip.stops.length - 1];
  const distToNext = nextStop ? nextStop.routeDistanceMeters - tramDist : 0;

  let atStopName: string | null = null;
  for (const s of trip.stops) {
    const tol = Math.max(MANUAL_PLATFORM_TOLERANCE_METERS, (s.platformLengthMeters ?? 36) * 0.5);
    if (Math.abs(s.routeDistanceMeters - tramDist) <= tol) {
      atStopName = s.name;
      break;
    }
  }

  return {
    lineNumber: trip.lineNumber,
    routeName: trip.routeName,
    nextStopName: nextStop?.name ?? 'Endhaltestelle',
    distanceToNextStopMeters: Math.max(0, distToNext),
    dwellPhase: trip.dwellPhase,
    delaySeconds: trip.currentDelaySeconds,
    isAtPlatform: atStopName !== null,
    atStopName,
    stops: trip.stops,
    nextStopIndex: trip.nextStopIndex,
  };
}
