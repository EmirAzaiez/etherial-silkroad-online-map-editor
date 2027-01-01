// @ts-nocheck
/**
 * In-memory object metadata cache used by NVM generation.
 *
 * Built lazily from object.ifo + indexed Data/ files and kept only for the
 * current browser session. Nothing is persisted to disk.
 *
 * Each object entry contains ALL data needed by the NVM generator:
 *   hasNavmesh, bounding boxes, navmesh data, triangle geometries (for SAT), etc.
 */

import { readBinary } from './fs';
import { parseBSR } from '@/shared/game/parsers/bsr';
import { parseBMS, parseBMSNavMesh } from '@/shared/game/parsers/bms';
import { parseCPD } from '@/shared/game/parsers/cpd';

const CACHE_VERSION = 3;
const MAGIC = 0x434F4345; // "ECOC" little-endian

// ─── In-memory state ─────────────────────────────────────────────────────────
let _cache = null;    // { [objID]: entry }
let _cacheBuildPromise = Promise.resolve();

export function getObjectCache() {
    return _cache;
}

export function getObjectMeta(objID) {
    return _cache?.[objID] ?? null;
}

export function clearObjectCache() {
    _cache = null;
    _cacheBuildPromise = Promise.resolve();
}

/**
 * Forget the collision data read so far, after an object's resource files were
 * edited in place. Entries were built once per session, so a BMS navmesh edit
 * never reached the .nvm: every regen kept using the mesh read before it.
 *
 * All entries go, not just the edited object's: objects share BSR and BMS
 * files, and another object built from the same mesh may be cached while the
 * edited one isn't. They rebuild lazily for the objects the next regen needs.
 * The build chain is left alone, unlike clearObjectCache.
 */
export function invalidateObjectCache() {
    if (_cache) _cache = {};
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

// A path the index doesn't know is a real answer ("this object has no such
// file") and returns null. A path it DOES know but that fails to read is a
// transient error — it used to return null too, which built a permanent
// `{ hasNavmesh: false }` entry for the whole session: the object silently
// vanished from every navmesh generated afterwards and players walked through
// it. Retry once, then throw so the entry is NOT cached and the next run retries.
async function readFile(dataIndex, path) {
    const absPath = dataIndex.get(path);
    if (!absPath) return null;
    try {
        return await readBinary(absPath);
    } catch {
        try {
            return await readBinary(absPath);
        } catch (err) {
            throw new Error(`could not read ${path}: ${err?.message || err}`);
        }
    }
}

function computeBBox(positions, vertexCount) {
    if (!positions || vertexCount === 0) return null;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < vertexCount; i++) {
        const x = positions[i * 3], z = positions[i * 3 + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    return { minX, minZ, maxX, maxZ, width: maxX - minX, depth: maxZ - minZ };
}

function buildTriangleGeomFromBMS(bmsData) {
    if (!bmsData.positions || bmsData.vertexCount === 0) return null;
    return {
        positions: bmsData.positions, // Float32Array
        indices: bmsData.indices,     // Uint16Array
        bbox: computeBBox(bmsData.positions, bmsData.vertexCount),
    };
}

// ─── Build a single object entry ─────────────────────────────────────────────

async function buildObjectEntry(objID, info, dataIndex) {
    const entry = { hasNavmesh: false };

    // Resolve BSR path (direct or via CPD)
    let bsrPath = info.path;
    if (info.isCPD || info.path.toLowerCase().endsWith('.cpd')) {
        const cpdBuf = await readFile(dataIndex, info.path);
        if (!cpdBuf) return entry;
        try {
            const cpd = parseCPD(cpdBuf);
            if (!cpd.collisionResourcePath) return entry;
            entry.resolvedBsrPath = cpd.collisionResourcePath;
            bsrPath = cpd.collisionResourcePath;
        } catch { return entry; }
    }

    // Read and parse BSR
    const bsrBuf = await readFile(dataIndex, bsrPath);
    if (!bsrBuf) return entry;
    let bsrData;
    try { bsrData = parseBSR(bsrBuf); } catch { return entry; }

    // BSR bounding box
    if (bsrData.boundingBox) {
        const bb = bsrData.boundingBox;
        entry.bsrBBox = {
            minX: bb.min[0], minZ: bb.min[2],
            maxX: bb.max[0], maxZ: bb.max[2],
            width: bb.width, depth: bb.depth,
        };
        entry.rootMeshPath = bb.rootMesh?.replace(/\\/g, '/').toLowerCase() || null;
    }

    entry.meshPaths = bsrData.meshPaths || [];

    // Read root BMS → navmesh check + navmesh data + bmsBBox + triangle geom
    const triangleGeom = {};

    if (entry.rootMeshPath) {
        const bmsBuf = await readFile(dataIndex, entry.rootMeshPath);
        if (bmsBuf) {
            try {
                const bmsData = parseBMS(bmsBuf);
                entry.hasNavmesh = bmsData.navMeshOffset > 0;
                entry.bmsBBox = bmsData.bbox
                    ? { minX: bmsData.bbox.minX, minZ: bmsData.bbox.minZ, maxX: bmsData.bbox.maxX, maxZ: bmsData.bbox.maxZ, width: Math.abs(bmsData.bbox.maxX - bmsData.bbox.minX), depth: Math.abs(bmsData.bbox.maxZ - bmsData.bbox.minZ) }
                    : null;

                // Triangle geometry for SAT (root mesh)
                const geom = buildTriangleGeomFromBMS(bmsData);
                if (geom) triangleGeom[entry.rootMeshPath] = geom;

                // NavMesh data
                if (entry.hasNavmesh && bmsData.navMeshOffset > 0) {
                    const navData = parseBMSNavMesh(bmsBuf, bmsData.navMeshOffset, bmsData.navFlag);
                    if (navData) {
                        const outlineEdges = navData.outlineEdges
                            .map((e, i) => ({ src: e.srcVertex, dst: e.dstVertex, origIdx: i }))
                            .filter((_, i) => navData.outlineEdges[i].flag & 8);

                        entry.navMeshData = {
                            vertices: navData.vertices,
                            triangles: navData.cells.map(c => [c.v0, c.v1, c.v2]),
                            outlineEdges,
                            // Every outline edge, whatever its flag: Joymax links
                            // coincident edges of placed objects regardless of the
                            // flag (nvm-engine computeObjectLinks).
                            linkEdges: navData.outlineEdges.map((e, i) => ({ src: e.srcVertex, dst: e.dstVertex, origIdx: i, flag: e.flag })),
                        };
                        entry.outlineEdgeCount = navData.outlineEdges.length;

                        if (navData.vertices.length > 0) {
                            let nMinX = Infinity, nMinZ = Infinity, nMaxX = -Infinity, nMaxZ = -Infinity;
                            for (const v of navData.vertices) {
                                if (v.x < nMinX) nMinX = v.x; if (v.x > nMaxX) nMaxX = v.x;
                                if (v.z < nMinZ) nMinZ = v.z; if (v.z > nMaxZ) nMaxZ = v.z;
                            }
                            entry.navBBox = { minX: nMinX, minZ: nMinZ, maxX: nMaxX, maxZ: nMaxZ, width: nMaxX - nMinX, depth: nMaxZ - nMinZ };
                        }
                    }
                }
            } catch { /* parse error */ }
        }
    }

    // Per-mesh bounding boxes + triangle geometries (for all meshes in BSR)
    if (entry.meshPaths.length > 0) {
        const meshResults = await Promise.all(entry.meshPaths.map(async (meshPath) => {
            // Skip root mesh (already loaded above)
            if (meshPath === entry.rootMeshPath && entry.bmsBBox) {
                return { bbox: entry.bmsBBox, meshPath, geom: null };
            }
            const bmsBuf = await readFile(dataIndex, meshPath);
            if (!bmsBuf) return { bbox: null, meshPath, geom: null };
            try {
                const bmsData = parseBMS(bmsBuf);
                const headerBBox = bmsData.bbox
                    ? { minX: bmsData.bbox.minX, minZ: bmsData.bbox.minZ, maxX: bmsData.bbox.maxX, maxZ: bmsData.bbox.maxZ, width: Math.abs(bmsData.bbox.maxX - bmsData.bbox.minX), depth: Math.abs(bmsData.bbox.maxZ - bmsData.bbox.minZ) }
                    : null;
                return { bbox: headerBBox, meshPath, geom: buildTriangleGeomFromBMS(bmsData) };
            } catch { return { bbox: null, meshPath, geom: null }; }
        }));
        entry.meshBBoxList = meshResults.map(r => r.bbox);
        for (const r of meshResults) {
            if (r.geom) triangleGeom[r.meshPath] = r.geom;
        }
    }

    if (Object.keys(triangleGeom).length > 0) {
        entry.triangleGeom = triangleGeom;
    }

    return entry;
}

// ─── Binary serialization ────────────────────────────────────────────────────

function serializeBinaryCache(cache) {
    // Pass 1: compute total binary blob size and build metadata with offset refs
    let posBytes = 0;
    let idxBytes = 0;
    for (const entry of Object.values(cache)) {
        if (!entry.triangleGeom) continue;
        for (const geom of Object.values(entry.triangleGeom)) {
            posBytes += geom.positions.byteLength;
            idxBytes += geom.indices.byteLength;
        }
    }
    // posBytes is multiple of 4 (Float32 = 4 bytes each)
    // idxBytes is multiple of 2 (Uint16 = 2 bytes each)
    const blobSize = posBytes + idxBytes + (idxBytes % 4); // pad blob to 4

    // Build metadata: replace inline triangleGeom data with offset/length refs
    const objectsMeta = {};
    let posOffset = 0;
    let idxOffset = posBytes;

    for (const [objIDStr, entry] of Object.entries(cache)) {
        const metaEntry = { ...entry };
        if (entry.triangleGeom) {
            metaEntry.triangleGeom = {};
            for (const [meshPath, geom] of Object.entries(entry.triangleGeom)) {
                const posLen = geom.positions.length; // float count
                const idxLen = geom.indices.length;   // uint16 count
                metaEntry.triangleGeom[meshPath] = {
                    po: posOffset,
                    pl: posLen,
                    io: idxOffset,
                    il: idxLen,
                    bb: geom.bbox,
                };
                posOffset += posLen * 4;
                idxOffset += idxLen * 2;
            }
        }
        objectsMeta[objIDStr] = metaEntry;
    }

    const jsonStr = JSON.stringify({ _version: CACHE_VERSION, _builtAt: new Date().toISOString(), objects: objectsMeta });
    const jsonBytes = new TextEncoder().encode(jsonStr);
    const jsonLen = jsonBytes.byteLength;
    const paddedJsonLen = Math.ceil(jsonLen / 4) * 4;

    const totalSize = 12 + paddedJsonLen + blobSize;
    const out = new Uint8Array(totalSize);
    const view = new DataView(out.buffer);

    view.setUint32(0, MAGIC, true);
    view.setUint32(4, CACHE_VERSION, true);
    view.setUint32(8, jsonLen, true);
    out.set(jsonBytes, 12);
    // Padding bytes are zero by default

    const blobStart = 12 + paddedJsonLen;

    // Pass 2: write all positions, then all indices (same iteration order as pass 1)
    let writeOff = blobStart;
    for (const entry of Object.values(cache)) {
        if (!entry.triangleGeom) continue;
        for (const geom of Object.values(entry.triangleGeom)) {
            const bytes = new Uint8Array(geom.positions.buffer, geom.positions.byteOffset, geom.positions.byteLength);
            out.set(bytes, writeOff);
            writeOff += bytes.byteLength;
        }
    }
    for (const entry of Object.values(cache)) {
        if (!entry.triangleGeom) continue;
        for (const geom of Object.values(entry.triangleGeom)) {
            const bytes = new Uint8Array(geom.indices.buffer, geom.indices.byteOffset, geom.indices.byteLength);
            out.set(bytes, writeOff);
            writeOff += bytes.byteLength;
        }
    }

    return out;
}

function deserializeBinaryCache(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    if (view.getUint32(0, true) !== MAGIC) return null;
    const version = view.getUint32(4, true);
    if (version !== CACHE_VERSION) return null;
    const jsonLen = view.getUint32(8, true);

    const jsonBytes = new Uint8Array(arrayBuffer, 12, jsonLen);
    const data = JSON.parse(new TextDecoder().decode(jsonBytes));

    const paddedJsonLen = Math.ceil(jsonLen / 4) * 4;
    const blobStart = 12 + paddedJsonLen;

    // Resolve triangleGeom refs into typed array views (zero-copy)
    for (const entry of Object.values(data.objects)) {
        if (!entry.triangleGeom) continue;
        const resolved = {};
        for (const [meshPath, ref] of Object.entries(entry.triangleGeom)) {
            resolved[meshPath] = {
                positions: new Float32Array(arrayBuffer, blobStart + ref.po, ref.pl),
                indices: new Uint16Array(arrayBuffer, blobStart + ref.io, ref.il),
                bbox: ref.bb,
            };
        }
        entry.triangleGeom = resolved;
    }

    return data.objects;
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Ensure object metadata exists in memory for the requested IDs.
 */
export async function ensureObjectCache(rootDirPath, dataIndex, objectInfoMap, onProgress, objectIDs = null) {
    void rootDirPath;

    if (!_cache) _cache = {};
    if (!dataIndex || !objectInfoMap) return _cache;

    const requestedIDs =
        Array.isArray(objectIDs) && objectIDs.length > 0 ? [...new Set(objectIDs)] : [...objectInfoMap.keys()];

    _cacheBuildPromise = _cacheBuildPromise
        .catch(() => {})
        .then(async () => {
            const missingIDs = requestedIDs.filter((objID) => objectInfoMap.has(objID) && !_cache[objID]);
            if (missingIDs.length === 0) return _cache;

            console.log(
                `[ObjectCache] Preparing ${missingIDs.length} object entr${missingIDs.length === 1 ? 'y' : 'ies'} in memory...`,
            );

            let done = 0;
            const BATCH = 16;
            for (let i = 0; i < missingIDs.length; i += BATCH) {
                const batch = missingIDs.slice(i, i + BATCH);
                const results = await Promise.all(
                    batch.map(async (objID) => {
                        const info = objectInfoMap.get(objID);
                        if (!info) return { objID, entry: null };
                        try {
                            return { objID, entry: await buildObjectEntry(objID, info, dataIndex) };
                        } catch (error) {
                            // Not cached: a placeholder here would read as "no
                            // collision" for the rest of the session. The caller
                            // sees the missing entry and reports it.
                            console.warn(`[ObjectCache] Failed to prepare object ${objID}:`, error?.message || error);
                            return { objID, entry: null };
                        }
                    }),
                );
                for (const { objID, entry } of results) {
                    if (entry) _cache[objID] = entry;
                }
                done += batch.length;
                if (onProgress) {
                    onProgress(done, missingIDs.length, `Preparing object metadata: ${done}/${missingIDs.length}...`);
                }
            }

            return _cache;
        });

    return _cacheBuildPromise;
}

/**
 * Return the in-memory cache if available.
 */
export async function loadObjectCache(rootDirPath) {
    void rootDirPath;
    return _cache;
}

/**
 * Add or update a single object in the in-memory cache.
 */
export async function pushObjectToCache(objID, info, dataIndex) {
    if (!_cache) _cache = {};
    try {
        _cache[objID] = await buildObjectEntry(objID, info, dataIndex);
        console.log(`[ObjectCache] Updated object ${objID} in memory`);
    } catch (error) {
        delete _cache[objID];
        console.warn(`[ObjectCache] Failed to update object ${objID}:`, error?.message || error);
    }
}
