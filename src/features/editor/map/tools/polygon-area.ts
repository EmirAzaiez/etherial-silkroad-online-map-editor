// @ts-nocheck
// Shared polygon-area helpers used by area-based tools (Compose Objects today,
// Compose Biome next). Operates on world-space XZ polygons — Y is ignored.
//
// All functions assume `polygon` is an array of {x, z} (or {x, y, z}) with
// implicit closing edge from the last vertex back to the first. Open and
// closed polygons are treated identically.

const REGION_SIZE_DEFAULT = 1920;

/** Axis-aligned bounding box of a polygon in world XZ. */
export function polygonAABB(polygon) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of polygon) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
    }
    return { minX, maxX, minZ, maxZ };
}

/**
 * Point-in-polygon test using even-odd rule (ray casting). Boundary points are
 * unspecified — for our use case (texture/object granularity > pixel), this is
 * fine and a few-cm jitter at the edge isn't user-visible.
 */
export function pointInPolygonXZ(x, z, polygon) {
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
 * Region grid keys whose 1920×1920 footprint intersects the polygon's AABB.
 * Caller can then iterate vertices inside each region and reject those outside
 * the polygon proper.
 *
 *   loader.regionWorldOffset(rx, ry) gives the world coordinates of the region
 *   origin. We assume the standard SRO convention used everywhere else in this
 *   tree:  world X axis is mirrored relative to region X. polygonAABB is in
 *   world space; we expand it by one region in each direction and probe every
 *   loaded region whose origin falls inside the expanded box.
 */
export function regionsIntersectingPolygon(polygon, loader, regionSize = REGION_SIZE_DEFAULT) {
    if (!polygon || polygon.length < 3) return [];
    const aabb = polygonAABB(polygon);
    const half = regionSize / 2;
    const out = [];
    for (const [key, data] of loader.loadedRegions) {
        if (!data?.terrain) continue;
        const parts = key.split(',');
        const rx = +parts[0];
        const ry = +parts[1];
        const offset = loader.regionWorldOffset(rx, ry);
        const minX = offset.worldX - half;
        const maxX = offset.worldX + half;
        const minZ = offset.worldZ - half;
        const maxZ = offset.worldZ + half;
        if (aabb.maxX < minX || aabb.minX > maxX) continue;
        if (aabb.maxZ < minZ || aabb.minZ > maxZ) continue;
        out.push({ rx, ry, key, worldX: offset.worldX, worldZ: offset.worldZ });
    }
    return out;
}
