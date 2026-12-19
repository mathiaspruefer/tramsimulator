import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { ElevationGrid } from '../world/elevationGrid';
import type { TrackCorridorClearanceIndex } from '../world/trackClearance';
import type { LightingController } from './lightingController';

export interface GeraWaterDataset {
  readonly schemaVersion: 1;
  readonly source: string;
  readonly quantScale: number;
  /** Flat quantized [qx0, qz0, qx1, qz1, ...] */
  readonly v: readonly number[];
  /** Triangle indices */
  readonly i: readonly number[];
}

export interface GeraTreesDataset {
  readonly schemaVersion: 1;
  readonly source: string;
  readonly quantScale: number;
  readonly count: number;
  /** Flat [qx, qz, scale10, kind] where kind: 0=deciduous, 1=conifer, 2=park_light */
  readonly t: readonly number[];
}

export interface GeraDbRailDataset {
  readonly schemaVersion: 1;
  readonly source: string;
  readonly quantScale: number;
  /** Array of flat quantized polylines [qx0, qz0, qx1, qz1, ...] */
  readonly lines: readonly (readonly number[])[];
}

export interface ExcludedTreeBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface GeraEnvironmentRig {
  readonly updateCameraAndWater: (camX: number, camZ: number, deltaSeconds: number) => void;
  readonly setExcludedTreeBounds: (bounds: ExcludedTreeBounds | null) => void;
  readonly setNightBlend: (nightBlend: number) => void;
  readonly dispose: () => void;
}

export function validateGeraWaterDataset(raw: unknown): GeraWaterDataset {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid Gera water dataset');
  const d = raw as Partial<GeraWaterDataset>;
  if (d.schemaVersion !== 1 || !Array.isArray(d.v) || !Array.isArray(d.i)) {
    throw new Error('Malformed Gera water dataset');
  }
  return d as GeraWaterDataset;
}

export function validateGeraTreesDataset(raw: unknown): GeraTreesDataset {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid Gera trees dataset');
  const d = raw as Partial<GeraTreesDataset>;
  if (d.schemaVersion !== 1 || !Array.isArray(d.t) || d.t.length % 4 !== 0) {
    throw new Error('Malformed Gera trees dataset');
  }
  return d as GeraTreesDataset;
}

export function validateGeraDbRailDataset(raw: unknown): GeraDbRailDataset {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid Gera DB rail dataset');
  const d = raw as Partial<GeraDbRailDataset>;
  if (d.schemaVersion !== 1 || !Array.isArray(d.lines)) {
    throw new Error('Malformed Gera DB rail dataset');
  }
  return d as GeraDbRailDataset;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function createWaterTextures(scene: Scene): { diffuse: DynamicTexture; bump: DynamicTexture } {
  const size = 256;
  const diffuse = new DynamicTexture('gera_water_diff_tex', size, scene, true);
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;

  d.fillStyle = '#24586f';
  d.fillRect(0, 0, size, size);

  // Organic river current ripples & subtle light caustics
  for (let i = 0; i < 420; i++) {
    const x = hash01(i * 1.7 + 3.1) * size;
    const y = hash01(i * 2.9 + 7.4) * size;
    const rw = 6 + hash01(i * 4.3) * 18;
    const rh = 1.5 + hash01(i * 5.7) * 3.5;
    d.fillStyle =
      i % 3 === 0 ? 'rgba(135, 198, 224, 0.16)' : 'rgba(16, 48, 66, 0.18)';
    d.fillRect(x, y, rw, rh);
    if (x + rw > size) d.fillRect(x - size, y, rw, rh);
  }
  diffuse.update(true);
  diffuse.wrapU = Texture.WRAP_ADDRESSMODE;
  diffuse.wrapV = Texture.WRAP_ADDRESSMODE;
  diffuse.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);

  // Tangent-space water ripple bump map
  const bump = new DynamicTexture('gera_water_bump_tex', size, scene, true);
  const b = bump.getContext() as unknown as CanvasRenderingContext2D;
  const img = b.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const dx =
        Math.cos(u * 4 + v * 2) * 0.35 +
        Math.cos(u * 9 - v * 3) * 0.2 +
        Math.sin(u * 6 + v * 7) * 0.15;
      const dy =
        Math.sin(v * 5 + u * 2) * 0.35 +
        Math.cos(v * 11 + u * 4) * 0.2;
      const inv = 1 / Math.hypot(dx, dy, 1.0);
      const p = (y * size + x) * 4;
      data[p] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((1.0 * inv * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }
  b.putImageData(img, 0, 0);
  bump.update(true);
  bump.wrapU = Texture.WRAP_ADDRESSMODE;
  bump.wrapV = Texture.WRAP_ADDRESSMODE;
  bump.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);

  return { diffuse, bump };
}

class RailStripBatch {
  public readonly positions: number[] = [];
  public readonly normals: number[] = [];
  public readonly indices: number[] = [];

  public addStrip(
    flatQuantized: readonly number[],
    quantScale: number,
    lateralOffsetMeters: number,
    widthMeters: number,
    yOffsetMeters: number,
    elevationGrid: ElevationGrid,
  ): void {
    const count = Math.floor(flatQuantized.length / 2);
    if (count < 2) return;
    const halfW = widthMeters * 0.5;

    for (let i = 0; i < count - 1; i++) {
      const x0 = flatQuantized[i * 2]! * quantScale;
      const z0 = flatQuantized[i * 2 + 1]! * quantScale;
      const x1 = flatQuantized[(i + 1) * 2]! * quantScale;
      const z1 = flatQuantized[(i + 1) * 2 + 1]! * quantScale;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;

      const lx = -dz / len;
      const lz = dx / len;
      const steps = Math.max(1, Math.ceil(len / 28));

      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const cx0 = x0 + dx * t0 + lx * lateralOffsetMeters;
        const cz0 = z0 + dz * t0 + lz * lateralOffsetMeters;
        const cx1 = x0 + dx * t1 + lx * lateralOffsetMeters;
        const cz1 = z0 + dz * t1 + lz * lateralOffsetMeters;

        const v0x = cx0 + lx * halfW;
        const v0z = cz0 + lz * halfW;
        const v1x = cx0 - lx * halfW;
        const v1z = cz0 - lz * halfW;
        const v2x = cx1 - lx * halfW;
        const v2z = cz1 - lz * halfW;
        const v3x = cx1 + lx * halfW;
        const v3z = cz1 + lz * halfW;

        const y0 = elevationGrid.sampleLocalY(v0x, v0z) + yOffsetMeters;
        const y1 = elevationGrid.sampleLocalY(v1x, v1z) + yOffsetMeters;
        const y2 = elevationGrid.sampleLocalY(v2x, v2z) + yOffsetMeters;
        const y3 = elevationGrid.sampleLocalY(v3x, v3z) + yOffsetMeters;

        const base = this.positions.length / 3;
        this.positions.push(v0x, y0, v0z, v1x, y1, v1z, v2x, y2, v2z, v3x, y3, v3z);
        this.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  public build(name: string, scene: Scene, mat: StandardMaterial): Mesh | null {
    if (this.indices.length === 0) return null;
    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = this.normals;
    vd.indices = this.indices;
    vd.applyToMesh(mesh);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

const TREE_CULL_RADIUS_METERS = 720;
const MAX_VISIBLE_TREES = 1400;

const DECIDUOUS_COLORS: ReadonlyArray<readonly [number, number, number]> = [
  [0.88, 0.98, 0.84], // Fresh linden green
  [0.98, 0.96, 0.82], // Warm sunlit oak
  [0.80, 0.92, 0.80], // Deep park green
  [1.02, 0.90, 0.74], // Subtle golden-olive beech
  [0.86, 0.95, 0.86], // Cool maple
];

const CONIFER_COLORS: ReadonlyArray<readonly [number, number, number]> = [
  [0.74, 0.88, 0.78], // Deep Thuringian spruce
  [0.82, 0.94, 0.84], // Pine green
  [0.68, 0.82, 0.74], // Dark fir
];

/**
 * Renders Gera's high-value natural & mainline railway layers extracted from Gera.blend
 * in just 6 total WebGL 2 draw calls:
 * 1. Animated reflective 3D Weiße Elster river & park ponds (1 draw call)
 * 2. 3,100 real-location forest & park 3D trees via GPU ThinInstances (3 draw calls: trunks, deciduous, conifers)
 * 3. DB 1,435 mm standard-gauge mainline railways through Hauptbahnhof / Süd / Zwötzen (2 draw calls)
 */
export function createGeraEnvironmentRenderer(
  scene: Scene,
  lighting: LightingController,
  elevationGrid: ElevationGrid,
  waterData: GeraWaterDataset | null,
  treesData: GeraTreesDataset | null,
  dbRailData: GeraDbRailDataset | null,
  trackClearance?: TrackCorridorClearanceIndex,
): GeraEnvironmentRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];
  const textures: Array<DynamicTexture | Texture> = [];

  // 1. Reflective animated 3D Weiße Elster river & ponds (1 draw call)
  let waterDiffTex: DynamicTexture | null = null;
  let waterBumpTex: DynamicTexture | null = null;
  let waterMat: StandardMaterial | null = null;

  if (waterData && waterData.v.length >= 6 && waterData.i.length >= 3) {
    const vCount = Math.floor(waterData.v.length / 2);
    const positions = new Float32Array(vCount * 3);
    const normals = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);
    const q = waterData.quantScale;

    for (let k = 0; k < vCount; k++) {
      const x = waterData.v[k * 2]! * q;
      const z = waterData.v[k * 2 + 1]! * q;
      const y = elevationGrid.sampleLocalY(x, z) + 0.18;
      positions[k * 3] = x;
      positions[k * 3 + 1] = y;
      positions[k * 3 + 2] = z;
      normals[k * 3] = 0;
      normals[k * 3 + 1] = 1;
      normals[k * 3 + 2] = 0;
      uvs[k * 2] = x / 42.0;
      uvs[k * 2 + 1] = z / 42.0;
    }

    const wTex = createWaterTextures(scene);
    waterDiffTex = wTex.diffuse;
    waterBumpTex = wTex.bump;
    textures.push(waterDiffTex, waterBumpTex);

    waterMat = new StandardMaterial('gera_weisse_elster_water_mat', scene);
    waterMat.diffuseTexture = waterDiffTex;
    waterMat.bumpTexture = waterBumpTex;
    waterMat.bumpTexture.level = 0.55;
    waterMat.diffuseColor = new Color3(0.82, 0.94, 1.0);
    waterMat.specularColor = new Color3(0.68, 0.82, 0.92);
    waterMat.specularPower = 64;
    waterMat.alpha = 0.86;
    waterMat.backFaceCulling = false;
    materials.push(waterMat);

    const waterMesh = new Mesh('gera_weisse_elster_water', scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.indices = waterData.i as number[];
    vd.applyToMesh(waterMesh);
    waterMesh.material = waterMat;
    waterMesh.isPickable = false;
    waterMesh.receiveShadows = true;
    waterMesh.freezeWorldMatrix();
    meshes.push(waterMesh);
  }

  // 2. DB Mainline 1,435 mm Standard-Gauge Railways (2 draw calls: ballast + dual steel rails)
  if (dbRailData && dbRailData.lines.length > 0) {
    const ballastBatch = new RailStripBatch();
    const steelBatch = new RailStripBatch();
    const halfStdGauge = 1.435 * 0.5;
    const q = dbRailData.quantScale;

    for (const line of dbRailData.lines) {
      ballastBatch.addStrip(line, q, 0, 2.55, 0.19, elevationGrid);
      steelBatch.addStrip(line, q, -halfStdGauge, 0.15, 0.25, elevationGrid);
      steelBatch.addStrip(line, q, halfStdGauge, 0.15, 0.25, elevationGrid);
    }

    const ballastMat = new StandardMaterial('gera_db_ballast_mat', scene);
    ballastMat.diffuseColor = new Color3(0.27, 0.25, 0.23);
    ballastMat.specularColor = new Color3(0.04, 0.04, 0.04);
    materials.push(ballastMat);
    const bMesh = ballastBatch.build('gera_db_ballast_batch', scene, ballastMat);
    if (bMesh) meshes.push(bMesh);

    const dbSteelMat = new StandardMaterial('gera_db_steel_rails_mat', scene);
    dbSteelMat.diffuseColor = new Color3(0.56, 0.58, 0.6);
    dbSteelMat.specularColor = new Color3(0.32, 0.34, 0.36);
    lighting.registerNightEmissive({
      material: dbSteelMat,
      dayEmissiveColor: new Color3(0.03, 0.03, 0.03),
      nightEmissiveColor: new Color3(0.14, 0.16, 0.2),
    });
    materials.push(dbSteelMat);
    const sMesh = steelBatch.build('gera_db_steel_rails_batch', scene, dbSteelMat);
    if (sMesh) meshes.push(sMesh);
  }

  // 3. GPU-Instanced 3D Forest & Park Trees from Gera.blend masks (3 draw calls total!)
  let trunkMesh: Mesh | null = null;
  let deciduousMesh: Mesh | null = null;
  let coniferMesh: Mesh | null = null;

  const trunkMatrices = new Float32Array(MAX_VISIBLE_TREES * 16);
  const decMatrices = new Float32Array(MAX_VISIBLE_TREES * 16);
  const decColors = new Float32Array(MAX_VISIBLE_TREES * 4);
  const conMatrices = new Float32Array(MAX_VISIBLE_TREES * 16);
  const conColors = new Float32Array(MAX_VISIBLE_TREES * 4);

  interface TreeRecord {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly scale: number;
    readonly yaw: number;
    readonly kind: number;
    readonly colorIdx: number;
  }

  const allTrees: TreeRecord[] = [];
  if (treesData && treesData.t.length >= 4) {
    const q = treesData.quantScale;
    const count = Math.floor(treesData.t.length / 4);
    for (let k = 0; k < count; k++) {
      const x = treesData.t[k * 4]! * q;
      const z = treesData.t[k * 4 + 1]! * q;
      if (trackClearance?.isPointBlocked(x, z)) {
        continue;
      }
      const scale = Math.max(0.65, Math.min(1.6, treesData.t[k * 4 + 2]! * 0.1));
      const kind = treesData.t[k * 4 + 3]!;
      const y = elevationGrid.sampleLocalY(x, z);
      allTrees.push({
        x,
        y,
        z,
        scale,
        yaw: hash01(k * 3.7 + 1.1) * Math.PI * 2,
        kind,
        colorIdx: Math.floor(hash01(k * 7.3 + 4.2) * 100),
      });
    }

    const loadTiledFpTex = (url: string, uScale: number, vScale: number): Texture => {
      const t = new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      t.wrapU = Texture.WRAP_ADDRESSMODE;
      t.wrapV = Texture.WRAP_ADDRESSMODE;
      t.uScale = uScale;
      t.vScale = vScale;
      t.anisotropicFilteringLevel = 8;
      textures.push(t);
      return t;
    };

    const trunkMat = new StandardMaterial('gera_forest_trunk_mat', scene);
    trunkMat.diffuseTexture = loadTiledFpTex('./assets/textures/fp/tree_bark_albedo.jpg', 1.5, 2.2);
    trunkMat.bumpTexture = loadTiledFpTex('./assets/textures/fp/tree_bark_normal.jpg', 1.5, 2.2);
    trunkMat.bumpTexture.level = 0.88;
    trunkMat.diffuseColor = new Color3(0.95, 0.92, 0.88);
    trunkMat.specularColor = new Color3(0.05, 0.04, 0.03);
    materials.push(trunkMat);

    const decMat = new StandardMaterial('gera_forest_deciduous_mat', scene);
    decMat.diffuseTexture = loadTiledFpTex('./assets/textures/fp/tree_foliage_deciduous_albedo.jpg', 2.4, 2.4);
    decMat.bumpTexture = loadTiledFpTex('./assets/textures/fp/tree_foliage_deciduous_normal.jpg', 2.4, 2.4);
    decMat.bumpTexture.level = 0.85;
    decMat.diffuseColor = Color3.White();
    decMat.specularColor = new Color3(0.07, 0.09, 0.05);
    materials.push(decMat);

    const conMat = new StandardMaterial('gera_forest_conifer_mat', scene);
    conMat.diffuseTexture = loadTiledFpTex('./assets/textures/fp/tree_foliage_conifer_albedo.jpg', 2.6, 2.6);
    conMat.bumpTexture = loadTiledFpTex('./assets/textures/fp/tree_foliage_conifer_normal.jpg', 2.6, 2.6);
    conMat.bumpTexture.level = 0.88;
    conMat.diffuseColor = Color3.White();
    conMat.specularColor = new Color3(0.06, 0.08, 0.06);
    materials.push(conMat);

    trunkMesh = CreateCylinder(
      'gera_forest_trunks',
      { height: 3.9, diameterTop: 0.28, diameterBottom: 0.62, tessellation: 8 },
      scene,
    );
    trunkMesh.material = trunkMat;
    trunkMesh.isPickable = false;
    trunkMesh.alwaysSelectAsActiveMesh = true;
    trunkMesh.isVisible = false;
    meshes.push(trunkMesh);

    // Sculpted 5-cluster organic broadleaf crown (realistic at street level in First-Person AND 1 draw call!)
    const decClusters: Array<{ d: number; pos: [number, number, number]; sc: [number, number, number] }> = [
      { d: 4.5, pos: [0.0, 5.5, 0.0], sc: [1.08, 0.84, 1.04] },
      { d: 3.6, pos: [1.25, 5.2, 0.65], sc: [0.96, 0.82, 0.92] },
      { d: 3.5, pos: [-1.18, 5.0, -0.55], sc: [0.94, 0.80, 0.98] },
      { d: 3.2, pos: [-0.45, 6.45, 0.72], sc: [0.95, 0.78, 0.90] },
      { d: 3.1, pos: [0.68, 6.65, -0.52], sc: [0.92, 0.82, 0.92] },
    ];
    const decParts = decClusters.map((c, idx) => {
      const m = CreateSphere(`dec_lobe_${idx}`, { diameter: c.d, segments: 7 }, scene);
      m.scaling.set(c.sc[0], c.sc[1], c.sc[2]);
      m.position.set(c.pos[0], c.pos[1], c.pos[2]);
      return m;
    });
    deciduousMesh = Mesh.MergeMeshes(decParts, true, true, undefined, false, false);
    if (deciduousMesh) {
      deciduousMesh.name = 'gera_forest_deciduous_crowns';
      deciduousMesh.material = decMat;
      deciduousMesh.thinInstanceRegisterAttribute('color', 4);
      deciduousMesh.isPickable = false;
      deciduousMesh.alwaysSelectAsActiveMesh = true;
      deciduousMesh.isVisible = false;
      meshes.push(deciduousMesh);
    }

    // 3-tier textured spruce/pine conifer silhouette for Gera's Stadtwald hills
    const tierLo = CreateCylinder(
      'con_tier_lo',
      { height: 3.8, diameterTop: 1.5, diameterBottom: 4.5, tessellation: 9 },
      scene,
    );
    tierLo.position.set(0, 3.8, 0);
    const tierMid = CreateCylinder(
      'con_tier_mid',
      { height: 3.4, diameterTop: 1.0, diameterBottom: 3.6, tessellation: 9 },
      scene,
    );
    tierMid.position.set(0, 5.9, 0);
    const tierHi = CreateCylinder(
      'con_tier_hi',
      { height: 3.2, diameterTop: 0.12, diameterBottom: 2.5, tessellation: 9 },
      scene,
    );
    tierHi.position.set(0, 7.9, 0);
    coniferMesh = Mesh.MergeMeshes([tierLo, tierMid, tierHi], true, true, undefined, false, false);
    if (coniferMesh) {
      coniferMesh.name = 'gera_forest_conifer_crowns';
      coniferMesh.material = conMat;
      coniferMesh.thinInstanceRegisterAttribute('color', 4);
      coniferMesh.isPickable = false;
      coniferMesh.alwaysSelectAsActiveMesh = true;
      coniferMesh.isVisible = false;
      meshes.push(coniferMesh);
    }
  }

  let lastTreeCamX = Number.NaN;
  let lastTreeCamZ = Number.NaN;
  let excludedTreeBounds: ExcludedTreeBounds | null = null;
  const tmpMat = new Matrix();
  const tmpQuat = new Quaternion();
  const tmpScale = new Vector3();
  const tmpPos = new Vector3();

  const refreshVisibleTrees = (camX: number, camZ: number): void => {
    if (!trunkMesh || !deciduousMesh || !coniferMesh || allTrees.length === 0) return;

    const rSq = TREE_CULL_RADIUS_METERS * TREE_CULL_RADIUS_METERS;
    let trunkCount = 0;
    let decCount = 0;
    let conCount = 0;

    for (let k = 0; k < allTrees.length && trunkCount < MAX_VISIBLE_TREES; k++) {
      const tr = allTrees[k]!;
      if (
        excludedTreeBounds &&
        tr.x >= excludedTreeBounds.minX &&
        tr.x <= excludedTreeBounds.maxX &&
        tr.z >= excludedTreeBounds.minZ &&
        tr.z <= excludedTreeBounds.maxZ
      ) {
        continue;
      }
      const dx = tr.x - camX;
      const dz = tr.z - camZ;
      if (dx * dx + dz * dz > rSq) continue;

      const s = tr.scale;
      Quaternion.FromEulerAnglesToRef(0, tr.yaw, 0, tmpQuat);

      // Trunk centered at ground + 1.9*s
      tmpScale.set(s, s, s);
      tmpPos.set(tr.x, tr.y + 1.9 * s, tr.z);
      Matrix.ComposeToRef(tmpScale, tmpQuat, tmpPos, tmpMat);
      tmpMat.copyToArray(trunkMatrices, trunkCount * 16);
      trunkCount++;

      // Crown sits at base (tr.x, tr.y, tr.z) since lobes/tiers already include local Y height
      tmpPos.set(tr.x, tr.y, tr.z);
      Matrix.ComposeToRef(tmpScale, tmpQuat, tmpPos, tmpMat);

      if (tr.kind === 1) {
        tmpMat.copyToArray(conMatrices, conCount * 16);
        const col = CONIFER_COLORS[tr.colorIdx % CONIFER_COLORS.length]!;
        const cOff = conCount * 4;
        conColors[cOff] = col[0];
        conColors[cOff + 1] = col[1];
        conColors[cOff + 2] = col[2];
        conColors[cOff + 3] = 1.0;
        conCount++;
      } else {
        tmpMat.copyToArray(decMatrices, decCount * 16);
        const col = DECIDUOUS_COLORS[tr.colorIdx % DECIDUOUS_COLORS.length]!;
        const boost = tr.kind === 2 ? 1.12 : 1.0;
        const cOff = decCount * 4;
        decColors[cOff] = Math.min(1, col[0] * boost);
        decColors[cOff + 1] = Math.min(1, col[1] * boost);
        decColors[cOff + 2] = Math.min(1, col[2] * boost);
        decColors[cOff + 3] = 1.0;
        decCount++;
      }
    }

    trunkMesh.isVisible = trunkCount > 0;
    if (trunkCount > 0) {
      trunkMesh.thinInstanceSetBuffer('matrix', trunkMatrices.subarray(0, trunkCount * 16), 16, false);
    }

    deciduousMesh.isVisible = decCount > 0;
    if (decCount > 0) {
      deciduousMesh.thinInstanceSetBuffer('matrix', decMatrices.subarray(0, decCount * 16), 16, false);
      deciduousMesh.thinInstanceSetBuffer('color', decColors.subarray(0, decCount * 4), 4, false);
    }

    coniferMesh.isVisible = conCount > 0;
    if (conCount > 0) {
      coniferMesh.thinInstanceSetBuffer('matrix', conMatrices.subarray(0, conCount * 16), 16, false);
      coniferMesh.thinInstanceSetBuffer('color', conColors.subarray(0, conCount * 4), 4, false);
    }
  };

  return {
    updateCameraAndWater: (camX: number, camZ: number, deltaSeconds: number) => {
      // Gentle downstream ripple flow along the Weiße Elster (flows south -> north, +Z)
      if (waterDiffTex && waterBumpTex && deltaSeconds > 0) {
        const dt = Math.min(0.1, deltaSeconds);
        waterDiffTex.vOffset = (waterDiffTex.vOffset - dt * 0.022) % 1;
        waterBumpTex.vOffset = (waterBumpTex.vOffset - dt * 0.036) % 1;
        waterBumpTex.uOffset = (waterBumpTex.uOffset + dt * 0.008) % 1;
      }

      if (
        Number.isNaN(lastTreeCamX) ||
        Math.hypot(camX - lastTreeCamX, camZ - lastTreeCamZ) >= 35
      ) {
        lastTreeCamX = camX;
        lastTreeCamZ = camZ;
        refreshVisibleTrees(camX, camZ);
      }
    },
    setExcludedTreeBounds: (bounds: ExcludedTreeBounds | null) => {
      excludedTreeBounds = bounds;
      if (Number.isFinite(lastTreeCamX) && Number.isFinite(lastTreeCamZ)) {
        refreshVisibleTrees(lastTreeCamX, lastTreeCamZ);
      }
    },
    setNightBlend: (nightBlend: number) => {
      const t = Math.max(0, Math.min(1, nightBlend));
      if (waterMat) {
        // Subtle reflective night sky sheen on the Weiße Elster
        waterMat.emissiveColor.set(0.03 * t, 0.07 * t, 0.13 * t);
        waterMat.specularColor.set(0.68 - 0.16 * t, 0.82 - 0.18 * t, 0.92 - 0.12 * t);
      }
    },
    dispose: () => {
      for (const m of meshes) m.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
