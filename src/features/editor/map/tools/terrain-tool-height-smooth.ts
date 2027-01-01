// @ts-nocheck
import { getTerrainBrushAABB } from '@/features/editor/map/tools/terrain-tool-height-brush-utils';

/**
 * Smooth brush — Laplacian 3×3 averaging with radial falloff.
 *
 * Treats the terrain as one continuous surface across region boundaries.
 * Two subtleties solved here (the old implementation got both wrong, which is
 * what caused seams/holes at region borders):
 *
 * 1. **Shared-edge semantics.** Region A row 96 == region B row 0 — the same
 *    world vertex, stored in two places. We normalize any out-of-range (r,c)
 *    by stepping to the neighbor at offset GRID_SIZE - 1 = 96, so "one past
 *    our edge" correctly lands in the neighbor's interior (row 1), not on the
 *    shared edge (which would just give back our own value and collapse the
 *    kernel to 2×3 at boundaries).
 *
 * 2. **Dedup + mirror writes.** Every vertex is processed exactly once (keyed
 *    by canonical owner). When we write a new height to a shared vertex, we
 *    also write the same value to all neighbor regions that store a copy of
 *    it — so both sides of a border always match by construction, with no
 *    post-pass sync needed.
 *
 * Heights read through a pre-stroke snapshot so vertices already modified
 * in the same pass don't bias their neighbors' averages (same property the
 * old code had).
 */
export function applyTerrainSmoothBrush(
    { loader, terrainStore, recomputeNormalsPartial, REGION_SIZE, GRID_SIZE, CELL_SIZE },
    worldX,
    worldZ,
) {
    const radius = terrainStore.getState().smoothRadius;
    const intensity = terrainStore.getState().smoothStrength / 100;
    const brushRadiusWorld = radius * CELL_SIZE;
    const radiusSq = brushRadiusWorld * brushRadiusWorld;
    const STEP = GRID_SIZE - 1; // 96 — step between adjacent regions' interiors

    // ── Snapshot regions touched by the brush (+1 ring for kernel reads) ──
    const snapshots = new Map(); // "rx,ry" → Float32Array(GRID_SIZE * GRID_SIZE)
    const half = REGION_SIZE / 2;
    const snapshotPad = CELL_SIZE; // kernel extends one cell past the brush AABB
    for (const [key, data] of loader.loadedRegions) {
        const mesh = data.terrain;
        if (!mesh) continue;
        const localX = worldX - mesh.position.x;
        const localZ = worldZ - mesh.position.z;
        if (localX < -half - brushRadiusWorld - snapshotPad) continue;
        if (localX > half + brushRadiusWorld + snapshotPad) continue;
        if (localZ < -half - brushRadiusWorld - snapshotPad) continue;
        if (localZ > half + brushRadiusWorld + snapshotPad) continue;
        const posAttr = mesh.geometry.attributes.position;
        const arr = new Float32Array(GRID_SIZE * GRID_SIZE);
        for (let i = 0; i < arr.length; i++) arr[i] = posAttr.getY(i);
        snapshots.set(key, arr);
    }

    // Normalize (rx, ry, r, c) that may be out-of-range into the region that
    // actually owns that vertex. Works for arbitrary negative/over indices.
    function normalize(rx, ry, r, c) {
        while (r < 0) { ry -= 1; r += STEP; }
        while (r > STEP) { ry += 1; r -= STEP; }
        while (c < 0) { rx -= 1; c += STEP; }
        while (c > STEP) { rx += 1; c -= STEP; }
        return { rx, ry, r, c };
    }

    // Read height from snapshot if available; fall back to live mesh for
    // regions outside our snapshot set. Returns null when no data exists
    // (unloaded region at map edge) — caller just drops that kernel sample.
    function sampleHeight(rx, ry, r, c) {
        const n = normalize(rx, ry, r, c);
        const key = `${n.rx},${n.ry}`;
        const snap = snapshots.get(key);
        if (snap) return snap[n.r * GRID_SIZE + n.c];
        const data = loader.loadedRegions.get(key);
        if (!data || !data.terrain) return null;
        return data.terrain.geometry.attributes.position.getY(n.r * GRID_SIZE + n.c);
    }

    const modifiedAABBs = new Map(); // "rx,ry" → {rMin, rMax, cMin, cMax}

    function touchAABB(key, r, c) {
        const aabb = modifiedAABBs.get(key);
        if (!aabb) {
            modifiedAABBs.set(key, { rMin: r, rMax: r, cMin: c, cMax: c });
            return;
        }
        if (r < aabb.rMin) aabb.rMin = r;
        if (r > aabb.rMax) aabb.rMax = r;
        if (c < aabb.cMin) aabb.cMin = c;
        if (c > aabb.cMax) aabb.cMax = c;
    }

    // Write a height to a single region's vertex (if that region is loaded).
    function writeOne(rx, ry, r, c, y) {
        const key = `${rx},${ry}`;
        const data = loader.loadedRegions.get(key);
        if (!data || !data.terrain) return;
        const posAttr = data.terrain.geometry.attributes.position;
        posAttr.setY(r * GRID_SIZE + c, y);
        posAttr.needsUpdate = true;
        if (data.meshData) data.meshData.dirty = true;
        touchAABB(key, r, c);
    }

    // Write a vertex to its home region AND every neighbor region that
    // stores a copy of the same shared vertex. Keeps both sides of a border
    // byte-identical — no syncBorderVertices pass required.
    function writeVertex(rx, ry, r, c, y) {
        writeOne(rx, ry, r, c, y);
        const onTop = r === 0;
        const onBottom = r === STEP;
        const onLeft = c === 0;
        const onRight = c === STEP;
        if (onTop) writeOne(rx, ry - 1, STEP, c, y);
        if (onBottom) writeOne(rx, ry + 1, 0, c, y);
        if (onLeft) writeOne(rx - 1, ry, r, STEP, y);
        if (onRight) writeOne(rx + 1, ry, r, 0, y);
        if (onTop && onLeft) writeOne(rx - 1, ry - 1, STEP, STEP, y);
        if (onTop && onRight) writeOne(rx + 1, ry - 1, STEP, 0, y);
        if (onBottom && onLeft) writeOne(rx - 1, ry + 1, 0, STEP, y);
        if (onBottom && onRight) writeOne(rx + 1, ry + 1, 0, 0, y);
    }

    // Track canonical vertices already processed so shared edges don't get
    // smoothed twice (once from each region that contains them).
    const processed = new Set();

    function canonicalKey(rx, ry, r, c) {
        // Enumerate every (region, r, c) that stores the same world vertex
        // (1 for interior, 2 for axial edges, 4 for corners), then pick the
        // loaded region with the smallest (rx, ry) as canonical. This gives
        // a stable identity independent of which region we arrived from,
        // so shared-edge/corner vertices are processed exactly once.
        const cands = [[rx, ry, r, c]];
        if (r === 0) cands.push([rx, ry - 1, STEP, c]);
        if (r === STEP) cands.push([rx, ry + 1, 0, c]);
        if (c === 0) {
            const n = cands.length;
            for (let i = 0; i < n; i++) {
                const [cx, cy, cr] = cands[i];
                cands.push([cx - 1, cy, cr, STEP]);
            }
        }
        if (c === STEP) {
            const n = cands.length;
            for (let i = 0; i < n; i++) {
                const [cx, cy, cr] = cands[i];
                cands.push([cx + 1, cy, cr, 0]);
            }
        }
        let best = null;
        for (const cand of cands) {
            if (!loader.loadedRegions.has(`${cand[0]},${cand[1]}`)) continue;
            if (!best || cand[0] < best[0] || (cand[0] === best[0] && cand[1] < best[1])) {
                best = cand;
            }
        }
        if (!best) best = [rx, ry, r, c];
        return `${best[0]},${best[1]},${best[2]},${best[3]}`;
    }

    // ── Main pass: iterate all loaded regions overlapping the brush ──
    // Note: mesh.userData.regionX is stored as an OFFSET from the map center
    // (see createTerrainMesh callers), not the true region coord. We drive
    // everything off the loadedRegions Map key instead, which always holds
    // the real region coords — the same coords used everywhere else (o2,
    // .m files, neighbor lookups).
    for (const [key, data] of loader.loadedRegions) {
        const mesh = data.terrain;
        if (!mesh) continue;
        const localX = worldX - mesh.position.x;
        const localZ = worldZ - mesh.position.z;
        if (localX < -half - brushRadiusWorld) continue;
        if (localX > half + brushRadiusWorld) continue;
        if (localZ < -half - brushRadiusWorld) continue;
        if (localZ > half + brushRadiusWorld) continue;

        const [regionX, regionY] = key.split(',').map(Number);
        const posAttr = mesh.geometry.attributes.position;
        const { rMin, rMax, cMin, cMax } = getTerrainBrushAABB(
            localX, localZ, brushRadiusWorld,
            { REGION_SIZE, GRID_SIZE, CELL_SIZE },
        );

        for (let r = rMin; r <= rMax; r++) {
            for (let c = cMin; c <= cMax; c++) {
                const canKey = canonicalKey(regionX, regionY, r, c);
                if (processed.has(canKey)) continue;
                processed.add(canKey);

                const vIdx = r * GRID_SIZE + c;
                const vx = posAttr.getX(vIdx);
                const vz = posAttr.getZ(vIdx);
                const dx = vx - localX;
                const dz = vz - localZ;
                const distSq = dx * dx + dz * dz;
                if (distSq > radiusSq) continue;

                const falloff = Math.max(0, 1 - Math.sqrt(distSq) / brushRadiusWorld);

                let sum = 0;
                let count = 0;
                for (let dr = -1; dr <= 1; dr++) {
                    for (let dc = -1; dc <= 1; dc++) {
                        const h = sampleHeight(regionX, regionY, r + dr, c + dc);
                        if (h === null) continue;
                        sum += h;
                        count += 1;
                    }
                }
                if (count === 0) continue;

                const snap = snapshots.get(key);
                const currentY = snap ? snap[vIdx] : posAttr.getY(vIdx);
                const avg = sum / count;
                const newY = currentY + (avg - currentY) * falloff * intensity;

                writeVertex(regionX, regionY, r, c, newY);
            }
        }
    }

    // ── Recompute normals for every region that saw a write ──
    for (const [key, aabb] of modifiedAABBs) {
        const data = loader.loadedRegions.get(key);
        if (!data || !data.terrain) continue;
        recomputeNormalsPartial(data.terrain.geometry, aabb.rMin, aabb.rMax, aabb.cMin, aabb.cMax);
    }
}
