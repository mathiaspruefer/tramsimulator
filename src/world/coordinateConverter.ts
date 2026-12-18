export interface Wgs84Coord {
  readonly latDeg: number;
  readonly lonDeg: number;
}

export interface Epsg25832Coord {
  readonly eastingMeters: number;
  readonly northingMeters: number;
  readonly elevationMeters?: number;
}

export interface LocalWorldCoord {
  /** +X = East from local Gera origin (meters) */
  readonly x: number;
  /** +Y = Up from local reference elevation (meters) */
  readonly y: number;
  /** +Z = North from local Gera origin (meters) */
  readonly z: number;
}

export interface LocalOriginEpsg25832 {
  readonly epsg: 'EPSG:25832';
  readonly name: string;
  readonly eastingMeters: number;
  readonly northingMeters: number;
  readonly elevationMeters: number;
}

/**
 * Permanent local coordinate anchor for Gera Tram Simulator in ETRS89 / UTM Zone 32N.
 * Anchored in central Gera (~50.8800° N, 12.0800° E) between Heinrichstraße,
 * Gera Hauptbahnhof, Theater Gera, and St. Johanniskirche.
 */
export const GERA_LOCAL_ORIGIN: LocalOriginEpsg25832 = {
  epsg: 'EPSG:25832',
  name: 'Central Gera Anchor (Heinrichstraße / Hauptbahnhof / Theater)',
  eastingMeters: 716600,
  northingMeters: 5641000,
  elevationMeters: 0,
};

// GRS80 ellipsoid parameters (ETRS89 / EPSG:25832, UTM Zone 32N)
const GRS80_A = 6378137.0;
const GRS80_F = 1 / 298.257222101;
const GRS80_E2 = GRS80_F * (2 - GRS80_F);
const GRS80_E = Math.sqrt(GRS80_E2);

const UTM32_CENTRAL_MERIDIAN_DEG = 9.0;
const UTM_K0 = 0.9996;
const UTM_FALSE_EASTING = 500000.0;
const UTM_FALSE_NORTHING = 0.0;

// Third flattening n and Krüger-Karney 4th-order Transverse Mercator series
const N = GRS80_F / (2 - GRS80_F);
const N2 = N * N;
const N3 = N2 * N;
const N4 = N2 * N2;

const MERIDION_A = (GRS80_A / (1 + N)) * (1 + N2 / 4 + N4 / 64);

const ALPHA = [
  0,
  (1 / 2) * N - (2 / 3) * N2 + (5 / 16) * N3 + (41 / 180) * N4,
  (13 / 48) * N2 - (3 / 5) * N3 + (557 / 1440) * N4,
  (61 / 240) * N3 - (103 / 140) * N4,
  (49561 / 161280) * N4,
] as const;

const BETA = [
  0,
  (1 / 2) * N - (2 / 3) * N2 + (37 / 96) * N3 - (1 / 360) * N4,
  (1 / 48) * N2 + (1 / 15) * N3 - (437 / 1440) * N4,
  (17 / 480) * N3 - (37 / 840) * N4,
  (4397 / 161280) * N4,
] as const;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Projects ETRS89/WGS84 geodetic coordinates (EPSG:4326) into
 * ETRS89 / UTM Zone 32N (EPSG:25832) meters using the Krüger-Karney series.
 */
export function wgs84ToEpsg25832(coord: Wgs84Coord): Epsg25832Coord {
  const phi = coord.latDeg * DEG_TO_RAD;
  const dLambda = (coord.lonDeg - UTM32_CENTRAL_MERIDIAN_DEG) * DEG_TO_RAD;

  const tau = Math.tan(phi);
  const sigma = Math.sinh(GRS80_E * Math.atanh((GRS80_E * tau) / Math.hypot(1, tau)));
  const tauPrime = tau * Math.hypot(1, sigma) - sigma * Math.hypot(1, tau);

  const xiPrime = Math.atan2(tauPrime, Math.cos(dLambda));
  const etaPrime = Math.asinh(Math.sin(dLambda) / Math.hypot(tauPrime, Math.cos(dLambda)));

  let xi = xiPrime;
  let eta = etaPrime;

  for (let j = 1; j <= 4; j++) {
    const a = ALPHA[j] ?? 0;
    xi += a * Math.sin(2 * j * xiPrime) * Math.cosh(2 * j * etaPrime);
    eta += a * Math.cos(2 * j * xiPrime) * Math.sinh(2 * j * etaPrime);
  }

  return {
    eastingMeters: UTM_FALSE_EASTING + UTM_K0 * MERIDION_A * eta,
    northingMeters: UTM_FALSE_NORTHING + UTM_K0 * MERIDION_A * xi,
  };
}

/**
 * Converts ETRS89 / UTM Zone 32N (EPSG:25832) meters back to geodetic
 * latitude/longitude degrees (EPSG:4326).
 */
export function epsg25832ToWgs84(coord: Epsg25832Coord): Wgs84Coord {
  const xi = (coord.northingMeters - UTM_FALSE_NORTHING) / (UTM_K0 * MERIDION_A);
  const eta = (coord.eastingMeters - UTM_FALSE_EASTING) / (UTM_K0 * MERIDION_A);

  let xiPrime = xi;
  let etaPrime = eta;

  for (let j = 1; j <= 4; j++) {
    const b = BETA[j] ?? 0;
    xiPrime -= b * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etaPrime -= b * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }

  const sinhEtaPrime = Math.sinh(etaPrime);
  const cosXiPrime = Math.cos(xiPrime);
  const tauPrime = Math.sin(xiPrime) / Math.hypot(sinhEtaPrime, cosXiPrime);
  const dLambda = Math.atan2(sinhEtaPrime, cosXiPrime);

  // Invert tauPrime -> tau via Newton-Raphson (converges to machine precision in <= 5 iterations)
  let tau = tauPrime;
  for (let iter = 0; iter < 6; iter++) {
    const hypotTau = Math.hypot(1, tau);
    const sigma = Math.sinh(GRS80_E * Math.atanh((GRS80_E * tau) / hypotTau));
    const tauI = tau * Math.hypot(1, sigma) - sigma * hypotTau;
    const dTau =
      ((tauPrime - tauI) * (1 + (1 - GRS80_E2) * tau * tau)) /
      ((1 - GRS80_E2) * hypotTau * Math.hypot(1, tauI));
    tau += dTau;
    if (Math.abs(dTau) < 1e-13) {
      break;
    }
  }

  return {
    latDeg: Math.atan(tau) * RAD_TO_DEG,
    lonDeg: UTM32_CENTRAL_MERIDIAN_DEG + dLambda * RAD_TO_DEG,
  };
}

/**
 * Converts EPSG:25832 meters into local Gera 3D world meters (+X East, +Z North, +Y Up).
 */
export function epsg25832ToLocal(
  coord: Epsg25832Coord,
  origin: LocalOriginEpsg25832 = GERA_LOCAL_ORIGIN,
): LocalWorldCoord {
  return {
    x: coord.eastingMeters - origin.eastingMeters,
    y: (coord.elevationMeters ?? origin.elevationMeters) - origin.elevationMeters,
    z: coord.northingMeters - origin.northingMeters,
  };
}

/**
 * Converts local Gera 3D world meters back to EPSG:25832 projected meters.
 */
export function localToEpsg25832(
  local: LocalWorldCoord,
  origin: LocalOriginEpsg25832 = GERA_LOCAL_ORIGIN,
): Epsg25832Coord {
  return {
    eastingMeters: origin.eastingMeters + local.x,
    northingMeters: origin.northingMeters + local.z,
    elevationMeters: origin.elevationMeters + local.y,
  };
}

/**
 * Convenience helper converting WGS84 (EPSG:4326) -> EPSG:25832 -> Local Gera meters.
 */
export function wgs84ToLocal(
  coord: Wgs84Coord,
  origin: LocalOriginEpsg25832 = GERA_LOCAL_ORIGIN,
  elevationMeters = 0,
): LocalWorldCoord {
  const utm = wgs84ToEpsg25832(coord);
  return epsg25832ToLocal({ ...utm, elevationMeters }, origin);
}

/**
 * Convenience helper converting Local Gera meters -> EPSG:25832 -> WGS84 (EPSG:4326).
 */
export function localToWgs84(
  local: LocalWorldCoord,
  origin: LocalOriginEpsg25832 = GERA_LOCAL_ORIGIN,
): Wgs84Coord {
  return epsg25832ToWgs84(localToEpsg25832(local, origin));
}

/**
 * Computes planar Euclidean distance in meters between two local points on the XZ plane.
 */
export function localDistanceMeters(a: LocalWorldCoord, b: LocalWorldCoord): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/**
 * Spherical Haversine distance in meters for independent cross-checking of metric projections.
 */
export function haversineDistanceMeters(a: Wgs84Coord, b: Wgs84Coord): number {
  const meanEarthRadiusMeters = 6371008.8;
  const dLat = (b.latDeg - a.latDeg) * DEG_TO_RAD;
  const dLon = (b.lonDeg - a.lonDeg) * DEG_TO_RAD;
  const lat1 = a.latDeg * DEG_TO_RAD;
  const lat2 = b.latDeg * DEG_TO_RAD;

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * meanEarthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(h)));
}
