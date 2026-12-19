import { describe, expect, it } from 'vitest';
import realGeraElevation from '../../public/data/gera_elevation_m8.json';
import rawFullTracks from '../../public/data/gera_tracks_m5.json';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import { ElevationGrid, validateElevationDataset } from '../world/elevationGrid';
import {
  sampleArticulatedTramPose,
  stepDoorOpenProgress,
} from './tramArticulation';
import { GERA_TRAM_MODELS } from './tramCatalog';
import { createTramStateOnRoute } from './tramKinematics';

describe('tramArticulation & Multi-Model Gera Fleet Catalog (M14)', () => {
  const graph = new TrackGraph(rawFullTracks as unknown as TrackNetworkDataset);
  const elevationGrid = new ElevationGrid(validateElevationDataset(realGeraElevation));
  const line3 = graph.getPrototypeRoute('line3_bieblach_lusan')!;

  it('bends the 43.9 m 5-section Stadler TINA across all 9 articulated modules on Gera tracks', () => {
    const tina = GERA_TRAM_MODELS.stadler_tina;
    const tram = createTramStateOnRoute('tram_tina_test', line3.segmentIds, tina.vehicleSpec);
    tram.routeSegmentIndex = Math.floor(line3.segmentIds.length * 0.42);
    tram.segmentId = line3.segmentIds[tram.routeSegmentIndex]!;
    tram.distanceAlongSegmentMeters = 12.0;

    const pose = sampleArticulatedTramPose(tram, graph, elevationGrid, tina);
    expect(pose.modulePoses).toHaveLength(9); // 5 cars + 4 bellows

    const front = pose.modulePoses[0]!;
    const center = pose.modulePoses[4]!;
    const rear = pose.modulePoses[8]!;

    const frontToRearChord = Math.hypot(front.x - rear.x, front.z - rear.z);
    // Nominal center-to-center end car distance is 35.2 m (total length 43.9 m)
    expect(frontToRearChord).toBeGreaterThan(28);
    expect(frontToRearChord).toBeLessThanOrEqual(35.3);

    let angleDiff = Math.abs(rear.headingRad - center.headingRad);
    if (angleDiff > Math.PI) angleDiff = Math.PI * 2 - angleDiff;
    expect(angleDiff).toBeGreaterThan(Math.PI * 0.65);
  });

  it('supports all 4 real Gera models (TINA 44m, NGT8G 28m, KTNF8 27m, KT4D Double 38m)', () => {
    const tram = createTramStateOnRoute('tram_all_models', line3.segmentIds);
    tram.routeSegmentIndex = 20;
    tram.segmentId = line3.segmentIds[20]!;

    expect(sampleArticulatedTramPose(tram, graph, elevationGrid, GERA_TRAM_MODELS.ngt8g).modulePoses).toHaveLength(5);
    expect(sampleArticulatedTramPose(tram, graph, elevationGrid, GERA_TRAM_MODELS.tatra_ktnf8).modulePoses).toHaveLength(5);
    expect(sampleArticulatedTramPose(tram, graph, elevationGrid, GERA_TRAM_MODELS.tatra_kt4d_double).modulePoses).toHaveLength(7);
  });

  it('animates sliding door opening progress smoothly between 0 and 1', () => {
    let p = 0;
    for (let i = 0; i < 10; i++) {
      p = stepDoorOpenProgress(p, 'opening', 0.1);
    }
    expect(p).toBe(1);

    for (let i = 0; i < 10; i++) {
      p = stepDoorOpenProgress(p, 'closing', 0.1);
    }
    expect(p).toBe(0);
  });

  it('steers smoothly through sharp track polyline corners without sudden single-step heading snaps', () => {
    const tina = GERA_TRAM_MODELS.ngt8g;
    const tram = createTramStateOnRoute('tram_curve_smooth_test', line3.segmentIds, tina.vehicleSpec);
    // Walk through a curved central section in 0.5 m increments and verify max heading delta per 0.5 m stays smooth
    tram.routeSegmentIndex = Math.floor(line3.segmentIds.length * 0.42);
    tram.segmentId = line3.segmentIds[tram.routeSegmentIndex]!;
    tram.distanceAlongSegmentMeters = 0;

    let prevHeading: number | null = null;
    let maxStepDeg = 0;
    for (let step = 0; step < 60; step++) {
      tram.distanceAlongSegmentMeters = step * 0.5;
      const lead = sampleArticulatedTramPose(tram, graph, elevationGrid, tina).modulePoses[0]!;
      if (prevHeading !== null) {
        let diff = Math.abs(lead.headingRad - prevHeading);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        const deg = (diff * 180) / Math.PI;
        if (deg > maxStepDeg) maxStepDeg = deg;
      }
      prevHeading = lead.headingRad;
    }
    // Two-bogie chord smoothing eliminates abrupt polygonal vertex jumps (< 6° per 0.5 m step!)
    expect(maxStepDeg).toBeLessThan(6.0);
  });
});
