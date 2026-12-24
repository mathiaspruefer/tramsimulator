import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { BuildingRoofStyle } from '../geoImport/cityDataSchema';

/**
 * Authentic Gera architectural facade styles (Milestone M15 — Option 1):
 * Each style provides a complete PBR-ready texture set: Albedo, Tangent-Space Normal Map,
 * Specular Glass Reflection Map, and High-Contrast Lived-In Night Emissive Map,
 * with a dedicated Ground-Floor (Erdgeschoss) plinth/shopfront zone at V in [0..0.25].
 */
export type GeraFacadeStyle =
  | 'gruenderzeit_ochre'
  | 'gruenderzeit_terracotta'
  | 'plattenbau_wbs70'
  | 'commercial_modern'
  | 'brick_industrial'
  | 'landmark_heritage'
  | 'auxiliary';

export interface FacadeTextureSet {
  readonly diffuse: DynamicTexture;
  readonly bump: DynamicTexture;
  readonly specular: DynamicTexture | null;
  readonly nightEmissive: DynamicTexture | null;
}

export interface RoofTextureSet {
  readonly diffuse: DynamicTexture;
  readonly bump: DynamicTexture;
}

export interface ArchitecturalTexturePack {
  readonly walls: Record<GeraFacadeStyle, FacadeTextureSet>;
  readonly roofs: Record<BuildingRoofStyle, RoofTextureSet>;
  readonly dispose: () => void;
}

function configureSeamlessTexture(tex: DynamicTexture, anisotropy = 8, uScale = 1): void {
  tex.update(true);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
  tex.anisotropicFilteringLevel = anisotropy;
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Converts a grayscale height Canvas into a crisp RGB tangent-space Normal Map
 * so recessed windows, stone sills, cornices, brick mortar, and Plattenbau joints
 * catch authentic directional 3D sunlight & relief in WebGL 2.
 */
function buildNormalMapFromHeightCanvas(
  name: string,
  heightCanvas: HTMLCanvasElement,
  scene: Scene,
  strength = 2.4,
): DynamicTexture {
  const size = heightCanvas.width;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, size, size).data;

  const normalTex = new DynamicTexture(name, size, scene, true);
  const dstCtx = normalTex.getContext() as unknown as CanvasRenderingContext2D;
  const outImg = dstCtx.createImageData(size, size);
  const dst = outImg.data;

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return src[(wy * size + wx) * 4]! / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sampleH(x - 1, y);
      const hR = sampleH(x + 1, y);
      const hU = sampleH(x, y - 1);
      const hD = sampleH(x, y + 1);

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const p = (y * size + x) * 4;
      dst[p] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      dst[p + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[p + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[p + 3] = 255;
    }
  }

  dstCtx.putImageData(outImg, 0, 0);
  configureSeamlessTexture(normalTex, 4);
  return normalTex;
}

function createHeightScratch(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  return { canvas, ctx };
}

function paintPlasterGrain(
  ctx: CanvasRenderingContext2D,
  hCtx: CanvasRenderingContext2D,
  size: number,
  baseHex: string,
  grainAlpha = 0.045,
  seedOffset = 0,
): void {
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2800; i++) {
    const x = Math.floor(hash01(i * 1.13 + seedOffset) * size);
    const y = Math.floor(hash01(i * 2.71 + 9 + seedOffset) * size);
    const w = 1 + Math.floor(hash01(i * 3.3 + seedOffset) * 4);
    const h = 1 + Math.floor(hash01(i * 4.7 + seedOffset) * 3);
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,250,238,${grainAlpha})` : `rgba(42,34,26,${grainAlpha})`;
    ctx.fillRect(x, y, w, h);
    if (i % 4 === 0) {
      hCtx.fillStyle = i % 8 === 0 ? 'rgba(150,150,150,0.35)' : 'rgba(105,105,105,0.35)';
      hCtx.fillRect(x, y, w, h);
    }
  }
}

function pickWarmNightTone(seed: number): string {
  const idx = Math.floor(hash01(seed) * 6);
  switch (idx) {
    case 0:
      return '#ffeba8'; // Cozy tungsten
    case 1:
      return '#ffc45e'; // Warm amber lamp
    case 2:
      return '#ffd982'; // Golden living room
    case 3:
      return '#fff2ca'; // Soft warm white
    case 4:
      return '#ffce70'; // Classic warm yellow
    default:
      return '#cbe0ff'; // Occasional soft cool desk / TV glow
  }
}

/**
 * Paints a single naturally illuminated night window with randomized per-room
 * brightness (dim bedside lamp -> medium living room -> warm kitchen), subtle
 * vertical interior depth gradient, and occasional half-drawn curtains.
 */
function paintNaturalNightPane(
  n: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  minAlpha = 0.24,
  maxAlpha = 0.84,
  toneOverride?: string,
  allowPartialCurtain = true,
): void {
  const brightness = minAlpha + hash01(seed * 13.7 + 4.9) * (maxAlpha - minAlpha);
  const tone = toneOverride ?? pickWarmNightTone(seed * 9.1 + 3.7);

  n.save();
  n.globalAlpha = brightness;
  n.fillStyle = tone;
  n.fillRect(x, y, w, h);

  // Subtle vertical interior shading (ceiling lamp warmer near top, softer near sill)
  const shadeGrad = n.createLinearGradient(x, y, x, y + h);
  shadeGrad.addColorStop(0, 'rgba(0, 0, 0, 0.14)');
  shadeGrad.addColorStop(0.32, 'rgba(0, 0, 0, 0)');
  shadeGrad.addColorStop(1, 'rgba(18, 10, 4, 0.34)');
  n.globalAlpha = 1;
  n.fillStyle = shadeGrad;
  n.fillRect(x, y, w, h);

  // ~28% chance of partially drawn curtains / blinds dimming one side of the room
  if (allowPartialCurtain && w >= 24 && hash01(seed * 23.3 + 1.7) > 0.72) {
    n.fillStyle = 'rgba(10, 8, 6, 0.56)';
    if (hash01(seed * 31.1) > 0.5) {
      n.fillRect(x, y, w * 0.44, h);
    } else {
      n.fillRect(x + w * 0.56, y, w * 0.44, h);
    }
  }
  n.restore();
}

/**
 * 1 & 2. Thuringian Gründerzeit / Altbau (Warm Ochre OR Dusty Terracotta-Rose):
 * Dedicated Ground-Floor (row 3 = V in [0..0.25]) with dressed sandstone plinth (Sockel),
 * wide streetfront shop windows, striped retail awnings & arched wooden doorway,
 * topped by 3 stories of tall German Kreuzstock casement windows, pediments & stone cornices.
 */
function createGruenderzeitTextures(
  scene: Scene,
  variant: 'ochre' | 'terracotta',
): FacadeTextureSet {
  const size = 512;
  const prefix = variant === 'ochre' ? 'gera_pbr_gz_ochre' : 'gera_pbr_gz_terra';
  const diffuse = new DynamicTexture(`${prefix}_diff`, size, scene, true);
  const specular = new DynamicTexture(`${prefix}_spec`, size, scene, true);
  const night = new DynamicTexture(`${prefix}_night`, { width: size * 2, height: size }, scene, true);
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const s = specular.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;
  const { canvas: hCanvas, ctx: h } = createHeightScratch(size);

  const seed = variant === 'ochre' ? 11.3 : 47.9;
  const plasterBase = variant === 'ochre' ? '#e7d5b2' : '#d8b7a5';
  const trimStone = variant === 'ochre' ? '#f2e8d2' : '#efe3d4';
  const plinthStone = variant === 'ochre' ? '#9e9586' : '#8e857a';
  const awningHex = variant === 'ochre' ? '#2c5442' : '#6e2826';

  paintPlasterGrain(d, h, size, plasterBase, 0.048, seed);
  s.fillStyle = '#141414';
  s.fillRect(0, 0, size, size);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size * 2, size);

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;

  // Upper 3 stories (rows 0, 1, 2)
  for (let r = 0; r < 3; r++) {
    const y0 = r * ch;
    // Molded stucco cornice belt
    d.fillStyle = trimStone;
    d.fillRect(0, y0, size, 6);
    d.fillStyle = 'rgba(65,52,38,0.28)';
    d.fillRect(0, y0 + 6, size, 4);
    h.fillStyle = '#d4d4d4';
    h.fillRect(0, y0, size, 6);
    h.fillStyle = '#505050';
    h.fillRect(0, y0 + 6, size, 3);

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const wx = x0 + 28;
      const wy = y0 + 24;
      const ww = cw - 56;
      const wh = ch - 42;

      // Classical carved stone lintel pediment & surround
      d.fillStyle = trimStone;
      d.fillRect(wx - 7, wy - 10, ww + 14, 10);
      d.fillRect(wx - 5, wy, ww + 10, wh + 4);
      d.fillStyle = '#bfb39e';
      d.fillRect(wx - 10, wy + wh + 3, ww + 20, 8);
      d.fillStyle = 'rgba(38,30,22,0.34)';
      d.fillRect(wx - 8, wy + wh + 11, ww + 16, 4);

      h.fillStyle = '#e0e0e0';
      h.fillRect(wx - 7, wy - 10, ww + 14, 9);
      h.fillRect(wx - 10, wy + wh + 3, ww + 20, 8);
      h.fillStyle = '#242424';
      h.fillRect(wx, wy, ww, wh);

      // Glass window pane with crisp sky reflection gradient
      const grad = d.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#6c8398');
      grad.addColorStop(0.45, '#3e5266');
      grad.addColorStop(1, '#263342');
      d.fillStyle = grad;
      d.fillRect(wx, wy, ww, wh);

      // Glossy glass reflection in specular map
      s.fillStyle = '#c8d6e4';
      s.fillRect(wx, wy, ww, wh);

      // Subtle lace curtains inside residential windows
      d.fillStyle = 'rgba(244, 238, 226, 0.24)';
      d.fillRect(wx + 2, wy + 2, 12, wh - 4);
      d.fillRect(wx + ww - 14, wy + 2, 12, wh - 4);

      // Optional painted wooden shutters on terracotta variant
      if (variant === 'terracotta') {
        d.fillStyle = '#5a6b58';
        d.fillRect(wx - 16, wy, 11, wh);
        d.fillRect(wx + ww + 5, wy, 11, wh);
        h.fillStyle = '#b4b4b4';
        h.fillRect(wx - 16, wy, 11, wh);
        h.fillRect(wx + ww + 5, wy, 11, wh);
      }

      // Crisp German Kreuzstock casement mullions
      d.fillStyle = '#f3eee2';
      d.fillRect(wx, wy, ww, 3);
      d.fillRect(wx, wy + wh - 3, ww, 3);
      d.fillRect(wx, wy, 3, wh);
      d.fillRect(wx + ww - 3, wy, 3, wh);
      d.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      d.fillRect(wx, wy + wh * 0.34, ww, 3);
      s.fillStyle = '#303030';
      s.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      s.fillRect(wx, wy + wh * 0.34, ww, 3);

      // Natural evening illumination (~34% lit across 2x-wide 8-column night map, varied room brightness)
      for (let rep = 0; rep < 2; rep++) {
        const idx = r * (cols * 2) + (rep * cols + c);
        if (hash01(idx * 5.9 + seed) > 0.66) {
          const nx = wx + rep * size;
          paintNaturalNightPane(n, nx + 3, wy + 3, ww - 6, wh - 6, idx * 9.1 + seed, 0.24, 0.84);
          n.fillStyle = '#120e0a';
          n.fillRect(nx + ww * 0.5 - 2, wy, 4, wh);
          n.fillRect(nx, wy + wh * 0.34, ww, 3);
        }
      }
    }
  }

  // Row 3 (Ground Floor / Erdgeschoss, y = 384..512 => V in [0..0.25]):
  // Rusticated stone base, retail shopfronts, striped awning & solid timber entrance door!
  const gy0 = 3 * ch;
  d.fillStyle = plinthStone;
  d.fillRect(0, gy0, size, ch);
  // Ashlar stone blocks on ground floor
  d.strokeStyle = 'rgba(55, 48, 40, 0.32)';
  d.lineWidth = 2;
  h.fillStyle = '#9c9c9c';
  h.fillRect(0, gy0, size, ch);
  for (let by = gy0; by < size; by += 22) {
    d.beginPath();
    d.moveTo(0, by);
    d.lineTo(size, by);
    d.stroke();
    h.fillStyle = '#606060';
    h.fillRect(0, by, size, 2);
  }
  // Heavy stone cornice separating Ground Floor from Upper Stories
  d.fillStyle = trimStone;
  d.fillRect(0, gy0, size, 10);
  h.fillStyle = '#ececec';
  h.fillRect(0, gy0, size, 10);

  // Two wide streetfront shop windows (cols 0-1 and col 3) + arched wooden doorway (col 2)
  const shopWindows = [
    { x: 20, w: 212 },
    { x: 392, w: 102 },
  ];
  for (let si = 0; si < shopWindows.length; si++) {
    const sw = shopWindows[si]!;
    const sy = gy0 + 28;
    const sh = ch - 44;
    // Deep recessed display glass
    const gShop = d.createLinearGradient(sw.x, sy, sw.x, sy + sh);
    gShop.addColorStop(0, '#5a7282');
    gShop.addColorStop(0.55, '#344654');
    gShop.addColorStop(1, '#222d38');
    d.fillStyle = gShop;
    d.fillRect(sw.x, sy, sw.w, sh);
    s.fillStyle = '#dce8f4';
    s.fillRect(sw.x, sy, sw.w, sh);
    h.fillStyle = '#181818';
    h.fillRect(sw.x, sy, sw.w, sh);

    // Striped café / retail awning above shopfront
    d.fillStyle = awningHex;
    d.fillRect(sw.x - 4, sy - 10, sw.w + 8, 16);
    d.fillStyle = 'rgba(255,248,236,0.35)';
    for (let sx = sw.x; sx < sw.x + sw.w; sx += 18) {
      d.fillRect(sx, sy - 10, 7, 16);
    }
    h.fillStyle = '#e8e8e8';
    h.fillRect(sw.x - 4, sy - 10, sw.w + 8, 16);

    // Natural night shopfronts: ~45% warmly lit, closed shops get only a faint dim night-light
    for (let rep = 0; rep < 2; rep++) {
      const shopSeed = (rep * 2 + si) * 7.3 + seed;
      const sxOff = sw.x + rep * size;
      const roll = hash01(shopSeed);
      if (roll > 0.55) {
        paintNaturalNightPane(
          n,
          sxOff + 4,
          sy + 8,
          sw.w - 8,
          sh - 12,
          shopSeed,
          0.38,
          0.66,
          si === 0 ? '#ffe7a6' : '#ffd580',
          false,
        );
        n.fillStyle = '#1a1510';
        n.fillRect(sxOff + sw.w * 0.5 - 2, sy, 4, sh);
      } else if (roll > 0.32) {
        paintNaturalNightPane(
          n,
          sxOff + 4,
          sy + 8,
          sw.w - 8,
          sh - 12,
          shopSeed,
          0.11,
          0.18,
          '#e8c98a',
          false,
        );
        n.fillStyle = '#1a1510';
        n.fillRect(sxOff + sw.w * 0.5 - 2, sy, 4, sh);
      }
    }
  }

  // Timber entryway doorway + warm brass transom fanlight in col 2
  const dx = 278;
  const dy = gy0 + 26;
  const dw = 68;
  const dh = ch - 26;
  d.fillStyle = trimStone;
  d.fillRect(dx - 8, dy - 6, dw + 16, dh + 6);
  d.fillStyle = '#4e3424';
  d.fillRect(dx, dy + 22, dw, dh - 22);
  d.fillStyle = '#3b261a';
  d.fillRect(dx + 8, dy + 32, dw * 0.5 - 12, dh - 44);
  d.fillRect(dx + dw * 0.5 + 4, dy + 32, dw * 0.5 - 12, dh - 44);
  // Warm glass fanlight above door (only some entryways lit at night)
  d.fillStyle = '#4a5c6c';
  d.fillRect(dx + 3, dy + 3, dw - 6, 16);
  for (let rep = 0; rep < 2; rep++) {
    if (hash01(rep * 9.7 + seed + 2.1) > 0.42) {
      paintNaturalNightPane(
        n,
        dx + rep * size + 4,
        dy + 4,
        dw - 8,
        14,
        rep * 5.1 + seed,
        0.34,
        0.58,
        '#ffe092',
        false,
      );
    }
  }
  h.fillStyle = '#282828';
  h.fillRect(dx, dy, dw, dh);

  // Dark street plinth band at very bottom (Sockel)
  d.fillStyle = '#6c665d';
  d.fillRect(0, size - 14, size, 14);
  h.fillStyle = '#b0b0b0';
  h.fillRect(0, size - 14, size, 14);

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(specular, 4);
  configureSeamlessTexture(night, 8, 0.5);
  const bump = buildNormalMapFromHeightCanvas(`${prefix}_bump`, hCanvas, scene, 2.5);
  return { diffuse, bump, specular, nightEmissive: night };
}

/**
 * 3. Gera DDR / Renovated Plattenbau (WBS 70 — Lusan, Bieblach-Ost, Heinrichstraße):
 * Prefabricated concrete panel grid seams, pastel-renovated accent stripe,
 * recessed loggia balconies with parapet railings, and wide multi-pane apartment windows.
 */
function createPlattenbauTextures(scene: Scene): FacadeTextureSet {
  const size = 512;
  const diffuse = new DynamicTexture('gera_pbr_platte_diff', size, scene, true);
  const specular = new DynamicTexture('gera_pbr_platte_spec', size, scene, true);
  const night = new DynamicTexture(
    'gera_pbr_platte_night',
    { width: size * 2, height: size },
    scene,
    true,
  );
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const s = specular.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;
  const { canvas: hCanvas, ctx: h } = createHeightScratch(size);

  paintPlasterGrain(d, h, size, '#dfd9cd', 0.036, 73.1);
  s.fillStyle = '#141414';
  s.fillRect(0, 0, size, size);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size * 2, size);

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;

  // Vertical pastel renovated accent column (classic East German renovated Plattenbau look!)
  d.fillStyle = '#d8c59e';
  d.fillRect(cw, 0, cw, size - ch);

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    // Horizontal concrete slab seam
    d.fillStyle = 'rgba(72, 70, 64, 0.30)';
    d.fillRect(0, y0, size, 3);
    h.fillStyle = '#3a3a3a';
    h.fillRect(0, y0, size, 3);

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      // Vertical prefab panel joint
      d.fillStyle = 'rgba(72, 70, 64, 0.24)';
      d.fillRect(x0, y0, 3, ch);
      h.fillStyle = '#404040';
      h.fillRect(x0, y0, 3, ch);

      if (r === 3) {
        // Ground-floor exposed-aggregate concrete plinth & small cellar/lobby windows
        d.fillStyle = '#a9a49b';
        d.fillRect(x0 + 3, y0 + 3, cw - 3, ch - 3);
        const wx = x0 + 18;
        const wy = y0 + 26;
        const ww = cw - 36;
        const wh = 46;
        d.fillStyle = '#354350';
        d.fillRect(wx, wy, ww, wh);
        s.fillStyle = '#b4c6d6';
        s.fillRect(wx, wy, ww, wh);
        h.fillStyle = '#242424';
        h.fillRect(wx, wy, ww, wh);
        if (c === 1) {
          // Softly illuminated Plattenbau stairwell lobby entry door
          d.fillStyle = '#53626e';
          d.fillRect(x0 + 32, y0 + 20, 64, ch - 20);
          for (let rep = 0; rep < 2; rep++) {
            paintNaturalNightPane(
              n,
              x0 + rep * size + 36,
              y0 + 24,
              56,
              ch - 34,
              rep * 4.3 + 9.2,
              0.34,
              0.56,
              '#ffebb8',
              false,
            );
          }
        } else {
          for (let rep = 0; rep < 2; rep++) {
            const gSeed = (rep * cols + c) * 4.7 + 1.1;
            if (hash01(gSeed) > 0.72) {
              paintNaturalNightPane(
                n,
                wx + rep * size + 3,
                wy + 3,
                ww - 6,
                wh - 6,
                gSeed * 2.1,
                0.22,
                0.44,
              );
            }
          }
        }
        continue;
      }

      const isBalconyBay = c === 1 || c === 3;
      if (isBalconyBay) {
        // Deep recessed loggia balcony + warm glass door + horizontal parapet balustrade!
        const bx = x0 + 10;
        const by = y0 + 14;
        const bw = cw - 20;
        const bh = ch - 20;
        // Dark shaded interior loggia cavity
        d.fillStyle = '#5a5854';
        d.fillRect(bx, by, bw, bh);
        h.fillStyle = '#181818';
        h.fillRect(bx, by, bw, bh);
        // Balcony door & window inside loggia
        d.fillStyle = '#2f4152';
        d.fillRect(bx + 10, by + 8, bw - 20, bh - 46);
        s.fillStyle = '#aac0d4';
        s.fillRect(bx + 10, by + 8, bw - 20, bh - 46);

        // Raised balcony parapet panel (clean warm cream / muted slate)
        const railY = by + bh - 44;
        d.fillStyle = c === 1 ? '#ebe4d4' : '#c8ced2';
        d.fillRect(bx - 2, railY, bw + 4, 42);
        d.fillStyle = '#6f7478';
        d.fillRect(bx - 2, railY, bw + 4, 4); // Metal handrail
        h.fillStyle = '#ececec';
        h.fillRect(bx - 2, railY, bw + 4, 42);

        for (let rep = 0; rep < 2; rep++) {
          const idx = r * (cols * 2) + (rep * cols + c);
          if (hash01(idx * 6.3 + 2.2) > 0.67) {
            paintNaturalNightPane(
              n,
              bx + rep * size + 12,
              by + 10,
              bw - 24,
              bh - 56,
              idx * 11.7 + 5,
              0.24,
              0.8,
            );
          }
        }
      } else {
        // Wide triple-pane horizontal WBS-70 apartment window
        const wx = x0 + 14;
        const wy = y0 + 24;
        const ww = cw - 28;
        const wh = ch - 48;
        d.fillStyle = '#c5bfb4';
        d.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
        const grad = d.createLinearGradient(wx, wy, wx, wy + wh);
        grad.addColorStop(0, '#62798d');
        grad.addColorStop(0.55, '#3b4e5f');
        grad.addColorStop(1, '#283644');
        d.fillStyle = grad;
        d.fillRect(wx, wy, ww, wh);
        s.fillStyle = '#c4d4e2';
        s.fillRect(wx, wy, ww, wh);
        h.fillStyle = '#222222';
        h.fillRect(wx, wy, ww, wh);

        d.fillStyle = '#efece4';
        d.fillRect(wx + ww * 0.33, wy, 3, wh);
        d.fillRect(wx + ww * 0.66, wy, 3, wh);
        d.fillRect(wx, wy + wh - 3, ww, 3);

        for (let rep = 0; rep < 2; rep++) {
          const idx = r * (cols * 2) + (rep * cols + c);
          if (hash01(idx * 7.1 + 3.8) > 0.66) {
            const nx = wx + rep * size;
            paintNaturalNightPane(n, nx + 3, wy + 3, ww - 6, wh - 6, idx * 6.4 + 2, 0.24, 0.82);
            n.fillStyle = '#141414';
            n.fillRect(nx + ww * 0.33, wy, 3, wh);
            n.fillRect(nx + ww * 0.66, wy, 3, wh);
          }
        }
      }
    }
  }

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(specular, 4);
  configureSeamlessTexture(night, 8, 0.5);
  const bump = buildNormalMapFromHeightCanvas('gera_pbr_platte_bump', hCanvas, scene, 2.6);
  return { diffuse, bump, specular, nightEmissive: night };
}

/**
 * 4. Modern Commercial / Retail (Gera Arcaden / Office / City Center):
 * Travertine & brushed-aluminum structural piers, panoramic sky-reflective curtain-wall
 * glazing, and brightly illuminated ground-floor retail gallery arcades.
 */
function createCommercialTextures(scene: Scene): FacadeTextureSet {
  const size = 512;
  const diffuse = new DynamicTexture('gera_pbr_com_diff', size, scene, true);
  const specular = new DynamicTexture('gera_pbr_com_spec', size, scene, true);
  const night = new DynamicTexture(
    'gera_pbr_com_night',
    { width: size * 2, height: size },
    scene,
    true,
  );
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const s = specular.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;
  const { canvas: hCanvas, ctx: h } = createHeightScratch(size);

  paintPlasterGrain(d, h, size, '#e0dacd', 0.028, 19.4);
  s.fillStyle = '#1c1c1c';
  s.fillRect(0, 0, size, size);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size * 2, size);

  const rows = 4;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    const isGround = r === 3;
    const spandrelH = isGround ? 22 : 34;

    d.fillStyle = isGround ? '#c8c0b2' : '#d2cabd';
    d.fillRect(0, y0, size, spandrelH);
    h.fillStyle = '#dcdcdc';
    h.fillRect(0, y0, size, spandrelH);

    const gy = y0 + spandrelH + 2;
    const gh = ch - spandrelH - (isGround ? 8 : 10);
    const grad = d.createLinearGradient(0, gy, 0, gy + gh);
    grad.addColorStop(0, '#7894ab');
    grad.addColorStop(0.5, '#4b657a');
    grad.addColorStop(1, '#2f4354');
    d.fillStyle = grad;
    d.fillRect(0, gy, size, gh);
    s.fillStyle = '#e4f0fa';
    s.fillRect(0, gy, size, gh);
    h.fillStyle = '#202020';
    h.fillRect(0, gy, size, gh);

    for (let c = 0; c < 4; c++) {
      const x0 = c * 128;
      // Travertine structural pier
      d.fillStyle = '#dcd4c6';
      d.fillRect(x0, y0, 18, ch);
      h.fillStyle = '#e4e4e4';
      h.fillRect(x0, y0, 18, ch);
      s.fillStyle = '#242424';
      s.fillRect(x0, y0, 18, ch);

      // Brushed aluminum vertical & horizontal mullions
      d.fillStyle = '#a4aeb7';
      d.fillRect(x0 + 72, gy, 4, gh);
      d.fillRect(x0 + 18, gy + gh * 0.5, 110, 3);
      s.fillStyle = '#7a848e';
      s.fillRect(x0 + 72, gy, 4, gh);

      for (let rep = 0; rep < 2; rep++) {
        const idx = r * 8 + (rep * 4 + c);
        const nx0 = x0 + rep * size;
        const roll = hash01(idx * 4.1 + 7.1);
        if (isGround) {
          // Ground-floor retail: ~50% warmly lit display windows, some dim security lighting
          if (roll > 0.5) {
            paintNaturalNightPane(
              n,
              nx0 + 21,
              gy + 3,
              104,
              gh - 6,
              idx * 5.3 + 8,
              0.38,
              0.68,
              '#fff0c2',
              false,
            );
            n.fillStyle = '#181b1e';
            n.fillRect(nx0 + 72, gy, 4, gh);
          } else if (roll > 0.25) {
            paintNaturalNightPane(
              n,
              nx0 + 21,
              gy + 3,
              104,
              gh - 6,
              idx * 5.3 + 8,
              0.1,
              0.18,
              '#e6d2a4',
              false,
            );
            n.fillStyle = '#181b1e';
            n.fillRect(nx0 + 72, gy, 4, gh);
          }
        } else if (roll > 0.72) {
          // Upper office floors: ~28% lit at night (scattered late offices / cleaning lights)
          paintNaturalNightPane(n, nx0 + 21, gy + 3, 104, gh - 6, idx * 5.3 + 8, 0.24, 0.76);
          n.fillStyle = '#181b1e';
          n.fillRect(nx0 + 72, gy, 4, gh);
        }
      }
    }
  }

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(specular, 4);
  configureSeamlessTexture(night, 8, 0.5);
  const bump = buildNormalMapFromHeightCanvas('gera_pbr_com_bump', hCanvas, scene, 2.2);
  return { diffuse, bump, specular, nightEmissive: night };
}

/**
 * 5. Historic Thuringian Klinker Brick / Industrial / School (Zwötzen, Untermhaus, Rail):
 * Rich red-brown brickwork with mortar courses, pale sandstone lintels & dark iron windows.
 */
function createBrickIndustrialTextures(scene: Scene): FacadeTextureSet {
  const size = 512;
  const diffuse = new DynamicTexture('gera_pbr_brick_diff', size, scene, true);
  const specular = new DynamicTexture('gera_pbr_brick_spec', size, scene, true);
  const night = new DynamicTexture(
    'gera_pbr_brick_night',
    { width: size * 2, height: size },
    scene,
    true,
  );
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const s = specular.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;
  const { canvas: hCanvas, ctx: h } = createHeightScratch(size);

  // Mortar base
  d.fillStyle = '#9c8e7e';
  d.fillRect(0, 0, size, size);
  h.fillStyle = '#525252';
  h.fillRect(0, 0, size, size);
  s.fillStyle = '#121212';
  s.fillRect(0, 0, size, size);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size * 2, size);

  // Running-bond Klinker brick courses
  const brickH = 12;
  const brickW = 28;
  for (let row = 0; row < size / brickH; row++) {
    const y = row * brickH;
    const xOff = (row % 2) * (brickW * 0.5);
    for (let x = -brickW; x < size + brickW; x += brickW) {
      const tone = hash01(row * 17.3 + x * 0.37);
      const rCol = Math.round(136 + tone * 34);
      const gCol = Math.round(64 + tone * 22);
      const bCol = Math.round(48 + tone * 16);
      d.fillStyle = `rgb(${rCol},${gCol},${bCol})`;
      d.fillRect(x + xOff + 2, y + 2, brickW - 3, brickH - 3);
      h.fillStyle = tone > 0.5 ? '#b4b4b4' : '#9c9c9c';
      h.fillRect(x + xOff + 2, y + 2, brickW - 3, brickH - 3);
    }
  }

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    // Pale sandstone belt course
    d.fillStyle = '#d4c6ae';
    d.fillRect(0, y0, size, 8);
    h.fillStyle = '#e0e0e0';
    h.fillRect(0, y0, size, 8);

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const wx = x0 + 22;
      const wy = y0 + 24;
      const ww = cw - 44;
      const wh = ch - 42;

      // Sandstone lintel & sill
      d.fillStyle = '#d8cab2';
      d.fillRect(wx - 6, wy - 8, ww + 12, 9);
      d.fillRect(wx - 7, wy + wh, ww + 14, 7);
      h.fillStyle = '#e4e4e4';
      h.fillRect(wx - 6, wy - 8, ww + 12, 9);
      h.fillRect(wx - 7, wy + wh, ww + 14, 7);

      // Dark iron industrial multi-pane glazing
      d.fillStyle = '#2d3b47';
      d.fillRect(wx, wy, ww, wh);
      s.fillStyle = '#b8cad8';
      s.fillRect(wx, wy, ww, wh);
      h.fillStyle = '#202020';
      h.fillRect(wx, wy, ww, wh);

      d.fillStyle = '#1f2327';
      d.fillRect(wx + ww * 0.33, wy, 3, wh);
      d.fillRect(wx + ww * 0.66, wy, 3, wh);
      d.fillRect(wx, wy + wh * 0.33, ww, 3);
      d.fillRect(wx, wy + wh * 0.66, ww, 3);

      for (let rep = 0; rep < 2; rep++) {
        const idx = r * (cols * 2) + (rep * cols + c);
        if (hash01(idx * 5.2 + 9.4) > 0.74) {
          const nx = wx + rep * size;
          paintNaturalNightPane(n, nx + 2, wy + 2, ww - 4, wh - 4, idx * 7.7 + 13, 0.22, 0.72);
          n.fillStyle = '#121212';
          n.fillRect(nx + ww * 0.33, wy, 3, wh);
          n.fillRect(nx + ww * 0.66, wy, 3, wh);
          n.fillRect(nx, wy + wh * 0.33, ww, 3);
          n.fillRect(nx, wy + wh * 0.66, ww, 3);
        }
      }
    }
  }

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(specular, 4);
  configureSeamlessTexture(night, 8, 0.5);
  const bump = buildNormalMapFromHeightCanvas('gera_pbr_brick_bump', hCanvas, scene, 3.0);
  return { diffuse, bump, specular, nightEmissive: night };
}

/**
 * 6. Historic Heritage Landmark (Hauptbahnhof, Theater Gera, Rathaus, Churches):
 * Dressed ashlar sandstone masonry courses, arched stone surrounds & golden night illumination.
 */
function createLandmarkTextures(scene: Scene): FacadeTextureSet {
  const size = 512;
  const diffuse = new DynamicTexture('gera_pbr_lm_diff', size, scene, true);
  const specular = new DynamicTexture('gera_pbr_lm_spec', size, scene, true);
  const night = new DynamicTexture(
    'gera_pbr_lm_night',
    { width: size * 2, height: size },
    scene,
    true,
  );
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const s = specular.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;
  const { canvas: hCanvas, ctx: h } = createHeightScratch(size);

  paintPlasterGrain(d, h, size, '#e4d6bd', 0.045, 5.5);
  s.fillStyle = '#181818';
  s.fillRect(0, 0, size, size);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size * 2, size);

  // Dressed ashlar stone courses with staggered vertical mortar joints
  for (let row = 0; row * 24 < size; row++) {
    const y = row * 24;
    d.fillStyle = 'rgba(84, 70, 50, 0.2)';
    d.fillRect(0, y, size, 2);
    h.fillStyle = '#525252';
    h.fillRect(0, y, size, 2);
    const offset = row % 2 === 0 ? 0 : 32;
    for (let x = offset; x < size; x += 64) {
      d.fillStyle = 'rgba(84, 70, 50, 0.14)';
      d.fillRect(x, y, 2, 24);
      h.fillStyle = '#5c5c5c';
      h.fillRect(x, y, 2, 24);
    }
  }

  // Rusticated sandstone ground-floor plinth band (bottom row)
  d.fillStyle = 'rgba(130, 114, 90, 0.24)';
  d.fillRect(0, size - 68, size, 68);
  h.fillStyle = '#9c9c9c';
  h.fillRect(0, size - 68, size, 4);

  const cols = 4;
  const rows = 3;
  const cw = size / cols;
  const ch = size / rows;

  // Vertical Neo-Renaissance fluted sandstone pilasters framing each bay
  for (let c = 0; c < cols; c++) {
    const px = c * cw;
    d.fillStyle = '#d7c6a6';
    d.fillRect(px - 6, 0, 12, size);
    d.fillStyle = 'rgba(255, 250, 236, 0.35)';
    d.fillRect(px - 3, 0, 3, size);
    h.fillStyle = '#d8d8d8';
    h.fillRect(px - 6, 0, 12, size);
  }

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    // Molded sandstone cornice + shadowed underside + subtle gilt Jugendstil bead line
    d.fillStyle = '#d3c1a2';
    d.fillRect(0, y0, size, 12);
    d.fillStyle = 'rgba(72, 58, 40, 0.32)';
    d.fillRect(0, y0 + 12, size, 3);
    d.fillStyle = 'rgba(218, 184, 96, 0.45)';
    d.fillRect(0, y0 + 3, size, 2);
    h.fillStyle = '#ececec';
    h.fillRect(0, y0, size, 12);

    for (let c = 0; c < cols; c++) {
      const cx = c * cw + cw * 0.5;
      const wy = y0 + 30;
      const ww = 62;
      const wh = ch - 50;
      const archR = ww * 0.5;

      d.fillStyle = '#cbb796';
      d.beginPath();
      d.arc(cx, wy + archR, archR + 7, Math.PI, 0);
      d.lineTo(cx + archR + 7, wy + wh + 6);
      d.lineTo(cx - archR - 7, wy + wh + 6);
      d.closePath();
      d.fill();
      // Decorative sculpted keystone at arch apex
      d.fillStyle = '#e8dcc4';
      d.fillRect(cx - 5, wy - 9, 10, 12);
      h.fillStyle = '#e0e0e0';
      h.fillRect(cx - archR - 7, wy, ww + 14, wh + 6);
      h.fillStyle = '#f4f4f4';
      h.fillRect(cx - 5, wy - 9, 10, 12);

      d.fillStyle = '#334456';
      d.beginPath();
      d.arc(cx, wy + archR, archR, Math.PI, 0);
      d.lineTo(cx + archR, wy + wh);
      d.lineTo(cx - archR, wy + wh);
      d.closePath();
      d.fill();
      s.fillStyle = '#d0deec';
      s.fillRect(cx - archR, wy + archR * 0.3, ww, wh - archR * 0.3);
      h.fillStyle = '#1c1c1c';
      h.fillRect(cx - archR, wy + 6, ww, wh - 6);

      d.fillStyle = '#e0d3ba';
      d.fillRect(cx - 2, wy, 4, wh);
      d.fillRect(cx - archR, wy + archR, ww, 3);
      d.fillRect(cx - archR, wy + wh * 0.68, ww, 3);

      for (let rep = 0; rep < 2; rep++) {
        const idx = r * (cols * 2) + (rep * cols + c);
        if (hash01(idx * 4.3 + 2.1) > 0.58) {
          const ncx = cx + rep * size;
          const lmAlpha = 0.34 + hash01(idx * 11.9 + 3.4) * 0.46;
          n.save();
          n.globalAlpha = lmAlpha;
          n.fillStyle = '#ffe296';
          n.beginPath();
          n.arc(ncx, wy + archR, archR - 2, Math.PI, 0);
          n.lineTo(ncx + archR - 2, wy + wh - 2);
          n.lineTo(ncx - archR + 2, wy + wh - 2);
          n.closePath();
          n.fill();
          n.restore();
          n.fillStyle = '#1e160d';
          n.fillRect(ncx - 2, wy, 4, wh);
          n.fillRect(ncx - archR, wy + archR, ww, 3);
        }
      }
    }
  }

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(specular, 4);
  configureSeamlessTexture(night, 8, 0.5);
  const bump = buildNormalMapFromHeightCanvas('gera_pbr_lm_bump', hCanvas, scene, 2.5);
  return { diffuse, bump, specular, nightEmissive: night };
}

/**
 * 7. Auxiliary (Garages, Sheds, Technical Annexes): clean weathered stucco without windows.
 */
function createAuxiliaryTextures(scene: Scene): FacadeTextureSet {
  const size = 256;
  const diffuse = new DynamicTexture('gera_pbr_aux_diff', size, scene, true);
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const { canvas: hCanvas, ctx: h } = createHeightScratch(size);

  paintPlasterGrain(d, h, size, '#c9c3b6', 0.05, 88.2);
  d.fillStyle = 'rgba(65, 60, 52, 0.18)';
  h.fillStyle = '#5a5a5a';
  for (let x = 0; x < size; x += 64) {
    d.fillRect(x, 0, 2, size);
    h.fillRect(x, 0, 2, size);
  }
  d.fillStyle = '#a59e92';
  d.fillRect(0, size - 24, size, 24);

  configureSeamlessTexture(diffuse, 4);
  const bump = buildNormalMapFromHeightCanvas('gera_pbr_aux_bump', hCanvas, scene, 1.5);
  return { diffuse, bump, specular: null, nightEmissive: null };
}

/**
 * High-res Tiled / Slated / Architectural Gravel Roof Textures WITH Normal Maps.
 */
function createRoofTextureSet(scene: Scene, style: BuildingRoofStyle): RoofTextureSet {
  const size = 256;
  const diffuse = new DynamicTexture(`gera_pbr_roof_${style}_diff`, size, scene, true);
  const ctx = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const { canvas: hCanvas, ctx: h } = createHeightScratch(size);

  if (style === 'terracotta') {
    ctx.fillStyle = '#9c523b';
    ctx.fillRect(0, 0, size, size);
    const tileW = 16;
    const tileH = 16;
    for (let r = 0; r < size / tileH; r++) {
      for (let c = 0; c < size / tileW; c++) {
        const x = c * tileW + (r % 2 === 0 ? 0 : tileW * 0.5) - tileW * 0.5;
        const y = r * tileH;
        const v = hash01(r * 13.7 + c * 7.3);
        const rr = Math.round(145 + v * 34);
        const gg = Math.round(74 + v * 22);
        const bb = Math.round(52 + v * 16);
        ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
        ctx.fillRect(x + 1, y + 1, tileW - 2, tileH - 2);
        ctx.fillStyle = 'rgba(35, 16, 10, 0.28)';
        ctx.fillRect(x, y + tileH - 2, tileW, 2);
        h.fillStyle = '#c8c8c8';
        h.fillRect(x + 1, y + 2, tileW - 2, tileH - 4);
        h.fillStyle = '#383838';
        h.fillRect(x, y + tileH - 2, tileW, 2);
      }
    }
  } else if (style === 'slate') {
    ctx.fillStyle = '#4f5a66';
    ctx.fillRect(0, 0, size, size);
    const tileW = 24;
    const tileH = 16;
    for (let r = 0; r < size / tileH; r++) {
      for (let c = 0; c < size / tileW + 1; c++) {
        const x = c * tileW + (r % 2 === 0 ? 0 : tileW * 0.5) - tileW * 0.5;
        const y = r * tileH;
        const v = hash01(r * 11.1 + c * 5.9);
        const lum = Math.round(68 + v * 24);
        ctx.fillStyle = `rgb(${lum},${lum + 8},${lum + 16})`;
        ctx.fillRect(x + 1, y + 1, tileW - 2, tileH - 2);
        ctx.fillStyle = 'rgba(18, 22, 28, 0.32)';
        ctx.fillRect(x, y + tileH - 2, tileW, 2);
        h.fillStyle = '#bababa';
        h.fillRect(x + 1, y + 2, tileW - 2, tileH - 4);
        h.fillStyle = '#404040';
        h.fillRect(x, y + tileH - 2, tileW, 2);
      }
    }
  } else {
    paintPlasterGrain(ctx, h, size, '#94938d', 0.055, 31.0);
    ctx.strokeStyle = 'rgba(54, 54, 52, 0.24)';
    ctx.lineWidth = 2;
    for (let p = 64; p < size; p += 64) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  }

  configureSeamlessTexture(diffuse, 8);
  const bump = buildNormalMapFromHeightCanvas(`gera_pbr_roof_${style}_bump`, hCanvas, scene, 2.2);
  return { diffuse, bump };
}

export function createArchitecturalTexturePack(scene: Scene): ArchitecturalTexturePack {
  const walls: Record<GeraFacadeStyle, FacadeTextureSet> = {
    gruenderzeit_ochre: createGruenderzeitTextures(scene, 'ochre'),
    gruenderzeit_terracotta: createGruenderzeitTextures(scene, 'terracotta'),
    plattenbau_wbs70: createPlattenbauTextures(scene),
    commercial_modern: createCommercialTextures(scene),
    brick_industrial: createBrickIndustrialTextures(scene),
    landmark_heritage: createLandmarkTextures(scene),
    auxiliary: createAuxiliaryTextures(scene),
  };

  const roofs: Record<BuildingRoofStyle, RoofTextureSet> = {
    terracotta: createRoofTextureSet(scene, 'terracotta'),
    slate: createRoofTextureSet(scene, 'slate'),
    flat: createRoofTextureSet(scene, 'flat'),
  };

  return {
    walls,
    roofs,
    dispose: () => {
      for (const set of Object.values(walls)) {
        set.diffuse.dispose();
        set.bump.dispose();
        set.specular?.dispose();
        set.nightEmissive?.dispose();
      }
      for (const r of Object.values(roofs)) {
        r.diffuse.dispose();
        r.bump.dispose();
      }
    },
  };
}
