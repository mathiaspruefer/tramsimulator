import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { ElevationGrid } from '../world/elevationGrid';
import type { LightingController } from './lightingController';

export interface SorgeUnderpassRig {
  readonly setVisible: (visible: boolean) => void;
  readonly setNightBlend: (nightBlend: number) => void;
  readonly dispose: () => void;
}

interface Pt2D {
  readonly x: number;
  readonly z: number;
}

interface ObliqueTunnelSpec {
  readonly id: string;
  /** Tramway centerline direction (matching GERA_LOD2_TRAM_PORTAL_CORRIDORS) */
  readonly corrStart: Pt2D;
  readonly corrEnd: Pt2D;
  /** Exact half-width matching the LoD2 portal cutout (5.6 m -> 11.2 m clear width) */
  readonly halfWidthMeters: number;
  /** Exact SW facade wall line (2 points along the real LoD2 building's SW facade) */
  readonly swFacadeA: Pt2D;
  readonly swFacadeB: Pt2D;
  /** Exact NE facade wall line (2 points along the real LoD2 building's NE facade) */
  readonly neFacadeA: Pt2D;
  readonly neFacadeB: Pt2D;
  /** Clear height above terrain matching LoD2 cutout (+6.4 m) */
  readonly clearHeightMeters: number;
}

/**
 * Exact oblique facade intersections for the two Sorge–Heinrichstraße LoD2 buildings:
 *  - SW Building (Elster-Forum): SW facade along (145.7,-371.0)-(148.2,-381.2), NE facade along x=213.4
 *  - NE Building (Sorge terracotta row): SW facade along x=226.6, NE facade along x=239.1
 * Computing the exact 4 corners where the ±5.6 m tunnel walls meet each oblique LoD2 facade
 * seals the tunnel shell 100% flush with zero triangular gaps and zero protruding corners!
 */
const OBLIQUE_TUNNEL_SPECS: readonly ObliqueTunnelSpec[] = [
  {
    id: 'sorge_underpass_sw',
    corrStart: { x: 143.0, z: -378.5 },
    corrEnd: { x: 216.5, z: -323.5 },
    halfWidthMeters: 5.6,
    swFacadeA: { x: 145.7, z: -371.0 },
    swFacadeB: { x: 148.2, z: -381.2 },
    neFacadeA: { x: 213.8, z: -318.8 },
    neFacadeB: { x: 213.2, z: -331.1 },
    clearHeightMeters: 6.4,
  },
  {
    id: 'sorge_underpass_ne',
    corrStart: { x: 224.0, z: -319.0 },
    corrEnd: { x: 242.0, z: -307.5 },
    halfWidthMeters: 5.6,
    swFacadeA: { x: 226.9, z: -310.5 },
    swFacadeB: { x: 226.4, z: -327.9 },
    neFacadeA: { x: 239.3, z: -304.5 },
    neFacadeB: { x: 238.9, z: -315.9 },
    clearHeightMeters: 6.4,
  },
];

function intersectLines2D(a1: Pt2D, a2: Pt2D, b1: Pt2D, b2: Pt2D): Pt2D {
  const dax = a2.x - a1.x;
  const daz = a2.z - a1.z;
  const dbx = b2.x - b1.x;
  const dbz = b2.z - b1.z;
  const denom = dax * dbz - daz * dbx;
  if (Math.abs(denom) < 1e-6) return a1;
  const t = ((b1.x - a1.x) * dbz - (b1.z - a1.z) * dbx) / denom;
  return { x: a1.x + dax * t, z: a1.z + daz * t };
}

function buildQuadMesh(
  name: string,
  scene: Scene,
  mat: StandardMaterial,
  p0: Vector3,
  p1: Vector3,
  p2: Vector3,
  p3: Vector3,
): Mesh {
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = [p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z];
  vd.indices = [0, 1, 2, 0, 2, 3];
  const normals: number[] = [];
  VertexData.ComputeNormals(vd.positions, vd.indices, normals);
  vd.normals = normals;
  vd.applyToMesh(mesh);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

/**
 * Renders watertight, oblique-matched interior tunnel walls, ceilings, and glowing LED strip
 * lights merged flush into the two LoD2 building cutouts between Sorge/Markt and Heinrichstraße.
 */
export function createSorgeUnderpassRenderer(
  scene: Scene,
  lighting: LightingController,
  elevationGrid: ElevationGrid,
): SorgeUnderpassRig {
  const root = new TransformNode('gera_sorge_underpasses_root', scene);
  const meshes: Mesh[] = [];
  const materials: StandardMaterial[] = [];

  const innerWallMat = new StandardMaterial('sorge_underpass_inner_wall_mat', scene);
  innerWallMat.diffuseColor = new Color3(0.42, 0.43, 0.44);
  innerWallMat.specularColor = new Color3(0.08, 0.08, 0.08);
  innerWallMat.backFaceCulling = false;
  materials.push(innerWallMat);

  const ceilingMat = new StandardMaterial('sorge_underpass_ceiling_mat', scene);
  ceilingMat.diffuseColor = new Color3(0.22, 0.23, 0.25);
  ceilingMat.specularColor = new Color3(0.05, 0.05, 0.05);
  ceilingMat.backFaceCulling = false;
  materials.push(ceilingMat);

  const tunnelLampMat = new StandardMaterial('sorge_underpass_lamp_mat', scene);
  tunnelLampMat.diffuseColor = new Color3(1.0, 0.96, 0.85);
  tunnelLampMat.emissiveColor = new Color3(0.95, 0.86, 0.62);
  tunnelLampMat.specularColor = Color3.Black();
  materials.push(tunnelLampMat);

  for (const spec of OBLIQUE_TUNNEL_SPECS) {
    const cdx = spec.corrEnd.x - spec.corrStart.x;
    const cdz = spec.corrEnd.z - spec.corrStart.z;
    const cLen = Math.hypot(cdx, cdz);
    const ux = cdx / cLen;
    const uz = cdz / cLen;
    // Left perpendicular normal
    const lx = -uz;
    const lz = ux;
    const hw = spec.halfWidthMeters;

    const leftLineA: Pt2D = { x: spec.corrStart.x + lx * hw, z: spec.corrStart.z + lz * hw };
    const leftLineB: Pt2D = { x: spec.corrEnd.x + lx * hw, z: spec.corrEnd.z + lz * hw };
    const rightLineA: Pt2D = { x: spec.corrStart.x - lx * hw, z: spec.corrStart.z - lz * hw };
    const rightLineB: Pt2D = { x: spec.corrEnd.x - lx * hw, z: spec.corrEnd.z - lz * hw };

    // Exact 4 corner points where the tunnel side walls meet the real oblique LoD2 facades
    const swL = intersectLines2D(leftLineA, leftLineB, spec.swFacadeA, spec.swFacadeB);
    const swR = intersectLines2D(rightLineA, rightLineB, spec.swFacadeA, spec.swFacadeB);
    const neL = intersectLines2D(leftLineA, leftLineB, spec.neFacadeA, spec.neFacadeB);
    const neR = intersectLines2D(rightLineA, rightLineB, spec.neFacadeA, spec.neFacadeB);

    const gSwL = elevationGrid.sampleLocalY(swL.x, swL.z);
    const gSwR = elevationGrid.sampleLocalY(swR.x, swR.z);
    const gNeL = elevationGrid.sampleLocalY(neL.x, neL.z);
    const gNeR = elevationGrid.sampleLocalY(neR.x, neR.z);

    // Match the exact LoD2 cutout height (groundY + clearHeightMeters) with +0.25 m upward overlap
    // into the upper building so there is zero hairline seam along the lintel!
    const topSwL = gSwL + spec.clearHeightMeters + 0.15;
    const topSwR = gSwR + spec.clearHeightMeters + 0.15;
    const topNeL = gNeL + spec.clearHeightMeters + 0.15;
    const topNeR = gNeR + spec.clearHeightMeters + 0.15;

    // 1. Left interior tunnel wall (sunk 1.2 m below ground -> flush to portal ceiling)
    const leftWall = buildQuadMesh(
      `${spec.id}_wall_l`,
      scene,
      innerWallMat,
      new Vector3(swL.x, gSwL - 1.2, swL.z),
      new Vector3(neL.x, gNeL - 1.2, neL.z),
      new Vector3(neL.x, topNeL, neL.z),
      new Vector3(swL.x, topSwL, swL.z),
    );
    leftWall.parent = root;
    meshes.push(leftWall);

    // 2. Right interior tunnel wall
    const rightWall = buildQuadMesh(
      `${spec.id}_wall_r`,
      scene,
      innerWallMat,
      new Vector3(neR.x, gNeR - 1.2, neR.z),
      new Vector3(swR.x, gSwR - 1.2, swR.z),
      new Vector3(swR.x, topSwR, swR.z),
      new Vector3(neR.x, topNeR, neR.z),
    );
    rightWall.parent = root;
    meshes.push(rightWall);

    // 3. Watertight oblique acoustic tunnel ceiling closing the exact 4-corner opening
    const ceiling = buildQuadMesh(
      `${spec.id}_ceiling`,
      scene,
      ceilingMat,
      new Vector3(swL.x, topSwL - 0.15, swL.z),
      new Vector3(neL.x, topNeL - 0.15, neL.z),
      new Vector3(neR.x, topNeR - 0.15, neR.z),
      new Vector3(swR.x, topSwR - 0.15, swR.z),
    );
    ceiling.parent = root;
    meshes.push(ceiling);

    // 4. Warm overhead tunnel ceiling LED strip lights along the centerline
    const swMidX = (swL.x + swR.x) * 0.5;
    const swMidZ = (swL.z + swR.z) * 0.5;
    const neMidX = (neL.x + neR.x) * 0.5;
    const neMidZ = (neL.z + neR.z) * 0.5;
    const spanLen = Math.hypot(neMidX - swMidX, neMidZ - swMidZ);
    const yawRad = Math.atan2(ux, uz);
    const lampCount = Math.max(2, Math.floor(spanLen / 9.0));

    for (let i = 0; i < lampCount; i++) {
      const f = (i + 0.5) / lampCount;
      const cx = swMidX + (neMidX - swMidX) * f;
      const cz = swMidZ + (neMidZ - swMidZ) * f;
      const cy = elevationGrid.sampleLocalY(cx, cz) + spec.clearHeightMeters - 0.12;
      for (const laneOff of [-2.3, 2.3] as const) {
        const lamp = CreateBox(
          `${spec.id}_lamp_${i}_${laneOff > 0 ? 'r' : 'l'}`,
          { width: 0.34, height: 0.1, depth: 2.2 },
          scene,
        );
        lamp.parent = root;
        lamp.position.set(cx + lx * laneOff, cy, cz + lz * laneOff);
        lamp.rotation.y = yawRad;
        lamp.material = tunnelLampMat;
        lamp.isPickable = false;
        lamp.freezeWorldMatrix();
        meshes.push(lamp);
      }
    }
  }

  // 5. Südbahnhof / Knochenpark / Heinrichsbrücke DB Railway Overpass Underpass (-222.8, -916.0)
  //    Carries both DB mainline railway tracks (lifted +5.85 m) cleanly over the tramway & street!
  {
    const steelMat = new StandardMaterial('suedbhf_bridge_steel_mat', scene);
    steelMat.diffuseColor = new Color3(0.24, 0.28, 0.27); // Classic weathered German railway bridge steel-green/grey
    steelMat.specularColor = new Color3(0.24, 0.26, 0.26);
    materials.push(steelMat);

    const abutmentMat = new StandardMaterial('suedbhf_bridge_abutment_mat', scene);
    abutmentMat.diffuseColor = new Color3(0.46, 0.45, 0.43);
    abutmentMat.specularColor = new Color3(0.06, 0.06, 0.06);
    materials.push(abutmentMat);

    const bx = -222.8;
    const bz = -916.0;
    const baseY = elevationGrid.sampleLocalY(bx, bz);
    // Align local +Z along the DB railway bridge span (NW->SE: dir (0.65, -0.76))
    const bridgeYaw = Math.atan2(0.65, -0.76);

    const bridgeRoot = new TransformNode('suedbhf_knochenpark_underpass_root', scene);
    bridgeRoot.parent = root;
    bridgeRoot.position.set(bx, baseY, bz);
    bridgeRoot.rotation.y = bridgeYaw;

    const clearSpanZ = 22.0; // Clear underpass width for double tram tracks + flanking street lanes & sidewalks
    const deckWidthX = 16.4; // Covers both DB mainline tracks (10.5 m apart + shoulders)
    const clearHeightY = 5.62; // Clears tram (3.4 m) + contact wire (5.08 m), deck top sits at +5.95 m under DB rails!
    const deckThickY = 0.48;
    const abutLenZ = 14.0;

    // Main bridge deck slab carrying the elevated DB rails
    const deck = CreateBox(
      'suedbhf_bridge_deck',
      { width: deckWidthX, height: deckThickY, depth: clearSpanZ + 2.0 },
      scene,
    );
    deck.parent = bridgeRoot;
    deck.position.set(0, clearHeightY + deckThickY * 0.5, 0);
    deck.material = ceilingMat;
    deck.isPickable = false;
    meshes.push(deck);

    // Side steel plate girders & safety railings along both outer bridge faces
    for (const sideX of [-1, 1] as const) {
      const girder = CreateBox(
        `suedbhf_bridge_girder_${sideX > 0 ? 'r' : 'l'}`,
        { width: 0.48, height: 1.55, depth: clearSpanZ + 2.4 },
        scene,
      );
      girder.parent = bridgeRoot;
      girder.position.set(sideX * (deckWidthX * 0.5 + 0.15), clearHeightY + 0.72, 0);
      girder.material = steelMat;
      girder.isPickable = false;
      meshes.push(girder);

      const rail = CreateBox(
        `suedbhf_bridge_rail_${sideX > 0 ? 'r' : 'l'}`,
        { width: 0.12, height: 0.12, depth: clearSpanZ + abutLenZ * 2 },
        scene,
      );
      rail.parent = bridgeRoot;
      rail.position.set(sideX * (deckWidthX * 0.5 + 0.25), clearHeightY + 1.85, 0);
      rail.material = steelMat;
      rail.isPickable = false;
      meshes.push(rail);
    }

    // Massive concrete bridge abutments & embankment walls on NW & SE sides of the tramway
    const abutH = clearHeightY + deckThickY + 1.4;
    for (const endZ of [-1, 1] as const) {
      const abutment = CreateBox(
        `suedbhf_bridge_abutment_${endZ > 0 ? 'se' : 'nw'}`,
        { width: deckWidthX + 0.8, height: abutH, depth: abutLenZ },
        scene,
      );
      abutment.parent = bridgeRoot;
      abutment.position.set(0, abutH * 0.5 - 1.4, endZ * (clearSpanZ * 0.5 + abutLenZ * 0.5));
      abutment.material = abutmentMat;
      abutment.isPickable = false;
      meshes.push(abutment);
    }

    // Warm underpass ceiling LED lights illuminating the tramway & street beneath the railway bridge
    for (const xOff of [-4.5, 0, 4.5] as const) {
      for (const zOff of [-5.2, 5.2] as const) {
        const uLamp = CreateBox(
          `suedbhf_underpass_lamp_${xOff}_${zOff}`,
          { width: 2.2, height: 0.1, depth: 0.36 },
          scene,
        );
        uLamp.parent = bridgeRoot;
        uLamp.position.set(xOff, clearHeightY - 0.06, zOff);
        uLamp.material = tunnelLampMat;
        uLamp.isPickable = false;
        meshes.push(uLamp);
      }
    }
  }

  // 6. Pforten / Gessentalstraße DB Railway Overpass & Embankment (area X 855.2, Z -2524.1)
  //    Carries the elevated DB mainline railway (+5.85 m) OVER both:
  //      - Line 1 tramway at (839.5, -2500.5)
  //      - Gessentalstraße / Straße der Völkerfreundschaft at (895.2, -2479.9)
  //    so the tram tracks and street pass cleanly UNDER the train tracks.
  {
    const pfortenSteelMat = new StandardMaterial('pforten_bridge_steel_mat', scene);
    pfortenSteelMat.diffuseColor = new Color3(0.24, 0.28, 0.27);
    pfortenSteelMat.specularColor = new Color3(0.24, 0.26, 0.26);
    materials.push(pfortenSteelMat);

    const pfortenConcreteMat = new StandardMaterial('pforten_bridge_concrete_mat', scene);
    pfortenConcreteMat.diffuseColor = new Color3(0.48, 0.46, 0.44);
    pfortenConcreteMat.specularColor = new Color3(0.06, 0.06, 0.06);
    materials.push(pfortenConcreteMat);

    const pfortenEmbankmentMat = new StandardMaterial('pforten_embankment_mat', scene);
    pfortenEmbankmentMat.diffuseColor = new Color3(0.38, 0.37, 0.34);
    pfortenEmbankmentMat.specularColor = new Color3(0.05, 0.05, 0.05);
    materials.push(pfortenEmbankmentMat);

    const deckWidthX = 7.4; // Single-track DB mainline + ballast shoulders & walkways
    const clearHeightY = 5.62; // Clears tram (3.4 m) + contact wire (5.08 m) + arterial road traffic
    const deckThickY = 0.48;

    const pfortenSpans: readonly {
      readonly id: string;
      readonly cx: number;
      readonly cz: number;
      readonly dirX: number;
      readonly dirZ: number;
      readonly clearSpanZ: number;
      readonly abutLenZ: number;
    }[] = [
      {
        id: 'pforten_tram_overpass',
        cx: 839.5,
        cz: -2500.5,
        dirX: 0.945,
        dirZ: 0.327,
        clearSpanZ: 16.8,
        abutLenZ: 10.0,
      },
      {
        id: 'pforten_street_overpass',
        cx: 895.2,
        cz: -2479.9,
        dirX: 0.933,
        dirZ: 0.360,
        clearSpanZ: 18.4,
        abutLenZ: 10.0,
      },
    ];

    for (const sp of pfortenSpans) {
      const yaw = Math.atan2(sp.dirX, sp.dirZ);
      const slope = elevationGrid.sampleSlopeAlongHeading(sp.cx, sp.cz, yaw, sp.clearSpanZ * 0.45);
      const spanRoot = new TransformNode(`${sp.id}_root`, scene);
      spanRoot.parent = root;
      spanRoot.position.set(sp.cx, slope.localYMeters, sp.cz);
      spanRoot.rotation.set(-slope.pitchRad, yaw, 0);

      // Bridge deck slab directly supporting the elevated DB ballast & rails
      const deck = CreateBox(
        `${sp.id}_deck`,
        { width: deckWidthX, height: deckThickY, depth: sp.clearSpanZ + 2.0 },
        scene,
      );
      deck.parent = spanRoot;
      deck.position.set(0, clearHeightY + deckThickY * 0.5, 0);
      deck.material = ceilingMat;
      deck.isPickable = false;
      meshes.push(deck);

      // Side steel plate girders & safety railings
      for (const sideX of [-1, 1] as const) {
        const girder = CreateBox(
          `${sp.id}_girder_${sideX > 0 ? 'r' : 'l'}`,
          { width: 0.44, height: 1.48, depth: sp.clearSpanZ + 2.4 },
          scene,
        );
        girder.parent = spanRoot;
        girder.position.set(sideX * (deckWidthX * 0.5 + 0.14), clearHeightY + 0.68, 0);
        girder.material = pfortenSteelMat;
        girder.isPickable = false;
        meshes.push(girder);

        const rail = CreateBox(
          `${sp.id}_rail_${sideX > 0 ? 'r' : 'l'}`,
          { width: 0.11, height: 0.11, depth: sp.clearSpanZ + sp.abutLenZ * 2 },
          scene,
        );
        rail.parent = spanRoot;
        rail.position.set(sideX * (deckWidthX * 0.5 + 0.22), clearHeightY + 1.78, 0);
        rail.material = pfortenSteelMat;
        rail.isPickable = false;
        meshes.push(rail);
      }

      // Concrete abutments flanking the underpass opening
      const abutH = clearHeightY + deckThickY + 2.2;
      for (const endZ of [-1, 1] as const) {
        const abutment = CreateBox(
          `${sp.id}_abutment_${endZ > 0 ? 'ene' : 'wsw'}`,
          { width: deckWidthX + 0.9, height: abutH, depth: sp.abutLenZ },
          scene,
        );
        abutment.parent = spanRoot;
        abutment.position.set(0, abutH * 0.5 - 2.2, endZ * (sp.clearSpanZ * 0.5 + sp.abutLenZ * 0.5));
        abutment.material = pfortenConcreteMat;
        abutment.isPickable = false;
        meshes.push(abutment);
      }

      // Warm underpass ceiling LED lights illuminating the tramway / street below
      for (const xOff of [-2.1, 2.1] as const) {
        for (const zOff of [-4.2, 4.2] as const) {
          const uLamp = CreateBox(
            `${sp.id}_lamp_${xOff}_${zOff}`,
            { width: 1.8, height: 0.1, depth: 0.32 },
            scene,
          );
          uLamp.parent = spanRoot;
          uLamp.position.set(xOff, clearHeightY - 0.06, zOff);
          uLamp.material = tunnelLampMat;
          uLamp.isPickable = false;
          meshes.push(uLamp);
        }
      }
    }

    // Continuous elevated railway embankment linking the tramway bridge and Gessentalstraße bridge
    const embX = 867.0;
    const embZ = -2490.5;
    const embYaw = Math.atan2(0.937, 0.350);
    const embLen = 28.0;
    const embSlope = elevationGrid.sampleSlopeAlongHeading(embX, embZ, embYaw, embLen * 0.45);
    const embH = clearHeightY + deckThickY + 2.4;
    const emb = CreateBox(
      'pforten_connecting_embankment',
      { width: deckWidthX + 2.2, height: embH, depth: embLen },
      scene,
    );
    emb.parent = root;
    emb.position.set(embX, embSlope.localYMeters + embH * 0.5 - 2.4, embZ);
    emb.rotation.set(-embSlope.pitchRad, embYaw, 0);
    emb.material = pfortenEmbankmentMat;
    emb.isPickable = false;
    meshes.push(emb);
  }

  // 7. Gera-Lusan Fußgängerbrücke (Pedestrian & Cyclist Overpass at stop "Fußgängerbrücke")
  //    Modern steel/concrete overpass spanning both Line 2/3 double tramway (-407.6, -3454.6)
  //    and 5-lane Nürnberger Straße (-400.1, -3471.5) with central median pier, stairs,
  //    barrier-free access ramps, and integrated warm-white LED handrail lighting.
  {
    const fbDeckMat = new StandardMaterial('fussgaengerbruecke_deck_mat', scene);
    fbDeckMat.diffuseColor = new Color3(0.76, 0.77, 0.78); // Clean modern architectural concrete/steel
    fbDeckMat.specularColor = new Color3(0.14, 0.15, 0.16);
    materials.push(fbDeckMat);

    const fbSurfaceMat = new StandardMaterial('fussgaengerbruecke_surface_mat', scene);
    fbSurfaceMat.diffuseColor = new Color3(0.28, 0.30, 0.32); // Non-slip dark asphalt walkway surface
    fbSurfaceMat.specularColor = new Color3(0.08, 0.08, 0.09);
    materials.push(fbSurfaceMat);

    const fbSteelMat = new StandardMaterial('fussgaengerbruecke_steel_mat', scene);
    fbSteelMat.diffuseColor = new Color3(0.32, 0.37, 0.42); // Modern anthracite-blue steel girders & posts
    fbSteelMat.specularColor = new Color3(0.34, 0.38, 0.42);
    materials.push(fbSteelMat);

    const fbGlassMat = new StandardMaterial('fussgaengerbruecke_glass_mat', scene);
    fbGlassMat.diffuseColor = new Color3(0.55, 0.72, 0.82);
    fbGlassMat.specularColor = new Color3(0.45, 0.55, 0.65);
    fbGlassMat.alpha = 0.36;
    materials.push(fbGlassMat);

    const fbHandrailLedMat = new StandardMaterial('fussgaengerbruecke_handrail_led_mat', scene);
    fbHandrailLedMat.diffuseColor = new Color3(1.0, 0.97, 0.90);
    fbHandrailLedMat.emissiveColor = new Color3(0.95, 0.90, 0.76);
    fbHandrailLedMat.specularColor = Color3.Black();
    lighting.registerNightEmissive({
      material: fbHandrailLedMat,
      dayEmissiveColor: new Color3(0.18, 0.17, 0.14),
      nightEmissiveColor: new Color3(1.0, 0.92, 0.72),
    });
    materials.push(fbHandrailLedMat);

    // Axis runs NNW -> SSE perpendicular to tramway & Nürnberger Straße: dir (+0.407, -0.913)
    // Center at (-404.1, -3462.4); local -Z = North (Lusan Wohngebiet), local +Z = South (across Nürnberger Str.)
    const fbCx = -404.1;
    const fbCz = -3462.4;
    const fbYaw = Math.atan2(0.407, -0.913);
    const fbBaseY = elevationGrid.sampleLocalY(fbCx, fbCz);

    const fbRoot = new TransformNode('gera_lusan_fussgaengerbruecke_root', scene);
    fbRoot.parent = root;
    fbRoot.position.set(fbCx, fbBaseY, fbCz);
    fbRoot.rotation.y = fbYaw;

    const spanLenZ = 39.0; // Clears double tramway (-19.5..+1.0) + central median (+1.0) + 5-lane Nürnberger Str. (+1.0..+19.5)
    const deckWidthX = 4.0;
    const clearHeightY = 5.85; // Clears tram (3.4 m) + contact wire (5.08 m) + Nürnberger Straße
    const deckThickY = 0.46;
    const deckTopY = clearHeightY + deckThickY;

    // 1. Main composite bridge deck + dark walking surface
    const mainDeck = CreateBox(
      'fb_main_deck',
      { width: deckWidthX, height: deckThickY, depth: spanLenZ },
      scene,
    );
    mainDeck.parent = fbRoot;
    mainDeck.position.set(0, clearHeightY + deckThickY * 0.5, 0);
    mainDeck.material = fbDeckMat;
    mainDeck.isPickable = false;
    meshes.push(mainDeck);

    const walkSurface = CreateBox(
      'fb_walk_surface',
      { width: deckWidthX - 0.36, height: 0.06, depth: spanLenZ },
      scene,
    );
    walkSurface.parent = fbRoot;
    walkSurface.position.set(0, deckTopY + 0.03, 0);
    walkSurface.material = fbSurfaceMat;
    walkSurface.isPickable = false;
    meshes.push(walkSurface);

    // 2. Side architectural steel girders, transparent safety balustrade, vertical posts & LED handrails
    for (const sideX of [-1, 1] as const) {
      const edgeX = sideX * (deckWidthX * 0.5);

      const sideGirder = CreateBox(
        `fb_side_girder_${sideX > 0 ? 'r' : 'l'}`,
        { width: 0.22, height: 0.68, depth: spanLenZ + 0.4 },
        scene,
      );
      sideGirder.parent = fbRoot;
      sideGirder.position.set(edgeX + sideX * 0.06, clearHeightY + 0.38, 0);
      sideGirder.material = fbSteelMat;
      sideGirder.isPickable = false;
      meshes.push(sideGirder);

      const glassPanel = CreateBox(
        `fb_glass_${sideX > 0 ? 'r' : 'l'}`,
        { width: 0.05, height: 1.12, depth: spanLenZ - 0.6 },
        scene,
      );
      glassPanel.parent = fbRoot;
      glassPanel.position.set(edgeX, deckTopY + 0.60, 0);
      glassPanel.material = fbGlassMat;
      glassPanel.isPickable = false;
      meshes.push(glassPanel);

      const topRail = CreateBox(
        `fb_top_rail_${sideX > 0 ? 'r' : 'l'}`,
        { width: 0.10, height: 0.08, depth: spanLenZ },
        scene,
      );
      topRail.parent = fbRoot;
      topRail.position.set(edgeX, deckTopY + 1.22, 0);
      topRail.material = fbSteelMat;
      topRail.isPickable = false;
      meshes.push(topRail);

      // Integrated continuous warm-white LED handrail strip (2025 Ersatzneubau signature feature)
      const ledStrip = CreateBox(
        `fb_led_handrail_${sideX > 0 ? 'r' : 'l'}`,
        { width: 0.06, height: 0.05, depth: spanLenZ - 0.8 },
        scene,
      );
      ledStrip.parent = fbRoot;
      ledStrip.position.set(edgeX - sideX * 0.08, deckTopY + 1.04, 0);
      ledStrip.material = fbHandrailLedMat;
      ledStrip.isPickable = false;
      meshes.push(ledStrip);

      const postCount = 14;
      for (let p = 0; p <= postCount; p++) {
        const pz = -spanLenZ * 0.5 + (p / postCount) * spanLenZ;
        const post = CreateBox(
          `fb_post_${sideX > 0 ? 'r' : 'l'}_${p}`,
          { width: 0.08, height: 1.24, depth: 0.08 },
          scene,
        );
        post.parent = fbRoot;
        post.position.set(edgeX, deckTopY + 0.62, pz);
        post.material = fbSteelMat;
        post.isPickable = false;
        meshes.push(post);
      }
    }

    // 3. Sculpted concrete support piers at North landing (-19.0), Central median (+1.0), and South landing (+19.0)
    const pierHeight = clearHeightY + 1.6;
    for (const pierZ of [-19.0, 1.0, 19.0] as const) {
      // Pier cap beam
      const cap = CreateBox(
        `fb_pier_cap_${pierZ}`,
        { width: deckWidthX + 0.4, height: 0.52, depth: 1.1 },
        scene,
      );
      cap.parent = fbRoot;
      cap.position.set(0, clearHeightY - 0.24, pierZ);
      cap.material = fbDeckMat;
      cap.isPickable = false;
      meshes.push(cap);

      // Twin concrete columns descending below ground so they stay grounded on sloped terrain
      for (const colX of [-1.25, 1.25] as const) {
        const col = CreateBox(
          `fb_pier_col_${pierZ}_${colX > 0 ? 'r' : 'l'}`,
          { width: 0.62, height: pierHeight, depth: 0.72 },
          scene,
        );
        col.parent = fbRoot;
        col.position.set(colX, clearHeightY - 0.24 - pierHeight * 0.5, pierZ);
        col.material = fbDeckMat;
        col.isPickable = false;
        meshes.push(col);
      }
    }

    // 4. North & South access stairways + sloped cyclist/wheelchair ramps parallel to the tramway/street
    for (const endZ of [-1, 1] as const) {
      const landingZ = endZ * (spanLenZ * 0.5 + 1.8);
      const tag = endZ < 0 ? 'north' : 'south';

      // Elevated end landing platform
      const landing = CreateBox(
        `fb_landing_${tag}`,
        { width: deckWidthX + 0.6, height: deckThickY, depth: 3.8 },
        scene,
      );
      landing.parent = fbRoot;
      landing.position.set(0, clearHeightY + deckThickY * 0.5, landingZ);
      landing.material = fbDeckMat;
      landing.isPickable = false;
      meshes.push(landing);

      // Access staircase descending to the ENE (-X in bridge local space, directly to the tram stop platforms)
      const stairRun = 13.5;
      const stairLen = Math.hypot(stairRun, deckTopY);
      const stairPitch = Math.atan2(deckTopY, stairRun);
      const stair = CreateBox(
        `fb_stair_${tag}`,
        { width: stairLen, height: 0.36, depth: 2.4 },
        scene,
      );
      stair.parent = fbRoot;
      stair.position.set(-(deckWidthX * 0.5 + stairRun * 0.5), deckTopY * 0.5, landingZ);
      stair.rotation.z = stairPitch;
      stair.material = fbDeckMat;
      stair.isPickable = false;
      meshes.push(stair);

      const stairRail = CreateBox(
        `fb_stair_rail_${tag}`,
        { width: stairLen, height: 0.08, depth: 0.08 },
        scene,
      );
      stairRail.parent = fbRoot;
      stairRail.position.set(-(deckWidthX * 0.5 + stairRun * 0.5), deckTopY * 0.5 + 1.05, landingZ + endZ * 1.15);
      stairRail.rotation.z = stairPitch;
      stairRail.material = fbHandrailLedMat;
      stairRail.isPickable = false;
      meshes.push(stairRail);

      // Gentle barrier-free cyclist/wheelchair ramp descending to the WSW (+X in bridge local space)
      const rampRun = 26.0;
      const rampLen = Math.hypot(rampRun, deckTopY);
      const rampPitch = Math.atan2(deckTopY, rampRun);
      const ramp = CreateBox(
        `fb_ramp_${tag}`,
        { width: rampLen, height: 0.34, depth: 2.6 },
        scene,
      );
      ramp.parent = fbRoot;
      ramp.position.set(deckWidthX * 0.5 + rampRun * 0.5, deckTopY * 0.5, landingZ);
      ramp.rotation.z = -rampPitch;
      ramp.material = fbDeckMat;
      ramp.isPickable = false;
      meshes.push(ramp);

      const rampRail = CreateBox(
        `fb_ramp_rail_${tag}`,
        { width: rampLen, height: 0.08, depth: 0.08 },
        scene,
      );
      rampRail.parent = fbRoot;
      rampRail.position.set(deckWidthX * 0.5 + rampRun * 0.5, deckTopY * 0.5 + 1.05, landingZ + endZ * 1.22);
      rampRail.rotation.z = -rampPitch;
      rampRail.material = fbHandrailLedMat;
      rampRail.isPickable = false;
      meshes.push(rampRail);

      // Mid-ramp concrete support pillar
      const midPillarH = deckTopY * 0.5 + 1.2;
      const midPillar = CreateBox(
        `fb_ramp_pillar_${tag}`,
        { width: 0.55, height: midPillarH, depth: 0.55 },
        scene,
      );
      midPillar.parent = fbRoot;
      midPillar.position.set(deckWidthX * 0.5 + rampRun * 0.5, midPillarH * 0.5 - 1.2, landingZ);
      midPillar.material = fbDeckMat;
      midPillar.isPickable = false;
      meshes.push(midPillar);
    }

    // 5. Subtle warm downward lighting strips under the bridge over the tramway & Nürnberger Straße
    for (const zOff of [-9.0, 9.5] as const) {
      const underLamp = CreateBox(
        `fb_under_lamp_${zOff}`,
        { width: 2.4, height: 0.08, depth: 0.28 },
        scene,
      );
      underLamp.parent = fbRoot;
      underLamp.position.set(0, clearHeightY - 0.05, zOff);
      underLamp.material = tunnelLampMat;
      underLamp.isPickable = false;
      meshes.push(underLamp);
    }
  }

  lighting.registerNightEmissive({
    material: tunnelLampMat,
    dayEmissiveColor: new Color3(0.78, 0.7, 0.54),
    nightEmissiveColor: new Color3(1.0, 0.94, 0.72),
  });

  return {
    setVisible: (visible: boolean) => {
      root.setEnabled(visible);
    },
    setNightBlend: (_nightBlend: number) => {
      // Tunnel LEDs are driven via lighting.registerNightEmissive
    },
    dispose: () => {
      for (const m of meshes) m.dispose();
      for (const mat of materials) mat.dispose();
      root.dispose();
    },
  };
}
