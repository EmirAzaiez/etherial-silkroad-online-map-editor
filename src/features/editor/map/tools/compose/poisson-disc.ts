// @ts-nocheck
// Blue-noise sampler behind the Composer scatter distribution.
// Pure — no THREE, no DOM.
//
// Bridson's Poisson-disc sampler in 2D. Generates points within `width × height`
// such that no two points are closer than `minDist`. Produces blue-noise —
// natural distribution without overlap, no grid artefacts.
//
// `rng()` must return [0, 1). Pass a seeded PRNG for reproducible scatter.

const TWO_PI = Math.PI * 2;

// If `maxPoints` is finite, we generate the full set first and then return a
// uniformly random subset — Bridson's growth order is spatially clustered, so
// truncating in-order produces a clump.
export function poissonDiscSample({ width, height, minDist, k = 30, rng = Math.random, maxPoints = Infinity }) {
    const wantSubset = Number.isFinite(maxPoints);
    const innerMax = Infinity;
    const cell = minDist / Math.SQRT2;
    const cols = Math.ceil(width / cell);
    const rows = Math.ceil(height / cell);
    const grid = new Array(cols * rows).fill(-1);
    const points = [];
    const active = [];

    function gridIndex(x, y) {
        return Math.floor(y / cell) * cols + Math.floor(x / cell);
    }
    function farEnough(x, y) {
        const gx = Math.floor(x / cell);
        const gy = Math.floor(y / cell);
        const x0 = Math.max(0, gx - 2);
        const x1 = Math.min(cols - 1, gx + 2);
        const y0 = Math.max(0, gy - 2);
        const y1 = Math.min(rows - 1, gy + 2);
        for (let yy = y0; yy <= y1; yy++) {
            for (let xx = x0; xx <= x1; xx++) {
                const idx = grid[yy * cols + xx];
                if (idx < 0) continue;
                const p = points[idx];
                const dx = p[0] - x;
                const dy = p[1] - y;
                if (dx * dx + dy * dy < minDist * minDist) return false;
            }
        }
        return true;
    }

    // Seed with one random point in the domain.
    const sx = rng() * width;
    const sy = rng() * height;
    points.push([sx, sy]);
    active.push(0);
    grid[gridIndex(sx, sy)] = 0;

    while (active.length > 0 && points.length < innerMax) {
        const ai = Math.floor(rng() * active.length);
        const parentIdx = active[ai];
        const [px, py] = points[parentIdx];
        let placed = false;
        for (let i = 0; i < k; i++) {
            const angle = rng() * TWO_PI;
            const radius = minDist * (1 + rng()); // [r, 2r)
            const nx = px + Math.cos(angle) * radius;
            const ny = py + Math.sin(angle) * radius;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            if (!farEnough(nx, ny)) continue;
            const idx = points.length;
            points.push([nx, ny]);
            active.push(idx);
            grid[gridIndex(nx, ny)] = idx;
            placed = true;
            break;
        }
        if (!placed) {
            active.splice(ai, 1);
        }
    }

    if (wantSubset && points.length > maxPoints) {
        for (let i = points.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [points[i], points[j]] = [points[j], points[i]];
        }
        points.length = maxPoints;
    }
    return points;
}

// Cluster sampler: drop N seeds via Poisson, then jitter K children around each
// using a gaussian. Produces clumpy distributions (grass bouquets, tree groves).
export function clusterSample({
    width,
    height,
    seedDist,
    clusterRadius,
    childrenPerSeed,
    rng = Math.random,
    maxPoints = Infinity,
}) {
    const seeds = poissonDiscSample({ width, height, minDist: seedDist, rng });
    // Bridson grows from one starting point, so seeds[0..N] are spatially clustered.
    // Shuffle so when we truncate at maxPoints we still get region-wide coverage.
    for (let i = seeds.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [seeds[i], seeds[j]] = [seeds[j], seeds[i]];
    }
    const out = [];
    for (const [sx, sy] of seeds) {
        out.push([sx, sy]);
        if (out.length >= maxPoints) return out;
        for (let i = 0; i < childrenPerSeed; i++) {
            // Box-Muller for gaussian — gives a soft falloff around the seed.
            const u1 = Math.max(1e-9, rng());
            const u2 = rng();
            const r = clusterRadius * Math.sqrt(-2 * Math.log(u1));
            const a = TWO_PI * u2;
            const x = sx + r * Math.cos(a);
            const y = sy + r * Math.sin(a);
            if (x < 0 || x >= width || y < 0 || y >= height) continue;
            out.push([x, y]);
            if (out.length >= maxPoints) return out;
        }
    }
    return out;
}

// xorshift128 — small, deterministic PRNG. Used so Seed input gives reproducible
// scatter. Accepts any uint32 seed; returns a function with the same shape as Math.random.
export function makeSeededRng(seed) {
    let a = (seed | 0) || 1;
    let b = 362436069;
    let c = 521288629;
    let d = 88675123;
    return function () {
        const t = a ^ (a << 11);
        a = b;
        b = c;
        c = d;
        d = (d ^ (d >>> 19)) ^ (t ^ (t >>> 8));
        return (d >>> 0) / 4294967296;
    };
}
