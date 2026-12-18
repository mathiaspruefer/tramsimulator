import '@babylonjs/loaders/glTF';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { type Lod2TileData, expandLod2BucketToBuffers } from '../geoImport/lod2TileSchema';
import type { TrackGraph } from '../track/trackGraph';
import { localToWgs84 } from '../world/coordinateConverter';
import type { ElevationGrid } from '../world/elevationGrid';
import { createGoogle3dNightWindowTexture } from './facadeTextureAtlas';

const WGS84_A = 6378137.0;
const WGS84_E2 = 0.0066943799901413165;
// Calibrated WGS84 ellipsoidal-to-NHN offset for Google 3D Tiles street surface in central Gera (~238.0 m - 197.4 m NHN)
const GERA_GEOID_UNDULATION_METERS = 40.6;

/** Central Gera test patch centered directly over Gera Arcaden & Heinrichstraße junction. */
export const GOOGLE_3D_PATCH_CENTER_LOCAL = { x: -55, z: -460 } as const;

/** The 4 central 500 m LoD2/DOP20 tiles temporarily hidden while the 1 km Google 3D test patch is active. */
export const GOOGLE_3D_SUPPRESSED_TILE_KEYS: readonly string[] = [
  '-1_-1',
  '0_-1',
  '-1_-2',
  '0_-2',
];

interface Vec3d {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface TileJsonNode {
  boundingVolume?: { box?: number[] };
  geometricError?: number;
  content?: { uri?: string };
  children?: TileJsonNode[];
}

interface TileJsonDoc {
  root?: TileJsonNode;
}

interface SelectedGlbTile {
  readonly uri: string;
  readonly ge: number;
  readonly distMeters: number;
}

export interface Google3dPatchStatus {
  readonly active: boolean;
  readonly loading: boolean;
  readonly loadedTileCount: number;
  readonly totalTileCount: number;
  readonly message: string;
  readonly attribution: string;
}

function wgs84ToEcef(latDeg: number, lonDeg: number, heightEllipsoidalMeters: number): Vec3d {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  return {
    x: (n + heightEllipsoidalMeters) * cosLat * cosLon,
    y: (n + heightEllipsoidalMeters) * cosLat * sinLon,
    z: (n * (1 - WGS84_E2) + heightEllipsoidalMeters) * sinLat,
  };
}

function normalizeVec3d(v: Vec3d): Vec3d {
  const len = Math.hypot(v.x, v.y, v.z);
  return len > 1e-12 ? { x: v.x / len, y: v.y / len, z: v.z / len } : { x: 1, y: 0, z: 0 };
}

function distToObbMeters(box: readonly number[], p: Vec3d): number {
  const dx = p.x - box[0]!;
  const dy = p.y - box[1]!;
  const dz = p.z - box[2]!;
  let sq = 0;
  for (let i = 0; i < 3; i++) {
    const ax = box[3 + i * 3]!;
    const ay = box[4 + i * 3]!;
    const az = box[5 + i * 3]!;
    const len = Math.hypot(ax, ay, az);
    if (len < 1e-6) continue;
    const proj = (dx * ax + dy * ay + dz * az) / len;
    if (proj > len) sq += (proj - len) * (proj - len);
    else if (proj < -len) sq += (-len - proj) * (-len - proj);
  }
  return Math.sqrt(sq);
}

/**
 * Extracts the exact float64 ECEF anchor `(X, Y, Z)` from the GLB binary JSON chunk
 * (`nodes[0].matrix` translation) + `asset.copyright` before Babylon converts matrices to float32.
 */
function parseGlbHeaderInfo(buf: ArrayBuffer): {
  ecefAnchor: Vec3d | null;
  copyright: string | null;
} {
  if (buf.byteLength < 28) return { ecefAnchor: null, copyright: null };
  const view = new DataView(buf);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) return { ecefAnchor: null, copyright: null }; // 'glTF'
  const jsonLen = view.getUint32(12, true);
  const jsonBytes = new Uint8Array(buf, 20, Math.min(jsonLen, buf.byteLength - 20));
  const text = new TextDecoder('utf-8').decode(jsonBytes);
  const gltf = JSON.parse(text) as {
    asset?: { copyright?: string };
    nodes?: Array<{ matrix?: number[]; translation?: number[] }>;
  };

  let ecefAnchor: Vec3d | null = null;
  const n0 = gltf.nodes?.[0];
  if (n0?.matrix && n0.matrix.length === 16) {
    // Google 3D Tiles glTF Y-up node matrix stores (ECEF_X, ECEF_Z, -ECEF_Y) in elements 12,13,14
    ecefAnchor = {
      x: n0.matrix[12]!,
      y: -n0.matrix[14]!,
      z: n0.matrix[13]!,
    };
  } else if (n0?.translation && n0.translation.length === 3) {
    ecefAnchor = {
      x: n0.translation[0]!,
      y: -n0.translation[2]!,
      z: n0.translation[1]!,
    };
  }

  return {
    ecefAnchor,
    copyright: gltf.asset?.copyright ?? null,
  };
}

function createRadialGlowTexture(
  name: string,
  scene: Scene,
  innerRgba: string,
  midRgba: string,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 128, height: 128 }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 128, 128);
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.45, midRgba);
  grad.addColorStop(1, 'rgba(255, 175, 70, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  tex.update(false);
  return tex;
}

/**
 * Streams a toggleable central-Gera test patch of Google Photorealistic 3D Tiles
 * (`tile.googleapis.com/v1/3dtiles/root.json`) aligned in double-precision float64 to
 * Gera's EPSG:25832 local coordinate frame (including UTM32N meridian convergence & geoid height),
 * complete with smooth Day/Night moonlight twilight grading and warm street/hub glow overlays.
 */
export class GooglePhotorealistic3dPatch {
  private readonly scene: Scene;
  private readonly rootNode: TransformNode;
  private readonly originEcef: Vec3d;
  private readonly basisX: Vec3d; // +localX (UTM32N East) in ECEF
  private readonly basisY: Vec3d; // +localY (Up) in ECEF
  private readonly basisZ: Vec3d; // +localZ (UTM32N North) in ECEF
  private readonly tileRotationQuat: Quaternion;
  private readonly patchCenterEcef: Vec3d;
  private readonly containers: AssetContainer[] = [];
  private readonly tileAnchors: TransformNode[] = [];
  private readonly tileMaterials: Array<PBRMaterial | StandardMaterial> = [];
  private readonly nightGlowMeshes: Mesh[] = [];
  private readonly nightGlowMaterials: StandardMaterial[] = [];
  private readonly nightGlowTextures: DynamicTexture[] = [];
  private nightWindowMesh: Mesh | null = null;
  private nightWindowMat: StandardMaterial | null = null;
  private nightWindowTex: DynamicTexture | null = null;
  private nightWindowsLoaded = false;
  private readonly onStatusChange: (status: Google3dPatchStatus) => void;

  private active = false;
  private loading = false;
  private loadedKey = '';
  private sessionToken = '';
  private loadedTileCount = 0;
  private totalTileCount = 0;
  private statusMessage = 'Google Photorealistic 3D Patch: OFF';
  private attribution = '© Google';
  private nightBlend = 0;
  private loadRunId = 0;
  private isDisposed = false;

  public constructor(
    scene: Scene,
    elevationGrid: ElevationGrid,
    trackGraph: TrackGraph,
    onStatusChange: (status: Google3dPatchStatus) => void,
  ) {
    this.scene = scene;
    this.onStatusChange = onStatusChange;
    this.rootNode = new TransformNode('google_photorealistic_3d_patch_root', scene);
    this.rootNode.setEnabled(false);

    // Exact double-precision ECEF -> Local Gera basis (captures exact UTM32N 2.39° meridian convergence!)
    const originElevationNhnMeters = elevationGrid.dataset.referenceElevationMetersNhn;
    const h0 = originElevationNhnMeters + GERA_GEOID_UNDULATION_METERS;
    const oWgs = localToWgs84({ x: 0, y: 0, z: 0 });
    this.originEcef = wgs84ToEcef(oWgs.latDeg, oWgs.lonDeg, h0);

    const xPos = localToWgs84({ x: 100, y: 0, z: 0 });
    const xNeg = localToWgs84({ x: -100, y: 0, z: 0 });
    const eXp = wgs84ToEcef(xPos.latDeg, xPos.lonDeg, h0);
    const eXn = wgs84ToEcef(xNeg.latDeg, xNeg.lonDeg, h0);
    this.basisX = normalizeVec3d({ x: eXp.x - eXn.x, y: eXp.y - eXn.y, z: eXp.z - eXn.z });

    const zPos = localToWgs84({ x: 0, y: 0, z: 100 });
    const zNeg = localToWgs84({ x: 0, y: 0, z: -100 });
    const eZp = wgs84ToEcef(zPos.latDeg, zPos.lonDeg, h0);
    const eZn = wgs84ToEcef(zNeg.latDeg, zNeg.lonDeg, h0);
    this.basisZ = normalizeVec3d({ x: eZp.x - eZn.x, y: eZp.y - eZn.y, z: eZp.z - eZn.z });

    const eUp = wgs84ToEcef(oWgs.latDeg, oWgs.lonDeg, h0 + 20);
    const eDn = wgs84ToEcef(oWgs.latDeg, oWgs.lonDeg, h0 - 20);
    this.basisY = normalizeVec3d({ x: eUp.x - eDn.x, y: eUp.y - eDn.y, z: eUp.z - eDn.z });

    // Pure proper 3D rotation (det = +1) mapping glTF+Babylon __root__ local coords (-vx, +vz, -vy)
    // to Local Gera Babylon coords (vx*uX + vy*uY + vz*uZ) with zero mirroring or normal inversion.
    const rotMat = Matrix.FromValues(
      -this.basisX.x,
      -this.basisY.x,
      -this.basisZ.x,
      0,
      this.basisX.z,
      this.basisY.z,
      this.basisZ.z,
      0,
      -this.basisX.y,
      -this.basisY.y,
      -this.basisZ.y,
      0,
      0,
      0,
      0,
      1,
    );
    this.tileRotationQuat = Quaternion.FromRotationMatrix(rotMat);

    const cWgs = localToWgs84({
      x: GOOGLE_3D_PATCH_CENTER_LOCAL.x,
      y: 0,
      z: GOOGLE_3D_PATCH_CENTER_LOCAL.z,
    });
    this.patchCenterEcef = wgs84ToEcef(cWgs.latDeg, cWgs.lonDeg, h0);

    this.buildNightIlluminationRig(elevationGrid, trackGraph);
  }

  /**
   * Smoothly transitions Google's unlit photogrammetry tiles between Daylight (0)
   * and cool Moonlit Twilight Night (1), while fading in warm streetlamp, station-canopy,
   * and Gera Arcaden skylight glow pools.
   */
  public setNightBlend(blend: number): void {
    const clamped = Math.max(0, Math.min(1, blend));
    if (Math.abs(clamped - this.nightBlend) < 0.002) {
      return;
    }
    this.nightBlend = clamped;
    for (const mat of this.tileMaterials) {
      this.applyNightGradingToMaterial(mat, clamped);
    }
    this.syncNightGlowRig();
  }

  public isActive(): boolean {
    return this.active;
  }

  public getStatus(): Google3dPatchStatus {
    return {
      active: this.active,
      loading: this.loading,
      loadedTileCount: this.loadedTileCount,
      totalTileCount: this.totalTileCount,
      message: this.statusMessage,
      attribution: this.attribution,
    };
  }

  public setActive(enabled: boolean, apiKey: string, fallbackApiKey = ''): void {
    this.active = enabled;
    if (!enabled) {
      this.rootNode.setEnabled(false);
      this.loading = false;
      this.statusMessage = 'Google Photorealistic 3D Patch: OFF';
      this.emitStatus();
      return;
    }

    const cleanKey = apiKey.trim() || fallbackApiKey.trim();
    const cleanFallback = fallbackApiKey.trim();
    if (!cleanKey) {
      this.active = false;
      this.rootNode.setEnabled(false);
      this.statusMessage = 'Google 3D Patch requires a Google Maps API key (Map Tiles API enabled).';
      this.emitStatus();
      return;
    }

    this.rootNode.setEnabled(true);
    if (!this.nightWindowsLoaded) {
      this.nightWindowsLoaded = true;
      void this.loadNightBuildingWindowOverlay();
    }
    if (
      (this.loadedKey === cleanKey || (cleanFallback && this.loadedKey === cleanFallback)) &&
      this.containers.length > 0
    ) {
      this.statusMessage = `Google 3D Patch ON (${this.loadedTileCount} tiles • Gera Arcaden & Heinrichstraße)`;
      this.emitStatus();
      return;
    }

    void this.loadCentralGeraPatch(
      cleanKey,
      cleanFallback && cleanFallback !== cleanKey ? cleanFallback : '',
    );
  }

  public dispose(): void {
    this.isDisposed = true;
    this.loadRunId++;
    this.clearLoadedMeshes();
    for (const m of this.nightGlowMeshes) m.dispose();
    for (const mat of this.nightGlowMaterials) mat.dispose();
    for (const tex of this.nightGlowTextures) tex.dispose();
    this.nightWindowMesh?.dispose();
    this.nightWindowMat?.dispose();
    this.nightWindowTex?.dispose();
    this.nightGlowMeshes.length = 0;
    this.nightGlowMaterials.length = 0;
    this.nightGlowTextures.length = 0;
    this.rootNode.dispose();
  }

  private ecefToLocal(p: Vec3d): Vector3 {
    const dx = p.x - this.originEcef.x;
    const dy = p.y - this.originEcef.y;
    const dz = p.z - this.originEcef.z;
    return new Vector3(
      dx * this.basisX.x + dy * this.basisX.y + dz * this.basisX.z,
      dx * this.basisY.x + dy * this.basisY.y + dz * this.basisY.z,
      dx * this.basisZ.x + dy * this.basisZ.y + dz * this.basisZ.z,
    );
  }

  private clearLoadedMeshes(): void {
    for (const c of this.containers) {
      c.dispose();
    }
    this.containers.length = 0;
    for (const a of this.tileAnchors) {
      a.dispose();
    }
    this.tileAnchors.length = 0;
    this.loadedTileCount = 0;
    this.totalTileCount = 0;
    this.loadedKey = '';
    this.tileMaterials.length = 0;
  }

  private applyNightGradingToMaterial(mat: PBRMaterial | StandardMaterial, t: number): void {
    // Smooth Day (1,1,1) -> Rich Moonlight Indigo Twilight (0.16, 0.21, 0.35)
    const r = 1 - 0.84 * t;
    const g = 1 - 0.79 * t;
    const b = 1 - 0.65 * t;
    if (mat instanceof PBRMaterial) {
      mat.albedoColor.set(r, g, b);
      // Gentle cool shadow lift so dark roofs/streets retain nocturnal readability
      mat.emissiveColor.set(0.014 * t, 0.024 * t, 0.052 * t);
    } else {
      mat.diffuseColor.set(r, g, b);
      mat.emissiveColor.set(0.014 * t, 0.024 * t, 0.052 * t);
    }
  }

  private buildNightIlluminationRig(elevationGrid: ElevationGrid, trackGraph: TrackGraph): void {
    const cx = GOOGLE_3D_PATCH_CENTER_LOCAL.x;
    const cz = GOOGLE_3D_PATCH_CENTER_LOCAL.z;
    const PATCH_LIGHT_RADIUS = 560;

    // 1. Warm amber streetlamp & tram-corridor ground glow pools (1 additive ThinInstance draw call)
    const streetMatrices: number[] = [];
    const placedGrid = new Set<string>();
    const tryAddStreetPool = (x: number, z: number, diameter: number, yLift = 0.45): void => {
      if (Math.hypot(x - cx, z - cz) > PATCH_LIGHT_RADIUS) return;
      const gx = Math.round(x / 18);
      const gz = Math.round(z / 18);
      const cell = `${gx}_${gz}`;
      if (placedGrid.has(cell)) return;
      placedGrid.add(cell);
      const y = elevationGrid.sampleLocalY(x, z) + yLift;
      const mat = Matrix.Compose(
        new Vector3(diameter, 1, diameter),
        Quaternion.Identity(),
        new Vector3(x, y, z),
      );
      for (let k = 0; k < 16; k++) streetMatrices.push(mat.m[k]!);
    };

    for (const seg of trackGraph.getAllSegments()) {
      const pts = seg.points;
      let accum = 0;
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const ax = pts[i]!;
        const az = pts[i + 1]!;
        const bx = pts[i + 2]!;
        const bz = pts[i + 3]!;
        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 0.5) continue;
        while (accum <= segLen) {
          const frac = accum / segLen;
          tryAddStreetPool(ax + (bx - ax) * frac, az + (bz - az) * frac, 22, 0.48);
          accum += 26;
        }
        accum -= segLen;
      }
    }

    // 2. Brighter warm-white station canopy lights & Gera Arcaden glass atrium glow (1 additive draw call)
    const hubMatrices: number[] = [];
    const pushHubPool = (x: number, y: number, z: number, sx: number, sz: number): void => {
      const mat = Matrix.Compose(
        new Vector3(sx, 1, sz),
        Quaternion.Identity(),
        new Vector3(x, y, z),
      );
      for (let k = 0; k < 16; k++) hubMatrices.push(mat.m[k]!);
    };

    for (const stop of trackGraph.getAllStops()) {
      if (Math.hypot(stop.x - cx, stop.z - cz) > PATCH_LIGHT_RADIUS) continue;
      const gy = elevationGrid.sampleLocalY(stop.x, stop.z);
      // Warm ground illumination around platforms + elevated canopy LED halo
      pushHubPool(stop.x, gy + 0.55, stop.z, 26, 26);
      pushHubPool(stop.x, gy + 4.2, stop.z, 16, 16);
    }

    // Dedicated warm evening glow pools over Heinrichstraße's 4 oval canopies & Gera Arcaden glass barrel-vault atrium
    const heinrichY = elevationGrid.sampleLocalY(1, -480);
    for (const [hx, hz] of [
      [-9, -456],
      [11, -456],
      [-9, -496],
      [11, -496],
    ] as const) {
      pushHubPool(hx, heinrichY + 4.3, hz, 18, 28);
    }
    // Gera Arcaden glass barrel-vault skylight atrium & entrance plaza
    const arcadenY = elevationGrid.sampleLocalY(-78, -472);
    for (let z = -435; z >= -508; z -= 18) {
      pushHubPool(-78, arcadenY + 15.2, z, 24, 24);
    }
    pushHubPool(-42, arcadenY + 2.4, -472, 28, 42);

    const makeGlowLayer = (
      name: string,
      innerRgba: string,
      midRgba: string,
      matrices: number[],
    ): void => {
      if (matrices.length === 0) return;
      const tex = createRadialGlowTexture(`${name}_tex`, this.scene, innerRgba, midRgba);
      const mat = new StandardMaterial(`${name}_mat`, this.scene);
      mat.diffuseTexture = tex;
      mat.emissiveTexture = tex;
      mat.emissiveColor = new Color3(1, 1, 1);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.disableLighting = true;
      mat.useAlphaFromDiffuseTexture = true;
      mat.alphaMode = Constants.ALPHA_ADD;
      mat.alpha = 0;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;

      const mesh = CreateGround(name, { width: 1, height: 1, subdivisions: 1 }, this.scene);
      mesh.parent = this.rootNode;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.isVisible = false;
      mesh.thinInstanceSetBuffer('matrix', new Float32Array(matrices), 16, true);

      this.nightGlowTextures.push(tex);
      this.nightGlowMaterials.push(mat);
      this.nightGlowMeshes.push(mesh);
    };

    makeGlowLayer(
      'g3d_night_street_glows',
      'rgba(255, 198, 108, 0.72)',
      'rgba(255, 162, 68, 0.28)',
      streetMatrices,
    );
    makeGlowLayer(
      'g3d_night_hub_atrium_glows',
      'rgba(255, 224, 152, 0.85)',
      'rgba(255, 186, 92, 0.34)',
      hubMatrices,
    );
  }

  private syncNightGlowRig(): void {
    const visible = this.nightBlend > 0.02;
    for (let i = 0; i < this.nightGlowMeshes.length; i++) {
      const m = this.nightGlowMeshes[i]!;
      const mat = this.nightGlowMaterials[i]!;
      m.isVisible = visible;
      mat.alpha = this.nightBlend * (i === 0 ? 0.58 : 0.68);
    }
    if (this.nightWindowMesh && this.nightWindowMat && this.nightWindowTex) {
      this.nightWindowMesh.isVisible = visible;
      this.nightWindowTex.level = this.nightBlend * 0.95;
      this.nightWindowMat.alpha = this.nightBlend;
    }
  }

  /**
   * Builds a 1-draw-call additive glowing window overlay directly from Gera's official
   * TLBG LoD2 building facades inside the central Google 3D patch so hundreds of buildings
   * illuminate realistically with warm lit apartment & retail windows at Night!
   */
  private async loadNightBuildingWindowOverlay(): Promise<void> {
    try {
      const cx = GOOGLE_3D_PATCH_CENTER_LOCAL.x;
      const cz = GOOGLE_3D_PATCH_CENTER_LOCAL.z;
      const MAX_WIN_RADIUS = 560;
      const WALL_PUSH_OUT_METERS = 0.44;

      const results = await Promise.all(
        GOOGLE_3D_SUPPRESSED_TILE_KEYS.map(async (key) => {
          const res = await fetch(`./data/lod2/lod2_${key}.json`).catch(() => null);
          if (!res || !res.ok) return null;
          return (await res.json()) as Lod2TileData;
        }),
      );
      if (this.isDisposed) return;

      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let vCursor = 0;

      const categories = ['residential', 'commercial', 'landmark', 'civic'] as const;
      for (const tile of results) {
        if (!tile) continue;
        for (const cat of categories) {
          const bucket = tile.walls[cat];
          if (!bucket) continue;
          const expanded = expandLod2BucketToBuffers(bucket, tile.originX, tile.originZ, true);
          if (!expanded) continue;

          const triCount = expanded.indices.length / 3;
          for (let t = 0; t < triCount; t++) {
            const b0 = t * 3;
            const nx = expanded.normals[b0 * 3]!;
            const ny = expanded.normals[b0 * 3 + 1]!;
            const nz = expanded.normals[b0 * 3 + 2]!;
            if (Math.abs(ny) > 0.35) continue; // Vertical facades only

            const x0 = expanded.positions[b0 * 3]!;
            const y0 = expanded.positions[b0 * 3 + 1]!;
            const z0 = expanded.positions[b0 * 3 + 2]!;
            const x1 = expanded.positions[(b0 + 1) * 3]!;
            const y1 = expanded.positions[(b0 + 1) * 3 + 1]!;
            const z1 = expanded.positions[(b0 + 1) * 3 + 2]!;
            const x2 = expanded.positions[(b0 + 2) * 3]!;
            const y2 = expanded.positions[(b0 + 2) * 3 + 1]!;
            const z2 = expanded.positions[(b0 + 2) * 3 + 2]!;

            const midX = (x0 + x1 + x2) / 3;
            const midZ = (z0 + z1 + z2) / 3;
            if (Math.hypot(midX - cx, midZ - cz) > MAX_WIN_RADIUS) continue;

            // Deterministic per-building UV offset so neighboring facades vary naturally
            const phaseU = (Math.floor(midX * 0.13) * 0.25 + Math.floor(midZ * 0.17) * 0.5) % 1;
            const hLen = Math.hypot(nx, nz) || 1;
            const px = (nx / hLen) * WALL_PUSH_OUT_METERS;
            const pz = (nz / hLen) * WALL_PUSH_OUT_METERS;

            positions.push(
              x0 + px,
              y0,
              z0 + pz,
              x1 + px,
              y1,
              z1 + pz,
              x2 + px,
              y2,
              z2 + pz,
            );
            normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
            uvs.push(
              expanded.uvs[b0 * 2]! + phaseU,
              expanded.uvs[b0 * 2 + 1]!,
              expanded.uvs[(b0 + 1) * 2]! + phaseU,
              expanded.uvs[(b0 + 1) * 2 + 1]!,
              expanded.uvs[(b0 + 2) * 2]! + phaseU,
              expanded.uvs[(b0 + 2) * 2 + 1]!,
            );
            indices.push(vCursor, vCursor + 1, vCursor + 2);
            vCursor += 3;
          }
        }
      }

      if (vCursor === 0 || this.isDisposed) return;

      const tex = createGoogle3dNightWindowTexture(this.scene);
      tex.level = this.nightBlend * 0.95;
      const mat = new StandardMaterial('g3d_night_windows_mat', this.scene);
      mat.emissiveTexture = tex;
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      // IMPORTANT: StandardMaterial ADDS emissiveColor to emissiveTexture, so keep emissiveColor Black
      // so black wall pixels add 0 light in ALPHA_ADD and ONLY painted windows illuminate!
      mat.emissiveColor = Color3.Black();
      mat.disableLighting = true;
      mat.alphaMode = Constants.ALPHA_ADD;
      mat.alpha = this.nightBlend;
      mat.disableDepthWrite = true;
      mat.zOffset = -2;

      const mesh = new Mesh('g3d_night_building_windows', this.scene);
      const vData = new VertexData();
      vData.positions = positions;
      vData.normals = normals;
      vData.uvs = uvs;
      vData.indices = indices;
      vData.applyToMesh(mesh);
      mesh.parent = this.rootNode;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.isVisible = this.nightBlend > 0.02;

      this.nightWindowTex = tex;
      this.nightWindowMat = mat;
      this.nightWindowMesh = mesh;
    } catch {
      // Non-fatal: twilight grading & street/hub glows still work cleanly
    }
  }

  private buildAuthorizedUrl(uri: string, apiKey: string): string {
    let full = uri.startsWith('http') ? uri : `https://tile.googleapis.com${uri}`;
    if (!full.includes('key=')) {
      full += `${full.includes('?') ? '&' : '?'}key=${encodeURIComponent(apiKey)}`;
    }
    if (this.sessionToken && !full.includes('session=')) {
      full += `&session=${encodeURIComponent(this.sessionToken)}`;
    }
    return full;
  }

  private async fetchTilesetJson(uri: string, apiKey: string): Promise<TileJsonDoc> {
    const res = await fetch(this.buildAuthorizedUrl(uri, apiKey));
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} loading Google 3D tileset`);
    }
    const text = await res.text();
    if (!this.sessionToken) {
      const m = text.match(/session=([^"&\\]+)/);
      if (m?.[1]) this.sessionToken = m[1];
    }
    return JSON.parse(text) as TileJsonDoc;
  }

  private async loadCentralGeraPatch(primaryApiKey: string, fallbackApiKey = ''): Promise<void> {
    const runId = ++this.loadRunId;
    this.clearLoadedMeshes();
    this.sessionToken = '';
    this.loading = true;
    this.statusMessage = 'Discovering Google Photorealistic 3D Tiles for central Gera...';
    this.emitStatus();

    try {
      let apiKey = primaryApiKey;
      let rootDoc: TileJsonDoc;
      try {
        rootDoc = await this.fetchTilesetJson('/v1/3dtiles/root.json', apiKey);
      } catch (primaryErr) {
        if (fallbackApiKey && fallbackApiKey !== primaryApiKey) {
          this.sessionToken = '';
          apiKey = fallbackApiKey;
          rootDoc = await this.fetchTilesetJson('/v1/3dtiles/root.json', apiKey);
        } else {
          throw primaryErr;
        }
      }
      if (runId !== this.loadRunId || this.isDisposed) return;

      const selected: SelectedGlbTile[] = [];
      const MAX_RADIUS_M = 580;

      const walk = async (node: TileJsonNode, depth: number): Promise<boolean> => {
        if (runId !== this.loadRunId || this.isDisposed) return false;
        const box = node.boundingVolume?.box;
        if (!box || box.length < 12) return false;
        const dist = distToObbMeters(box, this.patchCenterEcef);
        if (dist > MAX_RADIUS_M) return false;

        const uri = node.content?.uri;
        const ge = node.geometricError ?? 999999;

        if (uri && uri.includes('.json')) {
          if (depth > 30) return false;
          const sub = await this.fetchTilesetJson(uri, apiKey);
          if (sub.root) return await walk(sub.root, depth + 1);
          return false;
        }

        // Concentric LOD target: ultra-crisp around Gera Arcaden & Heinrichstraße, lighter outer skirt
        const targetGe = dist <= 135 ? 2.2 : dist <= 320 ? 7.5 : 18.0;
        const hasChildren = Array.isArray(node.children) && node.children.length > 0;
        if (hasChildren && ge > targetGe && depth < 28) {
          let anyChildCovered = false;
          for (const child of node.children!) {
            if (await walk(child, depth + 1)) anyChildCovered = true;
          }
          if (anyChildCovered) return true;
        }

        if (uri && !uri.includes('.json')) {
          selected.push({ uri, ge, distMeters: dist });
          return true;
        }
        return false;
      };

      if (rootDoc.root) {
        await walk(rootDoc.root, 0);
      }
      if (runId !== this.loadRunId || this.isDisposed) return;

      // Load closest high-detail tiles first (Gera Arcaden & Heinrichstraße appear first!)
      selected.sort((a, b) => a.distMeters - b.distMeters);
      this.totalTileCount = selected.length;
      this.loadedKey = apiKey;
      this.statusMessage = `Streaming Google 3D Tiles (0 / ${selected.length})...`;
      this.emitStatus();

      const copyrights = new Set<string>(['Google']);
      const CONCURRENCY = 8;
      let cursor = 0;

      const worker = async (): Promise<void> => {
        while (cursor < selected.length) {
          if (runId !== this.loadRunId || this.isDisposed) return;
          const tile = selected[cursor++]!;
          try {
            const res = await fetch(this.buildAuthorizedUrl(tile.uri, apiKey));
            if (!res.ok) continue;
            const buf = await res.arrayBuffer();
            if (runId !== this.loadRunId || this.isDisposed) return;

            const info = parseGlbHeaderInfo(buf);
            if (!info.ecefAnchor) continue;
            if (info.copyright) {
              for (const part of info.copyright.split(';')) {
                const clean = part.trim();
                if (clean) copyrights.add(clean);
              }
            }

            const blobUrl = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
            let container: AssetContainer;
            try {
              container = await LoadAssetContainerAsync(blobUrl, this.scene, {
                pluginExtension: '.glb',
              });
            } finally {
              URL.revokeObjectURL(blobUrl);
            }

            if (runId !== this.loadRunId || this.isDisposed) {
              container.dispose();
              return;
            }

            container.addAllToScene();

            const anchor = new TransformNode(`g3d_tile_${this.loadedTileCount}`, this.scene);
            anchor.parent = this.rootNode;
            anchor.position.copyFrom(this.ecefToLocal(info.ecefAnchor));
            anchor.rotationQuaternion = this.tileRotationQuat.clone();

            // Strip the huge (~6.37e6 m) ECEF translation off glTF child nodes to eliminate float32 jitter
            for (const tn of container.transformNodes) {
              if (tn.position.length() > 100000) {
                tn.position.set(0, 0, 0);
              }
            }
            for (const m of container.meshes) {
              if (m.position.length() > 100000) {
                m.position.set(0, 0, 0);
              }
              m.isPickable = false;
              m.receiveShadows = false;
            }
            for (const mat of container.materials) {
              if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
                this.tileMaterials.push(mat);
                if (this.nightBlend > 0.002) {
                  this.applyNightGradingToMaterial(mat, this.nightBlend);
                }
              }
            }
            for (const rn of container.rootNodes) {
              rn.parent = anchor;
            }

            this.containers.push(container);
            this.tileAnchors.push(anchor);
            this.loadedTileCount++;

            if (this.loadedTileCount % 4 === 0 || this.loadedTileCount === this.totalTileCount) {
              this.attribution = `© ${Array.from(copyrights).slice(0, 4).join(' · ')}`;
              this.statusMessage = `Google 3D Patch: ${this.loadedTileCount} / ${this.totalTileCount} tiles`;
              this.emitStatus();
            }
          } catch {
            // Skip individual transient tile failures cleanly
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, selected.length) }, () => worker()));
      if (runId !== this.loadRunId || this.isDisposed) return;

      this.loading = false;
      this.attribution = `© ${Array.from(copyrights).slice(0, 4).join(' · ')}`;
      this.statusMessage = `Google 3D Patch ON (${this.loadedTileCount} tiles • Gera Arcaden & Heinrichstraße)`;
      this.emitStatus();
    } catch (err) {
      if (runId !== this.loadRunId || this.isDisposed) return;
      this.loading = false;
      this.active = false;
      this.rootNode.setEnabled(false);
      this.statusMessage = `Google 3D Patch error: ${err instanceof Error ? err.message : String(err)}`;
      this.emitStatus();
    }
  }

  private emitStatus(): void {
    this.onStatusChange(this.getStatus());
  }
}
