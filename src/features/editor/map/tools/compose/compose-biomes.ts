// @ts-nocheck
// Object biomes (palettes of objIDs + weights) used by the Compose Object
// tool. The builtin set lives in data/biomes/object.json and is fetched at
// runtime by compose-biomes-store so admin edits propagate without rebundling.
// Only ID helpers remain in this file.

export function isBuiltinBiomeId(id) {
    return typeof id === 'string' && id.startsWith('builtin-biome:');
}

export function newUserBiomeId() {
    return `user-biome:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
