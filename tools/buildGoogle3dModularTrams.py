"""
Exports all 10 individual Gera (GVB) articulated tram modules (car bodies, bellows joints, couplers)
as Z-up .glb files (+Y = North/Forward, +Z = Up, +X = East) for Google Maps JavaScript API 3D
(Model3DElement), PLUS 8 night-illuminated car body variants (*_zup_night.glb) with warm glowing
passenger windows, bright headlights, ruby taillights & amber destination displays!

Outputs in public/assets/trams/:
  Daytime Z-up:
    gera_tina_end_zup.glb, gera_tina_mid_zup.glb, gera_tina_panto_zup.glb,
    gera_ngt8g_end_zup.glb, gera_ngt8g_center_zup.glb,
    gera_tatra_end_zup.glb, gera_tatra_rear_zup.glb, gera_tatra_lowmid_zup.glb,
    gera_tram_bellows_zup.glb, gera_coupler_zup.glb
  Night-lit Z-up:
    gera_tina_end_zup_night.glb, gera_tina_mid_zup_night.glb, gera_tina_panto_zup_night.glb,
    gera_ngt8g_end_zup_night.glb, gera_ngt8g_center_zup_night.glb,
    gera_tatra_end_zup_night.glb, gera_tatra_rear_zup_night.glb, gera_tatra_lowmid_zup_night.glb
"""

import os
import bpy

WORKSPACE = os.path.abspath(os.getcwd())
TRAM_DIR = os.path.join(WORKSPACE, "public", "assets", "trams")

MODULE_FILES = [
    ("gera_tina_end.glb", True),
    ("gera_tina_mid.glb", True),
    ("gera_tina_panto.glb", True),
    ("gera_ngt8g_end.glb", True),
    ("gera_ngt8g_center.glb", True),
    ("gera_tatra_end.glb", True),
    ("gera_tatra_rear.glb", True),
    ("gera_tatra_lowmid.glb", True),
    ("gera_tram_bellows.glb", False),
    ("gera_coupler.glb", False),
]


def boost_night_materials():
    """Applies warm cabin window illumination & bright head/tail/destination lights for Night Mode."""
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        bsdf = None
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                bsdf = node
                break
        if bsdf is None:
            continue

        mname = mat.name.lower()
        if "tram_windows_night" in mname:
            # Disconnect dark glass albedo texture so warm cozy amber cabin interior shines cleanly
            base_inp = bsdf.inputs.get("Base Color")
            if base_inp:
                for lnk in list(base_inp.links):
                    mat.node_tree.links.remove(lnk)
                base_inp.default_value = (1.0, 0.86, 0.50, 1.0)
            em_col = bsdf.inputs.get("Emission Color")
            em_str = bsdf.inputs.get("Emission Strength")
            if em_col:
                for lnk in list(em_col.links):
                    mat.node_tree.links.remove(lnk)
                em_col.default_value = (1.0, 0.80, 0.38, 1.0)
            if em_str:
                em_str.default_value = 5.2
        elif "tram_headlights_night" in mname:
            em_col = bsdf.inputs.get("Emission Color")
            em_str = bsdf.inputs.get("Emission Strength")
            if em_col:
                em_col.default_value = (1.0, 0.98, 0.85, 1.0)
            if em_str:
                em_str.default_value = 5.0
        elif "tram_taillights_night" in mname:
            em_col = bsdf.inputs.get("Emission Color")
            em_str = bsdf.inputs.get("Emission Strength")
            if em_col:
                em_col.default_value = (1.0, 0.14, 0.10, 1.0)
            if em_str:
                em_str.default_value = 4.2
        elif "tram_dest_display_night" in mname:
            em_col = bsdf.inputs.get("Emission Color")
            em_str = bsdf.inputs.get("Emission Strength")
            if em_col:
                em_col.default_value = (1.0, 0.76, 0.22, 1.0)
            if em_str:
                em_str.default_value = 3.5


def convert_module_to_zup(filename, export_night):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    in_path = os.path.join(TRAM_DIR, filename)
    out_day_name = filename.replace(".glb", "_zup.glb")
    out_day_path = os.path.join(TRAM_DIR, out_day_name)

    bpy.ops.import_scene.gltf(filepath=in_path)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes imported from {in_path}")

    for obj in meshes:
        world_mat = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = world_mat
    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            bpy.data.objects.remove(obj, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()

    merged = bpy.context.view_layer.objects.active
    merged.name = os.path.splitext(out_day_name)[0]

    # 1. Daytime Z-up export
    bpy.ops.export_scene.gltf(
        filepath=out_day_path,
        export_format="GLB",
        export_yup=False,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    dims = merged.dimensions
    kb = os.path.getsize(out_day_path) / 1024.0
    print(f"[OK] {out_day_name}: {dims.x:.2f}m W x {dims.y:.2f}m L x {dims.z:.2f}m H ({kb:.1f} KB)")

    # 2. Night-illuminated Z-up export
    if export_night:
        boost_night_materials()
        out_night_name = filename.replace(".glb", "_zup_night.glb")
        out_night_path = os.path.join(TRAM_DIR, out_night_name)
        merged.name = os.path.splitext(out_night_name)[0]
        bpy.ops.export_scene.gltf(
            filepath=out_night_path,
            export_format="GLB",
            export_yup=False,
            export_apply=True,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
        )
        kb_n = os.path.getsize(out_night_path) / 1024.0
        print(f"[OK] {out_night_name} ({kb_n:.1f} KB)")


def main():
    for fname, has_night in MODULE_FILES:
        convert_module_to_zup(fname, has_night)


if __name__ == "__main__":
    main()
