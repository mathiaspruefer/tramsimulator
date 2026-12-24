import { describe, expect, it } from 'vitest';
import rawGeraTracks from '../../public/data/gera_tracks_m5.json';
import {
  TrackGraph,
  type TrackNetworkDataset,
  collectPhysicalStopPlatforms,
  sampleSegmentPose,
} from '../track/trackGraph';
import { sampleArticulatedTramPose } from '../vehicles/tramArticulation';
import { getTramModelDefinition } from '../vehicles/tramCatalog';
import { createTramStateOnRoute } from '../vehicles/tramKinematics';
import { createFlatElevationGrid } from '../world/elevationGrid';
import {
  type PassengerTramQuery,
  StationPassengerSimulation,
} from './stationPassengerSimulation';

function createSingleStopTestGraph(): TrackGraph {
  const dataset: TrackNetworkDataset = {
    schemaVersion: 1,
    datasetId: 'gera_pax_test',
    attribution: 'test',
    verificationDate: '2026-12-19',
    gaugeMillimeters: 1000,
    nodes: [
      { id: 'n0', x: 0, z: 0, kind: 'endpoint' },
      { id: 'n1', x: 0, z: 120, kind: 'endpoint' },
    ],
    segments: [
      {
        id: 'seg_0',
        startNodeId: 'n0',
        endNodeId: 'n1',
        points: [0, 0, 0, 120],
        lengthMeters: 120,
        maxSpeedMps: 13.89,
        allowedDirections: ['forward', 'backward'],
        trackType: 'tram_double_track',
        blockId: 'blk_0',
        connectedForwardIds: [],
        connectedBackwardIds: [],
      },
    ],
    stops: [
      {
        id: 'stop_heinrichstrasse',
        name: 'Heinrichstraße',
        segmentId: 'seg_0',
        distanceAlongSegmentMeters: 60,
        platformSide: 'right',
        servedLines: ['1'],
        x: 0,
        z: 60,
      },
    ],
    prototypeRoutes: [
      {
        id: 'route_1',
        lineNumber: '1',
        name: 'Test Line 1',
        description: 'Test corridor',
        isPrototype: true,
        segmentIds: ['seg_0'],
        stopIds: ['stop_heinrichstrasse'],
      },
    ],
  };
  return new TrackGraph(dataset);
}

describe('StationPassengerSimulation (exit-before-enter)', () => {
  it('populates platforms with waiting passengers and strictly exits people before anyone boards', () => {
    const graph = createSingleStopTestGraph();
    const sim = new StationPassengerSimulation(graph);
    const elev = createFlatElevationGrid();

    expect(sim.platforms.length).toBe(1);
    const plat = sim.platforms[0]!;
    expect(sim.getWaitingCountOnPlatform(plat.id)).toBeGreaterThanOrEqual(5);

    const modelDef = getTramModelDefinition('ngt8g');
    const tram = createTramStateOnRoute('tram_101', ['seg_0'], modelDef.vehicleSpec, false);
    tram.distanceAlongSegmentMeters = 60;
    tram.speedMps = 0;
    tram.doorState = 'open';
    tram.activeDoorSide = 'right';
    tram.passengerCount = 24;

    const artPose = sampleArticulatedTramPose(tram, graph, elev, modelDef);

    const buildQuery = (): PassengerTramQuery => ({
      id: tram.id,
      modelId: 'ngt8g',
      inService: true,
      speedMps: tram.speedMps,
      doorState: tram.doorState,
      doorOpenProgress: 1.0,
      activeDoorSide: tram.activeDoorSide,
      passengerCount: tram.passengerCount,
      passengerCapacity: tram.spec.passengerCapacity,
      x: 0,
      z: 60,
      articulatedPose: artPose,
    });

    let sawAlightingPhase = false;
    let sawBoardingPhase = false;
    let totalExited = 0;
    let totalBoarded = 0;
    let boardingEverOccurredWhileAlighting = false;

    // Step 12 seconds in 0.1 s increments
    for (let step = 0; step < 120; step++) {
      const deltas = sim.step(0.1, [buildQuery()], 1.0);
      for (const ev of deltas) {
        if (ev.delta < 0) totalExited++;
        if (ev.delta > 0) totalBoarded++;
        tram.passengerCount = Math.max(0, Math.min(tram.spec.passengerCapacity, tram.passengerCount + ev.delta));
      }

      const phase = sim.getTramExchangePhase(tram.id);
      const counts = sim.getCountsByState();

      if (phase === 'alighting') {
        sawAlightingPhase = true;
        if (counts.boarding > 0 || totalBoarded > 0) {
          boardingEverOccurredWhileAlighting = true;
        }
      }
      if (phase === 'boarding') {
        sawBoardingPhase = true;
        // Every exiting passenger for this tram must already have cleared the doorway!
        const unclearedExits = sim.passengers.filter(
          (p) => p.tramId === tram.id && p.state === 'exiting' && !p.clearedDoorway,
        );
        expect(unclearedExits.length).toBe(0);
      }
    }

    expect(sawAlightingPhase).toBe(true);
    expect(sawBoardingPhase).toBe(true);
    expect(boardingEverOccurredWhileAlighting).toBe(false);
    expect(totalExited).toBeGreaterThan(0);
    expect(totalBoarded).toBeGreaterThan(0);
  });

  it('preserves both opposite-direction platforms at all 39 bidirectional Gera stations', () => {
    const graph = new TrackGraph(rawGeraTracks as unknown as TrackNetworkDataset);
    const physicalPlatforms = collectPhysicalStopPlatforms(graph);
    const sim = new StationPassengerSimulation(graph);

    expect(physicalPlatforms.length).toBe(80);
    expect(sim.platforms.length).toBe(80);

    const byName = new Map<string, typeof physicalPlatforms>();
    for (const p of physicalPlatforms) {
      const list = byName.get(p.stop.name) ?? [];
      list.push(p);
      byName.set(p.stop.name, list);
    }

    expect(byName.size).toBe(41);

    for (const [name, plats] of byName.entries()) {
      if (name === 'Bahnhof Zwötzen' || name === 'Zwötzen') {
        expect(plats.length).toBe(1);
      } else {
        expect(plats.length, `${name} should have both opposite-direction platforms`).toBe(2);
        const dot = plats[0]!.fx * plats[1]!.fx + plats[0]!.fz * plats[1]!.fz;
        expect(dot, `${name} platforms should face opposite directions`).toBeLessThan(-0.5);
      }
    }

    // Every single one of the 140 directional route stops must match its own direction's platform
    for (const stop of graph.getAllStops()) {
      const seg = graph.getSegment(stop.segmentId)!;
      const pose = sampleSegmentPose(seg, stop.distanceAlongSegmentMeters, 'forward');
      expect(
        sim.getPlatformSideForTram(pose.x, pose.z, pose.headingRad),
        `Stop ${stop.id} (${stop.name}) must match a platform in its travel direction`,
      ).toBe('right');
    }
  });
});
