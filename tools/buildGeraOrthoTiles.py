"""
Repeatable Milestone M10 offline DOP20 aerial orthophoto tile slicer.
Run headlessly via Blender 5.3.1 embedded Python (with NumPy, zero extra installs):
  blender --background --python tools/buildGeraOrthoTiles.py

Reads all 4 Mehrfachdownload_*.zip archives in "external sources/", selects the newest
full-color DOP20 imagery (2025 RGBI > 2024 RGBI > 2008 RGB; skips 1988/1997 grayscale pan),
decodes GeoTIFFs with NIR-safe channel handling (alpha_mode='CHANNEL_PACKED'), composites
exact 500 m x 500 m Gera tiles aligned to GERA_LOCAL_ORIGIN (E=716600, N=5641000) using
anti-aliased box downsampling, writes crisp 512x512 RGB JPEGs to public/data/ortho/,
and links orthoUrl in public/data/gera_tile_manifest.json.

Attribution: © GDI-Th, Freistaat Thüringen (CC BY 4.0)
"""

import glob
import hashlib
import io
import json
import math
import os
import re
import shutil
import tempfile
import zipfile

import bpy
import numpy as np

WORKSPACE = os.path.abspath(os.getcwd())
EXTERNAL_DIR = os.path.join(WORKSPACE, "external sources")
MANIFEST_FILE = os.path.join(WORKSPACE, "public", "data", "gera_tile_manifest.json")
ORTHO_OUT_DIR = os.path.join(WORKSPACE, "public", "data", "ortho")
SUMMARY_OUT_FILE = os.path.join(WORKSPACE, "data", "processed", "gera_ortho_summary_m10.json")

ORIGIN_E = 716600.0
ORIGIN_N = 5641000.0
TILE_SIZE = 500.0
OUT_RES = 512
# Neutral warm Gera terrain base RGB (0..1) used only for partial border cells outside DOP extent
FALLBACK_RGB = np.array([0.58, 0.56, 0.48], dtype=np.float32)

# Parse inner zip filenames such as:
#   dop20rgbi_32_716_5640_1_th_2025.zip  (1 km x 1 km)
#   dop20rgb_32714_5640_2_th_2008.zip    (2 km x 2 km)
INNER_PATTERN = re.compile(
    r"^dop20(rgbi|rgb)_32_?(\d{3})_(\d{4})_(\d+)_th_(\d{4})\.zip$",
    re.IGNORECASE,
)


def discover_color_sources():
    """Finds all unique full-color DOP20 blocks across Mehrfachdownload_*.zip, preferring newest year."""
    outer_zips = sorted(glob.glob(os.path.join(EXTERNAL_DIR, "Mehrfachdownload_*.zip")))
    if not outer_zips:
        raise RuntimeError(f"No Mehrfachdownload_*.zip files found in {EXTERNAL_DIR}")

    best_by_footprint = {}
    outer_meta = []

    for oz_path in outer_zips:
        oz_name = os.path.basename(oz_path)
        oz_size = os.path.getsize(oz_path)
        outer_meta.append({"filename": oz_name, "bytes": oz_size})

        with zipfile.ZipFile(oz_path, "r") as oz:
            for info in oz.infolist():
                m = INNER_PATTERN.match(info.filename)
                if not m:
                    continue
                kind = m.group(1).lower()
                e_km = int(m.group(2))
                n_km = int(m.group(3))
                span_km = int(m.group(4))
                year = int(m.group(5))

                key = (e_km, n_km, span_km)
                priority = (year, 2 if kind == "rgbi" else 1)
                prev = best_by_footprint.get(key)
                if prev is None or priority > prev["priority"]:
                    best_by_footprint[key] = {
                        "outer_zip": oz_path,
                        "inner_name": info.filename,
                        "kind": kind,
                        "e_min": e_km * 1000.0,
                        "n_min": n_km * 1000.0,
                        "span_m": span_km * 1000.0,
                        "year": year,
                        "priority": priority,
                    }

    # Sort oldest first so newer 2025 tiles cleanly overwrite any overlapping older 2008/2024 pixels
    sources = sorted(best_by_footprint.values(), key=lambda s: s["priority"])
    return sources, outer_meta


def parse_tfw(tfw_text):
    vals = [float(line.strip()) for line in tfw_text.strip().splitlines() if line.strip()]
    if len(vals) < 6:
        raise ValueError(f"Invalid TFW worldfile: {vals}")
    px_e, _, _, px_n, orig_e, orig_n = vals[:6]
    return px_e, px_n, orig_e, orig_n


def load_geotiff_as_rgb_u8(tif_path):
    """Loads a GeoTIFF via Blender OpenImageIO without NIR alpha premultiplication, returning (H, W, 3) uint8 bottom-to-top."""
    img = bpy.data.images.load(tif_path, check_existing=False)
    try:
        # Critical for 4-band RGBI: keep raw RGB channels untouched by Band 4 (NIR)
        img.alpha_mode = "CHANNEL_PACKED"
        w, h = img.size[0], img.size[1]
        ch = img.channels
        buf = np.empty(w * h * ch, dtype=np.float32)
        img.pixels.foreach_get(buf)
        arr = buf.reshape((h, w, ch))
        # Take strictly R, G, B (drop 4th Infrared band)
        rgb = np.clip(arr[:, :, :3] * 255.0 + 0.5, 0, 255).astype(np.uint8)
        return rgb
    finally:
        bpy.data.images.remove(img)


def load_existing_jpeg_as_rgb_f32(jpg_path):
    """Loads an existing 512x512 ortho JPEG as (H, W, 3) float32 [0..1] bottom-to-top for seamless incremental merging."""
    img = bpy.data.images.load(jpg_path, check_existing=False)
    try:
        w, h = img.size[0], img.size[1]
        ch = img.channels
        buf = np.empty(w * h * ch, dtype=np.float32)
        img.pixels.foreach_get(buf)
        arr = buf.reshape((h, w, ch))
        return np.clip(arr[:, :, :3], 0.0, 1.0).astype(np.float32)
    finally:
        bpy.data.images.remove(img)


def save_rgb_f32_as_jpeg(rgb_f32, out_path, quality=84):
    """Saves (H, W, 3) float32 [0..1] sRGB bottom-to-top array directly to JPEG without AgX washout."""
    h, w, _ = rgb_f32.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb_f32, 0.0, 1.0)

    img = bpy.data.images.new(name="ortho_out_tmp", width=w, height=h, alpha=False)
    try:
        img.colorspace_settings.name = "sRGB"
        img.pixels.foreach_set(rgba.ravel())
        scene = bpy.context.scene
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.look = "None"
        scene.render.image_settings.file_format = "JPEG"
        scene.render.image_settings.color_mode = "RGB"
        scene.render.image_settings.quality = quality
        img.filepath_raw = out_path
        img.file_format = "JPEG"
        img.save()
    finally:
        bpy.data.images.remove(img)


def main():
    with open(MANIFEST_FILE, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    manifest_tiles = {t["key"]: t for t in manifest["tiles"]}
    sources, outer_meta = discover_color_sources()

    print(f"Found {len(sources)} unique full-color DOP20 blocks across {len(outer_meta)} archives:")
    for s in sources:
        print(
            f"  - {s['inner_name']} (E {int(s['e_min'])}..{int(s['e_min']+s['span_m'])}, "
            f"N {int(s['n_min'])}..{int(s['n_min']+s['span_m'])}, {s['year']} {s['kind'].upper()})"
        )

    # Accumulate output 512x512 RGB canvases + binary coverage masks per overlapping manifest tile
    tile_canvases = {}  # key -> (rgb_f32[512,512,3], mask_bool[512,512])

    tmp_dir = tempfile.mkdtemp(prefix="gera_dop20_")
    try:
        for idx, src in enumerate(sources):
            print(f"[{idx+1}/{len(sources)}] Extracting & slicing {src['inner_name']}...")
            with zipfile.ZipFile(src["outer_zip"], "r") as oz:
                inner_bytes = oz.read(src["inner_name"])

            with zipfile.ZipFile(io.BytesIO(inner_bytes), "r") as iz:
                tif_name = next((n for n in iz.namelist() if n.lower().endswith(".tif")), None)
                tfw_name = next((n for n in iz.namelist() if n.lower().endswith(".tfw")), None)
                if not tif_name or not tfw_name:
                    print(f"  Skipping {src['inner_name']}: missing .tif or .tfw")
                    continue
                tfw_text = iz.read(tfw_name).decode("utf-8", errors="replace")
                px_e, px_n, orig_e, orig_n = parse_tfw(tfw_text)

                tif_tmp = os.path.join(tmp_dir, "current.tif")
                with iz.open(tif_name) as zf, open(tif_tmp, "wb") as out_f:
                    shutil.copyfileobj(zf, out_f)

            rgb_u8 = load_geotiff_as_rgb_u8(tif_tmp)
            os.remove(tif_tmp)

            src_h, src_w, _ = rgb_u8.shape
            west_e = orig_e - 0.5 * px_e
            north_n = orig_n - 0.5 * px_n  # px_n is negative (-0.20)
            east_e = west_e + src_w * px_e
            south_n = north_n + src_h * px_n

            # Pre-downsample 5x5 -> 1.0 m/px anti-aliased block average (super sharp, eliminates aliasing!)
            factor = 5
            if src_h % factor == 0 and src_w % factor == 0:
                ds_h = src_h // factor
                ds_w = src_w // factor
                rgb_ds = (
                    rgb_u8.reshape(ds_h, factor, ds_w, factor, 3)
                    .mean(axis=(1, 3), dtype=np.float32)
                    / 255.0
                )
                eff_px_e = px_e * factor
                eff_px_n = abs(px_n) * factor
            else:
                rgb_ds = rgb_u8.astype(np.float32) / 255.0
                ds_h, ds_w = src_h, src_w
                eff_px_e = px_e
                eff_px_n = abs(px_n)

            # Determine all overlapping 500 m manifest tiles
            min_tx = math.floor((west_e - ORIGIN_E) / TILE_SIZE)
            max_tx = math.floor((east_e - 1e-3 - ORIGIN_E) / TILE_SIZE)
            min_tz = math.floor((south_n - ORIGIN_N) / TILE_SIZE)
            max_tz = math.floor((north_n - 1e-3 - ORIGIN_N) / TILE_SIZE)

            # Precompute pixel center coordinates in [0..500)
            rel_coords = (np.arange(OUT_RES, dtype=np.float64) + 0.5) * (TILE_SIZE / OUT_RES)

            for tz in range(min_tz, max_tz + 1):
                tile_min_n = ORIGIN_N + tz * TILE_SIZE
                tile_n = tile_min_n + rel_coords  # row 0 = south, row 511 = north
                valid_r = (tile_n >= south_n) & (tile_n < north_n)
                if not np.any(valid_r):
                    continue
                r_idx = np.nonzero(valid_r)[0]
                src_r = np.clip(
                    np.floor((tile_n[r_idx] - south_n) / eff_px_n).astype(np.int32),
                    0,
                    ds_h - 1,
                )

                for tx in range(min_tx, max_tx + 1):
                    key = f"{tx}_{tz}"
                    if key not in manifest_tiles:
                        continue
                    tile_min_e = ORIGIN_E + tx * TILE_SIZE
                    tile_e = tile_min_e + rel_coords  # col 0 = west, col 511 = east
                    valid_c = (tile_e >= west_e) & (tile_e < east_e)
                    if not np.any(valid_c):
                        continue
                    c_idx = np.nonzero(valid_c)[0]
                    src_c = np.clip(
                        np.floor((tile_e[c_idx] - west_e) / eff_px_e).astype(np.int32),
                        0,
                        ds_w - 1,
                    )

                    if key not in tile_canvases:
                        existing_jpg = os.path.join(ORTHO_OUT_DIR, f"ortho_{key}.jpg")
                        if os.path.exists(existing_jpg):
                            canvas = load_existing_jpeg_as_rgb_f32(existing_jpg)
                            # Existing tile already had real pixels; mark covered so new tiles fill or refine seamlessly
                            mask = np.ones((OUT_RES, OUT_RES), dtype=bool)
                        else:
                            canvas = np.empty((OUT_RES, OUT_RES, 3), dtype=np.float32)
                            canvas[:, :, :] = FALLBACK_RGB
                            mask = np.zeros((OUT_RES, OUT_RES), dtype=bool)
                        tile_canvases[key] = (canvas, mask)

                    canvas, mask = tile_canvases[key]
                    canvas[np.ix_(r_idx, c_idx)] = rgb_ds[np.ix_(src_r, src_c)]
                    mask[np.ix_(r_idx, c_idx)] = True
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    # Incremental merge: preserve all previously generated ortho_*.jpg tiles and write/update newly covered tiles!
    os.makedirs(ORTHO_OUT_DIR, exist_ok=True)

    written_tiles = 0
    ortho_meta_by_key = {}

    for key, (canvas, mask) in sorted(tile_canvases.items()):
        coverage = float(mask.mean())
        if coverage < 0.15:
            continue
        filename = f"ortho_{key}.jpg"
        out_path = os.path.join(ORTHO_OUT_DIR, filename)
        save_rgb_f32_as_jpeg(canvas, out_path, quality=84)
        size_bytes = os.path.getsize(out_path)
        written_tiles += 1
        ortho_meta_by_key[key] = {
            "orthoUrl": f"./data/ortho/{filename}",
            "orthoCoverage": round(coverage, 3),
            "bytes": size_bytes,
        }

    # Update gera_tile_manifest.json keeping ALL valid ortho JPEGs on disk
    linked = 0
    total_bytes = 0
    for t in manifest["tiles"]:
        key = t["key"]
        om = ortho_meta_by_key.get(key)
        existing_file = os.path.join(ORTHO_OUT_DIR, f"ortho_{key}.jpg")
        if om:
            t["orthoUrl"] = om["orthoUrl"]
            t["orthoCoverage"] = om["orthoCoverage"]
            total_bytes += om["bytes"]
            linked += 1
        elif os.path.exists(existing_file):
            t["orthoUrl"] = f"./data/ortho/ortho_{key}.jpg"
            t["orthoCoverage"] = t.get("orthoCoverage", 1.0)
            total_bytes += os.path.getsize(existing_file)
            linked += 1
        else:
            t.pop("orthoUrl", None)
            t.pop("orthoCoverage", None)

    manifest["orthoStats"] = {
        "source": "TLBG Thüringen DOP20 Aerial Orthophotos (2024–2025 RGBI + 2008 RGB, © GDI-Th, CC BY 4.0)",
        "orthoTileCount": linked,
        "resolutionPx": OUT_RES,
        "totalOrthoBytes": total_bytes,
    }

    with open(MANIFEST_FILE, "w", encoding="utf-8") as f:
        json.dump(manifest, f, separators=(",", ":"))

    os.makedirs(os.path.dirname(SUMMARY_OUT_FILE), exist_ok=True)
    with open(SUMMARY_OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(
            {
                "sourceArchives": outer_meta,
                "colorBlocksProcessed": [
                    {
                        "innerName": s["inner_name"],
                        "year": s["year"],
                        "kind": s["kind"],
                        "eMin": s["e_min"],
                        "nMin": s["n_min"],
                        "spanM": s["span_m"],
                    }
                    for s in sources
                ],
                "writtenTiles": written_tiles,
                "linkedManifestTiles": linked,
                "totalBytes": total_bytes,
                "geraArcadenTileCovered": "-1_-1" in ortho_meta_by_key,
            },
            f,
            indent=2,
        )

    print("\n--- M10 Official Thuringia DOP20 Aerial Orthophoto Summary ---")
    print(f"Ortho JPEG tiles written: {written_tiles} (linked to manifest: {linked})")
    print(f"Total static size:        {total_bytes / (1024 * 1024):.2f} MB (avg {total_bytes / max(1, written_tiles) / 1024:.1f} kB/tile)")
    print(f"Gera Arcaden (-1_-1):     {'COVERED' if '-1_-1' in ortho_meta_by_key else 'NOT COVERED'}")


if __name__ == "__main__":
    main()
