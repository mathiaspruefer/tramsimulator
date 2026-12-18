import type { WorldBoundsMeters } from '../camera/isometricCameraState';
import type { LocalOriginEpsg25832 } from '../world/coordinateConverter';
import type {
  AreaCategory,
  BuildingCategory,
  BuildingRoofStyle,
  RoadCategory,
} from './cityDataSchema';

export interface Lod1BlockSummary {
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
}

export interface TileManifestEntry {
  readonly key: string;
  readonly tx: number;
  readonly tz: number;
  readonly url: string;
  readonly byteSize: number;
  readonly buildingCount: number;
  readonly roadCount: number;
  readonly areaCount: number;
  readonly waterwayCount: number;
  readonly lod2Url?: string;
  readonly lod2BuildingCount?: number;
  readonly orthoUrl?: string;
  readonly orthoCoverage?: number;
  readonly lod1Blocks: readonly Lod1BlockSummary[];
}

export interface GeraDistrictPin {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
}

export interface GeraTileManifest {
  readonly schemaVersion: 1;
  readonly datasetId: string;
  readonly attribution: string;
  readonly sourceDate: string;
  readonly origin: LocalOriginEpsg25832;
  readonly tileSizeMeters: number;
  readonly bounds: WorldBoundsMeters;
  readonly stats: {
    readonly tileCount: number;
    readonly totalBuildings: number;
    readonly totalRoads: number;
    readonly totalAreas: number;
    readonly totalWaterways: number;
    readonly totalTileBytes: number;
    readonly boundarySegments: number;
  };
  readonly lod2Stats?: {
    readonly source: string;
    readonly lod2TileCount: number;
    readonly totalLod2Buildings: number;
    readonly totalLod2Triangles: number;
    readonly totalLod2Bytes: number;
  };
  readonly orthoStats?: {
    readonly source: string;
    readonly orthoTileCount: number;
    readonly resolutionPx: number;
    readonly totalOrthoBytes: number;
  };
  readonly districts: readonly GeraDistrictPin[];
  readonly municipalBoundary: readonly (readonly number[])[];
  readonly tiles: readonly TileManifestEntry[];
}

export interface CompactTileBuilding {
  readonly id: string;
  readonly ring: readonly number[];
  readonly h: number;
  readonly c: BuildingCategory;
  readonly r: BuildingRoofStyle;
}

export interface CompactTileRoad {
  readonly id: string;
  readonly points: readonly number[];
  readonly w: number;
  readonly c: RoadCategory;
}

export interface CompactTileArea {
  readonly id: string;
  readonly ring: readonly number[];
  readonly c: AreaCategory;
}

export interface CompactTileWaterway {
  readonly id: string;
  readonly points: readonly number[];
  readonly widthMeters: number;
}

export interface CityTileData {
  readonly key: string;
  readonly tx: number;
  readonly tz: number;
  readonly bounds: WorldBoundsMeters;
  readonly buildings: readonly CompactTileBuilding[];
  readonly roads: readonly CompactTileRoad[];
  readonly areas: readonly CompactTileArea[];
  readonly waterways: readonly CompactTileWaterway[];
}

export function validateTileManifest(raw: unknown): GeraTileManifest {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Tile manifest must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    throw new Error(`Unsupported tile manifest schemaVersion: ${String(obj.schemaVersion)}`);
  }
  if (typeof obj.tileSizeMeters !== 'number' || obj.tileSizeMeters <= 0) {
    throw new Error('Tile manifest missing positive tileSizeMeters.');
  }
  if (!Array.isArray(obj.tiles) || obj.tiles.length === 0) {
    throw new Error('Tile manifest contains no tiles.');
  }
  if (typeof obj.attribution !== 'string' || obj.attribution.length === 0) {
    throw new Error('Tile manifest missing required attribution.');
  }
  return obj as unknown as GeraTileManifest;
}
