import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import {
  type TrackGraph,
  collectPhysicalStopPlatforms,
  smoothTrackPolyline,
} from '../track/trackGraph';
import type { ElevationGrid } from '../world/elevationGrid';
import type { LightingController } from './lightingController';

export type LineHighlightFilter = 'all' | '1' | '2' | '3';

export interface TrackNetworkSceneRig {
  readonly setHighlightedLine: (filter: LineHighlightFilter) => void;
  readonly setFirstPersonMode: (enabled: boolean) => void;
  readonly dispose: () => void;
}

class RibbonAccumulator {
  public readonly positions: number[] = [];
  public readonly normals: number[] = [];
  public readonly uvs: number[] = [];
  public readonly indices: number[] = [];

  public addOffsetStrip(
    flatPoints: readonly number[],
    lateralOffsetMeters: number,
    widthMeters: number,
    yOffsetMeters: number,
    elevationGrid: ElevationGrid,
    vRepeatMeters = 2.4,
    flipU = false,
  ): void {
    const count = flatPoints.length / 2;
    if (count < 2) {
      return;
    }
    const halfW = widthMeters * 0.5;
    const maxStep = 24;
    let cumulativeDist = 0;

    for (let i = 0; i < count - 1; i++) {
      const x0 = flatPoints[i * 2]!;
      const z0 = flatPoints[i * 2 + 1]!;
      const x1 = flatPoints[(i + 1) * 2]!;
      const z1 = flatPoints[(i + 1) * 2 + 1]!;

      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) {
        continue;
      }

      const lx = -dz / len;
      const lz = dx / len;
      const ex = (dx / len) * 0.08;
      const ez = (dz / len) * 0.08;

      const startCx = x0 - ex + lx * lateralOffsetMeters;
      const startCz = z0 - ez + lz * lateralOffsetMeters;
      const endCx = x1 + ex + lx * lateralOffsetMeters;
      const endCz = z1 + ez + lz * lateralOffsetMeters;
      const steps = Math.max(1, Math.ceil(len / maxStep));

      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const cx0 = startCx + (endCx - startCx) * t0;
        const cz0 = startCz + (endCz - startCz) * t0;
        const cx1 = startCx + (endCx - startCx) * t1;
        const cz1 = startCz + (endCz - startCz) * t1;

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

        const d0 = (cumulativeDist + len * t0) / vRepeatMeters;
        const d1 = (cumulativeDist + len * t1) / vRepeatMeters;
        const uL = flipU ? 1 : 0;
        const uR = flipU ? 0 : 1;

        const base = this.positions.length / 3;
        this.positions.push(v0x, y0, v0z, v1x, y1, v1z, v2x, y2, v2z, v3x, y3, v3z);
        this.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        this.uvs.push(uL, d0, uR, d0, uR, d1, uL, d1);
        this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }

      cumulativeDist += len;
    }
  }

  public build(name: string, scene: Scene, material: StandardMaterial): Mesh | null {
    if (this.indices.length === 0) {
      return null;
    }
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.uvs = this.uvs;
    data.indices = this.indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

function createRealisticTrackTextures(scene: Scene): {
  bedDiffuse: DynamicTexture;
  bedBump: DynamicTexture;
  railDiffuse: DynamicTexture;
} {
  // 1. German concrete/asphalt tram trackbed slab with sleepers, ballast center & rail boots
  const bedDiffuse = new DynamicTexture('gera_trackbed_diff_tex', { width: 256, height: 256 }, scene, true);
  const bctx = bedDiffuse.getContext() as unknown as CanvasRenderingContext2D;
  bctx.fillStyle = '#4c4e52';
  bctx.fillRect(0, 0, 256, 256);

  // Subtle paved/concrete aggregate speckle & dark central oil/wear streak
  for (let i = 0; i < 1800; i++) {
    const x = ((i * 97 + 13) % 256);
    const y = ((i * 53 + 29) % 256);
    const lum = 62 + ((i * 31) % 34);
    bctx.fillStyle = `rgb(${lum}, ${lum + 1}, ${lum + 3})`;
    bctx.fillRect(x, y, 2, 2);
  }
  const centerGrad = bctx.createLinearGradient(0, 0, 256, 0);
  centerGrad.addColorStop(0.0, 'rgba(32,34,37,0.45)');
  centerGrad.addColorStop(0.12, 'rgba(65,67,70,0.0)');
  centerGrad.addColorStop(0.5, 'rgba(26,25,24,0.34)');
  centerGrad.addColorStop(0.88, 'rgba(65,67,70,0.0)');
  centerGrad.addColorStop(1.0, 'rgba(32,34,37,0.45)');
  bctx.fillStyle = centerGrad;
  bctx.fillRect(0, 0, 256, 256);

  // Transverse concrete sleepers / expansion slab joints every ~0.8 m (3 joints per 2.4 m repeat)
  for (const sy of [36, 122, 208]) {
    bctx.fillStyle = 'rgba(112, 110, 104, 0.32)';
    bctx.fillRect(24, sy - 10, 208, 20);
    bctx.fillStyle = 'rgba(22, 23, 25, 0.42)';
    bctx.fillRect(10, sy - 12, 236, 2);
    bctx.fillRect(10, sy + 10, 236, 2);
  }

  // Dark rubber/bitumen rail-boot trenches under both 1,000 mm rails (x = 256 * (0.5 ± 0.5/2.06))
  for (const rx of [66, 190]) {
    bctx.fillStyle = 'rgba(24, 24, 26, 0.72)';
    bctx.fillRect(rx - 14, 0, 28, 256);
    // Subtle rusted rail-clip baseplates at each sleeper
    bctx.fillStyle = 'rgba(78, 56, 44, 0.65)';
    for (const sy of [36, 122, 208]) {
      bctx.fillRect(rx - 18, sy - 6, 36, 12);
    }
  }
  bedDiffuse.update(true);
  bedDiffuse.wrapU = Texture.WRAP_ADDRESSMODE;
  bedDiffuse.wrapV = Texture.WRAP_ADDRESSMODE;
  bedDiffuse.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);

  // Matching bump map for sleeper/slab joint relief
  const bedBump = new DynamicTexture('gera_trackbed_bump_tex', { width: 128, height: 128 }, scene, true);
  const bumpCtx = bedBump.getContext() as unknown as CanvasRenderingContext2D;
  bumpCtx.fillStyle = 'rgb(128, 128, 255)';
  bumpCtx.fillRect(0, 0, 128, 128);
  for (const sy of [18, 61, 104]) {
    bumpCtx.fillStyle = 'rgb(128, 92, 240)';
    bumpCtx.fillRect(4, sy - 6, 120, 2);
    bumpCtx.fillStyle = 'rgb(128, 168, 240)';
    bumpCtx.fillRect(4, sy + 5, 120, 2);
  }
  bedBump.update(true);
  bedBump.wrapU = Texture.WRAP_ADDRESSMODE;
  bedBump.wrapV = Texture.WRAP_ADDRESSMODE;
  bedBump.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);

  // 2. Grooved German streetcar rail (Rillenschiene): dark rust shoulder -> bright steel running head -> deep flangeway groove -> guard lip
  const railDiffuse = new DynamicTexture('gera_grooved_rail_tex', { width: 64, height: 128 }, scene, true);
  const rctx = railDiffuse.getContext() as unknown as CanvasRenderingContext2D;
  // Outer asphalt/rubber edge & rusted rail flank
  rctx.fillStyle = '#332b26';
  rctx.fillRect(0, 0, 64, 128);
  // Bright brushed-steel running rail head (wheel contact surface)
  const headGrad = rctx.createLinearGradient(10, 0, 38, 0);
  headGrad.addColorStop(0.0, '#6e6a65');
  headGrad.addColorStop(0.25, '#cfd6dd');
  headGrad.addColorStop(0.55, '#e8edf2');
  headGrad.addColorStop(0.85, '#b6bec6');
  headGrad.addColorStop(1.0, '#4f4a45');
  rctx.fillStyle = headGrad;
  rctx.fillRect(10, 0, 28, 128);
  // Subtle longitudinal wheel-polish streaks & rail weld seam
  rctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  rctx.fillRect(21, 0, 5, 128);
  rctx.fillStyle = 'rgba(40, 42, 46, 0.35)';
  rctx.fillRect(10, 62, 28, 2);
  // Deep dark inner flangeway groove (Spurrille)
  rctx.fillStyle = '#121316';
  rctx.fillRect(38, 0, 14, 128);
  // Inner guard lip (Leitkante)
  rctx.fillStyle = '#6c7178';
  rctx.fillRect(52, 0, 8, 128);
  rctx.fillStyle = '#2f2924';
  rctx.fillRect(60, 0, 4, 128);
  railDiffuse.update(true);
  railDiffuse.wrapU = Texture.WRAP_ADDRESSMODE;
  railDiffuse.wrapV = Texture.WRAP_ADDRESSMODE;
  railDiffuse.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);

  return { bedDiffuse, bedBump, railDiffuse };
}

/**
 * Renders the full Gera 1,000 mm metre-gauge track network, stop platforms,
 * and toggleable official GVB Line 1 (#f78a21), Line 2 (#fbba00), and Line 3 (#ef1c29)
 * route overlays in minimal batched WebGL 2 draw calls.
 */
export function createTrackNetworkRenderer(
  scene: Scene,
  lighting: LightingController,
  graph: TrackGraph,
  elevationGrid: ElevationGrid,
): TrackNetworkSceneRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];
  const textures: DynamicTexture[] = [];
  let activeLineFilter: LineHighlightFilter = 'all';
  let firstPersonMode = false;

  const gaugeMeters = graph.dataset.gaugeMillimeters / 1000;
  const halfGauge = gaugeMeters * 0.5;

  const trackbedBatch = new RibbonAccumulator();
  const curbBatch = new RibbonAccumulator();
  const railBatch = new RibbonAccumulator();
  const lineBatches: Record<'1' | '2' | '3', RibbonAccumulator> = {
    '1': new RibbonAccumulator(),
    '2': new RibbonAccumulator(),
    '3': new RibbonAccumulator(),
  };

  // Deduplicate physical blocks so bidirectional single-track segments aren't rendered twice on top of each other
  const drawnBlocks = new Set<string>();
  for (const seg of graph.getAllSegments()) {
    if (drawnBlocks.has(seg.blockId)) continue;
    drawnBlocks.add(seg.blockId);

    const smoothPts = smoothTrackPolyline(seg.points);
    trackbedBatch.addOffsetStrip(smoothPts, 0, 2.06, 0.25, elevationGrid, 2.4, false);
    // Concrete granite edge curbs flanking the tramway right-of-way
    curbBatch.addOffsetStrip(smoothPts, -1.14, 0.22, 0.242, elevationGrid, 4.0, false);
    curbBatch.addOffsetStrip(smoothPts, 1.14, 0.22, 0.242, elevationGrid, 4.0, false);
    // Twin 1,000 mm grooved streetcar rails (Rillenschienen) with inner flangeways facing each other
    railBatch.addOffsetStrip(smoothPts, -halfGauge, 0.16, 0.295, elevationGrid, 3.2, true);
    railBatch.addOffsetStrip(smoothPts, halfGauge, 0.16, 0.295, elevationGrid, 3.2, false);
  }

  // Build route overlay batches per GVB line (offset slightly in Y on shared sections for crisp layering)
  const lineYOffsets: Record<'1' | '2' | '3', number> = {
    '1': 0.272,
    '2': 0.28,
    '3': 0.288,
  };
  for (const route of graph.dataset.prototypeRoutes) {
    const lineKey = route.lineNumber as '1' | '2' | '3';
    const batch = lineBatches[lineKey];
    if (!batch) continue;
    const seen = new Set<string>();
    for (const segId of route.segmentIds) {
      if (seen.has(segId)) continue;
      seen.add(segId);
      const seg = graph.getSegment(segId);
      if (seg) {
        batch.addOffsetStrip(smoothTrackPolyline(seg.points), 0, 0.36, lineYOffsets[lineKey], elevationGrid);
      }
    }
  }

  const trackTex = createRealisticTrackTextures(scene);
  textures.push(trackTex.bedDiffuse, trackTex.bedBump, trackTex.railDiffuse);

  // 1. Realistic weathered concrete/asphalt slab trackbed with sleepers & rail boots
  const bedMat = new StandardMaterial('gera_trackbed_mat', scene);
  bedMat.diffuseTexture = trackTex.bedDiffuse;
  bedMat.bumpTexture = trackTex.bedBump;
  bedMat.bumpTexture.level = 0.55;
  bedMat.diffuseColor = Color3.White();
  bedMat.specularColor = new Color3(0.08, 0.08, 0.09);
  materials.push(bedMat);
  const bedMesh = trackbedBatch.build('gera_trackbed_batch', scene, bedMat);
  if (bedMesh) meshes.push(bedMesh);

  // 1b. Concrete/granite trackbed edge curbs (Bordsteine) framing the tram right-of-way
  const trackCurbMat = new StandardMaterial('gera_trackbed_curb_mat', scene);
  trackCurbMat.diffuseColor = new Color3(0.66, 0.65, 0.62);
  trackCurbMat.specularColor = new Color3(0.06, 0.06, 0.06);
  materials.push(trackCurbMat);
  const trackCurbMesh = curbBatch.build('gera_trackbed_curbs_batch', scene, trackCurbMat);
  if (trackCurbMesh) meshes.push(trackCurbMesh);

  // 2. Dual 1,000 mm grooved steel streetcar rails (Rillenschienen)
  const railMat = new StandardMaterial('gera_steel_rails_mat', scene);
  railMat.diffuseTexture = trackTex.railDiffuse;
  railMat.diffuseColor = Color3.White();
  railMat.specularColor = new Color3(0.62, 0.66, 0.72);
  railMat.specularPower = 72;
  lighting.registerNightEmissive({
    material: railMat,
    dayEmissiveColor: new Color3(0.04, 0.04, 0.05),
    nightEmissiveColor: new Color3(0.18, 0.22, 0.28),
  });
  materials.push(railMat);
  const railMesh = railBatch.build('gera_steel_rails_batch', scene, railMat);
  if (railMesh) meshes.push(railMesh);

  // 3. Official GVB Line 1 / 2 / 3 route highlight meshes
  const lineColors: Record<'1' | '2' | '3', Color3> = {
    '1': Color3.FromHexString('#f78a21'), // GVB Line 1 Orange
    '2': Color3.FromHexString('#fbba00'), // GVB Line 2 Yellow-Gold
    '3': Color3.FromHexString('#ef1c29'), // GVB Line 3 Red
  };

  const lineHighlightMeshes: Partial<Record<'1' | '2' | '3', Mesh>> = {};
  for (const lineKey of ['1', '2', '3'] as const) {
    const color = lineColors[lineKey];
    const mat = new StandardMaterial(`gera_line_${lineKey}_highlight_mat`, scene);
    mat.diffuseColor = color;
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    mat.alpha = 0.1;
    lighting.registerNightEmissive({
      material: mat,
      dayEmissiveColor: color.scale(0.22),
      nightEmissiveColor: color.scale(0.65),
    });
    materials.push(mat);

    const mesh = lineBatches[lineKey].build(`gera_line_${lineKey}_highlight_batch`, scene, mat);
    if (mesh) {
      meshes.push(mesh);
      lineHighlightMeshes[lineKey] = mesh;
    }
  }

  // 4. Full-length German tram stop platforms (36 m regular / 44 m major hubs matching DOP20 satellite imagery!),
  //    tactile curb safety strips, glass/steel waiting shelters, and GVB Haltestellen-Stelen
  const platformMat = new StandardMaterial('gera_stop_platform_mat', scene);
  platformMat.diffuseColor = new Color3(0.74, 0.72, 0.67);
  platformMat.specularColor = new Color3(0.06, 0.06, 0.06);
  materials.push(platformMat);

  const curbStripMat = new StandardMaterial('gera_stop_curb_strip_mat', scene);
  curbStripMat.diffuseColor = new Color3(0.95, 0.93, 0.86);
  curbStripMat.specularColor = new Color3(0.08, 0.08, 0.08);
  lighting.registerNightEmissive({
    material: curbStripMat,
    dayEmissiveColor: new Color3(0.04, 0.04, 0.03),
    nightEmissiveColor: new Color3(0.32, 0.3, 0.24),
  });
  materials.push(curbStripMat);

  const shelterFrameMat = new StandardMaterial('gera_stop_shelter_frame_mat', scene);
  shelterFrameMat.diffuseColor = new Color3(0.2, 0.23, 0.27);
  shelterFrameMat.specularColor = new Color3(0.28, 0.3, 0.34);
  materials.push(shelterFrameMat);

  const shelterGlassMat = new StandardMaterial('gera_stop_shelter_glass_mat', scene);
  shelterGlassMat.diffuseColor = new Color3(0.45, 0.62, 0.74);
  shelterGlassMat.specularColor = new Color3(0.45, 0.55, 0.62);
  shelterGlassMat.alpha = 0.42;
  materials.push(shelterGlassMat);

  const signMat = new StandardMaterial('gera_stop_sign_mat', scene);
  signMat.diffuseColor = new Color3(0.95, 0.72, 0.16);
  lighting.registerNightEmissive({
    material: signMat,
    dayEmissiveColor: new Color3(0.12, 0.08, 0.02),
    nightEmissiveColor: new Color3(0.88, 0.66, 0.22),
  });
  materials.push(signMat);

  const hubKeywords = [
    'heinrichstraße',
    'heinrichstrasse',
    'hauptbahnhof',
    'arcaden',
    'puschkinplatz',
    'lusan',
    'bieblach',
    'zwötzen',
    'zwoetzen',
  ];

  const platformParts: Mesh[] = [];
  const curbParts: Mesh[] = [];
  const shelterFrameParts: Mesh[] = [];
  const shelterGlassParts: Mesh[] = [];
  const signParts: Mesh[] = [];

  for (const physical of collectPhysicalStopPlatforms(graph)) {
    const { stop, pose, fx, fz, rx, rz } = physical;

    const lowerName = stop.name.toLowerCase();
    const isHub = hubKeywords.some((kw) => lowerName.includes(kw));
    const isHeinrichCanopy =
      lowerName.includes('heinrichstraße') || lowerName.includes('heinrichstrasse');
    // Match real GVB Gera platforms visible in Google 3D & DOP20 aerial imagery
    const platformLength = stop.platformLengthMeters ?? (isHub ? 44.0 : 36.0);
    const platformWidth = 2.4;

    const px = pose.x + rx * 2.62;
    const pz = pose.z + rz * 2.62;
    const platSlope = elevationGrid.sampleSlopeAlongHeading(px, pz, pose.headingRad, platformLength * 0.42);
    const plat = CreateBox(
      `stop_plat_${stop.id}`,
      { width: platformWidth, height: 0.44, depth: platformLength },
      scene,
    );
    plat.position.set(px, platSlope.localYMeters + 0.3, pz);
    plat.rotation.set(-platSlope.pitchRad, pose.headingRad, 0);
    platformParts.push(plat);

    // Tactile white-yellow safety boarding curb strip along track side
    const cx = pose.x + rx * 1.56;
    const cz = pose.z + rz * 1.56;
    const curb = CreateBox(
      `stop_curb_${stop.id}`,
      { width: 0.24, height: 0.04, depth: platformLength - 0.6 },
      scene,
    );
    curb.position.set(cx, platSlope.localYMeters + 0.53, cz);
    curb.rotation.set(-platSlope.pitchRad, pose.headingRad, 0);
    curbParts.push(curb);

    // GVB Haltestellen-Stele (stop totem pole) near leading third of platform
    const signOffsetAlong = platformLength * 0.32;
    const sx = pose.x + fx * signOffsetAlong + rx * 3.35;
    const sz = pose.z + fz * signOffsetAlong + rz * 3.35;
    const signY = elevationGrid.sampleLocalY(sx, sz);
    const sign = CreateBox(`stop_sign_${stop.id}`, { width: 0.42, height: 3.0, depth: 0.42 }, scene);
    sign.position.set(sx, signY + 1.82, sz);
    sign.rotation.y = pose.headingRad;
    signParts.push(sign);

    // Modern German glass/steel waiting shelter (skip directly under Heinrichstraße's hero canopies)
    if (!isHeinrichCanopy) {
      const shAlong = -platformLength * 0.08;
      const shx = pose.x + fx * shAlong + rx * 3.15;
      const shz = pose.z + fz * shAlong + rz * 3.15;
      const shY = elevationGrid.sampleLocalY(shx, shz) + 0.52;

      const roof = CreateBox(`stop_sh_roof_${stop.id}`, { width: 1.55, height: 0.1, depth: 5.4 }, scene);
      roof.position.set(shx - rx * 0.25, shY + 2.48, shz - rz * 0.25);
      roof.rotation.y = pose.headingRad;
      shelterFrameParts.push(roof);

      for (const py of [-2.4, 0, 2.4]) {
        const post = CreateBox(`stop_sh_p_${stop.id}_${py}`, { width: 0.1, height: 2.45, depth: 0.1 }, scene);
        post.position.set(shx + fx * py + rx * 0.38, shY + 1.24, shz + fz * py + rz * 0.38);
        post.rotation.y = pose.headingRad;
        shelterFrameParts.push(post);
      }

      const backGlass = CreateBox(`stop_sh_g_${stop.id}`, { width: 0.06, height: 2.1, depth: 4.9 }, scene);
      backGlass.position.set(shx + rx * 0.38, shY + 1.22, shz + rz * 0.38);
      backGlass.rotation.y = pose.headingRad;
      shelterGlassParts.push(backGlass);
    }
  }

  const mergedPlatforms = Mesh.MergeMeshes(platformParts, true, true, undefined, false, false);
  if (mergedPlatforms) {
    mergedPlatforms.name = 'gera_stop_platforms_batch';
    mergedPlatforms.material = platformMat;
    mergedPlatforms.receiveShadows = true;
    mergedPlatforms.freezeWorldMatrix();
    meshes.push(mergedPlatforms);
  }

  const mergedCurbs = Mesh.MergeMeshes(curbParts, true, true, undefined, false, false);
  if (mergedCurbs) {
    mergedCurbs.name = 'gera_stop_curbs_batch';
    mergedCurbs.material = curbStripMat;
    mergedCurbs.freezeWorldMatrix();
    meshes.push(mergedCurbs);
  }

  const mergedShelterFrames = Mesh.MergeMeshes(shelterFrameParts, true, true, undefined, false, false);
  if (mergedShelterFrames) {
    mergedShelterFrames.name = 'gera_stop_shelter_frames_batch';
    mergedShelterFrames.material = shelterFrameMat;
    mergedShelterFrames.freezeWorldMatrix();
    meshes.push(mergedShelterFrames);
  }

  const mergedShelterGlass = Mesh.MergeMeshes(shelterGlassParts, true, true, undefined, false, false);
  if (mergedShelterGlass) {
    mergedShelterGlass.name = 'gera_stop_shelter_glass_batch';
    mergedShelterGlass.material = shelterGlassMat;
    mergedShelterGlass.freezeWorldMatrix();
    meshes.push(mergedShelterGlass);
  }

  const mergedSigns = Mesh.MergeMeshes(signParts, true, true, undefined, false, false);
  if (mergedSigns) {
    mergedSigns.name = 'gera_stop_signs_batch';
    mergedSigns.material = signMat;
    mergedSigns.freezeWorldMatrix();
    meshes.push(mergedSigns);
  }

  // 5. 3D Weiße Elster Tram & Road Bridges (Debschwitz/Heinrichsbrücke & Zwötzen Elsterbrücke)
  //    Replaces flat river crossings with raised concrete decks, stone river piers, bank abutments,
  //    side walkways, steel arched girder parapets, and railings.
  const bridgeConcreteMat = new StandardMaterial('gera_elster_bridge_concrete_mat', scene);
  bridgeConcreteMat.diffuseColor = new Color3(0.62, 0.60, 0.56);
  bridgeConcreteMat.specularColor = new Color3(0.08, 0.08, 0.08);
  materials.push(bridgeConcreteMat);

  const bridgeSteelMat = new StandardMaterial('gera_elster_bridge_steel_mat', scene);
  bridgeSteelMat.diffuseColor = new Color3(0.24, 0.28, 0.32);
  bridgeSteelMat.specularColor = new Color3(0.32, 0.35, 0.38);
  materials.push(bridgeSteelMat);

  const elsterBridges: readonly {
    readonly id: string;
    readonly cx: number;
    readonly cz: number;
    readonly headingRad: number;
    readonly spanMeters: number;
    readonly widthMeters: number;
  }[] = [
    {
      id: 'debschwitz_elster',
      cx: -353.7,
      cz: -998.8,
      headingRad: (-116.5 * Math.PI) / 180,
      spanMeters: 44.0,
      widthMeters: 12.2,
    },
    {
      id: 'zwoetzen_elster',
      cx: 305.1,
      cz: -3387.3,
      headingRad: (25.7 * Math.PI) / 180,
      spanMeters: 52.0,
      widthMeters: 12.8,
    },
  ];

  const bridgeConcreteParts: Mesh[] = [];
  const bridgeSteelParts: Mesh[] = [];
  for (const br of elsterBridges) {
    const slope = elevationGrid.sampleSlopeAlongHeading(br.cx, br.cz, br.headingRad, br.spanMeters * 0.45);
    const deckTopY = slope.localYMeters + 0.21;
    const fx = Math.sin(br.headingRad);
    const fz = Math.cos(br.headingRad);
    const rx = Math.cos(br.headingRad);
    const rz = -Math.sin(br.headingRad);
    const halfW = br.widthMeters * 0.5;
    const halfL = br.spanMeters * 0.5;

    // Thick structural concrete bridge deck sitting flush beneath the 0.25 m tram trackbed
    const deck = CreateBox(
      `br_deck_${br.id}`,
      { width: br.widthMeters, height: 0.72, depth: br.spanMeters },
      scene,
    );
    deck.position.set(br.cx, deckTopY - 0.36, br.cz);
    deck.rotation.set(-slope.pitchRad, br.headingRad, 0);
    bridgeConcreteParts.push(deck);

    // Raised pedestrian sidewalks & stone coping curbs along both edges of the bridge
    for (const side of [-1, 1] as const) {
      const swOffset = side * (halfW - 0.95);
      const sidewalk = CreateBox(
        `br_sw_${br.id}_${side}`,
        { width: 1.9, height: 0.28, depth: br.spanMeters },
        scene,
      );
      sidewalk.position.set(br.cx + rx * swOffset, deckTopY + 0.14, br.cz + rz * swOffset);
      sidewalk.rotation.set(-slope.pitchRad, br.headingRad, 0);
      bridgeConcreteParts.push(sidewalk);

      // Steel parapet railings (top rail, mid rail, and vertical stanchion posts every 2.8 m)
      const railOffset = side * (halfW - 0.12);
      for (const railH of [0.68, 1.18]) {
        const rail = CreateBox(
          `br_rail_${br.id}_${side}_${railH}`,
          { width: 0.11, height: 0.09, depth: br.spanMeters },
          scene,
        );
        rail.position.set(br.cx + rx * railOffset, deckTopY + railH, br.cz + rz * railOffset);
        rail.rotation.set(-slope.pitchRad, br.headingRad, 0);
        bridgeSteelParts.push(rail);
      }
      const postCount = Math.floor(br.spanMeters / 2.8);
      for (let p = 0; p <= postCount; p++) {
        const along = -halfL + (p / postCount) * br.spanMeters;
        const post = CreateBox(
          `br_post_${br.id}_${side}_${p}`,
          { width: 0.12, height: 1.02, depth: 0.12 },
          scene,
        );
        post.position.set(
          br.cx + rx * railOffset + fx * along,
          deckTopY + 0.72,
          br.cz + rz * railOffset + fz * along,
        );
        post.rotation.y = br.headingRad;
        bridgeSteelParts.push(post);
      }

      // Shallow steel arch truss rib framing both outer sides of the bridge
      const archSegs = 6;
      for (let a = 0; a < archSegs; a++) {
        const t0 = -1 + (a / archSegs) * 2;
        const t1 = -1 + ((a + 1) / archSegs) * 2;
        const tm = (t0 + t1) * 0.5;
        const along0 = t0 * (halfL - 1.5);
        const along1 = t1 * (halfL - 1.5);
        const y0 = deckTopY + 0.25 + (1 - t0 * t0) * 2.4;
        const y1 = deckTopY + 0.25 + (1 - t1 * t1) * 2.4;
        const segLen = Math.hypot(along1 - along0, y1 - y0);
        const pitch = Math.atan2(y1 - y0, along1 - along0);
        const rib = CreateBox(
          `br_arch_${br.id}_${side}_${a}`,
          { width: 0.26, height: 0.30, depth: segLen + 0.12 },
          scene,
        );
        rib.position.set(
          br.cx + rx * railOffset + fx * (tm * (halfL - 1.5)),
          (y0 + y1) * 0.5,
          br.cz + rz * railOffset + fz * (tm * (halfL - 1.5)),
        );
        rib.rotation.set(-pitch, br.headingRad, 0);
        bridgeSteelParts.push(rib);
      }
    }

    // Twin stone river piers descending into the Weiße Elster + bank abutments at both ends
    for (const along of [-halfL * 0.36, halfL * 0.36]) {
      const pier = CreateBox(
        `br_pier_${br.id}_${along}`,
        { width: br.widthMeters + 0.8, height: 4.2, depth: 2.2 },
        scene,
      );
      pier.position.set(br.cx + fx * along, deckTopY - 2.6, br.cz + fz * along);
      pier.rotation.y = br.headingRad;
      bridgeConcreteParts.push(pier);
    }
    for (const endSign of [-1, 1] as const) {
      const abut = CreateBox(
        `br_abut_${br.id}_${endSign}`,
        { width: br.widthMeters + 1.4, height: 3.4, depth: 3.2 },
        scene,
      );
      abut.position.set(
        br.cx + fx * (endSign * (halfL - 0.8)),
        deckTopY - 1.8,
        br.cz + fz * (endSign * (halfL - 0.8)),
      );
      abut.rotation.y = br.headingRad;
      bridgeConcreteParts.push(abut);
    }
  }

  const mergedBridgeConcrete = Mesh.MergeMeshes(bridgeConcreteParts, true, true, undefined, false, false);
  if (mergedBridgeConcrete) {
    mergedBridgeConcrete.name = 'gera_elster_bridges_concrete';
    mergedBridgeConcrete.material = bridgeConcreteMat;
    mergedBridgeConcrete.receiveShadows = true;
    mergedBridgeConcrete.freezeWorldMatrix();
    meshes.push(mergedBridgeConcrete);
  }
  const mergedBridgeSteel = Mesh.MergeMeshes(bridgeSteelParts, true, true, undefined, false, false);
  if (mergedBridgeSteel) {
    mergedBridgeSteel.name = 'gera_elster_bridges_steel';
    mergedBridgeSteel.material = bridgeSteelMat;
    mergedBridgeSteel.freezeWorldMatrix();
    meshes.push(mergedBridgeSteel);
  }

  const syncLineHighlightVisibility = (): void => {
    for (const lineKey of ['1', '2', '3'] as const) {
      const m = lineHighlightMeshes[lineKey];
      if (m) {
        m.isVisible = !firstPersonMode && (activeLineFilter === 'all' || activeLineFilter === lineKey);
      }
    }
  };

  return {
    setHighlightedLine: (filter: LineHighlightFilter) => {
      activeLineFilter = filter;
      syncLineHighlightVisibility();
    },
    setFirstPersonMode: (enabled: boolean) => {
      firstPersonMode = enabled;
      syncLineHighlightVisibility();
    },
    dispose: () => {
      for (const mesh of meshes) {
        mesh.dispose();
      }
      for (const mat of materials) {
        mat.dispose();
      }
      for (const tex of textures) {
        tex.dispose();
      }
    },
  };
}
