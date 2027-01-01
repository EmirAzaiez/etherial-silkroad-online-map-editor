// @ts-nocheck
import { TILE_LIGHTMAP_SIZE, HIRES_LIGHTMAP_SIZE } from '@/shared/game/parsers/lightmap';

const N = TILE_LIGHTMAP_SIZE; // 96

/**
 * Compute the (r, c) AABB in lightmap96 space (0..95 inclusive) that overlaps
 * a circular brush centered at (localX, localZ) with the given world radius.
 *
 * Same coordinate convention as the terrain brush:
 *   col c → world X via (half - c*CELL_SIZE), so X is negated.
 *   row r → world Z via (-half + r*CELL_SIZE).
 */
export function getShadowBrushAABB(localX, localZ, brushRadiusWorld, { REGION_SIZE, CELL_SIZE }) {
    const half = REGION_SIZE / 2;
    const cMin = Math.max(0, Math.floor((half - localX - brushRadiusWorld) / CELL_SIZE));
    const cMax = Math.min(N - 1, Math.ceil((half - localX + brushRadiusWorld) / CELL_SIZE) - 1);
    const rMin = Math.max(0, Math.floor((localZ - brushRadiusWorld + half) / CELL_SIZE));
    const rMax = Math.min(N - 1, Math.ceil((localZ + brushRadiusWorld + half) / CELL_SIZE) - 1);
    return { rMin, rMax, cMin, cMax };
}

/** World-space center of tile (r, c) in region-local coords. */
function tileCenter(r, c, REGION_SIZE, CELL_SIZE) {
    const half = REGION_SIZE / 2;
    return {
        x: half - (c + 0.5) * CELL_SIZE,
        z: -half + (r + 0.5) * CELL_SIZE,
    };
}

function forEachShadowBrushRegion({ loader, worldX, worldZ, brushRadiusWorld, REGION_SIZE, applyToRegion }) {
    const half = REGION_SIZE / 2;
    for (const [, data] of loader.loadedRegions) {
        if (!data.lightmap?.lightmap96) continue;
        const mesh = data.terrain;
        if (!mesh) continue;
        const localX = worldX - mesh.position.x;
        const localZ = worldZ - mesh.position.z;
        if (localX < -half - brushRadiusWorld || localX > half + brushRadiusWorld) continue;
        if (localZ < -half - brushRadiusWorld || localZ > half + brushRadiusWorld) continue;
        applyToRegion({ data, mesh, localX, localZ });
    }
}

/**
 * Paint (darken) or erase (lighten) tiles inside the brush footprint.
 * targetValue ∈ {0, 255}. Each tile moves toward targetValue by:
 *   delta = (target - current) * falloff * strength
 */
function applyShadowValueBrush(
    { loader, REGION_SIZE, CELL_SIZE },
    worldX,
    worldZ,
    radius,
    strength01,
    targetValue,
) {
    const brushRadiusWorld = radius * CELL_SIZE;
    const radiusSq = brushRadiusWorld * brushRadiusWorld;

    forEachShadowBrushRegion({
        loader,
        worldX,
        worldZ,
        brushRadiusWorld,
        REGION_SIZE,
        applyToRegion: ({ data, localX, localZ }) => {
            const lm = data.lightmap.lightmap96;
            const { rMin, rMax, cMin, cMax } = getShadowBrushAABB(localX, localZ, brushRadiusWorld, {
                REGION_SIZE,
                CELL_SIZE,
            });
            let modified = false;
            for (let r = rMin; r <= rMax; r++) {
                for (let c = cMin; c <= cMax; c++) {
                    const center = tileCenter(r, c, REGION_SIZE, CELL_SIZE);
                    const dx = center.x - localX;
                    const dz = center.z - localZ;
                    const distSq = dx * dx + dz * dz;
                    if (distSq > radiusSq) continue;

                    const dist = Math.sqrt(distSq);
                    const falloff = 1 - dist / brushRadiusWorld;
                    const idx = r * N + c;
                    const cur = lm[idx];
                    const next = cur + (targetValue - cur) * falloff * strength01;
                    const clamped = Math.max(0, Math.min(255, Math.round(next)));
                    if (clamped !== cur) {
                        lm[idx] = clamped;
                        modified = true;
                    }
                }
            }

            if (modified) data.lightmap._dirty = true;
        },
    });
}

export function applyShadowPaintBrush(deps, worldX, worldZ, radius, strength01) {
    applyShadowValueBrush(deps, worldX, worldZ, radius, strength01, 0x00);
}

export function applyShadowEraseBrush(deps, worldX, worldZ, radius, strength01) {
    applyShadowValueBrush(deps, worldX, worldZ, radius, strength01, 0xff);
}

/**
 * Smooth brush — 3×3 average around each tile, blended toward by intensity.
 * Reads from a per-region pre-stroke snapshot so already-modified tiles in the
 * same tick don't bias their neighbors.
 *
 * Sampler clamps to the region's own border (no cross-region reads). At region
 * boundaries this slightly biases the edge toward itself; acceptable for now —
 * lightmaps don't share edge tiles the way terrain shares vertices.
 */
export function applyShadowSmoothBrush({ loader, REGION_SIZE, CELL_SIZE }, worldX, worldZ, radius, intensity01) {
    const brushRadiusWorld = radius * CELL_SIZE;
    const radiusSq = brushRadiusWorld * brushRadiusWorld;

    forEachShadowBrushRegion({
        loader,
        worldX,
        worldZ,
        brushRadiusWorld,
        REGION_SIZE,
        applyToRegion: ({ data, localX, localZ }) => {
            const lm = data.lightmap.lightmap96;
            const snap = new Uint8Array(lm); // pre-stroke read source
            const { rMin, rMax, cMin, cMax } = getShadowBrushAABB(localX, localZ, brushRadiusWorld, {
                REGION_SIZE,
                CELL_SIZE,
            });
            let modified = false;
            for (let r = rMin; r <= rMax; r++) {
                for (let c = cMin; c <= cMax; c++) {
                    const center = tileCenter(r, c, REGION_SIZE, CELL_SIZE);
                    const dx = center.x - localX;
                    const dz = center.z - localZ;
                    const distSq = dx * dx + dz * dz;
                    if (distSq > radiusSq) continue;

                    let sum = 0;
                    let count = 0;
                    for (let dr = -1; dr <= 1; dr++) {
                        for (let dc = -1; dc <= 1; dc++) {
                            const nr = r + dr;
                            const nc = c + dc;
                            if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
                            sum += snap[nr * N + nc];
                            count++;
                        }
                    }
                    if (count === 0) continue;

                    const dist = Math.sqrt(distSq);
                    const falloff = 1 - dist / brushRadiusWorld;
                    const cur = lm[r * N + c];
                    const avg = sum / count;
                    const next = cur + (avg - cur) * falloff * intensity01;
                    const clamped = Math.max(0, Math.min(255, Math.round(next)));
                    if (clamped !== cur) {
                        lm[r * N + c] = clamped;
                        modified = true;
                    }
                }
            }

            if (modified) data.lightmap._dirty = true;
        },
    });
}

/**
 * Fill the entire region under the cursor with a single value (0x00 or 0xFF).
 * One-shot: caller is expected to invoke this on a left-click event, not every
 * tick.
 */
export function applyShadowFillRegion({ loader, REGION_SIZE }, worldX, worldZ, value) {
    const half = REGION_SIZE / 2;
    for (const [, data] of loader.loadedRegions) {
        if (!data.lightmap?.lightmap96) continue;
        const mesh = data.terrain;
        if (!mesh) continue;
        const localX = worldX - mesh.position.x;
        const localZ = worldZ - mesh.position.z;
        if (localX < -half || localX > half) continue;
        if (localZ < -half || localZ > half) continue;
        data.lightmap.lightmap96.fill(value & 0xff);
        data.lightmap._dirty = true;
        return data; // hit one region only
    }
    return null;
}

/**
 * Bilinear upsample lightmap96 → 512×512 RGBA (grayscale, alpha=255).
 * Mirrors the upscale in lightmap-baker.ts so the in-editor preview matches
 * what gets serialized on save.
 */
export function upscale96To512RGBA(lightmap96) {
    const lo = TILE_LIGHTMAP_SIZE;
    const hi = HIRES_LIGHTMAP_SIZE;
    const rgba = new Uint8Array(hi * hi * 4);
    for (let y = 0; y < hi; y++) {
        const fy = (y + 0.5) * (lo / hi) - 0.5;
        const y0 = Math.max(0, Math.floor(fy));
        const y1 = Math.min(lo - 1, y0 + 1);
        const ty = fy - y0;
        for (let x = 0; x < hi; x++) {
            const fx = (x + 0.5) * (lo / hi) - 0.5;
            const x0 = Math.max(0, Math.floor(fx));
            const x1 = Math.min(lo - 1, x0 + 1);
            const tx = fx - x0;
            const v00 = lightmap96[y0 * lo + x0];
            const v10 = lightmap96[y0 * lo + x1];
            const v01 = lightmap96[y1 * lo + x0];
            const v11 = lightmap96[y1 * lo + x1];
            const v = ((v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty) | 0;
            const di = (y * hi + x) * 4;
            rgba[di] = v;
            rgba[di + 1] = v;
            rgba[di + 2] = v;
            rgba[di + 3] = 255;
        }
    }
    return rgba;
}
