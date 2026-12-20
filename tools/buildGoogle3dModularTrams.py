"""
Exports all 10 individual Gera (GVB) articulated tram modules (car bodies, bellows joints, couplers)
as Z-up .glb files (+Y = North/Forward, +Z = Up, +X = East) for Google Maps JavaScript API 3D
(Model3DElement), so every car body and bellows bends independently like a real articulated chain
around Gera curves at tilt=0, roll=0!

Outputs in public/assets/trams/:
  gera_tina_end_zup.glb, gera_tina_mid_zup.glb, gera_tina_panto_zup.glb,
  gera_ngt8g_end_zup.glb, gera_ngt8g_center_zup.glb,
  gera_tatra_end_zup.glb, gera_tatra_rear_zup.glb, gera_tatra_lowmid_zup.glb,
  gera_tram_bellows_zup.glb, gera_coupler_zup.glb
"""

import os
import bpy

WORKSPACE = os.path.abspath(os.getcwd())
TRAM_DIR = os.path.join(WORKSPACE, "public", "assets", "trams")

MODULE_FILES = [
    "gera_tina_end.glb",
    "gera_tina_mid.glb",
    "gera_tina_panto.glb",
    "gera_ngt8g_end.glb",
    "gera_ngt8g_center.glb",
    "gera_tatra_end.glb",
    "gera_tatra_rear.glb",
    "gera_tatra_lowmid.glb",
    "gera_tram_bellows.glb",
    "gera_coupler.glb",
]


def convert_module_to_zup(filename):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    in_path = os.path.join(TRAM_DIR, filename)
    out_name = filename.replace(".glb", "_zup.glb")
    out_path = os.path.join(TRAM_DIR, out_name)

    bpy.ops.import_scene.gltf(filepath=in_path)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes imported from {in_path}")

    # Bake parent transforms and join into 1 single draw call per module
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
    merged.name = os.path.splitext(out_name)[0]

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=False,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    dims = merged.dimensions
    kb = os.path.getsize(out_path) / 1024.0
    print(f"[OK] {out_name}: {dims.x:.2f}m W x {dims.y:.2f}m L x {dims.z:.2f}m H ({kb:.1f} KB)")


def main():
    for fname in MODULE_FILES:
        convert_module_to_zup(fname)


if __name__ == "__main__":
    main()
