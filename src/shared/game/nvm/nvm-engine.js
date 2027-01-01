'use strict';

/**
 * nvm-engine.js — NVM generator for Silkroad Online, running in the browser.
 *
 * Faithful port of tools/nvm-generator.js with ALL file I/O replaced by
 * in-memory lookups: it takes the .m/.o2 buffers the caller read off the user's
 * disk plus the live object cache, and produces NVM buffers. No upload, no
 * session, no server — the tab that owns the map data generates the navmesh.
 *
 * Usage: const { generateNVMs } = await import('@/shared/game/nvm/nvm-engine');
 */

import { isTileTooSteep, TILE_FLAG_BLOCKED, TILE_FLAG_FORCE_WALKABLE } from './nvm-slope';

// ─── Buffer helpers ─────────────────────────────────────────────────────────────
function toDataView(buf) {
  if (buf instanceof DataView) return buf;
  if (buf instanceof ArrayBuffer) return new DataView(buf);
  if (buf.buffer) return new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  throw new Error('Invalid buffer type');
}

function toUint8(buf) {
  if (buf instanceof Uint8Array) return buf;
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  if (buf.buffer) return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  throw new Error('Invalid buffer type');
}

// ─── Constants ──────────────────────────────────────────────────────────────────
const TILE_SIZE = 20;
const REGION_TILES = 96;
const REGION_SIZE = REGION_TILES * TILE_SIZE; // 1920
const BLOCK_COUNT = 6;
const BLOCK_TILES = 16;
const BLOCK_VERTS = 17;

const NVM_SIGNATURE = 'JMXVNVM 1000';

const DIR_SOUTH = 0;
const DIR_WEST = 1;
const DIR_NORTH = 2;
const DIR_EAST = 3;

// Server-side: all supplements enabled, no env-var config
const DISABLED_SUPPLEMENTS = new Set();
const ASSIGN_BBOX_MARGIN = 0;
const ASSIGN_OVERLAP_MODE = 'sat';
const ASSIGN_USE_FLOAT32 = false;

function supplementEnabled(name) {
  const key = String(name || '').trim().toLowerCase();
  return !DISABLED_SUPPLEMENTS.has(key);
}

// ─── Mini-cache accessor functions ──────────────────────────────────────────────

function getNavMeshData(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].navMeshData) || null;
}

function checkObjectHasNavmesh(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].hasNavmesh) || false;
}

function getOutlineEdgeCount(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].outlineEdgeCount) || 0;
}

function getNavBoundingBox(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].navBBox) || null;
}

function getBmsBoundingBox(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].bmsBBox) || null;
}

function getBsrMeshBoundingBoxes(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].meshBBoxList) || [];
}

function getBsrMeshUnionBoundingBox(objID, miniCache) {
  const boxes = getBsrMeshBoundingBoxes(objID, miniCache);
  if (!boxes || boxes.length === 0) return null;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  let found = false;
  for (const bb of boxes) {
    if (!bb) continue;
    found = true;
    if (bb.minX < minX) minX = bb.minX;
    if (bb.minZ < minZ) minZ = bb.minZ;
    if (bb.maxX > maxX) maxX = bb.maxX;
    if (bb.maxZ > maxZ) maxZ = bb.maxZ;
  }
  return found ? { minX, minZ, maxX, maxZ, width: maxX - minX, depth: maxZ - minZ } : null;
}

function getAutoMeshUnionBoundingBox(objID, miniCache) {
  // AUTO_MESH_UNION_MODE is empty on server (no env var), so always return null
  return null;
}

function getRootMeshPath(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].rootMeshPath) || null;
}

function getCompoundMeshPaths(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].meshPaths) || [];
}

// meshPath -> geometry, built once per miniCache. This used to be a linear scan
// over Object.keys(miniCache) on EVERY lookup, and the lookup sits three loops
// deep (per cell × per object × per mesh, plus once per triangle-hit count), so
// a region with a few thousand cached objects spent essentially all of its time
// re-allocating a key array. Same first-match-wins order as the old scan
// (Object.keys order, then triangleGeom key order), so output is unchanged.
const _triGeomIndexCache = new WeakMap();

function getTriGeomIndex(miniCache) {
  let index = _triGeomIndexCache.get(miniCache);
  if (index) return index;
  index = new Map();
  for (const key of Object.keys(miniCache)) {
    const entry = miniCache[key];
    if (!entry || !entry.triangleGeom) continue;
    for (const relPath of Object.keys(entry.triangleGeom)) {
      if (!index.has(relPath)) index.set(relPath, entry.triangleGeom[relPath]);
    }
  }
  _triGeomIndexCache.set(miniCache, index);
  return index;
}

function getBmsTriangleGeometry(relPath, miniCache) {
  if (!relPath) return null;
  return getTriGeomIndex(miniCache).get(relPath) || null;
}

function getBsrBoundingBox(objID, miniCache) {
  return (miniCache[objID] && miniCache[objID].bsrBBox) || null;
}

function getBoundingBox(objID, miniCache) {
  const autoMeshUnionBB = getAutoMeshUnionBoundingBox(objID, miniCache);
  if (autoMeshUnionBB) return autoMeshUnionBB;

  // Priority 1: navmesh bbox
  const bb = getNavBoundingBox(objID, miniCache);
  if (bb) return bb;

  // Priority 2: BSR CollisionBox01
  const bsrBB = getBsrBoundingBox(objID, miniCache);
  if (bsrBB) return bsrBB;

  return null;
}

function isTinyTreeRootLargeSecondTiny(objID, miniCache) {
  const entry = miniCache[objID];
  if (!entry) return false;
  const bsrPath = (entry.resolvedBsrPath || entry.path || '').toLowerCase();
  if (!bsrPath.includes('tree')) return false;
  const navBB = getNavBoundingBox(objID, miniCache);
  const meshBoxes = getBsrMeshBoundingBoxes(objID, miniCache);
  if (!navBB || !meshBoxes || meshBoxes.length !== 2 || !meshBoxes[0] || !meshBoxes[1]) return false;
  const navMax = Math.max(navBB.width, navBB.depth);
  const mesh0Max = Math.max(meshBoxes[0].width, meshBoxes[0].depth);
  const mesh1Max = Math.max(meshBoxes[1].width, meshBoxes[1].depth);
  return navMax <= 20 && mesh0Max >= 40 && mesh1Max <= 20;
}

function isTinyTreeRootTinySecondLargeBsr100(objID, miniCache) {
  const entry = miniCache[objID];
  if (!entry) return false;
  const bsrPath = (entry.resolvedBsrPath || entry.path || '').toLowerCase();
  if (!bsrPath.includes('tree')) return false;
  const navBB = getNavBoundingBox(objID, miniCache);
  const meshBoxes = getBsrMeshBoundingBoxes(objID, miniCache);
  const bsrBB = getBsrBoundingBox(objID, miniCache);
  if (!navBB || !meshBoxes || meshBoxes.length !== 2 || !meshBoxes[0] || !meshBoxes[1] || !bsrBB) return false;
  const navMax = Math.max(navBB.width, navBB.depth);
  const mesh0Max = Math.max(meshBoxes[0].width, meshBoxes[0].depth);
  const mesh1Max = Math.max(meshBoxes[1].width, meshBoxes[1].depth);
  const bsrMax = Math.max(bsrBB.width, bsrBB.depth);
  return navMax <= 20 && mesh0Max <= 20 && mesh1Max >= 60 && bsrMax <= 100;
}

// ─── Geometry/math helpers ──────────────────────────────────────────────────────

function expandBoundingBox(bb, margin) {
  if (margin === undefined) margin = ASSIGN_BBOX_MARGIN;
  if (!bb || !(margin > 0)) return bb;
  const minX = bb.minX - margin;
  const minZ = bb.minZ - margin;
  const maxX = bb.maxX + margin;
  const maxZ = bb.maxZ + margin;
  return { minX, minZ, maxX, maxZ, width: maxX - minX, depth: maxZ - minZ };
}

function _f32(v) {
  return ASSIGN_USE_FLOAT32 ? Math.fround(v) : v;
}

function blendBoundingBoxes(a, b, alpha) {
  if (!a || !b) return null;
  const minX = a.minX + (b.minX - a.minX) * alpha;
  const minZ = a.minZ + (b.minZ - a.minZ) * alpha;
  const maxX = a.maxX + (b.maxX - a.maxX) * alpha;
  const maxZ = a.maxZ + (b.maxZ - a.maxZ) * alpha;
  return { minX, minZ, maxX, maxZ, width: maxX - minX, depth: maxZ - minZ };
}

function _pointInTriXZ(px, pz, A, B, C) {
  const s1 = (px - B.x) * (A.z - B.z) - (A.x - B.x) * (pz - B.z);
  const s2 = (px - C.x) * (B.z - C.z) - (B.x - C.x) * (pz - C.z);
  const s3 = (px - A.x) * (C.z - A.z) - (C.x - A.x) * (pz - A.z);
  return !((s1 < 0 || s2 < 0 || s3 < 0) && (s1 > 0 || s2 > 0 || s3 > 0));
}

function _triRectOverlap(tri, minX, minZ, maxX, maxZ) {
  for (const v of tri) if (v.x >= minX && v.x <= maxX && v.z >= minZ && v.z <= maxZ) return true;
  for (let i = 0; i < 3; i++) {
    const a = tri[i], b = tri[(i+1)%3];
    if (_lineRectHit(a.x,a.z,b.x,b.z,minX,minZ,maxX,maxZ)) return true;
  }
  const [A,B,C] = tri;
  if (_pointInTriXZ(minX, minZ, A, B, C)) return true;
  if (_pointInTriXZ(maxX, minZ, A, B, C)) return true;
  if (_pointInTriXZ(minX, maxZ, A, B, C)) return true;
  if (_pointInTriXZ(maxX, maxZ, A, B, C)) return true;
  return false;
}

function _lineRectHit(x1,z1,x2,z2,minX,minZ,maxX,maxZ) {
  function code(x,z){let c=0;if(x<minX)c|=1;else if(x>maxX)c|=2;if(z<minZ)c|=4;else if(z>maxZ)c|=8;return c;}
  let c1=code(x1,z1),c2=code(x2,z2);
  for(let iter=0;iter<20;iter++){if(!(c1|c2))return true;if(c1&c2)return false;const c=c1||c2;let x,z;if(c&8){x=x1+(x2-x1)*(maxZ-z1)/(z2-z1);z=maxZ;}else if(c&4){x=x1+(x2-x1)*(minZ-z1)/(z2-z1);z=minZ;}else if(c&2){z=z1+(z2-z1)*(maxX-x1)/(x2-x1);x=maxX;}else{z=z1+(z2-z1)*(minX-x1)/(x2-x1);x=minX;}if(c===c1){x1=x;z1=z;c1=code(x,z);}else{x2=x;z2=z;c2=code(x,z);}}
  return false;
}

// One-entry cos/sin memo. _transformXZ runs once per triangle VERTEX, i.e. three
// Math.cos + three Math.sin per triangle, for a yaw that never changes (nothing
// in this file ever assigns obj.yaw). Callers always sweep one object at a time,
// so a single-slot cache keyed on object identity hits ~100%. Bit-identical:
// same input, same IEEE result.
let _txMemoObj = null, _txMemoCos = 0, _txMemoSin = 0;

function _transformXZ(localX, localZ, obj) {
  if (obj !== _txMemoObj) {
    _txMemoObj = obj;
    _txMemoCos = _f32(Math.cos(obj.yaw));
    _txMemoSin = _f32(Math.sin(obj.yaw));
  }
  const cos = _txMemoCos, sin = _txMemoSin;
  return {
    x: _f32(_f32(obj.posX) + _f32(_f32(localX) * cos - _f32(localZ) * sin)),
    z: _f32(_f32(obj.posZ) + _f32(_f32(localX) * sin + _f32(localZ) * cos)),
  };
}

function _worldAabbFromLocalBBox(bb, obj) {
  const p0 = _transformXZ(bb.minX, bb.minZ, obj);
  const p1 = _transformXZ(bb.maxX, bb.minZ, obj);
  const p2 = _transformXZ(bb.maxX, bb.maxZ, obj);
  const p3 = _transformXZ(bb.minX, bb.maxZ, obj);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of [p0, p1, p2, p3]) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, minZ, maxX, maxZ };
}

function _buildClientQuadFromLocalBBox(bb, obj, yawOverride) {
  if (yawOverride === undefined) yawOverride = obj.yaw;
  const cos = _f32(Math.cos(yawOverride));
  const sin = _f32(Math.sin(yawOverride));
  const corners = [
    { x: bb.minX, z: bb.minZ },
    { x: bb.minX, z: bb.maxZ },
    { x: bb.maxX, z: bb.maxZ },
    { x: bb.maxX, z: bb.minZ },
  ].map(({ x, z }) => ({
    x: _f32(_f32(obj.posX) + _f32(_f32(x) * cos - _f32(z) * sin)),
    z: _f32(_f32(obj.posZ) + _f32(_f32(x) * sin + _f32(z) * cos)),
  }));
  let minX = corners[0].x;
  let minZ = corners[0].z;
  let maxX = corners[0].x;
  let maxZ = corners[0].z;
  for (let i = 1; i < corners.length; i++) {
    const p = corners[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const edges = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) & 3];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const useZX = Math.abs(dz) >= Math.abs(dx);
    let slope = 0;
    let intercept = useZX ? a.z : a.x;
    if (useZX) {
      if (Math.abs(dx) >= 1e-6) {
        slope = _f32(dz / dx);
        intercept = _f32(a.z - a.x * slope);
      }
    } else if (Math.abs(dz) >= 1e-6) {
      slope = _f32(dx / dz);
      intercept = _f32(a.x - a.z * slope);
    }
    const ref = corners[(i + 2) & 3];
    const refAxis = useZX ? ref.z : ref.x;
    const refLine = useZX ? _f32(ref.x * slope + intercept) : _f32(ref.z * slope + intercept);
    const insideLess = refLine < refAxis && refLine !== refAxis;
    edges.push({ useZX, slope, intercept, insideLess });
  }
  return { minX, minZ, maxX, maxZ, corners, edges };
}

function _clientQuadOverlap(localObjBB, obj, cell) {
  const objQuad = _buildClientQuadFromLocalBBox(localObjBB, obj);
  const cellQuad = _buildClientQuadFromLocalBBox(
    {
      minX: cell.tx * TILE_SIZE,
      minZ: cell.tz * TILE_SIZE,
      maxX: (cell.tx + cell.tw) * TILE_SIZE,
      maxZ: (cell.tz + cell.th) * TILE_SIZE,
      width: cell.tw * TILE_SIZE,
      depth: cell.th * TILE_SIZE,
    },
    { posX: 0, posZ: 0, yaw: 0 },
    0,
  );
  if (!(((cellQuad.minX <= objQuad.maxX) || (cellQuad.minZ <= objQuad.maxZ)) &&
      ((objQuad.minX <= cellQuad.maxX) || (objQuad.minZ <= cellQuad.maxZ)))) {
    return false;
  }
  for (const edge of cellQuad.edges) {
    let separated = true;
    for (const corner of objQuad.corners) {
      const axisValue = edge.useZX ? corner.z : corner.x;
      const lineValue = edge.useZX
        ? _f32(corner.x * edge.slope + edge.intercept)
        : _f32(corner.z * edge.slope + edge.intercept);
      const sideLess = lineValue < axisValue && lineValue !== axisValue;
      if (sideLess === edge.insideLess) {
        separated = false;
        break;
      }
    }
    if (separated) return false;
  }
  return true;
}

function getSyntheticHalfExtent(objID) {
  void objID;
  return 0;
}

// ─── Parse .m (terrain mesh) file ───────────────────────────────────────────────
function parseMFile(buffer) {
  const view = toDataView(buffer);
  const bytes = toUint8(buffer);
  let off = 12; // skip "JMXVMAPM1000" sig

  const blocks = [];
  for (let bz = 0; bz < BLOCK_COUNT; bz++) {
    for (let bx = 0; bx < BLOCK_COUNT; bx++) {
      const flag = view.getUint32(off, true); off += 4;
      const envID = view.getUint16(off, true); off += 2;

      const vertices = new Float32Array(BLOCK_VERTS * BLOCK_VERTS);
      const texIDs = new Uint16Array(BLOCK_VERTS * BLOCK_VERTS);
      const brightness = new Uint8Array(BLOCK_VERTS * BLOCK_VERTS);
      for (let vz = 0; vz < BLOCK_VERTS; vz++) {
        for (let vx = 0; vx < BLOCK_VERTS; vx++) {
          const idx = vz * BLOCK_VERTS + vx;
          vertices[idx] = view.getFloat32(off, true); off += 4;
          const raw = view.getUint16(off, true); off += 2;
          texIDs[idx] = raw & 0x3FF;
          brightness[idx] = bytes[off]; off += 1;
        }
      }

      // water
      const waterType = view.getInt8(off); off += 1;
      const waterWaveType = bytes[off]; off += 1;
      const waterHeight = view.getFloat32(off, true); off += 4;

      // 16x16 tiles
      const tiles = new Uint16Array(BLOCK_TILES * BLOCK_TILES);
      for (let tz = 0; tz < BLOCK_TILES; tz++) {
        for (let tx = 0; tx < BLOCK_TILES; tx++) {
          tiles[tz * BLOCK_TILES + tx] = view.getUint16(off, true);
          off += 2;
        }
      }

      // heightMax, heightMin, reserved(20)
      off += 4 + 4 + 20;

      blocks.push({ bx, bz, flag, envID, vertices, texIDs, brightness, tiles, waterType, waterWaveType, waterHeight });
    }
  }

  return blocks;
}

// ─── Parse .o2 (object placements) file ─────────────────────────────────────────
function parseO2File(buffer, targetRegionID) {
  const view = toDataView(buffer);
  const bytes = toUint8(buffer);
  let off = 12; // skip "JMXVMAPO1001" sig

  const seen = new Map();

  for (let gz = 0; gz < 6; gz++) {
    for (let gx = 0; gx < 6; gx++) {
      for (let lod = 0; lod < 4; lod++) {
        const count = view.getUint16(off, true); off += 2;
        for (let e = 0; e < count; e++) {
          const objID = view.getUint32(off, true); off += 4;
          const posX = view.getFloat32(off, true); off += 4;
          const posY = view.getFloat32(off, true); off += 4;
          const posZ = view.getFloat32(off, true); off += 4;
          const type = view.getInt16(off, true); off += 2;
          const yaw = view.getFloat32(off, true); off += 4;
          const uid = view.getInt16(off, true); off += 2;
          const short0 = view.getInt16(off, true); off += 2;
          const isBig = bytes[off]; off += 1;
          const isStruct = bytes[off]; off += 1;
          const regionID = view.getUint16(off, true); off += 2;

          if (regionID === targetRegionID) {
            const key = regionID + ':' + uid + ':' + objID;
            if (!seen.has(key)) {
              seen.set(key, { objID, posX, posY, posZ, type, yaw, uid, short0, isBig, isStruct, regionID });
            }
          }
        }
      }
    }
  }

  return [...seen.values()];
}

// ─── Parse .o2 (all objects, no region filter) ──────────────────────────────────
function parseO2FileAll(buffer) {
  const view = toDataView(buffer);
  const bytes = toUint8(buffer);
  let off = 12;
  const seen = new Map();
  for (let gz = 0; gz < 6; gz++) {
    for (let gx = 0; gx < 6; gx++) {
      for (let lod = 0; lod < 4; lod++) {
        const count = view.getUint16(off, true); off += 2;
        for (let e = 0; e < count; e++) {
          const objID = view.getUint32(off, true); off += 4;
          const posX = view.getFloat32(off, true); off += 4;
          const posY = view.getFloat32(off, true); off += 4;
          const posZ = view.getFloat32(off, true); off += 4;
          const type = view.getInt16(off, true); off += 2;
          const yaw = view.getFloat32(off, true); off += 4;
          const uid = view.getInt16(off, true); off += 2;
          const short0 = view.getInt16(off, true); off += 2;
          const isBig = bytes[off]; off += 1;
          const isStruct = bytes[off]; off += 1;
          const regionID = view.getUint16(off, true); off += 2;
          const key = regionID + ':' + uid + ':' + objID;
          let row = seen.get(key);
          if (!row) {
            row = {
              objID, posX, posY, posZ, type, yaw, uid, short0, isBig, isStruct, regionID,
              hostBlocks: new Set(),
            };
            seen.set(key, row);
          }
          row.hostBlocks.add(gx + ',' + gz);
        }
      }
    }
  }
  return [...seen.values()].map(obj => ({
    ...obj,
    hostBlocks: obj.hostBlocks ? [...obj.hostBlocks] : null,
  }));
}

// ─── Objects reached through links ─────────────────────────────────────────────
// Joymax's navmeshes also hold objects of the adjacent .o2 files that share a
// linked outline edge (see computeObjectLinks) with an object of the region's
// own set: the next span of a bridge, the gate standing in a tower. Without
// them the link cannot be written and the game refuses the move there.
// Measured against 200 stock regions with objects: one step from the region's
// own objects, candidates listed in the 8 adjacent .o2 only (objects found only
// two regions away are never taken: 0 of 8), gives 176 regions identical for
// the game; taken transitively or from the ±2 window it gives 158-174. The ~13
// objects still apart sit around one fortress (17733-17737) where stock is
// asymmetric for the same geometry (a wall's home region takes its linked
// neighbour, the neighbour's home does not): generation-order effects of the
// original tool, not recoverable from the data.

function worldLinkEdges(obj, miniCache) {
  const nm = getNavMeshData(obj.objID ?? obj.assetID, miniCache);
  const src = linkEdgesOf(nm);
  if (src.length === 0) return null;
  const cos = Math.cos(obj.yaw), sin = Math.sin(obj.yaw);
  const edges = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const e of src) {
    if (e.src >= nm.vertices.length || e.dst >= nm.vertices.length) continue;
    const v1 = nm.vertices[e.src], v2 = nm.vertices[e.dst];
    const w1x = v1.x * cos - v1.z * sin + obj.posX, w1z = v1.x * sin + v1.z * cos + obj.posZ;
    const w2x = v2.x * cos - v2.z * sin + obj.posX, w2z = v2.x * sin + v2.z * cos + obj.posZ;
    edges.push([w1x, w1z, w2x, w2z]);
    minX = Math.min(minX, w1x, w2x); maxX = Math.max(maxX, w1x, w2x);
    minZ = Math.min(minZ, w1z, w2z); maxZ = Math.max(maxZ, w1z, w2z);
  }
  return edges.length ? { edges, minX, maxX, minZ, maxZ } : null;
}

function linkEdgesTouch(a, b) {
  const T = LINK_EDGE_TOLERANCE;
  if (a.maxX + T < b.minX || b.maxX + T < a.minX || a.maxZ + T < b.minZ || b.maxZ + T < a.minZ) return false;
  for (const p of a.edges) {
    for (const q of b.edges) {
      const fwd = Math.hypot(p[0] - q[0], p[1] - q[1]) < T && Math.hypot(p[2] - q[2], p[3] - q[3]) < T;
      const rev = Math.hypot(p[0] - q[2], p[1] - q[3]) < T && Math.hypot(p[2] - q[0], p[3] - q[1]) < T;
      if (fwd || rev) return true;
    }
  }
  return false;
}

function addLinkedNeighbourObjects(seen, rx, ry, o2Files, miniCache) {
  const pool = new Map();
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const buf = o2Files.get((ry + dy) + '/' + (rx + dx));
      if (!buf) continue;
      let objs;
      try { objs = parseO2FileAll(buf); } catch { continue; } // reported by the region scan
      for (const o of objs) {
        const key = o.regionID + ':' + o.uid + ':' + o.objID;
        if (seen.has(key) || pool.has(key)) continue;
        if (!checkObjectHasNavmesh(o.objID, miniCache)) continue;
        const homeRx = o.regionID & 0xFF, homeRy = (o.regionID >> 8) & 0xFF;
        pool.set(key, {
          ...o,
          posX: o.posX + (homeRx - rx) * REGION_SIZE,
          posZ: o.posZ + (homeRy - ry) * REGION_SIZE,
          hostBlocks: null,
        });
      }
    }
  }
  if (pool.size === 0) return;

  const edgeCache = new Map();
  const edgesOf = (key, obj) => {
    if (!edgeCache.has(key)) edgeCache.set(key, worldLinkEdges(obj, miniCache));
    return edgeCache.get(key);
  };
  const own = [...seen].filter(([, o]) => checkObjectHasNavmesh(o.objID, miniCache));
  const added = [];
  for (const [key, cand] of pool) {
    const ce = edgesOf(key, cand);
    if (!ce) continue;
    if (own.some(([fk, f]) => { const fe = edgesOf(fk, f); return fe && linkEdgesTouch(fe, ce); })) {
      added.push([key, cand]);
    }
  }
  for (const [key, cand] of added) seen.set(key, cand);
}

// ─── Per-cell object cap ────────────────────────────────────────────────────────
// A cell stores its object count in one BYTE (CRTNavCellQuad::Load), so 255 is
// the hard limit. An object left out of a cell cannot be stepped on from it in
// game: count the overflow so the run can say so instead of dropping silently.
function cellHasObjectRoom(cell) {
  if (cell.objIndices.length < 255) return true;
  cell.objOverflow = (cell.objOverflow || 0) + 1;
  return false;
}

// ─── Compute object links ───────────────────────────────────────────────────────
// Joymax's object links, recovered from the stock navmeshes (300 regions,
// 4296 objects with 2+ links: every list identical, order included):
//   • every outline edge counts, whatever its flag (blocked flag-3 edges of a
//     tower and of the gate standing in it are linked too);
//   • two edges of two objects are linked when both endpoints match within 4
//     units (forward or reversed); linked pairs reach 3.96, unlinked start 4.02;
//   • an edge keeps every partner it has (855 stock edges have two);
//   • pairs i < j in object order, i's edges outer, j's edges inner, each link
//     appended to both lists as found: no sort, no 0xFFFF sentinel (stock has
//     32 sentinels in 118888 links). The game takes the first entry whose own
//     edge matches (CRTNavMeshTerrain::MoveInInstance), hence the order; an
//     edge without an entry is refused exactly like a sentinel.
// No region-bounds filter: the game resolves an object link in the link table
// of the region the move is computed in, BEFORE the move steps into the next
// region (MoveInInstance: the aw[2] lookup, then StepRegion), so a pair
// straddling the border must be linked here or the bridge is a wall there.
const LINK_EDGE_TOLERANCE = 4.0;

function linkEdgesOf(nm) {
  return nm ? (nm.linkEdges || nm.outlineEdges || []) : [];
}

function computeObjectLinks(nvmObjects, hostRegionID, miniCache) {
  void hostRegionID;
  const T = LINK_EDGE_TOLERANCE;
  const objEdges = nvmObjects.map((obj) => {
    const nm = getNavMeshData(obj.assetID, miniCache);
    const src = linkEdgesOf(nm);
    if (src.length === 0) return null;
    const cos = Math.cos(obj.yaw), sin = Math.sin(obj.yaw);
    const edges = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const e of src) {
      if (e.src >= nm.vertices.length || e.dst >= nm.vertices.length) continue;
      const v1 = nm.vertices[e.src], v2 = nm.vertices[e.dst];
      const w1x = v1.x * cos - v1.z * sin + obj.posX, w1z = v1.x * sin + v1.z * cos + obj.posZ;
      const w2x = v2.x * cos - v2.z * sin + obj.posX, w2z = v2.x * sin + v2.z * cos + obj.posZ;
      edges.push({ w1x, w1z, w2x, w2z, origIdx: e.origIdx });
      minX = Math.min(minX, w1x, w2x); maxX = Math.max(maxX, w1x, w2x);
      minZ = Math.min(minZ, w1z, w2z); maxZ = Math.max(maxZ, w1z, w2z);
    }
    return edges.length ? { edges, minX, maxX, minZ, maxZ } : null;
  });

  for (let i = 0; i < nvmObjects.length; i++) {
    const di = objEdges[i];
    if (!di) continue;
    for (let j = i + 1; j < nvmObjects.length; j++) {
      const dj = objEdges[j];
      if (!dj) continue;
      if (di.maxX + T < dj.minX || dj.maxX + T < di.minX ||
          di.maxZ + T < dj.minZ || dj.maxZ + T < di.minZ) continue;
      for (const ei of di.edges) {
        for (const ej of dj.edges) {
          const fwd = Math.hypot(ei.w1x - ej.w1x, ei.w1z - ej.w1z) < T && Math.hypot(ei.w2x - ej.w2x, ei.w2z - ej.w2z) < T;
          const rev = Math.hypot(ei.w1x - ej.w2x, ei.w1z - ej.w2z) < T && Math.hypot(ei.w2x - ej.w1x, ei.w2z - ej.w1z) < T;
          if (!fwd && !rev) continue;
          nvmObjects[i].links.push({ linkedObjID: j, linkedObjEdgeID: ej.origIdx, edgeID: ei.origIdx });
          nvmObjects[j].links.push({ linkedObjID: i, linkedObjEdgeID: ei.origIdx, edgeID: ej.origIdx });
        }
      }
    }
  }
}

// ─── Build heightmap and walkability for a region ────────────────────────────────
function buildRegionData(blocks) {
  const heights = new Float32Array(97 * 97);
  const tileFlags = new Uint16Array(96 * 96);
  const tileTexIDs = new Uint16Array(96 * 96);

  for (const block of blocks) {
    const bx = block.bx, bz = block.bz;

    for (let vz = 0; vz < BLOCK_VERTS; vz++) {
      for (let vx = 0; vx < BLOCK_VERTS; vx++) {
        const gx = bx * BLOCK_TILES + vx;
        const gz = bz * BLOCK_TILES + vz;
        heights[gz * 97 + gx] = block.vertices[vz * BLOCK_VERTS + vx];
      }
    }

    for (let tz = 0; tz < BLOCK_TILES; tz++) {
      for (let tx = 0; tx < BLOCK_TILES; tx++) {
        const gx = bx * BLOCK_TILES + tx;
        const gz = bz * BLOCK_TILES + tz;
        const tileIdx = gz * REGION_TILES + gx;
        tileFlags[tileIdx] = block.tiles[tz * BLOCK_TILES + tx];
      }
    }

    for (let tz = 0; tz < BLOCK_TILES; tz++) {
      for (let tx = 0; tx < BLOCK_TILES; tx++) {
        const gx = bx * BLOCK_TILES + tx;
        const gz = bz * BLOCK_TILES + tz;
        const tileIdx = gz * REGION_TILES + gx;
        const sw = block.texIDs[tz * BLOCK_VERTS + tx];
        const nw = block.texIDs[(tz + 1) * BLOCK_VERTS + tx];
        const se = block.texIDs[tz * BLOCK_VERTS + (tx + 1)];
        const ne = block.texIDs[(tz + 1) * BLOCK_VERTS + (tx + 1)];
        tileTexIDs[tileIdx] =
          (sw === nw || sw === se || sw === ne) ? sw :
          (nw === se || nw === ne) ? nw :
          (se === ne) ? se :
          sw;
      }
    }
  }

  return { heights, tileFlags, tileTexIDs };
}

// ─── Walkability check ──────────────────────────────────────────────────────────
function computeWalkability(blocks, tileFlags) {
  const walkable = new Uint8Array(96 * 96);

  for (const block of blocks) {
    const bx = block.bx, bz = block.bz;
    for (let tz = 0; tz < BLOCK_TILES; tz++) {
      for (let tx = 0; tx < BLOCK_TILES; tx++) {
        const gx = bx * BLOCK_TILES + tx;
        const gz = bz * BLOCK_TILES + tz;
        const idx = gz * 96 + gx;

        if (tileFlags[idx] & TILE_FLAG_BLOCKED) {
          walkable[idx] = 0;
          continue;
        }
        // Editor override only: Joymax has no .m bit that beats the slope.
        if (tileFlags[idx] & TILE_FLAG_FORCE_WALKABLE) {
          walkable[idx] = 1;
          continue;
        }

        const h00 = block.vertices[tz * BLOCK_VERTS + tx];
        const h10 = block.vertices[tz * BLOCK_VERTS + (tx + 1)];
        const h01 = block.vertices[(tz + 1) * BLOCK_VERTS + tx];
        const h11 = block.vertices[(tz + 1) * BLOCK_VERTS + (tx + 1)];

        // Shared with the collision brush, which shows the same verdict.
        walkable[idx] = isTileTooSteep(h00, h10, h01, h11) ? 0 : 1;
      }
    }
  }

  return walkable;
}

// ─── Cell generation ─────────────────────────────────────────────────────────────
// Joymax's partition, recovered from the stock navmeshes: identical cells, in
// the identical order, on all 3437 stock regions that have a .m (objects or
// not). One row-major sweep over the 96×96 tiles; at each tile not yet in a
// cell, a cell of that tile's kind (open / blocked) grows right while the next
// tile is free and of the same kind, up to 12 tiles, then down by whole rows
// of that width, up to 12 rows. Open cells come first, blocked cells after,
// each in sweep order. (The object-count size table 48/32/24/19/16/13/12 seen
// in some stock files only appears in regions with no .m in the client: every
// playable region uses 12.) Matching it keeps a regenerated region's cells
// where its stock neighbours' global edges expect them.
const MAX_CELL_TILES = 12;

function generateCells(walkable) {
  const used = new Uint8Array(96 * 96);
  const openCells = [];
  const blockedCells = [];
  for (let tz = 0; tz < 96; tz++) {
    for (let tx = 0; tx < 96; tx++) {
      const i = tz * 96 + tx;
      if (used[i]) continue;
      const open = walkable[i] ? 1 : 0;
      let tw = 1;
      while (tx + tw < 96 && tw < MAX_CELL_TILES && !used[i + tw] && (walkable[i + tw] ? 1 : 0) === open) tw++;
      let th = 1;
      grow: while (tz + th < 96 && th < MAX_CELL_TILES) {
        for (let dx = 0; dx < tw; dx++) {
          const j = (tz + th) * 96 + tx + dx;
          if (used[j] || (walkable[j] ? 1 : 0) !== open) break grow;
        }
        th++;
      }
      for (let dz = 0; dz < th; dz++) used.fill(1, (tz + dz) * 96 + tx, (tz + dz) * 96 + tx + tw);
      (open ? openCells : blockedCells).push({ tx, tz, tw, th });
    }
  }
  return { openCells, blockedCells };
}

// ─── buildCellTileInfo ──────────────────────────────────────────────────────────
function buildCellTileInfo(allCells) {
  const open = new Uint8Array(96 * 96);
  for (const cell of allCells) {
    for (let dz = 0; dz < cell.th; dz++) {
      for (let dx = 0; dx < cell.tw; dx++) {
        open[(cell.tz + dz) * 96 + (cell.tx + dx)] = cell.isOpen ? 1 : 0;
      }
    }
  }
  const comp = new Int32Array(96 * 96).fill(-1);
  const qx = new Int16Array(96 * 96);
  const qz = new Int16Array(96 * 96);
  let nextId = 0;
  for (let tz = 0; tz < 96; tz++) {
    for (let tx = 0; tx < 96; tx++) {
      const start = tz * 96 + tx;
      if (comp[start] >= 0) continue;
      const targetOpen = open[start];
      let head = 0, tail = 0;
      comp[start] = nextId;
      qx[tail] = tx;
      qz[tail] = tz;
      tail++;
      while (head < tail) {
        const x = qx[head];
        const z = qz[head];
        head++;
        if (x > 0) {
          const ni = z * 96 + x - 1;
          if (comp[ni] < 0 && open[ni] === targetOpen) {
            comp[ni] = nextId;
            qx[tail] = x - 1;
            qz[tail] = z;
            tail++;
          }
        }
        if (x < 95) {
          const ni = z * 96 + x + 1;
          if (comp[ni] < 0 && open[ni] === targetOpen) {
            comp[ni] = nextId;
            qx[tail] = x + 1;
            qz[tail] = z;
            tail++;
          }
        }
        if (z > 0) {
          const ni = (z - 1) * 96 + x;
          if (comp[ni] < 0 && open[ni] === targetOpen) {
            comp[ni] = nextId;
            qx[tail] = x;
            qz[tail] = z - 1;
            tail++;
          }
        }
        if (z < 95) {
          const ni = (z + 1) * 96 + x;
          if (comp[ni] < 0 && open[ni] === targetOpen) {
            comp[ni] = nextId;
            qx[tail] = x;
            qz[tail] = z + 1;
            tail++;
          }
        }
      }
      nextId++;
    }
  }
  return { open, comp };
}

// ─── Object-to-cell assignment ──────────────────────────────────────────────────
function assignObjectsToCells(allCells, nvmObjects, miniCache) {
    function cellsTouch(a, b) {
      if (!!a.isOpen !== !!b.isOpen) return false;
      const xOverlap = Math.min(a.tx + a.tw, b.tx + b.tw) - Math.max(a.tx, b.tx);
      const zOverlap = Math.min(a.tz + a.th, b.tz + b.th) - Math.max(a.tz, b.tz);
      const verticalTouch = xOverlap > 0 && (a.tz + a.th === b.tz || b.tz + b.th === a.tz);
      const horizontalTouch = zOverlap > 0 && (a.tx + a.tw === b.tx || b.tx + b.tw === a.tx);
      return verticalTouch || horizontalTouch;
    }

    function cellContainsTile(cell, tx, tz) {
      return tx >= cell.tx && tx < cell.tx + cell.tw && tz >= cell.tz && tz < cell.tz + cell.th;
    }

    function cellContainsAxisCenter(obj, cell) {
      const minX = cell.tx * TILE_SIZE;
      const minZ = cell.tz * TILE_SIZE;
      const maxX = (cell.tx + cell.tw) * TILE_SIZE;
      const maxZ = (cell.tz + cell.th) * TILE_SIZE;
      return (obj.posX >= minX && obj.posX <= maxX) || (obj.posZ >= minZ && obj.posZ <= maxZ);
    }

    function cellContainsPoint(cell, x, z) {
      const minX = cell.tx * TILE_SIZE;
      const minZ = cell.tz * TILE_SIZE;
      const maxX = (cell.tx + cell.tw) * TILE_SIZE;
      const maxZ = (cell.tz + cell.th) * TILE_SIZE;
      return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
    }

    function cellCenterDistTiles(obj, cell) {
      const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
      const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
      const cellCX = (cMinX + cMaxX) / 2, cellCZ = (cMinZ + cMaxZ) / 2;
      return Math.hypot(cellCX - obj.posX, cellCZ - obj.posZ) / TILE_SIZE;
    }

    function satHitCellWithBBox(obj, bb, cell) {
      if (!bb) return false;
      const cos = _f32(Math.cos(obj.yaw)), sin = _f32(Math.sin(obj.yaw));
      const bbCX = _f32((bb.minX + bb.maxX) / 2), bbCZ = _f32((bb.minZ + bb.maxZ) / 2);
      const hw = _f32(bb.width / 2), hd = _f32(bb.depth / 2);
      const obbCX = _f32(_f32(obj.posX) + _f32(bbCX * cos - bbCZ * sin));
      const obbCZ = _f32(_f32(obj.posZ) + _f32(bbCX * sin + bbCZ * cos));
      const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
      const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
      const cellHW = _f32((cMaxX - cMinX) / 2), cellHD = _f32((cMaxZ - cMinZ) / 2);
      const cellCX = _f32((cMinX + cMaxX) / 2), cellCZ = _f32((cMinZ + cMaxZ) / 2);
      const dx = _f32(obbCX - cellCX), dz = _f32(obbCZ - cellCZ);
      if (Math.abs(dx) > _f32(cellHW + Math.abs(_f32(hw * cos)) + Math.abs(_f32(hd * sin)))) return false;
      if (Math.abs(dz) > _f32(cellHD + Math.abs(_f32(hw * sin)) + Math.abs(_f32(hd * cos)))) return false;
      const d3 = _f32(dx * cos + dz * sin);
      if (Math.abs(d3) > _f32(hw + Math.abs(_f32(cellHW * cos)) + Math.abs(_f32(cellHD * sin)))) return false;
      const d4 = _f32(-dx * sin + dz * cos);
      if (Math.abs(d4) > _f32(hd + Math.abs(_f32(cellHW * sin)) + Math.abs(_f32(cellHD * cos)))) return false;
      return true;
    }

    function bboxHitsCell(obj, bb, cell) {
      if (ASSIGN_OVERLAP_MODE === 'client_quad') {
        return _clientQuadOverlap(bb, obj, cell);
      }
      return satHitCellWithBBox(obj, bb, cell);
    }

    function hostBlockOverlapRatio(cell, hostBlocks) {
      if (!hostBlocks || hostBlocks.length === 0) return 0;
      const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
      const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
      let covered = 0;
      for (const blockKey of hostBlocks) {
        const parts = blockKey.split(',');
        if (parts.length !== 2) continue;
        const xBlock = parseInt(parts[0], 10);
        const zBlock = parseInt(parts[1], 10);
        if (!Number.isFinite(xBlock) || !Number.isFinite(zBlock)) continue;
        const minX = xBlock * 16 * TILE_SIZE;
        const minZ = zBlock * 16 * TILE_SIZE;
        const maxX = Math.min(REGION_SIZE, minX + 16 * TILE_SIZE);
        const maxZ = Math.min(REGION_SIZE, minZ + 16 * TILE_SIZE);
        const ix0 = Math.max(cMinX, minX);
        const iz0 = Math.max(cMinZ, minZ);
        const ix1 = Math.min(cMaxX, maxX);
        const iz1 = Math.min(cMaxZ, maxZ);
        if (ix1 > ix0 && iz1 > iz0) covered += (ix1 - ix0) * (iz1 - iz0);
      }
      const area = Math.max(1, (cMaxX - cMinX) * (cMaxZ - cMinZ));
      return covered / area;
    }

    function isOutsideLocalRegion(obj) {
      return obj.posX < 0 || obj.posZ < 0 || obj.posX >= REGION_SIZE || obj.posZ >= REGION_SIZE;
    }

    function isOutsideNorthSouth(obj) {
      return obj.posZ < 0 || obj.posZ >= REGION_SIZE;
    }

    function cellsShareXStrip(a, b) {
      return a.tx === b.tx && a.tw === b.tw;
    }

    function cellsShareZStrip(a, b) {
      return a.tz === b.tz && a.th === b.th;
    }

    function sharedBorderDistanceToObject(obj, a, b) {
      if (a.tx + a.tw === b.tx || b.tx + b.tw === a.tx) {
        const borderX = (a.tx + a.tw === b.tx ? b.tx : a.tx) * TILE_SIZE;
        return Math.abs(obj.posX - borderX);
      }
      if (a.tz + a.th === b.tz || b.tz + b.th === a.tz) {
        const borderZ = (a.tz + a.th === b.tz ? b.tz : a.tz) * TILE_SIZE;
        return Math.abs(obj.posZ - borderZ);
      }
      return Infinity;
    }

    function countTriangleHitsForCell(meshPaths, obj, cell) {
      let triHits = 0;
      const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
      const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
      for (const meshPath of meshPaths) {
        const geom = getBmsTriangleGeometry(meshPath, miniCache);
        if (!geom || geom.indices.length === 0) continue;
        const worldBB = _worldAabbFromLocalBBox(geom.bbox, obj);
        if (worldBB.maxX <= cMinX || worldBB.minX >= cMaxX || worldBB.maxZ <= cMinZ || worldBB.minZ >= cMaxZ) continue;
        for (let ti = 0; ti < geom.indices.length; ti += 3) {
          const ia = geom.indices[ti] * 3;
          const ib = geom.indices[ti + 1] * 3;
          const ic = geom.indices[ti + 2] * 3;
          const tri = [
            _transformXZ(geom.positions[ia + 0], geom.positions[ia + 2], obj),
            _transformXZ(geom.positions[ib + 0], geom.positions[ib + 2], obj),
            _transformXZ(geom.positions[ic + 0], geom.positions[ic + 2], obj),
          ];
          if (_triRectOverlap(tri, cMinX, cMinZ, cMaxX, cMaxZ)) triHits++;
        }
      }
      return triHits;
    }

    for (let oi = 0; oi < nvmObjects.length; oi++) {
      const obj = nvmObjects[oi];
      const bb = expandBoundingBox(getBoundingBox(obj.assetID, miniCache));

    if (bb) {
      for (let ci = 0; ci < allCells.length; ci++) {
        const cell = allCells[ci];
        if (!bboxHitsCell(obj, bb, cell)) continue;
        if (!cell.objIndices) cell.objIndices = [];
        if (cellHasObjectRoom(cell)) cell.objIndices.push(oi);
      }
    } else {
      const half = getSyntheticHalfExtent(obj.assetID);
      for (let ci = 0; ci < allCells.length; ci++) {
        const cell = allCells[ci];
        const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
        const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
        const hit = half > 0
          ? !(obj.posX + half <= cMinX || obj.posX - half >= cMaxX || obj.posZ + half <= cMinZ || obj.posZ - half >= cMaxZ)
          : (obj.posX > cMinX && obj.posX < cMaxX && obj.posZ > cMinZ && obj.posZ < cMaxZ);
        if (hit) {
          if (!cell.objIndices) cell.objIndices = [];
          if (cellHasObjectRoom(cell)) cell.objIndices.push(oi);
        }
      }
    }
  }

    const baselineObjectCells = Array.from({ length: nvmObjects.length }, () => []);
    for (let ci = 0; ci < allCells.length; ci++) {
      for (const oi of allCells[ci].objIndices || []) baselineObjectCells[oi].push(ci);
    }
    const dynamicCellObjSets = allCells.map(cell => new Set(cell.objIndices || []));
    function cellHasOtherSameAsset(ci, assetID, selfOi) {
      for (const otherOi of dynamicCellObjSets[ci]) {
        if (otherOi !== selfOi && nvmObjects[otherOi].assetID === assetID) return true;
      }
      return false;
    }

    // Simple compound supplement for large cross-region objects
    for (let oi = 0; oi < nvmObjects.length; oi++) {
      const obj = nvmObjects[oi];
      const entry = miniCache[obj.assetID];
      if (!entry || !(entry.path || '').toLowerCase().endsWith('.cpd')) continue;
      if (!isOutsideLocalRegion(obj)) continue;

      const meshPaths = getCompoundMeshPaths(obj.assetID, miniCache);
      if (!meshPaths || meshPaths.length < 20) continue;

      const candidates = [];
      const seenCandidates = new Uint8Array(allCells.length);
      for (const meshPath of meshPaths) {
        const geom = getBmsTriangleGeometry(meshPath, miniCache);
        if (!geom || geom.indices.length === 0) continue;

        const worldBB = _worldAabbFromLocalBBox(geom.bbox, obj);
        for (let ci = 0; ci < allCells.length; ci++) {
          if (dynamicCellObjSets[ci].has(oi) || seenCandidates[ci]) continue;
          const cell = allCells[ci];
          if (!cellContainsAxisCenter(obj, cell)) continue;

          const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
          const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
          if (worldBB.maxX <= cMinX || worldBB.minX >= cMaxX || worldBB.maxZ <= cMinZ || worldBB.minZ >= cMaxZ) continue;

          let hit = false;
          for (let ti = 0; ti < geom.indices.length; ti += 3) {
            const ia = geom.indices[ti] * 3;
            const ib = geom.indices[ti + 1] * 3;
            const ic = geom.indices[ti + 2] * 3;
            const tri = [
              _transformXZ(geom.positions[ia + 0], geom.positions[ia + 2], obj),
              _transformXZ(geom.positions[ib + 0], geom.positions[ib + 2], obj),
              _transformXZ(geom.positions[ic + 0], geom.positions[ic + 2], obj),
            ];
            if (_triRectOverlap(tri, cMinX, cMinZ, cMaxX, cMaxZ)) {
              hit = true;
              break;
            }
          }
          if (!hit) continue;

          seenCandidates[ci] = 1;
          const cellCX = (cMinX + cMaxX) * 0.5;
          const cellCZ = (cMinZ + cMaxZ) * 0.5;
          const dx = cellCX - obj.posX;
          const dz = cellCZ - obj.posZ;
          candidates.push({
            ci,
            area: cell.tw * cell.th,
            dist2: dx * dx + dz * dz,
          });
        }
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) => (b.area - a.area) || (a.dist2 - b.dist2) || (a.ci - b.ci));
      const best = candidates[0];
      const cell = allCells[best.ci];
      if (!cell.objIndices) cell.objIndices = [];
      if (cellHasObjectRoom(cell)) {
        cell.objIndices.push(oi);
        dynamicCellObjSets[best.ci].add(oi);
      }
    }

    // Plain large multi-mesh BSR supplement for north/south cross-region spill
    for (let oi = 0; oi < nvmObjects.length; oi++) {
      const obj = nvmObjects[oi];
      const entry = miniCache[obj.assetID];
      if (!entry || (entry.path || '').toLowerCase().endsWith('.cpd')) continue;
      if (!isOutsideNorthSouth(obj)) continue;

      const meshPaths = getCompoundMeshPaths(obj.assetID, miniCache);
      if (!meshPaths || meshPaths.length !== 20) continue;

      const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
      if (!bsrBB || bsrBB.width < 3000 || bsrBB.depth < 4000) continue;

      const rootPath = getRootMeshPath(obj.assetID, miniCache);
      const rootGeom = getBmsTriangleGeometry(rootPath, miniCache);
      if (!rootGeom || rootGeom.indices.length === 0) continue;

      const assignedCells = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) assignedCells.push(ci);
      }
      if (assignedCells.length < 2) continue;

      const rootWorldBB = _worldAabbFromLocalBBox(rootGeom.bbox, obj);
      const rootAssigned = [];
      for (const ci of assignedCells) {
        const cell = allCells[ci];
        const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
        const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
        if (rootWorldBB.maxX <= cMinX || rootWorldBB.minX >= cMaxX || rootWorldBB.maxZ <= cMinZ || rootWorldBB.minZ >= cMaxZ) continue;

        let hit = false;
        for (let ti = 0; ti < rootGeom.indices.length; ti += 3) {
          const ia = rootGeom.indices[ti] * 3;
          const ib = rootGeom.indices[ti + 1] * 3;
          const ic = rootGeom.indices[ti + 2] * 3;
          const tri = [
            _transformXZ(rootGeom.positions[ia + 0], rootGeom.positions[ia + 2], obj),
            _transformXZ(rootGeom.positions[ib + 0], rootGeom.positions[ib + 2], obj),
            _transformXZ(rootGeom.positions[ic + 0], rootGeom.positions[ic + 2], obj),
          ];
          if (_triRectOverlap(tri, cMinX, cMinZ, cMaxX, cMaxZ)) {
            hit = true;
            break;
          }
        }
        if (hit) rootAssigned.push(ci);
      }
      if (rootAssigned.length === 0) continue;

      const candidates = [];
      const seenCandidates = new Uint8Array(allCells.length);
      for (const meshPath of meshPaths) {
        const geom = getBmsTriangleGeometry(meshPath, miniCache);
        if (!geom || geom.indices.length === 0) continue;

        const worldBB = _worldAabbFromLocalBBox(geom.bbox, obj);
        for (let ci = 0; ci < allCells.length; ci++) {
          if (dynamicCellObjSets[ci].has(oi) || seenCandidates[ci]) continue;
          const cell = allCells[ci];
          if (!rootAssigned.some(aci => {
            const assigned = allCells[aci];
            return cellsTouch(assigned, cell) && cellsShareXStrip(assigned, cell);
          })) continue;

          const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
          const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
          if (worldBB.maxX <= cMinX || worldBB.minX >= cMaxX || worldBB.maxZ <= cMinZ || worldBB.minZ >= cMaxZ) continue;

          let hit = false;
          for (let ti = 0; ti < geom.indices.length; ti += 3) {
            const ia = geom.indices[ti] * 3;
            const ib = geom.indices[ti + 1] * 3;
            const ic = geom.indices[ti + 2] * 3;
            const tri = [
              _transformXZ(geom.positions[ia + 0], geom.positions[ia + 2], obj),
              _transformXZ(geom.positions[ib + 0], geom.positions[ib + 2], obj),
              _transformXZ(geom.positions[ic + 0], geom.positions[ic + 2], obj),
            ];
            if (_triRectOverlap(tri, cMinX, cMinZ, cMaxX, cMaxZ)) {
              hit = true;
              break;
            }
          }
          if (!hit) continue;

          seenCandidates[ci] = 1;
          candidates.push({ ci, area: cell.tw * cell.th });
        }
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) => (b.area - a.area) || (a.ci - b.ci));
      const best = candidates[0];
      const cell = allCells[best.ci];
      if (!cell.objIndices) cell.objIndices = [];
      if (cellHasObjectRoom(cell)) {
        cell.objIndices.push(oi);
        dynamicCellObjSets[best.ci].add(oi);
      }
    }

    // Secondary plain BSR supplement
    for (let oi = 0; oi < nvmObjects.length; oi++) {
      const obj = nvmObjects[oi];
      const entry = miniCache[obj.assetID];
      if (!entry || (entry.path || '').toLowerCase().endsWith('.cpd')) continue;
      if (!isOutsideNorthSouth(obj)) continue;

      const meshPaths = getCompoundMeshPaths(obj.assetID, miniCache);
      if (!meshPaths || meshPaths.length !== 20) continue;

      const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
      if (!bsrBB || bsrBB.width < 3000 || bsrBB.depth < 4000) continue;

      const assignedCells = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) assignedCells.push(ci);
      }
      if (assignedCells.length !== 1) continue;

      const anchorCell = allCells[assignedCells[0]];
      const candidates = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) continue;
        const cell = allCells[ci];
        if (!cellsTouch(anchorCell, cell)) continue;

        let triHits = 0;
        for (const meshPath of meshPaths) {
          const geom = getBmsTriangleGeometry(meshPath, miniCache);
          if (!geom || geom.indices.length === 0) continue;

          for (let ti = 0; ti < geom.indices.length; ti += 3) {
            const ia = geom.indices[ti] * 3;
            const ib = geom.indices[ti + 1] * 3;
            const ic = geom.indices[ti + 2] * 3;
            const tri = [
              _transformXZ(geom.positions[ia + 0], geom.positions[ia + 2], obj),
              _transformXZ(geom.positions[ib + 0], geom.positions[ib + 2], obj),
              _transformXZ(geom.positions[ic + 0], geom.positions[ic + 2], obj),
            ];
            if (_triRectOverlap(
              tri,
              cell.tx * TILE_SIZE,
              cell.tz * TILE_SIZE,
              (cell.tx + cell.tw) * TILE_SIZE,
              (cell.tz + cell.th) * TILE_SIZE,
            )) {
              triHits++;
            }
          }
        }
        if (!triHits) continue;
        candidates.push({ ci, triHits });
      }

      if (candidates.length < 5) continue;
      candidates.sort((a, b) => (b.triHits - a.triHits) || (a.ci - b.ci));
      if (candidates[0].triHits < 50) continue;
      if (candidates[0].triHits < candidates[1].triHits * 10) continue;

      const best = candidates[0];
      const cell = allCells[best.ci];
      if (!cell.objIndices) cell.objIndices = [];
      if (cellHasObjectRoom(cell)) {
        cell.objIndices.push(oi);
        dynamicCellObjSets[best.ci].add(oi);
      }
    }

    // Tertiary plain BSR supplement
    for (let oi = 0; oi < nvmObjects.length; oi++) {
      const obj = nvmObjects[oi];
      const entry = miniCache[obj.assetID];
      if (!entry || (entry.path || '').toLowerCase().endsWith('.cpd')) continue;
      if (!isOutsideLocalRegion(obj)) continue;

      const meshPaths = getCompoundMeshPaths(obj.assetID, miniCache);
      if (!meshPaths || meshPaths.length !== 20) continue;

      const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
      if (!bsrBB || bsrBB.width < 3000 || bsrBB.depth < 4000) continue;

      let assignedCount = 0;
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) assignedCount++;
      }
      if (assignedCount !== 0) continue;

      const candidates = new Map();
      for (const meshPath of meshPaths) {
        const geom = getBmsTriangleGeometry(meshPath, miniCache);
        if (!geom || geom.indices.length === 0) continue;

        const worldBB = _worldAabbFromLocalBBox(geom.bbox, obj);
        for (let ci = 0; ci < allCells.length; ci++) {
          const cell = allCells[ci];
          const cMinX = cell.tx * TILE_SIZE, cMinZ = cell.tz * TILE_SIZE;
          const cMaxX = (cell.tx + cell.tw) * TILE_SIZE, cMaxZ = (cell.tz + cell.th) * TILE_SIZE;
          if (worldBB.maxX <= cMinX || worldBB.minX >= cMaxX || worldBB.maxZ <= cMinZ || worldBB.minZ >= cMaxZ) continue;

          let triHits = 0;
          for (let ti = 0; ti < geom.indices.length; ti += 3) {
            const ia = geom.indices[ti] * 3;
            const ib = geom.indices[ti + 1] * 3;
            const ic = geom.indices[ti + 2] * 3;
            const tri = [
              _transformXZ(geom.positions[ia + 0], geom.positions[ia + 2], obj),
              _transformXZ(geom.positions[ib + 0], geom.positions[ib + 2], obj),
              _transformXZ(geom.positions[ic + 0], geom.positions[ic + 2], obj),
            ];
            if (_triRectOverlap(tri, cMinX, cMinZ, cMaxX, cMaxZ)) triHits++;
          }
          if (!triHits) continue;

          let candidate = candidates.get(ci);
          if (!candidate) {
            candidate = { ci, triHits: 0, meshHits: new Set() };
            candidates.set(ci, candidate);
          }
          candidate.triHits += triHits;
          candidate.meshHits.add(meshPath);
        }
      }

      if (candidates.size < 2) continue;
      const pair = Array.from(candidates.values());
      pair.sort((a, b) => (b.triHits - a.triHits) || (a.ci - b.ci));

      const stronger = pair[0];
      const weaker = pair[1];
      const strongerCell = allCells[stronger.ci];
      const weakerCell = allCells[weaker.ci];
      let chosen = null;

      if (cellsShareXStrip(strongerCell, weakerCell)) {
        const weakerTriHits = Math.max(1, weaker.triHits);
        const tailLooksWeak = pair.slice(2).every(candidate =>
          candidate.meshHits.size < stronger.meshHits.size &&
          candidate.triHits <= weakerTriHits
        );
        if (
          stronger.triHits >= weakerTriHits * 2 &&
          stronger.triHits >= 50 &&
          stronger.meshHits.size >= 2 &&
          obj.posZ >= strongerCell.tz * TILE_SIZE &&
          obj.posZ <= (strongerCell.tz + strongerCell.th) * TILE_SIZE &&
          stronger.meshHits.size === weaker.meshHits.size &&
          tailLooksWeak
        ) {
          let sameMeshSet = true;
          for (const meshPath of stronger.meshHits) {
            if (!weaker.meshHits.has(meshPath)) {
              sameMeshSet = false;
              break;
            }
          }
          if (sameMeshSet) chosen = stronger;
        }
      } else if (pair.length === 2 && cellsShareZStrip(strongerCell, weakerCell)) {
        if (
          stronger.triHits <= weaker.triHits * 2 &&
          stronger.meshHits.size > weaker.meshHits.size
        ) {
          chosen = weaker;
        }
      }

      if (!chosen) continue;
      const cell = allCells[chosen.ci];
      if (!cell.objIndices) cell.objIndices = [];
      if (cellHasObjectRoom(cell)) {
        cell.objIndices.push(oi);
        dynamicCellObjSets[chosen.ci].add(oi);
      }
    }

    // General O2 anchor-block ownership supplement
    for (let oi = 0; oi < nvmObjects.length; oi++) {
      const obj = nvmObjects[oi];
      const entry = miniCache[obj.assetID];
      if (!entry || (entry.path || '').toLowerCase().endsWith('.cpd')) continue;
      if (!isOutsideLocalRegion(obj)) continue;

      const meshPaths = getCompoundMeshPaths(obj.assetID, miniCache);
      if (!meshPaths || meshPaths.length !== 2) continue;

      const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
      if (!bsrBB || Math.min(bsrBB.width, bsrBB.depth) < 1500) continue;

      const assignedCells = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) assignedCells.push(ci);
      }
      if (assignedCells.length < 10) continue;

      const candidates = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) continue;
        const cell = allCells[ci];
        if (!cell.isOpen) continue;
        if (Math.max(cell.tw, cell.th) > 6) continue;

        let touchCount = 0;
        for (const aci of assignedCells) {
          if (cellsTouch(allCells[aci], cell)) touchCount++;
        }
        if (touchCount < 2) continue;

        candidates.push({
          ci,
          area: cell.tw * cell.th,
          touchCount,
        });
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) =>
        (b.area - a.area) ||
        (b.touchCount - a.touchCount) ||
        (a.ci - b.ci)
      );
      const best = candidates[0];
      if (best.area < 25) continue;
      if (candidates.length > 1 && best.area < candidates[1].area * 2.5) continue;

      const cell = allCells[best.ci];
      if (!cell.objIndices) cell.objIndices = [];
      if (cellHasObjectRoom(cell)) {
        cell.objIndices.push(oi);
        dynamicCellObjSets[best.ci].add(oi);
      }
    }

    const currentObjectCells = Array.from({ length: nvmObjects.length }, () => []);
    const currentAssetCounts = allCells.map(cell => {
      const counts = new Map();
      for (const oi of cell.objIndices || []) {
        const assetID = nvmObjects[oi].assetID;
        counts.set(assetID, (counts.get(assetID) || 0) + 1);
      }
      return counts;
    });
    for (let ci = 0; ci < allCells.length; ci++) {
      for (const oi of allCells[ci].objIndices || []) currentObjectCells[oi].push(ci);
    }
    const tileInfo = buildCellTileInfo(allCells);

    if (supplementEnabled('o2_anchor_share')) {
      for (let oi = 0; oi < nvmObjects.length; oi++) {
        const obj = nvmObjects[oi];
        if (!obj.hostBlocks || obj.hostBlocks.length === 0) continue;

      const assignedCells = currentObjectCells[oi];
      if (!assignedCells || assignedCells.length === 0) continue;

      let anchor = null;
      for (const blockKey of obj.hostBlocks) {
        const parts = blockKey.split(',');
        if (parts.length !== 2) continue;
        const xBlock = parseInt(parts[0], 10);
        const zBlock = parseInt(parts[1], 10);
        if (!Number.isFinite(xBlock) || !Number.isFinite(zBlock)) continue;
        const minTx = xBlock * 16;
        const minTz = zBlock * 16;
        const maxTx = Math.min(96, minTx + 16);
        const maxTz = Math.min(96, minTz + 16);
        for (let tz = minTz; tz < maxTz; tz++) {
          for (let tx = minTx; tx < maxTx; tx++) {
            const cx = tx * TILE_SIZE + TILE_SIZE / 2;
            const cz = tz * TILE_SIZE + TILE_SIZE / 2;
            const dist2 = (cx - obj.posX) * (cx - obj.posX) + (cz - obj.posZ) * (cz - obj.posZ);
            if (!anchor || dist2 < anchor.dist2) anchor = { tx, tz, dist2, xBlock, zBlock };
          }
        }
      }
      if (!anchor) continue;

      const anchorIdx = anchor.tz * 96 + anchor.tx;
      if (!tileInfo.open[anchorIdx]) continue;
      const anchorComp = tileInfo.comp[anchorIdx];
      const allowedMask = new Uint8Array(96 * 96);
      let allowedCount = 0;
      const blockMinTx = anchor.xBlock * 16;
      const blockMinTz = anchor.zBlock * 16;
      const blockMaxTx = Math.min(96, blockMinTx + 16);
      const blockMaxTz = Math.min(96, blockMinTz + 16);
      for (let tz = blockMinTz; tz < blockMaxTz; tz++) {
        for (let tx = blockMinTx; tx < blockMaxTx; tx++) {
          const idx = tz * 96 + tx;
          if (tileInfo.comp[idx] !== anchorComp) continue;
          allowedMask[idx] = 1;
          allowedCount++;
        }
      }
      if (!allowedCount) continue;

      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) continue;
        const cell = allCells[ci];
        if (!cell.isOpen) continue;
        if (Math.max(cell.tw, cell.th) < 13) continue;
        if ((currentAssetCounts[ci].get(obj.assetID) || 0) <= 0) continue;

        let touchesAssigned = false;
        for (const aci of assignedCells) {
          if (cellsTouch(allCells[aci], cell)) {
            touchesAssigned = true;
            break;
          }
        }
        if (!touchesAssigned) continue;

        let covered = 0;
        for (let dz = 0; dz < cell.th; dz++) {
          let idx = (cell.tz + dz) * 96 + cell.tx;
          for (let dx = 0; dx < cell.tw; dx++, idx++) covered += allowedMask[idx];
        }
        if (covered / allowedCount < 0.90) continue;

        if (!cell.objIndices) cell.objIndices = [];
          if (cellHasObjectRoom(cell)) {
            cell.objIndices.push(oi);
            dynamicCellObjSets[ci].add(oi);
          }
        }
      }
    }

    // O2 paired-ownership supplement
    if (supplementEnabled('o2_paired')) {
      for (let oi = 0; oi < nvmObjects.length; oi++) {
        const obj = nvmObjects[oi];
        if (!obj.hostBlocks || obj.hostBlocks.length === 0) continue;

      const assignedCells = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) assignedCells.push(ci);
      }
      if (assignedCells.length !== 1) continue;

      let anchor = null;
      for (const blockKey of obj.hostBlocks) {
        const parts = blockKey.split(',');
        if (parts.length !== 2) continue;
        const xBlock = parseInt(parts[0], 10);
        const zBlock = parseInt(parts[1], 10);
        if (!Number.isFinite(xBlock) || !Number.isFinite(zBlock)) continue;
        const minTx = xBlock * 16;
        const minTz = zBlock * 16;
        const maxTx = Math.min(96, minTx + 16);
        const maxTz = Math.min(96, minTz + 16);
        for (let tz = minTz; tz < maxTz; tz++) {
          for (let tx = minTx; tx < maxTx; tx++) {
            const cx = tx * TILE_SIZE + TILE_SIZE / 2;
            const cz = tz * TILE_SIZE + TILE_SIZE / 2;
            const dist2 = (cx - obj.posX) * (cx - obj.posX) + (cz - obj.posZ) * (cz - obj.posZ);
            if (!anchor || dist2 < anchor.dist2) anchor = { tx, tz, dist2, xBlock, zBlock };
          }
        }
      }
      if (!anchor) continue;

      const anchorIdx = anchor.tz * 96 + anchor.tx;
      if (!tileInfo.open[anchorIdx]) continue;
      const anchorComp = tileInfo.comp[anchorIdx];
      const allowedMask = new Uint8Array(96 * 96);
      let allowedCount = 0;
      const blockMinTx = anchor.xBlock * 16;
      const blockMinTz = anchor.zBlock * 16;
      const blockMaxTx = Math.min(96, blockMinTx + 16);
      const blockMaxTz = Math.min(96, blockMinTz + 16);
      for (let tz = blockMinTz; tz < blockMaxTz; tz++) {
        for (let tx = blockMinTx; tx < blockMaxTx; tx++) {
          const idx = tz * 96 + tx;
          if (tileInfo.comp[idx] !== anchorComp) continue;
          allowedMask[idx] = 1;
          allowedCount++;
        }
      }
      if (!allowedCount) continue;

      const anchorCell = allCells[assignedCells[0]];
      if (!anchorCell.isOpen) continue;

      let anchorCovered = 0;
      for (let dz = 0; dz < anchorCell.th; dz++) {
        let idx = (anchorCell.tz + dz) * 96 + anchorCell.tx;
        for (let dx = 0; dx < anchorCell.tw; dx++, idx++) anchorCovered += allowedMask[idx];
      }
      const anchorRatio = anchorCovered / allowedCount;
      if (anchorRatio >= 0.50) continue;

      let best = null;
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) continue;
        const cell = allCells[ci];
        if (!cell.isOpen) continue;
        if (cell.tw !== anchorCell.tw || cell.th !== anchorCell.th) continue;
        if (!cellsTouch(anchorCell, cell)) continue;
        if (!cellHasOtherSameAsset(ci, obj.assetID, oi)) continue;

        let covered = 0;
        for (let dz = 0; dz < cell.th; dz++) {
          let idx = (cell.tz + dz) * 96 + cell.tx;
          for (let dx = 0; dx < cell.tw; dx++, idx++) covered += allowedMask[idx];
        }
        const ratio = covered / allowedCount;
        if (ratio <= 0.50) continue;
        if ((anchorCovered + covered) / allowedCount < 0.95) continue;

        const borderDist = sharedBorderDistanceToObject(obj, anchorCell, cell);
        if (!Number.isFinite(borderDist) || borderDist > 40) continue;

        if (!best ||
            ratio > best.ratio ||
            (ratio === best.ratio && borderDist < best.borderDist) ||
            (ratio === best.ratio && borderDist === best.borderDist && ci < best.ci)) {
          best = { ci, ratio, borderDist };
        }
      }

        if (!best) continue;
        const cell = allCells[best.ci];
        if (!cell.objIndices) cell.objIndices = [];
        if (cellHasObjectRoom(cell)) {
          cell.objIndices.push(oi);
          dynamicCellObjSets[best.ci].add(oi);
        }
      }
    }

    if (supplementEnabled('tiny_tree_bsr100_sameasset')) {
      for (let oi = 0; oi < nvmObjects.length; oi++) {
        const obj = nvmObjects[oi];
        if (!obj.hostBlocks || obj.hostBlocks.length === 0) continue;
        if (!isTinyTreeRootTinySecondLargeBsr100(obj.assetID, miniCache)) continue;

        const assignedCells = [];
        for (let ci = 0; ci < allCells.length; ci++) {
          if (dynamicCellObjSets[ci].has(oi)) assignedCells.push(ci);
        }
        if (assignedCells.length !== 1) continue;

        const anchorCell = allCells[assignedCells[0]];
        if (!anchorCell.isOpen) continue;
        if (anchorCell.tw !== 12 || anchorCell.th !== 12) continue;

        const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
        if (!bsrBB) continue;

        for (let ci = 0; ci < allCells.length; ci++) {
          if (dynamicCellObjSets[ci].has(oi)) continue;
          const cell = allCells[ci];
          if (!cell.isOpen) continue;
          if (cell.tw !== 12 || cell.th !== 12) continue;
          if (!cellsTouch(anchorCell, cell)) continue;
          if (cellCenterDistTiles(obj, cell) > 10) continue;
          if (hostBlockOverlapRatio(cell, obj.hostBlocks) < 0.999) continue;
          if (!satHitCellWithBBox(obj, bsrBB, cell)) continue;
          if ((currentAssetCounts[ci].get(obj.assetID) || 0) <= 0) continue;

          if (!cell.objIndices) cell.objIndices = [];
          if (cellHasObjectRoom(cell)) {
            cell.objIndices.push(oi);
            dynamicCellObjSets[ci].add(oi);
          }
        }
      }
    }

    // Large in-region O2 multi-block supplement
    if (supplementEnabled('large_multiblock')) {
      for (let oi = 0; oi < nvmObjects.length; oi++) {
        const obj = nvmObjects[oi];
        const entry = miniCache[obj.assetID];
        if (!entry || (entry.path || '').toLowerCase().endsWith('.cpd')) continue;
        if (!obj.hostBlocks || obj.hostBlocks.length < 2) continue;
        if (isOutsideLocalRegion(obj)) continue;

      const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
      if (!bsrBB || Math.min(bsrBB.width, bsrBB.depth) < 200) continue;

      const assignedCells = baselineObjectCells[oi] || [];
      if (assignedCells.length < 2 || assignedCells.length > 20) continue;

      let centerCi = -1;
      for (const ci of assignedCells) {
        if (cellContainsPoint(allCells[ci], obj.posX, obj.posZ)) {
          centerCi = ci;
          break;
        }
      }
      if (centerCi < 0) continue;

      const centerCell = allCells[centerCi];
      if (!centerCell.isOpen) continue;

      let sameShapeCenterSiblingCount = 0;
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) continue;
        const cell = allCells[ci];
        if (!cell.isOpen) continue;
        if (!cellsTouch(centerCell, cell)) continue;
        if (cell.tw !== centerCell.tw || cell.th !== centerCell.th) continue;
        const borderDist = sharedBorderDistanceToObject(obj, centerCell, cell);
        if (!Number.isFinite(borderDist) || borderDist < 80) continue;
        sameShapeCenterSiblingCount++;
        if (sameShapeCenterSiblingCount >= 2) break;
      }
      if (sameShapeCenterSiblingCount >= 2) continue;

      const hostRects = [];
      let hostUnionArea = 0;
      for (const blockKey of obj.hostBlocks) {
        const parts = blockKey.split(',');
        if (parts.length !== 2) continue;
        const xBlock = parseInt(parts[0], 10);
        const zBlock = parseInt(parts[1], 10);
        if (!Number.isFinite(xBlock) || !Number.isFinite(zBlock)) continue;
        const minX = xBlock * 16 * TILE_SIZE;
        const minZ = zBlock * 16 * TILE_SIZE;
        const maxX = Math.min(REGION_SIZE, minX + 16 * TILE_SIZE);
        const maxZ = Math.min(REGION_SIZE, minZ + 16 * TILE_SIZE);
        hostRects.push({ minX, minZ, maxX, maxZ });
        hostUnionArea += (maxX - minX) * (maxZ - minZ);
      }
      if (!hostRects.length || hostUnionArea <= 0) continue;

      const candidates = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (ci === centerCi || dynamicCellObjSets[ci].has(oi)) continue;
        const cell = allCells[ci];
        if (!cell.isOpen) continue;
        if (!cellsTouch(centerCell, cell)) continue;

        let coveredArea = 0;
        const cellMinX = cell.tx * TILE_SIZE;
        const cellMinZ = cell.tz * TILE_SIZE;
        const cellMaxX = (cell.tx + cell.tw) * TILE_SIZE;
        const cellMaxZ = (cell.tz + cell.th) * TILE_SIZE;
        for (const rect of hostRects) {
          const ix0 = Math.max(cellMinX, rect.minX);
          const iz0 = Math.max(cellMinZ, rect.minZ);
          const ix1 = Math.min(cellMaxX, rect.maxX);
          const iz1 = Math.min(cellMaxZ, rect.maxZ);
          if (ix1 > ix0 && iz1 > iz0) coveredArea += (ix1 - ix0) * (iz1 - iz0);
        }
        const coveredPct = coveredArea / hostUnionArea;

        const sameShape = cell.tw === centerCell.tw && cell.th === centerCell.th;
        const borderDist = sharedBorderDistanceToObject(obj, centerCell, cell);

        if (sameShape) {
          if (coveredPct <= 0) continue;
          if (!Number.isFinite(borderDist) || borderDist < 80) continue;
        } else {
          if (cell.tw * cell.th >= centerCell.tw * centerCell.th) continue;
          if (coveredPct < 0.10) continue;
          if (!Number.isFinite(borderDist) || borderDist < 120) continue;
        }

        candidates.push({
          ci,
          sameShape,
          coveredPct,
          area: cell.tw * cell.th,
          borderDist,
        });
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) =>
        (b.sameShape - a.sameShape) ||
        (b.coveredPct - a.coveredPct) ||
        (b.area - a.area) ||
        (b.borderDist - a.borderDist) ||
        (a.ci - b.ci)
      );

        const best = candidates[0];
        const cell = allCells[best.ci];
        if (!cell.objIndices) cell.objIndices = [];
        if (cellHasObjectRoom(cell)) {
          cell.objIndices.push(oi);
          dynamicCellObjSets[best.ci].add(oi);
        }
      }
    }

    // Large center siblings supplement
    if (supplementEnabled('large_center_siblings')) {
      for (let oi = 0; oi < nvmObjects.length; oi++) {
        const obj = nvmObjects[oi];
        const entry = miniCache[obj.assetID];
        if (!entry || (entry.path || '').toLowerCase().endsWith('.cpd')) continue;
        if (!obj.hostBlocks || obj.hostBlocks.length < 2) continue;
        if (isOutsideLocalRegion(obj)) continue;

      const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
      if (!bsrBB || Math.min(bsrBB.width, bsrBB.depth) < 200) continue;

      const assignedCells = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) assignedCells.push(ci);
      }
      if (assignedCells.length < 2 || assignedCells.length > 20) continue;

      let centerCi = -1;
      for (const ci of assignedCells) {
        if (cellContainsPoint(allCells[ci], obj.posX, obj.posZ)) {
          centerCi = ci;
          break;
        }
      }
      if (centerCi < 0) continue;

      const centerCell = allCells[centerCi];
      if (!centerCell.isOpen) continue;

      const siblings = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (assignedCells.includes(ci)) continue;
        const cell = allCells[ci];
        if (!cell.isOpen) continue;
        if (!cellsTouch(centerCell, cell)) continue;
        if (cell.tw !== centerCell.tw || cell.th !== centerCell.th) continue;
        const borderDist = sharedBorderDistanceToObject(obj, centerCell, cell);
        if (!Number.isFinite(borderDist) || borderDist < 80) continue;
        siblings.push(ci);
      }
      if (siblings.length < 2) continue;

        for (const ci of siblings) {
          if (dynamicCellObjSets[ci].has(oi)) continue;
          const cell = allCells[ci];
          if (!cell.objIndices) cell.objIndices = [];
          if (cellHasObjectRoom(cell)) {
            cell.objIndices.push(oi);
            dynamicCellObjSets[ci].add(oi);
          }
        }
      }
    }

    // Multi-anchor same-shape supplement
    if (supplementEnabled('large_multi_anchor')) {
      for (let oi = 0; oi < nvmObjects.length; oi++) {
        const obj = nvmObjects[oi];
        const entry = miniCache[obj.assetID];
        if (!entry || (entry.path || '').toLowerCase().endsWith('.cpd')) continue;
        if (!obj.hostBlocks || obj.hostBlocks.length < 2) continue;
        if (isOutsideLocalRegion(obj)) continue;

      const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
      if (!bsrBB || Math.min(bsrBB.width, bsrBB.depth) < 200) continue;

      const meshPaths = getCompoundMeshPaths(obj.assetID, miniCache);
      if (!meshPaths || meshPaths.length === 0) continue;

      const assignedCells = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) assignedCells.push(ci);
      }
      if (assignedCells.length < 2 || assignedCells.length > 20) continue;

      let centerCi = -1;
      for (const ci of assignedCells) {
        if (cellContainsPoint(allCells[ci], obj.posX, obj.posZ)) {
          centerCi = ci;
          break;
        }
      }
      if (centerCi < 0) continue;

      const centerCell = allCells[centerCi];
      if (!centerCell.isOpen) continue;

      const strongRing = [];
      for (const aci of assignedCells) {
        if (aci === centerCi) continue;
        const cell = allCells[aci];
        if (!cell.isOpen) continue;
        if (cell.tw !== centerCell.tw || cell.th !== centerCell.th) continue;
        if (!cellsTouch(centerCell, cell)) continue;
        if (countTriangleHitsForCell(meshPaths, obj, cell) < 500) continue;
        strongRing.push(aci);
      }
      if (strongRing.length < 2) continue;

      const candidates = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) continue;
        const cell = allCells[ci];
        if (!cell.isOpen) continue;
        if (cellsTouch(centerCell, cell)) continue;

        const touchingRing = [];
        for (const aci of strongRing) {
          if (cellsTouch(allCells[aci], cell)) touchingRing.push(aci);
        }
        if (touchingRing.length < 2) continue;
        if (cell.tw !== centerCell.tw || cell.th !== centerCell.th) continue;

        candidates.push({
          ci,
          area: cell.tw * cell.th,
          touchingRingCount: touchingRing.length,
        });
      }
      if (candidates.length === 0) continue;

      candidates.sort((a, b) =>
        (b.touchingRingCount - a.touchingRingCount) ||
        (b.area - a.area) ||
        (a.ci - b.ci)
      );
      const best = candidates[0];
      const secondArea = candidates.length > 1 ? candidates[1].area : 0;
      if (best.area < 25) continue;
      if (secondArea > 0 && best.area < secondArea * 2) continue;

        const cell = allCells[best.ci];
        if (!cell.objIndices) cell.objIndices = [];
        if (cellHasObjectRoom(cell)) {
          cell.objIndices.push(oi);
          dynamicCellObjSets[best.ci].add(oi);
        }
      }
    }

    // Large in-region second-step supplement
    if (supplementEnabled('large_second_step')) {
      for (let oi = 0; oi < nvmObjects.length; oi++) {
        const obj = nvmObjects[oi];
        const entry = miniCache[obj.assetID];
        if (!entry || (entry.path || '').toLowerCase().endsWith('.cpd')) continue;
        if (!obj.hostBlocks || obj.hostBlocks.length < 2) continue;
        if (isOutsideLocalRegion(obj)) continue;

      const bsrBB = getBsrBoundingBox(obj.assetID, miniCache);
      if (!bsrBB || Math.min(bsrBB.width, bsrBB.depth) < 200) continue;

      const meshPaths = getCompoundMeshPaths(obj.assetID, miniCache);
      if (!meshPaths || meshPaths.length === 0) continue;

      const assignedCells = [];
      for (let ci = 0; ci < allCells.length; ci++) {
        if (dynamicCellObjSets[ci].has(oi)) assignedCells.push(ci);
      }
      if (assignedCells.length < 2 || assignedCells.length > 20) continue;

      let centerCi = -1;
      for (const ci of assignedCells) {
        if (cellContainsPoint(allCells[ci], obj.posX, obj.posZ)) {
          centerCi = ci;
          break;
        }
      }
      if (centerCi < 0) continue;

      const centerCell = allCells[centerCi];
      if (!centerCell.isOpen) continue;

      for (const anchorCi of assignedCells) {
        if (anchorCi === centerCi) continue;
        const anchorCell = allCells[anchorCi];
        if (!anchorCell.isOpen) continue;
        if (anchorCell.tw !== centerCell.tw || anchorCell.th !== centerCell.th) continue;
        if (!cellsTouch(centerCell, anchorCell)) continue;

        const anchorTriHits = countTriangleHitsForCell(meshPaths, obj, anchorCell);
        if (anchorTriHits < 500) continue;

        const candidates = [];
        for (let ci = 0; ci < allCells.length; ci++) {
          if (dynamicCellObjSets[ci].has(oi)) continue;
          const cell = allCells[ci];
          if (!cell.isOpen) continue;
          if (!cellsTouch(anchorCell, cell)) continue;
          if (cellsTouch(centerCell, cell)) continue;
          candidates.push({
            ci,
            area: cell.tw * cell.th,
            sameShape: cell.tw === anchorCell.tw && cell.th === anchorCell.th,
            smallerThanAnchor: cell.tw * cell.th < anchorCell.tw * anchorCell.th,
          });
        }
        if (candidates.length === 0) continue;

        candidates.sort((a, b) =>
          (b.sameShape - a.sameShape) ||
          (b.smallerThanAnchor - a.smallerThanAnchor) ||
          (b.area - a.area) ||
          (a.ci - b.ci)
        );
        const best = candidates[0];
        const secondArea = candidates.length > 1 ? candidates[1].area : 0;
        if (best.area < 25) continue;
        if (secondArea > 0 && best.area < secondArea * 2) continue;
        if (!best.sameShape && !best.smallerThanAnchor) continue;

          const cell = allCells[best.ci];
          if (!cell.objIndices) cell.objIndices = [];
          if (cellHasObjectRoom(cell)) {
            cell.objIndices.push(oi);
            dynamicCellObjSets[best.ci].add(oi);
          }
        }
      }
    }

}

// ─── Build TileMap ──────────────────────────────────────────────────────────────
function buildTileMap(openCells, blockedCells, tileFlags, tileTexIDs) {
  // Struct-of-arrays, not an array of 9216 plain objects. Every region in a
  // regen-all keeps its tileMap alive until the whole run finishes, and the
  // object form cost ~700 KB per region — on a full map that alone was several
  // GB and took the tab out. Same three values, ~10× less memory.
  const cellID = new Uint32Array(96 * 96);
  const flag = new Uint16Array(96 * 96);
  const textureID = new Uint16Array(96 * 96);
  const assigned = new Uint8Array(96 * 96);

  const openCount = openCells.length;

  for (let ci = 0; ci < openCells.length; ci++) {
    const cell = openCells[ci];
    for (let dz = 0; dz < cell.th; dz++) {
      for (let dx = 0; dx < cell.tw; dx++) {
        const idx = (cell.tz + dz) * 96 + (cell.tx + dx);
        cellID[idx] = ci;
        flag[idx] = tileFlags[idx];
        textureID[idx] = tileTexIDs[idx];
        assigned[idx] = 1;
      }
    }
  }

  for (let ci = 0; ci < blockedCells.length; ci++) {
    const cell = blockedCells[ci];
    for (let dz = 0; dz < cell.th; dz++) {
      for (let dx = 0; dx < cell.tw; dx++) {
        const idx = (cell.tz + dz) * 96 + (cell.tx + dx);
        cellID[idx] = openCount + ci;
        flag[idx] = tileFlags[idx];
        textureID[idx] = tileTexIDs[idx];
        assigned[idx] = 1;
      }
    }
  }

  for (let i = 0; i < 96 * 96; i++) {
    if (!assigned[i]) {
      cellID[i] = openCount + blockedCells.length;
      flag[i] = tileFlags[i];
      textureID[i] = tileTexIDs[i];
    }
  }

  return { cellID, flag, textureID };
}

// ─── Internal edges ─────────────────────────────────────────────────────────────
function generateInternalEdges(allCells, openCount) {
  const edges = [];

  const tileToCell = new Int32Array(96 * 96).fill(-1);
  for (let ci = 0; ci < allCells.length; ci++) {
    const cell = allCells[ci];
    for (let dz = 0; dz < cell.th; dz++) {
      for (let dx = 0; dx < cell.tw; dx++) {
        tileToCell[(cell.tz + dz) * 96 + (cell.tx + dx)] = ci;
      }
    }
  }

  const connectedBorders = new Set();
  const processedPairs = new Set();

  for (let ci = 0; ci < openCount; ci++) {
    const cell = allCells[ci];
    const minX = cell.tx * TILE_SIZE;
    const minZ = cell.tz * TILE_SIZE;
    const maxX = (cell.tx + cell.tw) * TILE_SIZE;
    const maxZ = (cell.tz + cell.th) * TILE_SIZE;

    // Check south border
    if (cell.tz + cell.th < 96) {
      const neighborCells = new Set();
      for (let dx = 0; dx < cell.tw; dx++) {
        const ni = (cell.tz + cell.th) * 96 + (cell.tx + dx);
        const nci = tileToCell[ni];
        if (nci >= 0 && nci < openCount && nci !== ci) neighborCells.add(nci);
      }
      for (const nci of neighborCells) {
        const key = Math.min(ci, nci) + ':' + Math.max(ci, nci) + ':S';
        if (processedPairs.has(key)) continue;
        processedPairs.add(key);

        const nc = allCells[nci];
        const overlapMinX = Math.max(cell.tx, nc.tx) * TILE_SIZE;
        const overlapMaxX = Math.min(cell.tx + cell.tw, nc.tx + nc.tw) * TILE_SIZE;
        const borderZ = maxZ;

        if (overlapMaxX > overlapMinX) {
          const [c0, c1, d0, d1] = ci < nci
            ? [ci, nci, DIR_SOUTH, DIR_NORTH]
            : [nci, ci, DIR_NORTH, DIR_SOUTH];
          edges.push({
            minX: overlapMinX, minZ: borderZ,
            maxX: overlapMaxX, maxZ: borderZ,
            flag: 4, dir0: d0, dir1: d1, cell0: c0, cell1: c1,
          });
          connectedBorders.add(`${ci}:S:${overlapMinX}:${overlapMaxX}`);
          connectedBorders.add(`${nci}:N:${overlapMinX}:${overlapMaxX}`);
        }
      }
    }

    // Check west border
    if (cell.tx + cell.tw < 96) {
      const neighborCells = new Set();
      for (let dz = 0; dz < cell.th; dz++) {
        const ni = (cell.tz + dz) * 96 + (cell.tx + cell.tw);
        const nci = tileToCell[ni];
        if (nci >= 0 && nci < openCount && nci !== ci) neighborCells.add(nci);
      }
      for (const nci of neighborCells) {
        const key = Math.min(ci, nci) + ':' + Math.max(ci, nci) + ':W';
        if (processedPairs.has(key)) continue;
        processedPairs.add(key);

        const nc = allCells[nci];
        const overlapMinZ = Math.max(cell.tz, nc.tz) * TILE_SIZE;
        const overlapMaxZ = Math.min(cell.tz + cell.th, nc.tz + nc.th) * TILE_SIZE;
        const borderX = maxX;

        if (overlapMaxZ > overlapMinZ) {
          const [c0, c1, d0, d1] = ci < nci
            ? [ci, nci, DIR_WEST, DIR_EAST]
            : [nci, ci, DIR_EAST, DIR_WEST];
          edges.push({
            minX: borderX, minZ: overlapMinZ,
            maxX: borderX, maxZ: overlapMaxZ,
            flag: 4, dir0: d0, dir1: d1, cell0: c0, cell1: c1,
          });
          connectedBorders.add(`${ci}:W:${overlapMinZ}:${overlapMaxZ}`);
          connectedBorders.add(`${nci}:E:${overlapMinZ}:${overlapMaxZ}`);
        }
      }
    }
  }

  // Blocked edges
  for (let ci = 0; ci < openCount; ci++) {
    const cell = allCells[ci];

    if (cell.tz + cell.th < 96) {
      addBlockedEdgesForSide(ci, cell, allCells, openCount, tileToCell, edges, connectedBorders, DIR_SOUTH);
    }
    if (cell.tz > 0) {
      addBlockedEdgesForSide(ci, cell, allCells, openCount, tileToCell, edges, connectedBorders, DIR_NORTH);
    }
    if (cell.tx + cell.tw < 96) {
      addBlockedEdgesForSide(ci, cell, allCells, openCount, tileToCell, edges, connectedBorders, DIR_WEST);
    }
    if (cell.tx > 0) {
      addBlockedEdgesForSide(ci, cell, allCells, openCount, tileToCell, edges, connectedBorders, DIR_EAST);
    }
  }

  return edges;
}

function addBlockedEdgesForSide(ci, cell, allCells, openCount, tileToCell, edges, connectedBorders, dir) {
  const cellMinX = cell.tx * TILE_SIZE;
  const cellMinZ = cell.tz * TILE_SIZE;
  const cellMaxX = (cell.tx + cell.tw) * TILE_SIZE;
  const cellMaxZ = (cell.tz + cell.th) * TILE_SIZE;

  if (dir === DIR_SOUTH) {
    const borderZ = cellMaxZ;
    let startX = -1;
    for (let dx = 0; dx <= cell.tw; dx++) {
      const tx = cell.tx + dx;
      let isBlocked = false;

      if (dx < cell.tw) {
        if (cell.tz + cell.th >= 96) continue;
        const ni = (cell.tz + cell.th) * 96 + tx;
        const nci = tileToCell[ni];
        isBlocked = (nci < 0 || nci >= openCount);
      } else {
        isBlocked = false;
      }

      if (isBlocked && startX < 0) {
        startX = tx;
      } else if (!isBlocked && startX >= 0) {
        edges.push({
          minX: startX * TILE_SIZE, minZ: borderZ,
          maxX: tx * TILE_SIZE, maxZ: borderZ,
          flag: 2, dir0: DIR_SOUTH, dir1: 0xFF,
          cell0: ci, cell1: 0xFFFF,
        });
        startX = -1;
      }
    }
  } else if (dir === DIR_NORTH) {
    const borderZ = cellMinZ;
    let startX = -1;
    for (let dx = 0; dx <= cell.tw; dx++) {
      const tx = cell.tx + dx;
      let isBlocked = false;

      if (dx < cell.tw) {
        if (cell.tz <= 0) continue;
        const ni = (cell.tz - 1) * 96 + tx;
        const nci = tileToCell[ni];
        isBlocked = (nci < 0 || nci >= openCount);
      }

      if (isBlocked && startX < 0) {
        startX = tx;
      } else if (!isBlocked && startX >= 0) {
        edges.push({
          minX: startX * TILE_SIZE, minZ: borderZ,
          maxX: tx * TILE_SIZE, maxZ: borderZ,
          flag: 2, dir0: DIR_NORTH, dir1: 0xFF,
          cell0: ci, cell1: 0xFFFF,
        });
        startX = -1;
      }
    }
  } else if (dir === DIR_WEST) {
    const borderX = cellMaxX;
    let startZ = -1;
    for (let dz = 0; dz <= cell.th; dz++) {
      const tz = cell.tz + dz;
      let isBlocked = false;

      if (dz < cell.th) {
        if (cell.tx + cell.tw >= 96) continue;
        const ni = tz * 96 + (cell.tx + cell.tw);
        const nci = tileToCell[ni];
        isBlocked = (nci < 0 || nci >= openCount);
      }

      if (isBlocked && startZ < 0) {
        startZ = tz;
      } else if (!isBlocked && startZ >= 0) {
        edges.push({
          minX: borderX, minZ: startZ * TILE_SIZE,
          maxX: borderX, maxZ: tz * TILE_SIZE,
          flag: 2, dir0: DIR_WEST, dir1: 0xFF,
          cell0: ci, cell1: 0xFFFF,
        });
        startZ = -1;
      }
    }
  } else if (dir === DIR_EAST) {
    const borderX = cellMinX;
    let startZ = -1;
    for (let dz = 0; dz <= cell.th; dz++) {
      const tz = cell.tz + dz;
      let isBlocked = false;

      if (dz < cell.th) {
        if (cell.tx <= 0) continue;
        const ni = tz * 96 + (cell.tx - 1);
        const nci = tileToCell[ni];
        isBlocked = (nci < 0 || nci >= openCount);
      }

      if (isBlocked && startZ < 0) {
        startZ = tz;
      } else if (!isBlocked && startZ >= 0) {
        edges.push({
          minX: borderX, minZ: startZ * TILE_SIZE,
          maxX: borderX, maxZ: tz * TILE_SIZE,
          flag: 2, dir0: DIR_EAST, dir1: 0xFF,
          cell0: ci, cell1: 0xFFFF,
        });
        startZ = -1;
      }
    }
  }
}

// ─── Global edges ────────────────────────────────────────────────────────────────
function generateGlobalEdges(rx, ry, allCells, openCount, allRegionData) {
  const edges = [];
  const regionID = (ry << 8) | rx;

  const neighbors = [
    { dir: DIR_SOUTH, nrx: rx, nry: ry + 1, boundaryZ: REGION_SIZE, getRange: (c) => [c.tx * TILE_SIZE, (c.tx + c.tw) * TILE_SIZE], isOnBoundary: (c) => (c.tz + c.th) * TILE_SIZE === REGION_SIZE },
    { dir: DIR_NORTH, nrx: rx, nry: ry - 1, boundaryZ: 0, getRange: (c) => [c.tx * TILE_SIZE, (c.tx + c.tw) * TILE_SIZE], isOnBoundary: (c) => c.tz === 0 },
    { dir: DIR_WEST, nrx: rx + 1, nry: ry, boundaryX: REGION_SIZE, getRange: (c) => [c.tz * TILE_SIZE, (c.tz + c.th) * TILE_SIZE], isOnBoundary: (c) => (c.tx + c.tw) * TILE_SIZE === REGION_SIZE },
    { dir: DIR_EAST, nrx: rx - 1, nry: ry, boundaryX: 0, getRange: (c) => [c.tz * TILE_SIZE, (c.tz + c.th) * TILE_SIZE], isOnBoundary: (c) => c.tx === 0 },
  ];

  for (const nb of neighbors) {
    const neighborRegionID = (nb.nry << 8) | nb.nrx;
    const neighborKey = `${nb.nrx},${nb.nry}`;
    const neighborData = allRegionData.get(neighborKey);

    const boundaryCells = [];
    for (let ci = 0; ci < openCount; ci++) {
      if (nb.isOnBoundary(allCells[ci])) {
        boundaryCells.push({ idx: ci, cell: allCells[ci] });
      }
    }

    if (!neighborData || !neighborData.cells) {
      // No neighbour data: Joymax still writes the open boundary as global
      // edges, towards no cell (0xFFFF): 2703 of them in 800 stock regions,
      // always where the neighbour has no .m. The server refuses the crossing
      // (no next cell: 0x10000000). Off the 256×256 grid: no edge at all.
      if (nb.nrx < 0 || nb.nry < 0 || nb.nrx > 0xFF || nb.nry > 0xFF) continue;
      for (const bc of boundaryCells) {
        const [lo, hi] = nb.getRange(bc.cell);
        const horizontal = nb.dir === DIR_SOUTH || nb.dir === DIR_NORTH;
        const fixed = (nb.dir === DIR_SOUTH || nb.dir === DIR_WEST) ? REGION_SIZE : 0;
        edges.push({
          minX: horizontal ? lo : fixed, maxX: horizontal ? hi : fixed,
          minZ: horizontal ? fixed : lo, maxZ: horizontal ? fixed : hi,
          flag: 8,
          dir0: nb.dir,
          dir1: (nb.dir + 2) % 4,
          cell0: bc.idx,
          cell1: 0xFFFF,
          region0: regionID,
          region1: neighborRegionID,
        });
      }
      continue;
    }

    const oppDir = (nb.dir + 2) % 4;
    const neighborCells = neighborData.cells;
    const neighborOpenCount = neighborData.openCount;
    const neighborBoundaryCells = [];

    for (let ci = 0; ci < neighborOpenCount; ci++) {
      const nc = neighborCells[ci];
      let isOnOppBoundary = false;
      if (oppDir === DIR_SOUTH) isOnOppBoundary = (nc.tz + nc.th) * TILE_SIZE === REGION_SIZE;
      else if (oppDir === DIR_NORTH) isOnOppBoundary = nc.tz === 0;
      else if (oppDir === DIR_WEST) isOnOppBoundary = (nc.tx + nc.tw) * TILE_SIZE === REGION_SIZE;
      else if (oppDir === DIR_EAST) isOnOppBoundary = nc.tx === 0;
      if (isOnOppBoundary) neighborBoundaryCells.push({ idx: ci, cell: nc });
    }

    for (const bc of boundaryCells) {
      for (const nbc of neighborBoundaryCells) {
        let overlapMin, overlapMax;
        if (nb.dir === DIR_SOUTH || nb.dir === DIR_NORTH) {
          const myMinX = bc.cell.tx * TILE_SIZE;
          const myMaxX = (bc.cell.tx + bc.cell.tw) * TILE_SIZE;
          const nMinX = nbc.cell.tx * TILE_SIZE;
          const nMaxX = (nbc.cell.tx + nbc.cell.tw) * TILE_SIZE;
          overlapMin = Math.max(myMinX, nMinX);
          overlapMax = Math.min(myMaxX, nMaxX);
        } else {
          const myMinZ = bc.cell.tz * TILE_SIZE;
          const myMaxZ = (bc.cell.tz + bc.cell.th) * TILE_SIZE;
          const nMinZ = nbc.cell.tz * TILE_SIZE;
          const nMaxZ = (nbc.cell.tz + nbc.cell.th) * TILE_SIZE;
          overlapMin = Math.max(myMinZ, nMinZ);
          overlapMax = Math.min(myMaxZ, nMaxZ);
        }

        if (overlapMax <= overlapMin) continue;

        let minX, minZ, maxX, maxZ;
        if (nb.dir === DIR_SOUTH) {
          minX = overlapMin; maxX = overlapMax;
          minZ = REGION_SIZE; maxZ = REGION_SIZE;
        } else if (nb.dir === DIR_NORTH) {
          minX = overlapMin; maxX = overlapMax;
          minZ = 0; maxZ = 0;
        } else if (nb.dir === DIR_WEST) {
          minX = REGION_SIZE; maxX = REGION_SIZE;
          minZ = overlapMin; maxZ = overlapMax;
        } else {
          minX = 0; maxX = 0;
          minZ = overlapMin; maxZ = overlapMax;
        }

        edges.push({
          minX, minZ, maxX, maxZ,
          flag: 8,
          dir0: nb.dir,
          dir1: (nb.dir + 2) % 4,
          cell0: bc.idx,
          cell1: nbc.idx,
          region0: regionID,
          region1: neighborRegionID,
        });
      }
    }
  }

  return edges;
}

// ─── Serialize NVM (in-memory, returns Uint8Array) ──────────────────────────────
function serializeNVM(nvmData) {
  const { objects, allCells, openCount, globalEdges, internalEdges, tileMap, heights, planeType, planeHeight } = nvmData;

  // Calculate buffer size
  let size = 12; // signature
  size += 2; // object count

  for (const obj of objects) {
    size += 4 + 12 + 2 + 4 + 2 + 2 + 1 + 1 + 2 + 2; // base fields + linkCount
    size += obj.links.length * 6;
  }

  size += 4 + 4; // totalCells + openCells
  for (const cell of allCells) {
    size += 16 + 1; // rect + objIdxCount
    size += (cell.objIndices || []).length * 2;
  }

  size += 4; // global edge count
  size += globalEdges.length * 27;

  size += 4; // internal edge count
  size += internalEdges.length * 23;

  size += 96 * 96 * 8; // tileMap
  size += 97 * 97 * 4; // heightMap
  size += 36; // planeType
  size += 36 * 4; // planeHeight

  const buf = new ArrayBuffer(size);
  const u8 = new Uint8Array(buf);
  const view = new DataView(buf);
  let off = 0;

  // Signature
  for (let i = 0; i < NVM_SIGNATURE.length; i++) {
    u8[i] = NVM_SIGNATURE.charCodeAt(i);
  }
  off = 12;

  // Objects
  view.setUint16(off, objects.length, true); off += 2;
  for (const obj of objects) {
    view.setUint32(off, obj.assetID, true); off += 4;
    view.setFloat32(off, obj.posX, true); off += 4;
    view.setFloat32(off, obj.posY, true); off += 4;
    view.setFloat32(off, obj.posZ, true); off += 4;
    view.setUint16(off, obj.type & 0xFFFF, true); off += 2;
    view.setFloat32(off, obj.yaw, true); off += 4;
    view.setUint16(off, obj.uid & 0xFFFF, true); off += 2;
    view.setUint16(off, obj.short0 & 0xFFFF, true); off += 2;
    view.setUint8(off, obj.isBig); off += 1;
    view.setUint8(off, obj.isStruct); off += 1;
    view.setUint16(off, obj.regionID, true); off += 2;
    view.setUint16(off, obj.links.length, true); off += 2;
    for (const link of obj.links) {
      view.setUint16(off, link.linkedObjID & 0xFFFF, true); off += 2;
      view.setUint16(off, link.linkedObjEdgeID & 0xFFFF, true); off += 2;
      view.setUint16(off, link.edgeID & 0xFFFF, true); off += 2;
    }
  }

  // Cells
  const totalCells = allCells.length;
  view.setUint32(off, totalCells, true); off += 4;
  view.setUint32(off, openCount, true); off += 4;
  for (const cell of allCells) {
    view.setFloat32(off, cell.tx * TILE_SIZE, true); off += 4;
    view.setFloat32(off, cell.tz * TILE_SIZE, true); off += 4;
    view.setFloat32(off, (cell.tx + cell.tw) * TILE_SIZE, true); off += 4;
    view.setFloat32(off, (cell.tz + cell.th) * TILE_SIZE, true); off += 4;
    const objIndices = cell.objIndices || [];
    view.setUint8(off, objIndices.length); off += 1;
    for (const oi of objIndices) {
      view.setUint16(off, oi, true); off += 2;
    }
  }

  // Global edges
  view.setUint32(off, globalEdges.length, true); off += 4;
  for (const e of globalEdges) {
    view.setFloat32(off, e.minX, true); off += 4;
    view.setFloat32(off, e.minZ, true); off += 4;
    view.setFloat32(off, e.maxX, true); off += 4;
    view.setFloat32(off, e.maxZ, true); off += 4;
    view.setUint8(off, e.flag); off += 1;
    view.setUint8(off, e.dir0); off += 1;
    view.setUint8(off, e.dir1); off += 1;
    view.setUint16(off, e.cell0 & 0xFFFF, true); off += 2;
    view.setUint16(off, e.cell1 & 0xFFFF, true); off += 2;
    view.setUint16(off, e.region0 & 0xFFFF, true); off += 2;
    view.setUint16(off, e.region1 & 0xFFFF, true); off += 2;
  }

  // Internal edges
  view.setUint32(off, internalEdges.length, true); off += 4;
  for (const e of internalEdges) {
    view.setFloat32(off, e.minX, true); off += 4;
    view.setFloat32(off, e.minZ, true); off += 4;
    view.setFloat32(off, e.maxX, true); off += 4;
    view.setFloat32(off, e.maxZ, true); off += 4;
    view.setUint8(off, e.flag); off += 1;
    view.setUint8(off, e.dir0); off += 1;
    view.setUint8(off, e.dir1); off += 1;
    view.setUint16(off, e.cell0 & 0xFFFF, true); off += 2;
    view.setUint16(off, e.cell1 & 0xFFFF, true); off += 2;
  }

  // TileMap: 96x96 x 8 bytes
  for (let i = 0; i < 96 * 96; i++) {
    view.setUint32(off, tileMap.cellID[i], true); off += 4;
    view.setUint16(off, tileMap.flag[i], true); off += 2;
    view.setUint16(off, tileMap.textureID[i], true); off += 2;
  }

  // HeightMap: 97x97 x f32
  for (let i = 0; i < 97 * 97; i++) {
    view.setFloat32(off, heights[i], true); off += 4;
  }

  // PlaneTypeMap: 36 x u8
  for (let i = 0; i < 36; i++) {
    view.setUint8(off, planeType[i]); off += 1;
  }

  // PlaneHeightMap: 36 x f32
  for (let i = 0; i < 36; i++) {
    view.setFloat32(off, planeHeight[i], true); off += 4;
  }

  return new Uint8Array(buf);
}

// ─── Process a single region (server-side) ──────────────────────────────────────
function processRegionServer(rx, ry, mFiles, o2Files, miniCache) {
  const mKey = ry + '/' + rx;
  const mBuf = mFiles.get(mKey);
  if (!mBuf) return null;

  const blocks = parseMFile(mBuf);
  const { heights, tileFlags, tileTexIDs } = buildRegionData(blocks);

  const walkable = computeWalkability(blocks, tileFlags);

  const regionID = (ry << 8) | rx;
  const seen = new Map();

  // Scan our O2 file
  const ourO2Key = ry + '/' + rx;
  const ourO2Buf = o2Files.get(ourO2Key);
  if (ourO2Buf) {
    try {
      const ourO2 = parseO2FileAll(ourO2Buf);
      for (const obj of ourO2) {
        const key = obj.regionID + ':' + obj.uid + ':' + obj.objID;
        if (seen.has(key)) continue;
        if (obj.regionID === regionID) {
          seen.set(key, obj);
        } else {
          const homeRx = obj.regionID & 0xFF;
          const homeRy = (obj.regionID >> 8) & 0xFF;
          seen.set(key, {
            ...obj,
            posX: obj.posX + (homeRx - rx) * REGION_SIZE,
            posZ: obj.posZ + (homeRy - ry) * REGION_SIZE,
          });
        }
      }
    } catch (e) {
      // Skipping it used to produce a navmesh with NO objects, reported as a
      // success — players then walk through everything in the region. Fail the
      // region instead so its previous .nvm stays on disk.
      throw new Error(`unreadable ${ry}/${rx}.o2 (${e.message}) — navmesh not regenerated`);
    }
  }

  // Scan neighbor O2s for same-region objects (big objects)
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dy === 0) continue;
      const neighborKey = (ry + dy) + '/' + (rx + dx);
      const neighborBuf = o2Files.get(neighborKey);
      if (!neighborBuf) continue;
      try {
        const objs = parseO2File(neighborBuf, regionID);
        for (const obj of objs) {
          const key = obj.regionID + ':' + obj.uid + ':' + obj.objID;
          if (!seen.has(key)) seen.set(key, obj);
        }
      } catch (e) {
        // Same as above: a big object spilling over from here would vanish.
        throw new Error(`unreadable ${neighborKey}.o2 (${e.message}) — navmesh not regenerated`);
      }
    }
  }

  addLinkedNeighbourObjects(seen, rx, ry, o2Files, miniCache);

  const o2Objects = [...seen.values()];

  // Filter objects: only those with navmesh
  const nvmObjects = [];
  for (const obj of o2Objects) {
    if (!checkObjectHasNavmesh(obj.objID, miniCache)) continue;
    nvmObjects.push({
      assetID: obj.objID,
      posX: obj.posX,
      posY: obj.posY,
      posZ: obj.posZ,
      type: obj.type,
      yaw: obj.yaw,
      uid: obj.uid,
      short0: obj.short0,
      isBig: obj.isBig,
      isStruct: obj.isStruct,
      regionID: obj.regionID,
      hostBlocks: obj.hostBlocks || null,
      links: []
    });
  }

  const { openCells, blockedCells } = generateCells(walkable);

  const allCells = [
    ...openCells.map(cell => ({ ...cell, isOpen: true })),
    ...blockedCells.map(cell => ({ ...cell, isOpen: false })),
  ];
  const openCount = openCells.length;

  // Assign objects to cells
  assignObjectsToCells(allCells, nvmObjects, miniCache);

  // Compute object links
  computeObjectLinks(nvmObjects, regionID, miniCache);

  // Plane data from .m block data
  const planeType = new Uint8Array(36);
  const planeHeight = new Float32Array(36);
  for (const block of blocks) {
    const idx = block.bz * 6 + block.bx;
    planeHeight[idx] = block.waterHeight;
    // Joymax layout, checked on every block of 3437 stock regions (stock
    // Data/navmesh against stock Map/*.m, no exception): water type 0 -> 1,
    // water type 1 -> 2, no water (-1) -> 0, whatever the byte after it.
    // The game server only reads bit 1: CRTNavMeshTerrain::FindHeight /
    // GetTerrainNormal lift the position to the plane height, i.e. players walk
    // ON a type-1 plane instead of on the bed below it.
    planeType[idx] = block.waterType === 1 ? 2 : block.waterType === 0 ? 1 : 0;
  }

  // Update tile flags: set bit 0 on blocked tiles
  for (let i = 0; i < 9216; i++) {
    if (!walkable[i]) {
      tileFlags[i] |= 1;
    }
  }

  // Build tilemap
  const tileMap = buildTileMap(openCells, blockedCells, tileFlags, tileTexIDs);

  return {
    rx, ry,
    objects: nvmObjects,
    allCells,
    openCount,
    heights,
    tileFlags,
    tileTexIDs,
    tileMap,
    planeType,
    planeHeight,
    walkable,
    // Objects left out of a full cell (cellHasObjectRoom): cells / dropped refs.
    overflowCells: allCells.filter(c => c.objOverflow).length,
    overflowRefs: allCells.reduce((n, c) => n + (c.objOverflow || 0), 0),
  };
}

// ─── Main entry point ───────────────────────────────────────────────────────────

/**
 * Generate NVM files for the given target regions.
 *
 * Both target and ring regions go through the SAME pipeline (parse .m + .o2,
 * compute walkability, generate cells). We never read old .nvm binaries —
 * ring cells are recomputed fresh from sources so they cannot contaminate
 * target cells with stale state from a previous (potentially corrupt) NVM.
 *
 * Only target regions produce output NVM files; ring regions exist solely
 * to inform target's `generateGlobalEdges` boundary linking.
 *
 * @param {Object} params
 * @param {Array<{rx: number, ry: number}>} params.regions - Target regions (NVM written)
 * @param {Array<{rx: number, ry: number}>} [params.ringRegions] - Ring-only regions (cells computed, no NVM written)
 * @param {Map<string, ArrayBuffer>} params.mFiles - key "ry/rx" -> .m ArrayBuffer (for target + ring)
 * @param {Map<string, ArrayBuffer>} params.o2Files - key "ry/rx" -> .o2 ArrayBuffer (±2 around target ∪ ring)
 * @param {Object} params.miniCache - { [objID]: objectEntry }
 * @returns {{ results: Map<string, ArrayBuffer>, errors: string[] }}
 *   results: "nv_XXXX.nvm" -> generated NVM ArrayBuffer
 */
// Yield to the event loop every N regions during a long regen-all (thousands of
// regions). On the main thread that yield IS the UI: without it the tab is
// frozen for the whole run and the progress bar never paints. Small enough that
// a frame lands between batches, large enough that the scheduling overhead stays
// noise next to the per-region work.
const YIELD_EVERY = 4;
const yieldToLoop = () => new Promise((r) => setTimeout(r, 0));

// ─── Bridge-link validation (diagnostics, non-destructive) ─────────────────────
// A cross-region "bridge" link is two raw cell INDICES (cell0 in this region,
// cell1 in the neighbor) emitted independently by each region's
// generateGlobalEdges. The link only holds if BOTH regions were regenerated
// from the SAME snapshot. This pass flags, for every target region's outgoing
// global edge:
//   • neighbor-not-regenerated  — the far side was not in this pass, so its
//     on-disk .nvm may be from a different generation → cell1 desync.
//   • cell1-out-of-range        — cell1 ≥ neighbor.openCount → dangling link.
//   • no-reciprocal-edge        — the neighbor has no matching back-link
//     (cell0/cell1 swapped) → one-way / broken bridge.
// Walkable cells stay green in the overlay either way (it never draws edges),
// so a broken bridge is otherwise invisible. Returns an array of plain records.
function validateBridgeLinks(allRegionData, targetSet) {
  const broken = [];
  const edgeCache = new Map();
  const edgesFor = (key) => {
    if (edgeCache.has(key)) return edgeCache.get(key);
    const rd = allRegionData.get(key);
    let edges = null;
    if (rd && rd.cells) {
      try { edges = generateGlobalEdges(rd.rx, rd.ry, rd.cells, rd.openCount, allRegionData); }
      catch { edges = null; }
    }
    edgeCache.set(key, edges);
    return edges;
  };
  const hex = (id) => id.toString(16).padStart(4, '0');
  for (const [key, rd] of allRegionData) {
    if (!targetSet.has(key) || !rd.cells) continue;
    const myEdges = edgesFor(key);
    if (!myEdges) continue;
    for (const e of myEdges) {
      const nrx = e.region1 & 0xFF, nry = (e.region1 >> 8) & 0xFF;
      const nKey = `${nrx},${nry}`;
      const nd = allRegionData.get(nKey);
      if (e.cell1 === 0xFFFF) continue; // neighbour without data: a closed border by design
      if (!nd || !nd.cells) {
        broken.push({ from: hex(e.region0), to: hex(e.region1), cell0: e.cell0, cell1: e.cell1, reason: 'neighbor-not-regenerated' });
        continue;
      }
      if (e.cell1 >= nd.openCount) {
        broken.push({ from: hex(e.region0), to: hex(e.region1), cell0: e.cell0, cell1: e.cell1, reason: 'cell1-out-of-range', neighborOpenCount: nd.openCount });
        continue;
      }
      const nEdges = edgesFor(nKey);
      if (nEdges && !nEdges.some(ne => ne.region1 === e.region0 && ne.cell0 === e.cell1 && ne.cell1 === e.cell0)) {
        broken.push({ from: hex(e.region0), to: hex(e.region1), cell0: e.cell0, cell1: e.cell1, reason: 'no-reciprocal-edge' });
      }
    }
  }
  return broken;
}

// ─── Disconnected-bridge detection (diagnostic, non-destructive) ───────────────
// A "bridge/stairs/platform" is an object with its OWN navmesh (outlineEdges) —
// you walk ON it (obstacles use collision boxes, no navmesh). Its feet on solid
// ground are OPEN terrain cells that also carry the object; the span over water
// is blocked terrain (object nav supplies the surface). So a bridge is mountable
// iff its OPEN cells connect, via walkable internal edges, to real ground.
//   • islanded  — the object's open cells reach no ground/boundary at all
//                 (or have zero walkable exit) → you can't get on it.
//   • one-sided — every exit lies in a single half-plane around the object
//                 (largest angular gap > 180°) → only one end connects, so you
//                 can't cross / can't climb on from the other side.
// Pure 2D internal edges have no height gate, so this won't false-flag slopes.
const BRIDGE_MIN_OPEN_CELLS = 2; // skip 1-cell decorations to cut noise
function detectDisconnectedBridges(regionData, internalEdges, miniCache) {
  const { rx, ry, cells: allCells, openCount, objects } = regionData;
  const regionID = (ry << 8) | rx;
  const warnings = [];
  if (!objects || objects.length === 0 || openCount === 0) return warnings;

  // Adjacency over open cells via walkable internal edges (flag 4).
  const adj = Array.from({ length: openCount }, () => []);
  for (const e of internalEdges) {
    if (e.flag !== 4) continue;
    const a = e.cell0, b = e.cell1;
    if (a < 0 || b < 0 || a >= openCount || b >= openCount) continue;
    adj[a].push(b); adj[b].push(a);
  }

  const isBoundaryCell = (c) => c.tx === 0 || c.tz === 0 || (c.tx + c.tw) >= 96 || (c.tz + c.th) >= 96;

  // Connected components; a component is "grounded" if it contains a pure-terrain
  // cell (no object) or a region-boundary cell (reachable from a neighbor region).
  const comp = new Int32Array(openCount).fill(-1);
  const compGrounded = [];
  let nComp = 0;
  for (let s = 0; s < openCount; s++) {
    if (comp[s] !== -1) continue;
    const cid = nComp++;
    let grounded = false;
    const stack = [s];
    comp[s] = cid;
    while (stack.length) {
      const c = stack.pop();
      const cell = allCells[c];
      const hasObj = cell.objIndices && cell.objIndices.length > 0;
      if (!hasObj || isBoundaryCell(cell)) grounded = true;
      for (const n of adj[c]) if (comp[n] === -1) { comp[n] = cid; stack.push(n); }
    }
    compGrounded[cid] = grounded;
  }

  for (let oi = 0; oi < objects.length; oi++) {
    const obj = objects[oi];
    if (obj.regionID !== regionID) continue; // host objects only (avoid dup across neighbors)
    const nm = getNavMeshData(obj.assetID, miniCache);
    if (!nm || !nm.outlineEdges || nm.outlineEdges.length === 0) continue; // walk-on surfaces only

    const myCells = [];
    for (let c = 0; c < openCount; c++) {
      const ois = allCells[c].objIndices;
      if (ois && ois.indexOf(oi) !== -1) myCells.push(c);
    }
    if (myCells.length < BRIDGE_MIN_OPEN_CELLS) continue;

    const grounded = myCells.some(c => compGrounded[comp[c]]);

    const mySet = new Set(myCells);
    const exitAngles = [];
    for (const e of internalEdges) {
      if (e.flag !== 4) continue;
      const aMine = mySet.has(e.cell0), bMine = mySet.has(e.cell1);
      if (aMine === bMine) continue; // exit = edge straddling object boundary
      const ex = (e.minX + e.maxX) / 2, ez = (e.minZ + e.maxZ) / 2;
      exitAngles.push(Math.atan2(ez - obj.posZ, ex - obj.posX));
    }

    let reason = null;
    if (!grounded || exitAngles.length === 0) {
      reason = 'islanded';
    } else {
      const angs = exitAngles.slice().sort((p, q) => p - q);
      let maxGap = (angs[0] + 2 * Math.PI) - angs[angs.length - 1];
      for (let i = 1; i < angs.length; i++) maxGap = Math.max(maxGap, angs[i] - angs[i - 1]);
      if (maxGap > Math.PI + 1e-3) reason = 'one-sided';
    }
    if (!reason) continue;

    warnings.push({
      rx, ry,
      posX: obj.posX, posZ: obj.posZ,
      reason,
      objID: obj.assetID,
      uid: (obj.uid >>> 0),
      openCells: myCells.length,
      exits: exitAngles.length,
    });
  }
  return warnings;
}

// ─── Stale neighbours (ring regions kept from disk) ────────────────────────────
// The game server links a global edge by raw cell INDEX into the neighbour
// (CRTNavEdgeGlobal::LinkCells → GetCell, a checked at()). A ring region we do
// not rewrite keeps the global edges of its on-disk .nvm, so they must still
// match the layout of every region we DO rewrite. Recompute what those edges
// should be (from its disk cells and the fresh layout of the written region)
// and compare with what is on disk: any difference means the neighbour points
// at the wrong cell — or past the end of the cell list — and must be rewritten.
function edgeSignature(e) {
  const x0 = Math.min(e.minX, e.maxX), x1 = Math.max(e.minX, e.maxX);
  const z0 = Math.min(e.minZ, e.maxZ), z1 = Math.max(e.minZ, e.maxZ);
  return `${e.cell0}:${e.cell1}:${x0}:${z0}:${x1}:${z1}`;
}

function findStaleNeighbors(allRegionData, writtenKeys) {
  const stale = [];
  for (const [key, nd] of allRegionData) {
    if (!nd.fromDisk) continue;
    let expectedAll = null;
    const towards = [];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rKey = `${nd.rx + dx},${nd.ry + dy}`;
      if (!writtenKeys.has(rKey)) continue;
      const rid = ((nd.ry + dy) << 8) | (nd.rx + dx);
      if (!expectedAll) expectedAll = generateGlobalEdges(nd.rx, nd.ry, nd.cells, nd.openCount, allRegionData);
      const expected = expectedAll.filter(e => e.region1 === rid).map(edgeSignature).sort().join('|');
      const actual = nd.diskGlobalEdges
        .filter(e => e.region1 === rid && (e.flag & 3) === 0)
        .map(edgeSignature).sort().join('|');
      if (expected !== actual) towards.push(rKey);
    }
    if (towards.length) stale.push({ rx: nd.rx, ry: nd.ry, key, towards });
  }
  return stale;
}

/**
 * @param {Map<string, {cells: Array, openCount: number, globalEdges: Array}>} [params.diskLayouts]
 *   "rx,ry" → layout of the region's CURRENT on-disk .nvm. A ring region with
 *   one is taken as is (that is what the game server will load next to the
 *   rewritten regions) instead of being recomputed, and is checked for stale
 *   global edges (`staleNeighbors` in the result).
 */
export async function generateNVMs(params) {
  const { regions, ringRegions, mFiles, o2Files, miniCache, onProgress } = params;
  const diskLayouts = params.diskLayouts instanceof Map ? params.diskLayouts : null;
  const results = new Map();
  const errors = [];
  const bridgeWarnings = [];

  const targetSet = new Set(regions.map(r => `${r.rx},${r.ry}`));

  // ─── Phase 1: Process target + ring regions (terrain, objects, walkability, cells) ───────
  const allRegionData = new Map();

  const processList = [...regions];
  if (Array.isArray(ringRegions)) {
    for (const r of ringRegions) {
      const k = `${r.rx},${r.ry}`;
      if (!targetSet.has(k)) processList.push(r);
    }
  }

  let processed = 0;
  for (const { rx, ry } of processList) {
    const key = `${rx},${ry}`;
    if (allRegionData.has(key)) continue;
    if (!targetSet.has(key) && diskLayouts?.has(key)) {
      // Ring region that stays on disk: link against the cells the game
      // server will actually load, not against a recomputation of them.
      const dl = diskLayouts.get(key);
      allRegionData.set(key, {
        rx, ry,
        cells: dl.cells,
        openCount: dl.openCount,
        diskGlobalEdges: dl.globalEdges || [],
        fromDisk: true,
      });
      mFiles.delete(ry + '/' + rx);
      if (++processed % YIELD_EVERY === 0) {
        onProgress?.(processed, processList.length, 'process', `Processing regions ${processed}/${processList.length}`);
        await yieldToLoop();
      }
      continue;
    }
    try {
      const result = processRegionServer(rx, ry, mFiles, o2Files, miniCache);
      if (!result) {
        // processRegionServer returns null when the region has no .m buffer.
        // Silently dropping a TARGET here is how "the .nvm just doesn't save,
        // for no reason" happened: no file, no error, no trace anywhere.
        // Ring regions legitimately have no .m and stay quiet.
        if (targetSet.has(key)) {
          errors.push(`Region (${rx},${ry}): no .m terrain data was available — NVM not generated`);
        }
      } else if (targetSet.has(key)) {
        if (result.overflowCells > 0) {
          errors.push(
            `Region (${rx},${ry}): ${result.overflowCells} cell(s) already hold 255 objects, the format's limit — ` +
            `${result.overflowRefs} object reference(s) left out, those objects cannot be stepped on from there in game`,
          );
        }
        allRegionData.set(key, {
          rx, ry,
          cells: result.allCells,
          openCount: result.openCount,
          objects: result.objects,
          heights: result.heights,
          tileFlags: result.tileFlags,
          tileTexIDs: result.tileTexIDs,
          tileMap: result.tileMap,
          planeType: result.planeType,
          planeHeight: result.planeHeight,
          walkable: result.walkable,
        });
      } else {
        // Ring region: nothing but the cell layout is ever read (global-edge
        // linking and the bridge-link validator). Keeping its heightmap,
        // tilemap and object list alive for the whole run cost ~160 KB each
        // for data nobody looks at.
        allRegionData.set(key, {
          rx, ry,
          cells: result.allCells,
          openCount: result.openCount,
        });
      }
      // The .m buffer is parsed exactly once — processList is deduped by
      // allRegionData above — so holding it to the end of the run just pins
      // ~90 KB per region for nothing.
      mFiles.delete(ry + '/' + rx);
    } catch (e) {
      errors.push(`Phase 1 error for region (${rx},${ry}): ${e.message}`);
    }
    if (++processed % YIELD_EVERY === 0) {
      onProgress?.(processed, processList.length, 'process', `Processing regions ${processed}/${processList.length}`);
      await yieldToLoop();
    }
  }

  // ─── Phase 2: Generate edges and serialize NVM files (target only) ──────────────
  let serialized = 0;
  let serializeTotal = 0;
  for (const key of allRegionData.keys()) if (targetSet.has(key)) serializeTotal += 1;
  for (const [key, regionData] of allRegionData) {
    if (!targetSet.has(key)) continue; // ring region: cells already in allRegionData for boundary edges, but no NVM output
    if (!regionData.objects) {
      // Same silent-drop trap as phase 1 — a target that parsed but produced no
      // object set used to vanish without a word. Say so.
      errors.push(`Region (${regionData.rx},${regionData.ry}): object data unusable — NVM not generated`);
      continue;
    }

    const { rx, ry, cells: allCells, openCount, objects, heights, tileMap, planeType, planeHeight } = regionData;

    try {
      // Generate internal edges
      const internalEdges = generateInternalEdges(allCells, openCount);

      // Generate global edges
      const globalEdges = generateGlobalEdges(rx, ry, allCells, openCount, allRegionData);

      // No edge where an open boundary tile faces a blocked neighbour tile:
      // Joymax leaves that stretch without any edge (no stock region has an
      // internal edge on its border) and the server's CrossEdge finds nothing
      // to cross there, so the move stays in the cell.

      // Diagnostic: flag bridges/platforms with no walkable connection to ground.
      try {
        const w = detectDisconnectedBridges(regionData, internalEdges, miniCache);
        if (w.length) bridgeWarnings.push(...w);
      } catch (e) {
        errors.push(`Bridge-warning scan failed for region (${rx},${ry}): ${e.message}`);
      }

      // Region ID as hex for filename
      const regionID = (ry << 8) | rx;
      const hexID = regionID.toString(16).padStart(4, '0');
      const fileName = `nv_${hexID}.nvm`;

      // Serialize NVM to ArrayBuffer
      const nvmBuffer = serializeNVM({
        objects,
        allCells,
        openCount,
        globalEdges,
        internalEdges,
        tileMap,
        heights,
        planeType,
        planeHeight,
      });

      results.set(fileName, nvmBuffer.buffer);

      // The bytes are built; from here only `cells`/`openCount` are still read
      // (neighbors' global edges, then validateBridgeLinks). Dropping the rest
      // keeps the results map from stacking on top of the full per-region state
      // during a regen-all.
      regionData.heights = null;
      regionData.tileFlags = null;
      regionData.tileTexIDs = null;
      regionData.tileMap = null;
      regionData.walkable = null;
      regionData.objects = null;
      regionData.planeType = null;
      regionData.planeHeight = null;
    } catch (e) {
      errors.push(`Phase 2 error for region (${rx},${ry}): ${e.message}`);
    }
    // Denominator is what this loop actually walks, not targetSet.size: a target
    // dropped in phase 1 is not iterated here, so the old counter could never
    // reach 100% and the bar stalled just short of the end on every partial run.
    if (++serialized % YIELD_EVERY === 0 || serialized === serializeTotal) {
      onProgress?.(serialized, serializeTotal, 'serialize', `Generating navmeshes ${serialized}/${serializeTotal}`);
      await yieldToLoop();
    }
  }

  // ─── Phase 3: validate cross-region bridge links (diagnostic) ───────────────
  let brokenLinks = [];
  try {
    brokenLinks = validateBridgeLinks(allRegionData, targetSet);
  } catch (e) {
    errors.push(`Bridge-link validation failed: ${e.message}`);
  }

  // ─── Phase 4: on-disk neighbours whose global edges no longer match ────────
  let staleNeighbors = [];
  try {
    const writtenKeys = new Set();
    for (const name of results.keys()) {
      const id = parseInt(name.slice(3, 7), 16);
      writtenKeys.add(`${id & 0xFF},${(id >> 8) & 0xFF}`);
    }
    staleNeighbors = findStaleNeighbors(allRegionData, writtenKeys);
  } catch (e) {
    errors.push(`Stale-neighbour check failed: ${e.message}`);
  }

  return { results, errors, brokenLinks, bridgeWarnings, staleNeighbors };
}
