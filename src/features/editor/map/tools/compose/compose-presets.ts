// @ts-nocheck
// Built-in presets shipped with the editor. User presets live in compose-presets-store
// (localStorage). A preset bundles one or more objIDs (with weights) and the scatter
// parameters — pick a preset and one click scatters the whole "kit" in a region.
//
// objIDs intentionally left as TODOs for the user to bind via the UI — the goal of a
// built-in preset is the *scatter shape*, not the specific asset. The user picks the
// actual objIDs from their own ifo on first use, then saves a variant.

export const BUILTIN_PRESETS = [
    {
        id: 'builtin:grass-field',
        name: 'Grass field',
        description: 'Dense ground foliage, clustered. LOD 3.',
        params: {
            density: 150,
            spacing: 3,
            maxSlopeDeg: 60,
            clusterStrength: 0.7,
            yawJitter: 360,
            rings: 0,
            falloff: 'uniform',
        },
        picks: [],
    },
    {
        id: 'builtin:flower-meadow',
        name: 'Flower meadow',
        description: 'Sparser bouquets, slope-tolerant.',
        params: {
            density: 60,
            spacing: 5,
            maxSlopeDeg: 50,
            clusterStrength: 0.5,
            yawJitter: 360,
            rings: 0,
            falloff: 'uniform',
        },
        picks: [],
    },
    {
        id: 'builtin:pine-forest',
        name: 'Pine forest',
        description: 'Trees, spaced, low slope. Propagates 1 ring.',
        params: {
            density: 25,
            spacing: 18,
            maxSlopeDeg: 28,
            clusterStrength: 0.2,
            yawJitter: 360,
            rings: 1,
            falloff: 'linear',
        },
        picks: [],
    },
    {
        id: 'builtin:bushland',
        name: 'Bushland',
        description: 'Mid-density bushes, scattered.',
        params: {
            density: 50,
            spacing: 8,
            maxSlopeDeg: 40,
            clusterStrength: 0.3,
            yawJitter: 360,
            rings: 0,
            falloff: 'uniform',
        },
        picks: [],
    },
    {
        id: 'builtin:rock-scatter',
        name: 'Rock scatter',
        description: 'Sparse, broad spacing. Works on steep terrain.',
        params: {
            density: 12,
            spacing: 25,
            maxSlopeDeg: 90,
            clusterStrength: 0.0,
            yawJitter: 360,
            rings: 0,
            falloff: 'uniform',
        },
        picks: [],
    },
];

export function findPreset(id, userPresets = []) {
    return [...BUILTIN_PRESETS, ...userPresets].find((p) => p.id === id) || null;
}

export function isBuiltinPresetId(id) {
    return typeof id === 'string' && id.startsWith('builtin:');
}

// Build a fresh ID for a new user preset.
export function newUserPresetId() {
    return `user:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
