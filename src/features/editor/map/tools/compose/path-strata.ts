// @ts-nocheck
// The Path tool "secret sauce": the corridor band layout, the
// stippled band-selection rules and the value-noise wobble that makes a road
// meander organically. Lifted verbatim out of the client path-tool so the band
// ordering, stipple salts, wobble constants and layout math never ship in the
// browser bundle. Shares the hash family with biome-strata (so overlapping
// paints read consistently between the two tools).

import { CELL_SIZE } from './terrain-grid';
import { hashU32, hash01 } from './biome-strata';

const normalizeTextureId = (tid) => tid & 0x3ff;

// Wobble feature size, in cells. ~20 cells (= 400 world units) gives a slow
// meander that reads as a "natural" road across the terrain rather than a
// jittery line. Hidden constant — only the amount is user-tweakable.
const WOBBLE_SCALE_CELLS = 20;

// Smooth 2D value noise — bilinear interpolation of hash values on a coarse
// grid, with smoothstep on the local coords. Returns 0..1. Used to perturb the
// path's sampling position so the road meanders organically.
export function smoothNoise(x, z, cellSize, salt) {
    const fx = x / cellSize;
    const fz = z / cellSize;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const a = hash01(ix, iz, salt);
    const b = hash01(ix + 1, iz, salt);
    const c = hash01(ix, iz + 1, salt);
    const d = hash01(ix + 1, iz + 1, salt);
    const sx = tx * tx * (3 - 2 * tx);
    const sz = tz * tz * (3 - 2 * tz);
    const ab = a + (b - a) * sx;
    const cd = c + (d - c) * sx;
    return ab + (cd - ab) * sz;
}

// Pick which texture (if any) to paint at a vertex given its distance from the
// polyline and the resolved preset bands. Returns the texture ID or null to
// leave the vertex alone. Salts 7/13/17/23/29/31 decorrelate the stipple
// decision streams (stipple-or-not vs which-texture) per band.
export function resolveBandTexture(dist, layout, x, z) {
    const { coreHalf, maxHalf, borderInner, bands, submainMixRate, subborderRate } = layout;
    if (dist > maxHalf) return null;

    // Subborder ring: outside the core, sparse stipple.
    if (dist > coreHalf) {
        if (bands.subborder.length === 0) return null;
        if (hash01(x, z, 7) >= subborderRate) return null;
        const idx = hashU32(x, z, 13) % bands.subborder.length;
        return bands.subborder[idx];
    }

    // Border ring: last cell(s) of the core.
    if (dist > borderInner) {
        const arr = bands.border.length > 0 ? bands.border : bands.main;
        const idx = hashU32(x, z, 17) % arr.length;
        return arr[idx];
    }

    // Main area: maybe stipple submain into it.
    if (bands.submain.length > 0 && hash01(x, z, 23) < submainMixRate) {
        const idx = hashU32(x, z, 29) % bands.submain.length;
        return bands.submain[idx];
    }
    const idx = hashU32(x, z, 31) % bands.main.length;
    return bands.main[idx];
}

/**
 * Resolve a path biome record + user overrides into the corridor layout the
 * compute pass needs. Mirrors the old client resolveBiome() layout math exactly:
 * core half-width, subborder extra ring, border inner radius, and the wobble
 * amplitude (peak ≈ 1.5× core half-width at full noise) / feature scale.
 *
 * @returns layout object, or null if the biome has no usable `main` palette.
 */
export function resolvePathLayout(biome, params) {
    const p = params || {};
    const widthCells = Math.max(1, p.widthCellsOverride ?? biome.widthCells ?? 3);

    const bands = {
        main: (biome.main || []).map(normalizeTextureId),
        submain: (biome.submain || []).map(normalizeTextureId),
        border: (biome.border || []).map(normalizeTextureId),
        subborder: (biome.subborder || []).map(normalizeTextureId),
    };
    if (bands.main.length === 0) return null;

    const coreHalf = (widthCells * CELL_SIZE) / 2;
    const subborderExtra = bands.subborder.length > 0 ? CELL_SIZE : 0;
    // Border thickness: per-biome default (or 1 cell if unset) with a runtime
    // override. Clamped so main keeps at least half a cell.
    const borderCells = bands.border.length > 0
        ? Math.max(0, p.borderCellsOverride ?? biome.borderCells ?? 1)
        : 0;
    const maxBorderCells = Math.max(0, widthCells / 2 - 0.5);
    const borderRingWorld = Math.min(borderCells, maxBorderCells) * CELL_SIZE;
    const borderInner = Math.max(0, coreHalf - borderRingWorld);

    const noiseAmount = Math.max(0, Math.min(1, p.noiseAmount ?? 0));
    // Peak perpendicular displacement at full wobble ≈ 1.5× core half-width.
    const noiseAmpWorld = noiseAmount * coreHalf * 1.5;
    const noiseScaleWorld = WOBBLE_SCALE_CELLS * CELL_SIZE;

    return {
        bands,
        widthCells,
        coreHalf,
        maxHalf: coreHalf + subborderExtra,
        borderInner,
        submainMixRate: p.submainMixRate ?? 0.25,
        subborderRate: p.subborderRate ?? 0.5,
        noiseAmpWorld,
        noiseScaleWorld,
    };
}
