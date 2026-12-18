import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable OpenStreetMap Overpass fetcher for Milestone M6:
 * 1. Official municipal boundary of Gera (AGS 16052000) + White Elster river / major water.
 * 2. Complete urban Gera corridor covering all tram districts
 *    (Bieblach-Ost, Tinz, Untermhaus, Zentrum, Debschwitz, Pforten, Zwötzen, Lusan, Zeulsdorf)
 *    fetched in 4 clean latitude strips to stay polite and avoid Overpass gateway timeouts.
 */

const DATE_STAMP = '2026-12-18';
const OUTPUT_DIR = path.resolve('data/raw/osm', DATE_STAMP);

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const WEST = 12.038;
const EAST = 12.126;

const JOBS = [
  {
    name: 'gera_boundary_and_water.json',
    query: `
[out:json][timeout:60];
(
  relation["boundary"="administrative"]["de:amtlicher_gemeindeschluessel"="16052000"];
  way["waterway"~"river|canal"](50.815,12.010,50.935,12.160);
  way["natural"="water"](50.815,12.010,50.935,12.160);
  relation["natural"="water"](50.815,12.010,50.935,12.160);
);
(._;>;);
out body;
`.trim(),
  },
  // 4 urban strips covering S=50.830 (south of Lusan/Zeulsdorf) to N=50.916 (north of Bieblach-Ost/Untermhaus)
  ...[
    { tag: 'strip1_south_lusan_zwoetzen', south: 50.830, north: 50.852 },
    { tag: 'strip2_mid_south_debschwitz', south: 50.852, north: 50.874 },
    { tag: 'strip3_central_untermhaus', south: 50.874, north: 50.895 },
    { tag: 'strip4_north_bieblach_tinz', south: 50.895, north: 50.916 },
  ].map(({ tag, south, north }) => ({
    name: `gera_urban_${tag}.json`,
    query: `
[out:json][timeout:90];
(
  way["building"](${south},${WEST},${north},${EAST});
  way["highway"~"primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|residential|unclassified|living_street|pedestrian|service|footway|cycleway"](${south},${WEST},${north},${EAST});
  way["leisure"~"park|garden|pitch"](${south},${WEST},${north},${EAST});
  way["landuse"~"grass|forest|meadow|recreation_ground|cemetery|plaza"](${south},${WEST},${north},${EAST});
  way["natural"="wood"](${south},${WEST},${north},${EAST});
);
(._;>;);
out body;
`.trim(),
  })),
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOverpass(query) {
  let lastError = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'GeraTramSimulator-M6-CityTiles/0.1 (hobby-noncommercial)',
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
        console.warn(`  Attempt ${attempt} on ${endpoint} failed:`, err instanceof Error ? err.message : err);
        await sleep(2500);
      }
    }
  }
  throw lastError ?? new Error('All Overpass endpoints failed.');
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const manifestSummary = [];

  for (let i = 0; i < JOBS.length; i++) {
    const job = JOBS[i];
    console.log(`[${i + 1}/${JOBS.length}] Fetching ${job.name}...`);
    const { endpoint, text, parsed } = await fetchOverpass(job.query);
    const outPath = path.join(OUTPUT_DIR, job.name);
    await writeFile(outPath, text, 'utf8');

    const sha256 = createHash('sha256').update(text, 'utf8').digest('hex');
    const bytes = Buffer.byteLength(text, 'utf8');
    const ways = parsed.elements.filter((e) => e.type === 'way').length;
    const rels = parsed.elements.filter((e) => e.type === 'relation').length;

    console.log(`  Saved ${job.name} (${(bytes / 1024 / 1024).toFixed(2)} MB, ${ways} ways, ${rels} rels, sha256=${sha256.slice(0, 12)}...) via ${endpoint}`);
    manifestSummary.push({ file: job.name, bytes, sha256, ways, rels });

    if (i < JOBS.length - 1) {
      await sleep(2000);
    }
  }

  console.log('\n--- M6 Full Gera Fetch Complete ---');
  for (const s of manifestSummary) {
    console.log(`  ${s.file}: ${s.bytes} bytes | SHA-256: ${s.sha256}`);
  }
}

main().catch((err) => {
  console.error('M6 OSM fetch failed:', err);
  process.exit(1);
});
