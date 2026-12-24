"""
Generates the 3 iconic historic Gera trams from the Betriebshof Gera heritage lineup,
with TRUE HOLLOW OPEN INTERIORS (wooden/vintage benches, passengers, driver, brass/steel
stanchions, warm ceiling lighting) seen through transparent tinted glazing!

Exports BOTH:
  - Babylon.js Y-up GLBs:
      gera_tw29.glb, gera_tw12.glb, gera_gotha_tw16.glb, gera_gotha_bw.glb
  - Google Maps 3D Z-up Day & Night GLBs:
      gera_tw29_zup.glb / _zup_night.glb
      gera_tw12_zup.glb / _zup_night.glb
      gera_gotha_tw16_zup.glb / _zup_night.glb
      gera_gotha_bw_zup.glb / _zup_night.glb

Run headless with:
  blender --background --python tools/generateHistoricGeraTramsGlb.py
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


def srgb_to_linear_channel(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    return (
        srgb_to_linear_channel(int(h[0:2], 16) / 255.0),
        srgb_to_linear_channel(int(h[2:4], 16) / 255.0),
        srgb_to_linear_channel(int(h[4:6], 16) / 255.0),
        alpha,
    )


def make_mat(name, hex_color, metallic=0.0, roughness=0.5, emission_hex=None, emission_strength=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(hex_color, alpha)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha

    if alpha < 0.99:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"

    if emission_hex is not None:
        bsdf.inputs["Emission Color"].default_value = hex_to_linear_rgba(emission_hex, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_materials():
    return {
        # Tw 29 (1906) deep forest/olive green + gold pinstripe + cream window sash
        "tw29_green": make_mat("hist_tw29_green", "#264a2b", 0.12, 0.34),
        "tw29_gold": make_mat("hist_tw29_gold", "#d4ae48", 0.72, 0.28),
        "tw29_cream": make_mat("hist_tw29_cream", "#e4dac0", 0.06, 0.38),
        "tw29_roof": make_mat("hist_tw29_roof", "#3a403d", 0.14, 0.56),
        # Tw 12 (1928) heritage green + crimson belt + warm ivory + blue-grey truck
        "tw12_green": make_mat("hist_tw12_green", "#336337", 0.12, 0.34),
        "tw12_cream": make_mat("hist_tw12_cream", "#e6ddc4", 0.06, 0.36),
        "tw12_red": make_mat("hist_tw12_red", "#9e1c1a", 0.14, 0.32),
        "tw12_truck": make_mat("hist_tw12_truck", "#7496a3", 0.22, 0.44),
        # Gotha Tw 16 / Bw (1957) DDR ivory + crimson stripe + grey roof
        "gotha_ivory": make_mat("hist_gotha_ivory", "#e3d8b4", 0.08, 0.34),
        "gotha_red": make_mat("hist_gotha_red", "#a8201c", 0.14, 0.32),
        "gotha_roof": make_mat("hist_gotha_roof", "#6c7178", 0.16, 0.52),
        # Shared hardware, doors & lights
        "skirt": make_mat("tram_skirt_dark", "#1f2328", 0.24, 0.44),
        "steel": make_mat("tram_bogie_steel", "#5c626a", 0.85, 0.32),
        "brass": make_mat("hist_brass", "#c9a038", 0.88, 0.24),
        "door_frame": make_mat("tram_door_frame", "#26221e", 0.22, 0.40),
        "door_step": make_mat("tram_door_step", "#d8a428", 0.10, 0.48),
        "windows": make_mat("tram_windows_night", "#18242e", 0.10, 0.06, alpha=0.20),
        "headlights": make_mat("tram_headlights_night", "#fff6da", 0.18, 0.12, "#fff0c0", 1.0),
        "taillights": make_mat("tram_taillights_night", "#c91a16", 0.18, 0.16, "#f02218", 0.85),
        "dest": make_mat("tram_dest_display_night", "#1e1a12", 0.06, 0.24, "#ffca52", 0.75),
        # Vintage hollow interiors
        "wood_floor": make_mat("tram_interior_floor", "#4a3826", 0.04, 0.76),
        "wood_bench": make_mat("hist_wood_bench", "#8a5628", 0.06, 0.52),
        "seat_gotha": make_mat("hist_gotha_seat", "#7e2a20", 0.04, 0.68),
        "int_wall": make_mat("tram_interior_wall", "#a8987c", 0.02, 0.70),
        "int_ceiling": make_mat("tram_interior_ceiling", "#c4ba9f", 0.02, 0.72),
        "int_light": make_mat("tram_interior_light_night", "#fff1c8", 0.0, 0.20, "#ffdf8c", 1.35),
        "pax_coat_a": make_mat("tram_pax_coat_a", "#2b3e54", 0.0, 0.84),
        "pax_coat_b": make_mat("tram_pax_coat_b", "#6e2e26", 0.0, 0.84),
        "pax_skin": make_mat("tram_pax_skin", "#c89a78", 0.0, 0.65),
        "pax_hair": make_mat("tram_pax_hair", "#2b1e16", 0.0, 0.80),
        "driver_uniform": make_mat("tram_driver_uniform", "#1b283b", 0.02, 0.78),
    }


def link_to_col(col, obj):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def add_box(col, name, size, loc, mat, rot=(0.0, 0.0, 0.0), bevel_width=0.0):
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
    obj.data.materials.append(mat)
    link_to_col(col, obj)
    return obj


def add_cyl(col, name, radius, depth, loc, mat, rot=(0.0, 0.0, 0.0), verts=14):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for poly in obj.data.polygons:
        poly.use_smooth = True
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
    obj.data.materials.append(mat)
    link_to_col(col, obj)
    return obj


def add_two_axle_truck(col, prefix, wheelbase_half, truck_mat, mats):
    """Authentic 2-axle historic tram undercarriage with leaf springs & flanged steel wheels."""
    add_box(col, f"{prefix}_frame", (1.36, wheelbase_half * 2 + 1.1, 0.28), (0.0, 0.0, 0.38), truck_mat, bevel_width=0.02)
    for sx in (-0.68, 0.68):
        add_box(col, f"{prefix}_spr_{sx}", (0.14, wheelbase_half * 2 + 0.6, 0.18), (sx, 0.0, 0.42), truck_mat)
    for dy in (-wheelbase_half, wheelbase_half):
        add_cyl(col, f"{prefix}_ax_{dy}", 0.06, 1.24, (0.0, dy, 0.30), mats["steel"], (0, math.pi / 2, 0), 12)
        for sx in (-0.50, 0.50):
            add_cyl(col, f"{prefix}_wh_{sx}_{dy}", 0.30, 0.11, (sx, dy, 0.30), mats["steel"], (0, math.pi / 2, 0), 16)


def add_diamond_pantograph(col, prefix, y_center, roof_z, mats):
    """Classic German scissors/diamond pantograph (Scherenstromabnehmer) for Tw 12 & Gotha Tw 16."""
    add_box(col, f"{prefix}_base", (0.94, 1.12, 0.10), (0.0, y_center, roof_z + 0.05), mats["skirt"])
    for sx in (-0.38, 0.38):
        for sy in (-0.42, 0.42):
            add_cyl(col, f"{prefix}_ins_{sx}_{sy}", 0.05, 0.12, (sx, y_center + sy, roof_z + 0.11), mats["tw12_red"], verts=8)
        # Lower V-arms
        add_box(col, f"{prefix}_lo_f_{sx}", (0.045, 0.98, 0.045), (sx * 0.9, y_center + 0.36, roof_z + 0.42), mats["steel"], (math.radians(38), 0, 0))
        add_box(col, f"{prefix}_lo_r_{sx}", (0.045, 0.98, 0.045), (sx * 0.9, y_center - 0.36, roof_z + 0.42), mats["steel"], (math.radians(-38), 0, 0))
        # Upper V-arms converging to collector head
        add_box(col, f"{prefix}_hi_f_{sx}", (0.04, 1.02, 0.04), (sx * 0.85, y_center + 0.36, roof_z + 1.04), mats["steel"], (math.radians(-38), 0, 0))
        add_box(col, f"{prefix}_hi_r_{sx}", (0.04, 1.02, 0.04), (sx * 0.85, y_center - 0.36, roof_z + 1.04), mats["steel"], (math.radians(38), 0, 0))
    add_box(col, f"{prefix}_head_a", (1.36, 0.06, 0.045), (0.0, y_center + 0.08, roof_z + 1.38), mats["steel"])
    add_box(col, f"{prefix}_head_b", (1.36, 0.06, 0.045), (0.0, y_center - 0.08, roof_z + 1.38), mats["steel"])


def add_lyre_pantograph(col, prefix, y_center, roof_z, mats):
    """Authentic 1906 lyre-bow pantograph (Lyrabügel) for Historic Tw 29!"""
    add_box(col, f"{prefix}_base", (0.76, 0.86, 0.12), (0.0, y_center, roof_z + 0.06), mats["skirt"])
    for sx in (-0.34, 0.34):
        add_cyl(col, f"{prefix}_arm_{sx}", 0.028, 1.48, (sx, y_center - 0.25, roof_z + 0.68), mats["steel"], (math.radians(-22), 0, 0), 8)
    # Curved bow collector bar at top
    add_cyl(col, f"{prefix}_bow", 0.03, 1.24, (0.0, y_center - 0.52, roof_z + 1.34), mats["steel"], (0, math.pi / 2, 0), 10)


def add_person(col, prefix, x, y, floor_z, coat_mat, mats, seated=True):
    if seated:
        add_box(col, f"{prefix}_t", (0.32, 0.20, 0.42), (x, y, floor_z + 0.72), coat_mat, bevel_width=0.04)
        add_sphere(col, f"{prefix}_h", 0.10, (x, y, floor_z + 1.06), mats["pax_skin"], (0.92, 0.96, 1.06))
        add_sphere(col, f"{prefix}_hr", 0.105, (x, y - 0.015, floor_z + 1.10), mats["pax_hair"], (0.95, 1.0, 0.85))
    else:
        add_box(col, f"{prefix}_lg", (0.26, 0.18, 0.72), (x, y, floor_z + 0.36), mats["skirt"], bevel_width=0.03)
        add_box(col, f"{prefix}_t", (0.34, 0.22, 0.54), (x, y, floor_z + 1.00), coat_mat, bevel_width=0.04)
        add_sphere(col, f"{prefix}_h", 0.10, (x, y, floor_z + 1.40), mats["pax_skin"], (0.92, 0.96, 1.06))
        add_sphere(col, f"{prefix}_hr", 0.105, (x, y - 0.015, floor_z + 1.44), mats["pax_hair"], (0.95, 1.0, 0.85))


def add_historic_shell(col, prefix, half_w, half_l, floor_z, sill_z, header_z, ceil_z,
                       lower_mat, upper_mat, stripe_mat, stripe_z, num_windows, mats, door_y_list):
    """Builds a hollow vintage tram carbody with slim pillars, open doorways & transparent glass."""
    wall_t = 0.08
    lower_h = sill_z - floor_z
    win_h = header_z - sill_z
    full_len = half_l * 2.0

    # Wooden/speckled interior floor + cream headliner + warm interior ceiling lamp globes
    add_box(col, f"{prefix}_floor", ((half_w - 0.08) * 2, full_len - 0.16, 0.08), (0.0, 0.0, floor_z), mats["wood_floor"])
    add_box(col, f"{prefix}_ceil", ((half_w - 0.08) * 2, full_len - 0.16, 0.06), (0.0, 0.0, ceil_z), mats["int_ceiling"])
    for ly in (-half_l * 0.52, 0.0, half_l * 0.52):
        add_cyl(col, f"{prefix}_lamp_{ly:.1f}", 0.16, 0.06, (0.0, ly, ceil_z - 0.05), mats["int_light"], verts=12)

    # Side walls (split into main salon with windows + end vestibules)
    salon_half = half_l - 1.15
    for sx in (-1.0, 1.0):
        wx = sx * (half_w - wall_t * 0.5)
        # Main lower side wall
        add_box(col, f"{prefix}_lw_{sx}", (wall_t, salon_half * 2, lower_h), (wx, 0.0, floor_z + lower_h * 0.5), lower_mat)
        # Accent pinstripe/beltline
        if stripe_mat is not None:
            add_box(col, f"{prefix}_st_{sx}", (wall_t + 0.018, full_len - 0.1, 0.08), (wx, 0.0, stripe_z), stripe_mat)
        # Continuous upper header rail
        add_box(col, f"{prefix}_hdr_{sx}", (wall_t, full_len, 0.22), (wx, 0.0, header_z + 0.11), upper_mat)
        # Transparent side window glass sheet across salon
        add_box(col, f"{prefix}_gl_{sx}", (0.022, salon_half * 2 - 0.10, win_h - 0.06), (wx, 0.0, sill_z + win_h * 0.5), mats["windows"])
        # Slim vintage vertical window mullions
        for i in range(num_windows + 1):
            py = -salon_half + (i / num_windows) * (salon_half * 2)
            add_box(col, f"{prefix}_pil_{sx}_{i}", (wall_t + 0.012, 0.10, win_h), (wx, py, sill_z + win_h * 0.5), upper_mat)

        # End platform doorway frames & yellow/brass entry steps
        for dy in door_y_list:
            add_box(col, f"{prefix}_step_{sx}_{dy:.1f}", (0.22, 0.96, 0.07), (sx * (half_w - 0.06), dy, floor_z - 0.04), mats["door_step"])
            add_cyl(col, f"{prefix}_gpole_{sx}_{dy:.1f}", 0.022, win_h + lower_h, (sx * (half_w - 0.16), dy, floor_z + (win_h + lower_h) * 0.5), mats["brass"], verts=8)

    # Front & rear end aprons + 3-pane vintage windshields + single centered headlight & taillights
    for end_sign in (-1.0, 1.0):
        ey = end_sign * (half_l - 0.06)
        add_box(col, f"{prefix}_end_lo_{end_sign}", (half_w * 1.94, 0.14, lower_h), (0.0, ey, floor_z + lower_h * 0.5), lower_mat, bevel_width=0.03)
        if stripe_mat is not None:
            add_box(col, f"{prefix}_end_st_{end_sign}", (half_w * 1.97, 0.16, 0.08), (0.0, ey, stripe_z), stripe_mat)
        add_box(col, f"{prefix}_end_hdr_{end_sign}", (half_w * 1.94, 0.14, 0.24), (0.0, ey, header_z + 0.12), upper_mat, bevel_width=0.02)
        add_box(col, f"{prefix}_end_ws_{end_sign}", (half_w * 1.72, 0.025, win_h - 0.06), (0.0, ey, sill_z + win_h * 0.5), mats["windows"])
        # Vintage 3-pane windshield mullions
        for px in (-half_w * 0.88, -half_w * 0.34, half_w * 0.34, half_w * 0.88):
            add_box(col, f"{prefix}_wsp_{end_sign}_{px:.2f}", (0.09, 0.12, win_h), (px, ey, sill_z + win_h * 0.5), upper_mat)
        # Vintage bumper + drawbar pocket
        add_box(col, f"{prefix}_bump_{end_sign}", (half_w * 1.96, 0.22, 0.20), (0.0, end_sign * (half_l + 0.06), floor_z - 0.08), mats["skirt"], bevel_width=0.03)
        # Single centered vintage round headlight in brass bezel + red taillights on corners
        add_cyl(col, f"{prefix}_hl_ring_{end_sign}", 0.16, 0.10, (0.0, end_sign * (half_l + 0.05), floor_z + 0.54), mats["brass"], (math.pi / 2, 0, 0), 14)
        add_cyl(col, f"{prefix}_hl_{end_sign}", 0.12, 0.12, (0.0, end_sign * (half_l + 0.07), floor_z + 0.54), mats["headlights"], (math.pi / 2, 0, 0), 14)
        for tx in (-0.64, 0.64):
            add_cyl(col, f"{prefix}_tl_{end_sign}_{tx}", 0.065, 0.08, (tx, end_sign * (half_l + 0.04), floor_z + 0.56), mats["taillights"], (math.pi / 2, 0, 0), 10)
        # Front illuminated route destination box
        add_box(col, f"{prefix}_dest_{end_sign}", (1.06, 0.10, 0.24), (0.0, end_sign * (half_l + 0.02), header_z + 0.14), mats["dest"])


def add_vintage_doors(col, prefix, half_w, door_y_list, floor_z, height, lower_mat, mats):
    """Animated bi-parting doors matching tramVisualController door_leaf_right/left_f/r naming."""
    leaf_w = 0.48
    for idx, dy_center in enumerate(door_y_list):
        for side_name, side_sign in (("right", 1.0), ("left", -1.0)):
            x_outer = side_sign * (half_w + 0.025)
            for half_tag, dy in (("f", 0.245), ("r", -0.245)):
                leaf_name = f"{prefix}_d{idx}_door_leaf_{side_name}_{half_tag}"
                yc = dy_center + dy
                parts = [
                    add_box(col, f"{leaf_name}_lo", (0.045, leaf_w, 0.82), (x_outer, yc, floor_z + 0.41), lower_mat),
                    add_box(col, f"{leaf_name}_top", (0.045, leaf_w, 0.16), (x_outer, yc, floor_z + height - 0.08), mats["door_frame"]),
                    add_box(col, f"{leaf_name}_st_a", (0.045, 0.06, height - 0.98), (x_outer, yc - leaf_w * 0.43, floor_z + 0.82 + (height - 0.98) * 0.5), mats["door_frame"]),
                    add_box(col, f"{leaf_name}_st_b", (0.045, 0.06, height - 0.98), (x_outer, yc + leaf_w * 0.43, floor_z + 0.82 + (height - 0.98) * 0.5), mats["door_frame"]),
                    add_box(col, f"{leaf_name}_gl", (0.02, leaf_w - 0.12, height - 1.00), (x_outer, yc, floor_z + 0.82 + (height - 0.98) * 0.5), mats["windows"]),
                ]
                bpy.ops.object.select_all(action="DESELECT")
                for p in parts:
                    p.select_set(True)
                bpy.context.view_layer.objects.active = parts[0]
                bpy.ops.object.join()
                bpy.context.active_object.name = leaf_name


def join_by_material(col, prefix):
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


# =============================================================================
# 1. HISTORISCHER TRIEBWAGEN 29 (1906, Waggonfabrik Gotha — 8.6 m, forest green!)
# =============================================================================
def build_tw29(mats):
    col = bpy.data.collections.new("GeraTw29")
    bpy.context.scene.collection.children.link(col)
    half_w, half_l, floor_z, sill_z, header_z, ceil_z = 1.06, 4.28, 0.68, 1.62, 2.74, 2.94
    door_ys = (-3.62, 3.62)

    add_two_axle_truck(col, "tw29_tr", 1.35, mats["skirt"], mats)
    add_historic_shell(
        col, "tw29", half_w, half_l, floor_z, sill_z, header_z, ceil_z,
        mats["tw29_green"], mats["tw29_cream"], mats["tw29_gold"], 1.56, 4, mats, door_ys,
    )
    # Longitudinal varnished wooden slatted benches along both sides + brass overhead handrails
    for sx in (-1.0, 1.0):
        add_box(col, f"tw29_bench_{sx}", (0.42, 5.4, 0.08), (sx * (half_w - 0.30), 0.0, floor_z + 0.44), mats["wood_bench"], bevel_width=0.015)
        add_box(col, f"tw29_bback_{sx}", (0.07, 5.4, 0.46), (sx * (half_w - 0.12), 0.0, floor_z + 0.72), mats["wood_bench"])
        add_cyl(col, f"tw29_rail_{sx}", 0.02, 5.4, (sx * 0.42, 0.0, ceil_z - 0.28), mats["brass"], (math.pi / 2, 0, 0), 8)
    # Vintage standing brass driver controller stand + standing driver at +Y front platform
    add_cyl(col, "tw29_ctrl", 0.14, 0.92, (0.0, 3.72, floor_z + 0.46), mats["brass"], verts=12)
    add_person(col, "tw29_drv", 0.0, 3.30, floor_z, mats["driver_uniform"], mats, seated=False)
    add_person(col, "tw29_px1", -0.72, 1.1, floor_z, mats["pax_coat_a"], mats, seated=True)
    add_person(col, "tw29_px2", 0.72, -1.2, floor_z, mats["pax_coat_b"], mats, seated=True)

    # Iconic 1906 Clerestory Lantern Roof (Oberlichtdach) + Lyre Bow Pantograph (Lyrabügel)
    add_box(col, "tw29_roof_main", (2.22, 8.68, 0.16), (0.0, 0.0, 3.04), mats["tw29_roof"], bevel_width=0.04)
    add_box(col, "tw29_clerestory", (1.26, 6.20, 0.26), (0.0, 0.0, 3.24), mats["tw29_cream"], bevel_width=0.03)
    add_box(col, "tw29_clere_cap", (1.38, 6.38, 0.09), (0.0, 0.0, 3.39), mats["tw29_roof"], bevel_width=0.025)
    add_lyre_pantograph(col, "tw29_lyre", 0.0, 3.44, mats)
    add_vintage_doors(col, "tw29", half_w, door_ys, floor_z, 2.02, mats["tw29_green"], mats)
    join_by_material(col, "tw29")
    return col


# =============================================================================
# 2. HISTORISCHER TRIEBWAGEN 12 (1928, Waggonfabrik Gotha — 10.0 m, green/cream!)
# =============================================================================
def build_tw12(mats):
    col = bpy.data.collections.new("GeraTw12")
    bpy.context.scene.collection.children.link(col)
    half_w, half_l, floor_z, sill_z, header_z, ceil_z = 1.08, 4.95, 0.66, 1.58, 2.74, 2.94
    door_ys = (-4.18, 4.18)

    add_two_axle_truck(col, "tw12_tr", 1.55, mats["tw12_truck"], mats)
    add_historic_shell(
        col, "tw12", half_w, half_l, floor_z, sill_z, header_z, ceil_z,
        mats["tw12_green"], mats["tw12_cream"], mats["tw12_red"], 1.58, 5, mats, door_ys,
    )
    # Transverse varnished wooden seats + passengers + driver
    for idx, sy in enumerate((-2.4, -1.2, 0.0, 1.2, 2.4)):
        for sx in (-1.0, 1.0):
            add_box(col, f"tw12_sc_{idx}_{sx}", (0.64, 0.40, 0.08), (sx * 0.62, sy, floor_z + 0.44), mats["wood_bench"])
            add_box(col, f"tw12_sb_{idx}_{sx}", (0.64, 0.08, 0.44), (sx * 0.62, sy - 0.18, floor_z + 0.68), mats["wood_bench"])
        if idx in (1, 3):
            add_person(col, f"tw12_px_{idx}", (-0.62 if idx == 1 else 0.62), sy, floor_z,
                       mats["pax_coat_a"] if idx == 1 else mats["pax_coat_b"], mats, seated=True)
    add_cyl(col, "tw12_ctrl", 0.14, 0.90, (0.0, 4.35, floor_z + 0.45), mats["skirt"], verts=12)
    add_person(col, "tw12_drv", 0.0, 3.92, floor_z, mats["driver_uniform"], mats, seated=False)

    # Rounded cream-grey roof + iconic round roof line disc "(1)" + Diamond Pantograph
    add_box(col, "tw12_roof", (2.18, 9.96, 0.24), (0.0, 0.0, 3.08), mats["tw12_cream"], bevel_width=0.08)
    add_cyl(col, "tw12_sign_f", 0.24, 0.06, (0.0, 4.78, 3.38), mats["tw12_cream"], (math.pi / 2, 0, 0), 16)
    add_diamond_pantograph(col, "tw12_panto", 0.0, 3.20, mats)
    add_vintage_doors(col, "tw12", half_w, door_ys, floor_z, 2.04, mats["tw12_green"], mats)
    join_by_material(col, "tw12")
    return col


# =============================================================================
# 3. GOTHAWAGEN TW 16 + BEIWAGEN (1957 DDR Classic — 2x 10.9 m, ivory + red!)
# =============================================================================
def build_gotha_car(mats, is_motor=True):
    name = "GeraGothaTw16" if is_motor else "GeraGothaBw"
    prefix = "gotha_tw16" if is_motor else "gotha_bw"
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    half_w, half_l, floor_z, sill_z, header_z, ceil_z = 1.10, 5.40, 0.64, 1.56, 2.76, 2.96
    door_ys = (-4.42, 4.42)

    add_two_axle_truck(col, f"{prefix}_tr", 1.65, mats["skirt"], mats)
    add_historic_shell(
        col, prefix, half_w, half_l, floor_z, sill_z, header_z, ceil_z,
        mats["gotha_ivory"], mats["gotha_ivory"], mats["gotha_red"], 1.55, 5, mats, door_ys,
    )
    # Vintage DDR red-brown padded seats + stainless grab poles + passengers
    for idx, sy in enumerate((-2.7, -1.6, -0.5, 0.6, 1.7, 2.8)):
        for sx in (-1.0, 1.0):
            add_box(col, f"{prefix}_sc_{idx}_{sx}", (0.68, 0.42, 0.09), (sx * 0.62, sy, floor_z + 0.44), mats["seat_gotha"], bevel_width=0.02)
            add_box(col, f"{prefix}_sb_{idx}_{sx}", (0.68, 0.09, 0.46), (sx * 0.62, sy - 0.19, floor_z + 0.68), mats["seat_gotha"], bevel_width=0.02)
        if idx in (1, 4):
            add_person(col, f"{prefix}_px_{idx}", (-0.62 if idx == 1 else 0.62), sy, floor_z,
                       mats["pax_coat_a"] if idx == 1 else mats["pax_coat_b"], mats, seated=True)
    for sx in (-0.36, 0.36):
        add_cyl(col, f"{prefix}_rail_{sx}", 0.02, 6.2, (sx, 0.0, ceil_z - 0.28), mats["steel"], (math.pi / 2, 0, 0), 8)
    if is_motor:
        add_box(col, f"{prefix}_desk", (1.60, 0.44, 0.42), (0.0, 4.95, floor_z + 0.72), mats["skirt"], bevel_width=0.03)
        add_person(col, f"{prefix}_drv", 0.0, 4.42, floor_z, mats["driver_uniform"], mats, seated=True)

    # Rounded light-grey Gotha roof + diamond pantograph on motor car (Tw 16)
    add_box(col, f"{prefix}_roof", (2.18, 10.82, 0.24), (0.0, 0.0, 3.10), mats["gotha_roof"], bevel_width=0.09)
    if is_motor:
        add_box(col, f"{prefix}_res", (0.96, 2.0, 0.18), (0.0, -2.4, 3.28), mats["skirt"], bevel_width=0.02)
        add_diamond_pantograph(col, f"{prefix}_panto", 0.6, 3.22, mats)
    add_vintage_doors(col, prefix, half_w, door_ys, floor_z, 2.06, mats["gotha_ivory"], mats)
    join_by_material(col, prefix)
    return col


def export_babylon_and_zup(col, base_name):
    os.makedirs(TRAM_GLB_DIR, exist_ok=True)
    yup_path = os.path.join(TRAM_GLB_DIR, f"{base_name}.glb")
    zup_day_path = os.path.join(TRAM_GLB_DIR, f"{base_name}_zup.glb")
    zup_night_path = os.path.join(TRAM_GLB_DIR, f"{base_name}_zup_night.glb")

    bpy.ops.object.select_all(action="DESELECT")
    for obj in col.objects:
        obj.select_set(True)

    # 1. Babylon.js Y-up export (with animated doors & transparent hollow interior)
    bpy.ops.export_scene.gltf(
        filepath=yup_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )

    # 2. Google Maps 3D Z-up Day export
    bpy.ops.export_scene.gltf(
        filepath=zup_day_path,
        export_format="GLB",
        use_selection=True,
        export_yup=False,
        export_apply=True,
        export_materials="EXPORT",
    )

    # 3. Google Maps 3D Z-up Night export (boost interior lamp + warm amber window glow)
    saved_em = []
    for obj in col.objects:
        if obj.type != "MESH":
            continue
        for mat in obj.data.materials:
            if not mat or not mat.use_nodes:
                continue
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            mname = mat.name.lower()
            if "tram_windows_night" in mname or "tram_interior_light" in mname or "tram_headlights" in mname or "tram_taillights" in mname:
                saved_em.append((bsdf, tuple(bsdf.inputs["Emission Color"].default_value), bsdf.inputs["Emission Strength"].default_value, bsdf.inputs["Alpha"].default_value))
                if "tram_windows_night" in mname:
                    bsdf.inputs["Alpha"].default_value = 0.72
                    bsdf.inputs["Emission Color"].default_value = hex_to_linear_rgba("#ffd275", 1.0)
                    bsdf.inputs["Emission Strength"].default_value = 2.8
                elif "tram_interior_light" in mname:
                    bsdf.inputs["Emission Strength"].default_value = 4.5
                elif "tram_headlights" in mname:
                    bsdf.inputs["Emission Strength"].default_value = 5.0
                elif "tram_taillights" in mname:
                    bsdf.inputs["Emission Strength"].default_value = 4.2

    bpy.ops.export_scene.gltf(
        filepath=zup_night_path,
        export_format="GLB",
        use_selection=True,
        export_yup=False,
        export_apply=True,
        export_materials="EXPORT",
    )

    for bsdf, col_v, str_v, alp_v in saved_em:
        bsdf.inputs["Emission Color"].default_value = col_v
        bsdf.inputs["Emission Strength"].default_value = str_v
        bsdf.inputs["Alpha"].default_value = alp_v

    print(
        f"  - {base_name}: yup={os.path.getsize(yup_path)/1024:.1f} kB, "
        f"zup={os.path.getsize(zup_day_path)/1024:.1f} kB, "
        f"night={os.path.getsize(zup_night_path)/1024:.1f} kB"
    )


def main():
    clear_scene()
    mats = create_materials()
    print("Exported Historic Gera Trams (Tw 29, Tw 12, Gotha Tw 16 + Bw):")
    export_babylon_and_zup(build_tw29(mats), "gera_tw29")
    export_babylon_and_zup(build_tw12(mats), "gera_tw12")
    export_babylon_and_zup(build_gotha_car(mats, True), "gera_gotha_tw16")
    export_babylon_and_zup(build_gotha_car(mats, False), "gera_gotha_bw")


if __name__ == "__main__":
    main()
