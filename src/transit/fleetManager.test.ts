import { describe, expect, it } from 'vitest';
import realGeraElevation from '../../public/data/gera_elevation_m8.json';
import rawFullTracks from '../../public/data/gera_tracks_m5.json';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import { ElevationGrid, validateElevationDataset } from '../world/elevationGrid';
import { FleetManager } from './fleetManager';

describe('FleetManager & Full Gera Tram Network (Lines 1, 2, 3 & Peak 3E)', () => {
  const dataset = rawFullTracks as unknown as TrackNetworkDataset;
  const graph = new TrackGraph(dataset);
  const elevationGrid = new ElevationGrid(validateElevationDataset(realGeraElevation));

  it('validates the full Gera 1,000 mm track graph and all 8 bidirectional Line 1, 2, 3 & Peak 3E routes', () => {
    expect(graph.validate()).toEqual([]);
    expect(dataset.gaugeMillimeters).toBe(1000);
    expect(dataset.prototypeRoutes).toHaveLength(8);
    expect(dataset.sharedBlockCount).toBeGreaterThan(10);

    const peakRoutes = dataset.prototypeRoutes.filter((r) => r.peakOnly);
    expect(peakRoutes).toHaveLength(2);
    expect(peakRoutes.map((r) => r.id).sort()).toEqual([
      'line3_bieblach_bruete',
      'line3_bruete_bieblach',
    ]);

    const lineNumbers = new Set(dataset.prototypeRoutes.map((r) => r.lineNumber));
    expect([...lineNumbers].sort()).toEqual(['1', '2', '3']);
  });

  it('operates 8 trams in Weekday peak (6 base + 2 Line 3E) and stands down Peak 3E on Sunday', () => {
    const startSec = 8 * 3600 + 15 * 60;
    const fleet = new FleetManager(graph, startSec, undefined, elevationGrid, 'weekday');

    expect(fleet.units).toHaveLength(8);
    expect(fleet.getActiveUnitCount()).toBe(8);
    expect(new Set(fleet.units.map((u) => u.lineNumber))).toEqual(new Set(['1', '2', '3']));

    let simTime = startSec;
    for (let i = 0; i < 60 * 20; i++) {
      const dt = 0.05;
      simTime += dt;
      fleet.step(simTime, dt, undefined, 'weekday');
    }

    // All 8 trams should have finite valid poses, real Gera NHN elevations, and active block reservations
    expect(fleet.reservations.getAllReservedBlockCount()).toBeGreaterThanOrEqual(8);
    for (const unit of fleet.units) {
      expect(Number.isFinite(unit.lastPose.x)).toBe(true);
      expect(Number.isFinite(unit.lastPose.z)).toBe(true);
      expect(unit.currentElevationMetersNhn).toBeGreaterThan(170);
      expect(unit.currentElevationMetersNhn).toBeLessThan(350);
    }

    // Switching to Sunday service stands down Tram 303E & 304E cleanly to 6 active trams
    fleet.step(simTime + 0.05, 0.05, undefined, 'sunday');
    expect(fleet.getActiveUnitCount()).toBe(6);
    const tram303e = fleet.getUnit('tram_303e')!;
    const tram304e = fleet.getUnit('tram_304e')!;
    expect(tram303e.inService).toBe(false);
    expect(tram304e.inService).toBe(false);
    expect(tram303e.tram.speedMps).toBe(0);

    // Switching back to Weekday rush resumes all 8 trams
    fleet.step(simTime + 0.1, 0.05, undefined, 'weekday');
    expect(fleet.getActiveUnitCount()).toBe(8);
    expect(tram303e.inService).toBe(true);

    // Verify exact save/restore round-trip across all 8 trams
    const savedStates = fleet.captureTramSaveStates();
    const freshFleet = new FleetManager(graph, startSec, undefined, elevationGrid, 'weekday');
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
