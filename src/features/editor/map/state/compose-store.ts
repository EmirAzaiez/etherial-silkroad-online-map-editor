// @ts-nocheck
import { create } from 'zustand';

// Active scatter parameters for the Compose tool. Mirrors the panel state.
// Persisted across panel mounts but not across page reloads — actual saved
// presets live in compose-presets-store.
//
// `picks` is the multi-object selection: each position is filled by an objID
// chosen at random from this list, weighted by `weight`. A preset can ship its
// own picks list so loading a preset replaces the whole bundle in one click.
export const useComposeStore = create<any>((set, get) => ({
    // Multi-object selection: [{ objID, path, weight, boundingRadius }, ...]
    picks: [],
    profileKey: 'foliage',

    // Scatter parameters
    density: 50, // target placements per region
    spacing: 8, // min distance between placements (world units)
    maxSlopeDeg: 45, // skip steeper terrain
    clusterStrength: 0.3, // 0 = uniform Poisson, 1 = full clusters
    yawJitter: 360, // degrees of random yaw applied to each placement

    // Area selection — closed polygon in world space, drawn click-by-click on
    // the terrain like the Path tool. Preview/Apply iterate only the vertices
    // (regions) that fall inside this polygon. ≥3 points are required before
    // the area is considered defined.
    polygonPoints: [], // [{ x, y, z }, ...]

    // Behaviour
    avoidExisting: true,
    avoidExistingRadius: 4,
    seed: 1337,

    // Active preset (null = ad-hoc settings, not bound to any preset)
    activePresetId: null,
    // Active biome (separate from preset — biome is the object bundle only)
    activeBiomeId: null,

    // Preview output (positions filled by tool after Preview)
    preview: null, // { positions: [[wx, wy, wz], ...], regionsTouched: [...] }
    busy: false,

    // ─── Pick list management ───
    addPick: ({ objID, path, boundingRadius = 0, weight = 1 }) =>
        set((s) => {
            if (s.picks.some((p) => p.objID === objID)) return s;
            return {
                picks: [...s.picks, { objID, path, boundingRadius, weight }],
                activePresetId: null,
                activeBiomeId: null,
                preview: null,
            };
        }),
    removePick: (objID) =>
        set((s) => ({
            picks: s.picks.filter((p) => p.objID !== objID),
            activePresetId: null,
            activeBiomeId: null,
            preview: null,
        })),
    setPickWeight: (objID, weight) =>
        set((s) => ({
            picks: s.picks.map((p) => (p.objID === objID ? { ...p, weight } : p)),
            activePresetId: null,
            activeBiomeId: null,
        })),
    clearPicks: () => set({ picks: [], activePresetId: null, activeBiomeId: null, preview: null }),

    // Auto-applied when picking the FIRST object (so the user gets sane defaults
    // from the profile without re-tuning every slider).
    applyProfileParams: ({ profileKey, params }) =>
        set((s) => ({
            profileKey: profileKey ?? s.profileKey,
            ...(params || {}),
            preview: null,
        })),

    setParam: (k, v) => set({ [k]: v, activePresetId: null, preview: null }),

    // Polygon mutators (parallel to path-store)
    addPolygonPoint: (p) =>
        set((s) => ({ polygonPoints: [...s.polygonPoints, p], preview: null })),
    removeLastPolygonPoint: () =>
        set((s) => ({ polygonPoints: s.polygonPoints.slice(0, -1), preview: null })),
    clearPolygon: () => set({ polygonPoints: [], preview: null }),

    setPreview: (preview) => set({ preview }),
    setBusy: (busy) => set({ busy }),
    setActivePresetId: (id) => set({ activePresetId: id }),
    setActiveBiomeId: (id) => set({ activeBiomeId: id }),

    // Replace pick list from a biome (expects [{ objID, weight }, ...]). Drops
    // any picks the user had selected ad-hoc.
    loadBiomePicks: (picks, resolvePath) =>
        set({
            picks: (picks || []).map((p) => ({
                objID: p.objID,
                path: resolvePath ? resolvePath(p.objID) : '',
                boundingRadius: 0,
                weight: p.weight ?? 1,
            })),
            preview: null,
        }),

    // Snapshot current panel state for saving as a preset.
    snapshotForPreset: () => {
        const s = get();
        return {
            density: s.density,
            spacing: s.spacing,
            maxSlopeDeg: s.maxSlopeDeg,
            clusterStrength: s.clusterStrength,
            yawJitter: s.yawJitter,
            avoidExisting: s.avoidExisting,
            avoidExistingRadius: s.avoidExistingRadius,
        };
    },

    snapshotPicks: () => get().picks.map((p) => ({ objID: p.objID, weight: p.weight })),

    // Apply a preset's params (object picks stay unless preset ships its own).
    applyPresetParams: (params) =>
        set({
            density: params.density ?? 50,
            spacing: params.spacing ?? 8,
            maxSlopeDeg: params.maxSlopeDeg ?? 45,
            clusterStrength: params.clusterStrength ?? 0.3,
            yawJitter: params.yawJitter ?? 360,
            avoidExisting: params.avoidExisting ?? true,
            avoidExistingRadius: params.avoidExistingRadius ?? 4,
            preview: null,
        }),

    // Replace pick list from a preset's picks (expects [{ objID, weight }, ...]).
    applyPresetPicks: (picks, resolvePath) =>
        set({
            picks: (picks || []).map((p) => ({
                objID: p.objID,
                path: resolvePath ? resolvePath(p.objID) : '',
                boundingRadius: 0,
                weight: p.weight ?? 1,
            })),
            preview: null,
        }),
}));
