// @ts-nocheck
/**
 * V2 Serializer for JMXVMAPO1001 (.o2 object placement files).
 *
 * The write path that turns in-memory state into valid game files. Reached from
 * the map serialize pipeline (`src/shared/game/serializers/run-map.ts`); the
 * pure `shouldSerializeRegion` inspector lives in `./serialize-o2`.
 *
 * Takes a mother-normalized o2Data + optional global region map (for
 * cross-region ref generation) and produces the binary .o2 buffer.
 *
 * Cell selection per mother:
 *   - !mother.dirty && mother.originalCells → reuse Joymax's exact cells (byte-exact)
 *   - mother.dirty || !originalCells       → recompute via bbox + 3x3 min
 *
 * Cross-region refs come from two sources:
 *   - foreignRefs (preserved from load) that are not stale
 *   - dirty mothers of NEIGHBOR regions whose bbox extends into this region
 *
 * The output is byte-identical to Joymax for any region whose mothers and
 * foreignRefs are all untouched.
 */

import { regionXFromID, regionYFromID } from './o2';

const O2_SIGNATURE = 'JMXVMAPO1001';
const REGION_SIZE = 1920;
const BLOCK_SIZE = 320;

/**
 * @param {O2Data} o2Data
 * @param {Map<string, O2Data>} [allRegions] — for cross-region ref generation.
 *        If omitted, only THIS region's mothers + preserved foreignRefs are written.
 */
export function serializeO2(o2Data, allRegions = null) {
    // Zero-copy fast path: no changes at all → return original buffer.
    if (!o2Data.dirty && o2Data.rawBuffer && !_anyDirtyNeighbor(o2Data, allRegions)) {
        return o2Data.rawBuffer;
    }

    // Build the 6x6x4 grid
    const grid = [];
    for (let z = 0; z < 6; z++) {
        grid.push([]);
        for (let x = 0; x < 6; x++) grid[z].push([[], [], [], []]);
    }

    // Place own mothers
    for (const mother of o2Data.mothers.values()) {
        const cells = _cellsForMother(mother);
        for (const [bx, bz, lod] of cells) {
            grid[bz][bx][lod].push(_motherToEntry(mother));
        }
    }

    // Preserve foreignRefs (only non-stale ones — stale refs are regenerated
    // from neighbor dirty mothers in the loop below)
    for (const ref of o2Data.foreignRefs) {
        if (ref.stale) continue;
        if (_supersededByDirtyHome(ref, o2Data, allRegions)) continue;
        grid[ref.zBlock][ref.xBlock][ref.lodGroup].push(_refToEntry(ref));
    }

    // Generate cross-region refs from neighbor regions' dirty mothers
    if (allRegions) {
        _injectNeighborRefs(o2Data, allRegions, grid);
    }

    return _serializeGrid(grid);
}

// ─── Cell computation ────────────────────────────────────────

function _cellsForMother(mother) {
    if (!mother.dirty && mother.originalCells && mother.originalCells.length > 0) {
        return mother.originalCells; // byte-exact preserve
    }
    // Recompute via bbox + 3x3 min coverage
    return _bboxPlusMinCells(
        mother.position.x,
        mother.position.z,
        mother.boundingRadius || 0,
        mother.lodGroup,
    );
}

function _bboxPlusMinCells(localX, localZ, radius, lod) {
    const xBlock = _clamp(0, 5, Math.floor(localX / BLOCK_SIZE));
    const zBlock = _clamp(0, 5, Math.floor(localZ / BLOCK_SIZE));
    let minBx = Math.max(0, Math.floor((localX - radius) / BLOCK_SIZE));
    let maxBx = Math.min(5, Math.floor((localX + radius) / BLOCK_SIZE));
    let minBz = Math.max(0, Math.floor((localZ - radius) / BLOCK_SIZE));
    let maxBz = Math.min(5, Math.floor((localZ + radius) / BLOCK_SIZE));
    // Min 3x3 around home cell (matches Joymax dense-region behavior) — but
    // ONLY for an object that actually stands in this region. A cross-region
    // ref sits outside it, so its "home cell" is really the clamped border
    // cell, and padding 3x3 around that pushed the ref up to three blocks
    // deep into a region the object's bbox never reaches.
    const isLocal = localX >= 0 && localX < REGION_SIZE && localZ >= 0 && localZ < REGION_SIZE;
    if (isLocal) {
        minBx = Math.max(0, Math.min(minBx, xBlock - 1));
        maxBx = Math.min(5, Math.max(maxBx, xBlock + 1));
        minBz = Math.max(0, Math.min(minBz, zBlock - 1));
        maxBz = Math.min(5, Math.max(maxBz, zBlock + 1));
    }
    const out = [];
    for (let bz = minBz; bz <= maxBz; bz++) {
        for (let bx = minBx; bx <= maxBx; bx++) {
            out.push([bx, bz, lod]);
        }
    }
    return out;
}

// ─── Cross-region injection ──────────────────────────────────

function _anyDirtyNeighbor(o2Data, allRegions) {
    if (!allRegions || o2Data.fileRegionID == null) return false;
    const fileRx = regionXFromID(o2Data.fileRegionID);
    const fileRz = regionYFromID(o2Data.fileRegionID);
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nKey = `${fileRx + dx},${fileRz + dz}`;
            const neighbor = allRegions.get(nKey);
            if (!neighbor) continue;
            for (const m of neighbor.mothers.values()) {
                if (!m.dirty) continue;
                const r = m.boundingRadius || 0;
                if (r <= 0) continue;
                // Does this mother's bbox actually extend INTO our region?
                const ourLocalX = m.position.x + dx * REGION_SIZE;
                const ourLocalZ = m.position.z + dz * REGION_SIZE;
                if (ourLocalX + r < 0 || ourLocalX - r > REGION_SIZE) continue;
                if (ourLocalZ + r < 0 || ourLocalZ - r > REGION_SIZE) continue;
                return true;
            }
        }
    }
    return false;
}

/**
 * A dirty home mother in the 3x3 around this file gets ALL of its refs here
 * regenerated by `_injectNeighborRefs`, so a preserved copy of it would be
 * written twice. That happens once a save adopted the refs it wrote into
 * `foreignRefs` while the mother stayed dirty (see `adoptWrittenO2`).
 */
function _supersededByDirtyHome(ref, o2Data, allRegions) {
    if (!allRegions || o2Data.fileRegionID == null) return false;
    const homeRx = regionXFromID(ref.regionID);
    const homeRz = regionYFromID(ref.regionID);
    if (Math.abs(homeRx - regionXFromID(o2Data.fileRegionID)) > 1) return false;
    if (Math.abs(homeRz - regionYFromID(o2Data.fileRegionID)) > 1) return false;
    const home = allRegions.get(`${homeRx},${homeRz}`)?.mothers?.get(ref.uid);
    if (!home || !home.dirty || (home.boundingRadius || 0) <= 0) return false;
    return home.objID === ref.objID && home.regionID === ref.regionID;
}

function _injectNeighborRefs(o2Data, allRegions, grid) {
    const fileRx = regionXFromID(o2Data.fileRegionID);
    const fileRz = regionYFromID(o2Data.fileRegionID);
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nKey = `${fileRx + dx},${fileRz + dz}`;
            const neighbor = allRegions.get(nKey);
            if (!neighbor) continue;
            for (const nMother of neighbor.mothers.values()) {
                if (!nMother.dirty) continue; // untouched mothers' refs are in our foreignRefs already
                const r = nMother.boundingRadius || 0;
                if (r <= 0) continue;
                // Compute neighbor's bbox in OUR region's coord system
                // Our region is at (dx, dz) from the neighbor → mother's position
                // in our coords: localX - (-dx)*REGION_SIZE = localX + dx*REGION_SIZE
                // (Mirror X convention: file is at home_regionX + dx → neighborCellX = localX - dx*REGION_SIZE in HOME's view, equivalently +dx in this direction.)
                const ourLocalX = nMother.position.x + dx * REGION_SIZE;
                const ourLocalZ = nMother.position.z + dz * REGION_SIZE;
                // Does it actually touch this region?
                if (ourLocalX + r < 0 || ourLocalX - r > REGION_SIZE) continue;
                if (ourLocalZ + r < 0 || ourLocalZ - r > REGION_SIZE) continue;
                const cells = _bboxPlusMinCells(ourLocalX, ourLocalZ, r, nMother.lodGroup);
                for (const [bx, bz, lod] of cells) {
                    grid[bz][bx][lod].push(_motherToEntry(nMother));
                }
            }
        }
    }
}

// ─── Entry conversion ─────────────────────────────────────────

function _motherToEntry(mother) {
    return {
        objID: mother.objID,
        position: mother.position,
        isStatic: mother.isStatic,
        yaw: mother.yaw,
        uid: mother.uid,
        short0: mother.short0 ?? 0,
        isBig: mother.isBig ? 1 : 0,
        isStruct: mother.isStruct ?? 0,
        regionID: mother.regionID,
    };
}

function _refToEntry(ref) {
    return {
        objID: ref.objID,
        position: ref.position,
        isStatic: ref.isStatic,
        yaw: ref.yaw,
        uid: ref.uid,
        short0: ref.short0 ?? 0,
        isBig: ref.isBig ? 1 : 0,
        isStruct: ref.isStruct ?? 0,
        regionID: ref.regionID,
    };
}

// ─── Buffer writing ───────────────────────────────────────────

function _serializeGrid(grid) {
    let totalSize = 12;
    for (let z = 0; z < 6; z++)
        for (let x = 0; x < 6; x++)
            for (let l = 0; l < 4; l++) totalSize += 2 + grid[z][x][l].length * 30;

    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);
    const encoder = new TextEncoder();
    new Uint8Array(buffer, 0, 12).set(encoder.encode(O2_SIGNATURE));
    let off = 12;

    for (let z = 0; z < 6; z++) {
        for (let x = 0; x < 6; x++) {
            for (let l = 0; l < 4; l++) {
                const entries = grid[z][x][l];
                view.setUint16(off, entries.length, true);
                off += 2;
                for (const e of entries) {
                    view.setUint32(off, e.objID, true);
                    view.setFloat32(off + 4, e.position.x, true);
                    view.setFloat32(off + 8, e.position.y, true);
                    view.setFloat32(off + 12, e.position.z, true);
                    view.setInt16(off + 16, e.isStatic, true);
                    view.setFloat32(off + 18, e.yaw, true);
                    view.setUint16(off + 22, e.uid, true);
                    view.setUint16(off + 24, e.short0 ?? 0, true);
                    view.setUint8(off + 26, e.isBig);
                    view.setUint8(off + 27, e.isStruct);
                    view.setUint16(off + 28, e.regionID, true);
                    off += 30;
                }
            }
        }
    }
    return buffer;
}

function _clamp(min, max, v) {
    return Math.max(min, Math.min(max, v));
}
