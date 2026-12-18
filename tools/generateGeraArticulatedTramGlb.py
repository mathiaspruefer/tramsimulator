"""
Reproducible Blender 5.3.1 headless generator for Milestone M11:
Original Gera-inspired 3-Section Low-Floor Articulated Tram (1,000 mm metre gauge).
Run via:
  blender --background --python tools/generateGeraArticulatedTramGlb.py

Outputs:
  - assets_src/trams/gera_articulated_tram.blend
  - public/assets/trams/gera_tram_end_car.glb     (7.6 m cab module + animated sliding doors)
  - public/assets/trams/gera_tram_center_car.glb  (6.8 m center module + diamond pantograph + doors)
  - public/assets/trams/gera_tram_bellows.glb     (1.5 m accordion articulation joint)

Coordinate convention (exported with export_yup=True -> Babylon +Z forward, +Y up, +X right):
  In Blender: +Y = Forward, +Z = Up, +X = Right.
  Wheel contact sits at Blender Z = 0.0 m (Babylon Y = 0.0 m = rail head height).
"""

import math
import os
import bpy

WORKSPACE = os.path.abspath(os.getcwd())
BLEND_OUT = os.path.join(WORKSPACE, "assets_src", "trams", "gera_articulated_tram.blend")
GLB_DIR = os.path.join(WORKSPACE, "public", "assets", "trams")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, rgba, metallic=0.1, roughness=0.45, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_material_library():
    return {
        "body_cream": make_pbr_mat("tram_body_cream", (0.93, 0.91, 0.85, 1.0), 0.08, 0.36),
        "livery_accent": make_pbr_mat("tram_livery_orange", (0.97, 0.54, 0.13, 1.0), 0.12, 0.34),
        "roof_grey": make_pbr_mat("tram_roof_grey", (0.34, 0.36, 0.39, 1.0), 0.18, 0.55),
        "skirt_dark": make_pbr_mat("tram_skirt_dark", (0.14, 0.15, 0.17, 1.0), 0.25, 0.62),
        "steel": make_pbr_mat("tram_steel", (0.58, 0.61, 0.65, 1.0), 0.78, 0.32),
        "windows": make_pbr_mat("tram_windows_night", (0.13, 0.18, 0.24, 1.0), 0.15, 0.12),
        "headlights": make_pbr_mat(
            "tram_headlights_night",
            (1.0, 0.97, 0.85, 1.0),
            0.05,
            0.15,
            (1.0, 0.95, 0.8, 1.0),
            0.4,
        ),
        "taillights": make_pbr_mat(
            "tram_taillights_night",
            (0.75, 0.08, 0.06, 1.0),
            0.05,
            0.2,
            (0.9, 0.1, 0.06, 1.0),
            0.25,
        ),
        "dest_display": make_pbr_mat(
            "tram_dest_display_night",
            (0.12, 0.1, 0.07, 1.0),
            0.05,
            0.25,
            (1.0, 0.68, 0.14, 1.0),
            0.9,
        ),
        "bellows": make_pbr_mat("tram_bellows_rubber", (0.16, 0.16, 0.17, 1.0), 0.05, 0.82),
        "door_frame": make_pbr_mat("tram_door_frame", (0.24, 0.26, 0.29, 1.0), 0.22, 0.45),
    }


def add_box(collection, name, size, location, mat, rotation=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.append(mat)
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    collection.objects.link(obj)
    return obj


def add_cyl(collection, name, radius, depth, location, mat, rotation=(0.0, 0.0, 0.0), verts=12):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=location, rotation=rotation
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    collection.objects.link(obj)
    return obj


def join_objects_by_material(collection, prefix, preserve_names=()):
    """Joins static meshes sharing the same material to minimize WebGL draw calls while preserving named door nodes."""
    groups = {}
    for obj in list(collection.objects):
        if obj.type != "MESH" or obj.name in preserve_names:
            continue
        mat_name = obj.data.materials[0].name if obj.data.materials else "none"
        groups.setdefault(mat_name, []).append(obj)

    for mat_name, objs in groups.items():
        if len(objs) == 1:
            objs[0].name = f"{prefix}_{mat_name}"
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        joined = bpy.context.active_object
        joined.name = f"{prefix}_{mat_name}"


def build_bogie(col, mats, y_center, prefix):
    """Adds a 1,000 mm metre-gauge tram bogie truck & steel wheelsets."""
    add_box(col, f"{prefix}_frame", (1.35, 2.05, 0.34), (0.0, y_center, 0.32), mats["skirt_dark"])
    for dy in (-0.75, 0.75):
        # Axle
        add_cyl(
            col,
            f"{prefix}_axle_{dy}",
            0.06,
            1.15,
            (0.0, y_center + dy, 0.27),
            mats["steel"],
            rotation=(0.0, math.pi / 2, 0.0),
            verts=8,
        )
        # Left & right metre-gauge steel wheels at X = ±0.50 m
        for sx in (-0.50, 0.50):
            add_cyl(
                col,
                f"{prefix}_wheel_{sx}_{dy}",
                0.27,
                0.11,
                (sx, y_center + dy, 0.27),
                mats["steel"],
                rotation=(0.0, math.pi / 2, 0.0),
                verts=14,
            )


def build_door_leaf(col, name, side_sign, y_center, mats):
    """Builds a single animated sliding door assembly (frame + glass + accent stripe) joined into one named node."""
    x_outer = side_sign * 1.155
    parts = [
        add_box(col, f"{name}_frame", (0.06, 1.32, 2.18), (x_outer, y_center, 1.54), mats["door_frame"]),
        add_box(col, f"{name}_glass", (0.075, 1.06, 1.24), (x_outer, y_center, 1.88), mats["windows"]),
        add_box(col, f"{name}_stripe", (0.072, 1.28, 0.34), (x_outer, y_center, 0.96), mats["livery_accent"]),
    ]
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    door = bpy.context.active_object
    door.name = name
    return door


def build_end_car(mats):
    """
    Builds the 7.6 m cab end car (Blender +Y = cab nose, -Y = articulation end).
    Reused for Front Car (+0 rad) and Rear Car (+PI rad).
    """
    col = bpy.data.collections.new("EndCar")
    bpy.context.scene.collection.children.link(col)

    # Lower chassis skirt & main cream body shell (Y in [-3.4, +3.5])
    add_box(col, "end_skirt", (2.22, 6.85, 0.54), (0.0, 0.05, 0.62), mats["skirt_dark"])
    add_box(col, "end_lower_body", (2.28, 6.75, 1.02), (0.0, 0.0, 1.16), mats["body_cream"])
    # Upper body pillar band
    add_box(col, "end_upper_body", (2.26, 6.72, 1.38), (0.0, 0.0, 2.34), mats["body_cream"])
    # GVB livery accent band wrapping sides & nose
    add_box(col, "end_livery_side", (2.31, 6.68, 0.42), (0.0, -0.02, 1.08), mats["livery_accent"])

    # Tapered aerodynamic cab nose (Y = +3.35 .. +4.15)
    add_box(col, "end_cab_nose_bot", (2.16, 0.85, 0.92), (0.0, 3.68, 0.98), mats["body_cream"])
    add_box(col, "end_cab_bumper", (2.12, 0.36, 0.38), (0.0, 4.02, 0.56), mats["skirt_dark"])
    add_box(col, "end_cab_livery", (2.19, 0.78, 0.38), (0.0, 3.66, 1.04), mats["livery_accent"])
    # Sloped panoramic cab windshield
    add_box(
        col,
        "end_windshield",
        (2.04, 0.16, 1.46),
        (0.0, 3.74, 2.12),
        mats["windows"],
        rotation=(math.radians(17), 0.0, 0.0),
    )
    # Cab roof visor & amber glowing LED destination board
    add_box(col, "end_cab_brow", (2.14, 0.74, 0.48), (0.0, 3.44, 2.84), mats["roof_grey"])
    add_box(col, "end_dest_board", (1.62, 0.12, 0.28), (0.0, 3.78, 2.86), mats["dest_display"])

    # LED Headlights (white-gold) + Taillights (red) on front bumper corners
    for sx in (-0.74, 0.74):
        add_box(col, f"end_headlight_{sx}", (0.28, 0.12, 0.16), (sx, 4.10, 0.86), mats["headlights"])
        add_box(col, f"end_taillight_{sx}", (0.18, 0.10, 0.12), (sx * 1.18, 4.08, 1.06), mats["taillights"])

    # Side panoramic passenger windows (between cab and rear articulation)
    for wy in (-2.25, -0.45, 2.25):
        add_box(col, f"end_side_win_{wy}", (2.30, 1.48, 1.12), (0.0, wy, 2.16), mats["windows"])
    # Recessed dark door pockets at Y = +0.92
    add_box(col, "end_door_recess", (2.20, 1.38, 2.14), (0.0, 0.92, 1.54), mats["skirt_dark"])

    # Roof fairing & compact HVAC shroud
    add_box(col, "end_roof_main", (2.14, 6.78, 0.24), (0.0, 0.04, 3.12), mats["roof_grey"])
    add_box(col, "end_roof_hvac", (1.42, 2.35, 0.26), (0.0, -0.85, 3.34), mats["roof_grey"])

    # Metre-gauge bogie
    build_bogie(col, mats, 0.35, "end_bogie")

    # Separate animated sliding doors (right = +X, left = -X)
    build_door_leaf(col, "door_leaf_right", 1.0, 0.92, mats)
    build_door_leaf(col, "door_leaf_left", -1.0, 0.92, mats)

    join_objects_by_material(col, "end", preserve_names=("door_leaf_right", "door_leaf_left"))
    return col


def build_center_car(mats):
    """Builds the 6.8 m low-floor center module with diamond roof pantograph and sliding doors."""
    col = bpy.data.collections.new("CenterCar")
    bpy.context.scene.collection.children.link(col)

    add_box(col, "ctr_skirt", (2.22, 6.55, 0.54), (0.0, 0.0, 0.62), mats["skirt_dark"])
    add_box(col, "ctr_lower_body", (2.28, 6.58, 1.02), (0.0, 0.0, 1.16), mats["body_cream"])
    add_box(col, "ctr_upper_body", (2.26, 6.56, 1.38), (0.0, 0.0, 2.34), mats["body_cream"])
    add_box(col, "ctr_livery_side", (2.31, 6.58, 0.42), (0.0, 0.0, 1.08), mats["livery_accent"])

    # Side windows flanking center sliding door bay
    for wy in (-2.05, 2.05):
        add_box(col, f"ctr_side_win_{wy}", (2.30, 1.78, 1.12), (0.0, wy, 2.16), mats["windows"])
    add_box(col, "ctr_door_recess", (2.20, 1.42, 2.14), (0.0, 0.0, 1.54), mats["skirt_dark"])

    # Roof & equipment pods
    add_box(col, "ctr_roof_main", (2.14, 6.58, 0.24), (0.0, 0.0, 3.12), mats["roof_grey"])
    add_box(col, "ctr_hvac_front", (1.38, 1.45, 0.26), (0.0, 2.05, 3.34), mats["roof_grey"])
    add_box(col, "ctr_hvac_rear", (1.38, 1.45, 0.26), (0.0, -2.05, 3.34), mats["roof_grey"])

    # Classic European single-arm / diamond tram pantograph reaching overhead contact height (~4.75 m)
    add_box(col, "panto_base", (0.92, 1.15, 0.14), (0.0, 0.0, 3.30), mats["skirt_dark"])
    add_box(
        col,
        "panto_lower_arm",
        (0.08, 1.48, 0.08),
        (0.0, -0.36, 3.74),
        mats["steel"],
        rotation=(math.radians(-36), 0.0, 0.0),
    )
    add_box(
        col,
        "panto_upper_arm",
        (0.07, 1.52, 0.07),
        (0.0, -0.32, 4.38),
        mats["steel"],
        rotation=(math.radians(32), 0.0, 0.0),
    )
    # Carbon contact collector head (transverse across X)
    add_box(col, "panto_collector_a", (1.38, 0.09, 0.06), (0.0, 0.18, 4.78), mats["steel"])
    add_box(col, "panto_collector_b", (1.38, 0.09, 0.06), (0.0, 0.34, 4.78), mats["steel"])

    # Metre-gauge center bogie
    build_bogie(col, mats, 0.0, "ctr_bogie")

    # Separate animated sliding doors (right = +X, left = -X)
    build_door_leaf(col, "door_leaf_right", 1.0, 0.0, mats)
    build_door_leaf(col, "door_leaf_left", -1.0, 0.0, mats)

    join_objects_by_material(col, "ctr", preserve_names=("door_leaf_right", "door_leaf_left"))
    return col


def build_bellows(mats):
    """Builds a 1.65 m pleated flexible rubber articulation bellows joint."""
    col = bpy.data.collections.new("Bellows")
    bpy.context.scene.collection.children.link(col)

    # Core flexible gangway + 4 accordion rib pleats
    add_box(col, "bellows_core", (2.02, 1.55, 2.52), (0.0, 0.0, 1.78), mats["bellows"])
    for ry in (-0.54, -0.18, 0.18, 0.54):
        add_box(col, f"bellows_rib_{ry}", (2.14, 0.14, 2.62), (0.0, ry, 1.78), mats["skirt_dark"])

    join_objects_by_material(col, "bellows")
    return col


def export_collection_glb(collection, out_path):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in collection.objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )


def main():
    clear_scene()
    mats = create_material_library()

    end_col = build_end_car(mats)
    center_col = build_center_car(mats)
    bellows_col = build_bellows(mats)

    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    os.makedirs(GLB_DIR, exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)

    end_glb = os.path.join(GLB_DIR, "gera_tram_end_car.glb")
    center_glb = os.path.join(GLB_DIR, "gera_tram_center_car.glb")
    bellows_glb = os.path.join(GLB_DIR, "gera_tram_bellows.glb")

    export_collection_glb(end_col, end_glb)
    export_collection_glb(center_col, center_glb)
    export_collection_glb(bellows_col, bellows_glb)

    print("Exported M11 Gera 3-Section Articulated Tram GLBs:")
    for p in (end_glb, center_glb, bellows_glb):
        print(f"  - {os.path.basename(p)}: {os.path.getsize(p) / 1024:.1f} kB")


if __name__ == "__main__":
    main()
