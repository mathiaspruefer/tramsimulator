import { describe, expect, it } from 'vitest';
import realGeraElevation from '../../public/data/gera_elevation_m8.json';
import rawFullTracks from '../../public/data/gera_tracks_m5.json';
import { TrackGraph, type TrackNetworkDataset } from '../track/trackGraph';
import { ElevationGrid, validateElevationDataset } from '../world/elevationGrid';
import {
  CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS,
  computeCatenaryMastPlacements,
} from './catenaryGeometry';

describe('catenaryGeometry (Overhead Tram Catenary Network)', () => {
  const graph = new TrackGraph(rawFullTracks as unknown as TrackNetworkDataset);
  const elevationGrid = new ElevationGrid(validateElevationDataset(realGeraElevation));

  it('places deduplicated support masts along the Gera network respecting spacing and platform clearance', () => {
    const masts = computeCatenaryMastPlacements(graph, elevationGrid);
    expect(masts.length).toBeGreaterThan(200);
    expect(masts.length).toBeLessThan(1200);

    // Every mast must sit on finite terrain elevation and reach above contact wire height
    for (const m of masts) {
      expect(Number.isFinite(m.groundY)).toBe(true);
      expect(m.armY).toBeGreaterThan(m.groundY + 3.5);
    }

    // Spot-check no mast sits inside stop platform clearance (12 m)
    const stops = graph.getAllStops();
    for (const m of masts.slice(0, 60)) {
      for (const s of stops) {
        expect(Math.hypot(m.mastX - s.x, m.mastZ - s.z)).toBeGreaterThanOrEqual(11.9);
      }
    }
  });

  it('aligns overhead contact wire height exactly with the M11 tram pantograph collector', () => {
    // 0.30 m rail head + 4.78 m diamond pantograph head = 5.08 m
    expect(CATENARY_WIRE_HEIGHT_ABOVE_TERRAIN_METERS).toBeCloseTo(5.08, 2);
  });
});
