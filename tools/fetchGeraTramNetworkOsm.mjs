import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable OpenStreetMap Overpass fetcher for Milestone M5 (Full Gera Tram Network).
 * Covers the entire municipal tram extent of Gera:
 *   North: Bieblach-Ost / Untermhaus (~50.915 N)
 *   South: Lusan/Zeulsdorf / Zwötzen (~50.835 N)
 *   West/East: 12.020 E to 12.140 E
 */
const BBOX = {
  south: 50.830,
  west: 12.020,
  north: 50.920,
  east: 12.140,
};

const DATE_STAMP = '2026-12-18';
const OUTPUT_DIR = path.resolve('data/raw/osm', DATE_STAMP);
const OUTPUT_FILE = path.join(OUTPUT_DIR, 'gera_tram_network_overpass.json');

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const query = `
[out:json][timeout:60];
(
  way["railway"="tram"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  node["railway"="tram_stop"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  node["public_transport"="stop_position"]["tram"="yes"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
  relation["type"="route"]["route"="tram"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});
);
(._;>;);
out body;
`.trim();

async function fetchFromOverpass() {
  let lastError = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    console.log(`Requesting full Gera tram network from ${endpoint}...`);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'GeraTramSimulator-M5-TramPipeline/0.1 (hobby-noncommercial)',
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
  const ways = parsed.elements.filter((e) => e.type === 'way' && e.tags?.railway === 'tram');
  const rels = parsed.elements.filter((e) => e.type === 'relation' && e.tags?.route === 'tram');
  const stops = parsed.elements.filter(
    (e) =>
      e.type === 'node' &&
      (e.tags?.railway === 'tram_stop' || (e.tags?.public_transport === 'stop_position' && e.tags?.tram === 'yes')),
  );

  console.log('--- Full Gera Tram OSM Fetch Summary ---');
  console.log(`Endpoint:  ${endpoint}`);
  console.log(`Output:    ${OUTPUT_FILE}`);
  console.log(`Bytes:     ${Buffer.byteLength(text, 'utf8')}`);
  console.log(`SHA-256:   ${sha256}`);
  console.log(`Tram ways: ${ways.length} | Stops: ${stops.length} | Route relations: ${rels.length}`);
  for (const r of rels) {
    console.log(
      `  REL#${r.id}: ref=${r.tags?.ref ?? '?'} | name=${r.tags?.name ?? '?'} | from=${r.tags?.from ?? '?'} -> to=${r.tags?.to ?? '?'} | colour=${r.tags?.colour ?? '?'} | members=${r.members?.length ?? 0}`,
    );
  }
}

main().catch((err) => {
  console.error('Failed to fetch full Gera tram network:', err);
  process.exit(1);
});
