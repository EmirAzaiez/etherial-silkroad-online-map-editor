// @ts-nocheck
// The Composer biome-paint brain. For every grid vertex inside the
// polygon it reproduces the old client apply() loop EXACTLY: slope strata off the
// grid (byte-identical to slopeAtMeshVertex) → pickFromLayers with the salted
// stable hash. Returns per-vertex texture assignments; the client applies them,
// propagates seams and rebuilds region textures (all non-secret render work).

import { pickFromLayers } from './biome-strata';

const GRID_SIZE = 97;

// Even-odd ray cast — byte-identical to client pointInPolygonXZ (polygon-area.ts).
function pointInPolygonXZ(x, z, polygon) {
    let inside = false;
    const n = polygon.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = polygon[i].x, zi = polygon[i].z;
        const xj = polygon[j].x, zj = polygon[j].z;
        const intersects = ((zi > z) !== (zj > z))
            && (x < ((xj - xi) * (z - zi)) / ((zj - zi) || 1e-9) + xi);
        if (intersects) inside = !inside;
    }
    return inside;
}

/**
 * @param {object} opts
 * @param {Array<{x:number,z:number}>} opts.polygon  world-space XZ polygon
 * @param {object} opts.layers   { flat[], slope[], cliff[] } normalized palettes
 * @param {number} opts.seed     biome seed (the salt is seed ^ 0x51, as in apply)
 * @param {Array<{key, grid}>} opts.regions  grid = makeTerrainGrid() instance
 * @returns {{ updates: Array<{key:string, meshIndex:number, textureID:number}>,
 *             regionsTouched: string[] }}
 */
export function computeBiome({ polygon, layers, seed, regions }) {
    if (!polygon || polygon.length < 3) return { updates: [], regionsTouched: [] };
    if (!regions || regions.length === 0) return { updates: [], regionsTouched: [] };

    const salt = (seed | 0) ^ 0x51;
    const updates = [];
    const touched = new Set();

    for (const region of regions) {
        const grid = region.grid;
        for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
            const { worldX, worldZ } = grid.worldOfVertex(i);
            if (!pointInPolygonXZ(worldX, worldZ, polygon)) continue;

            const slopeDeg = grid.slopeAtVertexDeg(i);
            const tid = pickFromLayers(layers, slopeDeg, worldX, worldZ, salt);
            if (tid == null) continue;

            updates.push({ key: region.key, meshIndex: i, textureID: tid });
            touched.add(region.key);
        }
    }

    return { updates, regionsTouched: Array.from(touched) };
}
