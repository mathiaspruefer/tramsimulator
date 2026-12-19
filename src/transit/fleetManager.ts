import type { SavedTramStateV1 } from '../saveLoad/saveGameSchema';
import { BlockReservationService } from '../track/blockReservation';
import type { PrototypeRouteSpec, TrackGraph, TrackPose } from '../track/trackGraph';
import {
  type CabSignalLookahead,
  type TramApproachQuery,
  TramSignalController,
} from '../track/tramSignalSystem';
import {
  type ServiceDayType,
  getPassengerDemandMultiplier,
  isPeakReinforcementWindow,
} from './serviceCalendar';
import { type ElevationGrid, createFlatElevationGrid } from '../world/elevationGrid';
import {
  type ArticulatedTramPose,
  sampleArticulatedTramPose,
  stepDoorOpenProgress,
} from '../vehicles/tramArticulation';
import {
  type GeraTramModelId,
  getTramModelDefinition,
} from '../vehicles/tramCatalog';
import {
  TRAM_COLLISION_CONTACT_METERS,
  type TramCollisionEvent,
  type TramCollisionHull,
  buildTramCollisionHull,
  checkTramHullCollision,
  findSameTrackAheadBumperDistanceMeters,
} from '../vehicles/tramCollisionSystem';
import {
  type ManualDriveInput,
  type TramVehicleState,
  createTramStateOnRoute,
  stepTramKinematics,
} from '../vehicles/tramKinematics';
import {
  type PrototypeTripState,
  type TripStatusSnapshot,
  createPrototypeTrip,
  getTripStatusSnapshot,
  updatePrototypeTrip,
} from './prototypeTripController';
import {
  type PassengerTramQuery,
  StationPassengerSimulation,
} from './stationPassengerSimulation';

export interface FleetTramUnit {
  readonly id: string;
  readonly displayName: string;
  readonly lineNumber: string;
  readonly lineColor: string;
  readonly route: PrototypeRouteSpec;
  readonly isPeakReinforcement: boolean;
  modelId: GeraTramModelId;
  readonly tram: TramVehicleState;
  readonly trip: PrototypeTripState;
  inService: boolean;
  lastPose: TrackPose;
  articulatedPose: ArticulatedTramPose;
  doorOpenProgress: number;
  currentLocalY: number;
  currentElevationMetersNhn: number;
  currentPitchRad: number;
  currentGradePercent: number;
  blockedByTramId: string | null;
  aheadSignal: CabSignalLookahead;
  spadWarningActive: boolean;
  collidedWithTramId: string | null;
  collidedWithDisplayName: string | null;
  lastCollisionEvent: TramCollisionEvent | null;
}

export interface FleetSpawnSpec {
  readonly id: string;
  readonly displayName: string;
  readonly routeId: string;
  /** Initial route segment index (or fraction 0..1 of route segments) */
  readonly startSegmentFraction: number;
  /** True for Weekday peak-hour short-turn reinforcement runs (e.g. Line 3 Lusan/Brüte) */
  readonly peakOnly?: boolean;
  /** Real-life Gera GVB tram model assigned to this vehicle */
  readonly modelId: GeraTramModelId;
}

/**
 * Default Gera fleet spanning all three real GVB lines (1, 2, and 3) in both directions,
 * plus 2 Weekday peak-hour Line 3 short-turn reinforcements (Bieblach-Ost ↔ Lusan/Brüte),
 * using authentic real-life GVB rolling stock (Stadler TINA 43.9 m, NGT8G 27.6 m,
 * Tatra KTNF8 26.6 m, and Tatra KT4DMC Doppeltraktion 38.0 m).
 */
export const DEFAULT_GERA_FLEET_SPECS: readonly FleetSpawnSpec[] = [
  { id: 'tram_101', displayName: 'Bahn 101', routeId: 'line1_untermhaus_zwoetzen', startSegmentFraction: 0.36, modelId: 'ngt8g' },
  { id: 'tram_102', displayName: 'Bahn 102', routeId: 'line1_zwoetzen_untermhaus', startSegmentFraction: 0.42, modelId: 'ngt8g' },
  { id: 'tram_201', displayName: 'Bahn 201', routeId: 'line2_zwoetzen_lusan', startSegmentFraction: 0.1, modelId: 'tatra_ktnf8' },
  { id: 'tram_202', displayName: 'Bahn 202', routeId: 'line2_lusan_zwoetzen', startSegmentFraction: 0.2, modelId: 'tatra_ktnf8' },
  { id: 'tram_301', displayName: 'Bahn 301', routeId: 'line3_bieblach_lusan', startSegmentFraction: 0.42, modelId: 'stadler_tina' },
  { id: 'tram_302', displayName: 'Bahn 302', routeId: 'line3_lusan_bieblach', startSegmentFraction: 0.44, modelId: 'stadler_tina' },
  {
    id: 'tram_303e',
    displayName: 'Bahn 303E',
    routeId: 'line3_bieblach_bruete',
    startSegmentFraction: 0.22,
    peakOnly: true,
    modelId: 'tatra_kt4d_double',
  },
  {
    id: 'tram_304e',
    displayName: 'Bahn 304E',
    routeId: 'line3_bruete_bieblach',
    startSegmentFraction: 0.62,
    peakOnly: true,
    modelId: 'tatra_kt4d_double',
  },
];

export class FleetManager {
  public readonly graph: TrackGraph;
  public readonly elevationGrid: ElevationGrid;
  public readonly reservations: BlockReservationService;
  public readonly signals: TramSignalController;
  public readonly stationPassengers: StationPassengerSimulation;
  public readonly units: FleetTramUnit[] = [];
  private readonly unitById = new Map<string, FleetTramUnit>();
  public selectedTramId: string;

  public constructor(
    graph: TrackGraph,
    startTimeOfDaySeconds: number,
    specs: readonly FleetSpawnSpec[] = DEFAULT_GERA_FLEET_SPECS,
    elevationGrid: ElevationGrid = createFlatElevationGrid(),
    initialDayType: ServiceDayType = 'weekday',
  ) {
    this.graph = graph;
    this.elevationGrid = elevationGrid;
    this.reservations = new BlockReservationService();
    this.signals = new TramSignalController(graph);
    this.stationPassengers = new StationPassengerSimulation(graph);
    const initialPeakActive = isPeakReinforcementWindow(startTimeOfDaySeconds, initialDayType);

    for (const spec of specs) {
      const route = graph.getPrototypeRoute(spec.routeId);
      if (!route || route.segmentIds.length === 0) {
        continue;
      }

      const modelDef = getTramModelDefinition(spec.modelId);
      const tram = createTramStateOnRoute(
        spec.id,
        route.segmentIds,
        modelDef.vehicleSpec,
        true,
      );
      const startSegIdx = Math.max(
        0,
        Math.min(route.segmentIds.length - 1, Math.floor(route.segmentIds.length * spec.startSegmentFraction)),
      );
      tram.routeSegmentIndex = startSegIdx;
      tram.segmentId = route.segmentIds[startSegIdx]!;
      tram.distanceAlongSegmentMeters = 0;

      const trip = createPrototypeTrip(
        `trip_${spec.id}`,
        route,
        graph,
        startTimeOfDaySeconds,
        true,
      );

      // Advance trip nextStopIndex past stops behind initial spawn segment
      const segOrder = new Map(route.segmentIds.map((sid, idx) => [sid, idx]));
      let nextIdx = 0;
      for (let i = 0; i < trip.stops.length; i++) {
        const stSegIdx = segOrder.get(trip.stops[i]!.segmentId) ?? 0;
        if (stSegIdx < startSegIdx) {
          trip.stops[i]!.served = true;
          nextIdx = Math.min(trip.stops.length - 1, i + 1);
        }
      }
      trip.nextStopIndex = nextIdx;

      const isPeakReinforcement = Boolean(spec.peakOnly || route.peakOnly);
      const inService = !isPeakReinforcement || initialPeakActive;

      const currentSeg = graph.getSegment(tram.segmentId)!;
      if (inService) {
        this.reservations.claimCurrentBlock(tram.id, currentSeg);
      }
      const initialPose = stepTramKinematics(tram, graph, 0);
      const initialArticulated = sampleArticulatedTramPose(tram, graph, this.elevationGrid, modelDef);
      const slope = this.elevationGrid.sampleSlopeAlongHeading(
        initialPose.x,
        initialPose.z,
        initialPose.headingRad,
      );

      const unit: FleetTramUnit = {
        id: spec.id,
        displayName: spec.displayName,
        lineNumber: route.lineNumber,
        lineColor: route.lineColor ?? '#f78a21',
        route,
        isPeakReinforcement,
        modelId: modelDef.id,
        tram,
        trip,
        inService,
        lastPose: initialPose,
        articulatedPose: initialArticulated,
        doorOpenProgress: 0,
        currentLocalY: slope.localYMeters,
        currentElevationMetersNhn: slope.elevationMetersNhn,
        currentPitchRad: slope.pitchRad,
        currentGradePercent: Math.round(slope.gradeRatio * 1000) / 10,
        blockedByTramId: null,
        aheadSignal: {
          signalId: null,
          aspect: 'F1',
          distanceMeters: null,
          requestActive: false,
          label: 'F1 FREI',
        },
        spadWarningActive: false,
        collidedWithTramId: null,
        collidedWithDisplayName: null,
        lastCollisionEvent: null,
      };

      this.units.push(unit);
      this.unitById.set(unit.id, unit);
    }

    if (this.units.length === 0) {
      throw new Error('FleetManager spawned zero trams — check route IDs in track dataset.');
    }

    this.selectedTramId = this.units[0]!.id;
  }

  public getUnit(id: string): FleetTramUnit | undefined {
    return this.unitById.get(id);
  }

  public getSelectedUnit(): FleetTramUnit {
    return this.unitById.get(this.selectedTramId) ?? this.units[0]!;
  }

  public selectTram(id: string): FleetTramUnit | undefined {
    const unit = this.unitById.get(id);
    if (unit) {
      this.selectedTramId = unit.id;
    }
    return unit;
  }

  /**
   * Hot-swaps a tram's rolling stock model live (e.g. from Driver Mode),
   * updating kinematics spec, passenger capacity, and articulated multi-car pose immediately.
   */
  public setUnitModel(tramId: string, modelId: GeraTramModelId): FleetTramUnit | undefined {
    const unit = this.unitById.get(tramId);
    if (!unit) return undefined;
    const nextDef = getTramModelDefinition(modelId);
    unit.modelId = nextDef.id;
    (unit.tram as { spec: typeof nextDef.vehicleSpec }).spec = nextDef.vehicleSpec;
    unit.tram.passengerCount = Math.min(unit.tram.passengerCount, nextDef.vehicleSpec.passengerCapacity);
    unit.articulatedPose = sampleArticulatedTramPose(unit.tram, this.graph, this.elevationGrid, nextDef);
    return unit;
  }

  public getTripSnapshot(unit: FleetTramUnit): TripStatusSnapshot {
    return getTripStatusSnapshot(unit.trip, unit.tram, this.graph);
  }

  public getActiveUnitCount(): number {
    let active = 0;
    for (const u of this.units) {
      if (u.inService) active++;
    }
    return active;
  }

  public captureTramSaveStates(): SavedTramStateV1[] {
    return this.units.map((u) => ({
      id: u.id,
      routeSegmentIndex: u.tram.routeSegmentIndex,
      segmentId: u.tram.segmentId,
      distanceAlongSegmentMeters: u.tram.distanceAlongSegmentMeters,
      direction: u.tram.direction,
      speedMps: u.tram.speedMps,
      passengerCount: u.tram.passengerCount,
      nextStopIndex: u.trip.nextStopIndex,
      servedStopFlags: u.trip.stops.map((s) => s.served),
    }));
  }

  public restoreTramSaveStates(savedTrams: readonly SavedTramStateV1[]): void {
    this.reservations.clearAll();
    for (const saved of savedTrams) {
      const unit = this.unitById.get(saved.id);
      if (!unit) continue;
      const seg = this.graph.getSegment(saved.segmentId);
      if (!seg) continue;

      unit.tram.routeSegmentIndex = Math.max(
        0,
        Math.min(unit.tram.routeSegmentIds.length - 1, saved.routeSegmentIndex),
      );
      unit.tram.segmentId = saved.segmentId;
      unit.tram.distanceAlongSegmentMeters = Math.max(
        0,
        Math.min(seg.lengthMeters, saved.distanceAlongSegmentMeters),
      );
      unit.tram.direction = saved.direction;
      unit.tram.speedMps = Math.max(0, saved.speedMps);
      unit.tram.passengerCount = Math.max(
        0,
        Math.min(unit.tram.spec.passengerCapacity, saved.passengerCount),
      );
      unit.tram.doorState = 'closed';
      unit.tram.activeDoorSide = null;
      unit.trip.dwellPhase = 'en_route';
      unit.trip.nextStopIndex = Math.max(
        0,
        Math.min(Math.max(0, unit.trip.stops.length - 1), saved.nextStopIndex),
      );
      for (let i = 0; i < unit.trip.stops.length; i++) {
        unit.trip.stops[i]!.served = Boolean(saved.servedStopFlags[i]);
      }

      if (unit.inService) {
        this.reservations.claimCurrentBlock(unit.tram.id, seg);
      }
      unit.lastPose = stepTramKinematics(unit.tram, this.graph, 0);
      unit.articulatedPose = sampleArticulatedTramPose(
        unit.tram,
        this.graph,
        this.elevationGrid,
        getTramModelDefinition(unit.modelId),
      );
      unit.doorOpenProgress = 0;
      const slope = this.elevationGrid.sampleSlopeAlongHeading(
        unit.lastPose.x,
        unit.lastPose.z,
        unit.lastPose.headingRad,
      );
      unit.currentLocalY = slope.localYMeters;
      unit.currentElevationMetersNhn = slope.elevationMetersNhn;
      unit.currentPitchRad = slope.pitchRad;
      unit.currentGradePercent = Math.round(slope.gradeRatio * 1000) / 10;
    }
  }

  /**
   * Deterministically advances all active trams in the fleet with exclusive block
   * reservations, switch locking, peak-hour reinforcement scheduling, real terrain
   * grade physics, and automatic deadlock breaking.
   */
  public step(
    simTimeOfDaySeconds: number,
    simDeltaSeconds: number,
    manualInputForSelected?: ManualDriveInput,
    serviceDayType: ServiceDayType = 'weekday',
  ): void {
    const currentBlockByTram = new Map<string, string>();
    const demandMultiplier = getPassengerDemandMultiplier(simTimeOfDaySeconds, serviceDayType);
    const peakActive = isPeakReinforcementWindow(simTimeOfDaySeconds, serviceDayType);

    // Update German BOStrab trackside signal aspects from block locks, traffic-light phases & approaching trams
    const approachQueries: TramApproachQuery[] = [];
    for (const u of this.units) {
      if (!u.inService) continue;
      const nIdx = u.tram.routeSegmentIndex + 1;
      const nSegId =
        nIdx < u.tram.routeSegmentIds.length
          ? u.tram.routeSegmentIds[nIdx] ?? null
          : u.tram.loopRoute
            ? u.tram.routeSegmentIds[0] ?? null
            : null;
      approachQueries.push({
        tramId: u.id,
        segmentId: u.tram.segmentId,
        distanceAlongSegMeters: u.tram.distanceAlongSegmentMeters,
        nextSegmentId: nSegId,
      });
    }
    this.signals.step(simTimeOfDaySeconds, this.reservations, approachQueries);

    // Build initial physical multi-car collision hulls for all active trams before stepping
    const hullsByTramId = new Map<string, TramCollisionHull>();
    for (const u of this.units) {
      u.lastCollisionEvent = null;
      if (!u.inService) continue;
      hullsByTramId.set(
        u.id,
        buildTramCollisionHull(u.id, u.displayName, u.modelId, u.articulatedPose),
      );
    }

    for (const unit of this.units) {
      const currSeg = this.graph.getSegment(unit.tram.segmentId);
      if (!currSeg) continue;

      const isManualSelected =
        unit.id === this.selectedTramId && unit.tram.operatingMode === 'manual';

      // Peak-hour Line 3 Lusan/Brüte reinforcements stand down outside Weekday rush hours
      // unless actively being driven manually by the player.
      if (unit.isPeakReinforcement) {
        const shouldServe = peakActive || isManualSelected;
        if (!shouldServe) {
          if (unit.inService) {
            unit.inService = false;
            unit.tram.speedMps = 0;
            unit.tram.doorState = 'closed';
            unit.blockedByTramId = null;
            this.reservations.releaseUnusedForTram(unit.tram.id, new Set(), new Set());
          }
          continue;
        }
        if (!unit.inService) {
          unit.inService = true;
        }
      }

      this.reservations.claimCurrentBlock(unit.tram.id, currSeg);
      currentBlockByTram.set(unit.tram.id, currSeg.blockId);

      // Look ahead to the next segment along this tram's route
      const nextRouteIdx = unit.tram.routeSegmentIndex + 1;
      const nextSegId =
        nextRouteIdx < unit.tram.routeSegmentIds.length
          ? unit.tram.routeSegmentIds[nextRouteIdx]
          : unit.tram.loopRoute
            ? unit.tram.routeSegmentIds[0]
            : undefined;
      const nextSeg = nextSegId ? this.graph.getSegment(nextSegId) : undefined;

      let blockedAheadMeters: number | null = null;
      const keepBlocks = new Set<string>([currSeg.blockId]);
      const keepSwitches = new Set<string>();

      const remainingOnCurr = Math.max(0, currSeg.lengthMeters - unit.tram.distanceAlongSegmentMeters);

      if (nextSeg && unit.tram.direction === 'forward' && remainingOnCurr <= 85) {
        const res = this.reservations.tryReserveNextSegment(unit.tram.id, nextSeg, this.graph);
        if (res.granted) {
          keepBlocks.add(nextSeg.blockId);
          const entryNode = this.graph.getNode(nextSeg.startNodeId);
          if (entryNode?.kind === 'switch') {
            keepSwitches.add(entryNode.id);
          }
          unit.blockedByTramId = null;
        } else {
          blockedAheadMeters = remainingOnCurr;
          unit.blockedByTramId = res.blockingTramId;
        }
      } else {
        unit.blockedByTramId = null;
      }

      this.reservations.releaseUnusedForTram(unit.tram.id, keepBlocks, keepSwitches);

      // Evaluate BOStrab trackside signal ahead of this tram
      const prevRouteSegIdx = unit.tram.routeSegmentIndex;
      const prevDistAlong = unit.tram.distanceAlongSegmentMeters;
      const prevSegId = unit.tram.segmentId;
      const prevSpeedMps = unit.tram.speedMps;
      const prevPose = unit.lastPose;
      const prevArticulatedPose = unit.articulatedPose;
      const preHull =
        hullsByTramId.get(unit.id) ??
        buildTramCollisionHull(unit.id, unit.displayName, unit.modelId, prevArticulatedPose);
      const otherHulls: TramCollisionHull[] = [];
      for (const [otherId, hull] of hullsByTramId.entries()) {
        if (otherId !== unit.id) otherHulls.push(hull);
      }

      // Automatic AI trams also respect physical bumper distance to any tram (incl. manual player tram) on the same track
      if (!isManualSelected && otherHulls.length > 0) {
        const leadMod = unit.articulatedPose.modulePoses[0];
        if (leadMod) {
          const travelHeading =
            unit.tram.direction === 'forward' ? leadMod.headingRad : leadMod.headingRad + Math.PI;
          const aheadObj = findSameTrackAheadBumperDistanceMeters(
            preHull,
            leadMod.x,
            leadMod.z,
            travelHeading,
            otherHulls,
          );
          if (aheadObj) {
            const safeDist = Math.max(0, aheadObj.distanceMeters - 4.5);
            blockedAheadMeters =
              blockedAheadMeters !== null ? Math.min(blockedAheadMeters, safeDist) : safeDist;
            unit.blockedByTramId = aheadObj.blockingTramId;
          }
        }
      }

      unit.aheadSignal = this.signals.queryAheadSignal(
        unit.tram.segmentId,
        unit.tram.distanceAlongSegmentMeters,
        nextSegId ?? null,
      );
      if (!unit.tram.emergencyBrakeActive) {
        unit.spadWarningActive = false;
      }
      if (
        !isManualSelected &&
        unit.tram.direction === 'forward' &&
        unit.aheadSignal.aspect === 'F0' &&
        unit.aheadSignal.distanceMeters !== null &&
        unit.aheadSignal.distanceMeters <= 75
      ) {
        blockedAheadMeters =
          blockedAheadMeters !== null
            ? Math.min(blockedAheadMeters, unit.aheadSignal.distanceMeters)
            : unit.aheadSignal.distanceMeters;
      }

      updatePrototypeTrip(
        unit.trip,
        unit.tram,
        this.graph,
        simTimeOfDaySeconds,
        simDeltaSeconds,
        demandMultiplier,
        this.stationPassengers.isTramExchangeBusy(unit.id),
      );

      const preSlope = this.elevationGrid.sampleSlopeAlongHeading(
        unit.lastPose.x,
        unit.lastPose.z,
        unit.lastPose.headingRad,
      );
      const signedGradeRatio =
        unit.tram.direction === 'forward' ? preSlope.gradeRatio : -preSlope.gradeRatio;

      const modelDef = getTramModelDefinition(unit.modelId);
      const steppedPose = stepTramKinematics(
        unit.tram,
        this.graph,
        simDeltaSeconds,
        isManualSelected ? manualInputForSelected : undefined,
        blockedAheadMeters,
        signedGradeRatio,
      );
      const steppedArticulated = sampleArticulatedTramPose(
        unit.tram,
        this.graph,
        this.elevationGrid,
        modelDef,
      );

      // Physical Tram-to-Tram Collision Enforcement (a tram can NEVER pass through another on the same track!)
      const postHull = buildTramCollisionHull(
        unit.id,
        unit.displayName,
        unit.modelId,
        steppedArticulated,
      );
      const preCheck = checkTramHullCollision(preHull, otherHulls);
      const postCheck = checkTramHullCollision(postHull, otherHulls);

      const movedCloserIntoOverlap =
        postCheck.colliding &&
        (!preCheck.colliding ||
          postCheck.minCenterlineDistanceMeters <= preCheck.minCenterlineDistanceMeters + 0.015);

      if (movedCloserIntoOverlap && simDeltaSeconds > 0) {
        // Binary-search back to exact non-overlapping bumper contact (or revert cleanly if already touching)
        let resolvedPose = prevPose;
        let resolvedArticulated = prevArticulatedPose;
        let resolvedRouteIdx = prevRouteSegIdx;
        let resolvedSegId = prevSegId;
        let resolvedDist = prevDistAlong;

        if (!preCheck.colliding) {
          let lo = 0;
          let hi = 1;
          for (let iter = 0; iter < 6; iter++) {
            const mid = (lo + hi) * 0.5;
            unit.tram.routeSegmentIndex = prevRouteSegIdx;
            unit.tram.segmentId = prevSegId;
            unit.tram.distanceAlongSegmentMeters = prevDistAlong;
            unit.tram.speedMps = prevSpeedMps;
            const testPose = stepTramKinematics(
              unit.tram,
              this.graph,
              simDeltaSeconds * mid,
              isManualSelected ? manualInputForSelected : undefined,
              blockedAheadMeters,
              signedGradeRatio,
            );
            const testArt = sampleArticulatedTramPose(
              unit.tram,
              this.graph,
              this.elevationGrid,
              modelDef,
            );
            const testHull = buildTramCollisionHull(unit.id, unit.displayName, unit.modelId, testArt);
            if (checkTramHullCollision(testHull, otherHulls).colliding) {
              hi = mid;
            } else {
              lo = mid;
              resolvedPose = testPose;
              resolvedArticulated = testArt;
              resolvedRouteIdx = unit.tram.routeSegmentIndex;
              resolvedSegId = unit.tram.segmentId;
              resolvedDist = unit.tram.distanceAlongSegmentMeters;
            }
          }
        }

        unit.tram.routeSegmentIndex = resolvedRouteIdx;
        unit.tram.segmentId = resolvedSegId;
        unit.tram.distanceAlongSegmentMeters = resolvedDist;
        unit.tram.speedMps = 0;
        unit.tram.signalState = 'collision';
        unit.lastPose = resolvedPose;
        unit.articulatedPose = resolvedArticulated;
        unit.collidedWithTramId = postCheck.otherTramId;
        unit.collidedWithDisplayName = postCheck.otherDisplayName;

        const impactSpeed = Math.max(prevSpeedMps, unit.tram.speedMps);
        if (impactSpeed > 0.35 && postCheck.otherTramId) {
          const hardImpact = impactSpeed > 1.1;
          if (isManualSelected && hardImpact) {
            unit.tram.emergencyBrakeActive = true;
          }
          unit.lastCollisionEvent = {
            tramId: unit.id,
            otherTramId: postCheck.otherTramId,
            otherDisplayName: postCheck.otherDisplayName ?? postCheck.otherTramId,
            impactSpeedMps: impactSpeed,
            hardImpact,
          };
        }
        hullsByTramId.set(
          unit.id,
          buildTramCollisionHull(unit.id, unit.displayName, unit.modelId, unit.articulatedPose),
        );
      } else {
        unit.lastPose = steppedPose;
        unit.articulatedPose = steppedArticulated;
        hullsByTramId.set(unit.id, postHull);
        if (
          !postCheck.colliding &&
          postCheck.minCenterlineDistanceMeters > TRAM_COLLISION_CONTACT_METERS + 0.35
        ) {
          unit.collidedWithTramId = null;
          unit.collidedWithDisplayName = null;
        }
      }

      // Driver Mode SPAD protection (Zwangsbremsung): crossing an active F0 Halt signal at speed latches E-brake!
      if (isManualSelected && unit.tram.direction === 'forward' && unit.tram.speedMps > 1.2) {
        const sigOnPrev = this.signals.getSignalOnSegment(prevSegId);
        if (sigOnPrev && sigOnPrev.aspect === 'F0') {
          const crossedSameSeg =
            unit.tram.segmentId === prevSegId &&
            prevDistAlong < sigOnPrev.post.distanceAlongSegMeters &&
            unit.tram.distanceAlongSegmentMeters >= sigOnPrev.post.distanceAlongSegMeters;
          const crossedIntoNextSeg =
            unit.tram.segmentId !== prevSegId &&
            prevDistAlong < sigOnPrev.post.distanceAlongSegMeters;
          if (crossedSameSeg || crossedIntoNextSeg) {
            unit.tram.emergencyBrakeActive = true;
            unit.spadWarningActive = true;
          }
        }
      }
      unit.doorOpenProgress = stepDoorOpenProgress(
        unit.doorOpenProgress,
        unit.tram.doorState,
        Math.max(0.016, simDeltaSeconds),
      );

      const postSlope = this.elevationGrid.sampleSlopeAlongHeading(
        unit.lastPose.x,
        unit.lastPose.z,
        unit.lastPose.headingRad,
      );
      unit.currentLocalY = postSlope.localYMeters;
      unit.currentElevationMetersNhn = postSlope.elevationMetersNhn;
      unit.currentPitchRad = postSlope.pitchRad;
      unit.currentGradePercent = Math.round(postSlope.gradeRatio * 1000) / 10;

      // Re-claim post-step segment in case tram crossed a segment boundary
      const postSeg = this.graph.getSegment(unit.tram.segmentId);
      if (postSeg) {
        this.reservations.claimCurrentBlock(unit.tram.id, postSeg);
      }
    }

    this.reservations.resolveDeadlocks(currentBlockByTram);

    // Step station passengers (waiting, strict exit-before-enter, boarding) and sync live tram occupancy
    const passengerQueries: PassengerTramQuery[] = this.units.map((u) => ({
      id: u.id,
      modelId: u.modelId,
      inService: u.inService,
      speedMps: u.tram.speedMps,
      doorState: u.tram.doorState,
      doorOpenProgress: u.doorOpenProgress,
      activeDoorSide: u.tram.activeDoorSide,
      passengerCount: u.tram.passengerCount,
      passengerCapacity: u.tram.spec.passengerCapacity,
      x: u.lastPose.x,
      z: u.lastPose.z,
      articulatedPose: u.articulatedPose,
    }));
    const countDeltas = this.stationPassengers.step(simDeltaSeconds, passengerQueries, demandMultiplier);
    for (const ev of countDeltas) {
      const targetUnit = this.unitById.get(ev.tramId);
      if (targetUnit) {
        targetUnit.tram.passengerCount = Math.max(
          0,
          Math.min(targetUnit.tram.spec.passengerCapacity, targetUnit.tram.passengerCount + ev.delta),
        );
      }
    }
  }
}
