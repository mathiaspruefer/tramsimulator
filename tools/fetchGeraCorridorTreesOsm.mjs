import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable OpenStreetMap Overpass fetcher for geographically accurate Gera trees,
 * tree rows, hedges, and scrub vegetation across the full Gera tram corridor.
 * Output: data/raw/osm/2026-12-24/gera_trees_and_hedges_overpass.json
 */

const DATE_STAMP = '2026-12-24';
const OUTPUT_DIR = path.resolve('data/raw/osm', DATE_STAMP);
const OUTPUT_FILE = path.join(OUTPUT_DIR, 'gera_trees_and_hedges_overpass.json');

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

// Full Gera tram network bounding box (Lusan/Zeulsdorf/Zwötzen -> Bieblach-Ost/Untermhaus + 250 m margin)
const SOUTH = 50.830;
const WEST = 12.042;
const NORTH = 50.916;
const EAST = 12.122;

const QUERY = `
[out:json][timeout:90];
(
  node["natural"="tree"](${SOUTH},${WEST},${NORTH},${EAST});
  way["natural"="tree_row"](${SOUTH},${WEST},${NORTH},${EAST});
  way["barrier"="hedge"](${SOUTH},${WEST},${NORTH},${EAST});
  way["natural"="scrub"](${SOUTH},${WEST},${NORTH},${EAST});
);
(._;>;);
out body;
`.trim();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOverpass(query) {
  let lastError = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        console.log(`Querying ${endpoint} (attempt ${attempt})...`);
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'GeraTramSimulator-CorridorTrees/0.1 (hobby-noncommercial)',
          },
          body: `data=${encodeURIComponent(query)}`,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        const text = await res.text();
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed.elements)) {
          throw new Error('Malformed Overpass response.');
        }
        return { endpoint, text, parsed };
      } catch (err) {
        lastError = err;
        console.warn(`  Attempt ${attempt} failed:`, err instanceof Error ? err.message : err);
        await sleep(2500);
      }
    }
  }
  throw lastError ?? new Error('All Overpass endpoints failed.');
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const { endpoint, text, parsed } = await fetchOverpass(QUERY);
  await writeFile(OUTPUT_FILE, text, 'utf8');

  const sha256 = createHash('sha256').update(text, 'utf8').digest('hex');
  const bytes = Buffer.byteLength(text, 'utf8');
  const treeNodes = parsed.elements.filter((e) => e.type === 'node' && e.tags?.natural === 'tree').length;
  const treeRows = parsed.elements.filter((e) => e.type === 'way' && e.tags?.natural === 'tree_row').length;
  const hedges = parsed.elements.filter((e) => e.type === 'way' && e.tags?.barrier === 'hedge').length;
  const scrubs = parsed.elements.filter((e) => e.type === 'way' && e.tags?.natural === 'scrub').length;

  console.log(`Saved ${OUTPUT_FILE} (${(bytes / 1024 / 1024).toFixed(2)} MB) via ${endpoint}`);
  console.log(`  SHA-256:   ${sha256}`);
  console.log(`  Trees:     ${treeNodes}`);
  console.log(`  Tree rows: ${treeRows}`);
  console.log(`  Hedges:    ${hedges}`);
  console.log(`  Scrubs:    ${scrubs}`);
}

main().catch((err) => {
  console.error('Failed to fetch Gera OSM trees:', err);
  process.exit(1);
});
