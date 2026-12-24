import { describe, expect, it } from 'vitest';
import rawCentralTracks from '../../public/data/central_gera_tracks_m3.json';
import {
  TrackGraph,
  type TrackNetworkDataset,
  computePolylineLengthMeters,
  sampleSegmentPose,
  sampleSmoothSegmentPose,
  smoothTrackPolyline,
} from './trackGraph';

describe('trackGraph (Central Gera 1,000 mm Metre-Gauge Network)', () => {
  const dataset = rawCentralTracks as unknown as TrackNetworkDataset;
  const graph = new TrackGraph(dataset);

  it('passes all topology, length, stop binding, and contiguous route invariants on real Gera data', () => {
    const errors = graph.validate();
    expect(errors).toEqual([]);
    expect(dataset.gaugeMillimeters).toBe(1000);
    expect(dataset.segments.length).toBeGreaterThan(40);
    expect(dataset.stops.length).toBeGreaterThanOrEqual(10);
    expect(dataset.prototypeRoutes.length).toBeGreaterThanOrEqual(2);
  });

  it('contains contiguous Line 1 central prototype route from Heinrichstraße via Hauptbahnhof/Theater', () => {
    const line1 = graph.getPrototypeRoute('proto_line1_central');
    expect(line1).toBeDefined();
    expect(line1!.lineNumber).toBe('1');
    expect(line1!.segmentIds.length).toBeGreaterThan(5);
    expect(line1!.stopIds.length).toBeGreaterThanOrEqual(3);

    const stopNames = line1!.stopIds.map((id) => graph.getStop(id)?.name);
    expect(stopNames).toContain('Heinrichstraße');
    expect(stopNames).toContain('Hauptbahnhof/Theater');
  });

  it('samples exact centerline coordinates and tangent headings along curved segments', () => {
    const seg = {
      id: 'test_l_seg',
      startNodeId: 'n0',
      endNodeId: 'n2',
      points: [0, 0, 0, 10, 10, 10], // 10 m North (+Z), then 10 m East (+X)
      lengthMeters: 20,
      maxSpeedMps: 10,
      allowedDirections: ['forward'] as const,
      trackType: 'tram_double_track' as const,
      blockId: 'blk_test',
      connectedForwardIds: [],
      connectedBackwardIds: [],
    };

    expect(computePolylineLengthMeters(seg.points)).toBeCloseTo(20, 6);

    const pStart = sampleSegmentPose(seg, 0);
    expect(pStart.x).toBeCloseTo(0, 6);
    expect(pStart.z).toBeCloseTo(0, 6);
    expect(pStart.headingRad).toBeCloseTo(0, 6); // +Z North

    const pMidNorth = sampleSegmentPose(seg, 5);
    expect(pMidNorth.x).toBeCloseTo(0, 6);
    expect(pMidNorth.z).toBeCloseTo(5, 6);
    expect(pMidNorth.headingRad).toBeCloseTo(0, 6);

    const pMidEast = sampleSegmentPose(seg, 15);
    expect(pMidEast.x).toBeCloseTo(5, 6);
    expect(pMidEast.z).toBeCloseTo(10, 6);
    expect(pMidEast.headingRad).toBeCloseTo(Math.PI / 2, 6); // +X East
  });

  it('rounds sharp polyline corners with endpoint-preserving Bezier fillets and smooth headings', () => {
    const seg = {
      id: 'test_sharp_corner',
      startNodeId: 'n0',
      endNodeId: 'n2',
      points: [0, 0, 0, 10, 10, 10], // 90° corner at (0, 10)
      lengthMeters: 20,
      maxSpeedMps: 10,
      allowedDirections: ['forward'] as const,
      trackType: 'tram_double_track' as const,
      blockId: 'blk_test',
      connectedForwardIds: [],
      connectedBackwardIds: [],
    };

    const smoothed = smoothTrackPolyline(seg.points);
    expect(smoothed.length).toBeGreaterThan(seg.points.length);
    // Start and end nodes must stay exact for switch/junction continuity
    expect(smoothed[0]).toBeCloseTo(0, 6);
    expect(smoothed[1]).toBeCloseTo(0, 6);
    expect(smoothed[smoothed.length - 2]).toBeCloseTo(10, 6);
    expect(smoothed[smoothed.length - 1]).toBeCloseTo(10, 6);

    const pStart = sampleSmoothSegmentPose(seg, 0);
    const pMid = sampleSmoothSegmentPose(seg, 10);
    const pEnd = sampleSmoothSegmentPose(seg, 20);
    expect(pStart.x).toBeCloseTo(0, 6);
    expect(pStart.z).toBeCloseTo(0, 6);
    expect(pEnd.x).toBeCloseTo(10, 6);
    expect(pEnd.z).toBeCloseTo(10, 6);
    // Midpoint heading should be smoothly halfway (~45° NE) instead of snapping 0° -> 90°
    expect(pMid.headingRad).toBeCloseTo(Math.PI / 4, 2);
  });
});
