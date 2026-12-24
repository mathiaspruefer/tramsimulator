import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TrackGraph } from '../track/trackGraph';
import type { ElevationGrid } from '../world/elevationGrid';
import type { TrackCorridorClearanceIndex } from '../world/trackClearance';

export interface GeraCorridorHedgesDataset {
  readonly schemaVersion: 1;
  readonly source: string;
  readonly quantScale: number;
  readonly hedgeCount: number;
  readonly bushCount: number;
  /** Array of flat quantized polylines [qx0, qz0, qx1, qz1, ...] */
  readonly hedges: readonly (readonly number[])[];
  /** Flat [qx, qz, scale10, ...] */
  readonly bushes: readonly number[];
}

export interface CorridorDetailsRig {
  readonly updateCamera: (camX: number, camZ: number) => void;
  readonly setExcludedBounds: (
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null,
  ) => void;
  readonly dispose: () => void;
}

export function validateGeraCorridorHedgesDataset(raw: unknown): GeraCorridorHedgesDataset {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid Gera corridor hedges dataset');
  const d = raw as Partial<GeraCorridorHedgesDataset>;
  if (d.schemaVersion !== 1 || !Array.isArray(d.hedges) || !Array.isArray(d.bushes)) {
    throw new Error('Malformed Gera corridor hedges dataset');
  }
  return d as GeraCorridorHedgesDataset;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

interface PropPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly colorIdx: number;
}

const BUSH_COLORS: ReadonlyArray<readonly [number, number, number]> = [
  [0.66, 0.84, 0.56], // Deep privet green
  [0.74, 0.88, 0.58], // Fresh garden shrub
  [0.58, 0.76, 0.52], // Dark boxwood
  [0.82, 0.86, 0.54], // Sunlit olive shrub
  [0.62, 0.80, 0.62], // Cool ornamental bush
];

const DETAIL_CULL_RADIUS_METERS = 340;
const MAX_VISIBLE_BUSHES = 650;
const MAX_VISIBLE_BOLLARDS = 450;
const MAX_VISIBLE_RAILS = 220;
const MAX_VISIBLE_CABINETS = 120;
const MAX_VISIBLE_BENCHES = 160;
const MAX_VISIBLE_SIGNS = 180;

/**
 * Builds a single batched 3D mesh for all geographically accurate OSM hedges (`barrier=hedge`)
 * within 100 m of the tram tracks (1 draw call total!).
 */
function buildOsmHedgesMesh(
  scene: Scene,
  hedgesData: GeraCorridorHedgesDataset,
  elevationGrid: ElevationGrid,
  material: StandardMaterial,
): Mesh | null {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const q = hedgesData.quantScale;
  const halfW = 0.42;
  const hedgeH = 1.25;

  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    uSpan: number, vSpan: number,
  ): void => {
    const base = positions.length / 3;
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uvs.push(0, 0, uSpan, 0, uSpan, vSpan, 0, vSpan);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (const poly of hedgesData.hedges) {
    const count = Math.floor(poly.length / 2);
    for (let i = 0; i < count - 1; i++) {
      const x0 = poly[i * 2]! * q;
      const z0 = poly[i * 2 + 1]! * q;
      const x1 = poly[(i + 1) * 2]! * q;
      const z1 = poly[(i + 1) * 2 + 1]! * q;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.4) continue;

      const lx = (-dz / len) * halfW;
      const lz = (dx / len) * halfW;
      const nx = -dz / len;
      const nz = dx / len;
      const y0 = elevationGrid.sampleLocalY(x0, z0);
      const y1 = elevationGrid.sampleLocalY(x1, z1);
      const uLen = len * 0.45;

      // Top face
      pushQuad(
        x0 + lx, y0 + hedgeH, z0 + lz,
        x1 + lx, y1 + hedgeH, z1 + lz,
        x1 - lx, y1 + hedgeH, z1 - lz,
        x0 - lx, y0 + hedgeH, z0 - lz,
        0, 1, 0,
        uLen, 0.6,
      );
      // Left side face
      pushQuad(
        x0 + lx, y0, z0 + lz,
        x1 + lx, y1, z1 + lz,
        x1 + lx, y1 + hedgeH, z1 + lz,
        x0 + lx, y0 + hedgeH, z0 + lz,
        nx, 0, nz,
        uLen, 0.8,
      );
      // Right side face
      pushQuad(
        x1 - lx, y1, z1 - lz,
        x0 - lx, y0, z0 - lz,
        x0 - lx, y0 + hedgeH, z0 - lz,
        x1 - lx, y1 + hedgeH, z1 - lz,
        -nx, 0, -nz,
        uLen, 0.8,
      );
    }
  }

  if (indices.length === 0) return null;
  const mesh = new Mesh('gera_osm_corridor_hedges', scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

/**
 * Renders rich street-level trackside & urban corridor details strictly within the 100 m tram
 * corridor using compact GPU ThinInstances (~7 draw calls total, camera-culled to 340 m):
 * - Geographically accurate OSM hedges (`barrier=hedge`) & scrub bushes (`natural=scrub`)
 * - Low verge shrubbery clusters along trackside green strips
 * - German guide bollards (Leitpfosten) & pedestrian metal guardrails along track corridors
 * - Urban street furniture: benches, utility transformer boxes (Stromkästen), and BOStrab track signs
 */
export function createCorridorDetailsRenderer(
  scene: Scene,
  trackGraph: TrackGraph,
  elevationGrid: ElevationGrid,
  trackClearance: TrackCorridorClearanceIndex,
  hedgesData: GeraCorridorHedgesDataset | null,
): CorridorDetailsRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];
  const textures: Texture[] = [];

  const loadTiledTex = (url: string, uScale: number, vScale: number): Texture => {
    const t = new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.uScale = uScale;
    t.vScale = vScale;
    t.anisotropicFilteringLevel = 4;
    textures.push(t);
    return t;
  };

  // 1. OSM Hedges (single batched mesh)
  const foliageMat = new StandardMaterial('gera_corridor_foliage_mat', scene);
  foliageMat.diffuseTexture = loadTiledTex('./assets/textures/fp/tree_foliage_deciduous_albedo.jpg', 1.8, 1.8);
  foliageMat.bumpTexture = loadTiledTex('./assets/textures/fp/tree_foliage_deciduous_normal.jpg', 1.8, 1.8);
  foliageMat.bumpTexture.level = 0.78;
  foliageMat.diffuseColor = new Color3(0.76, 0.90, 0.68);
  foliageMat.specularColor = new Color3(0.05, 0.06, 0.04);
  materials.push(foliageMat);

  let hedgeMesh: Mesh | null = null;
  if (hedgesData && hedgesData.hedges.length > 0) {
    hedgeMesh = buildOsmHedgesMesh(scene, hedgesData, elevationGrid, foliageMat);
    if (hedgeMesh) meshes.push(hedgeMesh);
  }

  // 2. Collect corridor placements (bushes, bollards, guardrails, cabinets, benches, BOStrab signs)
  const bushes: PropPlacement[] = [];
  const bollards: PropPlacement[] = [];
  const guardrails: PropPlacement[] = [];
  const cabinets: PropPlacement[] = [];
  const benches: PropPlacement[] = [];
  const signs: PropPlacement[] = [];

  const stops = trackGraph.getAllStops();
  const isNearStop = (x: number, z: number, radius = 12): boolean => {
    for (let i = 0; i < stops.length; i++) {
      const st = stops[i]!;
      if (Math.hypot(x - st.x, z - st.z) < radius) return true;
    }
    return false;
  };

  // 2a. Real OSM scrub bushes from hedgesData
  if (hedgesData && hedgesData.bushes.length >= 3) {
    const q = hedgesData.quantScale;
    const count = Math.floor(hedgesData.bushes.length / 3);
    for (let i = 0; i < count; i++) {
      const x = hedgesData.bushes[i * 3]! * q;
      const z = hedgesData.bushes[i * 3 + 1]! * q;
      if (trackClearance.isPointBlocked(x, z)) continue;
      const scale = Math.max(0.7, Math.min(1.6, hedgesData.bushes[i * 3 + 2]! * 0.1));
      bushes.push({
        x,
        y: elevationGrid.sampleLocalY(x, z),
        z,
        yaw: hash01(i * 4.3 + 1.7) * Math.PI * 2,
        scale,
        colorIdx: Math.floor(hash01(i * 9.1) * 100),
      });
    }
  }

  // 2b. Trackside corridor micro-details (deduplicated across parallel double-track corridors)
  const bushCells = new Set<string>();
  const bollardCells = new Set<string>();
  const railCells = new Set<string>();
  const cabinetCells = new Set<string>();
  const signCells = new Set<string>();

  const claimCell = (set: Set<string>, x: number, z: number, cellMeters: number): boolean => {
    const cx = Math.round(x / cellMeters);
    const cz = Math.round(z / cellMeters);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (set.has(`${cx + dx}_${cz + dz}`)) return false;
      }
    }
    set.add(`${cx}_${cz}`);
    return true;
  };

  const drawnBlocks = new Set<string>();
  let propCounter = 0;
  for (const seg of trackGraph.getAllSegments()) {
    if (drawnBlocks.has(seg.blockId)) continue;
    drawnBlocks.add(seg.blockId);

    const pts = seg.points;
    let accum = 8;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i]!;
      const az = pts[i + 1]!;
      const bx = pts[i + 2]!;
      const bz = pts[i + 3]!;
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 0.5) continue;

      const dirX = (bx - ax) / segLen;
      const dirZ = (bz - az) / segLen;
      const rightX = dirZ;
      const rightZ = -dirX;
      const heading = Math.atan2(dirX, dirZ);

      while (accum <= segLen) {
        const frac = accum / segLen;
        const px = ax + (bx - ax) * frac;
        const pz = az + (bz - az) * frac;
        propCounter++;
        const seed = propCounter * 13.7 + px * 0.17 + pz * 0.23;

        // Trackside verge bushes (both sides, 8.8..15 m out, safely outside track clearance)
        for (const side of [-1, 1] as const) {
          if (hash01(seed + side * 3.1) < 0.48) {
            const offset = 8.8 + hash01(seed + side * 7.7) * 6.5;
            const bxPos = px + rightX * side * offset;
            const bzPos = pz + rightZ * side * offset;
            if (
              !trackClearance.isPointBlocked(bxPos, bzPos) &&
              !isNearStop(bxPos, bzPos, 11) &&
              claimCell(bushCells, bxPos, bzPos, 9)
            ) {
              bushes.push({
                x: bxPos,
                y: elevationGrid.sampleLocalY(bxPos, bzPos),
                z: bzPos,
                yaw: hash01(seed + side * 11.3) * Math.PI * 2,
                scale: 0.75 + hash01(seed + side * 17.9) * 0.65,
                colorIdx: Math.floor(hash01(seed + side * 23.1) * 100),
              });
            }
          }
        }

        // German roadside guide bollards (Leitpfosten) ~22 m spacing along track edge
        if (propCounter % 1 === 0) {
          const side = propCounter % 2 === 0 ? 1 : -1;
          const bxPos = px + rightX * side * 3.1;
          const bzPos = pz + rightZ * side * 3.1;
          if (!isNearStop(bxPos, bzPos, 16) && claimCell(bollardCells, bxPos, bzPos, 16)) {
            bollards.push({
              x: bxPos,
              y: elevationGrid.sampleLocalY(bxPos, bzPos),
              z: bzPos,
              yaw: heading,
              scale: 1,
              colorIdx: 0,
            });
          }
        }

        // Pedestrian metal guardrails near stops (18..42 m from stop centers)
        if (isNearStop(px, pz, 44) && !isNearStop(px, pz, 17)) {
          for (const side of [-1, 1] as const) {
            const rxPos = px + rightX * side * 3.5;
            const rzPos = pz + rightZ * side * 3.5;
            if (claimCell(railCells, rxPos, rzPos, 5.2)) {
              guardrails.push({
                x: rxPos,
                y: elevationGrid.sampleLocalY(rxPos, rzPos),
                z: rzPos,
                yaw: heading,
                scale: 1,
                colorIdx: 0,
              });
            }
          }
        }

        // Utility transformer cabinets (Stromkästen) along sidewalks (~80 m spacing)
        if (propCounter % 4 === 0) {
          const side = propCounter % 8 === 0 ? 1 : -1;
          const cxPos = px + rightX * side * 8.9;
          const czPos = pz + rightZ * side * 8.9;
          if (
            !trackClearance.isPointBlocked(cxPos, czPos) &&
            !isNearStop(cxPos, czPos, 14) &&
            claimCell(cabinetCells, cxPos, czPos, 55)
          ) {
            cabinets.push({
              x: cxPos,
              y: elevationGrid.sampleLocalY(cxPos, czPos),
              z: czPos,
              yaw: heading + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
              scale: 1,
              colorIdx: 0,
            });
          }
        }

        // BOStrab tramway trackside marker / speed signs (~110 m spacing)
        if (propCounter % 5 === 0) {
          const sxPos = px + rightX * 2.45;
          const szPos = pz + rightZ * 2.45;
          if (!isNearStop(sxPos, szPos, 20) && claimCell(signCells, sxPos, szPos, 75)) {
            signs.push({
              x: sxPos,
              y: elevationGrid.sampleLocalY(sxPos, szPos),
              z: szPos,
              yaw: heading,
              scale: 1,
              colorIdx: 0,
            });
          }
        }

        accum += 22;
      }
      accum -= segLen;
    }
  }

  // 2c. Sidewalk benches near tram stops (outside platform boarding clear zone)
  const benchCells = new Set<string>();
  for (let i = 0; i < stops.length; i++) {
    const st = stops[i]!;
    const angle = (i * 1.618) % (Math.PI * 2);
    for (const side of [-1, 1] as const) {
      const bxPos = st.x + Math.cos(angle) * side * 12.5;
      const bzPos = st.z + Math.sin(angle) * side * 12.5;
      if (
        !trackClearance.isPointBlocked(bxPos, bzPos) &&
        claimCell(benchCells, bxPos, bzPos, 10)
      ) {
        benches.push({
          x: bxPos,
          y: elevationGrid.sampleLocalY(bxPos, bzPos),
          z: bzPos,
          yaw: angle + Math.PI * 0.5,
          scale: 1,
          colorIdx: 0,
        });
      }
    }
  }

  // 3. Build compact prototype meshes for ThinInstance rendering
  // 3a. Multi-lobe organic bush/shrub cluster
  const bushParts = [
    { d: 1.55, pos: [0, 0.58, 0] as const, sc: [1.15, 0.78, 1.05] as const },
    { d: 1.15, pos: [0.62, 0.45, 0.35] as const, sc: [1.0, 0.72, 0.95] as const },
    { d: 1.10, pos: [-0.55, 0.42, -0.32] as const, sc: [0.95, 0.75, 1.05] as const },
  ].map((c, idx) => {
    const s = CreateSphere(`corridor_bush_lobe_${idx}`, { diameter: c.d, segments: 6 }, scene);
    s.position.set(c.pos[0], c.pos[1], c.pos[2]);
    s.scaling.set(c.sc[0], c.sc[1], c.sc[2]);
    return s;
  });
  const bushMesh =
    Mesh.MergeMeshes(bushParts, true, true, undefined, false, false) ??
    CreateSphere('gera_corridor_bushes', { diameter: 1.5, segments: 6 }, scene);
  bushMesh.name = 'gera_corridor_bushes';
  const bushMat = new StandardMaterial('gera_corridor_bush_mat', scene);
  bushMat.diffuseTexture = foliageMat.diffuseTexture;
  bushMat.bumpTexture = foliageMat.bumpTexture;
  bushMat.diffuseColor = Color3.White();
  bushMat.specularColor = new Color3(0.05, 0.06, 0.04);
  materials.push(bushMat);
  bushMesh.material = bushMat;
  bushMesh.thinInstanceRegisterAttribute('color', 4);
  bushMesh.isPickable = false;
  bushMesh.alwaysSelectAsActiveMesh = true;
  bushMesh.isVisible = false;
  meshes.push(bushMesh);

  // 3b. German guide bollard (Leitpfosten)
  const bollardBody = CreateBox('bollard_body', { width: 0.14, height: 0.92, depth: 0.1 }, scene);
  bollardBody.position.set(0, 0.46, 0);
  const bollardMat = new StandardMaterial('gera_bollard_mat', scene);
  bollardMat.diffuseColor = new Color3(0.88, 0.89, 0.86);
  bollardMat.specularColor = new Color3(0.18, 0.18, 0.18);
  materials.push(bollardMat);
  bollardBody.material = bollardMat;
  bollardBody.isPickable = false;
  bollardBody.alwaysSelectAsActiveMesh = true;
  bollardBody.isVisible = false;
  meshes.push(bollardBody);

  // 3c. Pedestrian metal guardrail segment (3.6 m wide)
  const railTop = CreateBox('rail_top', { width: 0.08, height: 0.08, depth: 3.6 }, scene);
  railTop.position.set(0, 1.0, 0);
  const railMid = CreateBox('rail_mid', { width: 0.06, height: 0.06, depth: 3.6 }, scene);
  railMid.position.set(0, 0.56, 0);
  const railPostA = CreateBox('rail_post_a', { width: 0.08, height: 1.05, depth: 0.08 }, scene);
  railPostA.position.set(0, 0.525, -1.65);
  const railPostB = CreateBox('rail_post_b', { width: 0.08, height: 1.05, depth: 0.08 }, scene);
  railPostB.position.set(0, 0.525, 1.65);
  const guardrailMesh =
    Mesh.MergeMeshes([railTop, railMid, railPostA, railPostB], true, true, undefined, false, false) ??
    railTop;
  guardrailMesh.name = 'gera_corridor_guardrails';
  const railMat = new StandardMaterial('gera_guardrail_mat', scene);
  railMat.diffuseColor = new Color3(0.32, 0.36, 0.38);
  railMat.specularColor = new Color3(0.24, 0.26, 0.28);
  materials.push(railMat);
  guardrailMesh.material = railMat;
  guardrailMesh.isPickable = false;
  guardrailMesh.alwaysSelectAsActiveMesh = true;
  guardrailMesh.isVisible = false;
  meshes.push(guardrailMesh);

  // 3d. German sidewalk electrical utility cabinet (Stromkasten)
  const cabBody = CreateBox('cab_body', { width: 0.95, height: 1.18, depth: 0.42 }, scene);
  cabBody.position.set(0, 0.72, 0);
  const cabBase = CreateBox('cab_base', { width: 1.0, height: 0.22, depth: 0.48 }, scene);
  cabBase.position.set(0, 0.11, 0);
  const cabinetMesh =
    Mesh.MergeMeshes([cabBody, cabBase], true, true, undefined, false, false) ?? cabBody;
  cabinetMesh.name = 'gera_corridor_cabinets';
  const cabMat = new StandardMaterial('gera_cabinet_mat', scene);
  cabMat.diffuseColor = new Color3(0.72, 0.73, 0.70);
  cabMat.specularColor = new Color3(0.1, 0.1, 0.1);
  materials.push(cabMat);
  cabinetMesh.material = cabMat;
  cabinetMesh.isPickable = false;
  cabinetMesh.alwaysSelectAsActiveMesh = true;
  cabinetMesh.isVisible = false;
  meshes.push(cabinetMesh);

  // 3e. Sidewalk wooden/steel bench
  const seat = CreateBox('bench_seat', { width: 1.75, height: 0.1, depth: 0.46 }, scene);
  seat.position.set(0, 0.46, 0);
  const back = CreateBox('bench_back', { width: 1.75, height: 0.36, depth: 0.08 }, scene);
  back.position.set(0, 0.74, -0.2);
  const legL = CreateBox('bench_leg_l', { width: 0.1, height: 0.46, depth: 0.44 }, scene);
  legL.position.set(-0.72, 0.23, 0);
  const legR = CreateBox('bench_leg_r', { width: 0.1, height: 0.46, depth: 0.44 }, scene);
  legR.position.set(0.72, 0.23, 0);
  const benchMesh =
    Mesh.MergeMeshes([seat, back, legL, legR], true, true, undefined, false, false) ?? seat;
  benchMesh.name = 'gera_corridor_benches';
  const benchMat = new StandardMaterial('gera_bench_mat', scene);
  benchMat.diffuseColor = new Color3(0.56, 0.39, 0.25);
  benchMat.specularColor = new Color3(0.08, 0.06, 0.05);
  materials.push(benchMat);
  benchMesh.material = benchMat;
  benchMesh.isPickable = false;
  benchMesh.alwaysSelectAsActiveMesh = true;
  benchMesh.isVisible = false;
  meshes.push(benchMesh);

  // 3f. BOStrab German tramway trackside sign post (pole + yellow/amber speed/marker board)
  const signPole = CreateCylinder(
    'sign_pole',
    { height: 2.35, diameterTop: 0.07, diameterBottom: 0.09, tessellation: 6 },
    scene,
  );
  signPole.position.set(0, 1.175, 0);
  const signBoard = CreateBox('sign_board', { width: 0.46, height: 0.46, depth: 0.05 }, scene);
  signBoard.position.set(0, 2.25, 0);
  const signMesh =
    Mesh.MergeMeshes([signPole, signBoard], true, true, undefined, false, false) ?? signPole;
  signMesh.name = 'gera_corridor_signs';
  const signMat = new StandardMaterial('gera_sign_mat', scene);
  signMat.diffuseColor = new Color3(0.92, 0.76, 0.18);
  signMat.specularColor = new Color3(0.22, 0.22, 0.16);
  materials.push(signMat);
  signMesh.material = signMat;
  signMesh.isPickable = false;
  signMesh.alwaysSelectAsActiveMesh = true;
  signMesh.isVisible = false;
  meshes.push(signMesh);

  // Reusable GPU instance buffers
  const bushMatBuf = new Float32Array(MAX_VISIBLE_BUSHES * 16);
  const bushColBuf = new Float32Array(MAX_VISIBLE_BUSHES * 4);
  const bollardBuf = new Float32Array(MAX_VISIBLE_BOLLARDS * 16);
  const railBuf = new Float32Array(MAX_VISIBLE_RAILS * 16);
  const cabBuf = new Float32Array(MAX_VISIBLE_CABINETS * 16);
  const benchBuf = new Float32Array(MAX_VISIBLE_BENCHES * 16);
  const signBuf = new Float32Array(MAX_VISIBLE_SIGNS * 16);

  const tmpMat = new Matrix();
  const tmpQuat = new Quaternion();
  const tmpScale = new Vector3();
  const tmpPos = new Vector3();

  let lastCamX = Number.NaN;
  let lastCamZ = Number.NaN;
  let excludedBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;

  const isExcluded = (x: number, z: number): boolean =>
    Boolean(
      excludedBounds &&
        x >= excludedBounds.minX &&
        x <= excludedBounds.maxX &&
        z >= excludedBounds.minZ &&
        z <= excludedBounds.maxZ,
    );

  const fillSimpleInstances = (
    items: readonly PropPlacement[],
    mesh: Mesh,
    buf: Float32Array,
    maxCount: number,
    camX: number,
    camZ: number,
    rSq: number,
  ): void => {
    let count = 0;
    for (let i = 0; i < items.length && count < maxCount; i++) {
      const p = items[i]!;
      if (isExcluded(p.x, p.z)) continue;
      const dx = p.x - camX;
      const dz = p.z - camZ;
      if (dx * dx + dz * dz > rSq) continue;

      tmpScale.set(p.scale, p.scale, p.scale);
      Quaternion.FromEulerAnglesToRef(0, p.yaw, 0, tmpQuat);
      tmpPos.set(p.x, p.y, p.z);
      Matrix.ComposeToRef(tmpScale, tmpQuat, tmpPos, tmpMat);
      tmpMat.copyToArray(buf, count * 16);
      count++;
    }
    mesh.isVisible = count > 0;
    if (count > 0) {
      mesh.thinInstanceSetBuffer('matrix', buf.subarray(0, count * 16), 16, false);
    }
  };

  const refreshVisible = (camX: number, camZ: number): void => {
    const rSq = DETAIL_CULL_RADIUS_METERS * DETAIL_CULL_RADIUS_METERS;

    // Bushes with per-instance color variation
    let bushCount = 0;
    for (let i = 0; i < bushes.length && bushCount < MAX_VISIBLE_BUSHES; i++) {
      const b = bushes[i]!;
      if (isExcluded(b.x, b.z)) continue;
      const dx = b.x - camX;
      const dz = b.z - camZ;
      if (dx * dx + dz * dz > rSq) continue;

      tmpScale.set(b.scale, b.scale * 0.92, b.scale);
      Quaternion.FromEulerAnglesToRef(0, b.yaw, 0, tmpQuat);
      tmpPos.set(b.x, b.y, b.z);
      Matrix.ComposeToRef(tmpScale, tmpQuat, tmpPos, tmpMat);
      tmpMat.copyToArray(bushMatBuf, bushCount * 16);

      const col = BUSH_COLORS[b.colorIdx % BUSH_COLORS.length]!;
      const cOff = bushCount * 4;
      bushColBuf[cOff] = col[0];
      bushColBuf[cOff + 1] = col[1];
      bushColBuf[cOff + 2] = col[2];
      bushColBuf[cOff + 3] = 1.0;
      bushCount++;
    }
    bushMesh.isVisible = bushCount > 0;
    if (bushCount > 0) {
      bushMesh.thinInstanceSetBuffer('matrix', bushMatBuf.subarray(0, bushCount * 16), 16, false);
      bushMesh.thinInstanceSetBuffer('color', bushColBuf.subarray(0, bushCount * 4), 4, false);
    }

    fillSimpleInstances(bollards, bollardBody, bollardBuf, MAX_VISIBLE_BOLLARDS, camX, camZ, rSq);
    fillSimpleInstances(guardrails, guardrailMesh, railBuf, MAX_VISIBLE_RAILS, camX, camZ, rSq);
    fillSimpleInstances(cabinets, cabinetMesh, cabBuf, MAX_VISIBLE_CABINETS, camX, camZ, rSq);
    fillSimpleInstances(benches, benchMesh, benchBuf, MAX_VISIBLE_BENCHES, camX, camZ, rSq);
    fillSimpleInstances(signs, signMesh, signBuf, MAX_VISIBLE_SIGNS, camX, camZ, rSq);
  };

  return {
    updateCamera: (camX: number, camZ: number) => {
      if (Number.isNaN(lastCamX) || Math.hypot(camX - lastCamX, camZ - lastCamZ) >= 28) {
        lastCamX = camX;
        lastCamZ = camZ;
        refreshVisible(camX, camZ);
      }
    },
    setExcludedBounds: (bounds) => {
      excludedBounds = bounds;
      if (hedgeMesh) {
        hedgeMesh.isVisible = !bounds;
      }
      if (Number.isFinite(lastCamX) && Number.isFinite(lastCamZ)) {
        refreshVisible(lastCamX, lastCamZ);
      }
    },
    dispose: () => {
      for (const m of meshes) m.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
