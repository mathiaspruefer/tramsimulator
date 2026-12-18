import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable OpenStreetMap Overpass fetcher for Milestone M2 (Central Gera).
 * Bounding box covers Heinrichstraße, Gera Hauptbahnhof, and Theater Gera
 * (~1.25 km E-W x ~1.15 km N-S).
 */
const BBOX = {
  south: 50.8755,
  west: 12.0710,
  north: 50.8860,
  east: 12.0890,
};

const DATE_STAMP = '2026-12-18';
const OUTPUT_DIR = path.resolve('data/raw/osm', DATE_STAMP);
const OUTPUT_FILE = path.join(OUTPUT_DIR, 'central_gera_overpass.json');

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const query = `
[out:json][timeout:60];
(
  way["building"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  relation["building"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["highway"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["leisure"~"park|garden|pitch|playground"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["landuse"~"grass|forest|meadow|recreation_ground|village_green|cemetery|plaza"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["natural"~"water|wood"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["waterway"~"river|stream|canal"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["railway"~"tram|rail"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  node["name"~"Hauptbahnhof|Heinrichstraße|Theater|Bühnen der Stadt Gera",i](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  way["name"~"Hauptbahnhof|Heinrichstraße|Theater|Bühnen der Stadt Gera",i](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
);
(._;>;);
out body;
`.trim();

async function fetchFromOverpass() {
  let lastError = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    console.log(`Requesting OSM data from ${endpoint}...`);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'GeraTramSimulator-M2-DataPipeline/0.1 (hobby-noncommercial)',
        },
        body: `data=${encodeURIComponent(query)}`,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }

      const text = await response.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.elements) || parsed.elements.length === 0) {
        throw new Error('Overpass returned zero elements.');
      }

      return { endpoint, text, parsed };
    } catch (err) {
      lastError = err;
      console.warn(`Endpoint ${endpoint} failed:`, err instanceof Error ? err.message : err);
    }
  }

  throw lastError ?? new Error('All Overpass endpoints failed.');
}

async function main() {
  const { endpoint, text, parsed } = await fetchFromOverpass();
  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(OUTPUT_FILE, text, 'utf8');

  const sha256 = createHash('sha256').update(text, 'utf8').digest('hex');

  const nodes = parsed.elements.filter((e) => e.type === 'node');
  const ways = parsed.elements.filter((e) => e.type === 'way');
  const relations = parsed.elements.filter((e) => e.type === 'relation');
  const buildings = ways.filter((w) => w.tags && w.tags.building);
  const highways = ways.filter((w) => w.tags && w.tags.highway);
  const tramWays = ways.filter((w) => w.tags && w.tags.railway === 'tram');

  const namedMatches = parsed.elements
    .filter((e) => e.tags?.name && /Hauptbahnhof|Heinrichstraße|Theater|Bühnen der Stadt/i.test(e.tags.name))
    .slice(0, 20)
    .map((e) => `${e.type}#${e.id}: ${e.tags.name}`);

  console.log('--- OSM Fetch Summary ---');
  console.log(`Endpoint:    ${endpoint}`);
  console.log(`Output:      ${OUTPUT_FILE}`);
  console.log(`Bytes:       ${Buffer.byteLength(text, 'utf8')}`);
  console.log(`SHA-256:     ${sha256}`);
  console.log(`BBOX:        S=${BBOX.south}, W=${BBOX.west}, N=${BBOX.north}, E=${BBOX.east}`);
  console.log(`Elements:    ${nodes.length} nodes, ${ways.length} ways, ${relations.length} relations`);
  console.log(`Categories:  ${buildings.length} buildings, ${highways.length} highways, ${tramWays.length} tram ways`);
  console.log('Named landmark matches (sample):');
  for (const m of namedMatches) {
    console.log(`  - ${m}`);
  }
}

main().catch((err) => {
  console.error('Failed to fetch central Gera OSM data:', err);
  process.exit(1);
});
