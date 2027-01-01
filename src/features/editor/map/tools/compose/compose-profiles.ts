// @ts-nocheck
// Maps an object's intrinsic size + path to a default scatter profile.
// Used to auto-fill the UI when the user picks an object so they don't have to
// guess "how dense should grass be vs. how dense should castle walls be."
//
// All distances are in world units (same units as REGION_SIZE = 1920).

export const PROFILES = {
    foliage: {
        label: 'Foliage (ground)',
        density: 120, // per region
        spacing: 3,
        maxSlopeDeg: 60,
        clusterStrength: 0.7,
        yawJitter: 360,
    },
    bush: {
        label: 'Bush / weed',
        density: 50,
        spacing: 8,
        maxSlopeDeg: 45,
        clusterStrength: 0.4,
        yawJitter: 360,
    },
    smallTree: {
        label: 'Small tree',
        density: 20,
        spacing: 15,
        maxSlopeDeg: 35,
        clusterStrength: 0.2,
        yawJitter: 360,
    },
    tree: {
        label: 'Tree',
        density: 8,
        spacing: 30,
        maxSlopeDeg: 30,
        clusterStrength: 0.0,
        yawJitter: 360,
    },
    landmark: {
        label: 'Landmark',
        density: 2,
        spacing: 80,
        maxSlopeDeg: 20,
        clusterStrength: 0.0,
        yawJitter: 360,
    },
};

export const PROFILE_KEYS = ['foliage', 'bush', 'smallTree', 'tree', 'landmark'];

// Detect from path patterns first (more reliable than bounding sphere alone since
// some grass meshes have artificially large bounding spheres because of root bones).
export function detectProfileKey({ path, boundingRadius }) {
    const p = (path || '').toLowerCase().replace(/\\/g, '/');
    if (/\/grass\//.test(p) || /\/flower\//.test(p) || /(weed|herbage|barley)/.test(p)) {
        return 'foliage';
    }
    if (/(bush|branch)/.test(p)) {
        return 'bush';
    }
    if (/(cliff|castle_wall|caswall|scarp|seventop)/.test(p)) {
        return 'landmark';
    }
    // Fall back to bounding-sphere buckets.
    const r = boundingRadius || 0;
    if (r < 5) return 'foliage';
    if (r < 20) return 'bush';
    if (r < 60) return 'smallTree';
    if (r < 150) return 'tree';
    return 'landmark';
}

export function profileFor(objInfo) {
    const key = detectProfileKey(objInfo || {});
    return { key, ...PROFILES[key] };
}
