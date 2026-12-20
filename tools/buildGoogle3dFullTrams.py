"""
Assembles the 4 complete full-length Gera (GVB) tram models as single-mesh Z-up .glb files
specifically calibrated for Google Maps JavaScript API 3D (Model3DElement, where +Y = North/Forward,
+Z = Up, +X = East) so each tram renders at full 27-44 m authentic length in 1 single draw call
with zero stutter and upright orientation at tilt=0, roll=0!

Outputs:
  public/assets/trams/gera_tina_full_zup.glb   (43.9 m, 5-section Stadler TINA)
  public/assets/trams/gera_ngt8g_full_zup.glb  (27.6 m, 3-section Alstom NGT8G)
  public/assets/trams/gera_ktnf8_full_zup.glb  (26.6 m, 3-section CKD Tatra KTNF8)
  public/assets/trams/gera_kt4d_full_zup.glb   (38.0 m, 4-section CKD Tatra KT4D x2)
"""

import math
import os
import bpy

WORKSPACE = os.path.abspath(os.getcwd())
TRAM_DIR = os.path.join(WORKSPACE, "public", "assets", "trams")

FLEET_ASSEMBLIES = {
    "gera_tina_full_zup.glb": [
        ("gera_tina_end.glb", 17.6, False),
        ("gera_tram_bellows.glb", 13.2, False),
        ("gera_tina_panto.glb", 8.8, False),
        ("gera_tram_bellows.glb", 4.4, False),
        ("gera_tina_mid.glb", 0.0, False),
        ("gera_tram_bellows.glb", -4.4, False),
        ("gera_tina_mid.glb", -8.8, False),
        ("gera_tram_bellows.glb", -13.2, False),
        ("gera_tina_end.glb", -17.6, True),
    ],
    "gera_ngt8g_full_zup.glb": [
        ("gera_ngt8g_end.glb", 9.15, False),
        ("gera_tram_bellows.glb", 4.55, False),
        ("gera_ngt8g_center.glb", 0.0, False),
        ("gera_tram_bellows.glb", -4.55, False),
        ("gera_ngt8g_end.glb", -9.15, True),
    ],
    "gera_ktnf8_full_zup.glb": [
        ("gera_tatra_end.glb", 8.75, False),
        ("gera_tram_bellows.glb", 4.35, False),
        ("gera_tatra_lowmid.glb", 0.0, False),
        ("gera_tram_bellows.glb", -4.35, False),
        ("gera_tatra_end.glb", -8.75, True),
    ],
    "gera_kt4d_full_zup.glb": [
        ("gera_tatra_end.glb", 14.3, False),
        ("gera_tram_bellows.glb", 9.7, False),
        ("gera_tatra_rear.glb", 5.2, False),
        ("gera_coupler.glb", 0.0, False),
        ("gera_tatra_end.glb", -5.2, False),
        ("gera_tram_bellows.glb", -9.7, False),
        ("gera_tatra_rear.glb", -14.3, False),
    ],
}


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def assemble_and_export(out_filename, parts):
    clear_scene()
    all_meshes = []

    for mod_file, offset_y, flip_180 in parts:
        mod_path = os.path.join(TRAM_DIR, mod_file)
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=mod_path)
        imported = [obj for obj in bpy.data.objects if obj not in before]

        # Parent imported root objects to an empty to apply exact longitudinal offset & flip cleanly
        pivot = bpy.data.objects.new(f"pivot_{mod_file}_{offset_y}", None)
        bpy.context.scene.collection.objects.link(pivot)
        for obj in imported:
            if obj.parent is None:
                obj.parent = pivot
        pivot.location = (0.0, offset_y, 0.0)
        if flip_180:
            pivot.rotation_euler = (0.0, 0.0, math.pi)

        bpy.context.view_layer.update()

        # Bake world transforms into each mesh and remove empty wrappers
        for obj in imported:
            if obj.type == "MESH":
                world_mat = obj.matrix_world.copy()
                obj.parent = None
                obj.matrix_world = world_mat
                all_meshes.append(obj)

        for obj in imported:
            if obj.type != "MESH":
                bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.objects.remove(pivot, do_unlink=True)

    # Apply transforms cleanly and join into one single ultra-fast mesh (preserving all PBR materials)
    bpy.ops.object.select_all(action="DESELECT")
    for m in all_meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = all_meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(all_meshes) > 1:
        bpy.ops.object.join()

    merged = bpy.context.view_layer.objects.active
    merged.name = os.path.splitext(out_filename)[0]

    # Export as Z-up glTF (export_yup=False) so Google Maps 3D Model3DElement renders it flat & upright at tilt=0!
    out_path = os.path.join(TRAM_DIR, out_filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=False,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    dims = merged.dimensions
    print(f"[OK] {out_filename}: {dims.x:.2f}m W x {dims.y:.2f}m L x {dims.z:.2f}m H ({size_kb:.1f} KB)")


def main():
    for out_name, parts in FLEET_ASSEMBLIES.items():
        assemble_and_export(out_name, parts)


if __name__ == "__main__":
    main()
