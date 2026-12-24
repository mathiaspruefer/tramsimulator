import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Repeatable offline builder for Milestone M5 (Full Gera Tram Network: Lines 1, 2, 3).
 * Reads data/raw/osm/2026-12-18/gera_tram_network_overpass.json, builds the complete
 * 1,000 mm directed TrackNode/TrackSegment graph (including shared block IDs for
 * bidirectional single-track sections and spatial junction conflict zones), reconstructs
 * all 6 bidirectional route patterns directly from OSM route=tram relations cross-verified
 * with GVB Gera, and writes data/processed/gera_tracks_m5.json & public/data/gera_tracks_m5.json.
 */

const RAW_FILE = path.resolve('data/raw/osm/2026-12-18/gera_tram_network_overpass.json');
const PROCESSED_FILE = path.resolve('data/processed/gera_tracks_m5.json');
const PUBLIC_FILE = path.resolve('public/data/gera_tracks_m5.json');

// Identical anchor to GERA_LOCAL_ORIGIN in src/world/coordinateConverter.ts
const ORIGIN = {
  eastingMeters: 716600,
  northingMeters: 5641000,
};

const TARGET_RELATIONS = [
  { relId: 4673902, routeId: 'line1_untermhaus_zwoetzen', lineNumber: '1', color: '#f78a21', directionLabel: 'Untermhaus → Zwötzen', peakOnly: false },
  { relId: 4673903, routeId: 'line1_zwoetzen_untermhaus', lineNumber: '1', color: '#f78a21', directionLabel: 'Zwötzen → Untermhaus', peakOnly: false },
  { relId: 4715493, routeId: 'line2_zwoetzen_lusan', lineNumber: '2', color: '#fbba00', directionLabel: 'Bahnhof Zwötzen → Lusan/Zeulsdorf', peakOnly: false },
  { relId: 4715494, routeId: 'line2_lusan_zwoetzen', lineNumber: '2', color: '#fbba00', directionLabel: 'Lusan/Zeulsdorf → Bahnhof Zwötzen', peakOnly: false },
  { relId: 4715526, routeId: 'line3_bieblach_lusan', lineNumber: '3', color: '#ef1c29', directionLabel: 'Bieblach-Ost → Lusan/Zeulsdorf', peakOnly: false },
  { relId: 4715527, routeId: 'line3_lusan_bieblach', lineNumber: '3', color: '#ef1c29', directionLabel: 'Lusan/Zeulsdorf → Bieblach-Ost', peakOnly: false },
  { relId: 10608303, routeId: 'line3_bieblach_bruete', lineNumber: '3', color: '#c41621', directionLabel: 'Bieblach-Ost → Lusan/Brüte (Peak)', peakOnly: true },
  { relId: 10608302, routeId: 'line3_bruete_bieblach', lineNumber: '3', color: '#c41621', directionLabel: 'Lusan/Brüte → Bieblach-Ost (Peak)', peakOnly: true },
];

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
  if (!rawMaxSpeed || typeof rawMaxSpeed !== 'string') return roundCm(40 / 3.6);
  const match = rawMaxSpeed.match(/(\d+(?:\.\d+)?)/);
  if (!match) return roundCm(40 / 3.6);
  const kmh = Number.parseFloat(match[1]);
  if (!Number.isFinite(kmh) || kmh < 5 || kmh > 70) return roundCm(40 / 3.6);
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

function sampleSegmentHeadingAt(flatPoints, targetDist) {
  let acc = 0;
  for (let i = 0; i < flatPoints.length - 2; i += 2) {
    const dx = flatPoints[i + 2] - flatPoints[i];
    const dz = flatPoints[i + 3] - flatPoints[i + 1];
    const len = Math.hypot(dx, dz);
    if (acc + len >= targetDist || i === flatPoints.length - 4) {
      return Math.atan2(dx, dz);
    }
    acc += len;
  }
  return 0;
}

function computePolylineMidpoint(pts) {
  if (pts.length === 0) return { x: 0, z: 0 };
  if (pts.length === 1) return pts[0];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
  }
  if (total < 1e-6) return pts[0];
  const half = total * 0.5;
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dz = pts[i + 1].z - pts[i].z;
    const len = Math.hypot(dx, dz);
    if (acc + len >= half && len > 1e-6) {
      const t = (half - acc) / len;
      return { x: pts[i].x + dx * t, z: pts[i].z + dz * t };
    }
    acc += len;
  }
  return pts[pts.length - 1];
}

function bfsNodePath(startNodeId, endNodeId, adjByStartNode) {
  if (startNodeId === endNodeId) return [];
  const queue = [{ nodeId: startNodeId, segIds: [] }];
  const visited = new Set([startNodeId]);

  while (queue.length > 0) {
    const { nodeId, segIds } = queue.shift();
    const outgoing = adjByStartNode.get(nodeId) ?? [];
    for (const seg of outgoing) {
      if (seg.endNodeId === endNodeId) {
        return [...segIds, seg.id];
      }
      if (!visited.has(seg.endNodeId) && segIds.length < 16) {
        visited.add(seg.endNodeId);
        queue.push({ nodeId: seg.endNodeId, segIds: [...segIds, seg.id] });
      }
    }
  }
  return null;
}

async function main() {
  const rawText = await readFile(RAW_FILE, 'utf8');
  const sourceSha256 = createHash('sha256').update(rawText, 'utf8').digest('hex');
  const raw = JSON.parse(rawText);

  const osmNodes = new Map();
  const osmWays = new Map();
  const osmRels = new Map();
  for (const el of raw.elements) {
    if (el.type === 'node') osmNodes.set(el.id, el);
    else if (el.type === 'way') osmWays.set(el.id, el);
    else if (el.type === 'relation') osmRels.set(el.id, el);
  }

  const tramWays = [...osmWays.values()].filter(
    (w) => w.tags?.railway === 'tram' && Array.isArray(w.nodes) && w.nodes.length >= 2,
  );

  // Identify shared nodes across ways to split into TrackNodes & TrackSegments
  const nodeWayCount = new Map();
  for (const way of tramWays) {
    const seen = new Set();
    for (const nid of way.nodes) {
      if (!seen.has(nid)) {
        seen.add(nid);
        nodeWayCount.set(nid, (nodeWayCount.get(nid) ?? 0) + 1);
      }
    }
  }

  const trackNodeMap = new Map();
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

  const segments = [];
  // Map osmWayId -> ordered forward/reverse sub-segments for relation reconstruction
  const wayForwardSegs = new Map();
  const wayReverseSegs = new Map();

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
    const isOneWay = way.tags.oneway === 'yes';
    const trackType = isOneWay ? 'tram_double_track' : 'tram_single';

    const fwdList = [];
    const revList = [];

    for (let s = 0; s < splitIndices.length - 1; s++) {
      const slice = validNodes.slice(splitIndices[s], splitIndices[s + 1] + 1);
      if (slice.length < 2) continue;

      const flatPoints = [];
      for (const nid of slice) {
        const n = osmNodes.get(nid);
        const local = wgs84ToLocal(n.lat, n.lon);
        flatPoints.push(local.x, local.z);
      }
      const lengthMeters = computePolylineLength(flatPoints);
      if (lengthMeters < 0.4) continue;

      const startNodeId = ensureTrackNode(slice[0]);
      const endNodeId = ensureTrackNode(slice[slice.length - 1]);
      const blockId = `blk_${way.id}_${s}`;
      const fwdId = `ts_${way.id}_${s}`;

      const fwdSeg = {
        id: fwdId,
        startNodeId,
        endNodeId,
        points: flatPoints,
        lengthMeters,
        maxSpeedMps,
        allowedDirections: ['forward'],
        trackType,
        blockId,
        connectedForwardIds: [],
        connectedBackwardIds: [],
        osmWayId: way.id,
      };
      segments.push(fwdSeg);
      fwdList.push(fwdSeg);
      trackNodeMap.get(startNodeId).outCount++;
      trackNodeMap.get(endNodeId).inCount++;

      // For bidirectional single-track ways, add an opposite directed segment sharing the EXACT same blockId
      if (!isOneWay) {
        const revPoints = [];
        for (let i = flatPoints.length - 2; i >= 0; i -= 2) {
          revPoints.push(flatPoints[i], flatPoints[i + 1]);
        }
        const revId = `ts_${way.id}_${s}_r`;
        const revSeg = {
          id: revId,
          startNodeId: endNodeId,
          endNodeId: startNodeId,
          points: revPoints,
          lengthMeters,
          maxSpeedMps,
          allowedDirections: ['forward'],
          trackType,
          blockId, // Shared exclusive block prevents head-on single-track collisions
          connectedForwardIds: [],
          connectedBackwardIds: [],
          osmWayId: way.id,
        };
        segments.push(revSeg);
        revList.unshift(revSeg);
        trackNodeMap.get(endNodeId).outCount++;
        trackNodeMap.get(startNodeId).inCount++;
      }
    }

    wayForwardSegs.set(way.id, fwdList);
    wayReverseSegs.set(way.id, revList);
  }

  // Wire directed graph adjacency
  const segsByStart = new Map();
  const segsByEnd = new Map();
  const segById = new Map();
  for (const seg of segments) {
    segById.set(seg.id, seg);
    if (!segsByStart.has(seg.startNodeId)) segsByStart.set(seg.startNodeId, []);
    if (!segsByEnd.has(seg.endNodeId)) segsByEnd.set(seg.endNodeId, []);
    segsByStart.get(seg.startNodeId).push(seg);
    segsByEnd.get(seg.endNodeId).push(seg);
  }

  for (const seg of segments) {
    seg.connectedForwardIds = (segsByStart.get(seg.endNodeId) ?? [])
      .filter((s) => s.id !== seg.id && s.blockId !== seg.blockId)
      .map((s) => s.id);
    seg.connectedBackwardIds = (segsByEnd.get(seg.startNodeId) ?? [])
      .filter((s) => s.id !== seg.id && s.blockId !== seg.blockId)
      .map((s) => s.id);
  }

  // Finalize TrackNodes and bounds
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const nodes = [];
  for (const n of trackNodeMap.values()) {
    let kind = 'connector';
    if (n.inCount === 0 || n.outCount === 0) kind = 'endpoint';
    else if (n.outCount > 1 || n.inCount > 1) kind = 'switch';
    nodes.push({ id: n.id, x: n.x, z: n.z, kind });
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.z < minZ) minZ = n.z;
    if (n.z > maxZ) maxZ = n.z;
  }

  // Reconstruct all 6 verified GVB bidirectional routes directly from OSM relations
  const stopsMap = new Map();
  const prototypeRoutes = [];
  const segmentLineSet = new Map(); // blockId -> Set<lineNumber>

  // Extract real OSM platform ways so Babylon 3D platforms align 1:1 with Google 3D / DOP20 physical platforms
  // (OSM `stop_position` nodes sit at the leading stopping mark, ~15-22 m forward of the platform center!)
  const osmPlatformWays = [...osmWays.values()]
    .filter((w) => w.tags && (w.tags.public_transport === 'platform' || w.tags.railway === 'platform'))
    .map((w) => {
      const pts = (w.nodes ?? [])
        .map((nid) => osmNodes.get(nid))
        .filter(Boolean)
        .map((n) => wgs84ToLocal(n.lat, n.lon));
      const closed =
        Array.isArray(w.nodes) && w.nodes.length >= 3 && w.nodes[0] === w.nodes[w.nodes.length - 1];
      return { id: w.id, name: w.tags.name ?? '', closed, pts };
    })
    .filter((pw) => pw.pts.length >= 2);
  let platformAlignedCount = 0;

  for (const spec of TARGET_RELATIONS) {
    const rel = osmRels.get(spec.relId);
    if (!rel || !Array.isArray(rel.members)) {
      throw new Error(`Missing expected OSM relation #${spec.relId}`);
    }

    const wayMembers = rel.members.filter(
      (m) => m.type === 'way' && (m.role === '' || m.role === 'forward' || m.role === 'backward'),
    );

    // Detect if the OSM relation lists its oneway track ways in reverse order (end-to-start)
    let fwdMatches = 0;
    let revListMatches = 0;
    for (let i = 0; i < wayMembers.length - 1; i++) {
      const a = wayForwardSegs.get(wayMembers[i].ref) ?? [];
      const b = wayForwardSegs.get(wayMembers[i + 1].ref) ?? [];
      if (a.length > 0 && b.length > 0) {
        if (a[a.length - 1].endNodeId === b[0].startNodeId) fwdMatches++;
        if (b[b.length - 1].endNodeId === a[0].startNodeId) revListMatches++;
      }
    }
    if (revListMatches > fwdMatches) {
      wayMembers.reverse();
    }

    // Choose direction of each way member to form a continuous node-to-node chain
    const chosenChains = [];
    for (let i = 0; i < wayMembers.length; i++) {
      const wid = wayMembers[i].ref;
      const fwd = wayForwardSegs.get(wid) ?? [];
      const rev = wayReverseSegs.get(wid) ?? [];
      if (fwd.length === 0 && rev.length === 0) continue;

      let chosen = fwd;
      if (chosenChains.length === 0) {
        // Align first way with second way if possible
        if (i + 1 < wayMembers.length && rev.length > 0) {
          const nextWid = wayMembers[i + 1].ref;
          const nextFwd = wayForwardSegs.get(nextWid) ?? [];
          const nextRev = wayReverseSegs.get(nextWid) ?? [];
          const nextStarts = new Set([
            nextFwd[0]?.startNodeId,
            nextRev[0]?.startNodeId,
          ]);
          const fwdEnd = fwd[fwd.length - 1]?.endNodeId;
          const revEnd = rev[rev.length - 1]?.endNodeId;
          if (!nextStarts.has(fwdEnd) && nextStarts.has(revEnd)) {
            chosen = rev;
          }
        }
      } else {
        const prevChain = chosenChains[chosenChains.length - 1];
        const prevEndNode = prevChain[prevChain.length - 1].endNodeId;
        if (fwd[0]?.startNodeId === prevEndNode) {
          chosen = fwd;
        } else if (rev[0]?.startNodeId === prevEndNode) {
          chosen = rev;
        } else {
          // If neither connects directly, check if reversed matches better
          chosen = fwd.length > 0 ? fwd : rev;
        }
      }
      chosenChains.push(chosen);
    }

    // Flatten and bridge any small OSM relation gap with shortest-path BFS
    const routeSegmentIds = [];
    for (const chain of chosenChains) {
      if (routeSegmentIds.length > 0) {
        const lastSeg = segById.get(routeSegmentIds[routeSegmentIds.length - 1]);
        const nextFirst = chain[0];
        if (lastSeg && nextFirst && lastSeg.endNodeId !== nextFirst.startNodeId) {
          const bridge = bfsNodePath(lastSeg.endNodeId, nextFirst.startNodeId, segsByStart);
          if (bridge && bridge.length > 0) {
            routeSegmentIds.push(...bridge);
          } else {
            // Skip disconnected spur if relation has an unlinked stub
            continue;
          }
        }
      }
      for (const seg of chain) {
        if (routeSegmentIds[routeSegmentIds.length - 1] !== seg.id) {
          routeSegmentIds.push(seg.id);
        }
      }
    }

    // Record line ownership per physical block to identify shared track sections
    for (const sid of routeSegmentIds) {
      const seg = segById.get(sid);
      if (!seg) continue;
      if (!segmentLineSet.has(seg.blockId)) segmentLineSet.set(seg.blockId, new Set());
      segmentLineSet.get(seg.blockId).add(spec.lineNumber);
    }

    // Bind ordered stop members from the relation onto segments of this route
    const stopMembers = rel.members.filter(
      (m) => m.type === 'node' && (m.role === 'stop' || m.role === 'stop_entry_only' || m.role === 'stop_exit_only'),
    );
    const routeStopIds = [];
    const seenStopNames = new Set();

    for (const sm of stopMembers) {
      const osmNode = osmNodes.get(sm.ref);
      if (!osmNode || !osmNode.tags?.name) continue;

      const local = wgs84ToLocal(osmNode.lat, osmNode.lon);
      let bestSeg = null;
      let bestProj = null;

      for (const sid of routeSegmentIds) {
        const seg = segById.get(sid);
        if (!seg) continue;
        const proj = projectPointOntoPolyline(local.x, local.z, seg.points);
        if (!bestProj || proj.distanceMeters < bestProj.distanceMeters) {
          bestProj = proj;
          bestSeg = seg;
        }
      }

      if (bestSeg && bestProj && bestProj.distanceMeters <= 20) {
        // Align stop anchor to the real physical OSM platform center (matching Google 3D & DOP20 imagery)
        let anchorSeg = bestSeg;
        let anchorProj = bestProj;
        let platformSide = 'right';
        let platformLengthMeters = undefined;

        const headingRad = sampleSegmentHeadingAt(bestSeg.points, bestProj.alongMeters);
        const fx = Math.sin(headingRad);
        const fz = Math.cos(headingRad);
        const rx = Math.cos(headingRad);
        const rz = -Math.sin(headingRad);

        let matchedPlat = null;
        let matchedScore = Infinity;
        for (const pw of osmPlatformWays) {
          if (pw.closed) continue;
          let minA = Infinity;
          let maxA = -Infinity;
          let latSum = 0;
          for (const p of pw.pts) {
            const a = (p.x - bestProj.x) * fx + (p.z - bestProj.z) * fz;
            const l = (p.x - bestProj.x) * rx + (p.z - bestProj.z) * rz;
            if (a < minA) minA = a;
            if (a > maxA) maxA = a;
            latSum += l;
          }
          const len = maxA - minA;
          const avgLat = latSum / pw.pts.length;
          const distOutsideSpan = Math.max(0, minA, -maxA);
          if (len < 12 || len > 75 || Math.abs(avgLat) > 10 || distOutsideSpan > 15) continue;
          const score = Math.abs(avgLat) + distOutsideSpan * 2 + (avgLat < 0 ? 4 : 0);
          if (score < matchedScore) {
            matchedScore = score;
            matchedPlat = { pw, len, avgLat };
          }
        }

        let targetCenter = null;
        if (matchedPlat) {
          targetCenter = computePolylineMidpoint(matchedPlat.pw.pts);
          platformLengthMeters = roundCm(Math.max(24, Math.min(60, matchedPlat.len)));
          platformSide = matchedPlat.avgLat < -0.5 ? 'left' : 'right';
        } else if (osmNode.tags.name.toLowerCase().includes('heinrichstraße') || osmNode.tags.name.toLowerCase().includes('heinrichstrasse')) {
          // Heinrichstraße is a 113 m multi-bay island area; shift 16 m back from front stop_position onto the bay center
          targetCenter = {
            x: bestProj.x - fx * 16.0,
            z: bestProj.z - fz * 16.0,
          };
          platformLengthMeters = 44.0;
        }

        if (targetCenter) {
          let platSeg = null;
          let platProj = null;
          for (const sid of routeSegmentIds) {
            const seg = segById.get(sid);
            if (!seg) continue;
            const proj = projectPointOntoPolyline(targetCenter.x, targetCenter.z, seg.points);
            if (Math.hypot(proj.x - bestProj.x, proj.z - bestProj.z) > 45) continue;
            if (!platProj || proj.distanceMeters < platProj.distanceMeters) {
              platProj = proj;
              platSeg = seg;
            }
          }
          if (platSeg && platProj && platProj.distanceMeters <= 12) {
            anchorSeg = platSeg;
            anchorProj = platProj;
            platformAlignedCount++;
          }
        }

        const stopId = `stop_${spec.routeId}_${osmNode.id}`;
        if (!stopsMap.has(stopId)) {
          stopsMap.set(stopId, {
            id: stopId,
            name: osmNode.tags.name,
            segmentId: anchorSeg.id,
            distanceAlongSegmentMeters: anchorProj.alongMeters,
            x: anchorProj.x,
            z: anchorProj.z,
            platformSide,
            ...(platformLengthMeters !== undefined ? { platformLengthMeters } : {}),
            servedLines: [spec.lineNumber],
            osmRef: `node/${osmNode.id}`,
          });
        }
        // Avoid duplicate consecutive identical stop names in one route
        if (!seenStopNames.has(`${osmNode.tags.name}_${anchorSeg.id}`)) {
          seenStopNames.add(`${osmNode.tags.name}_${anchorSeg.id}`);
          routeStopIds.push(stopId);
        }
      }
    }

    // Ensure routeStopIds are strictly sorted in travel order along routeSegmentIds
    const segOrder = new Map(routeSegmentIds.map((sid, idx) => [sid, idx]));
    routeStopIds.sort((aId, bId) => {
      const a = stopsMap.get(aId);
      const b = stopsMap.get(bId);
      const diff = (segOrder.get(a.segmentId) ?? 0) - (segOrder.get(b.segmentId) ?? 0);
      return diff !== 0 ? diff : a.distanceAlongSegmentMeters - b.distanceAlongSegmentMeters;
    });

    prototypeRoutes.push({
      id: spec.routeId,
      lineNumber: spec.lineNumber,
      lineColor: spec.color,
      name: `Line ${spec.lineNumber}: ${spec.directionLabel}`,
      description: `Real GVB Gera Line ${spec.lineNumber} (${spec.directionLabel}) reconstructed from OSM relation #${spec.relId} and verified 2026-12-18.`,
      isPrototype: false,
      peakOnly: Boolean(spec.peakOnly),
      osmRelationId: spec.relId,
      segmentIds: routeSegmentIds,
      stopIds: routeStopIds,
    });
  }

  // Count shared physical track blocks (used by 2+ lines, e.g., Heinrichstraße, Zwötzen, Lusan)
  let sharedBlockCount = 0;
  for (const lines of segmentLineSet.values()) {
    if (lines.size >= 2) sharedBlockCount++;
  }

  // Pad world bounds cleanly around the entire tram network
  const bounds = {
    minX: Math.floor(minX - 450),
    maxX: Math.ceil(maxX + 450),
    minZ: Math.floor(minZ - 450),
    maxZ: Math.ceil(maxZ + 450),
  };

  const dataset = {
    schemaVersion: 1,
    datasetId: 'gera-full-tracks-m5',
    attribution: '© OpenStreetMap contributors (ODbL 1.0); Lines 1, 2 & 3 verified via GVB Gera (2026-12-18)',
    verificationDate: '2026-12-18',
    sourceSha256,
    gaugeMillimeters: 1000,
    bounds,
    sharedBlockCount,
    nodes,
    segments,
    stops: [...stopsMap.values()],
    prototypeRoutes,
  };

  await mkdir(path.dirname(PROCESSED_FILE), { recursive: true });
  await mkdir(path.dirname(PUBLIC_FILE), { recursive: true });
  const compact = JSON.stringify(dataset);
  await writeFile(PROCESSED_FILE, JSON.stringify(dataset, null, 2), 'utf8');
  await writeFile(PUBLIC_FILE, compact, 'utf8');

  console.log('--- M5 Full Gera Tram Network Summary ---');
  console.log(`Public JSON:   ${PUBLIC_FILE} (${(Buffer.byteLength(compact, 'utf8') / 1024).toFixed(1)} kB)`);
  console.log(`Bounds (m):    X [${bounds.minX}, ${bounds.maxX}] x Z [${bounds.minZ}, ${bounds.maxZ}]`);
  console.log(`Nodes:         ${nodes.length} (switches: ${nodes.filter((n) => n.kind === 'switch').length}, endpoints: ${nodes.filter((n) => n.kind === 'endpoint').length})`);
  console.log(`Segments:      ${segments.length} (shared multi-line blocks: ${sharedBlockCount})`);
  console.log(`Stops bound:   ${dataset.stops.length} (platform-aligned: ${platformAlignedCount})`);
  for (const r of prototypeRoutes) {
    const rLen = roundCm(r.segmentIds.reduce((a, sid) => a + (segById.get(sid)?.lengthMeters ?? 0), 0));
    const firstStop = stopsMap.get(r.stopIds[0])?.name ?? '?';
    const lastStop = stopsMap.get(r.stopIds[r.stopIds.length - 1])?.name ?? '?';
    console.log(`  [${r.id}] ${r.segmentIds.length} segs | ${rLen} m | ${r.stopIds.length} stops (${firstStop} -> ${lastStop})`);
  }
}

main().catch((err) => {
  console.error('Failed to build full Gera tram network:', err);
  process.exit(1);
});
