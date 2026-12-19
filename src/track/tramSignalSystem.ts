import type { BlockReservationService } from './blockReservation';
import { type TrackGraph, sampleSegmentPose } from './trackGraph';

/**
 * Authentic German BOStrab (Straßenbahn-Bau- und Betriebsordnung) tram signal aspects:
 * - F0: Horizontal bar (—)  -> Halt / Stop
 * - F1: Vertical bar   (|)  -> Fahrt geradeaus (Proceed straight)
 * - F2: Left diagonal  (\)  -> Fahrt nach links (Proceed diverging left)
 * - F3: Right diagonal (/)  -> Fahrt nach rechts (Proceed diverging right)
 * - F4: Amber dot      (•)  -> Halt erwarten (Prepare to stop / caution)
 */
export type BostrabAspect = 'F0' | 'F1' | 'F2' | 'F3' | 'F4';

export interface TramSignalPost {
  readonly id: string;
  readonly segmentId: string;
  /** Distance along segmentId where the signal stands (near segment end before junction/block) */
  readonly distanceAlongSegMeters: number;
  readonly protectedNodeId: string;
  readonly protectedBlockId: string | null;
  readonly x: number;
  readonly z: number;
  /** Heading along track direction (radians, +Z = 0, +X = +PI/2) */
  readonly trackHeadingRad: number;
  /** Phase group index (0 or 1) for alternating junction traffic-light control */
  readonly phaseGroup: 0 | 1;
  readonly isJunction: boolean;
}

export interface LiveTramSignalState {
  readonly post: TramSignalPost;
  aspect: BostrabAspect;
  requestActive: boolean;
  /** Remaining seconds until current F0/F1 junction phase flips (for realistic timing) */
  phaseSecondsRemaining: number;
}

export interface CabSignalLookahead {
  readonly signalId: string | null;
  readonly aspect: BostrabAspect;
  readonly distanceMeters: number | null;
  readonly requestActive: boolean;
  readonly label: string;
}

export function formatBostrabLabel(aspect: BostrabAspect): string {
  switch (aspect) {
    case 'F0':
      return 'F0 HALT';
    case 'F1':
      return 'F1 FAHRT';
    case 'F2':
      return 'F2 LINKS';
    case 'F3':
      return 'F3 RECHTS';
    case 'F4':
      return 'F4 HALT ERW.';
  }
}

/**
 * Computes the turn angle (radians, positive = left turn in XZ, negative = right turn)
 * between an incoming track segment and an outgoing track segment at a switch node.
 */
function computeTurnAngleRad(graph: TrackGraph, fromSegId: string, toSegId: string): number {
  const s1 = graph.getSegment(fromSegId);
  const s2 = graph.getSegment(toSegId);
  if (!s1 || !s2) return 0;

  const p1 = sampleSegmentPose(s1, Math.max(0, s1.lengthMeters - 1.5));
  const p2 = sampleSegmentPose(s2, Math.min(s2.lengthMeters, 1.5));
  let diff = p2.headingRad - p1.headingRad;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  // In LH (+X East, +Z North), headingRad = atan2(dx, dz): negative diff = turning left (CCW)
  return -diff;
}

/**
 * Automatically places authentic BOStrab trackside signal masts at Gera's real switch
 * junctions and shared multi-line block entries, neatly offset onto the right curb.
 */
export function buildGeraTramSignals(trackGraph: TrackGraph): TramSignalPost[] {
  const posts: TramSignalPost[] = [];
  const placedCoords: Array<{ x: number; z: number; heading: number }> = [];

  for (const seg of trackGraph.getAllSegments()) {
    if (seg.lengthMeters < 10) continue;
    const toNode = trackGraph.getNode(seg.endNodeId);
    const isJunction = toNode?.kind === 'switch' || toNode?.kind === 'junction';
    const hasBlock = seg.trackType === 'tram_single' || seg.connectedForwardIds.length > 1;
    if (!isJunction && !hasBlock) continue;

    const distAlong = Math.max(2, seg.lengthMeters - 5.5);
    const pose = sampleSegmentPose(seg, distAlong);
    // Offset 2.45 m to the right side of the track (standard German BOStrab mast placement)
    const rightX = Math.cos(pose.headingRad);
    const rightZ = -Math.sin(pose.headingRad);
    const mastX = pose.x + rightX * 2.45;
    const mastZ = pose.z + rightZ * 2.45;

    // Deduplicate signals facing roughly the same direction within 22 m
    let duplicate = false;
    for (const prev of placedCoords) {
      const d = Math.hypot(mastX - prev.x, mastZ - prev.z);
      if (d < 22) {
        let ang = Math.abs(pose.headingRad - prev.heading);
        if (ang > Math.PI) ang = Math.PI * 2 - ang;
        if (ang < 0.75) {
          duplicate = true;
          break;
        }
      }
    }
    if (duplicate) continue;

    placedCoords.push({ x: mastX, z: mastZ, heading: pose.headingRad });
    // Assign phase group based on approach direction (N-S vs E-W) for realistic junction phasing
    const phaseGroup: 0 | 1 = Math.abs(Math.sin(pose.headingRad)) > 0.71 ? 1 : 0;

    posts.push({
      id: `sig_${seg.id}`,
      segmentId: seg.id,
      distanceAlongSegMeters: distAlong,
      protectedNodeId: seg.endNodeId,
      protectedBlockId: seg.blockId,
      x: mastX,
      z: mastZ,
      trackHeadingRad: pose.headingRad,
      phaseGroup,
      isJunction,
    });
  }

  return posts;
}

export interface TramApproachQuery {
  readonly tramId: string;
  readonly segmentId: string;
  readonly distanceAlongSegMeters: number;
  readonly nextSegmentId: string | null;
}

/**
 * Pure-TypeScript BOStrab tram signal controller:
 * - Enforces block & switch exclusivity via BlockReservationService,
 * - Runs deterministic junction traffic-light phases with A (Anforderung) tram priority requests,
 * - Computes exact F0 / F1 / F2 / F3 / F4 aspects for both 3D trackside masts and the Driver Cab console.
 */
export class TramSignalController {
  private readonly graph: TrackGraph;
  private readonly statesById = new Map<string, LiveTramSignalState>();
  private readonly statesBySegment = new Map<string, LiveTramSignalState>();
  private readonly allStates: LiveTramSignalState[] = [];

  public constructor(trackGraph: TrackGraph) {
    this.graph = trackGraph;
    const posts = buildGeraTramSignals(trackGraph);
    for (const post of posts) {
      const st: LiveTramSignalState = {
        post,
        aspect: 'F1',
        requestActive: false,
        phaseSecondsRemaining: 16,
      };
      this.statesById.set(post.id, st);
      this.statesBySegment.set(post.segmentId, st);
      this.allStates.push(st);
    }
  }

  public getAllSignals(): readonly LiveTramSignalState[] {
    return this.allStates;
  }

  public getSignalOnSegment(segmentId: string): LiveTramSignalState | null {
    return this.statesBySegment.get(segmentId) ?? null;
  }

  /**
   * Updates all BOStrab signal aspects deterministically from simulation time,
   * block reservations, and approaching tram priority requests.
   */
  public step(
    simTimeSeconds: number,
    reservations: BlockReservationService,
    approachingTrams: readonly TramApproachQuery[],
  ): void {
    const CYCLE_SECONDS = 34;
    const GREEN_WINDOW = 13.5;
    const CAUTION_WINDOW = 3.5;

    // Map approaching trams to their nearest upcoming signal (within 65 m)
    const requestBySignal = new Map<string, TramApproachQuery>();
    for (const tram of approachingTrams) {
      const sigOnCur = this.statesBySegment.get(tram.segmentId);
      if (sigOnCur) {
        const dist = sigOnCur.post.distanceAlongSegMeters - tram.distanceAlongSegMeters;
        if (dist >= -2 && dist <= 65) {
          requestBySignal.set(sigOnCur.post.id, tram);
        }
      }
      if (tram.nextSegmentId) {
        const curSeg = this.graph.getSegment(tram.segmentId);
        const sigOnNext = this.statesBySegment.get(tram.nextSegmentId);
        if (curSeg && sigOnNext) {
          const dist =
            curSeg.lengthMeters -
            tram.distanceAlongSegMeters +
            sigOnNext.post.distanceAlongSegMeters;
          if (dist >= 0 && dist <= 65 && !requestBySignal.has(sigOnNext.post.id)) {
            requestBySignal.set(sigOnNext.post.id, tram);
          }
        }
      }
    }

    for (const st of this.allStates) {
      const post = st.post;
      const requester = requestBySignal.get(post.id) ?? null;
      st.requestActive = requester !== null;

      // 1. Check hard safety block/switch lock first
      const requesterId = requester?.tramId ?? '__none__';
      const nextSegId = requester?.nextSegmentId ?? null;
      const nextSeg = nextSegId ? this.graph.getSegment(nextSegId) : null;
      const blockToCheck = nextSeg?.blockId ?? null;
      const nodeHolder = reservations.getSwitchState(post.protectedNodeId).reservedByTramId;
      const blockHolder = blockToCheck ? reservations.getBlockOccupant(blockToCheck) : null;

      const blockedByOtherTram =
        (nodeHolder !== null && nodeHolder !== requesterId) ||
        (blockHolder !== null && blockHolder !== requesterId);

      if (blockedByOtherTram) {
        st.aspect = 'F0';
        st.phaseSecondsRemaining = 4;
        continue;
      }

      // 2. Junction traffic-light cycle (with gentle offset per signal ID so all junctions feel organic)
      const phaseOffset = post.phaseGroup * (CYCLE_SECONDS * 0.5);
      const tInCycle = ((simTimeSeconds + phaseOffset) % CYCLE_SECONDS + CYCLE_SECONDS) % CYCLE_SECONDS;

      // Tram Anforderung (A): if a tram is waiting at an open/unblocked junction in the red window,
      // shorten the wait smoothly after the first 6s of cross-traffic green!
      const isGreenPhase = tInCycle < GREEN_WINDOW;
      const isCautionPhase = tInCycle >= GREEN_WINDOW && tInCycle < GREEN_WINDOW + CAUTION_WINDOW;
      const isExpeditedPriority =
        requester !== null && !isGreenPhase && !isCautionPhase && tInCycle > GREEN_WINDOW + CAUTION_WINDOW + 7.5;

      if (!post.isJunction || isGreenPhase || isExpeditedPriority) {
        st.phaseSecondsRemaining = isGreenPhase ? GREEN_WINDOW - tInCycle : 8;
        // Determine F1 straight vs F2 left vs F3 right from upcoming route turn
        if (requester && requester.nextSegmentId && requester.segmentId === post.segmentId) {
          const turnRad = computeTurnAngleRad(this.graph, post.segmentId, requester.nextSegmentId);
          if (turnRad > 0.22) {
            st.aspect = 'F2'; // Left diverging
          } else if (turnRad < -0.22) {
            st.aspect = 'F3'; // Right diverging
          } else {
            st.aspect = 'F1'; // Straight
          }
        } else {
          st.aspect = 'F1';
        }
      } else if (isCautionPhase) {
        st.aspect = 'F4'; // Halt erwarten (amber dot)
        st.phaseSecondsRemaining = GREEN_WINDOW + CAUTION_WINDOW - tInCycle;
      } else {
        st.aspect = 'F0'; // Halt (horizontal bar)
        st.phaseSecondsRemaining = CYCLE_SECONDS - tInCycle;
      }
    }
  }

  /**
   * Queries the nearest BOStrab signal ahead of a tram (for Driver Cab console repeater & enforcement).
   */
  public queryAheadSignal(
    segmentId: string,
    distanceAlongSegMeters: number,
    nextSegmentId: string | null,
  ): CabSignalLookahead {
    const curSig = this.statesBySegment.get(segmentId);
    if (curSig) {
      const dist = curSig.post.distanceAlongSegMeters - distanceAlongSegMeters;
      if (dist >= -1.5 && dist <= 140) {
        return {
          signalId: curSig.post.id,
          aspect: curSig.aspect,
          distanceMeters: Math.max(0, dist),
          requestActive: curSig.requestActive,
          label: formatBostrabLabel(curSig.aspect),
        };
      }
    }

    if (nextSegmentId) {
      const curSeg = this.graph.getSegment(segmentId);
      const nextSig = this.statesBySegment.get(nextSegmentId);
      if (curSeg && nextSig) {
        const dist =
          curSeg.lengthMeters - distanceAlongSegMeters + nextSig.post.distanceAlongSegMeters;
        if (dist >= 0 && dist <= 140) {
          return {
            signalId: nextSig.post.id,
            aspect: nextSig.aspect,
            distanceMeters: dist,
            requestActive: nextSig.requestActive,
            label: formatBostrabLabel(nextSig.aspect),
          };
        }
      }
    }

    return {
      signalId: null,
      aspect: 'F1',
      distanceMeters: null,
      requestActive: false,
      label: 'F1 FREI',
    };
  }
}
