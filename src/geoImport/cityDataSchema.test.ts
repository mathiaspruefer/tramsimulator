import { describe, expect, it } from 'vitest';
import rawCentralGera from '../../public/data/central_gera_m2.json';
import { validateCityDistrictDataset } from './cityDataSchema';

describe('cityDataSchema', () => {
  it('validates the generated real central Gera M2 static dataset', () => {
    const dataset = validateCityDistrictDataset(rawCentralGera as unknown);

    expect(dataset.datasetId).toBe('central-gera-m2');
    expect(dataset.origin.epsg).toBe('EPSG:25832');
    expect(dataset.attribution).toContain('OpenStreetMap');
    expect(dataset.buildings.length).toBeGreaterThan(500);
    expect(dataset.roads.length).toBeGreaterThan(300);
    expect(dataset.landmarks.length).toBeGreaterThanOrEqual(4);
  });

  it('rejects malformed payloads or missing attribution', () => {
    expect(() => validateCityDistrictDataset(null)).toThrow();
    expect(() => validateCityDistrictDataset({ schemaVersion: 99 })).toThrow();
    expect(() =>
      validateCityDistrictDataset({
        schemaVersion: 1,
        datasetId: 'test',
        attribution: '',
        origin: { epsg: 'EPSG:25832' },
        bounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 },
        buildings: [],
        roads: [],
        areas: [],
      }),
    ).toThrow(/attribution/i);
  });
});
