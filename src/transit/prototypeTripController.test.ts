import { describe, expect, it } from 'vitest';
import rawCentralTracks from '../../public/data/central_gera_tracks_m3.json';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import {
  DEFAULT_PLACEHOLDER_TRAM_SPEC,
  createTramStateOnRoute,
  stepTramKinematics,
} from '../vehicles/tramKinematics';
import {
  createPrototypeTrip,
  getTripStatusSnapshot,
  updatePrototypeTrip,
} from './prototypeTripController';

describe('prototypeTripController (Automatic Stop Approach & Dwell)', () => {
  const graph = new TrackGraph(rawCentralTracks as unknown as TrackNetworkDataset);
  const line1 = graph.getPrototypeRoute('proto_line1_central')!;

  it('approaches verified Line 1 stops, stops within tolerance, opens doors, exchanges passengers, and departs', () => {
    const startSec = 8 * 3600;
    const tram = createTramStateOnRoute('tram_auto_dwell', line1.segmentIds, DEFAULT_PLACEHOLDER_TRAM_SPEC, false);
    const trip = createPrototypeTrip('trip_line1_test', line1, graph, startSec, false);

    expect(trip.isPrototypeSchedule).toBe(true);
    expect(trip.stops.length).toBeGreaterThanOrEqual(3);

    let sawDoorsOpen = false;
    let sawBoarding = false;
    let simTime = startSec;

    // Simulate up to 240 seconds at 20 Hz to traverse multiple verified stops
    for (let step = 0; step < 240 * 20; step++) {
      const dt = 0.05;
      simTime += dt;
      updatePrototypeTrip(trip, tram, graph, simTime, dt);
      stepTramKinematics(tram, graph, dt);

      if (tram.doorState === 'open') {
        sawDoorsOpen = true;
        expect(tram.speedMps).toBe(0);
      }
      if (trip.dwellPhase === 'boarding') {
        sawBoarding = true;
      }
      if (trip.stops[0]!.served && trip.stops[1]!.served && tram.doorState === 'closed' && tram.speedMps > 1) {
        break;
      }
    }

    expect(sawDoorsOpen).toBe(true);
    expect(sawBoarding).toBe(true);
    expect(trip.stops[0]!.served).toBe(true);
    expect(trip.stops[1]!.served).toBe(true);
    expect(trip.nextStopIndex).toBeGreaterThanOrEqual(2);
  });

  it('records manual stop boarding when driver halts at a platform and opens doors', () => {
    const startSec = 8 * 3600;
    const tram = createTramStateOnRoute('tram_manual_stop', line1.segmentIds, DEFAULT_PLACEHOLDER_TRAM_SPEC, false);
    const trip = createPrototypeTrip('trip_manual_test', line1, graph, startSec, false);

    // Position tram right at the first verified stop in manual mode
    const firstStop = trip.stops[0]!;
    tram.operatingMode = 'manual';
    tram.segmentId = firstStop.segmentId;
    tram.routeSegmentIndex = line1.segmentIds.indexOf(firstStop.segmentId);
    tram.distanceAlongSegmentMeters = firstStop.distanceAlongSegmentMeters;
    tram.speedMps = 0;

    const beforeSnap = getTripStatusSnapshot(trip, tram, graph);
    expect(beforeSnap.isAtPlatform).toBe(true);
    expect(beforeSnap.atStopName).toBe(firstStop.name);

    tram.doorState = 'open';
    updatePrototypeTrip(trip, tram, graph, startSec + 15, 0.05);

    expect(firstStop.served).toBe(true);
    expect(trip.nextStopIndex).toBe(1);
  });
});
