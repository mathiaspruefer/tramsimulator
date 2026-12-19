import { describe, expect, it } from 'vitest';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import { FleetManager, type FleetSpawnSpec } from '../transit/fleetManager';
import { createFlatElevationGrid } from '../world/elevationGrid';
import {
  TRAM_COLLISION_CONTACT_METERS,
  buildTramCollisionHull,
  checkTramHullCollision,
  segmentToSegmentDistance2D,
} from './tramCollisionSystem';
import { sampleArticulatedTramPose } from './tramArticulation';
import { getTramModelDefinition } from './tramCatalog';
import { createTramStateOnRoute, tryToggleTramDirection } from './tramKinematics';

function createCollisionTestTrackGraph(): TrackGraph {
  const dataset: TrackNetworkDataset = {
    schemaVersion: 1,
    datasetId: 'gera_collision_test',
    attribution: 'test',
    verificationDate: '2026-12-19',
    gaugeMillimeters: 1000,
    nodes: [
      { id: 'n0', x: 0, z: 0, kind: 'endpoint' },
      { id: 'n1', x: 0, z: 240, kind: 'endpoint' },
      { id: 'p0', x: 2.9, z: 240, kind: 'endpoint' },
      { id: 'p1', x: 2.9, z: 0, kind: 'endpoint' },
    ],
    segments: [
      {
        id: 'seg_main',
        startNodeId: 'n0',
        endNodeId: 'n1',
        points: [0, 0, 0, 240],
        lengthMeters: 240,
        maxSpeedMps: 13.89,
        allowedDirections: ['forward', 'backward'],
        trackType: 'tram_double_track',
        blockId: 'blk_main',
        connectedForwardIds: [],
        connectedBackwardIds: [],
      },
      {
        id: 'seg_parallel',
        startNodeId: 'p0',
        endNodeId: 'p1',
        points: [2.9, 240, 2.9, 0],
        lengthMeters: 240,
        maxSpeedMps: 13.89,
        allowedDirections: ['forward', 'backward'],
        trackType: 'tram_double_track',
        blockId: 'blk_parallel',
        connectedForwardIds: [],
        connectedBackwardIds: [],
      },
    ],
    stops: [],
    prototypeRoutes: [
      {
        id: 'route_main',
        lineNumber: '1',
        name: 'Test Track Main',
        description: 'Single straight track for collision testing',
        isPrototype: true,
        segmentIds: ['seg_main'],
        stopIds: [],
      },
      {
        id: 'route_parallel',
        lineNumber: '1',
        name: 'Test Track Parallel',
        description: 'Adjacent parallel double track (2.9 m offset)',
        isPrototype: true,
        segmentIds: ['seg_parallel'],
        stopIds: [],
      },
    ],
  };
  return new TrackGraph(dataset);
}

describe('Tram Physical Collision System', () => {
  it('detects exact bumper collision on the same track while allowing parallel passing tracks (>= 2.7 m)', () => {
    expect(segmentToSegmentDistance2D(0, 0, 0, 10, 0, 12, 0, 22)).toBeCloseTo(2.0, 5);
    expect(segmentToSegmentDistance2D(0, 0, 0, 10, 2.9, 0, 2.9, 10)).toBeCloseTo(2.9, 5);

    const graph = createCollisionTestTrackGraph();
    const elev = createFlatElevationGrid();
    const ngt = getTramModelDefinition('ngt8g');

    const tramA = createTramStateOnRoute('tram_a', ['seg_main'], ngt.vehicleSpec, false);
    tramA.distanceAlongSegmentMeters = 80;
    const tramB = createTramStateOnRoute('tram_b', ['seg_main'], ngt.vehicleSpec, false);
    tramB.distanceAlongSegmentMeters = 104; // 24 m center-to-center < 27.6 m tram length => colliding!
    const tramParallel = createTramStateOnRoute('tram_p', ['seg_parallel'], ngt.vehicleSpec, false);
    tramParallel.distanceAlongSegmentMeters = 160; // Parallel track at x=2.9 m, z=80 m (beside tramA)

    const hullA = buildTramCollisionHull('tram_a', 'Tram A', 'ngt8g', sampleArticulatedTramPose(tramA, graph, elev, ngt));
    const hullB = buildTramCollisionHull('tram_b', 'Tram B', 'ngt8g', sampleArticulatedTramPose(tramB, graph, elev, ngt));
    const hullP = buildTramCollisionHull('tram_p', 'Tram P', 'ngt8g', sampleArticulatedTramPose(tramParallel, graph, elev, ngt));

    // Same track overlap must collide
    const sameTrack = checkTramHullCollision(hullA, [hullB]);
    expect(sameTrack.colliding).toBe(true);
    expect(sameTrack.otherTramId).toBe('tram_b');

    // Parallel passing track (2.9 m spacing) must NOT falsely collide
    const parallelCheck = checkTramHullCollision(hullA, [hullP]);
    expect(parallelCheck.colliding).toBe(false);
    expect(parallelCheck.minCenterlineDistanceMeters).toBeGreaterThan(TRAM_COLLISION_CONTACT_METERS);
  });

  it('physically prevents a manually driven tram from passing through another tram on the same track and allows reversing away', () => {
    const graph = createCollisionTestTrackGraph();
    const elev = createFlatElevationGrid();
    const specs: FleetSpawnSpec[] = [
      { id: 'tram_player', displayName: 'Player Tram', routeId: 'route_main', startSegmentFraction: 0, modelId: 'ngt8g' },
      { id: 'tram_ahead', displayName: 'Stopped Tram', routeId: 'route_main', startSegmentFraction: 0, modelId: 'ngt8g' },
    ];
    const fleet = new FleetManager(graph, 8 * 3600, specs, elev, 'weekday');
    fleet.selectTram('tram_player');

    const player = fleet.getUnit('tram_player')!;
    const ahead = fleet.getUnit('tram_ahead')!;

    // Place Player at z = 50 m (manual Driver Mode) and Stopped Tram at z = 115 m on the EXACT SAME track
    player.tram.operatingMode = 'manual';
    player.tram.distanceAlongSegmentMeters = 50;
    ahead.tram.operatingMode = 'stopped';
    ahead.tram.distanceAlongSegmentMeters = 115;

    // Sync initial articulated poses
    fleet.step(8 * 3600, 0, { throttle: 0, serviceBrake: 0, emergencyBrake: false }, 'weekday');

    // Player holds FULL THROTTLE straight toward the stopped tram for 15 seconds
    let simTime = 8 * 3600;
    let sawCollisionEvent = false;
    for (let i = 0; i < 150; i++) {
      simTime += 0.1;
      fleet.step(simTime, 0.1, { throttle: 1, serviceBrake: 0, emergencyBrake: false }, 'weekday');
      if (player.lastCollisionEvent) {
        sawCollisionEvent = true;
      }
      // Player MUST NEVER pass through the stopped tram!
      expect(player.tram.distanceAlongSegmentMeters).toBeLessThan(ahead.tram.distanceAlongSegmentMeters - 24);
    }

    expect(sawCollisionEvent).toBe(true);
    expect(player.collidedWithTramId).toBe('tram_ahead');
    expect(player.tram.speedMps).toBe(0);
    expect(player.tram.emergencyBrakeActive).toBe(true);

    // Release E-brake, switch to Reverse, and verify the player CAN cleanly back away!
    player.tram.emergencyBrakeActive = false;
    expect(tryToggleTramDirection(player.tram)).toBe(true);
    const contactDist = player.tram.distanceAlongSegmentMeters;
    for (let i = 0; i < 30; i++) {
      simTime += 0.1;
      fleet.step(simTime, 0.1, { throttle: 1, serviceBrake: 0, emergencyBrake: false }, 'weekday');
    }
    expect(player.tram.distanceAlongSegmentMeters).toBeLessThan(contactDist - 4);
    expect(player.collidedWithTramId).toBeNull();
  });

  it('prevents an AI tram from passing through a manually stopped player tram on the same track', () => {
    const graph = createCollisionTestTrackGraph();
    const elev = createFlatElevationGrid();
    const specs: FleetSpawnSpec[] = [
      { id: 'tram_player', displayName: 'Player Tram', routeId: 'route_main', startSegmentFraction: 0, modelId: 'ngt8g' },
      { id: 'tram_ai_rear', displayName: 'AI Rear Tram', routeId: 'route_main', startSegmentFraction: 0, modelId: 'stadler_tina' },
    ];
    const fleet = new FleetManager(graph, 8 * 3600, specs, elev, 'weekday');
    fleet.selectTram('tram_player');

    const player = fleet.getUnit('tram_player')!;
    const aiRear = fleet.getUnit('tram_ai_rear')!;

    // Player halts manually at z = 140 m; AI 44 m Stadler TINA approaches from z = 50 m behind!
    player.tram.operatingMode = 'manual';
    player.tram.distanceAlongSegmentMeters = 140;
    aiRear.tram.operatingMode = 'automatic';
    aiRear.tram.distanceAlongSegmentMeters = 50;

    let simTime = 8 * 3600;
    fleet.step(simTime, 0, { throttle: 0, serviceBrake: 0, emergencyBrake: false }, 'weekday');

    for (let i = 0; i < 180; i++) {
      simTime += 0.1;
      fleet.step(simTime, 0.1, { throttle: 0, serviceBrake: 0, emergencyBrake: false }, 'weekday');
      // 43.9m TINA half-len (~22m) + 27.6m NGT8G half-len (~13.8m) => center separation must NEVER drop below ~34 m!
      expect(player.tram.distanceAlongSegmentMeters - aiRear.tram.distanceAlongSegmentMeters).toBeGreaterThan(33);
    }

    expect(aiRear.tram.speedMps).toBe(0);
  });
});
