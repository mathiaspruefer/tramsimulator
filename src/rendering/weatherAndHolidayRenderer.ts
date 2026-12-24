import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TrackGraph } from '../track/trackGraph';
import type { ElevationGrid } from '../world/elevationGrid';

export type WeatherHolidayMode = 'clear' | 'rain' | 'christmas';

export interface WeatherAndHolidayRig {
  readonly getMode: () => WeatherHolidayMode;
  readonly setMode: (mode: WeatherHolidayMode) => void;
  readonly update: (
    camX: number,
    camY: number,
    camZ: number,
    deltaSeconds: number,
    nightBlend: number,
  ) => void;
  readonly dispose: () => void;
}

interface ParticleSeed {
  readonly ox: number;
  readonly oy: number;
  readonly oz: number;
  readonly speed: number;
  readonly phase: number;
  readonly scale: number;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

const RAIN_COUNT = 620;
const SNOW_COUNT = 540;
const VOLUME_HALF_XZ = 46;
const VOLUME_HEIGHT = 34;

/**
 * Renders dynamic Rain Mode (falling angled rain streaks) and Christmas Mode
 * (drifting 3D snowflakes, illuminated overhead festive street garlands with glowing
 * fairy lights & golden stars along tram corridors, and decorated Christmas trees at
 * Gera's major tram squares & stops). All GPU-instanced for smooth 60 FPS performance.
 */
export function createWeatherAndHolidayRenderer(
  scene: Scene,
  trackGraph: TrackGraph,
  elevationGrid: ElevationGrid,
): WeatherAndHolidayRig {
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];

  // 1. Rain Streaks (1 ThinInstance draw call)
  const rainMat = new StandardMaterial('gera_weather_rain_mat', scene);
  rainMat.diffuseColor = new Color3(0.76, 0.86, 0.98);
  rainMat.emissiveColor = new Color3(0.45, 0.56, 0.72);
  rainMat.specularColor = Color3.Black();
  rainMat.alpha = 0.44;
  rainMat.disableLighting = true;
  materials.push(rainMat);

  const rainMesh = CreateBox('gera_weather_rain_streaks', { width: 0.032, height: 1.55, depth: 0.032 }, scene);
  rainMesh.material = rainMat;
  rainMesh.isPickable = false;
  rainMesh.alwaysSelectAsActiveMesh = true;
  rainMesh.isVisible = false;
  meshes.push(rainMesh);

  // 2. Snowflakes (1 ThinInstance draw call)
  const snowMat = new StandardMaterial('gera_weather_snow_mat', scene);
  snowMat.diffuseColor = new Color3(0.96, 0.98, 1.0);
  snowMat.emissiveColor = new Color3(0.78, 0.84, 0.92);
  snowMat.specularColor = Color3.Black();
  snowMat.alpha = 0.88;
  snowMat.disableLighting = true;
  materials.push(snowMat);

  const snowMesh = CreateSphere('gera_weather_snowflakes', { diameter: 0.22, segments: 4 }, scene);
  snowMesh.material = snowMat;
  snowMesh.isPickable = false;
  snowMesh.alwaysSelectAsActiveMesh = true;
  snowMesh.isVisible = false;
  meshes.push(snowMesh);

  // Pre-seed particle pools
  const rainSeeds: ParticleSeed[] = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainSeeds.push({
      ox: (hash01(i * 3.1 + 1) - 0.5) * VOLUME_HALF_XZ * 2,
      oy: hash01(i * 5.7 + 2) * VOLUME_HEIGHT,
      oz: (hash01(i * 8.3 + 3) - 0.5) * VOLUME_HALF_XZ * 2,
      speed: 24 + hash01(i * 11.1) * 10,
      phase: hash01(i * 13.7) * Math.PI * 2,
      scale: 0.8 + hash01(i * 17.3) * 0.55,
    });
  }
  const snowSeeds: ParticleSeed[] = [];
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowSeeds.push({
      ox: (hash01(i * 4.3 + 7) - 0.5) * VOLUME_HALF_XZ * 2,
      oy: hash01(i * 6.9 + 5) * VOLUME_HEIGHT,
      oz: (hash01(i * 9.7 + 11) - 0.5) * VOLUME_HALF_XZ * 2,
      speed: 2.2 + hash01(i * 14.3) * 1.8,
      phase: hash01(i * 19.1) * Math.PI * 2,
      scale: 0.7 + hash01(i * 23.7) * 0.85,
    });
  }

  const rainBuf = new Float32Array(RAIN_COUNT * 16);
  const snowBuf = new Float32Array(SNOW_COUNT * 16);

  // 3. Christmas Mode Decorations (Overhead Street Light Garlands + Glowing Stars + Decorated Christmas Trees)
  const garlandMat = new StandardMaterial('gera_xmas_garland_mat', scene);
  garlandMat.diffuseColor = new Color3(0.08, 0.28, 0.12);
  garlandMat.emissiveColor = new Color3(0.03, 0.1, 0.04);
  garlandMat.specularColor = new Color3(0.05, 0.08, 0.05);
  materials.push(garlandMat);

  const bulbMat = new StandardMaterial('gera_xmas_bulb_mat', scene);
  bulbMat.diffuseColor = Color3.White();
  bulbMat.emissiveColor = new Color3(1.0, 0.92, 0.65);
  bulbMat.disableLighting = true;
  materials.push(bulbMat);

  const starMat = new StandardMaterial('gera_xmas_star_mat', scene);
  starMat.diffuseColor = new Color3(1.0, 0.9, 0.4);
  starMat.emissiveColor = new Color3(1.0, 0.84, 0.28);
  starMat.disableLighting = true;
  materials.push(starMat);

  const xmasTreeMat = new StandardMaterial('gera_xmas_tree_mat', scene);
  xmasTreeMat.diffuseColor = new Color3(0.09, 0.3, 0.14);
  xmasTreeMat.specularColor = new Color3(0.06, 0.1, 0.06);
  materials.push(xmasTreeMat);

  const xmasTrunkMat = new StandardMaterial('gera_xmas_trunk_mat', scene);
  xmasTrunkMat.diffuseColor = new Color3(0.32, 0.21, 0.13);
  materials.push(xmasTrunkMat);

  // 3a. Overhead transverse garland bar spanning across tracks at +6.45 m
  const garlandBarMesh = CreateBox(
    'gera_xmas_garlands',
    { width: 9.2, height: 0.26, depth: 0.26 },
    scene,
  );
  garlandBarMesh.material = garlandMat;
  garlandBarMesh.isPickable = false;
  garlandBarMesh.alwaysSelectAsActiveMesh = true;
  garlandBarMesh.isVisible = false;
  meshes.push(garlandBarMesh);

  // 3b. Glowing fairy light bulbs & Christmas tree baubles (with per-instance festive colors!)
  const bulbMesh = CreateSphere('gera_xmas_bulbs', { diameter: 0.28, segments: 6 }, scene);
  bulbMesh.material = bulbMat;
  bulbMesh.thinInstanceRegisterAttribute('color', 4);
  bulbMesh.isPickable = false;
  bulbMesh.alwaysSelectAsActiveMesh = true;
  bulbMesh.isVisible = false;
  meshes.push(bulbMesh);

  // 3c. Glowing golden Christmas stars (center of overhead garlands + tree toppers!)
  const starV = CreateBox('xmas_star_v', { width: 0.18, height: 0.95, depth: 0.16 }, scene);
  const starH = CreateBox('xmas_star_h', { width: 0.95, height: 0.18, depth: 0.16 }, scene);
  const starD1 = CreateBox('xmas_star_d1', { width: 0.14, height: 0.72, depth: 0.14 }, scene);
  starD1.rotation.z = Math.PI / 4;
  const starD2 = CreateBox('xmas_star_d2', { width: 0.14, height: 0.72, depth: 0.14 }, scene);
  starD2.rotation.z = -Math.PI / 4;
  const starMesh =
    Mesh.MergeMeshes([starV, starH, starD1, starD2], true, true, undefined, false, false) ?? starV;
  starMesh.name = 'gera_xmas_stars';
  starMesh.material = starMat;
  starMesh.isPickable = false;
  starMesh.alwaysSelectAsActiveMesh = true;
  starMesh.isVisible = false;
  meshes.push(starMesh);

  // 3d. Tall decorated Christmas trees at major Gera stops/squares
  const xTier1 = CreateCylinder('xt_1', { height: 2.8, diameterTop: 1.4, diameterBottom: 4.2, tessellation: 10 }, scene);
  xTier1.position.set(0, 2.2, 0);
  const xTier2 = CreateCylinder('xt_2', { height: 2.5, diameterTop: 0.9, diameterBottom: 3.3, tessellation: 10 }, scene);
  xTier2.position.set(0, 4.1, 0);
  const xTier3 = CreateCylinder('xt_3', { height: 2.3, diameterTop: 0.1, diameterBottom: 2.3, tessellation: 10 }, scene);
  xTier3.position.set(0, 5.9, 0);
  const xmasTreeMesh =
    Mesh.MergeMeshes([xTier1, xTier2, xTier3], true, true, undefined, false, false) ?? xTier1;
  xmasTreeMesh.name = 'gera_xmas_trees';
  xmasTreeMesh.material = xmasTreeMat;
  xmasTreeMesh.isPickable = false;
  xmasTreeMesh.alwaysSelectAsActiveMesh = true;
  xmasTreeMesh.isVisible = false;
  meshes.push(xmasTreeMesh);

  const xmasTrunkMesh = CreateCylinder(
    'gera_xmas_tree_trunks',
    { height: 1.4, diameterTop: 0.4, diameterBottom: 0.52, tessellation: 8 },
    scene,
  );
  xmasTrunkMesh.material = xmasTrunkMat;
  xmasTrunkMesh.isPickable = false;
  xmasTrunkMesh.alwaysSelectAsActiveMesh = true;
  xmasTrunkMesh.isVisible = false;
  meshes.push(xmasTrunkMesh);

  // Soft snow halo / festive aura pool under Christmas trees
  const treeGlowMat = new StandardMaterial('gera_xmas_tree_glow_mat', scene);
  treeGlowMat.diffuseColor = Color3.Black();
  treeGlowMat.emissiveColor = new Color3(1.0, 0.85, 0.45);
  treeGlowMat.disableLighting = true;
  treeGlowMat.alphaMode = Constants.ALPHA_ADD;
  treeGlowMat.alpha = 0.22;
  treeGlowMat.disableDepthWrite = true;
  materials.push(treeGlowMat);

  // Populate Christmas decorations along the Gera tram network
  const garlandMats: number[] = [];
  const bulbMats: number[] = [];
  const bulbCols: number[] = [];
  const starMats: number[] = [];
  const treeMats: number[] = [];
  const trunkMats: number[] = [];

  const FESTIVE_COLORS: ReadonlyArray<readonly [number, number, number]> = [
    [1.0, 0.84, 0.32], // Warm Christmas gold
    [1.0, 0.22, 0.2],  // Festive red
    [0.24, 0.92, 0.42], // Emerald green
    [1.0, 0.94, 0.72], // Warm white fairy light
    [0.35, 0.72, 1.0], // Ice blue accent
  ];

  // Place overhead garlands every ~42 m along unique tram blocks (deduplicated across parallel tracks)
  const garlandCells = new Set<string>();
  const drawnBlocks = new Set<string>();
  const unitScale = Vector3.OneReadOnly;
  const idRot = Quaternion.Identity();
  let bulbIdx = 0;

  for (const seg of trackGraph.getAllSegments()) {
    if (drawnBlocks.has(seg.blockId)) continue;
    drawnBlocks.add(seg.blockId);

    const pts = seg.points;
    let accum = 18;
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
      const yaw = Math.atan2(dirX, dirZ);

      while (accum <= segLen && garlandMats.length / 16 < 260) {
        const frac = accum / segLen;
        const px = ax + (bx - ax) * frac;
        const pz = az + (bz - az) * frac;
        const cx = Math.round(px / 32);
        const cz = Math.round(pz / 32);
        let occupied = false;
        for (let dx = -1; dx <= 1 && !occupied; dx++) {
          for (let dz = -1; dz <= 1 && !occupied; dz++) {
            if (garlandCells.has(`${cx + dx}_${cz + dz}`)) occupied = true;
          }
        }
        if (!occupied) {
          garlandCells.add(`${cx}_${cz}`);
          const gy = elevationGrid.sampleLocalY(px, pz) + 6.45;
          const rot = Quaternion.RotationYawPitchRoll(yaw, 0, 0);

          Matrix.Compose(unitScale, rot, new Vector3(px, gy, pz)).copyToArray(
            garlandMats,
            garlandMats.length,
          );
          // Center golden star hanging below garland
          Matrix.Compose(unitScale, rot, new Vector3(px, gy - 0.62, pz)).copyToArray(
            starMats,
            starMats.length,
          );

          // 7 glowing fairy light bulbs across each garland span
          for (let b = -3; b <= 3; b++) {
            const off = b * 1.25;
            const sag = (1 - (b * b) / 10) * 0.28;
            const bpx = px + rightX * off;
            const bpz = pz + rightZ * off;
            Matrix.Compose(unitScale, idRot, new Vector3(bpx, gy - 0.24 - sag, bpz)).copyToArray(
              bulbMats,
              bulbMats.length,
            );
            const col = FESTIVE_COLORS[bulbIdx++ % FESTIVE_COLORS.length]!;
            bulbCols.push(col[0], col[1], col[2], 1.0);
          }
        }
        accum += 44;
      }
      accum -= segLen;
    }
  }

  // Place tall decorated Christmas trees near Gera's major stops (offset 11.5 m clear of tracks)
  const majorNeedles = ['Heinrichstraße', 'Sorge/Markt', 'Hauptbahnhof', 'Bieblach-Ost', 'Lusan/Zeulsdorf', 'Zwötzen', 'Untermhaus'];
  const placedTreeStops = new Set<string>();
  for (const st of trackGraph.getAllStops()) {
    const matched = majorNeedles.find((n) => st.name.toLowerCase().includes(n.toLowerCase()));
    if (!matched || placedTreeStops.has(matched)) continue;
    placedTreeStops.add(matched);

    const tx = st.x + 11.5;
    const tz = st.z + 9.5;
    const ty = elevationGrid.sampleLocalY(tx, tz);
    Matrix.Compose(unitScale, idRot, new Vector3(tx, ty, tz)).copyToArray(treeMats, treeMats.length);
    Matrix.Compose(unitScale, idRot, new Vector3(tx, ty + 0.7, tz)).copyToArray(
      trunkMats,
      trunkMats.length,
    );
    // Golden star topper at top of Christmas tree (+7.35 m)
    Matrix.Compose(new Vector3(1.25, 1.25, 1.25), idRot, new Vector3(tx, ty + 7.35, tz)).copyToArray(
      starMats,
      starMats.length,
    );

    // 18 glowing baubles spiraling around the Christmas tree
    for (let k = 0; k < 18; k++) {
      const t = k / 17;
      const angle = k * 2.15;
      const h = 1.6 + t * 5.0;
      const r = (1 - t * 0.78) * 1.95;
      const bx = tx + Math.cos(angle) * r;
      const bz = tz + Math.sin(angle) * r;
      Matrix.Compose(new Vector3(1.15, 1.15, 1.15), idRot, new Vector3(bx, ty + h, bz)).copyToArray(
        bulbMats,
        bulbMats.length,
      );
      const col = FESTIVE_COLORS[k % FESTIVE_COLORS.length]!;
      bulbCols.push(col[0], col[1], col[2], 1.0);
    }
  }

  if (garlandMats.length > 0) {
    garlandBarMesh.thinInstanceSetBuffer('matrix', new Float32Array(garlandMats), 16, true);
  }
  if (bulbMats.length > 0) {
    bulbMesh.thinInstanceSetBuffer('matrix', new Float32Array(bulbMats), 16, true);
    bulbMesh.thinInstanceSetBuffer('color', new Float32Array(bulbCols), 4, true);
  }
  if (starMats.length > 0) {
    starMesh.thinInstanceSetBuffer('matrix', new Float32Array(starMats), 16, true);
  }
  if (treeMats.length > 0) {
    xmasTreeMesh.thinInstanceSetBuffer('matrix', new Float32Array(treeMats), 16, true);
    xmasTrunkMesh.thinInstanceSetBuffer('matrix', new Float32Array(trunkMats), 16, true);
  }

  let mode: WeatherHolidayMode = 'clear';
  let elapsed = 0;
  const tmpMat = new Matrix();
  const tmpPos = new Vector3();
  const tmpScale = new Vector3();
  const rainTiltRot = Quaternion.RotationYawPitchRoll(0, 0.08, -0.1);

  const syncVisibility = (): void => {
    const isRain = mode === 'rain';
    const isXmas = mode === 'christmas';
    rainMesh.isVisible = isRain;
    snowMesh.isVisible = isXmas;
    garlandBarMesh.isVisible = isXmas && garlandMats.length > 0;
    bulbMesh.isVisible = isXmas && bulbMats.length > 0;
    starMesh.isVisible = isXmas && starMats.length > 0;
    xmasTreeMesh.isVisible = isXmas && treeMats.length > 0;
    xmasTrunkMesh.isVisible = isXmas && trunkMats.length > 0;
  };

  const wrapAround = (val: number, center: number, halfSpan: number): number => {
    const span = halfSpan * 2;
    let d = val - center;
    d = (((d + halfSpan) % span) + span) % span - halfSpan;
    return center + d;
  };

  return {
    getMode: () => mode,
    setMode: (nextMode: WeatherHolidayMode) => {
      if (mode === nextMode) return;
      mode = nextMode;
      syncVisibility();
    },
    update: (camX: number, camY: number, camZ: number, deltaSeconds: number, nightBlend: number) => {
      if (mode === 'clear') return;
      const dt = Math.max(0, Math.min(0.1, deltaSeconds));
      elapsed += dt;

      const baseY = Math.max(camY - 6, elevationGrid.sampleLocalY(camX, camZ) - 1);

      if (mode === 'rain') {
        rainMat.alpha = 0.36 + nightBlend * 0.16;
        for (let i = 0; i < RAIN_COUNT; i++) {
          const s = rainSeeds[i]!;
          const px = wrapAround(s.ox + elapsed * 2.2, camX, VOLUME_HALF_XZ);
          const pz = wrapAround(s.oz + elapsed * 1.1, camZ, VOLUME_HALF_XZ);
          const py =
            baseY +
            ((((s.oy - elapsed * s.speed) % VOLUME_HEIGHT) + VOLUME_HEIGHT) % VOLUME_HEIGHT);
          tmpScale.set(1, s.scale, 1);
          tmpPos.set(px, py, pz);
          Matrix.ComposeToRef(tmpScale, rainTiltRot, tmpPos, tmpMat);
          tmpMat.copyToArray(rainBuf, i * 16);
        }
        rainMesh.thinInstanceSetBuffer('matrix', rainBuf, 16, false);
      } else if (mode === 'christmas') {
        // Gentle festive twinkle on fairy lights & stars
        const twinkle = 0.88 + 0.14 * Math.sin(elapsed * 3.8);
        bulbMat.emissiveColor.set(twinkle, twinkle * 0.94, twinkle * 0.72);
        starMat.emissiveColor.set(1.0 * twinkle, 0.86 * twinkle, 0.32 * twinkle);

        for (let i = 0; i < SNOW_COUNT; i++) {
          const s = snowSeeds[i]!;
          const driftX = Math.sin(elapsed * 1.1 + s.phase) * 2.4;
          const driftZ = Math.cos(elapsed * 0.9 + s.phase) * 2.4;
          const px = wrapAround(s.ox + driftX + elapsed * 0.6, camX, VOLUME_HALF_XZ);
          const pz = wrapAround(s.oz + driftZ, camZ, VOLUME_HALF_XZ);
          const py =
            baseY +
            ((((s.oy - elapsed * s.speed) % VOLUME_HEIGHT) + VOLUME_HEIGHT) % VOLUME_HEIGHT);
          tmpScale.set(s.scale, s.scale, s.scale);
          tmpPos.set(px, py, pz);
          Matrix.ComposeToRef(tmpScale, idRot, tmpPos, tmpMat);
          tmpMat.copyToArray(snowBuf, i * 16);
        }
        snowMesh.thinInstanceSetBuffer('matrix', snowBuf, 16, false);
      }
    },
    dispose: () => {
      for (const m of meshes) m.dispose();
      for (const mat of materials) mat.dispose();
    },
  };
}
