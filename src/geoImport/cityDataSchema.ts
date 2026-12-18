import type { WorldBoundsMeters } from '../camera/isometricCameraState';
import type { LocalOriginEpsg25832 } from '../world/coordinateConverter';

export type BuildingCategory = 'landmark' | 'commercial' | 'residential' | 'civic' | 'auxiliary';
export type BuildingRoofStyle = 'terracotta' | 'slate' | 'flat';
export type BuildingHeightSource = 'osm_height' | 'osm_levels' | 'default_estimate';
export type RoadCategory = 'arterial' | 'local' | 'pedestrian' | 'footway';
export type AreaCategory = 'park' | 'water' | 'plaza';

export interface CityBuildingFeature {
  readonly id: string;
  /** Flat [x0, z0, x1, z1, ...] CCW ring in local Gera meters */
  readonly ring: readonly number[];
  readonly heightMeters: number;
  readonly heightSource: BuildingHeightSource;
  readonly category: BuildingCategory;
  readonly roofStyle: BuildingRoofStyle;
  readonly name?: string;
}

export interface CityRoadFeature {
  readonly id: string;
  /** Flat [x0, z0, x1, z1, ...] polyline in local Gera meters */
  readonly points: readonly number[];
  readonly widthMeters: number;
  readonly category: RoadCategory;
  readonly name?: string;
}

export interface CityAreaFeature {
  readonly id: string;
  readonly ring: readonly number[];
  readonly category: AreaCategory;
}

export interface CityLandmarkPin {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly osmRef: string;
}

export interface CityDistrictDataset {
  readonly schemaVersion: 1;
  readonly datasetId: string;
  readonly attribution: string;
  readonly sourceDate: string;
  readonly sourceSha256: string;
  readonly origin: LocalOriginEpsg25832;
  readonly bounds: WorldBoundsMeters;
  readonly stats: {
    readonly buildingCount: number;
    readonly roadCount: number;
    readonly areaCount: number;
    readonly landmarkCount: number;
    readonly heightSources: {
      readonly osmHeight: number;
      readonly osmLevels: number;
      readonly defaultEstimate: number;
    };
  };
  readonly landmarks: readonly CityLandmarkPin[];
  readonly areas: readonly CityAreaFeature[];
  readonly roads: readonly CityRoadFeature[];
  readonly buildings: readonly CityBuildingFeature[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isFlatCoordinateArray(value: unknown, minCoords: number): value is number[] {
  if (!Array.isArray(value) || value.length < minCoords || value.length % 2 !== 0) {
    return false;
  }
  for (const v of value) {
    if (!isFiniteNumber(v)) {
      return false;
    }
  }
  return true;
}

/**
 * Strictly validates a loaded static city district JSON payload at the runtime boundary.
 */
export function validateCityDistrictDataset(raw: unknown): CityDistrictDataset {
  if (!isObject(raw)) {
    throw new Error('City dataset must be a JSON object.');
  }
  if (raw.schemaVersion !== 1) {
    throw new Error(`Unsupported city dataset schemaVersion: ${String(raw.schemaVersion)}`);
  }
  if (typeof raw.datasetId !== 'string' || raw.datasetId.length === 0) {
    throw new Error('City dataset missing valid datasetId.');
  }
  if (typeof raw.attribution !== 'string' || raw.attribution.length === 0) {
    throw new Error('City dataset missing required license attribution text.');
  }
  if (!isObject(raw.origin) || raw.origin.epsg !== 'EPSG:25832') {
    throw new Error('City dataset origin must use EPSG:25832.');
  }
  if (
    !isObject(raw.bounds) ||
    !isFiniteNumber(raw.bounds.minX) ||
    !isFiniteNumber(raw.bounds.maxX) ||
    !isFiniteNumber(raw.bounds.minZ) ||
    !isFiniteNumber(raw.bounds.maxZ) ||
    raw.bounds.minX >= raw.bounds.maxX ||
    raw.bounds.minZ >= raw.bounds.maxZ
  ) {
    throw new Error('City dataset bounds are invalid.');
  }
  if (!Array.isArray(raw.buildings) || !Array.isArray(raw.roads) || !Array.isArray(raw.areas)) {
    throw new Error('City dataset must contain buildings, roads, and areas arrays.');
  }

  for (const b of raw.buildings) {
    if (
      !isObject(b) ||
      typeof b.id !== 'string' ||
      !isFlatCoordinateArray(b.ring, 6) ||
      !isFiniteNumber(b.heightMeters) ||
      b.heightMeters <= 0
    ) {
      throw new Error(`Invalid building entry in city dataset: ${JSON.stringify(b)}`);
    }
  }

  for (const r of raw.roads) {
    if (
      !isObject(r) ||
      typeof r.id !== 'string' ||
      !isFlatCoordinateArray(r.points, 4) ||
      !isFiniteNumber(r.widthMeters) ||
      r.widthMeters <= 0
    ) {
      throw new Error(`Invalid road entry in city dataset: ${JSON.stringify(r)}`);
    }
  }

  for (const a of raw.areas) {
    if (!isObject(a) || typeof a.id !== 'string' || !isFlatCoordinateArray(a.ring, 6)) {
      throw new Error(`Invalid area entry in city dataset: ${JSON.stringify(a)}`);
    }
  }

  return raw as unknown as CityDistrictDataset;
}
