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
    ("gera_gotha_tw16.glb", True),
    ("gera_gotha_bw.glb", True),
    ("gera_tw12.glb", True),
    ("gera_tw29.glb", True),
    ("gera_tram_bellows.glb", False),
    ("gera_coupler.glb", False),
]


def _set_base_color(mat, bsdf, rgba):
    base_inp = bsdf.inputs.get("Base Color")
    if base_inp:
        for lnk in list(base_inp.links):
            mat.node_tree.links.remove(lnk)
        base_inp.default_value = rgba


def _set_emission(mat, bsdf, rgba, strength):
    em_col = bsdf.inputs.get("Emission Color")
    em_str = bsdf.inputs.get("Emission Strength")
    if em_col:
        for lnk in list(em_col.links):
            mat.node_tree.links.remove(lnk)
        em_col.default_value = rgba
    if em_str:
        em_str.default_value = strength


def _tinted_base_rgba(bsdf, warm_floor=0.22):
    bc = bsdf.inputs.get("Base Color")
    if bc and not bc.is_linked:
        r, g, b = bc.default_value[0], bc.default_value[1], bc.default_value[2]
        return (
            min(1.0, max(warm_floor, r * 0.9 + warm_floor * 0.65)),
            min(1.0, max(warm_floor * 0.92, g * 0.88 + warm_floor * 0.58)),
            min(1.0, max(warm_floor * 0.68, b * 0.82 + warm_floor * 0.40)),
            1.0,
        )
    return (1.0, 0.92, 0.68, 1.0)


def boost_night_materials():
    """Applies high-intensity warm cabin interior illumination & strong head/tail/destination lights
    for Google Maps 3D Night Mode (calibrated to punch cleanly through <gmp-map-3d>'s dark CSS filter)."""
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
            # Translucent warm-glowing glazing: stays see-through for interior detail up close while
            # delivering an intense golden-amber interior glow that punches through Google 3D's night filter!
            _set_base_color(mat, bsdf, (1.0, 0.94, 0.72, 1.0))
            alpha_inp = bsdf.inputs.get("Alpha")
            if alpha_inp:
                alpha_inp.default_value = 0.62
            metal_inp = bsdf.inputs.get("Metallic")
            if metal_inp:
                metal_inp.default_value = 0.0
            rough_inp = bsdf.inputs.get("Roughness")
            if rough_inp:
                rough_inp.default_value = 0.12
            _set_emission(mat, bsdf, (1.0, 0.92, 0.62, 1.0), 18.0)
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"
            if hasattr(mat, "surface_render_method"):
                mat.surface_render_method = "BLENDED"
        elif "tram_interior_light" in mname:
            _set_base_color(mat, bsdf, (1.0, 0.98, 0.86, 1.0))
            _set_emission(mat, bsdf, (1.0, 0.98, 0.84, 1.0), 22.0)
        elif "tram_interior_wall" in mname or "tram_interior_ceiling" in mname:
            _set_base_color(mat, bsdf, (1.0, 0.95, 0.78, 1.0))
            _set_emission(mat, bsdf, (1.0, 0.94, 0.74, 1.0), 14.0)
        elif "tram_interior_floor" in mname:
            _set_base_color(mat, bsdf, (0.95, 0.88, 0.68, 1.0))
            _set_emission(mat, bsdf, (0.98, 0.90, 0.68, 1.0), 8.0)
        elif "tram_seat_" in mname or "hist_gotha_seat" in mname or "hist_wood_bench" in mname:
            warm = _tinted_base_rgba(bsdf, 0.65)
            _set_base_color(mat, bsdf, warm)
            _set_emission(mat, bsdf, warm, 9.0)
        elif "tram_grabpole_yellow" in mname:
            _set_base_color(mat, bsdf, (1.0, 0.88, 0.35, 1.0))
            _set_emission(mat, bsdf, (1.0, 0.86, 0.30, 1.0), 12.0)
        elif "tram_door_step" in mname or "tram_door_vestibule" in mname:
            _set_base_color(mat, bsdf, (1.0, 0.92, 0.60, 1.0))
            _set_emission(mat, bsdf, (1.0, 0.92, 0.56, 1.0), 12.0)
        elif "tram_pax_" in mname or "tram_driver_uniform" in mname or "tram_cab_desk" in mname:
            warm = _tinted_base_rgba(bsdf, 0.55)
            _set_base_color(mat, bsdf, warm)
            _set_emission(mat, bsdf, warm, 6.5)
        elif "tram_cab_screen" in mname:
            _set_emission(mat, bsdf, (0.65, 0.94, 1.0, 1.0), 12.0)
        elif "tram_headlights_night" in mname:
            _set_base_color(mat, bsdf, (1.0, 0.99, 0.92, 1.0))
            _set_emission(mat, bsdf, (1.0, 0.99, 0.90, 1.0), 20.0)
        elif "tram_taillights_night" in mname:
            _set_base_color(mat, bsdf, (1.0, 0.22, 0.16, 1.0))
            _set_emission(mat, bsdf, (1.0, 0.18, 0.12, 1.0), 18.0)
        elif "tram_dest_display_night" in mname:
            _set_emission(mat, bsdf, (1.0, 0.82, 0.28, 1.0), 12.0)


# Exact socket-anchored light cone definitions in Z-up space (+Y = Forward, +Z = Up)
END_CAR_CONES = {
    "tina": {
        "hl_xs": (-0.82, 0.82), "hl_y": 4.60, "hl_z": 0.86,
        "tl_xs": (-0.94, 0.94), "tl_y": 4.55, "tl_z": 1.08,
    },
    "ngt8g": {
        "hl_xs": (-0.78, 0.78), "hl_y": 4.78, "hl_z": 0.86,
        "tl_xs": (-0.90, 0.90), "tl_y": 4.74, "tl_z": 1.08,
    },
    "tatra": {
        "hl_xs": (-0.68, 0.68), "hl_y": 4.32, "hl_z": 0.96,
        "tl_xs": (-0.85, 0.85), "tl_y": 4.30, "tl_z": 1.16,
    },
    "gotha": {
        "hl_xs": (0.0,), "hl_y": 5.54, "hl_z": 1.18,
        "tl_xs": (-0.64, 0.64), "tl_y": 5.49, "tl_z": 1.20,
    },
    "tw12": {
        "hl_xs": (0.0,), "hl_y": 5.09, "hl_z": 1.20,
        "tl_xs": (-0.64, 0.64), "tl_y": 5.04, "tl_z": 1.22,
    },
    "tw29": {
        "hl_xs": (0.0,), "hl_y": 4.42, "hl_z": 1.22,
        "tl_xs": (-0.64, 0.64), "tl_y": 4.37, "tl_z": 1.24,
    },
}


def make_cone_alpha_image(name, rgb, peak_alpha=0.95):
    w, h = 64, 128
    rgba = [0.0] * (w * h * 4)
    for y in range(h):
        # v = 0 (socket, bright apex) -> v = 1 (far end, smooth fade to 0)
        t = y / float(h - 1)
        fade_len = (1.0 - t) ** 0.85
        # Quad geometry already defines the cone taper; fill full quad width cleanly with soft edges
        half_w = 0.48
        for x in range(w):
            u = abs((x + 0.5) / float(w) - 0.5)
            if u < half_w:
                edge = (1.0 - (u / half_w) ** 1.6) ** 0.75
                shape = fade_len * edge
                a = min(1.0, peak_alpha * shape)
            else:
                shape = 0.0
                a = 0.0
            i = (y * w + x) * 4
            # Premultiply RGB by beam shape so emissiveTexture stays strictly 0 outside the cone
            rgba[i] = rgb[0] * shape
            rgba[i + 1] = rgb[1] * shape
            rgba[i + 2] = rgb[2] * shape
            rgba[i + 3] = a
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True)
    img.pixels.foreach_set(rgba)
    img.pack()
    return img


def make_cone_material(name, rgb, emission_strength, peak_alpha):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = make_cone_alpha_image(f"{name}_tex", rgb, peak_alpha)
    tex.extension = "CLIP"
    bsdf.inputs["Emission Strength"].default_value = emission_strength
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 1.0
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    if hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    return mat


def _create_beam_quad(name, verts, mat):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    mesh.from_pydata(verts, [], [(0, 1, 2, 3)])
    uv_layer = mesh.uv_layers.new(name="UVMap").data
    uv_layer[0].uv = (0.0, 0.0)
    uv_layer[1].uv = (1.0, 0.0)
    uv_layer[2].uv = (1.0, 1.0)
    uv_layer[3].uv = (0.0, 1.0)
    obj.data.materials.append(mat)
    return obj


def add_baked_light_cone(name, sx, sy, sz, length, start_hw, end_half_w, end_z, fin_rise, mat):
    """Creates a volumetric multi-sheet light cone anchored at socket (sx, sy, sz) riding cleanly
    above Google's undulating 3D Photorealistic street mesh and visible from all camera angles."""
    objs = []
    # 1. Primary wide ground-skimming beam sheet (raised to end_z so it never clips under road mesh)
    objs.append(
        _create_beam_quad(
            f"{name}_horiz",
            [
                (sx - start_hw, sy, sz),
                (sx + start_hw, sy, sz),
                (sx + end_half_w, sy + length, end_z),
                (sx - end_half_w, sy + length, end_z),
            ],
            mat,
        )
    )
    # 2. Angled upper volumetric sheet for 3D beam presence at grazing/low angles & uphill grades
    upper_hw = end_half_w * 0.72
    objs.append(
        _create_beam_quad(
            f"{name}_upper",
            [
                (sx - start_hw * 0.8, sy, sz + 0.04),
                (sx + start_hw * 0.8, sy, sz + 0.04),
                (sx + upper_hw, sy + length * 0.92, end_z + fin_rise),
                (sx - upper_hw, sy + length * 0.92, end_z + fin_rise),
            ],
            mat,
        )
    )
    # 3. Subtle vertical-axis volumetric fin so the cone has real depth from side/isometric views
    objs.append(
        _create_beam_quad(
            f"{name}_vert",
            [
                (sx, sy, sz - 0.12),
                (sx, sy, sz + 0.16),
                (sx, sy + length * 0.88, end_z + fin_rise * 1.15),
                (sx, sy + length * 0.88, end_z * 0.75),
            ],
            mat,
        )
    )
    return objs


def export_dedicated_cone_glbs():
    """Exports separate front white headlight & rear red taillight cone GLBs anchored at z=0
    as single joined clean glTF meshes."""
    for family, spec in END_CAR_CONES.items():
        for kind, xs, sy, sz, length, start_hw, end_hw, end_z, fin_rise, rgb, em, alpha in (
            ("hl", spec["hl_xs"], spec["hl_y"], spec["hl_z"], 22.0, 0.24, 2.35, 0.52, 0.52, (1.0, 0.97, 0.82), 14.0, 0.96),
            ("tl", spec["tl_xs"], spec["tl_y"], spec["tl_z"], 10.5, 0.20, 1.45, 0.56, 0.36, (1.0, 0.18, 0.12), 12.0, 0.94),
        ):
            bpy.ops.wm.read_factory_settings(use_empty=True)
            mat = make_cone_material(f"{family}_{kind}_cone", rgb, em, alpha)
            created = []
            for i, sx in enumerate(xs):
                created.extend(
                    add_baked_light_cone(
                        f"{family}_{kind}_{i}", sx, sy, sz, length, start_hw, end_hw, end_z, fin_rise, mat
                    )
                )
            # Invisible ground-level anchor triangle at z=0 (mapped to fully transparent UV corner 0,0)
            # so RELATIVE_TO_MESH keeps exact socket height without any unmaterialed primitive!
            anchor_mesh = bpy.data.meshes.new("ground_anchor")
            anchor_obj = bpy.data.objects.new("ground_anchor", anchor_mesh)
            bpy.context.scene.collection.objects.link(anchor_obj)
            anchor_mesh.from_pydata([(0.0, 0.0, 0.0), (0.01, 0.0, 0.0), (0.0, 0.01, 0.0)], [], [(0, 1, 2)])
            uv_layer = anchor_mesh.uv_layers.new(name="UVMap").data
            uv_layer[0].uv = (0.0, 0.0)
            uv_layer[1].uv = (0.0, 0.0)
            uv_layer[2].uv = (0.0, 0.0)
            anchor_obj.data.materials.append(mat)
            created.append(anchor_obj)

            # Join into one clean single-mesh GLB (matching the exact structure of our tram GLBs)
            bpy.ops.object.select_all(action="DESELECT")
            for obj in created:
                obj.select_set(True)
            bpy.context.view_layer.objects.active = created[0]
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            if len(created) > 1:
                bpy.ops.object.join()
            merged = bpy.context.view_layer.objects.active
            out_name = f"gera_{family}_{kind}_cones_zup.glb"
            merged.name = os.path.splitext(out_name)[0]

            out_path = os.path.join(TRAM_DIR, out_name)
            bpy.ops.export_scene.gltf(
                filepath=out_path,
                export_format="GLB",
                export_yup=False,
                export_apply=True,
                export_texcoords=True,
                export_normals=True,
                export_materials="EXPORT",
            )
            print(f"[OK] {out_name} ({os.path.getsize(out_path) / 1024:.1f} KB)")


def attach_baked_night_cones(filename):
    return []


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

    # 2. Night-illuminated Z-up export (with baked zero-offset headlight & taillight cones!)
    if export_night:
        boost_night_materials()
        cone_objs = attach_baked_night_cones(filename)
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
        for co in cone_objs:
            bpy.data.objects.remove(co, do_unlink=True)
        kb_n = os.path.getsize(out_night_path) / 1024.0
        print(f"[OK] {out_night_name} ({kb_n:.1f} KB)")


def main():
    for fname, has_night in MODULE_FILES:
        convert_module_to_zup(fname, has_night)
    export_dedicated_cone_glbs()


if __name__ == "__main__":
    main()
