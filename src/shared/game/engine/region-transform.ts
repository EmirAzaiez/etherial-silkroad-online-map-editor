// @ts-nocheck
import { REGION_SIZE } from './constants';

const BLOCKS_PER_SIDE = 6;
const VERTICES_PER_SIDE = 17;
const TILES_PER_SIDE = 16;
const HALF_PI = Math.PI / 2;

export type RegionTransformOp =
    | 'rotate-cw'
    | 'rotate-ccw'
    | 'rotate-180'
    | 'flip-h'
    | 'flip-v'
    | 'flip-both';

export function is90Rotation(op: RegionTransformOp): boolean {
    return op === 'rotate-cw' || op === 'rotate-ccw';
}

// Remap a discrete (x, z) coord on an NxN grid through the transform.
// All formulas use the convention: x is east, z is north, positive yaw is CCW from +x.
export function transformGridIndex(x: number, z: number, N: number, op: RegionTransformOp): [number, number] {
    const last = N - 1;
    switch (op) {
        case 'rotate-cw':
            return [z, last - x];
        case 'rotate-ccw':
            return [last - z, x];
        case 'rotate-180':
            return [last - x, last - z];
        case 'flip-h':
            return [last - x, z];
        case 'flip-v':
            return [x, last - z];
        case 'flip-both':
            return [last - x, last - z];
    }
}

// Remap a continuous (x, z) within a region (0..REGION_SIZE) through the transform.
export function transformLocalPosition(x: number, z: number, op: RegionTransformOp): [number, number] {
    const S = REGION_SIZE;
    switch (op) {
        case 'rotate-cw':
            return [z, S - x];
        case 'rotate-ccw':
            return [S - z, x];
        case 'rotate-180':
            return [S - x, S - z];
        case 'flip-h':
            return [S - x, z];
        case 'flip-v':
            return [x, S - z];
        case 'flip-both':
            return [S - x, S - z];
    }
}

// Remap a yaw angle (radians). Yaw convention: CCW positive about +Y axis.
export function transformYaw(yaw: number, op: RegionTransformOp): number {
    switch (op) {
        case 'rotate-cw':
            return yaw - HALF_PI;
        case 'rotate-ccw':
            return yaw + HALF_PI;
        case 'rotate-180':
            return yaw + Math.PI;
        case 'flip-h':
            // Mirror across the Z axis (x → -x): yaw_new = PI - yaw
            return Math.PI - yaw;
        case 'flip-v':
            // Mirror across the X axis (z → -z): yaw_new = -yaw
            return -yaw;
        case 'flip-both':
            return Math.PI + yaw;
    }
}

// Remap a region's (rx, ry) position within a selection rectangle.
// Selection-local coords go from 0..W-1 / 0..H-1. For 90° rotations W must equal H.
export function transformSelectionRegion(
    localX: number,
    localY: number,
    W: number,
    H: number,
    op: RegionTransformOp,
): [number, number] {
    switch (op) {
        case 'rotate-cw':
            return [localY, W - 1 - localX];
        case 'rotate-ccw':
            return [H - 1 - localY, localX];
        case 'rotate-180':
            return [W - 1 - localX, H - 1 - localY];
        case 'flip-h':
            return [W - 1 - localX, localY];
        case 'flip-v':
            return [localX, H - 1 - localY];
        case 'flip-both':
            return [W - 1 - localX, H - 1 - localY];
    }
}

// Produce a transformed deep clone of a parsed meshData (.m file structure).
export function transformMeshData(meshData: any, op: RegionTransformOp): any {
    const cloned = structuredClone(meshData);
    cloned.dirty = true;
    cloned.rawBuffer = null;

    const orderedBlocks: any[] = new Array(BLOCKS_PER_SIDE * BLOCKS_PER_SIDE);

    for (const block of cloned.blocks) {
        const [newXB, newZB] = transformGridIndex(block.xBlock, block.zBlock, BLOCKS_PER_SIDE, op);
        block.xBlock = newXB;
        block.zBlock = newZB;

        const newVerts = new Array(VERTICES_PER_SIDE * VERTICES_PER_SIDE);
        for (let z = 0; z < VERTICES_PER_SIDE; z++) {
            for (let x = 0; x < VERTICES_PER_SIDE; x++) {
                const [nx, nz] = transformGridIndex(x, z, VERTICES_PER_SIDE, op);
                newVerts[nz * VERTICES_PER_SIDE + nx] = block.vertices[z * VERTICES_PER_SIDE + x];
            }
        }
        block.vertices = newVerts;

        const newTiles = new Array(TILES_PER_SIDE * TILES_PER_SIDE);
        for (let z = 0; z < TILES_PER_SIDE; z++) {
            for (let x = 0; x < TILES_PER_SIDE; x++) {
                const [nx, nz] = transformGridIndex(x, z, TILES_PER_SIDE, op);
                newTiles[nz * TILES_PER_SIDE + nx] = block.tiles[z * TILES_PER_SIDE + x];
            }
        }
        block.tiles = newTiles;

        orderedBlocks[newZB * BLOCKS_PER_SIDE + newXB] = block;
    }

    cloned.blocks = orderedBlocks;
    return cloned;
}

// Produce a transformed deep clone of o2 data. If `newRegionID` is provided,
// every entry's regionID is rewritten — used when the region itself moves to
// a new position in the world grid (multi-region transforms).
//
// LOD/cross-region copies: a .o2 file can contain entries whose regionID points
// to a NEIGHBOR cell (big-object duplicates used for distant LOD rendering;
// position is stored in the home's frame, not this file's). Those entries must
// NOT be flipped here — their frame isn't this region — and they must NOT
// inherit this file's new regionID. We drop them entirely; the home cell's
// transformed file still carries the canonical entry, and addO2Object never
// re-spawns cross-region copies anyway, so this matches editor convention.
export function transformO2Data(
    o2Data: any,
    op: RegionTransformOp,
    sourceRegionID: number | null = null,
    newRegionID: number | null = null,
): any {
    if (!o2Data) return null;
    // V2: transform mothers (their position + yaw). Cross-region foreignRefs
    // are dropped (the home cell's transformed file carries the canonical
    // entry; the new region's bbox + serializer recompute will re-inject any
    // needed cross-region copies at save time).
    const out: any = {
        signature: o2Data.signature ?? 'JMXVMAPO1001',
        fileRegionID: newRegionID ?? o2Data.fileRegionID ?? null,
        mothers: new Map(),
        foreignRefs: [],
        rawBuffer: null,
        dirty: true,
    };
    if (o2Data.mothers) {
        for (const m of o2Data.mothers.values()) {
            if (sourceRegionID != null && m.regionID !== sourceRegionID) continue;
            const [nx, nz] = transformLocalPosition(m.position.x, m.position.z, op);
            const transformed = {
                ...m,
                position: { x: nx, y: m.position.y, z: nz },
                yaw: transformYaw(m.yaw, op),
                regionID: newRegionID ?? m.regionID,
                originalCells: null, // position changed → recompute cells at save
                dirty: true,
            };
            out.mothers.set(transformed.uid, transformed);
        }
    }
    // Attach entries getter (V2 backward-compat for any caller still reading)
    _attachEntriesGetterShim(out);
    return out;
}

// Local copy of o2.ts _attachEntriesGetter for transformed o2Data
function _attachEntriesGetterShim(o2Data: any) {
    const BLOCK_SIZE = 320;
    Object.defineProperty(o2Data, 'entries', {
        enumerable: false,
        configurable: true,
        get() {
            const out: any[] = [];
            for (const m of o2Data.mothers.values()) {
                const cells =
                    m.originalCells && m.originalCells.length > 0
                        ? m.originalCells
                        : [[
                              Math.max(0, Math.min(5, Math.floor(m.position.x / BLOCK_SIZE))),
                              Math.max(0, Math.min(5, Math.floor(m.position.z / BLOCK_SIZE))),
                              m.lodGroup,
                          ]];
                for (const [xBlock, zBlock, lodGroup] of cells) {
                    out.push({
                        objID: m.objID,
                        position: m.position,
                        isStatic: m.isStatic,
                        yaw: m.yaw,
                        uid: m.uid,
                        short0: m.short0 ?? 0,
                        isBig: m.isBig ? 1 : 0,
                        isStruct: m.isStruct ?? 0,
                        regionID: m.regionID,
                        xBlock,
                        zBlock,
                        lodGroup,
                    });
                }
            }
            for (const ref of o2Data.foreignRefs ?? []) {
                if (ref.stale) continue;
                out.push({
                    objID: ref.objID,
                    position: ref.position,
                    isStatic: ref.isStatic,
                    yaw: ref.yaw,
                    uid: ref.uid,
                    short0: ref.short0 ?? 0,
                    isBig: ref.isBig ? 1 : 0,
                    isStruct: ref.isStruct ?? 0,
                    regionID: ref.regionID,
                    xBlock: ref.xBlock,
                    zBlock: ref.zBlock,
                    lodGroup: ref.lodGroup,
                });
            }
            return out;
        },
    });
}
