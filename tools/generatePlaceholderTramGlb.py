"""
Reproducible Blender 5.3+ script to author an original, clearly labeled [Placeholder]
3-section articulated Gera-inspired metre-gauge tram model.

Outputs:
  - assets_src/trams/placeholder_tram.blend
  - public/assets/trams/placeholder_tram.glb

Conventions:
  - 1 Blender unit = 1 meter
  - Rail head at Z = 0.0
  - Front cab faces +Y in Blender -> +Z forward in Babylon.js after glTF import
  - Length ~22.8 m, width 2.2 m, body height 3.25 m (metre-gauge European tram proportions)
"""

import os
import math
import bpy


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_color, roughness=0.55, metallic=0.0, emission=(0.0, 0.0, 0.0), emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(name, size, location, mat, rotation=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)
    return obj


def build_placeholder_tram():
    clear_scene()

    # Classic warm Gera-inspired stylized livery (100% original placeholder materials)
    mat_cream = make_material("tram_body_cream", (0.91, 0.87, 0.76), roughness=0.48)
    mat_orange = make_material("tram_livery_orange", (0.86, 0.42, 0.12), roughness=0.42)
    mat_charcoal = make_material("tram_underframe_charcoal", (0.14, 0.15, 0.17), roughness=0.68, metallic=0.15)
    mat_roof = make_material("tram_roof_slate", (0.28, 0.30, 0.33), roughness=0.62)
    mat_bellows = make_material("tram_joint_bellows", (0.18, 0.18, 0.20), roughness=0.82)
    mat_metal = make_material("tram_pantograph_metal", (0.62, 0.65, 0.68), roughness=0.35, metallic=0.75)

    # Dedicated material names so Babylon.js LightingController can toggle night illumination cleanly
    mat_windows = make_material(
        "tram_windows_night",
        (0.12, 0.17, 0.22),
        roughness=0.18,
        metallic=0.1,
        emission=(0.0, 0.0, 0.0),
        emission_strength=0.0,
    )
    mat_headlights = make_material(
        "tram_headlights_night",
        (0.96, 0.94, 0.85),
        roughness=0.15,
        emission=(0.95, 0.90, 0.72),
        emission_strength=0.3,
    )
    mat_taillights = make_material(
        "tram_taillights_night",
        (0.75, 0.12, 0.10),
        roughness=0.2,
        emission=(0.8, 0.1, 0.08),
        emission_strength=0.25,
    )

    # 3 articulated sections along Y: Front (+Y), Center (0), Rear (-Y)
    sections = [
        ("front", 7.6, 7.4),
        ("center", 0.0, 6.2),
        ("rear", -7.6, 7.4),
    ]

    width = 2.24

    for tag, cy, length in sections:
        # Dark bogie / underframe skirt
        add_box(f"tram_{tag}_underframe", (width - 0.16, length - 0.3, 0.42), (0.0, cy, 0.38), mat_charcoal)

        # Lower orange transit livery band
        add_box(f"tram_{tag}_skirt_orange", (width, length, 0.86), (0.0, cy, 0.98), mat_orange)

        # Upper cream body & window pillars
        add_box(f"tram_{tag}_body_cream", (width - 0.02, length - 0.02, 1.56), (0.0, cy, 2.18), mat_cream)

        # Recessed/flush panoramic side window band (slightly proud on X for crisp isometric readability)
        add_box(f"tram_{tag}_windows", (width + 0.03, length - 0.85, 0.94), (0.0, cy, 2.08), mat_windows)

        # Roof cap + HVAC / electrical equipment pod
        add_box(f"tram_{tag}_roof", (width - 0.14, length - 0.15, 0.24), (0.0, cy, 3.08), mat_roof)
        add_box(f"tram_{tag}_roof_pod", (1.28, length * 0.48, 0.22), (0.0, cy, 3.30), mat_charcoal)

    # Articulation bellows joints between front-center and center-rear
    for tag, jy in [("joint_front", 3.50), ("joint_rear", -3.50)]:
        add_box(f"tram_{tag}", (width - 0.18, 0.86, 2.52), (0.0, jy, 1.72), mat_bellows)

    # Front (+Y) & Rear (-Y) sloped cab windshields, destination boards, and lights
    add_box("tram_front_windshield", (1.92, 0.16, 1.12), (0.0, 11.28, 2.06), mat_windows, rotation=(math.radians(-10), 0.0, 0.0))
    add_box("tram_rear_windshield", (1.92, 0.16, 1.12), (0.0, -11.28, 2.06), mat_windows, rotation=(math.radians(10), 0.0, 0.0))

    # Front bumper & headlights (+Y)
    add_box("tram_front_bumper", (2.18, 0.28, 0.34), (0.0, 11.35, 0.56), mat_charcoal)
    add_box("tram_headlight_left", (0.28, 0.10, 0.20), (-0.72, 11.34, 0.96), mat_headlights)
    add_box("tram_headlight_right", (0.28, 0.10, 0.20), (0.72, 11.34, 0.96), mat_headlights)
    add_box("tram_front_dest_board", (1.36, 0.10, 0.26), (0.0, 11.26, 2.74), mat_headlights)

    # Rear bumper & taillights (-Y)
    add_box("tram_rear_bumper", (2.18, 0.28, 0.34), (0.0, -11.35, 0.56), mat_charcoal)
    add_box("tram_taillight_left", (0.26, 0.10, 0.18), (-0.72, -11.34, 0.96), mat_taillights)
    add_box("tram_taillight_right", (0.26, 0.10, 0.18), (0.72, -11.34, 0.96), mat_taillights)

    # Stylized rooftop pantograph mounted above the front-center section
    panto_y = 6.2
    add_box("tram_panto_base", (0.95, 1.10, 0.14), (0.0, panto_y, 3.44), mat_charcoal)
    add_box("tram_panto_lower_arm", (0.10, 1.45, 0.08), (0.0, panto_y - 0.45, 3.82), mat_metal, rotation=(math.radians(28), 0.0, 0.0))
    add_box("tram_panto_upper_arm", (0.10, 1.50, 0.08), (0.0, panto_y - 0.45, 4.46), mat_metal, rotation=(math.radians(-26), 0.0, 0.0))
    add_box("tram_panto_collector", (1.42, 0.14, 0.07), (0.0, panto_y + 0.15, 4.82), mat_metal)

    # Join meshes that share the same material to minimize WebGL draw calls (~9 meshes instead of 33)
    by_material = {}
    for obj in list(bpy.data.objects):
        if obj.type == "MESH" and obj.data.materials:
            mat_name = obj.data.materials[0].name
            by_material.setdefault(mat_name, []).append(obj)

    for mat_name, objs in by_material.items():
        if len(objs) <= 1:
            if objs:
                objs[0].name = f"mesh_{mat_name}"
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        bpy.context.active_object.name = f"mesh_{mat_name}"

    # Ensure output directories exist
    repo_root = os.getcwd()
    blend_dir = os.path.join(repo_root, "assets_src", "trams")
    glb_dir = os.path.join(repo_root, "public", "assets", "trams")
    os.makedirs(blend_dir, exist_ok=True)
    os.makedirs(glb_dir, exist_ok=True)

    blend_path = os.path.join(blend_dir, "placeholder_tram.blend")
    glb_path = os.path.join(glb_dir, "placeholder_tram.glb")

    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )

    print(f"Saved Blender source: {blend_path}")
    print(f"Exported GLB asset:   {glb_path} ({os.path.getsize(glb_path)} bytes)")


if __name__ == "__main__":
    build_placeholder_tram()
