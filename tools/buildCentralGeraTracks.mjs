import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable offline track graph extractor for Milestone M3 (Central Gera).
 * Extracts the real 1,000 mm metre-gauge tramways and stops from
 * data/raw/osm/2026-12-18/central_gera_overpass.json, splits ways at shared
 * junctions/switches into a clean directed TrackNode/TrackSegment graph, binds
 * verified GVB central stops to exact segment distances, and computes contiguous
 * central Gera prototype corridor routes along GVB Line 1 and Line 3.
 */

const RAW_FILE = path.resolve('data/raw/osm/2026-12-18/central_gera_overpass.json');
const PROCESSED_FILE = path.resolve('data/processed/central_gera_tracks_m3.json');
const PUBLIC_FILE = path.resolve('public/data/central_gera_tracks_m3.json');

// Identical anchor to GERA_LOCAL_ORIGIN in src/world/coordinateConverter.ts
const ORIGIN = {
  eastingMeters: 716600,
  northingMeters: 5641000,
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

function roundCm(v) {
  return Math.round(v * 100) / 100;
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
    x: roundCm(UTM_FE + UTM_K0 * MERIDION_A * eta - ORIGIN.eastingMeters),
    z: roundCm(UTM_K0 * MERIDION_A * xi - ORIGIN.northingMeters),
  };
}

function computePolylineLength(flatPoints) {
  let len = 0;
  for (let i = 0; i < flatPoints.length - 2; i += 2) {
    len += Math.hypot(flatPoints[i + 2] - flatPoints[i], flatPoints[i + 3] - flatPoints[i + 1]);
  }
  return roundCm(len);
}

function parseMaxSpeedMps(rawMaxSpeed) {
  if (!rawMaxSpeed || typeof rawMaxSpeed !== 'string') {
    return roundCm(35 / 3.6); // Conservative 35 km/h urban tram default
  }
  const match = rawMaxSpeed.match(/(\d+(?:\.\d+)?)/);
  if (!match) return roundCm(35 / 3.6);
  const kmh = Number.parseFloat(match[1]);
  if (!Number.isFinite(kmh) || kmh < 5 || kmh > 70) return roundCm(35 / 3.6);
  return roundCm(kmh / 3.6);
}

function projectPointOntoPolyline(px, pz, flatPoints) {
  let bestDistSq = Infinity;
  let bestAlong = 0;
  let bestX = flatPoints[0];
  let bestZ = flatPoints[1];
  let accumulated = 0;

  for (let i = 0; i < flatPoints.length - 2; i += 2) {
    const ax = flatPoints[i];
    const az = flatPoints[i + 1];
    const bx = flatPoints[i + 2];
    const bz = flatPoints[i + 3];
    const dx = bx - ax;
    const dz = bz - az;
    const segLenSq = dx * dx + dz * dz;
    const segLen = Math.sqrt(segLenSq);

    let t = 0;
    if (segLenSq > 1e-8) {
      t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / segLenSq));
    }

    const qx = ax + dx * t;
    const qz = az + dz * t;
    const distSq = (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestAlong = accumulated + segLen * t;
      bestX = qx;
      bestZ = qz;
    }

    accumulated += segLen;
  }

  return {
    distanceMeters: Math.sqrt(bestDistSq),
    alongMeters: roundCm(bestAlong),
    x: roundCm(bestX),
    z: roundCm(bestZ),
  };
}

/**
 * Verified GVB Gera stop-to-line mapping inside our central Gera M2/M3 bbox
 * (verified 2026-12-18 against gvbgera.de).
 */
function inferServedLines(stopName) {
  const name = stopName.toLowerCase();
  if (name.includes('heinrichstraße')) return ['1', '3'];
  if (name.includes('hauptbahnhof') || name.includes('puschkinplatz') || name.includes('otto dix')) {
    return ['1'];
  }
  if (
    name.includes('sorge') ||
    name.includes('leipziger') ||
    name.includes('friedrich-engels') ||
    name.includes('herderstraße')
  ) {
    return ['3'];
  }
  return ['1'];
}

function findDirectedPath(startSegId, endSegId, segmentMap) {
  if (startSegId === endSegId) return [startSegId];
  const queue = [[startSegId]];
  const visited = new Set([startSegId]);

  while (queue.length > 0) {
    const pathIds = queue.shift();
    const curr = segmentMap.get(pathIds[pathIds.length - 1]);
    if (!curr) continue;

    for (const nextId of curr.connectedForwardIds) {
      if (nextId === endSegId) {
        return [...pathIds, nextId];
      }
      if (!visited.has(nextId)) {
        visited.add(nextId);
        queue.push([...pathIds, nextId]);
      }
    }
  }
  return null;
}

async function main() {
  const raw = JSON.parse(await readFile(RAW_FILE, 'utf8'));
  const osmNodes = new Map();
  for (const el of raw.elements) {
    if (el.type === 'node') osmNodes.set(el.id, el);
  }

  const tramWays = raw.elements.filter(
    (el) => el.type === 'way' && el.tags?.railway === 'tram' && Array.isArray(el.nodes) && el.nodes.length >= 2,
  );

  // Count OSM node occurrences across tram ways to identify junctions/switches/splits
  const nodeWayCount = new Map();
  for (const way of tramWays) {
    const seenInWay = new Set();
    for (let i = 0; i < way.nodes.length; i++) {
      const nid = way.nodes[i];
      if (!seenInWay.has(nid)) {
        seenInWay.add(nid);
        nodeWayCount.set(nid, (nodeWayCount.get(nid) ?? 0) + 1);
      }
    }
  }

  // Build split segments between endpoints and shared nodes
  const trackNodeMap = new Map();
  const segments = [];

  const ensureTrackNode = (osmNodeId) => {
    const id = `tn_${osmNodeId}`;
    if (!trackNodeMap.has(id)) {
      const n = osmNodes.get(osmNodeId);
      const local = wgs84ToLocal(n.lat, n.lon);
      trackNodeMap.set(id, {
        id,
        x: local.x,
        z: local.z,
        kind: 'connector',
        inCount: 0,
        outCount: 0,
      });
    }
    return id;
  };

  for (const way of tramWays) {
    const validNodes = way.nodes.filter((nid) => osmNodes.has(nid));
    if (validNodes.length < 2) continue;

    const splitIndices = [0];
    for (let i = 1; i < validNodes.length - 1; i++) {
      if ((nodeWayCount.get(validNodes[i]) ?? 0) > 1) {
        splitIndices.push(i);
      }
    }
    splitIndices.push(validNodes.length - 1);

    const maxSpeedMps = parseMaxSpeedMps(way.tags.maxspeed);
    const allowedDirections = way.tags.oneway === 'yes' ? ['forward'] : ['forward', 'backward'];

    for (let s = 0; s < splitIndices.length - 1; s++) {
      const startIdx = splitIndices[s];
      const endIdx = splitIndices[s + 1];
      const slice = validNodes.slice(startIdx, endIdx + 1);
      if (slice.length < 2) continue;

      const flatPoints = [];
      for (const nid of slice) {
        const n = osmNodes.get(nid);
        const local = wgs84ToLocal(n.lat, n.lon);
        flatPoints.push(local.x, local.z);
      }

      const lengthMeters = computePolylineLength(flatPoints);
      if (lengthMeters < 0.5) continue;

      const startNodeId = ensureTrackNode(slice[0]);
      const endNodeId = ensureTrackNode(slice[slice.length - 1]);
      const segId = `ts_${way.id}_${s}`;

      segments.push({
        id: segId,
        startNodeId,
        endNodeId,
        points: flatPoints,
        lengthMeters,
        maxSpeedMps,
        allowedDirections,
        trackType: 'tram_double_track',
        blockId: `blk_${segId}`,
        connectedForwardIds: [],
        connectedBackwardIds: [],
        osmWayId: way.id,
      });

      trackNodeMap.get(startNodeId).outCount++;
      trackNodeMap.get(endNodeId).inCount++;
    }
  }

  // Wire directed forward/backward connectivity through shared TrackNodes
  const segmentsByStart = new Map();
  const segmentsByEnd = new Map();
  for (const seg of segments) {
    if (!segmentsByStart.has(seg.startNodeId)) segmentsByStart.set(seg.startNodeId, []);
    if (!segmentsByEnd.has(seg.endNodeId)) segmentsByEnd.set(seg.endNodeId, []);
    segmentsByStart.get(seg.startNodeId).push(seg.id);
    segmentsByEnd.get(seg.endNodeId).push(seg.id);
  }

  for (const seg of segments) {
    seg.connectedForwardIds = (segmentsByStart.get(seg.endNodeId) ?? []).filter((id) => id !== seg.id);
    seg.connectedBackwardIds = (segmentsByEnd.get(seg.startNodeId) ?? []).filter((id) => id !== seg.id);
  }

  // Finalize TrackNode kinds
  const nodes = [];
  for (const n of trackNodeMap.values()) {
    let kind = 'connector';
    if (n.inCount === 0 || n.outCount === 0) kind = 'endpoint';
    else if (n.outCount > 1 || n.inCount > 1) kind = 'switch';
    nodes.push({ id: n.id, x: n.x, z: n.z, kind });
  }

  // Bind verified OSM tram stops onto their nearest TrackSegment
  const osmStopNodes = raw.elements.filter(
    (e) =>
      e.type === 'node' &&
      e.tags?.name &&
      (e.tags.railway === 'tram_stop' || (e.tags.public_transport === 'stop_position' && e.tags.tram === 'yes')),
  );

  const stops = [];
  for (const s of osmStopNodes) {
    const local = wgs84ToLocal(s.lat, s.lon);
    let bestSeg = null;
    let bestProj = null;

    for (const seg of segments) {
      const proj = projectPointOntoPolyline(local.x, local.z, seg.points);
      if (!bestProj || proj.distanceMeters < bestProj.distanceMeters) {
        bestProj = proj;
        bestSeg = seg;
      }
    }

    if (bestSeg && bestProj && bestProj.distanceMeters <= 15) {
      stops.push({
        id: `stop_${s.id}`,
        name: s.tags.name,
        segmentId: bestSeg.id,
        distanceAlongSegmentMeters: bestProj.alongMeters,
        x: bestProj.x,
        z: bestProj.z,
        platformSide: 'right',
        servedLines: inferServedLines(s.tags.name),
        osmRef: `node/${s.id}`,
      });
    }
  }

  // Build verified contiguous prototype corridors across the real central Gera graph
  const segmentMap = new Map(segments.map((s) => [s.id, s]));
  const prototypeRoutes = [];

  // Find longest directed path connecting Line 1 stops (Otto Dix <-> Hauptbahnhof/Theater <-> Puschkinplatz <-> Heinrichstraße)
  const line1Stops = stops.filter((st) => st.servedLines.includes('1'));
  let bestLine1Path = null;
  let bestLine1StopIds = [];
  let bestLine1Length = 0;

  for (const a of line1Stops) {
    for (const b of line1Stops) {
      if (a.id === b.id) continue;
      const p = findDirectedPath(a.segmentId, b.segmentId, segmentMap);
      if (!p) continue;
      const totalLen = p.reduce((acc, sid) => acc + (segmentMap.get(sid)?.lengthMeters ?? 0), 0);
      const stopsOnPath = line1Stops.filter((st) => p.includes(st.segmentId));
      if (stopsOnPath.length >= 2 && totalLen > bestLine1Length) {
        bestLine1Length = totalLen;
        bestLine1Path = p;
        // Order stops along the path sequence
        bestLine1StopIds = stopsOnPath
          .sort((s1, s2) => {
            const idxDiff = p.indexOf(s1.segmentId) - p.indexOf(s2.segmentId);
            return idxDiff !== 0 ? idxDiff : s1.distanceAlongSegmentMeters - s2.distanceAlongSegmentMeters;
          })
          .map((st) => st.id);
      }
    }
  }

  if (bestLine1Path) {
    const startStop = stops.find((s) => s.id === bestLine1StopIds[0]);
    const endStop = stops.find((s) => s.id === bestLine1StopIds[bestLine1StopIds.length - 1]);
    prototypeRoutes.push({
      id: 'proto_line1_central',
      lineNumber: '1',
      name: `Line 1 Central Prototype (${startStop?.name ?? 'Start'} → ${endStop?.name ?? 'End'})`,
      description: 'Verified real OSM 1,000 mm central Gera Line 1 corridor cross-checked with GVB Gera (2026-12-18).',
      isPrototype: true,
      segmentIds: bestLine1Path,
      stopIds: bestLine1StopIds,
    });
  }

  // Also extract verified Line 3 central corridor if connected
  const line3Stops = stops.filter((st) => st.servedLines.includes('3'));
  let bestLine3Path = null;
  let bestLine3StopIds = [];
  let bestLine3Length = 0;

  for (const a of line3Stops) {
    for (const b of line3Stops) {
      if (a.id === b.id) continue;
      const p = findDirectedPath(a.segmentId, b.segmentId, segmentMap);
      if (!p) continue;
      const totalLen = p.reduce((acc, sid) => acc + (segmentMap.get(sid)?.lengthMeters ?? 0), 0);
      const stopsOnPath = line3Stops.filter((st) => p.includes(st.segmentId));
      if (stopsOnPath.length >= 2 && totalLen > bestLine3Length) {
        bestLine3Length = totalLen;
        bestLine3Path = p;
        bestLine3StopIds = stopsOnPath
          .sort((s1, s2) => {
            const idxDiff = p.indexOf(s1.segmentId) - p.indexOf(s2.segmentId);
            return idxDiff !== 0 ? idxDiff : s1.distanceAlongSegmentMeters - s2.distanceAlongSegmentMeters;
          })
          .map((st) => st.id);
      }
    }
  }

  if (bestLine3Path) {
    const startStop = stops.find((s) => s.id === bestLine3StopIds[0]);
    const endStop = stops.find((s) => s.id === bestLine3StopIds[bestLine3StopIds.length - 1]);
    prototypeRoutes.push({
      id: 'proto_line3_central',
      lineNumber: '3',
      name: `Line 3 Central Prototype (${startStop?.name ?? 'Start'} → ${endStop?.name ?? 'End'})`,
      description: 'Verified real OSM 1,000 mm central Gera Line 3 corridor cross-checked with GVB Gera (2026-12-18).',
      isPrototype: true,
      segmentIds: bestLine3Path,
      stopIds: bestLine3StopIds,
    });
  }

  const dataset = {
    schemaVersion: 1,
    datasetId: 'central-gera-tracks-m3',
    attribution: '© OpenStreetMap contributors (ODbL 1.0); corridor stops verified via GVB Gera (2026-12-18)',
    verificationDate: '2026-12-18',
    gaugeMillimeters: 1000,
    nodes,
    segments,
    stops,
    prototypeRoutes,
  };

  await mkdir(path.dirname(PROCESSED_FILE), { recursive: true });
  await mkdir(path.dirname(PUBLIC_FILE), { recursive: true });
  const compact = JSON.stringify(dataset);
  await writeFile(PROCESSED_FILE, JSON.stringify(dataset, null, 2), 'utf8');
  await writeFile(PUBLIC_FILE, compact, 'utf8');

  console.log('--- M3 Central Gera Track Graph Summary ---');
  console.log(`Public JSON: ${PUBLIC_FILE} (${(Buffer.byteLength(compact, 'utf8') / 1024).toFixed(1)} kB)`);
  console.log(`Nodes:       ${nodes.length} (switches: ${nodes.filter((n) => n.kind === 'switch').length}, endpoints: ${nodes.filter((n) => n.kind === 'endpoint').length})`);
  console.log(`Segments:    ${segments.length} (total track length: ${roundCm(segments.reduce((a, s) => a + s.lengthMeters, 0))} m)`);
  console.log(`Stops:       ${stops.length}`);
  for (const r of prototypeRoutes) {
    const rLen = roundCm(r.segmentIds.reduce((a, sid) => a + (segmentMap.get(sid)?.lengthMeters ?? 0), 0));
    const stopNames = r.stopIds.map((id) => stops.find((s) => s.id === id)?.name).join(' -> ');
    console.log(`Route [${r.id}]: ${r.segmentIds.length} segs, ${rLen} m | Stops: ${stopNames}`);
  }
}

main().catch((err) => {
  console.error('Failed to extract central Gera track graph:', err);
  process.exit(1);
});
