"""
Generates high-detail modular GVB Gera tram fleet GLB assets with TRUE HOLLOW
OPEN-CABIN INTERIORS visible through transparent tinted glazing in 3rd-person mode!

Models generated (preserving exact lengths, animated door_leaf_* names & material keys):
  - gera_tina_end.glb     (Stadler TINA NGT12G leading/trailing cab)
  - gera_tina_mid.glb     (Stadler TINA middle car)
  - gera_tina_panto.glb   (Stadler TINA pantograph car)
  - gera_ngt8g_end.glb    (Alstom/Bombardier NGT8G end cab)
  - gera_ngt8g_center.glb (Alstom/Bombardier NGT8G center pantograph car)
  - gera_tatra_end.glb    (CKD Tatra KTNF8/KT4DMC end cab with pantograph)
  - gera_tatra_rear.glb   (CKD Tatra rear cab without pantograph)
  - gera_tatra_lowmid.glb (CKD Tatra KTNF8 lowered low-floor center insert)

Run headless with:
  blender --background --python tools/generateDetailedTramFleetGlb.py
"""

import math
import os
import bpy
import bmesh

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
WORKSPACE = os.path.dirname(SCRIPT_DIR)
TRAM_GLB_DIR = os.path.join(WORKSPACE, "public", "assets", "trams")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_packed_image(name, width, height, rgba_bytes):
    img = bpy.data.images.new(name=name, width=width, height=height, alpha=True)
    img.pixels.foreach_set([b / 255.0 for b in rgba_bytes])
    img.pack()
    return img


def build_dest_display_texture():
    w, h = 256, 64
    rgba = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            i = (y * w + x) * 4
            if x < 4 or x >= w - 4 or y < 4 or y >= h - 4:
                rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = 20, 22, 26, 255
            else:
                # Dark LED housing background with crisp amber dot-matrix glow
                dot = 1.0 if ((x % 3 != 0) and (y % 3 != 0)) else 0.72
                rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = int(20 * dot), int(16 * dot), int(10 * dot), 255
    # Crisp amber "1  LUSAN" blocks
    blocks = [
        (16, 14, 16, 36),  # line number bar
        (46, 16, 6, 32), (46, 42, 20, 6),  # L
        (74, 16, 6, 32), (90, 16, 6, 32), (74, 42, 22, 6),  # U
        (104, 16, 20, 6), (104, 22, 6, 10), (104, 29, 20, 6), (118, 34, 6, 10), (104, 42, 20, 6),  # S
        (132, 16, 6, 32), (148, 16, 6, 32), (132, 16, 22, 6), (132, 30, 22, 6),  # A
        (162, 16, 6, 32), (178, 16, 6, 32), (168, 22, 6, 10), (173, 30, 6, 10),  # N
    ]
    for bx, by, bw, bh in blocks:
        for yy in range(by, min(h, by + bh)):
            for xx in range(bx, min(w, bx + bw)):
                i = (yy * w + xx) * 4
                rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = 255, 190, 42, 255
    return make_packed_image("tram_dest_led", w, h, rgba)


def build_cab_screen_texture():
    w, h = 128, 64
    rgba = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            i = (y * w + x) * 4
            r, g, b = 12, 20, 30
            if 10 <= y <= 18:
                r, g, b = 36, 78, 118
            if math.hypot(x - 36, y - 38) < 15 and math.hypot(x - 36, y - 38) > 11:
                r, g, b = 75, 210, 255
            if 64 <= x <= 112 and 24 <= y <= 46:
                r, g, b = 255, 178, 52 if (y % 8 < 4) else 32
            rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = r, g, b, 255
    return make_packed_image("tram_cab_screen_tex", w, h, rgba)


def make_mat(name, base_color, metallic=0.0, roughness=0.5, emission=None, emission_strength=0.0,
             alpha=1.0, albedo_img=None, emission_img=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha

    if alpha < 0.99:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"

    if albedo_img is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = albedo_img
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    if emission is not None or emission_img is not None:
        if emission_img is not None:
            etex = nt.nodes.new("ShaderNodeTexImage")
            etex.image = emission_img
            nt.links.new(etex.outputs["Color"], bsdf.inputs["Emission Color"])
        else:
            bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def srgb_to_linear_channel(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = srgb_to_linear_channel(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear_channel(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear_channel(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def create_materials():
    dest_img = build_dest_display_texture()
    cab_img = build_cab_screen_texture()
    return {
        # Real GVB Gera exterior colors (properly converted sRGB -> Linear for PBR!)
        # Stadler TINA (NGT12G 2026): crisp light grey-white + deep glossy black glass band + rich anthracite roof
        "tina_white": make_mat("tina_body_white", hex_to_linear_rgba("#d8dce0"), 0.14, 0.28),
        "tina_charcoal": make_mat("tina_glass_band", hex_to_linear_rgba("#181b20"), 0.30, 0.18),
        # Alstom/Bombardier NGT8G: authentic warm silver-ivory body
        "ngt_cream": make_mat("ngt_body_cream", hex_to_linear_rgba("#cdc7b9"), 0.12, 0.30),
        # CKD Tatra KTNF8 & KT4DMC: iconic vintage Gera warm beige-cream + deep Tatra crimson red
        "tatra_cream": make_mat("tatra_body_cream", hex_to_linear_rgba("#d4be8e"), 0.08, 0.36),
        "tatra_red_trim": make_mat("tatra_waist_red", hex_to_linear_rgba("#9b1c1c"), 0.14, 0.32),
        # GVB line accent stripe (overridden per line in tramVisualController.ts with .toLinearSpace())
        "livery": make_mat("tram_livery_orange", hex_to_linear_rgba("#e87510"), 0.14, 0.28),
        "roof": make_mat("tram_roof_grey", hex_to_linear_rgba("#30343a"), 0.20, 0.56),
        "skirt": make_mat("tram_skirt_dark", hex_to_linear_rgba("#1f2328"), 0.24, 0.44),
        "steel": make_mat("tram_bogie_steel", hex_to_linear_rgba("#5d636b"), 0.85, 0.32),
        "door_frame": make_mat("tram_door_frame", hex_to_linear_rgba("#1e2228"), 0.28, 0.34),
        "door_step": make_mat("tram_door_step", hex_to_linear_rgba("#e5a912"), 0.08, 0.46),
        "door_vestibule": make_mat("tram_door_vestibule_night", hex_to_linear_rgba("#c9b992"), 0.0, 0.52,
                                   hex_to_linear_rgba("#ffdf94"), 0.40),
        # TRANSPARENT tinted glass so the entire interior is clearly visible!
        "windows": make_mat("tram_windows_night", hex_to_linear_rgba("#243644"), 0.16, 0.06, alpha=0.22),
        # Lights & displays
        "headlights": make_mat("tram_headlights_night", hex_to_linear_rgba("#fff6da"), 0.18, 0.12,
                               hex_to_linear_rgba("#fff0c0"), 0.9),
        "taillights": make_mat("tram_taillights_night", hex_to_linear_rgba("#c91a16"), 0.18, 0.16,
                               hex_to_linear_rgba("#f02218"), 0.8),
        "dest": make_mat("tram_dest_display_night", hex_to_linear_rgba("#181510"), 0.05, 0.18,
                         albedo_img=dest_img, emission_img=dest_img, emission_strength=0.95),
        # ---- INTERIOR MATERIALS (rich natural saturation, never washed-out!) ----
        "int_floor": make_mat("tram_interior_floor", hex_to_linear_rgba("#2f3339"), 0.04, 0.80),
        "int_wall": make_mat("tram_interior_wall", hex_to_linear_rgba("#9c9689"), 0.02, 0.72),
        "int_ceiling": make_mat("tram_interior_ceiling", hex_to_linear_rgba("#b8b3a6"), 0.02, 0.74),
        "int_light": make_mat("tram_interior_light_night", hex_to_linear_rgba("#fff3d1"), 0.0, 0.22,
                              hex_to_linear_rgba("#ffe4a3"), 1.35),
        "seat_modern": make_mat("tram_seat_modern_blue", hex_to_linear_rgba("#1b4d8c"), 0.02, 0.76),
        "seat_retro": make_mat("tram_seat_retro_red", hex_to_linear_rgba("#8e201b"), 0.04, 0.70),
        "pole_yellow": make_mat("tram_grabpole_yellow", hex_to_linear_rgba("#eab308"), 0.24, 0.30),
        "cab_desk": make_mat("tram_cab_desk", hex_to_linear_rgba("#22252b"), 0.14, 0.52),
        "cab_screen": make_mat("tram_cab_screen_night", hex_to_linear_rgba("#1e3548"), 0.05, 0.16,
                               albedo_img=cab_img, emission_img=cab_img, emission_strength=0.95),
        "pax_coat_a": make_mat("tram_pax_coat_a", hex_to_linear_rgba("#284360"), 0.0, 0.84),
        "pax_coat_b": make_mat("tram_pax_coat_b", hex_to_linear_rgba("#7a2d28"), 0.0, 0.84),
        "pax_coat_c": make_mat("tram_pax_coat_c", hex_to_linear_rgba("#2c5439"), 0.0, 0.84),
        "pax_skin": make_mat("tram_pax_skin", hex_to_linear_rgba("#c89a78"), 0.0, 0.65),
        "pax_hair": make_mat("tram_pax_hair", hex_to_linear_rgba("#2b1e16"), 0.0, 0.80),
        "driver_uniform": make_mat("tram_driver_uniform", hex_to_linear_rgba("#192c47"), 0.02, 0.78),
    }


def link_to_col(col, obj):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def apply_box_uvs(obj, scale=0.4):
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer[li].uv = (v.x * scale, v.y * scale)
            elif ax >= ay:
                uv_layer[li].uv = (v.y * scale, v.z * scale)
            else:
                uv_layer[li].uv = (v.x * scale, v.z * scale)


def apply_planar_uvs(obj, axis="Y"):
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)
    dx = max(1e-4, max_x - min_x)
    dy = max(1e-4, max_y - min_y)
    dz = max(1e-4, max_z - min_z)
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if axis == "Y":
                uv_layer[li].uv = ((v.x - min_x) / dx, (v.z - min_z) / dz)
            elif axis == "X":
                uv_layer[li].uv = ((v.y - min_y) / dy, (v.z - min_z) / dz)
            else:
                uv_layer[li].uv = ((v.x - min_x) / dx, (v.y - min_y) / dy)


def add_box(col, name, size, loc, mat, rot=(0.0, 0.0, 0.0), bevel_width=0.0, planar_axis=None, smooth=False):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel_width > 0.0:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel_width, segments=2, affect="EDGES", clamp_overlap=True)
        bm.to_mesh(obj.data)
        bm.free()
    if smooth:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    if planar_axis:
        apply_planar_uvs(obj, planar_axis)
    else:
        apply_box_uvs(obj, 0.35)
    obj.data.materials.append(mat)
    link_to_col(col, obj)
    return obj


def add_cyl(col, name, radius, depth, loc, mat, rot=(0.0, 0.0, 0.0), verts=14, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if smooth:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    apply_box_uvs(obj, 0.5)
    obj.data.materials.append(mat)
    link_to_col(col, obj)
    return obj


def add_sphere(col, name, radius, loc, mat, scale=(1.0, 1.0, 1.0), segs=12, rings=8):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    apply_box_uvs(obj, 0.6)
    obj.data.materials.append(mat)
    link_to_col(col, obj)
    return obj


def join_by_material(col, prefix):
    """Joins static parts by material while STRICTLY preserving all animated door_leaf_* objects!"""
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
    add_box(col, f"{prefix}_frame", (1.42, 2.22, 0.30), (0.0, y_center, 0.34), mats["skirt"], bevel_width=0.025)
    for sx in (-0.68, 0.68):
        add_box(col, f"{prefix}_spr_{sx}", (0.14, 1.72, 0.24), (sx, y_center, 0.37), mats["skirt"])
        # Primary coil suspension cylinders + brake caliper housing
        for dy in (-0.78, 0.78):
            add_cyl(col, f"{prefix}_coil_{sx}_{dy}", 0.085, 0.16, (sx * 0.92, y_center + dy, 0.39), mats["steel"], verts=10)
    for dy in (-0.78, 0.78):
        add_cyl(col, f"{prefix}_ax_{dy}", 0.065, 1.24, (0.0, y_center + dy, 0.27), mats["steel"], (0, math.pi / 2, 0), 12)
        for sx in (-0.50, 0.50):
            # Flanged steel wheel + inner hub
            add_cyl(col, f"{prefix}_wh_{sx}_{dy}", 0.27, 0.11, (sx, y_center + dy, 0.27), mats["steel"], (0, math.pi / 2, 0), 18)
            add_cyl(col, f"{prefix}_fl_{sx}_{dy}", 0.295, 0.03, (sx * 0.88, y_center + dy, 0.27), mats["steel"], (0, math.pi / 2, 0), 18)


def add_pantograph(col, mats, y_center, roof_z=3.26, prefix="panto"):
    add_box(col, f"{prefix}_base", (0.98, 1.24, 0.13), (0.0, y_center, roof_z + 0.05), mats["skirt"], bevel_width=0.015)
    for sx in (-0.40, 0.40):
        for sy in (-0.44, 0.44):
            add_cyl(col, f"{prefix}_ins_{sx}_{sy}", 0.06, 0.15, (sx, y_center + sy, roof_z + 0.13), mats["tatra_red_trim"], verts=10)
    add_box(col, f"{prefix}_arm_lo", (0.075, 1.50, 0.075), (0.0, y_center - 0.36, roof_z + 0.48), mats["steel"], (math.radians(-36), 0, 0))
    add_box(col, f"{prefix}_arm_hi", (0.065, 1.54, 0.065), (0.0, y_center - 0.32, roof_z + 1.12), mats["steel"], (math.radians(32), 0, 0))
    add_box(col, f"{prefix}_head_a", (1.46, 0.08, 0.055), (0.0, y_center + 0.18, 4.78), mats["steel"])
    add_box(col, f"{prefix}_head_b", (1.46, 0.08, 0.055), (0.0, y_center + 0.34, 4.78), mats["steel"])
    for sx in (-0.76, 0.76):
        add_box(col, f"{prefix}_horn_{sx}", (0.14, 0.24, 0.04), (sx, y_center + 0.26, 4.73), mats["skirt"], (0, sx * 0.3, 0))


def add_hvac_pod(col, mats, y_center, w, length, roof_z=3.26, prefix="hvac"):
    add_box(col, f"{prefix}_box", (w, length, 0.24), (0.0, y_center, roof_z + 0.11), mats["roof"], bevel_width=0.04)
    # Recessed dark cooling fan grilles on top of HVAC pod
    num_fans = 2 if length > 2.2 else 1
    for i in range(num_fans):
        fy = y_center + (0.0 if num_fans == 1 else (-0.75 + i * 1.50))
        add_cyl(col, f"{prefix}_fan_{i}", min(0.46, w * 0.32), 0.04, (0.0, fy, roof_z + 0.225), mats["skirt"], verts=16)


def add_cab_mirrors_and_roof_details(col, mats, half_w, nose_y, roof_len, roof_z=3.18, prefix="cab"):
    for sx in (-1.0, 1.0):
        add_box(col, f"{prefix}_mst_{sx}", (0.24, 0.05, 0.05), (sx * (half_w + 0.09), nose_y - 0.50, 2.38), mats["skirt"])
        add_box(col, f"{prefix}_mir_{sx}", (0.085, 0.13, 0.36), (sx * (half_w + 0.20), nose_y - 0.44, 2.26), mats["skirt"], bevel_width=0.015)
    add_cyl(col, f"{prefix}_hv", 0.032, roof_len * 0.84, (half_w * 0.56, 0.0, roof_z + 0.16), mats["steel"], (math.pi / 2, 0, 0), 8)


def add_biparting_doors(col, prefix, half_w, y_center, mats, height=2.14, floor_z=0.46):
    """Creates recessed doorway sill, interior grab stanchion & 4 animated bi-parting glass door leaves."""
    # Yellow boarding sill at BOTH sides (keeps the doorway interior OPEN so you can see right through!)
    for side_sign in (-1.0, 1.0):
        add_box(col, f"{prefix}_sill_{side_sign}", (0.24, 1.46, 0.08), (side_sign * (half_w - 0.08), y_center, floor_z + 0.04), mats["door_step"])
        # Vertical doorway header & jambs framing the opening
        add_box(col, f"{prefix}_jamb_top_{side_sign}", (0.10, 1.56, 0.10), (side_sign * (half_w - 0.02), y_center, floor_z + height), mats["door_frame"])
        for dy in (-0.76, 0.76):
            add_box(col, f"{prefix}_jamb_{side_sign}_{dy}", (0.10, 0.09, height), (side_sign * (half_w - 0.02), y_center + dy, floor_z + height * 0.5), mats["door_frame"])
        # Yellow center doorway grab pole
        add_cyl(col, f"{prefix}_dpole_{side_sign}", 0.026, height - 0.10, (side_sign * (half_w - 0.22), y_center, floor_z + height * 0.5), mats["pole_yellow"], verts=8)

    # Bi-parting plug-sliding door leaves with TRANSPARENT glass windows!
    leaf_w = 0.72
    for side_name, side_sign in (("right", 1.0), ("left", -1.0)):
        x_outer = side_sign * (half_w + 0.045)
        for half_tag, dy in (("f", 0.365), ("r", -0.365)):
            leaf_name = f"{prefix}_door_leaf_{side_name}_{half_tag}"
            yc = y_center + dy
            parts = [
                # Outer frame bottom, top, left, right rails (hollow center so glass is see-through!)
                add_box(col, f"{leaf_name}_bot", (0.055, leaf_w, 0.62), (x_outer, yc, floor_z + 0.31), mats["door_frame"]),
                add_box(col, f"{leaf_name}_lv", (0.068, leaf_w - 0.04, 0.36), (x_outer, yc, floor_z + 0.42), mats["livery"]),
                add_box(col, f"{leaf_name}_top", (0.055, leaf_w, 0.16), (x_outer, yc, floor_z + height - 0.08), mats["door_frame"]),
                add_box(col, f"{leaf_name}_st_a", (0.055, 0.08, height - 0.78), (x_outer, yc - leaf_w * 0.44, floor_z + 0.62 + (height - 0.78) * 0.5), mats["door_frame"]),
                add_box(col, f"{leaf_name}_st_b", (0.055, 0.08, height - 0.78), (x_outer, yc + leaf_w * 0.44, floor_z + 0.62 + (height - 0.78) * 0.5), mats["door_frame"]),
                add_box(col, f"{leaf_name}_gl", (0.025, leaf_w - 0.16, height - 0.80), (x_outer, yc, floor_z + 0.62 + (height - 0.78) * 0.5), mats["windows"]),
            ]
            bpy.ops.object.select_all(action="DESELECT")
            for p in parts:
                p.select_set(True)
            bpy.context.view_layer.objects.active = parts[0]
            bpy.ops.object.join()
            bpy.context.active_object.name = leaf_name


def add_passenger_figure(col, prefix, x, y, floor_z, mat_coat, mats, seated=True):
    if seated:
        # Seated torso, head, hair, legs
        add_box(col, f"{prefix}_t", (0.34, 0.22, 0.44), (x, y, floor_z + 0.74), mat_coat, bevel_width=0.05, smooth=True)
        add_sphere(col, f"{prefix}_h", 0.105, (x, y, floor_z + 1.09), mats["pax_skin"], (0.92, 0.96, 1.06))
        add_sphere(col, f"{prefix}_hr", 0.11, (x, y - 0.015, floor_z + 1.13), mats["pax_hair"], (0.95, 1.0, 0.85))
    else:
        # Standing passenger
        add_box(col, f"{prefix}_lg", (0.28, 0.18, 0.74), (x, y, floor_z + 0.37), mats["skirt"], bevel_width=0.04)
        add_box(col, f"{prefix}_t", (0.36, 0.22, 0.56), (x, y, floor_z + 1.02), mat_coat, bevel_width=0.05, smooth=True)
        add_sphere(col, f"{prefix}_h", 0.105, (x, y, floor_z + 1.44), mats["pax_skin"], (0.92, 0.96, 1.06))
        add_sphere(col, f"{prefix}_hr", 0.11, (x, y - 0.015, floor_z + 1.48), mats["pax_hair"], (0.95, 1.0, 0.85))


def add_seat_pair(col, prefix, side_sign, half_w, y_center, floor_z, seat_mat, mats, face_forward=True):
    """Adds a realistic double or transverse tram seat with cushion, backrest & steel pedestal."""
    sx = side_sign * (half_w - 0.46)
    dir_sign = 1.0 if face_forward else -1.0
    add_box(col, f"{prefix}_base", (0.72, 0.34, 0.36), (sx, y_center, floor_z + 0.18), mats["steel"])
    add_box(col, f"{prefix}_cush", (0.76, 0.42, 0.09), (sx, y_center, floor_z + 0.42), seat_mat, bevel_width=0.025, smooth=True)
    add_box(col, f"{prefix}_back", (0.76, 0.10, 0.50), (sx, y_center - dir_sign * 0.20, floor_z + 0.68), seat_mat,
            rot=(math.radians(-10 * dir_sign), 0, 0), bevel_width=0.025, smooth=True)


def add_open_car_interior(col, prefix, half_w, y_min, y_max, door_y, floor_z, ceil_z, seat_mat, mats, with_pax=True):
    """
    Populates a hollow tram car body with:
    - Low-floor speckled slab & warm glowing ceiling LED strips
    - Realistic rows of passenger seats (skipping the door vestibule bay!)
    - Yellow vertical stanchion poles & overhead horizontal grab rails
    - Overhead amber FIS next-stop passenger display
    - Seated & standing passengers
    """
    inner_len = y_max - y_min
    mid_y = (y_min + y_max) * 0.5
    inner_w = (half_w - 0.09) * 2.0

    # Floor slab & ceiling headliner
    add_box(col, f"{prefix}_floor", (inner_w, inner_len, 0.08), (0.0, mid_y, floor_z), mats["int_floor"])
    add_box(col, f"{prefix}_ceil", (inner_w, inner_len, 0.06), (0.0, mid_y, ceil_z), mats["int_ceiling"])

    # Twin warm LED ceiling light strips (glow warmly at night right through transparent windows!)
    for sx in (-0.52, 0.52):
        add_box(col, f"{prefix}_led_{sx}", (0.14, inner_len - 0.36, 0.035), (sx, mid_y, ceil_z - 0.045), mats["int_light"])

    # Overhead horizontal yellow grab handrails along both sides of the aisle
    for sx in (-0.42, 0.42):
        add_cyl(col, f"{prefix}_rail_{sx}", 0.022, inner_len - 0.40, (sx, mid_y, ceil_z - 0.34), mats["pole_yellow"], (math.pi / 2, 0, 0), 8)

    # Overhead amber FIS next-stop display screen
    add_box(col, f"{prefix}_fis_box", (0.72, 0.14, 0.16), (0.0, mid_y - 0.4, ceil_z - 0.18), mats["skirt"])
    add_box(col, f"{prefix}_fis_sc", (0.64, 0.03, 0.11), (0.0, mid_y - 0.48, ceil_z - 0.18), mats["dest"], planar_axis="Y")

    # Passenger seat rows avoiding the door vestibule zone [door_y - 1.05 .. door_y + 1.05]
    y_cursor = y_min + 0.62
    row_idx = 0
    pax_mats = [mats["pax_coat_a"], mats["pax_coat_b"], mats["pax_coat_c"]]
    while y_cursor < y_max - 0.58:
        if abs(y_cursor - door_y) > 1.02:
            for side_sign in (-1.0, 1.0):
                add_seat_pair(
                    col, f"{prefix}_st_{row_idx}_{side_sign}",
                    side_sign, half_w, y_cursor, floor_z + 0.04, seat_mat, mats,
                    face_forward=(row_idx % 2 == 0),
                )
                # Vertical yellow stanchion pole next to every other row
                if row_idx % 2 == 0:
                    add_cyl(
                        col, f"{prefix}_pole_{row_idx}_{side_sign}",
                        0.022, (ceil_z - floor_z) - 0.12,
                        (side_sign * 0.42, y_cursor + 0.28, (floor_z + ceil_z) * 0.5),
                        mats["pole_yellow"], verts=8,
                    )
            if with_pax and row_idx % 2 == 0:
                pm = pax_mats[row_idx % len(pax_mats)]
                sx = (-1.0 if (row_idx % 4 == 0) else 1.0) * (half_w - 0.48)
                add_passenger_figure(col, f"{prefix}_px_{row_idx}", sx, y_cursor, floor_z + 0.04, pm, mats, seated=True)
            row_idx += 1
        y_cursor += 1.08

    # One standing passenger near the door vestibule for lively realism
    if with_pax:
        add_passenger_figure(
            col, f"{prefix}_px_stand", -0.22, door_y + 0.12, floor_z + 0.04,
            mats["pax_coat_b"], mats, seated=False,
        )


def add_cab_booth_interior(col, prefix, half_w, cab_y, floor_z, ceil_z, mats):
    """Adds a complete 3D driver's cab booth (partition wall, curved desk, glowing IBIS screen, lever, seat & driver)."""
    # Glass-framed partition behind driver
    add_box(col, f"{prefix}_part_lo", (half_w * 1.88, 0.08, 0.96), (0.0, cab_y - 0.96, floor_z + 0.48), mats["int_wall"])
    add_box(col, f"{prefix}_part_gl", (half_w * 1.62, 0.03, 1.18), (0.0, cab_y - 0.96, floor_z + 1.54), mats["windows"])
    # Curved driver console desk (Fahrerpult) + glowing IBIS/gauge cluster + master controller lever
    add_box(col, f"{prefix}_desk", (half_w * 1.78, 0.56, 0.36), (0.0, cab_y + 0.34, floor_z + 0.88), mats["cab_desk"], bevel_width=0.04)
    add_box(col, f"{prefix}_ibis", (0.58, 0.06, 0.22), (0.0, cab_y + 0.12, floor_z + 1.12), mats["cab_screen"],
            rot=(math.radians(22), 0, 0), planar_axis="Y")
    add_cyl(col, f"{prefix}_lever", 0.02, 0.22, (-0.42, cab_y + 0.22, floor_z + 1.14), mats["steel"], verts=8)
    add_sphere(col, f"{prefix}_ebrake", 0.045, (0.54, cab_y + 0.24, floor_z + 1.10), mats["tatra_red_trim"])
    # Driver seat + seated driver in dark blue GVB uniform
    add_box(col, f"{prefix}_dseat_c", (0.46, 0.44, 0.10), (0.0, cab_y - 0.42, floor_z + 0.58), mats["skirt"], bevel_width=0.02)
    add_box(col, f"{prefix}_dseat_b", (0.44, 0.10, 0.54), (0.0, cab_y - 0.62, floor_z + 0.88), mats["skirt"], bevel_width=0.02)
    add_passenger_figure(col, f"{prefix}_driver", 0.0, cab_y - 0.40, floor_z + 0.16, mats["driver_uniform"], mats, seated=True)


def add_open_side_walls_and_windows(col, prefix, half_w, y_min, y_max, door_y, floor_z, sill_z, header_z,
                                    lower_mat, waist_mat, upper_mat, livery_mat, mats):
    """
    Constructs HOLLOW open side walls on both left (-X) and right (+X) sides:
    - Lower wall skirt below sill_z (solid)
    - Upper header beam above header_z (solid)
    - Slim vertical window pillars between bays
    - Transparent thin window glass panes filling the openings (door bay left OPEN for animated doors!)
    """
    wall_t = 0.085
    mid_y = (y_min + y_max) * 0.5
    total_len = y_max - y_min
    lower_h = sill_z - floor_z
    win_h = header_z - sill_z

    for side_sign in (-1.0, 1.0):
        wx = side_sign * (half_w - wall_t * 0.5)
        # Split lower wall around the door opening [door_y - 0.78 .. door_y + 0.78]
        for seg_name, ya, yb in (("r", y_min, door_y - 0.78), ("f", door_y + 0.78, y_max)):
            slen = yb - ya
            if slen < 0.15:
                continue
            sy = (ya + yb) * 0.5
            # Lower wall
            add_box(col, f"{prefix}_lw_{side_sign}_{seg_name}", (wall_t, slen, lower_h), (wx, sy, floor_z + lower_h * 0.5), lower_mat)
            # Optional contrasting waist stripe (red for Tatra!)
            if waist_mat is not None:
                add_box(col, f"{prefix}_ws_{side_sign}_{seg_name}", (wall_t + 0.018, slen, 0.44), (wx, sy, floor_z + lower_h * 0.62), waist_mat)
            # GVB line livery stripe (tinted per line in tramVisualController!)
            add_box(col, f"{prefix}_lv_{side_sign}_{seg_name}", (wall_t + 0.026, slen, 0.28), (wx, sy, floor_z + 0.56), livery_mat)

            # Transparent panoramic glass pane spanning this bay
            add_box(col, f"{prefix}_gl_{side_sign}_{seg_name}", (0.024, slen - 0.08, win_h - 0.06), (wx, sy, sill_z + win_h * 0.5), mats["windows"])

            # Slim vertical window pillars dividing long bays nicely
            if slen > 2.2:
                add_box(col, f"{prefix}_pil_{side_sign}_{seg_name}", (wall_t + 0.012, 0.13, win_h), (wx, sy, sill_z + win_h * 0.5), upper_mat)

        # Continuous upper header rail above all windows & door
        add_box(col, f"{prefix}_hdr_{side_sign}", (wall_t, total_len, 0.24), (wx, mid_y, header_z + 0.12), upper_mat)
        # End corner pillars
        for end_tag, ey in (("b", y_min + 0.08), ("e", y_max - 0.08)):
            add_box(col, f"{prefix}_cp_{side_sign}_{end_tag}", (wall_t + 0.01, 0.16, win_h), (wx, ey, sill_z + win_h * 0.5), upper_mat)


# =============================================================================
# 1. STADLER TINA (NGT12G — 43.9 m, 5-section 2026 flagship!)
# =============================================================================
def build_tina_end(mats):
    col = bpy.data.collections.new("TinaEnd")
    bpy.context.scene.collection.children.link(col)
    half_w, floor_z, sill_z, header_z, ceil_z = 1.20, 0.48, 1.38, 2.86, 3.04

    add_box(col, "te_skirt", (2.30, 7.6, 0.24), (0.0, 0.0, 0.36), mats["skirt"], bevel_width=0.03)
    add_open_side_walls_and_windows(
        col, "te", half_w, -3.78, 3.78, 1.05, floor_z, sill_z, header_z,
        mats["tina_white"], None, mats["tina_charcoal"], mats["livery"], mats,
    )
    add_open_car_interior(col, "te_int", half_w, -3.65, 2.65, 1.05, floor_z, ceil_z, mats["seat_modern"], mats)
    add_cab_booth_interior(col, "te_cab", half_w, 3.55, floor_z, ceil_z, mats)

    # Rear gangway bulkhead framing (with open pass-through)
    for sx in (-0.92, 0.92):
        add_box(col, f"te_rear_w_{sx}", (0.52, 0.12, 2.52), (sx, -3.74, 1.74), mats["tina_white"])

    # Sleek beveled Stadler TINA aerodynamic nose (+3.75 .. +4.65)
    add_box(col, "te_nose_bot", (2.26, 0.92, 0.88), (0.0, 4.18, 0.92), mats["tina_white"], bevel_width=0.08)
    add_box(col, "te_nose_bumper", (2.18, 0.40, 0.34), (0.0, 4.48, 0.50), mats["tina_charcoal"], bevel_width=0.05)
    add_box(col, "te_nose_liv", (2.28, 0.84, 0.28), (0.0, 4.16, 0.96), mats["livery"], bevel_width=0.03)
    # Transparent sloped panoramic windshield + slim A-pillars + wiper
    add_box(col, "te_windshield", (2.06, 0.04, 1.62), (0.0, 4.16, 2.08), mats["windows"], (math.radians(22), 0, 0))
    for sx in (-1.08, 1.08):
        add_box(col, f"te_apil_{sx}", (0.14, 0.22, 1.66), (sx, 4.10, 2.08), mats["tina_charcoal"], (math.radians(22), 0, 0))
    add_box(col, "te_wiper", (0.92, 0.03, 0.03), (0.0, 4.38, 1.48), mats["skirt"], (0, 0, 0.08))
    add_box(col, "te_brow", (2.26, 0.86, 0.42), (0.0, 3.82, 2.95), mats["tina_charcoal"], bevel_width=0.06)
    add_box(col, "te_dest", (1.76, 0.10, 0.30), (0.0, 4.24, 2.95), mats["dest"], planar_axis="Y")

    for sx in (-0.82, 0.82):
        add_box(col, f"te_hl_{sx}", (0.36, 0.12, 0.13), (sx, 4.58, 0.84), mats["headlights"])
        add_box(col, f"te_tl_{sx}", (0.20, 0.10, 0.11), (sx * 1.15, 4.54, 1.08), mats["taillights"])

    add_box(col, "te_roof", (2.26, 7.75, 0.22), (0.0, 0.1, 3.16), mats["tina_white"], bevel_width=0.05)
    add_hvac_pod(col, mats, -0.8, 1.56, 3.2, 3.26, "te_hvac")
    add_cab_mirrors_and_roof_details(col, mats, half_w, 4.35, 7.2, 3.20, "te")
    add_bogie(col, mats, 0.6, "te_bog")
    add_biparting_doors(col, "tina_end", half_w, 1.05, mats, height=2.24, floor_z=floor_z)
    join_by_material(col, "tina_end")
    return col


def build_tina_mid(mats, with_panto=False):
    name = "TinaPanto" if with_panto else "TinaMid"
    prefix = name.lower()
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    half_w, floor_z, sill_z, header_z, ceil_z = 1.20, 0.48, 1.38, 2.86, 3.04

    add_box(col, "tm_skirt", (2.30, 7.55, 0.24), (0.0, 0.0, 0.36), mats["skirt"], bevel_width=0.03)
    add_open_side_walls_and_windows(
        col, prefix, half_w, -3.78, 3.78, 0.0, floor_z, sill_z, header_z,
        mats["tina_white"], None, mats["tina_charcoal"], mats["livery"], mats,
    )
    add_open_car_interior(col, f"{prefix}_int", half_w, -3.65, 3.65, 0.0, floor_z, ceil_z, mats["seat_modern"], mats)
    for ey in (-3.74, 3.74):
        for sx in (-0.92, 0.92):
            add_box(col, f"{prefix}_ew_{ey}_{sx}", (0.52, 0.10, 2.52), (sx, ey, 1.74), mats["tina_white"])

    add_box(col, "tm_roof", (2.26, 7.58, 0.22), (0.0, 0.0, 3.16), mats["tina_white"], bevel_width=0.05)
    if with_panto:
        add_hvac_pod(col, mats, 2.4, 1.50, 1.6, 3.26, "tm_hvac_f")
        add_hvac_pod(col, mats, -2.4, 1.50, 1.6, 3.26, "tm_hvac_r")
        add_pantograph(col, mats, 0.0, 3.26, "tina_panto")
    else:
        add_hvac_pod(col, mats, 0.0, 1.60, 4.0, 3.26, "tm_hvac")
    add_bogie(col, mats, 0.0, "tm_bog")
    add_biparting_doors(col, prefix, half_w, 0.0, mats, height=2.24, floor_z=floor_z)
    join_by_material(col, prefix)
    return col


# =============================================================================
# 2. ALSTOM / BOMBARDIER NGT8G (27.6 m, 3-section Gera workhorse!)
# =============================================================================
def build_ngt8g_end(mats):
    col = bpy.data.collections.new("Ngt8gEnd")
    bpy.context.scene.collection.children.link(col)
    half_w, floor_z, sill_z, header_z, ceil_z = 1.20, 0.48, 1.42, 2.82, 3.00

    add_box(col, "ne_skirt", (2.30, 7.85, 0.26), (0.0, 0.05, 0.36), mats["skirt"], bevel_width=0.03)
    add_open_side_walls_and_windows(
        col, "ne", half_w, -3.90, 3.90, 0.95, floor_z, sill_z, header_z,
        mats["ngt_cream"], None, mats["ngt_cream"], mats["livery"], mats,
    )
    add_open_car_interior(col, "ne_int", half_w, -3.76, 2.75, 0.95, floor_z, ceil_z, mats["seat_modern"], mats)
    add_cab_booth_interior(col, "ne_cab", half_w, 3.68, floor_z, ceil_z, mats)

    for sx in (-0.92, 0.92):
        add_box(col, f"ne_rear_w_{sx}", (0.52, 0.12, 2.48), (sx, -3.86, 1.72), mats["ngt_cream"])

    # Classic rounded NGT8G cab nose (+3.9 .. +4.82)
    add_box(col, "ne_nose_lo", (2.26, 0.96, 0.92), (0.0, 4.30, 0.94), mats["ngt_cream"], bevel_width=0.09)
    add_box(col, "ne_bumper", (2.18, 0.38, 0.36), (0.0, 4.68, 0.54), mats["skirt"], bevel_width=0.05)
    add_box(col, "ne_nose_liv", (2.28, 0.88, 0.36), (0.0, 4.28, 1.04), mats["livery"], bevel_width=0.04)
    add_box(col, "ne_ws", (2.02, 0.04, 1.50), (0.0, 4.32, 2.12), mats["windows"], (math.radians(16), 0, 0))
    for sx in (-1.06, 1.06):
        add_box(col, f"ne_apil_{sx}", (0.14, 0.22, 1.54), (sx, 4.26, 2.12), mats["ngt_cream"], (math.radians(16), 0, 0))
    add_box(col, "ne_wiper", (0.88, 0.03, 0.03), (0.0, 4.50, 1.54), mats["skirt"], (0, 0, -0.06))
    add_box(col, "ne_brow", (2.24, 0.84, 0.44), (0.0, 4.00, 2.91), mats["roof"], bevel_width=0.06)
    add_box(col, "ne_dest", (1.68, 0.10, 0.30), (0.0, 4.41, 2.91), mats["dest"], planar_axis="Y")
    for sx in (-0.78, 0.78):
        add_box(col, f"ne_hl_{sx}", (0.28, 0.12, 0.15), (sx, 4.74, 0.84), mats["headlights"])
        add_box(col, f"ne_tl_{sx}", (0.18, 0.10, 0.12), (sx * 1.16, 4.70, 1.08), mats["taillights"])

    add_box(col, "ne_roof", (2.24, 7.95, 0.22), (0.0, 0.05, 3.14), mats["roof"], bevel_width=0.05)
    add_hvac_pod(col, mats, -1.0, 1.48, 2.6, 3.24, "ne_hvac")
    add_cab_mirrors_and_roof_details(col, mats, half_w, 4.55, 7.4, 3.18, "ne")
    add_bogie(col, mats, 0.4, "ne_bog")
    add_biparting_doors(col, "ngt8g_end", half_w, 0.95, mats, height=2.20, floor_z=floor_z)
    join_by_material(col, "ngt8g_end")
    return col


def build_ngt8g_center(mats):
    col = bpy.data.collections.new("Ngt8gCenter")
    bpy.context.scene.collection.children.link(col)
    half_w, floor_z, sill_z, header_z, ceil_z = 1.20, 0.48, 1.42, 2.82, 3.00

    add_box(col, "nc_skirt", (2.30, 7.72, 0.26), (0.0, 0.0, 0.36), mats["skirt"], bevel_width=0.03)
    add_open_side_walls_and_windows(
        col, "nc", half_w, -3.86, 3.86, 0.0, floor_z, sill_z, header_z,
        mats["ngt_cream"], None, mats["ngt_cream"], mats["livery"], mats,
    )
    add_open_car_interior(col, "nc_int", half_w, -3.72, 3.72, 0.0, floor_z, ceil_z, mats["seat_modern"], mats)
    for ey in (-3.82, 3.82):
        for sx in (-0.92, 0.92):
            add_box(col, f"nc_ew_{ey}_{sx}", (0.52, 0.10, 2.48), (sx, ey, 1.72), mats["ngt_cream"])

    add_box(col, "nc_roof", (2.24, 7.75, 0.22), (0.0, 0.0, 3.14), mats["roof"], bevel_width=0.05)
    add_hvac_pod(col, mats, 2.4, 1.44, 1.6, 3.24, "nc_hvac_f")
    add_hvac_pod(col, mats, -2.4, 1.44, 1.6, 3.24, "nc_hvac_r")
    add_pantograph(col, mats, 0.0, 3.24, "ngt_panto")
    add_bogie(col, mats, 0.0, "nc_bog")
    add_biparting_doors(col, "ngt8g_ctr", half_w, 0.0, mats, height=2.20, floor_z=floor_z)
    join_by_material(col, "ngt8g_ctr")
    return col


# =============================================================================
# 3 & 4. CKD TATRA KTNF8 (26.6 m, semi-historic) & KT4DMC DOPPELTRAKTION (38.0 m)
# =============================================================================
def build_tatra_end(mats, with_panto=True):
    name = "TatraEndPanto" if with_panto else "TatraRear"
    prefix = name.lower()
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    half_w, floor_z, sill_z, header_z, ceil_z = 1.10, 0.56, 1.54, 2.86, 3.04

    add_box(col, "ta_skirt", (2.10, 8.20, 0.28), (0.0, 0.1, 0.40), mats["skirt"], bevel_width=0.025)
    add_open_side_walls_and_windows(
        col, prefix, half_w, -4.02, 4.20, 0.95, floor_z, sill_z, header_z,
        mats["tatra_cream"], mats["tatra_red_trim"], mats["tatra_cream"], mats["livery"], mats,
    )
    add_open_car_interior(col, f"{prefix}_int", half_w, -3.88, 2.95, 0.95, floor_z, ceil_z, mats["seat_retro"], mats)
    add_cab_booth_interior(col, f"{prefix}_cab", half_w, 3.72, floor_z, ceil_z, mats)

    for sx in (-0.82, 0.82):
        add_box(col, f"ta_rear_w_{sx}", (0.48, 0.12, 2.48), (sx, -3.98, 1.80), mats["tatra_cream"])

    # Classic boxy vintage Tatra front face + iconic round twin headlights
    add_box(col, "ta_front_lo", (2.18, 0.18, 0.98), (0.0, 4.22, 1.05), mats["tatra_cream"], bevel_width=0.04)
    add_box(col, "ta_front_red", (2.20, 0.20, 0.44), (0.0, 4.22, 1.18), mats["tatra_red_trim"])
    add_box(col, "ta_front_ws", (1.94, 0.04, 1.24), (0.0, 4.24, 2.22), mats["windows"], (math.radians(6), 0, 0))
    for sx in (-0.98, 0.98):
        add_box(col, f"ta_apil_{sx}", (0.14, 0.16, 1.32), (sx, 4.22, 2.22), mats["tatra_cream"])
    add_box(col, "ta_wiper", (0.76, 0.03, 0.03), (-0.1, 4.30, 1.72), mats["skirt"], (0, 0, 0.12))
    add_box(col, "ta_dest_box", (1.52, 0.18, 0.30), (0.0, 4.24, 3.00), mats["dest"], planar_axis="Y")
    add_box(col, "ta_bumper", (2.18, 0.26, 0.30), (0.0, 4.30, 0.56), mats["skirt"], bevel_width=0.04)
    for sx in (-0.68, 0.68):
        add_cyl(col, f"ta_hl_{sx}", 0.13, 0.12, (sx, 4.29, 0.96), mats["headlights"], (math.pi / 2, 0, 0), 14)
        add_box(col, f"ta_tl_{sx}", (0.16, 0.10, 0.12), (sx * 1.25, 4.27, 1.16), mats["taillights"])

    add_box(col, "ta_roof", (2.10, 8.28, 0.22), (0.0, 0.1, 3.18), mats["roof"], bevel_width=0.04)
    # Vintage Tatra resistor boxes along roof
    add_box(col, "ta_resistor", (1.16, 2.4, 0.20), (0.0, -1.6, 3.36), mats["skirt"], bevel_width=0.02)
    add_cab_mirrors_and_roof_details(col, mats, half_w, 4.18, 7.6, 3.22, prefix)
    if with_panto:
        add_pantograph(col, mats, 1.6, 3.28, "tatra_panto")
    add_bogie(col, mats, 0.2, "ta_bog")
    add_biparting_doors(col, prefix, half_w, 0.95, mats, height=2.20, floor_z=floor_z)
    join_by_material(col, prefix)
    return col


def build_tatra_lowfloor_mid(mats):
    col = bpy.data.collections.new("TatraLowMid")
    bpy.context.scene.collection.children.link(col)
    half_w, floor_z, sill_z, header_z, ceil_z = 1.10, 0.42, 1.38, 2.86, 3.04

    add_box(col, "tl_skirt", (2.10, 6.95, 0.22), (0.0, 0.0, 0.30), mats["skirt"], bevel_width=0.025)
    add_open_side_walls_and_windows(
        col, "tl", half_w, -3.48, 3.48, 0.0, floor_z, sill_z, header_z,
        mats["tatra_cream"], mats["tatra_red_trim"], mats["tatra_cream"], mats["livery"], mats,
    )
    add_open_car_interior(col, "tl_int", half_w, -3.35, 3.35, 0.0, floor_z, ceil_z, mats["seat_retro"], mats)
    for ey in (-3.44, 3.44):
        for sx in (-0.82, 0.82):
            add_box(col, f"tl_ew_{ey}_{sx}", (0.48, 0.10, 2.52), (sx, ey, 1.70), mats["tatra_cream"])

    add_box(col, "tl_roof", (2.10, 6.98, 0.22), (0.0, 0.0, 3.16), mats["roof"], bevel_width=0.04)
    add_hvac_pod(col, mats, 0.0, 1.36, 3.2, 3.26, "tl_hvac")
    add_bogie(col, mats, 0.0, "tl_bog")
    add_biparting_doors(col, "tatra_lowmid", half_w, 0.0, mats, height=2.34, floor_z=floor_z)
    join_by_material(col, "tatra_lowmid")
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
    ]
    os.makedirs(TRAM_GLB_DIR, exist_ok=True)
    print("Exported detailed hollow-interior Gera tram fleet:")
    for col, out_path in exports:
        export_col(col, out_path)
        print(f"  - {os.path.basename(out_path)}: {os.path.getsize(out_path) / 1024:.1f} kB")


if __name__ == "__main__":
    main()
