import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { BuildingCategory, BuildingRoofStyle } from '../geoImport/cityDataSchema';

export interface FacadeTexturePair {
  readonly diffuse: DynamicTexture;
  readonly nightEmissive: DynamicTexture | null;
}

export interface ArchitecturalTexturePack {
  readonly walls: Record<BuildingCategory, FacadeTexturePair>;
  readonly roofs: Record<BuildingRoofStyle, DynamicTexture>;
  readonly dispose: () => void;
}

function configureSeamlessTexture(tex: DynamicTexture, anisotropy = 8): void {
  tex.update(true);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
  tex.anisotropicFilteringLevel = anisotropy;
}

/**
 * Deterministic pseudo-random helper for subtle natural architectural stucco/stone variation.
 */
function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function paintPlasterGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  baseHex: string,
  grainAlpha = 0.045,
): void {
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(hash01(i * 1.13) * size);
    const y = Math.floor(hash01(i * 2.71 + 9) * size);
    const w = 1 + Math.floor(hash01(i * 3.3) * 4);
    const h = 1 + Math.floor(hash01(i * 4.7) * 3);
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,248,234,${grainAlpha})` : `rgba(42,36,28,${grainAlpha})`;
    ctx.fillRect(x, y, w, h);
  }
}

/**
 * 1. Residential (Thuringian Townhouse / Gründerzeit):
 * Warm cream stucco, subtle floor cornice bands, tall casement windows with stone sills,
 * upper transom bars, shutters/frames, and cozy varied warm lit apartments at night.
 */
function createResidentialTextures(scene: Scene): FacadeTexturePair {
  const size = 512;
  const diffuse = new DynamicTexture('gera_arch_res_diff', size, scene, true);
  const night = new DynamicTexture('gera_arch_res_night', size, scene, true);
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;

  paintPlasterGrain(d, size, '#e8dfd0', 0.04);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    // Classic floor-belt cornice molding
    d.fillStyle = 'rgba(255, 250, 240, 0.45)';
    d.fillRect(0, y0, size, 4);
    d.fillStyle = 'rgba(72, 62, 48, 0.22)';
    d.fillRect(0, y0 + 4, size, 4);

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const wx = x0 + 28;
      const wy = y0 + 22;
      const ww = cw - 56;
      const wh = ch - 42;

      // Recessed stone window surround & lintel
      d.fillStyle = '#d3c8b4';
      d.fillRect(wx - 6, wy - 6, ww + 12, wh + 10);
      d.fillStyle = '#bdb19c';
      d.fillRect(wx - 9, wy + wh + 2, ww + 18, 7); // Stone windowsill
      d.fillStyle = 'rgba(40,34,26,0.28)';
      d.fillRect(wx - 7, wy + wh + 9, ww + 14, 4); // Subtle static sill drop shadow

      // Glass gradient (subtle upper sky reflection -> deeper interior)
      const grad = d.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#5a6b7a');
      grad.addColorStop(0.45, '#3b4a59');
      grad.addColorStop(1, '#2a3542');
      d.fillStyle = grad;
      d.fillRect(wx, wy, ww, wh);

      // Subtle interior curtain hint
      d.fillStyle = 'rgba(235, 226, 210, 0.16)';
      d.fillRect(wx + 2, wy + 2, 11, wh - 4);
      d.fillRect(wx + ww - 13, wy + 2, 11, wh - 4);

      // Crisp German Kreuzstock casement mullions
      d.fillStyle = '#ebe4d6';
      d.fillRect(wx, wy, ww, 3);
      d.fillRect(wx, wy + wh - 3, ww, 3);
      d.fillRect(wx, wy, 3, wh);
      d.fillRect(wx + ww - 3, wy, 3, wh);
      d.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      d.fillRect(wx, wy + wh * 0.34, ww, 3);

      // Cozy varied apartment night glow (~76% lit across varied warm/amber/cream room tones)
      const idx = r * cols + c;
      const lit = hash01(idx * 5.7 + 1.2) > 0.24;
      if (lit) {
        const tone = idx % 4;
        n.fillStyle =
          tone === 0
            ? '#ffe8ae'
            : tone === 1
              ? '#ffc96b'
              : tone === 2
                ? '#ffd988'
                : '#fff0c8';
        n.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        // Keep mullions dark over lit windows
        n.fillStyle = '#181410';
        n.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
        n.fillRect(wx, wy + wh * 0.34, ww, 3);
      }
    }
  }

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(night);
  return { diffuse, nightEmissive: night };
}

/**
 * 2. Commercial (Gera Arcaden / Retail / Modern Office):
 * Clean sandstone & travertine piers, wide modern horizontal ribbon glazing,
 * brushed aluminum mullions, and warm retail/office night illumination.
 */
function createCommercialTextures(scene: Scene): FacadeTexturePair {
  const size = 512;
  const diffuse = new DynamicTexture('gera_arch_com_diff', size, scene, true);
  const night = new DynamicTexture('gera_arch_com_night', size, scene, true);
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;

  paintPlasterGrain(d, size, '#ddd6c8', 0.03);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size, size);

  const rows = 4;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    // Architectural stone spandrel band
    d.fillStyle = '#cfc7b7';
    d.fillRect(0, y0, size, 34);
    d.fillStyle = 'rgba(52, 56, 62, 0.25)';
    d.fillRect(0, y0 + 34, size, 4);

    // Wide modern curtain-wall glass ribbon
    const gy = y0 + 38;
    const gh = ch - 46;
    const grad = d.createLinearGradient(0, gy, 0, gy + gh);
    grad.addColorStop(0, '#6a8296');
    grad.addColorStop(0.5, '#465c70');
    grad.addColorStop(1, '#314252');
    d.fillStyle = grad;
    d.fillRect(0, gy, size, gh);

    // Structural stone piers + slim aluminum mullions
    for (let c = 0; c < 4; c++) {
      const x0 = c * 128;
      // Stone structural pier
      d.fillStyle = '#d7cfc0';
      d.fillRect(x0, y0, 18, ch);
      d.fillStyle = 'rgba(40,42,46,0.22)';
      d.fillRect(x0 + 18, gy, 3, gh);

      // Brushed metal vertical mullion splitting glass bay
      d.fillStyle = '#9aa3ab';
      d.fillRect(x0 + 72, gy, 3, gh);
      d.fillRect(x0 + 18, gy + gh * 0.52, 110, 2);

      // Office / retail backlit night bay (~82% lit)
      const idx = r * 4 + c;
      if (hash01(idx * 3.9 + 7.1) > 0.18) {
        n.fillStyle = idx % 3 === 0 ? '#fff0c4' : idx % 3 === 1 ? '#ffe094' : '#f7c86c';
        n.fillRect(x0 + 21, gy + 3, 104, gh - 6);
        n.fillStyle = '#1b1d20';
        n.fillRect(x0 + 72, gy, 3, gh);
      }
    }
  }

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(night);
  return { diffuse, nightEmissive: night };
}

/**
 * 3. Landmark (Hauptbahnhof, Theater Gera, St. Johanniskirche, Historic Heritage):
 * Dressed ashlar sandstone masonry courses with tall arched heritage windows & golden night glow.
 */
function createLandmarkTextures(scene: Scene): FacadeTexturePair {
  const size = 512;
  const diffuse = new DynamicTexture('gera_arch_lm_diff', size, scene, true);
  const night = new DynamicTexture('gera_arch_lm_night', size, scene, true);
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;

  paintPlasterGrain(d, size, '#e5d9c3', 0.045);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size, size);

  // Subtle dressed ashlar stone horizontal courses
  d.fillStyle = 'rgba(92, 78, 58, 0.14)';
  for (let y = 0; y < size; y += 24) {
    d.fillRect(0, y, size, 2);
  }

  const cols = 4;
  const rows = 3;
  const cw = size / cols;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    // Classical entablature / stone cornice
    d.fillStyle = '#d3c2a4';
    d.fillRect(0, y0, size, 12);
    d.fillStyle = 'rgba(55,44,30,0.26)';
    d.fillRect(0, y0 + 12, size, 4);

    for (let c = 0; c < cols; c++) {
      const cx = c * cw + cw * 0.5;
      const wy = y0 + 32;
      const ww = 60;
      const wh = ch - 52;
      const archR = ww * 0.5;

      // Arched stone frame
      d.fillStyle = '#ccb999';
      d.beginPath();
      d.arc(cx, wy + archR, archR + 7, Math.PI, 0);
      d.lineTo(cx + archR + 7, wy + wh + 6);
      d.lineTo(cx - archR - 7, wy + wh + 6);
      d.closePath();
      d.fill();

      // Arched glass window
      d.fillStyle = '#334252';
      d.beginPath();
      d.arc(cx, wy + archR, archR, Math.PI, 0);
      d.lineTo(cx + archR, wy + wh);
      d.lineTo(cx - archR, wy + wh);
      d.closePath();
      d.fill();

      // Mullions
      d.fillStyle = '#ddd0b8';
      d.fillRect(cx - 2, wy, 4, wh);
      d.fillRect(cx - archR, wy + archR, ww, 3);
      d.fillRect(cx - archR, wy + wh * 0.68, ww, 3);

      // Warm ceremonial golden night lighting (~85% lit)
      if (hash01((r * cols + c) * 4.3 + 2.1) > 0.15) {
        n.fillStyle = '#ffe296';
        n.beginPath();
        n.arc(cx, wy + archR, archR - 2, Math.PI, 0);
        n.lineTo(cx + archR - 2, wy + wh - 2);
        n.lineTo(cx - archR + 2, wy + wh - 2);
        n.closePath();
        n.fill();
        n.fillStyle = '#201910';
        n.fillRect(cx - 2, wy, 4, wh);
        n.fillRect(cx - archR, wy + archR, ww, 3);
      }
    }
  }

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(night);
  return { diffuse, nightEmissive: night };
}

/**
 * 4. Civic (Public / School / University / Plattenbau):
 * Crisp rhythmic modular concrete-and-plaster facade panels with wide multi-pane windows.
 */
function createCivicTextures(scene: Scene): FacadeTexturePair {
  const size = 512;
  const diffuse = new DynamicTexture('gera_arch_civ_diff', size, scene, true);
  const night = new DynamicTexture('gera_arch_civ_night', size, scene, true);
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;
  const n = night.getContext() as unknown as CanvasRenderingContext2D;

  paintPlasterGrain(d, size, '#dcd8cf', 0.035);
  n.fillStyle = '#000000';
  n.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    d.fillStyle = 'rgba(70, 68, 62, 0.18)';
    d.fillRect(0, y0, size, 3);
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      d.fillStyle = 'rgba(70, 68, 62, 0.14)';
      d.fillRect(x0, y0, 2, ch);

      const wx = x0 + 16;
      const wy = y0 + 24;
      const ww = cw - 32;
      const wh = ch - 46;

      d.fillStyle = '#c4beb3';
      d.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      d.fillStyle = '#3f5060';
      d.fillRect(wx, wy, ww, wh);
      d.fillStyle = '#e4e0d8';
      d.fillRect(wx + ww * 0.33, wy, 3, wh);
      d.fillRect(wx + ww * 0.66, wy, 3, wh);

      if (hash01((r * cols + c) * 6.1 + 3.4) > 0.26) {
        n.fillStyle = (r + c) % 3 === 0 ? '#ffebb8' : '#ffd580';
        n.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        n.fillStyle = '#1d1c1a';
        n.fillRect(wx + ww * 0.33, wy, 3, wh);
        n.fillRect(wx + ww * 0.66, wy, 3, wh);
      }
    }
  }

  configureSeamlessTexture(diffuse);
  configureSeamlessTexture(night);
  return { diffuse, nightEmissive: night };
}

/**
 * 5. Auxiliary (Garages / Sheds / Technical Annexes):
 * Clean weathered stucco & panel joints WITHOUT apartment windows.
 */
function createAuxiliaryTextures(scene: Scene): FacadeTexturePair {
  const size = 256;
  const diffuse = new DynamicTexture('gera_arch_aux_diff', size, scene, true);
  const d = diffuse.getContext() as unknown as CanvasRenderingContext2D;

  paintPlasterGrain(d, size, '#c9c3b6', 0.05);
  d.fillStyle = 'rgba(65, 60, 52, 0.18)';
  for (let x = 0; x < size; x += 64) {
    d.fillRect(x, 0, 2, size);
  }
  d.fillStyle = 'rgba(55, 50, 44, 0.2)';
  d.fillRect(0, size - 26, size, 26); // Subtle lower foundation plinth

  configureSeamlessTexture(diffuse, 4);
  return { diffuse, nightEmissive: null };
}

/**
 * Roof textures: Terracotta German clay tiles, Thuringian dark slate shingles, and flat gravel roofs.
 */
function createRoofTexture(
  scene: Scene,
  style: BuildingRoofStyle,
): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture(`gera_arch_roof_${style}`, size, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  if (style === 'terracotta') {
    paintPlasterGrain(ctx, size, '#b3563c', 0.06);
    for (let row = 0; row < 16; row++) {
      const y = row * 16;
      ctx.fillStyle = 'rgba(62, 22, 12, 0.26)';
      ctx.fillRect(0, y + 13, size, 3);
      ctx.fillStyle = 'rgba(235, 160, 120, 0.14)';
      ctx.fillRect(0, y, size, 2);
      const offset = (row % 2) * 8;
      ctx.fillStyle = 'rgba(72, 26, 15, 0.16)';
      for (let x = offset; x < size; x += 16) {
        ctx.fillRect(x, y, 2, 16);
      }
    }
  } else if (style === 'slate') {
    paintPlasterGrain(ctx, size, '#4c545e', 0.055);
    for (let row = 0; row < 16; row++) {
      const y = row * 16;
      ctx.fillStyle = 'rgba(20, 24, 30, 0.28)';
      ctx.fillRect(0, y + 14, size, 2);
      const offset = (row % 2) * 10;
      ctx.fillStyle = 'rgba(130, 145, 165, 0.12)';
      for (let x = offset; x < size; x += 20) {
        ctx.fillRect(x, y, 2, 15);
      }
    }
  } else {
    // Clean modern commercial bitumen / gravel roof (zero striped moiré on large malls like Gera Arcaden!)
    paintPlasterGrain(ctx, size, '#8a8984', 0.055);
    ctx.strokeStyle = 'rgba(58, 58, 54, 0.16)';
    ctx.lineWidth = 2;
    for (let p = 0; p < size; p += 64) {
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

  configureSeamlessTexture(tex, 8);
  return tex;
}

export function createArchitecturalTexturePack(scene: Scene): ArchitecturalTexturePack {
  const walls: Record<BuildingCategory, FacadeTexturePair> = {
    residential: createResidentialTextures(scene),
    commercial: createCommercialTextures(scene),
    landmark: createLandmarkTextures(scene),
    civic: createCivicTextures(scene),
    auxiliary: createAuxiliaryTextures(scene),
  };

  const roofs: Record<BuildingRoofStyle, DynamicTexture> = {
    terracotta: createRoofTexture(scene, 'terracotta'),
    slate: createRoofTexture(scene, 'slate'),
    flat: createRoofTexture(scene, 'flat'),
  };

  return {
    walls,
    roofs,
    dispose: () => {
      for (const pair of Object.values(walls)) {
        pair.diffuse.dispose();
        pair.nightEmissive?.dispose();
      }
      for (const r of Object.values(roofs)) {
        r.dispose();
      }
    },
  };
}

/**
 * True-alpha emissive night-window atlas for additive (`ALPHA_ADD` + `useAlphaFromDiffuseTexture`)
 * illumination over Google Photorealistic 3D Tiles buildings.
 * Background & mullions are 100% transparent (alpha = 0); ~62% of rooms glow warmly
 * with realistic residential/commercial color temperatures so buildings feel lived-in at night.
 */
export function createGoogle3dNightWindowTexture(scene: Scene): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('gera_g3d_night_windows', size, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Transparent background (alpha = 0 -> zero light added to unlit wall areas)
  ctx.clearRect(0, 0, size, size);

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * ch;
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const idx = r * cols + c;
      const roll = hash01(idx * 7.3 + 2.9);
      if (roll < 0.36) continue; // ~64% healthy lived-in lit-window density

      const wx = x0 + 26;
      const wy = y0 + 24;
      const ww = cw - 52;
      const wh = ch - 46;

      // Soft warm light spill halo around each lit window frame
      const glow = ctx.createRadialGradient(
        wx + ww * 0.5,
        wy + wh * 0.5,
        8,
        wx + ww * 0.5,
        wy + wh * 0.5,
        ww * 0.85,
      );
      glow.addColorStop(0, 'rgba(255, 210, 120, 0.36)');
      glow.addColorStop(1, 'rgba(255, 180, 75, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x0 + 4, y0 + 4, cw - 8, ch - 8);

      // Realistic varied interior lighting (warm tungsten, amber, cozy cream, occasional cool desk/TV room)
      const tone = idx % 6;
      const coreHex =
        tone === 0
          ? '#ffe7a0'
          : tone === 1
            ? '#ffc45e'
            : tone === 2
              ? '#ffd67a'
              : tone === 3
                ? '#fff1c7'
                : tone === 4
                  ? '#ffce6e'
                  : '#d4e8ff';
      ctx.fillStyle = coreHex;
      ctx.fillRect(wx, wy, ww, wh);

      // Subtle interior warmth gradient (brighter ceiling lamp / slightly softer lower sill)
      const shade = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      shade.addColorStop(0, 'rgba(255, 255, 245, 0.28)');
      shade.addColorStop(0.65, 'rgba(255, 220, 150, 0.05)');
      shade.addColorStop(1, 'rgba(180, 110, 30, 0.22)');
      ctx.fillStyle = shade;
      ctx.fillRect(wx, wy, ww, wh);

      // Cut transparent casement mullions cleanly through the lit pane
      ctx.clearRect(wx + ww * 0.5 - 2, wy, 4, wh);
      ctx.clearRect(wx, wy + wh * 0.36, ww, 3);
    }
  }

  configureSeamlessTexture(tex, 8);
  return tex;
}
