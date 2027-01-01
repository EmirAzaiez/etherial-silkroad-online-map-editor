// @ts-nocheck
// The Composer scatter brain. Reproduces the old client
// computePositions() (distribution + polygon containment + slope + collision)
// AND the apply() per-position rng sequence (weighted objID pick + yaw jitter),
// so the client only re-snaps Y against its own terrain raycast and calls
// addObject. None of the distribution/selection logic ships to the browser.

import { poissonDiscSample, clusterSample, makeSeededRng } from './poisson-disc';

const REGION_SIZE = 1920;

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

function tooCloseToExisting(localX, localZ, existing, radius) {
    const r2 = radius * radius;
    for (const p of existing) {
        const dx = p.x - localX;
        const dz = p.z - localZ;
        if (dx * dx + dz * dz < r2) return true;
    }
    return false;
}

// Weighted random pick from the picks list. Returns an objID. Mirrors the client
// pickWeightedObjID EXACTLY — including the single-pick early return that consumes
// NO rng draw, which is load-bearing for seed reproducibility downstream.
function pickWeightedObjID(picks, rng) {
    if (picks.length === 1) return picks[0].objID;
    let total = 0;
    for (const p of picks) total += Math.max(0, p.weight ?? 1);
    if (total <= 0) return picks[0].objID;
    let r = rng() * total;
    for (const p of picks) {
        r -= Math.max(0, p.weight ?? 1);
        if (r <= 0) return p.objID;
    }
    return picks[picks.length - 1].objID;
}

/**
 * @param {object} opts
 * @param {Array<{x:number,z:number}>} opts.polygon  world-space XZ polygon
 * @param {object} opts.params  { density, spacing, clusterStrength, maxSlopeDeg,
 *                                yawJitter, avoidExisting, avoidExistingRadius, seed }
 * @param {Array<{objID:number, weight:number}>} opts.picks
 * @param {Array<{key, worldX, worldZ, existing:Array<{x,z}>, grid}>} opts.regions
 *        `grid` is a makeTerrainGrid() instance; `existing` are local-space obj XZ.
 * @returns {{ positions: Array<[number,number,number,number]>, regionsTouched:string[], skipped:number }}
 *          positions = [worldX, worldZ, objID, yaw]
 */
export function computeScatter({ polygon, params, picks, regions }) {
    if (!picks || picks.length === 0) return { positions: [], regionsTouched: [], skipped: 0 };
    if (!polygon || polygon.length < 3) return { positions: [], regionsTouched: [], skipped: 0 };
    if (!regions || regions.length === 0) return { positions: [], regionsTouched: [], skipped: 0 };

    const s = params;
    const rng = makeSeededRng(s.seed | 0);
    const maxSlopeRad = (s.maxSlopeDeg * Math.PI) / 180;
    const xy = []; // [worldX, worldZ] in distribution order
    const touched = new Set();
    let skipped = 0;

    for (const region of regions) {
        const targetCount = Math.max(0, Math.round(s.density));
        if (targetCount === 0) continue;

        let localPts;
        if (s.clusterStrength > 0.05) {
            const seedDist = s.spacing * (3 + s.clusterStrength * 6);
            const clusterRadius = s.spacing * (1 + s.clusterStrength * 4);
            const childrenPerSeed = Math.max(1, Math.round((s.clusterStrength * 12) + 1));
            localPts = clusterSample({
                width: REGION_SIZE,
                height: REGION_SIZE,
                seedDist,
                clusterRadius,
                childrenPerSeed,
                rng,
                maxPoints: targetCount,
            });
        } else {
            localPts = poissonDiscSample({
                width: REGION_SIZE,
                height: REGION_SIZE,
                minDist: s.spacing,
                rng,
                maxPoints: targetCount,
            });
        }

        const existing = s.avoidExisting ? (region.existing || []) : [];

        for (const [lx, lz] of localPts) {
            const worldXPos = region.worldX + REGION_SIZE / 2 - lx;
            const worldZPos = region.worldZ - REGION_SIZE / 2 + lz;

            if (!pointInPolygonXZ(worldXPos, worldZPos, polygon)) { skipped++; continue; }

            if (s.maxSlopeDeg < 89) {
                const slope = region.grid.slopeAtLocalRad(lx, lz);
                if (slope > maxSlopeRad) { skipped++; continue; }
            }

            if (s.avoidExisting && existing.length > 0) {
                if (tooCloseToExisting(lx, lz, existing, s.avoidExistingRadius)) { skipped++; continue; }
            }

            xy.push([worldXPos, worldZPos]);
            touched.add(region.key);
        }
    }

    // ── Selection pass — separate rng stream, identical to the old apply() loop.
    const rng2 = makeSeededRng((s.seed | 0) ^ 0x9e3779b9);
    const yawJitterRad = (s.yawJitter * Math.PI) / 180;
    const positions = new Array(xy.length);
    for (let i = 0; i < xy.length; i++) {
        const objID = pickWeightedObjID(picks, rng2);
        let yaw = 0;
        if (yawJitterRad > 0) yaw = (rng2() - 0.5) * yawJitterRad;
        positions[i] = [xy[i][0], xy[i][1], objID, yaw];
    }

    return { positions, regionsTouched: Array.from(touched), skipped };
}
