// @ts-nocheck
// The Path tool corridor compute. For every terrain vertex near the
// drawn polyline it reproduces the old client forEachAffectedVertex() pass
// EXACTLY: optional value-noise wobble of the sample point, closest-point on the
// polyline, the stippled band lookup (paint) and the smoothstep height blend
// (carve). Returns per-vertex texture assignments and (optionally) carved heights;
// the client applies them, propagates seams and rebuilds region textures / normals
// (all non-secret render work).

import { REGION_SIZE, GRID_SIZE } from './terrain-grid';
import { resolveBandTexture, smoothNoise } from './path-strata';

// Closest-point info on a single polyline segment, given a query (vx, vz).
// Returns the perpendicular distance and the interpolated anchor Y at that
// segment's t — used by the carve pass to compute the road's height.
function findClosestOnSegment(vx, vz, points) {
    if (points.length === 1) {
        const dx = vx - points[0].x;
        const dz = vz - points[0].z;
        return { dist: Math.sqrt(dx * dx + dz * dz), targetY: points[0].y };
    }
    let best = Infinity;
    let bestY = points[0].y;
    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        const abx = b.x - a.x;
        const abz = b.z - a.z;
        const denom = abx * abx + abz * abz;
        if (denom === 0) {
            const dx = vx - a.x;
            const dz = vz - a.z;
            const d = Math.sqrt(dx * dx + dz * dz);
            if (d < best) { best = d; bestY = a.y; }
            continue;
        }
        let t = ((vx - a.x) * abx + (vz - a.z) * abz) / denom;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const cx = a.x + t * abx;
        const cz = a.z + t * abz;
        const dx = vx - cx;
        const dz = vz - cz;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < best) { best = d; bestY = a.y + t * (b.y - a.y); }
    }
    return { dist: best, targetY: bestY };
}

// Closest-point info across *all* segments — returns the minimum-distance hit,
// so a vertex equidistant from two segments takes the one that came first
// (stable, deterministic). Empty segments are skipped.
function findClosestAcrossSegments(vx, vz, segments) {
    let best = { dist: Infinity, targetY: 0 };
    for (const seg of segments) {
        if (seg.length === 0) continue;
        const r = findClosestOnSegment(vx, vz, seg);
        if (r.dist < best.dist) best = r;
    }
    return best;
}

// Union AABB across every non-empty segment, expanded by halfWidth on each side.
// Used to skip regions/vertices that can't possibly contribute.
function segmentsBounds(segments, halfWidth) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const seg of segments) {
        for (const p of seg) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.z < minZ) minZ = p.z;
            if (p.z > maxZ) maxZ = p.z;
        }
    }
    return {
        minX: minX - halfWidth,
        maxX: maxX + halfWidth,
        minZ: minZ - halfWidth,
        maxZ: maxZ + halfWidth,
    };
}

/**
 * @param {object} opts
 * @param {Array<Array<{x,y,z}>>} opts.segments  world-space polyline segments
 * @param {object} opts.layout   resolvePathLayout() result
 * @param {boolean} opts.carve   compute the height-carve list too
 * @param {Array<{key, worldX, worldY, worldZ, grid}>} opts.regions  grid = makeTerrainGrid()
 * @returns {{ paint:Array<{key,meshIndex,textureID}>,
 *             carve:Array<{key,meshIndex,newY}>,
 *             regionsTouched:string[] }}
 */
export function computePath({ segments, layout, carve, regions }) {
    const empty = { paint: [], carve: [], regionsTouched: [] };
    if (!segments || !regions || regions.length === 0) return empty;
    let hasPoint = false;
    for (const s of segments) if (s && s.length > 0) { hasPoint = true; break; }
    if (!hasPoint) return empty;

    const { maxHalf, coreHalf, noiseAmpWorld, noiseScaleWorld } = layout;
    // Expand bounds so vertices pulled inside the corridor by the wobble offset
    // still get visited.
    const bounds = segmentsBounds(segments, maxHalf + noiseAmpWorld);

    const paint = [];
    const carveOut = [];
    const touched = new Set();
    const half = REGION_SIZE / 2;

    for (const region of regions) {
        const grid = region.grid;
        const meshMinX = region.worldX - half;
        const meshMaxX = region.worldX + half;
        const meshMinZ = region.worldZ - half;
        const meshMaxZ = region.worldZ + half;
        if (bounds.maxX < meshMinX || bounds.minX > meshMaxX) continue;
        if (bounds.maxZ < meshMinZ || bounds.minZ > meshMaxZ) continue;

        for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
            const { worldX: wX, worldZ: wZ } = grid.worldOfVertex(i);
            if (wX < bounds.minX || wX > bounds.maxX) continue;
            if (wZ < bounds.minZ || wZ > bounds.maxZ) continue;

            let testX = wX;
            let testZ = wZ;
            if (noiseAmpWorld > 0) {
                const nx = (smoothNoise(wX, wZ, noiseScaleWorld, 41) - 0.5) * 2 * noiseAmpWorld;
                const nz = (smoothNoise(wX + 9973, wZ + 7919, noiseScaleWorld, 43) - 0.5) * 2 * noiseAmpWorld;
                testX = wX + nx;
                testZ = wZ + nz;
            }
            const closest = findClosestAcrossSegments(testX, testZ, segments);
            if (closest.dist > maxHalf) continue;

            const tid = resolveBandTexture(closest.dist, layout, wX, wZ);
            if (tid != null) {
                paint.push({ key: region.key, meshIndex: i, textureID: tid });
                touched.add(region.key);
            }

            if (carve) {
                // smoothstep falloff 1 (inside core) → 0 (at maxHalf): road sits
                // flat at path height in the core band, then blends smoothly back
                // to existing terrain across the border/subborder rings. Carve
                // visits every in-corridor vertex regardless of stipple result.
                let w;
                if (closest.dist <= coreHalf) {
                    w = 1;
                } else if (closest.dist >= maxHalf || maxHalf <= coreHalf) {
                    w = 0;
                } else {
                    const t = 1 - (closest.dist - coreHalf) / (maxHalf - coreHalf);
                    w = t * t * (3 - 2 * t);
                }
                if (w > 0) {
                    const localTargetY = closest.targetY - region.worldY;
                    const curY = grid.heights[i];
                    const newY = curY * (1 - w) + localTargetY * w;
                    if (newY !== curY) {
                        carveOut.push({ key: region.key, meshIndex: i, newY });
                        touched.add(region.key);
                    }
                }
            }
        }
    }

    return { paint, carve: carveOut, regionsTouched: Array.from(touched) };
}
