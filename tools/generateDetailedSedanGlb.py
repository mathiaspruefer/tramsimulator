"""
Generates a high-detail European sedan (`public/assets/vehicles/ambient_sedan.glb`)
with a fully modeled visible interior (seats, headrests, dashboard, steering wheel,
center console, infotainment & instrument screens, rearview mirror, seated driver)
seen through transparent tinted glazing.

Run headless with:
  blender --background --python tools/generateDetailedSedanGlb.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
WORKSPACE = os.path.dirname(SCRIPT_DIR)
OUT_GLB = os.path.join(WORKSPACE, "public", "assets", "vehicles", "ambient_sedan.glb")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_packed_image(name, width, height, rgba_bytes):
    img = bpy.data.images.new(name=name, width=width, height=height, alpha=True)
    floats = [b / 255.0 for b in rgba_bytes]
    img.pixels.foreach_set(floats)
    img.pack()
    return img


def build_paint_texture():
    """Neutral bright white paint base with subtle metallic microflake & door panel seam shading."""
    w, h = 256, 256
    rgba = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            grain = (((x * 37 + y * 91) ^ (x * y)) & 15) - 7
            v = max(226, min(252, 244 + (grain // 2)))
            # Subtle crisp door panel seam line
            if x in (127, 128) or y in (127, 128):
                v = 198
            i = (y * w + x) * 4
            rgba[i] = v
            rgba[i + 1] = v
            rgba[i + 2] = v
            rgba[i + 3] = 255
    return make_packed_image("sedan_paint_albedo", w, h, rgba)


def build_plate_texture():
    """German license plate (EU blue band on left + crisp white plate + dark characters)."""
    w, h = 256, 64
    rgba = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            i = (y * w + x) * 4
            if x < 28:
                # EU blue strip
                rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = 18, 56, 152, 255
            elif x < 4 or x >= w - 4 or y < 4 or y >= h - 4:
                rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = 28, 30, 34, 255
            else:
                rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = 242, 244, 246, 255
    # Crisp block letter bars representing "G  TR 204"
    bars = [
        (42, 16, 14, 32), (56, 16, 10, 6), (56, 42, 10, 6), (62, 28, 6, 14),  # G
        (82, 26, 10, 10),  # Seal dot
        (104, 16, 22, 6), (112, 22, 6, 26),  # T
        (134, 16, 6, 32), (140, 16, 14, 6), (140, 30, 14, 6), (150, 16, 6, 16), (148, 34, 8, 14),  # R
        (174, 16, 18, 6), (186, 22, 6, 8), (174, 30, 18, 6), (174, 36, 6, 6), (174, 42, 18, 6),  # 2
        (200, 16, 6, 32), (212, 16, 6, 32), (200, 16, 18, 6), (200, 42, 18, 6),  # 0
        (226, 16, 6, 18), (226, 28, 18, 6), (238, 16, 6, 32),  # 4
    ]
    for bx, by, bw, bh in bars:
        for yy in range(by, min(h, by + bh)):
            for xx in range(bx, min(w, bx + bw)):
                i = (yy * w + xx) * 4
                rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = 24, 26, 30, 255
    return make_packed_image("sedan_plate_albedo", w, h, rgba)


def build_screen_texture():
    """Glowing digital dashboard / infotainment display texture."""
    w, h = 128, 64
    rgba = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            i = (y * w + x) * 4
            # Deep dark UI slate
            r, g, b = 12, 18, 28
            # Top status bar
            if y < 8:
                r, g, b = 26, 48, 78
            # Two speed/RPM dial arcs on left and right
            dl = math.hypot(x - 32, y - 36)
            dr = math.hypot(x - 96, y - 36)
            if 13 <= dl <= 17:
                r, g, b = 70, 195, 255
            if 13 <= dr <= 17:
                r, g, b = 95, 225, 190
            # Center mini nav map highlight
            if 54 <= x <= 74 and 20 <= y <= 46:
                r, g, b = 32, 86, 118
                if abs(x - 64) <= 2:
                    r, g, b = 110, 210, 255
            rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3] = r, g, b, 255
    return make_packed_image("sedan_screen_ui", w, h, rgba)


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
    paint_img = build_paint_texture()
    plate_img = build_plate_texture()
    screen_img = build_screen_texture()

    return {
        # Neutral white base so ThinInstance colors tint cleanly per car
        "paint": make_mat("sedan_paint", hex_to_linear_rgba("#f5f5f5"), metallic=0.45, roughness=0.22, albedo_img=paint_img),
        "glass": make_mat("sedan_glass", hex_to_linear_rgba("#243644"), metallic=0.14, roughness=0.05, alpha=0.28),
        "sunroof": make_mat("sedan_sunroof", hex_to_linear_rgba("#141c24"), metallic=0.24, roughness=0.04, alpha=0.52),
        "trim": make_mat("sedan_trim", hex_to_linear_rgba("#1d2024"), metallic=0.22, roughness=0.44),
        "gloss_black": make_mat("sedan_gloss_black", hex_to_linear_rgba("#121418"), metallic=0.35, roughness=0.14),
        "chrome": make_mat("sedan_chrome", hex_to_linear_rgba("#cfd5dc"), metallic=0.95, roughness=0.14),
        "alloy": make_mat("sedan_alloy", hex_to_linear_rgba("#bfc5cc"), metallic=0.88, roughness=0.22),
        "tire": make_mat("sedan_tire", hex_to_linear_rgba("#18191c"), metallic=0.04, roughness=0.88),
        "brake_disc": make_mat("sedan_brake_disc", hex_to_linear_rgba("#8e9297"), metallic=0.85, roughness=0.36),
        "brake_caliper": make_mat("sedan_brake_red", hex_to_linear_rgba("#b81b18"), metallic=0.30, roughness=0.32),
        "plate": make_mat("sedan_plate", hex_to_linear_rgba("#e8ebee"), metallic=0.05, roughness=0.30, albedo_img=plate_img),
        "headlights": make_mat("tram_headlights_night", hex_to_linear_rgba("#fff6da"), metallic=0.2, roughness=0.12,
                               emission=hex_to_linear_rgba("#fff0c0"), emission_strength=1.1),
        "taillights": make_mat("tram_taillights_night", hex_to_linear_rgba("#c91a16"), metallic=0.18, roughness=0.18,
                               emission=hex_to_linear_rgba("#f02218"), emission_strength=0.9),
        "mirror_glass": make_mat("sedan_mirror_glass", hex_to_linear_rgba("#b4c0cc"), metallic=0.95, roughness=0.05),
        # Interior materials (rich natural contrast, never washed-out!)
        "int_dash": make_mat("sedan_interior_dark", hex_to_linear_rgba("#23262b"), metallic=0.06, roughness=0.68),
        "int_carpet": make_mat("sedan_interior_carpet", hex_to_linear_rgba("#181a1d"), metallic=0.0, roughness=0.92),
        "int_seat": make_mat("sedan_seat_fabric", hex_to_linear_rgba("#6e5038"), metallic=0.02, roughness=0.78),
        "int_headliner": make_mat("sedan_headliner", hex_to_linear_rgba("#a8a49c"), metallic=0.0, roughness=0.86),
        "int_wood_trim": make_mat("sedan_interior_trim", hex_to_linear_rgba("#6b7078"), metallic=0.68, roughness=0.28),
        "int_screen": make_mat("sedan_interior_screen", hex_to_linear_rgba("#1d3b52"), metallic=0.05, roughness=0.15,
                               emission_img=screen_img, emission_strength=0.95, albedo_img=screen_img),
        "driver_jacket": make_mat("sedan_driver_jacket", hex_to_linear_rgba("#263f5e"), metallic=0.02, roughness=0.82),
        "driver_skin": make_mat("sedan_driver_skin", hex_to_linear_rgba("#c49674"), metallic=0.0, roughness=0.65),
        "driver_hair": make_mat("sedan_driver_hair", hex_to_linear_rgba("#2b1e16"), metallic=0.0, roughness=0.80),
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


def add_cyl(col, name, radius, depth, loc, mat, rot=(0.0, 0.0, 0.0), verts=16, smooth=True):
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


def add_torus(col, name, major_r, minor_r, loc, mat, rot=(0.0, 0.0, 0.0), major_seg=20, minor_seg=8):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=major_seg,
        minor_segments=minor_seg,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    apply_box_uvs(obj, 0.8)
    obj.data.materials.append(mat)
    link_to_col(col, obj)
    return obj


def add_sphere(col, name, radius, loc, mat, scale=(1.0, 1.0, 1.0), segs=14, rings=10):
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


def add_quad_sheet(col, name, verts_list, mat, smooth=False):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts_list]
    bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    apply_planar_uvs(obj, "Y")
    obj.data.materials.append(mat)
    return obj


def create_lower_body_with_open_cabin(col, mat):
    """
    Sculpted European sedan lower body (hood, trunk, doors, bumpers, fenders)
    WITHOUT a solid closed greenhouse — the cabin sits open above z=0.88 so the
    entire detailed interior is visible through real transparent glass!
    """
    mesh = bpy.data.meshes.new("sedan_lower_body")
    obj = bpy.data.objects.new("sedan_lower_body", mesh)
    col.objects.link(obj)
    bm = bmesh.new()

    # Lofted lower hull from rear bumper (-2.30) to front bumper (+2.28)
    profiles = [
        (-2.30, 0.78, 0.76, 0.28, 0.72),  # Rear bumper face
        (-2.12, 0.89, 0.84, 0.23, 0.90),  # Trunk tail
        (-1.62, 0.92, 0.87, 0.22, 0.92),  # Rear deck / C-pillar base
        (-1.30, 0.93, 0.88, 0.22, 0.91),  # Rear quarter panel
        (0.00, 0.93, 0.88, 0.21, 0.90),   # Mid doors beltline
        (0.95, 0.93, 0.87, 0.22, 0.90),   # Base of A-pillar / cowl
        (1.62, 0.90, 0.83, 0.23, 0.84),   # Mid sloped hood
        (2.08, 0.85, 0.78, 0.25, 0.74),   # Hood nose
        (2.28, 0.76, 0.70, 0.28, 0.64),   # Front bumper face
    ]

    rings = []
    for y, wb, wt, zb, zt in profiles:
        zm = zb + (zt - zb) * 0.48
        wm = max(wb, wt) + 0.035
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
            # Leave the top surface between y=-1.30 (ring 3) and y=+0.95 (ring 5) OPEN for the cabin interior!
            if j == 3 and i in (3, 4):
                continue
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    apply_box_uvs(obj, scale=0.25)
    obj.data.materials.append(mat)
    return obj


def add_pillar(col, name, p0, p1, thickness_x, thickness_y, mat):
    v0 = Vector(p0)
    v1 = Vector(p1)
    mid = (v0 + v1) * 0.5
    diff = v1 - v0
    length = diff.length
    obj = add_box(col, name, (thickness_x, thickness_y, length), mid, mat, bevel_width=0.012, smooth=True)
    # Orient local +Z along diff
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = quat
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return obj


def add_detailed_wheel(col, prefix, x, y, z, side_sign, mats):
    # Tire (rounded rubber profile)
    add_cyl(col, f"{prefix}_tire", 0.33, 0.23, (x, y, z), mats["tire"], (0, math.pi / 2, 0), 22, smooth=True)
    # Inner dark wheel hub backing
    add_cyl(col, f"{prefix}_well", 0.24, 0.20, (x - side_sign * 0.01, y, z), mats["trim"], (0, math.pi / 2, 0), 18)
    # Steel brake disc visible behind the spokes
    add_cyl(col, f"{prefix}_disc", 0.175, 0.04, (x + side_sign * 0.04, y, z), mats["brake_disc"], (0, math.pi / 2, 0), 18)
    # Red painted brake caliper on upper-front side of disc
    cal_y = y + (0.11 if y > 0 else -0.11)
    add_box(col, f"{prefix}_caliper", (0.065, 0.09, 0.12), (x + side_sign * 0.05, cal_y, z + 0.03), mats["brake_caliper"], bevel_width=0.01)
    # Outer machined alloy rim barrel ring
    add_torus(col, f"{prefix}_rim_lip", 0.205, 0.022, (x + side_sign * 0.095, y, z), mats["alloy"], (0, math.pi / 2, 0), 20, 8)
    # Center hub cap
    add_cyl(col, f"{prefix}_hub", 0.058, 0.05, (x + side_sign * 0.095, y, z), mats["chrome"], (0, math.pi / 2, 0), 14)
    # 5-twin-spoke machined alloy spokes (10 slim 3D spokes per wheel!)
    for i in range(5):
        base_ang = i * (2 * math.pi / 5)
        for off in (-0.11, 0.11):
            ang = base_ang + off
            sy = y + math.cos(ang) * 0.118
            sz = z + math.sin(ang) * 0.118
            add_box(
                col,
                f"{prefix}_spoke_{i}_{off:+.2f}",
                (0.024, 0.16, 0.024),
                (x + side_sign * 0.095, sy, sz),
                mats["alloy"],
                rot=(ang, 0, 0),
                bevel_width=0.004,
            )


def add_front_seat(col, prefix, cx, cy, mats):
    # Seat cushion with slight upward front tilt
    add_box(col, f"{prefix}_cush", (0.48, 0.48, 0.10), (cx, cy, 0.50), mats["int_seat"], bevel_width=0.025, smooth=True)
    # Side thigh bolsters
    for s in (-1, 1):
        add_box(col, f"{prefix}_bolster_c_{s}", (0.08, 0.44, 0.13), (cx + s * 0.22, cy, 0.53), mats["int_seat"], bevel_width=0.02)
    # Reclined backrest
    add_box(col, f"{prefix}_back", (0.46, 0.11, 0.52), (cx, cy - 0.22, 0.78), mats["int_seat"],
            rot=(math.radians(-16), 0, 0), bevel_width=0.03, smooth=True)
    # Headrest stalks + sculpted headrest
    for s in (-0.08, 0.08):
        add_cyl(col, f"{prefix}_hr_post_{s}", 0.012, 0.10, (cx + s, cy - 0.28, 1.04), mats["chrome"], verts=8)
    add_box(col, f"{prefix}_headrest", (0.24, 0.09, 0.16), (cx, cy - 0.30, 1.13), mats["int_seat"],
            rot=(math.radians(-12), 0, 0), bevel_width=0.025, smooth=True)


def build_detailed_sedan(mats):
    col = bpy.data.collections.new("DetailedSedan")
    bpy.context.scene.collection.children.link(col)

    # ---- 1. EXTERIOR SCULPTED BODY (open greenhouse so interior is visible!) ----
    create_lower_body_with_open_cabin(col, mats["paint"])

    # Sculpted lower side rocker skirts + trunk lip spoiler
    for sx in (-1.0, 1.0):
        add_box(col, f"skirt_{sx}", (0.08, 2.24, 0.09), (sx * 0.90, -0.02, 0.24), mats["gloss_black"], bevel_width=0.015)
        # Body crease / chrome window beltline trim
        add_box(col, f"belt_trim_{sx}", (0.035, 2.24, 0.028), (sx * 0.87, -0.18, 0.91), mats["chrome"])
        # Flush door handles (front & rear doors)
        for dy in (0.14, -0.78):
            add_box(col, f"handle_{sx}_{dy}", (0.04, 0.18, 0.042), (sx * 0.925, dy, 0.82), mats["paint"], bevel_width=0.01)
            add_box(col, f"handle_rec_{sx}_{dy}", (0.025, 0.16, 0.034), (sx * 0.912, dy, 0.82), mats["trim"])
    add_box(col, "trunk_spoiler", (1.36, 0.11, 0.045), (0.0, -2.06, 0.935), mats["gloss_black"], bevel_width=0.012)

    # Roof panel (thin, open underneath with interior headliner) + shark-fin antenna + panoramic sunroof
    add_box(col, "roof_outer", (1.32, 1.38, 0.055), (0.0, -0.26, 1.445), mats["paint"], bevel_width=0.02, smooth=True)
    add_box(col, "roof_headliner", (1.24, 1.30, 0.025), (0.0, -0.26, 1.41), mats["int_headliner"])
    add_box(col, "sunroof_glass", (0.94, 0.62, 0.06), (0.0, -0.08, 1.452), mats["sunroof"], bevel_width=0.01)
    add_box(col, "sharkfin", (0.055, 0.22, 0.095), (0.0, -0.78, 1.505), mats["gloss_black"], bevel_width=0.012)

    # Real slim greenhouse pillars (A, B, C) framing the open windows
    for sx in (-1.0, 1.0):
        # A-pillar (front windshield frame)
        add_pillar(col, f"a_pillar_{sx}", (sx * 0.82, 0.92, 0.90), (sx * 0.64, 0.39, 1.43), 0.075, 0.095, mats["paint"])
        # B-pillar (gloss black center divider)
        add_pillar(col, f"b_pillar_{sx}", (sx * 0.83, -0.26, 0.90), (sx * 0.66, -0.26, 1.43), 0.055, 0.11, mats["gloss_black"])
        # C-pillar (body-colored sloping rear pillar)
        add_pillar(col, f"c_pillar_{sx}", (sx * 0.81, -1.48, 0.92), (sx * 0.64, -0.92, 1.43), 0.085, 0.18, mats["paint"])
        # Wing side mirror on angled stalk + reflective glass + thin turn signal
        add_box(col, f"mir_stalk_{sx}", (0.11, 0.06, 0.055), (sx * 0.88, 0.56, 0.93), mats["gloss_black"])
        add_box(col, f"mir_cap_{sx}", (0.20, 0.13, 0.105), (sx * 0.99, 0.54, 0.975), mats["paint"], bevel_width=0.022, smooth=True)
        add_box(col, f"mir_glass_{sx}", (0.16, 0.015, 0.08), (sx * 0.99, 0.472, 0.975), mats["mirror_glass"])
        add_box(col, f"mir_led_{sx}", (0.15, 0.02, 0.018), (sx * 1.00, 0.60, 0.975), mats["headlights"])
        # Wheel well dark inner liners
        for wy in (-1.38, 1.38):
            add_box(col, f"arch_liner_{sx}_{wy}", (0.28, 0.72, 0.38), (sx * 0.78, wy, 0.43), mats["trim"])

    # ---- 2. FRONT & REAR FASCIA DETAILS ----
    # Front radiator grille + chrome horizontal slats + emblem + lower air intake
    add_box(col, "front_grille_bg", (0.98, 0.10, 0.24), (0.0, 2.24, 0.52), mats["gloss_black"], bevel_width=0.02)
    for gz in (0.46, 0.52, 0.58):
        add_box(col, f"grille_slat_{gz:.2f}", (0.88, 0.03, 0.018), (0.0, 2.295, gz), mats["chrome"])
    add_cyl(col, "front_emblem", 0.052, 0.025, (0.0, 2.30, 0.54), mats["chrome"], (math.pi / 2, 0, 0), 16)
    add_box(col, "front_splitter", (1.50, 0.12, 0.065), (0.0, 2.23, 0.27), mats["gloss_black"], bevel_width=0.015)

    # Rear diffuser + twin chrome exhaust tips + emblem
    add_box(col, "rear_diffuser", (1.44, 0.12, 0.16), (0.0, -2.26, 0.32), mats["trim"], bevel_width=0.018)
    for ex in (-0.48, 0.48):
        add_cyl(col, f"exhaust_{ex}", 0.048, 0.14, (ex, -2.31, 0.29), mats["chrome"], (math.pi / 2, 0, 0), 14)
        add_cyl(col, f"exhaust_in_{ex}", 0.036, 0.15, (ex, -2.315, 0.29), mats["gloss_black"], (math.pi / 2, 0, 0), 12)
    add_cyl(col, "rear_emblem", 0.044, 0.02, (0.0, -2.24, 0.78), mats["chrome"], (math.pi / 2, 0, 0), 16)

    # German license plates (front & rear)
    add_box(col, "plate_front", (0.52, 0.03, 0.115), (0.0, 2.295, 0.38), mats["plate"], planar_axis="Y")
    add_box(col, "plate_rear", (0.52, 0.03, 0.115), (0.0, -2.29, 0.54), mats["plate"], planar_axis="Y")

    # Twin windshield wipers
    for wx in (-0.28, 0.28):
        add_box(col, f"wiper_{wx}", (0.48, 0.025, 0.022), (wx, 0.94, 0.915), mats["gloss_black"], rot=(0, 0, 0.06))

    # Sculpted LED headlights & rear taillight bar
    for sx in (-1.0, 1.0):
        add_box(col, f"hl_housing_{sx}", (0.38, 0.14, 0.135), (sx * 0.62, 2.18, 0.61), mats["gloss_black"], bevel_width=0.02)
        add_box(col, f"hl_drl_{sx}", (0.34, 0.08, 0.105), (sx * 0.62, 2.23, 0.61), mats["headlights"], bevel_width=0.015)
        add_box(col, f"fog_trim_{sx}", (0.20, 0.08, 0.10), (sx * 0.62, 2.22, 0.36), mats["gloss_black"], bevel_width=0.01)
        add_box(col, f"tl_housing_{sx}", (0.44, 0.12, 0.12), (sx * 0.58, -2.22, 0.75), mats["gloss_black"], bevel_width=0.015)
        add_box(col, f"tl_led_{sx}", (0.40, 0.08, 0.095), (sx * 0.58, -2.26, 0.75), mats["taillights"], bevel_width=0.012)
    # Full-width subtle rear LED light bar connecting taillights
    add_box(col, "tl_center_bar", (0.76, 0.04, 0.028), (0.0, -2.26, 0.75), mats["taillights"])

    # ---- 3. DETAILED WHEELS (5-twin-spoke alloys, brake discs & red calipers!) ----
    for sx in (-1.0, 1.0):
        for wy in (-1.38, 1.38):
            add_detailed_wheel(col, f"wheel_{sx}_{wy}", sx * 0.835, wy, 0.33, sx, mats)

    # ---- 4. FULL VISIBLE INTERIOR (seats, dash, screens, steering wheel, console, driver) ----
    # Floor carpet tub & center transmission tunnel
    add_box(col, "int_floor", (1.46, 2.18, 0.08), (0.0, -0.18, 0.34), mats["int_carpet"])
    add_box(col, "int_tunnel", (0.24, 1.92, 0.22), (0.0, -0.12, 0.48), mats["int_dash"], bevel_width=0.03)
    # Lower side door cards (interior door panels)
    for sx in (-1.0, 1.0):
        add_box(col, f"door_card_{sx}", (0.08, 2.04, 0.48), (sx * 0.75, -0.18, 0.66), mats["int_dash"], bevel_width=0.015)
        add_box(col, f"door_armrest_{sx}", (0.11, 0.68, 0.06), (sx * 0.72, 0.02, 0.72), mats["int_seat"], bevel_width=0.015)

    # Sculpted full-width Dashboard + brushed metallic trim strip + instrument cluster & infotainment screen
    add_box(col, "dash_main", (1.50, 0.44, 0.28), (0.0, 0.74, 0.82), mats["int_dash"], bevel_width=0.04, smooth=True)
    add_box(col, "dash_lower", (1.46, 0.30, 0.24), (0.0, 0.82, 0.62), mats["int_dash"], bevel_width=0.02)
    add_box(col, "dash_trim_strip", (1.42, 0.035, 0.042), (0.0, 0.515, 0.84), mats["int_wood_trim"])
    # Instrument cluster hood + glowing digital gauge screen (driver's left side: x=-0.38)
    add_box(col, "cluster_hood", (0.36, 0.18, 0.12), (-0.38, 0.60, 0.96), mats["int_dash"], bevel_width=0.025)
    add_box(col, "cluster_screen", (0.30, 0.02, 0.10), (-0.38, 0.535, 0.945), mats["int_screen"], planar_axis="Y")
    # Center floating infotainment touchscreen
    add_box(col, "infotainment_bezel", (0.28, 0.035, 0.17), (0.0, 0.52, 0.97), mats["gloss_black"], rot=(math.radians(-10), 0, 0), bevel_width=0.008)
    add_box(col, "infotainment_screen", (0.25, 0.02, 0.14), (0.0, 0.502, 0.97), mats["int_screen"], rot=(math.radians(-10), 0, 0), planar_axis="Y")

    # Center console armrest, gear selector & cupholders
    add_box(col, "console_armrest", (0.24, 0.44, 0.18), (0.0, -0.24, 0.66), mats["int_seat"], bevel_width=0.03)
    add_box(col, "gear_shifter_base", (0.14, 0.22, 0.05), (0.0, 0.26, 0.60), mats["gloss_black"], bevel_width=0.01)
    add_cyl(col, "gear_stalk", 0.014, 0.12, (0.0, 0.28, 0.66), mats["chrome"], verts=10)
    add_sphere(col, "gear_knob", 0.03, (0.0, 0.28, 0.72), mats["int_dash"], scale=(0.9, 1.1, 0.8), segs=10, rings=8)

    # Steering column + 3-spoke tilted steering wheel (driver's left side: x=-0.38)
    add_cyl(col, "steer_col", 0.042, 0.28, (-0.38, 0.50, 0.82), mats["int_dash"], rot=(math.radians(70), 0, 0), verts=12)
    add_torus(col, "steer_wheel", 0.175, 0.022, (-0.38, 0.37, 0.87), mats["int_dash"], rot=(math.radians(68), 0, 0), major_seg=22, minor_seg=8)
    add_cyl(col, "steer_hub", 0.068, 0.045, (-0.38, 0.37, 0.87), mats["int_dash"], rot=(math.radians(68), 0, 0), verts=14)
    add_box(col, "steer_spoke_h", (0.31, 0.025, 0.032), (-0.38, 0.37, 0.87), mats["int_wood_trim"], rot=(math.radians(68), 0, 0))
    add_box(col, "steer_spoke_v", (0.036, 0.025, 0.16), (-0.38, 0.35, 0.79), mats["int_wood_trim"], rot=(math.radians(68), 0, 0))

    # Interior rearview mirror hanging from windshield header
    add_cyl(col, "int_mir_stalk", 0.012, 0.11, (0.0, 0.36, 1.37), mats["gloss_black"], rot=(math.radians(25), 0, 0), verts=8)
    add_box(col, "int_mir_body", (0.21, 0.045, 0.065), (0.0, 0.33, 1.31), mats["gloss_black"], bevel_width=0.01)

    # 2 Front Bucket Seats (European LHD: driver on left x=-0.38, passenger on right x=+0.38)
    add_front_seat(col, "seat_fl", -0.38, 0.02, mats)
    add_front_seat(col, "seat_fr", 0.38, 0.02, mats)

    # Rear Bench Seat (cushion + backrest + 3 headrests)
    add_box(col, "seat_r_cush", (1.36, 0.48, 0.13), (0.0, -0.84, 0.52), mats["int_seat"], bevel_width=0.03, smooth=True)
    add_box(col, "seat_r_back", (1.34, 0.14, 0.50), (0.0, -1.12, 0.82), mats["int_seat"],
            rot=(math.radians(-18), 0, 0), bevel_width=0.03, smooth=True)
    for hx in (-0.42, 0.0, 0.42):
        add_box(col, f"seat_r_hr_{hx}", (0.22, 0.09, 0.14), (hx, -1.21, 1.12), mats["int_seat"],
                rot=(math.radians(-14), 0, 0), bevel_width=0.022, smooth=True)

    # Subtle seated driver figure (adds life inside every moving car!)
    add_box(col, "drv_torso", (0.34, 0.20, 0.42), (-0.38, -0.06, 0.82), mats["driver_jacket"],
            rot=(math.radians(-14), 0, 0), bevel_width=0.06, smooth=True)
    add_sphere(col, "drv_head", 0.105, (-0.38, -0.10, 1.16), mats["driver_skin"], scale=(0.92, 0.98, 1.08), segs=14, rings=10)
    add_sphere(col, "drv_hair", 0.11, (-0.38, -0.115, 1.20), mats["driver_hair"], scale=(0.95, 1.02, 0.88), segs=14, rings=10)
    # Arms reaching cleanly toward steering wheel
    for s in (-1, 1):
        add_pillar(
            col,
            f"drv_arm_{s}",
            (-0.38 + s * 0.19, -0.04, 0.95),
            (-0.38 + s * 0.15, 0.34, 0.87),
            0.075,
            0.075,
            mats["driver_jacket"],
        )

    # ---- 5. TRANSPARENT TINTED GLAZING (separate thin panes so interior shines right through!) ----
    # Front windshield
    add_quad_sheet(
        col,
        "glass_windshield_front",
        [(-0.79, 0.92, 0.90), (0.79, 0.92, 0.90), (0.62, 0.39, 1.425), (-0.62, 0.39, 1.425)],
        mats["glass"],
    )
    # Rear window
    add_quad_sheet(
        col,
        "glass_windshield_rear",
        [(0.77, -1.46, 0.92), (-0.77, -1.46, 0.92), (-0.62, -0.92, 1.425), (0.62, -0.92, 1.425)],
        mats["glass"],
    )
    # Side windows (left & right front + rear)
    for sx in (-1.0, 1.0):
        # Front door glass
        add_quad_sheet(
            col,
            f"glass_side_f_{sx}",
            [(sx * 0.82, 0.86, 0.905), (sx * 0.82, -0.22, 0.905), (sx * 0.655, -0.22, 1.42), (sx * 0.64, 0.38, 1.42)],
            mats["glass"],
        )
        # Rear door glass
        add_quad_sheet(
            col,
            f"glass_side_r_{sx}",
            [(sx * 0.82, -0.30, 0.905), (sx * 0.80, -1.40, 0.92), (sx * 0.64, -0.92, 1.42), (sx * 0.655, -0.30, 1.42)],
            mats["glass"],
        )

    # ---- 6. JOIN BY MATERIAL & BAKE ORIGIN TO (0, 0, 0) FOR THININSTANCES ----
    join_by_material(col, "sedan")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in list(col.objects):
        obj.select_set(True)
    if col.objects:
        bpy.context.view_layer.objects.active = col.objects[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return col


def join_by_material(col, prefix):
    groups = {}
    for obj in list(col.objects):
        if obj.type != "MESH" or not obj.data.materials:
            continue
        mat = obj.data.materials[0]
        groups.setdefault(mat.name, []).append(obj)

    for mat_name, objs in groups.items():
        if len(objs) == 1:
            objs[0].name = f"{prefix}_{mat_name}"
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        bpy.context.active_object.name = f"{prefix}_{mat_name}"


def main():
    clear_scene()
    mats = create_materials()
    col = build_detailed_sedan(mats)
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in col.objects:
        obj.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    size_kb = os.path.getsize(OUT_GLB) / 1024.0
    print(f"Exported detailed sedan GLB: {OUT_GLB} ({size_kb:.1f} kB)")


if __name__ == "__main__":
    main()
