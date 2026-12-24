"""
Generates 5 authentic, multi-part Blender 5.3.1 architectural hero landmark .glb assets
with procedural PBR textures (Albedo + Tangent-Space Normal + Roughness) for
Gera Tram Simulator (Milestone M15+ — €0, zero proprietary assets):

  1. public/assets/landmarks/gera_heinrichstrasse_canopies.glb
     - Gera's iconic 4 oval corrugated-steel tram hub canopies, glass windscreens, benches,
       illuminated GVB amber LED departure boards & under-canopy night LEDs
  2. public/assets/landmarks/gera_arcaden_hero.glb
     - Gera Arcaden curved blue-glass barrel-vault skylight atrium with mullion grid,
       panelled circular white-stone rotunda pavilion, textured sedum green roof terraces &
       red-and-white storefront awning arches facing Heinrichstraße
  3. public/assets/landmarks/gera_johanniskirche_hero.glb
     - St. Johanniskirche (Julius Hartel, 1881-1885) Neo-Gothic red clinker-brick belfry crown,
       Elbe sandstone quoins & pinnacles, ribbed oxidized-copper/stone octagonal spire,
       ornate tower clocks, stained-glass lancets & gilded cross finial
  4. public/assets/landmarks/gera_theater_hero.glb
     - Theater Gera / Großes Haus (Heinrich Seeling, 1902) Neo-Renaissance & Jugendstil
       ochre-sandstone attic & columned portico gable ("MUSIS SACRUM" frieze + Goethe/Schiller
       medallions + crowning winged gilded Genius), ribbed patinated-copper mansard cupola,
       dormer lucarnes, glazed pilastered lantern & arched glowing grand foyer clerestory
  5. public/assets/landmarks/gera_hbf_hero.glb
     - Gera Hauptbahnhof (Hude & Hennicke, 1880/81 + 1911 Bahnsteighalle) Neo-Renaissance
       dressed sandstone clock gable, illuminated German railway clock face, DB fascia &
       arched steel-and-glass platform train-sheds

Also saves editable master file: assets_src/landmarks/gera_hero_landmarks_m15.blend

Run headlessly:
  blender --background --python tools/generateGeraHeroLandmarksGlb.py
"""

import math
import os
import bmesh
import bpy
import numpy as np

WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BLEND_OUT = os.path.join(WORKSPACE, "assets_src", "landmarks", "gera_hero_landmarks_m15.blend")
GLB_DIR = os.path.join(WORKSPACE, "public", "assets", "landmarks")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# =============================================================================
# PROCEDURAL PBR TEXTURE SYNTHESIS (Albedo + Tangent-Space Normal + Roughness)
# =============================================================================

def _value_noise(h, w, scale, seed=0):
    rng = np.random.default_rng(seed)
    gh = max(2, int(h // scale))
    gw = max(2, int(w // scale))
    grid = rng.random((gh, gw), dtype=np.float32)

    ys = np.linspace(0, gh, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, gw, w, endpoint=False, dtype=np.float32)
    y0 = np.floor(ys).astype(np.int32) % gh
    x0 = np.floor(xs).astype(np.int32) % gw
    y1 = (y0 + 1) % gh
    x1 = (x0 + 1) % gw
    ty = (ys - np.floor(ys))[:, None]
    tx = (xs - np.floor(xs))[None, :]
    ty = ty * ty * (3.0 - 2.0 * ty)
    tx = tx * tx * (3.0 - 2.0 * tx)

    v00 = grid[y0[:, None], x0[None, :]]
    v10 = grid[y0[:, None], x1[None, :]]
    v01 = grid[y1[:, None], x0[None, :]]
    v11 = grid[y1[:, None], x1[None, :]]
    return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty


def fbm_noise(size, seed=0):
    n = np.zeros((size, size), dtype=np.float32)
    n += 0.50 * _value_noise(size, size, max(4, size // 8), seed + 1)
    n += 0.30 * _value_noise(size, size, max(2, size // 20), seed + 2)
    n += 0.20 * _value_noise(size, size, max(1, size // 48), seed + 3)
    return n


def height_to_normal(height_map, strength=2.2):
    """Converts a [0, 1] 2D height map into a tangent-space RGB normal map in [0, 1]."""
    hL = np.roll(height_map, 1, axis=1)
    hR = np.roll(height_map, -1, axis=1)
    hU = np.roll(height_map, 1, axis=0)
    hD = np.roll(height_map, -1, axis=0)
    dx = (hL - hR) * strength
    dy = (hD - hU) * strength
    dz = np.ones_like(height_map)
    inv_len = 1.0 / np.sqrt(dx * dx + dy * dy + dz * dz)
    nx = dx * inv_len * 0.5 + 0.5
    ny = dy * inv_len * 0.5 + 0.5
    nz = dz * inv_len * 0.5 + 0.5
    return np.stack([nx, ny, nz], axis=-1).astype(np.float32)


def array_to_blender_image(name, rgb_float, colorspace="sRGB"):
    """Packs an HxWx3 float32 [0..1] RGB array into a Blender Image (bottom-to-top)."""
    h, w, _ = rgb_float.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = colorspace
    # Flip vertically so row 0 is top of texture (UV v=1)
    flipped = np.flipud(np.clip(rgb_float, 0.0, 1.0))
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = flipped
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def make_textured_mat(
    name,
    albedo_rgb,
    normal_rgb=None,
    roughness_val=0.6,
    roughness_map=None,
    metallic=0.0,
    emit=None,
    emit_strength=0.0,
    normal_strength=1.0,
):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic

    alb_img = array_to_blender_image(f"{name}_albedo", albedo_rgb, colorspace="sRGB")
    alb_node = nt.nodes.new("ShaderNodeTexImage")
    alb_node.image = alb_img
    alb_node.location = (-360, 260)
    nt.links.new(alb_node.outputs["Color"], bsdf.inputs["Base Color"])

    if roughness_map is not None:
        r_rgb = np.stack([roughness_map, roughness_map, roughness_map], axis=-1)
        r_img = array_to_blender_image(f"{name}_rough", r_rgb, colorspace="Non-Color")
        r_node = nt.nodes.new("ShaderNodeTexImage")
        r_node.image = r_img
        r_node.location = (-360, -20)
        nt.links.new(r_node.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = roughness_val

    if normal_rgb is not None:
        n_img = array_to_blender_image(f"{name}_normal", normal_rgb, colorspace="Non-Color")
        n_node = nt.nodes.new("ShaderNodeTexImage")
        n_node.image = n_img
        n_node.location = (-360, -300)
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nmap.location = (-120, -300)
        nt.links.new(n_node.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if emit is not None:
        bsdf.inputs["Emission Color"].default_value = (emit[0], emit[1], emit[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength

    return m


# Tiny 5x7 crisp bitmap font for "MUSIS SACRUM" & departure board labels
FONT_5X7 = {
    "M": ["10001", "11011", "10101", "10001", "10001", "10001", "10001"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "C": ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def draw_bitmap_text(rgb, height, text, cx, cy, scale_x, scale_y, color, bump_val=0.82):
    total_w = len(text) * 6 * scale_x - scale_x
    x0 = int(cx - total_w // 2)
    y0 = int(cy - (7 * scale_y) // 2)
    H, W, _ = rgb.shape
    for i, ch in enumerate(text):
        glyph = FONT_5X7.get(ch, FONT_5X7[" "])
        gx = x0 + i * 6 * scale_x
        for r, row in enumerate(glyph):
            for c, bit in enumerate(row):
                if bit == "1":
                    px0 = max(0, gx + c * scale_x)
                    px1 = min(W, px0 + scale_x)
                    py0 = max(0, y0 + r * scale_y)
                    py1 = min(H, py0 + scale_y)
                    if px1 > px0 and py1 > py0:
                        rgb[py0:py1, px0:px1] = color
                        if height is not None:
                            height[py0:py1, px0:px1] = bump_val


# --- 1. Theater Gera Textures (Heinrich Seeling, 1902 — Neo-Renaissance & Jugendstil) ---

def gen_theater_sandstone(size=256):
    n = fbm_noise(size, seed=101)
    # Warm Gera ochre-sandstone plaster base with Elbe sandstone ashlar courses
    base = np.array([0.84, 0.77, 0.63], dtype=np.float32)
    dark = np.array([0.69, 0.61, 0.48], dtype=np.float32)
    rgb = dark[None, None, :] + (base - dark)[None, None, :] * (0.45 + 0.55 * n[:, :, None])
    h = 0.52 + 0.14 * n

    # Dressed ashlar stone courses & staggered vertical joints
    course_h = size // 8
    for row in range(8):
        y = row * course_h
        rgb[y : y + 2, :] *= 0.78
        h[y : y + 2, :] = 0.25
        # Subtle block-to-block tone variation
        block_w = size // 4
        offset = (block_w // 2) if (row % 2 == 1) else 0
        for col in range(5):
            x = (col * block_w + offset) % size
            rgb[y : y + course_h, x : min(size, x + 2)] *= 0.80
            h[y : y + course_h, x : min(size, x + 2)] = 0.28

    # Decorative pale sandstone cornice & Jugendstil horizontal frieze bands
    for band_y in (0, size // 2 - 4, size - 10):
        rgb[band_y : band_y + 8, :] = np.array([0.89, 0.84, 0.73], dtype=np.float32)
        h[band_y : band_y + 8, :] = 0.85

    rough = np.clip(0.66 + 0.16 * (1.0 - n), 0.45, 0.90)
    return rgb, height_to_normal(h, 2.4), rough


def gen_theater_copper_roof(size=256):
    n = fbm_noise(size, seed=102)
    # Patinated verdigris copper-green with dark slate-copper weathering streaks
    patina = np.array([0.27, 0.51, 0.44], dtype=np.float32)
    aged = np.array([0.19, 0.34, 0.31], dtype=np.float32)
    bright = np.array([0.38, 0.62, 0.53], dtype=np.float32)

    # Vertical oxidation streaking
    streak = _value_noise(size, size, 16, seed=103) * 0.6 + n * 0.4
    rgb = aged[None, None, :] + (patina - aged)[None, None, :] * streak[:, :, None]
    rgb = rgb * 0.82 + bright[None, None, :] * (0.18 * np.clip(n * 1.4 - 0.3, 0, 1)[:, :, None])
    h = 0.48 + 0.12 * n

    # Standing-seam vertical copper ribs every 16 px
    rib_step = size // 16
    for x in range(0, size, rib_step):
        rgb[:, x : min(size, x + 2)] *= 0.72
        rgb[:, min(size - 1, x + 2) : min(size, x + 4)] *= 1.12
        h[:, x : min(size, x + 3)] = 0.90

    # Horizontal lock seams
    for y in range(0, size, size // 4):
        rgb[y : y + 2, :] *= 0.82
        h[y : y + 2, :] = 0.72

    rough = np.clip(0.36 + 0.24 * n, 0.24, 0.68)
    return rgb, height_to_normal(h, 2.8), rough


def gen_theater_foyer_window(size=256):
    """Tall Neo-Renaissance / Jugendstil arched glowing foyer window."""
    n = fbm_noise(size, seed=104)
    # Sandstone surround
    rgb = np.ones((size, size, 3), dtype=np.float32) * np.array([0.84, 0.77, 0.64], dtype=np.float32)
    rgb *= (0.90 + 0.14 * n[:, :, None])
    h = np.full((size, size), 0.78, dtype=np.float32)

    yy, xx = np.mgrid[0:size, 0:size]
    cx = size * 0.5
    arch_cy = size * 0.34
    rx = size * 0.36
    in_arch = ((xx - cx) ** 2 + (yy - arch_cy) ** 2 <= rx ** 2) & (yy <= arch_cy)
    in_rect = (np.abs(xx - cx) <= rx) & (yy > arch_cy) & (yy <= size * 0.90)
    in_glass = in_arch | in_rect

    # Warm golden interior foyer gradient
    grad = 1.0 - 0.25 * (yy / size)
    glass_rgb = np.stack([0.98 * grad, 0.82 * grad, 0.48 * grad], axis=-1)
    rgb[in_glass] = glass_rgb[in_glass]
    h[in_glass] = 0.22

    # Dark bronze Jugendstil mullions & radial arch spokes
    mullion = np.array([0.18, 0.16, 0.14], dtype=np.float32)
    m_mask = in_glass & (
        (np.abs(xx - cx) < 3)
        | (np.abs(yy - arch_cy) < 3)
        | (np.abs(yy - size * 0.62) < 3)
        | (np.abs(xx - (cx - rx * 0.5)) < 2)
        | (np.abs(xx - (cx + rx * 0.5)) < 2)
    )
    rgb[m_mask] = mullion
    h[m_mask] = 0.55

    rough = np.where(in_glass & ~m_mask, 0.14, 0.68).astype(np.float32)
    return rgb, height_to_normal(h, 2.2), rough


def gen_theater_musis_sacrum(w=512, h_px=128):
    """Dressed sandstone frieze with gilded 'MUSIS SACRUM' & Goethe/Schiller medallions."""
    n = _value_noise(h_px, w, 8, seed=105) * 0.6 + _value_noise(h_px, w, 3, seed=106) * 0.4
    rgb = np.ones((h_px, w, 3), dtype=np.float32) * np.array([0.86, 0.79, 0.66], dtype=np.float32)
    rgb *= (0.90 + 0.15 * n[:, :, None])
    height = np.full((h_px, w), 0.55, dtype=np.float32)

    # Molded upper & lower sandstone cornice borders
    rgb[0:10, :] = np.array([0.91, 0.86, 0.74], dtype=np.float32)
    rgb[10:14, :] = np.array([0.62, 0.55, 0.44], dtype=np.float32)
    rgb[-14:-10, :] = np.array([0.62, 0.55, 0.44], dtype=np.float32)
    rgb[-10:, :] = np.array([0.91, 0.86, 0.74], dtype=np.float32)
    height[0:10, :] = 0.88
    height[-10:, :] = 0.88

    # Sculpted Goethe & Schiller circular bronze-gold medallions flanking the inscription
    yy, xx = np.mgrid[0:h_px, 0:w]
    for mcx in (56, w - 56):
        dist = np.sqrt((xx - mcx) ** 2 + (yy - h_px * 0.5) ** 2)
        ring = (dist >= 24) & (dist <= 31)
        inner = dist < 24
        bust = ((xx - mcx) ** 2 / 90.0 + (yy - h_px * 0.46) ** 2 / 140.0 < 1.0) | (
            (xx - mcx) ** 2 / 220.0 + (yy - h_px * 0.68) ** 2 / 70.0 < 1.0
        )
        rgb[inner] = np.array([0.68, 0.58, 0.42], dtype=np.float32)
        rgb[ring] = np.array([0.90, 0.76, 0.34], dtype=np.float32)
        rgb[inner & bust] = np.array([0.88, 0.78, 0.56], dtype=np.float32)
        height[ring] = 0.86
        height[inner & bust] = 0.82

    # Gilded "MUSIS SACRUM" inscription across the center
    gold_col = np.array([0.93, 0.77, 0.30], dtype=np.float32)
    draw_bitmap_text(rgb, height, "MUSIS SACRUM", w // 2, h_px // 2, scale_x=4, scale_y=5, color=gold_col)
    return rgb, height_to_normal(height, 2.6), np.full((h_px, w), 0.52, dtype=np.float32)


def gen_gilded_gold(size=128):
    n = fbm_noise(size, seed=107)
    base = np.array([0.94, 0.78, 0.30], dtype=np.float32)
    shade = np.array([0.78, 0.60, 0.18], dtype=np.float32)
    rgb = shade[None, None, :] + (base - shade)[None, None, :] * (0.55 + 0.45 * n[:, :, None])
    rough = np.clip(0.18 + 0.14 * n, 0.12, 0.38)
    return rgb, height_to_normal(n, 0.9), rough


# --- 2. St. Johanniskirche Textures (Neo-Gothic Clinker Brick & Sandstone) ---

def gen_clinker_brick(size=256):
    n = fbm_noise(size, seed=201)
    rng = np.random.default_rng(202)
    rgb = np.zeros((size, size, 3), dtype=np.float32)
    h = np.full((size, size), 0.72, dtype=np.float32)

    rows = 16
    cols = 8
    rh = size // rows
    cw = size // cols
    mortar = np.array([0.62, 0.58, 0.52], dtype=np.float32)

    for r in range(rows):
        y0 = r * rh
        offset = (cw // 2) if (r % 2 == 1) else 0
        for c in range(cols + 1):
            x0 = (c * cw - offset)
            tone = rng.uniform(0.84, 1.14)
            brick_col = np.array([0.52 * tone, 0.22 * tone, 0.16 * tone], dtype=np.float32)
            xa = max(0, x0 + 2)
            xb = min(size, x0 + cw)
            if xb > xa:
                rgb[y0 + 2 : y0 + rh, xa:xb] = brick_col
        # Mortar lines
        rgb[y0 : y0 + 2, :] = mortar
        h[y0 : y0 + 2, :] = 0.22
        for c in range(cols + 1):
            vx = (c * cw - offset) % size
            rgb[y0 : y0 + rh, vx : min(size, vx + 2)] = mortar
            h[y0 : y0 + rh, vx : min(size, vx + 2)] = 0.22

    rgb *= (0.88 + 0.22 * n[:, :, None])
    rough = np.clip(0.72 + 0.16 * n, 0.55, 0.92)
    return rgb, height_to_normal(h, 2.8), rough


def gen_stained_glass(size=256):
    rgb = np.zeros((size, size, 3), dtype=np.float32)
    h = np.full((size, size), 0.45, dtype=np.float32)
    palette = [
        np.array([0.82, 0.56, 0.18], dtype=np.float32),
        np.array([0.22, 0.36, 0.68], dtype=np.float32),
        np.array([0.68, 0.18, 0.18], dtype=np.float32),
        np.array([0.22, 0.52, 0.34], dtype=np.float32),
        np.array([0.88, 0.72, 0.30], dtype=np.float32),
    ]
    rng = np.random.default_rng(203)
    cell = size // 8
    for r in range(8):
        for c in range(8):
            col = palette[int(rng.integers(0, len(palette)))]
            rgb[r * cell : (r + 1) * cell, c * cell : (c + 1) * cell] = col
    # Lead cames & Gothic lancet mullions
    for i in range(0, size, cell):
        rgb[i : i + 3, :] = 0.12
        rgb[:, i : i + 3] = 0.12
        h[i : i + 3, :] = 0.85
        h[:, i : i + 3] = 0.85
    return rgb, height_to_normal(h, 2.0), np.full((size, size), 0.18, dtype=np.float32)


def gen_clock_face(size=256, dark_dial=False):
    yy, xx = np.mgrid[0:size, 0:size]
    cx = cy = size * 0.5
    dx = xx - cx
    dy = yy - cy
    r = np.sqrt(dx * dx + dy * dy)
    R = size * 0.46

    bg = np.array([0.14, 0.16, 0.20], dtype=np.float32) if dark_dial else np.array([0.96, 0.92, 0.82], dtype=np.float32)
    tick_col = np.array([0.94, 0.78, 0.32], dtype=np.float32) if dark_dial else np.array([0.12, 0.14, 0.18], dtype=np.float32)
    bezel_col = np.array([0.88, 0.72, 0.28], dtype=np.float32) if dark_dial else np.array([0.26, 0.24, 0.22], dtype=np.float32)

    rgb = np.ones((size, size, 3), dtype=np.float32) * bg[None, None, :]
    h = np.full((size, size), 0.5, dtype=np.float32)

    # Outer bezel ring
    bezel = (r >= R * 0.88) & (r <= R)
    rgb[bezel] = bezel_col
    h[bezel] = 0.85

    # 12 hour markers
    ang = np.arctan2(dy, dx)
    for k in range(12):
        ta = k * (2.0 * math.pi / 12.0)
        da = np.abs(np.arctan2(np.sin(ang - ta), np.cos(ang - ta)))
        w_ang = 0.045 if (k % 3 == 0) else 0.025
        in_tick = (r >= R * 0.64) & (r <= R * 0.84) & (da < w_ang)
        rgb[in_tick] = tick_col
        h[in_tick] = 0.72

    # Clock hands (~10:10 iconic pose)
    for hand_ang, hand_len, hand_w in ((-2.6, 0.52, 0.06), (-0.52, 0.72, 0.04)):
        da = np.abs(np.arctan2(np.sin(ang - hand_ang), np.cos(ang - hand_ang)))
        hand = (r <= R * hand_len) & (r >= R * 0.06) & (da < hand_w)
        rgb[hand] = tick_col
        h[hand] = 0.80
    rgb[r < R * 0.08] = bezel_col
    return rgb, height_to_normal(h, 1.8), np.full((size, size), 0.28, dtype=np.float32)


# --- 3. Glass Atrium, Modern Stone, Green Roof, Corrugated Steel & GVB Display ---

def gen_glass_mullions(size=256, tint=(0.26, 0.44, 0.60), frame=(0.72, 0.76, 0.80), grid=4):
    n = fbm_noise(size, seed=301)
    base = np.array(tint, dtype=np.float32)
    rgb = base[None, None, :] * (0.85 + 0.25 * n[:, :, None])
    h = np.full((size, size), 0.35, dtype=np.float32)
    step = size // grid
    fr = np.array(frame, dtype=np.float32)
    for i in range(0, size, step):
        rgb[i : i + 4, :] = fr
        rgb[:, i : i + 4] = fr
        h[i : i + 4, :] = 0.82
        h[:, i : i + 4] = 0.82
    rough = np.where(h > 0.6, 0.38, 0.10).astype(np.float32)
    return rgb, height_to_normal(h, 2.0), rough


def gen_panel_cladding(size=256, base_col=(0.86, 0.84, 0.80), grid=4, seed=302):
    n = fbm_noise(size, seed=seed)
    base = np.array(base_col, dtype=np.float32)
    rgb = base[None, None, :] * (0.93 + 0.10 * n[:, :, None])
    h = 0.60 + 0.06 * n
    step = size // grid
    for i in range(0, size, step):
        rgb[i : i + 2, :] *= 0.78
        rgb[:, i : i + 2] *= 0.78
        h[i : i + 2, :] = 0.25
        h[:, i : i + 2] = 0.25
    return rgb, height_to_normal(h, 2.0), np.full((size, size), 0.56, dtype=np.float32)


def gen_green_roof(size=256):
    n1 = fbm_noise(size, seed=303)
    n2 = _value_noise(size, size, 4, seed=304)
    c1 = np.array([0.22, 0.36, 0.18], dtype=np.float32)
    c2 = np.array([0.38, 0.52, 0.26], dtype=np.float32)
    rgb = c1[None, None, :] + (c2 - c1)[None, None, :] * (0.55 * n1 + 0.45 * n2)[:, :, None]
    h = 0.4 * n1 + 0.6 * n2
    return rgb, height_to_normal(h, 2.6), np.full((size, size), 0.88, dtype=np.float32)


def gen_corrugated_steel(size=256, base_col=(0.68, 0.72, 0.76)):
    n = fbm_noise(size, seed=305)
    xx = np.linspace(0, 16 * 2 * math.pi, size, dtype=np.float32)
    wave = 0.5 + 0.5 * np.sin(xx)[None, :]
    base = np.array(base_col, dtype=np.float32)
    rgb = base[None, None, :] * (0.84 + 0.24 * wave[:, :, None]) * (0.94 + 0.10 * n[:, :, None])
    h = np.broadcast_to(wave, (size, size)).copy()
    rough = np.clip(0.28 + 0.16 * n, 0.20, 0.52)
    return rgb, height_to_normal(h, 2.5), rough


def gen_gvb_departure_board(w=256, h_px=128):
    rgb = np.full((h_px, w, 3), np.array([0.07, 0.08, 0.09], dtype=np.float32))
    amber = np.array([1.0, 0.68, 0.14], dtype=np.float32)
    # 3 crisp LED departure rows (Line badge + destination bar + minutes)
    for row_idx, y in enumerate((22, 56, 90)):
        rgb[y : y + 18, 14:38] = amber
        rgb[y + 3 : y + 15, 50 : 182 - row_idx * 14] = amber * 0.85
        rgb[y + 3 : y + 15, 210:240] = amber
    # Subtle LED dot matrix mask
    rgb[::2, ::2] *= 0.82
    return rgb, None, np.full((h_px, w), 0.24, dtype=np.float32)


def create_materials():
    th_sand_a, th_sand_n, th_sand_r = gen_theater_sandstone(256)
    th_cop_a, th_cop_n, th_cop_r = gen_theater_copper_roof(256)
    th_win_a, th_win_n, th_win_r = gen_theater_foyer_window(256)
    th_mus_a, th_mus_n, th_mus_r = gen_theater_musis_sacrum(512, 128)
    gold_a, gold_n, gold_r = gen_gilded_gold(128)

    jk_brk_a, jk_brk_n, jk_brk_r = gen_clinker_brick(256)
    jk_sg_a, jk_sg_n, jk_sg_r = gen_stained_glass(256)
    jk_clk_a, jk_clk_n, jk_clk_r = gen_clock_face(256, dark_dial=True)

    hbf_clk_a, hbf_clk_n, hbf_clk_r = gen_clock_face(256, dark_dial=False)
    hbf_gl_a, hbf_gl_n, hbf_gl_r = gen_glass_mullions(256, tint=(0.30, 0.44, 0.56), frame=(0.16, 0.19, 0.22), grid=6)

    ga_gl_a, ga_gl_n, ga_gl_r = gen_glass_mullions(256, tint=(0.24, 0.46, 0.66), frame=(0.76, 0.80, 0.84), grid=5)
    ga_ws_a, ga_ws_n, ga_ws_r = gen_panel_cladding(256, base_col=(0.88, 0.86, 0.82), grid=4, seed=310)
    ga_rd_a, ga_rd_n, ga_rd_r = gen_panel_cladding(256, base_col=(0.74, 0.16, 0.15), grid=4, seed=311)
    ga_gr_a, ga_gr_n, ga_gr_r = gen_green_roof(256)

    hc_sl_a, hc_sl_n, hc_sl_r = gen_corrugated_steel(256, base_col=(0.70, 0.74, 0.78))
    hc_dk_a, hc_dk_n, hc_dk_r = gen_panel_cladding(128, base_col=(0.17, 0.20, 0.24), grid=2, seed=312)
    hc_dp_a, _, hc_dp_r = gen_gvb_departure_board(256, 128)
    db_a, db_n, db_r = gen_panel_cladding(128, base_col=(0.10, 0.24, 0.48), grid=2, seed=313)

    return {
        # Theater Gera dedicated PBR materials
        "theater_sandstone": make_textured_mat("lm_theater_sandstone", th_sand_a, th_sand_n, roughness_map=th_sand_r),
        "theater_copper": make_textured_mat("lm_theater_copper", th_cop_a, th_cop_n, roughness_map=th_cop_r, metallic=0.38),
        "theater_foyer_win": make_textured_mat(
            "lm_theater_foyer_warm_led_night", th_win_a, th_win_n, roughness_map=th_win_r,
            emit=(1.0, 0.86, 0.56), emit_strength=0.42,
        ),
        "theater_musis": make_textured_mat("lm_theater_musis_sacrum", th_mus_a, th_mus_n, roughness_map=th_mus_r),
        "gold": make_textured_mat("lm_gold_night", gold_a, gold_n, roughness_map=gold_r, metallic=0.88),

        # Shared & Landmark-Specific PBR materials
        "sandstone": make_textured_mat("lm_sandstone", th_sand_a, th_sand_n, roughness_map=th_sand_r),
        "copper_green": make_textured_mat("lm_copper_green", th_cop_a, th_cop_n, roughness_map=th_cop_r, metallic=0.35),
        "brick_red": make_textured_mat("lm_brick_red", jk_brk_a, jk_brk_n, roughness_map=jk_brk_r),
        "stained_glass": make_textured_mat(
            "lm_stained_glass_night", jk_sg_a, jk_sg_n, roughness_map=jk_sg_r, metallic=0.1,
        ),
        "jk_clock": make_textured_mat(
            "lm_jk_clock_warm_led_night", jk_clk_a, jk_clk_n, roughness_map=jk_clk_r,
            emit=(1.0, 0.86, 0.55), emit_strength=0.38,
        ),
        "hbf_clock": make_textured_mat(
            "lm_hbf_clock_warm_led_night", hbf_clk_a, hbf_clk_n, roughness_map=hbf_clk_r,
            emit=(1.0, 0.92, 0.72), emit_strength=0.40,
        ),
        "hbf_shed_glass": make_textured_mat(
            "lm_hbf_glass_atrium_night", hbf_gl_a, hbf_gl_n, roughness_map=hbf_gl_r, metallic=0.28,
        ),
        "db_blue": make_textured_mat("lm_db_blue", db_a, db_n, roughness_map=db_r, metallic=0.22),
        "glass_atrium": make_textured_mat(
            "lm_glass_atrium_night", ga_gl_a, ga_gl_n, roughness_map=ga_gl_r, metallic=0.25,
        ),
        "glass_clear": make_textured_mat(
            "lm_glass_clear", ga_gl_a, ga_gl_n, roughness_val=0.14, metallic=0.18,
        ),
        "white_stone": make_textured_mat("lm_white_stone", ga_ws_a, ga_ws_n, roughness_map=ga_ws_r),
        "arcaden_red": make_textured_mat("lm_arcaden_red", ga_rd_a, ga_rd_n, roughness_map=ga_rd_r, metallic=0.08),
        "green_roof": make_textured_mat("lm_green_roof", ga_gr_a, ga_gr_n, roughness_map=ga_gr_r),
        "steel_silver": make_textured_mat("lm_steel_silver", hc_sl_a, hc_sl_n, roughness_map=hc_sl_r, metallic=0.58),
        "steel_dark": make_textured_mat("lm_steel_dark", hc_dk_a, hc_dk_n, roughness_map=hc_dk_r, metallic=0.62),
        "warm_led": make_textured_mat(
            "lm_warm_led_night", th_win_a, th_win_n, roughness_val=0.22,
            emit=(1.0, 0.88, 0.62), emit_strength=0.45,
        ),
        "display_amber": make_textured_mat(
            "lm_display_night", hc_dp_a, None, roughness_map=hc_dp_r,
            emit=(1.0, 0.68, 0.14), emit_strength=0.65,
        ),
    }


# =============================================================================
# DETERMINISTIC BMESH UV PROJECTION (Headless-Safe, Zero Distortion)
# =============================================================================

def apply_box_uv(obj, uv_scale=0.18):
    """Applies clean world-scaled box/triplanar UVs to every face of a mesh."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_scale, co.y * uv_scale
            elif ax >= ay and ax >= az:
                u, v = co.y * uv_scale, co.z * uv_scale
            else:
                u, v = co.x * uv_scale, co.z * uv_scale
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(obj.data)
    bm.free()


def apply_unit_face_uv(obj):
    """Maps each face's local bounding box cleanly to [0, 1] x [0, 1] (for signs, friezes, clocks, windows)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        coords = []
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                coords.append((co.x, co.y))
            elif ax >= ay and ax >= az:
                coords.append((co.y, co.z))
            else:
                coords.append((co.x, co.z))
        us = [c[0] for c in coords]
        vs = [c[1] for c in coords]
        min_u, max_u = min(us), max(us)
        min_v, max_v = min(vs), max(vs)
        span_u = max(1e-5, max_u - min_u)
        span_v = max(1e-5, max_v - min_v)
        for loop, (u, v) in zip(face.loops, coords):
            loop[uv_layer].uv = ((u - min_u) / span_u, (v - min_v) / span_v)
    bm.to_mesh(obj.data)
    bm.free()


def add_box(col, name, dims, loc, mat, rot=(0, 0, 0), uv_mode="box", uv_scale=0.18):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if uv_mode == "unit":
        apply_unit_face_uv(obj)
    else:
        apply_box_uv(obj, uv_scale)
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_cyl(col, name, radius, depth, loc, mat, rot=(0, 0, 0), verts=16, uv_mode="box", uv_scale=0.18):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    if uv_mode == "unit":
        apply_unit_face_uv(obj)
    else:
        apply_box_uv(obj, uv_scale)
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_cone(col, name, r1, r2, depth, loc, mat, rot=(0, 0, 0), verts=8, uv_scale=0.16):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    apply_box_uv(obj, uv_scale)
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def join_by_material(col, prefix):
    by_mat = {}
    for obj in list(col.objects):
        if obj.type != "MESH" or not obj.data.materials:
            continue
        by_mat.setdefault(obj.data.materials[0].name, []).append(obj)

    for mat_name, objs in by_mat.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        joined = bpy.context.active_object
        joined.name = f"{prefix}_{mat_name}"
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


# =============================================================================
# 1. HEINRICHSTRASSE 4 OVAL TRAM HUB CANOPIES (Gera's central interchange)
# =============================================================================
def build_heinrichstrasse_canopies(mats):
    col = bpy.data.collections.new("HeinrichstrasseCanopies")
    bpy.context.scene.collection.children.link(col)

    canopy_centers = [
        (-9.5, 20.0),
        (10.5, 20.0),
        (-9.5, -18.5),
        (10.5, -18.5),
    ]

    for idx, (cx, cy) in enumerate(canopy_centers):
        length = 26.0
        width = 5.4
        roof_z = 3.85

        add_box(col, f"hc_roof_mid_{idx}", (width, length - width, 0.24), (cx, cy, roof_z), mats["steel_silver"], uv_scale=0.25)
        add_cyl(col, f"hc_roof_n_{idx}", width * 0.5, 0.24, (cx, cy + (length - width) * 0.5, roof_z), mats["steel_silver"], verts=16, uv_scale=0.25)
        add_cyl(col, f"hc_roof_s_{idx}", width * 0.5, 0.24, (cx, cy - (length - width) * 0.5, roof_z), mats["steel_silver"], verts=16, uv_scale=0.25)

        add_box(col, f"hc_rim_{idx}", (width + 0.14, length - width, 0.12), (cx, cy, roof_z + 0.1), mats["steel_dark"])
        for ry in range(-9, 10, 3):
            add_box(col, f"hc_rib_{idx}_{ry}", (width - 0.3, 0.16, 0.08), (cx, cy + ry, roof_z + 0.16), mats["steel_dark"])

        add_box(col, f"hc_led_{idx}", (0.85, length - 5.0, 0.08), (cx, cy, roof_z - 0.16), mats["warm_led"])

        for py in (-8.5, 0.0, 8.5):
            add_cyl(col, f"hc_col_{idx}_{py}", 0.14, roof_z, (cx, cy + py, roof_z * 0.5), mats["steel_dark"], verts=10)
        add_box(col, f"hc_glass_{idx}", (0.1, 7.5, 2.2), (cx, cy, 1.25), mats["glass_clear"], uv_scale=0.35)
        add_box(col, f"hc_bench_{idx}", (0.65, 3.6, 0.48), (cx + (0.6 if cx < 0 else -0.6), cy, 0.45), mats["steel_dark"])
        add_box(col, f"hc_disp_{idx}", (0.95, 0.18, 0.48), (cx, cy + 5.5, 3.05), mats["steel_dark"])
        add_box(col, f"hc_disp_face_{idx}", (0.84, 0.22, 0.34), (cx, cy + 5.5, 3.05), mats["display_amber"], uv_mode="unit")

    join_by_material(col, "heinrichstrasse")
    return col


# =============================================================================
# 2. GERA ARCADEN ARCHITECTURAL CROWN (Curved Glass Barrel Vault + Rotunda + Green Roofs)
# =============================================================================
def build_gera_arcaden_hero(mats):
    col = bpy.data.collections.new("GeraArcadenHero")
    bpy.context.scene.collection.children.link(col)

    # Mounted directly atop Gera Arcaden's verified TLBG LoD2 mall roof crown
    # (Google Maps 50.87585 N, 12.07785 E -> local X = -74.0 m, Z = -480.0 m, Y = 17.55 m)
    # Local +Y runs NE-SW parallel to Heinrichstraße (44 deg), +X faces SE toward Heinrichstraße.
    vault_len = 50.0
    vault_r = 5.8
    add_cyl(col, "ga_vault_glass", vault_r, vault_len, (0.0, 2.0, 0.5), mats["glass_atrium"], (math.pi / 2, 0, 0), verts=18, uv_scale=0.14)
    for ry in range(-22, 27, 6):
        add_cyl(col, f"ga_rib_{ry}", vault_r + 0.18, 0.32, (0.0, ry, 0.5), mats["steel_silver"], (math.pi / 2, 0, 0), verts=18)
    add_box(col, "ga_spine", (0.42, vault_len + 0.6, 0.42), (0.0, 2.0, 0.5 + vault_r + 0.1), mats["steel_silver"])

    # Signature circular white-stone rotunda pavilion at the SW end of the mall atrium
    add_cyl(col, "ga_rotunda_drum", 8.8, 3.8, (0.0, -27.5, 1.8), mats["white_stone"], verts=24, uv_scale=0.18)
    add_cyl(col, "ga_rotunda_cap", 8.2, 0.55, (0.0, -27.5, 3.8), mats["white_stone"], verts=24, uv_scale=0.18)
    add_cyl(col, "ga_rotunda_gl", 8.4, 1.3, (0.0, -27.5, 2.3), mats["glass_atrium"], verts=24, uv_scale=0.22)

    # Planted sedum green roof terraces flanking the barrel vault inside the mall roof boundary
    add_box(col, "ga_green_w", (18.0, 46.0, 0.32), (-15.5, 2.0, 0.2), mats["green_roof"], uv_scale=0.12)
    add_box(col, "ga_green_e", (14.0, 46.0, 0.32), (13.5, 2.0, 0.2), mats["green_roof"], uv_scale=0.12)
    add_box(col, "ga_green_s", (36.0, 10.0, 0.32), (0.0, -37.0, 0.2), mats["green_roof"], uv_scale=0.12)

    # Signature Gera Arcaden red storefront arches & glass entrance canopy facing Heinrichstraße (+X SE)
    for ay in range(-20, 25, 8):
        add_box(col, f"ga_red_arch_{ay}", (1.4, 5.4, 3.6), (33.0, ay, -15.6), mats["arcaden_red"], uv_scale=0.22)
        add_box(col, f"ga_shop_win_{ay}", (1.55, 4.0, 2.5), (33.15, ay, -15.9), mats["warm_led"], uv_mode="unit")
    add_box(col, "ga_ent_canopy", (4.2, 20.0, 0.28), (35.2, 0.0, -13.2), mats["glass_clear"], uv_scale=0.22)
    add_box(col, "ga_ent_frame", (4.4, 20.2, 0.16), (35.2, 0.0, -13.05), mats["steel_silver"])

    join_by_material(col, "gera_arcaden")
    return col


# =============================================================================
# 3. ST. JOHANNISKIRCHE GERA (Neo-Gothic Clinker Brick Belfry & 72 m Spire)
# =============================================================================
def build_johanniskirche_hero(mats):
    col = bpy.data.collections.new("JohanniskircheHero")
    bpy.context.scene.collection.children.link(col)

    add_box(col, "jk_belfry", (9.2, 9.2, 11.5), (0.0, 0.0, 5.75), mats["brick_red"], uv_scale=0.22)
    add_box(col, "jk_cornice", (9.8, 9.8, 0.8), (0.0, 0.0, 11.6), mats["sandstone"], uv_scale=0.24)
    # Pale sandstone corner buttress quoins
    for sx in (-4.55, 4.55):
        for sy in (-4.55, 4.55):
            add_box(col, f"jk_quoin_{sx}_{sy}", (0.75, 0.75, 11.4), (sx, sy, 5.7), mats["sandstone"], uv_scale=0.24)
            add_cone(col, f"jk_pin_{sx}_{sy}", 0.95, 0.08, 6.2, (sx, sy, 14.8), mats["sandstone"], verts=6, uv_scale=0.22)

    for ang in (0, math.pi / 2, math.pi, -math.pi / 2):
        dx = math.sin(ang) * 4.66
        dy = math.cos(ang) * 4.66
        add_box(col, f"jk_win_{ang:.1f}", (2.2, 0.18, 6.2), (dx, dy, 5.8), mats["stained_glass"], (0, 0, -ang), uv_mode="unit")
        add_cyl(col, f"jk_clk_{ang:.1f}", 1.35, 0.16, (dx * 1.01, dy * 1.01, 10.0), mats["jk_clock"], (math.pi / 2, 0, -ang), verts=16, uv_mode="unit")

    add_cone(col, "jk_spire", 4.5, 0.22, 22.0, (0.0, 0.0, 22.8), mats["copper_green"], verts=8, uv_scale=0.14)
    add_cyl(col, "jk_cross_v", 0.14, 3.6, (0.0, 0.0, 35.2), mats["gold"], verts=8)
    add_box(col, "jk_cross_h", (1.9, 0.22, 0.24), (0.0, 0.0, 35.8), mats["gold"])

    join_by_material(col, "johanniskirche")
    return col


# =============================================================================
# 4. THEATER GERA — GROßES HAUS (Heinrich Seeling, 1902: Neo-Renaissance & Jugendstil)
# =============================================================================
def build_theater_hero(mats):
    col = bpy.data.collections.new("TheaterGeraHero")
    bpy.context.scene.collection.children.link(col)

    # 1. Dressed ochre-sandstone upper stage-house & attic drum with cornice moldings
    add_box(col, "th_base", (22.4, 26.4, 3.8), (0.0, 0.0, 1.9), mats["theater_sandstone"], uv_scale=0.14)
    add_box(col, "th_cornice_low", (23.2, 27.2, 0.45), (0.0, 0.0, 0.25), mats["theater_sandstone"], uv_scale=0.18)
    add_box(col, "th_cornice_top", (23.4, 27.4, 0.55), (0.0, 0.0, 3.95), mats["theater_sandstone"], uv_scale=0.18)

    # Corner & flank Neo-Renaissance pilasters
    for px in (-11.0, -5.5, 5.5, 11.0):
        for py in (-13.0, 13.0):
            add_box(col, f"th_pil_{px}_{py}", (0.95, 0.7, 3.8), (px, py, 1.9), mats["theater_sandstone"], uv_scale=0.18)

    # 2. Grand Front Schaufassade Portico Gable ("MUSIS SACRUM" + Goethe/Schiller + Winged Genius)
    # 6 classical columns across the front portico balcony (+Y facing Theaterplatz/Altstadt)
    for cx in (-7.5, -4.5, -1.5, 1.5, 4.5, 7.5):
        add_cyl(col, f"th_col_{cx}", 0.36, 3.4, (cx, 13.55, 1.9), mats["theater_sandstone"], verts=12, uv_scale=0.22)
    # Inscribed "MUSIS SACRUM" frieze plaque above the columns
    add_box(col, "th_frieze_bg", (16.4, 0.65, 2.2), (0.0, 13.5, 4.85), mats["theater_sandstone"], uv_scale=0.18)
    add_box(col, "th_musis_plaque", (15.6, 0.16, 1.95), (0.0, 13.86, 4.85), mats["theater_musis"], uv_mode="unit")
    # Stepped triangular Neo-Renaissance front pediment gable
    add_box(col, "th_ped_1", (17.2, 0.9, 0.45), (0.0, 13.5, 6.1), mats["theater_sandstone"], uv_scale=0.18)
    add_box(col, "th_ped_2", (12.4, 0.8, 0.95), (0.0, 13.45, 6.75), mats["theater_sandstone"], uv_scale=0.18)
    add_box(col, "th_ped_3", (6.8, 0.75, 0.85), (0.0, 13.4, 7.55), mats["theater_sandstone"], uv_scale=0.18)
    # Crowning winged gilded Genius statue (after Achim Meißner) at the gable apex!
    add_cyl(col, "th_genius_ped", 0.72, 0.65, (0.0, 13.45, 8.2), mats["theater_sandstone"], verts=10)
    add_cyl(col, "th_genius_body", 0.34, 2.2, (0.0, 13.45, 9.55), mats["gold"], verts=10)
    add_box(col, "th_genius_wing_l", (1.65, 0.16, 0.85), (-0.85, 13.35, 9.9), mats["gold"], (0, 0.32, 0.18))
    add_box(col, "th_genius_wing_r", (1.65, 0.16, 0.85), (0.85, 13.35, 9.9), mats["gold"], (0, -0.32, -0.18))

    # 3. Ribbed patinated-copper mansard cupola + dormer lucarnes + glowing lantern + finial
    add_cone(col, "th_cupola_lower", 11.8, 6.2, 7.2, (0.0, 1.5, 7.7), mats["theater_copper"], verts=16, uv_scale=0.14)
    add_cyl(col, "th_cupola_ring", 6.5, 0.65, (0.0, 1.5, 11.45), mats["theater_sandstone"], verts=16, uv_scale=0.18)
    # 4 dormer lucarnes with warm glowing arched windows around the cupola skirt
    for ang in (0, math.pi / 2, math.pi, -math.pi / 2):
        lx = math.sin(ang) * 9.2
        ly = 1.5 + math.cos(ang) * 9.2
        add_box(col, f"th_dormer_{ang:.1f}", (2.6, 2.2, 2.6), (lx, ly, 5.9), mats["theater_sandstone"], (0, 0, -ang), uv_scale=0.22)
        add_box(
            col, f"th_dormer_win_{ang:.1f}", (1.7, 0.22, 1.9),
            (lx + math.sin(ang) * 1.12, ly + math.cos(ang) * 1.12, 5.85),
            mats["theater_foyer_win"], (0, 0, -ang), uv_mode="unit",
        )
        add_cone(col, f"th_dormer_cap_{ang:.1f}", 1.85, 0.15, 1.4, (lx, ly, 7.85), mats["theater_copper"], verts=4, uv_scale=0.22)

    # Glazed pilastered lantern drum
    add_cyl(col, "th_lantern", 3.6, 3.4, (0.0, 1.5, 13.4), mats["theater_foyer_win"], verts=16, uv_scale=0.25)
    for k in range(8):
        ka = k * (math.pi / 4.0)
        add_cyl(col, f"th_lan_pil_{k}", 0.22, 3.6, (math.sin(ka) * 3.72, 1.5 + math.cos(ka) * 3.72, 13.4), mats["theater_sandstone"], verts=8)

    # Upper curved bell dome cap & gilded finial spire
    add_cone(col, "th_finial_dome", 4.1, 1.3, 2.6, (0.0, 1.5, 16.35), mats["theater_copper"], verts=16, uv_scale=0.18)
    add_cone(col, "th_finial_tip", 1.3, 0.14, 1.8, (0.0, 1.5, 18.5), mats["theater_copper"], verts=12, uv_scale=0.22)
    add_cyl(col, "th_gold_tip", 0.26, 2.0, (0.0, 1.5, 20.1), mats["gold"], verts=10)

    # 4. Warm glowing Neo-Renaissance / Jugendstil arched grand foyer windows (front & flanks)
    for wx in (-6.0, -3.0, 0.0, 3.0, 6.0):
        add_box(col, f"th_foyer_n_{wx}", (2.1, 0.26, 2.7), (wx, 13.26, 1.95), mats["theater_foyer_win"], uv_mode="unit")
    for wy in (-8.0, -4.0, 0.0, 4.0, 8.0):
        add_box(col, f"th_foyer_e_{wy}", (0.26, 2.1, 2.7), (11.26, wy, 1.95), mats["theater_foyer_win"], uv_mode="unit")
        add_box(col, f"th_foyer_w_{wy}", (0.26, 2.1, 2.7), (-11.26, wy, 1.95), mats["theater_foyer_win"], uv_mode="unit")

    join_by_material(col, "theater_gera")
    return col


# =============================================================================
# 5. GERA HAUPTBAHNHOF (Historic Clock Gable & Curved Glass Platform Train-Shed)
# =============================================================================
def build_hbf_hero(mats):
    col = bpy.data.collections.new("GeraHbfHero")
    bpy.context.scene.collection.children.link(col)

    add_box(col, "hbf_gable", (15.0, 3.2, 5.2), (0.0, 0.0, 2.6), mats["sandstone"], uv_scale=0.18)
    add_box(col, "hbf_pediment", (16.0, 3.6, 0.7), (0.0, 0.0, 5.4), mats["sandstone"], uv_scale=0.18)
    add_cyl(col, "hbf_clock", 1.55, 0.24, (0.0, 1.72, 2.9), mats["hbf_clock"], (math.pi / 2, 0, 0), verts=16, uv_mode="unit")
    add_box(col, "hbf_fascia", (13.6, 0.3, 1.4), (0.0, 1.78, 0.8), mats["db_blue"], uv_scale=0.22)

    for py in (-10.0, -24.0):
        add_cyl(col, f"hbf_shed_{py}", 5.2, 44.0, (-22.0, py, -1.6), mats["hbf_shed_glass"], (0, math.pi / 2, 0), verts=14, uv_scale=0.14)
        for rx in range(-42, 2, 7):
            add_cyl(col, f"hbf_rib_{py}_{rx}", 5.38, 0.28, (rx, py, -1.6), mats["steel_dark"], (0, math.pi / 2, 0), verts=14)

    join_by_material(col, "gera_hbf")
    return col


# =============================================================================
# 6. HAUPTBAHNHOF / THEATER UNDER-BRIDGE TRAM STATION & RAILWAY VIADUCT (Bahnhofsbrücke)
# =============================================================================
def build_hbf_bridge_station(mats):
    col = bpy.data.collections.new("GeraHbfBridgeStation")
    bpy.context.scene.collection.children.link(col)

    # Mounted directly over the Hauptbahnhof/Theater tram stop (x = -188.0, z = 263.3)
    # Local +X runs WNW->ESE along the tram tracks; local +Y runs SSW->NNE along the DB rails.
    # Clearance below bridge soffit = 5.10 m (plenty for 3.5 m trams + 5.0 m catenary);
    # Bridge deck top = 5.58 m (directly supporting the +5.6 m elevated DB mainline rails!).
    bridge_len_x = 64.0   # Spans all parallel DB railway tracks overhead
    bridge_span_y = 26.0  # Spans tram tracks + both passenger platforms + street corridor

    # Main concrete/steel railway bridge deck slab
    add_box(col, "hbf_br_deck", (bridge_len_x, bridge_span_y, 0.56), (0.0, 0.0, 5.32), mats["white_stone"], uv_scale=0.12)
    # Dark steel structural side girders, railings & DB blue fascia over the West & East tram portals (x = +-32 m)
    # so the DB mainline tracks enter/exit cleanly along +-Y while trams pass underneath along +-X!
    for sx in (-bridge_len_x * 0.5, bridge_len_x * 0.5):
        add_box(col, f"hbf_br_girder_{sx}", (0.65, bridge_span_y + 0.4, 1.35), (sx, 0.0, 5.75), mats["steel_dark"], uv_scale=0.2)
        add_box(col, f"hbf_br_rail_{sx}", (0.18, bridge_span_y + 0.4, 0.32), (sx, 0.0, 6.72), mats["steel_silver"], uv_scale=0.2)
        add_box(col, f"hbf_br_fascia_{sx}", (0.22, 18.0, 0.55), (sx + (0.38 if sx > 0 else -0.38), 0.0, 5.85), mats["db_blue"], uv_scale=0.2)

    # Massive concrete abutments on North/South outer flanks (keeping central 21 m underpass wide open!)
    for sy in (-12.4, 12.4):
        add_box(col, f"hbf_br_abut_{sy}", (bridge_len_x, 1.8, 5.2), (0.0, sy, 2.6), mats["white_stone"], uv_scale=0.14)

    # Dark-steel structural support piers positioned safely on outer platform edges (y = +-9.4 m)
    for px in (-26.0, -13.0, 0.0, 13.0, 26.0):
        for py in (-9.4, 9.4):
            add_cyl(col, f"hbf_br_pier_{px}_{py}", 0.38, 5.1, (px, py, 2.55), mats["steel_dark"], verts=12)
        # Overhead steel cross-beam ribs under the soffit
        add_box(col, f"hbf_br_rib_{px}", (0.45, bridge_span_y - 1.2, 0.34), (px, 0.0, 4.95), mats["steel_dark"])

    # Warm glowing under-bridge tram station ceiling LED light strips illuminating both platforms
    for ly in (-4.8, 0.0, 4.8):
        add_box(col, f"hbf_br_led_{ly}", (bridge_len_x - 8.0, 0.55, 0.1), (0.0, ly, 4.98), mats["warm_led"])

    # Hanging GVB amber LED departure boards under the bridge soffit for both platform directions
    for dx, dy in ((-8.0, -5.2), (8.0, 5.2)):
        add_box(col, f"hbf_br_disp_{dx}", (1.15, 0.22, 0.52), (dx, dy, 4.25), mats["steel_dark"])
        add_box(col, f"hbf_br_disp_face_{dx}", (1.02, 0.26, 0.38), (dx, dy, 4.25), mats["display_amber"], uv_mode="unit")

    join_by_material(col, "gera_hbf_bridge")
    return col


def export_col(col, path):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in col.objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=85,
    )


def main():
    clear_scene()
    mats = create_materials()

    exports = [
        (build_heinrichstrasse_canopies(mats), os.path.join(GLB_DIR, "gera_heinrichstrasse_canopies.glb")),
        (build_gera_arcaden_hero(mats), os.path.join(GLB_DIR, "gera_arcaden_hero.glb")),
        (build_johanniskirche_hero(mats), os.path.join(GLB_DIR, "gera_johanniskirche_hero.glb")),
        (build_theater_hero(mats), os.path.join(GLB_DIR, "gera_theater_hero.glb")),
        (build_hbf_hero(mats), os.path.join(GLB_DIR, "gera_hbf_hero.glb")),
        (build_hbf_bridge_station(mats), os.path.join(GLB_DIR, "gera_hbf_bridge_station.glb")),
    ]

    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    os.makedirs(GLB_DIR, exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print("Exported M15+ Textured Blender Hero Landmarks:")
    for col, out_path in exports:
        export_col(col, out_path)
        print(f"  - {os.path.relpath(out_path, WORKSPACE)}: {os.path.getsize(out_path) / 1024:.1f} kB")


if __name__ == "__main__":
    main()
