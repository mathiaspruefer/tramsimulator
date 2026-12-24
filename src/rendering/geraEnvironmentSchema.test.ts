import { describe, expect, it } from 'vitest';
import rawHedges from '../../public/data/gera_corridor_hedges.json';
import rawDbRail from '../../public/data/gera_db_rail_m17.json';
import rawTracks from '../../public/data/gera_tracks_m5.json';
import rawTrees from '../../public/data/gera_trees_m17.json';
import rawWater from '../../public/data/gera_water_m17.json';
import { TrackProximityIndex } from '../world/trackClearance';
import { validateGeraCorridorHedgesDataset } from './corridorDetailsRenderer';
import {
  getDbRailViaductLiftMeters,
  validateGeraDbRailDataset,
  validateGeraTreesDataset,
  validateGeraWaterDataset,
} from './geraEnvironmentRenderer';

describe('Gera environment datasets (Water, 100m Corridor Trees & Hedges, DB Rail)', () => {
  it('validates the aligned Weiße Elster & park water mesh', () => {
    const water = validateGeraWaterDataset(rawWater);
    expect(water.v.length).toBeGreaterThan(2000);
    expect(water.i.length).toBeGreaterThan(3000);
    expect(water.i.length % 3).toBe(0);
  });

  it('validates geographically accurate trees strictly within 100 m of the tram tracks', () => {
    const trees = validateGeraTreesDataset(rawTrees);
    expect(trees.count).toBeGreaterThanOrEqual(2000);
    expect(trees.t.length).toBe(trees.count * 4);

    const prox = new TrackProximityIndex(100.5);
    for (const seg of rawTracks.segments) {
      prox.addFlatPolyline(seg.points, 1);
    }

    const q = trees.quantScale;
    for (let i = 0; i < trees.count; i++) {
      const x = trees.t[i * 4]! * q;
      const z = trees.t[i * 4 + 1]! * q;
      expect(prox.isWithinCorridor(x, z)).toBe(true);
    }
  });

  it('validates the OSM corridor hedges & scrub bushes dataset', () => {
    const hedges = validateGeraCorridorHedgesDataset(rawHedges);
    expect(hedges.hedgeCount).toBeGreaterThan(20);
    expect(hedges.bushCount).toBeGreaterThan(50);
  });

  it('validates the DB 1,435 mm mainline heavy-rail polylines', () => {
    const rail = validateGeraDbRailDataset(rawDbRail);
    expect(rail.lines.length).toBeGreaterThan(50);
  });

  it('elevates DB mainline tracks over Line 1 tramway and street at Pforten overpass', () => {
    // Tramway crossing under DB tracks at Pforten
    expect(getDbRailViaductLiftMeters(839.5, -2500.5)).toBeCloseTo(5.85, 2);
    // Street crossing (Gessentalstraße / Straße der Völkerfreundschaft) under DB tracks
    expect(getDbRailViaductLiftMeters(895.2, -2479.9)).toBeCloseTo(5.85, 2);
    // Far outside the viaduct ramps returns 0
    expect(getDbRailViaductLiftMeters(650.0, -2550.0)).toBe(0);
  });
});
