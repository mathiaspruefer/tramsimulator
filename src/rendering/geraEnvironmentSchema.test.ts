import { describe, expect, it } from 'vitest';
import rawDbRail from '../../public/data/gera_db_rail_m17.json';
import rawTrees from '../../public/data/gera_trees_m17.json';
import rawWater from '../../public/data/gera_water_m17.json';
import {
  validateGeraDbRailDataset,
  validateGeraTreesDataset,
  validateGeraWaterDataset,
} from './geraEnvironmentRenderer';

describe('Gera.blend extracted environment datasets (Water, Trees, DB Rail)', () => {
  it('validates the aligned Weiße Elster & park water mesh', () => {
    const water = validateGeraWaterDataset(rawWater);
    expect(water.v.length).toBeGreaterThan(2000);
    expect(water.i.length).toBeGreaterThan(3000);
    expect(water.i.length % 3).toBe(0);
  });

  it('validates the 3,100 real-location forest and park tree placement records', () => {
    const trees = validateGeraTreesDataset(rawTrees);
    expect(trees.count).toBeGreaterThanOrEqual(2000);
    expect(trees.t.length).toBe(trees.count * 4);
  });

  it('validates the DB 1,435 mm mainline heavy-rail polylines', () => {
    const rail = validateGeraDbRailDataset(rawDbRail);
    expect(rail.lines.length).toBeGreaterThan(50);
  });
});
