// @ts-nocheck
// Path biomes (main/submain/border/subborder palettes + width) used by the
// Path tool. Data lives in data/biomes/path.json and is fetched at runtime
// by path-biomes-store. Only ID helpers remain in this file.

export function isBuiltinPathBiomeId(id) {
    return typeof id === 'string' && id.startsWith('builtin-path-biome:');
}

export function newUserPathBiomeId() {
    return `user-path-biome:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
