import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TrackGraph } from '../track/trackGraph';
import type { ElevationGrid } from '../world/elevationGrid';

export interface StreetLampRig {
  readonly lampCount: number;
  readonly setNightBlend: (nightBlend: number) => void;
  readonly dispose: () => void;
}

export interface StreetLampPlacement {
  readonly poleX: number;
  readonly poleY: number;
  readonly poleZ: number;
  /** Direction vector pointing from the sidewalk pole inward toward the street */
  readonly armDirX: number;
  readonly armDirZ: number;
  readonly yawRad: number;
}

function createSoftLampGlowTexture(name: string, scene: Scene, warmCore: string, warmMid: string): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 128, height: 128 }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 128, 128);
  const grad = ctx.createRadialGradient(64, 64, 3, 64, 64, 62);
  grad.addColorStop(0, warmCore);
  grad.addColorStop(0.42, warmMid);
  grad.addColorStop(1, 'rgba(255, 180, 75, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  tex.update(false);
  return tex;
}

export function computeStreetLampPlacements(
  trackGraph: TrackGraph,
  elevationGrid: ElevationGrid,
): StreetLampPlacement[] {
  const placements: StreetLampPlacement[] = [];
  const occupiedCells = new Set<string>();
  const CELL_METERS = 11;
  const LAMP_SPACING_METERS = 18;
  const CURB_OFFSET_METERS = 6.0;

  const stops = trackGraph.getAllStops();
  let sideToggle = 0;

  const tryPlace = (x: number, z: number, armDirX: number, armDirZ: number): void => {
    const cx = Math.round(x / CELL_METERS);
    const cz = Math.round(z / CELL_METERS);
    // Check 3x3 neighborhood to prevent duplicate poles on parallel double-track corridors
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (occupiedCells.has(`${cx + dx}_${cz + dz}`)) {
          return;
        }
      }
    }
    // Keep poles neatly outside tram stop canopies & platform boarding zones
    for (const st of stops) {
      if (Math.hypot(x - st.x, z - st.z) < 10.5) {
        return;
      }
    }

    occupiedCells.add(`${cx}_${cz}`);
    placements.push({
      poleX: x,
      poleY: elevationGrid.sampleLocalY(x, z),
      poleZ: z,
      armDirX,
      armDirZ,
      yawRad: Math.atan2(armDirX, armDirZ),
    });
  };

  for (const seg of trackGraph.getAllSegments()) {
    const pts = seg.points;
    let accum = 10;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i]!;
      const az = pts[i + 1]!;
      const bx = pts[i + 2]!;
      const bz = pts[i + 3]!;
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 0.5) continue;

      const dirX = (bx - ax) / segLen;
      const dirZ = (bz - az) / segLen;
      // Right-hand lateral normal
      const rightX = dirZ;
      const rightZ = -dirX;

      while (accum <= segLen) {
        const frac = accum / segLen;
        const px = ax + (bx - ax) * frac;
        const pz = az + (bz - az) * frac;
        const side = sideToggle % 2 === 0 ? 1 : -1;
        sideToggle++;

        const poleX = px + rightX * side * CURB_OFFSET_METERS;
        const poleZ = pz + rightZ * side * CURB_OFFSET_METERS;
        // Arm points back inward from curb toward the street
        const armDirX = -rightX * side;
        const armDirZ = -rightZ * side;

        tryPlace(poleX, poleZ, armDirX, armDirZ);
        accum += LAMP_SPACING_METERS;
      }
      accum -= segLen;
    }
  }

  return placements;
}

/**
 * Renders real 3D working street lamps (tapered steel poles, bracket arms, glowing LED
 * luminaire heads, overhead light halos, and feathered ground light pools) across Gera
 * using GPU ThinInstances (5 total draw calls), smoothly synced with Day / Night (N).
 */
export function createStreetLampRenderer(
  scene: Scene,
  trackGraph: TrackGraph,
  elevationGrid: ElevationGrid,
): StreetLampRig {
  const placements = computeStreetLampPlacements(trackGraph, elevationGrid);
  const count = placements.length;

  const poleMat = new StandardMaterial('gera_streetlamp_pole_mat', scene);
  poleMat.diffuseColor = new Color3(0.22, 0.24, 0.27);
  poleMat.specularColor = new Color3(0.18, 0.2, 0.22);

  const headMat = new StandardMaterial('gera_streetlamp_head_mat', scene);
  headMat.diffuseColor = new Color3(0.76, 0.78, 0.8);
  headMat.specularColor = new Color3(0.35, 0.35, 0.35);
  headMat.emissiveColor = Color3.Black();

  const poolTex = createSoftLampGlowTexture(
    'gera_streetlamp_pool_tex',
    scene,
    'rgba(255, 236, 178, 0.96)',
    'rgba(255, 198, 102, 0.56)',
  );
  const poolMat = new StandardMaterial('gera_streetlamp_pool_mat', scene);
  poolMat.diffuseTexture = poolTex;
  poolMat.emissiveTexture = poolTex;
  poolMat.emissiveColor = new Color3(1.15, 1.08, 0.92);
  poolMat.diffuseColor = Color3.Black();
  poolMat.specularColor = Color3.Black();
  poolMat.disableLighting = true;
  poolMat.useAlphaFromDiffuseTexture = true;
  poolMat.alphaMode = Constants.ALPHA_ADD;
  poolMat.alpha = 0;
  poolMat.backFaceCulling = false;
  poolMat.disableDepthWrite = true;

  const haloTex = createSoftLampGlowTexture(
    'gera_streetlamp_halo_tex',
    scene,
    'rgba(255, 250, 224, 1.0)',
    'rgba(255, 218, 134, 0.62)',
  );
  const haloMat = new StandardMaterial('gera_streetlamp_halo_mat', scene);
  haloMat.diffuseTexture = haloTex;
  haloMat.emissiveTexture = haloTex;
  haloMat.emissiveColor = new Color3(1.2, 1.12, 0.95);
  haloMat.diffuseColor = Color3.Black();
  haloMat.specularColor = Color3.Black();
  haloMat.disableLighting = true;
  haloMat.useAlphaFromDiffuseTexture = true;
  haloMat.alphaMode = Constants.ALPHA_ADD;
  haloMat.alpha = 0;
  haloMat.backFaceCulling = false;
  haloMat.disableDepthWrite = true;

  // Silky smooth volumetric downward light cone texture (soft airy falloff with zero harsh seams)
  const coneTex = new DynamicTexture('gera_streetlamp_cone_tex', { width: 32, height: 128 }, scene, false);
  coneTex.hasAlpha = true;
  {
    const cctx = coneTex.getContext();
    cctx.clearRect(0, 0, 32, 128);
    const cgrad = cctx.createLinearGradient(0, 0, 0, 128);
    cgrad.addColorStop(0.0, 'rgba(255, 240, 195, 0.0)');
    cgrad.addColorStop(0.12, 'rgba(255, 236, 182, 0.22)');
    cgrad.addColorStop(0.45, 'rgba(255, 212, 132, 0.11)');
    cgrad.addColorStop(0.78, 'rgba(255, 198, 108, 0.035)');
    cgrad.addColorStop(1.0, 'rgba(255, 190, 90, 0.0)');
    cctx.fillStyle = cgrad;
    cctx.fillRect(0, 0, 32, 128);
    coneTex.update(false);
  }
  const coneMat = new StandardMaterial('gera_streetlamp_cone_mat', scene);
  coneMat.diffuseTexture = coneTex;
  coneMat.emissiveTexture = coneTex;
  coneMat.emissiveColor = new Color3(1.0, 0.93, 0.76);
  coneMat.diffuseColor = Color3.Black();
  coneMat.specularColor = Color3.Black();
  coneMat.disableLighting = true;
  coneMat.useAlphaFromDiffuseTexture = true;
  coneMat.alphaMode = Constants.ALPHA_ADD;
  coneMat.alpha = 0;
  coneMat.backFaceCulling = false;
  coneMat.disableDepthWrite = true;

  const POLE_H = 6.2;
  const ARM_LEN = 1.55;

  const poleMesh = CreateCylinder(
    'gera_working_streetlamp_poles',
    { height: POLE_H, diameterTop: 0.12, diameterBottom: 0.22, tessellation: 6 },
    scene,
  );
  poleMesh.material = poleMat;
  poleMesh.isPickable = false;

  const armMesh = CreateBox(
    'gera_working_streetlamp_arms',
    { width: 0.1, height: 0.1, depth: ARM_LEN },
    scene,
  );
  armMesh.material = poleMat;
  armMesh.isPickable = false;

  const headMesh = CreateBox(
    'gera_working_streetlamp_heads',
    { width: 0.34, height: 0.18, depth: 0.62 },
    scene,
  );
  headMesh.material = headMat;
  headMesh.isPickable = false;

  const haloMesh = CreateGround(
    'gera_working_streetlamp_halos',
    { width: 4.2, height: 4.2, subdivisions: 1 },
    scene,
  );
  haloMesh.material = haloMat;
  haloMesh.isPickable = false;
  haloMesh.isVisible = false;

  const CONE_H = 5.6;
  const coneMesh = CreateCylinder(
    'gera_working_streetlamp_cones',
    { height: CONE_H, diameterTop: 0.85, diameterBottom: 10.6, tessellation: 24, hasRings: false },
    scene,
  );
  coneMesh.material = coneMat;
  coneMesh.isPickable = false;
  coneMesh.isVisible = false;

  const poolMesh = CreateGround(
    'gera_working_streetlamp_pools',
    { width: 28.0, height: 28.0, subdivisions: 1 },
    scene,
  );
  poolMesh.material = poolMat;
  poolMesh.isPickable = false;
  poolMesh.isVisible = false;

  const meshes: Mesh[] = [poleMesh, armMesh, headMesh, haloMesh, coneMesh, poolMesh];

  if (count > 0) {
    const poleBuf = new Float32Array(count * 16);
    const armBuf = new Float32Array(count * 16);
    const headBuf = new Float32Array(count * 16);
    const haloBuf = new Float32Array(count * 16);
    const coneBuf = new Float32Array(count * 16);
    const poolBuf = new Float32Array(count * 16);
    const unitScale = new Vector3(1, 1, 1);

    for (let i = 0; i < count; i++) {
      const p = placements[i]!;
      const rot = Quaternion.RotationYawPitchRoll(p.yawRad, 0, 0);

      Matrix.Compose(unitScale, rot, new Vector3(p.poleX, p.poleY + POLE_H * 0.5, p.poleZ)).copyToArray(
        poleBuf,
        i * 16,
      );

      const armCenterX = p.poleX + p.armDirX * (ARM_LEN * 0.5);
      const armCenterZ = p.poleZ + p.armDirZ * (ARM_LEN * 0.5);
      Matrix.Compose(
        unitScale,
        rot,
        new Vector3(armCenterX, p.poleY + POLE_H - 0.12, armCenterZ),
      ).copyToArray(armBuf, i * 16);

      const lampX = p.poleX + p.armDirX * ARM_LEN;
      const lampZ = p.poleZ + p.armDirZ * ARM_LEN;
      Matrix.Compose(
        unitScale,
        rot,
        new Vector3(lampX, p.poleY + POLE_H - 0.2, lampZ),
      ).copyToArray(headBuf, i * 16);

      Matrix.Compose(
        unitScale,
        Quaternion.Identity(),
        new Vector3(lampX, p.poleY + POLE_H - 0.34, lampZ),
      ).copyToArray(haloBuf, i * 16);

      const groundAtLampY = elevationGrid.sampleLocalY(lampX, lampZ);
      Matrix.Compose(
        unitScale,
        Quaternion.Identity(),
        new Vector3(lampX, p.poleY + POLE_H - 0.28 - CONE_H * 0.5, lampZ),
      ).copyToArray(coneBuf, i * 16);

      Matrix.Compose(
        unitScale,
        Quaternion.Identity(),
        new Vector3(lampX, groundAtLampY + 0.36, lampZ),
      ).copyToArray(poolBuf, i * 16);
    }

    poleMesh.thinInstanceSetBuffer('matrix', poleBuf, 16, true);
    armMesh.thinInstanceSetBuffer('matrix', armBuf, 16, true);
    headMesh.thinInstanceSetBuffer('matrix', headBuf, 16, true);
    haloMesh.thinInstanceSetBuffer('matrix', haloBuf, 16, true);
    coneMesh.thinInstanceSetBuffer('matrix', coneBuf, 16, true);
    poolMesh.thinInstanceSetBuffer('matrix', poolBuf, 16, true);
    for (const m of meshes) m.alwaysSelectAsActiveMesh = true;
  } else {
    for (const m of meshes) m.isVisible = false;
  }

  let lastBlend = -1;

  return {
    lampCount: count,
    setNightBlend: (blend: number) => {
      const t = Math.max(0, Math.min(1, blend));
      if (Math.abs(t - lastBlend) < 0.002) return;
      lastBlend = t;

      // Smoothly illuminate the 3D lantern head bulb from off -> bright warm sodium/LED glow
      headMat.emissiveColor.set(1.15 * t, 0.98 * t, 0.68 * t);
      const showGlows = count > 0 && t > 0.02;
      haloMesh.isVisible = showGlows;
      coneMesh.isVisible = showGlows;
      poolMesh.isVisible = showGlows;
      haloMat.alpha = t * 0.9;
      coneMat.alpha = t * 0.36;
      poolMat.alpha = t * 0.72;
    },
    dispose: () => {
      for (const m of meshes) m.dispose();
      poleMat.dispose();
      headMat.dispose();
      poolMat.dispose();
      haloMat.dispose();
      coneMat.dispose();
      poolTex.dispose();
      haloTex.dispose();
      coneTex.dispose();
    },
  };
}
