import { type TrackGraph, collectPhysicalStopPlatforms } from '../track/trackGraph';
import type { ArticulatedTramPose } from '../vehicles/tramArticulation';
import { type GeraTramModelId, getTramModelDefinition } from '../vehicles/tramCatalog';

export type PassengerState =
  | 'walking_to_wait'
  | 'waiting'
  | 'yielding'
  | 'boarding'
  | 'exiting';

export type TramBoardingExchangePhase = 'none' | 'alighting' | 'boarding' | 'complete';

export interface StationPlatformModel {
  readonly id: string;
  readonly name: string;
  readonly stopIds: string[];
  readonly originX: number;
  readonly originZ: number;
  readonly headingRad: number;
  readonly sideSign: 1 | -1;
  /** Unit forward vector along track */
  readonly fx: number;
  /** Unit forward Z along track */
  readonly fz: number;
  /** Unit lateral vector pointing from track centerline onto platform */
  readonly rx: number;
  /** Unit lateral Z pointing from track centerline onto platform */
  readonly rz: number;
  /** Major interchange hubs get longer platforms (44 m vs 36 m) and higher commuter density */
  readonly isHub: boolean;
  readonly halfLengthMeters: number;
  spawnCooldownSeconds: number;
}

export interface StationPassengerAgent {
  readonly id: number;
  readonly platformId: string;
  state: PassengerState;
  /** Local coordinate along platform length (-9..+9 m on slab) */
  alongMeters: number;
  /** Local lateral distance from track centerline (1.45..3.45 m on platform slab; ~0.55 m inside tram) */
  lateralMeters: number;
  targetAlongMeters: number;
  targetLateralMeters: number;
  /** Secondary waypoint for exiting passengers (step out onto platform, then stroll off station) */
  exitFinalAlongMeters: number;
  exitFinalLateralMeters: number;
  exitStage: 0 | 1;
  /** World X/Z derived cleanly from platform frame */
  x: number;
  z: number;
  /** Facing yaw in radians (0 = +Z) */
  facingRad: number;
  /** Walking animation phase in radians */
  walkPhase: number;
  /** True while actively stepping */
  isMoving: boolean;
  /** Walking speed in m/s */
  walkSpeedMps: number;
  /** Visual height scale (0.90..1.08) */
  readonly heightScale: number;
  /** Clothing palette index */
  readonly coatColorIndex: number;
  /** Skin/hair tone palette index */
  readonly skinToneIndex: number;
  /** 0..1 smooth platform elevation factor (1 on slab, 0 on adjacent sidewalk) */
  platformSurfaceFactor: number;
  /** Assigned tram ID when exiting or boarding */
  tramId: string | null;
  /** Delay before starting to board so commuters file in naturally */
  boardingDelaySeconds: number;
  /** True once passenger has cleared the doorway threshold onto platform */
  clearedDoorway: boolean;
}

export interface PassengerTramQuery {
  readonly id: string;
  readonly modelId: GeraTramModelId;
  readonly inService: boolean;
  readonly speedMps: number;
  readonly doorState: 'closed' | 'opening' | 'open' | 'closing';
  readonly doorOpenProgress: number;
  readonly activeDoorSide: 'right' | 'left' | 'both' | null;
  readonly passengerCount: number;
  readonly passengerCapacity: number;
  readonly x: number;
  readonly z: number;
  readonly articulatedPose: ArticulatedTramPose;
}

export interface PassengerCountDeltaEvent {
  readonly tramId: string;
  /** -1 when one person exits onto platform, +1 when one person boards into tram */
  readonly delta: -1 | 1;
}

interface DoorAnchorLocal {
  readonly alongMeters: number;
}

interface TramStopExchange {
  readonly tramId: string;
  readonly platformId: string;
  readonly doors: readonly DoorAnchorLocal[];
  phase: 'alighting' | 'boarding' | 'complete';
  plannedExitCount: number;
  exitsSpawned: number;
  exitSpawnTimerSeconds: number;
  boardingAssigned: boolean;
  elapsedSeconds: number;
  /** Counts how many visible passengers boarded/exited in this session */
  exitedCount: number;
  boardedCount: number;
}

const PLATFORM_INNER_EDGE_LATERAL = 1.44;
const PLATFORM_OUTER_EDGE_LATERAL = 3.78;
const DOOR_THRESHOLD_LATERAL = 1.24;
const TRAM_INTERIOR_LATERAL = 0.52;
const EXIT_CLEAR_LATERAL = 2.05;
const STOP_MATCH_RADIUS_METERS = 22.0;

const HUB_KEYWORDS = [
  'heinrichstraße',
  'heinrichstrasse',
  'hauptbahnhof',
  'arcaden',
  'puschkinplatz',
  'lusan',
  'bieblach',
  'zwötzen',
  'zwoetzen',
];

function seededHash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Pure-TypeScript deterministic station passenger simulation for Gera Tram Simulator:
 * - Populates every Gera tram platform with waiting commuters who arrive naturally over time
 * - Enforces strict German transit etiquette: EXITING passengers ALWAYS leave the tram first
 *   while waiting passengers yield on the platform; BOARDING only begins once every exiting
 *   passenger has stepped clear of the doorways
 * - Works identically in Automatic Network Mode and Manual Driver Mode
 */
export class StationPassengerSimulation {
  public readonly platforms: StationPlatformModel[] = [];
  public readonly passengers: StationPassengerAgent[] = [];

  private readonly platformById = new Map<string, StationPlatformModel>();
  private readonly activeExchanges = new Map<string, TramStopExchange>();
  /** Tracks which platform a tram already completed an exchange at (cleared once tram departs) */
  private readonly completedPlatformByTram = new Map<string, string>();
  private nextPassengerId = 1;
  private rngStep = 17;

  public constructor(graph: TrackGraph) {
    // Use the shared directional platform list so every double-track station gets
    // both opposite-direction platforms matching trackRenderer.ts and googleMaps3dOverlay.ts
    for (const physical of collectPhysicalStopPlatforms(graph)) {
      const { stop, stopIds, pose, sideSign, fx, fz, rx, rz } = physical;
      const lowerName = stop.name.toLowerCase();
      const isHub = HUB_KEYWORDS.some((kw) => lowerName.includes(kw));
      const platformLength = stop.platformLengthMeters ?? (isHub ? 44.0 : 36.0);

      const platform: StationPlatformModel = {
        id: `plat_${stop.id}`,
        name: stop.name,
        stopIds: [...stopIds],
        originX: pose.x,
        originZ: pose.z,
        headingRad: pose.headingRad,
        sideSign,
        fx,
        fz,
        rx,
        rz,
        isHub,
        halfLengthMeters: Math.max(12.0, platformLength * 0.5 - 0.8),
        spawnCooldownSeconds: 4 + seededHash01(this.platforms.length * 3.7 + 1.1) * 10,
      };
      this.platforms.push(platform);
      this.platformById.set(platform.id, platform);
    }

    // Seed initial waiting commuters at every station
    for (let i = 0; i < this.platforms.length; i++) {
      const plat = this.platforms[i]!;
      const initialCount = plat.isHub
        ? 5 + Math.floor(seededHash01(i * 5.3 + 2.7) * 5) // 5..9 at hubs
        : 2 + Math.floor(seededHash01(i * 4.1 + 9.2) * 4); // 2..5 at regular stops
      for (let k = 0; k < initialCount; k++) {
        this.spawnWaitingPassenger(plat, false);
      }
    }
  }

  public getTramExchangePhase(tramId: string): TramBoardingExchangePhase {
    const ex = this.activeExchanges.get(tramId);
    if (!ex) return 'none';
    return ex.phase;
  }

  /**
   * Returns true while a tram still has people actively exiting or boarding so automatic
   * trams keep their doors open until the exit-then-enter sequence completes cleanly.
   */
  public isTramExchangeBusy(tramId: string): boolean {
    const ex = this.activeExchanges.get(tramId);
    if (!ex) return false;
    return ex.phase === 'alighting' || ex.phase === 'boarding';
  }

  public getWaitingCountOnPlatform(platformId: string): number {
    let count = 0;
    for (const p of this.passengers) {
      if (
        p.platformId === platformId &&
        (p.state === 'waiting' || p.state === 'yielding' || p.state === 'walking_to_wait')
      ) {
        count++;
      }
    }
    return count;
  }

  public getCountsByState(): Record<PassengerState, number> {
    const out: Record<PassengerState, number> = {
      walking_to_wait: 0,
      waiting: 0,
      yielding: 0,
      boarding: 0,
      exiting: 0,
    };
    for (const p of this.passengers) {
      out[p.state]++;
    }
    return out;
  }

  /**
   * Advances station commuter arrivals, strict exit-before-enter door exchanges, and
   * pedestrian locomotion. Returns per-passenger count deltas for live tram occupancy updates.
   */
  public step(
    simDeltaSeconds: number,
    trams: readonly PassengerTramQuery[],
    demandMultiplier = 1.0,
  ): PassengerCountDeltaEvent[] {
    const dt = clamp(simDeltaSeconds, 0, 0.25);
    const deltaEvents: PassengerCountDeltaEvent[] = [];
    if (dt <= 0) return deltaEvents;

    // 1. Gradually replenish waiting commuters at stations so platforms stay lively
    for (const plat of this.platforms) {
      plat.spawnCooldownSeconds -= dt * Math.max(0.45, demandMultiplier);
      if (plat.spawnCooldownSeconds <= 0) {
        const cap = plat.isHub ? 12 : 7;
        const waiting = this.getWaitingCountOnPlatform(plat.id);
        if (waiting < cap) {
          this.spawnWaitingPassenger(plat, true);
        }
        plat.spawnCooldownSeconds = (plat.isHub ? 7.5 : 13.0) + this.nextRand() * 9.0;
      }
    }

    // 2. Match open stopped trams to platforms & manage strict exit-before-enter exchange sessions
    const activeTramIds = new Set<string>();
    for (const tram of trams) {
      if (!tram.inService) continue;
      activeTramIds.add(tram.id);

      const tramHeadingRad = tram.articulatedPose.modulePoses[0]?.headingRad;
      const nearestPlat = this.findNearestPlatformForTram(tram.x, tram.z, tramHeadingRad);
      const completedPlatId = this.completedPlatformByTram.get(tram.id);
      if (completedPlatId && (!nearestPlat || nearestPlat.id !== completedPlatId)) {
        // Tram departed that stop — ready for the next station!
        this.completedPlatformByTram.delete(tram.id);
      }

      const doorsReady =
        tram.doorState === 'open' &&
        tram.doorOpenProgress >= 0.65 &&
        tram.speedMps <= 0.18 &&
        nearestPlat !== null;

      if (!doorsReady) {
        // If doors closed mid-exchange, cancel boarding safely (waiting passengers step back)
        const existing = this.activeExchanges.get(tram.id);
        if (existing) {
          this.abortOrCloseExchange(existing);
          this.activeExchanges.delete(tram.id);
        }
        continue;
      }

      // Doors are open at nearestPlat!
      let exchange = this.activeExchanges.get(tram.id);
      if (!exchange && completedPlatId !== nearestPlat.id) {
        exchange = this.startExchangeSession(tram, nearestPlat, demandMultiplier);
        this.activeExchanges.set(tram.id, exchange);
      }

      if (exchange) {
        this.stepExchangeSession(exchange, tram, nearestPlat, dt, deltaEvents);
        if (exchange.phase === 'complete') {
          this.completedPlatformByTram.set(tram.id, exchange.platformId);
          this.activeExchanges.delete(tram.id);
        }
      }
    }

    // Clean up any exchange belonging to a tram that went out of service
    for (const [tid, ex] of this.activeExchanges.entries()) {
      if (!activeTramIds.has(tid)) {
        this.abortOrCloseExchange(ex);
        this.activeExchanges.delete(tid);
      }
    }

    // 3. Move all pedestrian agents smoothly along their platform frames
    for (let i = this.passengers.length - 1; i >= 0; i--) {
      const p = this.passengers[i]!;
      const plat = this.platformById.get(p.platformId);
      if (!plat) {
        this.passengers.splice(i, 1);
        continue;
      }

      if (p.state === 'boarding') {
        if (p.boardingDelaySeconds > 0) {
          p.boardingDelaySeconds -= dt;
          p.isMoving = false;
          this.syncPassengerWorldPosition(p, plat, true);
          continue;
        }
      }

      const dAlong = p.targetAlongMeters - p.alongMeters;
      const dLat = p.targetLateralMeters - p.lateralMeters;
      const dist = Math.hypot(dAlong, dLat);

      if (dist > 0.05) {
        const stepDist = Math.min(dist, p.walkSpeedMps * dt);
        p.alongMeters += (dAlong / dist) * stepDist;
        p.lateralMeters += (dLat / dist) * stepDist;
        p.isMoving = true;
        p.walkPhase += stepDist * 4.4;

        // World movement vector for natural facing direction
        const wx = plat.fx * (dAlong / dist) + plat.rx * (dLat / dist);
        const wz = plat.fz * (dAlong / dist) + plat.rz * (dLat / dist);
        p.facingRad = Math.atan2(wx, wz);
      } else {
        p.alongMeters = p.targetAlongMeters;
        p.lateralMeters = p.targetLateralMeters;
        p.isMoving = false;

        if (p.state === 'walking_to_wait') {
          p.state = 'waiting';
          // Face toward the tram track
          p.facingRad = Math.atan2(-plat.rx, -plat.rz);
        } else if (p.state === 'waiting' || p.state === 'yielding') {
          p.facingRad = Math.atan2(-plat.rx, -plat.rz);
        } else if (p.state === 'exiting') {
          if (p.exitStage === 0) {
            // Reached clear platform spot: now turn and stroll away off the platform
            p.clearedDoorway = true;
            p.exitStage = 1;
            p.targetAlongMeters = p.exitFinalAlongMeters;
            p.targetLateralMeters = p.exitFinalLateralMeters;
          } else {
            // Walked off the station cleanly -> despawn
            this.passengers.splice(i, 1);
            continue;
          }
        } else if (p.state === 'boarding') {
          // Stepped fully into the tram doorway vestibule -> boarded!
          if (p.tramId) {
            const ex = this.activeExchanges.get(p.tramId);
            if (ex) ex.boardedCount++;
            deltaEvents.push({ tramId: p.tramId, delta: 1 });
          }
          this.passengers.splice(i, 1);
          continue;
        }
      }

      // Mark exiting passenger clear of the doorway as soon as they step far enough onto the platform
      if (p.state === 'exiting' && !p.clearedDoorway && p.lateralMeters >= EXIT_CLEAR_LATERAL) {
        p.clearedDoorway = true;
      }

      this.syncPassengerWorldPosition(p, plat, false);
    }

    return deltaEvents;
  }

  public getPlatformSideForTram(
    x: number,
    z: number,
    headingRad: number,
  ): 'right' | 'left' | null {
    const plat = this.findNearestPlatformForTram(x, z, headingRad);
    if (!plat) return null;
    return plat.sideSign < 0 ? 'left' : 'right';
  }

  private findNearestPlatformForTram(
    x: number,
    z: number,
    headingRad?: number,
  ): StationPlatformModel | null {
    const hasHeading = headingRad !== undefined && Number.isFinite(headingRad);
    const tramFx = hasHeading ? Math.sin(headingRad!) : 0;
    const tramFz = hasHeading ? Math.cos(headingRad!) : 0;

    let best: StationPlatformModel | null = null;
    let bestScore = Infinity;
    for (const plat of this.platforms) {
      const dx = x - plat.originX;
      const dz = z - plat.originZ;
      const d = Math.hypot(dx, dz);
      const maxRadius = Math.max(STOP_MATCH_RADIUS_METERS, plat.halfLengthMeters + 8.0);
      if (d > maxRadius) continue;

      if (hasHeading) {
        // Require directional alignment so a tram NEVER matches the opposite-direction
        // platform across the opposing track (which caused people to exit out the wrong side!)
        const dot = plat.fx * tramFx + plat.fz * tramFz;
        if (dot < 0.35) continue;
        // Also ensure the tram is actually on THIS platform's track laterally (not the parallel track!)
        const along = Math.abs(dx * plat.fx + dz * plat.fz);
        const lateral = Math.abs(dx * plat.rx + dz * plat.rz);
        if (along > plat.halfLengthMeters + 6.0 || lateral > 3.2) continue;
        const score = lateral * 4.0 + along * 0.25;
        if (score < bestScore) {
          bestScore = score;
          best = plat;
        }
      } else if (d < bestScore) {
        bestScore = d;
        best = plat;
      }
    }
    return best;
  }

  private computeTramDoorAnchorsOnPlatform(
    tram: PassengerTramQuery,
    plat: StationPlatformModel,
  ): DoorAnchorLocal[] {
    const modelDef = getTramModelDefinition(tram.modelId);
    const doors: DoorAnchorLocal[] = [];

    const count = Math.min(modelDef.modules.length, tram.articulatedPose.modulePoses.length);
    for (let i = 0; i < count; i++) {
      const mod = modelDef.modules[i]!;
      if (!mod.isCarBody) continue;
      const pose = tram.articulatedPose.modulePoses[i]!;
      const dx = pose.x - plat.originX;
      const dz = pose.z - plat.originZ;
      const along = dx * plat.fx + dz * plat.fz;
      // Keep doorways that actually overlap the full station platform (36 m / 44 m)
      if (along >= -plat.halfLengthMeters - 2.0 && along <= plat.halfLengthMeters + 2.0) {
        doors.push({ alongMeters: clamp(along, -plat.halfLengthMeters + 0.8, plat.halfLengthMeters - 0.8) });
      }
    }

    if (doors.length === 0) {
      // Fallback: two central doorways aligned with the platform
      doors.push({ alongMeters: -2.4 }, { alongMeters: 2.4 });
    }
    return doors;
  }

  private startExchangeSession(
    tram: PassengerTramQuery,
    plat: StationPlatformModel,
    demandMultiplier: number,
  ): TramStopExchange {
    const doors = this.computeTramDoorAnchorsOnPlatform(tram, plat);

    // Choose realistic visible exiting passenger count (always capped by actual passengers onboard)
    const rawExit = Math.round(
      ((plat.isHub ? 3 : 2) + this.nextRand() * (plat.isHub ? 4 : 2.5)) *
        clamp(demandMultiplier, 0.6, 1.4),
    );
    const plannedExitCount = Math.min(tram.passengerCount, Math.max(0, rawExit));

    // Tell nearby waiting passengers to yield slightly aside from the active doorways
    if (plannedExitCount > 0) {
      this.makeWaitingPassengersYieldForDoors(plat, doors);
    }

    return {
      tramId: tram.id,
      platformId: plat.id,
      doors,
      phase: plannedExitCount > 0 ? 'alighting' : 'boarding',
      plannedExitCount,
      exitsSpawned: 0,
      exitSpawnTimerSeconds: 0.08,
      boardingAssigned: false,
      elapsedSeconds: 0,
      exitedCount: 0,
      boardedCount: 0,
    };
  }

  private makeWaitingPassengersYieldForDoors(
    plat: StationPlatformModel,
    doors: readonly DoorAnchorLocal[],
  ): void {
    for (const p of this.passengers) {
      if (p.platformId !== plat.id || p.state !== 'waiting') continue;
      // Find closest doorway along platform
      let nearestDoor = doors[0]!;
      let minDist = Math.abs(p.alongMeters - nearestDoor.alongMeters);
      for (let i = 1; i < doors.length; i++) {
        const d = Math.abs(p.alongMeters - doors[i]!.alongMeters);
        if (d < minDist) {
          minDist = d;
          nearestDoor = doors[i]!;
        }
      }
      // If standing directly in front of a doorway, step slightly aside & back to let riders exit first!
      if (minDist < 1.35 || p.lateralMeters < 2.25) {
        p.state = 'yielding';
        const sideDir = p.alongMeters >= nearestDoor.alongMeters ? 1 : -1;
        p.targetAlongMeters = clamp(
          nearestDoor.alongMeters + sideDir * (1.45 + this.nextRand() * 0.65),
          -plat.halfLengthMeters + 0.6,
          plat.halfLengthMeters - 0.6,
        );
        p.targetLateralMeters = clamp(2.45 + this.nextRand() * 0.65, 2.3, PLATFORM_OUTER_EDGE_LATERAL - 0.15);
      }
    }
  }

  private stepExchangeSession(
    ex: TramStopExchange,
    tram: PassengerTramQuery,
    plat: StationPlatformModel,
    dt: number,
    deltaEvents: PassengerCountDeltaEvent[],
  ): void {
    ex.elapsedSeconds += dt;

    // --- PHASE 1: STRICT ALIGHTING (EXITING FIRST!) ---
    if (ex.phase === 'alighting') {
      if (ex.exitsSpawned < ex.plannedExitCount) {
        ex.exitSpawnTimerSeconds -= dt;
        if (ex.exitSpawnTimerSeconds <= 0) {
          const door = ex.doors[ex.exitsSpawned % ex.doors.length]!;
          this.spawnExitingPassenger(plat, tram.id, door);
          ex.exitsSpawned++;
          ex.exitedCount++;
          deltaEvents.push({ tramId: tram.id, delta: -1 });
          ex.exitSpawnTimerSeconds = 0.34 + this.nextRand() * 0.14;
        }
      }

      // Check whether ANY exiting passenger for this tram is still inside or right in front of the doors
      let anyStillClearingDoor = false;
      for (const p of this.passengers) {
        if (p.tramId === tram.id && p.state === 'exiting' && !p.clearedDoorway) {
          anyStillClearingDoor = true;
          break;
        }
      }

      // STRICT RULE: Only transition to 'boarding' once EVERY exiting passenger has spawned AND cleared!
      if (ex.exitsSpawned >= ex.plannedExitCount && !anyStillClearingDoor) {
        ex.phase = 'boarding';
      }
      return;
    }

    // --- PHASE 2: BOARDING (ONLY AFTER ALL EXITING RIDERS HAVE CLEARED!) ---
    if (ex.phase === 'boarding') {
      if (!ex.boardingAssigned) {
        ex.boardingAssigned = true;
        this.assignWaitingPassengersToBoard(ex, tram, plat);
      }

      let anyStillBoarding = false;
      for (const p of this.passengers) {
        if (p.tramId === tram.id && p.state === 'boarding') {
          anyStillBoarding = true;
          break;
        }
      }

      if (!anyStillBoarding || ex.elapsedSeconds > 11.5) {
        ex.phase = 'complete';
      }
    }
  }

  private assignWaitingPassengersToBoard(
    ex: TramStopExchange,
    tram: PassengerTramQuery,
    plat: StationPlatformModel,
  ): void {
    const freeCapacity = Math.max(0, tram.passengerCapacity - tram.passengerCount);
    if (freeCapacity <= 0) return;

    const candidates = this.passengers.filter(
      (p) =>
        p.platformId === plat.id &&
        (p.state === 'waiting' || p.state === 'yielding' || p.state === 'walking_to_wait'),
    );

    if (candidates.length === 0) return;

    // Usually 65–100% of waiting commuters board this tram (leave 0–2 waiting for another line at hubs)
    const leaveBehind = plat.isHub && candidates.length > 3 ? 1 + Math.floor(this.nextRand() * 2) : 0;
    const maxToBoard = Math.min(freeCapacity, Math.max(1, candidates.length - leaveBehind));

    // Per-door stagger counters so commuters queue cleanly through each doorway
    const doorQueueCounts = new Array<number>(ex.doors.length).fill(0);

    for (let i = 0; i < maxToBoard; i++) {
      const p = candidates[i]!;
      // Pick the doorway closest to this passenger
      let bestDoorIdx = 0;
      let bestDist = Infinity;
      for (let d = 0; d < ex.doors.length; d++) {
        const dist = Math.abs(p.alongMeters - ex.doors[d]!.alongMeters);
        if (dist < bestDist) {
          bestDist = dist;
          bestDoorIdx = d;
        }
      }

      const door = ex.doors[bestDoorIdx]!;
      const slotInDoorQueue = doorQueueCounts[bestDoorIdx]!;
      doorQueueCounts[bestDoorIdx] = slotInDoorQueue + 1;

      p.state = 'boarding';
      p.tramId = tram.id;
      p.boardingDelaySeconds = slotInDoorQueue * 0.28;
      p.targetAlongMeters = door.alongMeters + (this.nextRand() - 0.5) * 0.28;
      p.targetLateralMeters = TRAM_INTERIOR_LATERAL;
    }
  }

  private abortOrCloseExchange(ex: TramStopExchange): void {
    const plat = this.platformById.get(ex.platformId);
    for (const p of this.passengers) {
      if (p.tramId === ex.tramId && p.state === 'boarding') {
        if (p.lateralMeters < DOOR_THRESHOLD_LATERAL) {
          // Already stepping inside the vestibule: let them finish stepping in quickly
          continue;
        }
        // Safely step back onto waiting zone when doors close early
        p.state = 'waiting';
        p.tramId = null;
        p.boardingDelaySeconds = 0;
        p.targetLateralMeters = clamp(2.4 + this.nextRand() * 0.65, 2.2, PLATFORM_OUTER_EDGE_LATERAL - 0.2);
        if (plat) {
          p.facingRad = Math.atan2(-plat.rx, -plat.rz);
        }
      }
    }
  }

  private spawnWaitingPassenger(plat: StationPlatformModel, walkInFromOutside: boolean): void {
    // Cluster commuters naturally across the central 75% of the full 36–44 m platform
    const waitAlong = (this.nextRand() * 2 - 1) * (plat.halfLengthMeters * 0.72);
    const waitLateral = 2.35 + this.nextRand() * 1.1;

    const startAlong = walkInFromOutside
      ? waitAlong + (this.nextRand() > 0.5 ? 1 : -1) * (2.5 + this.nextRand() * 3.0)
      : waitAlong;
    const startLateral = walkInFromOutside ? PLATFORM_OUTER_EDGE_LATERAL + 1.8 + this.nextRand() * 1.4 : waitLateral;

    const p: StationPassengerAgent = {
      id: this.nextPassengerId++,
      platformId: plat.id,
      state: walkInFromOutside ? 'walking_to_wait' : 'waiting',
      alongMeters: startAlong,
      lateralMeters: startLateral,
      targetAlongMeters: waitAlong,
      targetLateralMeters: waitLateral,
      exitFinalAlongMeters: waitAlong,
      exitFinalLateralMeters: startLateral,
      exitStage: 0,
      x: 0,
      z: 0,
      facingRad: Math.atan2(-plat.rx, -plat.rz),
      walkPhase: this.nextRand() * Math.PI * 2,
      isMoving: walkInFromOutside,
      walkSpeedMps: 1.18 + this.nextRand() * 0.36,
      heightScale: 0.91 + this.nextRand() * 0.16,
      coatColorIndex: Math.floor(this.nextRand() * 12),
      skinToneIndex: Math.floor(this.nextRand() * 5),
      platformSurfaceFactor: walkInFromOutside ? 0 : 1,
      tramId: null,
      boardingDelaySeconds: 0,
      clearedDoorway: false,
    };

    this.syncPassengerWorldPosition(p, plat, true);
    this.passengers.push(p);
  }

  private spawnExitingPassenger(
    plat: StationPlatformModel,
    tramId: string,
    door: DoorAnchorLocal,
  ): void {
    const startAlong = door.alongMeters + (this.nextRand() - 0.5) * 0.25;
    const stepOutAlong = startAlong + (this.nextRand() - 0.5) * 0.55;
    const stepOutLateral = 2.25 + this.nextRand() * 0.45;

    // After clearing the doorway, stroll toward the back/ends of the platform and leave
    const exitDir = this.nextRand() > 0.5 ? 1 : -1;
    const finalAlong = clamp(
      stepOutAlong + exitDir * (4.0 + this.nextRand() * 5.0),
      -plat.halfLengthMeters - 4.0,
      plat.halfLengthMeters + 4.0,
    );
    const finalLateral = PLATFORM_OUTER_EDGE_LATERAL + 2.2 + this.nextRand() * 2.4;

    const p: StationPassengerAgent = {
      id: this.nextPassengerId++,
      platformId: plat.id,
      state: 'exiting',
      alongMeters: startAlong,
      lateralMeters: TRAM_INTERIOR_LATERAL + 0.15,
      targetAlongMeters: stepOutAlong,
      targetLateralMeters: stepOutLateral,
      exitFinalAlongMeters: finalAlong,
      exitFinalLateralMeters: finalLateral,
      exitStage: 0,
      x: 0,
      z: 0,
      facingRad: Math.atan2(plat.rx, plat.rz),
      walkPhase: this.nextRand() * Math.PI * 2,
      isMoving: true,
      walkSpeedMps: 1.32 + this.nextRand() * 0.34,
      heightScale: 0.91 + this.nextRand() * 0.16,
      coatColorIndex: Math.floor(this.nextRand() * 12),
      skinToneIndex: Math.floor(this.nextRand() * 5),
      platformSurfaceFactor: 1,
      tramId,
      boardingDelaySeconds: 0,
      clearedDoorway: false,
    };

    this.syncPassengerWorldPosition(p, plat, true);
    this.passengers.push(p);
  }

  private syncPassengerWorldPosition(
    p: StationPassengerAgent,
    plat: StationPlatformModel,
    keepFacing: boolean,
  ): void {
    p.x = plat.originX + plat.fx * p.alongMeters + plat.rx * p.lateralMeters;
    p.z = plat.originZ + plat.fz * p.alongMeters + plat.rz * p.lateralMeters;

    // Smooth platform curb step-down outside the concrete platform slab
    const onLat =
      p.lateralMeters <= PLATFORM_OUTER_EDGE_LATERAL && p.lateralMeters >= PLATFORM_INNER_EDGE_LATERAL - 0.9;
    const onAlong = Math.abs(p.alongMeters) <= plat.halfLengthMeters + 0.8;
    if (onLat && onAlong) {
      p.platformSurfaceFactor = 1;
    } else {
      const overLat = Math.max(0, p.lateralMeters - PLATFORM_OUTER_EDGE_LATERAL);
      const overAlong = Math.max(0, Math.abs(p.alongMeters) - (plat.halfLengthMeters + 0.8));
      const over = Math.max(overLat, overAlong);
      p.platformSurfaceFactor = clamp(1 - over / 0.6, 0, 1);
    }

    if (!keepFacing && !p.isMoving && (p.state === 'waiting' || p.state === 'yielding')) {
      p.facingRad = Math.atan2(-plat.rx, -plat.rz);
    }
  }

  private nextRand(): number {
    this.rngStep++;
    return seededHash01(this.rngStep * 1.6180339887);
  }
}
