"""
Reproducible Blender 5.3.1 headless generator for Milestone M14:
Generates 4 distinct, authentic real-length Gera (GVB) tram models + a sculpted European road sedan:
  1. Stadler TINA (NGT12G, 43.9 m, 5 sections, 2.40 m wide)
     - gera_tina_end.glb, gera_tina_mid.glb, gera_tina_panto.glb
  2. Alstom / Bombardier NGT8G (27.6 m, 3 sections, 2.40 m wide)
     - gera_ngt8g_end.glb, gera_ngt8g_center.glb
  3. ČKD Tatra KTNF8 (26.6 m, 3 sections, 2.20 m wide, boxy retro Tatra cabs + lowered C-section)
     - gera_tatra_end.glb, gera_tatra_lowfloor_mid.glb
  4. ČKD Tatra KT4DMC Doppeltraktion (38.0 m, 2 coupled twin-section Tatras using gera_tatra_end + gera_tatra_kt4_rear + coupler)
     - gera_tatra_kt4_rear.glb, gera_coupler.glb
  5. Shared pleated bellows (gera_tram_bellows.glb)
  6. Sculpted 4.7 m European road sedan (public/assets/vehicles/ambient_sedan.glb)

Source editable .blend saved to: assets_src/trams/gera_fleet_models_m14.blend
Run via:
  blender --background --python tools/generateGeraFleetModelsGlb.py
"""

import math
import os
import bpy

WORKSPACE = os.path.abspath(os.getcwd())
BLEND_OUT = os.path.join(WORKSPACE, "assets_src", "trams", "gera_fleet_models_m14.blend")
TRAM_GLB_DIR = os.path.join(WORKSPACE, "public", "assets", "trams")
VEH_GLB_DIR = os.path.join(WORKSPACE, "public", "assets", "vehicles")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, metallic=0.1, roughness=0.45, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_materials():
    return {
        # Modern crisp white-silver for Stadler TINA
        "tina_white": make_mat("tram_tina_white", (0.95, 0.96, 0.97, 1.0), 0.14, 0.28),
        "tina_charcoal": make_mat("tram_tina_charcoal", (0.14, 0.16, 0.19, 1.0), 0.18, 0.35),
        # Warm ivory-white for NGT8G
        "ngt_cream": make_mat("tram_ngt_cream", (0.93, 0.92, 0.87, 1.0), 0.1, 0.34),
        # Classic retro Gera cream-beige for Tatra KTNF8 / KT4D
        "tatra_cream": make_mat("tram_tatra_cream", (0.92, 0.87, 0.74, 1.0), 0.06, 0.42),
        "tatra_red_trim": make_mat("tram_tatra_red", (0.72, 0.16, 0.14, 1.0), 0.08, 0.4),
        # Swapped per GVB Line (1 orange, 2 yellow, 3 red, 3E crimson)
        "livery": make_mat("tram_livery_orange", (0.97, 0.54, 0.13, 1.0), 0.12, 0.32),
        "roof": make_mat("tram_roof_grey", (0.34, 0.36, 0.39, 1.0), 0.18, 0.54),
        "skirt": make_mat("tram_skirt_dark", (0.14, 0.15, 0.17, 1.0), 0.25, 0.62),
        "steel": make_mat("tram_steel", (0.6, 0.63, 0.67, 1.0), 0.8, 0.3),
        "windows": make_mat("tram_windows_night", (0.12, 0.17, 0.23, 1.0), 0.18, 0.1),
        "headlights": make_mat(
            "tram_headlights_night", (1.0, 0.98, 0.88, 1.0), 0.05, 0.12, (1.0, 0.96, 0.82, 1.0), 0.5
        ),
        "taillights": make_mat(
            "tram_taillights_night", (0.78, 0.08, 0.06, 1.0), 0.05, 0.18, (0.95, 0.1, 0.06, 1.0), 0.3
        ),
        "dest": make_mat(
            "tram_dest_display_night", (0.1, 0.09, 0.07, 1.0), 0.05, 0.2, (1.0, 0.72, 0.16, 1.0), 0.95
        ),
        "bellows": make_mat("tram_bellows_rubber", (0.15, 0.15, 0.16, 1.0), 0.05, 0.84),
        "door_frame": make_mat("tram_door_frame", (0.22, 0.24, 0.28, 1.0), 0.22, 0.42),
        "door_vestibule": make_mat(
            "tram_door_vestibule_night", (0.9, 0.82, 0.6, 1.0), 0.0, 0.45, (1.0, 0.88, 0.54, 1.0), 0.85
        ),
        "door_step": make_mat("tram_door_step", (0.96, 0.76, 0.12, 1.0), 0.1, 0.52),
        "car_body": make_mat("sedan_paint", (0.95, 0.95, 0.95, 1.0), 0.25, 0.3),
        "car_glass": make_mat("sedan_glass", (0.16, 0.22, 0.28, 1.0), 0.2, 0.12),
        "car_tire": make_mat("sedan_tire", (0.1, 0.1, 0.11, 1.0), 0.05, 0.85),
    }


def add_box(col, name, size, loc, mat, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_cyl(col, name, r, d, loc, mat, rot=(0.0, 0.0, 0.0), verts=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def join_by_material(col, prefix, preserve_names=()):
    groups = {}
    for obj in list(col.objects):
        if obj.type != "MESH" or obj.name in preserve_names:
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
    add_box(col, f"{prefix}_frame", (1.36, 2.1, 0.34), (0.0, y_center, 0.32), mats["skirt"])
    for dy in (-0.78, 0.78):
        add_cyl(col, f"{prefix}_ax_{dy}", 0.06, 1.15, (0.0, y_center + dy, 0.27), mats["steel"], (0, math.pi / 2, 0), 8)
        for sx in (-0.50, 0.50):
            add_cyl(col, f"{prefix}_wh_{sx}_{dy}", 0.27, 0.11, (sx, y_center + dy, 0.27), mats["steel"], (0, math.pi / 2, 0), 12)


def add_pantograph(col, mats, y_center, roof_z=3.26, prefix="panto"):
    add_box(col, f"{prefix}_base", (0.94, 1.18, 0.14), (0.0, y_center, roof_z + 0.05), mats["skirt"])
    add_box(col, f"{prefix}_arm_lo", (0.08, 1.48, 0.08), (0.0, y_center - 0.36, roof_z + 0.48), mats["steel"], (math.radians(-36), 0, 0))
    add_box(col, f"{prefix}_arm_hi", (0.07, 1.52, 0.07), (0.0, y_center - 0.32, roof_z + 1.12), mats["steel"], (math.radians(32), 0, 0))
    add_box(col, f"{prefix}_head_a", (1.42, 0.09, 0.06), (0.0, y_center + 0.18, 4.78), mats["steel"])
    add_box(col, f"{prefix}_head_b", (1.42, 0.09, 0.06), (0.0, y_center + 0.34, 4.78), mats["steel"])


DOOR_PRESERVE_NAMES = (
    "door_leaf_right_f",
    "door_leaf_right_r",
    "door_leaf_left_f",
    "door_leaf_left_r",
)


def add_biparting_doors(col, half_w, y_center, mats, height=2.16):
    # 1. Exposed lit doorway vestibule + dark rubber frame + yellow boarding sill
    #    (protrudes cleanly past the 2.43/2.24 hull so opening the doors unmistakably reveals the bright cabin!)
    add_box(col, f"door_jamb_{y_center}", (half_w * 2 + 0.048, 1.54, height + 0.08), (0.0, y_center, 0.44 + height * 0.5), mats["door_frame"])
    add_box(col, f"door_vest_{y_center}", (half_w * 2 + 0.058, 1.38, height - 0.04), (0.0, y_center, 0.46 + height * 0.5), mats["door_vestibule"])
    add_box(col, f"door_sill_{y_center}", (half_w * 2 + 0.072, 1.38, 0.14), (0.0, y_center, 0.50), mats["door_step"])

    # 2. Bi-parting twin plug-sliding door leaves on BOTH right (+X) and left (-X) sides
    leaf_w = 0.72
    for side_name, side_sign in (("right", 1.0), ("left", -1.0)):
        x_outer = side_sign * (half_w + 0.068)
        for half_tag, dy in (("f", 0.365), ("r", -0.365)):
            leaf_name = f"door_leaf_{side_name}_{half_tag}"
            yc = y_center + dy
            parts = [
                add_box(col, f"{leaf_name}_fr", (0.06, leaf_w, height), (x_outer, yc, 0.45 + height * 0.5), mats["door_frame"]),
                add_box(col, f"{leaf_name}_gl", (0.076, leaf_w - 0.14, height * 0.62), (x_outer, yc, 0.72 + height * 0.52), mats["windows"]),
                add_box(col, f"{leaf_name}_lv", (0.072, leaf_w - 0.04, 0.36), (x_outer, yc, 0.96), mats["livery"]),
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
    # 8.4 m sleek modern cab module (Y in [-3.8, +4.6])
    add_box(col, "te_skirt", (2.34, 7.6, 0.48), (0.0, 0.0, 0.56), mats["skirt"])
    add_box(col, "te_body_lo", (2.40, 7.55, 0.86), (0.0, 0.0, 1.12), mats["tina_white"])
    add_box(col, "te_livery", (2.43, 7.52, 0.36), (0.0, 0.0, 0.96), mats["livery"])
    # Flush charcoal panoramic glass ribbon band (signature Stadler TINA aesthetic!)
    add_box(col, "te_glass_band", (2.39, 7.50, 1.38), (0.0, 0.0, 2.24), mats["tina_charcoal"])
    for wy in (-2.45, -0.45, 2.55):
        add_box(col, f"te_win_{wy}", (2.42, 1.72, 1.24), (0.0, wy, 2.22), mats["windows"])
    add_box(col, "te_door_rec", (2.32, 1.38, 2.16), (0.0, 1.05, 1.53), mats["skirt"])

    # Sleek tapered Stadler TINA aerodynamic nose (+3.75 .. +4.65)
    add_box(col, "te_nose_bot", (2.22, 0.92, 0.82), (0.0, 4.12, 0.94), mats["tina_white"])
    add_box(col, "te_nose_bumper", (2.16, 0.38, 0.34), (0.0, 4.46, 0.52), mats["tina_charcoal"])
    add_box(col, "te_nose_liv", (2.25, 0.86, 0.32), (0.0, 4.10, 0.96), mats["livery"])
    add_box(col, "te_windshield", (2.14, 0.18, 1.62), (0.0, 4.18, 2.10), mats["windows"], (math.radians(22), 0, 0))
    add_box(col, "te_brow", (2.22, 0.84, 0.44), (0.0, 3.82, 2.94), mats["tina_charcoal"])
    add_box(col, "te_dest", (1.76, 0.12, 0.30), (0.0, 4.22, 2.94), mats["dest"])

    # Signature angled LED light blades
    for sx in (-0.82, 0.82):
        add_box(col, f"te_hl_{sx}", (0.34, 0.14, 0.14), (sx, 4.56, 0.86), mats["headlights"])
        add_box(col, f"te_tl_{sx}", (0.20, 0.10, 0.12), (sx * 1.15, 4.52, 1.08), mats["taillights"])

    # Clean streamlined roof shrouds
    add_box(col, "te_roof", (2.26, 7.75, 0.26), (0.0, 0.1, 3.16), mats["tina_white"])
    add_box(col, "te_hvac", (1.58, 3.2, 0.24), (0.0, -0.8, 3.36), mats["roof"])
    add_bogie(col, mats, 0.6, "te_bog")

    add_biparting_doors(col, 1.20, 1.05, mats)
    join_by_material(col, "tina_end", DOOR_PRESERVE_NAMES)
    return col


def build_tina_mid(mats, with_panto=False):
    name = "TinaPanto" if with_panto else "TinaMid"
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    # 7.6 m sleek modern low-floor intermediate module (Y in [-3.8, +3.8])
    add_box(col, "tm_skirt", (2.34, 7.55, 0.48), (0.0, 0.0, 0.56), mats["skirt"])
    add_box(col, "tm_body_lo", (2.40, 7.58, 0.86), (0.0, 0.0, 1.12), mats["tina_white"])
    add_box(col, "tm_livery", (2.43, 7.58, 0.36), (0.0, 0.0, 0.96), mats["livery"])
    add_box(col, "tm_glass_band", (2.39, 7.56, 1.38), (0.0, 0.0, 2.24), mats["tina_charcoal"])
    for wy in (-2.4, 2.4):
        add_box(col, f"tm_win_{wy}", (2.42, 2.05, 1.24), (0.0, wy, 2.22), mats["windows"])
    add_box(col, "tm_door_rec", (2.32, 1.42, 2.16), (0.0, 0.0, 1.53), mats["skirt"])

    add_box(col, "tm_roof", (2.26, 7.58, 0.26), (0.0, 0.0, 3.16), mats["tina_white"])
    if with_panto:
        add_box(col, "tm_hvac_f", (1.52, 1.6, 0.22), (0.0, 2.4, 3.36), mats["roof"])
        add_box(col, "tm_hvac_r", (1.52, 1.6, 0.22), (0.0, -2.4, 3.36), mats["roof"])
        add_pantograph(col, mats, 0.0, 3.28, "tina_panto")
    else:
        add_box(col, "tm_hvac", (1.62, 4.2, 0.24), (0.0, 0.0, 3.36), mats["roof"])
    add_bogie(col, mats, 0.0, "tm_bog")

    add_biparting_doors(col, 1.20, 0.0, mats)
    join_by_material(col, name.lower(), DOOR_PRESERVE_NAMES)
    return col


# =============================================================================
# 2. ALSTOM / BOMBARDIER NGT8G (27.6 m, 3 sections, 2.40 m wide — Gera Workhorse!)
# =============================================================================
def build_ngt8g_end(mats):
    col = bpy.data.collections.new("Ngt8gEnd")
    bpy.context.scene.collection.children.link(col)
    # 8.8 m end car (Y in [-4.0, +4.8])
    add_box(col, "ne_skirt", (2.34, 7.9, 0.54), (0.0, 0.05, 0.62), mats["skirt"])
    add_box(col, "ne_body", (2.40, 7.85, 2.38), (0.0, 0.0, 1.84), mats["ngt_cream"])
    add_box(col, "ne_livery", (2.43, 7.82, 0.44), (0.0, 0.0, 1.08), mats["livery"])
    for wy in (-2.65, -0.65, 2.55):
        add_box(col, f"ne_win_{wy}", (2.42, 1.68, 1.16), (0.0, wy, 2.18), mats["windows"])
    add_box(col, "ne_door_rec", (2.30, 1.40, 2.16), (0.0, 0.95, 1.54), mats["skirt"])

    # Classic rounded NGT8G cab nose (+3.9 .. +4.85)
    add_box(col, "ne_nose_lo", (2.24, 0.95, 0.94), (0.0, 4.28, 0.98), mats["ngt_cream"])
    add_box(col, "ne_bumper", (2.18, 0.36, 0.38), (0.0, 4.68, 0.56), mats["skirt"])
    add_box(col, "ne_nose_liv", (2.27, 0.88, 0.40), (0.0, 4.26, 1.06), mats["livery"])
    add_box(col, "ne_ws", (2.10, 0.18, 1.50), (0.0, 4.35, 2.14), mats["windows"], (math.radians(16), 0, 0))
    add_box(col, "ne_brow", (2.20, 0.82, 0.48), (0.0, 4.02, 2.90), mats["roof"])
    add_box(col, "ne_dest", (1.68, 0.12, 0.30), (0.0, 4.40, 2.90), mats["dest"])
    for sx in (-0.78, 0.78):
        add_box(col, f"ne_hl_{sx}", (0.28, 0.12, 0.16), (sx, 4.74, 0.86), mats["headlights"])
        add_box(col, f"ne_tl_{sx}", (0.18, 0.10, 0.12), (sx * 1.16, 4.70, 1.08), mats["taillights"])

    add_box(col, "ne_roof", (2.24, 7.95, 0.24), (0.0, 0.05, 3.14), mats["roof"])
    add_box(col, "ne_hvac", (1.48, 2.6, 0.26), (0.0, -1.0, 3.36), mats["roof"])
    add_bogie(col, mats, 0.4, "ne_bog")

    add_biparting_doors(col, 1.20, 0.95, mats)
    join_by_material(col, "ngt8g_end", DOOR_PRESERVE_NAMES)
    return col


def build_ngt8g_center(mats):
    col = bpy.data.collections.new("Ngt8gCenter")
    bpy.context.scene.collection.children.link(col)
    # 7.8 m center car (Y in [-3.9, +3.9])
    add_box(col, "nc_skirt", (2.34, 7.7, 0.54), (0.0, 0.0, 0.62), mats["skirt"])
    add_box(col, "nc_body", (2.40, 7.75, 2.38), (0.0, 0.0, 1.84), mats["ngt_cream"])
    add_box(col, "nc_livery", (2.43, 7.75, 0.44), (0.0, 0.0, 1.08), mats["livery"])
    for wy in (-2.35, 2.35):
        add_box(col, f"nc_win_{wy}", (2.42, 2.10, 1.16), (0.0, wy, 2.18), mats["windows"])
    add_box(col, "nc_door_rec", (2.30, 1.42, 2.16), (0.0, 0.0, 1.54), mats["skirt"])

    add_box(col, "nc_roof", (2.24, 7.75, 0.24), (0.0, 0.0, 3.14), mats["roof"])
    add_box(col, "nc_hvac_f", (1.44, 1.6, 0.26), (0.0, 2.4, 3.36), mats["roof"])
    add_box(col, "nc_hvac_r", (1.44, 1.6, 0.26), (0.0, -2.4, 3.36), mats["roof"])
    add_pantograph(col, mats, 0.0, 3.26, "ngt_panto")
    add_bogie(col, mats, 0.0, "nc_bog")

    add_biparting_doors(col, 1.20, 0.0, mats)
    join_by_material(col, "ngt8g_ctr", DOOR_PRESERVE_NAMES)
    return col


# =============================================================================
# 3 & 4. ČKD TATRA KTNF8 (26.6 m, 3-car) & KT4DMC DOPPELTRAKTION (38.0 m, 4-car)
# =============================================================================
def build_tatra_end(mats, with_panto=True):
    name = "TatraEndPanto" if with_panto else "TatraRear"
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    # Classic narrow 2.20 m boxy East-German Tatra section (8.6 m long, Y in [-4.0, +4.6])
    add_box(col, "ta_skirt", (2.14, 8.2, 0.56), (0.0, 0.1, 0.64), mats["skirt"])
    add_box(col, "ta_body", (2.20, 8.25, 2.42), (0.0, 0.1, 1.88), mats["tatra_cream"])
    # Retro dual-band crimson + GVB accent waist stripe
    add_box(col, "ta_red", (2.22, 8.24, 0.58), (0.0, 0.1, 1.18), mats["tatra_red_trim"])
    add_box(col, "ta_liv", (2.24, 8.22, 0.26), (0.0, 0.1, 1.54), mats["livery"])

    # Signature boxy vertical Tatra windows & flat-angled retro front windshield
    for wy in (-2.75, -0.85, 2.65):
        add_box(col, f"ta_win_{wy}", (2.22, 1.48, 1.08), (0.0, wy, 2.24), mats["windows"])
    add_box(col, "ta_door_rec", (2.12, 1.38, 2.16), (0.0, 0.95, 1.56), mats["skirt"])

    # Classic boxy Tatra front fascia (flat nose, twin round retro headlights!)
    add_box(col, "ta_front_ws", (2.02, 0.14, 1.18), (0.0, 4.24, 2.26), mats["windows"], (math.radians(6), 0, 0))
    add_box(col, "ta_dest_box", (1.46, 0.18, 0.30), (0.0, 4.26, 3.00), mats["dest"])
    add_box(col, "ta_bumper", (2.18, 0.28, 0.32), (0.0, 4.30, 0.56), mats["skirt"])
    for sx in (-0.68, 0.68):
        add_cyl(col, f"ta_hl_{sx}", 0.13, 0.12, (sx, 4.26, 0.96), mats["headlights"], (math.pi / 2, 0, 0), 12)
        add_box(col, f"ta_tl_{sx}", (0.16, 0.10, 0.12), (sx * 1.25, 4.25, 1.16), mats["taillights"])

    add_box(col, "ta_roof", (2.10, 8.28, 0.22), (0.0, 0.1, 3.18), mats["roof"])
    if with_panto:
        add_pantograph(col, mats, 1.6, 3.28, "tatra_panto")
    add_bogie(col, mats, 0.2, "ta_bog")

    add_biparting_doors(col, 1.10, 0.95, mats)
    join_by_material(col, name.lower(), DOOR_PRESERVE_NAMES)
    return col


def build_tatra_lowfloor_mid(mats):
    col = bpy.data.collections.new("TatraLowMid")
    bpy.context.scene.collection.children.link(col)
    # 7.0 m lowered center C-section insert of Gera's KTNF8 (2.20 m wide, lower sill!)
    add_box(col, "tl_skirt", (2.14, 6.95, 0.34), (0.0, 0.0, 0.44), mats["skirt"])
    add_box(col, "tl_body", (2.20, 6.98, 2.58), (0.0, 0.0, 1.78), mats["tatra_cream"])
    add_box(col, "tl_red", (2.22, 6.98, 0.56), (0.0, 0.0, 1.02), mats["tatra_red_trim"])
    add_box(col, "tl_liv", (2.24, 6.96, 0.26), (0.0, 0.0, 1.40), mats["livery"])
    for wy in (-2.05, 2.05):
        add_box(col, f"tl_win_{wy}", (2.22, 1.85, 1.24), (0.0, wy, 2.12), mats["windows"])
    add_box(col, "tl_door_rec", (2.12, 1.42, 2.28), (0.0, 0.0, 1.48), mats["skirt"])
    add_box(col, "tl_roof", (2.10, 6.98, 0.22), (0.0, 0.0, 3.16), mats["roof"])
    add_box(col, "tl_hvac", (1.36, 3.4, 0.24), (0.0, 0.0, 3.36), mats["roof"])
    add_bogie(col, mats, 0.0, "tl_bog")

    add_biparting_doors(col, 1.10, 0.0, mats, height=2.28)
    join_by_material(col, "tatra_lowmid", DOOR_PRESERVE_NAMES)
    return col


def build_coupler(mats):
    col = bpy.data.collections.new("Coupler")
    bpy.context.scene.collection.children.link(col)
    # Scharfenberg coupler bar connecting twin KT4D cars in Doppeltraktion
    add_box(col, "cpl_bar", (0.28, 1.65, 0.24), (0.0, 0.0, 0.58), mats["skirt"])
    add_box(col, "cpl_head", (0.52, 0.36, 0.32), (0.0, 0.0, 0.58), mats["steel"])
    join_by_material(col, "coupler")
    return col


# =============================================================================
# 5. SCULPTED 4.7 m EUROPEAN ROAD SEDAN (replaces box road traffic!)
# =============================================================================
def build_road_sedan(mats):
    col = bpy.data.collections.new("RoadSedan")
    bpy.context.scene.collection.children.link(col)
    # Lower chassis & hood/trunk (4.65 m long, 1.84 m wide, white base tinted by ThinInstance color!)
    add_box(col, "car_lower", (1.84, 4.58, 0.66), (0.0, 0.0, 0.58), mats["car_body"])
    add_box(col, "car_cabin", (1.64, 2.25, 0.58), (0.0, -0.18, 1.16), mats["car_body"])
    add_box(col, "car_ws_f", (1.58, 0.14, 0.54), (0.0, 1.02, 1.12), mats["car_glass"], (math.radians(34), 0, 0))
    add_box(col, "car_ws_r", (1.56, 0.14, 0.52), (0.0, -1.36, 1.12), mats["car_glass"], (math.radians(-36), 0, 0))
    add_box(col, "car_win_side", (1.67, 1.98, 0.44), (0.0, -0.18, 1.15), mats["car_glass"])
    # Bumpers, headlights, taillights, 4 wheels
    add_box(col, "car_bump_f", (1.86, 0.18, 0.22), (0.0, 2.28, 0.38), mats["car_tire"])
    add_box(col, "car_bump_r", (1.86, 0.18, 0.22), (0.0, -2.28, 0.38), mats["car_tire"])
    for sx in (-0.66, 0.66):
        add_box(col, f"car_hl_{sx}", (0.30, 0.08, 0.16), (sx, 2.30, 0.64), mats["headlights"])
        add_box(col, f"car_tl_{sx}", (0.32, 0.08, 0.16), (sx, -2.30, 0.66), mats["taillights"])
        for wy in (-1.38, 1.38):
            add_cyl(col, f"car_wh_{sx}_{wy}", 0.33, 0.22, (sx * 1.28, wy, 0.33), mats["car_tire"], (0, math.pi / 2, 0), 10)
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
    print("Exported M14 Authentic Gera Fleet Models:")
    for col, out_path in exports:
        export_col(col, out_path)
        print(f"  - {os.path.relpath(out_path, WORKSPACE)}: {os.path.getsize(out_path) / 1024:.1f} kB")


if __name__ == "__main__":
    main()
