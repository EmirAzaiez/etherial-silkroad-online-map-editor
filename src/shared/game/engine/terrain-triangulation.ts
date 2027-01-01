/**
 * How the game splits each 20x20 terrain tile into two triangles, and the
 * height it reads on them.
 *
 * The diagonal flips from tile to tile like a checkerboard:
 *   - tile (nX, nZ) with nX % 2 === nZ % 2: diagonal (0,0)-(1,1)
 *   - otherwise:                            diagonal (1,0)-(0,1)
 * Same rule in the server's CRTNavMeshTerrain::FindHeight
 * (JMX_Library/NavMesh_new/RTNavMeshTerrain.cpp) and in the client's terrain
 * index buffers (Landscape/MapEngine/SWorld.cpp, per 16-tile block, which keeps
 * the parity global since 16 is even).
 *
 * Coordinates here are region-local game coordinates (0..1920 on x and z),
 * height sample (gx, gz) at index gz * 97 + gx.
 */

export const TERRAIN_GRID = 97;
export const TERRAIN_TILES = 96;
export const TERRAIN_TILE_SIZE = 20;

/** True when tile (nX, nZ) is split along (0,0)-(1,1), as in the game. */
export function isMainDiagonalTile(nX: number, nZ: number): boolean {
    return nX % 2 === nZ % 2;
}

/**
 * Index buffer for a 97x97 grid whose vertex i is (gx = i % 97, gz = i / 97),
 * the layout of the editor's terrain PlaneGeometry. Triangles keep the winding
 * PlaneGeometry uses, only the diagonal changes.
 */
export function buildTerrainIndex(grid: number = TERRAIN_GRID): Uint16Array | Uint32Array {
    const tiles = grid - 1;
    const indices = grid * grid > 65535 ? new Uint32Array(tiles * tiles * 6) : new Uint16Array(tiles * tiles * 6);
    let k = 0;
    for (let nZ = 0; nZ < tiles; nZ++) {
        for (let nX = 0; nX < tiles; nX++) {
            const a = nZ * grid + nX; // (0,0)
            const b = (nZ + 1) * grid + nX; // (0,1)
            const c = (nZ + 1) * grid + nX + 1; // (1,1)
            const d = nZ * grid + nX + 1; // (1,0)
            if (isMainDiagonalTile(nX, nZ)) {
                indices[k++] = a; indices[k++] = b; indices[k++] = c;
                indices[k++] = a; indices[k++] = c; indices[k++] = d;
            } else {
                indices[k++] = a; indices[k++] = b; indices[k++] = d;
                indices[k++] = b; indices[k++] = c; indices[k++] = d;
            }
        }
    }
    return indices;
}

/**
 * Terrain height at region-local (x, z), triangle-interpolated like the game's
 * FindHeight. `heightAt(gx, gz)` returns the height sample of a grid vertex.
 * Positions outside the region are clamped to its border.
 */
export function sampleTerrainHeight(heightAt: (gx: number, gz: number) => number, x: number, z: number): number {
    const fx = Math.max(0, Math.min(TERRAIN_TILES, x / TERRAIN_TILE_SIZE));
    const fz = Math.max(0, Math.min(TERRAIN_TILES, z / TERRAIN_TILE_SIZE));
    const nX = Math.min(Math.floor(fx), TERRAIN_TILES - 1);
    const nZ = Math.min(Math.floor(fz), TERRAIN_TILES - 1);
    const u = fx - nX;
    const v = fz - nZ;
    const h00 = heightAt(nX, nZ);
    const h10 = heightAt(nX + 1, nZ);
    const h01 = heightAt(nX, nZ + 1);
    const h11 = heightAt(nX + 1, nZ + 1);

    if (isMainDiagonalTile(nX, nZ)) {
        // Diagonal (0,0)-(1,1)
        return v < u
            ? h10 + (1 - u) * (h00 - h10) + v * (h11 - h10) // triangle 00 / 10 / 11
            : h00 + u * (h11 - h01) + v * (h01 - h00); // triangle 00 / 01 / 11
    }
    // Diagonal (1,0)-(0,1)
    return 1 - v < u
        ? h10 + (1 - u) * (h01 - h11) + v * (h11 - h10) // triangle 10 / 11 / 01
        : h10 + (1 - u) * (h00 - h10) + v * (h01 - h00); // triangle 00 / 10 / 01
}

/**
 * The game lifts a position on a block whose navmesh plane has bit 1 (ice)
 * up to the plane height (end of FindHeight). planeType / planeHeight are the
 * 6x6 block arrays of a .nvm.
 */
export function applyNavmeshPlane(
    y: number,
    x: number,
    z: number,
    planeType: ArrayLike<number> | null | undefined,
    planeHeight: ArrayLike<number> | null | undefined,
): number {
    if (!planeType || !planeHeight) return y;
    const nX = Math.max(0, Math.min(TERRAIN_TILES - 1, Math.floor(x / TERRAIN_TILE_SIZE)));
    const nZ = Math.max(0, Math.min(TERRAIN_TILES - 1, Math.floor(z / TERRAIN_TILE_SIZE)));
    const block = 6 * ((nZ / 16) | 0) + ((nX / 16) | 0);
    if ((planeType[block] & 2) === 0) return y;
    return Math.max(y, planeHeight[block]);
}
