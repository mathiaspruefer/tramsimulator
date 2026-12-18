import type { TrackGraph, TrackSegment } from './trackGraph';

export interface BlockReservationResult {
  readonly granted: boolean;
  readonly blockingTramId: string | null;
}

export interface SwitchStateSnapshot {
  readonly nodeId: string;
  readonly reservedByTramId: string | null;
  readonly activeOutgoingSegmentId: string | null;
}

/**
 * Manages exclusive track block reservations, switch node locks, and simple
 * deadlock detection/resolution across the shared Gera tram network.
 *
 * Policy (Master Brief §5.3):
 * 1. Each tram holds its current segment's physical `blockId` (shared between opposite
 *    directions on single-track sections to prevent head-on collisions).
 * 2. Before entering the next segment, a tram must reserve that segment's `blockId`
 *    and any shared switch node (`kind === 'switch'`) at the boundary.
 * 3. If blocked by another tram, the requesting tram stops safely before the block
 *    (`signal_red`) and records who it is waiting on.
 * 4. Deadlock detection checks for symmetric wait cycles (A waiting on B while B waits on A)
 *    and breaks cycles deterministically by releasing lookahead locks for the lower-priority tram.
 */
export class BlockReservationService {
  private readonly blockOccupant = new Map<string, string>();
  private readonly switchOccupant = new Map<string, string>();
  private readonly switchDirection = new Map<string, string>();
  private readonly waitingOn = new Map<string, string>();

  public getBlockOccupant(blockId: string): string | null {
    return this.blockOccupant.get(blockId) ?? null;
  }

  public getSwitchState(nodeId: string): SwitchStateSnapshot {
    return {
      nodeId,
      reservedByTramId: this.switchOccupant.get(nodeId) ?? null,
      activeOutgoingSegmentId: this.switchDirection.get(nodeId) ?? null,
    };
  }

  public getAllReservedBlockCount(): number {
    return this.blockOccupant.size;
  }

  public getAllReservedSwitchCount(): number {
    return this.switchOccupant.size;
  }

  /**
   * Claims the tram's currently occupied segment block unconditionally (or verifies ownership).
   */
  public claimCurrentBlock(tramId: string, segment: TrackSegment): void {
    const existing = this.blockOccupant.get(segment.blockId);
    if (!existing || existing === tramId) {
      this.blockOccupant.set(segment.blockId, tramId);
    }
  }

  /**
   * Attempts to reserve the upcoming segment's exclusive block and boundary switch node.
   */
  public tryReserveNextSegment(
    tramId: string,
    nextSegment: TrackSegment,
    graph: TrackGraph,
  ): BlockReservationResult {
    const currentBlockHolder = this.blockOccupant.get(nextSegment.blockId);
    if (currentBlockHolder && currentBlockHolder !== tramId) {
      this.waitingOn.set(tramId, currentBlockHolder);
      return { granted: false, blockingTramId: currentBlockHolder };
    }

    const entryNode = graph.getNode(nextSegment.startNodeId);
    const needsSwitchLock = entryNode?.kind === 'switch';
    if (needsSwitchLock && entryNode) {
      const switchHolder = this.switchOccupant.get(entryNode.id);
      if (switchHolder && switchHolder !== tramId) {
        this.waitingOn.set(tramId, switchHolder);
        return { granted: false, blockingTramId: switchHolder };
      }
      this.switchOccupant.set(entryNode.id, tramId);
      this.switchDirection.set(entryNode.id, nextSegment.id);
    }

    this.blockOccupant.set(nextSegment.blockId, tramId);
    this.waitingOn.delete(tramId);
    return { granted: true, blockingTramId: null };
  }

  /**
   * Releases all blocks and switches held by `tramId` except those explicitly retained.
   */
  public releaseUnusedForTram(
    tramId: string,
    keepBlockIds: ReadonlySet<string>,
    keepSwitchNodeIds: ReadonlySet<string>,
  ): void {
    for (const [blockId, holder] of this.blockOccupant.entries()) {
      if (holder === tramId && !keepBlockIds.has(blockId)) {
        this.blockOccupant.delete(blockId);
      }
    }
    for (const [nodeId, holder] of this.switchOccupant.entries()) {
      if (holder === tramId && !keepSwitchNodeIds.has(nodeId)) {
        this.switchOccupant.delete(nodeId);
      }
    }
  }

  /**
   * Detects wait-for cycles (deadlocks) among trams. Returns IDs of trams involved in cycles.
   */
  public detectDeadlockTrams(): string[] {
    const deadlocked = new Set<string>();

    for (const startTram of this.waitingOn.keys()) {
      const visited = new Set<string>();
      let curr: string | undefined = startTram;
      while (curr && !visited.has(curr)) {
        visited.add(curr);
        curr = this.waitingOn.get(curr);
      }
      if (curr && visited.has(curr)) {
        // Walk the exact cycle
        let node = curr;
        do {
          deadlocked.add(node);
          node = this.waitingOn.get(node)!;
        } while (node && node !== curr);
      }
    }

    return [...deadlocked];
  }

  /**
   * Deterministic deadlock-breaking policy: if a wait cycle exists, clear lookahead
   * reservations on the lexicographically highest tram ID in the cycle so the
   * priority tram can proceed cleanly.
   */
  public resolveDeadlocks(currentBlockByTram: ReadonlyMap<string, string>): string[] {
    const cycleTrams = this.detectDeadlockTrams();
    if (cycleTrams.length === 0) {
      return [];
    }
    cycleTrams.sort();
    const yieldedTram = cycleTrams[cycleTrams.length - 1]!;
    const currentBlock = currentBlockByTram.get(yieldedTram);
    const keepBlocks = new Set<string>(currentBlock ? [currentBlock] : []);
    this.releaseUnusedForTram(yieldedTram, keepBlocks, new Set());
    this.waitingOn.delete(yieldedTram);
    return [yieldedTram];
  }

  public clearAll(): void {
    this.blockOccupant.clear();
    this.switchOccupant.clear();
    this.switchDirection.clear();
    this.waitingOn.clear();
  }
}
