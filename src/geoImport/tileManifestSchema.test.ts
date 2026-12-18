import { describe, expect, it } from 'vitest';
import rawManifest from '../../public/data/gera_tile_manifest.json';
import { validateTileManifest } from './tileManifestSchema';

describe('tileManifestSchema (Full Gera 500 m Spatial Tile Index)', () => {
  it('validates the generated full Gera tile manifest with 20,000+ buildings and municipal boundary', () => {
    const manifest = validateTileManifest(rawManifest as unknown);

    expect(manifest.tileSizeMeters).toBe(500);
    expect(manifest.attribution).toContain('OpenStreetMap');
    expect(manifest.tiles.length).toBeGreaterThan(200);
    expect(manifest.stats.totalBuildings).toBeGreaterThan(20000);
    expect(manifest.stats.totalRoads).toBeGreaterThan(5000);
    expect(manifest.municipalBoundary.length).toBeGreaterThan(10);
    expect(manifest.districts.length).toBeGreaterThanOrEqual(6);
  });
});
