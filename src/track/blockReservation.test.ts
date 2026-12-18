import { describe, expect, it } from 'vitest';
import { BlockReservationService } from './blockReservation';
import { TrackGraph, type TrackNetworkDataset } from './trackGraph';

function makeTestGraph(): TrackGraph {
  const dataset: TrackNetworkDataset = {
    schemaVersion: 1,
    datasetId: 'block-test',
    attribution: 'test',
    verificationDate: '2026-12-18',
    gaugeMillimeters: 1000,
    nodes: [
      { id: 'n0', x: 0, z: 0, kind: 'endpoint' },
      { id: 'n_sw', x: 0, z: 50, kind: 'switch' },
      { id: 'n2', x: 0, z: 100, kind: 'endpoint' },
      { id: 'n3', x: 50, z: 100, kind: 'endpoint' },
    ],
    segments: [
      {
        id: 's_a',
        startNodeId: 'n0',
        endNodeId: 'n_sw',
        points: [0, 0, 0, 50],
        lengthMeters: 50,
        maxSpeedMps: 10,
        allowedDirections: ['forward'],
        trackType: 'tram_single',
        blockId: 'blk_shared_1',
        connectedForwardIds: ['s_b', 's_c'],
        connectedBackwardIds: [],
      },
      {
        id: 's_a_rev',
        startNodeId: 'n_sw',
        endNodeId: 'n0',
        points: [0, 50, 0, 0],
        lengthMeters: 50,
        maxSpeedMps: 10,
        allowedDirections: ['forward'],
        trackType: 'tram_single',
        blockId: 'blk_shared_1', // Shared single-track exclusive block!
        connectedForwardIds: [],
        connectedBackwardIds: [],
      },
      {
        id: 's_b',
        startNodeId: 'n_sw',
        endNodeId: 'n2',
        points: [0, 50, 0, 100],
        lengthMeters: 50,
        maxSpeedMps: 10,
        allowedDirections: ['forward'],
        trackType: 'tram_double_track',
        blockId: 'blk_b',
        connectedForwardIds: [],
        connectedBackwardIds: ['s_a'],
      },
      {
        id: 's_c',
        startNodeId: 'n_sw',
        endNodeId: 'n3',
        points: [0, 50, 50, 100],
        lengthMeters: 70.71,
        maxSpeedMps: 10,
        allowedDirections: ['forward'],
        trackType: 'tram_double_track',
        blockId: 'blk_c',
        connectedForwardIds: [],
        connectedBackwardIds: ['s_a'],
      },
    ],
    stops: [],
    prototypeRoutes: [],
  };
  return new TrackGraph(dataset);
}

describe('BlockReservationService (Conflicts, Switches & Deadlock Resolution)', () => {
  it('prevents opposing trams from entering a shared single-track block simultaneously', () => {
    const graph = makeTestGraph();
    const service = new BlockReservationService();
    const segFwd = graph.getSegment('s_a')!;
    const segRev = graph.getSegment('s_a_rev')!;

    service.claimCurrentBlock('tram_1', segFwd);
    const res = service.tryReserveNextSegment('tram_2', segRev, graph);

    expect(res.granted).toBe(false);
    expect(res.blockingTramId).toBe('tram_1');
  });

  it('locks switch nodes exclusively and tracks switch routing state', () => {
    const graph = makeTestGraph();
    const service = new BlockReservationService();
    const segB = graph.getSegment('s_b')!;
    const segC = graph.getSegment('s_c')!;

    expect(service.tryReserveNextSegment('tram_1', segB, graph).granted).toBe(true);
    expect(service.getSwitchState('n_sw')).toEqual({
      nodeId: 'n_sw',
      reservedByTramId: 'tram_1',
      activeOutgoingSegmentId: 's_b',
    });

    // Conflicting tram trying to cross the same switch onto s_c is blocked
    const conflict = service.tryReserveNextSegment('tram_2', segC, graph);
    expect(conflict.granted).toBe(false);
    expect(conflict.blockingTramId).toBe('tram_1');

    // Once tram_1 clears switch n_sw, tram_2 is granted reservation
    service.releaseUnusedForTram('tram_1', new Set(['blk_b']), new Set());
    expect(service.tryReserveNextSegment('tram_2', segC, graph).granted).toBe(true);
    expect(service.getSwitchState('n_sw').activeOutgoingSegmentId).toBe('s_c');
  });

  it('detects and deterministically breaks a symmetric two-tram deadlock cycle', () => {
    const graph = makeTestGraph();
    const service = new BlockReservationService();
    const segB = graph.getSegment('s_b')!;
    const segC = graph.getSegment('s_c')!;

    service.claimCurrentBlock('tram_1', segB);
    service.claimCurrentBlock('tram_2', segC);

    // tram_1 waits on tram_2's block, tram_2 waits on tram_1's block
    expect(service.tryReserveNextSegment('tram_1', segC, graph).granted).toBe(false);
    expect(service.tryReserveNextSegment('tram_2', segB, graph).granted).toBe(false);

    const deadlocked = service.detectDeadlockTrams();
    expect(deadlocked.sort()).toEqual(['tram_1', 'tram_2']);

    const yielded = service.resolveDeadlocks(
      new Map([
        ['tram_1', 'blk_b'],
        ['tram_2', 'blk_c'],
      ]),
    );
    expect(yielded).toEqual(['tram_2']);
    expect(service.detectDeadlockTrams()).toEqual([]);
  });
});
