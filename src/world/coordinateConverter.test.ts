import { describe, expect, it } from 'vitest';
import {
  GERA_LOCAL_ORIGIN,
  epsg25832ToLocal,
  epsg25832ToWgs84,
  haversineDistanceMeters,
  localDistanceMeters,
  localToEpsg25832,
  localToWgs84,
  wgs84ToEpsg25832,
  wgs84ToLocal,
} from './coordinateConverter';

describe('coordinateConverter (EPSG:4326 <-> EPSG:25832 <-> Local Gera Meters)', () => {
  // Verified OSM coordinates from data/raw/osm/2026-12-18/central_gera_overpass.json
  const geraHbf = { latDeg: 50.883269, lonDeg: 12.077913 };
  const heinrichstrasse = { latDeg: 50.875898, lonDeg: 12.079458 };
  const theaterGera = { latDeg: 50.883421, lonDeg: 12.074248 };

  it('maps the locked EPSG:25832 Gera origin to exact local (0, 0, 0)', () => {
    const local = epsg25832ToLocal({
      eastingMeters: GERA_LOCAL_ORIGIN.eastingMeters,
      northingMeters: GERA_LOCAL_ORIGIN.northingMeters,
      elevationMeters: GERA_LOCAL_ORIGIN.elevationMeters,
    });
    expect(local).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('projects central Gera into expected UTM Zone 32N easting/northing ranges', () => {
    const hbfUtm = wgs84ToEpsg25832(geraHbf);
    // Gera (~50.88N, 12.08E) lies in UTM 32N around E ≈ 716,500 m, N ≈ 5,640,800 m
    expect(hbfUtm.eastingMeters).toBeGreaterThan(715000);
    expect(hbfUtm.eastingMeters).toBeLessThan(718000);
    expect(hbfUtm.northingMeters).toBeGreaterThan(5639000);
    expect(hbfUtm.northingMeters).toBeLessThan(5642000);
  });

  it('achieves sub-millimeter round-trip precision for WGS84 <-> EPSG:25832', () => {
    for (const point of [geraHbf, heinrichstrasse, theaterGera]) {
      const utm = wgs84ToEpsg25832(point);
      const back = epsg25832ToWgs84(utm);
      expect(Math.abs(back.latDeg - point.latDeg)).toBeLessThan(1e-9);
      expect(Math.abs(back.lonDeg - point.lonDeg)).toBeLessThan(1e-9);
    }
  });

  it('achieves exact round-trip precision for EPSG:25832 <-> Local Gera meters', () => {
    const utm = wgs84ToEpsg25832(geraHbf);
    const local = epsg25832ToLocal({ ...utm, elevationMeters: 205.4 });
    const restored = localToEpsg25832(local);

    expect(restored.eastingMeters).toBeCloseTo(utm.eastingMeters, 9);
    expect(restored.northingMeters).toBeCloseTo(utm.northingMeters, 9);
    expect(restored.elevationMeters).toBeCloseTo(205.4, 9);

    const wgsBack = localToWgs84(local);
    expect(Math.abs(wgsBack.latDeg - geraHbf.latDeg)).toBeLessThan(1e-9);
    expect(Math.abs(wgsBack.lonDeg - geraHbf.lonDeg)).toBeLessThan(1e-9);
  });

  it('preserves real-world metric distances and cardinal orientation between central Gera landmarks', () => {
    const hbfLocal = wgs84ToLocal(geraHbf);
    const heinrichLocal = wgs84ToLocal(heinrichstrasse);
    const theaterLocal = wgs84ToLocal(theaterGera);

    // Gera Hauptbahnhof is north of Heinrichstraße (+Z) and east of Theater Gera (+X)
    expect(hbfLocal.z).toBeGreaterThan(heinrichLocal.z);
    expect(hbfLocal.x).toBeGreaterThan(theaterLocal.x);

    // Planar UTM distance matches independent spherical Haversine distance within 0.5%
    const utmDistHbfHeinrich = localDistanceMeters(hbfLocal, heinrichLocal);
    const haversineHbfHeinrich = haversineDistanceMeters(geraHbf, heinrichstrasse);
    expect(Math.abs(utmDistHbfHeinrich - haversineHbfHeinrich) / haversineHbfHeinrich).toBeLessThan(
      0.005,
    );

    const utmDistHbfTheater = localDistanceMeters(hbfLocal, theaterLocal);
    const haversineHbfTheater = haversineDistanceMeters(geraHbf, theaterGera);
    expect(Math.abs(utmDistHbfTheater - haversineHbfTheater) / haversineHbfTheater).toBeLessThan(
      0.005,
    );
  });
});
