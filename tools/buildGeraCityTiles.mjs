import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable Milestone M6 full-city tile partitioning pipeline.
 * Reads all 5 untouched OSM extracts from data/raw/osm/2026-12-18/,
 * reprojects via EPSG:4326 -> EPSG:25832 -> Local Gera Meters (E=716600, N=5641000),
 * deduplicates features across strips, partitions into configurable 500 m x 500 m static
 * tile JSON files under public/data/tiles/, computes coarse LOD 1 silhouette blocks,
 * extracts the official Gera municipal boundary (AGS 16052000), and writes
 * public/data/gera_tile_manifest.json.
 */

const RAW_DIR = path.resolve('data/raw/osm/2026-12-18');
const TILES_OUT_DIR = path.resolve('public/data/tiles');
const MANIFEST_OUT_FILE = path.resolve('public/data/gera_tile_manifest.json');
const PROCESSED_SUMMARY_FILE = path.resolve('data/processed/gera_tile_manifest_m6.json');

const TILE_SIZE_METERS = 500;

const RAW_FILES = [
  'gera_boundary_and_water.json',
  'gera_urban_strip1_south_lusan_zwoetzen.json',
  'gera_urban_strip2_mid_south_debschwitz.json',
  'gera_urban_strip3_central_untermhaus.json',
  'gera_urban_strip4_north_bieblach_tinz.json',
];

const ORIGIN = {
  epsg: 'EPSG:25832',
  name: 'Central Gera Anchor (Heinrichstraße / Hauptbahnhof / Theater)',
  eastingMeters: 716600,
  northingMeters: 5641000,
  elevationMeters: 0,
};

const GRS80_A = 6378137.0;
const GRS80_F = 1 / 298.257222101;
const GRS80_E = Math.sqrt(GRS80_F * (2 - GRS80_F));
const UTM32_LON0 = 9.0;
const UTM_K0 = 0.9996;
const UTM_FE = 500000.0;
const N = GRS80_F / (2 - GRS80_F);
const N2 = N * N;
const N3 = N2 * N;
const N4 = N2 * N2;
const MERIDION_A = (GRS80_A / (1 + N)) * (1 + N2 / 4 + N4 / 64);
const ALPHA = [
  0,
  (1 / 2) * N - (2 / 3) * N2 + (5 / 16) * N3 + (41 / 180) * N4,
  (13 / 48) * N2 - (3 / 5) * N3 + (557 / 1440) * N4,
  (61 / 240) * N3 - (103 / 140) * N4,
  (49561 / 161280) * N4,
];
const DEG_TO_RAD = Math.PI / 180;

function roundDec(v) {
  return Math.round(v * 10) / 10; // 10 cm precision keeps 20,000+ buildings compact for browser streaming
}

function wgs84ToLocal(latDeg, lonDeg) {
  const phi = latDeg * DEG_TO_RAD;
  const dLambda = (lonDeg - UTM32_LON0) * DEG_TO_RAD;
  const tau = Math.tan(phi);
  const sigma = Math.sinh(GRS80_E * Math.atanh((GRS80_E * tau) / Math.hypot(1, tau)));
  const tauPrime = tau * Math.hypot(1, sigma) - sigma * Math.hypot(1, tau);
  const xiPrime = Math.atan2(tauPrime, Math.cos(dLambda));
  const etaPrime = Math.asinh(Math.sin(dLambda) / Math.hypot(tauPrime, Math.cos(dLambda)));

  let xi = xiPrime;
  let eta = etaPrime;
  for (let j = 1; j <= 4; j++) {
    xi += ALPHA[j] * Math.sin(2 * j * xiPrime) * Math.cosh(2 * j * etaPrime);
    eta += ALPHA[j] * Math.cos(2 * j * xiPrime) * Math.sinh(2 * j * etaPrime);
  }

  return {
    x: roundDec(UTM_FE + UTM_K0 * MERIDION_A * eta - ORIGIN.eastingMeters),
    z: roundDec(UTM_K0 * MERIDION_A * xi - ORIGIN.northingMeters),
  };
}

function cleanClosedRing(nodeIds, nodeMap) {
  const pts = [];
  for (const id of nodeIds) {
    const n = nodeMap.get(id);
    if (!n) continue;
    const local = wgs84ToLocal(n.lat, n.lon);
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(local.x - prev.x, local.z - prev.z) > 0.25) {
      pts.push(local);
    }
  }
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) <= 0.25) pts.pop();
  }
  if (pts.length < 3) return null;

  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area2 += a.x * b.z - b.x * a.z;
  }
  if (Math.abs(area2) * 0.5 < 6) return null;
  if (area2 < 0) pts.reverse();

  const flat = [];
  let sx = 0;
  let sz = 0;
  for (const p of pts) {
    flat.push(p.x, p.z);
    sx += p.x;
    sz += p.z;
  }
  return { flat, cx: sx / pts.length, cz: sz / pts.length };
}

function cleanPolyline(nodeIds, nodeMap, minSpacing = 0.5) {
  const flat = [];
  let prev = null;
  let sx = 0;
  let sz = 0;
  let count = 0;
  for (const id of nodeIds) {
    const n = nodeMap.get(id);
    if (!n) continue;
    const local = wgs84ToLocal(n.lat, n.lon);
    if (!prev || Math.hypot(local.x - prev.x, local.z - prev.z) > minSpacing) {
      flat.push(local.x, local.z);
      prev = local;
      sx += local.x;
      sz += local.z;
      count++;
    }
  }
  if (count < 2) return null;
  return { flat, cx: sx / count, cz: sz / count };
}

function parseMeters(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.trim().match(/^(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const val = Number.parseFloat(match[1]);
  return Number.isFinite(val) && val >= 2 && val <= 120 ? val : null;
}

function classifyBuilding(tags) {
  const b = (tags.building || 'yes').toLowerCase();
  const amenity = (tags.amenity || '').toLowerCase();
  const name = tags.name || '';

  let category = 'residential';
  if (
    b === 'church' ||
    b === 'cathedral' ||
    b === 'train_station' ||
    b === 'civic' ||
    b === 'public' ||
    amenity === 'theatre' ||
    amenity === 'place_of_worship' ||
    /Hauptbahnhof|Theater|Kirche|Kongresszentrum|Rathaus|Schloss/i.test(name)
  ) {
    category = 'landmark';
  } else if (['commercial', 'retail', 'office', 'hotel', 'supermarket', 'industrial', 'warehouse'].includes(b)) {
    category = 'commercial';
  } else if (['school', 'university', 'hospital', 'kindergarten', 'government'].includes(b)) {
    category = 'civic';
  } else if (['garage', 'garages', 'shed', 'roof', 'kiosk', 'carport', 'parking', 'greenhouse'].includes(b)) {
    category = 'auxiliary';
  }

  let heightMeters = parseMeters(tags.height);
  if (heightMeters === null) {
    const levels = parseMeters(tags['building:levels']);
    if (levels !== null && levels >= 1 && levels <= 25) {
      heightMeters = roundDec(levels * 3.3 + 1.2);
    } else if (b === 'church' || amenity === 'place_of_worship') {
      heightMeters = 22;
    } else if (category === 'landmark') {
      heightMeters = 14.5;
    } else if (category === 'commercial' || category === 'civic') {
      heightMeters = 12.5;
    } else if (category === 'auxiliary') {
      heightMeters = 3.5;
    } else {
      heightMeters = 9.5;
    }
  }

  const roofShape = (tags['roof:shape'] || '').toLowerCase();
  let roofStyle = 'terracotta';
  if (roofShape === 'flat' || category === 'auxiliary' || b === 'industrial' || b === 'warehouse') {
    roofStyle = 'flat';
  } else if (category === 'landmark' || category === 'commercial' || category === 'civic') {
    roofStyle = 'slate';
  }

  return { category, heightMeters: roundDec(heightMeters), roofStyle };
}

function classifyRoad(tags) {
  const hw = (tags.highway || '').toLowerCase();
  if (['primary', 'primary_link', 'trunk', 'secondary', 'secondary_link'].includes(hw)) {
    return { category: 'arterial', widthMeters: 9.5 };
  }
  if (['tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street'].includes(hw)) {
    return { category: 'local', widthMeters: 6.5 };
  }
  if (hw === 'pedestrian') return { category: 'pedestrian', widthMeters: 5.5 };
  if (hw === 'service') return { category: 'local', widthMeters: 4.0 };
  if (['footway', 'cycleway'].includes(hw)) return { category: 'footway', widthMeters: 2.2 };
  return null;
}

function classifyArea(tags) {
  const leisure = (tags.leisure || '').toLowerCase();
  const landuse = (tags.landuse || '').toLowerCase();
  const natural = (tags.natural || '').toLowerCase();
  const highway = (tags.highway || '').toLowerCase();
  if (natural === 'water') return 'water';
  if (
    ['park', 'garden', 'pitch'].includes(leisure) ||
    ['grass', 'forest', 'meadow', 'recreation_ground', 'cemetery'].includes(landuse) ||
    natural === 'wood'
  ) {
    return 'park';
  }
  if (landuse === 'plaza' || (highway === 'pedestrian' && tags.area === 'yes')) return 'plaza';
  return null;
}

function ensureTile(tilesMap, tx, tz) {
  const key = `${tx}_${tz}`;
  let tile = tilesMap.get(key);
  if (!tile) {
    tile = {
      key,
      tx,
      tz,
      bounds: {
        minX: tx * TILE_SIZE_METERS,
        maxX: (tx + 1) * TILE_SIZE_METERS,
        minZ: tz * TILE_SIZE_METERS,
        maxZ: (tz + 1) * TILE_SIZE_METERS,
      },
      buildings: [],
      roads: [],
      areas: [],
      waterways: [],
    };
    tilesMap.set(key, tile);
  }
  return tile;
}

async function main() {
  const tilesMap = new Map();
  const seenWayIds = new Set();
  const municipalBoundarySegments = [];
  const sourceHashes = {};

  let totalBuildings = 0;
  let totalRoads = 0;
  let totalAreas = 0;
  let totalWaterways = 0;

  for (const filename of RAW_FILES) {
    const filePath = path.join(RAW_DIR, filename);
    const rawText = await readFile(filePath, 'utf8');
    sourceHashes[filename] = createHash('sha256').update(rawText, 'utf8').digest('hex');
    const raw = JSON.parse(rawText);

    const nodeMap = new Map();
    const wayMap = new Map();
    for (const el of raw.elements) {
      if (el.type === 'node') nodeMap.set(el.id, el);
      else if (el.type === 'way') wayMap.set(el.id, el);
    }

    // Extract official Gera municipal boundary (AGS 16052000) from boundary file
    if (filename === 'gera_boundary_and_water.json') {
      const boundaryRel = raw.elements.find(
        (e) => e.type === 'relation' && e.tags?.['de:amtlicher_gemeindeschluessel'] === '16052000',
      );
      if (boundaryRel && Array.isArray(boundaryRel.members)) {
        for (const m of boundaryRel.members) {
          if (m.type === 'way' && m.role === 'outer') {
            const w = wayMap.get(m.ref);
            if (!w) continue;
            const poly = cleanPolyline(w.nodes, nodeMap, 25);
            if (poly) municipalBoundarySegments.push(poly.flat);
          }
        }
      }
    }

    for (const el of raw.elements) {
      if (el.type !== 'way' || !el.tags || !Array.isArray(el.nodes)) continue;
      if (seenWayIds.has(el.id)) continue;
      seenWayIds.add(el.id);

      const tags = el.tags;

      // 1. Buildings
      if (tags.building && tags.building !== 'no') {
        const ring = cleanClosedRing(el.nodes, nodeMap);
        if (!ring) continue;
        const tx = Math.floor(ring.cx / TILE_SIZE_METERS);
        const tz = Math.floor(ring.cz / TILE_SIZE_METERS);
        const info = classifyBuilding(tags);
        ensureTile(tilesMap, tx, tz).buildings.push({
          id: `b_${el.id}`,
          ring: ring.flat,
          h: info.heightMeters,
          c: info.category,
          r: info.roofStyle,
        });
        totalBuildings++;
        continue;
      }

      // 2. White Elster river / canals
      if (tags.waterway === 'river' || tags.waterway === 'canal') {
        const poly = cleanPolyline(el.nodes, nodeMap, 2.0);
        if (!poly) continue;
        const tx = Math.floor(poly.cx / TILE_SIZE_METERS);
        const tz = Math.floor(poly.cz / TILE_SIZE_METERS);
        ensureTile(tilesMap, tx, tz).waterways.push({
          id: `w_${el.id}`,
          points: poly.flat,
          widthMeters: tags.waterway === 'river' ? 22 : 10,
        });
        totalWaterways++;
        continue;
      }

      // 3. Parks, water polygons, plazas
      const areaCat = classifyArea(tags);
      if (areaCat) {
        const ring = cleanClosedRing(el.nodes, nodeMap);
        if (ring) {
          const tx = Math.floor(ring.cx / TILE_SIZE_METERS);
          const tz = Math.floor(ring.cz / TILE_SIZE_METERS);
          ensureTile(tilesMap, tx, tz).areas.push({
            id: `a_${el.id}`,
            ring: ring.flat,
            c: areaCat,
          });
          totalAreas++;
        }
        if (tags.area === 'yes') continue;
      }

      // 4. Roads & footpaths
      if (tags.highway) {
        const roadInfo = classifyRoad(tags);
        if (!roadInfo) continue;
        const poly = cleanPolyline(el.nodes, nodeMap, 0.8);
        if (!poly) continue;
        const tx = Math.floor(poly.cx / TILE_SIZE_METERS);
        const tz = Math.floor(poly.cz / TILE_SIZE_METERS);
        ensureTile(tilesMap, tx, tz).roads.push({
          id: `r_${el.id}`,
          points: poly.flat,
          w: roadInfo.widthMeters,
          c: roadInfo.category,
        });
        totalRoads++;
      }
    }
  }

  // Write individual 500 m x 500 m static tile files & build compact manifest with LOD 1 silhouette blocks
  await rm(TILES_OUT_DIR, { recursive: true, force: true });
  await mkdir(TILES_OUT_DIR, { recursive: true });
  await mkdir(path.dirname(PROCESSED_SUMMARY_FILE), { recursive: true });

  const manifestTiles = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let totalTileBytes = 0;

  for (const tile of tilesMap.values()) {
    if (
      tile.buildings.length === 0 &&
      tile.roads.length === 0 &&
      tile.areas.length === 0 &&
      tile.waterways.length === 0
    ) {
      continue;
    }

    const tileFileName = `tile_${tile.key}.json`;
    const tileFilePath = path.join(TILES_OUT_DIR, tileFileName);
    const tileJson = JSON.stringify(tile);
    const byteSize = Buffer.byteLength(tileJson, 'utf8');
    await writeFile(tileFilePath, tileJson, 'utf8');
    totalTileBytes += byteSize;

    // Build coarse LOD 1 silhouette summary (up to 4x4 = 125 m cells inside the 500 m tile)
    const lod1Cells = new Map();
    for (const b of tile.buildings) {
      const cx = b.ring[0];
      const cz = b.ring[1];
      const cellX = Math.floor((cx - tile.bounds.minX) / 125);
      const cellZ = Math.floor((cz - tile.bounds.minZ) / 125);
      const cKey = `${cellX}_${cellZ}`;
      let cell = lod1Cells.get(cKey);
      if (!cell) {
        cell = { cellX, cellZ, count: 0, sumH: 0 };
        lod1Cells.set(cKey, cell);
      }
      cell.count++;
      cell.sumH += b.h;
    }

    const lod1Blocks = [];
    for (const c of lod1Cells.values()) {
      if (c.count < 2) continue;
      lod1Blocks.push({
        x: roundDec(tile.bounds.minX + (c.cellX + 0.5) * 125),
        z: roundDec(tile.bounds.minZ + (c.cellZ + 0.5) * 125),
        w: 96,
        d: 96,
        h: roundDec(Math.max(5, Math.min(20, c.sumH / c.count))),
      });
    }

    manifestTiles.push({
      key: tile.key,
      tx: tile.tx,
      tz: tile.tz,
      url: `./data/tiles/${tileFileName}`,
      byteSize,
      buildingCount: tile.buildings.length,
      roadCount: tile.roads.length,
      areaCount: tile.areas.length,
      waterwayCount: tile.waterways.length,
      lod1Blocks,
    });

    if (tile.bounds.minX < minX) minX = tile.bounds.minX;
    if (tile.bounds.maxX > maxX) maxX = tile.bounds.maxX;
    if (tile.bounds.minZ < minZ) minZ = tile.bounds.minZ;
    if (tile.bounds.maxZ > maxZ) maxZ = tile.bounds.maxZ;
  }

  manifestTiles.sort((a, b) => (a.tx !== b.tx ? a.tx - b.tx : a.tz - b.tz));

  // Derive exact Gera district quick-jump coordinates directly from verified M5 tram stops
  const tracksRaw = JSON.parse(await readFile(path.resolve('public/data/gera_tracks_m5.json'), 'utf8'));
  const findStopCoords = (needle, fallbackLat, fallbackLon) => {
    const match = tracksRaw.stops.find((s) => s.name.toLowerCase().includes(needle.toLowerCase()));
    return match ? { x: roundDec(match.x), z: roundDec(match.z) } : wgs84ToLocal(fallbackLat, fallbackLon);
  };

  const districts = [
    { id: 'dist_bieblach', name: 'Bieblach-Ost', ...findStopCoords('Bieblach-Ost', 50.9078, 12.1045) },
    { id: 'dist_untermhaus', name: 'Untermhaus', ...findStopCoords('Untermhaus', 50.8922, 12.0638) },
    { id: 'dist_hbf', name: 'Hauptbahnhof', ...findStopCoords('Hauptbahnhof/Theater', 50.8833, 12.0779) },
    { id: 'dist_heinrich', name: 'Heinrichstraße', ...findStopCoords('Heinrichstraße', 50.8759, 12.0795) },
    { id: 'dist_zwoetzen', name: 'Zwötzen', ...findStopCoords('Bahnhof Zwötzen', 50.8482, 12.0915) },
    { id: 'dist_lusan', name: 'Lusan / Zeulsdorf', ...findStopCoords('Lusan/Zeulsdorf', 50.8385, 12.0615) },
  ];

  const manifest = {
    schemaVersion: 1,
    datasetId: 'gera-tiled-city-m6',
    attribution: '© OpenStreetMap contributors (ODbL 1.0)',
    sourceDate: '2026-12-18',
    sourceHashes,
    origin: ORIGIN,
    tileSizeMeters: TILE_SIZE_METERS,
    bounds: { minX, maxX, minZ, maxZ },
    stats: {
      tileCount: manifestTiles.length,
      totalBuildings,
      totalRoads,
      totalAreas,
      totalWaterways,
      totalTileBytes,
      boundarySegments: municipalBoundarySegments.length,
    },
    districts,
    municipalBoundary: municipalBoundarySegments,
    tiles: manifestTiles,
  };

  const manifestJson = JSON.stringify(manifest);
  await writeFile(MANIFEST_OUT_FILE, manifestJson, 'utf8');
  await writeFile(PROCESSED_SUMMARY_FILE, JSON.stringify({ ...manifest, municipalBoundary: `[${municipalBoundarySegments.length} segments]` }, null, 2), 'utf8');

  console.log('--- M6 Full Gera 500 m Spatial Tile Pipeline Summary ---');
  console.log(`Manifest:          ${MANIFEST_OUT_FILE} (${(Buffer.byteLength(manifestJson, 'utf8') / 1024).toFixed(1)} kB)`);
  console.log(`Tiles written:     ${manifestTiles.length} (total ${(totalTileBytes / 1024 / 1024).toFixed(2)} MB across all tiles, avg ${(totalTileBytes / manifestTiles.length / 1024).toFixed(1)} kB/tile)`);
  console.log(`Buildings:         ${totalBuildings}`);
  console.log(`Roads/Paths:       ${totalRoads}`);
  console.log(`Parks/Areas:       ${totalAreas}`);
  console.log(`Waterways (River): ${totalWaterways}`);
  console.log(`Boundary segments: ${municipalBoundarySegments.length}`);
  console.log(`Tile Bounds (m):   X [${minX}, ${maxX}] x Z [${minZ}, ${maxZ}]`);
}

main().catch((err) => {
  console.error('Failed to partition Gera city tiles:', err);
  process.exit(1);
});
