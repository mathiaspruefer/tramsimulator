"""
Reproducible Blender 5.3.1 headless generator for Gera Tram Simulator:
Generates 4 authentic, detailed real-length Gera (GVB) tram models with working bi-parting
plug-sliding door leaves on EVERY car module + a realistically sculpted European road car:
  1. Stadler TINA (NGT12G, 43.9 m, 5 sections, 2.40 m wide)
     - gera_tina_end.glb, gera_tina_mid.glb, gera_tina_panto.glb
  2. Alstom / Bombardier NGT8G (27.6 m, 3 sections, 2.40 m wide)
     - gera_ngt8g_end.glb, gera_ngt8g_center.glb
  3. ČKD Tatra KTNF8 (26.6 m, 3 sections, 2.20 m wide, retro cabs + lowered C-section)
     - gera_tatra_end.glb, gera_tatra_lowmid.glb
  4. ČKD Tatra KT4DMC Doppeltraktion (38.0 m, 2 coupled twin-section Tatras)
     - gera_tatra_rear.glb, gera_coupler.glb
  5. Sculpted European road sedan with beveled hood/roof, pillars, mirrors, grille,
     license plates, alloy rims & recessed glazing (public/assets/vehicles/ambient_sedan.glb)

Source editable .blend saved to: assets_src/trams/gera_fleet_models_m14.blend
Run via:
  blender --background --python tools/generateGeraFleetModelsGlb.py
"""

import math
import os
import bpy
import bmesh
import numpy as np

WORKSPACE = os.path.abspath(os.getcwd())
BLEND_OUT = os.path.join(WORKSPACE, "assets_src", "trams", "gera_fleet_models_m14.blend")
TRAM_GLB_DIR = os.path.join(WORKSPACE, "public", "assets", "trams")
VEH_GLB_DIR = os.path.join(WORKSPACE, "public", "assets", "vehicles")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_packed_image(name, width, height, rgba_array):
    """Creates a packed Blender image from a (H, W, 4) float32 numpy array in [0..1]."""
    img = bpy.data.images.new(name=name, width=width, height=height, alpha=True)
    flat = np.clip(rgba_array, 0.0, 1.0).astype(np.float32).ravel()
    img.pixels.foreach_set(flat)
    img.pack()
    return img


def build_sedan_paint_texture():
    """Neutral metallic clearcoat car-body PBR texture (panel seams, sills, micro-flake)."""
    w, h = 512, 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    # Base clean bright white-silver (so ThinInstance per-car tinting stays vibrant!)
    rng = np.random.default_rng(42)
    flake = (rng.random((h, w)).astype(np.float32) - 0.5) * 0.032
    base = np.full((h, w), 0.965, dtype=np.float32) + flake

    # Soft vertical clearcoat shading gradient (bright upper shoulder, subtly darker rocker sill)
    sill_ao = 0.84 + 0.16 * np.clip(v * 2.6, 0.0, 1.0)
    shoulder_sheen = 1.0 + 0.035 * np.exp(-((v - 0.68) ** 2) / 0.015)
    base *= sill_ao * shoulder_sheen

    # Crisp subtle door-gap & hood/trunk shutlines (repeating clean automotive panel seams)
    for seam_u in (0.19, 0.50, 0.81):
        dist = np.abs(u - seam_u)
        seam = np.clip(dist / 0.0045, 0.0, 1.0)
        base *= 0.68 + 0.32 * seam
    for seam_v in (0.16, 0.78):
        dist = np.abs(v - seam_v)
        seam = np.clip(dist / 0.004, 0.0, 1.0)
        base *= 0.82 + 0.18 * seam

    # Subtle lower side rub-strip accent & chrome door handle highlights
    handle_mask = (
        ((np.abs(u - 0.43) < 0.032) | (np.abs(u - 0.74) < 0.032))
        & (np.abs(v - 0.61) < 0.014)
    )
    base = np.where(handle_mask, 0.76, base)

    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = base
    rgba[:, :, 1] = base
    rgba[:, :, 2] = base
    return make_packed_image("sedan_paint_albedo", w, h, rgba)


def build_gera_license_plate_texture():
    """Authentic German EU license plate for Gera: [D] G · TR 2026."""
    w, h = 256, 64
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = 0.95  # Reflective white German plate

    # Thin black border
    rgba[:4, :, :3] = 0.08
    rgba[-4:, :, :3] = 0.08
    rgba[:, :3, :3] = 0.08
    rgba[:, -3:, :3] = 0.08

    # EU blue left strip (#003399) + yellow star ring + white D
    rgba[4:-4, 3:30, 0] = 0.05
    rgba[4:-4, 3:30, 1] = 0.22
    rgba[4:-4, 3:30, 2] = 0.66
    # Yellow EU stars ring
    for ang in range(0, 360, 45):
        rad = math.radians(ang)
        sy = int(42 + math.sin(rad) * 8)
        sx = int(16 + math.cos(rad) * 7)
        rgba[max(5, sy - 1):min(h - 5, sy + 2), max(4, sx - 1):min(29, sx + 2), :3] = (0.98, 0.84, 0.14)
    # White 'D' at bottom of EU band
    rgba[10:24, 11:14, :3] = 0.96
    rgba[10:13, 11:20, :3] = 0.96
    rgba[21:24, 11:20, :3] = 0.96
    rgba[12:22, 19:22, :3] = 0.96

    def draw_rect(x0, y0, x1, y1, col=(0.07, 0.08, 0.09)):
        rgba[y0:y1, x0:x1, :3] = col

    # Bold DIN 'G' (Gera)
    draw_rect(42, 14, 49, 50)
    draw_rect(42, 44, 72, 50)
    draw_rect(42, 14, 72, 20)
    draw_rect(65, 14, 72, 34)
    draw_rect(56, 28, 72, 34)

    # Thuringian seal & TÜV sticker dots
    draw_rect(82, 36, 94, 48, (0.86, 0.64, 0.12))
    draw_rect(82, 16, 94, 28, (0.76, 0.16, 0.14))

    # Letters 'T R' + digits '2 0 2 6' stylized German DIN strokes
    # T
    draw_rect(104, 44, 128, 50)
    draw_rect(113, 14, 119, 50)
    # R
    draw_rect(134, 14, 140, 50)
    draw_rect(134, 44, 156, 50)
    draw_rect(134, 30, 156, 36)
    draw_rect(150, 32, 156, 50)
    draw_rect(147, 14, 155, 32)
    # 2 6 (clean legible pair)
    for ox in (170, 212):
        draw_rect(ox, 44, ox + 22, 50)
        draw_rect(ox + 16, 30, ox + 22, 50)
        draw_rect(ox, 29, ox + 22, 35)
        draw_rect(ox, 14, ox + 6, 34)
        draw_rect(ox, 14, ox + 22, 20)
    # Center digit '4'
    draw_rect(196, 28, 201, 50)
    draw_rect(196, 28, 208, 33)
    draw_rect(203, 14, 208, 50)

    return make_packed_image("sedan_plate_gera", w, h, rgba)


def build_sedan_headlight_texture():
    """Detailed modern LED projector headlight lens with DRL light-guide bar."""
    w, h = 256, 128
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h
    rgba = np.ones((h, w, 4), dtype=np.float32)
    # Dark chrome reflector housing
    rgba[:, :, 0] = 0.24 + 0.14 * v
    rgba[:, :, 1] = 0.26 + 0.15 * v
    rgba[:, :, 2] = 0.30 + 0.16 * v

    # Dual projector optical lenses
    for cx, rad in ((0.35, 0.16), (0.68, 0.14)):
        d = np.hypot((u - cx) * 1.8, v - 0.55)
        core = np.exp(-((d / rad) ** 2) * 2.2)
        ring = np.exp(-(((d - rad * 1.15) / 0.04) ** 2))
        rgba[:, :, 0] = np.clip(rgba[:, :, 0] + core * 0.85 + ring * 0.45, 0, 1)
        rgba[:, :, 1] = np.clip(rgba[:, :, 1] + core * 0.82 + ring * 0.46, 0, 1)
        rgba[:, :, 2] = np.clip(rgba[:, :, 2] + core * 0.72 + ring * 0.50, 0, 1)

    # Crisp bottom LED DRL light signature strip
    drl = (v > 0.14) & (v < 0.27) & (u > 0.08) & (u < 0.92)
    rgba[drl, :3] = (0.98, 0.98, 0.94)
    # Subtle outer amber indicator corner
    amb = (u > 0.84) & (v > 0.35) & (v < 0.82)
    rgba[amb, :3] = (0.95, 0.58, 0.10)
    return make_packed_image("sedan_headlight_tex", w, h, rgba)


def build_sedan_taillight_texture():
    """Ruby-red multi-element LED tail lamp cluster with white reverse strip."""
    w, h = 256, 128
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = 0.68
    rgba[:, :, 1] = 0.05
    rgba[:, :, 2] = 0.04

    # Bright crimson LED signature C-bars
    bar = ((v > 0.68) & (v < 0.84)) | ((v > 0.18) & (v < 0.32))
    rgba[bar, :3] = (0.98, 0.12, 0.08)
    # Clear reverse lamp insert
    rev = (u > 0.16) & (u < 0.46) & (v > 0.38) & (v < 0.62)
    rgba[rev, :3] = (0.86, 0.88, 0.90)
    # Smoked divider border
    rgba[:6, :, :3] = 0.14
    rgba[-6:, :, :3] = 0.14
    return make_packed_image("sedan_taillight_tex", w, h, rgba)


def build_sedan_grille_texture():
    """Dark hexagonal radiator honeycomb grille with brushed horizontal louvers."""
    w, h = 256, 128
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    pat = (np.sin(xx * 0.55) * np.sin(yy * 0.55) > -0.15).astype(np.float32)
    slats = ((yy.astype(np.int32) % 24) < 4).astype(np.float32)
    lum = 0.09 + pat * 0.07 + slats * 0.16
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = lum
    rgba[:, :, 1] = lum * 1.04
    rgba[:, :, 2] = lum * 1.08
    return make_packed_image("sedan_grille_tex", w, h, rgba)


def build_alloy_wheel_texture():
    """Machined 5-twin-spoke alloy rim with dark brake rotor & central cap."""
    w, h = 256, 256
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx / w) * 2.0 - 1.0
    ny = (yy / h) * 2.0 - 1.0
    r = np.hypot(nx, ny)
    ang = np.arctan2(ny, nx)
    spokes = np.abs(np.cos(ang * 2.5)) ** 5
    rim_lip = (r > 0.80) & (r < 0.97)
    hub = r < 0.24
    is_metal = rim_lip | hub | ((r >= 0.24) & (r <= 0.84) & (spokes > 0.58))
    lum = np.where(is_metal, 0.84 - r * 0.14, 0.18 + 0.08 * np.clip(1.0 - r, 0, 1))
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = lum
    rgba[:, :, 1] = lum * 1.02
    rgba[:, :, 2] = lum * 1.05
    return make_packed_image("sedan_alloy_tex", w, h, rgba)


def build_glass_reflection_texture():
    """Automotive & transit smoked glazing with dark ceramic frit border & sky sheen."""
    w, h = 256, 256
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h
    # Smooth diagonal sky reflection streak over dark blue-charcoal glass
    streak = np.exp(-(((u * 0.7 + v * 0.9 - 0.88) / 0.16) ** 2)) * 0.18
    top_band = 0.72 + 0.28 * np.clip(v * 2.2, 0.0, 1.0)
    r = (0.10 + streak * 0.85) * top_band
    g = (0.15 + streak * 0.95) * top_band
    b = (0.22 + streak * 1.05) * top_band
    # Dark ceramic window border frit
    frit = (u < 0.05) | (u > 0.95) | (v < 0.06) | (v > 0.94)
    r = np.where(frit, 0.05, r)
    g = np.where(frit, 0.06, g)
    b = np.where(frit, 0.08, b)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = r
    rgba[:, :, 1] = g
    rgba[:, :, 2] = b
    return make_packed_image("vehicle_glass_tex", w, h, rgba)


def build_tram_body_texture(name, base_rgb):
    """Crisp aluminum tram car panel texture with vertical bay seams & lower road grime."""
    w, h = 512, 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h
    rng = np.random.default_rng(108)
    grain = (rng.random((h, w)).astype(np.float32) - 0.5) * 0.02
    # Subtle lower skirt shading + crisp vertical panel joints every 0.25 U
    shade = (0.88 + 0.12 * np.clip(v * 2.4, 0.0, 1.0)) + grain
    for seam_u in (0.25, 0.50, 0.75):
        seam = np.clip(np.abs(u - seam_u) / 0.004, 0.0, 1.0)
        shade *= 0.74 + 0.26 * seam
    # Subtle beltline molding crease
    belt = np.clip(np.abs(v - 0.44) / 0.006, 0.0, 1.0)
    shade *= 0.86 + 0.14 * belt

    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = base_rgb[0] * shade
    rgba[:, :, 1] = base_rgb[1] * shade
    rgba[:, :, 2] = base_rgb[2] * shade
    return make_packed_image(name, w, h, rgba)


def build_tram_roof_texture():
    """Weathered metallic transit roof with HVAC louver ribs and rail dust."""
    w, h = 256, 256
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ribs = ((xx.astype(np.int32) % 16) < 3).astype(np.float32)
    hatches = (((xx.astype(np.int32) % 64) < 2) | ((yy.astype(np.int32) % 64) < 2)).astype(np.float32)
    lum = 0.34 - ribs * 0.05 - hatches * 0.08
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = lum
    rgba[:, :, 1] = lum * 1.03
    rgba[:, :, 2] = lum * 1.07
    return make_packed_image("tram_roof_hvac_tex", w, h, rgba)


def build_tram_dest_texture():
    """Amber dot-matrix LED destination display for Gera GVB trams."""
    w, h = 256, 64
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = (0.06, 0.05, 0.04)
    # Amber dot-matrix blocks simulating '1  ZWÖTZEN'
    yy, xx = np.mgrid[0:h, 0:w]
    dots = ((xx % 4) < 2) & ((yy % 4) < 2)
    text_band = (yy >= 16) & (yy <= 48) & (
        ((xx >= 18) & (xx <= 42))
        | ((xx >= 62) & (xx <= 82))
        | ((xx >= 90) & (xx <= 110))
        | ((xx >= 118) & (xx <= 138))
        | ((xx >= 146) & (xx <= 166))
        | ((xx >= 174) & (xx <= 194))
        | ((xx >= 202) & (xx <= 222))
        | ((xx >= 230) & (xx <= 242))
    )
    active = dots & text_band
    rgba[active, 0] = 1.0
    rgba[active, 1] = 0.74
    rgba[active, 2] = 0.14
    return make_packed_image("tram_dest_matrix_tex", w, h, rgba)


def make_mat(
    name,
    rgba,
    metallic=0.1,
    roughness=0.45,
    emission=None,
    emission_strength=0.0,
    albedo_img=None,
    emission_img=None,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    if albedo_img is not None:
        tex_node = nt.nodes.new(type="ShaderNodeTexImage")
        tex_node.image = albedo_img
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

    if emission_img is not None:
        em_node = nt.nodes.new(type="ShaderNodeTexImage")
        em_node.image = emission_img
        nt.links.new(em_node.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength if emission_strength > 0 else 0.75
    elif emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def apply_box_uvs(obj, scale=0.45, planar_axis=None):
    """Generates clean world-aligned box or planar UVs directly on mesh faces."""
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    verts = mesh.vertices

    # Bounding box for normalized planar mapping (plates, lights, wheels)
    xs = [v.co.x for v in verts] or [0.0]
    ys = [v.co.y for v in verts] or [0.0]
    zs = [v.co.z for v in verts] or [0.0]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)
    span_x = max(1e-4, max_x - min_x)
    span_y = max(1e-4, max_y - min_y)
    span_z = max(1e-4, max_z - min_z)

    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop_idx in poly.loop_indices:
            co = verts[mesh.loops[loop_idx].vertex_index].co
            if planar_axis == "Y":
                # Front/rear face mapping (X -> U, Z -> V)
                u = (co.x - min_x) / span_x
                v = (co.z - min_z) / span_z
            elif planar_axis == "X":
                # Side face mapping (wheels/rims: Y -> U, Z -> V)
                u = (co.y - min_y) / span_y
                v = (co.z - min_z) / span_z
            else:
                # World-scaled triplanar box projection
                if az >= ax and az >= ay:
                    u, v = co.x * scale + 0.5, co.y * scale + 0.5
                elif ax >= ay:
                    u, v = co.y * scale + 0.5, (co.z - min_z) / span_z
                else:
                    u, v = co.x * scale + 0.5, (co.z - min_z) / span_z
            uv_layer[loop_idx].uv = (u, v)


def create_materials():
    img_sedan_paint = build_sedan_paint_texture()
    img_plate = build_gera_license_plate_texture()
    img_hl = build_sedan_headlight_texture()
    img_tl = build_sedan_taillight_texture()
    img_grille = build_sedan_grille_texture()
    img_alloy = build_alloy_wheel_texture()
    img_glass = build_glass_reflection_texture()
    img_tina_body = build_tram_body_texture("tram_tina_panel_tex", (0.95, 0.96, 0.97))
    img_ngt_body = build_tram_body_texture("tram_ngt_panel_tex", (0.93, 0.92, 0.87))
    img_tatra_body = build_tram_body_texture("tram_tatra_panel_tex", (0.92, 0.87, 0.74))
    img_roof = build_tram_roof_texture()
    img_dest = build_tram_dest_texture()

    return {
        # Modern crisp white-silver for Stadler TINA with panel seam PBR texture
        "tina_white": make_mat("tram_tina_white", (0.95, 0.96, 0.97, 1.0), 0.16, 0.24, albedo_img=img_tina_body),
        "tina_charcoal": make_mat("tram_tina_charcoal", (0.14, 0.16, 0.19, 1.0), 0.18, 0.34),
        # Warm ivory-white for NGT8G with panel seam PBR texture
        "ngt_cream": make_mat("tram_ngt_cream", (0.93, 0.92, 0.87, 1.0), 0.12, 0.28, albedo_img=img_ngt_body),
        # Classic retro Gera cream-beige for Tatra KTNF8 / KT4D with panel seam PBR texture
        "tatra_cream": make_mat("tram_tatra_cream", (0.92, 0.87, 0.74, 1.0), 0.08, 0.36, albedo_img=img_tatra_body),
        "tatra_red_trim": make_mat("tram_tatra_red", (0.72, 0.16, 0.14, 1.0), 0.08, 0.36),
        # Swapped per GVB Line (1 orange, 2 yellow, 3 red)
        "livery": make_mat("tram_livery_orange", (0.97, 0.54, 0.13, 1.0), 0.14, 0.28),
        "roof": make_mat("tram_roof_grey", (0.34, 0.36, 0.39, 1.0), 0.20, 0.50, albedo_img=img_roof),
        "skirt": make_mat("tram_skirt_dark", (0.13, 0.14, 0.16, 1.0), 0.26, 0.58),
        "steel": make_mat("tram_steel", (0.66, 0.70, 0.74, 1.0), 0.84, 0.24),
        "windows": make_mat("tram_windows_night", (0.11, 0.16, 0.22, 1.0), 0.24, 0.08, albedo_img=img_glass),
        "headlights": make_mat(
            "tram_headlights_night",
            (1.0, 0.98, 0.88, 1.0),
            0.12,
            0.10,
            (1.0, 0.96, 0.82, 1.0),
            0.55,
            albedo_img=img_hl,
            emission_img=img_hl,
        ),
        "taillights": make_mat(
            "tram_taillights_night",
            (0.8, 0.08, 0.06, 1.0),
            0.08,
            0.14,
            (0.95, 0.1, 0.06, 1.0),
            0.35,
            albedo_img=img_tl,
            emission_img=img_tl,
        ),
        "dest": make_mat(
            "tram_dest_display_night",
            (0.09, 0.08, 0.06, 1.0),
            0.05,
            0.18,
            (1.0, 0.72, 0.16, 1.0),
            0.95,
            albedo_img=img_dest,
            emission_img=img_dest,
        ),
        "bellows": make_mat("tram_bellows_rubber", (0.15, 0.15, 0.16, 1.0), 0.05, 0.84),
        "door_frame": make_mat("tram_door_frame", (0.2, 0.22, 0.26, 1.0), 0.24, 0.4),
        "door_vestibule": make_mat(
            "tram_door_vestibule_night", (0.94, 0.86, 0.64, 1.0), 0.0, 0.42, (1.0, 0.9, 0.58, 1.0), 0.9
        ),
        "door_step": make_mat("tram_door_step", (0.96, 0.76, 0.12, 1.0), 0.1, 0.5),
        # Realistic textured road car materials (car_body stays bright neutral white so ThinInstance color tints cleanly!)
        "car_body": make_mat("sedan_paint", (0.97, 0.97, 0.97, 1.0), 0.42, 0.19, albedo_img=img_sedan_paint),
        "car_glass": make_mat("sedan_glass", (0.11, 0.16, 0.22, 1.0), 0.30, 0.06, albedo_img=img_glass),
        "car_tire": make_mat("sedan_tire", (0.08, 0.08, 0.09, 1.0), 0.04, 0.88),
        "car_trim": make_mat("sedan_trim", (0.14, 0.15, 0.17, 1.0), 0.24, 0.48, albedo_img=img_grille),
        "car_alloy": make_mat("sedan_alloy", (0.80, 0.83, 0.86, 1.0), 0.88, 0.20, albedo_img=img_alloy),
        "car_plate": make_mat("sedan_plate", (0.94, 0.95, 0.96, 1.0), 0.06, 0.32, albedo_img=img_plate),
    }


def add_box(col, name, size, loc, mat, rot=(0.0, 0.0, 0.0), bevel_width=0.0, planar_axis=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel_width > 0.0:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_width,
            segments=2,
            affect="EDGES",
            clamp_overlap=True,
        )
        bm.to_mesh(obj.data)
        bm.free()
    apply_box_uvs(obj, scale=0.35, planar_axis=planar_axis)
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_cyl(col, name, r, d, loc, mat, rot=(0.0, 0.0, 0.0), verts=14, planar_axis=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    apply_box_uvs(obj, scale=0.5, planar_axis=planar_axis)
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def join_by_material(col, prefix):
    """Joins static structural parts by material while STRICTLY preserving all animated door_leaf_* objects!"""
    groups = {}
    for obj in list(col.objects):
        if obj.type != "MESH" or "door_leaf_" in obj.name:
            continue
        mname = obj.data.materials[0].name if obj.data.materials else "none"
        groups.setdefault(mname, []).append(obj)

    for mname, objs in groups.items():
        if len(objs) == 1:
            objs[0].name = f"{prefix}_{mname}"
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        bpy.context.active_object.name = f"{prefix}_{mname}"


def add_bogie(col, mats, y_center, prefix):
    add_box(col, f"{prefix}_frame", (1.38, 2.16, 0.34), (0.0, y_center, 0.32), mats["skirt"], bevel_width=0.02)
    for sx in (-0.68, 0.68):
        add_box(col, f"{prefix}_spr_{sx}", (0.14, 1.68, 0.24), (sx, y_center, 0.36), mats["skirt"])
    for dy in (-0.78, 0.78):
        add_cyl(col, f"{prefix}_ax_{dy}", 0.06, 1.18, (0.0, y_center + dy, 0.27), mats["steel"], (0, math.pi / 2, 0), 10)
        for sx in (-0.50, 0.50):
            add_cyl(col, f"{prefix}_wh_{sx}_{dy}", 0.27, 0.12, (sx, y_center + dy, 0.27), mats["steel"], (0, math.pi / 2, 0), 14)


def add_pantograph(col, mats, y_center, roof_z=3.26, prefix="panto"):
    add_box(col, f"{prefix}_base", (0.94, 1.18, 0.14), (0.0, y_center, roof_z + 0.05), mats["skirt"])
    for sx in (-0.38, 0.38):
        for sy in (-0.42, 0.42):
            add_cyl(col, f"{prefix}_ins_{sx}_{sy}", 0.055, 0.14, (sx, y_center + sy, roof_z + 0.12), mats["tatra_red_trim"], verts=8)
    add_box(col, f"{prefix}_arm_lo", (0.08, 1.48, 0.08), (0.0, y_center - 0.36, roof_z + 0.48), mats["steel"], (math.radians(-36), 0, 0))
    add_box(col, f"{prefix}_arm_hi", (0.07, 1.52, 0.07), (0.0, y_center - 0.32, roof_z + 1.12), mats["steel"], (math.radians(32), 0, 0))
    add_box(col, f"{prefix}_head_a", (1.42, 0.09, 0.06), (0.0, y_center + 0.18, 4.78), mats["steel"])
    add_box(col, f"{prefix}_head_b", (1.42, 0.09, 0.06), (0.0, y_center + 0.34, 4.78), mats["steel"])


def add_cab_mirrors_and_roof_details(col, mats, half_w, nose_y, roof_len, roof_z=3.18, prefix="cab"):
    # Side cab rearview mirrors on slim stalks (unmistakably real German tram silhouette!)
    for sx in (-1.0, 1.0):
        add_box(col, f"{prefix}_mst_{sx}", (0.22, 0.05, 0.05), (sx * (half_w + 0.08), nose_y - 0.48, 2.38), mats["skirt"])
        add_box(col, f"{prefix}_mir_{sx}", (0.08, 0.12, 0.34), (sx * (half_w + 0.18), nose_y - 0.42, 2.26), mats["skirt"], bevel_width=0.015)
    # High-voltage roof conduit along side of roof
    add_cyl(col, f"{prefix}_hv", 0.035, roof_len * 0.84, (half_w * 0.56, 0.0, roof_z + 0.16), mats["steel"], (math.pi / 2, 0, 0), 8)


def add_biparting_doors(col, prefix, half_w, y_center, mats, height=2.16):
    """
    Creates a warmly lit doorway vestibule + yellow safety boarding sill + vertical interior
    handrail stanchion AND 4 distinct animated bi-parting plug-sliding door leaves
    (prefix_door_leaf_right_f/r and prefix_door_leaf_left_f/r) that are NEVER merged away!
    """
    # 1. Exposed lit doorway vestibule + dark rubber frame + yellow boarding sill + center grab pole
    add_box(col, f"{prefix}_door_jamb", (half_w * 2 + 0.048, 1.58, height + 0.08), (0.0, y_center, 0.44 + height * 0.5), mats["door_frame"])
    add_box(col, f"{prefix}_door_vest", (half_w * 2 + 0.062, 1.42, height - 0.04), (0.0, y_center, 0.46 + height * 0.5), mats["door_vestibule"])
    add_box(col, f"{prefix}_door_sill", (half_w * 2 + 0.082, 1.44, 0.15), (0.0, y_center, 0.50), mats["door_step"])
    # Subtle yellow interior grab-pole stanchion visible inside doorway when open
    add_cyl(col, f"{prefix}_door_pole_r", 0.028, height - 0.14, (half_w - 0.04, y_center, 0.48 + height * 0.5), mats["door_step"], verts=8)
    add_cyl(col, f"{prefix}_door_pole_l", 0.028, height - 0.14, (-(half_w - 0.04), y_center, 0.48 + height * 0.5), mats["door_step"], verts=8)

    # 2. Bi-parting twin plug-sliding door leaves on BOTH right (+X) and left (-X) sides
    leaf_w = 0.74
    for side_name, side_sign in (("right", 1.0), ("left", -1.0)):
        x_outer = side_sign * (half_w + 0.074)
        for half_tag, dy in (("f", 0.375), ("r", -0.375)):
            leaf_name = f"{prefix}_door_leaf_{side_name}_{half_tag}"
            yc = y_center + dy
            parts = [
                add_box(col, f"{leaf_name}_fr", (0.064, leaf_w, height), (x_outer, yc, 0.45 + height * 0.5), mats["door_frame"]),
                add_box(col, f"{leaf_name}_gl", (0.08, leaf_w - 0.14, height * 0.62), (x_outer, yc, 0.72 + height * 0.52), mats["windows"]),
                add_box(col, f"{leaf_name}_lv", (0.076, leaf_w - 0.04, 0.38), (x_outer, yc, 0.96), mats["livery"]),
            ]
            bpy.ops.object.select_all(action="DESELECT")
            for p in parts:
                p.select_set(True)
            bpy.context.view_layer.objects.active = parts[0]
            bpy.ops.object.join()
            bpy.context.active_object.name = leaf_name


# =============================================================================
# 1. STADLER TINA (NGT12G — 43.9 m, 5 sections, 2.40 m wide — Gera 2026 Flagship!)
# =============================================================================
def build_tina_end(mats):
    col = bpy.data.collections.new("TinaEnd")
    bpy.context.scene.collection.children.link(col)
    add_box(col, "te_skirt", (2.34, 7.6, 0.48), (0.0, 0.0, 0.56), mats["skirt"], bevel_width=0.03)
    add_box(col, "te_body_lo", (2.40, 7.55, 0.86), (0.0, 0.0, 1.12), mats["tina_white"], bevel_width=0.04)
    add_box(col, "te_livery", (2.43, 7.52, 0.36), (0.0, 0.0, 0.96), mats["livery"])
    # Flush charcoal panoramic glass ribbon band
    add_box(col, "te_glass_band", (2.39, 7.50, 1.38), (0.0, 0.0, 2.24), mats["tina_charcoal"], bevel_width=0.03)
    for wy in (-2.45, -0.45, 2.55):
        add_box(col, f"te_win_{wy}", (2.42, 1.72, 1.24), (0.0, wy, 2.22), mats["windows"])
    add_box(col, "te_door_rec", (2.32, 1.38, 2.16), (0.0, 1.05, 1.53), mats["skirt"])

    # Sleek beveled Stadler TINA aerodynamic nose (+3.75 .. +4.65)
    add_box(col, "te_nose_bot", (2.22, 0.96, 0.82), (0.0, 4.12, 0.94), mats["tina_white"], bevel_width=0.09)
    add_box(col, "te_nose_bumper", (2.16, 0.40, 0.34), (0.0, 4.46, 0.52), mats["tina_charcoal"], bevel_width=0.06)
    add_box(col, "te_nose_liv", (2.25, 0.88, 0.32), (0.0, 4.10, 0.96), mats["livery"], bevel_width=0.04)
    add_box(col, "te_windshield", (2.14, 0.18, 1.62), (0.0, 4.18, 2.10), mats["windows"], (math.radians(22), 0, 0), bevel_width=0.03)
    add_box(col, "te_brow", (2.22, 0.86, 0.44), (0.0, 3.82, 2.94), mats["tina_charcoal"], bevel_width=0.07)
    add_box(col, "te_dest", (1.76, 0.12, 0.30), (0.0, 4.24, 2.94), mats["dest"])

    for sx in (-0.82, 0.82):
        add_box(col, f"te_hl_{sx}", (0.34, 0.14, 0.14), (sx, 4.56, 0.86), mats["headlights"])
        add_box(col, f"te_tl_{sx}", (0.20, 0.10, 0.12), (sx * 1.15, 4.52, 1.08), mats["taillights"])

    add_box(col, "te_roof", (2.26, 7.75, 0.26), (0.0, 0.1, 3.16), mats["tina_white"], bevel_width=0.06)
    add_box(col, "te_hvac", (1.58, 3.2, 0.24), (0.0, -0.8, 3.36), mats["roof"], bevel_width=0.04)
    add_cab_mirrors_and_roof_details(col, mats, 1.20, 4.35, 7.2, 3.20, "te")
    add_bogie(col, mats, 0.6, "te_bog")

    add_biparting_doors(col, "tina_end", 1.20, 1.05, mats)
    join_by_material(col, "tina_end")
    return col


def build_tina_mid(mats, with_panto=False):
    name = "TinaPanto" if with_panto else "TinaMid"
    prefix = name.lower()
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    add_box(col, "tm_skirt", (2.34, 7.55, 0.48), (0.0, 0.0, 0.56), mats["skirt"], bevel_width=0.03)
    add_box(col, "tm_body_lo", (2.40, 7.58, 0.86), (0.0, 0.0, 1.12), mats["tina_white"], bevel_width=0.04)
    add_box(col, "tm_livery", (2.43, 7.58, 0.36), (0.0, 0.0, 0.96), mats["livery"])
    add_box(col, "tm_glass_band", (2.39, 7.56, 1.38), (0.0, 0.0, 2.24), mats["tina_charcoal"], bevel_width=0.03)
    for wy in (-2.4, 2.4):
        add_box(col, f"tm_win_{wy}", (2.42, 2.05, 1.24), (0.0, wy, 2.22), mats["windows"])
    add_box(col, "tm_door_rec", (2.32, 1.42, 2.16), (0.0, 0.0, 1.53), mats["skirt"])

    add_box(col, "tm_roof", (2.26, 7.58, 0.26), (0.0, 0.0, 3.16), mats["tina_white"], bevel_width=0.06)
    if with_panto:
        add_box(col, "tm_hvac_f", (1.52, 1.6, 0.22), (0.0, 2.4, 3.36), mats["roof"], bevel_width=0.04)
        add_box(col, "tm_hvac_r", (1.52, 1.6, 0.22), (0.0, -2.4, 3.36), mats["roof"], bevel_width=0.04)
        add_pantograph(col, mats, 0.0, 3.28, "tina_panto")
    else:
        add_box(col, "tm_hvac", (1.62, 4.2, 0.24), (0.0, 0.0, 3.36), mats["roof"], bevel_width=0.04)
    add_bogie(col, mats, 0.0, "tm_bog")

    add_biparting_doors(col, prefix, 1.20, 0.0, mats)
    join_by_material(col, prefix)
    return col


# =============================================================================
# 2. ALSTOM / BOMBARDIER NGT8G (27.6 m, 3 sections, 2.40 m wide — Gera Workhorse!)
# =============================================================================
def build_ngt8g_end(mats):
    col = bpy.data.collections.new("Ngt8gEnd")
    bpy.context.scene.collection.children.link(col)
    add_box(col, "ne_skirt", (2.34, 7.9, 0.54), (0.0, 0.05, 0.62), mats["skirt"], bevel_width=0.03)
    add_box(col, "ne_body", (2.40, 7.85, 2.38), (0.0, 0.0, 1.84), mats["ngt_cream"], bevel_width=0.04)
    add_box(col, "ne_livery", (2.43, 7.82, 0.44), (0.0, 0.0, 1.08), mats["livery"])
    for wy in (-2.65, -0.65, 2.55):
        add_box(col, f"ne_win_{wy}", (2.42, 1.68, 1.16), (0.0, wy, 2.18), mats["windows"])
    add_box(col, "ne_door_rec", (2.30, 1.40, 2.16), (0.0, 0.95, 1.54), mats["skirt"])

    # Classic rounded NGT8G cab nose (+3.9 .. +4.85)
    add_box(col, "ne_nose_lo", (2.24, 0.98, 0.94), (0.0, 4.28, 0.98), mats["ngt_cream"], bevel_width=0.1)
    add_box(col, "ne_bumper", (2.18, 0.38, 0.38), (0.0, 4.68, 0.56), mats["skirt"], bevel_width=0.06)
    add_box(col, "ne_nose_liv", (2.27, 0.90, 0.40), (0.0, 4.26, 1.06), mats["livery"], bevel_width=0.05)
    add_box(col, "ne_ws", (2.10, 0.18, 1.50), (0.0, 4.35, 2.14), mats["windows"], (math.radians(16), 0, 0), bevel_width=0.03)
    add_box(col, "ne_brow", (2.20, 0.84, 0.48), (0.0, 4.02, 2.90), mats["roof"], bevel_width=0.07)
    add_box(col, "ne_dest", (1.68, 0.12, 0.30), (0.0, 4.42, 2.90), mats["dest"])
    for sx in (-0.78, 0.78):
        add_box(col, f"ne_hl_{sx}", (0.28, 0.12, 0.16), (sx, 4.74, 0.86), mats["headlights"])
        add_box(col, f"ne_tl_{sx}", (0.18, 0.10, 0.12), (sx * 1.16, 4.70, 1.08), mats["taillights"])

    add_box(col, "ne_roof", (2.24, 7.95, 0.24), (0.0, 0.05, 3.14), mats["roof"], bevel_width=0.06)
    add_box(col, "ne_hvac", (1.48, 2.6, 0.26), (0.0, -1.0, 3.36), mats["roof"], bevel_width=0.04)
    add_cab_mirrors_and_roof_details(col, mats, 1.20, 4.55, 7.4, 3.18, "ne")
    add_bogie(col, mats, 0.4, "ne_bog")

    add_biparting_doors(col, "ngt8g_end", 1.20, 0.95, mats)
    join_by_material(col, "ngt8g_end")
    return col


def build_ngt8g_center(mats):
    col = bpy.data.collections.new("Ngt8gCenter")
    bpy.context.scene.collection.children.link(col)
    add_box(col, "nc_skirt", (2.34, 7.7, 0.54), (0.0, 0.0, 0.62), mats["skirt"], bevel_width=0.03)
    add_box(col, "nc_body", (2.40, 7.75, 2.38), (0.0, 0.0, 1.84), mats["ngt_cream"], bevel_width=0.04)
    add_box(col, "nc_livery", (2.43, 7.75, 0.44), (0.0, 0.0, 1.08), mats["livery"])
    for wy in (-2.35, 2.35):
        add_box(col, f"nc_win_{wy}", (2.42, 2.10, 1.16), (0.0, wy, 2.18), mats["windows"])
    add_box(col, "nc_door_rec", (2.30, 1.42, 2.16), (0.0, 0.0, 1.54), mats["skirt"])

    add_box(col, "nc_roof", (2.24, 7.75, 0.24), (0.0, 0.0, 3.14), mats["roof"], bevel_width=0.06)
    add_box(col, "nc_hvac_f", (1.44, 1.6, 0.26), (0.0, 2.4, 3.36), mats["roof"], bevel_width=0.04)
    add_box(col, "nc_hvac_r", (1.44, 1.6, 0.26), (0.0, -2.4, 3.36), mats["roof"], bevel_width=0.04)
    add_pantograph(col, mats, 0.0, 3.26, "ngt_panto")
    add_bogie(col, mats, 0.0, "nc_bog")

    add_biparting_doors(col, "ngt8g_ctr", 1.20, 0.0, mats)
    join_by_material(col, "ngt8g_ctr")
    return col


# =============================================================================
# 3 & 4. ČKD TATRA KTNF8 (26.6 m, 3-car) & KT4DMC DOPPELTRAKTION (38.0 m, 4-car)
# =============================================================================
def build_tatra_end(mats, with_panto=True):
    name = "TatraEndPanto" if with_panto else "TatraRear"
    prefix = name.lower()
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    add_box(col, "ta_skirt", (2.14, 8.2, 0.56), (0.0, 0.1, 0.64), mats["skirt"], bevel_width=0.025)
    add_box(col, "ta_body", (2.20, 8.25, 2.42), (0.0, 0.1, 1.88), mats["tatra_cream"], bevel_width=0.03)
    add_box(col, "ta_red", (2.22, 8.24, 0.58), (0.0, 0.1, 1.18), mats["tatra_red_trim"])
    add_box(col, "ta_liv", (2.24, 8.22, 0.26), (0.0, 0.1, 1.54), mats["livery"])

    for wy in (-2.75, -0.85, 2.65):
        add_box(col, f"ta_win_{wy}", (2.22, 1.48, 1.08), (0.0, wy, 2.24), mats["windows"])
    add_box(col, "ta_door_rec", (2.12, 1.38, 2.16), (0.0, 0.95, 1.56), mats["skirt"])

    add_box(col, "ta_front_ws", (2.02, 0.14, 1.18), (0.0, 4.24, 2.26), mats["windows"], (math.radians(6), 0, 0))
    add_box(col, "ta_dest_box", (1.46, 0.18, 0.30), (0.0, 4.26, 3.00), mats["dest"])
    add_box(col, "ta_bumper", (2.18, 0.28, 0.32), (0.0, 4.30, 0.56), mats["skirt"], bevel_width=0.04)
    for sx in (-0.68, 0.68):
        add_cyl(col, f"ta_hl_{sx}", 0.13, 0.12, (sx, 4.26, 0.96), mats["headlights"], (math.pi / 2, 0, 0), 12)
        add_box(col, f"ta_tl_{sx}", (0.16, 0.10, 0.12), (sx * 1.25, 4.25, 1.16), mats["taillights"])

    add_box(col, "ta_roof", (2.10, 8.28, 0.22), (0.0, 0.1, 3.18), mats["roof"], bevel_width=0.05)
    add_cab_mirrors_and_roof_details(col, mats, 1.10, 4.18, 7.6, 3.22, prefix)
    if with_panto:
        add_pantograph(col, mats, 1.6, 3.28, "tatra_panto")
    add_bogie(col, mats, 0.2, "ta_bog")

    add_biparting_doors(col, prefix, 1.10, 0.95, mats)
    join_by_material(col, prefix)
    return col


def build_tatra_lowfloor_mid(mats):
    col = bpy.data.collections.new("TatraLowMid")
    bpy.context.scene.collection.children.link(col)
    add_box(col, "tl_skirt", (2.14, 6.95, 0.34), (0.0, 0.0, 0.44), mats["skirt"], bevel_width=0.025)
    add_box(col, "tl_body", (2.20, 6.98, 2.58), (0.0, 0.0, 1.78), mats["tatra_cream"], bevel_width=0.03)
    add_box(col, "tl_red", (2.22, 6.98, 0.56), (0.0, 0.0, 1.02), mats["tatra_red_trim"])
    add_box(col, "tl_liv", (2.24, 6.96, 0.26), (0.0, 0.0, 1.40), mats["livery"])
    for wy in (-2.05, 2.05):
        add_box(col, f"tl_win_{wy}", (2.22, 1.85, 1.24), (0.0, wy, 2.12), mats["windows"])
    add_box(col, "tl_door_rec", (2.12, 1.42, 2.28), (0.0, 0.0, 1.48), mats["skirt"])
    add_box(col, "tl_roof", (2.10, 6.98, 0.22), (0.0, 0.0, 3.16), mats["roof"], bevel_width=0.05)
    add_box(col, "tl_hvac", (1.36, 3.4, 0.24), (0.0, 0.0, 3.36), mats["roof"], bevel_width=0.04)
    add_bogie(col, mats, 0.0, "tl_bog")

    add_biparting_doors(col, "tatra_lowmid", 1.10, 0.0, mats, height=2.28)
    join_by_material(col, "tatra_lowmid")
    return col


def build_coupler(mats):
    col = bpy.data.collections.new("Coupler")
    bpy.context.scene.collection.children.link(col)
    add_box(col, "cpl_bar", (0.28, 1.65, 0.24), (0.0, 0.0, 0.58), mats["skirt"])
    add_box(col, "cpl_head", (0.52, 0.36, 0.32), (0.0, 0.0, 0.58), mats["steel"], bevel_width=0.03)
    join_by_material(col, "coupler")
    return col


# =============================================================================
# 5. REALISTICALLY SCULPTED EUROPEAN SEDAN (4.65 m, beveled hood/roof, pillars,
#    wing mirrors, radiator grille, alloy rims, German license plates!)
# =============================================================================
def create_sculpted_car_body(col, name, mat):
    """Builds a smooth lofted European sedan silhouette (hood -> beltline -> sloped cabin -> trunk)."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    bm = bmesh.new()

    # Cross-sections from rear bumper (y = -2.28) to front nose (y = +2.30)
    # Each profile: (y, half_width_bottom, half_width_top, z_bottom, z_top)
    lower_profiles = [
        (-2.28, 0.80, 0.78, 0.30, 0.76),  # Rear bumper
        (-2.08, 0.90, 0.86, 0.24, 0.94),  # Trunk tail
        (-1.45, 0.93, 0.90, 0.23, 0.96),  # Rear fender arch
        (0.00, 0.93, 0.90, 0.22, 0.94),   # Doors mid
        (1.05, 0.93, 0.89, 0.23, 0.92),   # Base of hood
        (1.88, 0.89, 0.82, 0.25, 0.80),   # Sloped hood front
        (2.26, 0.80, 0.74, 0.28, 0.68),   # Front bumper/nose
    ]

    rings = []
    for y, wb, wt, zb, zt in lower_profiles:
        zm = zb + (zt - zb) * 0.45
        wm = max(wb, wt) + 0.03
        ring = [
            bm.verts.new((-wb, y, zb)),
            bm.verts.new((wb, y, zb)),
            bm.verts.new((wm, y, zm)),
            bm.verts.new((wt, y, zt)),
            bm.verts.new((-wt, y, zt)),
            bm.verts.new((-wm, y, zm)),
        ]
        rings.append(ring)

    n = len(rings[0])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n):
            jn = (j + 1) % n
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    # Smooth greenhouse roof/cabin (lofted from rear C-pillar to front A-pillar)
    cabin_profiles = [
        (-1.58, 0.82, 0.72, 0.92, 1.06),  # C-pillar base
        (-1.05, 0.82, 0.65, 0.92, 1.44),  # Rear roof edge
        (0.32, 0.82, 0.66, 0.90, 1.46),   # Front roof edge
        (1.04, 0.82, 0.72, 0.89, 1.02),   # A-pillar cowl
    ]
    c_rings = []
    for y, wb, wt, zb, zt in cabin_profiles:
        c_rings.append([
            bm.verts.new((-wb, y, zb)),
            bm.verts.new((wb, y, zb)),
            bm.verts.new((wt, y, zt)),
            bm.verts.new((-wt, y, zt)),
        ])
    for i in range(len(c_rings) - 1):
        r0, r1 = c_rings[i], c_rings[i + 1]
        for j in range(4):
            jn = (j + 1) % 4
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(list(reversed(c_rings[0])))
    bm.faces.new(c_rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    # Smooth shading for sleek reflections on hood & roof + clean panel-seam UVs!
    for poly in mesh.polygons:
        poly.use_smooth = True
    apply_box_uvs(obj, scale=0.22)
    obj.data.materials.append(mat)
    return obj


def build_road_sedan(mats):
    col = bpy.data.collections.new("RoadSedan")
    bpy.context.scene.collection.children.link(col)

    # 1. Sculpted aerodynamic white sedan body (tinted per-car via ThinInstance color!)
    create_sculpted_car_body(col, "car_shell", mats["car_body"])

    # 2. Sloped windshield, rear glass, side glazing & dark B-pillar accents
    add_box(col, "car_ws_f", (1.38, 0.08, 0.66), (0.0, 0.68, 1.19), mats["car_glass"], (math.radians(48), 0, 0))
    add_box(col, "car_ws_r", (1.34, 0.08, 0.58), (0.0, -1.28, 1.21), mats["car_glass"], (math.radians(-46), 0, 0))
    add_box(col, "car_win_side", (1.55, 1.62, 0.36), (0.0, -0.32, 1.17), mats["car_glass"])
    # Dark B-pillar vertical divider + lower door trim + front radiator grille + rear diffuser
    add_box(col, "car_bpillar", (1.58, 0.11, 0.42), (0.0, -0.26, 1.18), mats["car_trim"])
    add_box(col, "car_grille", (0.98, 0.10, 0.24), (0.0, 2.24, 0.54), mats["car_trim"], bevel_width=0.02)
    add_box(col, "car_grille_bar", (0.86, 0.12, 0.04), (0.0, 2.25, 0.58), mats["car_alloy"])
    add_box(col, "car_diffuser", (1.42, 0.12, 0.16), (0.0, -2.26, 0.34), mats["car_trim"])
    add_box(col, "car_sharkfin", (0.06, 0.20, 0.09), (0.0, -0.82, 1.49), mats["car_trim"])

    # 3. Wing side mirrors & German white license plates
    for sx in (-1.0, 1.0):
        add_box(col, f"car_mir_{sx}", (0.20, 0.14, 0.11), (sx * 0.94, 0.48, 0.99), mats["car_body"], bevel_width=0.02)
        add_box(col, f"car_arch_{sx}_f", (0.14, 0.72, 0.36), (sx * 0.88, 1.38, 0.42), mats["car_trim"])
        add_box(col, f"car_arch_{sx}_r", (0.14, 0.72, 0.36), (sx * 0.88, -1.38, 0.42), mats["car_trim"])
    add_box(col, "car_plate_f", (0.52, 0.05, 0.12), (0.0, 2.28, 0.42), mats["car_plate"], planar_axis="Y")
    add_box(col, "car_plate_r", (0.52, 0.05, 0.12), (0.0, -2.28, 0.56), mats["car_plate"], planar_axis="Y")

    # 4. Crisp wrap-around LED headlights, red taillights & 4 wheels with machined alloy rims
    for sx in (-0.64, 0.64):
        add_box(col, f"car_hl_{sx}", (0.34, 0.12, 0.13), (sx, 2.20, 0.64), mats["headlights"], bevel_width=0.02, planar_axis="Y")
        add_box(col, f"car_tl_{sx}", (0.38, 0.10, 0.14), (sx, -2.24, 0.74), mats["taillights"], bevel_width=0.02, planar_axis="Y")
        for wy in (-1.38, 1.38):
            add_cyl(col, f"car_tire_{sx}_{wy}", 0.33, 0.24, (sx * 1.30, wy, 0.33), mats["car_tire"], (0, math.pi / 2, 0), 14)
            add_cyl(col, f"car_rim_{sx}_{wy}", 0.20, 0.26, (sx * 1.30, wy, 0.33), mats["car_alloy"], (0, math.pi / 2, 0), 12, planar_axis="X")

    join_by_material(col, "sedan")
    # Bake all sub-mesh origins cleanly to (0, 0, 0) with identity transform for GPU ThinInstances
    bpy.ops.object.select_all(action="DESELECT")
    for obj in list(col.objects):
        obj.select_set(True)
    if col.objects:
        bpy.context.view_layer.objects.active = col.objects[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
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
    )


def main():
    clear_scene()
    mats = create_materials()

    exports = [
        (build_tina_end(mats), os.path.join(TRAM_GLB_DIR, "gera_tina_end.glb")),
        (build_tina_mid(mats, False), os.path.join(TRAM_GLB_DIR, "gera_tina_mid.glb")),
        (build_tina_mid(mats, True), os.path.join(TRAM_GLB_DIR, "gera_tina_panto.glb")),
        (build_ngt8g_end(mats), os.path.join(TRAM_GLB_DIR, "gera_ngt8g_end.glb")),
        (build_ngt8g_center(mats), os.path.join(TRAM_GLB_DIR, "gera_ngt8g_center.glb")),
        (build_tatra_end(mats, True), os.path.join(TRAM_GLB_DIR, "gera_tatra_end.glb")),
        (build_tatra_end(mats, False), os.path.join(TRAM_GLB_DIR, "gera_tatra_rear.glb")),
        (build_tatra_lowfloor_mid(mats), os.path.join(TRAM_GLB_DIR, "gera_tatra_lowmid.glb")),
        (build_coupler(mats), os.path.join(TRAM_GLB_DIR, "gera_coupler.glb")),
        (build_road_sedan(mats), os.path.join(VEH_GLB_DIR, "ambient_sedan.glb")),
    ]

    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    os.makedirs(TRAM_GLB_DIR, exist_ok=True)
    os.makedirs(VEH_GLB_DIR, exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print("Exported Realistic Gera Fleet & Sedan Models:")
    for col, out_path in exports:
        export_col(col, out_path)
        print(f"  - {os.path.relpath(out_path, WORKSPACE)}: {os.path.getsize(out_path) / 1024:.1f} kB")


if __name__ == "__main__":
    main()
