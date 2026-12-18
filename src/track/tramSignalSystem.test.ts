import { describe, expect, it } from 'vitest';
import rawDataset from '../../public/data/gera_tracks_m5.json';
import { BlockReservationService } from './blockReservation';
import { TrackGraph, type TrackNetworkDataset } from './trackGraph';
import { TramSignalController, buildGeraTramSignals } from './tramSignalSystem';

describe('BOStrab TramSignalController (Gera Track Network)', () => {
  const graph = new TrackGraph(rawDataset as unknown as TrackNetworkDataset);

  it('places deduplicated BOStrab trackside signals at real Gera junctions & blocks', () => {
    const posts = buildGeraTramSignals(graph);
    expect(posts.length).toBeGreaterThan(25);
    expect(posts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z))).toBe(true);
  });

  it('enforces F0 Halt when a protected junction node is held by another tram and clears to F1/F2/F3 when free', () => {
    const controller = new TramSignalController(graph);
    const reservations = new BlockReservationService();
    // Pick a signal whose endNodeId is a switch with an outgoing segment
    const switchSignal =
      controller.getAllSignals().find((s) => {
        const seg = graph.getSegment(s.post.segmentId);
        return Boolean(seg && seg.connectedForwardIds.length > 0);
      }) ?? controller.getAllSignals()[0]!;
    const seg = graph.getSegment(switchSignal.post.segmentId)!;
    const nextSeg = graph.getSegment(seg.connectedForwardIds[0]!)!;

    // Lock the upcoming segment/switch with a different tram -> MUST show F0 Halt
    reservations.tryReserveNextSegment('tram_other', nextSeg, graph);
    controller.step(2, reservations, [
      {
        tramId: 'tram_101',
        segmentId: switchSignal.post.segmentId,
        distanceAlongSegMeters: Math.max(0, switchSignal.post.distanceAlongSegMeters - 18),
        nextSegmentId: nextSeg.id,
      },
    ]);
    expect(switchSignal.aspect).toBe('F0');
    expect(switchSignal.requestActive).toBe(true);

    // Release lock during green window -> MUST clear to F1/F2/F3
    reservations.releaseUnusedForTram('tram_other', new Set(), new Set());
    const greenTime = switchSignal.post.phaseGroup === 0 ? 4 : 21;
    controller.step(greenTime, reservations, [
      {
        tramId: 'tram_101',
        segmentId: switchSignal.post.segmentId,
        distanceAlongSegMeters: Math.max(0, switchSignal.post.distanceAlongSegMeters - 18),
        nextSegmentId: nextSeg.id,
      },
    ]);
    expect(['F1', 'F2', 'F3']).toContain(switchSignal.aspect);
  });
});
