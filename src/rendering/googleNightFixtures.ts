import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { TrackGraph } from '../track/trackGraph';
import type { FleetTramUnit } from '../transit/fleetManager';
import { type GeraTramModelId, getTramModelDefinition } from '../vehicles/tramCatalog';
import type { ElevationGrid } from '../world/elevationGrid';
import { localHeadingToGeographicDeg } from './googleMaps3dOverlay';
import { computeStreetLampPlacements } from './streetLampRenderer';

export interface SmoothModulePose {
  readonly x: number;
  readonly z: number;
  /** True-north compass heading in degrees, as shown by the Google `Model3DElement`. */
  readonly headingGeoDeg: number;
}

export type ModulePoseProvider = (tramId: string, moduleIndex: number) => SmoothModulePose | null;

interface TramModuleRig {
  readonly node: TransformNode;
  /** 'lead' = module 0 (+Z end is the front when driving forward), 'trail' = last module. */
  readonly endKind: 'lead' | 'trail' | null;
  readonly headMeshes: Mesh[];
  readonly tailMeshes: Mesh[];
}

interface TramNightRig {
  readonly modelId: GeraTramModelId;
  readonly root: TransformNode;
  readonly modules: TramModuleRig[];
  lastDirection: string;
}

/** Ground-level offset (0 m) because Google 3D clamps tram models directly to the ground. */
const TRAM_GROUND_Y_OFFSET_METERS = 0;

interface ModuleLightMetrics {
  readonly halfWidth: number;
  readonly winCenterZ: number;
  readonly winLength: number;
  readonly winCenterY: number;
  readonly winHeight: number;
  readonly frontZ?: number;
  readonly hlX?: number;
  readonly hlY?: number;
  readonly tlX?: number;
  readonly tlY?: number;
}

/** Exact per-module bounds extracted directly from `public/assets/trams/*_zup.glb` materials. */
const MODULE_LIGHT_METRICS: Record<string, ModuleLightMetrics> = {
  tina_end: {
    halfWidth: 1.32,
    winCenterZ: 0.62,
    winLength: 7.45,
    winCenterY: 2.02,
    winHeight: 1.48,
    frontZ: 4.64,
    hlX: 0.78,
    hlY: 0.86,
    tlX: 0.88,
    tlY: 1.08,
  },
  tina_mid: {
    halfWidth: 1.32,
    winCenterZ: 0,
    winLength: 6.75,
    winCenterY: 2.0,
    winHeight: 1.45,
  },
  tina_panto: {
    halfWidth: 1.32,
    winCenterZ: 0,
    winLength: 6.75,
    winCenterY: 2.0,
    winHeight: 1.45,
  },
  ngt8g_end: {
    halfWidth: 1.32,
    winCenterZ: 0.57,
    winLength: 7.6,
    winCenterY: 2.02,
    winHeight: 1.48,
    frontZ: 4.82,
    hlX: 0.72,
    hlY: 0.86,
    tlX: 0.84,
    tlY: 1.08,
  },
  ngt8g_center: {
    halfWidth: 1.32,
    winCenterZ: 0,
    winLength: 6.65,
    winCenterY: 1.96,
    winHeight: 1.4,
  },
  tatra_end: {
    halfWidth: 1.22,
    winCenterZ: 0.44,
    winLength: 7.45,
    winCenterY: 2.01,
    winHeight: 1.46,
    frontZ: 4.34,
    hlX: 0.64,
    hlY: 0.96,
    tlX: 0.8,
    tlY: 1.16,
  },
  tatra_rear: {
    halfWidth: 1.22,
    winCenterZ: 0.44,
    winLength: 7.45,
    winCenterY: 2.01,
    winHeight: 1.46,
    frontZ: 4.34,
    hlX: 0.64,
    hlY: 0.96,
    tlX: 0.8,
    tlY: 1.16,
  },
  tatra_lowmid: {
    halfWidth: 1.22,
    winCenterZ: 0,
    winLength: 5.8,
    winCenterY: 1.97,
    winHeight: 1.36,
  },
};

function flatEmissiveMat(name: string, scene: Scene, color: Color3): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = color;
  return m;
}

function additiveTextureMat(
  name: string,
  scene: Scene,
  tex: DynamicTexture,
  tint: Color3,
): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseTexture = tex;
  m.emissiveTexture = tex;
  m.emissiveColor = tint;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.disableLighting = true;
  m.useAlphaFromDiffuseTexture = true;
  m.alphaMode = Constants.ALPHA_ADD;
  m.alpha = 0;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  return m;
}

function makeRadialGlowTexture(name: string, scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 128, height: 128 }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 226, 150, 0.9)');
  grad.addColorStop(0.4, 'rgba(255, 184, 82, 0.36)');
  grad.addColorStop(1, 'rgba(255, 170, 70, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  tex.update(false);
  return tex;
}

/** Vertical alpha ramp: soft glow at the luminaire (canvas top = v 1), fading cleanly out to 0 before the ground. */
function makeConeGradientTexture(name: string, scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 8, height: 128 }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 8, 128);
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255, 232, 170, 0.52)');
  grad.addColorStop(0.22, 'rgba(255, 216, 146, 0.26)');
  grad.addColorStop(0.55, 'rgba(255, 204, 126, 0.08)');
  grad.addColorStop(0.85, 'rgba(255, 198, 118, 0.015)');
  grad.addColorStop(1, 'rgba(255, 196, 112, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 8, 128);
  tex.update(false);
  return tex;
}

function makeHeadlightBeamTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('gnf_headlight_beam_tex', { width: 128, height: 256 }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 128, 256);
  // Narrow at the lamps (bottom = near, v 0), widening ahead (top = far, v 1)
  for (const cx of [46, 82]) {
    for (let layer = 0; layer < 6; layer++) {
      const spread = 0.45 + (layer / 5) * 0.65;
      const nearW = 2.8 * spread;
      const farW = 40 * spread;
      const grad = ctx.createLinearGradient(0, 256, 0, 4);
      const peak = layer < 3 ? 0.26 : 0.12;
      grad.addColorStop(0, `rgba(255, 250, 228, ${peak})`);
      grad.addColorStop(0.5, `rgba(255, 238, 190, ${peak * 0.5})`);
      grad.addColorStop(1, 'rgba(255, 224, 155, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx - nearW, 256);
      ctx.lineTo(cx + nearW, 256);
      ctx.lineTo(cx + farW, 4);
      ctx.lineTo(cx - farW, 4);
      ctx.closePath();
      ctx.fill();
    }
  }
  tex.update(false);
  return tex;
}

function makeTailGlowTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('gnf_tail_glow_tex', { width: 128, height: 128 }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 128, 128);
  for (const cx of [44, 84]) {
    for (let layer = 0; layer < 4; layer++) {
      const spread = 0.45 + (layer / 3) * 0.65;
      const nearW = 3.2 * spread;
      const farW = 30 * spread;
      const grad = ctx.createLinearGradient(0, 128, 0, 4);
      const peak = layer < 2 ? 0.36 : 0.16;
      grad.addColorStop(0, `rgba(255, 46, 32, ${peak})`);
      grad.addColorStop(1, 'rgba(255, 20, 14, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx - nearW, 128);
      ctx.lineTo(cx + nearW, 128);
      ctx.lineTo(cx + farW, 4);
      ctx.lineTo(cx - farW, 4);
      ctx.closePath();
      ctx.fill();
    }
  }
  tex.update(false);
  return tex;
}

function makeWindowStripTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('gnf_tram_window_strip_tex', { width: 256, height: 32 }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = '#050403';
  ctx.fillRect(0, 0, 256, 32);
  const panes = 6;
  const paneW = 256 / panes;
  for (let i = 0; i < panes; i++) {
    const g = ctx.createLinearGradient(0, 3, 0, 29);
    g.addColorStop(0, '#fff2cf');
    g.addColorStop(1, '#ffc772');
    ctx.fillStyle = g;
    ctx.fillRect(i * paneW + 4, 3, paneW - 8, 26);
  }
  tex.update(false);
  return tex;
}

/** Open cone (no caps): apex ring at y = 0, wide ring at y = -height. v = 1 at the lamp. */
function createConeMesh(
  name: string,
  scene: Scene,
  height: number,
  topRadius: number,
  bottomRadius: number,
  segments: number,
): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    positions.push(c * topRadius, 0, s * topRadius);
    uvs.push(i / segments, 1);
    positions.push(c * bottomRadius, -height, s * bottomRadius);
    uvs.push(i / segments, 0);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  mesh.isPickable = false;
  return mesh;
}

/**
 * Night fixtures drawn additively on top of Google Maps 3D (via the screen-blended Babylon canvas,
 * i.e. NOT darkened by the twilight filter on `<gmp-map-3d>`):
 * - working street lamps along the tram network (faintly lit poles, glowing luminaires, narrow-at-
 *   the-lamp / wide-at-the-ground semi-transparent light cones and soft ground pools), and
 * - tram illumination (glowing passenger windows, headlights with widening beams, red tail lights),
 *   tracking the smoothed Google tram models 1:1.
 */
export class GoogleNightFixtures {
  private readonly scene: Scene;
  private readonly elevationGrid: ElevationGrid;

  private readonly lampMeshes: Mesh[] = [];
  private lampPoleMat: StandardMaterial | null = null;
  private lampHeadMat: StandardMaterial | null = null;
  private lampConeInnerMat: StandardMaterial | null = null;
  private lampConeOuterMat: StandardMaterial | null = null;
  private lampPoolMat: StandardMaterial | null = null;
  public readonly lampCount: number;

  private readonly windowTex: DynamicTexture;
  private readonly windowMat: StandardMaterial;
  private readonly frontLensMat: StandardMaterial;
  private readonly rearLensMat: StandardMaterial;
  private readonly beamMat: StandardMaterial;
  private readonly tailMat: StandardMaterial;
  private readonly sharedTextures: DynamicTexture[] = [];
  private readonly tramRigs = new Map<string, TramNightRig>();
  private level = 0;

  public constructor(scene: Scene, trackGraph: TrackGraph, elevationGrid: ElevationGrid) {
    this.scene = scene;
    this.elevationGrid = elevationGrid;

    // ---- Street lamps -------------------------------------------------------------------
    const placements = computeStreetLampPlacements(trackGraph, elevationGrid);
    this.lampCount = placements.length;
    if (placements.length > 0) this.buildLamps(placements);

    // ---- Tram illumination materials ----------------------------------------------------
    this.windowTex = makeWindowStripTexture(scene);
    this.sharedTextures.push(this.windowTex);
    this.windowMat = new StandardMaterial('gnf_tram_window_mat', scene);
    this.windowMat.disableLighting = true;
    this.windowMat.diffuseColor = Color3.Black();
    this.windowMat.specularColor = Color3.Black();
    this.windowMat.emissiveColor = Color3.Black();
    this.windowMat.emissiveTexture = this.windowTex;
    this.windowMat.backFaceCulling = false;

    this.frontLensMat = flatEmissiveMat('gnf_front_lens', scene, Color3.Black());
    this.rearLensMat = flatEmissiveMat('gnf_rear_lens', scene, Color3.Black());

    const beamTex = makeHeadlightBeamTexture(scene);
    const tailTex = makeTailGlowTexture(scene);
    this.sharedTextures.push(beamTex, tailTex);
    this.beamMat = additiveTextureMat('gnf_beam_mat', scene, beamTex, new Color3(1.0, 0.97, 0.86));
    this.tailMat = additiveTextureMat('gnf_tail_mat', scene, tailTex, new Color3(1.0, 0.2, 0.14));
  }

  private buildLamps(placements: ReturnType<typeof computeStreetLampPlacements>): void {
    const scene = this.scene;
    const POLE_H = 6.2;
    const ARM_LEN = 1.55;
    const CONE_H = POLE_H - 0.3;
    const count = placements.length;

    const poleMat = flatEmissiveMat('gnf_lamp_pole', scene, Color3.Black());
    const headMat = flatEmissiveMat('gnf_lamp_head', scene, Color3.Black());
    this.lampPoleMat = poleMat;
    this.lampHeadMat = headMat;

    const coneTex = makeConeGradientTexture('gnf_lamp_cone_tex', scene);
    const poolTex = makeRadialGlowTexture('gnf_lamp_pool_tex', scene);
    this.sharedTextures.push(coneTex, poolTex);
    const warm = new Color3(1.0, 0.86, 0.55);
    this.lampConeInnerMat = additiveTextureMat('gnf_lamp_cone_inner', scene, coneTex, warm);
    this.lampConeOuterMat = additiveTextureMat('gnf_lamp_cone_outer', scene, coneTex, warm);
    this.lampPoolMat = additiveTextureMat('gnf_lamp_pool', scene, poolTex, warm);

    const poleMesh = CreateCylinder(
      'gnf_lamp_poles',
      { height: POLE_H, diameterTop: 0.12, diameterBottom: 0.22, tessellation: 6 },
      scene,
    );
    poleMesh.material = poleMat;
    const armMesh = CreateBox('gnf_lamp_arms', { width: 0.1, height: 0.1, depth: ARM_LEN }, scene);
    armMesh.material = poleMat;
    const headMesh = CreateBox('gnf_lamp_heads', { width: 0.34, height: 0.18, depth: 0.62 }, scene);
    headMesh.material = headMat;
    // Narrow at the luminaire, widening softly toward the ground (two nested cones = smooth feathered edge)
    const coneInner = createConeMesh('gnf_lamp_cone_inner', scene, CONE_H, 0.14, 3.9, 24);
    coneInner.material = this.lampConeInnerMat;
    const coneOuter = createConeMesh('gnf_lamp_cone_outer', scene, CONE_H, 0.24, 6.6, 24);
    coneOuter.material = this.lampConeOuterMat;
    const poolMesh = CreateGround('gnf_lamp_pools', { width: 16.5, height: 16.5, subdivisions: 1 }, scene);
    poolMesh.material = this.lampPoolMat;

    const meshes = [poleMesh, armMesh, headMesh, coneInner, coneOuter, poolMesh];
    const bufs = meshes.map(() => new Float32Array(count * 16));
    const unit = new Vector3(1, 1, 1);

    for (let i = 0; i < count; i++) {
      const p = placements[i]!;
      const rot = Quaternion.RotationYawPitchRoll(p.yawRad, 0, 0);
      const lampX = p.poleX + p.armDirX * ARM_LEN;
      const lampZ = p.poleZ + p.armDirZ * ARM_LEN;
      const groundY = this.elevationGrid.sampleLocalY(lampX, lampZ);

      Matrix.Compose(unit, rot, new Vector3(p.poleX, p.poleY + POLE_H * 0.5, p.poleZ)).copyToArray(
        bufs[0]!,
        i * 16,
      );
      Matrix.Compose(
        unit,
        rot,
        new Vector3(p.poleX + p.armDirX * ARM_LEN * 0.5, p.poleY + POLE_H - 0.12, p.poleZ + p.armDirZ * ARM_LEN * 0.5),
      ).copyToArray(bufs[1]!, i * 16);
      Matrix.Compose(unit, rot, new Vector3(lampX, p.poleY + POLE_H - 0.2, lampZ)).copyToArray(
        bufs[2]!,
        i * 16,
      );
      const coneM = Matrix.Compose(
        unit,
        Quaternion.Identity(),
        new Vector3(lampX, p.poleY + POLE_H - 0.3, lampZ),
      );
      coneM.copyToArray(bufs[3]!, i * 16);
      coneM.copyToArray(bufs[4]!, i * 16);
      Matrix.Compose(unit, Quaternion.Identity(), new Vector3(lampX, groundY + 0.3, lampZ)).copyToArray(
        bufs[5]!,
        i * 16,
      );
    }

    meshes.forEach((m, idx) => {
      m.thinInstanceSetBuffer('matrix', bufs[idx]!, 16, true);
      m.alwaysSelectAsActiveMesh = true;
      m.isPickable = false;
      this.lampMeshes.push(m);
    });
  }

  /** `level` 0..1 (fully night = 1): drives lamp, cone and tram light intensity. */
  public setLevel(level: number): void {
    const l = Math.max(0, Math.min(1, level));
    if (Math.abs(l - this.level) < 0.004) return;
    this.level = l;

    this.lampPoleMat?.emissiveColor.set(0.17 * l, 0.155 * l, 0.125 * l);
    this.lampHeadMat?.emissiveColor.set(1.0 * l, 0.88 * l, 0.58 * l);
    if (this.lampConeInnerMat) this.lampConeInnerMat.alpha = 0.24 * l;
    if (this.lampConeOuterMat) this.lampConeOuterMat.alpha = 0.11 * l;
    if (this.lampPoolMat) this.lampPoolMat.alpha = 0.34 * l;

    this.windowTex.level = 1.05 * l;
    this.frontLensMat.emissiveColor.set(1.0 * l, 0.96 * l, 0.8 * l);
    this.rearLensMat.emissiveColor.set(1.0 * l, 0.12 * l, 0.08 * l);
    this.beamMat.alpha = 0.34 * l;
    this.tailMat.alpha = 0.5 * l;
  }

  /**
   * Places/updates a night-light rig for every in-service tram near the camera, following the
   * smoothed pose of each Google tram module (falls back to the simulation pose).
   */
  public syncTrams(
    units: readonly FleetTramUnit[],
    poseOf: ModulePoseProvider,
    camX: number,
    camZ: number,
    reachMeters: number,
  ): void {
    for (const unit of units) {
      let rig = this.tramRigs.get(unit.id);
      const near =
        unit.inService &&
        Math.hypot(unit.lastPose.x - camX, unit.lastPose.z - camZ) <= reachMeters;
      if (!near) {
        rig?.root.setEnabled(false);
        continue;
      }
      if (!rig || rig.modelId !== unit.modelId) {
        if (rig) rig.root.dispose(false, false);
        rig = this.createTramRig(unit);
        this.tramRigs.set(unit.id, rig);
      }
      rig.root.setEnabled(true);

      const dir = unit.tram.direction;
      if (rig.lastDirection !== dir) {
        rig.lastDirection = dir;
        const fwd = dir === 'forward';
        for (const mod of rig.modules) {
          const isHead = mod.endKind === 'lead' ? fwd : !fwd;
          for (const m of mod.headMeshes) m.isVisible = isHead;
          for (const m of mod.tailMeshes) m.isVisible = !isHead;
        }
      }

      const poses = unit.articulatedPose.modulePoses;
      rig.modules.forEach((mod, idx) => {
        const section = poses[idx];
        const sim = section ?? unit.lastPose;
        const smooth = poseOf(unit.id, idx);
        const x = smooth?.x ?? sim.x;
        const z = smooth?.z ?? sim.z;
        const yaw = smooth
          ? ((smooth.headingGeoDeg - localHeadingToGeographicDeg(x, z, 0)) * Math.PI) / 180
          : sim.headingRad;
        const localY = section?.localY ?? unit.currentLocalY;
        const pitch = section?.pitchRad ?? unit.currentPitchRad;
        mod.node.position.set(x, localY + TRAM_GROUND_Y_OFFSET_METERS, z);
        mod.node.rotation.set(-pitch, yaw, 0);
      });
    }
  }

  private createTramRig(unit: FleetTramUnit): TramNightRig {
    const scene = this.scene;
    const def = getTramModelDefinition(unit.modelId);
    const root = new TransformNode(`gnf_tram_${unit.id}`, scene);
    const modules: TramModuleRig[] = [];

    def.modules.forEach((spec, idx) => {
      const node = new TransformNode(`gnf_tram_${unit.id}_m${idx}`, scene);
      node.parent = root;
      const endKind: 'lead' | 'trail' | null =
        idx === 0 ? 'lead' : idx === def.modules.length - 1 ? 'trail' : null;
      const headMeshes: Mesh[] = [];
      const tailMeshes: Mesh[] = [];

      const metrics = MODULE_LIGHT_METRICS[spec.assetKey];
      if (spec.isCarBody && metrics) {
        for (const side of [-1, 1]) {
          const strip = CreatePlane(
            `gnf_tram_${unit.id}_m${idx}_win${side}`,
            { width: metrics.winLength, height: metrics.winHeight },
            scene,
          );
          strip.position.set(side * metrics.halfWidth, metrics.winCenterY, metrics.winCenterZ);
          strip.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
          strip.material = this.windowMat;
          strip.isPickable = false;
          strip.parent = node;
        }
      }

      if (endKind && metrics?.frontZ !== undefined) {
        const frontZ = metrics.frontZ;
        const hlX = metrics.hlX ?? 0.74;
        const hlY = metrics.hlY ?? 0.88;
        const tlX = metrics.tlX ?? 0.84;
        const tlY = metrics.tlY ?? 1.08;
        // Local +Z of an end module always points outward (trailing cab is flipped via its heading).
        const beam = CreateGround(`gnf_tram_${unit.id}_m${idx}_beam`, { width: 4.6, height: 17.5, subdivisions: 1 }, scene);
        beam.position.set(0, 0.22, frontZ + 8.7);
        beam.material = this.beamMat;
        beam.isPickable = false;
        beam.parent = node;
        headMeshes.push(beam);

        const tail = CreateGround(`gnf_tram_${unit.id}_m${idx}_tail`, { width: 4.4, height: 7.4, subdivisions: 1 }, scene);
        tail.position.set(0, 0.22, frontZ + 3.6);
        tail.material = this.tailMat;
        tail.isPickable = false;
        tail.parent = node;
        tailMeshes.push(tail);

        for (const sx of [-1, 1]) {
          const hl = CreateBox(`gnf_tram_${unit.id}_m${idx}_hl${sx}`, { width: 0.34, height: 0.2, depth: 0.14 }, scene);
          hl.position.set(sx * hlX, hlY, frontZ + 0.04);
          hl.material = this.frontLensMat;
          hl.isPickable = false;
          hl.parent = node;
          headMeshes.push(hl);

          const tl = CreateBox(`gnf_tram_${unit.id}_m${idx}_tl${sx}`, { width: 0.3, height: 0.16, depth: 0.14 }, scene);
          tl.position.set(sx * tlX, tlY, frontZ + 0.03);
          tl.material = this.rearLensMat;
          tl.isPickable = false;
          tl.parent = node;
          tailMeshes.push(tl);
        }
      }

      modules.push({ node, endKind, headMeshes, tailMeshes });
    });

    return { modelId: unit.modelId, root, modules, lastDirection: '' };
  }

  public dispose(): void {
    for (const rig of this.tramRigs.values()) rig.root.dispose(false, false);
    this.tramRigs.clear();
    for (const m of this.lampMeshes) m.dispose();
    this.lampMeshes.length = 0;
    for (const mat of [
      this.lampPoleMat,
      this.lampHeadMat,
      this.lampConeInnerMat,
      this.lampConeOuterMat,
      this.lampPoolMat,
      this.windowMat,
      this.frontLensMat,
      this.rearLensMat,
      this.beamMat,
      this.tailMat,
    ]) {
      mat?.dispose();
    }
    for (const t of this.sharedTextures) t.dispose();
  }
}
