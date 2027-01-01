// @ts-nocheck
// Texture biomes (slope-stratified palettes of texture IDs) used by the
// Compose Biome tool. Data lives in data/biomes/texture.json and is fetched
// at runtime by texture-biomes-store. Only ID helpers remain in this file.
//
// Shape (current — stratified by slope):
//   {
//     id, name, description,
//     layers: {
//       flat:  [{ id, weight }, ...],   // vertices with slope < 15°
//       slope: [{ id, weight }, ...],   // 15°–40°
//       cliff: [{ id, weight }, ...]    // ≥ 40°
//     }
//   }

export function isBuiltinTextureBiomeId(id) {
    return typeof id === 'string' && id.startsWith('builtin-texture-biome:');
}

export function newUserTextureBiomeId() {
    return `user-texture-biome:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
