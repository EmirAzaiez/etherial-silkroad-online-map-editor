// @ts-nocheck
// Reconstructs per-region terrain height/slope from the raw 97×97
// height grid the client extracts off the THREE geometry (posAttr.getY(i)).
//
// Parity contract with the client:
//   • heights[i] === posAttr.getY(i)  (terrain.ts writes positions[i*3+1]=heights[i]
//     and the later scale(-1,1,1) only flips X, never Y).
//   • Grid index i = gz*GRID_SIZE + gx, with gx = i%97, gz = floor(i/97).
//   • Local vertex coords (after the X mirror):
//        localX = REGION_SIZE/2 - gx*CELL_SIZE
//        localZ = gz*CELL_SIZE - REGION_SIZE/2
//   • World coords: worldX = regionWorldX + localX, worldZ = regionWorldZ + localZ.
//
// Biome paint reads slope at the grid vertices (slopeAtVertex) — byte-exact with
// the old client slopeAtMeshVertex. Scatter reads slope at arbitrary local sample
// points (slopeAtLocal) via bilinear interpolation, which closely tracks the old
// client getTerrainHeightAt raycast (a threshold filter, so sub-cell drift only
// matters exactly at the maxSlope boundary).

const REGION_SIZE = 1920;
const GRID_SIZE = 97;
const CELL_SIZE = 20;

export { REGION_SIZE, GRID_SIZE, CELL_SIZE };

/** Wrap a heights Float32Array(97*97) with sampling helpers for one region. */
export function makeTerrainGrid(heights, regionWorldX, regionWorldZ) {
    if (!heights || heights.length < GRID_SIZE * GRID_SIZE) {
        throw new Error(`terrain grid: expected ${GRID_SIZE * GRID_SIZE} heights, got ${heights?.length}`);
    }

    const at = (gx, gz) => heights[gz * GRID_SIZE + gx];

    // Bilinear height at fractional grid coordinate (clamped to the grid).
    function heightAtGrid(gxf, gzf) {
        let x = gxf, z = gzf;
        if (x < 0) x = 0; else if (x > GRID_SIZE - 1) x = GRID_SIZE - 1;
        if (z < 0) z = 0; else if (z > GRID_SIZE - 1) z = GRID_SIZE - 1;
        const x0 = Math.floor(x), z0 = Math.floor(z);
        const x1 = Math.min(GRID_SIZE - 1, x0 + 1);
        const z1 = Math.min(GRID_SIZE - 1, z0 + 1);
        const fx = x - x0, fz = z - z0;
        const h00 = at(x0, z0), h10 = at(x1, z0), h01 = at(x0, z1), h11 = at(x1, z1);
        const a = h00 + (h10 - h00) * fx;
        const b = h01 + (h11 - h01) * fx;
        return a + (b - a) * fz;
    }

    // Exact-grid slope (degrees) at integer vertex index i — mirrors the old
    // client slopeAtMeshVertex (central diff over grid neighbours, one-sided at
    // borders). Used by biome paint for byte-exact parity.
    function slopeAtVertexDeg(i) {
        const gx = i % GRID_SIZE;
        const gz = (i / GRID_SIZE) | 0;
        const y = at(gx, gz);
        const left = gx > 0 ? at(gx - 1, gz) : y;
        const right = gx < GRID_SIZE - 1 ? at(gx + 1, gz) : y;
        const down = gz > 0 ? at(gx, gz - 1) : y;
        const up = gz < GRID_SIZE - 1 ? at(gx, gz + 1) : y;
        const dHdx = (right - left) / (2 * CELL_SIZE);
        const dHdz = (up - down) / (2 * CELL_SIZE);
        return Math.atan(Math.hypot(dHdx, dHdz)) * (180 / Math.PI);
    }

    // Slope (radians) at a local sample point (lx, lz in 0..REGION_SIZE), matching
    // the scatter tool's slopeAt which sampled getTerrainHeightAt at world ±10.
    // local→grid: gxf = lx/CELL_SIZE, gzf = lz/CELL_SIZE. 10 world units = 0.5 cell.
    // (slope magnitude is sign-invariant, so we don't replicate the L/R world-axis
    // orientation — only the gradient magnitude matters for the threshold.)
    function slopeAtLocalRad(lx, lz) {
        const gxf = lx / CELL_SIZE;
        const gzf = lz / CELL_SIZE;
        const dCell = 0.5; // 10 world units
        const hL = heightAtGrid(gxf - dCell, gzf);
        const hR = heightAtGrid(gxf + dCell, gzf);
        const hD = heightAtGrid(gxf, gzf - dCell);
        const hU = heightAtGrid(gxf, gzf + dCell);
        const dx = (hR - hL) / (2 * 10);
        const dz = (hU - hD) / (2 * 10);
        return Math.atan(Math.sqrt(dx * dx + dz * dz));
    }

    // World coordinates of grid vertex index i.
    function worldOfVertex(i) {
        const gx = i % GRID_SIZE;
        const gz = (i / GRID_SIZE) | 0;
        return {
            worldX: regionWorldX + (REGION_SIZE / 2 - gx * CELL_SIZE),
            worldZ: regionWorldZ + (gz * CELL_SIZE - REGION_SIZE / 2),
        };
    }

    return {
        heights,
        regionWorldX,
        regionWorldZ,
        heightAtGrid,
        slopeAtVertexDeg,
        slopeAtLocalRad,
        worldOfVertex,
    };
}
