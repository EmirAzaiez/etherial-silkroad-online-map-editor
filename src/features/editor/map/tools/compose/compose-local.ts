// @ts-nocheck
/**
 * compose-local.ts — the Composer compute, running in the browser.
 *
 * Scatter distribution, biome slope-strata and path corridors used to be posted
 * to /api/compose/* as multipart height grids and come back as JSON updates.
 * They run here now, straight off the THREE geometry the tools already hold:
 * no upload of a 97×97 Float32 grid per region, no round-trip per preview.
 *
 * The biome/path palette comes from the record the tool resolved out of its own
 * store (builtins are bundled from builtin-biomes/*.json, user palettes live in
 * localStorage) — the same record the server used to accept as its fallback.
 *
 * Quota is still server-arbitrated: assertEditorAccess() beats the heartbeat
 * before an Apply. Previews stay local and free.
 */
import { assertEditorAccess } from '@/shared/auth/require-editor-access';
import { makeTerrainGrid } from './terrain-grid';
import { computeScatter } from './scatter-compute';
import { computeBiome } from './biome-compute';
import { resolveBiomeLayers } from './biome-strata';
import { computePath } from './path-compute';
import { resolvePathLayout } from './path-strata';

const GRID_LEN = 97 * 97;

/** Attach a sampling grid to each region descriptor, preserving its other fields. */
function withGrids(regions) {
    if (!Array.isArray(regions) || regions.length === 0) {
        throw new Error('Composer: no regions to work on');
    }
    return regions.map((r) => {
        const heights = r.heights;
        if (!heights || heights.length < GRID_LEN) {
            throw new Error(`Region ${r.key}: expected ${GRID_LEN} heights, got ${heights?.length ?? 0}`);
        }
        return { ...r, grid: makeTerrainGrid(heights, r.worldX, r.worldZ) };
    });
}

/**
 * @param {object} opts
 * @param {Array<{x,z}>} opts.polygon
 * @param {object} opts.params  scatter params (density, spacing, …, seed)
 * @param {Array<{objID,weight}>} opts.picks
 * @param {Array<{key,worldX,worldZ,existing,heights:Float32Array}>} opts.regions
 * @returns {Promise<{positions:Array<[number,number,number,number]>, regionsTouched:string[], skipped:number}>}
 */
export async function computeScatterLocal({ polygon, params, picks, regions }) {
    if (!Array.isArray(polygon) || polygon.length < 3) throw new Error('Scatter: polygon needs ≥3 points');
    if (!params) throw new Error('Scatter: missing params');
    if (!Array.isArray(picks) || picks.length === 0) throw new Error('Scatter: pick at least one object');

    await assertEditorAccess('Compose Scatter');

    return computeScatter({
        polygon: polygon.map((p) => ({ x: p.x, z: p.z })),
        params,
        picks: picks.map((p) => ({ objID: p.objID, weight: p.weight ?? 1 })),
        regions: withGrids(regions),
    });
}

/**
 * @param {object} opts
 * @param {Array<{x,z}>} opts.polygon
 * @param {string} opts.activeBiomeId
 * @param {object} opts.biome   texture-biome record resolved by the tool
 * @param {number} opts.seed
 * @param {Array<{key,worldX,worldZ,heights:Float32Array}>} opts.regions
 * @returns {Promise<{updates:Array<{key,meshIndex,textureID}>, regionsTouched:string[]}>}
 */
export async function computeBiomeLocal({ polygon, activeBiomeId, biome, seed, regions }) {
    if (!Array.isArray(polygon) || polygon.length < 3) throw new Error('Compose Biome: polygon needs ≥3 points');
    if (!biome) throw new Error(`Compose Biome: biome "${activeBiomeId}" has no record`);

    const { layers, totalEntries } = resolveBiomeLayers(biome);
    if (totalEntries === 0) {
        throw new Error(`Biome "${biome.name || activeBiomeId}" has no usable texture entries.`);
    }

    await assertEditorAccess('Compose Biome');

    return computeBiome({
        polygon: polygon.map((p) => ({ x: p.x, z: p.z })),
        layers,
        seed: seed | 0,
        regions: withGrids(regions),
    });
}

/**
 * @param {object} opts
 * @param {Array<Array<{x,y,z}>>} opts.segments  drawn polyline segments
 * @param {string} opts.activeBiomeId
 * @param {object} opts.biome   path-biome record resolved by the tool
 * @param {object} opts.params  { widthCellsOverride, borderCellsOverride, submainMixRate, subborderRate, noiseAmount }
 * @param {boolean} opts.carve  also compute the height-carve list
 * @param {Array<{key,worldX,worldY,worldZ,heights:Float32Array}>} opts.regions
 * @returns {Promise<{paint:Array<{key,meshIndex,textureID}>, carve:Array<{key,meshIndex,newY}>, regionsTouched:string[]}>}
 */
export async function computePathLocal({ segments, activeBiomeId, biome, params, carve, regions }) {
    if (!Array.isArray(segments) || !segments.some((s) => Array.isArray(s) && s.length > 0)) {
        throw new Error('Path: drop at least one point first');
    }
    if (!biome) throw new Error(`Path: biome "${activeBiomeId}" has no record`);

    const layout = resolvePathLayout(biome, params || {});
    if (!layout) {
        throw new Error(`Path biome "${biome.name || activeBiomeId}" has no usable main palette.`);
    }

    await assertEditorAccess('Compose Path');

    return computePath({
        segments: segments.map((seg) => seg.map((p) => ({ x: p.x, y: p.y, z: p.z }))),
        layout,
        carve: !!carve,
        regions: withGrids(regions),
    });
}
