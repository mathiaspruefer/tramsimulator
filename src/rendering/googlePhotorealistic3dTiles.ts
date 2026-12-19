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
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { TrackGraph } from '../track/trackGraph';
import { localToWgs84 } from '../world/coordinateConverter';
import type { ElevationGrid } from '../world/elevationGrid';
import { makeTileKey } from '../world/tileIndex';

const WGS84_A = 6378137.0;
const WGS84_E2 = 0.0066943799901413165;
// Calibrated WGS84 ellipsoidal-to-NHN offset for Google 3D Tiles street surface in Gera
const GERA_GEOID_UNDULATION_METERS = 40.6;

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

interface LoadedGoogleTile {
  readonly uri: string;
  readonly container: AssetContainer;
  readonly anchor: TransformNode;
  readonly localX: number;
  readonly localZ: number;
  readonly materials: Array<PBRMaterial | StandardMaterial>;
}

export interface Google3dCoverageBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface Google3dPatchStatus {
  readonly active: boolean;
  readonly loading: boolean;
  readonly loadedTileCount: number;
  readonly totalTileCount: number;
  readonly message: string;
  readonly error: string | null;
  readonly attribution: string;
  readonly coveredTileKeys: readonly string[];
  readonly coveredBounds: Google3dCoverageBounds | null;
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
 * Dynamic, toggleable Google Photorealistic 3D Tiles streamer (`tile.googleapis.com/v1/3dtiles/root.json`)
 * aligned in float64 to Gera's EPSG:25832 local coordinate frame (with UTM32N meridian convergence & geoid height).
 * Works seamlessly in BOTH Aerial / Isometric Mode AND First-Person Cab Mode, incrementally streaming
 * around the active camera or moving tram with smooth Day/Night twilight grading and zero API calls when OFF!
 */
export class GooglePhotorealistic3dPatch {
  private readonly scene: Scene;
  private readonly elevationGrid: ElevationGrid;
  private readonly rootNode: TransformNode;
  private readonly originEcef: Vec3d;
  private readonly basisX: Vec3d;
  private readonly basisY: Vec3d;
  private readonly basisZ: Vec3d;
  private readonly tileRotationQuat: Quaternion;
  private readonly originHeightEllipsoidal: number;
  private readonly loadedByUri = new Map<string, LoadedGoogleTile>();
  private readonly tilesetJsonCache = new Map<string, TileJsonDoc>();
  private readonly nightGlowMeshes: Mesh[] = [];
  private readonly nightGlowMaterials: StandardMaterial[] = [];
  private readonly nightGlowTextures: DynamicTexture[] = [];
  private readonly copyrights = new Set<string>(['Google']);
  private readonly onStatusChange: (status: Google3dPatchStatus) => void;

  private active = false;
  private loading = false;
  private activeApiKey = '';
  private fallbackApiKey = '';
  private sessionToken = '';
  private totalTargetCount = 0;
  private statusMessage = 'Google 3D: AUS';
  private lastError: string | null = null;
  private attribution = '© Google';
  private nightBlend = 0;
  private loadRunId = 0;
  private lastStreamX = Number.NaN;
  private lastStreamZ = Number.NaN;
  private lastStreamFirstPerson = false;
  private coveredTileKeys: string[] = [];
  private coveredBounds: Google3dCoverageBounds | null = null;
  private isDisposed = false;

  public constructor(
    scene: Scene,
    elevationGrid: ElevationGrid,
    trackGraph: TrackGraph,
    onStatusChange: (status: Google3dPatchStatus) => void,
  ) {
    this.scene = scene;
    this.elevationGrid = elevationGrid;
    this.onStatusChange = onStatusChange;
    this.rootNode = new TransformNode('google_photorealistic_3d_patch_root', scene);
    this.rootNode.setEnabled(false);

    // Exact double-precision ECEF -> Local Gera basis (captures exact UTM32N 2.39° meridian convergence!)
    const originElevationNhnMeters = elevationGrid.dataset.referenceElevationMetersNhn;
    this.originHeightEllipsoidal = originElevationNhnMeters + GERA_GEOID_UNDULATION_METERS;
    const h0 = this.originHeightEllipsoidal;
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

    this.buildNightIlluminationRig(elevationGrid, trackGraph);
  }

  public setNightBlend(blend: number): void {
    const clamped = Math.max(0, Math.min(1, blend));
    if (Math.abs(clamped - this.nightBlend) < 0.002) {
      return;
    }
    this.nightBlend = clamped;
    for (const tile of this.loadedByUri.values()) {
      for (const mat of tile.materials) {
        this.applyNightGradingToMaterial(mat, clamped);
      }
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
      loadedTileCount: this.loadedByUri.size,
      totalTileCount: this.totalTargetCount,
      message: this.statusMessage,
      error: this.lastError,
      attribution: this.attribution,
      coveredTileKeys: this.coveredTileKeys,
      coveredBounds: this.coveredBounds,
    };
  }

  public setActive(
    enabled: boolean,
    apiKey: string,
    focusX: number,
    focusZ: number,
    isFirstPerson: boolean,
    fallbackApiKey = '',
  ): void {
    this.active = enabled;
    this.lastError = null;
    if (!enabled) {
      this.loadRunId++;
      this.rootNode.setEnabled(false);
      this.loading = false;
      this.coveredTileKeys = [];
      this.coveredBounds = null;
      this.statusMessage = 'Google 3D: AUS';
      this.emitStatus();
      return;
    }

    const cleanKey = apiKey.trim() || fallbackApiKey.trim();
    const cleanFallback = fallbackApiKey.trim();
    if (!cleanKey) {
      this.active = false;
      this.rootNode.setEnabled(false);
      this.coveredTileKeys = [];
      this.coveredBounds = null;
      this.lastError = 'Kein Google-Maps-API-Schlüssel hinterlegt.';
      this.statusMessage = 'Bitte Google-Maps-API-Schlüssel in den Einstellungen eintragen.';
      this.emitStatus();
      return;
    }

    this.fallbackApiKey = cleanFallback && cleanFallback !== cleanKey ? cleanFallback : '';
    if (
      cleanKey !== this.activeApiKey &&
      (!this.fallbackApiKey || this.fallbackApiKey !== this.activeApiKey)
    ) {
      this.clearLoadedMeshes();
      this.tilesetJsonCache.clear();
      this.sessionToken = '';
      this.activeApiKey = cleanKey;
    }

    this.rootNode.setEnabled(true);
    this.syncNightGlowRig();
    this.updateFocus(focusX, focusZ, isFirstPerson, true);
  }

  /**
   * Dynamically streams Google Photorealistic 3D Tiles around the current Aerial camera
   * or moving First-Person tram cab without flickering already-loaded tiles.
   */
  public updateFocus(
    worldX: number,
    worldZ: number,
    isFirstPerson: boolean,
    force = false,
  ): void {
    if (!this.active || !this.activeApiKey || this.isDisposed) return;

    const movedDist = Number.isFinite(this.lastStreamX)
      ? Math.hypot(worldX - this.lastStreamX, worldZ - this.lastStreamZ)
      : Infinity;
    const modeChanged = isFirstPerson !== this.lastStreamFirstPerson;

    if (!force && !modeChanged && movedDist < 260) {
      return;
    }

    this.lastStreamX = worldX;
    this.lastStreamZ = worldZ;
    this.lastStreamFirstPerson = isFirstPerson;
    void this.streamAroundFocus(worldX, worldZ, isFirstPerson);
  }

  public dispose(): void {
    this.isDisposed = true;
    this.loadRunId++;
    this.clearLoadedMeshes();
    this.tilesetJsonCache.clear();
    for (const m of this.nightGlowMeshes) m.dispose();
    for (const mat of this.nightGlowMaterials) mat.dispose();
    for (const tex of this.nightGlowTextures) tex.dispose();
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
    for (const tile of this.loadedByUri.values()) {
      tile.container.dispose();
      tile.anchor.dispose();
    }
    this.loadedByUri.clear();
    this.totalTargetCount = 0;
    this.lastStreamX = Number.NaN;
    this.lastStreamZ = Number.NaN;
  }

  private applyNightGradingToMaterial(mat: PBRMaterial | StandardMaterial, t: number): void {
    const r = 1.0 - t * 0.78;
    const g = 1.0 - t * 0.73;
    const b = 1.0 - t * 0.58;
    if (mat instanceof PBRMaterial) {
      mat.unlit = true;
      mat.albedoColor.set(r, g, b);
    } else {
      mat.disableLighting = true;
      mat.diffuseColor.set(r, g, b);
    }
  }

  private syncNightGlowRig(): void {
    const visible = this.nightBlend > 0.02;
    for (const mesh of this.nightGlowMeshes) {
      mesh.isVisible = visible;
    }
    const streetAlpha = this.nightBlend * 0.62;
    const hubAlpha = this.nightBlend * 0.72;
    for (let i = 0; i < this.nightGlowMaterials.length; i++) {
      this.nightGlowMaterials[i]!.alpha = i === 0 ? streetAlpha : hubAlpha;
    }
  }

  private buildNightIlluminationRig(elevationGrid: ElevationGrid, trackGraph: TrackGraph): void {
    const streetTex = createRadialGlowTexture(
      'g3d_night_street_tex',
      this.scene,
      'rgba(255, 224, 152, 0.92)',
      'rgba(255, 182, 82, 0.42)',
    );
    const streetMat = new StandardMaterial('g3d_night_street_mat', this.scene);
    streetMat.diffuseTexture = streetTex;
    streetMat.emissiveTexture = streetTex;
    streetMat.diffuseColor = Color3.Black();
    streetMat.specularColor = Color3.Black();
    streetMat.emissiveColor = new Color3(1.0, 0.85, 0.55);
    streetMat.disableLighting = true;
    streetMat.useAlphaFromDiffuseTexture = true;
    streetMat.alphaMode = Constants.ALPHA_ADD;
    streetMat.alpha = 0;
    streetMat.backFaceCulling = false;
    streetMat.disableDepthWrite = true;

    const streetMesh = CreateGround('g3d_night_street_glows', { width: 14, height: 14, subdivisions: 1 }, this.scene);
    streetMesh.parent = this.rootNode;
    streetMesh.material = streetMat;
    streetMesh.isPickable = false;
    streetMesh.alwaysSelectAsActiveMesh = true;
    streetMesh.isVisible = false;

    const lampMatrices: number[] = [];
    const placedGrid = new Set<string>();
    const unitScale = Vector3.OneReadOnly;
    const idRot = Quaternion.Identity();
    const tmpMat = new Matrix();

    for (const seg of trackGraph.getAllSegments()) {
      const pts = seg.points;
      for (let i = 0; i < pts.length - 2; i += 2) {
        const mx = (pts[i]! + pts[i + 2]!) * 0.5;
        const mz = (pts[i + 1]! + pts[i + 3]!) * 0.5;
        const cellKey = `${Math.round(mx / 28)}_${Math.round(mz / 28)}`;
        if (placedGrid.has(cellKey)) continue;
        placedGrid.add(cellKey);
        const y = elevationGrid.sampleLocalY(mx, mz) + 0.55;
        Matrix.ComposeToRef(unitScale, idRot, new Vector3(mx, y, mz), tmpMat);
        for (let k = 0; k < 16; k++) lampMatrices.push(tmpMat.m[k]!);
      }
    }
    if (lampMatrices.length > 0) {
      streetMesh.thinInstanceSetBuffer('matrix', new Float32Array(lampMatrices), 16, true);
    }

    this.nightGlowTextures.push(streetTex);
    this.nightGlowMaterials.push(streetMat);
    this.nightGlowMeshes.push(streetMesh);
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
    const cached = this.tilesetJsonCache.get(uri);
    if (cached) return cached;

    const res = await fetch(this.buildAuthorizedUrl(uri, apiKey));
    if (!res.ok) {
      let detail = '';
      try {
        const errBody = (await res.json()) as { error?: { message?: string; status?: string } };
        detail = errBody.error?.message ? ` — ${errBody.error.message}` : '';
      } catch {
        // ignore non-JSON error body
      }
      if (res.status === 400 || res.status === 403) {
        this.sessionToken = '';
        this.tilesetJsonCache.clear();
      }
      throw new Error(`HTTP ${res.status}${detail}`);
    }
    const text = await res.text();
    if (!this.sessionToken) {
      const m = text.match(/session=([^"&\\]+)/);
      if (m?.[1]) this.sessionToken = m[1];
    }
    const doc = JSON.parse(text) as TileJsonDoc;
    this.tilesetJsonCache.set(uri, doc);
    return doc;
  }

  private recomputeDynamicCoverage(focusX: number, focusZ: number, radiusMeters: number): void {
    const half = radiusMeters * 0.88;
    const minX = focusX - half;
    const maxX = focusX + half;
    const minZ = focusZ - half;
    const maxZ = focusZ + half;
    this.coveredBounds = { minX, maxX, minZ, maxZ };

    const txMin = Math.floor(minX / 500);
    const txMax = Math.floor(maxX / 500);
    const tzMin = Math.floor(minZ / 500);
    const tzMax = Math.floor(maxZ / 500);
    const keys: string[] = [];
    for (let tx = txMin; tx <= txMax; tx++) {
      for (let tz = tzMin; tz <= tzMax; tz++) {
        keys.push(makeTileKey(tx, tz));
      }
    }
    this.coveredTileKeys = keys;
  }

  private async streamAroundFocus(
    focusX: number,
    focusZ: number,
    isFirstPerson: boolean,
  ): Promise<void> {
    const runId = ++this.loadRunId;
    let apiKey = this.activeApiKey;
    const radiusMeters = isFirstPerson ? 600 : 620;
    const keepRadiusMeters = 1080;

    this.loading = true;
    this.lastError = null;
    this.statusMessage =
      this.loadedByUri.size === 0
        ? 'Suche Google 3D-Kacheln für Gera...'
        : `Aktualisiere Google 3D (${this.loadedByUri.size} Kacheln)...`;
    this.emitStatus();

    try {
      const focusWgs = localToWgs84({ x: focusX, y: 0, z: focusZ });
      const focusElevY = this.elevationGrid.sampleLocalY(focusX, focusZ);
      const focusEcef = wgs84ToEcef(
        focusWgs.latDeg,
        focusWgs.lonDeg,
        this.originHeightEllipsoidal + focusElevY,
      );

      let rootDoc: TileJsonDoc;
      try {
        rootDoc = await this.fetchTilesetJson('/v1/3dtiles/root.json', apiKey);
      } catch (primaryErr) {
        if (this.fallbackApiKey && this.fallbackApiKey !== apiKey) {
          this.sessionToken = '';
          this.tilesetJsonCache.clear();
          apiKey = this.fallbackApiKey;
          this.activeApiKey = apiKey;
          rootDoc = await this.fetchTilesetJson('/v1/3dtiles/root.json', apiKey);
        } else {
          throw primaryErr;
        }
      }
      if (runId !== this.loadRunId || this.isDisposed || !this.active) return;

      const selected: SelectedGlbTile[] = [];
      const walk = async (node: TileJsonNode, depth: number): Promise<boolean> => {
        if (runId !== this.loadRunId || this.isDisposed || !this.active) return false;
        const box = node.boundingVolume?.box;
        if (!box || box.length < 12) return false;
        const dist = distToObbMeters(box, focusEcef);
        if (dist > radiusMeters) return false;

        const uri = node.content?.uri;
        const ge = node.geometricError ?? 999999;

        if (uri && uri.includes('.json')) {
          if (depth > 30) return false;
          const sub = await this.fetchTilesetJson(uri, apiKey);
          if (sub.root) return await walk(sub.root, depth + 1);
          return false;
        }

        // Extra-sharp near-field geometric error in First-Person Cab Mode; balanced concentric LOD in Aerial Mode
        const targetGe = isFirstPerson
          ? dist <= 160
            ? 1.9
            : dist <= 340
              ? 6.0
              : 15.0
          : dist <= 150
            ? 2.4
            : dist <= 340
              ? 7.5
              : 18.0;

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
      if (runId !== this.loadRunId || this.isDisposed || !this.active) return;

      selected.sort((a, b) => a.distMeters - b.distMeters);
      if (selected.length === 0 && this.loadedByUri.size === 0) {
        throw new Error('Keine Google 3D-Kacheln im aktuellen Kartenausschnitt gefunden.');
      }
      const selectedUriSet = new Set(selected.map((s) => s.uri));
      this.totalTargetCount = selected.length;

      // Dispose only far-away tiles (> keepRadiusMeters) so nearby tiles never pop/flicker!
      for (const [uri, loaded] of Array.from(this.loadedByUri.entries())) {
        if (
          !selectedUriSet.has(uri) &&
          Math.hypot(loaded.localX - focusX, loaded.localZ - focusZ) > keepRadiusMeters
        ) {
          loaded.container.dispose();
          loaded.anchor.dispose();
          this.loadedByUri.delete(uri);
        }
      }

      const toFetch = selected.filter((s) => !this.loadedByUri.has(s.uri));
      this.recomputeDynamicCoverage(focusX, focusZ, radiusMeters);
      this.emitStatus();

      const CONCURRENCY = 8;
      let cursor = 0;

      const worker = async (): Promise<void> => {
        while (cursor < toFetch.length) {
          if (runId !== this.loadRunId || this.isDisposed || !this.active) return;
          const tile = toFetch[cursor++]!;
          try {
            const res = await fetch(this.buildAuthorizedUrl(tile.uri, apiKey));
            if (!res.ok) continue;
            const buf = await res.arrayBuffer();
            if (runId !== this.loadRunId || this.isDisposed || !this.active) return;

            const info = parseGlbHeaderInfo(buf);
            if (!info.ecefAnchor) continue;
            if (info.copyright) {
              for (const part of info.copyright.split(';')) {
                const clean = part.trim();
                if (clean) this.copyrights.add(clean);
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

            if (runId !== this.loadRunId || this.isDisposed || !this.active) {
              container.dispose();
              return;
            }

            container.addAllToScene();

            const localPos = this.ecefToLocal(info.ecefAnchor);
            const anchor = new TransformNode(`g3d_tile_${this.loadedByUri.size}`, this.scene);
            anchor.parent = this.rootNode;
            anchor.position.copyFrom(localPos);
            anchor.rotationQuaternion = this.tileRotationQuat.clone();

            for (const tn of container.transformNodes) {
              if (tn.position.length() > 100000) tn.position.set(0, 0, 0);
            }
            for (const m of container.meshes) {
              if (m.position.length() > 100000) m.position.set(0, 0, 0);
              m.isPickable = false;
              m.receiveShadows = false;
              m.alwaysSelectAsActiveMesh = true;
              m.refreshBoundingInfo({});
            }
            const mats: Array<PBRMaterial | StandardMaterial> = [];
            for (const mat of container.materials) {
              if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
                this.applyNightGradingToMaterial(mat, this.nightBlend);
                mats.push(mat);
              }
            }
            for (const rn of container.rootNodes) {
              rn.parent = anchor;
            }

            this.loadedByUri.set(tile.uri, {
              uri: tile.uri,
              container,
              anchor,
              localX: localPos.x,
              localZ: localPos.z,
              materials: mats,
            });

            if (this.loadedByUri.size % 4 === 0 || cursor >= toFetch.length) {
              this.attribution = `© ${Array.from(this.copyrights).slice(0, 4).join(' · ')}`;
              this.statusMessage = `Google 3D lädt (${this.loadedByUri.size} Kacheln)...`;
              this.emitStatus();
            }
          } catch {
            // Skip individual transient tile failures cleanly
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, toFetch.length) }, () => worker()));
      if (runId !== this.loadRunId || this.isDisposed || !this.active) return;

      if (this.loadedByUri.size === 0) {
        throw new Error('Google 3D-Kacheln konnten nicht geladen werden (API-Schlüssel / Map Tiles API prüfen).');
      }

      this.loading = false;
      this.lastError = null;
      this.attribution = `© ${Array.from(this.copyrights).slice(0, 4).join(' · ')}`;
      this.statusMessage = `Google 3D aktiv (${this.loadedByUri.size} Kacheln • ${isFirstPerson ? 'Führerstand' : 'Luftbild'})`;
      this.emitStatus();
    } catch (err) {
      if (runId !== this.loadRunId || this.isDisposed) return;
      const errText = err instanceof Error ? err.message : String(err);
      this.loading = false;
      this.active = false;
      this.rootNode.setEnabled(false);
      this.coveredTileKeys = [];
      this.coveredBounds = null;
      this.lastError = errText;
      this.statusMessage = `Google 3D Fehler: ${errText}`;
      this.emitStatus();
    }
  }

  private emitStatus(): void {
    this.onStatusChange(this.getStatus());
  }
}
