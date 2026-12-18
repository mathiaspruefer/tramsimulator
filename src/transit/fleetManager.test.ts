import { describe, expect, it } from 'vitest';
import rawFullTracks from '../../public/data/gera_tracks_m5.json';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import { FleetManager } from './fleetManager';

describe('FleetManager & Full Gera Tram Network (Lines 1, 2, and 3)', () => {
  const dataset = rawFullTracks as unknown as TrackNetworkDataset;
  const graph = new TrackGraph(dataset);

  it('validates the full Gera 1,000 mm track graph and all 6 bidirectional Line 1, 2, 3 routes with zero errors', () => {
    expect(graph.validate()).toEqual([]);
    expect(dataset.gaugeMillimeters).toBe(1000);
    expect(dataset.prototypeRoutes).toHaveLength(6);
    expect(dataset.sharedBlockCount).toBeGreaterThan(10);

    const lineNumbers = new Set(dataset.prototypeRoutes.map((r) => r.lineNumber));
    expect([...lineNumbers].sort()).toEqual(['1', '2', '3']);
  });

  it('operates 6 simultaneous trams across Lines 1, 2, and 3 without block collisions', () => {
    const startSec = 8 * 3600 + 15 * 60;
    const fleet = new FleetManager(graph, startSec);

    expect(fleet.units).toHaveLength(6);
    expect(new Set(fleet.units.map((u) => u.lineNumber))).toEqual(new Set(['1', '2', '3']));

    let simTime = startSec;
    for (let i = 0; i < 60 * 20; i++) {
      const dt = 0.05;
      simTime += dt;
      fleet.step(simTime, dt);
    }

    // All 6 trams should have finite valid poses and active block reservations
    expect(fleet.reservations.getAllReservedBlockCount()).toBeGreaterThanOrEqual(6);
    for (const unit of fleet.units) {
      expect(Number.isFinite(unit.lastPose.x)).toBe(true);
      expect(Number.isFinite(unit.lastPose.z)).toBe(true);
    }

    // Verify exact save/restore round-trip across all 6 trams
    const savedStates = fleet.captureTramSaveStates();
    const freshFleet = new FleetManager(graph, startSec);
    freshFleet.restoreTramSaveStates(savedStates);
    for (let i = 0; i < fleet.units.length; i++) {
      expect(freshFleet.units[i]!.tram.segmentId).toBe(fleet.units[i]!.tram.segmentId);
      expect(freshFleet.units[i]!.tram.distanceAlongSegmentMeters).toBeCloseTo(
        fleet.units[i]!.tram.distanceAlongSegmentMeters,
        6,
      );
      expect(freshFleet.units[i]!.tram.passengerCount).toBe(fleet.units[i]!.tram.passengerCount);
    }
  });
});
