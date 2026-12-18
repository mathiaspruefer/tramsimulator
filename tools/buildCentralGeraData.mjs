import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable offline geodata processor for Milestone M2 (Central Gera).
 * Reads untouched raw OSM JSON from data/raw/osm/2026-12-18/central_gera_overpass.json,
 * projects EPSG:4326 -> EPSG:25832 -> Local Gera Meters (matching src/world/coordinateConverter.ts),
 * cleans geometry, and exports compact web-ready JSON to data/processed/ and public/data/.
 */

const RAW_FILE = path.resolve('data/raw/osm/2026-12-18/central_gera_overpass.json');
const PROCESSED_FILE = path.resolve('data/processed/central_gera_m2.json');
const PUBLIC_FILE = path.resolve('public/data/central_gera_m2.json');

// Must remain identical to GERA_LOCAL_ORIGIN in src/world/coordinateConverter.ts
const ORIGIN = {
  epsg: 'EPSG:25832',
  name: 'Central Gera Anchor (Heinrichstraße / Hauptbahnhof / Theater)',
  eastingMeters: 716600,
  northingMeters: 5641000,
  elevationMeters: 0,
};

// GRS80 / ETRS89 UTM Zone 32N Krüger-Karney constants (identical to coordinateConverter.ts)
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

  const easting = UTM_FE + UTM_K0 * MERIDION_A * eta;
  const northing = UTM_K0 * MERIDION_A * xi;

  return {
    x: roundCm(easting - ORIGIN.eastingMeters),
    z: roundCm(northing - ORIGIN.northingMeters),
  };
}

function roundCm(value) {
  return Math.round(value * 100) / 100;
}

function cleanClosedRing(nodeIds, nodeMap) {
  const pts = [];
  for (const id of nodeIds) {
    const n = nodeMap.get(id);
    if (!n) continue;
    const local = wgs84ToLocal(n.lat, n.lon);
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(local.x - prev.x, local.z - prev.z) > 0.05) {
      pts.push(local);
    }
  }
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) <= 0.05) {
      pts.pop();
    }
  }
  if (pts.length < 3) return null;

  // Ensure positive signed area (CCW in XZ) and skip degenerate slivers (< 4 m^2)
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area2 += a.x * b.z - b.x * a.z;
  }
  if (Math.abs(area2) * 0.5 < 4) return null;
  if (area2 < 0) pts.reverse();

  const flat = [];
  for (const p of pts) {
    flat.push(p.x, p.z);
  }
  return flat;
}

function cleanPolyline(nodeIds, nodeMap) {
  const flat = [];
  let prev = null;
  for (const id of nodeIds) {
    const n = nodeMap.get(id);
    if (!n) continue;
    const local = wgs84ToLocal(n.lat, n.lon);
    if (!prev || Math.hypot(local.x - prev.x, local.z - prev.z) > 0.2) {
      flat.push(local.x, local.z);
      prev = local;
    }
  }
  return flat.length >= 4 ? flat : null;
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
    /Hauptbahnhof|Theater|Kirche|Kongresszentrum/i.test(name)
  ) {
    category = 'landmark';
  } else if (['commercial', 'retail', 'office', 'hotel', 'supermarket'].includes(b)) {
    category = 'commercial';
  } else if (['school', 'university', 'hospital', 'kindergarten', 'government'].includes(b)) {
    category = 'civic';
  } else if (['garage', 'garages', 'shed', 'roof', 'kiosk', 'carport', 'parking'].includes(b)) {
    category = 'auxiliary';
  }

  let heightMeters = parseMeters(tags.height);
  let heightSource = 'osm_height';

  if (heightMeters === null) {
    const levels = parseMeters(tags['building:levels']);
    if (levels !== null && levels >= 1 && levels <= 25) {
      heightMeters = roundCm(levels * 3.3 + 1.2);
      heightSource = 'osm_levels';
    } else {
      heightSource = 'default_estimate';
      if (b === 'church' || amenity === 'place_of_worship') heightMeters = 22;
      else if (category === 'landmark') heightMeters = 14.5;
      else if (category === 'commercial' || category === 'civic') heightMeters = 13.5;
      else if (category === 'auxiliary') heightMeters = 3.6;
      else heightMeters = 10.5;
    }
  }

  const roofShape = (tags['roof:shape'] || '').toLowerCase();
  let roofStyle = 'terracotta';
  if (roofShape === 'flat' || category === 'auxiliary' || b === 'parking') {
    roofStyle = 'flat';
  } else if (category === 'landmark' || category === 'commercial' || category === 'civic') {
    roofStyle = 'slate';
  }

  return { category, heightMeters: roundCm(heightMeters), heightSource, roofStyle };
}

function classifyRoad(tags) {
  const hw = (tags.highway || '').toLowerCase();
  if (['primary', 'primary_link', 'trunk', 'secondary', 'secondary_link'].includes(hw)) {
    return { category: 'arterial', widthMeters: 9.5 };
  }
  if (['tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street'].includes(hw)) {
    return { category: 'local', widthMeters: 6.5 };
  }
  if (['pedestrian'].includes(hw)) {
    return { category: 'pedestrian', widthMeters: 5.5 };
  }
  if (['service', 'track'].includes(hw)) {
    return { category: 'local', widthMeters: 4.0 };
  }
  if (['footway', 'path', 'cycleway', 'steps'].includes(hw)) {
    return { category: 'footway', widthMeters: 2.2 };
  }
  return null;
}

function classifyArea(tags) {
  const leisure = (tags.leisure || '').toLowerCase();
  const landuse = (tags.landuse || '').toLowerCase();
  const natural = (tags.natural || '').toLowerCase();
  const highway = (tags.highway || '').toLowerCase();

  if (natural === 'water') {
    return 'water';
  }
  if (
    ['park', 'garden', 'pitch', 'playground'].includes(leisure) ||
    ['grass', 'forest', 'meadow', 'recreation_ground', 'village_green', 'cemetery'].includes(landuse) ||
    natural === 'wood'
  ) {
    return 'park';
  }
  if (landuse === 'plaza' || (highway === 'pedestrian' && tags.area === 'yes')) {
    return 'plaza';
  }
  return null;
}

function ringCentroid(flat) {
  let sx = 0;
  let sz = 0;
  const count = flat.length / 2;
  for (let i = 0; i < flat.length; i += 2) {
    sx += flat[i];
    sz += flat[i + 1];
  }
  return { x: roundCm(sx / count), z: roundCm(sz / count) };
}

async function main() {
  const rawText = await readFile(RAW_FILE, 'utf8');
  const sourceSha256 = createHash('sha256').update(rawText, 'utf8').digest('hex');
  const raw = JSON.parse(rawText);

  const nodeMap = new Map();
  for (const el of raw.elements) {
    if (el.type === 'node') {
      nodeMap.set(el.id, el);
    }
  }

  // Clip acceptance window centered around our fetched central Gera bbox
  const clipBounds = { minX: -720, maxX: 720, minZ: -640, maxZ: 640 };
  const inClip = (flat) => {
    for (let i = 0; i < flat.length; i += 2) {
      const x = flat[i];
      const z = flat[i + 1];
      if (x >= clipBounds.minX && x <= clipBounds.maxX && z >= clipBounds.minZ && z <= clipBounds.maxZ) {
        return true;
      }
    }
    return false;
  };

  const buildings = [];
  const roads = [];
  const areas = [];
  const landmarkMap = new Map();

  let heightFromOsm = 0;
  let heightFromLevels = 0;
  let heightFromDefault = 0;

  for (const el of raw.elements) {
    if (el.type !== 'way' || !el.tags || !Array.isArray(el.nodes)) continue;
    const tags = el.tags;

    if (tags.building && tags.building !== 'no') {
      const ring = cleanClosedRing(el.nodes, nodeMap);
      if (ring && inClip(ring)) {
        const info = classifyBuilding(tags);
        if (info.heightSource === 'osm_height') heightFromOsm++;
        else if (info.heightSource === 'osm_levels') heightFromLevels++;
        else heightFromDefault++;

        const entry = {
          id: `osm_way_${el.id}`,
          ring,
          heightMeters: info.heightMeters,
          heightSource: info.heightSource,
          category: info.category,
          roofStyle: info.roofStyle,
        };
        if (tags.name) {
          entry.name = tags.name;
          if (/Hauptbahnhof Gera|^Theater$|St\. Johanniskirche Gera|Kultur- und Kongresszentrum Gera/i.test(tags.name)) {
            const c = ringCentroid(ring);
            landmarkMap.set(tags.name, {
              id: `landmark_way_${el.id}`,
              name: tags.name,
              x: c.x,
              z: c.z,
              osmRef: `way/${el.id}`,
            });
          }
        }
        buildings.push(entry);
      }
      continue;
    }

    const areaCat = classifyArea(tags);
    if (areaCat) {
      const ring = cleanClosedRing(el.nodes, nodeMap);
      if (ring && inClip(ring)) {
        areas.push({
          id: `osm_area_${el.id}`,
          ring,
          category: areaCat,
        });
      }
      if (tags.area === 'yes') {
        continue;
      }
    }

    if (tags.highway) {
      const roadInfo = classifyRoad(tags);
      if (roadInfo) {
        const points = cleanPolyline(el.nodes, nodeMap);
        if (points && inClip(points)) {
          const entry = {
            id: `osm_road_${el.id}`,
            points,
            widthMeters: roadInfo.widthMeters,
            category: roadInfo.category,
          };
          if (tags.name) {
            entry.name = tags.name;
          }
          roads.push(entry);
        }
      }
    }
  }

  // Add verified central Gera interchange landmark pins directly from OSM stop nodes
  for (const el of raw.elements) {
    if (el.type !== 'node' || !el.tags?.name) continue;
    if (el.id === 2273730257) {
      const p = wgs84ToLocal(el.lat, el.lon);
      landmarkMap.set('Heinrichstraße', {
        id: 'landmark_node_2273730257',
        name: 'Heinrichstraße (Central Interchange)',
        x: p.x,
        z: p.z,
        osmRef: 'node/2273730257',
      });
    } else if (el.id === 413333365) {
      const p = wgs84ToLocal(el.lat, el.lon);
      landmarkMap.set('Sorge/Markt', {
        id: 'landmark_node_413333365',
        name: 'Sorge / Markt',
        x: p.x,
        z: p.z,
        osmRef: 'node/413333365',
      });
    }
  }

  const dataset = {
    schemaVersion: 1,
    datasetId: 'central-gera-m2',
    attribution: '© OpenStreetMap contributors (ODbL 1.0)',
    sourceDate: '2026-12-18',
    sourceSha256,
    origin: ORIGIN,
    bounds: clipBounds,
    stats: {
      buildingCount: buildings.length,
      roadCount: roads.length,
      areaCount: areas.length,
      landmarkCount: landmarkMap.size,
      heightSources: {
        osmHeight: heightFromOsm,
        osmLevels: heightFromLevels,
        defaultEstimate: heightFromDefault,
      },
    },
    landmarks: Array.from(landmarkMap.values()),
    areas,
    roads,
    buildings,
  };

  const json = JSON.stringify(dataset);
  await mkdir(path.dirname(PROCESSED_FILE), { recursive: true });
  await mkdir(path.dirname(PUBLIC_FILE), { recursive: true });
  await writeFile(PROCESSED_FILE, JSON.stringify(dataset, null, 2), 'utf8');
  await writeFile(PUBLIC_FILE, json, 'utf8');

  console.log('--- M2 Central Gera Processing Summary ---');
  console.log(`Processed JSON: ${PROCESSED_FILE}`);
  console.log(`Public JSON:    ${PUBLIC_FILE} (${(Buffer.byteLength(json, 'utf8') / 1024).toFixed(1)} kB)`);
  console.log(`Buildings:      ${buildings.length} (osm_height=${heightFromOsm}, osm_levels=${heightFromLevels}, default=${heightFromDefault})`);
  console.log(`Roads/Paths:    ${roads.length}`);
  console.log(`Parks/Areas:    ${areas.length}`);
  console.log(`Landmarks:      ${dataset.landmarks.map((l) => `${l.name} (${l.x}, ${l.z})`).join(' | ')}`);
}

main().catch((err) => {
  console.error('Failed to process central Gera dataset:', err);
  process.exit(1);
});
