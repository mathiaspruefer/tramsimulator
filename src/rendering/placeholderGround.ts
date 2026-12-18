import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { LightingController } from './lightingController';

export interface PlaceholderGroundRig {
  readonly dispose: () => void;
}

/**
 * [Placeholder] Builds a single 500 m x 500 m default-tile reference ground grid
 * plus a minimal compass/lighting verification fixture so M1 camera rotations,
 * zoom levels, shadows, and Day/Night mode can be visually verified.
 * Contains NO Gera geographic data, roads, or buildings.
 */
export function createPlaceholderGroundRig(
  scene: Scene,
  lighting: LightingController,
  tileSizeMeters = 500,
): PlaceholderGroundRig {
  const meshes: AbstractMesh[] = [];
  const materials: StandardMaterial[] = [];
  const textures: DynamicTexture[] = [];

  // 1. Procedural 500 m x 500 m metric grid texture (50 m major / 10 m minor cells)
  const texSize = 1024;
  const gridTexture = new DynamicTexture('m1_placeholder_grid_tex', texSize, scene, true);
  textures.push(gridTexture);
  const ctx = gridTexture.getContext() as unknown as CanvasRenderingContext2D;

  // Warm muted parchment-olive classic RTS ground tone
  ctx.fillStyle = '#6f745c';
  ctx.fillRect(0, 0, texSize, texSize);

  const minorCells = 50; // 10 m per minor cell across 500 m
  const majorEvery = 5; // 50 m per major cell
  const stepPx = texSize / minorCells;

  for (let i = 0; i <= minorCells; i++) {
    const pos = Math.round(i * stepPx) + 0.5;
    const isMajor = i % majorEvery === 0;
    ctx.strokeStyle = isMajor ? 'rgba(235, 224, 196, 0.34)' : 'rgba(42, 46, 36, 0.24)';
    ctx.lineWidth = isMajor ? 2 : 1;

    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, texSize);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(texSize, pos);
    ctx.stroke();
  }

  // Highlight tile center crosshairs (+X East / +Z North)
  const half = texSize / 2;
  ctx.strokeStyle = 'rgba(220, 178, 102, 0.65)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(half, 0);
  ctx.lineTo(half, texSize);
  ctx.moveTo(0, half);
  ctx.lineTo(texSize, half);
  ctx.stroke();

  // Subtle tile perimeter border
  ctx.strokeStyle = 'rgba(210, 155, 76, 0.8)';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, texSize - 8, texSize - 8);

  // Cardinal labels painted onto the ground texture (+Z = North at top of canvas)
  ctx.fillStyle = 'rgba(245, 232, 199, 0.85)';
  ctx.font = 'bold 40px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N (+Z)', half, 48);
  ctx.fillText('S (-Z)', half, texSize - 48);
  ctx.fillText('E (+X)', texSize - 76, half);
  ctx.fillText('W (-X)', 76, half);

  gridTexture.update();
  gridTexture.anisotropicFilteringLevel = 8;

  const ground = CreateGround(
    'm1_placeholder_tile_ground',
    { width: tileSizeMeters, height: tileSizeMeters, subdivisions: 2 },
    scene,
  );
  ground.receiveShadows = true;
  meshes.push(ground);

  const groundMat = new StandardMaterial('m1_placeholder_tile_mat', scene);
  groundMat.diffuseTexture = gridTexture;
  groundMat.specularColor = new Color3(0.04, 0.04, 0.04);
  ground.material = groundMat;
  materials.push(groundMat);

  // 2. Minimal central reference plinth + north pointer so all 4 rotations are immediately unmistakable
  const plinth = CreateBox(
    'm1_placeholder_ref_block',
    { width: 16, height: 10, depth: 12 },
    scene,
  );
  plinth.position.set(-14, 5, 10);
  plinth.receiveShadows = true;
  meshes.push(plinth);

  const plinthMat = new StandardMaterial('m1_placeholder_ref_block_mat', scene);
  plinthMat.diffuseColor = new Color3(0.76, 0.67, 0.56);
  plinthMat.specularColor = new Color3(0.08, 0.08, 0.08);
  plinth.material = plinthMat;
  materials.push(plinthMat);
  lighting.registerShadowCaster(plinth);

  // Stylized pitched roof cap on placeholder reference block
  const roof = CreateBox(
    'm1_placeholder_ref_roof',
    { width: 17.2, height: 2.2, depth: 13.2 },
    scene,
  );
  roof.position.set(-14, 11.1, 10);
  meshes.push(roof);

  const roofMat = new StandardMaterial('m1_placeholder_ref_roof_mat', scene);
  roofMat.diffuseColor = new Color3(0.58, 0.27, 0.2);
  roofMat.specularColor = new Color3(0.06, 0.06, 0.06);
  roof.material = roofMat;
  materials.push(roofMat);
  lighting.registerShadowCaster(roof);

  // Night-emissive window band on placeholder block (verifies Day/Night window illumination)
  const windowBand = CreateBox(
    'm1_placeholder_ref_windows',
    { width: 16.2, height: 2.2, depth: 12.2 },
    scene,
  );
  windowBand.position.set(-14, 6.2, 10);
  meshes.push(windowBand);

  const windowMat = new StandardMaterial('m1_placeholder_ref_windows_mat', scene);
  windowMat.diffuseColor = new Color3(0.24, 0.28, 0.34);
  windowMat.specularColor = new Color3(0.15, 0.15, 0.15);
  windowBand.material = windowMat;
  materials.push(windowMat);
  lighting.registerNightEmissive({
    material: windowMat,
    nightEmissiveColor: new Color3(0.95, 0.78, 0.42),
  });

  // 3. Minimal placeholder lamp post + warm ground light pool (verifies WebGL2-friendly night lighting)
  const lampPole = CreateCylinder(
    'm1_placeholder_lamp_pole',
    { height: 7, diameterTop: 0.25, diameterBottom: 0.35, tessellation: 10 },
    scene,
  );
  lampPole.position.set(10, 3.5, 6);
  meshes.push(lampPole);

  const poleMat = new StandardMaterial('m1_placeholder_lamp_pole_mat', scene);
  poleMat.diffuseColor = new Color3(0.22, 0.24, 0.25);
  lampPole.material = poleMat;
  materials.push(poleMat);
  lighting.registerShadowCaster(lampPole);

  const lampBulb = CreateBox('m1_placeholder_lamp_bulb', { size: 0.9 }, scene);
  lampBulb.position.set(10, 7.2, 6);
  meshes.push(lampBulb);

  const bulbMat = new StandardMaterial('m1_placeholder_lamp_bulb_mat', scene);
  bulbMat.diffuseColor = new Color3(0.85, 0.82, 0.72);
  lampBulb.material = bulbMat;
  materials.push(bulbMat);
  lighting.registerNightEmissive({
    material: bulbMat,
    nightEmissiveColor: new Color3(1.0, 0.86, 0.5),
  });

  const lightPool = CreateDisc('m1_placeholder_lamp_pool', { radius: 8, tessellation: 24 }, scene);
  lightPool.rotation.x = Math.PI / 2;
  lightPool.position.set(10, 0.05, 6);
  meshes.push(lightPool);

  const poolMat = new StandardMaterial('m1_placeholder_lamp_pool_mat', scene);
  poolMat.diffuseColor = new Color3(0.1, 0.1, 0.08);
  poolMat.alpha = 0.22;
  poolMat.disableLighting = true;
  lightPool.material = poolMat;
  materials.push(poolMat);
  lighting.registerNightEmissive({
    material: poolMat,
    dayEmissiveColor: new Color3(0, 0, 0),
    nightEmissiveColor: new Color3(0.95, 0.76, 0.38),
  });

  // 4. North arrow marker at origin pointing along +Z
  const northBar = CreateBox('m1_placeholder_north_bar', { width: 1.4, height: 0.15, depth: 12 }, scene);
  northBar.position.set(0, 0.08, 6);
  meshes.push(northBar);

  const northMat = new StandardMaterial('m1_placeholder_north_mat', scene);
  northMat.diffuseColor = new Color3(0.82, 0.34, 0.22);
  northBar.material = northMat;
  materials.push(northMat);
  lighting.registerNightEmissive({
    material: northMat,
    dayEmissiveColor: new Color3(0.15, 0.05, 0.03),
    nightEmissiveColor: new Color3(0.55, 0.24, 0.14),
  });

  // Subtle compass axis tick along +X (East)
  const eastBar = CreateBox('m1_placeholder_east_bar', { width: 8, height: 0.12, depth: 1.0 }, scene);
  eastBar.position.set(4, 0.06, 0);
  meshes.push(eastBar);

  const eastMat = new StandardMaterial('m1_placeholder_east_mat', scene);
  eastMat.diffuseColor = new Color3(0.85, 0.72, 0.35);
  eastBar.material = eastMat;
  materials.push(eastMat);

  return {
    dispose: () => {
      for (const mesh of meshes) {
        mesh.dispose();
      }
      for (const material of materials) {
        material.dispose();
      }
      for (const texture of textures) {
        texture.dispose();
      }
    },
  };
}
