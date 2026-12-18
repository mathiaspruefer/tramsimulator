"""
Generates 5 authentic, multi-part Blender 5.3.1 architectural hero landmark .glb assets
for Gera Tram Simulator (Milestone M15 — Option 2, €0, zero proprietary assets):
  1. public/assets/landmarks/gera_heinrichstrasse_canopies.glb
     - Gera's iconic 4 oval corrugated-steel tram hub canopies, glass windscreens, benches,
       illuminated departure boards & under-canopy night LEDs
  2. public/assets/landmarks/gera_arcaden_hero.glb
     - Gera Arcaden curved blue-glass barrel-vault skylight atrium, circular rotunda pavilion,
       planted green roof terraces & red-and-white storefront awning arches facing Heinrichstraße
  3. public/assets/landmarks/gera_johanniskirche_hero.glb
     - St. Johanniskirche Neo-Gothic belfry crown, corner pinnacles, oxidized copper-green
       octagonal spire, stained-glass lancets & gilded cross finial
  4. public/assets/landmarks/gera_theater_hero.glb
     - Theater Gera copper-green curved mansard cupola, stage tower pediment & grand glowing foyer
  5. public/assets/landmarks/gera_hbf_hero.glb
     - Gera Hauptbahnhof sandstone clock gable, arched entrance canopy & glass platform train-shed

Also saves editable master file: assets_src/landmarks/gera_hero_landmarks_m15.blend

Run headlessly:
  blender --background --python tools/generateGeraHeroLandmarksGlb.py
"""

import math
import os
import bpy

WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BLEND_OUT = os.path.join(WORKSPACE, "assets_src", "landmarks", "gera_hero_landmarks_m15.blend")
GLB_DIR = os.path.join(WORKSPACE, "public", "assets", "landmarks")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, metallic=0.0, roughness=0.55, emit=None, emit_strength=0.0):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emit is not None:
        bsdf.inputs["Emission Color"].default_value = (emit[0], emit[1], emit[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    return m


def create_materials():
    return {
        "steel_dark": make_mat("lm_steel_dark", (0.16, 0.19, 0.22, 1.0), metallic=0.65, roughness=0.38),
        "steel_silver": make_mat("lm_steel_silver", (0.68, 0.72, 0.76, 1.0), metallic=0.55, roughness=0.34),
        "glass_atrium": make_mat("lm_glass_atrium_night", (0.28, 0.44, 0.60, 1.0), metallic=0.25, roughness=0.12),
        "glass_clear": make_mat("lm_glass_clear", (0.48, 0.62, 0.72, 1.0), metallic=0.15, roughness=0.14),
        "green_roof": make_mat("lm_green_roof", (0.30, 0.42, 0.24, 1.0), metallic=0.0, roughness=0.88),
        "white_stone": make_mat("lm_white_stone", (0.86, 0.84, 0.80, 1.0), metallic=0.0, roughness=0.68),
        "sandstone": make_mat("lm_sandstone", (0.76, 0.69, 0.57, 1.0), metallic=0.0, roughness=0.72),
        "brick_red": make_mat("lm_brick_red", (0.52, 0.24, 0.18, 1.0), metallic=0.0, roughness=0.78),
        "arcaden_red": make_mat("lm_arcaden_red", (0.72, 0.16, 0.15, 1.0), metallic=0.08, roughness=0.45),
        "copper_green": make_mat("lm_copper_green", (0.30, 0.50, 0.43, 1.0), metallic=0.35, roughness=0.42),
        "gold": make_mat("lm_gold_night", (0.92, 0.76, 0.30, 1.0), metallic=0.85, roughness=0.24),
        "db_blue": make_mat("lm_db_blue", (0.10, 0.24, 0.46, 1.0), metallic=0.2, roughness=0.4),
        "warm_led": make_mat("lm_warm_led_night", (0.96, 0.86, 0.64, 1.0), metallic=0.0, roughness=0.25, emit=(1.0, 0.88, 0.62), emit_strength=0.4),
        "stained_glass": make_mat("lm_stained_glass_night", (0.45, 0.34, 0.22, 1.0), metallic=0.1, roughness=0.2),
        "display_amber": make_mat("lm_display_night", (0.95, 0.65, 0.14, 1.0), metallic=0.0, roughness=0.25, emit=(1.0, 0.68, 0.14), emit_strength=0.6),
    }


def add_box(col, name, dims, loc, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_cyl(col, name, radius, depth, loc, mat, rot=(0, 0, 0), verts=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def add_cone(col, name, r1, r2, depth, loc, mat, rot=(0, 0, 0), verts=8):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj


def join_by_material(col, prefix):
    by_mat = {}
    for obj in list(col.objects):
        if obj.type != "MESH" or not obj.data.materials:
            continue
        by_mat.setdefault(obj.data.materials[0].name, []).append(obj)

    for mat_name, objs in by_mat.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        joined = bpy.context.active_object
        joined.name = f"{prefix}_{mat_name}"
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


# =============================================================================
# 1. HEINRICHSTRASSE 4 OVAL TRAM HUB CANOPIES (Gera's central interchange)
# =============================================================================
def build_heinrichstrasse_canopies(mats):
    col = bpy.data.collections.new("HeinrichstrasseCanopies")
    bpy.context.scene.collection.children.link(col)

    # 4 iconic oval corrugated canopies flanking the Line 1/2/3 central tracks
    # Blender +X = East, +Y = North, +Z = Up
    canopy_centers = [
        (-9.5, 20.0),   # NW platform canopy
        (10.5, 20.0),   # NE platform canopy
        (-9.5, -18.5),  # SW platform canopy
        (10.5, -18.5),  # SE platform canopy
    ]

    for idx, (cx, cy) in enumerate(canopy_centers):
        length = 26.0
        width = 5.4
        roof_z = 3.85

        # Rounded oval canopy roof (central slab + two semi-cylindrical end caps)
        add_box(col, f"hc_roof_mid_{idx}", (width, length - width, 0.24), (cx, cy, roof_z), mats["steel_silver"])
        add_cyl(col, f"hc_roof_n_{idx}", width * 0.5, 0.24, (cx, cy + (length - width) * 0.5, roof_z), mats["steel_silver"], verts=16)
        add_cyl(col, f"hc_roof_s_{idx}", width * 0.5, 0.24, (cx, cy - (length - width) * 0.5, roof_z), mats["steel_silver"], verts=16)

        # Dark steel fascia rim & corrugated roof ribs
        add_box(col, f"hc_rim_{idx}", (width + 0.14, length - width, 0.12), (cx, cy, roof_z + 0.1), mats["steel_dark"])
        for ry in range(-9, 10, 3):
            add_box(col, f"hc_rib_{idx}_{ry}", (width - 0.3, 0.16, 0.08), (cx, cy + ry, roof_z + 0.16), mats["steel_dark"])

        # Warm glowing under-canopy LED light bar (lights up platforms at night!)
        add_box(col, f"hc_led_{idx}", (0.85, length - 5.0, 0.08), (cx, cy, roof_z - 0.16), mats["warm_led"])

        # Slim twin support columns + central glass windscreen shelter + bench + amber departure display
        for py in (-8.5, 0.0, 8.5):
            add_cyl(col, f"hc_col_{idx}_{py}", 0.14, roof_z, (cx, cy + py, roof_z * 0.5), mats["steel_dark"], verts=10)
        add_box(col, f"hc_glass_{idx}", (0.1, 7.5, 2.2), (cx, cy, 1.25), mats["glass_clear"])
        add_box(col, f"hc_bench_{idx}", (0.65, 3.6, 0.48), (cx + (0.6 if cx < 0 else -0.6), cy, 0.45), mats["steel_dark"])
        add_box(col, f"hc_disp_{idx}", (0.95, 0.18, 0.48), (cx, cy + 5.5, 3.05), mats["steel_dark"])
        add_box(col, f"hc_disp_face_{idx}", (0.84, 0.22, 0.34), (cx, cy + 5.5, 3.05), mats["display_amber"])

    join_by_material(col, "heinrichstrasse")
    return col


# =============================================================================
# 2. GERA ARCADEN ARCHITECTURAL CROWN (Curved Glass Barrel Vault + Rotunda + Green Roofs)
# =============================================================================
def build_gera_arcaden_hero(mats):
    col = bpy.data.collections.new("GeraArcadenHero")
    bpy.context.scene.collection.children.link(col)

    # Mounted cleanly on top of Gera Arcaden's verified TLBG LoD2 base (~roofLocalY = 11.1 m)
    # Local origin sits at X = -78 m, Z = -472 m (center of the curved barrel-vault atrium!)
    # 1. Iconic curved blue-glass barrel-vault skylight atrium (68 m long, 13.5 m wide)
    vault_len = 66.0
    vault_r = 6.8
    # Half-cylinder glass vault lying along North-South (+Y) axis
    add_cyl(col, "ga_vault_glass", vault_r, vault_len, (0.0, 4.0, 0.8), mats["glass_atrium"], (math.pi / 2, 0, 0), verts=18)
    # Crisp structural steel arch ribs every 6 m along the barrel vault
    for ry in range(-28, 37, 6):
        add_cyl(col, f"ga_rib_{ry}", vault_r + 0.18, 0.34, (0.0, ry, 0.8), mats["steel_silver"], (math.pi / 2, 0, 0), verts=18)
    # Central spine beam
    add_box(col, "ga_spine", (0.45, vault_len + 0.6, 0.45), (0.0, 4.0, 0.8 + vault_r + 0.1), mats["steel_silver"])

    # 2. Signature circular white-rimmed rotunda pavilion at South end of atrium
    add_cyl(col, "ga_rotunda_drum", 10.2, 4.2, (0.0, -35.0, 1.9), mats["white_stone"], verts=24)
    add_cyl(col, "ga_rotunda_cap", 9.6, 0.6, (0.0, -35.0, 4.1), mats["white_stone"], verts=24)
    add_cyl(col, "ga_rotunda_gl", 9.8, 1.4, (0.0, -35.0, 2.5), mats["glass_atrium"], verts=24)

    # 3. Lush planted green roof terraces flanking the barrel vault
    add_box(col, "ga_green_w", (24.0, 62.0, 0.35), (-19.5, 2.0, 0.25), mats["green_roof"])
    add_box(col, "ga_green_e", (14.0, 54.0, 0.35), (14.5, 4.0, 0.25), mats["green_roof"])
    add_box(col, "ga_green_s", (46.0, 14.0, 0.35), (4.0, -44.0, 0.25), mats["green_roof"])

    # 4. Iconic Gera Arcaden red-and-white storefront arches & glass entrance canopy facing Heinrichstraße (+X East)
    for ay in range(-24, 30, 8):
        add_box(col, f"ga_red_arch_{ay}", (1.4, 5.6, 3.6), (48.5, ay, -9.2), mats["arcaden_red"])
        add_box(col, f"ga_shop_win_{ay}", (1.55, 4.2, 2.5), (48.6, ay, -9.5), mats["warm_led"])
    # Glass main entrance canopy along East facade
    add_box(col, "ga_ent_canopy", (4.5, 22.0, 0.28), (50.8, 0.0, -6.8), mats["glass_clear"])
    add_box(col, "ga_ent_frame", (4.7, 22.2, 0.16), (50.8, 0.0, -6.65), mats["steel_silver"])

    join_by_material(col, "gera_arcaden")
    return col


# =============================================================================
# 3. ST. JOHANNISKIRCHE GERA (Neo-Gothic Belfry Crown & 72 m Copper-Green Spire)
# =============================================================================
def build_johanniskirche_hero(mats):
    col = bpy.data.collections.new("JohanniskircheHero")
    bpy.context.scene.collection.children.link(col)

    # Mounted atop St. Johanniskirche's LoD2 tower shoulder (~36 m -> rising to 72 m!)
    add_box(col, "jk_belfry", (9.2, 9.2, 11.5), (0.0, 0.0, 5.75), mats["brick_red"])
    add_box(col, "jk_cornice", (9.8, 9.8, 0.8), (0.0, 0.0, 11.6), mats["sandstone"])
    # 4 corner gothic pinnacles
    for sx in (-4.4, 4.4):
        for sy in (-4.4, 4.4):
            add_cone(col, f"jk_pin_{sx}_{sy}", 0.95, 0.08, 6.2, (sx, sy, 14.8), mats["sandstone"], verts=6)
    # Tall gothic stained-glass lancets on all 4 faces
    for ang in (0, math.pi / 2, math.pi, -math.pi / 2):
        dx = math.sin(ang) * 4.66
        dy = math.cos(ang) * 4.66
        add_box(col, f"jk_win_{ang:.1f}", (2.2, 0.18, 6.2), (dx, dy, 5.8), mats["stained_glass"], (0, 0, -ang))
        add_cyl(col, f"jk_clk_{ang:.1f}", 1.35, 0.16, (dx * 1.01, dy * 1.01, 10.0), mats["warm_led"], (math.pi / 2, 0, -ang), verts=16)

    # Oxidized copper-green octagonal spire + gilded cross finial
    add_cone(col, "jk_spire", 4.5, 0.22, 22.0, (0.0, 0.0, 22.8), mats["copper_green"], verts=8)
    add_cyl(col, "jk_cross_v", 0.14, 3.6, (0.0, 0.0, 35.2), mats["gold"], verts=8)
    add_box(col, "jk_cross_h", (1.9, 0.22, 0.24), (0.0, 0.0, 35.8), mats["gold"])

    join_by_material(col, "johanniskirche")
    return col


# =============================================================================
# 4. THEATER GERA (Neo-Baroque Copper-Green Mansard Cupola & Grand Portico Crown)
# =============================================================================
def build_theater_hero(mats):
    col = bpy.data.collections.new("TheaterGeraHero")
    bpy.context.scene.collection.children.link(col)

    # Grand copper-green mansard roof & cupola crowning the historic Theater Gera LoD2 body
    add_box(col, "th_base", (22.0, 26.0, 3.6), (0.0, 0.0, 1.8), mats["sandstone"])
    add_cone(col, "th_cupola", 11.5, 5.2, 7.8, (0.0, 2.0, 7.4), mats["copper_green"], verts=12)
    add_cyl(col, "th_lantern", 3.4, 3.2, (0.0, 2.0, 12.6), mats["warm_led"], verts=12)
    add_cone(col, "th_finial", 3.8, 0.18, 3.4, (0.0, 2.0, 15.8), mats["copper_green"], verts=12)
    add_cyl(col, "th_gold_tip", 0.24, 1.6, (0.0, 2.0, 18.0), mats["gold"], verts=8)
    # Warm glowing grand foyer clerestory windows
    for wx in (-7.2, -3.6, 0.0, 3.6, 7.2):
        add_box(col, f"th_foyer_{wx}", (2.1, 0.28, 2.6), (wx, 13.1, 1.8), mats["warm_led"])

    join_by_material(col, "theater_gera")
    return col


# =============================================================================
# 5. GERA HAUPTBAHNHOF (Historic Clock Gable & Curved Glass Platform Train-Shed)
# =============================================================================
def build_hbf_hero(mats):
    col = bpy.data.collections.new("GeraHbfHero")
    bpy.context.scene.collection.children.link(col)

    # Central Neo-Renaissance clock gable facing Bahnhofsplatz + curved glass platform canopies
    add_box(col, "hbf_gable", (15.0, 3.2, 5.2), (0.0, 0.0, 2.6), mats["sandstone"])
    add_box(col, "hbf_pediment", (16.0, 3.6, 0.7), (0.0, 0.0, 5.4), mats["sandstone"])
    add_cyl(col, "hbf_clock", 1.55, 0.24, (0.0, 1.72, 2.9), mats["warm_led"], (math.pi / 2, 0, 0), verts=16)
    add_box(col, "hbf_fascia", (13.6, 0.3, 1.4), (0.0, 1.78, 0.8), mats["db_blue"])

    # Two arched glass railway platform sheds extending west behind the station building
    for py in (-10.0, -24.0):
        add_cyl(col, f"hbf_shed_{py}", 5.2, 44.0, (-22.0, py, -1.6), mats["glass_atrium"], (0, math.pi / 2, 0), verts=14)
        for rx in range(-42, 2, 7):
            add_cyl(col, f"hbf_rib_{py}_{rx}", 5.38, 0.28, (rx, py, -1.6), mats["steel_dark"], (0, math.pi / 2, 0), verts=14)

    join_by_material(col, "gera_hbf")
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
        (build_heinrichstrasse_canopies(mats), os.path.join(GLB_DIR, "gera_heinrichstrasse_canopies.glb")),
        (build_gera_arcaden_hero(mats), os.path.join(GLB_DIR, "gera_arcaden_hero.glb")),
        (build_johanniskirche_hero(mats), os.path.join(GLB_DIR, "gera_johanniskirche_hero.glb")),
        (build_theater_hero(mats), os.path.join(GLB_DIR, "gera_theater_hero.glb")),
        (build_hbf_hero(mats), os.path.join(GLB_DIR, "gera_hbf_hero.glb")),
    ]

    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    os.makedirs(GLB_DIR, exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print("Exported M15 Blender Hero Landmarks:")
    for col, out_path in exports:
        export_col(col, out_path)
        print(f"  - {os.path.relpath(out_path, WORKSPACE)}: {os.path.getsize(out_path) / 1024:.1f} kB")


if __name__ == "__main__":
    main()
