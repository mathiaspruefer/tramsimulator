import { describe, expect, it } from 'vitest';
import rawCentralTracks from '../../public/data/central_gera_tracks_m3.json';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import {
  DEFAULT_PLACEHOLDER_TRAM_SPEC,
  computeRemainingRouteDistanceMeters,
  computeRouteDistanceMeters,
  computeStoppingDistanceMeters,
  createTramStateOnRoute,
  stepTramKinematics,
  tryToggleTramDirection,
} from './tramKinematics';

describe('tramKinematics (Rail-Locked Distance-Along-Segment Movement)', () => {
  const graph = new TrackGraph(rawCentralTracks as unknown as TrackNetworkDataset);
  const line1 = graph.getPrototypeRoute('proto_line1_central')!;

  it('computes safe stopping distances accurately', () => {
    expect(computeStoppingDistanceMeters(14, 1.4)).toBeCloseTo(70, 5);
    expect(computeStoppingDistanceMeters(0, 1.4)).toBe(0);
  });

  it('traverses multiple real central Gera Line 1 track segments without drifting off rails', () => {
    const tram = createTramStateOnRoute('tram_m3_test', line1.segmentIds, DEFAULT_PLACEHOLDER_TRAM_SPEC, false);
    const initialRemaining = computeRemainingRouteDistanceMeters(tram, graph);
    expect(initialRemaining).toBeGreaterThan(1000);

    let lastPose = stepTramKinematics(tram, graph, 0);
    for (let i = 0; i < 40 * 60; i++) {
      lastPose = stepTramKinematics(tram, graph, 1 / 60);
    }

    expect(tram.routeSegmentIndex).toBeGreaterThan(0);
    expect(tram.speedMps).toBeGreaterThan(0);
    expect(tram.speedMps).toBeLessThanOrEqual(DEFAULT_PLACEHOLDER_TRAM_SPEC.maxSpeedMps + 1e-6);
    expect(Number.isFinite(lastPose.x)).toBe(true);
    expect(Number.isFinite(lastPose.z)).toBe(true);
  });

  it('brakes safely to a stop before the end of a non-looping route', () => {
    const shortRoute = line1.segmentIds.slice(0, 3);
    const tram = createTramStateOnRoute('tram_stop_test', shortRoute, DEFAULT_PLACEHOLDER_TRAM_SPEC, false);

    for (let i = 0; i < 120 * 20; i++) {
      stepTramKinematics(tram, graph, 0.05);
    }

    const remaining = computeRemainingRouteDistanceMeters(tram, graph);
    expect(tram.speedMps).toBe(0);
    expect(remaining).toBeLessThan(4.0);
  });

  it('enforces door interlock and emergency brake in manual Driver Mode', () => {
    const tram = createTramStateOnRoute('tram_manual_test', line1.segmentIds, DEFAULT_PLACEHOLDER_TRAM_SPEC, false);
    tram.operatingMode = 'manual';

    // Door interlock blocks manual throttle
    tram.doorState = 'open';
    stepTramKinematics(tram, graph, 1.0, { throttle: 1, serviceBrake: 0, emergencyBrake: false });
    expect(tram.speedMps).toBe(0);
    expect(tram.signalState).toBe('door_interlock');

    // Close doors and accelerate manually
    tram.doorState = 'closed';
    for (let i = 0; i < 60; i++) {
      stepTramKinematics(tram, graph, 0.1, { throttle: 1, serviceBrake: 0, emergencyBrake: false });
    }
    expect(tram.speedMps).toBeGreaterThan(5);

    // Direction toggle must fail while moving
    expect(tryToggleTramDirection(tram)).toBe(false);

    // Emergency brake decelerates rapidly to 0
    for (let i = 0; i < 60; i++) {
      stepTramKinematics(tram, graph, 0.1, { throttle: 1, serviceBrake: 0, emergencyBrake: true });
    }
    expect(tram.speedMps).toBe(0);
    expect(tram.signalState).toBe('emergency_brake');

    // Release emergency brake, toggle reverse while stopped, and reverse cleanly along rails
    tram.emergencyBrakeActive = false;
    const distBeforeReverse = computeRouteDistanceMeters(tram, graph);
    expect(tryToggleTramDirection(tram)).toBe(true);
    expect(tram.direction).toBe('backward');

    for (let i = 0; i < 30; i++) {
      stepTramKinematics(tram, graph, 0.1, { throttle: 1, serviceBrake: 0, emergencyBrake: false });
    }
    expect(computeRouteDistanceMeters(tram, graph)).toBeLessThan(distBeforeReverse);
  });

  it('applies terrain slope resistance uphill without stalling on Gera hills', () => {
    const flatTram = createTramStateOnRoute('tram_flat', line1.segmentIds);
    const uphillTram = createTramStateOnRoute('tram_uphill', line1.segmentIds);
    flatTram.operatingMode = 'manual';
    uphillTram.operatingMode = 'manual';

    const fullThrottle = { throttle: 1, serviceBrake: 0, emergencyBrake: false };
    for (let i = 0; i < 40; i++) {
      stepTramKinematics(flatTram, graph, 0.1, fullThrottle, null, 0);
      stepTramKinematics(uphillTram, graph, 0.1, fullThrottle, null, 0.06); // +6% uphill grade
    }

    expect(uphillTram.speedMps).toBeGreaterThan(2.0);
    expect(uphillTram.speedMps).toBeLessThan(flatTram.speedMps);
  });
});
