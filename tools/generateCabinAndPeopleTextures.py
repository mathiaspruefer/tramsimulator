"""
Reproducible Blender 5.3.1 Cycles procedural PBR texture baker for Gera Tram Simulator
First-Person Cabin Interior & Passengers:
  - cab_console_albedo/normal.jpg   (dark matte grained transit dashboard plastic/metal)
  - cab_floor_albedo/normal.jpg     (German speckled Altro anti-slip grey tram floor)
  - cab_seat_fabric_albedo/normal.jpg (GVB royal-blue patterned moquette upholstery)
  - cab_wall_panel_albedo/normal.jpg (brushed light-grey transit interior aluminum panels)
  - pax_coat_fabric_albedo/normal.jpg (neutral woven wool/cotton jacket cloth for color tinting)
  - pax_denim_fabric_albedo/normal.jpg (woven denim/trouser twill texture)
  - cab_gauges_albedo.jpg           (illuminated German tram instrument cluster & switch dials)

Saved editable .blend: assets_src/environment/gera_fp_cabin_textures_m19.blend
Run via:
  blender --background --python tools/generateCabinAndPeopleTextures.py
"""

import math
import os
import bpy
import numpy as np

WORKSPACE = os.path.abspath(os.getcwd())
BLEND_OUT = os.path.join(WORKSPACE, "assets_src", "environment", "gera_fp_cabin_textures_m19.blend")
TEX_OUT_DIR = os.path.join(WORKSPACE, "public", "assets", "textures", "fp")
TEX_SIZE = 1024


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_cycles_cpu():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = False
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 4
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"


def create_bake_plane():
    bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0.0, 0.0, 0.0))
    return bpy.context.active_object


def save_image_jpg(img, path, quality=94):
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = quality
    scene.render.image_settings.color_mode = "RGB"
    img.filepath_raw = path
    img.file_format = "JPEG"
    img.save_render(path, scene=scene)


def bake_material_maps(obj, mat, prefix, overlay_fn=None):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    nt = mat.node_tree

    albedo_img = bpy.data.images.new(f"{prefix}_albedo", width=TEX_SIZE, height=TEX_SIZE, alpha=False)
    normal_img = bpy.data.images.new(f"{prefix}_normal", width=TEX_SIZE, height=TEX_SIZE, alpha=False)
    normal_img.colorspace_settings.name = "Non-Color"

    bake_node = nt.nodes.new("ShaderNodeTexImage")
    nt.nodes.active = bake_node
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    bake_node.image = albedo_img
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
    bake_node.image = normal_img
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
    nt.nodes.remove(bake_node)

    if overlay_fn is not None:
        a_px = np.empty(TEX_SIZE * TEX_SIZE * 4, dtype=np.float32)
        n_px = np.empty(TEX_SIZE * TEX_SIZE * 4, dtype=np.float32)
        albedo_img.pixels.foreach_get(a_px)
        normal_img.pixels.foreach_get(n_px)
        a_arr = a_px.reshape((TEX_SIZE, TEX_SIZE, 4))
        n_arr = n_px.reshape((TEX_SIZE, TEX_SIZE, 4))
        overlay_fn(a_arr, n_arr)
        albedo_img.pixels.foreach_set(np.clip(a_arr, 0.0, 1.0).ravel())
        normal_img.pixels.foreach_set(np.clip(n_arr, 0.0, 1.0).ravel())

    a_path = os.path.join(TEX_OUT_DIR, f"{prefix}_albedo.jpg")
    n_path = os.path.join(TEX_OUT_DIR, f"{prefix}_normal.jpg")
    save_image_jpg(albedo_img, a_path, quality=88)
    save_image_jpg(normal_img, n_path, quality=86)
    albedo_img.pack()
    normal_img.pack()
    print(f"  - Baked {prefix}: albedo {os.path.getsize(a_path)/1024:.1f} kB, normal {os.path.getsize(n_path)/1024:.1f} kB")


def make_noise_mat(name, scale, detail, c_dark, c_light, bump_strength=0.45):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    noise.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["UV"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = c_dark
    ramp.color_ramp.elements[1].position = 0.80
    ramp.color_ramp.elements[1].color = c_light
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def overlay_console_details(a_arr, n_arr):
    """Adds subtle transit dashboard panel seams, recessed button bezels & fasteners."""
    h, w, _ = a_arr.shape
    # Panel joint lines
    for y in (64, 256, 448):
        a_arr[y - 2:y + 2, :, :3] *= 0.45
        n_arr[y - 2:y, 1] = 0.25
        n_arr[y:y + 2, 1] = 0.75
    for x in (170, 342):
        a_arr[:, x - 2:x + 2, :3] *= 0.5
        n_arr[:, x - 2:x, 0] = 0.25
        n_arr[:, x:x + 2, 0] = 0.75
    # Subtle metallic Torx screws near corners
    for sy in (80, 240, 272, 432):
        for sx in (18, 152, 188, 324, 360, 494):
            a_arr[sy - 4:sy + 4, sx - 4:sx + 4, :3] = (0.36, 0.39, 0.42)
            a_arr[sy - 1:sy + 1, sx - 2:sx + 2, :3] = (0.12, 0.13, 0.15)


def overlay_speckled_floor(a_arr, n_arr):
    """German Altro-style quartz-speckled anti-slip tram floor with subtle panel seams."""
    h, w, _ = a_arr.shape
    rng = np.random.default_rng(311)
    # Multi-color quartz anti-slip flecks (light grey, pale blue, charcoal, warm ochre)
    fleck_cols = [
        (0.68, 0.70, 0.72),
        (0.42, 0.52, 0.64),
        (0.14, 0.15, 0.17),
        (0.76, 0.72, 0.56),
    ]
    for i in range(6500):
        x = int(rng.integers(0, w - 3))
        y = int(rng.integers(0, h - 3))
        sz = int(rng.integers(1, 4))
        col = fleck_cols[i % len(fleck_cols)]
        a_arr[y:y + sz, x:x + sz, :3] = col
        n_arr[y:y + sz, x:x + sz, 0] = np.clip(n_arr[y:y + sz, x:x + sz, 0] + 0.12, 0.1, 0.9)
    # Welded floor vinyl seam every 256 px
    a_arr[254:258, :, :3] *= 0.65


def overlay_gvb_moquette(a_arr, n_arr):
    """Authentic German transit woven moquette pattern: royal blue with cyan/amber geometric accents."""
    h, w, _ = a_arr.shape
    yy, xx = np.mgrid[0:h, 0:w]
    # Fine plush woven textile cross-hatch
    weave = (((xx % 4) < 2) ^ ((yy % 4) < 2)).astype(np.float32)
    a_arr[:, :, :3] *= 0.88 + 0.18 * weave[:, :, None]
    n_arr[:, :, 0] = np.clip(n_arr[:, :, 0] + (weave - 0.5) * 0.24, 0.1, 0.9)
    n_arr[:, :, 1] = np.clip(n_arr[:, :, 1] + (0.5 - weave) * 0.24, 0.1, 0.9)

    # Subtle iconic German public-transit geometric confetti/stripe motifs (anti-wear pattern!)
    rng = np.random.default_rng(509)
    for i in range(420):
        cx = int(rng.integers(0, w))
        cy = int(rng.integers(0, h))
        kind = i % 3
        if kind == 0:
            # Bright cyan diagonal bar
            for d in range(-6, 7):
                px = (cx + d) % w
                py = (cy + d) % h
                a_arr[py:min(h, py + 3), px:min(w, px + 3), :3] = (0.14, 0.56, 0.78)
        elif kind == 1:
            # GVB warm amber accent dot/dash
            for d in range(-4, 5):
                px = (cx + d) % w
                py = (cy - d // 2) % h
                a_arr[py:min(h, py + 3), px:min(w, px + 3), :3] = (0.86, 0.64, 0.14)
        else:
            # Deep navy shadow block
            a_arr[cy:min(h, cy + 7), cx:min(w, cx + 10), :3] = (0.04, 0.10, 0.24)


def overlay_wall_panels(a_arr, n_arr):
    """Clean brushed transit aluminum side/ceiling panels with seams & HVAC vent slots."""
    h, w, _ = a_arr.shape
    # Vertical panel seam every 256px + horizontal trim molding
    for x in (4, 256):
        a_arr[:, x - 2:x + 2, :3] *= 0.68
        n_arr[:, x - 2:x, 0] = 0.28
        n_arr[:, x:x + 2, 0] = 0.72
    a_arr[42:48, :, :3] *= 0.78
    # Subtle ventilation louver slots near top edge
    for x in range(48, 208, 12):
        a_arr[14:32, x:x + 5, :3] *= 0.45
        n_arr[14:32, x:x + 2, 0] = 0.20


def overlay_woven_fabric(a_arr, n_arr, diagonal_twill=False):
    """Tactile woven wool/cotton jacket or diagonal denim twill for realistic 3D passengers."""
    h, w, _ = a_arr.shape
    yy, xx = np.mgrid[0:h, 0:w]
    if diagonal_twill:
        twill = (((xx + yy) % 6) < 3).astype(np.float32)
        warp = ((xx % 3) == 0).astype(np.float32)
        pat = 0.65 * twill + 0.35 * warp
    else:
        pat = ((((xx % 4) < 2).astype(np.float32) + ((yy % 4) < 2).astype(np.float32)) * 0.5)
    a_arr[:, :, :3] *= 0.86 + 0.22 * pat[:, :, None]
    n_arr[:, :, 0] = np.clip(n_arr[:, :, 0] + (pat - 0.5) * 0.32, 0.1, 0.9)
    n_arr[:, :, 1] = np.clip(n_arr[:, :, 1] + (0.5 - pat) * 0.28, 0.1, 0.9)
    # Subtle vertical coat placket/zipper & stitched seam lines
    a_arr[:, 253:259, :3] *= 0.72
    a_arr[400:406, :, :3] *= 0.80


def build_cab_gauges_texture():
    """Crisp backlit German tram speedometer & pressure gauge panel for the 3D dashboard cowl."""
    w, h = 512, 256
    arr = np.ones((h, w, 4), dtype=np.float32)
    arr[:, :, :3] = (0.04, 0.05, 0.06)

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    def draw_dial(cx, cy, rad, accent_rgb):
        dx = xx - cx
        dy = yy - cy
        r = np.hypot(dx, dy)
        ang = np.arctan2(dy, dx)
        # Bezel ring & dark dial face
        bezel = (r >= rad * 0.92) & (r <= rad * 1.04)
        face = r < rad * 0.92
        arr[bezel, :3] = (0.28, 0.31, 0.35)
        arr[face, :3] = (0.06, 0.07, 0.09)
        # Tick marks around dial arc
        ticks = (r >= rad * 0.70) & (r <= rad * 0.86) & (np.abs(np.sin(ang * 10.0)) > 0.92)
        arr[ticks, :3] = accent_rgb
        # Glowing orange/red indicator needle
        needle = (r < rad * 0.76) & (np.abs(ang - 2.2) < 0.05)
        arr[needle, :3] = (0.98, 0.32, 0.12)
        hub = r < rad * 0.14
        arr[hub, :3] = (0.45, 0.48, 0.52)

    # Center speedometer + left traction ammeter + right brake pressure gauge
    draw_dial(256, 128, 92, (0.92, 0.95, 0.98))
    draw_dial(100, 128, 56, (0.25, 0.88, 0.52))
    draw_dial(412, 128, 56, (0.96, 0.72, 0.18))

    # Pilot status LEDs along top bezel
    led_cols = [(0.18, 0.92, 0.38), (0.98, 0.72, 0.14), (0.20, 0.62, 0.98), (0.96, 0.22, 0.18)]
    for i, col in enumerate(led_cols):
        lx = 196 + i * 40
        arr[218:234, lx - 10:lx + 10, :3] = col

    img = bpy.data.images.new("cab_gauges_albedo", width=w, height=h, alpha=False)
    img.pixels.foreach_set(np.clip(arr, 0.0, 1.0).ravel())
    out_path = os.path.join(TEX_OUT_DIR, "cab_gauges_albedo.jpg")
    save_image_jpg(img, out_path, quality=90)
    img.pack()
    print(f"  - Generated cab_gauges_albedo: {os.path.getsize(out_path)/1024:.1f} kB")


def main():
    os.makedirs(TEX_OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    clear_scene()
    setup_cycles_cpu()
    plane = create_bake_plane()

    print("Baking Blender 5.3.1 Cycles First-Person Cabin & People PBR textures...")

    mat_console = make_noise_mat(
        "FP_CabConsole", 140.0, 8.0, (0.015, 0.017, 0.021, 1.0), (0.042, 0.046, 0.054, 1.0), 0.42
    )
    bake_material_maps(plane, mat_console, "cab_console", overlay_console_details)

    mat_floor = make_noise_mat(
        "FP_CabFloor", 95.0, 7.0, (0.045, 0.048, 0.054, 1.0), (0.095, 0.100, 0.108, 1.0), 0.55
    )
    bake_material_maps(plane, mat_floor, "cab_floor", overlay_speckled_floor)

    mat_seat = make_noise_mat(
        "FP_SeatMoquette", 65.0, 6.0, (0.015, 0.055, 0.16, 1.0), (0.045, 0.145, 0.34, 1.0), 0.65
    )
    bake_material_maps(plane, mat_seat, "cab_seat_fabric", overlay_gvb_moquette)

    mat_wall = make_noise_mat(
        "FP_CabWallPanel", 40.0, 5.0, (0.48, 0.50, 0.48, 1.0), (0.68, 0.70, 0.68, 1.0), 0.28
    )
    bake_material_maps(plane, mat_wall, "cab_wall_panel", overlay_wall_panels)

    # Neutral bright cloth base so per-passenger jacket colors tint vividly!
    mat_coat = make_noise_mat(
        "FP_PaxCoatFabric", 85.0, 7.0, (0.46, 0.46, 0.47, 1.0), (0.86, 0.86, 0.86, 1.0), 0.62
    )
    bake_material_maps(plane, mat_coat, "pax_coat_fabric", lambda a, n: overlay_woven_fabric(a, n, False))

    mat_denim = make_noise_mat(
        "FP_PaxDenimFabric", 95.0, 7.0, (0.030, 0.042, 0.068, 1.0), (0.085, 0.105, 0.155, 1.0), 0.68
    )
    bake_material_maps(plane, mat_denim, "pax_denim_fabric", lambda a, n: overlay_woven_fabric(a, n, True))

    build_cab_gauges_texture()

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print(f"Saved editable cabin shader bank: {os.path.relpath(BLEND_OUT, WORKSPACE)}")


if __name__ == "__main__":
    main()
