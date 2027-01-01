// @ts-nocheck
// The Composer biome "secret sauce": slope stratification + stable
// hashed weighted-palette picking, plus biome→layers resolution. Lifted verbatim
// out of the client compose-biome tool so the strata thresholds, hash family and
// fallback ordering never ship in the browser bundle.

const normalizeTextureId = (tid) => tid & 0x3ff;

// Slope strata thresholds (degrees). MUST match tools/texture-biome-extractor.mjs
// (CONFIG.slopeFlatMax / CONFIG.slopeCliffMin) so the histogram bins line up with
// the paint-time lookup. If you change one, change the other.
const SLOPE_FLAT_MAX_DEG = 15;
const SLOPE_CLIFF_MIN_DEG = 40;

export function layerForSlopeDeg(deg) {
    if (deg < SLOPE_FLAT_MAX_DEG) return 'flat';
    if (deg < SLOPE_CLIFF_MIN_DEG) return 'slope';
    return 'cliff';
}

// Cheap stable hash for (x, z, salt) → 32-bit unsigned int. Same family as the
// path tool's so painted patterns read as consistent across both tools when they
// overlap.
export function hashU32(x, z, salt) {
    let h = Math.imul(
        (Math.floor(x * 73856093) ^ Math.floor(z * 19349663)) >>> 0,
        0x9e3779b1,
    ) >>> 0;
    h = (h ^ (salt * 0x85ebca6b)) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 13;
    return h >>> 0;
}
export const hash01 = (x, z, salt) => hashU32(x, z, salt) / 0xffffffff;

// Pick a texture from a weighted palette using a stable hash. Returns null if the
// palette has no positive-weight entries.
export function pickWeightedTexture(textures, x, z, salt) {
    let total = 0;
    for (const t of textures) total += Math.max(0, t.weight ?? 1);
    if (total <= 0) return null;
    let r = hash01(x, z, salt) * total;
    for (const t of textures) {
        r -= Math.max(0, t.weight ?? 1);
        if (r <= 0) return normalizeTextureId(t.id);
    }
    return normalizeTextureId(textures[textures.length - 1].id);
}

// Pick from a stratified palette: try the primary layer (matching the target
// vertex's slope), then fall back to neighbouring layers if it's empty. Matters
// for biomes sampled in pure-flat zones (Tarim) where the cliff layer may have no
// entries — without fallback those vertices would stay unpainted.
export function pickFromLayers(layers, slopeDeg, x, z, salt) {
    const primary = layerForSlopeDeg(slopeDeg);
    const order =
        primary === 'flat'
            ? ['flat', 'slope', 'cliff']
            : primary === 'cliff'
                ? ['cliff', 'slope', 'flat']
                : ['slope', 'flat', 'cliff'];
    for (const key of order) {
        const t = layers[key];
        if (t && t.length > 0) return pickWeightedTexture(t, x, z, salt);
    }
    return null;
}

// Resolve a biome record (from data/biomes/texture.json) into normalized strata
// layers. Mirrors the old client resolveBiome: new {layers:{flat,slope,cliff}}
// format, with the legacy flat `textures` list duplicated across all strata so
// old biomes degrade to slope-agnostic painting instead of failing.
export function resolveBiomeLayers(biome) {
    const normalize = (arr) =>
        (arr || [])
            .map((t) => ({ id: Number(t?.id), weight: Number(t?.weight) || 1 }))
            .filter((t) => Number.isFinite(t.id));

    let layers;
    if (biome.layers) {
        layers = {
            flat: normalize(biome.layers.flat),
            slope: normalize(biome.layers.slope),
            cliff: normalize(biome.layers.cliff),
        };
    } else {
        const all = normalize(biome.textures);
        layers = { flat: all, slope: all, cliff: all };
    }

    const totalEntries = layers.flat.length + layers.slope.length + layers.cliff.length;
    return { layers, totalEntries };
}
