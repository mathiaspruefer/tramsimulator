import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type {
  AreaCategory,
  BuildingCategory,
  BuildingRoofStyle,
  CityDistrictDataset,
  RoadCategory,
} from '../geoImport/cityDataSchema';
import {
  ensureCounterClockwiseXZ,
  triangulatePolygonXZ,
  type Point2D,
} from '../world/polygonTriangulator';
import type { LightingController } from './lightingController';

export interface GeraCitySceneRig {
  readonly dispose: () => void;
}

class MeshBatchBuilder {
  public readonly positions: number[] = [];
  public readonly normals: number[] = [];
  public readonly uvs: number[] = [];
  public readonly indices: number[] = [];

  public addUpwardPolygon(flatRing: readonly number[], yMeters: number, uvScale = 0.05): void {
    const rawPts: Point2D[] = [];
    for (let i = 0; i < flatRing.length; i += 2) {
      rawPts.push({ x: flatRing[i]!, z: flatRing[i + 1]! });
    }
    const ccw = ensureCounterClockwiseXZ(rawPts);
    if (ccw.length < 3) {
      return;
    }

    const tris = triangulatePolygonXZ(ccw);
    if (tris.length < 3) {
      return;
    }

    const baseVertex = this.positions.length / 3;
    for (const pt of ccw) {
      this.positions.push(pt.x, yMeters, pt.z);
      this.normals.push(0, 1, 0);
      this.uvs.push(pt.x * uvScale, pt.z * uvScale);
    }

    // Babylon.js front-face (+Y upward) winding matches CCW in XZ: (a, b, c)
    for (let i = 0; i < tris.length; i += 3) {
      this.indices.push(
        baseVertex + tris[i]!,
        baseVertex + tris[i + 1]!,
        baseVertex + tris[i + 2]!,
      );
    }
  }

  public addExtrudedWalls(flatRing: readonly number[], baseY: number, heightMeters: number): void {
    const rawPts: Point2D[] = [];
    for (let i = 0; i < flatRing.length; i += 2) {
      rawPts.push({ x: flatRing[i]!, z: flatRing[i + 1]! });
    }
    const ccw = ensureCounterClockwiseXZ(rawPts);
    if (ccw.length < 3) {
      return;
    }

    const topY = baseY + heightMeters;
    const vRepeat = Math.max(1, heightMeters / 3.4);

    for (let i = 0; i < ccw.length; i++) {
      const a = ccw[i]!;
      const b = ccw[(i + 1) % ccw.length]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.05) {
        continue;
      }

      // Outward normal for CCW ring edge (a -> b) in XZ is (dz, 0, -dx) / len
      const nx = dz / segLen;
      const nz = -dx / segLen;
      const uRepeat = Math.max(0.5, segLen / 4.2);

      const baseIdx = this.positions.length / 3;
      this.positions.push(
        a.x, baseY, a.z,
        b.x, baseY, b.z,
        b.x, topY, b.z,
        a.x, topY, a.z,
      );
      this.normals.push(
        nx, 0, nz,
        nx, 0, nz,
        nx, 0, nz,
        nx, 0, nz,
      );
      this.uvs.push(
        0, 0,
        uRepeat, 0,
        uRepeat, vRepeat,
        0, vRepeat,
      );

      // Outward front-face winding in Babylon.js: (b0, b1, t1) and (b0, t1, t0)
      this.indices.push(
        baseIdx, baseIdx + 1, baseIdx + 2,
        baseIdx, baseIdx + 2, baseIdx + 3,
      );
    }
  }

  public addRoadRibbon(flatPoints: readonly number[], widthMeters: number, yMeters: number): void {
    const halfW = widthMeters * 0.5;
    const count = flatPoints.length / 2;
    if (count < 2) {
      return;
    }

    for (let i = 0; i < count - 1; i++) {
      const x0 = flatPoints[i * 2]!;
      const z0 = flatPoints[i * 2 + 1]!;
      const x1 = flatPoints[(i + 1) * 2]!;
      const z1 = flatPoints[(i + 1) * 2 + 1]!;

      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) {
        continue;
      }

      // Extend slightly at segment ends to seal sharp road bends visually
      const ex = (dx / len) * Math.min(halfW * 0.45, 1.5);
      const ez = (dz / len) * Math.min(halfW * 0.45, 1.5);
      const px = (-dz / len) * halfW;
      const pz = (dx / len) * halfW;

      const ax = x0 - ex;
      const az = z0 - ez;
      const bx = x1 + ex;
      const bz = z1 + ez;

      const baseIdx = this.positions.length / 3;
      this.positions.push(
        ax + px, yMeters, az + pz,
        ax - px, yMeters, az - pz,
        bx - px, yMeters, bz - pz,
        bx + px, yMeters, bz + pz,
      );
      this.normals.push(
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
      );
      this.uvs.push(
        0, 0,
        1, 0,
        1, len / widthMeters,
        0, len / widthMeters,
      );

      // Upward (+Y) front-face winding in Babylon.js (CCW in XZ): (0, 1, 2) and (0, 2, 3)
      this.indices.push(
        baseIdx, baseIdx + 1, baseIdx + 2,
        baseIdx, baseIdx + 2, baseIdx + 3,
      );
    }
  }

  public buildMesh(name: string, scene: Scene, material: StandardMaterial): Mesh | null {
    if (this.indices.length === 0) {
      return null;
    }
    const mesh = new Mesh(name, scene);
    const vertexData = new VertexData();
    vertexData.positions = this.positions;
    vertexData.normals = this.normals;
    vertexData.uvs = this.uvs;
    vertexData.indices = this.indices;
    vertexData.applyToMesh(mesh);
    mesh.material = material;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

/**
 * Generates stylized classic-RTS European facade diffuse and night-emissive window textures.
 */
function createFacadeTextures(scene: Scene): {
  readonly diffuse: DynamicTexture;
  readonly nightWindows: DynamicTexture;
} {
  const size = 256;
  const diffuse = new DynamicTexture('gera_facade_diffuse_tex', size, scene, true);
  const nightWindows = new DynamicTexture('gera_facade_night_tex', size, scene, true);

  const dCtx = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const nCtx = nightWindows.getContext() as unknown as CanvasRenderingContext2D;

  // Warm subtly textured plaster base (tinted per material bucket via diffuseColor)
  dCtx.fillStyle = '#e8e2d5';
  dCtx.fillRect(0, 0, size, size);

  // Subtle horizontal story stringcourses
  dCtx.fillStyle = 'rgba(72, 62, 50, 0.16)';
  for (let row = 0; row < 4; row++) {
    dCtx.fillRect(0, row * 64, size, 4);
  }

  // Night mask defaults to completely unlit
  nCtx.fillStyle = '#000000';
  nCtx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 4;
  const cellW = size / cols;
  const cellH = size / rows;

  // Deterministic pseudo-random pattern for warm occupied night windows
  const litMask = [
    1, 0, 1, 0,
    0, 1, 1, 0,
    1, 1, 0, 1,
    0, 0, 1, 1,
  ];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + 14;
      const wy = r * cellH + 14;
      const ww = cellW - 28;
      const wh = cellH - 24;

      // Subtle window frame / sill
      dCtx.fillStyle = '#cfc5b4';
      dCtx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      // Muted slate-blue window pane in daylight
      dCtx.fillStyle = '#475461';
      dCtx.fillRect(wx, wy, ww, wh);

      // Mullion cross
      dCtx.fillStyle = '#d8d0c1';
      dCtx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      dCtx.fillRect(wx, wy + wh / 2 - 1, ww, 2);

      // Warm night window illumination for ~55% of rooms
      const idx = r * cols + c;
      if (litMask[idx] === 1) {
        nCtx.fillStyle = idx % 3 === 0 ? '#ffd88a' : '#f2b85c';
        nCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
      }
    }
  }

  diffuse.update();
  diffuse.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  diffuse.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  diffuse.anisotropicFilteringLevel = 4;

  nightWindows.update();
  nightWindows.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  nightWindows.wrapV = DynamicTexture.WRAP_ADDRESSMODE;

  return { diffuse, nightWindows };
}

/**
 * Generates a subtle classic-RTS base terrain texture with 500 m spatial tile boundaries.
 */
function createBaseTerrainTexture(scene: Scene): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('gera_terrain_base_tex', size, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Warm muted urban earth/stone base
  ctx.fillStyle = '#8d8776';
  ctx.fillRect(0, 0, size, size);

  // Subtle fine painterly variation (no coarse checkerboard)
  for (let i = 0; i < 1600; i++) {
    const x = (i * 197 + 37) % size;
    const y = (i * 353 + 71) % size;
    const w = 2 + (i % 5);
    const h = 2 + ((i * 3) % 5);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,248,230,0.035)' : 'rgba(35,32,26,0.04)';
    ctx.fillRect(x, y, w, h);
  }

  // Subtle tile edge outline (1 texture tile = 500 m x 500 m)
  ctx.strokeStyle = 'rgba(220, 195, 145, 0.2)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  tex.update();
  tex.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  tex.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  tex.uScale = 24; // 12,000 m / 500 m = 24 spatial tile repetitions across full Gera network
  tex.vScale = 24;
  return tex;
}

/**
 * Renders the verified central Gera M2 dataset using material-batched meshes
 * to stay under ~20 WebGL 2 draw calls while preserving classic isometric style.
 */
export function createGeraCityRenderer(
  scene: Scene,
  lighting: LightingController,
  dataset: CityDistrictDataset,
): GeraCitySceneRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];
  const textures: DynamicTexture[] = [];

  // 1. Base terrain ground (12 km x 12 km covering the entire Gera tram network footprint)
  const terrainTex = createBaseTerrainTexture(scene);
  textures.push(terrainTex);

  const ground = CreateGround('gera_m2_terrain_base', { width: 12000, height: 12000, subdivisions: 2 }, scene);
  ground.receiveShadows = true;
  const groundMat = new StandardMaterial('gera_m2_terrain_mat', scene);
  groundMat.diffuseTexture = terrainTex;
  groundMat.specularColor = new Color3(0.03, 0.03, 0.03);
  ground.material = groundMat;
  meshes.push(ground);
  materials.push(groundMat);

  // 2. Parks, water, and pedestrian plazas
  const areaBatches: Record<AreaCategory, MeshBatchBuilder> = {
    park: new MeshBatchBuilder(),
    water: new MeshBatchBuilder(),
    plaza: new MeshBatchBuilder(),
  };

  for (const area of dataset.areas) {
    const y = area.category === 'park' ? 0.04 : area.category === 'water' ? 0.06 : 0.07;
    areaBatches[area.category].addUpwardPolygon(area.ring, y);
  }

  const areaStyles: Record<AreaCategory, { color: Color3; spec: number }> = {
    park: { color: new Color3(0.42, 0.52, 0.34), spec: 0.04 },
    water: { color: new Color3(0.24, 0.43, 0.52), spec: 0.25 },
    plaza: { color: new Color3(0.75, 0.71, 0.63), spec: 0.06 },
  };

  for (const cat of ['park', 'water', 'plaza'] as const) {
    const mat = new StandardMaterial(`gera_area_${cat}_mat`, scene);
    mat.diffuseColor = areaStyles[cat].color;
    mat.specularColor = new Color3(areaStyles[cat].spec, areaStyles[cat].spec, areaStyles[cat].spec);
    materials.push(mat);
    const mesh = areaBatches[cat].buildMesh(`gera_area_${cat}_batch`, scene, mat);
    if (mesh) {
      mesh.receiveShadows = true;
      meshes.push(mesh);
    }
  }

  // 3. Roads & footpaths grouped by hierarchy
  const roadBatches: Record<RoadCategory, MeshBatchBuilder> = {
    footway: new MeshBatchBuilder(),
    pedestrian: new MeshBatchBuilder(),
    local: new MeshBatchBuilder(),
    arterial: new MeshBatchBuilder(),
  };

  const roadHeights: Record<RoadCategory, number> = {
    footway: 0.08,
    pedestrian: 0.1,
    local: 0.12,
    arterial: 0.15,
  };

  for (const road of dataset.roads) {
    roadBatches[road.category].addRoadRibbon(
      road.points,
      road.widthMeters,
      roadHeights[road.category],
    );
  }

  const roadColors: Record<RoadCategory, Color3> = {
    footway: new Color3(0.67, 0.64, 0.56),
    pedestrian: new Color3(0.74, 0.68, 0.58),
    local: new Color3(0.4, 0.39, 0.38),
    arterial: new Color3(0.28, 0.29, 0.31),
  };

  for (const cat of ['footway', 'pedestrian', 'local', 'arterial'] as const) {
    const mat = new StandardMaterial(`gera_road_${cat}_mat`, scene);
    mat.diffuseColor = roadColors[cat];
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    materials.push(mat);
    const mesh = roadBatches[cat].buildMesh(`gera_road_${cat}_batch`, scene, mat);
    if (mesh) {
      mesh.receiveShadows = true;
      meshes.push(mesh);
    }
  }

  // 4. Stylized European buildings batched by facade palette + roof palette
  const { diffuse: facadeTex, nightWindows: nightTex } = createFacadeTextures(scene);
  textures.push(facadeTex, nightTex);

  const wallBatches: Record<BuildingCategory, MeshBatchBuilder> = {
    landmark: new MeshBatchBuilder(),
    commercial: new MeshBatchBuilder(),
    residential: new MeshBatchBuilder(),
    civic: new MeshBatchBuilder(),
    auxiliary: new MeshBatchBuilder(),
  };

  const roofBatches: Record<BuildingRoofStyle, MeshBatchBuilder> = {
    terracotta: new MeshBatchBuilder(),
    slate: new MeshBatchBuilder(),
    flat: new MeshBatchBuilder(),
  };

  for (const building of dataset.buildings) {
    wallBatches[building.category].addExtrudedWalls(building.ring, 0, building.heightMeters);
    // Add subtle stepped roof cornice cap for richer 45 deg isometric silhouette
    const capHeight = building.roofStyle === 'flat' ? 0.3 : 1.1;
    roofBatches[building.roofStyle].addExtrudedWalls(
      building.ring,
      building.heightMeters,
      capHeight,
    );
    roofBatches[building.roofStyle].addUpwardPolygon(
      building.ring,
      building.heightMeters + capHeight,
      0.08,
    );
  }

  const wallPalette: Record<BuildingCategory, { diffuse: Color3; nightGlow: Color3; useWindows: boolean }> = {
    landmark: {
      diffuse: new Color3(0.92, 0.85, 0.72),
      nightGlow: new Color3(0.95, 0.78, 0.45),
      useWindows: true,
    },
    commercial: {
      diffuse: new Color3(0.86, 0.77, 0.64),
      nightGlow: new Color3(0.88, 0.72, 0.42),
      useWindows: true,
    },
    residential: {
      diffuse: new Color3(0.89, 0.81, 0.69),
      nightGlow: new Color3(0.82, 0.65, 0.36),
      useWindows: true,
    },
    civic: {
      diffuse: new Color3(0.82, 0.79, 0.73),
      nightGlow: new Color3(0.78, 0.66, 0.44),
      useWindows: true,
    },
    auxiliary: {
      diffuse: new Color3(0.68, 0.65, 0.59),
      nightGlow: new Color3(0.1, 0.08, 0.05),
      useWindows: false,
    },
  };

  for (const cat of ['landmark', 'commercial', 'residential', 'civic', 'auxiliary'] as const) {
    const style = wallPalette[cat];
    const mat = new StandardMaterial(`gera_wall_${cat}_mat`, scene);
    mat.diffuseColor = style.diffuse;
    mat.specularColor = new Color3(0.06, 0.06, 0.06);
    if (style.useWindows) {
      mat.diffuseTexture = facadeTex;
      mat.emissiveTexture = nightTex;
      lighting.registerNightEmissive({
        material: mat,
        nightEmissiveColor: style.nightGlow,
      });
    }
    materials.push(mat);

    const mesh = wallBatches[cat].buildMesh(`gera_wall_${cat}_batch`, scene, mat);
    if (mesh) {
      mesh.receiveShadows = true;
      lighting.registerShadowCaster(mesh, false);
      meshes.push(mesh);
    }
  }

  const roofPalette: Record<BuildingRoofStyle, Color3> = {
    terracotta: new Color3(0.64, 0.31, 0.22),
    slate: new Color3(0.35, 0.38, 0.42),
    flat: new Color3(0.55, 0.53, 0.49),
  };

  for (const roofStyle of ['terracotta', 'slate', 'flat'] as const) {
    const mat = new StandardMaterial(`gera_roof_${roofStyle}_mat`, scene);
    mat.diffuseColor = roofPalette[roofStyle];
    mat.specularColor = new Color3(0.07, 0.07, 0.07);
    materials.push(mat);

    const mesh = roofBatches[roofStyle].buildMesh(`gera_roof_${roofStyle}_batch`, scene, mat);
    if (mesh) {
      mesh.receiveShadows = true;
      lighting.registerShadowCaster(mesh, false);
      meshes.push(mesh);
    }
  }

  return {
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
