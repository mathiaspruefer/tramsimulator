import { describe, expect, it } from 'vitest';
import geraArcadenTile from '../../public/data/lod2/lod2_-1_-1.json';
import {
  type Lod2TileData,
  expandLod2BucketToBuffers,
} from './lod2TileSchema';

describe('lod2TileSchema (Official Thuringia TLBG LoD2 3D Buildings)', () => {
  it('loads and validates the real Central Gera / Gera Arcaden LoD2 tile (-1_-1)', () => {
    const tile = geraArcadenTile as unknown as Lod2TileData;
    expect(tile.schemaVersion).toBe(1);
    expect(tile.key).toBe('-1_-1');
    expect(tile.buildingCount).toBeGreaterThan(100);
    expect(tile.walls.commercial).toBeDefined();
    expect(tile.roofs.flat).toBeDefined();
    expect(tile.roofs.terracotta).toBeDefined();
  });

  it('expands quantized decimeter LoD2 faces into valid outward-facing Babylon VertexData buffers', () => {
    // Simple upward-facing horizontal roof triangle in Babylon LH space: (0,10,0) -> (10,10,0) -> (10,10,10)
    const buffers = expandLod2BucketToBuffers(
      {
        p: [0, 100, 0, 100, 100, 0, 100, 100, 100],
        i: [0, 1, 2],
      },
      -500,
      -500,
      false,
    );
    expect(buffers).not.toBeNull();
    expect(buffers!.positions[0]).toBeCloseTo(-500, 4);
    expect(buffers!.positions[1]).toBeCloseTo(10, 4);
    // Outward normal (C-A) x (B-A) must point straight UP (+Y = +1)
    expect(buffers!.normals[0]).toBeCloseTo(0, 4);
    expect(buffers!.normals[1]).toBeCloseTo(1, 4);
    expect(buffers!.normals[2]).toBeCloseTo(0, 4);
  });
});
