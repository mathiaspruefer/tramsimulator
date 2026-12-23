import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import {
  type ExpandedLod2MeshBuffers,
  type Lod2FaceBucket,
  type Lod2TileData,
  expandLod2BucketToBuffers,
  expandLod2WallsByGeraStyle,
} from '../geoImport/lod2TileSchema';
import type { TileManifestEntry } from '../geoImport/tileManifestSchema';
import type { TrackGraph } from '../track/trackGraph';
import type { FleetTramUnit } from '../transit/fleetManager';
import { wgs84ToLocal } from '../world/coordinateConverter';
import type { ElevationGrid } from '../world/elevationGrid';
import {
  type ArchitecturalTexturePack,
  type GeraFacadeStyle,
  createArchitecturalTexturePack,
} from './facadeTextureAtlas';
import { localHeadingToGeographicDeg } from './googleMaps3dOverlay';
import { GoogleNightFixtures, type ModulePoseProvider } from './googleNightFixtures';

/** Live camera state read from `<gmp-map-3d>` (Google's own camera model). */
export interface GoogleCameraSnapshot {
  readonly lat: number;
  readonly lng: number;
  /** Camera target altitude in meters above mean sea level (≈ DHHN/NHN in Gera). */
  readonly altitude: number;
  readonly range: number;
  /** Degrees from nadir (0 = straight down). */
  readonly tilt: number;
  /** Degrees clockwise from true north. */
  readonly heading: number;
  /** Vertical field of view in degrees. */
  readonly fov: number;
}

export interface GoogleNightLightsFrameInput {
  readonly enabled: boolean;
  readonly nightBlend: number;
  readonly camera: GoogleCameraSnapshot | null;
  /** True while the user is actively dragging / wheeling the Google map. */
  readonly userInteracting: boolean;
  /** True when the current camera change was applied by our own code (e.g. tram follow). */
  readonly cameraDrivenByApp: boolean;
  /** Fleet to illuminate (windows, headlights, tail lights). */
  readonly units?: readonly FleetTramUnit[];
  /** Smoothed per-module pose as shown by the Google tram models. */
  readonly getModulePose?: ModulePoseProvider;
  /** User-configurable night-light intensity multiplier (0.15 .. 1.8, default 1.0). */
  readonly intensityMultiplier?: number;
}

interface LoadedNightTile {
  readonly key: string;
  readonly meshes: Mesh[];
}

const TILE_SIZE = 500;
const MAX_TILE_BUILDS_PER_FRAME = 2;
const STABLE_MS_BEFORE_SHOW = 170;

/**
 * Reconstructs Google's orbit-camera eye position in Gera local meters (X = East, Y = Up,
 * Z = UTM grid North): eye = target + range · (−sin h·sin t, cos t, −cos h·sin t), with the
 * true-north heading converted to grid north via the local meridian convergence.
 */
export function computeGoogleOrbitEyeLocal(
  tx: number,
  ty: number,
  tz: number,
  range: number,
  tiltDeg: number,
  headingDeg: number,
): { x: number; y: number; z: number; gridHeadingRad: number } {
  const convergenceDeg = localHeadingToGeographicDeg(tx, tz, 0);
  const gridHeadingRad = ((headingDeg - convergenceDeg) * Math.PI) / 180;
  const tiltRad = (Math.max(0, Math.min(89.5, tiltDeg)) * Math.PI) / 180;
  const sinT = Math.sin(tiltRad);
  return {
    x: tx - Math.sin(gridHeadingRad) * sinT * range,
    y: ty + Math.cos(tiltRad) * range,
    z: tz - Math.cos(gridHeadingRad) * sinT * range,
    gridHeadingRad,
  };
}

/**
 * Composites ONLY the lit windows of our Babylon.js LoD2 facades on top of Google Maps 3D
 * (`<gmp-map-3d>`) at night:
 *
 * - A dedicated, minimal Babylon scene (sharing the main WebGL engine/canvas) contains the
 *   TLBG LoD2 walls with emissive-only window materials, plus LoD2 roofs & coarse terrain as
 *   pure-black depth occluders (so rear facades and buildings behind hills stay hidden).
 * - The canvas is placed above `<gmp-map-3d>` with CSS `mix-blend-mode: screen`; black pixels
 *   leave Google's imagery untouched, so only warm window light is added onto Google's buildings.
 * - The Babylon perspective camera is reconstructed every frame from Google's camera
 *   (center / range / tilt / heading / fov) in Gera local EPSG:25832 meters.
 * - Because `<gmp-map-3d>` exposes no synchronous render hook, the layer fades out while the
 *   user drags/zooms (or Google animates the camera) and fades back in once the view is stable.
 */
export class GoogleNightLightsCompositor {
  private readonly engine: Engine;
  private readonly canvas: HTMLCanvasElement;
  private readonly elevationGrid: ElevationGrid;
  private readonly manifestByKey = new Map<string, TileManifestEntry>();
  private readonly refNhn: number;

  private scene: Scene | null = null;
  private camera: FreeCamera | null = null;
  private textures: ArchitecturalTexturePack | null = null;
  private wallMats: Partial<Record<GeraFacadeStyle, StandardMaterial>> = {};
  private occluderMat: StandardMaterial | null = null;
  private fixtures: GoogleNightFixtures | null = null;
  private readonly trackGraph: TrackGraph;

  private readonly loadedTiles = new Map<string, LoadedNightTile>();
  private readonly inFlight = new Set<string>();
  private readonly lod2Cache = new Map<string, Lod2TileData | null>();
  private readonly buildQueue: string[] = [];
  private desiredKeys = new Set<string>();

  private compositing = false;
  private visible = false;
  private lastCam: GoogleCameraSnapshot | null = null;
  private lastCamChangeMs = 0;
  private lastAppDrivenMs = -1e9;
  private lastEmissiveLevel = -1;
  private disposed = false;

  public constructor(
    engine: Engine,
    canvas: HTMLCanvasElement,
    elevationGrid: ElevationGrid,
    manifestTiles: readonly TileManifestEntry[],
    trackGraph: TrackGraph,
  ) {
    this.engine = engine;
    this.canvas = canvas;
    this.elevationGrid = elevationGrid;
    this.trackGraph = trackGraph;
    this.refNhn = elevationGrid.dataset.referenceElevationMetersNhn;
    for (const t of manifestTiles) {
      if (t.lod2Url) this.manifestByKey.set(t.key, t);
    }
  }

  public isCompositing(): boolean {
    return this.compositing;
  }

  /**
   * Call once per animation frame while Google 3D is active. Returns true if it rendered
   * into the shared canvas this frame.
   */
  public update(input: GoogleNightLightsFrameInput): boolean {
    if (this.disposed) return false;
    const want = input.enabled && input.nightBlend >= 0.2 && input.camera !== null;
    if (!want) {
      this.setCompositing(false);
      return false;
    }
    this.ensureScene();
    this.setCompositing(true);

    const cam = input.camera!;
    const now = performance.now();
    const changed = this.cameraChanged(cam);
    this.lastCam = cam;
    if (input.cameraDrivenByApp) {
      this.lastAppDrivenMs = now;
    }
    // Google may report an app-applied center one frame late, so attribute changes shortly after
    // our own camera writes (tram follow) to the app instead of hiding the window layer.
    if (changed && now - this.lastAppDrivenMs > 120) {
      this.lastCamChangeMs = now;
    }
    if (input.userInteracting) {
      this.lastCamChangeMs = now;
    }

    // Stream LoD2 tiles around Google's camera target
    const target = wgs84ToLocal({ latDeg: cam.lat, lonDeg: cam.lng });
    this.updateDesiredTiles(target.x, target.z, cam.range, cam.tilt);
    this.processBuildQueue();

    const stable = now - this.lastCamChangeMs >= STABLE_MS_BEFORE_SHOW;
    this.setVisible(stable);
    if (!stable) return false;

    this.applyEmissiveLevel(input.nightBlend, input.intensityMultiplier ?? 1.0);
    this.fixtures?.setLevel(Math.max(0, Math.min(1, (input.nightBlend - 0.2) / 0.8)));
    if (this.fixtures && input.units && input.getModulePose) {
      this.fixtures.syncTrams(
        input.units,
        input.getModulePose,
        target.x,
        target.z,
        Math.max(1800, cam.range * 2.4),
      );
    }
    this.applyCamera(cam, target.x, target.z);
    this.scene!.render();
    return true;
  }

  public dispose(): void {
    this.disposed = true;
    this.setCompositing(false);
    for (const key of Array.from(this.loadedTiles.keys())) this.unloadTile(key);
    this.fixtures?.dispose();
    this.fixtures = null;
    this.textures?.dispose();
    this.scene?.dispose();
    this.scene = null;
  }

  private setCompositing(on: boolean): void {
    if (on === this.compositing) return;
    this.compositing = on;
    this.canvas.classList.toggle('is-google-night-composite', on);
    if (!on) {
      this.visible = false;
      this.canvas.style.opacity = '';
      this.canvas.style.transition = '';
    } else {
      this.canvas.style.opacity = '0';
      this.visible = false;
      // Force the next frame to wait for a stable camera before showing
      this.lastCamChangeMs = performance.now();
    }
  }

  private setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    // Fade out almost instantly when the camera starts moving, fade in softly once stable
    this.canvas.style.transition = on ? 'opacity 220ms ease-out' : 'opacity 50ms linear';
    this.canvas.style.opacity = on ? '1' : '0';
  }

  private cameraChanged(cam: GoogleCameraSnapshot): boolean {
    const prev = this.lastCam;
    if (!prev) return true;
    return (
      Math.abs(cam.lat - prev.lat) > 1e-8 ||
      Math.abs(cam.lng - prev.lng) > 1e-8 ||
      Math.abs(cam.altitude - prev.altitude) > 0.05 ||
      Math.abs(cam.range - prev.range) > 0.05 ||
      Math.abs(cam.tilt - prev.tilt) > 0.01 ||
      Math.abs(cam.heading - prev.heading) > 0.01 ||
      Math.abs(cam.fov - prev.fov) > 0.01
    );
  }

  private ensureScene(): void {
    if (this.scene) return;
    const scene = new Scene(this.engine);
    scene.autoClear = true;
    scene.clearColor = new Color4(0, 0, 0, 1);
    scene.ambientColor = Color3.Black();
    scene.fogEnabled = false;
    scene.skipPointerMovePicking = true;
    scene.detachControl();

    const cam = new FreeCamera('google_night_lights_cam', new Vector3(0, 300, -300), scene);
    cam.minZ = 2;
    cam.maxZ = 30000;
    cam.fov = (35 * Math.PI) / 180;
    cam.inputs.clear();
    scene.activeCamera = cam;

    const occ = new StandardMaterial('gnl_occluder', scene);
    occ.disableLighting = true;
    occ.diffuseColor = Color3.Black();
    occ.specularColor = Color3.Black();
    occ.emissiveColor = Color3.Black();
    occ.freeze();

    this.textures = createArchitecturalTexturePack(scene);
    for (const style of Object.keys(this.textures.walls) as GeraFacadeStyle[]) {
      const set = this.textures.walls[style];
      if (!set.nightEmissive) continue;
      const m = new StandardMaterial(`gnl_win_${style}`, scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.emissiveColor = Color3.Black();
      m.emissiveTexture = set.nightEmissive;
      this.wallMats[style] = m;
    }

    this.scene = scene;
    this.camera = cam;
    this.occluderMat = occ;
    this.buildTerrainOccluder();
    this.fixtures = new GoogleNightFixtures(scene, this.trackGraph, this.elevationGrid);
  }

  private buildTerrainOccluder(): void {
    if (!this.scene || !this.occluderMat) return;
    const d = this.elevationGrid.dataset;
    const positions: number[] = [];
    const indices: number[] = [];
    // Lowered 4 m so the coarse 125 m DEM never hides real ground-floor shop windows
    for (let r = 0; r < d.rows; r++) {
      for (let c = 0; c < d.cols; c++) {
        const x = d.minX + c * d.cellSizeMeters;
        const z = d.minZ + r * d.cellSizeMeters;
        positions.push(x, this.elevationGrid.sampleLocalY(x, z) - 4.0, z);
      }
    }
    for (let r = 0; r < d.rows - 1; r++) {
      for (let c = 0; c < d.cols - 1; c++) {
        const i0 = r * d.cols + c;
        const i1 = i0 + 1;
        const i2 = i0 + d.cols;
        const i3 = i2 + 1;
        indices.push(i0, i2, i1, i1, i2, i3);
      }
    }
    const mesh = new Mesh('gnl_terrain_occluder', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.applyToMesh(mesh);
    mesh.material = this.occluderMat;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  private applyEmissiveLevel(nightBlend: number, intensityMultiplier: number): void {
    const mult = Math.max(0.15, Math.min(1.8, intensityMultiplier));
    // Calibrated default (0.62 * 1.0) so building windows match the tram's warm interior window glow!
    const level = Math.max(0, Math.min(1, (nightBlend - 0.2) / 0.8)) * 0.62 * mult;
    if (Math.abs(level - this.lastEmissiveLevel) < 0.005 || !this.textures) return;
    this.lastEmissiveLevel = level;
    for (const set of Object.values(this.textures.walls)) {
      if (set.nightEmissive) set.nightEmissive.level = level;
    }
  }

  /**
   * Rebuilds Google's orbit camera in Gera local meters:
   * eye = target + range · (−sin h·sin t, cos t, −cos h·sin t), with h converted from true
   * north to UTM grid north (meridian convergence ≈ 2.4° at Gera).
   */
  private applyCamera(cam: GoogleCameraSnapshot, tx: number, tz: number): void {
    if (!this.camera) return;
    const ty = cam.altitude - this.refNhn;
    const eyeArr = computeGoogleOrbitEyeLocal(tx, ty, tz, cam.range, cam.tilt, cam.heading);
    const eye = new Vector3(eyeArr.x, eyeArr.y, eyeArr.z);
    const gridHeadingRad = eyeArr.gridHeadingRad;
    const tiltRad = (Math.max(0, Math.min(89.5, cam.tilt)) * Math.PI) / 180;
    this.camera.fov = (cam.fov * Math.PI) / 180;
    this.camera.position.copyFrom(eye);
    // Keep the up vector stable when looking straight down
    this.camera.upVector =
      tiltRad < 0.01
        ? new Vector3(Math.sin(gridHeadingRad), 0, Math.cos(gridHeadingRad))
        : Vector3.Up();
    this.camera.setTarget(new Vector3(tx, ty, tz));
    this.camera.maxZ = Math.max(6000, cam.range * 8);
  }

  private updateDesiredTiles(cx: number, cz: number, range: number, tilt: number): void {
    // Oblique views reach further toward the horizon; cap to keep GPU cost modest
    const reach = Math.min(3200, Math.max(700, range * (1.4 + Math.sin((tilt * Math.PI) / 180) * 1.2)));
    const tRadius = Math.ceil(reach / TILE_SIZE);
    const ctx = Math.floor(cx / TILE_SIZE);
    const ctz = Math.floor(cz / TILE_SIZE);
    const next = new Set<string>();
    const ranked: Array<{ key: string; d: number }> = [];
    for (let dz = -tRadius; dz <= tRadius; dz++) {
      for (let dx = -tRadius; dx <= tRadius; dx++) {
        const key = `${ctx + dx}_${ctz + dz}`;
        if (!this.manifestByKey.has(key)) continue;
        const d = Math.hypot(
          (ctx + dx + 0.5) * TILE_SIZE - cx,
          (ctz + dz + 0.5) * TILE_SIZE - cz,
        );
        if (d > reach + TILE_SIZE * 0.75) continue;
        next.add(key);
        ranked.push({ key, d });
      }
    }
    this.desiredKeys = next;

    for (const key of Array.from(this.loadedTiles.keys())) {
      if (!next.has(key)) this.unloadTile(key);
    }
    ranked.sort((a, b) => a.d - b.d);
    for (const { key } of ranked) {
      if (this.loadedTiles.has(key) || this.inFlight.has(key) || this.buildQueue.includes(key)) {
        continue;
      }
      if (this.lod2Cache.has(key)) {
        this.buildQueue.push(key);
      } else {
        void this.fetchTile(key);
      }
    }
  }

  private async fetchTile(key: string): Promise<void> {
    const meta = this.manifestByKey.get(key);
    if (!meta?.lod2Url) return;
    this.inFlight.add(key);
    try {
      const res = await fetch(meta.lod2Url);
      const data = res.ok ? ((await res.json()) as Lod2TileData) : null;
      if (this.disposed) return;
      this.lod2Cache.set(key, data);
      if (this.desiredKeys.has(key) && !this.loadedTiles.has(key)) {
        this.buildQueue.push(key);
      }
    } catch {
      this.lod2Cache.set(key, null);
    } finally {
      this.inFlight.delete(key);
    }
  }

  private processBuildQueue(): void {
    let built = 0;
    while (this.buildQueue.length > 0 && built < MAX_TILE_BUILDS_PER_FRAME) {
      const key = this.buildQueue.shift()!;
      if (!this.desiredKeys.has(key) || this.loadedTiles.has(key)) continue;
      const data = this.lod2Cache.get(key);
      this.loadedTiles.set(key, { key, meshes: data ? this.buildTileMeshes(key, data) : [] });
      built++;
    }
  }

  private buildTileMeshes(key: string, lod2: Lod2TileData): Mesh[] {
    const meshes: Mesh[] = [];
    if (!this.scene || !this.occluderMat) return meshes;

    const styled = expandLod2WallsByGeraStyle(lod2, (x, z) => this.elevationGrid.sampleLocalY(x, z));
    for (const style of Object.keys(styled) as GeraFacadeStyle[]) {
      const buf = styled[style];
      if (!buf) continue;
      const mat = this.wallMats[style] ?? this.occluderMat;
      meshes.push(this.meshFromBuffers(`gnl_${key}_w_${style}`, buf, mat));
    }

    const roofBuckets: Lod2FaceBucket[] = [];
    for (const rs of ['terracotta', 'slate', 'flat'] as const) {
      const b = lod2.roofs[rs];
      if (b && b.i.length > 0) roofBuckets.push(b);
    }
    for (let i = 0; i < roofBuckets.length; i++) {
      const buf = expandLod2BucketToBuffers(roofBuckets[i]!, lod2.originX, lod2.originZ, false);
      if (buf) meshes.push(this.meshFromBuffers(`gnl_${key}_r_${i}`, buf, this.occluderMat));
    }
    return meshes;
  }

  private meshFromBuffers(name: string, buf: ExpandedLod2MeshBuffers, mat: StandardMaterial): Mesh {
    const mesh = new Mesh(name, this.scene!);
    const vd = new VertexData();
    vd.positions = buf.positions;
    vd.normals = buf.normals;
    vd.uvs = buf.uvs;
    vd.indices = buf.indices;
    vd.applyToMesh(mesh);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }

  private unloadTile(key: string): void {
    const tile = this.loadedTiles.get(key);
    if (!tile) return;
    for (const m of tile.meshes) m.dispose();
    this.loadedTiles.delete(key);
  }
}
