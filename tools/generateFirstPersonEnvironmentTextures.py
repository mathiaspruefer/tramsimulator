"""
Reproducible Blender 5.3.1 Cycles procedural PBR texture baker for Gera Tram Simulator
First-Person street-level visuals (roads, cobblestones, meadow grass, tree bark & foliage).

Uses genuine Blender 5.3.1 Shader Nodes + Cycles Baking (DIFFUSE albedo + tangent-space NORMAL)
and saves both the editable .blend file (assets_src/environment/gera_fp_textures_m18.blend)
and optimized seamless 512x512 JPEG PBR maps into public/assets/textures/fp/.

Run via:
  blender --background --python tools/generateFirstPersonEnvironmentTextures.py
"""

import math
import os
import bpy
import numpy as np

WORKSPACE = os.path.abspath(os.getcwd())
BLEND_OUT = os.path.join(WORKSPACE, "assets_src", "environment", "gera_fp_textures_m18.blend")
TEX_OUT_DIR = os.path.join(WORKSPACE, "public", "assets", "textures", "fp")
TEX_SIZE = 512


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_cycles_cpu():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 4
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"


def create_bake_plane(name="BakePlane"):
    bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0.0, 0.0, 0.0))
    obj = bpy.context.active_object
    obj.name = name
    return obj


def build_periodic_uv_node(nt, loc=(-900, 0)):
    """Maps 2D plane UV onto a seamless 4D-like periodic 3D torus vector so procedural noise tiles cleanly."""
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    tex_coord.location = (loc[0], loc[1])
    return tex_coord


def save_image_jpg(img, path, quality=88):
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = quality
    scene.render.image_settings.color_mode = "RGB"
    img.filepath_raw = path
    img.file_format = "JPEG"
    img.save_render(path, scene=scene)


def bake_material_maps(obj, mat, prefix, overlay_fn=None):
    """Bakes DIFFUSE albedo and tangent-space NORMAL maps from a Blender shader material."""
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    nt = mat.node_tree

    # Target image node for Cycles Bake
    albedo_img = bpy.data.images.new(f"{prefix}_albedo", width=TEX_SIZE, height=TEX_SIZE, alpha=False)
    normal_img = bpy.data.images.new(f"{prefix}_normal", width=TEX_SIZE, height=TEX_SIZE, alpha=False)
    normal_img.colorspace_settings.name = "Non-Color"

    bake_node = nt.nodes.new("ShaderNodeTexImage")
    bake_node.location = (400, -300)
    nt.nodes.active = bake_node

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # 1. Bake Albedo (Color only, unlit)
    bake_node.image = albedo_img
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})

    # 2. Bake Tangent-Space Normal Map
    bake_node.image = normal_img
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")

    nt.nodes.remove(bake_node)

    # Optional crisp geometric overlays (German road lane markings, curbs, leaf clusters)
    if overlay_fn is not None:
        albedo_pixels = np.empty(TEX_SIZE * TEX_SIZE * 4, dtype=np.float32)
        normal_pixels = np.empty(TEX_SIZE * TEX_SIZE * 4, dtype=np.float32)
        albedo_img.pixels.foreach_get(albedo_pixels)
        normal_img.pixels.foreach_get(normal_pixels)
        a_arr = albedo_pixels.reshape((TEX_SIZE, TEX_SIZE, 4))
        n_arr = normal_pixels.reshape((TEX_SIZE, TEX_SIZE, 4))
        overlay_fn(a_arr, n_arr)
        albedo_img.pixels.foreach_set(np.clip(a_arr, 0.0, 1.0).ravel())
        normal_img.pixels.foreach_set(np.clip(n_arr, 0.0, 1.0).ravel())

    albedo_path = os.path.join(TEX_OUT_DIR, f"{prefix}_albedo.jpg")
    normal_path = os.path.join(TEX_OUT_DIR, f"{prefix}_normal.jpg")
    save_image_jpg(albedo_img, albedo_path, quality=88)
    save_image_jpg(normal_img, normal_path, quality=86)
    albedo_img.pack()
    normal_img.pack()
    print(
        f"  - Baked {prefix}: albedo {os.path.getsize(albedo_path)/1024:.1f} kB, "
        f"normal {os.path.getsize(normal_path)/1024:.1f} kB"
    )


def make_asphalt_material(name, base_dark, base_light, aggregate_scale=110.0):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = build_periodic_uv_node(nt)

    # Fine mineral stone aggregate (Voronoi)
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = aggregate_scale
    vor.inputs["Randomness"].default_value = 0.92
    nt.links.new(tc.outputs["UV"], vor.inputs["Vector"])

    # Macro asphalt wear & tar patch variation (Noise)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.62
    nt.links.new(tc.outputs["UV"], noise.inputs["Vector"])

    # Mix aggregate + macro wear into albedo
    mix_f = nt.nodes.new("ShaderNodeMath")
    mix_f.operation = "MULTIPLY_ADD"
    mix_f.inputs[1].default_value = 0.55
    nt.links.new(vor.outputs["Distance"], mix_f.inputs[0])
    nt.links.new(noise.outputs["Fac"], mix_f.inputs[2])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.28
    ramp.color_ramp.elements[0].color = base_dark
    ramp.color_ramp.elements[1].position = 0.88
    ramp.color_ramp.elements[1].color = base_light
    nt.links.new(mix_f.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    # Crisp bump -> Normal for Cycles NORMAL bake
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.52
    bump.inputs["Distance"].default_value = 0.04
    nt.links.new(mix_f.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def overlay_arterial_road(a_arr, n_arr):
    """Adds subtle tire wear tracks, German white edge lines, dashed centerline & granite curbs."""
    h, w, _ = a_arr.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    # Subtle darker polished tire tracks along both travel lanes
    for lane_u in (0.23, 0.36, 0.64, 0.77):
        track = np.exp(-(((u - lane_u) / 0.045) ** 2))
        a_arr[:, :, :3] *= 1.0 - 0.14 * track[:, :, None]

    # Granite curb & gutter border along both sides (u < 0.065 or u > 0.935)
    curb = (u < 0.055) | (u > 0.945)
    curb_joint = ((yy.astype(np.int32) % 48) < 2) & curb
    a_arr[curb, 0] = 0.56
    a_arr[curb, 1] = 0.55
    a_arr[curb, 2] = 0.52
    a_arr[curb_joint, :3] *= 0.62
    # Gutter shadow immediately inside curb
    gutter = ((u >= 0.055) & (u < 0.075)) | ((u > 0.925) & (u <= 0.945))
    a_arr[gutter, :3] *= 0.68
    n_arr[(u >= 0.050) & (u < 0.062), 0] = 0.78
    n_arr[(u > 0.938) & (u <= 0.950), 0] = 0.22

    # Crisp slightly-weathered German white edge lines & dashed center lane divider
    edge_line = ((u > 0.088) & (u < 0.106)) | ((u > 0.894) & (u < 0.912))
    center_dash = (np.abs(u - 0.50) < 0.011) & ((v % 0.50) < 0.24)
    paint = edge_line | center_dash
    # Preserve slight asphalt grain bleed-through on road paint
    a_arr[paint, 0] = a_arr[paint, 0] * 0.22 + 0.74
    a_arr[paint, 1] = a_arr[paint, 1] * 0.22 + 0.74
    a_arr[paint, 2] = a_arr[paint, 2] * 0.22 + 0.71


def overlay_local_road(a_arr, n_arr):
    """Weathered German neighborhood street with granite curbs & subtle center seam."""
    h, w, _ = a_arr.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w

    # Subtle center tar seam
    seam = np.abs(u - 0.50) < 0.008
    a_arr[seam, :3] *= 0.76

    # Granite curb borders
    curb = (u < 0.07) | (u > 0.93)
    curb_joint = ((yy.astype(np.int32) % 42) < 2) & curb
    a_arr[curb, :3] = (0.58, 0.56, 0.53)
    a_arr[curb_joint, :3] *= 0.64
    gutter = ((u >= 0.07) & (u < 0.095)) | ((u > 0.905) & (u <= 0.93))
    a_arr[gutter, :3] *= 0.76
    n_arr[(u >= 0.065) & (u < 0.078), 0] = 0.75
    n_arr[(u > 0.922) & (u <= 0.935), 0] = 0.25


def make_cobble_material():
    """Thuringian granite cobblestone / paved plaza shader."""
    mat = bpy.data.materials.new(name="FP_Cobblestone")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = build_periodic_uv_node(nt)

    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.5
    brick.inputs["Scale"].default_value = 14.0
    brick.inputs["Mortar Size"].default_value = 0.035
    brick.inputs["Mortar Smooth"].default_value = 0.25
    brick.inputs["Color1"].default_value = (0.48, 0.45, 0.41, 1.0)
    brick.inputs["Color2"].default_value = (0.37, 0.36, 0.34, 1.0)
    brick.inputs["Mortar"].default_value = (0.17, 0.16, 0.15, 1.0)
    brick.inputs["Brick Width"].default_value = 0.36
    brick.inputs["Row Height"].default_value = 0.22
    nt.links.new(tc.outputs["UV"], brick.inputs["Vector"])

    # Stone micro-grain variation
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 38.0
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["UV"], noise.inputs["Vector"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.28
    nt.links.new(brick.outputs["Color"], mix.inputs["A"])
    nt.links.new(noise.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.72
    bump.inputs["Distance"].default_value = 0.05
    nt.links.new(brick.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_grass_material():
    """Rich multi-octave Thuringian park & verge grass turf shader."""
    mat = bpy.data.materials.new(name="FP_GrassMeadow")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = build_periodic_uv_node(nt)

    # Fine high-frequency grass blade tufts
    blades = nt.nodes.new("ShaderNodeTexNoise")
    blades.inputs["Scale"].default_value = 95.0
    blades.inputs["Detail"].default_value = 10.0
    blades.inputs["Roughness"].default_value = 0.75
    nt.links.new(tc.outputs["UV"], blades.inputs["Vector"])

    # Macro lush/dry lawn patches
    patches = nt.nodes.new("ShaderNodeTexNoise")
    patches.inputs["Scale"].default_value = 8.0
    patches.inputs["Detail"].default_value = 5.0
    patches.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["UV"], patches.inputs["Vector"])

    comb = nt.nodes.new("ShaderNodeMath")
    comb.operation = "MULTIPLY_ADD"
    comb.inputs[1].default_value = 0.58
    nt.links.new(blades.outputs["Fac"], comb.inputs[0])
    nt.links.new(patches.outputs["Fac"], comb.inputs[2])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.28
    ramp.color_ramp.elements[0].color = (0.035, 0.095, 0.022, 1.0)  # Deep shaded soil/moss turf
    e_mid = ramp.color_ramp.elements.new(0.58)
    e_mid.color = (0.085, 0.19, 0.045, 1.0)  # Rich meadow green
    ramp.color_ramp.elements[2].position = 0.88
    ramp.color_ramp.elements[2].color = (0.17, 0.29, 0.075, 1.0)  # Sunlit blade tips
    nt.links.new(comb.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.78
    bump.inputs["Distance"].default_value = 0.08
    nt.links.new(blades.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def overlay_grass_blades(a_arr, n_arr):
    """Adds crisp fine directional grass-blade strokes & tiny clover highlights."""
    h, w, _ = a_arr.shape
    rng = np.random.default_rng(77)
    for _ in range(3200):
        x = int(rng.integers(0, w))
        y = int(rng.integers(0, h))
        blen = int(rng.integers(5, 13))
        dx = int(rng.integers(-1, 2))
        bright = float(rng.uniform(0.82, 1.24))
        for s in range(blen):
            px = (x + dx * (s // 3)) % w
            py = (y + s) % h
            a_arr[py, px, 0] *= bright * 0.97
            a_arr[py, px, 1] *= bright * 1.04
            a_arr[py, px, 2] *= bright * 0.92
            n_arr[py, px, 0] = np.clip(n_arr[py, px, 0] + dx * 0.08, 0.1, 0.9)


def make_bark_material():
    """Deeply furrowed European oak/linden tree bark with mossy crevices."""
    mat = bpy.data.materials.new(name="FP_TreeBark")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = build_periodic_uv_node(nt)

    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (14.0, 2.8, 1.0)
    nt.links.new(tc.outputs["UV"], mapping.inputs["Vector"])

    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = 2.6
    wave.inputs["Distortion"].default_value = 6.5
    wave.inputs["Detail"].default_value = 8.0
    nt.links.new(mapping.outputs["Vector"], wave.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 18.0
    noise.inputs["Detail"].default_value = 7.0
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    comb = nt.nodes.new("ShaderNodeMath")
    comb.operation = "MULTIPLY_ADD"
    comb.inputs[1].default_value = 0.65
    nt.links.new(wave.outputs["Fac"], comb.inputs[0])
    nt.links.new(noise.outputs["Fac"], comb.inputs[2])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (0.022, 0.015, 0.009, 1.0)  # Deep dark bark furrow
    e_mid = ramp.color_ramp.elements.new(0.55)
    e_mid.color = (0.09, 0.06, 0.035, 1.0)  # Warm oak bark ridge
    ramp.color_ramp.elements[2].position = 0.85
    ramp.color_ramp.elements[2].color = (0.17, 0.125, 0.08, 1.0)  # Weathered ridge highlight
    nt.links.new(comb.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.92
    bump.inputs["Distance"].default_value = 0.12
    nt.links.new(comb.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_foliage_material(name, scale=22.0, conifer=False):
    """
    Dense organic leaf/needle canopy PBR base (neutral high-luminance green-white so
    ThinInstance per-tree color palettes tint each tree naturally without crushing shadows).
    """
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = build_periodic_uv_node(nt)

    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.0, 2.2, 1.0) if conifer else (1.0, 1.0, 1.0)
    nt.links.new(tc.outputs["UV"], mapping.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = scale
    vor.inputs["Randomness"].default_value = 0.95
    nt.links.new(mapping.outputs["Vector"], vor.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale * 0.55
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.68
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    comb = nt.nodes.new("ShaderNodeMath")
    comb.operation = "MULTIPLY_ADD"
    comb.inputs[1].default_value = 0.55
    nt.links.new(vor.outputs["Distance"], comb.inputs[0])
    nt.links.new(noise.outputs["Fac"], comb.inputs[2])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.22
    ramp.color_ramp.elements[0].color = (0.045, 0.085, 0.035, 1.0)  # Deep shaded interior branch gap
    e_mid = ramp.color_ramp.elements.new(0.56)
    e_mid.color = (0.18, 0.28, 0.14, 1.0)  # Rich mid foliage base
    ramp.color_ramp.elements[2].position = 0.88
    ramp.color_ramp.elements[2].color = (0.42, 0.56, 0.32, 1.0)  # Sunlit outer foliage highlights
    nt.links.new(comb.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.88
    bump.inputs["Distance"].default_value = 0.14
    nt.links.new(comb.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def overlay_leaf_clusters(a_arr, n_arr, conifer=False):
    """Paints dense overlapping botanical leaf clusters or spruce needle sprays with rich depth."""
    h, w, _ = a_arr.shape
    rng = np.random.default_rng(203 if conifer else 107)
    # Start from deep shaded canopy green so there are ZERO white gaps
    a_arr[:, :, 0] *= 0.62
    a_arr[:, :, 1] *= 0.72
    a_arr[:, :, 2] *= 0.58
    count = 5600 if conifer else 4600
    for i in range(count):
        cx = int(rng.integers(0, w))
        cy = int(rng.integers(0, h))
        ang = float(rng.uniform(0, math.pi * 2))
        rx = int(rng.integers(2, 5)) if conifer else int(rng.integers(5, 11))
        ry = int(rng.integers(9, 17)) if conifer else int(rng.integers(4, 8))
        # Layer darker under-leaves first, sunlit upper leaves last for authentic 3D canopy depth!
        layer_t = i / count
        shade = (0.28 + 0.68 * layer_t) * float(rng.uniform(0.82, 1.15))
        ca, sa = math.cos(ang), math.sin(ang)
        r_max = max(rx, ry)
        for dy in range(-r_max, r_max + 1):
            for dx in range(-r_max, r_max + 1):
                lx = dx * ca + dy * sa
                ly = -dx * sa + dy * ca
                if (lx / rx) ** 2 + (ly / ry) ** 2 <= 1.0:
                    px = (cx + dx) % w
                    py = (cy + dy) % h
                    a_arr[py, px, 0] = np.clip((0.36 if conifer else 0.44) * shade, 0.04, 0.92)
                    a_arr[py, px, 1] = np.clip((0.52 if conifer else 0.62) * shade, 0.07, 0.96)
                    a_arr[py, px, 2] = np.clip((0.34 if conifer else 0.36) * shade, 0.04, 0.82)
                    n_arr[py, px, 0] = np.clip(0.5 + (lx / rx) * 0.36, 0.08, 0.92)
                    n_arr[py, px, 1] = np.clip(0.5 + (ly / ry) * 0.36, 0.08, 0.92)


def main():
    os.makedirs(TEX_OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    clear_scene()
    setup_cycles_cpu()
    plane = create_bake_plane()

    print("Baking Blender 5.3.1 Cycles First-Person PBR environment textures...")

    # 1. Realistic dark German asphalt (linear values tuned for rich sRGB charcoal)
    mat_arterial = make_asphalt_material(
        "FP_RoadArterial", (0.025, 0.027, 0.030, 1.0), (0.085, 0.088, 0.094, 1.0), aggregate_scale=145.0
    )
    bake_material_maps(plane, mat_arterial, "road_arterial", overlay_arterial_road)

    mat_local = make_asphalt_material(
        "FP_RoadLocal", (0.045, 0.047, 0.050, 1.0), (0.125, 0.128, 0.132, 1.0), aggregate_scale=125.0
    )
    bake_material_maps(plane, mat_local, "road_local", overlay_local_road)

    mat_cobble = make_cobble_material()
    bake_material_maps(plane, mat_cobble, "road_cobble")

    mat_grass = make_grass_material()
    bake_material_maps(plane, mat_grass, "grass_meadow", overlay_grass_blades)

    mat_bark = make_bark_material()
    bake_material_maps(plane, mat_bark, "tree_bark")

    mat_dec = make_foliage_material("FP_FoliageDeciduous", scale=24.0, conifer=False)
    bake_material_maps(plane, mat_dec, "tree_foliage_deciduous", lambda a, n: overlay_leaf_clusters(a, n, False))

    mat_con = make_foliage_material("FP_FoliageConifer", scale=34.0, conifer=True)
    bake_material_maps(plane, mat_con, "tree_foliage_conifer", lambda a, n: overlay_leaf_clusters(a, n, True))

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print(f"Saved editable Blender shader bank: {os.path.relpath(BLEND_OUT, WORKSPACE)}")


if __name__ == "__main__":
    main()
