import { describe, expect, it } from 'vitest';
import realGeraElevation from '../../public/data/gera_elevation_m8.json';
import rawFullTracks from '../../public/data/gera_tracks_m5.json';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import { ElevationGrid, validateElevationDataset } from '../world/elevationGrid';
import {
  ARTICULATED_END_CAR_OFFSET_METERS,
  sampleArticulatedTramPose,
  stepDoorOpenProgress,
} from './tramArticulation';
import { createTramStateOnRoute } from './tramKinematics';

describe('tramArticulation (3-Section Bending Rail Kinematics & Door Animation)', () => {
  const graph = new TrackGraph(rawFullTracks as unknown as TrackNetworkDataset);
  const elevationGrid = new ElevationGrid(validateElevationDataset(realGeraElevation));
  const line1 = graph.getPrototypeRoute('line1_untermhaus_zwoetzen')!;

  it('bends front, center, and rear cars independently along curved Gera track segments', () => {
    const tram = createTramStateOnRoute('tram_art_test', line1.segmentIds);
    // Position mid-route across real Gera curves/junctions
    tram.routeSegmentIndex = Math.floor(line1.segmentIds.length * 0.38);
    tram.segmentId = line1.segmentIds[tram.routeSegmentIndex]!;
    tram.distanceAlongSegmentMeters = 4.0;

    const pose = sampleArticulatedTramPose(tram, graph, elevationGrid);

    const frontCenterDist = Math.hypot(
      pose.frontCar.x - pose.centerCar.x,
      pose.frontCar.z - pose.centerCar.z,
    );
    const rearCenterDist = Math.hypot(
      pose.rearCar.x - pose.centerCar.x,
      pose.rearCar.z - pose.centerCar.z,
    );

    // Chord distance must stay close to nominal 7.95 m articulation offset (slightly shorter on curves)
    expect(frontCenterDist).toBeGreaterThan(ARTICULATED_END_CAR_OFFSET_METERS - 1.5);
    expect(frontCenterDist).toBeLessThanOrEqual(ARTICULATED_END_CAR_OFFSET_METERS + 0.05);
    expect(rearCenterDist).toBeGreaterThan(ARTICULATED_END_CAR_OFFSET_METERS - 1.5);
    expect(rearCenterDist).toBeLessThanOrEqual(ARTICULATED_END_CAR_OFFSET_METERS + 0.05);

    // Rear end-car faces opposite (~PI rad) relative to front/center cab heading
    let angleDiff = Math.abs(pose.rearCar.headingRad - pose.centerCar.headingRad);
    if (angleDiff > Math.PI) angleDiff = Math.PI * 2 - angleDiff;
    expect(angleDiff).toBeGreaterThan(Math.PI * 0.7);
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
});
