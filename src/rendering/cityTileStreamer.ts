import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { GroundImageryMode, QualityPreset } from '../saveLoad/saveGameSchema';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { ElevationGrid } from '../world/elevationGrid';
import type { TrackCorridorClearanceIndex } from '../world/trackClearance';
import type {
  AreaCategory,
  BuildingRoofStyle,
  RoadCategory,
} from '../geoImport/cityDataSchema';
import {
  type ExpandedLod2MeshBuffers,
  type Lod2FaceBucket,
  type Lod2TileData,
  expandLod2BucketToBuffers,
  expandLod2WallsByGeraStyle,
  selectGeraFacadeStyle,
} from '../geoImport/lod2TileSchema';
import type {
  CityTileData,
  GeraTileManifest,
  TileManifestEntry,
} from '../geoImport/tileManifestSchema';
import {
  type ArchitecturalTexturePack,
  type GeraFacadeStyle,
  createArchitecturalTexturePack,
} from './facadeTextureAtlas';
import type { GoogleMapsTileService } from './googleMapsTileService';
import type { RoadTrafficSimulation, TrafficRoadPath } from '../traffic/roadTrafficSimulation';
import {
  ensureCounterClockwiseXZ,
  triangulatePolygonXZ,
  type Point2D,
} from '../world/polygonTriangulator';
import type { TileCoord } from '../world/tileIndex';
import {
  DEFAULT_TILE_STREAMING_CONFIG,
  type TileLodLevel,
  type TileStreamingConfig,
  computeTileStreamingPlan,
} from '../world/tileStreamingPolicy';
import type { LightingController } from './lightingController';

export interface TileStreamingStats {
  readonly loadedLod3Count: number;
  readonly loadedLod2Count: number;
  readonly loadedLod2MeshCount: number;
  readonly loadedOrthoCount: number;
  readonly pendingFetchCount: number;
  readonly totalManifestTiles: number;
  readonly totalDisposedCount: number;
}

class TileMeshBatchBuilder {
  public readonly positions: number[] = [];
  public readonly normals: number[] = [];
  public readonly uvs: number[] = [];
  public readonly indices: number[] = [];

  public addUpwardPolygon(
    flatRing: readonly number[],
    yMeters: number,
    uvScale = 0.05,
    elevationGrid?: ElevationGrid,
  ): void {
    const rawPts: Point2D[] = [];
    for (let i = 0; i < flatRing.length; i += 2) {
      rawPts.push({ x: flatRing[i]!, z: flatRing[i + 1]! });
    }
    const ccw = ensureCounterClockwiseXZ(rawPts);
    if (ccw.length < 3) return;
    const tris = triangulatePolygonXZ(ccw);
    if (tris.length < 3) return;

    const baseVertex = this.positions.length / 3;
    for (const pt of ccw) {
      const y = elevationGrid ? elevationGrid.sampleLocalY(pt.x, pt.z) + yMeters : yMeters;
      this.positions.push(pt.x, y, pt.z);
      this.normals.push(0, 1, 0);
      this.uvs.push(pt.x * uvScale, pt.z * uvScale);
    }
    for (let i = 0; i < tris.length; i += 3) {
      this.indices.push(baseVertex + tris[i]!, baseVertex + tris[i + 1]!, baseVertex + tris[i + 2]!);
    }
  }

  public addExtrudedWalls(flatRing: readonly number[], baseY: number, heightMeters: number): void {
    const rawPts: Point2D[] = [];
    for (let i = 0; i < flatRing.length; i += 2) {
      rawPts.push({ x: flatRing[i]!, z: flatRing[i + 1]! });
    }
    const ccw = ensureCounterClockwiseXZ(rawPts);
    if (ccw.length < 3) return;

    const topY = baseY + heightMeters;
    const vRepeat = Math.max(0.25, heightMeters / 12.8);

    for (let i = 0; i < ccw.length; i++) {
      const a = ccw[i]!;
      const b = ccw[(i + 1) % ccw.length]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.05) continue;

      const nx = dz / segLen;
      const nz = -dx / segLen;
      const uRepeat = Math.max(0.25, segLen / 13.6);

      const baseIdx = this.positions.length / 3;
      this.positions.push(a.x, baseY, a.z, b.x, baseY, b.z, b.x, topY, b.z, a.x, topY, a.z);
      this.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
      this.uvs.push(0, 0, uRepeat, 0, uRepeat, vRepeat, 0, vRepeat);
      this.indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
    }
  }

  public addRibbon(
    flatPoints: readonly number[],
    widthMeters: number,
    yOffsetMeters: number,
    elevationGrid?: ElevationGrid,
    maxSubdivStepMeters = 28,
  ): void {
    const halfW = widthMeters * 0.5;
    const count = flatPoints.length / 2;
    if (count < 2) return;

    for (let i = 0; i < count - 1; i++) {
      const x0 = flatPoints[i * 2]!;
      const z0 = flatPoints[i * 2 + 1]!;
      const x1 = flatPoints[(i + 1) * 2]!;
      const z1 = flatPoints[(i + 1) * 2 + 1]!;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;

      const ex = (dx / len) * Math.min(halfW * 0.4, 1.4);
      const ez = (dz / len) * Math.min(halfW * 0.4, 1.4);
      const px = (-dz / len) * halfW;
      const pz = (dx / len) * halfW;

      const startX = x0 - ex;
      const startZ = z0 - ez;
      const endX = x1 + ex;
      const endZ = z1 + ez;
      const totalSpan = Math.hypot(endX - startX, endZ - startZ);
      const steps = elevationGrid ? Math.max(1, Math.ceil(totalSpan / maxSubdivStepMeters)) : 1;

      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const ax = startX + (endX - startX) * t0;
        const az = startZ + (endZ - startZ) * t0;
        const bx = startX + (endX - startX) * t1;
        const bz = startZ + (endZ - startZ) * t1;

        const v0x = ax + px;
        const v0z = az + pz;
        const v1x = ax - px;
        const v1z = az - pz;
        const v2x = bx - px;
        const v2z = bz - pz;
        const v3x = bx + px;
        const v3z = bz + pz;

        const y0 = elevationGrid ? elevationGrid.sampleLocalY(v0x, v0z) + yOffsetMeters : yOffsetMeters;
        const y1 = elevationGrid ? elevationGrid.sampleLocalY(v1x, v1z) + yOffsetMeters : yOffsetMeters;
        const y2 = elevationGrid ? elevationGrid.sampleLocalY(v2x, v2z) + yOffsetMeters : yOffsetMeters;
        const y3 = elevationGrid ? elevationGrid.sampleLocalY(v3x, v3z) + yOffsetMeters : yOffsetMeters;

        const baseIdx = this.positions.length / 3;
        this.positions.push(v0x, y0, v0z, v1x, y1, v1z, v2x, y2, v2z, v3x, y3, v3z);
        this.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        this.uvs.push(0, t0 * (len / widthMeters), 1, t0 * (len / widthMeters), 1, t1 * (len / widthMeters), 0, t1 * (len / widthMeters));
        this.indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
      }
    }
  }

  public buildMesh(name: string, scene: Scene, material: StandardMaterial): Mesh | null {
    if (this.indices.length === 0) return null;
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.uvs = this.uvs;
    data.indices = this.indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

interface GroundPatchVisual {
  readonly mesh: Mesh;
  readonly material: StandardMaterial;
  readonly texture: Texture | DynamicTexture;
}

interface LoadedTileVisual {
  readonly key: string;
  readonly data: CityTileData;
  readonly lod2Data: Lod2TileData | null;
  readonly orthoUrl: string | null;
  lod: 2 | 3;
  meshes: Mesh[];
  fpSurfaceMeshes: Mesh[];
  orthoPatch: GroundPatchVisual | null;
  satellitePatch: GroundPatchVisual | null;
  hasTrafficRegistered: boolean;
}

function createTerrainTexture(scene: Scene): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('gera_full_terrain_tex', size, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Neutral bright base so per-vertex hypsometric elevation tinting shines naturally
  ctx.fillStyle = '#ece9e1';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1400; i++) {
    const x = (i * 197 + 37) % size;
    const y = (i * 353 + 71) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,252,240,0.045)' : 'rgba(40,36,28,0.045)';
    ctx.fillRect(x, y, 2 + (i % 4), 2 + ((i * 3) % 4));
  }
  ctx.strokeStyle = 'rgba(180, 160, 120, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  tex.update();
  tex.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  tex.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  return tex;
}

/**
 * Builds the continuous 3D contoured Gera terrain mesh (125 m DEM grid)
 * with smooth central-difference normals and classic-RTS hypsometric valley/upland tinting.
 */
function buildGeraTerrainMesh(
  scene: Scene,
  elevationGrid: ElevationGrid,
  material: StandardMaterial,
): Mesh {
  const { minX, minZ, cellSizeMeters, cols, rows } = elevationGrid.dataset;
  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 4);
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    const z = minZ + r * cellSizeMeters;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * cellSizeMeters;
      const idx = r * cols + c;
      const y = elevationGrid.sampleLocalY(x, z);

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      const yL = elevationGrid.sampleLocalY(x - cellSizeMeters, z);
      const yR = elevationGrid.sampleLocalY(x + cellSizeMeters, z);
      const yD = elevationGrid.sampleLocalY(x, z - cellSizeMeters);
      const yU = elevationGrid.sampleLocalY(x, z + cellSizeMeters);
      const dhdx = (yR - yL) / (2 * cellSizeMeters);
      const dhdz = (yU - yD) / (2 * cellSizeMeters);
      const nLen = Math.hypot(-dhdx, 1, -dhdz);
      normals[idx * 3] = -dhdx / nLen;
      normals[idx * 3 + 1] = 1 / nLen;
      normals[idx * 3 + 2] = -dhdz / nLen;

      // Align 500 m texture grid cells 1:1 with the 500 m spatial tile system
      uvs[idx * 2] = x / 500;
      uvs[idx * 2 + 1] = z / 500;

      // Subtle classic-RTS hypsometric tint: Elster valley sage -> central stone -> upland hills
      const slopeShade = Math.max(0.84, 1.0 - Math.hypot(dhdx, dhdz) * 0.9);
      let cr = 0.62;
      let cg = 0.6;
      let cb = 0.51;
      if (y < -2) {
        const t = Math.min(1, (-2 - y) / 14);
        cr = 0.62 - 0.1 * t;
        cg = 0.6 - 0.02 * t;
        cb = 0.51 - 0.05 * t;
      } else if (y > 12) {
        const t = Math.min(1, (y - 12) / 55);
        cr = 0.62 + 0.04 * t;
        cg = 0.6 + 0.02 * t;
        cb = 0.51 - 0.06 * t;
      }
      colors[idx * 4] = cr * slopeShade;
      colors[idx * 4 + 1] = cg * slopeShade;
      colors[idx * 4 + 2] = cb * slopeShade;
      colors[idx * 4 + 3] = 1.0;
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = r * cols + (c + 1);
      const i11 = (r + 1) * cols + (c + 1);
      const i01 = (r + 1) * cols + c;
      // CCW in XZ facing +Y (matching ElevationGrid barycentric diagonal i00 -> i11)
      indices.push(i00, i10, i11, i00, i11, i01);
    }
  }

  const mesh = new Mesh('gera_m8_contoured_terrain', scene);
  const vData = new VertexData();
  vData.positions = positions;
  vData.normals = normals;
  vData.uvs = uvs;
  vData.colors = colors;
  vData.indices = indices;
  vData.applyToMesh(mesh);
  mesh.material = material;
  mesh.receiveShadows = true;
  mesh.freezeWorldMatrix();
  return mesh;
}

function extractTrafficRoadsFromTile(tile: CityTileData): TrafficRoadPath[] {
  const out: TrafficRoadPath[] = [];
  for (const r of tile.roads) {
    if (r.c !== 'arterial' && r.c !== 'local') continue;
    let len = 0;
    for (let i = 0; i < r.points.length - 2; i += 2) {
      len += Math.hypot(r.points[i + 2]! - r.points[i]!, r.points[i + 3]! - r.points[i + 1]!);
    }
    if (len < 30) continue;
    out.push({
      id: r.id,
      tileKey: tile.key,
      points: r.points,
      lengthMeters: len,
      speedMps: r.c === 'arterial' ? 11.5 : 7.5,
    });
  }
  return out;
}

/**
 * Progressive 500 m spatial tile streamer & 3-level LOD renderer for the entire city of Gera.
 * - LOD 3 (near 3x3 tiles): full textured buildings, night windows, shadows, all roads, parks, White Elster, ambient traffic.
 * - LOD 2 (outer 5x5 ring): simplified shadow-free volumes + major roads/parks/water.
 * - LOD 1 (distant Gera horizon): single ThinInstance draw call of coarse silhouette blocks for unloaded tiles.
 */
export class CityTileStreamer {
  private readonly scene: Scene;
  private readonly lighting: LightingController;
  private readonly manifest: GeraTileManifest;
  private readonly elevationGrid: ElevationGrid;
  private readonly googleMapsService?: GoogleMapsTileService;
  private readonly config: TileStreamingConfig;
  private readonly trafficSim: RoadTrafficSimulation;

  private readonly manifestByKey = new Map<string, TileManifestEntry>();
  private readonly availableCoords = new Map<string, TileCoord>();
  private readonly loadedTiles = new Map<string, LoadedTileVisual>();
  private readonly inFlightFetches = new Set<string>();
  private readonly desiredLodByKey = new Map<string, TileLodLevel>();

  private readonly sharedMaterials: StandardMaterial[] = [];
  private readonly sharedTextures: Array<DynamicTexture | Texture> = [];
  private readonly archTextures: ArchitecturalTexturePack;
  private readonly staticMeshes: Mesh[] = [];
  private readonly staticShadowMat: StandardMaterial;
  private readonly areaMats: Record<AreaCategory, StandardMaterial>;
  private readonly roadMats: Record<RoadCategory, StandardMaterial>;
  private readonly wallMats: Record<GeraFacadeStyle, StandardMaterial>;
  private readonly roofMats: Record<BuildingRoofStyle, StandardMaterial>;
  private readonly lod2WallMat: StandardMaterial;
  private readonly lod2RoofMat: StandardMaterial;
  private readonly lod1ThinBox: Mesh;
  private readonly treeTrunkMesh: Mesh;
  private readonly treeCanopyMesh: Mesh;
  private readonly streetlampPoolMesh: Mesh;
  private readonly streetlampPoolMat: StandardMaterial;
  private readonly groundMesh: Mesh;
  private readonly trackClearance?: TrackCorridorClearanceIndex;
  private suppressedTileKeys = new Set<string>();
  private suppressedBuildingTileKeys = new Set<string>();

  private activeConfig: TileStreamingConfig;
  private qualityPreset: QualityPreset = 'high';
  private zoomIndex = 3;
  private groundImageryMode: GroundImageryMode = 'ortho';
  private firstPersonMode = false;
  private lastCenterKey = '';
  private totalDisposedCount = 0;
  private isDisposed = false;

  public constructor(
    scene: Scene,
    lighting: LightingController,
    manifest: GeraTileManifest,
    trafficSim: RoadTrafficSimulation,
    elevationGrid: ElevationGrid,
    config: TileStreamingConfig = DEFAULT_TILE_STREAMING_CONFIG,
    googleMapsService?: GoogleMapsTileService,
    trackClearance?: TrackCorridorClearanceIndex,
  ) {
    this.scene = scene;
    this.lighting = lighting;
    this.manifest = manifest;
    this.elevationGrid = elevationGrid;
    this.googleMapsService = googleMapsService;
    this.trackClearance = trackClearance;
    this.trafficSim = trafficSim;
    this.config = { ...config, tileSizeMeters: manifest.tileSizeMeters };
    this.activeConfig = { ...this.config };

    for (const t of manifest.tiles) {
      this.manifestByKey.set(t.key, t);
      this.availableCoords.set(t.key, { tx: t.tx, tz: t.tz });
    }

    // 1. Continuous 3D contoured Gera terrain mesh (125 m real DEM elevation grid)
    const terrainTex = createTerrainTexture(scene);
    this.sharedTextures.push(terrainTex);
    const groundMat = new StandardMaterial('gera_m8_terrain_mat', scene);
    groundMat.diffuseTexture = terrainTex;
    groundMat.diffuseColor = Color3.White();
    groundMat.specularColor = new Color3(0.03, 0.03, 0.03);
    this.sharedMaterials.push(groundMat);
    const ground = buildGeraTerrainMesh(scene, elevationGrid, groundMat);
    this.groundMesh = ground;
    this.staticMeshes.push(ground);

    // 2. Official Gera municipal boundary cartographic ribbon (AGS 16052000), draped on terrain
    const boundaryBatch = new TileMeshBatchBuilder();
    for (const seg of manifest.municipalBoundary) {
      boundaryBatch.addRibbon(seg, 14, 0.25, elevationGrid, 60);
    }
    const boundaryMat = new StandardMaterial('gera_municipal_boundary_mat', scene);
    boundaryMat.diffuseColor = new Color3(0.76, 0.62, 0.34);
    boundaryMat.alpha = 0.65;
    this.sharedMaterials.push(boundaryMat);
    const boundaryMesh = boundaryBatch.buildMesh('gera_municipal_boundary', scene, boundaryMat);
    if (boundaryMesh) this.staticMeshes.push(boundaryMesh);

    // 3. Shared bespoke 512x512 architectural facade & roof materials for LOD 3 & LOD 2 tiles
    this.archTextures = createArchitecturalTexturePack(scene);

    const makeSimpleMat = (name: string, color: Color3, spec = 0.05): StandardMaterial => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = color;
      m.specularColor = new Color3(spec, spec, spec);
      this.sharedMaterials.push(m);
      return m;
    };

    // Flicker-free static ground drop-shadow material for stylized/non-ortho tiles
    this.staticShadowMat = makeSimpleMat('gera_static_shadow_mat', new Color3(0.06, 0.08, 0.11), 0);
    this.staticShadowMat.disableLighting = true;
    this.staticShadowMat.alpha = 0.24;

    const loadFpTex = (url: string, uScale = 1, vScale = 1): Texture => {
      const t = new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      t.wrapU = Texture.WRAP_ADDRESSMODE;
      t.wrapV = Texture.WRAP_ADDRESSMODE;
      t.uScale = uScale;
      t.vScale = vScale;
      t.anisotropicFilteringLevel = 8;
      this.sharedTextures.push(t);
      return t;
    };

    const makeTexturedSurfaceMat = (
      name: string,
      albedoUrl: string,
      normalUrl: string,
      uScale: number,
      vScale: number,
      tint: Color3,
      specular = 0.08,
      bumpLevel = 0.72,
    ): StandardMaterial => {
      const m = makeSimpleMat(name, tint, specular);
      m.diffuseTexture = loadFpTex(albedoUrl, uScale, vScale);
      m.bumpTexture = loadFpTex(normalUrl, uScale, vScale);
      m.bumpTexture.level = bumpLevel;
      return m;
    };

    this.areaMats = {
      park: makeTexturedSurfaceMat(
        'tile_area_park',
        './assets/textures/fp/grass_meadow_albedo.jpg',
        './assets/textures/fp/grass_meadow_normal.jpg',
        1.6,
        1.6,
        new Color3(0.96, 1.0, 0.94),
        0.04,
        0.78,
      ),
      water: makeSimpleMat('tile_area_water', new Color3(0.22, 0.43, 0.54), 0.25),
      plaza: makeTexturedSurfaceMat(
        'tile_area_plaza',
        './assets/textures/fp/road_cobble_albedo.jpg',
        './assets/textures/fp/road_cobble_normal.jpg',
        2.2,
        2.2,
        new Color3(0.96, 0.94, 0.90),
        0.08,
        0.72,
      ),
    };

    this.roadMats = {
      footway: makeTexturedSurfaceMat(
        'tile_road_footway',
        './assets/textures/fp/road_cobble_albedo.jpg',
        './assets/textures/fp/road_cobble_normal.jpg',
        1.0,
        1.0,
        new Color3(0.96, 0.94, 0.90),
        0.06,
        0.65,
      ),
      pedestrian: makeTexturedSurfaceMat(
        'tile_road_pedestrian',
        './assets/textures/fp/road_cobble_albedo.jpg',
        './assets/textures/fp/road_cobble_normal.jpg',
        1.6,
        1.6,
        new Color3(0.98, 0.95, 0.90),
        0.08,
        0.70,
      ),
      local: makeTexturedSurfaceMat(
        'tile_road_local',
        './assets/textures/fp/road_local_albedo.jpg',
        './assets/textures/fp/road_local_normal.jpg',
        1.0,
        0.85,
        new Color3(0.96, 0.97, 0.98),
        0.10,
        0.68,
      ),
      arterial: makeTexturedSurfaceMat(
        'tile_road_arterial',
        './assets/textures/fp/road_arterial_albedo.jpg',
        './assets/textures/fp/road_arterial_normal.jpg',
        1.0,
        0.75,
        new Color3(0.96, 0.97, 0.98),
        0.12,
        0.72,
      ),
    };

    const makeWallMat = (style: GeraFacadeStyle, tint: Color3): StandardMaterial => {
      const m = makeSimpleMat(`tile_wall_${style}`, tint, 0.28);
      const texSet = this.archTextures.walls[style];
      m.diffuseTexture = texSet.diffuse;
      m.bumpTexture = texSet.bump;
      m.bumpTexture.level = 0.78;
      if (texSet.specular) {
        m.specularTexture = texSet.specular;
        m.specularColor = new Color3(0.55, 0.62, 0.72);
        m.specularPower = 42;
      }
      if (texSet.nightEmissive) {
        texSet.nightEmissive.level = 0;
        m.emissiveTexture = texSet.nightEmissive;
        m.emissiveColor = Color3.Black();
        // Add emissive windows directly instead of multiplying by dark glass diffuse pixels!
        m.useEmissiveAsIllumination = true;
      }
      return m;
    };

    this.wallMats = {
      gruenderzeit_ochre: makeWallMat('gruenderzeit_ochre', new Color3(1.0, 0.98, 0.94)),
      gruenderzeit_terracotta: makeWallMat('gruenderzeit_terracotta', new Color3(1.0, 0.96, 0.94)),
      plattenbau_wbs70: makeWallMat('plattenbau_wbs70', new Color3(0.98, 0.98, 0.97)),
      commercial_modern: makeWallMat('commercial_modern', new Color3(0.98, 0.98, 0.99)),
      brick_industrial: makeWallMat('brick_industrial', new Color3(1.0, 0.96, 0.93)),
      landmark_heritage: makeWallMat('landmark_heritage', new Color3(1.0, 0.98, 0.93)),
      auxiliary: makeWallMat('auxiliary', new Color3(0.9, 0.88, 0.84)),
    };

    const makeRoofMat = (style: BuildingRoofStyle, tint: Color3): StandardMaterial => {
      const m = makeSimpleMat(`tile_roof_${style}`, tint, 0.12);
      const roofSet = this.archTextures.roofs[style];
      m.diffuseTexture = roofSet.diffuse;
      m.bumpTexture = roofSet.bump;
      m.bumpTexture.level = 0.68;
      return m;
    };

    this.roofMats = {
      terracotta: makeRoofMat('terracotta', new Color3(0.98, 0.94, 0.91)),
      slate: makeRoofMat('slate', new Color3(0.94, 0.96, 1.0)),
      flat: makeRoofMat('flat', new Color3(0.95, 0.95, 0.94)),
    };

    this.lod2WallMat = makeSimpleMat('tile_lod2_wall', new Color3(0.95, 0.92, 0.88), 0.06);
    const lod2WallSet = this.archTextures.walls.gruenderzeit_ochre;
    this.lod2WallMat.diffuseTexture = lod2WallSet.diffuse;
    if (lod2WallSet.nightEmissive) {
      this.lod2WallMat.emissiveTexture = lod2WallSet.nightEmissive;
      this.lod2WallMat.emissiveColor = Color3.Black();
      this.lod2WallMat.useEmissiveAsIllumination = true;
    }
    this.lod2RoofMat = makeSimpleMat('tile_lod2_roof', new Color3(0.58, 0.38, 0.3), 0.05);

    // 4. Legacy LOD 1 giant 96x96 m silhouette boxes disabled — real zoom-adaptive LoD2 + DOP20 tiles
    //    render cleanly across all zoom levels without ever burying tram tracks under beige monoliths.
    this.lod1ThinBox = CreateBox('gera_lod1_distant_silhouettes', { size: 1 }, scene);
    const lod1Mat = makeSimpleMat('gera_lod1_mat', new Color3(0.64, 0.58, 0.5), 0.03);
    this.lod1ThinBox.material = lod1Mat;
    this.lod1ThinBox.isPickable = false;
    this.lod1ThinBox.isVisible = false;
    this.lod1ThinBox.setEnabled(false);
    this.staticMeshes.push(this.lod1ThinBox);

    // 5. Blender PBR-textured instanced park trees (2 ThinInstance draw calls for all loaded LOD 3 parks!)
    this.treeTrunkMesh = CreateCylinder(
      'gera_park_tree_trunks',
      { height: 2.8, diameterTop: 0.34, diameterBottom: 0.58, tessellation: 8 },
      scene,
    );
    const trunkMat = makeTexturedSurfaceMat(
      'gera_tree_trunk_mat',
      './assets/textures/fp/tree_bark_albedo.jpg',
      './assets/textures/fp/tree_bark_normal.jpg',
      1.5,
      2.0,
      new Color3(0.95, 0.92, 0.88),
      0.04,
      0.86,
    );
    this.treeTrunkMesh.material = trunkMat;
    this.treeTrunkMesh.isPickable = false;
    this.treeTrunkMesh.alwaysSelectAsActiveMesh = true;
    this.treeTrunkMesh.isVisible = false;
    this.staticMeshes.push(this.treeTrunkMesh);

    const parkCanopyParts = [
      { d: 4.1, pos: [0, 0, 0] as const, sc: [1.06, 0.86, 1.02] as const },
      { d: 3.1, pos: [1.05, -0.25, 0.55] as const, sc: [0.95, 0.82, 0.92] as const },
      { d: 3.0, pos: [-0.98, -0.35, -0.45] as const, sc: [0.94, 0.82, 0.95] as const },
      { d: 2.7, pos: [0.25, 1.1, -0.35] as const, sc: [0.92, 0.8, 0.9] as const },
    ].map((c, idx) => {
      const s = CreateSphere(`gera_park_canopy_lobe_${idx}`, { diameter: c.d, segments: 7 }, scene);
      s.position.set(c.pos[0], c.pos[1], c.pos[2]);
      s.scaling.set(c.sc[0], c.sc[1], c.sc[2]);
      return s;
    });
    const mergedParkCanopy = Mesh.MergeMeshes(parkCanopyParts, true, true, undefined, false, false);
    this.treeCanopyMesh =
      mergedParkCanopy ?? CreateSphere('gera_park_tree_canopies', { diameter: 4.8, segments: 7 }, scene);
    this.treeCanopyMesh.name = 'gera_park_tree_canopies';
    const canopyMat = makeTexturedSurfaceMat(
      'gera_tree_canopy_mat',
      './assets/textures/fp/tree_foliage_deciduous_albedo.jpg',
      './assets/textures/fp/tree_foliage_deciduous_normal.jpg',
      2.3,
      2.3,
      new Color3(0.92, 0.98, 0.88),
      0.06,
      0.84,
    );
    this.treeCanopyMesh.material = canopyMat;
    this.treeCanopyMesh.isPickable = false;
    this.treeCanopyMesh.alwaysSelectAsActiveMesh = true;
    this.treeCanopyMesh.isVisible = false;
    this.staticMeshes.push(this.treeCanopyMesh);

    // 6. Night streetlamp soft feathered radial ground glow pools (1 ThinInstance draw call, visible at Night!)
    const lampPoolTex = new DynamicTexture('gera_arterial_lamp_pool_tex', 128, scene, false);
    lampPoolTex.hasAlpha = true;
    {
      const lctx = lampPoolTex.getContext() as unknown as CanvasRenderingContext2D;
      lctx.clearRect(0, 0, 128, 128);
      const grad = lctx.createRadialGradient(64, 64, 3, 64, 64, 60);
      grad.addColorStop(0, 'rgba(255, 214, 132, 0.72)');
      grad.addColorStop(0.45, 'rgba(255, 174, 72, 0.28)');
      grad.addColorStop(1, 'rgba(255, 165, 65, 0)');
      lctx.fillStyle = grad;
      lctx.fillRect(0, 0, 128, 128);
      lampPoolTex.update(true);
    }
    this.sharedTextures.push(lampPoolTex);

    this.streetlampPoolMesh = CreateDisc(
      'gera_night_streetlamp_pools',
      { radius: 8.5, tessellation: 16 },
      scene,
    );
    this.streetlampPoolMat = makeSimpleMat('gera_streetlamp_pool_mat', Color3.Black(), 0);
    this.streetlampPoolMat.diffuseTexture = lampPoolTex;
    this.streetlampPoolMat.emissiveTexture = lampPoolTex;
    this.streetlampPoolMat.emissiveColor = new Color3(1, 1, 1);
    this.streetlampPoolMat.disableLighting = true;
    this.streetlampPoolMat.useAlphaFromDiffuseTexture = true;
    this.streetlampPoolMat.alphaMode = Constants.ALPHA_ADD;
    this.streetlampPoolMat.alpha = 0.42;
    this.streetlampPoolMat.disableDepthWrite = true;
    this.streetlampPoolMesh.material = this.streetlampPoolMat;
    this.streetlampPoolMesh.isPickable = false;
    this.streetlampPoolMesh.alwaysSelectAsActiveMesh = true;
    this.streetlampPoolMesh.isVisible = false;
    this.staticMeshes.push(this.streetlampPoolMesh);

    this.rebuildLod1Silhouettes();
  }

  public setNightStreetlampsVisible(isNight: boolean): void {
    this.streetlampPoolMesh.isVisible = isNight && this.streetlampPoolMesh.thinInstanceCount > 0;
  }

  private nightLightIntensity = 1.0;

  public setNightLightIntensity(multiplier: number): void {
    this.nightLightIntensity = Math.max(0.15, Math.min(1.8, multiplier));
  }

  public setNightBlend(nightBlend: number): void {
    const level = Math.max(0, Math.min(1, nightBlend)) * 0.62 * this.nightLightIntensity;
    for (const pair of Object.values(this.archTextures.walls)) {
      if (pair.nightEmissive) {
        pair.nightEmissive.level = level;
      }
    }
  }

  /**
   * Temporarily suppresses LoD2/OSM/DOP20 visuals on specific 500 m tiles (used when
   * overlaying the Google Photorealistic 3D Tiles central-Gera test patch) and lowers the
   * coarse DEM terrain plane slightly so it never pokes through photogrammetry streets.
   */
  public setSuppressedTileKeys(keys: readonly string[]): void {
    this.suppressedTileKeys = new Set(keys);
    this.groundMesh.unfreezeWorldMatrix();
    this.groundMesh.position.y = this.suppressedTileKeys.size > 0 ? -12.0 : 0;
    this.groundMesh.computeWorldMatrix(true);
    this.groundMesh.freezeWorldMatrix();
    for (const tile of this.loadedTiles.values()) {
      this.applyTileSuppression(tile);
    }
    this.rebuildInstancedEnvironmentProps();
  }

  /**
   * Suppresses ONLY building/surface meshes (keeping DOP20 aerial ground visible!) on specific
   * tiles overlapped by a localized 3D photogrammetry region (e.g., Lusan 3D), preventing
   * LoD2 buildings from poking through while avoiding empty ground gaps around the patch edges.
   */
  public setSuppressedBuildingTileKeys(keys: readonly string[]): void {
    this.suppressedBuildingTileKeys = new Set(keys);
    for (const tile of this.loadedTiles.values()) {
      this.applyTileSuppression(tile);
    }
    this.rebuildInstancedEnvironmentProps();
  }

  private applyTileSuppression(tile: LoadedTileVisual): void {
    const fullVisible = !this.suppressedTileKeys.has(tile.key);
    const meshesVisible = fullVisible && !this.suppressedBuildingTileKeys.has(tile.key);
    for (const m of tile.meshes) {
      m.isVisible = meshesVisible;
    }
    for (const m of tile.fpSurfaceMeshes) {
      m.isVisible = meshesVisible;
      m.setEnabled(meshesVisible && this.firstPersonMode);
    }
    if (tile.orthoPatch) {
      tile.orthoPatch.mesh.isVisible = fullVisible;
    }
    if (tile.satellitePatch) {
      tile.satellitePatch.mesh.isVisible = fullVisible;
    }
  }

  /**
   * Toggles high-detail Blender-baked PBR street-level road & grass meshes on nearby LOD 3
   * ortho tiles so First-Person Cab Mode has sharp asphalt, cobblestones & meadow grass up close
   * while Isometric Overview preserves the crisp 2025 DOP20 aerial orthophoto mosaic!
   */
  public setFirstPersonMode(enabled: boolean): void {
    if (this.firstPersonMode === enabled) return;
    this.firstPersonMode = enabled;
    // Keep legacy LOD 1 giant blocks permanently hidden in both Aerial and First-Person modes
    this.lod1ThinBox.setEnabled(false);
    for (const tile of this.loadedTiles.values()) {
      const visible =
        !this.suppressedTileKeys.has(tile.key) && !this.suppressedBuildingTileKeys.has(tile.key);
      for (const m of tile.fpSurfaceMeshes) {
        m.setEnabled(visible && enabled);
      }
    }
  }

  public setQualityPreset(preset: QualityPreset, camX: number, camZ: number): void {
    this.qualityPreset = preset;
    this.recomputeActiveStreamingConfig();
    this.updateAroundCamera(camX, camZ, true);
  }

  /**
   * Adapts the streamed real LoD2 + DOP20 tile radius to the active zoom preset
   * so wide city/network views (Zoom 1-3) show authentic 3D LoD2 buildings & aerial tiles
   * across the whole visible viewport instead of empty margins or coarse boxes.
   */
  public setZoomIndex(zoomIndex: number, camX: number, camZ: number): void {
    const clamped = Math.max(0, Math.min(4, Math.round(zoomIndex)));
    if (clamped === this.zoomIndex) return;
    this.zoomIndex = clamped;
    this.recomputeActiveStreamingConfig();
    this.updateAroundCamera(camX, camZ, true);
  }

  private recomputeActiveStreamingConfig(): void {
    if (this.qualityPreset === 'balanced') {
      const lod2Radius = this.zoomIndex <= 1 ? 3 : this.zoomIndex === 2 ? 2 : 1;
      this.activeConfig = {
        ...this.config,
        lod3RadiusTiles: this.zoomIndex === 0 ? 0 : 1,
        lod2RadiusTiles: lod2Radius,
        unloadRadiusTiles: lod2Radius + 1,
      };
      return;
    }

    // High quality: zoom-adaptive LoD2 + DOP20 coverage up to 11x11 (5.5 km) in Gesamtnetz view
    let lod3Radius = 1;
    let lod2Radius = 2;
    if (this.zoomIndex === 0) {
      lod3Radius = 0;
      lod2Radius = 5;
    } else if (this.zoomIndex === 1) {
      lod3Radius = 1;
      lod2Radius = 4;
    } else if (this.zoomIndex === 2) {
      lod3Radius = 1;
      lod2Radius = 3;
    }
    this.activeConfig = {
      ...this.config,
      lod3RadiusTiles: lod3Radius,
      lod2RadiusTiles: lod2Radius,
      unloadRadiusTiles: lod2Radius + 1,
    };
  }

  public setGroundImageryMode(mode: GroundImageryMode): void {
    if (this.groundImageryMode === mode) {
      this.refreshSatelliteOverlays();
      return;
    }
    this.groundImageryMode = mode;
    for (const tile of this.loadedTiles.values()) {
      // Rebuild flat OSM road/park layers & ortho/satellite patches for the new ground mode
      for (const m of tile.meshes) {
        m.dispose(false, false);
      }
      for (const m of tile.fpSurfaceMeshes) {
        m.dispose(false, false);
      }
      const useOrtho = this.shouldShowOrthoForTile(tile);
      const built = this.buildTileMeshes(tile.data, tile.lod, tile.lod2Data, useOrtho);
      tile.meshes = built.meshes;
      tile.fpSurfaceMeshes = built.fpSurfaceMeshes;
      this.applyTileSuppression(tile);

      if (useOrtho && !tile.orthoPatch) {
        tile.orthoPatch = this.createOrthoPatch(tile);
      } else if (!useOrtho && tile.orthoPatch) {
        this.disposeGroundPatch(tile.orthoPatch);
        tile.orthoPatch = null;
      }
    }
    this.refreshSatelliteOverlays();
  }

  public getStats(): TileStreamingStats {
    let loadedLod3Count = 0;
    let loadedLod2Count = 0;
    let loadedLod2MeshCount = 0;
    let loadedOrthoCount = 0;
    for (const tile of this.loadedTiles.values()) {
      if (tile.lod === 3) loadedLod3Count++;
      else loadedLod2Count++;
      if (tile.lod2Data) loadedLod2MeshCount++;
      if (tile.orthoPatch) loadedOrthoCount++;
    }
    return {
      loadedLod3Count,
      loadedLod2Count,
      loadedLod2MeshCount,
      loadedOrthoCount,
      pendingFetchCount: this.inFlightFetches.size,
      totalManifestTiles: this.manifest.tiles.length,
      totalDisposedCount: this.totalDisposedCount,
    };
  }

  /**
   * Re-syncs optional live Google Maps Satellite terrain patches across all loaded LOD 3 tiles
   * when the user selects Google Live mode or configures an API key.
   */
  public refreshSatelliteOverlays(): void {
    const active =
      this.groundImageryMode === 'google_live' && Boolean(this.googleMapsService?.isActive());
    this.areaMats.park.alpha = active ? 0.28 : 1.0;
    this.areaMats.plaza.alpha = active ? 0.24 : 1.0;

    for (const tile of this.loadedTiles.values()) {
      if (active && tile.lod === 3) {
        if (!tile.satellitePatch) {
          void this.attachSatellitePatch(tile);
        }
      } else if (tile.satellitePatch) {
        this.disposeGroundPatch(tile.satellitePatch);
        tile.satellitePatch = null;
      }
    }
  }

  /**
   * Evaluates camera position against the 500 m spatial tile grid, triggering
   * progressive fetches, LOD upgrades/downgrades, and clean GPU disposal of distant tiles.
   */
  public updateAroundCamera(
    cameraTargetX: number,
    cameraTargetZ: number,
    force = false,
    firstPersonHeadingRad: number | null = null,
  ): void {
    if (this.isDisposed) return;

    const fpHint =
      firstPersonHeadingRad !== null ? { headingRad: firstPersonHeadingRad } : null;
    const plan = computeTileStreamingPlan(
      cameraTargetX,
      cameraTargetZ,
      this.availableCoords,
      new Set(this.loadedTiles.keys()),
      this.activeConfig,
      fpHint,
    );

    const sector =
      firstPersonHeadingRad !== null
        ? Math.round(((firstPersonHeadingRad % (Math.PI * 2)) + Math.PI * 2) / (Math.PI / 4)) % 8
        : -1;
    const centerKey = `${plan.centerTile.tx}_${plan.centerTile.tz}_fp${sector}`;
    if (!force && centerKey === this.lastCenterKey) {
      return;
    }
    this.lastCenterKey = centerKey;

    let lod1Dirty = false;

    // 1. Dispose distant unloaded tiles cleanly to prevent GPU/JS memory leaks
    for (const key of plan.keysToUnload) {
      this.unloadTile(key);
      lod1Dirty = true;
    }

    // 2. Record desired LOD per tile and fetch/upgrade/downgrade
    this.desiredLodByKey.clear();
    for (const item of plan.desiredTiles) {
      this.desiredLodByKey.set(item.key, item.lod);
      const targetLod: 2 | 3 = item.lod === 3 ? 3 : 2;
      const existing = this.loadedTiles.get(item.key);

      if (existing) {
        if (existing.lod !== targetLod) {
          this.rebuildTileAtLod(existing, targetLod);
        }
      } else if (!this.inFlightFetches.has(item.key)) {
        void this.fetchAndMountTile(item.key);
      }
    }

    if (lod1Dirty) {
      this.rebuildLod1Silhouettes();
      this.rebuildInstancedEnvironmentProps();
    }
  }

  public dispose(): void {
    this.isDisposed = true;
    for (const key of [...this.loadedTiles.keys()]) {
      this.unloadTile(key);
    }
    for (const mesh of this.staticMeshes) {
      mesh.dispose();
    }
    for (const mat of this.sharedMaterials) {
      mat.dispose();
    }
    for (const tex of this.sharedTextures) {
      tex.dispose();
    }
    this.archTextures.dispose();
  }

  private async fetchAndMountTile(key: string): Promise<void> {
    const meta = this.manifestByKey.get(key);
    if (!meta) return;

    this.inFlightFetches.add(key);
    try {
      const [tileRes, lod2Res] = await Promise.all([
        fetch(meta.url),
        meta.lod2Url ? fetch(meta.lod2Url).catch(() => null) : Promise.resolve(null),
      ]);
      if (!tileRes.ok) return;
      const tileData = (await tileRes.json()) as CityTileData;
      const lod2Data =
        lod2Res && lod2Res.ok ? ((await lod2Res.json()) as Lod2TileData) : null;
      if (this.isDisposed) return;

      // Discard if camera moved away while fetch was in flight
      const desired = this.desiredLodByKey.get(key);
      if (!desired || desired === 1) return;

      const targetLod: 2 | 3 = desired === 3 ? 3 : 2;
      const orthoUrl = meta.orthoUrl ?? null;
      const useOrtho = this.groundImageryMode === 'ortho' && orthoUrl !== null;
      const built = this.buildTileMeshes(tileData, targetLod, lod2Data, useOrtho);

      const visual: LoadedTileVisual = {
        key,
        data: tileData,
        lod2Data,
        orthoUrl,
        lod: targetLod,
        meshes: built.meshes,
        fpSurfaceMeshes: built.fpSurfaceMeshes,
        orthoPatch: null,
        satellitePatch: null,
        hasTrafficRegistered: false,
      };
      if (useOrtho) {
        visual.orthoPatch = this.createOrthoPatch(visual);
      }
      if (targetLod === 3) {
        this.trafficSim.addTileRoads(key, extractTrafficRoadsFromTile(tileData));
        visual.hasTrafficRegistered = true;
      }

      this.loadedTiles.set(key, visual);
      this.applyTileSuppression(visual);
      if (
        targetLod === 3 &&
        this.groundImageryMode === 'google_live' &&
        this.googleMapsService?.isActive()
      ) {
        void this.attachSatellitePatch(visual);
      }
      this.rebuildLod1Silhouettes();
      this.rebuildInstancedEnvironmentProps();
    } catch (err) {
      this.lastCenterKey = '';
      console.warn(`[TileStreamer] Failed loading tile ${key}:`, err);
    } finally {
      this.inFlightFetches.delete(key);
    }
  }

  private shouldShowOrthoForTile(tile: LoadedTileVisual): boolean {
    return this.groundImageryMode === 'ortho' && tile.orthoUrl !== null;
  }

  private rebuildTileAtLod(tile: LoadedTileVisual, nextLod: 2 | 3): void {
    for (const m of tile.meshes) {
      m.dispose(false, false);
    }
    for (const m of tile.fpSurfaceMeshes) {
      m.dispose(false, false);
    }
    const useOrtho = this.shouldShowOrthoForTile(tile);
    const built = this.buildTileMeshes(tile.data, nextLod, tile.lod2Data, useOrtho);
    tile.meshes = built.meshes;
    tile.fpSurfaceMeshes = built.fpSurfaceMeshes;
    tile.lod = nextLod;
    this.applyTileSuppression(tile);

    if (nextLod === 3 && !tile.hasTrafficRegistered) {
      this.trafficSim.addTileRoads(tile.key, extractTrafficRoadsFromTile(tile.data));
      tile.hasTrafficRegistered = true;
    } else if (nextLod === 2 && tile.hasTrafficRegistered) {
      this.trafficSim.removeTileRoads(tile.key);
      tile.hasTrafficRegistered = false;
    }

    if (
      nextLod === 3 &&
      this.groundImageryMode === 'google_live' &&
      this.googleMapsService?.isActive()
    ) {
      if (!tile.satellitePatch) void this.attachSatellitePatch(tile);
    } else if (tile.satellitePatch) {
      this.disposeGroundPatch(tile.satellitePatch);
      tile.satellitePatch = null;
    }
    this.rebuildInstancedEnvironmentProps();
  }

  private unloadTile(key: string): void {
    const existing = this.loadedTiles.get(key);
    if (!existing) return;

    if (existing.hasTrafficRegistered) {
      this.trafficSim.removeTileRoads(key);
    }
    if (existing.orthoPatch) {
      this.disposeGroundPatch(existing.orthoPatch);
      existing.orthoPatch = null;
    }
    if (existing.satellitePatch) {
      this.disposeGroundPatch(existing.satellitePatch);
      existing.satellitePatch = null;
    }
    for (const mesh of existing.meshes) {
      mesh.dispose(false, false);
    }
    for (const mesh of existing.fpSurfaceMeshes) {
      mesh.dispose(false, false);
    }
    this.loadedTiles.delete(key);
    this.totalDisposedCount++;
  }

  private disposeGroundPatch(patch: GroundPatchVisual): void {
    patch.mesh.dispose(false, false);
    patch.material.dispose(false, false);
    patch.texture.dispose();
  }

  private buildContouredPatchMesh(name: string, tx: number, tz: number, yOffset: number): Mesh {
    const size = this.manifest.tileSizeMeters;
    const minX = tx * size;
    const minZ = tz * size;
    const sub = 4; // Exact 125 m sub-grid matching Gera's DEM mesh triangles
    const step = size / sub;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let r = 0; r <= sub; r++) {
      const z = minZ + r * step;
      for (let c = 0; c <= sub; c++) {
        const x = minX + c * step;
        const y = this.elevationGrid.sampleLocalY(x, z) + yOffset;
        positions.push(x, y, z);
        normals.push(0, 1, 0);
        uvs.push(c / sub, r / sub);
      }
    }
    const stride = sub + 1;
    for (let r = 0; r < sub; r++) {
      for (let c = 0; c < sub; c++) {
        const i00 = r * stride + c;
        const i10 = r * stride + (c + 1);
        const i11 = (r + 1) * stride + (c + 1);
        const i01 = (r + 1) * stride + c;
        indices.push(i00, i10, i11, i00, i11, i01);
      }
    }

    const mesh = new Mesh(name, this.scene);
    const vData = new VertexData();
    vData.positions = positions;
    vData.normals = normals;
    vData.uvs = uvs;
    vData.indices = indices;
    vData.applyToMesh(mesh);
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }

  /**
   * Drapes an official Thuringia TLBG DOP20 aerial orthophoto (512x512 JPEG, © GDI-Th)
   * directly onto the exact 4x4 contoured DEM terrain mesh of this 500 m tile.
   */
  private createOrthoPatch(tile: LoadedTileVisual): GroundPatchVisual | null {
    if (!tile.orthoUrl) return null;
    const tex = new Texture(tile.orthoUrl, this.scene, false, true);
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 4;

    const mat = new StandardMaterial(`gera_ortho_mat_${tile.key}`, this.scene);
    mat.diffuseTexture = tex;
    mat.diffuseColor = Color3.White();
    mat.specularColor = new Color3(0.03, 0.03, 0.03);

    const mesh = this.buildContouredPatchMesh(`gera_ortho_patch_${tile.key}`, tile.data.tx, tile.data.tz, 0.045);
    mesh.material = mat;
    return { mesh, material: mat, texture: tex };
  }

  private async attachSatellitePatch(tile: LoadedTileVisual): Promise<void> {
    if (
      this.groundImageryMode !== 'google_live' ||
      !this.googleMapsService?.isActive() ||
      this.isDisposed
    ) {
      return;
    }

    const size = this.manifest.tileSizeMeters;
    const minX = tile.data.tx * size;
    const maxX = minX + size;
    const minZ = tile.data.tz * size;
    const maxZ = minZ + size;

    const texSize = 512;
    const tex = new DynamicTexture(`gera_gmaps_sat_${tile.key}`, texSize, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

    const ok = await this.googleMapsService.drawSatelliteForLocalRect(
      ctx,
      texSize,
      minX,
      maxX,
      minZ,
      maxZ,
      17,
    );

    if (
      !ok ||
      this.isDisposed ||
      !this.loadedTiles.has(tile.key) ||
      tile.lod !== 3 ||
      this.groundImageryMode !== 'google_live' ||
      !this.googleMapsService.isActive()
    ) {
      tex.dispose();
      return;
    }

    tex.update();
    tex.anisotropicFilteringLevel = 4;

    const mesh = this.buildContouredPatchMesh(`gera_gmaps_patch_${tile.key}`, tile.data.tx, tile.data.tz, 0.055);
    const mat = new StandardMaterial(`gera_gmaps_mat_${tile.key}`, this.scene);
    mat.diffuseTexture = tex;
    mat.specularColor = new Color3(0.03, 0.03, 0.03);
    mesh.material = mat;

    if (tile.satellitePatch) {
      this.disposeGroundPatch(tile.satellitePatch);
    }
    tile.satellitePatch = { mesh, material: mat, texture: tex };
  }

  private rebuildLod1Silhouettes(): void {
    // Giant 96x96 m LOD 1 placeholder blocks are retired in favor of zoom-adaptive real LoD2 + DOP20 tiles.
    this.lod1ThinBox.isVisible = false;
    this.lod1ThinBox.setEnabled(false);
  }

  /**
   * Rebuilds ThinInstance park trees and night arterial streetlamp pools across all loaded LOD 3 tiles.
   */
  private rebuildInstancedEnvironmentProps(): void {
    const trunkMats: number[] = [];
    const canopyMats: number[] = [];
    const lampMats: number[] = [];
    const idRot = Quaternion.Identity();
    const flatDiscRot = Quaternion.RotationAxis(Vector3.RightReadOnly, Math.PI / 2);
    const maxTrees = 260;
    const maxLamps = 180;

    for (const tile of this.loadedTiles.values()) {
      if (tile.lod !== 3) continue;
      if (this.suppressedTileKeys.has(tile.key) || this.suppressedBuildingTileKeys.has(tile.key)) {
        continue;
      }

      // Scatter stylized classic park trees inside park polygons
      for (const area of tile.data.areas) {
        if (area.c !== 'park' || trunkMats.length / 16 >= maxTrees) continue;
        const ptsCount = area.ring.length / 2;
        if (ptsCount < 3) continue;

        let cx = 0;
        let cz = 0;
        for (let i = 0; i < area.ring.length; i += 2) {
          cx += area.ring[i]!;
          cz += area.ring[i + 1]!;
        }
        cx /= ptsCount;
        cz /= ptsCount;

        // Place 1 center tree + up to 3 inset perimeter trees per park
        const candidates: Array<[number, number]> = [[cx, cz]];
        const stride = Math.max(1, Math.floor(ptsCount / 3));
        for (let idx = 0; idx < ptsCount && candidates.length < 4; idx += stride) {
          const px = area.ring[idx * 2]!;
          const pz = area.ring[idx * 2 + 1]!;
          const tx = cx + (px - cx) * 0.55;
          const tz = cz + (pz - cz) * 0.55;
          if (Math.hypot(tx - cx, tz - cz) > 8) {
            candidates.push([tx, tz]);
          }
        }

        for (const [tx, tz] of candidates) {
          if (trunkMats.length / 16 >= maxTrees) break;
          if (this.trackClearance?.isPointBlocked(tx, tz)) continue;
          const scale = 0.85 + ((Math.abs(Math.round(tx * 7 + tz * 13)) % 45) / 100);
          const groundY = this.elevationGrid.sampleLocalY(tx, tz);
          Matrix.Compose(
            new Vector3(scale, scale, scale),
            idRot,
            new Vector3(tx, groundY + 1.3 * scale, tz),
          ).copyToArray(trunkMats, trunkMats.length);
          Matrix.Compose(
            new Vector3(scale, scale * 1.15, scale),
            idRot,
            new Vector3(tx, groundY + 4.1 * scale, tz),
          ).copyToArray(canopyMats, canopyMats.length);
        }
      }

      // Place warm night streetlamp glow pools along arterial streets (~45 m spacing)
      for (const road of tile.data.roads) {
        if (road.c !== 'arterial' || lampMats.length / 16 >= maxLamps) continue;
        let accum = 0;
        for (let i = 0; i < road.points.length - 2; i += 2) {
          const x0 = road.points[i]!;
          const z0 = road.points[i + 1]!;
          const x1 = road.points[i + 2]!;
          const z1 = road.points[i + 3]!;
          const segLen = Math.hypot(x1 - x0, z1 - z0);
          accum += segLen;
          if (accum >= 45 && lampMats.length / 16 < maxLamps) {
            accum = 0;
            const mx = (x0 + x1) * 0.5;
            const mz = (z0 + z1) * 0.5;
            const groundY = this.elevationGrid.sampleLocalY(mx, mz);
            Matrix.Compose(
              Vector3.OneReadOnly,
              flatDiscRot,
              new Vector3(mx, groundY + 0.25, mz),
            ).copyToArray(lampMats, lampMats.length);
          }
        }
      }
    }

    if (trunkMats.length > 0) {
      this.treeTrunkMesh.isVisible = true;
      this.treeCanopyMesh.isVisible = true;
      this.treeTrunkMesh.thinInstanceSetBuffer('matrix', new Float32Array(trunkMats), 16, false);
      this.treeCanopyMesh.thinInstanceSetBuffer('matrix', new Float32Array(canopyMats), 16, false);
    } else {
      this.treeTrunkMesh.isVisible = false;
      this.treeCanopyMesh.isVisible = false;
    }

    if (lampMats.length > 0) {
      this.streetlampPoolMesh.thinInstanceSetBuffer('matrix', new Float32Array(lampMats), 16, false);
      this.streetlampPoolMesh.isVisible = this.lighting.getTargetMode() === 'night';
    } else {
      this.streetlampPoolMesh.isVisible = false;
    }
  }

  private buildTileMeshes(
    tile: CityTileData,
    lod: 2 | 3,
    lod2Data: Lod2TileData | null,
    hasOrthoGround = false,
  ): { meshes: Mesh[]; fpSurfaceMeshes: Mesh[] } {
    const meshes: Mesh[] = [];
    const fpSurfaceMeshes: Mesh[] = [];

    // 1. Areas & 2. Roads — Always build on non-ortho tiles; on DOP20 ortho LOD 3 tiles,
    //    build into `fpSurfaceMeshes` (enabled ONLY in First-Person Cab Mode!) so street-level
    //    roads, cobblestones & park grass have sharp Blender PBR detail instead of stretched aerial pixels!
    if (!hasOrthoGround || lod === 3) {
      const targetList = hasOrthoGround ? fpSurfaceMeshes : meshes;
      const areaBatches: Record<AreaCategory, TileMeshBatchBuilder> = {
        park: new TileMeshBatchBuilder(),
        water: new TileMeshBatchBuilder(),
        plaza: new TileMeshBatchBuilder(),
      };
      for (const a of tile.areas) {
        if (hasOrthoGround && a.c === 'water') continue; // Preserve reflective 3D Weiße Elster river on ortho tiles!
        const y = a.c === 'park' ? 0.08 : a.c === 'water' ? 0.1 : 0.105;
        areaBatches[a.c].addUpwardPolygon(a.ring, y, 0.06, this.elevationGrid);
      }
      if (!hasOrthoGround) {
        for (const w of tile.waterways) {
          areaBatches.water.addRibbon(w.points, w.widthMeters, 0.11, this.elevationGrid, 28);
        }
      }
      for (const cat of ['park', 'water', 'plaza'] as const) {
        const mesh = areaBatches[cat].buildMesh(
          `t_${tile.key}_${hasOrthoGround ? 'fp_' : ''}area_${cat}`,
          this.scene,
          this.areaMats[cat],
        );
        if (mesh) {
          mesh.receiveShadows = lod === 3;
          mesh.isPickable = false;
          targetList.push(mesh);
        }
      }

      const roadBatches: Record<RoadCategory, TileMeshBatchBuilder> = {
        footway: new TileMeshBatchBuilder(),
        pedestrian: new TileMeshBatchBuilder(),
        local: new TileMeshBatchBuilder(),
        arterial: new TileMeshBatchBuilder(),
      };
      // Keep every road cleanly below our 0.25 m grooved tram trackbed so rails never z-fight!
      const roadHeights: Record<RoadCategory, number> = {
        footway: 0.125,
        pedestrian: 0.14,
        local: 0.16,
        arterial: 0.185,
      };
      for (const r of tile.roads) {
        if (lod === 2 && r.c === 'footway') continue; // Skip tiny footpaths in medium LOD 2
        roadBatches[r.c].addRibbon(r.points, r.w, roadHeights[r.c], this.elevationGrid, 26);
      }
      for (const cat of ['footway', 'pedestrian', 'local', 'arterial'] as const) {
        const mesh = roadBatches[cat].buildMesh(
          `t_${tile.key}_${hasOrthoGround ? 'fp_' : ''}road_${cat}`,
          this.scene,
          this.roadMats[cat],
        );
        if (mesh) {
          mesh.receiveShadows = lod === 3;
          mesh.isPickable = false;
          targetList.push(mesh);
        }
      }
    }

    // 3. Static flicker-free projected ground drop shadows for non-ortho tiles
    //    (Ortho tiles already show real static 2025 aerial shadows on streets & courtyards!)
    if (lod === 3 && !hasOrthoGround && tile.buildings.length > 0) {
      const shadowBatch = new TileMeshBatchBuilder();
      for (const b of tile.buildings) {
        const shiftLen = Math.min(14, b.h * 0.45);
        const dx = -0.58 * shiftLen;
        const dz = -0.34 * shiftLen;
        const shiftedRing = new Array<number>(b.ring.length);
        for (let i = 0; i < b.ring.length; i += 2) {
          shiftedRing[i] = b.ring[i]! + dx;
          shiftedRing[i + 1] = b.ring[i + 1]! + dz;
        }
        shadowBatch.addUpwardPolygon(shiftedRing, 0.145, 0.05, this.elevationGrid);
      }
      const shadowMesh = shadowBatch.buildMesh(
        `t_${tile.key}_static_shadows`,
        this.scene,
        this.staticShadowMat,
      );
      if (shadowMesh) {
        shadowMesh.isPickable = false;
        meshes.push(shadowMesh);
      }
    }

    // 4. Buildings — Prefer official Thuringia TLBG LoD2 3D roofs & walls where available,
    //    falling back seamlessly to draped OSM building extrusions for outer municipal tiles.
    if (lod2Data) {
      this.appendLod2BuildingMeshes(tile.key, lod, lod2Data, meshes);
    } else if (lod === 3) {
      const wallBatches: Record<GeraFacadeStyle, TileMeshBatchBuilder> = {
        gruenderzeit_ochre: new TileMeshBatchBuilder(),
        gruenderzeit_terracotta: new TileMeshBatchBuilder(),
        plattenbau_wbs70: new TileMeshBatchBuilder(),
        commercial_modern: new TileMeshBatchBuilder(),
        brick_industrial: new TileMeshBatchBuilder(),
        landmark_heritage: new TileMeshBatchBuilder(),
        auxiliary: new TileMeshBatchBuilder(),
      };
      const roofBatches: Record<BuildingRoofStyle, TileMeshBatchBuilder> = {
        terracotta: new TileMeshBatchBuilder(),
        slate: new TileMeshBatchBuilder(),
        flat: new TileMeshBatchBuilder(),
      };

      for (const b of tile.buildings) {
        const { foundationY, eaveY } = this.computeBuildingElevationRange(b.ring, b.h);
        const cx = b.ring[0] ?? 0;
        const cz = b.ring[1] ?? 0;
        const style = selectGeraFacadeStyle(b.c, cx, cz);
        wallBatches[style].addExtrudedWalls(b.ring, foundationY, eaveY - foundationY);
        const capH = b.r === 'flat' ? 0.3 : 1.05;
        roofBatches[b.r].addExtrudedWalls(b.ring, eaveY, capH);
        roofBatches[b.r].addUpwardPolygon(b.ring, eaveY + capH, 0.08);
      }

      for (const style of Object.keys(wallBatches) as GeraFacadeStyle[]) {
        const mesh = wallBatches[style].buildMesh(`t_${tile.key}_wall_${style}`, this.scene, this.wallMats[style]);
        if (mesh) {
          mesh.receiveShadows = false;
          meshes.push(mesh);
        }
      }
      for (const rs of ['terracotta', 'slate', 'flat'] as const) {
        const mesh = roofBatches[rs].buildMesh(`t_${tile.key}_roof_${rs}`, this.scene, this.roofMats[rs]);
        if (mesh) {
          mesh.receiveShadows = true;
          this.lighting.registerShadowCaster(mesh, false);
          meshes.push(mesh);
        }
      }
    } else {
      // LOD 2: ultra-lean 2 draw calls for all buildings in the tile (no shadows, matte materials)
      const wallBatch = new TileMeshBatchBuilder();
      const roofBatch = new TileMeshBatchBuilder();
      for (const b of tile.buildings) {
        const { foundationY, eaveY } = this.computeBuildingElevationRange(b.ring, b.h);
        wallBatch.addExtrudedWalls(b.ring, foundationY, eaveY - foundationY);
        roofBatch.addUpwardPolygon(b.ring, eaveY, 0.05);
      }
      const wMesh = wallBatch.buildMesh(`t_${tile.key}_lod2_walls`, this.scene, this.lod2WallMat);
      if (wMesh) meshes.push(wMesh);
      const rMesh = roofBatch.buildMesh(`t_${tile.key}_lod2_roofs`, this.scene, this.lod2RoofMat);
      if (rMesh) meshes.push(rMesh);
    }

    return { meshes, fpSurfaceMeshes };
  }

  private computeBuildingElevationRange(
    ring: readonly number[],
    heightMeters: number,
  ): { readonly foundationY: number; readonly eaveY: number } {
    let minY = Infinity;
    let sumY = 0;
    let count = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const y = this.elevationGrid.sampleLocalY(ring[i]!, ring[i + 1]!);
      if (y < minY) minY = y;
      sumY += y;
      count++;
    }
    const avgY = count > 0 ? sumY / count : 0;
    const baseMin = count > 0 ? minY : 0;
    // Sink foundation skirt 2.2 m below lowest corner so zero buildings float on hillsides
    return {
      foundationY: baseMin - 2.2,
      eaveY: avgY + heightMeters,
    };
  }

  private buildMeshFromExpandedBuffers(
    name: string,
    expanded: ExpandedLod2MeshBuffers,
    material: StandardMaterial,
  ): Mesh {
    const mesh = new Mesh(name, this.scene);
    const vData = new VertexData();
    vData.positions = expanded.positions;
    vData.normals = expanded.normals;
    vData.uvs = expanded.uvs;
    vData.colors = expanded.colors;
    vData.indices = expanded.indices;
    vData.applyToMesh(mesh);
    mesh.material = material;
    mesh.receiveShadows = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }

  private buildMeshFromLod2Bucket(
    name: string,
    bucket: Lod2FaceBucket,
    originX: number,
    originZ: number,
    isWall: boolean,
    material: StandardMaterial,
    _castShadows: boolean,
  ): Mesh | null {
    const expanded = expandLod2BucketToBuffers(bucket, originX, originZ, isWall);
    if (!expanded) return null;
    return this.buildMeshFromExpandedBuffers(name, expanded, material);
  }

  private appendLod2BuildingMeshes(
    tileKey: string,
    lod: 2 | 3,
    lod2: Lod2TileData,
    outMeshes: Mesh[],
  ): void {
    if (lod === 3) {
      const styledWalls = expandLod2WallsByGeraStyle(lod2, (x, z) =>
        this.elevationGrid.sampleLocalY(x, z),
      );
      for (const style of Object.keys(styledWalls) as GeraFacadeStyle[]) {
        const buf = styledWalls[style];
        if (!buf) continue;
        outMeshes.push(
          this.buildMeshFromExpandedBuffers(`t_${tileKey}_lod2_w_${style}`, buf, this.wallMats[style]),
        );
      }
      for (const rs of ['terracotta', 'slate', 'flat'] as const) {
        const bucket = lod2.roofs[rs];
        if (!bucket) continue;
        const mesh = this.buildMeshFromLod2Bucket(
          `t_${tileKey}_lod2_r_${rs}`,
          bucket,
          lod2.originX,
          lod2.originZ,
          false,
          this.roofMats[rs],
          true,
        );
        if (mesh) outMeshes.push(mesh);
      }
    } else {
      // Medium-distance LOD 2 ring: textured LoD2 walls (1 draw) + authentic roof materials (terracotta/slate/flat)
      const mergeBuckets = (buckets: ReadonlyArray<Lod2FaceBucket | undefined>): Lod2FaceBucket | null => {
        const p: number[] = [];
        const i: number[] = [];
        for (const b of buckets) {
          if (!b || b.i.length === 0) continue;
          const vOffset = p.length / 3;
          for (let k = 0; k < b.p.length; k++) p.push(b.p[k]!);
          for (let k = 0; k < b.i.length; k++) i.push(vOffset + b.i[k]!);
        }
        return i.length > 0 ? { p, i } : null;
      };

      const mergedWalls = mergeBuckets(Object.values(lod2.walls));
      if (mergedWalls) {
        const wm = this.buildMeshFromLod2Bucket(
          `t_${tileKey}_lod2_far_w`,
          mergedWalls,
          lod2.originX,
          lod2.originZ,
          true,
          this.lod2WallMat,
          false,
        );
        if (wm) outMeshes.push(wm);
      }
      for (const rs of ['terracotta', 'slate', 'flat'] as const) {
        const bucket = lod2.roofs[rs];
        if (!bucket) continue;
        const rm = this.buildMeshFromLod2Bucket(
          `t_${tileKey}_lod2_far_r_${rs}`,
          bucket,
          lod2.originX,
          lod2.originZ,
          false,
          this.roofMats[rs],
          false,
        );
        if (rm) outMeshes.push(rm);
      }
    }
  }
}
